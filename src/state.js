import { mkdir, readFile, rename, open, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

export async function saveJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  const file = await open(temp, "wx", 0o600);
  try { await file.writeFile(`${JSON.stringify(value, null, 2)}\n`); await file.sync(); } finally { await file.close(); }
  await rename(temp, path);
  try { const dir = await open(dirname(path), "r"); await dir.sync(); await dir.close(); } catch { /* Some filesystems cannot sync directories. */ }
}
export async function loadJson(path, fallback = null) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch (error) { if (error.code === "ENOENT") return fallback; throw error; }
}
export async function removeFile(path) { try { await unlink(path); } catch (error) { if (error.code !== "ENOENT") throw error; } }
