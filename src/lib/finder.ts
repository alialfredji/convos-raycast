// "Ask Claude": a lean, read-only `claude -p` that may only run convos, and
// returns the sessions that match a plain-words question. Node only.
import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { childEnv } from "./convos.ts";

export interface Found {
  id: string;
  why: string;
}

export const FINDER_SCHEMA = {
  type: "object",
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, why: { type: "string" } },
        required: ["id", "why"],
      },
    },
  },
  required: ["results"],
};

export function finderPrompt(today: string): string {
  return [
    "You find past AI coding sessions for the user. You can only run the convos CLI through Bash:",
    "one plain command per call, no pipes, no other programs.",
    "Useful commands:",
    '- convos search "<words>" --json --no-refresh --limit 15   (full-text search inside every session)',
    "- convos list --compact --since 30d --limit 100             (recent catalog: id, tool, dir, title, prompt)",
    "- convos list --compact --dir <part of folder> --limit 50   (sessions in a folder)",
    "- convos show <id> --format digest --transcript             (read one session when unsure)",
    `Today is ${today}. Use --since or --until when the user mentions a time, --dir when they mention a folder or project.`,
    "Try a few searches with different words and synonyms before you answer.",
    "Return up to 8 sessions that best match what the user describes, best first. Only ids you saw in convos output.",
    'For each, "why" is one short plain sentence about what in that session matches. If nothing fits, return an empty list.',
  ].join("\n");
}

export function finderArgs(query: string, model: string, today: string): string[] {
  return [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--model",
    model,
    "--system-prompt",
    finderPrompt(today),
    // No user settings, hooks, plugins, MCP or skills: fast, and nothing else runs.
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--no-chrome",
    "--no-session-persistence",
    "--tools",
    "Bash",
    "--allowedTools",
    "Bash(convos search:*)",
    "Bash(convos list:*)",
    "Bash(convos show:*)",
    // Anything not allowed above is refused without asking.
    "--permission-mode",
    "dontAsk",
    "--json-schema",
    JSON.stringify(FINDER_SCHEMA),
    query,
  ];
}

function executable(p: string): boolean {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveClaude(): string | null {
  const home = process.env.HOME || homedir();
  const list = [
    join(home, ".local", "bin", "claude"),
    join(home, ".claude", "local", "claude"),
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
  ];
  return list.find(executable) ?? null;
}

// `convos search "jira sprint" --json --no-refresh --limit 15` -> `search "jira sprint"`
export function stepLabel(command: string): string {
  return command
    .replace(/^\s*(\S*\/)?convos\s+/, "")
    .replace(/\s--(json|no-refresh|compact|transcript)\b/g, "")
    .replace(/\s--(limit|format)\s+\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export type FinderEvent = { step: string } | { results: Found[] } | { error: string } | null;

// One line of `claude -p --output-format stream-json`.
export function parseFinderLine(line: string): FinderEvent {
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(line);
  } catch {
    return null;
  }
  if (d.type === "assistant") {
    const content = ((d.message as { content?: unknown[] })?.content ?? []) as Record<string, unknown>[];
    for (const c of content) {
      const cmd = (c.input as { command?: unknown } | undefined)?.command;
      if (c.type === "tool_use" && c.name === "Bash" && typeof cmd === "string") return { step: stepLabel(cmd) };
    }
    return null;
  }
  if (d.type === "result") {
    if (d.is_error || d.subtype !== "success") {
      return { error: String(d.result || d.subtype || "Claude stopped without an answer") };
    }
    const out = (d.structured_output ?? safeJson(d.result)) as { results?: unknown } | undefined;
    const raw = Array.isArray(out?.results) ? out.results : [];
    const results = raw
      .filter((r): r is Found => typeof r?.id === "string" && r.id.length > 0)
      .map((r) => ({ id: r.id, why: typeof r.why === "string" ? r.why : "" }));
    return { results };
  }
  return null;
}

function safeJson(s: unknown): unknown {
  try {
    return typeof s === "string" ? JSON.parse(s) : undefined;
  } catch {
    return undefined;
  }
}

export function friendlyFinderError(msg: string): string {
  if (/not logged in|login|authenticat|oauth|401/i.test(msg)) {
    return "Claude Code isn't signed in. Run `claude` in a terminal once and sign in.";
  }
  return msg.split("\n").find((l) => l.trim()) ?? msg;
}

export function runFinder(
  query: string,
  opts: { model: string; onStep?: (step: string) => void; signal?: AbortSignal; timeoutMs?: number },
): Promise<Found[]> {
  const claude = resolveClaude();
  if (!claude) return Promise.reject(new Error("Claude Code not found. Install it, then try again."));
  const today = new Date().toISOString().slice(0, 10);
  return new Promise((resolve, reject) => {
    const child = spawn(claude, finderArgs(query, opts.model, today), {
      cwd: process.env.HOME || homedir(),
      env: childEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      signal: opts.signal,
    });
    const timer = setTimeout(() => child.kill(), opts.timeoutMs ?? 150_000);
    let buf = "";
    let stderr = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const handle = (line: string) => {
      const ev = parseFinderLine(line);
      if (!ev) return;
      if ("step" in ev) opts.onStep?.(ev.step);
      else if ("results" in ev) finish(() => resolve(ev.results));
      else finish(() => reject(new Error(friendlyFinderError(ev.error))));
    };
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buf += chunk;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        handle(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => (stderr += chunk));
    child.on("error", (e) => {
      if (e.name === "AbortError") {
        const err = new Error("Cancelled");
        err.name = "AbortError";
        finish(() => reject(err));
      } else finish(() => reject(e));
    });
    child.on("close", (code) => {
      if (buf.trim()) handle(buf);
      finish(() =>
        reject(new Error(friendlyFinderError(stderr.trim() || `Claude stopped (exit ${code}) without an answer.`))),
      );
    });
  });
}
