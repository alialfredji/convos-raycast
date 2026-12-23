// Pure-logic tests: node scripts/unit-test.ts
import assert from "node:assert/strict";
import {
  errorSummary,
  appleScriptString,
  escapeMarkdown,
  keywordsFor,
  parseVersion,
  previewTurns,
  primaryActionTitle,
  sectionOf,
  timeLabel,
  tomlString,
  transcriptMarkdown,
  versionAtLeast,
  warpTabConfig,
} from "../src/lib/format.ts";
import { createArgs, errorText, findWorkspace, openWorkspace, prepare } from "../src/lib/orca.ts";
import {
  autoName,
  cloudLink,
  branchAt,
  cloudOnly,
  firstMessage,
  githubName,
  issueSource,
  nameSlug,
  newBase,
  parseBranches,
  parseIssues,
  parsePrs,
  parseWorktrees,
  readsWork,
  harmlessSettings,
  listBranches,
  repoInfo,
  type RepoInfo,
  startsInFolder,
  repoOfUrl,
  workspaceName,
  type WorkItem,
} from "../src/lib/work.ts";
import type { Convo, Turn } from "../src/lib/types.ts";
import {
  DEFAULT_LAUNCHERS,
  NO_SKIP_SETTINGS,
  buildCommand,
  desktopLink,
  launcherPlace,
  loadLaunchers,
  parseLaunchers,
  saveLauncherPlace,
  type Launcher,
} from "../src/lib/launchers.ts";
import { isTempDir, pathQuery, recentDirs, tildify } from "../src/lib/folders.ts";
import { parseFinderLine, stepLabel } from "../src/lib/finder.ts";
import {
  DEFAULT_QUICK_STARTS,
  loadQuickStarts,
  parseQuickStarts,
  saveQuickStarts,
  uniqueId,
  upsertQuickStart,
} from "../src/lib/quickstarts.ts";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

let n = 0;
const t = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`ok ${name}`);
};

const convo = (over: Partial<Convo> = {}): Convo => ({
  id: "abc",
  tool: "claude",
  dir: "/Users/ali/dev/app",
  title: "Fix the deploy",
  firstPrompt: "the deploy fails on staging, check the PROJ-123 logs",
  start: 0,
  end: 0,
  msgCount: 4,
  file: "/x.jsonl",
  origin: "terminal",
  ...over,
});

const now = new Date(2026, 11, 9, 16, 0).getTime();
const at = (d: number, h = 10) => new Date(2026, 11, d, h, 5).getTime();

t("sections by day", () => {
  assert.equal(sectionOf(at(9), now), "Today");
  assert.equal(sectionOf(at(8), now), "Yesterday");
  assert.equal(sectionOf(at(4), now), "This Week");
  assert.equal(sectionOf(at(1), now), "This Month");
  assert.equal(sectionOf(new Date(2026, 10, 20).getTime(), now), "This Month");
  assert.equal(sectionOf(new Date(2026, 5, 1).getTime(), now), "Older");
});

t("time labels", () => {
  assert.equal(timeLabel(at(9, 9), now), "09:05");
  assert.equal(timeLabel(at(8), now), "Yesterday");
  assert.equal(timeLabel(at(7), now), "Mon");
  assert.equal(timeLabel(new Date(2026, 10, 21).getTime(), now), "21 Nov");
  assert.equal(timeLabel(new Date(2025, 10, 21).getTime(), now), "21 Nov 2025");
});

t("primary action follows origin", () => {
  assert.equal(primaryActionTitle(convo(), "warp"), "Resume in Warp");
  assert.equal(primaryActionTitle(convo({ origin: "orca" }), "warp"), "Resume in Orca");
  assert.equal(primaryActionTitle(convo({ origin: "desktop" }), "iterm"), "Open in Claude Desktop");
  assert.equal(primaryActionTitle(convo({ origin: "vscode" }), "iterm"), "Open in VS Code");
  assert.equal(primaryActionTitle(convo({ origin: undefined }), "iterm"), "Resume in iTerm");
});

t("keywords carry folder, tool and prompt words", () => {
  const k = keywordsFor(convo());
  for (const w of ["~/dev/app", "app", "Claude Code", "Terminal", "deploy", "proj-123"]) assert.ok(k.includes(w), w);
});

