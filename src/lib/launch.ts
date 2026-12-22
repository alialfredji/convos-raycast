// Reopens a conversation where it started. Node only, no Raycast imports.
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { resumeCommand } from "./convos.ts";
import { appleScriptString, shellQuote, terminalLabel, warpTabConfig } from "./format.ts";
import { buildCommand, desktopLink, isDesktop, terminalFor, type Launcher, type PermissionMode } from "./launchers.ts";
import { openWorkspace, orcaBin, startInOrca } from "./orca.ts";
import type { Convo, TerminalApp } from "./types";
import {
  cloudLink,
  firstMessage,
  inForkWorkspace,
  isPublic,
  limits,
  repoInfo,
  repoOfUrl,
  run,
  type Place,
  type WorkItem,
} from "./work.ts";

const openUrl = (target: string, app?: string) => run("/usr/bin/open", app ? ["-a", app, target] : [target]);

const APPS = {
  warp: "/Applications/Warp.app",
  iterm: "/Applications/iTerm.app",
  orca: "/Applications/Orca.app",
  vscode: "/Applications/Visual Studio Code.app",
  claude: "/Applications/Claude.app",
};

export function appInstalled(key: keyof typeof APPS): boolean {
  return existsSync(APPS[key]);
}

export function appPath(key: keyof typeof APPS): string {
  return APPS[key];
}

// "auto" = Warp, else iTerm, else Terminal.
export function pickTerminal(pref: string | undefined): TerminalApp {
  if (pref === "warp" && appInstalled("warp")) return "warp";
  if (pref === "iterm" && appInstalled("iterm")) return "iterm";
  if (pref === "terminal") return "terminal";
  if (appInstalled("warp")) return "warp";
  if (appInstalled("iterm")) return "iterm";
  return "terminal";
}

function folderOf(c: Convo): string {
  return c.dir && c.dir.startsWith("/") && existsSync(c.dir) ? c.dir : homedir();
}

// The tool's own resume command, without the leading `cd …&&` (we set the folder).
async function resumeShell(c: Convo, pref: string): Promise<string> {
  const { argv } = await resumeCommand(c.id, pref);
  return argv.map((a, i) => (i === 0 || /^[\w./:=@%+-]+$/.test(a) ? a : shellQuote(a))).join(" ");
}

// `config` names the Warp tab config file, so resume and new sessions don't clash.
export async function runInTerminal(
  dir: string,
  command: string,
  app: TerminalApp,
  config: { file: string; name: string } = { file: "convos-resume", name: "Convos resume" },
): Promise<void> {
  if (app === "warp") {
    // A Warp Tab Config opens a new tab in the front window and runs commands
    // in your own shell, so aliases and functions (ccskip, icc) work.
    const folder = join(homedir(), ".warp", "tab_configs");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${config.file}.toml`), warpTabConfig(dir, command, config.name));
    await openUrl(`warp://tab_config/${config.file}`);
    return;
  }
  if (app === "iterm") {
    const script = [
      `tell application "iTerm"`,
      `  activate`,
      `  set w to (create window with default profile)`,
      `  tell current session of w to write text ${appleScriptString(`cd ${shellQuote(dir)} && ${command}`)}`,
      `end tell`,
    ].join("\n");
    await run("/usr/bin/osascript", ["-e", script]);
    return;
  }
  // Terminal.app: a .command file opens in a new window, no Automation prompt.
  const file = join(tmpdir(), "convos-resume.command");
  // -i loads ~/.zshrc, so aliases and functions work here too.
  writeFileSync(file, `#!/bin/zsh -il\ncd ${shellQuote(dir)} || exit 1\nclear\n${command}\nexec $SHELL -l\n`);
  chmodSync(file, 0o755);
  await openUrl(file, "Terminal");
}

export interface LaunchResult {
  message: string; // shown as a HUD
}

export async function resumeInTerminal(c: Convo, terminal: TerminalApp, pref = ""): Promise<LaunchResult> {
  await runInTerminal(folderOf(c), await resumeShell(c, pref), terminal);
  return { message: `Resuming in ${terminalLabel(terminal)}` };
}

export async function openInDesktop(c: Convo): Promise<LaunchResult> {
  const link = c.appLink ?? `claude://resume?session=${encodeURIComponent(c.id)}`;
  await openUrl(link);
  return { message: "Opening in Claude desktop" };
}

