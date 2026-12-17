import { getBotState } from "@kynos/db";

export const botEndpoint = () => process.env.KYNOS_BOT_URL || "http://127.0.0.1:3001";

export const getLiveBotState = async () => {
  try {
    const response = await fetch(`${botEndpoint()}/api/bot/status`, { signal: AbortSignal.timeout(1500), cache: "no-store" });
    if (response.ok) {
      await response.text();
      return getBotState();
    }
  } catch {
    // The process may have stopped before it could update SQLite.
  }
  return getBotState();
};
