// Runs the convos CLI. Node only (no Raycast imports) so scripts can test it
// with an empty environment, the way Raycast starts extensions.
import { execFile, execFileSync } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { errorSummary, parseVersion, versionAtLeast } from "./format.ts";
import type { Convo, Hit, ResumeCmd, Turn } from "./types";

export const MIN_VERSION = [0, 6, 0];

// Raycast gives extensions almost no environment: no PATH, sometimes no USER.
// Child processes get a normal one.
export function childEnv(): NodeJS.ProcessEnv {
  const home = process.env.HOME || homedir();
  let user = process.env.USER;
  try {
    user ||= userInfo().username;
  } catch {
    // keep whatever we have
  }
  const path = [
    join(home, ".local", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
    process.env.PATH ?? "",
  ]
    .filter(Boolean)
    .join(":");
  return { ...process.env, HOME: home, USER: user, PATH: path, LANG: process.env.LANG || "en_US.UTF-8" };
}

function executable(p: string): boolean {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function candidates(pref?: string): string[] {
  const home = process.env.HOME || homedir();
  const list = [join(home, ".local", "bin", "convos"), "/opt/homebrew/bin/convos", "/usr/local/bin/convos"];
  return pref?.trim() ? [pref.trim().replace(/^~(?=\/)/, home), ...list] : list;
}

export class ConvosMissing extends Error {
  found?: string; // the too-old install, when there is one
  constructor(message: string, found?: string) {
    super(message);
    this.found = found;
  }
}

let resolved: { pref: string; path: string } | undefined;

// First installed convos that is new enough. Cached for the life of the command.
export function resolveConvos(pref = ""): string {
  if (resolved && resolved.pref === pref) return resolved.path;
  let oldOne: string | undefined;
  for (const p of candidates(pref)) {
    if (!executable(p)) continue;
    let out = "";
    try {
      out = execFileSync(p, ["--version"], { env: childEnv(), encoding: "utf8", timeout: 10_000 });
    } catch {
      continue;
    }
    if (versionAtLeast(parseVersion(out), MIN_VERSION)) {
      resolved = { pref, path: p };
      return p;
    }
    oldOne ??= `${p} (${out.trim()})`;
  }
  throw new ConvosMissing(
    oldOne ? `convos is too old: ${oldOne}. Needs 0.6.0 or newer.` : "convos is not installed.",
    oldOne,
  );
}

export function runConvos(args: string[], pref = "", timeoutMs = 120_000, signal?: AbortSignal): Promise<string> {
  const bin = resolveConvos(pref);
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      { env: childEnv(), maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs, encoding: "utf8", signal },
      (err, stdout, stderr) => {
        if (!err) return resolve(stdout);
        // A newer keystroke or selection replaced this call: not an error to show.
        if (signal?.aborted) return reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        reject(new Error(`convos ${args[0]} failed: ${errorSummary(stderr || "", err.message)}`));
      },
    );
  });
}

export async function listConvos(opts: { all?: boolean; limit?: number; pref?: string } = {}): Promise<Convo[]> {
  const args = ["list", "--json"];
  if (opts.all) args.push("--all");
  if (opts.limit) args.push("--limit", String(opts.limit));
  const out = JSON.parse(await runConvos(args, opts.pref));
  return out.sessions as Convo[];
}

export async function searchConvos(
  query: string,
  opts: { all?: boolean; refresh?: boolean; limit?: number; pref?: string; signal?: AbortSignal } = {},
): Promise<Hit[]> {
  const args = ["search", query, "--limit", String(opts.limit ?? 60)];
  if (opts.all) args.push("--all");
  if (!opts.refresh) args.push("--no-refresh");
  // The first search may build the index (seconds to a minute); typing after that is fast.
  const out = JSON.parse(await runConvos(args, opts.pref, opts.refresh ? 600_000 : 60_000, opts.signal));
  return out.hits as Hit[];
}

export async function transcript(
  id: string,
  opts: { tail?: number; pref?: string; signal?: AbortSignal } = {},
): Promise<Turn[]> {
  const args = ["show", id, "--json", "--transcript"];
  if (opts.tail) args.push("--tail", String(opts.tail));
  const out = JSON.parse(await runConvos(args, opts.pref, 120_000, opts.signal));
  return (out.transcript ?? []) as Turn[];
}

export async function resumeCommand(id: string, pref = ""): Promise<ResumeCmd> {
  return JSON.parse(await runConvos(["resume", id, "--print-cmd"], pref)) as ResumeCmd;
}
