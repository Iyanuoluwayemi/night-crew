import test from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startShift } from "../src/shift.js";

const exec = promisify(execFile);
const CASE = { id: "jsonfile:writeFile", library: "jsonfile", operation: "writeFile", file: "libraries/jsonfile/index.js" };
const ENV_NAMES = ["TIRION_BIN", "GH_BIN", "REHEARSAL_LOG", "REHEARSAL_PR_STATE", "REVIEW_APPROVE", "SAFE_FIX", "REHEARSAL_HANG_FILE"];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function command(cmd, args, cwd) {
  return (await exec(cmd, args, { cwd })).stdout;
}

async function writeExecutable(path, contents) {
  await writeFile(path, contents);
  await chmod(path, 0o755);
}

async function fixture() {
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
  await mkdir(join(repo, "libraries", "jsonfile"), { recursive: true });
  await mkdir(join(repo, "test"));
  await writeFile(join(repo, "package.json"), '{"type":"module"}\n');
  await writeFile(join(repo, CASE.file), 'export const writeFile = async () => "unsafe";\n');
  await writeFile(join(repo, "test/libraries.test.js"), 'import test from "node:test";\ntest("fixture library passes", () => {});\n');
  await command("git", ["add", "."], repo);
  await command("git", ["commit", "-m", "initial"], repo);
  await command("git", ["remote", "add", "origin", remote], repo);
  await command("git", ["push", "origin", "main"], repo);

  const tirion = join(bin, "tirion");
  await writeExecutable(tirion, `#!/usr/bin/env node
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
const args = process.argv.slice(2);
const value = (flag) => args[args.indexOf(flag) + 1];
const mode = value("--mode");
const prompt = value("--prompt") || "";
await appendFile(process.env.REHEARSAL_LOG, JSON.stringify({ mode, prompt }) + "\\n");
let final_text = "ok";
if (mode === "build") {
  const marker = process.env.REHEARSAL_HANG_FILE;
  if (marker && !(await readFile(marker).then(() => true).catch(() => false))) {
    await writeFile(marker, "started");
    setInterval(() => {}, 1000);
    await new Promise(() => {});
  }
  if (process.env.SAFE_FIX !== "false") {
    await appendFile(join(value("--cd"), "libraries/jsonfile/index.js"), "// safe\\n");
  }
} else if (prompt.includes("Candidate issues:")) {
  final_text = '{"issueKey":"jsonfile:writeFile","why":"safe"}';
} else if (prompt.includes("Review the supplied issue")) {
  final_text = process.env.REVIEW_APPROVE === "false"
    ? '{"approve":false,"reason":"refused"}'
    : '{"approve":true,"reason":"safe"}';
}
process.stdout.write(JSON.stringify({ final_text, session_id: "session-1", usage: { turn: { input_tokens: 2, output_tokens: 3 } } }));
`);

  const gh = join(bin, "gh");
  await writeExecutable(gh, `#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
const args = process.argv.slice(2);
const statePath = process.env.REHEARSAL_PR_STATE;
let pr = await readFile(statePath, "utf8").then(JSON.parse).catch(() => null);
if (args[0] !== "pr") process.exit(2);
if (args[1] === "view") {
  if (!pr || (args[2] !== pr.branch && args[2] !== String(pr.number))) process.exit(1);
  process.stdout.write(JSON.stringify(pr));
} else if (args[1] === "create") {
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const number = (pr?.number || 0) + 1;
  const branch = args[args.indexOf("--head") + 1];
  pr = { number, branch, url: "https://example.test/pr/" + number, headRefOid: sha, state: "OPEN" };
  await writeFile(statePath, JSON.stringify(pr));
  process.stdout.write(pr.url);
} else if (args[1] === "merge") {
  const cwd = process.cwd();
  const remote = execFileSync("git", ["remote", "get-url", "origin"], { cwd, encoding: "utf8" }).trim();
  execFileSync("git", ["push", remote, "HEAD:main"], { cwd });
  pr.state = "MERGED";
  await writeFile(statePath, JSON.stringify(pr));
} else if (args[1] === "close") {
  pr.state = "CLOSED";
  await writeFile(statePath, JSON.stringify(pr));
} else {
  process.exit(2);
}
`);
  return { dir, repo, remote, tirion, gh, prState };
}

