import { mkdir, readFile, writeFile, unlink, open } from "node:fs/promises";
import { join } from "node:path";
import { loadJson, saveJson } from "./state.js";
import { createLogger } from "./log.js";
import { createAgents } from "./agents.js";
import { createTirionProvider } from "./provider.js";
import { parseScoutReply, parseReviewReply } from "./agents.js";
import { prepare, inspectDiff, runPatientTests, cleanupWorktree, stopOrphanProcesses, run } from "./steps.js";
import { newJob, rejectionOf, runJob } from "./workflow.js";
import { publishJob, gateForCommit, settleJob } from "./publish.js";
import { writeReport } from "./report.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startShift(config, { sonar, root = process.cwd(), sleepImpl = sleep, maxWaitMs, provider } = {}) {
  await mkdir(config.stateDir, { recursive: true });
  const lockPath = join(config.stateDir, "crew.lock");
  let lockCreated = false;
  for (let attempt = 0; attempt < 2 && !lockCreated; attempt += 1) {
    try {
      const lock = await open(lockPath, "wx", 0o600);
      await lock.writeFile(String(process.pid));
      await lock.close();
      lockCreated = true;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const pid = Number(await readFile(lockPath, "utf8").catch(() => "0"));
      if (pid > 0) {
        try {
          process.kill(pid, 0);
          throw new Error(`night-crew is already running (pid ${pid})`);
        } catch (probeError) {
          if (probeError.message.startsWith("night-crew is already running")) throw probeError;
          if (probeError.code !== "ESRCH") throw probeError;
        }
      }
      await unlink(lockPath).catch(() => {});
    }
  }
  if (!lockCreated) throw new Error("could not acquire night-crew lock");
  const statePath = join(config.stateDir, "shift.json");
  let state = await loadJson(statePath);
  if (state?.finishedAt) state = null;
  if (!state) state = {
    shiftId: new Date().toISOString().replace(/[:.]/g, "-"), startedAt: new Date().toISOString(),
    attempted: [], jobs: [], crashes: [], resumes: [], waits: [], tokens: 0, openBefore: null, openAfter: null
  };
  const logger = createLogger(config.runsDir, state.shiftId);
  provider ||= createTirionProvider({ onUsage: (usage) => { state.tokens += usage?.totalTokens || 0; } });
  provider.log = async (agent, message, details) => {
    if (agent === "tirion" && message.startsWith("provider wait")) {
      state.waits.push({ at: new Date().toISOString(), message });
      await saveJson(statePath, state);
    }
    await logger.log(agent, message, details);
  };
  const agents = createAgents({ log: provider.log, provider });
  const endAt = Date.parse(state.startedAt) + config.shiftHours * 3_600_000;
  await logger.log("shift", `shift started ${state.shiftId}`);
  const heartbeat = setInterval(() => { void logger.log("shift", "heartbeat"); }, 600_000);

  async function runOne(job) {
    const worktree = join(root, ".worktrees", job.id);
    const handlers = {
      prepare: async (payload) => {
        const candidates = job.candidates || [job.issue];
        const selected = parseScoutReply(payload.scout, candidates, logger.log);
        if (!selected) return { rejection: "scout returned no candidate" };
        job.issue = candidates.find((candidate) => candidate.key === selected.issueKey);
        const record = state.jobs.find((entry) => entry.id === job.id);
        if (record) Object.assign(record, { issueKey: job.issue.key, file: job.issue.component, rule: job.issue.rule, message: job.issue.message });
        if (!state.attempted.includes(job.issue.key)) state.attempted.push(job.issue.key);
        state.job.issue = job.issue;
        await saveJson(statePath, state);
        await logger.log("scout", `job ${job.id} selected ${job.issue.key} ${job.issue.component} rule ${job.issue.rule}`);
        if (config.dryRun) return { issue: job.issue, rejection: "dry run" };
        return { issue: job.issue, path: await prepare(job, root), rejection: null };
      },
      fix: async (payload) => {
        if (config.dryRun) return { rejection: "dry run" };
        const prepared = payload.prepare;
        await stopOrphanProcesses(prepared.path);
        await run("git", ["reset", "--hard", "origin/main"], { cwd: prepared.path });
        await run("git", ["clean", "-fd"], { cwd: prepared.path });
        const fixed = await agents.fixer(prepared.issue, prepared.path);
        state.tokens += fixed.usage?.totalTokens || 0;
        await saveJson(statePath, state);
        return { sessionId: fixed.session_id, rejection: null };
      },
      check: async (payload) => {
        if (config.dryRun) return { rejection: "dry run", reviewInput: "NIGHT_CREW_SKIP" };
        const inspection = await inspectDiff(payload.prepare.path, root);
        if (!inspection.valid) return { rejection: "diff violates path/size guardrails", reviewInput: "NIGHT_CREW_SKIP" };
        await runPatientTests(payload.prepare.path, root);
        await logger.log("check", `job ${job.id}: ${inspection.changed} changed lines; patient tests passed`);
        return {
          issue: payload.prepare.issue,
          diff: inspection.diff,
          changed: inspection.changed,
          reviewInput: JSON.stringify({ issue: payload.prepare.issue, diff: inspection.diff }),
          rejection: null
        };
      },
      publish: async (payload) => {
        const review = parseReviewReply(payload.review);
        await logger.log("reviewer", `job ${job.id}: ${review.approve ? "approved" : "rejected"}: ${review.reason}`);
        if (rejectionOf(payload.check) || !review.approve) return { rejection: rejectionOf(payload.check) || review.reason };
        const published = await publishJob({ worktree: payload.prepare.path, job: { ...job, issue: payload.prepare.issue }, sessionId: payload.fix.sessionId, repo: config.githubRepo });
        await logger.log("publish", `job ${job.id}: ${published.prUrl}`);
        return { ...published, rejection: null };
      },
      gate: async (payload) => {
        const published = payload.publish;
        const gate = await gateForCommit({ sonar, prNumber: published.prNumber, sha: published.sha, log: logger.log });
        await logger.log("gate", `job ${job.id}: ${gate.passed ? "OK" : "failed"}${gate.reason ? ` — ${gate.reason}` : ""}`);
        return { ...gate, rejection: gate.passed ? null : gate.reason };
      },
      settle: async (payload) => {
        const rejection = rejectionOf(payload);
        const published = payload.publish;
        let status = "rejected";
        if (published?.prNumber) {
          const settled = await settleJob({ worktree: payload.prepare.path, repo: config.githubRepo, prNumber: published.prNumber, sha: published.sha, passed: payload.gate?.passed === true, rejection, reason: rejection || payload.gate?.reason });
          status = settled.status;
        } else {
          await run("git", ["push", "origin", "--delete", `crew/${job.id}`], { cwd: root }).catch(() => {});
        }
        await cleanupWorktree(payload.prepare?.path || worktree, root);
        const record = state.jobs.find((entry) => entry.id === job.id);
        if (record) {
          record.status = status;
          record.reason = status === "merged" ? undefined : rejection || "job did not merge";
          record.prUrl = published?.prUrl;
          await saveJson(statePath, state);
        }
        await logger.log("settle", `job ${job.id}: ${status}${rejection ? ` — ${rejection}` : ""}`);
        return { status, prUrl: published?.prUrl, rejection: status === "merged" ? null : rejection || "job did not merge" };
      }
    };
    return runJob({ job, state, statePath, handlers, provider, log: logger.log, candidates: job.candidates || [job.issue] });
  }

  try {
    await saveJson(statePath, state);
    while (Date.now() < endAt) {
      if (maxWaitMs && Date.now() - Date.parse(state.startedAt) >= maxWaitMs) break;
      if (state.job?.id) {
        const current = { id: state.job.id, issue: state.job.issue, candidates: state.job.candidates || [state.job.issue] };
        state.crashes.push({ jobId: current.id, detectedAt: new Date().toISOString() });
        state.resumes.push({ jobId: current.id, at: new Date().toISOString() });
        const result = await runOne(current);
        const record = state.jobs.find((item) => item.id === current.id);
        if (record && record.status === "running") {
          record.status = "rejected";
          record.reason = result.rejection || "job did not settle successfully";
        }
        state.job = null;
        await saveJson(statePath, state);
        continue;
      }
      let issues;
      try { issues = await sonar.listOpenIssues(); }
      catch (error) {
        await logger.log("sonar", `issue listing failed: ${error.message}`);
        await sleepImpl(Math.min(config.jobIntervalMinutes * 60_000, 10 * 60_000, Math.max(1, endAt - Date.now())));
        continue;
      }
      if (state.openBefore === null) state.openBefore = issues.length;
      if (state.jobs.length >= config.maxJobs || !issues.some((issue) => !state.attempted.includes(issue.key))) {
        state.openAfter = issues.length;
        await sleepImpl(Math.min(config.jobIntervalMinutes * 60_000, 10 * 60_000, Math.max(1, endAt - Date.now())));
        continue;
      }
      if (state.jobs.length && Date.now() - Date.parse(state.lastJobAt || state.startedAt) < config.jobIntervalMinutes * 60_000) {
        await sleepImpl(Math.min(10 * 60_000, config.jobIntervalMinutes * 60_000, Math.max(1, endAt - Date.now())));
        continue;
      }
      const issue = issues.find((item) => !state.attempted.includes(item.key));
      const job = newJob(issue);
      job.candidates = issues.filter((item) => !state.attempted.includes(item.key)).slice(0, 12);
      state.jobs.push({ id: job.id, issueKey: issue.key, status: "running" });
      state.lastJobAt = new Date().toISOString();
      await saveJson(statePath, state);
      const result = await runOne(job);
      const record = state.jobs.find((item) => item.id === job.id);
      if (record.status === "running") {
        record.status = "rejected";
        record.reason = result.rejection || "job did not settle successfully";
      }
      state.job = null;
      await saveJson(statePath, state);
    }
    state.finishedAt = new Date().toISOString();
    await logger.log("shift", `shift ended ${state.shiftId}`);
    await saveJson(statePath, state);
    await writeReport(config, state, sonar, agents, logger);
    await saveJson(statePath, state);
    return state;
  } finally {
    clearInterval(heartbeat);
    await unlink(lockPath).catch(() => {});
  }
}

export async function getStatus(config) {
  return loadJson(join(config.stateDir, "shift.json"), { status: "no shift recorded" });
}
