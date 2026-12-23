import { run } from "./steps.js";

const git = (args, cwd) => run("git", args, { cwd });
const gh = (args, cwd) => run("gh", args, { cwd });
export async function publishJob({ worktree, job, sessionId, repo }) {
  const cwd = worktree;
  const status = await git(["status", "--porcelain"], cwd);
  if (status.trim()) {
    await git(["add", "--", "patient"], cwd);
    await git(["commit", "-m", `Fix ${job.issue.rule}`, "-m", `Fixed-by: Tirion (session ${sessionId || "unknown"})`], cwd);
  }
  const sha = (await git(["rev-parse", "HEAD"], cwd)).trim();
  const branch = (await git(["branch", "--show-current"], cwd)).trim();
  await git(["push", "--set-upstream", "origin", branch], cwd);
  let pr;
  try { pr = JSON.parse(await gh(["pr", "view", branch, "--json", "number,url,headRefOid"], cwd)); }
  catch {
    await gh(["pr", "create", "--repo", repo, "--head", branch, "--title", `Fix ${job.issue.rule}`, "--body", `Automated fix for ${job.issue.key}.\n\nFixed-by: Tirion (session ${sessionId || "unknown"})`], cwd).catch(() => {});
    pr = JSON.parse(await gh(["pr", "view", branch, "--json", "number,url,headRefOid"], cwd));
  }
  return { sha, branch, prNumber: pr.number, prUrl: pr.url };
}
export async function gateForCommit({ sonar, prNumber, sha, sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), timeoutMs = 600_000, maxPolls = Infinity }) {
  const started = Date.now();
  let polls = 0;
  while (Date.now() - started < timeoutMs && polls < maxPolls) {
    polls += 1;
    const [gate, pullRequests] = await Promise.all([sonar.pullRequestGate(prNumber), sonar.pullRequestAnalysis()]);
    const entry = (pullRequests.pullRequests || pullRequests).find((item) => Number(item.key) === Number(prNumber) || Number(item.pullRequestKey) === Number(prNumber));
    const analysedSha = entry?.commitSha || entry?.revision || entry?.sha;
    if (gate?.projectStatus?.status === "OK" && analysedSha === sha) return { passed: true, sha };
    await sleepImpl(Math.min(20_000, Math.max(0, timeoutMs - (Date.now() - started))));
  }
  return { passed: false, reason: "quality gate did not pass for the pushed commit" };
}
export function canMerge({ passed, rejection }) { return passed === true && !rejection; }

export async function settleJob({ worktree, repo, prNumber, sha, passed, rejection, reason, runImpl = run }) {
  const command = (args) => runImpl("gh", args, { cwd: worktree });
  if (canMerge({ passed, rejection })) await command(["pr", "merge", String(prNumber), "--squash", "--delete-branch", "--match-head-commit", sha, "--repo", repo]);
  else {
    await command(["pr", "close", String(prNumber), "--comment", reason || "Automated checks did not pass.", "--delete-branch", "--repo", repo]).catch(() => {});
  }
}
