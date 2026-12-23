import { runAgent, agent } from "@future-agi/omega-core";
import { totals } from "./counts.js";

function fallbackIds(round, cases) {
  if (round % 6 === 0) return cases.map((item) => item.id);
  return Array.from({ length: Math.min(3, cases.length) }, (_, index) => cases[(round * 3 + index) % cases.length].id);
}

export async function runSoakRound({ lab, librariesDir, shiftId, round, history, provider, log }) {
  const CASES = lab.CASES;
  const attacker = agent({
    id: "night-crew-attacker", name: "Blackout attacker", model: provider.id,
    instructions: "Choose known case ids from the supplied history. Return JSON {caseIds,why}."
  });
  let choice;
  try {
    const result = await runAgent(attacker.spec, JSON.stringify({ history: history.slice(-10), known: CASES.map((item) => item.id) }), { providers: [provider] });
    const parsed = JSON.parse(result.content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
    const caseIds = parsed.caseIds.filter((id) => CASES.some((item) => item.id === id)).slice(0, CASES.length);
    if (!caseIds.length) throw new Error("attacker returned no known cases");
    choice = { caseIds, why: String(parsed.why || "selected from recorded history") };
  } catch {
    choice = { caseIds: fallbackIds(round, CASES), why: "deterministic fallback" };
  }
  if (round % 6 === 0) choice.caseIds = CASES.map((item) => item.id);
  const seed = [...`${shiftId}:${round}`].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 1);
  const cases = CASES.filter((item) => choice.caseIds.includes(item.id));
  const results = await lab.attackAll({ librariesDir, mode: "random", seed, kills: 40, cases });
  const sums = totals(results);
  const record = { at: new Date().toISOString(), round, seed, caseIds: choice.caseIds, why: choice.why, ...sums };
  const names = cases.map((item) => `${item.library} ${item.operation}`).join(", ");
  await log("soak", `round ${round}: ${sums.kills} kills on ${names}: ${sums.lost ? `${sums.lost} lost` : "all survived"} — ${choice.why}`);
  return { record, results };
}
