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
  const cut = sentence.slice(0, 159);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 0 ? lastSpace : cut.length).trimEnd()}…`;
}

function splitOnce(text, separator) {
  const index = text.indexOf(separator);
  return index < 0 ? [text, ""] : [text.slice(0, index), text.slice(index + separator.length)];
}

function describeScout(message) {
  const [library, operation] = message.replace("chose ", "").split(":");
  return message.startsWith("chose ") && operation ? `Chose ${library} ${operation} to fix next` : "";
}

function describeFixer(message) {
  const [, rest] = splitOnce(message, "finished its fix for ");
  return rest ? `Tirion finished a fix for ${rest.split(" ")[0]}` : "";
}

function describeCheck(message) {
  return message.includes("library attacks passed")
    ? "The fix survived every kill and passed the tests"
    : `Checks refused the fix: ${firstSentence(message)}`;
}

function describeReviewer(message) {
  if (message.startsWith("approved")) return "Reviewer approved the fix";
  return message.startsWith("rejected") ? `Reviewer refused the fix: ${firstSentence(splitOnce(message, ": ")[1])}` : "";
}

function describeGate(message) {
  if (message.startsWith("OK")) return "SonarQube's gate passed";
  return message.startsWith("failed") ? "SonarQube's gate failed" : "";
}

function describeSettle(message) {
  if (message.startsWith("merged")) return "Merged into main";
  const [, reason] = splitOnce(message, "rejected — check: ");
  return reason ? "Checks refused the fix, so it was not published" : "";
}

function describeBreaker(message) {
  const [, result] = splitOnce(message, "at every kill point: ");
  return result ? `Killed every library at every step: ${result}` : "";
}

function describeSoak(message) {
  const [round, rest] = splitOnce(message, ": ");
  const [kills, result] = splitOnce(rest, ": ");
  return result ? `Random ${round}: ${kills.split(" on ")[0]}, ${result.split(" — ")[0]}` : "";
}

function describeShift(message) {
  if (message.includes("picked up again")) return "Picked up again after a crash";
  if (message.startsWith("shift ended")) return "Shift ended";
  return message.startsWith("shift started") ? "Shift started" : "";
}

const describers = {
  scout: describeScout, fixer: describeFixer, check: describeCheck, reviewer: describeReviewer,
  publish: message => message.startsWith("https://") ? "Opened a pull request" : "",
  gate: describeGate, settle: describeSettle, breaker: describeBreaker, soak: describeSoak, shift: describeShift
};

function toEvent(line) {
  const [time, rest] = splitOnce(clean(line), " ");
  const [source, raw] = splitOnce(rest, ": ");
  const message = raw.startsWith("job ") ? splitOnce(raw, ": ")[1] : raw;
  const text = Object.hasOwn(describers, source) ? describers[source](message) : "";
  if (!text) return null;
  const event = { time, text, kind: source };
  if (source === "publish") event.url = message.split(" ")[0];
  return event;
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
    const event = toEvent(line);
    if (event) events.push(event);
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
    .replace('<script type="module" src="/panel.js"></script>', () => `<script type="application/json" id="snapshot">${safe}</script><script type="module">${js}</script>`);
}

export { libraries };
