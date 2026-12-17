import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

import type { Boom } from "@hapi/boom";
import {
  addAuditLog,
  getBotState,
  getDueReminders,
  getSettings,
  markReminderSent,
  updateBotState,
} from "@kynos/db";
import type { AppSettings, BotStatus } from "@kynos/shared";
import {
  makeWASocket,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  downloadMediaMessage,
  jidNormalizedUser,
} from "@whiskeysockets/baileys";
import type {
  WASocket,
  ConnectionState,
  WAMessage,
} from "@whiskeysockets/baileys";
import pino from "pino";

import { runKynosAgent } from "./agent";
import { formatUserPrompt } from "./agent/prompt";
import type { AgentContext } from "./agent/types";
import { dispatchCommand } from "./commands";
import type { CommandContext } from "./commands";
import { downloadCommand } from "./commands/download";
import { findDownloadUrl, isDownloadRequest, stickerToImage } from "./media";
import {
  buildAccessDeniedReply,
  isBotTriggered,
  isGroupAllowed,
  isPrivateChatAllowed,
  shouldSendDenial,
} from "./gating";

const findWorkspaceRoot = (startDir: string): string => {
  let curr = startDir;
  while (curr !== "/" && curr !== ".") {
    try {
      const pkgPath = path.join(curr, "package.json");
      if (existsSync(pkgPath)) {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
        if (pkg.workspaces) {
          return curr;
        }
      }
    } catch {
      // Ignore reading error
    }
    const parent = path.dirname(curr);
    if (parent === curr) {
      break;
    }
    curr = parent;
  }
  return startDir;
};

const getGroupParticipants = async (
  sock: WASocket,
  jid: string
): Promise<AgentContext["groupParticipants"]> => {
  const metadata = await sock.groupMetadata(jid);
  return metadata.participants.map((participant) => ({
    jid: jidNormalizedUser(participant.id),
    name:
      participant.notify?.trim() ||
      participant.id.split("@")[0],
  }));
};

const findMentionedJids = (
  text: string,
  participants: AgentContext["groupParticipants"]
): string[] => {
  if (!participants || participants.length === 0) {
    return [];
  }
  const lowerText = text.toLocaleLowerCase();
  return participants
    .filter((participant) =>
      lowerText.includes(`@${participant.name.toLocaleLowerCase()}`)
    )
    .map((participant) => participant.jid);
};

const normalizeMentionNames = (
  text: string,
  participants: AgentContext["groupParticipants"]
): string => {
  if (!participants || participants.length === 0) {
    return text;
  }
  return text.replace(/@(\d{5,16})/gu, (mention, number) => {
    const participant = participants.find((item) => {
      const participantNumber = item.jid.split("@")[0]?.split(":")[0];
      return participantNumber === number;
    });
    return participant ? `@${participant.name}` : mention;
  });
};

const AUTH_DIR =
  process.env.KYNOS_AUTH_DIR ||
  path.join(findWorkspaceRoot(process.cwd()), "data", "baileys_auth");
mkdirSync(AUTH_DIR, { recursive: true });

const logger = pino({ level: "error" });

const unwrapMessage = (m: WAMessage["message"]): WAMessage["message"] => {
  if (!m) {
    return m;
  }
  if (m.ephemeralMessage?.message) {
    return unwrapMessage(m.ephemeralMessage.message);
  }
  if (m.viewOnceMessage?.message) {
    return unwrapMessage(m.viewOnceMessage.message);
  }
  if (m.viewOnceMessageV2?.message) {
    return unwrapMessage(m.viewOnceMessageV2.message);
  }
  if (m.documentWithCaptionMessage?.message) {
    return unwrapMessage(m.documentWithCaptionMessage.message);
  }
  return m;
};

const extractContextInfo = (m: WAMessage["message"]) => {
  const unwrapped = unwrapMessage(m);
  if (!unwrapped) {
    return;
  }
  return (
    unwrapped.extendedTextMessage?.contextInfo ||
    unwrapped.imageMessage?.contextInfo ||
    unwrapped.videoMessage?.contextInfo ||
    unwrapped.stickerMessage?.contextInfo ||
    unwrapped.documentMessage?.contextInfo ||
    unwrapped.audioMessage?.contextInfo
  );
};

