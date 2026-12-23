import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

export function createLogger(runsDir, shiftId, echo = console.log) {
  const directory = join(runsDir, shiftId);
  async function log(agent, message, details = {}) {
    const time = new Date().toISOString();
    const line = `${time} ${agent}: ${message}`;
    await mkdir(directory, { recursive: true });
    await appendFile(join(directory, "night-shift.log"), `${line}\n`);
    await appendFile(join(directory, "events.jsonl"), `${JSON.stringify({ time, agent, message, ...details })}\n`);
    echo(line);
  }
  return { log, directory };
}
