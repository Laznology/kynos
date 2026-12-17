import {
  getAllReminders,
  getAllUserFacts,
  getAuditLogs,
  getSettings,
  getSkills,
} from "@kynos/db";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

import { verifySessionToken } from "./auth";
import { getLiveBotState } from "./live-bot-state";
import type { DashboardData } from "./server-api";

export const getDashboardDataFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<DashboardData> => {
    const cookie = getRequestHeader("cookie");
    let token: string | null = null;
    if (cookie) {
      for (const part of cookie.split(/;\s*/u)) {
        const eq = part.indexOf("=");
        if (eq === -1) {
          continue;
        }
        if (part.slice(0, eq) === "kynos_session") {
          token = part.slice(eq + 1);
          break;
        }
      }
    }

    if (!token || !verifySessionToken(token)) {
      throw new Error("UNAUTHORIZED");
    }

    return Promise.resolve({
      logs: getAuditLogs(20),
      memories: getAllUserFacts(),
      reminders: getAllReminders(100),
      settings: getSettings(),
      skills: getSkills(),
      state: await getLiveBotState(),
    });
  }
);