const extractMessageText = (m: WAMessage["message"]): string => {
  const unwrapped = unwrapMessage(m);
  if (!unwrapped) {
    return "";
  }
  const text =
    unwrapped.conversation ||
    unwrapped.extendedTextMessage?.text ||
    unwrapped.buttonsResponseMessage?.selectedButtonId ||
    unwrapped.listResponseMessage?.singleSelectReply?.selectedRowId ||
    unwrapped.imageMessage?.caption ||
    unwrapped.videoMessage?.caption ||
    unwrapped.documentMessage?.caption ||
    "";
  return text.trim();
};

const downloadBufferSafe = async (
  msg: WAMessage
): Promise<Buffer | undefined> => {
  try {
    return (await downloadMediaMessage(msg, "buffer", {})) as Buffer;
  } catch {
    return undefined;
  }
};

const extractMedia = async (
  msg: WAMessage
): Promise<{ mediaBuffer?: Buffer; mimetype?: string }> => {
  const unwrapped = unwrapMessage(msg.message);
  if (!unwrapped) {
    return {};
  }
  if (unwrapped.imageMessage) {
    return {
      mediaBuffer: await downloadBufferSafe(msg),
      mimetype: unwrapped.imageMessage.mimetype || "image/jpeg",
    };
  }
  if (unwrapped.videoMessage) {
    return {
      mediaBuffer: await downloadBufferSafe(msg),
      mimetype: unwrapped.videoMessage.mimetype || "video/mp4",
    };
  }
  if (unwrapped.stickerMessage) {
    return {
      mediaBuffer: await downloadBufferSafe(msg),
      mimetype: "image/webp",
    };
  }
  return {};
};

const parseQuotedMediaMeta = (
  m: WAMessage["message"]
): { isAnimated: boolean; isSticker: boolean; mimetype: string } => {
  if (m?.stickerMessage) {
    return {
      isAnimated: Boolean(m.stickerMessage.isAnimated),
      isSticker: true,
      mimetype: "image/webp",
    };
  }
  if (m?.imageMessage) {
    return {
      isAnimated: false,
      isSticker: false,
      mimetype: m.imageMessage.mimetype || "image/jpeg",
    };
  }
  if (m?.videoMessage) {
    return {
      isAnimated: false,
      isSticker: false,
      mimetype: m.videoMessage.mimetype || "video/mp4",
    };
  }
  if (m?.documentMessage) {
    return {
      isAnimated: false,
      isSticker: false,
      mimetype: m.documentMessage.mimetype || "application/octet-stream",
    };
  }
  if (m?.audioMessage) {
    return {
      isAnimated: false,
      isSticker: false,
      mimetype: m.audioMessage.mimetype || "audio/ogg",
    };
  }
  return { isAnimated: false, isSticker: false, mimetype: "" };
};

const checkIsFromBot = (
  participant?: string,
  botJid?: string,
  botLid?: string,
  isGroup = false
): boolean => {
  if (participant) {
    return Boolean(
      (botJid && participant === botJid) || (botLid && participant === botLid)
    );
  }
  return !isGroup;
};

const extractQuoted = async (
  msg: WAMessage,
  botUserId?: string,
  botUserLid?: string,
  isGroup = false,
  senderJid?: string
): Promise<CommandContext["quoted"]> => {
  const contextInfo = extractContextInfo(msg.message);
  const qm = contextInfo?.quotedMessage;
  if (!qm) {
    return;
  }

  const unwrappedQm = unwrapMessage(qm);
  if (!unwrappedQm) {
    return;
  }

  const qMessage = { key: msg.key, message: unwrappedQm } as WAMessage;
  const qMediaBuffer = await downloadBufferSafe(qMessage);
  const meta = parseQuotedMediaMeta(unwrappedQm);
  const quotedText = extractMessageText(unwrappedQm);

  const rawParticipant = contextInfo?.participant;
  const normalizedParticipant = rawParticipant
    ? jidNormalizedUser(rawParticipant)
    : undefined;
  const normBotJid = botUserId ? jidNormalizedUser(botUserId) : undefined;
  const normBotLid = botUserLid ? jidNormalizedUser(botUserLid) : undefined;
  const normSender = senderJid ? jidNormalizedUser(senderJid) : undefined;

  const isFromMe = checkIsFromBot(
    normalizedParticipant,
    normBotJid,
    normBotLid,
    isGroup
  );

  return {
    isAnimated: meta.isAnimated,
    isFromMe,
    isSticker: meta.isSticker,
    mediaBuffer: qMediaBuffer,
    mimetype: meta.mimetype,
    sender: normalizedParticipant || (isFromMe ? normBotJid : normSender),
    text: quotedText || undefined,
  };
};

