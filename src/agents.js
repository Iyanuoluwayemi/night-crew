import { runTirion } from "./tirion.js";
import { agent, runAgent } from "@future-agi/omega-core";
import { createTirionProvider } from "./provider.js";

function parseJsonReply(text) {
  const normalized = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(normalized);
}

export function parseScoutReply(text, candidates, log = async () => {}) {
  try {
    const parsed = parseJsonReply(text);
    if (candidates.some((item) => item.key === parsed.issueKey) && typeof parsed.why === "string") return parsed;
  } catch { /* Fall through to deterministic choice. */ }
  void log("scout", "invalid reply; using first candidate");
  return candidates.length ? { issueKey: candidates[0].key, why: "first available candidate" } : null;
}
export function parseReviewReply(text) {
  try { const result = parseJsonReply(text); return typeof result.approve === "boolean" && typeof result.reason === "string" ? result : { approve: false, reason: "invalid reviewer response" }; }
  catch { return { approve: false, reason: "invalid reviewer response" }; }
}
export function createAgents(options = {}) {
  const provider = options.provider || createTirionProvider(options);
  const reporter = agent({
    id: "night-crew-reporter", name: "Morning reporter", model: provider.id,
    instructions: "Write one concise opening paragraph using only the supplied recorded facts. Do not invent totals or explanations."
  });
  return {
    scout: async (issues) => {
      const candidates = issues.slice(0, 12).map((issue) => ({ key: issue.key, file: issue.component, line: issue.line, rule: issue.rule, message: issue.message }));
      const result = await runTirion(`Choose the safest useful issue. Return JSON {"issueKey":"...","why":"..."}. Candidates: ${JSON.stringify(candidates)}`, { ...options, mode: "ask" });
      return parseScoutReply(result.final_text || "", candidates, options.log);
    },
    fixer: async (issue, worktree) => {
      const prompt = `Make the smallest behaviour-preserving fix for ${issue.file} line ${issue.line}, rule ${issue.rule}: ${issue.message}. Fix every instance of that same rule in this one file. Do not run commands or touch tests.`;
      return runTirion(prompt, { ...options, mode: "build", cwd: worktree });
    },
    reviewer: async (issue, diff) => {
      const result = await runTirion(`Review only this issue and diff for behavior change. Return JSON {"approve":boolean,"reason":"..."}. Issue: ${JSON.stringify(issue)}\nDiff:\n${diff}`, { ...options, mode: "ask" });
      return parseReviewReply(result.final_text || "");
    },
    reporter: async (facts) => {
      const result = await runAgent(reporter.spec, `Recorded shift facts: ${JSON.stringify(facts)}`, { providers: [provider] });
      return result.content || "Night shift completed; details and counts follow.";
    }
  };
}
