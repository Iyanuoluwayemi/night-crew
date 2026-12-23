import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createAgents } from "./agents.js";
import { candidatesFrom, counts, totals } from "./counts.js";
import { createHandlers } from "./handlers.js";
import { attackAll, CASES } from "./lab.js";
import { acquireLock } from "./lock.js";
import { createLogger } from "./log.js";
import { createTirionProvider } from "./provider.js";
import { publicStatus, writeReport } from "./report.js";
import { runSoakRound } from "./soak.js";
import { loadJson, saveJson } from "./state.js";
import { cleanupWorktree, run } from "./steps.js";
import { newJob, runJob } from "./workflow.js";

const MINUTE = 60_000;
const MAX_TRIES = 3;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const now = () => new Date().toISOString();

function newState() {
  return {
    shiftId: now().replace(/[:.]/g, "-"), startedAt: now(), finishedAt: null, nowDoing: "starting",
    jobs: [], crashes: [], resumes: [], waits: [], tokens: 0,
    before: null, current: null, after: null, findings: [], needsAttack: true,
    soaks: [], soakTotals: { kills: 0, survived: 0, lost: 0 }, job: null
  };
}

class Shift {
  constructor({ config, state, sonar, lab, root, sleepImpl, provider }) {
    Object.assign(this, { config, state, sonar, lab, root, sleepImpl });
    this.statePath = join(config.stateDir, "shift.json");
    this.logger = createLogger(config.runsDir, state.shiftId);
    this.log = this.logger.log;
    this.endAt = Date.parse(state.startedAt) + config.shiftHours * 60 * MINUTE;
    this.provider = provider || createTirionProvider({
      onUsage: (usage) => { state.tokens += usage?.totalTokens || 0; }
    });
    this.provider.log = (agent, message, details) => this.logProvider(agent, message, details);
    this.agents = createAgents({ log: this.provider.log, provider: this.provider });
    this.persist = () => this.save();
  }

  async save() {
    await saveJson(this.statePath, this.state);
    await saveJson(join(this.logger.directory, "status.json"), publicStatus(this.state, this.endAt));
  }

  async logProvider(agent, message, details) {
    if (agent === "tirion" && message.startsWith("provider wait")) {
      this.state.waits.push({ at: now(), message });
      await this.save();
    }
    await this.log(agent, message, details);
  }

  async doing(sentence) {
    this.state.nowDoing = sentence;
    await this.save();
  }

  rest(ms) {
    return this.sleepImpl(Math.max(1, Math.min(ms, this.endAt - Date.now())));
  }

  // The crew only ever judges a clean copy of what is really on main.
  async checkoutMain() {
    const path = join(this.root, ".worktrees", "main");
    const git = (args, cwd = this.root) => run("git", args, { cwd });
    await mkdir(join(this.root, ".worktrees"), { recursive: true });
    await git(["fetch", "origin", "main"]);
    await git(["worktree", "prune"]);
    try {
      await git(["reset", "--hard", "origin/main"], path);
    } catch {
      await cleanupWorktree(path, this.root);
      await git(["worktree", "add", "--force", "--detach", path, "origin/main"]);
    }
    return join(path, "libraries");
  }

  async attackMain() {
    await this.doing("killing every library at every point of a save");
    const librariesDir = await this.checkoutMain();
    const results = await this.lab.attackAll({ librariesDir, mode: "full" });
    const { kills, lost } = totals(results);
    await this.log("breaker", `attacked main at every kill point: ${lost} of ${kills} kills lost data`);
    return results;
  }

  async refreshFindings() {
    const results = await this.attackMain();
    this.state.current = counts(results);
    this.state.before ||= this.state.current;
    this.state.findings = candidatesFrom(results);
    this.state.needsAttack = false;
    await this.save();
  }

  openFindings() {
    const tries = (key) => this.state.jobs.filter(({ issueKey }) => issueKey === key).length;
    return this.state.findings.filter(({ key }) => tries(key) < MAX_TRIES);
  }

  async runOne(job) {
    const { state, config, root, sonar, lab, agents, log, persist, provider, statePath } = this;
    await this.doing(`fixing ${job.issue.library}, which ${job.issue.rule}`);
    const handlers = createHandlers({ job, state, config, root, sonar, lab, agents, log, persist });
    const result = await runJob({ job, state, statePath, handlers, provider, log, candidates: job.candidates });
    const record = state.jobs.find(({ id }) => id === job.id);
    if (record?.status === "running") {
      record.status = "rejected";
      record.reason = result.rejection || "the job did not settle";
    }
    state.job = null;
    state.needsAttack = true;
    await this.save();
  }

