import { getBotState } from "@kynos/db";

export const botEndpoint = () => process.env.KYNOS_BOT_URL || "http://127.0.0.1:3001";

export const getLiveBotState = async () => {
  const liveStatus = await fetch(`${botEndpoint()}/api/bot/status`, {
    cache: "no-store",
    signal: AbortSignal.timeout(1500),
  }).then(async (response) => {
    if (!response.ok) return null;
    const payload = await response.json() as { status?: string };
    return payload.status;
  }).catch(() => null);
  const state = getBotState();
  if (liveStatus === state.status) return state;
  return { ...state, status: liveStatus ? "connecting" as const : "disconnected" as const, phone_number: null, pairing_code: null };
};
