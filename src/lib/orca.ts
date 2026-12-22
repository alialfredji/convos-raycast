// Drives Orca through its own CLI. Node only, no Raycast imports.
// Checked with Orca 1.4.319.
import { existsSync } from "node:fs";
import { basename } from "node:path";
import {
  newBase,
  realPath,
  repoInfo,
  run,
  takenNames,
  workspaceName,
  listBranches,
  type RepoInfo,
  type WorkItem,
} from "./work.ts";

const APP = "/Applications/Orca.app";

export function orcaBin(): string | undefined {
  return ["/usr/local/bin/orca", "/opt/homebrew/bin/orca", `${APP}/Contents/Resources/bin/orca`].find(existsSync);
}

async function orca<T = Record<string, unknown>>(args: string[], timeoutMs = 60_000): Promise<T> {
  const bin = orcaBin();
  if (!bin) throw new Error("Orca isn't installed.");
  let out: string;
  try {
    out = await run(bin, [...args, "--json"], { timeoutMs });
  } catch (e) {
    // With --json, errors are JSON too. Show only the message.
    throw new Error(errorText((e as Error).message));
  }
  const r = JSON.parse(out) as { ok: boolean; result: T };
  if (!r.ok) throw new Error(errorText(out));
  return r.result;
}

export function errorText(raw: string): string {
  try {
    const e = (JSON.parse(raw) as { error?: { message?: string } | string }).error;
    return (typeof e === "string" ? e : e?.message) || raw;
  } catch {
    return raw;
  }
}

// `orca open` can take the front, so only when Orca isn't running.
async function ensureRunning(): Promise<void> {
  const s = await orca<{ app?: { running?: boolean } }>(["status"]).catch(() => undefined);
  if (!s?.app?.running) await orca(["open"], 90_000);
}

async function ensureProject(path: string, kind: "git" | "folder"): Promise<void> {
  const { repos } = await orca<{ repos: { path: string }[] }>(["repo", "list"]);
  if (repos.some((r) => realPath(r.path) === realPath(path))) return;
  await orca(["repo", "add", "--path", path, "--kind", kind]);
}

const at = (path: string) => ["--worktree", `path:${path}`];

async function terminals(path: string): Promise<string[]> {
  const r = await orca<{ terminals: { handle: string }[] }>(["terminal", "list", ...at(path)]);
  return r.terminals.map((t) => t.handle);
}

