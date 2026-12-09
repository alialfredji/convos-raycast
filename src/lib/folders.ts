// Folders to start a new session in. Node only, no Raycast imports.
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Convo } from "./types";

export function expandHome(p: string, home: string): string {
  if (p === "~") return home;
  if (p.startsWith("~/")) return join(home, p.slice(2));
  return p;
}

export function tildify(p: string, home: string): string {
  if (p === home) return "~";
  return p.startsWith(home + "/") ? "~" + p.slice(home.length) : p;
}

// Throwaway folders: macOS temp dirs and /tmp. Sessions there aren't worth reopening.
export function isTempDir(d: string): boolean {
  return /^\/(private\/)?(var\/folders|tmp)(\/|$)/.test(d) || /^\/var\/tmp(\/|$)/.test(d);
}

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

// Folders of past sessions, newest first, without temp, hidden, pinned or deleted ones.
export function recentDirs(
  convos: Convo[],
  opts: { hidden?: string[]; pinned?: string[]; limit?: number; exists?: (p: string) => boolean } = {},
): string[] {
  const skip = new Set([...(opts.hidden ?? []), ...(opts.pinned ?? [])]);
  const exists = opts.exists ?? isDir;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of [...convos].sort((a, b) => b.end - a.end)) {
    const d = c.dir?.replace(/\/+$/, "");
    if (!d || !d.startsWith("/") || seen.has(d)) continue;
    seen.add(d);
    if (skip.has(d) || isTempDir(d) || !exists(d)) continue;
    out.push(d);
    if (out.length >= (opts.limit ?? 40)) break;
  }
  return out;
}

export interface PathQuery {
  target: string; // full path the user typed, no trailing slash
  exists: boolean; // target is an existing folder
  blocked: boolean; // target exists but is a file
  completions: string[]; // folders on disk that start with what was typed
}

// Text that starts with ~ or / is a path. Lists matching folders next to it.
export function pathQuery(text: string, home: string, limit = 25): PathQuery | null {
  const t = text.trim();
  if (!t.startsWith("/") && !t.startsWith("~")) return null;
  if (t.startsWith("~") && t !== "~" && !t.startsWith("~/")) return null; // ~user isn't supported
  const full = expandHome(t, home);
  const target = full.length > 1 ? full.replace(/\/+$/, "") : full;
  const endsWithSlash = t.endsWith("/") || t === "~";
  const parent = endsWithSlash ? target : dirname(target);
  const partial = endsWithSlash ? "" : basename(target).toLowerCase();
  let completions: string[] = [];
  try {
    completions = readdirSync(parent, { withFileTypes: true })
      .filter((e) => {
        const name = e.name.toLowerCase();
        if (!name.startsWith(partial)) return false;
        if (e.name.startsWith(".") && !partial.startsWith(".")) return false;
        return e.isDirectory() || (e.isSymbolicLink() && isDir(join(parent, e.name)));
      })
      .map((e) => join(parent, e.name))
      .filter((p) => p !== target)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, limit);
  } catch {
    // parent doesn't exist or can't be read: nothing to complete
  }
  const exists = isDir(target);
  return { target, exists, blocked: !exists && existsSync(target), completions };
}
