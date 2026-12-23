// What a session can start from: a new workspace, the folder itself, a pull request,
// an issue or a branch. Node only, no Raycast imports, so scripts can test it.
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname } from "node:path";
import { childEnv } from "./convos.ts";

export type Place = "orca" | "terminal" | "cloud";

export const PLACES: { value: Place; title: string }[] = [
  { value: "orca", title: "Orca" },
  { value: "terminal", title: "Terminal" },
  { value: "cloud", title: "Claude Code in the Cloud" },
];

export const isPlace = (v: unknown): v is Place => PLACES.some((p) => p.value === v);

export type WorkItem =
  | { kind: "new"; name?: string } // no name: one is made from the folder and the date
  | { kind: "folder" }
  | { kind: "pr"; number: number; title: string; branch: string; url: string; draft: boolean; fork: boolean }
  | { kind: "issue"; number: number; title: string; url: string }
  | { kind: "branch"; branch: string; local: boolean };

export interface Worktree {
  path: string;
  branch?: string; // empty when detached
}

export interface RepoInfo {
  root: string; // the main checkout, also when `dir` is one of its worktrees
  defaultBranch: string;
  currentBranch: string;
  github?: string; // owner/name
  worktrees: Worktree[];
  changed: number; // uncommitted files in the main checkout
}

export function run(
  bin: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number; env?: Record<string, string> } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      {
        cwd: opts.cwd,
        // Never let git wait for a password nobody can type.
        env: { ...childEnv(), GIT_TERMINAL_PROMPT: "0", ...opts.env },
        timeout: opts.timeoutMs ?? 30_000,
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
      },
      (err, stdout, stderr) => (err ? reject(new Error((stderr || stdout || err.message).trim())) : resolve(stdout)),
    );
  });
}

// For looking only. Git downloads objects a repo says are missing, with commands from its settings.
const git = (cwd: string, args: string[]) => run("git", args, { cwd, env: { GIT_NO_LAZY_FETCH: "1" } });
const quiet = (p: Promise<string>) => p.then((s) => s.trim()).catch(() => "");

export const realPath = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

