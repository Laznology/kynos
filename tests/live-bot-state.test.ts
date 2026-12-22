import { afterEach, describe, expect, it } from "bun:test";

import { initDatabase, updateBotState } from "@kynos/db";

import { getLiveBotState } from "../apps/web/src/lib/live-bot-state";

const originalFetch = globalThis.fetch;

describe("getLiveBotState", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
    updateBotState({ status: "disconnected" });
  });

  it("only shows the pairing code while the daemon is in the pairing phase", async () => {
    updateBotState({ status: "pairing_ready", pairing_code: "ABCD-EFGH" });
    let status = "pairing_ready";
    globalThis.fetch = (() => Promise.resolve(Response.json({ status }))) as unknown as typeof fetch;

    expect((await getLiveBotState()).pairing_code).toBe("ABCD-EFGH");
    status = "connected";
    expect((await getLiveBotState()).pairing_code).toBeNull();
  });

  it("hides a persisted pairing code when the bot service is unreachable", async () => {
    initDatabase();
    updateBotState({
      pairing_code: "ABCD-EFGH",
      phone_number: "62811111",
      status: "pairing_ready",
    });
    globalThis.fetch = (() =>
      Promise.reject(new Error("offline"))) as unknown as typeof fetch;

    expect(await getLiveBotState()).toMatchObject({
      pairing_code: null,
      phone_number: null,
      status: "disconnected",
    });
  });
});