const sendMediaMessage = async (
  sock: WASocket,
  jid: string,
  buffer: Buffer,
  type: "image" | "video" | "sticker" | "document",
  caption?: string,
  quoted?: WAMessage
) => {
  if (type === "sticker") {
    await sock.sendMessage(jid, { sticker: buffer }, { quoted });
    return;
  }
  if (type === "image") {
    await sock.sendMessage(jid, { caption, image: buffer }, { quoted });
    return;
  }
  if (type === "video") {
    await sock.sendMessage(jid, { caption, video: buffer }, { quoted });
    return;
  }
  await sock.sendMessage(
    jid,
    { caption, document: buffer, mimetype: "application/octet-stream" },
    { quoted }
  );
};

const sendInteractiveList = async (
  sock: WASocket,
  jid: string,
  params: NonNullable<CommandContext["replyList"]>,
  quoted?: WAMessage
) => {
  await sock.sendMessage(
    jid,
    {
      buttonText: params.buttonText,
      description: params.description,
      footerText: "Kynos",
      sections: [
        {
          rows: params.rows.map((row) => ({
            description: row.description,
            rowId: row.id,
            title: row.title,
          })),
          title: params.title,
        },
      ],
      title: params.title,
    },
    { quoted }
  );
};

const sendInteractiveButtons = async (
  sock: WASocket,
  jid: string,
  params: NonNullable<CommandContext["replyButtons"]>,
  quoted?: WAMessage
) => {
  await sock.sendMessage(
    jid,
    {
      buttons: params.buttons.map((button) => ({
        buttonId: button.id,
        buttonText: { displayText: button.text },
        type: 1,
      })),
      text: params.text,
    },
    { quoted }
  );
};

const executeSlashCommand = async (
  prefix: string,
  text: string,
  baseCtx: Omit<CommandContext, "args" | "commandName" | "fullText">
): Promise<boolean> => {
  if (!text.startsWith(prefix)) {
    return false;
  }
  const parts = text.slice(prefix.length).trim().split(/\s+/u);
  const commandName = parts[0]?.toLowerCase() || "";
  const args = parts.slice(1);
  const commandContext: CommandContext = {
    ...baseCtx,
    args,
    commandName,
    fullText: text,
  };

  addAuditLog(
    "info",
    "command",
    `Slash command executed: ${prefix}${commandName}`,
    {
      args,
      jid: baseCtx.jid,
      sender: baseCtx.sender,
    }
  );

  return await dispatchCommand(commandName, commandContext);
};

const runAgentReply = async (
  sock: WASocket,
  jid: string,
  prompt: string,
  context: AgentContext,
  reply: (text: string) => Promise<void>
) => {
  await sock.presenceSubscribe(jid);
  await sock.sendPresenceUpdate("composing", jid);

  try {
    const agentResult = await runKynosAgent(prompt, context);
    await sock.sendPresenceUpdate("paused", jid);
    await reply(agentResult.reply);
  } catch (error) {
    await sock.sendPresenceUpdate("paused", jid);
    const errorMsg = error instanceof Error ? error.message : String(error);
    await reply(`Kynos Agent error: ${errorMsg}`);
  }
};

export class KynosWhatsAppBot {
  private sock: WASocket | null = null;
  private reminderCron?: { stop: () => void };
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private phase: BotStatus = "disconnected";
  private saves = Promise.resolve();

  get status(): BotStatus {
    return this.phase;
  }

  private transition(status: BotStatus, phone: string | null = null, code: string | null = null): void {
    this.phase = status;
    updateBotState({ status, phone_number: phone, pairing_code: code,
      ...(status === "connected" ? { last_connected: Date.now() } : {}) });
  }

  private retire(): void {
    ++this.generation;
    clearTimeout(this.timer);
    this.reminderCron?.stop();
    this.reminderCron = undefined;
    this.sock?.end(undefined);
    this.sock = null;
  }

  start(): Promise<void> {
    this.retire();
    return this.connect();
  }

  requestPairing(phone: string): boolean {
    if (this.phase !== "awaiting_phone" && this.phase !== "pairing_ready") return false;
    this.retire();
    void this.connect(phone);
    return true;
  }

