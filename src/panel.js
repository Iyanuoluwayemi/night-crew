import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const libraries = ["jsonfile", "simple-json-db", "data-store", "node-persist"];
const cases = {
  jsonfile: ["writeFile", "writeFileSync"],
  "simple-json-db": ["set", "setAsync", "delete", "sync"],
  "data-store": ["set", "del", "writeFile"],
  "node-persist": ["setItem", "updateItem", "removeItem"]
};
const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const sum = rows => rows.reduce((total, row) => ({
  kills: total.kills + number(row.kills),
  lost: total.lost + number(row.lost)
}), { kills: 0, lost: 0 });
const clean = value => String(value || "").trim();

function firstSentence(value) {
  const text = String(value || "").replace(/`/g, "").trim();
  let end = text.length;
  for (const match of text.matchAll(/\.\s/g)) {
    const index = match.index;
    const prefix = text.slice(0, index);
    const flagStart = prefix.lastIndexOf("options.flag");
    if (flagStart >= 0 && flagStart > prefix.lastIndexOf(" ")) continue;
    end = index;
    break;
  }
  const sentence = text.slice(0, end).trim();
  if (sentence.length <= 160) return sentence;
  const shortened = sentence.slice(0, 159).replace(/\s+\S*$/, "").trimEnd();
  return `${shortened}…`;
}

export function panelData(state = {}, logLines = [], status = {}) {
  const beforeRows = Array.isArray(state.before) ? state.before : [];
  const currentRows = Array.isArray(state.after) && state.after.length ? state.after : (state.current || []);
  const find = (rows, id) => rows.find(row => row.caseId === id) || {};
  const breakers = libraries.flatMap(library => cases[library].map(operation => {
    const caseId = `${library}:${operation}`;
    const old = find(beforeRows, caseId);
    const row = find(currentRows, caseId);
    return {
      caseId,
      library,
      operation,
      kills: number(row.kills),
      lost: number(row.lost),
      before: { kills: number(old.kills), lost: number(old.lost) },
      working: Boolean(state.job && state.job.issue && state.job.issue.library === library)
    };
  }));
  const before = sum(beforeRows);
  const now = sum(currentRows);
  const events = [];
  for (const line of [...(Array.isArray(logLines) ? logLines : [])].reverse()) {
    const match = clean(line).match(/^(\S+)\s+([^:]+):\s*(.*)$/);
    if (!match) continue;
    const [, time, source, raw] = match;
    const message = raw.replace(/^job [^:]+:\s*/, "");
    let text = "";
    if (source === "scout") {
      const chosen = message.match(/chose\s+(\S+):(\S+):/i);
      if (chosen) text = `Chose ${chosen[1]} ${chosen[2]} to fix next`;
    } else if (source === "fixer") {
      const fixed = message.match(/finished its fix for ([^\s(]+)/i);
      if (fixed) text = `Tirion finished a fix for ${fixed[1]}`;
    } else if (source === "check") {
      text = /library attacks passed/i.test(message)
        ? "The fix survived every kill and passed the tests"
        : `Checks refused the fix: ${firstSentence(message)}`;
    } else if (source === "reviewer" && /rejected/i.test(message)) {
      text = `Reviewer refused the fix: ${firstSentence(message.replace(/^rejected:?\s*/i, ""))}`;
    } else if (source === "reviewer" && /approved/i.test(message)) {
      text = "Reviewer approved the fix";
    } else if (source === "pull") {
      const url = message.match(/https:\/\/\S+/i);
      if (url) text = "Opened a pull request";
    } else if (source === "sonar" && /failed/i.test(message)) {
      text = "SonarQube's gate failed";
    } else if (source === "sonar" && /\bOK\b|passed/i.test(message)) {
      text = "SonarQube's gate passed";
    } else if (source === "settle" && /\bmerged\b/i.test(message)) {
      text = "Merged into main";
    } else if (source === "breaker") {
      const kills = message.match(/\d+ of \d+ kills lost data/i);
      if (kills) text = `Killed every library at every step: ${kills[0]}`;
    } else if (source === "soak") {
      const round = message.match(/(?:round\s*)?(\d+).*?(\d+)\s*kills?.*?(\d+)\s+lost/i);
      const survived = message.match(/(?:round\s*)?(\d+).*?(\d+)\s*kills?.*?(?:all survived|survived)/i);
      if (round) text = `Random round ${round[1]}: ${round[2]} kills, ${round[3]} lost`;
      else if (survived) text = `Random round ${survived[1]}: ${survived[2]} kills, all survived`;
    } else if (source === "shift") {
      if (/picked up|resume/i.test(message)) text = "Picked up again after a crash";
      else if (/ended/i.test(message)) text = "Shift ended";
      else if (/started/i.test(message)) text = "Shift started";
    }
    if (text) {
      const event = { time, text: firstSentence(text), kind: source };
      if (source === "pull") event.url = message.match(/https:\/\/\S+/i)[0];
      events.push(event);
    }
    if (events.length === 12) break;
  }
  const totals = state.soakTotals || {};
  const jobs = Array.isArray(state.jobs) ? state.jobs : [];
  const nightKills = {
    kills: number(totals.kills),
    survived: number(totals.survived),
    lost: number(totals.lost),
    rounds: Array.isArray(state.soaks) ? state.soaks.length : 0
  };
  return {
    shiftId: state.shiftId || "",
    startedAt: state.startedAt || null,
    endsAt: status.endAt || null,
    finishedAt: state.finishedAt || null,
    nowDoing: state.nowDoing || "Waiting for the crew",
    tripped: breakers.filter(breaker => breaker.kills > 0 && breaker.lost > 0).length,
    untested: breakers.filter(breaker => breaker.kills === 0).length,
    breakers,
    before,
    now,
    nightKills,
    merged: jobs.filter(job => job.status === "merged").length,
    refused: jobs.filter(job => job.status === "rejected").length,
    crashes: Array.isArray(state.crashes) ? state.crashes.length : number(state.crashes),
    resumes: Array.isArray(state.resumes) ? state.resumes.length : number(state.resumes),
    events
  };
}

export function readPanelData(stateFile, runs, previous = null) {
  try {
    const state = JSON.parse(fs.readFileSync(path.resolve(stateFile), "utf8"));
    if (!state || typeof state !== "object" || !state.shiftId) throw new Error("Incomplete shift state");
    const statusPath = path.resolve(runs, state.shiftId, "status.json");
    const logPath = path.resolve(runs, state.shiftId, "night-shift.log");
    const status = JSON.parse(fs.readFileSync(statusPath, "utf8"));
    const log = fs.readFileSync(logPath, "utf8").split(/\r?\n/);
    return panelData(state, log, status);
  } catch {
    return previous || { waiting: true };
  }
}

function mime(file) {
  if (file.endsWith(".css")) return "text/css";
  if (file.endsWith(".js")) return "text/javascript";
  if (file.endsWith(".woff2")) return "font/woff2";
  return "text/html";
}

export function createServer(options = {}) {
  const stateFile = options.state || ".state/shift.json";
  const runs = options.runs || "runs";
  let lastGood = null;
  return http.createServer((req, res) => {
    const headers = {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:"
    };
    if (req.method !== "GET") {
      res.writeHead(405, { ...headers, Allow: "GET" });
      return res.end("Method not allowed");
    }
    if (req.url === "/api/panel") {
      lastGood = readPanelData(stateFile, runs, lastGood);
      res.writeHead(200, { ...headers, "Content-Type": "application/json" });
      return res.end(JSON.stringify(lastGood));
    }
    const files = {
      "/": "index.html",
      "/panel.css": "panel.css",
      "/panel.js": "panel.js",
      "/fonts/barlow-condensed-latin-500-normal.woff2": "fonts/barlow-condensed-latin-500-normal.woff2",
      "/fonts/barlow-condensed-latin-600-normal.woff2": "fonts/barlow-condensed-latin-600-normal.woff2"
    };
    const file = files[req.url];
    if (!file) {
      res.writeHead(404, headers);
      return res.end("Not found");
    }
    const contentType = mime(file) === "font/woff2" ? "font/woff2" : `${mime(file)}; charset=utf-8`;
    res.writeHead(200, { ...headers, "Content-Type": contentType });
    fs.createReadStream(path.join(root, "panel", file)).pipe(res);
  });
}

export function exportPage(data, assets = {}) {
  const html = fs.readFileSync(path.join(root, "panel/index.html"), "utf8");
  let css = assets.css || fs.readFileSync(path.join(root, "panel/panel.css"), "utf8");
  const js = assets.js || fs.readFileSync(path.join(root, "panel/panel.js"), "utf8");
  for (const [weight, font] of [["500", "barlow-condensed-latin-500-normal.woff2"], ["600", "barlow-condensed-latin-600-normal.woff2"]]) {
    const bytes = fs.readFileSync(path.join(root, "panel/fonts", font));
    const uri = `data:font/woff2;base64,${bytes.toString("base64")}`;
    css = css.replace(/url\(["']?\/fonts\/[^)'" ]+["']?\)/g, match => {
      const requestedWeight = /600|SemiBold/i.test(match) ? "600" : "500";
      return requestedWeight === weight ? `url("${uri}")` : match;
    });
  }
  const safe = JSON.stringify(data).replace(/</g, () => "\\u003c");
  return html
    .replace('<link rel="stylesheet" href="/panel.css">', () => `<style>${css}</style>`)
    .replace('<script type="module" src="/panel.js"></script>', () => `<script type="application/json" id="snapshot">${safe}</script><script>${js}</script>`);
}

export { libraries };
