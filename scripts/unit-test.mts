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
  firstPrompt: "the deploy fails on staging, check the KPS-4338 logs",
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
  for (const w of ["~/dev/app", "app", "Claude Code", "Terminal", "deploy", "kps-4338"]) assert.ok(k.includes(w), w);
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

console.log(`\n${n} tests passed`);