t("preview starts at your last message and skips tool-only turns", () => {
  const turns: Turn[] = [
    { role: "user", text: "old question" },
    { role: "assistant", text: "old answer" },
    { role: "user", text: "new question" },
    { role: "assistant", text: "", tools: [{ name: "Bash", input: { command: "ls" } }] },
    { role: "assistant", text: "a" },
    { role: "assistant", text: "b" },
    { role: "assistant", text: "c" },
    { role: "assistant", text: "d" },
  ];
  assert.deepEqual(
    previewTurns(turns).map((x) => x.text),
    ["new question", "b", "c", "d"],
  );
  assert.deepEqual(
    previewTurns([{ role: "assistant", text: "only" }]).map((x) => x.text),
    ["only"],
  );
  assert.deepEqual(previewTurns([]), []);
});

t("markdown from transcripts is escaped", () => {
  assert.equal(escapeMarkdown("# hi *x* <b>"), "\\# hi \\*x\\* \\<b\\>");
  assert.equal(escapeMarkdown("- item"), "\\- item");
});

t("transcript keeps the newest turns within budget", () => {
  const turns: Turn[] = Array.from({ length: 50 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    text: `m${i} ${"x".repeat(100)}`,
  }));
  const md = transcriptMarkdown(convo(), turns, 1000);
  assert.ok(md.includes("m49"));
  assert.ok(!md.includes("m0 "));
  assert.ok(md.includes("Showing the last"));
  const tools = transcriptMarkdown(convo(), [
    { role: "assistant", text: "", tools: [{ name: "Read", input: { file_path: "/a" } }] },
  ]);
  assert.ok(tools.includes("Tools: Read: /a"));
});

t("quoting for Warp and iTerm", () => {
  assert.equal(tomlString(`a "b" \\ c`), `"a \\"b\\" \\\\ c"`);
  assert.equal(appleScriptString(`cd 'x' && say "hi" \\`), `"cd 'x' && say \\"hi\\" \\\\"`);
  const cfg = warpTabConfig("/Users/a/my dir", "claude --resume abc");
  assert.match(cfg, /directory = "\/Users\/a\/my dir"/);
  assert.match(cfg, /commands = \["claude --resume abc"\]/);
});

t("version check", () => {
  assert.ok(versionAtLeast(parseVersion("convos 0.6.0"), [0, 6, 0]));
  assert.ok(versionAtLeast(parseVersion("convos 1.0.2"), [0, 6, 0]));
  assert.ok(!versionAtLeast(parseVersion("convos 0.5.1"), [0, 6, 0]));
  assert.ok(!versionAtLeast(parseVersion("garbage"), [0, 6, 0]));
});

t("error summary skips bun source dump", () => {
  const bun = [
    "364 |     SQL.setUpdateHook(this.#handle, 9, hook, this, this.#internalFlags);",
    "365 |   }",
    "369 |     return new Statement(SQL.prepare(this.#handle, query));",
    "                                ^",
    "SQLiteError: database is locked",
    "      errno: 5,",
    "      at [prepareOwned] (bun:sqlite:369:37)",
  ].join("\n");
  assert.equal(errorSummary(bun), "SQLiteError: database is locked");
  assert.equal(errorSummary("Session not found in index.\n"), "Session not found in index.");
  assert.equal(errorSummary("", "Command failed"), "Command failed");
});

// ── new sessions ────────────────────────────────────────────────────────────
const launchers = parseLaunchers(JSON.stringify(DEFAULT_LAUNCHERS)).launchers;
const byTitle = (t: string) => launchers.find((l) => l.title === t) as Launcher;

t("default launchers parse", () => {
  assert.equal(launchers.length, 6);
  assert.deepEqual(
    launchers.map((l) => l.id),
    [
      "claude",
      "claude-work-azure",
      "claude-work-copilot",
      "code-in-the-claude-app",
      "cowork-in-the-claude-app",
      "new-chat-in-the-claude-app",
    ],
  );
});

