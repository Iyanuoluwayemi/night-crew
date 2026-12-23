import test from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, readFile, rm, writeFile, chmod, symlink, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startShift } from "../src/shift.js";

const exec = promisify(execFile);
async function command(cmd, args, cwd) {
  return (await exec(cmd, args, { cwd })).stdout;
}

async function fixture({ gate = "OK", approve = "true" } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "night-crew-rehearsal-"));
  const repo = join(dir, "repo");
  const remote = join(dir, "remote.git");
  const bin = join(dir, "bin");
  const prState = join(dir, "pr.json");
  await mkdir(repo, { recursive: true });
  await mkdir(bin);
  await symlink(join(process.cwd(), "node_modules"), join(repo, "node_modules"));
  await command("git", ["init", "--bare", remote], dir);
  await command("git", ["init", "--initial-branch=main", repo], dir);
  await command("git", ["config", "user.name", "Rehearsal"], repo);
  await command("git", ["config", "user.email", "rehearsal@example.test"], repo);
  await mkdir(join(repo, "patient", "tests"), { recursive: true });
  await writeFile(join(repo, "package.json"), '{"type":"module"}\n');
  await writeFile(join(repo, "patient", "lib.js"), "export const value = 1;\n");
  await writeFile(join(repo, "patient", "tests", "basic.js"),
    'import assert from "node:assert/strict";\nsuite("patient", () => { test("value", () => assert.equal(1, 1)); });\n');
  await command("git", ["add", "."], repo);
  await command("git", ["commit", "-m", "initial"], repo);
  await command("git", ["remote", "add", "origin", remote], repo);
  await command("git", ["push", "origin", "main"], repo);

  const tirion = join(bin, "tirion");
  await writeFile(tirion, `#!/usr/bin/env node
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
const args = process.argv.slice(2);
const flag = (name) => args[args.indexOf(name) + 1];
const prompt = flag("--prompt") || "";
const mode = flag("--mode");
await appendFile(process.env.REHEARSAL_LOG, JSON.stringify({ mode, prompt }) + "\\n");
let final_text = "Morning report.";
if (mode === "build") {
  if (process.env.REHEARSAL_HANG_FILE && !(await readFile(process.env.REHEARSAL_HANG_FILE).then(() => true).catch(() => false))) {
    await writeFile(process.env.REHEARSAL_HANG_FILE, "started");
    setInterval(() => {}, 1000);
    await new Promise(() => {});
  }
  await appendFile(join(flag("--cd"), "patient/lib.js"), "// rehearsed fix\\n");
  final_text = "Changed one line.";
} else if (prompt.includes("Candidate issues:")) {
  final_text = '{"issueKey":"ISSUE-1","why":"safe"}';
} else if (prompt.includes("Review the supplied issue")) {
  final_text = process.env.REVIEW_APPROVE === "false" ? '{"approve":false,"reason":"refused"}' : '{"approve":true,"reason":"safe"}';
}
process.stdout.write(JSON.stringify({ final_text, session_id: "session-1", usage: { turn: { input_tokens: 2, output_tokens: 3 } } }));
`);
  await chmod(tirion, 0o755);
  const gh = join(bin, "gh");
  await writeFile(gh, `#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
const args = process.argv.slice(2);
const statePath = process.env.REHEARSAL_PR_STATE;
let pr = await readFile(statePath, "utf8").then(JSON.parse).catch(() => null);
if (args[0] !== "pr") process.exit(2);
if (args[1] === "view") {
  if (!pr) process.exit(1);
  process.stdout.write(JSON.stringify(pr));
} else if (args[1] === "create") {
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  pr = { number: 1, url: "https://example.test/pr/1", headRefOid: sha, state: "OPEN" };
  await writeFile(statePath, JSON.stringify(pr));
  process.stdout.write(pr.url);
} else if (args[1] === "merge") {
  pr.state = "MERGED";
  await writeFile(statePath, JSON.stringify(pr));
} else if (args[1] === "close") {
  pr.state = "CLOSED";
  await writeFile(statePath, JSON.stringify(pr));
} else process.exit(2);
`);
  await chmod(gh, 0o755);
  return { dir, repo, tirion, gh, prState, gate, approve };
}

