import { spawn } from "node:child_process";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalizeUsage(usage = {}) {
  const turn = usage.turn || usage;
  const inputTokens = turn.input_tokens ?? turn.inputTokens ?? 0;
  const outputTokens = turn.output_tokens ?? turn.outputTokens ?? 0;
  return { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
}
const backoffs = [300_000, 600_000, 1_200_000, 1_800_000];
export async function runTirion(prompt, { mode = "ask", cwd, timeoutMs = mode === "build" ? 480_000 : 180_000, log = async () => {}, spawnImpl = spawn, sleepImpl = wait, binary = process.env.TIRION_BIN || "tirion" } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const args = ["--mode", mode, "--prompt", prompt, "--format", "result-json", "--timeout", String(Math.ceil(timeoutMs / 1000))];
    if (cwd) args.push("--cd", cwd);
    if (mode === "build") args.push("--access", "workspace", "--prompt-permission-mode", "fail-on-ask", "--no-subagents");
    const result = await new Promise((resolve, reject) => {
      const child = spawnImpl(binary, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
      const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs + 30_000);
      let stdout = ""; let stderr = "";
      child.stdout?.on("data", (data) => { stdout += data; });
      child.stderr?.on("data", (data) => { stderr += data; });
      child.once("error", (error) => { clearTimeout(timer); reject(error); });
      child.once("close", (code) => {
        clearTimeout(timer);
        if (code !== 0 && code !== 75 && !/rate.?limit|provider error/i.test(stderr)) {
          reject(new Error(`Tirion exited ${code}: ${stderr.slice(-500)}`));
          return;
        }
        try { resolve({ data: JSON.parse(stdout), code, stderr }); }
        catch {
          if (code === 75 || /rate.?limit|provider error/i.test(stderr)) resolve({ data: {}, code, stderr });
          else reject(new Error(`Tirion returned invalid result JSON (exit ${code})`));
        }
      });
    });
    if (result.code === 0 || (result.code !== 75 && !/rate.?limit|provider error/i.test(result.stderr))) {
      return { ...result.data, usage: normalizeUsage(result.data.usage), exit_code: result.code };
    }
    if (attempt >= backoffs.length) throw new Error("Tirion rate limit/provider retries exhausted");
    const duration = backoffs[attempt]; await log("tirion", `provider wait ${duration / 60000} minutes`); await sleepImpl(duration);
  }
}
export const think = (prompt, options) => runTirion(prompt, { ...options, mode: "ask" });
export const fix = (prompt, worktree, options) => runTirion(prompt, { ...options, mode: "build", cwd: worktree });
