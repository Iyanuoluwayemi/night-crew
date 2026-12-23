import { resolve } from "node:path";

const number = (value, fallback) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback;

export function loadConfig(env = process.env) {
  const projectKey = env.SONAR_PROJECT_KEY;
  const githubRepo = env.GITHUB_REPO;
  if (!projectKey) throw new Error("SONAR_PROJECT_KEY is required");
  if (!githubRepo || !/^[^/\s]+\/[^/\s]+$/.test(githubRepo)) throw new Error("GITHUB_REPO must be owner/name");
  return {
    projectKey, githubRepo, sonarUrl: (env.SONAR_URL || "https://sonarcloud.io").replace(/\/$/, ""),
    shiftHours: number(env.SHIFT_HOURS, 6.1), jobIntervalMinutes: number(env.JOB_INTERVAL_MINUTES, 5),
    soakIntervalMinutes: number(env.SOAK_INTERVAL_MINUTES, 10),
    stateDir: resolve(env.STATE_DIR || ".state"),
    runsDir: resolve(env.RUNS_DIR || "runs"), dryRun: /^(1|true|yes)$/i.test(env.DRY_RUN || ""),
    sonarToken: env.SONAR_TOKEN || undefined
  };
}