// ── names ───────────────────────────────────────────────────────────────────
export function nameSlug(s: string, max = 40): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// home-23-dec-1, home-23-dec-2, …
export function autoName(root: string, taken: string[], now = new Date()): string {
  const base = `${nameSlug(basename(root)) || "work"}-${now.getDate()}-${MONTHS[now.getMonth()]}`;
  const used = new Set(taken);
  let n = 1;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

const lastPart = (branch: string) => branch.split("/").pop() ?? branch;

export const takenNames = (worktrees: Worktree[], branches: string[] = []) => [
  ...worktrees.map((w) => basename(w.path)),
  ...worktrees.flatMap((w) => (w.branch ? [lastPart(w.branch)] : [])),
  ...branches.map(lastPart),
];

export function workspaceName(item: WorkItem, root: string, taken: string[], now?: Date): string {
  switch (item.kind) {
    case "pr":
      return `pr-${item.number}`;
    case "issue":
      return nameSlug(`${item.number}-${item.title}`);
    case "branch":
      return nameSlug(item.branch);
    default:
      return nameSlug((item.kind === "new" && item.name) || "") || autoName(root, taken, now);
  }
}

// ── first message ───────────────────────────────────────────────────────────
// Only pull requests and issues get one by themselves, and only when `readFirst` is on.
export function firstMessage(item: WorkItem, own: string, readFirst: boolean): string {
  const mine = own.trim();
  if (item.kind !== "pr" && item.kind !== "issue") return mine;
  if (!readFirst) return mine;
  const what = item.kind === "pr" ? "pull request" : "issue";
  const read = `Read this ${what} with its comments: ${item.url}`;
  if (mine) return `${read} Then: ${mine}`;
  return `${read} Tell me in a few short lines what it is about and where it stands. Then ask me what you need to know. Change nothing until I answer.`;
}

// A pull request from a fork is a stranger's code. It never gets a folder on this Mac, where
// its settings, git hooks and scripts could run. The cloud is a sandbox, so it opens there.
export const cloudOnly = (item: WorkItem) => item.kind === "pr" && item.fork;

// Anyone can write in a public repo's issues and pull requests. A session that starts by reading
// them must not skip permissions.
export const readsWork = (item: WorkItem, readFirst: boolean) =>
  readFirst && (item.kind === "pr" || item.kind === "issue");

// Documented link: https://code.claude.com/docs/en/web-quickstart#pre-fill-sessions
// It has no field for a branch, so the message has to name it.
export function cloudLink(github: string, item: WorkItem, message: string): string {
  const branch = item.kind === "branch" || (item.kind === "pr" && !item.fork) ? item.branch : "";
  // Without a message a fork still needs its address: the repo alone doesn't say which one.
  const text =
    message.trim() || (cloudOnly(item) && item.kind === "pr" ? `Look at this pull request: ${item.url}` : "");
  const prompt = [branch && `Work on the branch ${branch}.`, text].filter(Boolean).join(" ");
  return `https://claude.ai/code?repositories=${encodeURIComponent(github)}${prompt ? `&prompt=${encodeURIComponent(prompt)}` : ""}`;
}

// ── git ─────────────────────────────────────────────────────────────────────
export function parseWorktrees(porcelain: string): Worktree[] {
  return porcelain
    .split(/\n\s*\n/)
    .map((block) => {
      const field = (k: string) => block.match(new RegExp(`^${k} (.*)$`, "m"))?.[1];
      return { path: field("worktree") ?? "", branch: field("branch")?.replace(/^refs\/heads\//, "") };
    })
    .filter((w) => w.path);
}

export function githubName(remote: string): string | undefined {
  return remote.trim().match(/github\.com[:/]+([A-Za-z0-9][\w-]*\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
}

// Workspaces that agents make for themselves. Not something to start from.
export const isAgentWorktree = (w: Worktree) => w.path.includes("/.claude/worktrees/");

// origin/HEAD is missing in repos that were pushed instead of cloned. Then ask origin.
// The branch that happens to be checked out is the last resort, not the answer.
// Looking at a folder must not run its code, and `git status` can: a repo's own settings may name
// commands for it. A clone never brings those along, a downloaded folder with a .git can. So status
// only runs when every setting of the repo is one of these. In doubt, or on an error, it doesn't.
const HARMLESS = [
  /^core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|eol)$/,
  /^core\.hookspath$/, // STATUS turns hooks off
  /^remote\..*\.(url|pushurl|fetch|gh-resolved)$/,
  /^(branch|user|push|pull)\./,
  /^extensions\.worktreeconfig$/,
];

export async function harmlessSettings(root: string): Promise<boolean> {
  try {
    const out = await git(root, ["config", "--show-scope", "--includes", "--name-only", "--list"]);
    const own = out.split("\n").filter((l) => /^(local|worktree)\t/.test(l));
    return own.length > 0 && own.every((l) => HARMLESS.some((h) => h.test(l.slice(l.indexOf("\t") + 1))));
  } catch {
    return false;
  }
}

// No hooks, no index update, and no git inside submodules, which have settings of their own.
const STATUS = ["--no-optional-locks", "-c", "core.hooksPath=/dev/null", "status"];

async function defaultBranchOf(root: string, current: string, github?: string): Promise<string> {
  const known = await quiet(git(root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]));
  if (known) return known.replace(/^origin\//, "");
  if (github) {
    // Not `git ls-remote`: that follows the repo's settings, gh doesn't.
    const args = ["repo", "view", github, "--json", "defaultBranchRef", "-q", ".defaultBranchRef.name"];
    const name = await quiet(run("gh", args, { timeoutMs: 8_000 }));
    if (name) return name;
  }
  for (const name of ["main", "master"])
    for (const ref of [`refs/remotes/origin/${name}`, `refs/heads/${name}`]) if (await hasRef(root, ref)) return name;
  return current || "main";
}

export const hasRef = async (root: string, ref: string) =>
  (await quiet(git(root, ["rev-parse", "--verify", "--quiet", ref]))) !== "";

// undefined: not a git repo, or one without a commit.
export async function repoInfo(dir: string): Promise<RepoInfo | undefined> {
  const common = await quiet(git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]));
  if (!common || basename(common) !== ".git") return undefined;
  const root = dirname(common);
  const canCount = await harmlessSettings(root);
  const [head, remote, trees, status, commit] = await Promise.all([
    quiet(git(root, ["branch", "--show-current"])),
    quiet(git(root, ["remote", "get-url", "origin"])),
    quiet(git(root, ["worktree", "list", "--porcelain"])),
    canCount ? quiet(git(root, [...STATUS, "--porcelain", "--ignore-submodules=dirty"])) : "",
    quiet(git(root, ["rev-parse", "--verify", "HEAD"])),
  ]);
  if (!commit) return undefined;
  return {
    root,
    currentBranch: head,
    defaultBranch: await defaultBranchOf(root, head, githubName(remote)),
    github: githubName(remote),
    // Git still lists a workspace whose folder was deleted by hand.
    worktrees: parseWorktrees(trees).filter((w) => existsSync(w.path)),
    changed: status ? status.split("\n").length : 0,
  };
}

// Enter, without choosing: a new workspace, or the folder itself. The folder when there is no repo,
// when it is not the top of one (a subfolder, or a workspace you go back to), and in a terminal.
export const startsInFolder = (dir: string, repo: RepoInfo | undefined, place: Place): boolean =>
  !repo || place === "terminal" || realPath(dir) !== realPath(repo.root);

// The branch that is checked out where `dir` is.
export function branchAt(dir: string, repo: RepoInfo): string {
  const path = realPath(dir);
  const around = repo.worktrees.filter((w) => `${path}/`.startsWith(`${realPath(w.path)}/`));
  return around.sort((a, b) => b.path.length - a.path.length)[0]?.branch || repo.currentBranch;
}

export function parseBranches(out: string, skip: string[]): Extract<WorkItem, { kind: "branch" }>[] {
  const refs = out.split("\n").filter(Boolean);
  const local = new Set(refs.filter((r) => r.startsWith("refs/heads/")).map((r) => r.slice(11)));
  const seen = new Set([...skip, "HEAD"]);
  const rows: Extract<WorkItem, { kind: "branch" }>[] = [];
  for (const r of refs) {
    const branch = r.replace(/^refs\/(heads|remotes\/origin)\//, "");
    if (seen.has(branch)) continue;
    seen.add(branch);
    rows.push({ kind: "branch", branch, local: local.has(branch) });
  }
  return rows;
}

export async function listBranches(root: string, skip: string[]) {
  const out = await git(root, [
    "for-each-ref",
    "--sort=-committerdate",
    "--format=%(refname)",
    "refs/heads",
    "refs/remotes/origin",
  ]);
  return parseBranches(out, skip);
}

// A new branch starts from origin, unless the local branch has commits that aren't pushed yet.
export async function newBase(root: string, branch: string): Promise<string> {
  const remote = `origin/${branch}`;
  if (!(await quiet(git(root, ["rev-parse", "--verify", `refs/remotes/${remote}`])))) return branch;
  const unpushed = await quiet(git(root, ["rev-list", "--count", `${remote}..${branch}`]));
  return Number(unpushed) > 0 ? branch : remote;
}

// ── GitHub, through the gh CLI ──────────────────────────────────────────────
export function parsePrs(json: string): Extract<WorkItem, { kind: "pr" }>[] {
  return (JSON.parse(json) as Record<string, unknown>[]).map((p) => ({
    kind: "pr",
    number: Number(p.number),
    title: String(p.title),
    branch: String(p.headRefName),
    url: String(p.url),
    draft: p.isDraft === true,
    fork: p.isCrossRepository === true,
  }));
}

export function parseIssues(json: string): Extract<WorkItem, { kind: "issue" }>[] {
  return (JSON.parse(json) as Record<string, unknown>[]).map((i) => ({
    kind: "issue",
    number: Number(i.number),
    title: String(i.title),
    url: String(i.url),
  }));
}

// "owner/repo" or "owner/repo label:x", for tickets kept in another repo.
export function issueSource(text: string | undefined, github?: string): { repo: string; labels: string[] } | undefined {
  const [first, ...rest] = (text ?? "").trim().split(/\s+/).filter(Boolean);
  const words = first?.startsWith("label:") ? [first, ...rest] : rest;
  const repo = first && !first.startsWith("label:") ? first : github;
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return undefined;
  return { repo, labels: words.filter((w) => w.startsWith("label:")).map((w) => w.slice(6)) };
}

export const repoOfUrl = (url: string) => url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\//)?.[1];

// When GitHub can't tell, treat it as public: that is the careful answer.
export async function isPublic(repo: string | undefined): Promise<boolean> {
  if (!repo) return true;
  const args = ["repo", "view", repo, "--json", "visibility", "-q", ".visibility"];
  const v = await quiet(run("gh", args, { timeoutMs: 10_000 }));
  return v !== "PRIVATE" && v !== "INTERNAL";
}

export async function listPrs(github: string) {
  const fields = "number,title,headRefName,url,isDraft,isCrossRepository";
  return parsePrs(await run("gh", ["pr", "list", "-R", github, "--limit", "50", "--json", fields]));
}

export async function listIssues(src: { repo: string; labels: string[] }) {
  const labels = src.labels.flatMap((l) => ["--label", l]);
  const args = ["issue", "list", "-R", src.repo, "--limit", "100", "--json", "number,title,url", ...labels];
  return parseIssues(await run("gh", args));
}
