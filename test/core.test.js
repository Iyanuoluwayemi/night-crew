import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.js";
import { saveJson, loadJson } from "../src/state.js";
import { createLogger } from "../src/log.js";
import { parseReviewReply, parseScoutReply } from "../src/agents.js";
import { isAllowedDiff } from "../src/steps.js";
import { canMerge, gateForCommit, settleJob } from "../src/publish.js";
import { counts, totals, candidatesFrom } from "../src/counts.js";
import { writeReport, publicStatus } from "../src/report.js";

test("configuration validates required inputs and applies defaults", () => {
  assert.throws(() => loadConfig({}), /SONAR_PROJECT_KEY/);
  const config = loadConfig({ SONAR_PROJECT_KEY: "p", GITHUB_REPO: "o/r" });
  assert.equal(config.shiftHours, 6.1);
  assert.equal(config.jobIntervalMinutes, 5);
  assert.equal(config.soakIntervalMinutes, 10);
  assert.equal(config.dryRun, false);
});

test("state persists atomically and logger writes readable and JSON events", async () => {
  const dir = await mkdtemp(join(tmpdir(), "crew-test-"));
  try {
    const path = join(dir, "state.json");
    await saveJson(path, { a: 1 });
    assert.deepEqual(await loadJson(path), { a: 1 });
    const logger = createLogger(dir, "shift", () => {});
    await logger.log("test", "hello");
    assert.match(await readFile(join(logger.directory, "night-shift.log"), "utf8"), /test: hello/);
    assert.equal(JSON.parse((await readFile(join(logger.directory, "events.jsonl"), "utf8")).trim()).message, "hello");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("agent reply parsers accept code fences and fall back safely", () => {
  assert.equal(parseScoutReply("```json\n{}\n```", [{ key: "a" }]).issueKey, "a");
  assert.equal(parseReviewReply("not json").approve, false);
  assert.equal(parseReviewReply('```json\n{"approve":true,"reason":"ok"}\n```').approve, true);
});

test("counts, totals, and candidate extraction preserve library evidence", () => {
  const rows = [{ caseId: "jsonfile:writeFile", library: "jsonfile", operation: "writeFile", file: "libraries/jsonfile/index.js", kills: 5, survived: 3, lost: 2, failures: [{ detail: "unreadable" }] }];
  assert.deepEqual(counts(rows), [{ caseId: rows[0].caseId, library: "jsonfile", operation: "writeFile", kills: 5, survived: 3, lost: 2 }]);
  assert.deepEqual(totals(rows), { kills: 5, survived: 3, lost: 2 });
  assert.equal(candidatesFrom(rows)[0].library, "jsonfile");
  assert.match(candidatesFrom(rows)[0].message, /unreadable/);
});

test("diff guardrails enforce the selected library", () => {
  assert.equal(isAllowedDiff({ names: ["libraries/jsonfile/index.js"], library: "jsonfile", changed: 2 }), true);
  assert.equal(isAllowedDiff({ names: ["libraries/other/index.js"], library: "jsonfile", changed: 2 }), false);
  assert.equal(isAllowedDiff({ names: ["README.md"], library: "jsonfile", changed: 2 }), false);
  assert.equal(isAllowedDiff({ names: ["libraries/jsonfile/index.js"], library: "jsonfile", untracked: ["x"], changed: 2 }), false);
  assert.equal(isAllowedDiff({ names: ["libraries/jsonfile/index.js"], library: "jsonfile", changed: 201 }), false);
});

test("rejected work cannot merge even when a gate value is true", async () => {
  const calls = [];
  assert.equal(canMerge({ passed: true, rejection: "review rejected" }), false);
  await settleJob({ worktree: "/tmp", repo: "owner/repo", prNumber: 7, sha: "abc", passed: true, rejection: "review rejected", runImpl: async (_command, args) => { calls.push(args); return args[1] === "view" ? JSON.stringify({ state: "OPEN", url: "https://example.test/pr/7" }) : ""; } });
  assert.ok(calls.some((args) => args[1] === "close"));
  assert.ok(!calls.some((args) => args[1] === "merge"));
});

test("a gate analysed for another commit is not accepted", async () => {
  const result = await gateForCommit({ sonar: { pullRequestGate: async () => ({ projectStatus: { status: "OK" } }), pullRequestAnalysis: async () => ({ pullRequests: [{ key: "7", commitSha: "different" }] }) }, prNumber: 7, sha: "expected", maxPolls: 1, timeoutMs: 100, sleepImpl: async () => {} });
  assert.equal(result.passed, false);
});

test("public status omits failure arrays", () => {
  const status = publicStatus({ before: [{ kills: 5, survived: 3, lost: 2, failures: [{ detail: "secret" }] }], current: [], after: null, jobs: [] }, Date.now());
  assert.deepEqual(status.before, { kills: 5, survived: 3, lost: 2 });
  assert.equal(status.after, null);
  assert.equal(JSON.stringify(status).includes("failures"), false);
});

test("morning report escapes content and reports headline and unmeasured after", async () => {
  const dir = await mkdtemp(join(tmpdir(), "crew-report-"));
  try {
    const state = { shiftId: "<night>", startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), before: [{ caseId: "<x>", kills: 5, survived: 3, lost: 2 }], after: null, jobs: [{ issueKey: "<x>", status: "rejected", reason: "<script>" }], soaks: [], soakTotals: { kills: 0, survived: 0, lost: 0 } };
    const result = await writeReport({ runsDir: dir }, state, { mainGate: async () => ({ projectStatus: { status: "OK" } }) }, { reporter: async () => "<script>alert(1)</script>" }, { directory: dir });
    assert.match(result.markdown, /Before: 2 of 5 kills lost/);
    assert.match(result.markdown, /After: not measured/);
    assert.doesNotMatch(result.html, /<script>/);
    assert.match(result.html, /&lt;script&gt;/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
