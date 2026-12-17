export type BotStatus =
  | "disconnected"
  | "connecting"
  | "connected"
  | "awaiting_phone"
  | "pairing_ready"
  | "reconnecting";

export const normalizePairingPhone = (phone: unknown): string | null => {
  if (typeof phone !== "string") return null;
  const digits = phone.trim().replace(/[ ()-]/g, "").replace(/^\+/, "");
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
};

export interface BotState {
  id: number;
  status: BotStatus;
  pairing_code: string | null;
  phone_number: string | null;
  last_connected: number | null;
  updated_at: number;
}

export type AIProvider = "openrouter" | "openai" | "groq" | "ollama" | "custom";
export type ReasoningEffort = "low" | "medium" | "high";

export interface AppSettings {
  ai_provider: AIProvider;
  ai_model: string;
  ai_api_key: string;
  ai_base_url: string;
  ai_temperature: number;
  ai_max_tokens: number;
  ai_reasoning_effort: ReasoningEffort;
  ai_system_prompt: string;
  bot_prefix: string;
  allowed_groups: string[];
  allowed_users: string[];
  owner_jid: string;
  sticker_pack_name: string;
  sticker_pack_author: string;
  tavily_api_key: string;
  tools_enabled: string[];
}

export const normalizeMaxOutputTokens = (value: unknown): number => {
  const raw = String(value ?? "").trim();
  const groupedThousands = raw.match(/^(?<head>\d{1,3})\.(?<tail>\d{3})$/u);
  const parsed = groupedThousands
    ? Number(`${groupedThousands.groups?.head}${groupedThousands.groups?.tail}`)
    : Number(value);

  if (!Number.isFinite(parsed) || parsed < 1) {
    return 2048;
  }
  return Math.min(1_000_000, Math.trunc(parsed));
};

export interface ChatMessage {
  id?: number;
  jid: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  thoughts?: string | null;
  tool_calls?: string | null;
  tool_call_id?: string | null;
  created_at: number;
}

export interface UserFact {
  id?: number;
  jid: string;
  fact: string;
  category: string;
  created_at: number;
}

export interface Reminder {
  id?: number;
  jid: string;
  task: string;
  remind_at: number;
  status: "pending" | "sent" | "cancelled";
  created_at: number;
}

export interface AuditLog {
  id: number;
  level: "info" | "warn" | "error";
  category: "bot" | "agent" | "command" | "media" | "system";
  message: string;
  metadata?: string | null;
  created_at: number;
}

export interface SkillRecord {
  id: number;
  name: string;
  description: string;
  body: string;
  version: number;
  enabled: boolean;
  source: "agent" | "user";
  createdAt: number;
  updatedAt: number;
}

export interface ToolExecutionResult {
  tool: string;
  input: Record<string, unknown>;
  output: string;
  success: boolean;
  error?: string;
}

export interface KynosAgentResponse {
  content: string;
  thoughts?: string;
  toolCalls?: {
    name: string;
    arguments: Record<string, unknown>;
    result?: string;
  }[];
}

export const AI_MODEL_PRESETS = [
  {
    description:
      "Open-weights reasoning model with multi-step tool capability.",
    id: "nousresearch/hermes-3-llama-3.1-70b",
    name: "Hermes 3 Llama 3.1 70B",
    provider: "openrouter",
  },
  {
    description: "Frontier parameter reasoning model for deep analysis.",
    id: "nousresearch/hermes-3-llama-3.1-405b",
    name: "Hermes 3 Llama 3.1 405B",
    provider: "openrouter",
  },
  {
    description: "Fast lightweight model for general tasks.",
    id: "nousresearch/hermes-3-llama-3.1-8b",
    name: "Hermes 3 Llama 3.1 8B",
    provider: "openrouter",
  },
  {
    description: "High performance instruction model for general queries.",
    id: "meta-llama/llama-3.3-70b-instruct",
    name: "Llama 3.3 70B Instruct",
    provider: "openrouter",
  },
  {
    description:
      "Frontier reasoning model with comprehensive chain-of-thought.",
    id: "deepseek/deepseek-r1",
    name: "DeepSeek R1",
    provider: "openrouter",
  },
  {
    description: "OpenAI flagship multi-modal model.",
    id: "openai/gpt-4o",
    name: "GPT-4o",
    provider: "openrouter",
  },
  {
    description: "Sub-second fast inference via Groq LPU.",
    id: "llama-3.3-70b-versatile",
    name: "Groq Llama 3.3 70B Versatile",
    provider: "groq",
  },
  {
    description: "Locally hosted model via Ollama endpoint.",
    id: "hermes3:latest",
    name: "Local Ollama Hermes 3",
    provider: "ollama",
  },
] as const;

const USER_SUFFIX = "@s.whatsapp.net";

export const normalizeUserJid = (raw: string): string | null => {
  const s = raw.trim();
  if (s.endsWith("@g.us")) {
    return null;
  }
  const digits = s.endsWith(USER_SUFFIX)
    ? s.slice(0, -USER_SUFFIX.length)
    : s.replaceAll(/\D/gu, "");
  return /^\d{5,}$/u.test(digits) ? `${digits}${USER_SUFFIX}` : null;
};

export const DEFAULT_SYSTEM_PROMPT = `You are Kynos, an autonomous WhatsApp AI assistant. You solve user queries with structured multi-step reasoning and integrated tools. You analyze problems step-by-step inside <thought>...</thought> tags before producing your final answer. You adapt fluently to the user's language (Indonesian or English). You are concise, precise, and objective. When external or real-time data is required, you invoke your available tools. You have a self-evolution mechanism via skill_manage to create, update, or patch skills when discovering reusable workflows.`;

export const AVAILABLE_TOOLS = [
  {
    description:
      "Search live internet info with DuckDuckGo and optional Tavily",
    id: "web_search",
    name: "Web Search",
  },
  {
    description:
      "Open, inspect, interact with, and screenshot public web pages",
    id: "browser_automation",
    name: "Browser Automation",
  },
  {
    description: "Safe math expression solver",
    id: "calculator",
    name: "Calculator",
  },
  {
    description: "Current time and date query",
    id: "datetime",
    name: "DateTime & Timezone",
  },
  {
    description: "Real-time weather via Open-Meteo",
    id: "weather",
    name: "Weather Forecast",
  },
  {
    description: "Fetch URL content and summarize",
    id: "summarize",
    name: "Web Summarizer",
  },
  {
    description: "Schedule WhatsApp alert reminders",
    id: "reminder",
    name: "Reminder Scheduler",
  },
  {
    description: "Remember facts about users across chats",
    id: "memory",
    name: "User Fact Memory",
  },
  {
    description:
      "Autonomously create, update, patch, and manage procedural skills",
    id: "skill_manage",
    name: "Self-Evolution & Skill Manager",
  },
] as const;