function makeLab(options) {
  let threw = false;
  return {
    CASES: [CASE],
    attackAll: async ({ librariesDir, cases }) => {
      if (options.labThrows && !threw) {
        threw = true;
        throw new Error("once");
      }
      const selected = cases || [CASE];
      const safe = (await readFile(join(librariesDir, "jsonfile/index.js"), "utf8")).includes("// safe");
      return selected.map(() => ({
        caseId: CASE.id,
        library: CASE.library,
        operation: CASE.operation,
        file: CASE.file,
        kills: 5,
        survived: safe ? 5 : 3,
        lost: safe ? 0 : 2,
        failures: safe ? [] : [{ kill: 1, step: "writeFile", torn: 0, verdict: "lost", detail: "unreadable" }]
      }));
    }
  };
}

function makeSonar(options, prState) {
  return {
    pullRequestGate: async () => ({ projectStatus: { status: options.gate || "OK" } }),
    pullRequestAnalysis: async () => {
      const pr = await readFile(prState, "utf8").then(JSON.parse).catch(() => null);
      return { pullRequests: pr ? [{ key: String(pr.number), commit: { sha: pr.headRefOid } }] : [] };
    },
    mainGate: async () => ({ projectStatus: { status: "OK" } })
  };
}

function setEnvironment(values) {
  const previous = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));
  Object.assign(process.env, values);
  return () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}

async function loadCalls(path) {
  return (await readFile(path, "utf8")).trim().split("\n").filter(Boolean).map(JSON.parse);
}

async function rehearse(options = {}) {
  const f = await fixture();
  const restore = setEnvironment({
    TIRION_BIN: f.tirion,
    GH_BIN: f.gh,
    REHEARSAL_LOG: join(f.dir, "tirion.jsonl"),
    REHEARSAL_PR_STATE: f.prState,
    REVIEW_APPROVE: options.approve || "true",
    SAFE_FIX: String(options.safeFix !== false)
  });
  const config = {
    stateDir: join(f.dir, "state"),
    runsDir: join(f.dir, "runs"),
    shiftHours: options.shiftHours || 0.0014,
    jobIntervalMinutes: 0,
    soakIntervalMinutes: 0.01,
    githubRepo: "owner/repo"
  };
  try {
    const state = await startShift(config, {
      sonar: makeSonar(options, f.prState),
      lab: makeLab(options),
      root: f.repo,
      sleepImpl: async (ms) => sleep(Math.min(ms, 20))
    });
    const pr = await readFile(f.prState, "utf8").then(JSON.parse).catch(() => null);
    const calls = await loadCalls(process.env.REHEARSAL_LOG);
    return { f, state, pr, calls };
  } catch (error) {
    await rm(f.dir, { recursive: true, force: true });
    throw error;
  } finally {
    restore();
  }
}

async function withRehearsal(options, verify) {
  const result = await rehearse(options);
  try {
    await verify(result);
  } finally {
    await rm(result.f.dir, { recursive: true, force: true });
  }
}

const shiftConfig = (f) => ({
  stateDir: join(f.dir, "state"),
  runsDir: join(f.dir, "runs"),
  shiftHours: 0.0014,
  jobIntervalMinutes: 0,
  soakIntervalMinutes: 0.01,
  githubRepo: "owner/repo"
});

