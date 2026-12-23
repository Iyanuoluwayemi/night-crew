import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPES[char]);
const list = (value) => Array.isArray(value) ? value : [];
const totals = (rows) => list(rows).reduce((sum, row) => ({
  kills: sum.kills + Number(row.kills || 0), survived: sum.survived + Number(row.survived || 0),
  lost: sum.lost + Number(row.lost || 0)
}), { kills: 0, survived: 0, lost: 0 });
const dateIso = (value) => value ? new Date(value).toISOString() : null;

export function publicStatus(state, endAt) {
  const before = totals(state.before);
  const current = totals(state.current);
  const after = state.after === null || state.after === undefined ? null : totals(state.after);
  return {
    startedAt: state.startedAt || null, endAt: dateIso(endAt), finishedAt: state.finishedAt || null,
    nowDoing: state.nowDoing || "", before, current, after,
    soakTotals: state.soakTotals || totals(state.soaks), soaks: list(state.soaks).slice(-20), jobs: list(state.jobs)
  };
}

function caseRows(before, after) {
  const map = new Map();
  for (const row of [...list(before), ...list(after)]) {
    const item = map.get(row.caseId) || { caseId: row.caseId, before: null, after: null };
    item[list(before).includes(row) ? "before" : "after"] = row;
    map.set(row.caseId, item);
  }
  return [...map.values()];
}

function hoursWorked(start, finish) {
  const a = Date.parse(start);
  const b = Date.parse(finish);
  return Number.isFinite(a) && Number.isFinite(b) ? ((b - a) / 3600000).toFixed(2) : "unknown";
}

function httpsLink(url, label) {
  const value = String(url || "");
  return /^https:\/\//i.test(value) ? `<a href="${escapeHtml(value)}">${escapeHtml(label)}</a>` : escapeHtml(value);
}

function renderMarkdown(data) {
  const lines = ["# Blackout: morning report", "", data.opening, "", data.headline, "", "## Cases",
    "| Case | Before lost / kills | After lost / kills |", "| --- | ---: | ---: |"];
  for (const row of data.cases) lines.push(`| ${row.caseId} | ${row.before?.lost ?? "not measured"} / ${row.before?.kills ?? "—"} | ${row.after?.lost ?? "not measured"} / ${row.after?.kills ?? "—"} |`);
  lines.push("", "## Overnight kills", `Kills: ${data.soak.kills}; survived: ${data.soak.survived}; lost: ${data.soak.lost}.`, "", "| Round | Kills | Survived | Lost | Why |", "| ---: | ---: | ---: | ---: | --- |");
  for (const soak of data.soaks) lines.push(`| ${soak.round ?? "—"} | ${soak.kills ?? 0} | ${soak.survived ?? 0} | ${soak.lost ?? 0} | ${soak.why || ""} |`);
  lines.push("", "## Jobs");
  if (!data.jobs.length) lines.push("No jobs attempted.");
  for (const job of data.jobs) lines.push(`- ${job.issueKey || job.id || "Job"}: ${job.status || "unknown"}; ${job.reason || "no reason recorded"}; ${job.prUrl || "no PR"}; before ${totals(job.before).lost}/${totals(job.before).kills}, after ${totals(job.after).lost}/${totals(job.after).kills}.`);
  lines.push("", "## Shift facts", `Started: ${data.started || "unknown"}`, `Finished: ${data.finished || "unknown"}`, `Hours worked: ${data.hours}`, `Crashes: ${data.crashes}`, `Resumes: ${data.resumes}`, `Waits: ${data.waits}`, `Tokens: ${data.tokens}`, `Main quality gate: ${data.gate}`, "", "## Needs you", ...data.needs.map((x) => `- ${x}`), "", "## Limits", "- We kill programs, not the power to a disk.", "- We fixed our own copies, not the published packages.", "- Only the listed operations were tested.");
  return lines.join("\n");
}

