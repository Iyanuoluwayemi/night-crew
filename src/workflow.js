import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  agent,
  agentStep,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep
} from "@future-agi/omega-core";
import { saveJson } from "./state.js";

export const STEP_NAMES = ["scout", "prepare", "fix", "check", "review", "publish", "gate", "settle"];
const passthrough = (payload) => ({ ...payload });

function makeTool(name, handler) {
  return tool({
    name,
    description: `Execute night-crew ${name} stage.`,
    inputSchema: { payload: "object" },
    execute: async ({ payload }) => {
      if (payload.rejection && name !== "settle") return payload;
      try {
        const result = await handler(payload);
        if (result?.reject) return { ...payload, rejection: result.reason || `${name} rejected` };
        return result && typeof result === "object" ? { ...payload, ...result } : { ...payload, [name]: result };
      } catch (error) {
        return { ...payload, rejection: `${name}: ${error.message}` };
      }
    }
  });
}

export function createJobWorkflow({ handlers, provider, issue }) {
  const scout = agent({
    id: "night-crew-scout", name: "Issue scout", model: provider.id,
    instructions: "Choose the safest useful issue from the candidates in the input. Return JSON {issueKey,why}."
  });
  const reviewer = agent({
    id: "night-crew-reviewer", name: "Diff reviewer", model: provider.id,
    instructions: "Review only the issue and diff in the supplied input for behavior changes. Return JSON {approve,reason}."
  });
  const tools = STEP_NAMES.filter((step) => step !== "scout" && step !== "review")
    .map((step) => makeTool(`night_${step}`, handlers[step] || passthrough));
  const byName = Object.fromEntries(tools.map((definition) => [definition.name, definition]));
  const steps = [
    inputStep(),
    agentStep("scout", scout, { input: "Candidate issues: {{input.candidates}}" }),
    toolStep("prepare", byName.night_prepare, { arguments: { payload: "{{input}}" } }),
    toolStep("fix", byName.night_fix, { arguments: { payload: "{{input}}" } }),
    toolStep("check", byName.night_check, { arguments: { payload: "{{input}}" } }),
    agentStep("review", reviewer, { input: "Issue and diff: {{input}}" }),
    toolStep("publish", byName.night_publish, { arguments: { payload: "{{input}}" } }),
    toolStep("gate", byName.night_gate, { arguments: { payload: "{{input}}" } }),
    toolStep("settle", byName.night_settle, { arguments: { payload: "{{input}}" } }),
    outputStep("result")
  ];
  return { workflow: defineWorkflow({ id: "night-crew-job", name: "Night crew job", steps }).workflow, scout, reviewer, tools };
}

export async function runJob({ job, state, statePath, handlers, provider, log = async () => {}, runner: suppliedRunner, stopAfterFix = false, candidates = [job.issue] }) {
  const checkpointPath = join(dirname(statePath), "jobs", job.id, "checkpoint.json");
  const saved = state.job?.id === job.id ? await import("./state.js").then(({ loadJson }) => loadJson(checkpointPath)) : null;
  const workflowState = createJobWorkflow({ handlers, provider, issue: job.issue });
  const toolRegistry = new ToolRegistry();
  for (const definition of workflowState.tools) toolRegistry.register(definition);
  const providers = new ProviderRegistry().register(provider);
  const runtime = new OmegaRuntime({ tools: toolRegistry, providers });
  const runner = suppliedRunner || new AgentWorkflowRunner({ runtime, agents: [workflowState.scout.spec, workflowState.reviewer.spec], onEvent: async (event) => {
    if (event.kind === "workflow.checkpointed") await saveJson(checkpointPath, { workflowRunId: event.workflowRunId, checkpoint: event.checkpoint });
  } });
  state.job = { id: job.id, issue: job.issue, candidates, step: saved?.checkpoint?.superstep || 0 };
  await saveJson(statePath, state);
  const input = { jobId: job.id, issue: job.issue, candidates, rejection: null };
  const result = saved
    ? await runner.resume(workflowState.workflow, { input: saved.checkpoint.state.input }, { checkpoint: saved.checkpoint })
    : await runner.run(workflowState.workflow, { input });
  state.job.step = result.checkpoint?.superstep || STEP_NAMES.length;
  await saveJson(statePath, state);
  if (stopAfterFix) return result;
  const stepRejection = result.steps?.map((step) => step.output?.rejection).filter(Boolean).at(-1);
  return {
    ...result,
    rejection: result.status === "succeeded" ? stepRejection : result.output?.error || "Omega workflow failed"
  };
}
export function newJob(issue) { return { id: randomUUID().slice(0, 12), issue }; }