async function resumeInOrca(c: Convo, terminal: TerminalApp, pref: string): Promise<LaunchResult> {
  const orca = orcaBin();
  if (orca) {
    try {
      const cmd = await resumeShell(c, pref);
      await run(orca, ["terminal", "create", "--worktree", `path:${folderOf(c)}`, "--command", cmd, "--focus"], {
        timeoutMs: 20_000,
      });
      await openUrl(APPS.orca).catch(() => undefined);
      return { message: "Resuming in Orca" };
    } catch {
      // Folder isn't an Orca workspace, or Orca isn't running: use the terminal.
    }
  }
  const r = await resumeInTerminal(c, terminal, pref);
  return { message: `${r.message} (Orca couldn't open it)` };
}

async function openInVsCode(c: Convo): Promise<LaunchResult> {
  await openUrl(folderOf(c), "Visual Studio Code");
  if (c.tool === "claude") {
    // Give VS Code a moment to open the folder's window, then open the session
    // in the Claude panel there.
    await new Promise((r) => setTimeout(r, 1500));
    await openUrl(`vscode://anthropic.claude-code/open?session=${encodeURIComponent(c.id)}`);
  }
  return { message: "Opening in VS Code" };
}

// Enter: reopen where it started.
export async function resumeWhereStarted(c: Convo, terminal: TerminalApp, pref = ""): Promise<LaunchResult> {
  switch (c.origin) {
    case "desktop":
      return openInDesktop(c);
    case "orca":
      return resumeInOrca(c, terminal, pref);
    case "vscode":
      return openInVsCode(c);
    default:
      return resumeInTerminal(c, terminal, pref);
  }
}

// --safe-mode leaves out the CLAUDE.md, hooks and MCP servers in a fork's code.
const safely = (l: Launcher): Launcher => ({ ...l, run: `${l.run ?? "claude"} --safe-mode` });

// New session: a terminal launcher types its command in the folder; a Claude app
// launcher opens the app's own link.
export async function startSession(
  l: Launcher,
  dir: string,
  mode: PermissionMode,
  message: string,
  terminal: TerminalApp,
): Promise<LaunchResult> {
  if (isDesktop(l)) {
    if (!appInstalled("claude")) throw new Error("The Claude app isn't installed in /Applications.");
    await openUrl(desktopLink(l, dir, message));
    return { message: `Opening ${l.title}` };
  }
  const app = terminalFor(l, terminal);
  const fork = await inForkWorkspace(dir);
  const command = buildCommand(fork ? safely(l) : l, fork ? "plan" : mode, message);
  await runInTerminal(dir, command, app, { file: "convos-new", name: "Convos new session" });
  return { message: `Starting ${l.title} in ${terminalLabel(app)}${fork ? ", in plan mode" : ""}` };
}

export interface WorkRequest {
  item: WorkItem;
  dir: string;
  place: Place;
  launcher: Launcher; // a terminal launcher: the Claude app can't open a workspace
  mode: PermissionMode;
  message: string; // what the user typed, may be empty
  readFirst: boolean; // pull requests and issues: read it and ask before doing anything
  terminal: TerminalApp;
}

// New work: a workspace, pull request, issue, branch or the folder itself, in Orca,
// a terminal tab or Claude Code in the cloud.
export async function startWork(r: WorkRequest): Promise<LaunchResult> {
  const message = firstMessage(r.item, r.message, r.readFirst);
  if (r.place === "cloud") {
    const github = (await repoInfo(r.dir))?.github;
    if (!github) throw new Error("The cloud needs a repo on GitHub.");
    await openUrl(cloudLink(github, r.item, message));
    return { message: "Press send to start it in the cloud" };
  }
  const { item } = r;
  const reads = item.kind === "pr" || item.kind === "issue";
  const publicRepo = reads && r.readFirst && (await isPublic(repoOfUrl(item.url)));
  const limit = limits(item, r.readFirst, publicRepo, item.kind === "folder" && (await inForkWorkspace(r.dir)));
  const launcher = limit.safe ? safely(r.launcher) : r.launcher;
  const command = buildCommand(launcher, limit.plan ? "plan" : r.mode, message);
  const note = limit.plan && r.mode !== "plan" ? ", in plan mode" : "";
  if (r.place === "orca") return { message: await startInOrca(r.item, r.dir, command, r.message.trim() !== "") };
  const app = terminalFor(r.launcher, r.terminal);
  const config = { file: "convos-new", name: "Convos new session" };
  if (r.item.kind === "folder") {
    await runInTerminal(r.dir, command, app, config);
    return { message: `Starting ${r.launcher.title} in ${terminalLabel(app)}` };
  }
  const w = await openWorkspace(r.item, r.dir);
  await runInTerminal(w.path, command, app, config);
  return { message: `Started ${w.name} in ${terminalLabel(app)}${note}` };
}
