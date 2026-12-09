// Runs the convos calls the extension makes with an empty environment, like
// Raycast does (no PATH, no USER). Run via `npm test`, which uses env -i.
import assert from "node:assert/strict";
import { listConvos, resolveConvos, resumeCommand, searchConvos, transcript } from "../src/lib/convos.ts";
import { pickTerminal } from "../src/lib/launch.ts";
import { resolveClaude, runFinder } from "../src/lib/finder.ts";

assert.equal(process.env.PATH, undefined, "run me under env -i");

const bin = resolveConvos();
console.log(`ok convos found: ${bin}`);

let t0 = Date.now();
const list = await listConvos();
assert.ok(list.length > 0, "no conversations");
assert.ok(list.every((c) => c.origin && c.origin !== "automation"), "automation should be hidden");
console.log(`ok list: ${list.length} conversations in ${Date.now() - t0} ms`);

const all = await listConvos({ all: true });
assert.ok(all.length >= list.length);
console.log(`ok list --all: ${all.length}`);

t0 = Date.now();
const turns = await transcript(list[0].id, { tail: 60 });
console.log(`ok preview: ${turns.length} turns in ${Date.now() - t0} ms`);

const cmd = await resumeCommand(list[0].id);
assert.ok(cmd.argv.length > 0 && cmd.shell.includes(list[0].id));
console.log(`ok resume command: ${cmd.shell}`);

t0 = Date.now();
const hits = await searchConvos("raycast", { refresh: true, limit: 5 });
console.log(`ok search: ${hits.length} hits in ${Date.now() - t0} ms${hits[0] ? ` (top: ${hits[0].title})` : ""}`);

console.log(`ok terminal (auto): ${pickTerminal("auto")}`);
// Raycast fires these together: a search per keystroke, a preview per
// selection, a refresh. They used to crash with "database is locked".
t0 = Date.now();
const jobs: Promise<unknown>[] = [];
for (const q of ["t", "ti", "tic", "tick", "ticket", "tickets"]) jobs.push(searchConvos(q, { refresh: true, limit: 5 }));
for (const c of list.slice(0, 8)) jobs.push(transcript(c.id, { tail: 60 }));
jobs.push(listConvos());
const results = await Promise.allSettled(jobs);
const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
assert.equal(failed.length, 0, failed.map((f) => String(f.reason)).join("\n"));
console.log(`ok ${jobs.length} parallel calls, none failed, ${Date.now() - t0} ms`);

// A cancelled call rejects as AbortError, not as a convos failure.
const ac = new AbortController();
const pending = searchConvos("raycast", { signal: ac.signal });
ac.abort();
await assert.rejects(pending, (e: Error) => e.name === "AbortError");
console.log("ok cancelled search is quiet");


// Ask Claude: a real, read-only claude -p run. Skip with CONVOS_SKIP_CLAUDE=1.
if (!process.env.CONVOS_SKIP_CLAUDE && resolveClaude()) {
  t0 = Date.now();
  const steps: string[] = [];
  const found = await runFinder("a session about the convos Raycast extension", {
    model: "haiku",
    onStep: (s) => steps.push(s),
  });
  assert.ok(steps.length > 0, "Claude ran no convos commands");
  assert.ok(found.length > 0, "Claude found nothing");
  const known = new Set(all.map((c) => c.id));
  assert.ok(found.some((f) => known.has(f.id)), "Claude returned ids convos doesn't know");
  console.log(`ok ask Claude: ${found.length} found after ${steps.length} steps in ${Date.now() - t0} ms`);
  console.log(`   ${steps.join(" · ")}`);

  const stop = new AbortController();
  const running = runFinder("anything", { model: "haiku", signal: stop.signal });
  setTimeout(() => stop.abort(), 300);
  await assert.rejects(running, (e: Error) => e.name === "AbortError");
  console.log("ok cancelled ask is quiet");
}

console.log("\nenv test passed");
