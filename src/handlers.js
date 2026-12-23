import { join } from "node:path";
import { parseScoutReply, parseReviewReply } from "./agents.js";
import { prepare, inspectDiff, runLibraryTests, cleanupWorktree, stopOrphanProcesses, run } from "./steps.js";
import { publishJob, gateForCommit, settleJob } from "./publish.js";

// Every operation of a library shares one fix, so every refusal is worth knowing.
function pastReasons(jobs, library) {
  return jobs.filter((entry) => entry.library === library && entry.status === "rejected" && entry.reason)
    .slice(-3).map(({ reason }) => reason.slice(0, 1200)).join(" | ALSO: ");
}

export function createHandlers({ job, state, config, root, sonar, lab, agents, log, persist }) {
  return {
    prepare: async (payload) => {
      const candidates = job.candidates || [job.issue];
      const selected = parseScoutReply(payload.scout, candidates, log);
      if (!selected) return { rejection: "scout returned no candidate" };
      job.issue = candidates.find((candidate) => candidate.key === selected.issueKey);
      const record = state.jobs.find((entry) => entry.id === job.id);
      if (record) Object.assign(record, {
        issueKey: job.issue.key, library: job.issue.library, operation: job.issue.operation,
        file: job.issue.file,
        before: state.current.filter((item) => item.library === job.issue.library).map(({ caseId, kills, lost }) => ({ caseId, kills, lost }))
      });
      state.job.issue = job.issue;
      state.nowDoing = `fixing ${job.issue.library}, which ${job.issue.rule}`;
      await persist();
      await log("scout", `chose ${job.issue.key}: ${selected.why}`);
      if (config.dryRun) return { issue: job.issue, rejection: "dry run" };
      return { issue: job.issue, path: await prepare(job, root), rejection: null };
    },
    fix: async (payload) => {
      if (config.dryRun) return { rejection: "dry run" };
      const prepared = payload.prepare;
      await stopOrphanProcesses(prepared.path);
      await run("git", ["reset", "--hard", "origin/main"], { cwd: prepared.path });
      await run("git", ["clean", "-fd"], { cwd: prepared.path });
      const previousReason = pastReasons(state.jobs, prepared.issue.library);
      const fixed = await agents.fixer({ ...prepared.issue, previousReason }, prepared.path);
      state.tokens += fixed.usage?.totalTokens || 0;
      await persist();
      await log("fixer", `job ${job.id}: Tirion finished its fix for ${prepared.issue.library} (session ${fixed.session_id})`);
      return { sessionId: fixed.session_id, rejection: null };
    },
    check: async (payload) => {
      if (config.dryRun) return { rejection: "dry run", reviewInput: "NIGHT_CREW_SKIP" };
      const issue = payload.prepare.issue;
      const inspection = await inspectDiff(payload.prepare.path, root, issue.library);
      if (!inspection.valid) return { rejection: "diff violates path/size guardrails", reviewInput: "NIGHT_CREW_SKIP" };
      await runLibraryTests(payload.prepare.path, root);
      const cases = lab.CASES.filter((item) => item.library === issue.library);
      const results = await lab.attackAll({ librariesDir: join(payload.prepare.path, "libraries"), mode: "full", cases });
      const failed = results.find((item) => item.lost > 0);
      if (failed) {
        const first = failed.failures[0];
        return { rejection: `the fix still loses data: ${failed.caseId} ${failed.lost} of ${failed.kills} kills (${first.detail}, killed at ${first.step})`, reviewInput: "NIGHT_CREW_SKIP" };
      }
      const after = results.map(({ caseId, kills, lost }) => ({ caseId, kills, lost }));
      const record = state.jobs.find((entry) => entry.id === job.id);
      if (record) {
        record.after = after;
        record.changed = inspection.changed;
      }
      await persist();
      await log("check", `job ${job.id}: ${inspection.changed} changed lines; tests passed; library attacks passed`);
      return {
        issue, diff: inspection.diff, changed: inspection.changed,
        reviewInput: JSON.stringify({ issue, diff: inspection.diff, before: record?.before || [], after,
          instruction: "Approve only if the public API, options, error reporting, file permissions, symlinks and sync/async behaviour are kept." }),
        rejection: null
      };
    },
    publish: async (payload) => {
      const review = parseReviewReply(payload.review);
      await log("reviewer", `job ${job.id}: ${review.approve ? "approved" : "rejected"}: ${review.reason}`);
      if (payload.check?.rejection || !review.approve) return { rejection: payload.check?.rejection || review.reason };
      const record = state.jobs.find((entry) => entry.id === job.id);
      const published = await publishJob({ worktree: payload.prepare.path,
        job: { ...job, issue: payload.prepare.issue, before: record?.before || [], after: record?.after || [] },
        sessionId: payload.fix.sessionId, repo: config.githubRepo });
      await log("publish", `job ${job.id}: ${published.prUrl}`);
      return { ...published, rejection: null };
    },
    gate: async (payload) => {
      const gate = await gateForCommit({ sonar, prNumber: payload.publish.prNumber, sha: payload.publish.sha, log });
      await log("gate", `job ${job.id}: ${gate.passed ? "OK" : "failed"}${gate.reason ? ` — ${gate.reason}` : ""}`);
      return { ...gate, rejection: gate.passed ? null : gate.reason };
    },
    settle: async (payload) => {
      const rejection = payload.rejection || payload.gate?.rejection || payload.publish?.rejection || payload.check?.rejection;
      const published = payload.publish;
      let status = "rejected";
      if (published?.prNumber) {
        const settled = await settleJob({ worktree: payload.prepare.path, repo: config.githubRepo, prNumber: published.prNumber,
          sha: published.sha, passed: payload.gate?.passed === true, rejection, reason: rejection || payload.gate?.reason });
        status = settled.status;
      } else await run("git", ["push", "origin", "--delete", `crew/${job.id}`], { cwd: root }).catch(() => {});
      await cleanupWorktree(payload.prepare?.path || join(root, ".worktrees", job.id), root);
      const record = state.jobs.find((entry) => entry.id === job.id);
      if (record) {
        record.status = status;
        record.reason = status === "merged" ? undefined : rejection || "job did not merge";
        record.prUrl = published?.prUrl;
        await persist();
      }
      await log("settle", `job ${job.id}: ${status}${rejection ? ` — ${rejection}` : ""}`);
      return { status, prUrl: published?.prUrl, rejection: status === "merged" ? null : rejection || "job did not merge" };
    }
  };
}
