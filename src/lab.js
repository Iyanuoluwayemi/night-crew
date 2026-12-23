// The kill lab: saves data with a real library, kills the process part way
// through, then asks the library, in a new process, whether the data survived.
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WORKER = fileURLToPath(new URL("./lab/worker.cjs", import.meta.url));
const KILL_SWITCH = fileURLToPath(new URL("./lab/kill-switch.cjs", import.meta.url));
const FULL_SIZE = 2_000;
const RANDOM_SIZES = [40, 5_000, 120_000];
const DELETES = new Set(["delete", "del", "removeItem"]);
const PARALLEL = Math.min(4, availableParallelism());

const listCases = (library, file, operations) => operations.map((operation) => ({
  id: `${library}:${operation}`, library, file: `libraries/${library}/${file}`, operation
}));

export const CASES = [
  ...listCases("jsonfile", "index.js", ["writeFile", "writeFileSync"]),
  ...listCases("simple-json-db", "index.js", ["set", "setAsync", "delete", "sync"]),
  ...listCases("data-store", "index.js", ["set", "del", "writeFile"]),
  ...listCases("node-persist", "src/local-storage.js", ["setItem", "updateItem", "removeItem"])
];

function runWorker(setup, phase, cwd, env = {}) {
  const preload = phase === "save" ? ["-r", KILL_SWITCH] : [];
  const args = [...preload, WORKER, phase, setup.library, setup.operation, setup.librariesDir, String(setup.size)];
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, setup.timeoutMs);
    child.stdout.on("data", (part) => { stdout += part; });
    child.stderr.on("data", (part) => { stderr += part; });
    child.once("error", (error) => { clearTimeout(timer); fail(error); });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      if (timedOut) fail(new Error(`${setup.library} ${setup.operation}: ${phase} timed out`));
      else done({ code, signal, stdout, stderr });
    });
  });
}

const readTrace = async (path) => JSON.parse(await readFile(path, "utf8"));
const matches = (item, value, letter, size) => item?.value === value && item.pad === letter.repeat(size);

export function judge({ operation, size }, reading) {
  if (reading.code !== 0) return { verdict: "lost", detail: "the library can no longer read the data" };
  const data = JSON.parse(reading.stdout);
  if (!matches(data.untouched, "keep", "k", size)) return { verdict: "lost", detail: "data that was not being changed is gone" };
  const isNew = DELETES.has(operation) ? data.changed === undefined : matches(data.changed, "new", "n", size);
  if (isNew) return { verdict: "survived", state: "new" };
  if (matches(data.changed, "old", "o", size)) return { verdict: "survived", state: "old" };
  return { verdict: "lost", detail: "the saved value is neither the old one nor the new one" };
}

// Saves once with no kill: proves the operation works and lists its disk changes.
async function rehearse(setup, base) {
  const seeded = join(base, `seed-${setup.size}`);
  await mkdir(seeded);
  const seeding = await runWorker(setup, "seed", seeded);
  if (seeding.code !== 0) throw new Error(`${setup.library}: could not seed data: ${seeding.stderr}`);
  const practice = join(base, `practice-${setup.size}`);
  await cp(seeded, practice, { recursive: true });
  const trace = `${practice}.trace.json`;
  const save = await runWorker(setup, "save", practice, { BLACKOUT_POINT: "0", BLACKOUT_CUT: "", BLACKOUT_TRACE: trace });
  const label = `${setup.library} ${setup.operation}`;
  if (save.code !== 0) throw new Error(`${label}: the save fails even without a kill: ${save.stderr}`);
  const outcome = judge(setup, await runWorker(setup, "read", practice));
  if (outcome.state !== "new") throw new Error(`${label}: the save does not store the new data even without a kill`);
  const { calls } = await readTrace(trace);
  if (!calls.length) throw new Error(`${label}: no disk change was seen`);
  return { setup, seeded, calls };
}

function everyKill({ calls }) {
  const kills = calls.flatMap(({ bytes }, index) => {
    const cuts = bytes === null ? [] : [0, Math.floor(bytes / 2), Math.max(0, bytes - 1)];
    return [null, ...new Set(cuts)].map((cut) => ({ point: index + 1, cut }));
  });
  return [...kills, { point: calls.length + 1, cut: null }];
}

export function createRandom(seed) {
  let state = seed >>> 0;
  return (limit) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
  };
}

function randomKill(rehearsals, random) {
  const rehearsal = rehearsals[random(rehearsals.length)];
  const index = random(rehearsal.calls.length + 1);
  const bytes = rehearsal.calls[index]?.bytes ?? null;
  const cut = bytes === null || random(4) === 0 ? null : random(bytes);
  return { rehearsal, point: index + 1, cut };
}

async function killOnce({ rehearsal, point, cut }, number, base) {
  const { setup, seeded } = rehearsal;
  const room = join(base, `kill-${number}`);
  await cp(seeded, room, { recursive: true });
  const trace = `${room}.trace.json`;
  const env = { BLACKOUT_POINT: String(point), BLACKOUT_CUT: cut === null ? "" : String(cut), BLACKOUT_TRACE: trace };
  const save = await runWorker(setup, "save", room, env);
  const { killedAt } = await readTrace(trace);
  if (save.signal !== "SIGKILL" || !killedAt) {
    throw new Error(`${setup.library} ${setup.operation}: kill ${point} never happened`);
  }
  const { verdict, detail } = judge(setup, await runWorker(setup, "read", room));
  await rm(room, { recursive: true, force: true });
  return { kill: number, step: killedAt, torn: cut, verdict, detail };
}

async function inParallel(items, task) {
  const results = [];
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index], index);
    }
  };
  const lanes = await Promise.allSettled(Array.from({ length: PARALLEL }, lane));
  const failed = lanes.find((outcome) => outcome.status === "rejected");
  if (failed) throw failed.reason;
  return results;
}

export async function attackCase({ caseId, librariesDir, mode, seed = 1, kills = 20, timeoutMs = 10_000 }) {
  const chosen = CASES.find(({ id }) => id === caseId);
  if (!chosen) throw new Error(`unknown case ${caseId}`);
  if (mode !== "full" && mode !== "random") throw new Error(`unknown mode ${mode}`);
  const base = await mkdtemp(join(tmpdir(), "blackout-"));
  try {
    const sizes = mode === "full" ? [FULL_SIZE] : RANDOM_SIZES;
    const setups = sizes.map((size) => ({ ...chosen, librariesDir: resolve(librariesDir), size, timeoutMs }));
    const rehearsals = await inParallel(setups, (setup) => rehearse(setup, base));
    const random = createRandom(seed);
    const plan = mode === "full"
      ? everyKill(rehearsals[0]).map((kill) => ({ ...kill, rehearsal: rehearsals[0] }))
      : Array.from({ length: kills }, () => randomKill(rehearsals, random));
    const results = await inParallel(plan, (kill, index) => killOnce(kill, index + 1, base));
    const failures = results.filter(({ verdict }) => verdict === "lost");
    return {
      caseId, library: chosen.library, operation: chosen.operation, file: chosen.file, mode, seed,
      killPoints: rehearsals[0].calls.length + 1,
      kills: results.length, survived: results.length - failures.length, lost: failures.length, failures
    };
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

export async function attackAll({ librariesDir, mode, seed, kills, cases = CASES, onResult = () => {} }) {
  const results = [];
  for (const { id } of cases) {
    const result = await attackCase({ caseId: id, librariesDir, mode, seed, kills });
    results.push(result);
    await onResult(result);
  }
  return results;
}