  private async connect(phone?: string): Promise<void> {
    const generation = this.generation;
    const current = () => generation === this.generation;
    let pairPhone = phone;
    const expire = () => {
      if (!current()) return;
      this.retire();
      this.transition("awaiting_phone", pairPhone ?? null);
    };
    const retry = () => {
      this.retire();
      this.transition("reconnecting", pairPhone ?? null);
      this.timer = setTimeout(() => void this.start(), 3000);
    };
    try {
      await this.saves;
      const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
      if (!current()) return;
      if (!state.creds.account && !pairPhone) {
        const saved = getBotState();
        pairPhone = saved.status === "pairing_ready" ? (saved.phone_number ?? undefined) : undefined;
        if (!pairPhone) {
          this.transition("awaiting_phone", saved.phone_number);
          return;
        }
      }
      this.transition("connecting", pairPhone ?? null);
      if (pairPhone) this.timer = setTimeout(expire, 30_000);
      const { version } = await fetchLatestBaileysVersion();
      if (!current()) return;
      const sock = makeWASocket({ auth: state, browser: ["Kynos Bot", "Chrome", "1.0.0"],
        generateHighQualityLinkPreview: false, logger, version });
      this.sock = sock;
      sock.ev.on("creds.update", () => {
        if (current() && state.creds.account) {
          this.saves = this.saves.then(saveCreds).catch(() => {
            addAuditLog("error", "bot", "Could not save WhatsApp credentials");
          });
        }
      });
      let requested = false;
      sock.ev.on("connection.update", async (update: Partial<ConnectionState>) => {
        if (!current()) return;
        if (update.connection === "close") {
          const reason = (update.lastDisconnect?.error as Boom)?.output?.statusCode;
          if (reason === DisconnectReason.loggedOut) {
            this.retire();
            const retired = this.generation;
            this.transition("disconnected");
            this.saves = this.saves.then(() => rmSync(path.join(AUTH_DIR, "creds.json"), { force: true }));
            await this.saves;
            if (retired === this.generation) this.transition("awaiting_phone");
          } else if (!state.creds.account) expire();
          else retry();
        } else if (update.connection === "open") {
          clearTimeout(this.timer);
          this.transition("connected", sock.user?.id.split(/[:@]/u)[0] || null);
          this.startReminderWorker();
        } else if (update.isNewLogin) {
          clearTimeout(this.timer);
          this.transition("connecting");
        } else if (update.qr && pairPhone && !requested && !state.creds.account) {
          requested = true;
          try {
            const code = await sock.requestPairingCode(pairPhone);
            if (!current() || state.creds.account) return;
            clearTimeout(this.timer);
            this.transition("pairing_ready", pairPhone, code);
            this.timer = setTimeout(expire, 60_000);
          } catch {
            expire();
          }
        }
      });
      sock.ev.on("messages.upsert", async ({ messages, type }) => {
        if (!current() || type !== "notify") return;
        await Promise.all(messages.filter((msg) => msg.key && !msg.key.fromMe && msg.message)
          .map((msg) => this.handleMessage(msg)));
      });
    } catch {
      if (!current()) return;
      addAuditLog("error", "bot", "Failed to establish WhatsApp connection");
      if (pairPhone) expire();
      else retry();
    }
  }

  private async ensureMessageAccess(
    jid: string,
    sender: string,
    isGroup: boolean,
    settings: AppSettings,
    remoteJidAlt?: string
  ): Promise<boolean> {
    if (!this.sock) {
      return false;
    }
    let alternateJid = remoteJidAlt;
    if (!alternateJid && jid.endsWith("@lid")) {
      alternateJid =
        (await this.sock.signalRepository.lidMapping.getPNForLID(jid)) ??
        undefined;
    }

    const allowed = isGroup
      ? isGroupAllowed(settings.allowed_groups, jid)
      : isPrivateChatAllowed(settings.allowed_users, jid, alternateJid);

    if (!allowed && shouldSendDenial(jid)) {
      await this.sock.sendMessage(jid, {
        text: buildAccessDeniedReply(settings.owner_jid, jid, sender, isGroup),
      });
    }

    return allowed;
  }

