import { mkdir, readFile, writeFile, unlink, open } from "node:fs/promises";
import { join } from "node:path";
import { loadJson, saveJson } from "./state.js";
import { createLogger } from "./log.js";
import { createAgents } from "./agents.js";
import { createTirionProvider } from "./provider.js";
import { prepare, inspectDiff, runPatientTests, cleanupWorktree, run } from "./steps.js";
import { newJob, runJob } from "./workflow.js";
import { publishJob, gateForCommit, settleJob } from "./publish.js";
import { writeReport } from "./report.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startShift(config, { sonar, root = process.cwd(), sleepImpl = sleep, maxWaitMs, provider = createTirionProvider() } = {}) {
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
  if (!state) state = {
    shiftId: new Date().toISOString().replace(/[:.]/g, "-"), startedAt: new Date().toISOString(),
    attempted: [], jobs: [], crashes: [], resumes: [], waits: [], tokens: 0, openBefore: null, openAfter: null
  };
  const logger = createLogger(config.runsDir, state.shiftId);
  provider.log = async (agent, message, details) => {
    if (agent === "tirion" && message.startsWith("provider wait")) {
      state.waits.push({ at: new Date().toISOString(), message });
      await saveJson(statePath, state);
    }
    await logger.log(agent, message, details);
  };
  const agents = createAgents({ log: provider.log, provider });
  const endAt = Date.parse(state.startedAt) + config.shiftHours * 3_600_000;
  let lastHeartbeat = Date.now();

  async function runOne(job) {
    const worktree = join(root, ".worktrees", job.id);
    const handlers = {
      prepare: async (payload) => {
        if (config.dryRun) return { rejection: "dry run" };
        const options = job.candidates || [job.issue];
        const chosen = parseScoutReply(payload?.content || payload, options, logger.log);
        if (!chosen) return { rejection: "scout returned no candidate" };
        job.issue = options.find((candidate) => candidate.key === chosen.issueKey);
        state.job.issue = job.issue;
        return { issue: job.issue, path: await prepare(job, root) };
      },
      fix: async () => {
        if (config.dryRun) return { rejection: "dry run" };
        const fixed = await agents.fixer(job.issue, worktree);
        state.tokens += fixed.usage?.totalTokens || 0;
        state.job.sessionId = fixed.session_id;
        await saveJson(statePath, state);
        return { sessionId: fixed.session_id };
      },
      check: async () => {
        if (config.dryRun) return { rejection: "dry run" };
        const inspection = await inspectDiff(worktree, root);
        if (!inspection.valid) return { rejection: "diff violates path/size guardrails" };
        await runPatientTests(worktree, root);
        return { issue: job.issue, diff: inspection.diff, changed: inspection.changed };
      },
      publish: async (payload) => {
        const review = parseReviewReply(payload?.content || payload);
        if (!review.approve) return { rejection: review.reason };
        const sessionId = state.job?.sessionId;
        const published = await publishJob({ worktree, job, sessionId, repo: config.githubRepo });
        const record = state.jobs.find((entry) => entry.id === job.id);
        if (record) record.prUrl = published.prUrl;
        await saveJson(statePath, state);
        return published;
      },
      gate: async (payload) => {
        if (payload?.rejection) return { rejection: payload.rejection };
        const published = await run("gh", ["pr", "view", `crew/${job.id}`, "--json", "number,headRefOid"], { cwd: worktree });
        const pr = JSON.parse(published);
        return await gateForCommit({ sonar, prNumber: pr.number, sha: pr.headRefOid, log: logger.log });
      },
      settle: async (payload) => {
        const pr = await run("gh", ["pr", "view", `crew/${job.id}`, "--json", "number,headRefOid,url,state"], { cwd: worktree }).then(JSON.parse).catch(() => null);
        const passed = Boolean(payload?.passed) && !payload?.rejection;
        if (pr && pr.state !== "MERGED" && pr.state !== "CLOSED") {
          await settleJob({ worktree, repo: config.githubRepo, prNumber: pr.number, sha: pr.headRefOid, passed, rejection: payload?.rejection, reason: payload?.rejection || "quality gate did not pass" });
        } else if (!pr) {
          await run("git", ["push", "origin", "--delete", `crew/${job.id}`], { cwd: root }).catch(() => {});
        }
        await cleanupWorktree(worktree, root);
        return { settled: true };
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
        if (record) {
          const gatePassed = result.steps?.find((step) => step.nodeId === "gate")?.output?.passed === true;
          record.status = result.rejection ? "rejected" : gatePassed ? "merged" : "rejected";
          record.reason = result.rejection || (gatePassed ? undefined : result.output?.error || "job did not settle successfully");
        }
        state.job = null;
        await saveJson(statePath, state);
        continue;
      }
      let issues;
      try { issues = await sonar.listOpenIssues(); }
      catch (error) {
        await logger.log("sonar", `issue listing failed: ${error.message}`);
        if (Date.now() - lastHeartbeat >= 600_000) { await logger.log("shift", "heartbeat: waiting for SonarQube"); lastHeartbeat = Date.now(); }
        await sleepImpl(Math.min(config.jobIntervalMinutes * 60_000, 10 * 60_000, Math.max(1, endAt - Date.now())));
        continue;
      }
      if (state.openBefore === null) state.openBefore = issues.length;
      if (state.jobs.length >= config.maxJobs || !issues.some((issue) => !state.attempted.includes(issue.key))) {
        state.openAfter = issues.length;
        if (Date.now() - lastHeartbeat >= 600_000) { await logger.log("shift", "heartbeat: no eligible work"); lastHeartbeat = Date.now(); }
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
      state.attempted.push(issue.key);
      state.jobs.push({ id: job.id, issueKey: issue.key, status: "running" });
      state.lastJobAt = new Date().toISOString();
      await saveJson(statePath, state);
      const result = await runOne(job);
      const record = state.jobs.find((item) => item.id === job.id);
      const gatePassed = result.steps?.find((step) => step.nodeId === "gate")?.output?.passed === true;
      record.status = result.rejection ? "rejected" : gatePassed ? "merged" : "rejected";
      record.reason = result.rejection || (gatePassed ? undefined : result.output?.error || "job did not settle successfully");
      record.prUrl = result.output?.prUrl;
      state.job = null;
      await saveJson(statePath, state);
    }
    state.finishedAt = new Date().toISOString();
    await saveJson(statePath, state);
    await writeReport(config, state, sonar, agents, logger);
    await saveJson(statePath, state);
    return state;
  } finally { await unlink(lockPath).catch(() => {}); }
}

export async function getStatus(config) {
  return loadJson(join(config.stateDir, "shift.json"), { status: "no shift recorded" });
}