async function rehearse(options) {
  const f = await fixture(options);
  const previous = { TIRION_BIN: process.env.TIRION_BIN, GH_BIN: process.env.GH_BIN, REHEARSAL_LOG: process.env.REHEARSAL_LOG, REHEARSAL_PR_STATE: process.env.REHEARSAL_PR_STATE, REVIEW_APPROVE: process.env.REVIEW_APPROVE };
  process.env.TIRION_BIN = f.tirion;
  process.env.GH_BIN = f.gh;
  process.env.REHEARSAL_LOG = join(f.dir, "tirion.jsonl");
  process.env.REHEARSAL_PR_STATE = f.prState;
  process.env.REVIEW_APPROVE = f.approve;
  try {
    const sonar = {
      listOpenIssues: async () => [{ key: "ISSUE-1", component: "p:patient/lib.js", file: "patient/lib.js", line: 1, rule: "rule-x", message: "example" }],
      pullRequestGate: async () => ({ projectStatus: { status: f.gate, conditions: [{ status: "ERROR", metricKey: "coverage", actualValue: "50" }] } }),
      pullRequestAnalysis: async () => {
        const pr = await readFile(f.prState, "utf8").then(JSON.parse).catch(() => null);
        return { pullRequests: pr ? [{ key: String(pr.number), commit: { sha: pr.headRefOid } }] : [] };
      },
      mainGate: async () => ({ projectStatus: { status: "OK" } })
    };
    const state = await startShift({ stateDir: join(f.dir, "state"), runsDir: join(f.dir, "runs"), shiftHours: 0.001, jobIntervalMinutes: 1, maxJobs: 1, dryRun: false, githubRepo: "owner/repo" }, { sonar, root: f.repo, sleepImpl: async () => {} });
    const pr = await readFile(f.prState, "utf8").then(JSON.parse).catch(() => null);
    const calls = (await readFile(process.env.REHEARSAL_LOG, "utf8")).trim().split("\n").filter(Boolean).map(JSON.parse);
    return { f, state, pr, calls };
  } catch (error) {
    await rm(f.dir, { recursive: true, force: true });
    throw error;
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
}

test("rehearsal: crew SIGKILL during fix resumes the checkpointed job", async () => {
  const f = await fixture();
  const previous = { TIRION_BIN: process.env.TIRION_BIN, GH_BIN: process.env.GH_BIN, REHEARSAL_LOG: process.env.REHEARSAL_LOG, REHEARSAL_PR_STATE: process.env.REHEARSAL_PR_STATE, REHEARSAL_HANG_FILE: process.env.REHEARSAL_HANG_FILE };
  const marker = join(f.dir, "fix-started");
  const stateDir = join(f.dir, "state");
  process.env.TIRION_BIN = f.tirion;
  process.env.GH_BIN = f.gh;
  process.env.REHEARSAL_LOG = join(f.dir, "tirion.jsonl");
  process.env.REHEARSAL_PR_STATE = f.prState;
  process.env.REHEARSAL_HANG_FILE = marker;
  const childCode = `import { startShift } from ${JSON.stringify(new URL("../src/shift.js", import.meta.url).href)};
const root = ${JSON.stringify(f.repo)};
const stateDir = ${JSON.stringify(stateDir)};
const prState = ${JSON.stringify(f.prState)};
const sonar = { listOpenIssues: async () => [{ key: "ISSUE-1", component: "p:patient/lib.js", file: "patient/lib.js", line: 1, rule: "rule-x", message: "example" }], pullRequestGate: async () => ({ projectStatus: { status: "OK" } }), pullRequestAnalysis: async () => { const pr = await (await import("node:fs/promises")).readFile(prState, "utf8").then(JSON.parse).catch(() => null); return { pullRequests: pr ? [{ key: "1", commit: { sha: pr.headRefOid } }] : [] }; }, mainGate: async () => ({ projectStatus: { status: "OK" } }) };
await startShift({ stateDir, runsDir: ${JSON.stringify(join(f.dir, "runs"))}, shiftHours: 0.001, jobIntervalMinutes: 1, maxJobs: 1, dryRun: false, githubRepo: "owner/repo" }, { sonar, root });`;
  let child;
  try {
    child = spawn(process.execPath, ["--input-type=module", "-e", childCode], { cwd: f.repo, env: process.env, stdio: "ignore" });
    const firstExit = new Promise((resolve) => child.once("exit", (code, signal) => resolve({ code, signal })));
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      try { await access(marker); break; } catch { await new Promise((resolve) => setTimeout(resolve, 20)); }
    }
    await access(marker);
    child.kill("SIGKILL");
    assert.equal((await firstExit).signal, "SIGKILL");
    child = spawn(process.execPath, ["--input-type=module", "-e", childCode], { cwd: f.repo, env: process.env, stdio: "ignore" });
    const secondExit = new Promise((resolve) => child.once("exit", (code, signal) => resolve({ code, signal })));
    const until = Date.now() + 8000;
    let state;
    while (Date.now() < until) {
      state = await readFile(join(stateDir, "shift.json"), "utf8").then(JSON.parse).catch(() => null);
      if (state?.jobs?.[0]?.status === "merged") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(state?.jobs?.[0]?.status, "merged");
    assert.equal(JSON.parse(await readFile(f.prState, "utf8")).number, 1);
    const log = await readFile(join(f.dir, "runs", state.shiftId, "night-shift.log"), "utf8");
    assert.equal((log.match(/step 1\/8 scout: started/g) || []).length, 1);
    assert.equal((log.match(/step 2\/8 prepare: started/g) || []).length, 1);
    child.kill("SIGTERM");
    await secondExit;
  } finally {
    if (child && child.exitCode === null) child.kill("SIGKILL");
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    await rm(f.dir, { recursive: true, force: true });
  }
});

test("rehearsal: good gate merges, bad gate closes, reviewer refusal never publishes", async () => {
  const good = await rehearse({ gate: "OK" });
  try {
    assert.equal(good.state.jobs[0].status, "merged");
    assert.equal(good.pr.state, "MERGED");
    const review = good.calls.find((call) => call.mode === "ask" && call.prompt.includes("Review the supplied issue"));
    assert.match(review.prompt, /rehearsed fix/);
  } finally { await rm(good.f.dir, { recursive: true, force: true }); }

  const failedGate = await rehearse({ gate: "ERROR" });
  try {
    assert.equal(failedGate.state.jobs[0].status, "rejected");
    assert.equal(failedGate.pr.state, "CLOSED");
  } finally { await rm(failedGate.f.dir, { recursive: true, force: true }); }

  const refused = await rehearse({ gate: "OK", approve: "false" });
  try {
    assert.equal(refused.pr, null);
    assert.equal(refused.state.jobs[0].status, "rejected");
  } finally { await rm(refused.f.dir, { recursive: true, force: true }); }
});