  private async handleMessage(msg: WAMessage): Promise<void> {
    if (!this.sock || !msg.key?.remoteJid) {
      return;
    }
    const jid = msg.key.remoteJid;
    const isGroup = jid.endsWith("@g.us");
    const contextInfo = extractContextInfo(msg.message);
    const sender = msg.key.participant || jid;
    const senderName = msg.pushName || undefined;
    const settings = getSettings();
    const text = extractMessageText(msg.message);
    const prefix = settings.bot_prefix || "/";
    const isSlashCommand = text.startsWith(prefix);

    if (
      isGroup &&
      !isSlashCommand &&
      !isBotTriggered(contextInfo, this.sock.user?.id, this.sock.user?.lid)
    ) {
      return;
    }

    const hasAccess = await this.ensureMessageAccess(
      jid,
      sender,
      isGroup,
      settings,
      msg.key.remoteJidAlt
    );
    if (!hasAccess) {
      return;
    }

    const { mediaBuffer, mimetype } = await extractMedia(msg);
    const quoted = await extractQuoted(
      msg,
      this.sock.user?.id,
      this.sock.user?.lid,
      isGroup,
      sender
    );

    let groupParticipants: AgentContext["groupParticipants"];
    if (isGroup) {
      try {
        groupParticipants = await getGroupParticipants(this.sock, jid);
      } catch (error) {
        logger.warn({ error, jid }, "Failed to load group participants");
      }
    }

    const reply = async (replyText: string) => {
      if (this.sock) {
        const normalizedReply = normalizeMentionNames(
          replyText,
          groupParticipants
        );
        const mentions = findMentionedJids(normalizedReply, groupParticipants);
        await this.sock.sendMessage(
          jid,
          { mentions, text: normalizedReply },
          { quoted: msg }
        );
      }
    };

    const replyList: NonNullable<CommandContext["replyList"]> = async (
      params
    ) => {
      if (this.sock) {
        await sendInteractiveList(this.sock, jid, params, msg);
      }
    };

    const replyButtons: NonNullable<CommandContext["replyButtons"]> = async (
      params
    ) => {
      if (this.sock) {
        await sendInteractiveButtons(this.sock, jid, params, msg);
      }
    };

    const replyMedia = async (
      buffer: Buffer,
      type: "image" | "video" | "sticker" | "document",
      caption?: string
    ) => {
      if (this.sock) {
        await sendMediaMessage(this.sock, jid, buffer, type, caption, msg);
      }
    };

    const handled = await executeSlashCommand(prefix, text, {
      isGroup,
      jid,
      mediaBuffer,
      mimetype,
      quoted,
      reply,
      replyButtons,
      replyList,
      replyMedia,
      sender,
      senderName,
      settings,
    });
    if (handled) {
      return;
    }

    if (isDownloadRequest(text)) {
      const downloadUrl = findDownloadUrl(text);
      if (downloadUrl) {
        await downloadCommand.execute({
          isGroup,
          jid,
          args: [downloadUrl],
          commandName: "dl",
          fullText: text,
          mediaBuffer,
          mimetype,
          quoted,
          reply,
          replyButtons,
          replyList,
          replyMedia,
          sender,
          senderName,
          settings,
        });
        return;
      }
    }

    const currentMessage = unwrapMessage(msg.message);
    const currentIsSticker = Boolean(currentMessage?.stickerMessage);
    const prompt =
      formatUserPrompt(text, quoted) ||
      (currentIsSticker ? "[Incoming sticker]" : "");
    if (!prompt) {
      return;
    }

    const visionMedia =
      quoted?.isSticker && quoted.mediaBuffer
        ? await stickerToImage(quoted.mediaBuffer)
        : currentIsSticker && mediaBuffer
          ? await stickerToImage(mediaBuffer)
          : undefined;

    await runAgentReply(
      this.sock,
      jid,
      prompt,
      {
        groupParticipants,
        isGroup,
        jid,
        mediaBuffer: visionMedia,
        mediaMimetype: visionMedia ? "image/png" : undefined,
        sendEvent: async (event) => {
          if (this.sock) {
            await this.sock.sendMessage(jid, {
              event: {
                description: event.description,
                endDate: event.endDate,
                isCancelled: event.isCancelled,
                location: event.location,
                name: event.name,
                startDate: event.startDate,
              },
            });
          }
        },
        senderName,
      },
      reply
    );
  }

  private startReminderWorker(): void {
    this.reminderCron?.stop();

    this.reminderCron = Bun.cron("* * * * *", async () => {
      if (!this.sock) {
        return;
      }
      const due = getDueReminders();
      const tasks = due.map(async (item) => {
        try {
          if (this.sock) {
            await this.sock.sendMessage(item.jid, {
              text: item.task,
            });
            markReminderSent(item.id as number);
            addAuditLog("info", "bot", `Reminder sent to ${item.jid}`, {
              task: item.task,
            });
          }
        } catch (error) {
          logger.error({ error, item }, "Failed to deliver reminder");
        }
      });
      await Promise.all(tasks);
    });
  }

  stop(): void {
    this.retire();
    const saved = getBotState();
    this.transition(
      saved.status === "pairing_ready" ? "pairing_ready" : "disconnected",
      saved.phone_number,
      saved.pairing_code
    );
    addAuditLog("info", "bot", "WhatsApp bot daemon stopped");
  }
}
