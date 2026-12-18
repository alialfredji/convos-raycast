// Quick Starts: a saved folder + launcher + permissions, launched in one step.
// Node only, no Raycast imports, so scripts can test it.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isPermissionMode, slug, type PermissionMode } from "./launchers.ts";

export interface QuickStart {
  id: string;
  title: string;
  folder: string; // may start with ~
  launcher: string; // a launcher id from launchers.json
  permission?: PermissionMode; // empty = the Default Permissions preference
  message?: string; // first message, optional
}

// Ships with one. Every entry, this one too, can be edited or deleted.
export const DEFAULT_QUICK_STARTS: QuickStart[] = [
  {
    id: "home",
    title: "New Home Session",
    folder: "~/dev/home",
    launcher: "claude",
    permission: "bypassPermissions",
  },
];

// Reads the file. Bad entries are skipped and reported, never fatal.
export function parseQuickStarts(json: string): { quickStarts: QuickStart[]; problems: string[] } {
  const problems: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return { quickStarts: [], problems: [`quickstarts.json is not valid JSON: ${(e as Error).message}`] };
  }
  if (!Array.isArray(raw)) return { quickStarts: [], problems: ["quickstarts.json must be a list: [ {…}, {…} ]"] };
  const seen = new Set<string>();
  const quickStarts: QuickStart[] = [];
  raw.forEach((item, i) => {
    const o = (item ?? {}) as Record<string, unknown>;
    const str = (k: string) => (typeof o[k] === "string" ? (o[k] as string).trim() : "");
    const title = str("title");
    if (!title) return problems.push(`Entry ${i + 1} has no "title".`);
    if (!str("folder")) return problems.push(`"${title}" needs a "folder".`);
    if (!str("launcher")) return problems.push(`"${title}" needs a "launcher" (an id from launchers.json).`);
    const id = uniqueId(str("id") || slug(title), seen);
    seen.add(id);
    quickStarts.push({
      id,
      title,
      folder: str("folder"),
      launcher: str("launcher"),
      permission: isPermissionMode(o.permission) ? o.permission : undefined,
      message: str("message") || undefined,
    });
  });
  return { quickStarts, problems };
}

export function uniqueId(base: string, taken: Set<string> | string[]): string {
  const has = (s: string) => (Array.isArray(taken) ? taken.includes(s) : taken.has(s));
  let id = base || "quick-start";
  for (let n = 2; has(id); n++) id = `${base}-${n}`;
  return id;
}

// Creates the file with the default the first time. An empty list stays empty:
// deleting every Quick Start is allowed.
export function loadQuickStarts(file: string): { quickStarts: QuickStart[]; problems: string[] } {
  if (!existsSync(file)) saveQuickStarts(file, DEFAULT_QUICK_STARTS);
  return parseQuickStarts(readFileSync(file, "utf8"));
}

export function saveQuickStarts(file: string, list: QuickStart[]): void {
  mkdirSync(dirname(file), { recursive: true });
  const clean = list.map((q) => {
    const o: Record<string, string> = { id: q.id, title: q.title, folder: q.folder, launcher: q.launcher };
    if (q.permission) o.permission = q.permission;
    if (q.message?.trim()) o.message = q.message.trim();
    return o;
  });
  // Write then rename, so a crash never leaves half a file.
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(clean, null, 2) + "\n");
  renameSync(tmp, file);
}

// Adds a new one, or replaces the one with `replaceId`. Returns the new list.
export function upsertQuickStart(list: QuickStart[], q: QuickStart, replaceId?: string): QuickStart[] {
  const i = replaceId ? list.findIndex((x) => x.id === replaceId) : -1;
  if (i >= 0) {
    const others = list.filter((_, j) => j !== i).map((x) => x.id);
    const next = [...list];
    next[i] = { ...q, id: uniqueId(q.id, others) };
    return next;
  }
  return [
    ...list,
    {
      ...q,
      id: uniqueId(
        q.id,
        list.map((x) => x.id),
      ),
    },
  ];
}
