// Pure helpers: no Raycast or Node imports, so scripts/unit-test.ts can run them.
import type { Convo, Origin, TerminalApp, ToolCall, Turn } from "./types";

const HOME_RE = /^\/Users\/[^/]+/;

export function shortDir(dir: string): string {
  return dir.replace(HOME_RE, "~");
}

const TOOL_LABELS: Record<string, string> = {
  claude: "Claude Code",
  opencode: "OpenCode",
  omp: "omp",
  cursor: "Cursor",
  "copilot-cli": "Copilot CLI",
  "copilot-vscode": "Copilot",
  codex: "Codex",
};

export function toolLabel(tool: string): string {
  return TOOL_LABELS[tool] ?? tool;
}

export function terminalLabel(app: TerminalApp): string {
  return app === "warp" ? "Warp" : app === "iterm" ? "iTerm" : "Terminal";
}

// The app a session reopens in, as shown to the user.
export function opensIn(c: Convo, terminal: TerminalApp): string {
  switch (c.origin) {
    case "orca":
      return "Orca";
    case "desktop":
      return "Claude desktop app";
    case "vscode":
      return "VS Code";
    default:
      return terminalLabel(terminal);
  }
}

export function primaryActionTitle(c: Convo, terminal: TerminalApp): string {
  switch (c.origin) {
    case "desktop":
      return "Open in Claude Desktop";
    case "vscode":
      return "Open in VS Code";
    case "orca":
      return "Resume in Orca";
    default:
      return `Resume in ${terminalLabel(terminal)}`;
  }
}

export function originLabel(o: Origin | undefined): string {
  switch (o) {
    case "orca":
      return "Orca";
    case "desktop":
      return "Claude desktop";
    case "vscode":
      return "VS Code";
    case "automation":
      return "Script run";
    default:
      return "Terminal";
  }
}

