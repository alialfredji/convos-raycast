// Ways to start a new AI session. Node only, no Raycast imports, so scripts can test it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { shellQuote } from "./format.ts";
import type { TerminalApp } from "./types";
import type { Place } from "./work";

// Where a launcher opens. "terminal" follows the Terminal preference.
const PLACES = [
  "orca",
  "terminal",
  "warp",
  "iterm",
  "cloud",
  "desktop-code",
  "desktop-cowork",
  "desktop-chat",
] as const;
export type LauncherPlace = (typeof PLACES)[number];

export interface Launcher {
  id: string;
  title: string;
  in: LauncherPlace;
  run?: string; // shell command, for terminal launchers
  skipRun?: string; // command to use when skipping permissions, e.g. an alias
  alwaysSkips?: boolean; // the command adds --dangerously-skip-permissions itself
}

export type PermissionMode = "bypassPermissions" | "auto" | "acceptEdits" | "plan" | "default";

export const PERMISSIONS: { value: PermissionMode; title: string }[] = [
  { value: "bypassPermissions", title: "Skip All Permissions" },
  { value: "auto", title: "Auto: Asks Only for Risky Steps" },
  { value: "acceptEdits", title: "Accept Edits, Ask for Commands" },
  { value: "plan", title: "Plan First, Change Nothing" },
  { value: "default", title: "Ask Every Time" },
];

export function isPermissionMode(v: unknown): v is PermissionMode {
  return PERMISSIONS.some((p) => p.value === v);
}

// A command that always passes --dangerously-skip-permissions (like a company wrapper script) ignores
// --permission-mode. This setting turns skip mode off for that one session, so
// the chosen mode wins. Checked with claude 2.1.341.
export const NO_SKIP_SETTINGS = '{"permissions":{"disableBypassPermissionsMode":"disable"}}';

export const DEFAULT_LAUNCHERS: Omit<Launcher, "id">[] = [
  { title: "Claude", run: "claude", skipRun: "ccskip", in: "orca" },
  { title: "Claude · Work Azure", run: "work-claude azure", alwaysSkips: true, in: "terminal" },
  { title: "Claude · Work Copilot", run: "work-claude copilot", alwaysSkips: true, in: "terminal" },
  { title: "Code in the Claude App", in: "desktop-code" },
  { title: "Cowork in the Claude App", in: "desktop-cowork" },
  { title: "New Chat in the Claude App", in: "desktop-chat" },
];

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "launcher"
  );
}

export const isDesktop = (l: Launcher) => l.in.startsWith("desktop-");

// Reads the launchers file. Bad entries are skipped and reported, never fatal.
export function parseLaunchers(json: string): { launchers: Launcher[]; problems: string[] } {
  const problems: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return { launchers: [], problems: [`launchers.json is not valid JSON: ${(e as Error).message}`] };
  }
  if (!Array.isArray(raw)) return { launchers: [], problems: ["launchers.json must be a list: [ {…}, {…} ]"] };
  const seen = new Set<string>();
  const launchers: Launcher[] = [];
  raw.forEach((item, i) => {
    const o = (item ?? {}) as Record<string, unknown>;
    const title = typeof o.title === "string" ? o.title.trim() : "";
    const place = (typeof o.in === "string" ? o.in : "terminal") as LauncherPlace;
    const run = typeof o.run === "string" ? o.run.trim() : undefined;
    if (!title) return problems.push(`Entry ${i + 1} has no "title".`);
    if (!PLACES.includes(place)) return problems.push(`"${title}": "in" must be one of ${PLACES.join(", ")}.`);
    if (!place.startsWith("desktop-") && !run) return problems.push(`"${title}" needs a "run" command.`);
    let id = typeof o.id === "string" && o.id.trim() ? o.id.trim() : slug(title);
    while (seen.has(id)) id += "-2";
    seen.add(id);
    launchers.push({
      id,
      title,
      in: place,
      run,
      skipRun: typeof o.skipRun === "string" && o.skipRun.trim() ? o.skipRun.trim() : undefined,
      alwaysSkips: o.alwaysSkips === true,
    });
  });
  return { launchers, problems };
}

// Creates the file with the defaults the first time.
export function loadLaunchers(file: string): { launchers: Launcher[]; problems: string[] } {
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(DEFAULT_LAUNCHERS, null, 2) + "\n");
  }
  const result = parseLaunchers(readFileSync(file, "utf8"));
  if (result.launchers.length === 0) {
    // Never leave the screen empty: fall back to the defaults and say why.
    return { launchers: parseLaunchers(JSON.stringify(DEFAULT_LAUNCHERS)).launchers, problems: result.problems };
  }
  return result;
}

// Changes where one launcher opens and leaves the rest of the file as it is.
export function saveLauncherPlace(file: string, id: string, place: LauncherPlace): void {
  const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>[];
  // Ids can come from the title, so ask the parser which entry this is.
  const i = raw.findIndex((_, n) =>
    parseLaunchers(JSON.stringify(raw.slice(0, n + 1))).launchers.some((l) => l.id === id),
  );
  if (i < 0) throw new Error("This launcher isn't in launchers.json.");
  raw[i].in = place;
  writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
}

// The shell command a terminal launcher types, with permissions and first message.
export function buildCommand(l: Launcher, mode: PermissionMode, message = ""): string {
  const base = l.run ?? "claude";
  let cmd: string;
  if (mode === "bypassPermissions") {
    cmd = l.skipRun ?? (l.alwaysSkips ? base : `${base} --dangerously-skip-permissions`);
  } else if (l.alwaysSkips) {
    cmd = `${base} --settings ${shellQuote(NO_SKIP_SETTINGS)} --permission-mode ${mode}`;
  } else {
    cmd = `${base} --permission-mode ${mode}`;
  }
  const msg = message.trim();
  return msg ? `${cmd} ${shellQuote(msg)}` : cmd;
}

// The Claude app's own links (found in the app, not documented by Anthropic).
export function desktopLink(l: Launcher, dir: string, message = ""): string {
  const q = message.trim();
  // encodeURIComponent, not URLSearchParams: spaces become %20, never "+".
  const query = (pairs: [string, string][]) =>
    pairs
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join("&");
  if (l.in === "desktop-chat")
    return `claude://claude.ai/new?${query([
      ["surface", "chat"],
      ["q", q],
    ])}`;
  const host = l.in === "desktop-cowork" ? "cowork" : "code";
  return `claude://${host}/new?${query([
    ["folder", dir],
    ["q", q],
  ])}`;
}

export function terminalFor(l: Launcher, preferred: TerminalApp): TerminalApp {
  if (l.in === "warp" || l.in === "iterm") return l.in;
  return preferred;
}

// Orca and the cloud are places of their own, every other launcher types in a terminal.
export const launcherPlace = (l: Launcher): Place => (l.in === "orca" || l.in === "cloud" ? l.in : "terminal");
