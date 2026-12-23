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
import { loadJson, saveJson } from "./state.js";

export const STEP_NAMES = ["scout", "prepare", "fix", "check", "review", "publish", "gate", "settle"];

export function rejectionOf(value) {
  if (!value || typeof value !== "object") return null;
  if (value.rejection) return value.rejection;
  for (const item of Object.values(value)) {
    const nested = rejectionOf(item);
    if (nested) return nested;
  }
  return null;
}

function makeTool(name, handler) {
  return tool({
    name: `night_${name}`,
    description: `Execute night-crew ${name} stage.`,
    inputSchema: { payload: {} },
    execute: async ({ payload }) => {
      const rejection = rejectionOf(payload);
      if (rejection && name !== "settle") {
        return { rejection, ...(name === "check" ? { reviewInput: "NIGHT_CREW_SKIP" } : {}) };
      }
      try {
        const result = await handler(payload);
        return { ...(result || {}), rejection: result?.rejection || null };
      } catch (error) {
        return { rejection: `${name}: ${error.message}` };
      }
    }
  });
}

export function createJobWorkflow({ handlers, provider }) {
  const scout = agent({
    id: "night-crew-scout",
    name: "Issue scout",
    model: provider.id,
    instructions: "Choose the safest useful issue from the candidates in the input. Return JSON {issueKey,why}."
  });
  const reviewer = agent({
    id: "night-crew-reviewer",
    name: "Diff reviewer",
    model: provider.id,
    instructions: "Review the supplied issue and diff for behavior changes. Return JSON {approve,reason}."
  });
  const tools = ["prepare", "fix", "check", "publish", "gate", "settle"]
    .map((name) => makeTool(name, handlers[name]));
  const byName = Object.fromEntries(tools.map((definition) => [definition.name, definition]));
  const payload = (items) => Object.fromEntries(items.map((name) => [name, `{{nodes.${name}.content}}`]));
  const steps = [
    inputStep(),
    agentStep("scout", scout, { input: "Candidate issues: {{input.candidates}}" }),
    toolStep("prepare", byName.night_prepare, { arguments: { payload: { scout: "{{nodes.scout.content}}" } } }),
    toolStep("fix", byName.night_fix, { arguments: { payload: payload(["prepare"]) } }),
    toolStep("check", byName.night_check, { arguments: { payload: payload(["prepare", "fix"]) } }),
    agentStep("review", reviewer, { input: "{{nodes.check.content.reviewInput}}" }),
    toolStep("publish", byName.night_publish, { arguments: { payload: payload(["prepare", "fix", "check", "review"]) } }),
    toolStep("gate", byName.night_gate, { arguments: { payload: payload(["publish"]) } }),
    toolStep("settle", byName.night_settle, { arguments: { payload: payload(["prepare", "publish", "gate"]) } }),
    outputStep("result")
  ];
  return {
    workflow: defineWorkflow({ id: "night-crew-job", name: "Night crew job", steps }).workflow,
    scout,
    reviewer,
    tools
  };
}

export async function runJob({ job, state, statePath, handlers, provider, log = async () => {}, candidates = [job.issue] }) {
  const checkpointPath = join(dirname(statePath), "jobs", job.id, "checkpoint.json");
  const saved = state.job?.id === job.id ? await loadJson(checkpointPath) : null;
  const workflowState = createJobWorkflow({ handlers, provider });
  const toolRegistry = new ToolRegistry();
  for (const definition of workflowState.tools) toolRegistry.register(definition);
  const providers = new ProviderRegistry().register(provider);
  const runtime = new OmegaRuntime({ tools: toolRegistry, providers });
  const onEvent = async (event) => {
    const index = STEP_NAMES.indexOf(event.nodeId);
    if (event.kind === "workflow.step.started" && index >= 0) {
      await log("workflow", `job ${job.id} step ${index + 1}/8 ${event.nodeId}: started`);
    }
    if (event.kind === "workflow.step.finished" && index >= 0) {
      await log("workflow", `job ${job.id} step ${index + 1}/8 ${event.nodeId}: finished`);
    }
    if (event.kind === "workflow.checkpointed") {
      await saveJson(checkpointPath, { workflowRunId: event.workflowRunId, checkpoint: event.checkpoint });
    }
  };
  const runner = new AgentWorkflowRunner({
    runtime,
    agents: [workflowState.scout.spec, workflowState.reviewer.spec],
    onEvent
  });
  state.job = { id: job.id, issue: job.issue, candidates, step: saved?.checkpoint?.superstep || 0 };
  await saveJson(statePath, state);
  const input = { jobId: job.id, issue: job.issue, candidates };
  if (saved) {
    const nextStep = Math.min(saved.checkpoint.superstep + 1, STEP_NAMES.length);
    await log("shift", `picked up again from step ${nextStep} of 8 (${STEP_NAMES[nextStep - 1] || "settle"})`);
  }
  const result = saved
    ? await runner.resume(workflowState.workflow, { input: saved.checkpoint.state.input }, { checkpoint: saved.checkpoint })
    : await runner.run(workflowState.workflow, { input });
  state.job.step = result.checkpoint?.superstep || STEP_NAMES.length;
  await saveJson(statePath, state);
  const rejection = rejectionOf(result.output) || (result.status === "succeeded" ? null : result.output?.error || "Omega workflow failed");
  return { ...result, rejection };
}

export function newJob(issue) {
  return { id: randomUUID().slice(0, 12), issue };
}