const newTab = (path: string, command: string) =>
  orca(["terminal", "create", ...at(path), "--command", command, "--focus"]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// A new workspace opens with 1 tab by itself. Using it leaves no empty extra tab. The tab
// can take a moment, and Orca refuses text until it is ready. False: it never came.
async function typeInFirstTab(path: string, command: string): Promise<boolean> {
  for (let i = 0; i < 20; i++) {
    const [first] = await terminals(path);
    if (first) {
      try {
        await orca(["terminal", "send", "--terminal", first, "--text", command, "--enter"]);
        return true;
      } catch (e) {
        // Only this refusal means nothing was typed. Anything else must not be sent twice.
        if (!/terminal_not_writable/.test((e as Error).message)) throw e;
      }
    }
    await sleep(250);
  }
  return false;
}

export interface Workspace {
  path: string;
  name: string;
  existed: boolean;
}

// The branch a workspace for this item is on, once made.
const branchOf = (item: WorkItem) =>
  item.kind === "branch" ? item.branch : item.kind === "pr" ? (item.fork ? `pr-${item.number}` : item.branch) : "";

export function findWorkspace(item: WorkItem, repo: RepoInfo): Workspace | undefined {
  const branch = branchOf(item);
  const name = item.kind === "issue" ? workspaceName(item, repo.root, []) : "";
  const w = repo.worktrees.find((w) =>
    branch ? w.branch === branch : name && w.path !== repo.root && basename(w.path) === name,
  );
  return w && { path: w.path, name: basename(w.path), existed: true };
}

export function createArgs(item: WorkItem, repo: RepoInfo, name: string, base: string): string[] {
  const branch = branchOf(item);
  return [
    "worktree",
    "create",
    "--repo",
    `path:${repo.root}`,
    "--name",
    name,
    "--base-branch",
    base,
    // --pr only links the number. Naming the branch is what checks the real one out.
    ...(branch ? ["--branch", branch] : []),
    ...(item.kind === "pr" ? ["--pr", String(item.number)] : []),
    // A full link, because the issue can live in another repo.
    ...(item.kind === "issue" ? ["--reference", item.url] : []),
    "--no-parent",
    // A fork's orca.yaml could run a stranger's setup script.
    ...(item.kind === "pr" && item.fork ? ["--setup", "skip"] : []),
  ];
}

async function makeWorkspace(item: WorkItem, repo: RepoInfo): Promise<Workspace> {
  const git = (args: string[], timeoutMs = 30_000) => run("git", args, { cwd: repo.root, timeoutMs });
  const branch = branchOf(item);
  let base: string;
  if (item.kind === "pr" && item.fork) {
    await git(["fetch", "origin", `+refs/pull/${item.number}/head:refs/heads/${branch}`]);
    base = branch;
  } else if (branch) {
    const remote = `refs/remotes/origin/${branch}`;
    const fetched = git(["fetch", "origin", `+refs/heads/${branch}:${remote}`]);
    // A branch that only exists here has nothing to fetch.
    if (item.kind === "branch" && item.local) await fetched.catch(() => undefined);
    else await fetched;
    base = await git(["rev-parse", "--verify", remote]).then(
      () => `origin/${branch}`,
      () => branch,
    );
  } else {
    // Offline is fine: start from what we have.
    await git(["fetch", "origin", repo.defaultBranch], 8_000).catch(() => undefined);
    base = await newBase(repo.root, repo.defaultBranch);
  }
  const branches = item.kind === "new" ? (await listBranches(repo.root, [])).map((b) => b.branch) : [];
  const name = workspaceName(item, repo.root, takenNames(repo.worktrees, branches));
  const r = await orca<{ worktree: { path: string; displayName?: string } }>(
    // Not --activate: that shows the workspace before its first tab can take text.
    createArgs(item, repo, name, base),
    120_000,
  );
  const { path } = r.worktree;
  // An older local copy of the branch: bring it up to date when that is safe.
  if (branch && base.startsWith("origin/"))
    await run("git", ["merge", "--ff-only", base], { cwd: path }).catch(() => undefined);
  return { path, name: r.worktree.displayName || name, existed: false };
}

// Makes the workspace, or finds the one that is already there.
export async function openWorkspace(item: WorkItem, dir: string): Promise<Workspace> {
  const repo = await repoInfo(dir);
  if (!repo) throw new Error("This folder isn't a git repo with a commit, so it can't have workspaces.");
  const found = findWorkspace(item, repo);
  await ensureRunning();
  await ensureProject(repo.root, "git");
  if (found) return found;
  return makeWorkspace(item, repo);
}

// Starts `command` in Orca and shows it. Returns a line for the user.
export async function startInOrca(
  item: WorkItem,
  dir: string,
  command: string,
  hasOwnMessage = false,
): Promise<string> {
  let message: string;
  if (item.kind === "folder") {
    const repo = await repoInfo(dir);
    await ensureRunning();
    // A subfolder of a repo is its own place, so it is added as a plain folder.
    const known = repo?.worktrees.some((w) => realPath(w.path) === realPath(dir));
    if (known && repo) await ensureProject(repo.root, "git");
    else await ensureProject(dir, "folder");
    await newTab(dir, command);
    message = `Started in Orca, in ${basename(dir)}`;
  } else {
    const w = await openWorkspace(item, dir);
    if (!w.existed) {
      if (!(await typeInFirstTab(w.path, command))) await newTab(w.path, command);
      message = `Started ${w.name} in Orca`;
    } else if (hasOwnMessage || (await terminals(w.path)).length === 0) {
      await newTab(w.path, command);
      message = `Started in ${w.name}, which was already there`;
    } else {
      message = `${w.name} was already open in Orca`;
    }
    await orca(["worktree", "activate", ...at(w.path)]);
  }
  await run("/usr/bin/open", [APP]).catch(() => undefined);
  return message;
}
