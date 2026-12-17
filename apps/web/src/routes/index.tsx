import { AVAILABLE_TOOLS, normalizePairingPhone } from "@kynos/shared";
import type {
  AIProvider,
  AppSettings,
  AuditLog,
  BotState,
  BotStatus,
  Reminder,
  SkillRecord,
  UserFact,
} from "@kynos/shared";
import {
  ArrowCounterClockwise,
  Bell,
  Clock,
  Code,
  Database,
  DownloadSimple,
  FloppyDisk,
  PencilSimple,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Trash,
  UploadSimple,
  UsersThree,
  Wrench,
} from "@phosphor-icons/react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { siWhatsapp } from "simple-icons";

import { AiRuntimeSection } from "../components/ai-runtime-section";
import { CommandPalette } from "../components/command-palette";
import type { PaletteCommand } from "../components/command-palette";
import { AuditSection, SidebarNav } from "../components/dashboard-layout";
import type { NavSection } from "../components/dashboard-layout";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { SimpleIcon } from "../components/ui/simple-icon";
import { Switch } from "../components/ui/switch";
import { Textarea } from "../components/ui/textarea";
import {
  createMemoryFn,
  createSkillFn,
  deleteMemoryFn,
  deleteReminderFn,
  deleteSkillFn,
  fetchAvailableModels,
  fetchDashboardData,
  importDatabaseFn,
  saveSettingsFn,
  toggleSkillFn,
  triggerBotRestartFn,
  updateMemoryFn,
  updateReminderStatusFn,
} from "../lib/server-api";
import type { DashboardData, ModelOption } from "../lib/server-api";
import { getDashboardDataFn } from "../lib/server-fn";

const NAV_SECTIONS: { id: NavSection; keywords: string; label: string }[] = [
  {
    id: "gateway",
    keywords: "phone pairing code session status whatsapp connection",
    label: "Gateway",
  },
  {
    id: "ai_runtime",
    keywords: "model provider endpoint api key routing",
    label: "AI Gateway",
  },
  {
    id: "tools",
    keywords: "agent tools calculator weather reminder memory",
    label: "Tools",
  },
  { id: "skills", keywords: "skill expertise workflow", label: "Skills" },
  { id: "memory", keywords: "memory facts preferences context user", label: "Memory" },
  { id: "reminders", keywords: "reminders events queue calendar task", label: "Reminders" },
  { id: "audit", keywords: "log history event execution", label: "Audit" },
  { id: "database", keywords: "database export import backup restore", label: "Database" },
];

const connection = {
  disconnected: { dot: "bg-destructive", label: "Offline", title: "Gateway disconnected", hint: "Start the bot process or restart the gateway to reconnect." },
  connecting: { dot: "bg-warning", label: "Connecting", title: "Opening the connection", hint: "Wait while the bot connects to WhatsApp." },
  awaiting_phone: { dot: "bg-warning", label: "Needs phone", title: "Link a WhatsApp account", hint: "Enter the WhatsApp number you want this gateway to use, including its country code." },
  pairing_ready: { dot: "bg-primary", label: "Pairing", title: "Finish linking on your phone", hint: "In WhatsApp, open Linked devices, choose Link a device, then Link with phone number instead." },
  connected: { dot: "bg-success", label: "Online", title: "WhatsApp is connected", hint: "The linked account is ready. Manage who the bot can respond to below." },
  reconnecting: { dot: "bg-warning", label: "Reconnecting", title: "Restoring the session", hint: "The bot is reconnecting automatically. No new pairing code is needed yet." },
} satisfies Record<BotStatus, { dot: string; label: string; title: string; hint: string }>;

const COMMAND_REF = [
  {
    name: "/s",
    desc: "Convert image, video (max 10s), or GIF into a WebP sticker.",
  },
  {
    name: "/toimg",
    desc: "Extract a WhatsApp sticker back into PNG or GIF.",
  },
  {
    name: "/smeme [top]|[bottom]",
    desc: "Meme sticker with heavy Impact typography stroke.",
  },
  { name: "/status", desc: "Bot diagnostics, chat memory, runtime health." },
];

