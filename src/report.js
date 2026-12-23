import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPES[char]);

export async function writeReport(config, state, sonar, agents, logger) {
  const [mainGate, openIssues] = await Promise.all([
    sonar.mainGate().catch(() => null),
    sonar.listOpenIssues().catch(() => null)
  ]);
  if (openIssues !== null) state.openAfter = openIssues.length;
  const merged = state.jobs.filter((job) => job.status === "merged").length;
  const rejected = state.jobs.filter((job) => job.status === "rejected").length;
  const facts = { attempted: state.jobs.length, merged, rejected, tokens: state.tokens || 0 };
  const opening = (await agents.reporter(facts).catch(() => "Night shift completed; recorded outcomes are listed below."))
    .replace(/\b\d+(?:[.,]\d+)*\b/g, "");
  const jobs = state.jobs.length
    ? state.jobs.map((job) => `- ${job.issueKey}: ${job.status}${job.reason ? ` — ${job.reason}` : ""}${job.prUrl ? ` (${job.prUrl})` : ""}`)
    : ["- No jobs attempted."];
  const needs = state.jobs.filter((job) => job.status === "rejected").map((job) => `${job.issueKey}: ${job.reason || "review required"}`);
  const markdown = [
    `# Morning report — ${state.shiftId}`, "", opening, "",
    `- Jobs attempted: ${facts.attempted}`, `- Merged: ${merged}`, `- Rejected: ${rejected}`,
    `- Crashes recorded: ${(state.crashes || []).length}`, `- Resumes recorded: ${(state.resumes || []).length}`,
    `- Provider waits recorded: ${(state.waits || []).length}`, `- Tokens recorded: ${facts.tokens}`,
    `- Open issues before/after: ${state.openBefore ?? "unknown"} / ${state.openAfter ?? "unknown"}`,
    `- Main quality gate: ${mainGate?.projectStatus?.status || "unknown"}`, "", "## Job outcomes", ...jobs,
    "", "## Needs you", ...(needs.length ? needs.map((item) => `- ${item}`) : ["- None recorded."])
  ].join("\n");
  const htmlJobs = state.jobs.map((job) => `<li><strong>${escapeHtml(job.issueKey)}</strong>: ${escapeHtml(job.status)}${job.reason ? ` — ${escapeHtml(job.reason)}` : ""}${job.prUrl ? ` <a href="${escapeHtml(job.prUrl)}">pull request</a>` : ""}</li>`).join("");
  const htmlNeeds = needs.length ? needs.map((item) => `<li>${escapeHtml(item)}</li>`).join("") : "<li>None recorded.</li>";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Night crew morning report</title><style>
:root{color-scheme:light dark;font:16px/1.55 system-ui,sans-serif;background:#f5f7fa;color:#182230}body{margin:0;padding:2rem}main{max-width:58rem;margin:auto;background:#fff;padding:2rem;border-radius:1rem;box-shadow:0 8px 30px #172b4d18}h1,h2{line-height:1.2}a{color:#1769aa}li{margin:.4rem 0}@media(prefers-color-scheme:dark){:root{background:#111827;color:#e5e7eb}main{background:#1f2937;box-shadow:none}a{color:#7dd3fc}}
</style></head><body><main><h1>Morning report — ${escapeHtml(state.shiftId)}</h1><p>${escapeHtml(opening)}</p><ul><li>Attempted: ${facts.attempted}</li><li>Merged: ${merged}</li><li>Rejected: ${rejected}</li><li>Crashes/resumes: ${(state.crashes || []).length}/${(state.resumes || []).length}</li><li>Waits: ${(state.waits || []).length}</li><li>Tokens: ${facts.tokens}</li><li>Open issues before/after: ${state.openBefore ?? "unknown"}/${state.openAfter ?? "unknown"}</li><li>Main gate: ${escapeHtml(mainGate?.projectStatus?.status || "unknown")}</li></ul><h2>Job outcomes</h2><ul>${htmlJobs || "<li>No jobs attempted.</li>"}</ul><h2>Needs you</h2><ul>${htmlNeeds}</ul></main></body></html>`;
  const directory = logger?.directory || join(config.runsDir, state.shiftId);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "morning-report.md"), `${markdown}\n`);
  await writeFile(join(directory, "morning-report.html"), html);
  return { markdown, html };
}
