import { run } from "./steps.js";

const git = (args, cwd) => run("git", args, { cwd });
const gh = (args, cwd) => run(process.env.GH_BIN || "gh", args, { cwd });
export async function publishJob({ worktree, job, sessionId, repo, body }) {
  const cwd = worktree;
  const status = await git(["status", "--porcelain"], cwd);
  if (status.trim()) {
    await git(["add", "--", "libraries"], cwd);
    await git(["commit", "-m", `Keep ${job.issue.library} data safe when killed mid-save`, "-m", `Fixed-by: Tirion (session ${sessionId || "unknown"})`], cwd);
  }
  const sha = (await git(["rev-parse", "HEAD"], cwd)).trim();
  const branch = (await git(["branch", "--show-current"], cwd)).trim();
  await git(["push", "--set-upstream", "origin", branch], cwd);
  let pr;
  try { pr = JSON.parse(await gh(["pr", "view", branch, "--json", "number,url,headRefOid"], cwd)); }
  catch {
    await gh(["pr", "create", "--repo", repo, "--head", branch, "--title", `Keep ${job.issue.library} data safe when killed mid-save`, "--body", body || `${job.issue.library} now preserves data when a save is interrupted.\n\n| case | before | after |\n| --- | --- | --- |\n${(job.before || []).map((item) => { const after = (job.after || []).find((entry) => entry.caseId === item.caseId); return `| ${item.caseId} | ${item.lost} of ${item.kills} | ${after?.lost || 0} of ${after?.kills || 0} |`; }).join("\n")}\n\nFixed-by: Tirion (session ${sessionId || "unknown"})`], cwd).catch(() => {});
    pr = JSON.parse(await gh(["pr", "view", branch, "--json", "number,url,headRefOid"], cwd));
  }
  return { sha, branch, prNumber: pr.number, prUrl: pr.url };
}
export async function gateForCommit({ sonar, prNumber, sha, sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), timeoutMs = 600_000, maxPolls = Infinity, log = async () => {} }) {
  const started = Date.now();
  let polls = 0;
  while (Date.now() - started < timeoutMs && polls < maxPolls) {
    polls += 1;
    try {
      const [gate, pullRequests] = await Promise.all([sonar.pullRequestGate(prNumber), sonar.pullRequestAnalysis()]);
      const entries = Array.isArray(pullRequests) ? pullRequests : pullRequests.pullRequests || [];
      const entry = entries.find((item) => Number(item.key) === Number(prNumber) || Number(item.pullRequestKey) === Number(prNumber));
      const analysedSha = entry?.commit?.sha;
      if (analysedSha === sha && gate?.projectStatus?.status === "OK") return { passed: true, sha };
      if (analysedSha === sha && gate?.projectStatus?.status === "ERROR") {
        const failures = (gate.projectStatus.conditions || []).filter((condition) => condition.status === "ERROR");
        return { passed: false, sha, reason: failures.map((condition) => `${condition.metricKey}: ${condition.actualValue || "failed"}`).join(", ") || "quality gate ERROR" };
      }
    } catch (error) {
      await log("gate", `network error while polling PR ${prNumber}: ${error.message}`);
    }
    if (polls === 1 || polls % 6 === 0) await log("gate", `waiting for PR ${prNumber} quality gate`);
    await sleepImpl(Math.min(20_000, Math.max(0, timeoutMs - (Date.now() - started))));
  }
  return { passed: false, reason: "quality gate did not pass for the pushed commit before timeout" };
}
export function canMerge({ passed, rejection }) { return passed === true && !rejection; }

export async function settleJob({ worktree, repo, prNumber, sha, passed, rejection, reason, runImpl = run }) {
  const command = (args) => runImpl(process.env.GH_BIN || "gh", args, { cwd: worktree });
  const before = await command(["pr", "view", String(prNumber), "--json", "state,url"]);
  const current = JSON.parse(before);
  if (current.state === "MERGED") return { status: "merged", prUrl: current.url };
  if (canMerge({ passed, rejection })) {
    await command(["pr", "merge", String(prNumber), "--squash", "--delete-branch", "--match-head-commit", sha, "--repo", repo]);
    const after = JSON.parse(await command(["pr", "view", String(prNumber), "--json", "state,url"]));
    return { status: after.state === "MERGED" ? "merged" : "rejected", prUrl: after.url };
  }
  await command(["pr", "close", String(prNumber), "--comment", reason || "Automated checks did not pass.", "--delete-branch", "--repo", repo]).catch(() => {});
  return { status: "rejected", prUrl: current.url };
}
