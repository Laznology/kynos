import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type {
  AIProvider,
  AppSettings,
  AuditLog,
  BotState,
  BotStatus,
  ChatMessage,
  ReasoningEffort,
  Reminder,
  SkillRecord,
  UserFact,
} from "@kynos/shared";
import {
  AVAILABLE_TOOLS,
  DEFAULT_SYSTEM_PROMPT,
  normalizeMaxOutputTokens,
  normalizeUserJid,
} from "@kynos/shared";
import { destr } from "destr";
import { and, asc, desc, eq, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sqlite";

import * as schema from "./schema";

export {
  settingsTable,
  botStateTable,
  chatMemoryTable,
  userFactsTable,
  remindersTable,
  auditLogsTable,
  skillsTable,
} from "./schema";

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

const getDbPath = (): string => {
  if (process.env.KYNOS_DB_PATH) {
    return process.env.KYNOS_DB_PATH;
  }
  const baseDir =
    process.env.KYNOS_DATA_DIR ||
    path.join(findWorkspaceRoot(process.cwd()), "data");
  mkdirSync(baseDir, { recursive: true });
  const filename =
    process.env.NODE_ENV === "test" ? "kynos.test.sqlite" : "kynos.sqlite";
  return path.join(baseDir, filename);
};

const DB_PATH = getDbPath();
export const sqlite = new Database(DB_PATH, { create: true });
sqlite.exec("PRAGMA journal_mode = WAL;");
sqlite.exec("PRAGMA foreign_keys = ON;");

export const db = drizzle(sqlite, { schema });

let initialized = false;

const TOOL_IDS = AVAILABLE_TOOLS.map((t) => t.id);

export const DATABASE_SNAPSHOT_VERSION = 1;

export interface DatabaseSnapshot {
  exportedAt: string;
  tables: {
    auditLogs: Array<Record<string, unknown>>;
    botState: Array<Record<string, unknown>>;
    chatMemory: Array<Record<string, unknown>>;
    reminders: Array<Record<string, unknown>>;
    settings: Array<Record<string, unknown>>;
    skills: Array<Record<string, unknown>>;
    userFacts: Array<Record<string, unknown>>;
  };
  version: number;
}

const tableRows = (table: string): Array<Record<string, unknown>> =>
  sqlite.query(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;

const normalizeStatus = (status: unknown, pairingCode?: unknown): BotStatus => {
  switch (status) {
    case "connected":
    case "connecting":
    case "reconnecting":
    case "awaiting_phone":
      return status;
    case "pairing_ready":
      return pairingCode ? "pairing_ready" : "awaiting_phone";
    case "qr_ready":
      return "awaiting_phone";
    default:
      return "disconnected";
  }
};

export const exportDatabaseSnapshot = (): DatabaseSnapshot => {
  const state = getBotState();
  return {
    exportedAt: new Date().toISOString(),
    tables: {
      auditLogs: tableRows("audit_logs"),
      botState: [{ ...state, pairing_code: null, status: normalizeStatus(state.status) }],
      chatMemory: tableRows("chat_memory"),
      reminders: tableRows("reminders"),
      settings: tableRows("settings"),
      skills: tableRows("skills"),
      userFacts: tableRows("user_facts"),
    },
    version: DATABASE_SNAPSHOT_VERSION,
  };
};

const snapshotRows = (
  value: unknown,
  table: keyof DatabaseSnapshot["tables"]
): Array<Record<string, unknown>> => {
  if (!Array.isArray(value) || value.some((row) => !row || typeof row !== "object")) {
    throw new Error(`Snapshot table "${table}" is invalid.`);
  }
  return value as Array<Record<string, unknown>>;
};

const requiredString = (row: Record<string, unknown>, key: string): string => {
  if (typeof row[key] !== "string") {
    throw new Error(`Snapshot field "${key}" is invalid.`);
  }
  return row[key] as string;
};

const requiredNumber = (row: Record<string, unknown>, key: string): number => {
  if (typeof row[key] !== "number" || !Number.isFinite(row[key])) {
    throw new Error(`Snapshot field "${key}" is invalid.`);
  }
  return row[key] as number;
};

export const importDatabaseSnapshot = (snapshot: unknown): void => {
  if (!snapshot || typeof snapshot !== "object") {
    throw new Error("Database snapshot must be an object.");
  }
  const data = snapshot as Partial<DatabaseSnapshot>;
  if (data.version !== DATABASE_SNAPSHOT_VERSION || !data.tables) {
    throw new Error(`Unsupported database snapshot version. Expected ${DATABASE_SNAPSHOT_VERSION}.`);
  }

  const settings = snapshotRows(data.tables.settings, "settings");
  const botState = snapshotRows(data.tables.botState, "botState");
  const chatMemory = snapshotRows(data.tables.chatMemory, "chatMemory");
  const userFacts = snapshotRows(data.tables.userFacts, "userFacts");
  const reminders = snapshotRows(data.tables.reminders, "reminders");
  const auditLogs = snapshotRows(data.tables.auditLogs, "auditLogs");
  const skills = snapshotRows(data.tables.skills, "skills");

  for (const row of settings) {
    requiredString(row, "key");
    requiredString(row, "value");
    requiredNumber(row, "updated_at");
  }
  if (botState.length !== 1 || requiredNumber(botState[0] ?? {}, "id") !== 1) {
    throw new Error("Snapshot bot state must contain only id=1.");
  }
  for (const row of chatMemory) {
    requiredNumber(row, "id");
    requiredString(row, "jid");
    requiredString(row, "role");
    requiredString(row, "content");
    requiredNumber(row, "created_at");
  }
  for (const row of userFacts) {
    requiredNumber(row, "id");
    requiredString(row, "jid");
    requiredString(row, "fact");
    requiredNumber(row, "created_at");
  }
  for (const row of reminders) {
    requiredNumber(row, "id");
    requiredString(row, "jid");
    requiredString(row, "task");
    requiredNumber(row, "remind_at");
    requiredString(row, "status");
    requiredNumber(row, "created_at");
  }
  for (const row of auditLogs) {
    requiredNumber(row, "id");
    requiredString(row, "level");
    requiredString(row, "category");
    requiredString(row, "message");
    requiredNumber(row, "created_at");
  }
  for (const row of skills) {
    requiredNumber(row, "id");
    requiredString(row, "name");
    requiredString(row, "description");
    requiredString(row, "body");
    requiredNumber(row, "created_at");
    requiredNumber(row, "updated_at");
  }

  const tables = [
    "settings",
    "bot_state",
    "chat_memory",
    "user_facts",
    "reminders",
    "audit_logs",
    "skills",
  ];
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    for (const table of tables) {
      sqlite.exec(`DELETE FROM ${table}`);
    }

    const insertRows = (
      table: string,
      rows: Array<Record<string, unknown>>,
      allowedColumns: string[]
    ) => {
      for (const row of rows) {
        const columns = Object.keys(row);
        if (columns.some((column) => !allowedColumns.includes(column))) {
          throw new Error(`Snapshot columns for "${table}" are invalid.`);
        }
        const placeholders = columns.map((_, index) => `$value${index}`).join(", ");
        const query = sqlite.query(
          `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`
        );
        query.run(
          Object.fromEntries(
            columns.map((column, index) => [`$value${index}`, row[column]])
          )
        );
      }
    };

    insertRows("settings", settings, ["key", "value", "updated_at"]);
    const sanitizedState = botState.map(({ qr_code, pairing_code, ...row }) => ({
      ...row,
      status: normalizeStatus(row.status),
    }));
    insertRows("bot_state", sanitizedState, [
      "id",
      "status",
      "phone_number",
      "last_connected",
      "updated_at",
    ]);
    insertRows("chat_memory", chatMemory, [
      "id",
      "jid",
      "role",
      "content",
      "thoughts",
      "tool_calls",
      "tool_call_id",
      "created_at",
    ]);
    insertRows("user_facts", userFacts, [
      "id",
      "jid",
      "fact",
      "category",
      "created_at",
    ]);
    insertRows("reminders", reminders, [
      "id",
      "jid",
      "task",
      "remind_at",
      "status",
      "created_at",
    ]);
    insertRows("audit_logs", auditLogs, [
      "id",
      "level",
      "category",
      "message",
      "metadata",
      "created_at",
    ]);
    insertRows("skills", skills, [
      "id",
      "name",
      "description",
      "body",
      "version",
      "enabled",
      "source",
      "created_at",
      "updated_at",
    ]);
    sqlite.exec("COMMIT");
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
};

export const initDatabase = (): void => {
  if (initialized) {
    return;
  }

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bot_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      status TEXT NOT NULL DEFAULT 'disconnected',
      pairing_code TEXT,
      phone_number TEXT,
      last_connected INTEGER,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jid TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      thoughts TEXT,
      tool_calls TEXT,
      tool_call_id TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_memory_jid ON chat_memory(jid, created_at);

    CREATE TABLE IF NOT EXISTS user_facts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jid TEXT NOT NULL,
      fact TEXT NOT NULL,
      category TEXT DEFAULT 'general',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_user_facts_jid ON user_facts(jid);

    CREATE TABLE IF NOT EXISTS reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jid TEXT NOT NULL,
      task TEXT NOT NULL,
      remind_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_reminders_status ON reminders(status, remind_at);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL,
      category TEXT NOT NULL,
      message TEXT NOT NULL,
      metadata TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS skills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      body TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      enabled INTEGER NOT NULL DEFAULT 1,
      source TEXT NOT NULL DEFAULT 'agent',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_skills_name ON skills(name);
  `);

  const existingState = db
    .select()
    .from(schema.botStateTable)
    .where(eq(schema.botStateTable.id, 1))
    .get();

  if (!existingState) {
    db.insert(schema.botStateTable)
      .values({
        id: 1,
        lastConnected: null,
        pairingCode: null,
        phoneNumber: null,
        status: "disconnected",
        updatedAt: Date.now(),
      })
      .run();
  }

  const defaults: Record<string, string> = {
    ai_api_key: "",
    ai_base_url: "https://openrouter.ai/api/v1",
    ai_max_tokens: "2048",
    ai_model: "nousresearch/hermes-3-llama-3.1-70b",
    ai_provider: "openrouter",
    ai_reasoning_effort: "medium",
    ai_system_prompt: DEFAULT_SYSTEM_PROMPT,
    ai_temperature: "0.7",
    allowed_groups: "[]",
    allowed_users: "[]",
    bot_prefix: "/",
    owner_jid: JSON.stringify("@ilazer"),
    sticker_pack_author: "Kynos Bot",
    sticker_pack_name: "Kynos",
    tavily_api_key: "",
    tools_enabled: JSON.stringify(TOOL_IDS),
  };

  const now = Date.now();
  for (const [key, val] of Object.entries(defaults)) {
    const existing = db
      .select()
      .from(schema.settingsTable)
      .where(eq(schema.settingsTable.key, key))
      .get();

    if (!existing) {
      db.insert(schema.settingsTable)
        .values({ key, updatedAt: now, value: val })
        .run();
    }
  }

  initialized = true;
};

const parseProvider = (val: string | undefined): AIProvider => {
  if (
    val === "openai" ||
    val === "groq" ||
    val === "ollama" ||
    val === "custom"
  ) {
    return val;
  }
  return "openrouter";
};

const parseReasoningEffort = (val: string | undefined): ReasoningEffort => {
  if (val === "low" || val === "high") {
    return val;
  }
  return "medium";
};

const parseAllowedGroups = (val: unknown): string[] =>
  Array.isArray(val)
    ? [...new Set(val.map(String))].filter((s) => s.endsWith("@g.us"))
    : [];

const parseAllowedUsers = (val: unknown): string[] =>
  Array.isArray(val)
    ? [...new Set(val.map(normalizeUserJid))].filter((s): s is string => !!s)
    : [];

const parseToolsEnabled = (val: unknown): string[] =>
  Array.isArray(val)
    ? [...new Set(val.map(String))].filter((s) =>
        (TOOL_IDS as readonly string[]).includes(s)
      )
    : [...TOOL_IDS];

const SCALAR_DEFAULTS = {
  ai_api_key: "",
  ai_base_url: "https://openrouter.ai/api/v1",
  ai_max_tokens: 2048,
  ai_model: "nousresearch/hermes-3-llama-3.1-70b",
  ai_provider: "openrouter",
  ai_reasoning_effort: "medium",
  ai_system_prompt: DEFAULT_SYSTEM_PROMPT,
  ai_temperature: 0.7,
  bot_prefix: "/",
  owner_jid: "@ilazer",
  sticker_pack_author: "Kynos Bot",
  sticker_pack_name: "Kynos",
  tavily_api_key: "",
};

const scalar = (
  map: Record<string, unknown>,
  key: keyof typeof SCALAR_DEFAULTS
) => (map[key] === undefined ? SCALAR_DEFAULTS[key] : map[key]);

export const getSettings = (): AppSettings => {
  initDatabase();
  const rows = db.select().from(schema.settingsTable).all();
  const map: Record<string, unknown> = {};
  for (const r of rows) {
    map[r.key] = destr(r.value);
  }

  return {
    ai_api_key: String(scalar(map, "ai_api_key")),
    ai_base_url: String(scalar(map, "ai_base_url")),
    ai_max_tokens: normalizeMaxOutputTokens(scalar(map, "ai_max_tokens")),
    ai_model: String(scalar(map, "ai_model")),
    ai_provider: parseProvider(String(scalar(map, "ai_provider"))),
    ai_reasoning_effort: parseReasoningEffort(
      String(scalar(map, "ai_reasoning_effort"))
    ),
    ai_system_prompt: String(scalar(map, "ai_system_prompt")),
    ai_temperature: Number(scalar(map, "ai_temperature")),
    allowed_groups: parseAllowedGroups(map.allowed_groups),
    allowed_users: parseAllowedUsers(map.allowed_users),
    bot_prefix: String(scalar(map, "bot_prefix")),
    owner_jid: String(scalar(map, "owner_jid")),
    sticker_pack_author: String(scalar(map, "sticker_pack_author")),
    sticker_pack_name: String(scalar(map, "sticker_pack_name")),
    tavily_api_key: String(scalar(map, "tavily_api_key")),
    tools_enabled: parseToolsEnabled(map.tools_enabled),
  };
};

export const updateSettings = (partial: Partial<AppSettings>): AppSettings => {
  initDatabase();
  const now = Date.now();

  for (const [k, v] of Object.entries(partial)) {
    if (v !== undefined) {
      const normalizedValue =
        k === "ai_max_tokens" ? normalizeMaxOutputTokens(v) : v;
      const valStr =
        typeof normalizedValue === "object"
          ? JSON.stringify(normalizedValue)
          : String(normalizedValue);
      db.insert(schema.settingsTable)
        .values({ key: k, updatedAt: now, value: valStr })
        .onConflictDoUpdate({
          set: { updatedAt: now, value: valStr },
          target: schema.settingsTable.key,
        })
        .run();
    }
  }

  return getSettings();
};

export const getBotState = (): BotState => {
  initDatabase();
  const row = db
    .select()
    .from(schema.botStateTable)
    .where(eq(schema.botStateTable.id, 1))
    .get();

  if (!row) {
    return {
      id: 1,
      last_connected: null,
      pairing_code: null,
      phone_number: null,
      status: "disconnected",
      updated_at: Date.now(),
    };
  }
  const status = normalizeStatus(row.status, row.pairingCode);
  return {
    id: row.id,
    last_connected: row.lastConnected,
    pairing_code: status === "pairing_ready" ? row.pairingCode : null,
    phone_number: row.phoneNumber,
    status,
    updated_at: row.updatedAt,
  };
};

export const updateBotState = (
  partial: Partial<Omit<BotState, "id">>
): BotState => {
  initDatabase();
  const current = getBotState();
  const updated: BotState = {
    ...current,
    ...partial,
    updated_at: Date.now(),
  };

  updated.status = normalizeStatus(updated.status, updated.pairing_code);
  if (updated.status !== "pairing_ready") updated.pairing_code = null;

  db.update(schema.botStateTable)
    .set({
      lastConnected: updated.last_connected,
      pairingCode: updated.pairing_code,
      phoneNumber: updated.phone_number,
      status: updated.status,
      updatedAt: updated.updated_at,
    })
    .where(eq(schema.botStateTable.id, 1))
    .run();

  return updated;
};

export const getChatHistory = (jid: string, limit = 15): ChatMessage[] => {
  initDatabase();
  const rows = db
    .select()
    .from(schema.chatMemoryTable)
    .where(eq(schema.chatMemoryTable.jid, jid))
    .orderBy(desc(schema.chatMemoryTable.createdAt))
    .limit(limit)
    .all();

  return rows.toReversed().map((r) => ({
    content: r.content,
    created_at: r.createdAt,
    id: r.id,
    jid: r.jid,
    role: (r.role as ChatMessage["role"]) || "user",
    thoughts: r.thoughts,
    tool_call_id: r.toolCallId,
    tool_calls: r.toolCalls,
  }));
};

export const addChatMessage = (
  msg: Omit<ChatMessage, "id" | "created_at"> & { created_at?: number }
): ChatMessage => {
  initDatabase();
  const createdAt = msg.created_at || Date.now();
  const inserted = db
    .insert(schema.chatMemoryTable)
    .values({
      content: msg.content,
      createdAt,
      jid: msg.jid,
      role: msg.role,
      thoughts: msg.thoughts || null,
      toolCallId: msg.tool_call_id || null,
      toolCalls: msg.tool_calls || null,
    })
    .returning()
    .get();

  return {
    ...msg,
    created_at: createdAt,
    id: inserted.id,
  };
};

export const clearChatHistory = (jid: string): void => {
  initDatabase();
  db.delete(schema.chatMemoryTable)
    .where(eq(schema.chatMemoryTable.jid, jid))
    .run();
};

export const getUserFacts = (jid: string): UserFact[] => {
  initDatabase();
  const rows = db
    .select()
    .from(schema.userFactsTable)
    .where(eq(schema.userFactsTable.jid, jid))
    .orderBy(asc(schema.userFactsTable.createdAt))
    .all();

  return rows.map((r) => ({
    category: r.category,
    created_at: r.createdAt,
    fact: r.fact,
    id: r.id,
    jid: r.jid,
  }));
};

export const getAllUserFacts = (): UserFact[] => {
  initDatabase();
  const rows = db
    .select()
    .from(schema.userFactsTable)
    .orderBy(desc(schema.userFactsTable.createdAt))
    .all();

  return rows.map((r) => ({
    category: r.category,
    created_at: r.createdAt,
    fact: r.fact,
    id: r.id,
    jid: r.jid,
  }));
};

export const addUserFact = (
  jid: string,
  fact: string,
  category = "general"
): UserFact => {
  initDatabase();
  const now = Date.now();
  const inserted = db
    .insert(schema.userFactsTable)
    .values({
      category,
      createdAt: now,
      fact,
      jid,
    })
    .returning()
    .get();

  return {
    category,
    created_at: now,
    fact,
    id: inserted.id,
    jid,
  };
};

export const deleteUserFact = (id: number): void => {
  initDatabase();
  db.delete(schema.userFactsTable)
    .where(eq(schema.userFactsTable.id, id))
    .run();
};

export const deleteUserFactByJid = (id: number, jid: string): boolean => {
  initDatabase();
  const deleted = db
    .delete(schema.userFactsTable)
    .where(
      and(eq(schema.userFactsTable.id, id), eq(schema.userFactsTable.jid, jid))
    )
    .returning()
    .get();
  return Boolean(deleted);
};

export const deleteUserFactsByJid = (jid: string): void => {
  initDatabase();
  db.delete(schema.userFactsTable)
    .where(eq(schema.userFactsTable.jid, jid))
    .run();
};

export const updateUserFact = (
  id: number,
  fact: string,
  category = "general"
): UserFact | null => {
  initDatabase();
  const updated = db
    .update(schema.userFactsTable)
    .set({ category, fact })
    .where(eq(schema.userFactsTable.id, id))
    .returning()
    .get();

  if (!updated) {
    return null;
  }
  return {
    category: updated.category,
    created_at: updated.createdAt,
    fact: updated.fact,
    id: updated.id,
    jid: updated.jid,
  };
};

export const addReminder = (
  jid: string,
  task: string,
  remindAt: number
): Reminder => {
  initDatabase();
  const now = Date.now();
  const inserted = db
    .insert(schema.remindersTable)
    .values({
      createdAt: now,
      jid,
      remindAt,
      status: "pending",
      task,
    })
    .returning()
    .get();

  return {
    created_at: now,
    id: inserted.id,
    jid,
    remind_at: remindAt,
    status: "pending",
    task,
  };
};

export const getDueReminders = (): Reminder[] => {
  initDatabase();
  const now = Date.now();
  const rows = db
    .select()
    .from(schema.remindersTable)
    .where(lte(schema.remindersTable.remindAt, now))
    .orderBy(asc(schema.remindersTable.remindAt))
    .all();

  return rows
    .filter((r) => r.status === "pending")
    .map((r) => ({
      created_at: r.createdAt,
      id: r.id,
      jid: r.jid,
      remind_at: r.remindAt,
      status: (r.status as Reminder["status"]) || "pending",
      task: r.task,
    }));
};

export const markReminderSent = (id: number): void => {
  initDatabase();
  db.update(schema.remindersTable)
    .set({ status: "sent" })
    .where(eq(schema.remindersTable.id, id))
    .run();
};

export const getAllReminders = (limit = 100): Reminder[] => {
  initDatabase();
  const rows = db
    .select()
    .from(schema.remindersTable)
    .orderBy(desc(schema.remindersTable.createdAt))
    .limit(limit)
    .all();

  return rows.map((r) => ({
    created_at: r.createdAt,
    id: r.id,
    jid: r.jid,
    remind_at: r.remindAt,
    status: (r.status as Reminder["status"]) || "pending",
    task: r.task,
  }));
};

export const getRemindersByJid = (jid: string, limit = 100): Reminder[] => {
  initDatabase();
  const rows = db
    .select()
    .from(schema.remindersTable)
    .where(eq(schema.remindersTable.jid, jid))
    .orderBy(desc(schema.remindersTable.createdAt))
    .limit(limit)
    .all();

  return rows.map((r) => ({
    created_at: r.createdAt,
    id: r.id,
    jid: r.jid,
    remind_at: r.remindAt,
    status: (r.status as Reminder["status"]) || "pending",
    task: r.task,
  }));
};

export const updateReminderStatus = (
  id: number,
  status: Reminder["status"]
): Reminder | null => {
  initDatabase();
  const updated = db
    .update(schema.remindersTable)
    .set({ status })
    .where(eq(schema.remindersTable.id, id))
    .returning()
    .get();

  if (!updated) {
    return null;
  }
  return {
    created_at: updated.createdAt,
    id: updated.id,
    jid: updated.jid,
    remind_at: updated.remindAt,
    status: (updated.status as Reminder["status"]) || "pending",
    task: updated.task,
  };
};

export const updateReminderStatusByJid = (
  id: number,
  jid: string,
  status: Reminder["status"]
): Reminder | null => {
  initDatabase();
  const updated = db
    .update(schema.remindersTable)
    .set({ status })
    .where(
      and(eq(schema.remindersTable.id, id), eq(schema.remindersTable.jid, jid))
    )
    .returning()
    .get();

  if (!updated) {
    return null;
  }
  return {
    created_at: updated.createdAt,
    id: updated.id,
    jid: updated.jid,
    remind_at: updated.remindAt,
    status: (updated.status as Reminder["status"]) || "pending",
    task: updated.task,
  };
};

export const updateReminder = (
  id: number,
  fields: { remindAt?: number; status?: Reminder["status"]; task?: string }
): Reminder | null => {
  initDatabase();
  const updateValues: Record<string, unknown> = {};
  if (fields.task !== undefined) {
    updateValues.task = fields.task;
  }
  if (fields.remindAt !== undefined) {
    updateValues.remindAt = fields.remindAt;
  }
  if (fields.status !== undefined) {
    updateValues.status = fields.status;
  }

  const updated = db
    .update(schema.remindersTable)
    .set(updateValues)
    .where(eq(schema.remindersTable.id, id))
    .returning()
    .get();

  if (!updated) {
    return null;
  }
  return {
    created_at: updated.createdAt,
    id: updated.id,
    jid: updated.jid,
    remind_at: updated.remindAt,
    status: (updated.status as Reminder["status"]) || "pending",
    task: updated.task,
  };
};

export const deleteReminder = (id: number): void => {
  initDatabase();
  db.delete(schema.remindersTable)
    .where(eq(schema.remindersTable.id, id))
    .run();
};

export const addAuditLog = (
  level: "info" | "warn" | "error",
  category: "bot" | "agent" | "command" | "media" | "system",
  message: string,
  metadata?: unknown
): AuditLog => {
  initDatabase();
  const now = Date.now();
  const metaStr = metadata ? JSON.stringify(metadata) : null;
  const inserted = db
    .insert(schema.auditLogsTable)
    .values({
      category,
      createdAt: now,
      level,
      message,
      metadata: metaStr,
    })
    .returning()
    .get();

  return {
    category,
    created_at: now,
    id: inserted.id,
    level,
    message,
    metadata: metaStr,
  };
};

export const getAuditLogs = (limit = 50): AuditLog[] => {
  initDatabase();
  const rows = db
    .select()
    .from(schema.auditLogsTable)
    .orderBy(desc(schema.auditLogsTable.createdAt))
    .limit(limit)
    .all();

  return rows.map((r) => ({
    category: (r.category as AuditLog["category"]) || "system",
    created_at: r.createdAt,
    id: r.id,
    level: (r.level as AuditLog["level"]) || "info",
    message: r.message,
    metadata: r.metadata,
  }));
};

export const getSkills = (onlyEnabled = false): SkillRecord[] => {
  initDatabase();
  const query = db
    .select()
    .from(schema.skillsTable)
    .orderBy(desc(schema.skillsTable.updatedAt));

  const rows = query.all();

  return rows
    .filter((r) => (onlyEnabled ? r.enabled === 1 : true))
    .map((r) => ({
      body: r.body,
      createdAt: r.createdAt,
      description: r.description,
      enabled: r.enabled === 1,
      id: r.id,
      name: r.name,
      source: (r.source as "agent" | "user") || "agent",
      updatedAt: r.updatedAt,
      version: r.version,
    }));
};

export const getSkillByName = (name: string): SkillRecord | null => {
  initDatabase();
  const row = db
    .select()
    .from(schema.skillsTable)
    .where(eq(schema.skillsTable.name, name))
    .get();

  if (!row) {
    return null;
  }

  return {
    body: row.body,
    createdAt: row.createdAt,
    description: row.description,
    enabled: row.enabled === 1,
    id: row.id,
    name: row.name,
    source: (row.source as "agent" | "user") || "agent",
    updatedAt: row.updatedAt,
    version: row.version,
  };
};

export const createSkill = (params: {
  name: string;
  description: string;
  body: string;
  source?: "agent" | "user";
}): SkillRecord => {
  initDatabase();
  const now = Date.now();
  const cleanName = params.name
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9_-]/gu, "-");

  const existing = getSkillByName(cleanName);
  if (existing) {
    throw new Error(
      `Skill '${cleanName}' already exists. Use action 'update' or 'patch'.`
    );
  }

  const inserted = db
    .insert(schema.skillsTable)
    .values({
      body: params.body.trim(),
      createdAt: now,
      description: params.description.trim(),
      enabled: 1,
      name: cleanName,
      source: params.source || "agent",
      updatedAt: now,
      version: 1,
    })
    .returning()
    .get();

  return {
    body: inserted.body,
    createdAt: inserted.createdAt,
    description: inserted.description,
    enabled: inserted.enabled === 1,
    id: inserted.id,
    name: inserted.name,
    source: (inserted.source as "agent" | "user") || "agent",
    updatedAt: inserted.updatedAt,
    version: inserted.version,
  };
};

export const updateSkill = (params: {
  name: string;
  description?: string;
  body: string;
}): SkillRecord => {
  initDatabase();
  const cleanName = params.name.trim().toLowerCase();
  const existing = getSkillByName(cleanName);
  if (!existing) {
    throw new Error(`Skill '${cleanName}' does not exist.`);
  }

  const now = Date.now();
  const newVersion = existing.version + 1;
  const newDesc = params.description?.trim() || existing.description;

  db.update(schema.skillsTable)
    .set({
      body: params.body.trim(),
      description: newDesc,
      updatedAt: now,
      version: newVersion,
    })
    .where(eq(schema.skillsTable.name, cleanName))
    .run();

  return {
    ...existing,
    body: params.body.trim(),
    description: newDesc,
    updatedAt: now,
    version: newVersion,
  };
};

export const patchSkill = (name: string, appendBody: string): SkillRecord => {
  initDatabase();
  const cleanName = name.trim().toLowerCase();
  const existing = getSkillByName(cleanName);
  if (!existing) {
    throw new Error(`Skill '${cleanName}' does not exist.`);
  }

  const now = Date.now();
  const newBody = `${existing.body}\n\n${appendBody.trim()}`;
  const newVersion = existing.version + 1;

  db.update(schema.skillsTable)
    .set({
      body: newBody,
      updatedAt: now,
      version: newVersion,
    })
    .where(eq(schema.skillsTable.name, cleanName))
    .run();

  return {
    ...existing,
    body: newBody,
    updatedAt: now,
    version: newVersion,
  };
};

export const deleteSkill = (name: string): boolean => {
  initDatabase();
  const cleanName = name.trim().toLowerCase();
  const deleted = db
    .delete(schema.skillsTable)
    .where(eq(schema.skillsTable.name, cleanName))
    .returning()
    .all();

  return deleted.length > 0;
};

export const toggleSkill = (name: string, enabled: boolean): SkillRecord => {
  initDatabase();
  const cleanName = name.trim().toLowerCase();
  const existing = getSkillByName(cleanName);
  if (!existing) {
    throw new Error(`Skill '${cleanName}' does not exist.`);
  }

  const now = Date.now();
  db.update(schema.skillsTable)
    .set({
      enabled: enabled ? 1 : 0,
      updatedAt: now,
    })
    .where(eq(schema.skillsTable.name, cleanName))
    .run();

  return {
    ...existing,
    enabled,
    updatedAt: now,
  };
};
