import { normalizePairingPhone } from "@kynos/shared";

import type { KynosWhatsAppBot } from "./bot";

export const startBotInternalServer = (bot: KynosWhatsAppBot, port = 3001) =>
  Bun.serve({
    hostname: process.env.KYNOS_BOT_HOST || "127.0.0.1",
    port,
    async fetch(req) {
      const { pathname } = new URL(req.url);
      if (pathname === "/api/bot/status" && req.method === "GET") {
        return Response.json({ status: bot.status }, { headers: { "Cache-Control": "no-store" } });
      }
      if (req.method === "POST" && !req.headers.has("origin")) {
        if (pathname === "/api/bot/pair") {
          const body = await req.json().catch(() => null);
          const phone = normalizePairingPhone(body?.phone);
          if (!phone) return Response.json({ error: "Invalid international phone number." }, { status: 400 });
          if (!bot.requestPairing(phone)) return Response.json({ error: "Bot is not awaiting pairing." }, { status: 409 });
          return Response.json({ ok: true });
        }
        if (pathname === "/api/bot/restart") {
          void bot.start();
          return Response.json({ success: true });
        }
        if (pathname === "/api/bot/stop") {
          bot.stop();
          return Response.json({ success: true });
        }
      }
      return new Response("Not Found", { status: 404 });
    },
  });