function renderHtml(data) {
  const caseRowsHtml = data.cases.map((row) => `<tr><td>${escapeHtml(row.caseId)}</td><td>${escapeHtml(row.before ? `${row.before.lost}/${row.before.kills}` : "not measured")}</td><td>${escapeHtml(row.after ? `${row.after.lost}/${row.after.kills}` : "not measured")}</td></tr>`).join("");
  const soaksHtml = data.soaks.map((row) => `<tr><td>${escapeHtml(row.round ?? "—")}</td><td>${escapeHtml(row.kills ?? 0)}</td><td>${escapeHtml(row.survived ?? 0)}</td><td>${escapeHtml(row.lost ?? 0)}</td><td>${escapeHtml(row.why || "")}</td></tr>`).join("");
  const jobsHtml = data.jobs.length ? data.jobs.map((job) => `<li><strong>${escapeHtml(job.issueKey || job.id || "Job")}</strong>: ${escapeHtml(job.status || "unknown")} — ${escapeHtml(job.reason || "no reason recorded")} — ${httpsLink(job.prUrl, "pull request")} (before ${totals(job.before).lost}/${totals(job.before).kills}; after ${totals(job.after).lost}/${totals(job.after).kills})</li>`).join("") : "<li>No jobs attempted.</li>";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Blackout: morning report</title><style>
:root{color-scheme:light dark;font:16px/1.55 system-ui,sans-serif;background:#f4f6f8;color:#182230}body{margin:0;padding:clamp(1rem,4vw,3rem)}main{max-width:64rem;margin:auto;background:#fff;padding:clamp(1rem,4vw,2.5rem);border-radius:1rem}h1,h2{line-height:1.2}.hero{display:flex;gap:1rem;flex-wrap:wrap}.metric{font-size:clamp(1.8rem,7vw,3.5rem);font-weight:750}.scroll{overflow-x:auto;margin:1rem 0}table{border-collapse:collapse;width:100%;min-width:34rem}th,td{text-align:left;padding:.55rem;border-bottom:1px solid #999}a{color:#1769aa}@media(prefers-color-scheme:dark){:root{background:#111827;color:#e5e7eb}main{background:#1f2937}a{color:#7dd3fc}}</style></head><body><main><h1>Blackout: morning report</h1><p>${escapeHtml(data.opening)}</p><div class="hero"><div><div>Before lost</div><div class="metric">${escapeHtml(totals(data.before).lost)} / ${escapeHtml(totals(data.before).kills)}</div></div><div><div>After lost</div><div class="metric">${escapeHtml(data.after ? `${totals(data.after).lost} / ${totals(data.after).kills}` : "not measured")}</div></div></div><h2>${escapeHtml(data.headline)}</h2><h2>Cases</h2><div class="scroll"><table><thead><tr><th>Case</th><th>Before lost / kills</th><th>After lost / kills</th></tr></thead><tbody>${caseRowsHtml}</tbody></table></div><h2>Overnight kills</h2><p>Kills: ${escapeHtml(data.soak.kills)}; survived: ${escapeHtml(data.soak.survived)}; lost: ${escapeHtml(data.soak.lost)}.</p><div class="scroll"><table><thead><tr><th>Round</th><th>Kills</th><th>Survived</th><th>Lost</th><th>Why</th></tr></thead><tbody>${soaksHtml}</tbody></table></div><h2>Jobs</h2><ul>${jobsHtml}</ul><h2>Shift facts</h2><ul><li>Started: ${escapeHtml(data.started || "unknown")}</li><li>Finished: ${escapeHtml(data.finished || "unknown")}</li><li>Hours worked: ${escapeHtml(data.hours)}</li><li>Crashes: ${escapeHtml(data.crashes)}</li><li>Resumes: ${escapeHtml(data.resumes)}</li><li>Waits: ${escapeHtml(data.waits)}</li><li>Tokens: ${escapeHtml(data.tokens)}</li><li>Main quality gate: ${escapeHtml(data.gate)}</li></ul><h2>Needs you</h2><ul>${data.needs.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul><h2>Limits</h2><ul><li>We kill programs, not the power to a disk.</li><li>We fixed our own copies, not the published packages.</li><li>Only the listed operations were tested.</li></ul></main></body></html>`;
}

export async function writeReport(config, state, sonar, agents, logger) {
  let gate = "unknown";
  try { gate = (await sonar.mainGate())?.projectStatus?.status || "unknown"; } catch {}
  let opening = "The night shift is complete; the recorded results are below.";
  try { opening = String(await agents.reporter({ jobs: list(state.jobs).length, tokens: state.tokens || 0 }) || opening).replace(/\d/g, ""); } catch {}
  const before = list(state.before);
  const after = state.after == null ? null : list(state.after);
  const beforeTotal = totals(before);
  const afterTotal = after === null ? null : totals(after);
  const headline = `Before: ${beforeTotal.lost} of ${beforeTotal.kills} kills lost the user's data. ${afterTotal ? `After: ${afterTotal.lost} of ${afterTotal.kills}.` : "After: not measured."}`;
  const needs = [...(after || []).filter((row) => Number(row.lost) > 0).map((row) => `${row.caseId}: still lost data in ${row.lost} of ${row.kills} kills`), ...list(state.jobs).filter((job) => job.status === "rejected").map((job) => `${job.issueKey || job.id || "Job"}: rejected${job.reason ? ` — ${job.reason}` : ""}`)];
  if (!needs.length) needs.push("Nothing.");
  const data = { opening, before, after, headline, cases: caseRows(before, after || []), soaks: list(state.soaks).slice(-20), soak: state.soakTotals || totals(state.soaks), jobs: list(state.jobs), started: state.startedAt, finished: state.finishedAt, hours: hoursWorked(state.startedAt, state.finishedAt), crashes: list(state.crashes).length, resumes: list(state.resumes).length, waits: list(state.waits).length, tokens: state.tokens || 0, gate, needs };
  const markdown = renderMarkdown(data);
  const html = renderHtml(data);
  const directory = logger?.directory || join(config.runsDir || "runs", state.shiftId || "unknown");
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "morning-report.md"), `${markdown}\n`);
  await writeFile(join(directory, "morning-report.html"), html);
  return { markdown, html };
}
