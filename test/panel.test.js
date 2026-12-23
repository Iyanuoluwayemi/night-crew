import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer, exportPage, panelData } from "../src/panel.js";

const cases = [
  ["jsonfile", "writeFile"], ["jsonfile", "writeFileSync"],
  ["simple-json-db", "set"], ["simple-json-db", "setAsync"],
  ["simple-json-db", "delete"], ["simple-json-db", "sync"],
  ["data-store", "set"], ["data-store", "del"], ["data-store", "writeFile"],
  ["node-persist", "setItem"], ["node-persist", "updateItem"], ["node-persist", "removeItem"]
];

function fixture() {
  const current = cases.map(([library, operation], index) => ({
    caseId: `${library}:${operation}`,
    kills: index === 11 ? 0 : 5,
    lost: index === 11 ? 0 : 1
  }));
  return {
    state: {
      shiftId: "shift-1",
      startedAt: "2026-01-01T00:00:00Z",
      finishedAt: null,
      nowDoing: "Working on the panel",
      before: current,
      current,
      after: null,
      soakTotals: { kills: 0, survived: 0, lost: 0 },
      soaks: [],
      jobs: [{ status: "rejected" }, { status: "rejected" }],
      crashes: [],
      resumes: []
    },
    status: { endAt: "2026-01-01T19:12:00Z" }
  };
}

test("panelData reports breakers, totals, working state, and missing data", () => {
  const { state } = fixture();
  state.current = state.current.map((row, index) => index === 0 ? { ...row, lost: 0 } : row);
  state.job = { issue: { library: "jsonfile" } };
  const data = panelData(state, [], { endAt: "later" });
  assert.equal(data.breakers.length, 12);
  assert.equal(data.tripped, 10);
  assert.equal(data.untested, 1);
  assert.equal(data.breakers[0].before.lost, 1);
  assert.equal(data.breakers[0].working, true);
  assert.equal(data.endsAt, "later");
  assert.deepEqual(data.nightKills, { kills: 0, survived: 0, lost: 0, rounds: 0 });
  assert.equal(data.refused, 2);
  assert.equal(data.merged, 0);
  assert.doesNotThrow(() => panelData({}, []));
});

test("events use only the required summaries and newest-first order", () => {
  const lines = [
    "2026-01-01T00:00:00Z shift: shift started shift-1",
    "2026-01-01T00:01:00Z breaker: attacked main at every kill point: 31 of 57 kills lost data",
    "2026-01-01T00:02:00Z scout: chose jsonfile:writeFile: why",
    "2026-01-01T00:03:00Z fixer: job a: Tirion finished its fix for jsonfile (session x)",
    "2026-01-01T00:04:00Z check: job a: tests passed; library attacks passed",
    "2026-01-01T00:05:00Z reviewer: job a: rejected: `options.flag` retains its behavior. More detail.",
    "2026-01-01T00:06:00Z reviewer: job b: approved",
    "2026-01-01T00:07:00Z publish: job a: https://example.test/pull/1",
    "2026-01-01T00:08:00Z gate: job a: OK",
    "2026-01-01T00:09:00Z gate: job a: failed — new_reliability_rating: 3",
    "2026-01-01T00:10:00Z settle: job a: merged",
    "2026-01-01T00:11:00Z soak: round 3: 40 kills on jsonfile writeFile: all survived — a quiet hour",
    "2026-01-01T00:12:00Z workflow: job a step 1: ignored"
  ];
  const events = panelData({}, lines).events;
  assert.deepEqual(events.map(event => event.text), [
    "Random round 3: 40 kills, all survived",
    "Merged into main",
    "SonarQube's gate failed",
    "SonarQube's gate passed",
    "Opened a pull request",
    "Reviewer approved the fix",
    "Reviewer refused the fix: options.flag retains its behavior",
    "The fix survived every kill and passed the tests",
    "Tirion finished a fix for jsonfile",
    "Chose jsonfile writeFile to fix next",
    "Killed every library at every step: 31 of 57 kills lost data",
    "Shift started"
  ]);
  assert.equal(events[4].url, "https://example.test/pull/1");
  assert.ok(events[6].text.length <= 160);
});

test("server serves fixed paths and fonts and retains the last complete answer", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "panel-test-"));
  const runs = path.join(directory, "runs");
  const statePath = path.join(directory, "shift.json");
  const shiftDirectory = path.join(runs, "shift-1");
  fs.mkdirSync(shiftDirectory, { recursive: true });
  const { state, status } = fixture();
  fs.writeFileSync(statePath, JSON.stringify(state));
  fs.writeFileSync(path.join(shiftDirectory, "status.json"), JSON.stringify(status));
  fs.writeFileSync(path.join(shiftDirectory, "night-shift.log"), "");
  const server = createServer({ state: statePath, runs });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.equal((await fetch(`${base}/anything`)).status, 404);
    assert.equal((await fetch(`${base}/api/panel`, { method: "POST" })).status, 405);
    const answer = await (await fetch(`${base}/api/panel`)).json();
    assert.equal(answer.tripped, 11);
    assert.equal(answer.endsAt, status.endAt);
    for (const font of ["500", "600"]) {
      const response = await fetch(`${base}/fonts/barlow-condensed-latin-${font}-normal.woff2`);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type"), /^font\/woff2/);
    }
    fs.writeFileSync(statePath, "{");
    assert.deepEqual(await (await fetch(`${base}/api/panel`)).json(), answer);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("shift and lost-soak events use the required sentences and missing state waits", async () => {
  const events = panelData({}, [
    "2026-01-01T00:00:00Z shift: shift picked up again after a stop 2026",
    "2026-01-01T00:01:00Z shift: shift ended",
    "2026-01-01T00:02:00Z soak: round 3: 40 kills on jsonfile writeFile: 2 lost — a quiet hour"
  ]).events;
  assert.deepEqual(events.map(event => event.text), [
    "Random round 3: 40 kills, 2 lost",
    "Shift ended",
    "Picked up again after a crash"
  ]);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "panel-wait-"));
  const server = createServer({ state: path.join(directory, "missing.json"), runs: directory });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/panel`);
    assert.deepEqual(await response.json(), { waiting: true });
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("export is self-contained and safely embeds snapshot data", () => {
  const exported = exportPage({ value: "</script> $&" });
  assert.ok(exported.includes('id="snapshot"'));
  assert.ok(exported.includes("\\u003c/script> $&"));
  assert.ok(exported.includes("data:font/woff2;base64,"));
  assert.ok(!/href="\/(?:panel\.css|fonts\/)|src="\/panel\.js|url\(["']?\/fonts\//.test(exported));
  assert.equal((exported.match(/<script type="module">/g) || []).length, 1, "the page script uses top-level await");
});
