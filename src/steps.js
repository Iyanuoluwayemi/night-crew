import { spawn } from "node:child_process";
import { join, relative, sep } from "node:path";

export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = ""; let stderr = "";
    child.stdout.on("data", (part) => { stdout += part; }); child.stderr.on("data", (part) => { stderr += part; });
    child.once("error", reject); child.once("close", (code) => code === 0 ? resolve(stdout) : reject(new Error(`${command} exited ${code}: ${stdout.slice(-1200)}\n${stderr.slice(-1200)}`)));
  });
}
const git = (args, options = {}) => run("git", args, options);
export async function prepare(job, root = process.cwd()) {
  const path = join(root, ".worktrees", job.id);
  await git(["worktree", "prune"], { cwd: root });
  await git(["fetch", "origin", "main"], { cwd: root });
  try { await git(["worktree", "add", "-B", `crew/${job.id}`, path, "origin/main"], { cwd: root }); }
  catch { await git(["worktree", "remove", "--force", path], { cwd: root }).catch(() => {}); await git(["worktree", "add", "-B", `crew/${job.id}`, path, "origin/main"], { cwd: root }); }
  return path;
}
export function isAllowedDiff({ names, untracked = [], changed, library }) {
  const invalid = names.some((name) => !new RegExp(`^libraries/${library}/.+\\.js$`).test(name));
  return names.length > 0 && untracked.length === 0 && !invalid && changed <= 200;
}

export async function inspectDiff(worktree, root = process.cwd(), library) {
  const base = (await git(["merge-base", "origin/main", "HEAD"], { cwd: worktree })).trim();
  const diff = await git(["diff", "--no-ext-diff", "--unified=8", base, "--"], { cwd: worktree });
  const names = (await git(["diff", "--name-only", base, "--"], { cwd: worktree })).trim().split("\n").filter(Boolean);
  const status = await git(["status", "--porcelain", "--untracked-files=all"], { cwd: worktree });
  const untracked = status.split("\n").filter((line) => line.startsWith("?? ")).map((line) => line.slice(3));
  names.push(...untracked);
  let changed = 0; for (const line of diff.split("\n")) if (/^[+-]/.test(line) && !/^(\+\+\+|---)/.test(line)) changed += 1;
  return { diff, names, changed, valid: isAllowedDiff({ names, untracked, changed, library }), untracked, root, relative: relative(root, worktree).split(sep).join("/") };
}
export async function stopOrphanProcesses(worktree, { waitMs = 5_000 } = {}) {
  const listing = await run("ps", ["-axo", "pid=,command="]);
  const pids = listing.split("\n").flatMap((line) => {
    const match = line.trim().match(/^(\d+)\s+(.*)$/);
    return match && match[2].includes(worktree) && Number(match[1]) !== process.pid ? [Number(match[1])] : [];
  });
  for (const pid of pids) {
    try { process.kill(pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  const deadline = Date.now() + waitMs;
  while (pids.some((pid) => processExists(pid)) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
  for (const pid of pids) {
    if (!processExists(pid)) continue;
    try { process.kill(pid, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") throw error; }
  }
}
function processExists(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code !== "ESRCH"; }
}

export async function runLibraryTests(worktree, root = process.cwd()) {
  const env = { ...process.env, LIBRARIES_DIR: join(worktree, "libraries") };
  delete env.NODE_TEST_CONTEXT;
  try {
    return await run(process.execPath, ["--test", "--test-timeout=60000", join(root, "test", "libraries.test.js")], { cwd: root, env });
  } catch (error) {
    throw new Error(`library tests failed: ${error.message.slice(-1200)}`);
  }
}
export async function cleanupWorktree(path, root = process.cwd()) { await git(["worktree", "remove", "--force", path], { cwd: root }).catch(() => {}); }
