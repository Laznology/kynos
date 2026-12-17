import { afterEach, describe, expect, it } from "bun:test";

import { initDatabase, updateBotState } from "@kynos/db";

import { getLiveBotState } from "../apps/web/src/lib/live-bot-state";

const originalFetch = globalThis.fetch;

describe("getLiveBotState", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
    updateBotState({ status: "disconnected" });
  });

  it("keeps persisted pairing state when the bot service is unreachable", async () => {
    initDatabase();
    updateBotState({
      pairing_code: "ABCD-EFGH",
      phone_number: "62811111",
      status: "pairing_ready",
    });
    globalThis.fetch = (() =>
      Promise.reject(new Error("offline"))) as unknown as typeof fetch;

    expect(await getLiveBotState()).toMatchObject({
      pairing_code: "ABCD-EFGH",
      phone_number: "62811111",
      status: "pairing_ready",
    });
  });
});
