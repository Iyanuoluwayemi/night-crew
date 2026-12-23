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
    if (candidates.some((item) => item.key === parsed.issueKey) && typeof parsed.why === "string") {
      return parsed;
    }
  } catch { /* Use the deterministic fallback below. */ }
  void log("scout", "invalid reply; using first candidate");
  return candidates.length ? { issueKey: candidates[0].key, why: "first available candidate" } : null;
}

export function parseReviewReply(text) {
  try {
    const result = parseJsonReply(text);
    if (typeof result.approve === "boolean" && typeof result.reason === "string") return result;
  } catch { /* An invalid reply is a rejection. */ }
  return { approve: false, reason: "invalid reviewer response" };
}

export function createAgents(options = {}) {
  const provider = options.provider || createTirionProvider(options);
  const reporter = agent({
    id: "night-crew-reporter",
    name: "Morning reporter",
    model: provider.id,
    instructions: "Write a concise opening using only the supplied recorded facts. Do not invent totals."
  });
  return {
    fixer: async (issue, worktree) => {
      const prompt = `Make the smallest behaviour-preserving fix for ${issue.file} line ${issue.line}, rule ${issue.rule}: ${issue.message}. Fix every instance of that rule in this one file. Do not run commands or touch tests.`;
      return runTirion(prompt, { ...options, mode: "build", cwd: worktree });
    },
    reporter: async (facts) => {
      const result = await runAgent(reporter.spec, `Recorded shift facts: ${JSON.stringify(facts)}`, { providers: [provider] });
      return result.content || "Night shift completed; details and counts follow.";
    }
  };
}