async function waitUntil(description, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(10);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

const hasStopped = (child) => child.exitCode !== null || child.signalCode !== null;

async function stop(child) {
  if (hasStopped(child)) return;
  const stopped = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGKILL");
  await stopped;
}

function runCrashScenario(f, marker) {
  const code = `
import { readFile } from "node:fs/promises";
import { startShift } from ${JSON.stringify(new URL("../src/shift.js", import.meta.url).href)};
const f = ${JSON.stringify(f)};
const CASE = ${JSON.stringify(CASE)};
const lab = { CASES: [CASE], attackAll: async ({ librariesDir }) => {
  const safe = (await readFile(librariesDir + "/jsonfile/index.js", "utf8")).includes("// safe");
  return [{ ...CASE, caseId: CASE.id, kills: 5, survived: safe ? 5 : 3, lost: safe ? 0 : 2, failures: safe ? [] : [{ detail: "unreadable", step: "writeFile" }] }];
} };
const sonar = { pullRequestGate: async () => ({ projectStatus: { status: "OK" } }), pullRequestAnalysis: async () => { const pr = await readFile(f.prState, "utf8").then(JSON.parse).catch(() => null); return { pullRequests: pr ? [{ key: "1", commit: { sha: pr.headRefOid } }] : [] }; }, mainGate: async () => ({ projectStatus: { status: "OK" } }) };
await startShift(${JSON.stringify(shiftConfig(f))}, { sonar, lab, root: f.repo, sleepImpl: async (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 20))) });
`;
  return spawn(process.execPath, ["--input-type=module", "-e", code], {
    cwd: f.repo,
    env: { ...process.env, REHEARSAL_HANG_FILE: marker },
    stdio: "ignore"
  });
}

test("good gate merges and verifies safe main after a soak", async () => {
  await withRehearsal({ labThrows: true }, async ({ f, state, pr }) => {
    assert.equal(state.jobs[0].status, "merged");
    assert.equal(pr.state, "MERGED");
    assert.equal(state.before[0].lost, 2);
    assert.equal(state.after[0].lost, 0);
    assert.ok(state.soaks.length > 0);
    assert.match(await command("git", ["--git-dir", f.remote, "show", "main:libraries/jsonfile/index.js"], f.repo), /\/\/ safe/);
  });
});

test("bad gate closes the PR after three attempts", async () => {
  await withRehearsal({ gate: "ERROR", shiftHours: 0.003 }, async ({ state, pr }) => {
    assert.equal(state.jobs.length, 3);
    assert.equal(pr.number, 3);
    assert.ok(state.jobs.every((job) => job.status === "rejected"));
    assert.equal(pr.state, "CLOSED");
  });
});

test("reviewer refusal never publishes", async () => {
  await withRehearsal({ approve: "false" }, async ({ state, pr }) => {
    assert.equal(pr, null);
    assert.equal(state.jobs[0].status, "rejected");
  });
});

test("unsafe fake fix is rejected and next fixer prompt contains prior failure", async () => {
  await withRehearsal({ safeFix: false }, async ({ state, calls }) => {
    assert.ok(state.jobs.length >= 2);
    assert.ok(state.jobs.every((job) => job.status === "rejected"));
    const fixes = calls.filter((call) => call.mode === "build");
    assert.ok(fixes.length >= 2);
    assert.match(fixes[1].prompt, /Earlier attempts were refused/i);
  });
});

test("SIGKILL during fix resumes checkpointed job once", async () => {
  const f = await fixture();
  const restore = setEnvironment({
    TIRION_BIN: f.tirion,
    GH_BIN: f.gh,
    REHEARSAL_LOG: join(f.dir, "tirion.jsonl"),
    REHEARSAL_PR_STATE: f.prState,
    SAFE_FIX: "true"
  });
  const marker = join(f.dir, "fix-started");
  let child;
  try {
    child = runCrashScenario(f, marker);
    await waitUntil("fake fixer to start", async () => {
      try {
        await readFile(marker);
        return true;
      } catch {
        return hasStopped(child);
      }
    }, 5000);
    assert.equal(child.exitCode, null, "first shift exited before the fixer started");
    await stop(child);

    child = runCrashScenario(f, marker);
    let state;
    await waitUntil("resumed job to merge", async () => {
      state = await readFile(join(f.dir, "state/shift.json"), "utf8").then(JSON.parse).catch(() => null);
      return state?.jobs?.[0]?.status === "merged" || hasStopped(child);
    }, 7000);
    assert.equal(state?.jobs?.[0]?.status, "merged");
    await stop(child);
    const log = await readFile(join(f.dir, "runs", state.shiftId, "night-shift.log"), "utf8");
    assert.equal((log.match(/step 1\/8 scout: started/g) || []).length, 1);
    assert.equal((log.match(/step 2\/8 prepare: started/g) || []).length, 1);
    assert.match(log, /picked up again/);
  } finally {
    if (child) await stop(child);
    restore();
    await rm(f.dir, { recursive: true, force: true });
  }
});