// ── time ────────────────────────────────────────────────────────────────────
function dayStart(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export const SECTIONS = ["Today", "Yesterday", "This Week", "This Month", "Older"] as const;
export type Section = (typeof SECTIONS)[number];

export function sectionOf(ms: number, now = Date.now()): Section {
  const days = Math.round((dayStart(now) - dayStart(ms)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "This Week";
  if (days < 31) return "This Month";
  return "Older";
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// "15:54" today, "Mon" this week, "21 Nov" this year, "21 Nov 2025" before.
export function timeLabel(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const days = Math.round((dayStart(now) - dayStart(ms)) / 86_400_000);
  if (days <= 0) return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (days === 1) return "Yesterday";
  if (days < 7) return DAYS[d.getDay()];
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === new Date(now).getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export function fullTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// Written to in the last 5 minutes: probably still open somewhere.
export function isActive(c: Convo, now = Date.now()): boolean {
  return now - c.end < 5 * 60_000;
}

// ── search keywords ─────────────────────────────────────────────────────────
// Raycast's built-in filter matches title + keywords. Give it the folder, the
// tool, where it opens and the words of the first prompt.
export function keywordsFor(c: Convo): string[] {
  const words = c.firstPrompt
    .toLowerCase()
    .split(/[^\p{L}\p{N}#._-]+/u)
    .filter((w) => w.length > 2)
    .slice(0, 40);
  const dirParts = c.dir.split("/").filter(Boolean).slice(-3);
  return [...new Set([shortDir(c.dir), ...dirParts, toolLabel(c.tool), originLabel(c.origin), ...words])];
}

// ── preview & transcript ────────────────────────────────────────────────────
function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function clip(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}

function toolLine(t: ToolCall): string {
  const input = t.input && typeof t.input === "object" ? (t.input as Record<string, unknown>) : {};
  const detail = [input.command, input.file_path, input.path, input.pattern, input.description, input.url].find(
    (v) => typeof v === "string" && v,
  ) as string | undefined;
  return detail ? `${t.name}: ${clip(oneLine(detail), 80)}` : t.name;
}

// The latest exchange: from your last message to the end, text turns only,
// so a run of tool calls doesn't hide what was said.
export function previewTurns(turns: Turn[], max = 4): Turn[] {
  const text = turns.filter((t) => t.text.trim());
  if (text.length === 0) return [];
  let lastUser = -1;
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i].role === "user") {
      lastUser = i;
      break;
    }
  }
  const from = lastUser === -1 ? Math.max(0, text.length - max) : lastUser;
  const slice = text.slice(from);
  // Keep the user message plus the newest replies.
  return slice.length <= max ? slice : [slice[0], ...slice.slice(-(max - 1))];
}

// Markdown would turn transcript text into headings, tables and HTML. Show it
// as plain prose instead, while keeping it readable.
export function escapeMarkdown(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/([`*_[\]<>|#])/g, "\\$1")
    .replace(/^(\s*)([-+]|\d+\.)(\s)/gm, "$1\\$2$3");
}

function turnBlock(t: Turn, limit: number): string {
  const who = t.role === "user" ? "**You**" : "**Assistant**";
  const body = escapeMarkdown(clip(t.text.trim(), limit)).replace(/\n{3,}/g, "\n\n");
  return `${who}\n\n${body}`;
}

export function previewMarkdown(c: Convo, turns: Turn[] | undefined, snippet?: string): string {
  const parts = [`## ${escapeMarkdown(c.title)}`];
  if (snippet) parts.push(`> ${escapeMarkdown(oneLine(snippet))}`);
  if (turns === undefined) {
    parts.push("_Loading…_");
  } else {
    const shown = previewTurns(turns);
    if (shown.length === 0) {
      parts.push(c.firstPrompt ? turnBlock({ role: "user", text: c.firstPrompt }, 600) : "_No messages._");
    } else {
      for (const t of shown) parts.push(turnBlock(t, t.role === "user" ? 500 : 700));
    }
  }
  return parts.join("\n\n");
}

// Full conversation. Raycast slows down on huge markdown, so keep the newest
// turns up to a size budget and say what was left out.
export function transcriptMarkdown(c: Convo, turns: Turn[], budget = 120_000): string {
  const blocks: string[] = [];
  let size = 0;
  let toolRun: string[] = [];
  const flushTools = () => {
    if (toolRun.length === 0) return;
    const shown = toolRun.slice(0, 3).map((x) => escapeMarkdown(x));
    const more = toolRun.length > 3 ? ` and ${toolRun.length - 3} more` : "";
    blocks.push(`_Tools: ${shown.join(" · ")}${more}_`);
    toolRun = [];
  };
  for (const t of turns) {
    if (t.text.trim()) {
      flushTools();
      blocks.push(turnBlock(t, 4000));
    }
    for (const tool of t.tools ?? []) toolRun.push(toolLine(tool));
  }
  flushTools();

  const kept: string[] = [];
  for (let i = blocks.length - 1; i >= 0; i--) {
    size += blocks[i].length;
    if (size > budget) break;
    kept.unshift(blocks[i]);
  }
  const head = [`# ${escapeMarkdown(c.title)}`];
  if (kept.length < blocks.length) {
    head.push(
      `_Showing the last ${kept.length} of ${blocks.length} blocks. The full file is in ${escapeMarkdown(shortDir(c.file))}._`,
    );
  }
  if (kept.length === 0)
    head.push(c.firstPrompt ? turnBlock({ role: "user", text: c.firstPrompt }, 4000) : "_No messages._");
  return [...head, ...kept].join("\n\n---\n\n");
}

// ── quoting for the launchers ───────────────────────────────────────────────
export function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

// TOML basic string. JSON escaping is valid TOML for these characters.
export function tomlString(s: string): string {
  return JSON.stringify(s).replace(/[\u007f]/g, "\\u007f");
}

export function appleScriptString(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function warpTabConfig(dir: string, command: string, name = "Convos resume"): string {
  return [
    `# Written by the Convos Raycast extension each time it opens a session.`,
    `name = ${tomlString(name)}`,
    ``,
    `[[panes]]`,
    `id = "main"`,
    `type = "terminal"`,
    `directory = ${tomlString(dir)}`,
    `commands = [${tomlString(command)}]`,
    ``,
  ].join("\n");
}

// ── versions ────────────────────────────────────────────────────────────────
export function parseVersion(out: string): number[] | null {
  const m = out.match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function versionAtLeast(v: number[] | null, min: number[]): boolean {
  if (!v) return false;
  for (let i = 0; i < 3; i++) {
    if (v[i] !== min[i]) return v[i] > min[i];
  }
  return true;
}

// Bun prints a crash as a block of source lines ("364 |   prepare(...)") before
// the real message, so the first 400 characters say nothing. Pull out the line
// that names the error; fall back to the last meaningful line.
export function errorSummary(stderr: string, fallback = "unknown error"): string {
  const lines = stderr
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^\d+\s*\|/.test(l) && !/^\^+$/.test(l) && !/^at\s/.test(l));
  const named = lines.find((l) => /^[A-Za-z]*Error\b.*:/.test(l) || /^error:/i.test(l));
  return (named ?? lines[lines.length - 1] ?? fallback).slice(0, 300);
}
