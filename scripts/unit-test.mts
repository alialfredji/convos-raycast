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
import type { Convo, Turn } from "../src/lib/types.ts";
import {
  DEFAULT_LAUNCHERS,
  NO_SKIP_SETTINGS,
  buildCommand,
  desktopLink,
  parseLaunchers,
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
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
  assert.deepEqual(previewTurns([{ role: "assistant", text: "only" }]).map((x) => x.text), ["only"]);
  assert.deepEqual(previewTurns([]), []);
});

t("markdown from transcripts is escaped", () => {
  assert.equal(escapeMarkdown("# hi *x* <b>"), "\\# hi \\*x\\* \\<b\\>");
  assert.equal(escapeMarkdown("- item"), "\\- item");
});

t("transcript keeps the newest turns within budget", () => {
  const turns: Turn[] = Array.from({ length: 50 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `m${i} ${"x".repeat(100)}` }));
  const md = transcriptMarkdown(convo(), turns, 1000);
  assert.ok(md.includes("m49"));
  assert.ok(!md.includes("m0 "));
  assert.ok(md.includes("Showing the last"));
  const tools = transcriptMarkdown(convo(), [{ role: "assistant", text: "", tools: [{ name: "Read", input: { file_path: "/a" } }] }]);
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

t("bad launcher entries are reported, not fatal", () => {
  const r = parseLaunchers(
    JSON.stringify([{ title: "A", run: "a" }, { run: "x" }, { title: "B", in: "moon" }, { title: "C" }, { title: "A", run: "b" }]),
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
  assert.equal(desktopLink(byTitle("New Chat in the Claude App"), "/x", "hi"), "claude://claude.ai/new?surface=chat&q=hi");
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
    assert.deepEqual(q.completions.map((p) => tildify(p, home)), ["~/dev/work/api", "~/dev/work/api-jira"]);
    assert.equal(q.exists, false);
    const exact = pathQuery("~/dev/work/api", home)!;
    assert.equal(exact.exists, true);
    assert.deepEqual(exact.completions.map((p) => tildify(p, home)), ["~/dev/work/api-jira"]);
    assert.deepEqual(pathQuery("~/dev/", home)!.completions.map((p) => tildify(p, home)), ["~/dev/work"]);
    assert.deepEqual(pathQuery("~/dev/.h", home)!.completions.map((p) => tildify(p, home)), ["~/dev/.hidden"]);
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

console.log(`\n${n} tests passed`);
