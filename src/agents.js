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
      const prompt = `Fix ${issue.library} in ${issue.file}, operation ${issue.operation}. Evidence: ${JSON.stringify(issue.evidence)}. ${issue.message}. For EVERY save path in this library's files, leave complete old or complete new data if killed at any moment: write to a uniquely named temp file in the same directory, flush, then rename over target. Preserve permissions, symlink targets, errors, options, public API, sync/async behaviour; remove temp on failure; leftover temp files must not confuse startup (node-persist parses every directory file); the temp name must not end in a way the library would load as data. Keep jsonfile's custom fs option working when fs lacks rename (fall back to the old way). SonarQube must find no new bugs; no floating promises. No dependencies; small readable functions; edit only libraries/${issue.library}/; do not run commands.${issue.previousReason ? ` Previous rejection: ${issue.previousReason}` : ""}`;
      return runTirion(prompt, { ...options, mode: "build", cwd: worktree });
    },
    reporter: async (facts) => {
      const result = await runAgent(reporter.spec, `Recorded shift facts: ${JSON.stringify(facts)}`, { providers: [provider] });
      return result.content || "Night shift completed; details and counts follow.";
    }
  };
}