  async resumeJob() {
    const { id, issue, candidates } = this.state.job;
    await this.runOne({ id, issue, candidates: candidates || [issue] });
  }

  async startJob(open) {
    const job = { ...newJob(open[0]), candidates: open };
    this.state.jobs.push({ id: job.id, issueKey: job.issue.key, status: "running" });
    this.state.lastJobAt = now();
    await this.save();
    await this.runOne(job);
  }

  async soak() {
    const { state, lab, provider, log } = this;
    const round = state.soaks.length + 1;
    await this.doing(`killing the libraries at random moments, round ${round}`);
    const librariesDir = await this.checkoutMain();
    const history = state.soaks.slice(-10).map(({ round: number, caseIds, kills, lost }) => ({ number, caseIds, kills, lost }));
    const { record, results } = await runSoakRound({
      lab, librariesDir, shiftId: state.shiftId, round, history, provider, log
    });
    state.soaks.push(record);
    state.soakTotals = totals(state.soaks);
    const known = new Set(state.findings.map(({ key }) => key));
    state.findings.push(...candidatesFrom(results).filter(({ key }) => !known.has(key)));
    await this.doing("resting before the next round");
    if (!this.openFindings().length) await this.rest(this.config.soakIntervalMinutes * MINUTE);
  }

  async step() {
    if (this.state.job?.id) return this.resumeJob();
    if (!this.state.before || this.state.needsAttack) return this.refreshFindings();
    const open = this.openFindings();
    if (!open.length) return this.soak();
    const lastJob = Date.parse(this.state.lastJobAt || 0) || 0;
    const wait = lastJob + this.config.jobIntervalMinutes * MINUTE - Date.now();
    if (wait > 0) return this.rest(wait);
    return this.startJob(open);
  }

  async work(maxWaitMs = Infinity) {
    const stopAt = Math.min(this.endAt, Date.now() + maxWaitMs);
    while (Date.now() < stopAt) {
      try {
        await this.step();
      } catch (error) {
        await this.log("shift", `this round failed: ${error.message}; trying again in a minute`);
        await this.rest(MINUTE);
      }
    }
  }

  async finalAttack() {
    for (let attempt = 1; attempt <= 3 && !this.state.after; attempt += 1) {
      try {
        this.state.after = counts(await this.attackMain());
      } catch (error) {
        await this.log("shift", `final attack failed: ${error.message}`);
      }
    }
  }

  async finish() {
    await this.finalAttack();
    this.state.finishedAt = now();
    this.state.nowDoing = "the shift is over";
    await this.log("shift", `shift ended ${this.state.shiftId}`);
    await this.save();
    await writeReport(this.config, this.state, this.sonar, this.agents, this.logger);
    await this.log("shift", "morning report written");
    await this.save();
  }
}

async function openState(config) {
  const saved = await loadJson(join(config.stateDir, "shift.json"));
  if (!saved || saved.finishedAt) return { state: newState(), resumed: false };
  saved.crashes.push({ jobId: saved.job?.id || null, detectedAt: now() });
  saved.resumes.push({ jobId: saved.job?.id || null, at: now() });
  return { state: saved, resumed: true };
}

export async function startShift(config, options = {}) {
  const { sonar, lab = { CASES, attackAll }, root = process.cwd(), sleepImpl = sleep, maxWaitMs, provider } = options;
  await mkdir(config.stateDir, { recursive: true });
  const release = await acquireLock(config.stateDir);
  let heartbeat;
  try {
    const { state, resumed } = await openState(config);
    const shift = new Shift({ config, state, sonar, lab, root, sleepImpl, provider });
    await shift.log("shift", `${resumed ? "shift picked up again after a stop" : "shift started"} ${state.shiftId}`);
    heartbeat = setInterval(() => { void shift.log("shift", `still working: ${state.nowDoing}`); }, 10 * MINUTE);
    await shift.save();
    await shift.work(maxWaitMs);
    await shift.finish();
    return state;
  } finally {
    clearInterval(heartbeat);
    await release();
  }
}

export async function getStatus(config) {
  return loadJson(join(config.stateDir, "shift.json"), { status: "no shift recorded" });
}
