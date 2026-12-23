#!/usr/bin/env node
import { loadConfig } from "../src/config.js";
import { SonarClient } from "../src/sonar.js";
import { getStatus, startShift } from "../src/shift.js";
import { loadJson } from "../src/state.js";
import { join } from "node:path";
import { writeReport } from "../src/report.js";
import { createAgents } from "../src/agents.js";
import { createLogger } from "../src/log.js";

async function main() {
  const command = process.argv[2]; const config = loadConfig();
  const sonar = new SonarClient({ baseUrl: config.sonarUrl, projectKey: config.projectKey, token: config.sonarToken });
  if (command === "start") await startShift(config, { sonar });
  else if (command === "status") console.log(JSON.stringify(await getStatus(config), null, 2));
  else if (command === "report") {
    const state = await loadJson(join(config.stateDir, "shift.json"));
    if (!state) throw new Error("No shift state found");
    const logger = createLogger(config.runsDir, state.shiftId);
    await writeReport(config, state, sonar, createAgents(), logger);
    console.log(join(config.runsDir, state.shiftId, "morning-report.md"));
  } else throw new Error("Usage: night-crew <start|status|report>");
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