const GatewaySection = ({ settings, setSettings, state, onPair, stale, busy }: {
  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
  state: BotState;
  onPair: (phone: string) => Promise<void>;
  stale: boolean;
  busy: boolean;
}) => {
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const visual = connection[state.status];
  return (
    <div className="space-y-5">
      <section className="connection-panel rounded-3xl border border-border bg-card p-6 sm:p-8" aria-labelledby="connection-heading">
        <div className="flex items-center gap-3 text-sm font-semibold">
          <SimpleIcon icon={siWhatsapp} className="size-6 text-[#25a964]" /> WhatsApp connection
        </div>
        <div className="mt-6" role="status">
          <h2 id="connection-heading" className="text-3xl font-semibold tracking-tight sm:text-4xl">{stale ? "Status unavailable" : visual.title}</h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">{stale ? "Check your dashboard connection. Status updates will retry automatically." : visual.hint}</p>
          {!stale && state.status === "connected" && state.phone_number && <p className="mt-4 font-mono">{state.phone_number}</p>}
          {!stale && state.status === "pairing_ready" && state.pairing_code && <div className="mt-5"><span className="block text-sm text-muted-foreground">Pairing code</span><strong className="select-all font-mono text-3xl tracking-widest sm:text-4xl">{state.pairing_code}</strong></div>}
        </div>
        {!stale && state.status === "awaiting_phone" && <form className="mt-5 max-w-xl space-y-2" onSubmit={async (event) => {
          event.preventDefault();
          setError("");
          try { await onPair(phone); }
          catch (cause) { setError(cause instanceof Error ? cause.message : "Could not request a pairing code."); }
        }}>
          <Label htmlFor="pair-phone">WhatsApp phone number</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input type="tel" id="pair-phone" autoComplete="tel" required disabled={busy} value={phone} onChange={event => { setPhone(event.target.value); setError(""); }} aria-describedby={error ? "pair-error" : undefined} />
            <Button type="submit" disabled={busy}>{busy ? "Requesting…" : "Request pairing code"}</Button>
          </div>
          {error && <p className="text-sm text-foreground" role="alert" id="pair-error">{error}</p>}
        </form>}
      </section>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {/* Left Column: Group Access */}
        <div className="border-border bg-card flex flex-col justify-between rounded-2xl border shadow-sm">
          <div>
            <div className="border-border flex items-center justify-between border-b px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <UsersThree className="text-primary h-4 w-4" />
                <h2 className="text-foreground text-sm font-semibold tracking-tight">
                  Group Access
                </h2>
              </div>
              <Badge variant="secondary">
                {settings.allowed_groups.length} groups
              </Badge>
            </div>
            <div className="space-y-3 p-5">
              <Textarea
                className="font-mono text-xs"
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    allowed_groups: e.target.value
                      .split("\n")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  }))
                }
                aria-label="Allowed group IDs, one per line"
                placeholder={"12036xxxxx@g.us\n12036yyyyy@g.us"}
                rows={4}
                value={settings.allowed_groups.join("\n")}
              />
              <p className="text-muted-foreground text-[11px] leading-relaxed">
                One group JID per line. Empty = no group is served. Bot answers
                when mentioned or quoted.
              </p>
            </div>
          </div>
        </div>

        {/* Right Column: Private Access & Owner */}
        <div className="border-border bg-card flex flex-col justify-between rounded-2xl border shadow-sm">
          <div>
            <div className="border-border flex items-center justify-between border-b px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="text-primary h-4 w-4" />
                <h2 className="text-foreground text-sm font-semibold tracking-tight">
                  Private Access
                </h2>
              </div>
              <Badge variant="secondary">
                {settings.allowed_users.length} users
              </Badge>
            </div>
            <div className="space-y-3.5 p-5">
              <Textarea
                className="font-mono text-xs"
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    allowed_users: e.target.value
                      .split("\n")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  }))
                }
                aria-label="Allowed phone numbers, one per line"
                placeholder={"6281234567890\n+62 812-3456-7890"}
                rows={2}
                value={settings.allowed_users.join("\n")}
              />
              <p className="text-muted-foreground text-[11px] leading-relaxed">
                Add phone numbers, one per line. Linked WhatsApp LID chats match
                automatically; saving takes effect without restarting.
              </p>
              <div className="space-y-1.5">
                <Label
                  className="text-muted-foreground text-xs"
                  htmlFor="owner_jid"
                >
                  Owner Handle
                </Label>
                <Input
                  className="font-mono text-xs"
                  id="owner_jid"
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      owner_jid: e.target.value,
                    }))
                  }
                  placeholder="@ilazer"
                  value={settings.owner_jid}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Grid: Runtime Parameters & Command Reference */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {/* Runtime Parameters */}
        <div className="border-border bg-card rounded-2xl border shadow-sm">
          <div className="border-border flex items-center gap-2.5 border-b px-5 py-3.5">
            <SlidersHorizontal className="text-muted-foreground h-4 w-4" />
            <h2 className="text-foreground text-sm font-semibold tracking-tight">
              Runtime Parameters
            </h2>
          </div>
          <dl className="divide-border/60 divide-y">
            {[
              ["Command prefix", settings.bot_prefix],
              ["Group access", `${settings.allowed_groups.length} allowed`],
              ["Private access", `${settings.allowed_users.length} allowed`],
              ["Sticker pack", settings.sticker_pack_name],
              ["Reasoning effort", settings.ai_reasoning_effort],
            ].map(([k, v]) => (
              <div
                className="flex items-center justify-between px-5 py-2.5 text-xs"
                key={k}
              >
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="text-foreground max-w-[60%] truncate font-mono font-medium">
                  {v}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Command Reference */}
        <div className="border-border bg-card rounded-2xl border shadow-sm">
          <div className="border-border flex items-center gap-2.5 border-b px-5 py-3.5">
            <Terminal className="text-muted-foreground h-4 w-4" />
            <h2 className="text-foreground text-sm font-semibold tracking-tight">
              Command Reference
            </h2>
          </div>
          <div className="divide-border/60 divide-y">
            {COMMAND_REF.map((c) => (
              <div
                className="hover:bg-secondary/40 px-5 py-2.5 transition-colors"
                key={c.name}
              >
                <p className="text-primary font-mono text-xs font-semibold">
                  {c.name}
                </p>
                <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
                  {c.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

const SkillsSection = ({
  handleCreateSkillSubmit,
  handleDeleteSkill,
  handleToggleSkill,
  isPending,
  newSkillBody,
  newSkillDesc,
  newSkillName,
  setNewSkillBody,
  setNewSkillDesc,
  setNewSkillName,
  setShowSkillForm,
  showSkillForm,
  skills,
}: {
  handleCreateSkillSubmit: (e: React.FormEvent) => void;
  handleDeleteSkill: (name: string) => void;
  handleToggleSkill: (name: string, current: boolean) => void;
  isPending: boolean;
  newSkillBody: string;
  newSkillDesc: string;
  newSkillName: string;
  setNewSkillBody: (v: string) => void;
  setNewSkillDesc: (v: string) => void;
  setNewSkillName: (v: string) => void;
  setShowSkillForm: (v: boolean) => void;
  showSkillForm: boolean;
  skills: SkillRecord[];
}) => (
  <div className="border-border bg-card rounded-2xl border shadow-sm">
    <div className="border-border flex items-center justify-between border-b px-5 py-3.5">
      <div className="flex items-center gap-2.5">
        <Code className="text-muted-foreground h-4 w-4" />
        <h2 className="text-foreground text-sm font-semibold tracking-tight">
          Skills
        </h2>
        <Badge variant="secondary">{skills.length}</Badge>
      </div>
      <Button
        onClick={() => setShowSkillForm(!showSkillForm)}
        size="sm"
        variant="secondary"
      >
        <Plus className="h-3.5 w-3.5" />
        New skill
      </Button>
    </div>

    {showSkillForm && (
      <form
        className="animate-fade-in border-border bg-secondary/30 space-y-3.5 border-b p-5"
        onSubmit={handleCreateSkillSubmit}
      >
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="skill_name">Name (kebab-case)</Label>
            <Input
              id="skill_name"
              onChange={(e) => setNewSkillName(e.target.value)}
              placeholder="e.g. summarize-pdf"
              required
              value={newSkillName}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="skill_desc">When to use</Label>
            <Input
              id="skill_desc"
              onChange={(e) => setNewSkillDesc(e.target.value)}
              placeholder="Skill trigger condition"
              value={newSkillDesc}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="skill_body">Instructions (markdown)</Label>
          <Textarea
            className="font-mono text-xs"
            id="skill_body"
            onChange={(e) => setNewSkillBody(e.target.value)}
            placeholder="# Steps..."
            required
            rows={3}
            value={newSkillBody}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button
            onClick={() => setShowSkillForm(false)}
            size="sm"
            type="button"
            variant="ghost"
          >
            Cancel
          </Button>
          <Button disabled={isPending} size="sm" type="submit">
            Create skill
          </Button>
        </div>
      </form>
    )}

    <div className="divide-border/60 divide-y">
      {skills.length === 0 ? (
        <div className="text-muted-foreground py-12 text-center font-mono text-xs">
          No skills registered.
        </div>
      ) : (
        skills.map((skill) => (
          <div
            className="hover:bg-secondary/40 flex items-center justify-between gap-4 p-4 transition-colors"
            key={skill.name}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-foreground font-mono text-xs font-semibold">
                  {skill.name}
                </span>
                <Badge variant={skill.enabled ? "success" : "secondary"}>
                  {skill.enabled ? "active" : "disabled"}
                </Badge>
              </div>
              {skill.description && (
                <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
                  {skill.description}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Switch
                aria-label={`Enable ${skill.name}`}
                checked={skill.enabled}
                onCheckedChange={() =>
                  handleToggleSkill(skill.name, skill.enabled)
                }
              />
              <Button
                aria-label={`Delete ${skill.name}`}
                className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive h-8 w-8 rounded-full"
                onClick={() => handleDeleteSkill(skill.name)}
                size="icon"
                variant="ghost"
              >
                <Trash className="h-4 w-4" />
              </Button>
            </div>
          </div>
        ))
      )}
    </div>
  </div>
);

const ToolsSection = ({
  enabledTools,
  onToggleTool,
}: {
  enabledTools: string[];
  onToggleTool: (toolId: string) => void;
}) => (
  <div className="border-border bg-card rounded-2xl border shadow-sm">
    <div className="border-border flex items-center justify-between border-b px-5 py-3.5">
      <div className="flex items-center gap-2.5">
        <Wrench className="text-muted-foreground h-4 w-4" />
        <h2 className="text-foreground text-sm font-semibold tracking-tight">
          Tools
        </h2>
      </div>
      <Badge variant="secondary">
        {enabledTools.length} / {AVAILABLE_TOOLS.length} active
      </Badge>
    </div>
    <div className="divide-border/60 grid grid-cols-1 divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
      {AVAILABLE_TOOLS.map((tool) => {
        const isEnabled = enabledTools.includes(tool.id);
        return (
          <div
            className={`border-border/60 flex items-start justify-between gap-3.5 border-b p-4 transition-colors ${
              isEnabled ? "bg-secondary/30" : ""
            }`}
            key={tool.name}
          >
            <div className="min-w-0">
              <p
                className={`font-mono text-xs font-semibold ${
                  isEnabled ? "text-foreground" : "text-muted-foreground"
                }`}
              >
                {tool.name}
              </p>
              <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
                {tool.description}
              </p>
            </div>
            <Switch
              aria-label={`Enable ${tool.name}`}
              checked={isEnabled}
              onCheckedChange={() => onToggleTool(tool.id)}
            />
          </div>
        );
      })}
    </div>
  </div>
);
const MemorySection = ({
  handleCreateMemorySubmit,
  handleDeleteMemory,
  handleUpdateMemorySubmit,
  isPending,
  memories,
  newMemoryCategory,
  newMemoryFact,
  newMemoryJid,
  setNewMemoryCategory,
  setNewMemoryFact,
  setNewMemoryJid,
  setShowMemoryForm,
  showMemoryForm,
}: {
  handleCreateMemorySubmit: (e: React.FormEvent) => void;
  handleDeleteMemory: (id: number) => void;
  handleUpdateMemorySubmit: (id: number, fact: string, category: string) => void;
  isPending: boolean;
  memories: UserFact[];
  newMemoryCategory: string;
  newMemoryFact: string;
  newMemoryJid: string;
  setNewMemoryCategory: (v: string) => void;
  setNewMemoryFact: (v: string) => void;
  setNewMemoryJid: (v: string) => void;
  setShowMemoryForm: (v: boolean | ((b: boolean) => boolean)) => void;
  showMemoryForm: boolean;
}) => {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editFact, setEditFact] = useState("");
  const [editCategory, setEditCategory] = useState("general");
  const [search, setSearch] = useState("");

  const filteredMemories = memories.filter((m) => {
    const q = search.toLowerCase().trim();
    if (!q) {
      return true;
    }
    return (
      m.fact.toLowerCase().includes(q) ||
      m.jid.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q)
    );
  });

  const startEdit = (m: UserFact) => {
    setEditingId(m.id ?? null);
    setEditFact(m.fact);
    setEditCategory(m.category || "general");
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditFact("");
  };

  const saveEdit = (id: number) => {
    if (!editFact.trim()) {
      return;
    }
    handleUpdateMemorySubmit(id, editFact.trim(), editCategory.trim() || "general");
    setEditingId(null);
  };

  return (
    <div className="border-border bg-card rounded-2xl border shadow-sm">
      <div className="border-border flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <Database className="text-muted-foreground h-4 w-4" />
          <h2 className="text-foreground text-sm font-semibold tracking-tight">
            User Memory & Facts
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <Input
            className="h-8 w-44 font-mono text-xs sm:w-56"
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search fact, JID..."
            value={search}
          />
          <Button
            className="h-8 rounded-full px-3 text-xs"
            onClick={() => setShowMemoryForm((prev) => !prev)}
            size="sm"
            variant="outline"
          >
            <Plus className="h-3.5 w-3.5" />
            New fact
          </Button>
        </div>
      </div>

      {showMemoryForm && (
        <form
          className="animate-fade-in border-border bg-secondary/30 space-y-3.5 border-b p-5"
          onSubmit={handleCreateMemorySubmit}
        >
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label
                className="text-muted-foreground text-xs font-medium"
                htmlFor="new-memory-jid"
              >
                User WhatsApp JID or Number
              </Label>
              <Input
                className="font-mono text-xs"
                id="new-memory-jid"
                onChange={(e) => setNewMemoryJid(e.target.value)}
                placeholder="628123456789@s.whatsapp.net"
                required
                value={newMemoryJid}
              />
            </div>
            <div className="space-y-1.5">
              <Label
                className="text-muted-foreground text-xs font-medium"
                htmlFor="new-memory-category"
              >
                Category
              </Label>
              <Input
                className="font-mono text-xs"
                id="new-memory-category"
                onChange={(e) => setNewMemoryCategory(e.target.value)}
                placeholder="preference, identity, work, general"
                value={newMemoryCategory}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label
              className="text-muted-foreground text-xs font-medium"
              htmlFor="new-memory-fact"
            >
              Fact Content
            </Label>
            <Textarea
              className="min-h-[80px] font-mono text-xs leading-relaxed"
              id="new-memory-fact"
              onChange={(e) => setNewMemoryFact(e.target.value)}
              placeholder="Prefers brief answers, works as senior devops engineer..."
              required
              rows={3}
              value={newMemoryFact}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              className="h-8 rounded-full px-3 text-xs"
              onClick={() => setShowMemoryForm(false)}
              size="sm"
              type="button"
              variant="ghost"
            >
              Cancel
            </Button>
            <Button
              className="h-8 rounded-full px-4 text-xs"
              disabled={isPending || !newMemoryJid.trim() || !newMemoryFact.trim()}
              size="sm"
              type="submit"
            >
              Save Memory
            </Button>
          </div>
        </form>
      )}

      <div className="divide-border/60 divide-y">
        {filteredMemories.length === 0 ? (
          <div className="p-8 text-center">
            <Database className="text-muted-foreground mx-auto h-8 w-8 opacity-40" />
            <p className="text-foreground mt-2 text-sm font-medium">
              No memory facts stored yet
            </p>
            <p className="text-muted-foreground mt-1 text-xs">
              Facts recorded by AI during conversations or added manually will appear here.
            </p>
          </div>
        ) : (
          filteredMemories.map((m) => {
            const isEditing = editingId === m.id;
            return (
              <div
                className="flex flex-col gap-3 p-4 transition-colors hover:bg-secondary/20 sm:flex-row sm:items-start sm:justify-between"
                key={m.id}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {m.jid}
                    </span>
                    <Badge variant="secondary" className="text-[10px] uppercase font-mono">
                      {m.category || "general"}
                    </Badge>
                    <span className="text-muted-foreground text-[10px]">
                      {new Date(m.created_at).toLocaleString("id-ID", {
                        dateStyle: "short",
                        timeStyle: "short",
                        timeZone: "Asia/Jakarta",
                      })}
                    </span>
                  </div>

                  {isEditing ? (
                    <div className="mt-2 space-y-2">
                      <div className="flex items-center gap-2">
                        <Input
                          className="h-7 w-40 text-xs font-mono"
                          onChange={(e) => setEditCategory(e.target.value)}
                          placeholder="Category"
                          value={editCategory}
                        />
                      </div>
                      <Textarea
                        className="min-h-[60px] text-xs font-mono"
                        onChange={(e) => setEditFact(e.target.value)}
                        value={editFact}
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          className="h-7 rounded-full px-3 text-xs"
                          disabled={isPending || !editFact.trim()}
                          onClick={() => m.id && saveEdit(m.id)}
                          size="sm"
                        >
                          Save
                        </Button>
                        <Button
                          className="h-7 rounded-full px-3 text-xs"
                          onClick={cancelEdit}
                          size="sm"
                          variant="ghost"
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-foreground text-xs leading-relaxed break-words font-mono">
                      {m.fact}
                    </p>
                  )}
                </div>

                {!isEditing && (
                  <div className="flex items-center gap-1 self-end sm:self-start">
                    <Button
                      aria-label="Edit memory"
                      className="text-muted-foreground hover:bg-secondary hover:text-foreground h-8 w-8 rounded-full"
                      onClick={() => startEdit(m)}
                      size="icon"
                      variant="ghost"
                    >
                      <PencilSimple className="h-4 w-4" />
                    </Button>
                    <Button
                      aria-label="Delete memory"
                      className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive h-8 w-8 rounded-full"
                      onClick={() => m.id && handleDeleteMemory(m.id)}
                      size="icon"
                      variant="ghost"
                    >
                      <Trash className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
const getReminderBadgeVariant = (status: Reminder["status"]) => {
  if (status === "sent") {
    return "success";
  }
  if (status === "cancelled") {
    return "secondary";
  }
  return "warning";
};

const RemindersSection = ({
  handleDeleteReminder,
  handleToggleReminderStatus,
  isPending,
  reminders,
}: {
  handleDeleteReminder: (id: number) => void;
  handleToggleReminderStatus: (id: number, currentStatus: Reminder["status"]) => void;
  isPending: boolean;
  reminders: Reminder[];
}) => {
  const [filter, setFilter] = useState<"all" | "pending" | "sent" | "cancelled">("all");
  const [search, setSearch] = useState("");

  const filtered = reminders.filter((r) => {
    if (filter !== "all" && r.status !== filter) {
      return false;
    }
    const q = search.toLowerCase().trim();
    if (!q) {
      return true;
    }
    return r.task.toLowerCase().includes(q) || r.jid.toLowerCase().includes(q);
  });

  return (
    <div className="border-border bg-card rounded-2xl border shadow-sm">
      <div className="border-border flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <Bell className="text-muted-foreground h-4 w-4" />
          <h2 className="text-foreground text-sm font-semibold tracking-tight">
            Reminders & Events Queue
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-full border border-border bg-secondary/50 p-1 text-xs">
            {(["all", "pending", "sent", "cancelled"] as const).map((tab) => (
              <button
                className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                  filter === tab
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                key={tab}
                onClick={() => setFilter(tab)}
                type="button"
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>
          <Input
            className="h-8 w-36 font-mono text-xs sm:w-48"
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search task, JID..."
            value={search}
          />
        </div>
      </div>

      <div className="divide-border/60 divide-y">
        {filtered.length === 0 ? (
          <div className="p-8 text-center">
            <Clock className="text-muted-foreground mx-auto h-8 w-8 opacity-40" />
            <p className="text-foreground mt-2 text-sm font-medium">
              No reminders in queue
            </p>
            <p className="text-muted-foreground mt-1 text-xs">
              Reminders scheduled by users via WhatsApp chat will appear here.
            </p>
          </div>
        ) : (
          filtered.map((item) => (
            <div
              className="flex flex-col gap-3 p-4 transition-colors hover:bg-secondary/20 sm:flex-row sm:items-start sm:justify-between"
              key={item.id}
            >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {item.jid}
                    </span>
                    <Badge
                      variant={getReminderBadgeVariant(item.status)}
                      className="text-[10px] uppercase font-mono"
                    >
                      {item.status}
                    </Badge>
                    <span className="text-muted-foreground text-[10px]">
                      Trigger:{" "}
                      {new Date(item.remind_at).toLocaleString("id-ID", {
                        dateStyle: "short",
                        timeStyle: "short",
                        timeZone: "Asia/Jakarta",
                      })}
                    </span>
                  </div>
                  <p className="text-foreground text-xs leading-relaxed break-words font-mono">
                    {item.task}
                  </p>
                </div>

                <div className="flex items-center gap-1 self-end sm:self-start">
                  {item.status === "pending" && (
                    <Button
                      aria-label="Cancel reminder"
                      className="text-xs text-muted-foreground hover:bg-secondary hover:text-foreground h-8 px-2.5 rounded-full"
                      disabled={isPending}
                      onClick={() => item.id && handleToggleReminderStatus(item.id, "pending")}
                      size="sm"
                      variant="ghost"
                    >
                      Cancel
                    </Button>
                  )}
                  {item.status === "cancelled" && (
                    <Button
                      aria-label="Re-activate reminder"
                      className="text-xs text-muted-foreground hover:bg-secondary hover:text-foreground h-8 px-2.5 rounded-full"
                      disabled={isPending}
                      onClick={() => item.id && handleToggleReminderStatus(item.id, "cancelled")}
                      size="sm"
                      variant="ghost"
                    >
                      Re-arm
                    </Button>
                  )}
                  <Button
                    aria-label="Delete reminder"
                    className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive h-8 w-8 rounded-full"
                    disabled={isPending}
                    onClick={() => item.id && handleDeleteReminder(item.id)}
                    size="icon"
                    variant="ghost"
                  >
                    <Trash className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))
          )}
      </div>
    </div>
  );
};

const DatabaseSection = ({
  isPending,
  notify,
}: {
  isPending: boolean;
  notify: (message: string) => void;
}) => {
  const handleImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    startTransition(async () => {
      try {
        await importDatabaseFn(file);
        notify("Database imported. Reloading dashboard...");
        window.location.reload();
      } catch (error) {
        notify(`Import failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
  };
  const [isPendingImport, startTransition] = useTransition();

  return (
    <div className="border-border bg-card rounded-2xl border shadow-sm">
      <div className="border-border flex items-center gap-2 border-b px-5 py-3.5">
        <Database className="text-muted-foreground h-4 w-4" />
        <h2 className="text-foreground text-sm font-semibold tracking-tight">
          Database Export & Import
        </h2>
      </div>
      <div className="space-y-4 p-5">
        <p className="text-muted-foreground max-w-2xl text-xs leading-relaxed">
          Export seluruh settings, memory, reminders, audit logs, skills, dan state
          menjadi snapshot JSON. Import akan mengganti isi database saat ini secara
          atomik setelah file tervalidasi.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild disabled={isPending || isPendingImport} variant="outline">
            <a href="/api/dashboard?export=database" download>
              <DownloadSimple className="h-3.5 w-3.5" />
              Export Database
            </a>
          </Button>
          <Button
            disabled={isPending || isPendingImport}
            onClick={() => document.getElementById("database-import")?.click()}
            variant="outline"
          >
            <UploadSimple className="h-3.5 w-3.5" />
            {isPendingImport ? "Importing..." : "Import Database"}
          </Button>
          <input
            accept="application/json,.json"
            className="hidden"
            id="database-import"
            onChange={handleImport}
            type="file"
          />
        </div>
        <p className="text-muted-foreground text-[11px]">
          Gunakan hanya file export Kynos yang terpercaya. Import akan memuat ulang
          dashboard setelah berhasil.
        </p>
      </div>
    </div>
  );
};

const DashboardPage = () => {
  const initialData = Route.useLoaderData();
  const [activeNav, setActiveNav] = useState<NavSection>("gateway");

  const [settings, setSettings] = useState<AppSettings>(initialData.settings);
  const [state, setState] = useState<BotState>(initialData.state);
  const [skills, setSkills] = useState<SkillRecord[]>(initialData.skills);
  const [memories, setMemories] = useState<UserFact[]>(initialData.memories || []);
  const [reminders, setReminders] = useState<Reminder[]>(initialData.reminders || []);
  const [logs, setLogs] = useState<AuditLog[]>(initialData.logs);
  const [isPending, startTransition] = useTransition();
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const revision = useRef(0);
  const writing = useRef(false);
  const [pairBusy, setPairBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const requestPair = async (phone: string) => {
    if (writing.current) return;
    const normalized = normalizePairingPhone(phone);
    if (!normalized) throw new Error("Enter 8–15 digits, starting with the country code.");
    writing.current = true;
    revision.current++;
    setPairBusy(true);
    try {
      const response = await fetch("/api/dashboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "pair_bot", payload: { phone: normalized } }) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "Could not request a pairing code.");
      notify("Pairing code requested");
      try {
        const fresh = await fetchDashboardData();
        setState(current => fresh.state.updated_at >= current.updated_at ? fresh.state : current);
        setStale(false);
      } catch { setStale(true); }
    } finally { writing.current = false; setPairBusy(false); }
  };
  const [collapsed, setCollapsed] = useState(false);

  const [showSkillForm, setShowSkillForm] = useState(false);
  const [newSkillBody, setNewSkillBody] = useState("");
  const [newSkillDesc, setNewSkillDesc] = useState("");
  const [newSkillName, setNewSkillName] = useState("");

  const [showMemoryForm, setShowMemoryForm] = useState(false);
  const [newMemoryJid, setNewMemoryJid] = useState("");
  const [newMemoryCategory, setNewMemoryCategory] = useState("general");
  const [newMemoryFact, setNewMemoryFact] = useState("");
  const [availableModels, setAvailableModels] = useState<ModelOption[]>([]);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [modelsFetchError, setModelsFetchError] = useState<string | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem("kynos.nav.collapsed");
    if (saved === "1") {
      setTimeout(() => setCollapsed(true), 0);
    }
  }, []);

  useEffect(() => {
    localStorage.setItem("kynos.nav.collapsed", collapsed ? "1" : "0");
  }, [collapsed]);

  useEffect(() => {
    let active = true;
    let pending = false;
    const timer = setInterval(async () => {
      if (pending || writing.current) return;
      pending = true;
      const generation = revision.current;
      try {
        const fresh = await fetchDashboardData();
        if (!active || generation !== revision.current) return;
        setState(current => fresh.state.updated_at >= current.updated_at ? fresh.state : current);
        setStale(false);
        setLogs(fresh.logs);
        setMemories(fresh.memories || []);
        setReminders(fresh.reminders || []);
      } catch { if (active && generation === revision.current) setStale(true); }
      finally { pending = false; }
    }, 3000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const loadModels = useCallback(
    async (baseUrl?: string, apiKey?: string) => {
      setIsFetchingModels(true);
      setModelsFetchError(null);
      try {
        const fetched = await fetchAvailableModels(
          baseUrl || settings.ai_base_url,
          apiKey === undefined ? settings.ai_api_key : apiKey
        );
        setAvailableModels(fetched);
      } catch (error) {
        setModelsFetchError(
          error instanceof Error ? error.message : "Failed to load model list"
        );
      }
      setIsFetchingModels(false);
    },
    [settings.ai_api_key, settings.ai_base_url]
  );

  useEffect(() => {
    if (activeNav === "ai_runtime") {
      const timer = setTimeout(() => {
        void loadModels();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [activeNav, loadModels]);

  const notify = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(null), 3000);
  };

  const handleSaveSettings = () => {
    startTransition(async () => {
      try {
        const updated = await saveSettingsFn({ data: settings });
        setSettings(updated);
        notify("Settings saved");
      } catch (error) {
        notify(
          `Save failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    });
  };

  const handleRestartBot = () => {
    if (writing.current) return;
    writing.current = true;
    revision.current++;
    startTransition(async () => {
      try {
        const res = await triggerBotRestartFn();
        notify(res.message);
      } catch (error) {
        notify(
          `Restart failed: ${error instanceof Error ? error.message : String(error)}`
        );
      } finally { writing.current = false; }
    });
  };

  const handleToggleTool = (toolId: string) => {
    const current = settings.tools_enabled || [];
    const next = current.includes(toolId)
      ? current.filter((id) => id !== toolId)
      : [...current, toolId];
    setSettings((prev) => ({ ...prev, tools_enabled: next }));
  };

  const handleToggleSkill = (name: string, currentEnabled: boolean) => {
    startTransition(async () => {
      try {
        const res = await toggleSkillFn({
          data: { currentEnabled, name },
        });
        setSkills((prev) =>
          prev.map((s) =>
            s.name === name ? { ...s, enabled: res.enabled } : s
          )
        );
        notify(`Skill "${name}" ${res.enabled ? "activated" : "disabled"}`);
      } catch (error) {
        notify(
          `Toggle failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    });
  };

  const handleCreateSkillSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSkillName.trim() || !newSkillBody.trim()) {
      return;
    }
    startTransition(async () => {
      try {
        const created = await createSkillFn({
          data: {
            body: newSkillBody,
            description: newSkillDesc,
            name: newSkillName.toLowerCase().replaceAll(/[^a-z0-9-]/gu, "-"),
          },
        });
        setSkills((prev) => [...prev, created]);
        setNewSkillName("");
        setNewSkillDesc("");
        setNewSkillBody("");
        setShowSkillForm(false);
        notify(`Skill "${created.name}" created`);
      } catch (error) {
        notify(
          `Create failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    });
  };

  const handleDeleteSkill = (name: string) => {
    startTransition(async () => {
      try {
        await deleteSkillFn({ data: { name } });
        setSkills((prev) => prev.filter((s) => s.name !== name));
        notify(`Skill "${name}" deleted`);
      } catch (error) {
        notify(
          `Delete failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    });
  };

  const handleProviderChange = (p: AIProvider) => {
    setSettings((prev) => ({ ...prev, ai_provider: p }));
    const match = availableModels.find((m) =>
      m.id.toLowerCase().includes(p.toLowerCase())
    );
    if (match) {
      setSettings((prev) => ({ ...prev, ai_model: match.id }));
    }
  };

  const handleCreateMemorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemoryJid.trim() || !newMemoryFact.trim()) {
      return;
    }
    startTransition(async () => {
      try {
        const created = await createMemoryFn({
          data: {
            category: newMemoryCategory.trim() || "general",
            fact: newMemoryFact.trim(),
            jid: newMemoryJid.trim(),
          },
        });
        setMemories((prev) => [created, ...prev]);
        setNewMemoryFact("");
        setShowMemoryForm(false);
        notify("Memory fact saved");
      } catch (error) {
        notify(
          `Save failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    });
  };

  const handleUpdateMemorySubmit = (id: number, fact: string, category: string) => {
    startTransition(async () => {
      try {
        const updated = await updateMemoryFn({
          data: { category, fact, id },
        });
        setMemories((prev) =>
          prev.map((m) => (m.id === id ? updated : m))
        );
        notify("Memory fact updated");
      } catch (error) {
        notify(
          `Update failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    });
  };

  const handleDeleteMemory = (id: number) => {
    startTransition(async () => {
      try {
        await deleteMemoryFn({ data: { id } });
        setMemories((prev) => prev.filter((m) => m.id !== id));
        notify("Memory fact deleted");
      } catch (error) {
        notify(
          `Delete failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    });
  };
  const handleToggleReminderStatus = (id: number, currentStatus: Reminder["status"]) => {
    const nextStatus: Reminder["status"] = currentStatus === "pending" ? "cancelled" : "pending";
    startTransition(async () => {
      try {
        const updated = await updateReminderStatusFn({
          data: { id, status: nextStatus },
        });
        setReminders((prev) =>
          prev.map((r) => (r.id === id ? updated : r))
        );
        notify(`Reminder marked as ${nextStatus}`);
      } catch (error) {
        notify(
          `Update failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    });
  };

  const handleDeleteReminder = (id: number) => {
    startTransition(async () => {
      try {
        await deleteReminderFn({ data: { id } });
        setReminders((prev) => prev.filter((r) => r.id !== id));
        notify("Reminder deleted");
      } catch (error) {
        notify(
          `Delete failed: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    });
  };
  const handlePresetSelect = (preset: {
    baseUrl: string;
    model: string;
    provider: AIProvider;
  }) => {
    setSettings((prev) => ({
      ...prev,
      ai_base_url: preset.baseUrl,
      ai_model: preset.model,
      ai_provider: preset.provider,
    }));
    notify(`Loaded preset: ${preset.model}`);
  };

  const paletteCommands: PaletteCommand[] = [
    {
      action: () => setActiveNav("gateway"),
      group: "Navigation",
      hint: "navigate",
      id: "nav-gateway",
      label: "Go to Gateway",
    },
    {
      action: () => setActiveNav("ai_runtime"),
      group: "Navigation",
      hint: "navigate",
      id: "nav-ai",
      label: "Go to AI Gateway",
    },
    {
      action: () => setActiveNav("tools"),
      group: "Navigation",
      hint: "navigate",
      id: "nav-tools",
      label: "Go to Tools",
    },
    {
      action: () => setActiveNav("skills"),
      group: "Navigation",
      hint: "navigate",
      id: "nav-skills",
      label: "Go to Skills",
    },
    {
      action: () => setActiveNav("memory"),
      group: "Navigation",
      hint: "navigate",
      id: "nav-memory",
      label: "Go to Memory",
    },
    {
      action: () => setActiveNav("reminders"),
      group: "Navigation",
      hint: "navigate",
      id: "nav-reminders",
      label: "Go to Reminders",
    },
    {
      action: () => setActiveNav("audit"),
      group: "Navigation",
      hint: "navigate",
      id: "nav-audit",
      label: "Go to Audit",
    },
    {
      action: handleSaveSettings,
      group: "Actions",
      hint: "save",
      icon: <FloppyDisk />,
      id: "act-save",
      label: "Save Settings",
    },
    {
      action: handleRestartBot,
      group: "Actions",
      hint: "restart",
      icon: <ArrowCounterClockwise />,
      id: "act-restart",
      label: "Restart Bot",
    },
  ];

  const visual = stale ? { label: "Status unavailable", dot: "bg-warning" } : connection[state.status];

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden md:flex-row">
      <a className="dashboard-skip" href="#dashboard-content">Skip to dashboard content</a>
      <SidebarNav
        activeNav={activeNav}
        collapsed={collapsed}
        dotColor={visual.dot}
        logCount={logs.length}
        memoryCount={memories.length}
        model={settings.ai_model}
        onSelectNav={setActiveNav}
        onToggleCollapsed={() => setCollapsed((v) => !v)}
        provider={settings.ai_provider}
        reminderCount={reminders.length}
        skillCount={skills.length}
        statusLabel={visual.label}
        toolsCount={settings.tools_enabled?.length || 0}
      />

      <main id="dashboard-content" tabIndex={-1} className="min-h-0 w-full min-w-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-5xl space-y-6">
          <div className="border-border flex flex-wrap items-center justify-between gap-3 border-b pb-5">
            <div className="flex items-center gap-3">
              <h1 className="text-foreground text-xl font-bold tracking-tight">
                {NAV_SECTIONS.find((s) => s.id === activeNav)?.label}
              </h1>
              <span className="border-border bg-secondary/60 text-foreground flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs">
                <span
                  className={`h-2 w-2 rounded-full ${visual.dot}`}
                />
                {visual.label}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                disabled={isPending || pairBusy}
                onClick={handleRestartBot}
                variant="outline"
              >
                <ArrowCounterClockwise className="h-3.5 w-3.5" />
                Restart bot
              </Button>
              <Button disabled={isPending} onClick={handleSaveSettings}>
                <FloppyDisk className="h-3.5 w-3.5" />
                Save Changes
              </Button>
            </div>
          </div>

          {activeNav === "gateway" && (
            <GatewaySection
              busy={pairBusy || isPending}
              onPair={requestPair}
              stale={stale}
              setSettings={setSettings}
              settings={settings}
              state={state}
            />
          )}
          {activeNav === "ai_runtime" && (
            <AiRuntimeSection
              availableModels={availableModels}
              isFetchingModels={isFetchingModels}
              modelsFetchError={modelsFetchError}
              onFetchModels={() => {
                loadModels();
              }}
              onPresetSelect={handlePresetSelect}
              onProviderChange={handleProviderChange}
              setSettings={setSettings}
              settings={settings}
            />
          )}
          {activeNav === "tools" && (
            <ToolsSection
              enabledTools={settings.tools_enabled || []}
              onToggleTool={handleToggleTool}
            />
          )}
          {activeNav === "skills" && (
            <SkillsSection
              handleCreateSkillSubmit={handleCreateSkillSubmit}
              handleDeleteSkill={handleDeleteSkill}
              handleToggleSkill={handleToggleSkill}
              isPending={isPending}
              newSkillBody={newSkillBody}
              newSkillDesc={newSkillDesc}
              newSkillName={newSkillName}
              setNewSkillBody={setNewSkillBody}
              setNewSkillDesc={setNewSkillDesc}
              setNewSkillName={setNewSkillName}
              setShowSkillForm={setShowSkillForm}
              showSkillForm={showSkillForm}
              skills={skills}
            />
          )}
          {activeNav === "memory" && (
            <MemorySection
              handleCreateMemorySubmit={handleCreateMemorySubmit}
              handleDeleteMemory={handleDeleteMemory}
              handleUpdateMemorySubmit={handleUpdateMemorySubmit}
              isPending={isPending}
              memories={memories}
              newMemoryCategory={newMemoryCategory}
              newMemoryFact={newMemoryFact}
              newMemoryJid={newMemoryJid}
              setNewMemoryCategory={setNewMemoryCategory}
              setNewMemoryFact={setNewMemoryFact}
              setNewMemoryJid={setNewMemoryJid}
              setShowMemoryForm={setShowMemoryForm}
              showMemoryForm={showMemoryForm}
            />
          )}
          {activeNav === "reminders" && (
            <RemindersSection
              handleDeleteReminder={handleDeleteReminder}
              handleToggleReminderStatus={handleToggleReminderStatus}
              isPending={isPending}
              reminders={reminders}
            />
          )}
          {activeNav === "audit" && <AuditSection logs={logs} />}
          {activeNav === "database" && (
            <DatabaseSection isPending={isPending} notify={notify} />
          )}
        </div>
      </main>

      <CommandPalette commands={paletteCommands} />

      {feedbackMsg && (
        <div role="status" className="animate-fade-in border-border bg-card text-foreground fixed right-4 bottom-4 z-40 rounded-full border px-4 py-2 text-xs font-medium shadow-xl">
          {feedbackMsg}
        </div>
      )}
    </div>
  );
};

export const Route = createFileRoute("/")({
  loader: async (): Promise<DashboardData> => {
    try {
      return await getDashboardDataFn();
    } catch {
      throw redirect({ to: "/login" });
    }
  },
  component: DashboardPage,
});