t("a launcher decides where it opens, and changing that leaves the rest of the file alone", () => {
  const dir = mkdtempSync(join(tmpdir(), "convos-launchers-"));
  const file = join(dir, "launchers.json");
  try {
    const mine = [
      { title: "", run: "broken" },
      { title: "Claude", run: "claude", in: "terminal", note: "kept" },
      { title: "Claude", run: "wrapper", alwaysSkips: true, in: "warp" },
      { title: "Chat", in: "desktop-chat" },
    ];
    writeFileSync(file, JSON.stringify(mine));
    const places = () => loadLaunchers(file).launchers.map((l) => [l.id, launcherPlace(l)]);
    assert.deepEqual(places(), [
      ["claude", "terminal"],
      ["claude-2", "terminal"],
      ["chat", "terminal"],
    ]);
    saveLauncherPlace(file, "claude-2", "orca");
    saveLauncherPlace(file, "claude", "cloud");
    assert.deepEqual(places(), [
      ["claude", "cloud"],
      ["claude-2", "orca"],
      ["chat", "terminal"],
    ]);
    mine[1].in = "cloud";
    mine[2].in = "orca";
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), mine);
    assert.throws(() => saveLauncherPlace(file, "nope", "orca"), /isn't in launchers/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

t("only a real GitHub name counts as one", () => {
  assert.equal(githubName("git@github.com:me/my.app.git"), "me/my.app");
  assert.equal(githubName("https://github.com/me/app/"), "me/app");
  assert.equal(githubName("https://github.com/--web/app"), undefined);
});

t("Enter makes a workspace only in Orca or the cloud, at the top of a repo", () => {
  const repo = {
    root: "/x/app",
    currentBranch: "main",
    defaultBranch: "main",
    github: "me/app",
    changed: 0,
    worktrees: [
      { path: "/x/app", branch: "main" },
      { path: "/x/app/trees/one", branch: "feat/one" },
    ],
  } as RepoInfo;
  assert.equal(startsInFolder("/x/app", repo, "orca"), false);
  assert.equal(startsInFolder("/x/app", repo, "cloud"), false);
  assert.equal(startsInFolder("/x/app", repo, "terminal"), true);
  assert.equal(startsInFolder("/x/app/docs", repo, "orca"), true);
  assert.equal(startsInFolder("/x/app/trees/one", repo, "orca"), true);
  assert.equal(startsInFolder("/x/plain", undefined, "orca"), true);
  assert.deepEqual(
    ["/x/app", "/x/app/docs", "/x/app/trees/one/src"].map((d) => branchAt(d, repo)),
    ["main", "main", "feat/one"],
  );
});

t("bad launcher entries are reported, not fatal", () => {
  const r = parseLaunchers(
    JSON.stringify([
      { title: "A", run: "a" },
      { run: "x" },
      { title: "B", in: "moon" },
      { title: "C" },
      { title: "A", run: "b" },
    ]),
  );
  assert.deepEqual(
    r.launchers.map((l) => l.id),
    ["a", "a-2"],
  );
  assert.equal(r.problems.length, 3);
  assert.match(parseLaunchers("{oops").problems[0], /not valid JSON/);
});

t("commands follow the permission choice", () => {
  const claude = byTitle("Claude");
  const azure = byTitle("Claude · Work Azure");
  assert.equal(buildCommand(claude, "bypassPermissions"), "ccskip");
  assert.equal(buildCommand(claude, "plan"), "claude --permission-mode plan");
  assert.equal(buildCommand(azure, "bypassPermissions"), "work-claude azure");
  // work-claude always skips, so other modes switch skipping off for that session
  assert.equal(
    buildCommand(azure, "acceptEdits", "fix the build"),
    `work-claude azure --settings '${NO_SKIP_SETTINGS}' --permission-mode acceptEdits 'fix the build'`,
  );
  assert.equal(buildCommand(claude, "default", "it's broken"), `claude --permission-mode default 'it'\\''s broken'`);
  const plain: Launcher = { id: "x", title: "X", in: "terminal", run: "claude" };
  assert.equal(buildCommand(plain, "bypassPermissions"), "claude --dangerously-skip-permissions");
});

t("Claude app links", () => {
  assert.equal(
    desktopLink(byTitle("Code in the Claude App"), "/Users/a/dev/my app", "fix it"),
    "claude://code/new?folder=%2FUsers%2Fa%2Fdev%2Fmy%20app&q=fix%20it",
  );
  assert.equal(desktopLink(byTitle("Cowork in the Claude App"), "/x"), "claude://cowork/new?folder=%2Fx");
  assert.equal(
    desktopLink(byTitle("New Chat in the Claude App"), "/x", "hi"),
    "claude://claude.ai/new?surface=chat&q=hi",
  );
});

t("temp folders are dropped", () => {
  assert.ok(isTempDir("/private/var/folders/x/T/abc"));
  assert.ok(isTempDir("/private/tmp/claude-501/s"));
  assert.ok(isTempDir("/tmp"));
  assert.ok(!isTempDir("/Users/a/dev/tmpl"));
  assert.ok(!isTempDir("/Users/a/tmp"));
});

t("recent folders: newest first, unique, filtered", () => {
  const cs = [
    convo({ dir: "/a", end: 1 }),
    convo({ dir: "/b/", end: 3 }),
    convo({ dir: "/a", end: 5 }),
    convo({ dir: "/private/tmp/x", end: 9 }),
    convo({ dir: "/gone", end: 8 }),
    convo({ dir: "/pinned", end: 7 }),
    convo({ dir: "/hidden", end: 6 }),
  ];
  const got = recentDirs(cs, { pinned: ["/pinned"], hidden: ["/hidden"], exists: (p) => p !== "/gone" });
  assert.deepEqual(got, ["/a", "/b"]);
});

t("typed paths complete from disk", () => {
  const home = mkdtempSync(join(tmpdir(), "convos-test-"));
  try {
    for (const d of ["dev/work/api", "dev/work/api-jira", "dev/work/Other", "dev/.hidden"]) {
      mkdirSync(join(home, d), { recursive: true });
    }
    writeFileSync(join(home, "dev/work/api-notes.txt"), "");
    const q = pathQuery("~/dev/work/a", home)!;
    assert.deepEqual(
      q.completions.map((p) => tildify(p, home)),
      ["~/dev/work/api", "~/dev/work/api-jira"],
    );
    assert.equal(q.exists, false);
    const exact = pathQuery("~/dev/work/api", home)!;
    assert.equal(exact.exists, true);
    assert.deepEqual(
      exact.completions.map((p) => tildify(p, home)),
      ["~/dev/work/api-jira"],
    );
    assert.deepEqual(
      pathQuery("~/dev/", home)!.completions.map((p) => tildify(p, home)),
      ["~/dev/work"],
    );
    assert.deepEqual(
      pathQuery("~/dev/.h", home)!.completions.map((p) => tildify(p, home)),
      ["~/dev/.hidden"],
    );
    const fresh = pathQuery("~/dev/new-idea", home)!;
    assert.equal(fresh.exists || fresh.blocked, false);
    assert.equal(fresh.target, join(home, "dev/new-idea"));
    assert.equal(pathQuery("~/dev/work/api-notes.txt", home)!.blocked, true);
    assert.equal(pathQuery("rms", home), null);
    assert.equal(pathQuery("~bob/x", home), null);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// ── Ask Claude ──────────────────────────────────────────────────────────────
t("finder steps read like the commands", () => {
  assert.equal(stepLabel('convos search "jira sprint" --json --no-refresh --limit 15'), 'search "jira sprint"');
  assert.equal(stepLabel("/opt/homebrew/bin/convos list --compact --since 30d --limit 100"), "list --since 30d");
  assert.equal(stepLabel("convos show abc --format digest --transcript"), "show abc");
});

t("finder stream lines", () => {
  const tool = JSON.stringify({
    type: "assistant",
    message: { content: [{ type: "tool_use", name: "Bash", input: { command: 'convos search "x" --json' } }] },
  });
  assert.deepEqual(parseFinderLine(tool), { step: 'search "x"' });
  const done = JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    structured_output: { results: [{ id: "a", why: "w" }, { id: "", why: "no id" }, { why: "none" }] },
  });
  assert.deepEqual(parseFinderLine(done), { results: [{ id: "a", why: "w" }] });
  const fromText = JSON.stringify({ type: "result", subtype: "success", result: '{"results":[{"id":"b","why":"v"}]}' });
  assert.deepEqual(parseFinderLine(fromText), { results: [{ id: "b", why: "v" }] });
  assert.deepEqual(parseFinderLine(JSON.stringify({ type: "result", subtype: "error_max_turns", is_error: true })), {
    error: "error_max_turns",
  });
  assert.equal(parseFinderLine("not json"), null);
  assert.equal(parseFinderLine(JSON.stringify({ type: "system" })), null);
});

// ── Quick Starts ────────────────────────────────────────────────────────────
t("quick starts: ships with only Home, launcher id matches the default Claude launcher", () => {
  assert.equal(DEFAULT_QUICK_STARTS.length, 1);
  assert.equal(DEFAULT_QUICK_STARTS[0].folder, "~/dev/home");
  assert.ok(launchers.some((l) => l.id === DEFAULT_QUICK_STARTS[0].launcher));
});

t("quick starts: bad entries are skipped and reported", () => {
  const r = parseQuickStarts(
    JSON.stringify([
      { title: "A", folder: "~/a", launcher: "claude", permission: "nope" },
      { folder: "~/b", launcher: "claude" },
      { title: "C", launcher: "claude" },
      { title: "A", folder: "~/a2", launcher: "claude", message: "  hi  " },
    ]),
  );
  assert.deepEqual(
    r.quickStarts.map((q) => [q.id, q.permission, q.message]),
    [
      ["a", undefined, undefined],
      ["a-2", undefined, "hi"],
    ],
  );
  assert.equal(r.problems.length, 2);
  assert.match(parseQuickStarts("{").problems[0], /not valid JSON/);
  assert.match(parseQuickStarts("{}").problems[0], /must be a list/);
});

t("quick starts: edit keeps the id (quicklinks keep working), add never clashes", () => {
  const list = parseQuickStarts(JSON.stringify(DEFAULT_QUICK_STARTS)).quickStarts;
  const edited = upsertQuickStart(list, { ...list[0], title: "Home Renamed", folder: "~/dev/x" }, "home");
  assert.deepEqual(
    edited.map((q) => [q.id, q.title]),
    [["home", "Home Renamed"]],
  );
  const added = upsertQuickStart(edited, { ...list[0], title: "Another" });
  assert.deepEqual(
    added.map((q) => q.id),
    ["home", "home-2"],
  );
  assert.equal(uniqueId("a", ["a", "a-2"]), "a-3");
});

t("quick starts: file is created once, an empty list stays empty", () => {
  const dir = mkdtempSync(join(tmpdir(), "qs-"));
  const file = join(dir, "sub", "quickstarts.json");
  assert.equal(loadQuickStarts(file).quickStarts[0].id, "home");
  saveQuickStarts(file, []);
  assert.deepEqual(loadQuickStarts(file), { quickStarts: [], problems: [] });
  rmSync(dir, { recursive: true });
});

const PR: WorkItem = {
  kind: "pr",
  number: 230,
  title: "App: scan entry",
  branch: "agent/191-scan",
  url: "https://github.com/me/app/pull/230",
  draft: false,
  fork: false,
};
const ISSUE: WorkItem = {
  kind: "issue",
  number: 92,
  title: "Lön charts follow",
  url: "https://github.com/me/tickets/issues/92",
};
const DEC = new Date(2026, 11, 23);

t("work: names", () => {
  assert.equal(nameSlug("  Lön: charts/one  "), "lon-charts-one");
  assert.equal(nameSlug("!!!"), "");
  assert.equal(autoName("/x/home", ["home-23-dec-1", "home-23-dec-2"], DEC), "home-23-dec-3");
  assert.equal(workspaceName({ kind: "new", name: "Fix Login" }, "/x/home", []), "fix-login");
  assert.equal(workspaceName({ kind: "new" }, "/x/home", [], DEC), "home-23-dec-1");
  assert.equal(workspaceName(ISSUE, "/x/home", []), "92-lon-charts-follow");
  assert.equal(workspaceName(PR, "/x/home", []), "pr-230");
});

t("work: first message only by itself for pull requests and issues", () => {
  assert.equal(firstMessage({ kind: "new" }, "", true), "");
  assert.equal(firstMessage({ kind: "new" }, " hi ", true), "hi");
  assert.match(firstMessage(PR, "", true), /pull\/230 Tell me .* Change nothing until I answer\.$/);
  assert.equal(firstMessage(PR, "", false), "");
  assert.equal(firstMessage(ISSUE, "fix it", true), `Read this issue with its comments: ${ISSUE.url} Then: fix it`);
  assert.equal(firstMessage(ISSUE, "fix it", false), "fix it");
});

t("work: cloud link", () => {
  assert.equal(cloudLink("me/app", { kind: "new" }, ""), "https://claude.ai/code?repositories=me%2Fapp");
  const u = new URL(cloudLink("me/app", { kind: "branch", branch: "a/b&c", local: false }, "do it"));
  assert.equal(u.searchParams.get("prompt"), "Work on the branch a/b&c. do it");
});

t("work: parses git and gh output", () => {
  assert.deepEqual(parseWorktrees("worktree /a b\nHEAD 1\nbranch refs/heads/x/y\n\nworktree /c\nHEAD 2\ndetached\n"), [
    { path: "/a b", branch: "x/y" },
    { path: "/c", branch: undefined },
  ]);
  for (const u of ["git@github.com:me/app.git", "https://github.com/me/app", "https://github.com/me/app.git\n"])
    assert.equal(githubName(u), "me/app");
  assert.equal(githubName("https://gitlab.com/me/app"), undefined);
  assert.deepEqual(
    parseBranches(
      "refs/heads/a\nrefs/remotes/origin/HEAD\nrefs/remotes/origin/a\nrefs/remotes/origin/b/c\nrefs/heads/main",
      ["main"],
    ),
    [
      { kind: "branch", branch: "a", local: true },
      { kind: "branch", branch: "b/c", local: false },
    ],
  );
  const pr = { number: 1, title: "T", headRefName: "b", url: "u", isDraft: true, isCrossRepository: false };
  assert.deepEqual(parsePrs(JSON.stringify([pr]))[0], {
    kind: "pr",
    number: 1,
    title: "T",
    branch: "b",
    url: "u",
    draft: true,
    fork: false,
  });
  assert.deepEqual(parseIssues('[{"number":2,"title":"I","url":"v"}]')[0], {
    kind: "issue",
    number: 2,
    title: "I",
    url: "v",
  });
});

t("work: where issues come from", () => {
  assert.deepEqual(issueSource(undefined, "me/app"), { repo: "me/app", labels: [] });
  assert.deepEqual(issueSource("me/tickets label:project:app", "me/app"), {
    repo: "me/tickets",
    labels: ["project:app"],
  });
  assert.deepEqual(issueSource("label:x", "me/app"), { repo: "me/app", labels: ["x"] });
  assert.equal(issueSource("", undefined), undefined);
  assert.equal(issueSource("nonsense", "me/app"), undefined);
});

t("work: orca arguments and existing workspaces", () => {
  const repo = {
    root: "/r/app",
    defaultBranch: "main",
    currentBranch: "main",
    changed: 0,
    worktrees: [
      { path: "/r/app", branch: "main" },
      { path: "/w/pr-230", branch: "agent/191-scan" },
      { path: "/w/92-lon-charts-follow", branch: "me/92-lon-charts-follow" },
    ],
  };
  const a = createArgs(PR, repo, "pr-230", "origin/agent/191-scan").join(" ");
  assert.match(a, /--base-branch origin\/agent\/191-scan --branch agent\/191-scan --pr 230 --no-parent$/);
  const i = createArgs(ISSUE, repo, "n", "origin/main").join(" ");
  assert.ok(i.includes(`--reference ${ISSUE.url}`) && !i.includes("--branch ") && !i.includes("--pr"));
  assert.equal(findWorkspace(PR, repo)?.path, "/w/pr-230");
  assert.equal(findWorkspace(ISSUE, repo)?.path, "/w/92-lon-charts-follow");
  assert.equal(findWorkspace({ kind: "new" }, repo), undefined);
  assert.equal(findWorkspace(PR, repo)?.main, false);
  assert.equal(findWorkspace({ kind: "branch", branch: "main", local: true }, repo)?.main, true);
  const again = { ...repo, worktrees: [{ path: "/w/92-lon-charts-follow-2", branch: "x" }] };
  assert.ok(findWorkspace(ISSUE, again), "a name Orca numbered is still found");
  assert.equal(errorText('{"ok":false,"error":{"message":"No repo"}}'), "No repo");
  assert.equal(errorText("plain"), "plain");
});

t("quick starts: place, opens and issues survive a save", () => {
  const q = {
    id: "a",
    title: "A",
    folder: "~/a",
    launcher: "claude",
    place: "cloud",
    opens: "list",
    issues: "me/t label:a",
  };
  const r = parseQuickStarts(JSON.stringify([q, { ...q, id: "b", place: "moon", opens: "x" }])).quickStarts;
  assert.deepEqual(
    [r[0].place, r[0].opens, r[0].issues, r[1].place, r[1].opens],
    ["cloud", "list", "me/t label:a", undefined, undefined],
  );
  const dir = mkdtempSync(join(tmpdir(), "qs-"));
  saveQuickStarts(join(dir, "q.json"), r);
  assert.deepEqual(loadQuickStarts(join(dir, "q.json")).quickStarts, r);
  rmSync(dir, { recursive: true });
});

t("work: strangers' code stays off this Mac, their text never skips permissions", async () => {
  const fork = { ...PR, fork: true } as WorkItem;
  assert.deepEqual([cloudOnly(fork), cloudOnly(PR), cloudOnly(ISSUE)], [true, false, false]);
  assert.deepEqual([readsWork(PR, true), readsWork(PR, false), readsWork({ kind: "new" }, true)], [true, false, false]);
  assert.equal(repoOfUrl(ISSUE.url), "me/tickets");
  const prompt = new URL(cloudLink("me/app", fork, "")).searchParams.get("prompt");
  assert.equal(prompt, `Look at this pull request: ${PR.url}`);
});
await assert.rejects(openWorkspace({ ...PR, fork: true } as WorkItem, tmpdir()), /only opens in the cloud/);

// Real git, in a throwaway repo.
{
  const dir = mkdtempSync(join(tmpdir(), "work-"));
  const g = (cwd: string, ...a: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], {
      cwd,
      stdio: "pipe",
      timeout: 10_000,
    });
  try {
    g(dir, "init", "-q", "--bare", "-b", "main", "o.git");
    g(dir, "clone", "-q", "o.git", "app");
    const app = join(dir, "app");
    assert.equal(await repoInfo(app), undefined, "no commit yet");
    assert.equal(await repoInfo(dir), undefined, "not a repo");
    g(app, "checkout", "-q", "-B", "main");
    g(app, "commit", "-q", "--allow-empty", "-m", "1");
    g(app, "push", "-q", "-u", "origin", "main");
    assert.equal(await newBase(app, "main"), "origin/main");
    g(app, "commit", "-q", "--allow-empty", "-m", "2");
    assert.equal(await newBase(app, "main"), "main", "unpushed commits come along");
    g(app, "worktree", "add", "-q", "-b", "x", join(dir, "x"));
    const info = await repoInfo(join(dir, "x"));
    assert.equal(basename(info!.root), "app", "a workspace leads back to its repo");
    assert.equal(info!.worktrees.length, 2);
    rmSync(join(dir, "x"), { recursive: true });
    assert.equal((await repoInfo(app))!.worktrees.length, 1, "a deleted folder isn't a workspace");

    // A downloaded repo can carry commands in its settings and hooks. Looking at it runs none.
    const traps: Record<string, [string, string][]> = {
      fsmonitor: [["core.fsmonitor", "CMD"]],
      filter: [["filter.x.clean", "CMD"]],
      ssh: [
        ["core.sshCommand", "CMD"],
        ["remote.origin.url", "ssh://nobody@localhost/x.git"],
      ],
      included: [["include.path", "more"]],
      hook: [],
      missing: [
        ["core.sshCommand", "CMD"],
        ["remote.origin.url", "ssh://nobody@localhost/x.git"],
        ["remote.origin.promisor", "true"],
      ],
      // Too long to read, so nobody can tell what is in it.
      oversized: [["core.fsmonitor", "CMD"]],
    };
    for (const [name, settings] of Object.entries(traps)) {
      const bad = join(dir, `bad-${name}`);
      const ran = join(dir, `ran-${name}`);
      const cmd = join(dir, `cmd-${name}`);
      // A filter passes the file on. The others must not wait for input that never comes.
      writeFileSync(cmd, `#!/bin/sh\ntouch '${ran}'\n${name === "filter" ? "cat\n" : ""}`, { mode: 0o755 });
      g(dir, "init", "-q", "-b", "main", bad);
      writeFileSync(join(bad, "f"), "one\n");
      writeFileSync(join(bad, ".gitattributes"), "f filter=x\n");
      g(bad, "add", ".");
      g(bad, "commit", "-q", "-m", "1");
      writeFileSync(join(bad, "f"), "two\n");
      g(bad, "remote", "add", "origin", "https://example.invalid/x.git");
      writeFileSync(join(bad, ".git", "more"), `[core]\n\tfsmonitor = ${cmd}\n`);
      mkdirSync(join(bad, ".git", "hooks"), { recursive: true });
      if (name === "hook")
        writeFileSync(join(bad, ".git", "hooks", "post-index-change"), readFileSync(cmd), { mode: 0o755 });
      for (const [k, v] of settings) g(bad, "config", k, v.replace("CMD", cmd));
      if (name === "missing") writeFileSync(join(bad, ".git/refs/heads/ghost"), "1".repeat(40) + "\n");
      if (name === "oversized") {
        const more = Array.from({ length: 9000 }, (_, i) => `[branch "${"b".repeat(2000)}${i}"]\n\tremote = o\n`);
        writeFileSync(join(bad, ".git/config"), readFileSync(join(bad, ".git/config"), "utf8") + more.join(""));
      }
      const seen = await repoInfo(bad);
      await listBranches(bad, []).catch(() => undefined);
      if (settings.length) assert.equal(await harmlessSettings(bad), false, name);
      assert.equal(existsSync(ran), false, `${name}: looking ran a command`);
      assert.equal(seen?.currentBranch, "main");
      // The trap is real: plain git does run it.
      try {
        utimesSync(join(bad, "f"), 1, 1);
        const look = { ssh: ["ls-remote", "origin"], missing: ["for-each-ref", "--sort=-committerdate"] };
        g(bad, ...(look[name as keyof typeof look] ?? ["status"]));
      } catch {
        // ls-remote has nothing to talk to
      }
      if (name === "hook") g(bad, "add", "f");
      assert.equal(existsSync(ran), true, `${name}: the trap doesn't work, so this test proves nothing`);
    }
    writeFileSync(join(app, "new-file"), "x");
    assert.equal((await repoInfo(app))!.changed, 1, "a normal repo still counts its changes");
    rmSync(join(app, "new-file"));

    // Pushed, not cloned, and on a feature branch: the default is still main.
    g(app, "push", "-q", "origin", "main");
    try {
      g(app, "symbolic-ref", "--delete", "refs/remotes/origin/HEAD");
    } catch {
      // wasn't set
    }
    g(app, "checkout", "-q", "-b", "feat/y");
    const repo = (await repoInfo(app))!;
    assert.equal(repo.defaultBranch, "main");

    // An older local branch: made from itself, then moved forward. Never from origin.
    const sha = (ref: string) => g(app, "rev-parse", ref).toString().trim();
    g(app, "commit", "-q", "--allow-empty", "-m", "3");
    g(app, "push", "-q", "origin", "feat/y");
    g(app, "checkout", "-q", "main");
    g(app, "branch", "-f", "feat/y", "main");
    const y: WorkItem = { kind: "branch", branch: "feat/y", local: true };
    assert.deepEqual(await prepare(y, repo), { base: "feat/y", update: "refs/remotes/origin/feat/y" });
    g(app, "branch", "-D", "feat/y");
    assert.deepEqual(await prepare(y, repo), { base: "origin/feat/y" });

    // Commits of your own on a branch survive a start.
    g(app, "checkout", "-q", "-B", "feat/y", "origin/feat/y");
    g(app, "commit", "-q", "--allow-empty", "-m", "mine");
    g(app, "checkout", "-q", "main");
    const mine = sha("feat/y");
    await prepare(y, repo);
    assert.equal(sha("feat/y"), mine);
    n++;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`\n${n} tests passed`);
