import { mkdir, readFile, unlink, open } from "node:fs/promises";
import { join } from "node:path";

export async function acquireLock(stateDir) {
  await mkdir(stateDir, { recursive: true });
  const lockPath = join(stateDir, "crew.lock");
  let created = false;
  for (let attempt = 0; attempt < 2 && !created; attempt += 1) {
    try {
      const lock = await open(lockPath, "wx", 0o600);
      await lock.writeFile(String(process.pid));
      await lock.close();
      created = true;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const pid = Number(await readFile(lockPath, "utf8").catch(() => "0"));
      if (pid > 0) {
        try {
          process.kill(pid, 0);
          throw new Error(`night-crew is already running (pid ${pid})`);
        } catch (probeError) {
          if (probeError.message.startsWith("night-crew is already running")) throw probeError;
          if (probeError.code !== "ESRCH") throw probeError;
        }
      }
      await unlink(lockPath).catch(() => {});
    }
  }
  if (!created) throw new Error("could not acquire night-crew lock");
  return async () => { await unlink(lockPath).catch(() => {}); };
}
