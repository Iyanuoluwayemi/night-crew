import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { loadConfig } from "../src/config.js";
import { saveJson, loadJson } from "../src/state.js";
import { createLogger } from "../src/log.js";
import { SonarClient } from "../src/sonar.js";
import { parseReviewReply, parseScoutReply } from "../src/agents.js";
import { isAllowedDiff } from "../src/steps.js";
import { canMerge, gateForCommit, settleJob } from "../src/publish.js";
import { startShift } from "../src/shift.js";
import { runJob } from "../src/workflow.js";
import { writeReport } from "../src/report.js";

test("configuration validates required inputs and applies defaults", () => {
  assert.throws(() => loadConfig({}), /SONAR_PROJECT_KEY/);
  const config = loadConfig({ SONAR_PROJECT_KEY: "p", GITHUB_REPO: "o/r" });
  assert.equal(config.shiftHours, 6.25);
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
    const event = await readFile(join(logger.directory, "events.jsonl"), "utf8");
    assert.equal(JSON.parse(event.trim()).message, "hello");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("Sonar retries transient responses, filters patient JS, and treats gate 404 as pending", async () => {
  let calls = 0;
  const client = new SonarClient({
    baseUrl: "https://sonar.example", projectKey: "p", sleepImpl: async () => {},
    fetchImpl: async (url) => {
      calls += 1;
      if (url.pathname.endsWith("issues/search")) {
        return calls === 1 ? new Response("", { status: 429 }) : Response.json({ issues: [
          { component: "p:patient/a.js" }, { component: "p:patient/tests/a.js" }
        ] });
      }
      return new Response("", { status: 404 });
    }
  });
  assert.deepEqual((await client.listOpenIssues()).map((item) => item.component), ["p:patient/a.js"]);
  assert.equal(await client.pullRequestGate(3), null);
  assert.equal(calls, 3);
});

test("agent reply parsers accept code fences and fall back safely", () => {
  assert.equal(parseScoutReply("```json\n{}\n```", [{ key: "a" }]).issueKey, "a");
  assert.equal(parseReviewReply("not json").approve, false);
  assert.equal(parseReviewReply("```json\n{\"approve\":true,\"reason\":\"ok\"}\n```").approve, true);
});

test("SIGKILL during real Omega workflow resumes without repeating scout or prepare", async () => {
  const dir = await mkdtemp(join(tmpdir(), "crew-crash-"));
  const statePath = join(dir, "state.json");
  const workflowUrl = new URL("../src/workflow.js", import.meta.url).href;
  const stateUrl = new URL("../src/state.js", import.meta.url).href;
  const childSource = `import { runJob } from ${JSON.stringify(workflowUrl)};
import { writeFile, readFile } from 'node:fs/promises';
const dir = process.argv[1];
const statePath = dir + '/state.json';
const countsPath = dir + '/counts.json';
const counts = JSON.parse(await readFile(countsPath, 'utf8'));
const provider = { id: 'fake', supports: ['text'], async generate(request) {
  counts.scout = (counts.scout || 0) + (request.agent.id === 'night-crew-scout' ? 1 : 0);
  await writeFile(countsPath, JSON.stringify(counts));
  return { content: request.agent.id === 'night-crew-scout' ? '{"issueKey":"x","why":"safe"}' : '{"approve":true,"reason":"ok"}' };
} };
const handlers = { prepare: async () => { counts.prepare = (counts.prepare || 0) + 1; await writeFile(countsPath, JSON.stringify(counts)); return {}; },
fix: async () => { counts.fix = (counts.fix || 0) + 1; await writeFile(countsPath, JSON.stringify(counts)); setInterval(() => {}, 1000); await new Promise(() => {}); },
check: async () => ({}), publish: async () => ({}), gate: async () => ({}), settle: async () => ({}) };
const result = await runJob({ job: { id: 'job', issue: { key: 'x' } }, state: { jobs: [], job: null }, statePath, handlers, provider }); console.log(JSON.stringify(result));`;
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "counts.json"), "{}");
    const child = spawn(process.execPath, ["--input-type=module", "-e", childSource, dir], { stdio: ["ignore", "pipe", "pipe"] });
    let childOutput = "";
    child.stdout.on("data", (data) => { childOutput += data; });
    child.stderr.on("data", (data) => { childOutput += data; });
    const exited = new Promise((resolve) => child.once("exit", (code, signal) => resolve({ code, signal })));
    const started = Date.now();
    while (true) {
      const counts = JSON.parse(await readFile(join(dir, "counts.json"), "utf8"));
      if (counts.fix) break;
      if (Date.now() - started > 5000) throw new Error(`child did not reach fix (exit=${child.exitCode}): ${childOutput}; counts=${await readFile(join(dir, "counts.json"), "utf8")}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    child.kill("SIGKILL");
    assert.equal((await exited).signal, "SIGKILL");
    const checkpoint = await loadJson(join(dir, "jobs", "job", "checkpoint.json"));
    const state = await loadJson(statePath);
    const counts = JSON.parse(await readFile(join(dir, "counts.json"), "utf8"));
    const provider = { id: "fake", supports: ["text"], async generate(request) { counts.scout += request.agent.id === "night-crew-scout" ? 1 : 0; return { content: "{\\\"approve\\\":true,\\\"reason\\\":\\\"ok\\\"}" }; } };
    const handlers = Object.fromEntries(["prepare", "fix", "check", "publish", "gate", "settle"].map((name) => [name, async () => { counts[name] = (counts[name] || 0) + 1; await writeFile(join(dir, "counts.json"), JSON.stringify(counts)); return {}; }]));
    state.job = { id: "job", issue: { key: "x" } };
    await runJob({ job: { id: "job", issue: { key: "x" } }, state, statePath, handlers, provider });
    const finalCounts = JSON.parse(await readFile(join(dir, "counts.json"), "utf8"));
    assert.ok(checkpoint);
    assert.equal(finalCounts.scout, 1);
    assert.equal(finalCounts.prepare, 1);
    assert.equal(finalCounts.fix, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("guardrails reject untracked, test, out-of-scope, and oversized diffs", () => {
  assert.equal(isAllowedDiff({ names: ["patient/trim.js"], changed: 2 }), true);
  assert.equal(isAllowedDiff({ names: ["patient/tests/trim.js"], changed: 2 }), false);
  assert.equal(isAllowedDiff({ names: ["README.md"], changed: 2 }), false);
  assert.equal(isAllowedDiff({ names: ["patient/trim.js"], untracked: ["patient/a.js"], changed: 2 }), false);
  assert.equal(isAllowedDiff({ names: ["patient/trim.js"], changed: 201 }), false);
});

test("rejected work cannot merge even when a gate value is true", async () => {
  const calls = [];
  assert.equal(canMerge({ passed: true, rejection: "review rejected" }), false);
  await settleJob({ worktree: "/tmp", repo: "owner/repo", prNumber: 7, sha: "abc", passed: true, rejection: "review rejected", runImpl: async (_command, args) => { calls.push(args); return args[1] === "view" ? JSON.stringify({ state: "OPEN", url: "https://example.test/pr/7" }) : ""; } });
  assert.equal(calls.some((args) => args[1] === "merge"), false);
  assert.ok(calls.some((args) => args[1] === "close"));
});

test("a gate analysed for another commit is not accepted", async () => {
  const result = await gateForCommit({
    sonar: {
      pullRequestGate: async () => ({ projectStatus: { status: "OK" } }),
      pullRequestAnalysis: async () => ({ pullRequests: [{ key: "7", commitSha: "different" }] })
    },
    prNumber: 7, sha: "expected", maxPolls: 1, timeoutMs: 100, sleepImpl: async () => {}
  });
  assert.equal(result.passed, false);
});

test("morning report escapes model text and job fields", async () => {
  const dir = await mkdtemp(join(tmpdir(), "crew-report-"));
  try {
    const state = { shiftId: "<night>", jobs: [{ issueKey: "<x>", status: "rejected", reason: "<script>" }], openBefore: 2, openAfter: 1 };
    const result = await writeReport({ runsDir: dir }, state,
      { mainGate: async () => ({ projectStatus: { status: "OK" } }), listOpenIssues: async () => [] },
      { reporter: async () => "<script>alert(1)</script>" }, { directory: dir });
    assert.doesNotMatch(result.html, /<script>/);
    assert.match(result.html, /&lt;script&gt;/);
    assert.match(result.html, /prefers-color-scheme:dark/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("scheduler retries a Sonar listing failure and continues through shift deadline", async () => {
  const dir = await mkdtemp(join(tmpdir(), "crew-scheduler-"));
  let calls = 0;
  try {
    const config = {
      stateDir: join(dir, "state"), runsDir: join(dir, "runs"), shiftHours: 1,
      jobIntervalMinutes: 1, maxJobs: 3, dryRun: false, githubRepo: "owner/repo"
    };
    const provider = { id: "fake", supports: ["text"], async generate() { return { content: "shift ended" }; } };
    await startShift(config, {
      provider, maxWaitMs: 25,
      sleepImpl: () => new Promise((resolve) => setTimeout(resolve, 2)),
      sonar: {
        listOpenIssues: async () => { calls += 1; if (calls === 1) throw new Error("temporary outage"); return []; },
        mainGate: async () => ({ projectStatus: { status: "OK" } })
      }
    });
    assert.ok(calls >= 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
