import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = ""; let stderr = "";
    child.stdout.on("data", (part) => { stdout += part; }); child.stderr.on("data", (part) => { stderr += part; });
    child.once("error", reject); child.once("close", (code) => code === 0 ? resolve(stdout) : reject(new Error(`${command} exited ${code}: ${stderr.slice(-1000)}`)));
  });
}
const git = (args, options = {}) => run("git", args, options);
export async function prepare(job, root = process.cwd()) {
  const path = join(root, ".worktrees", job.id);
  await git(["fetch", "origin", "main"], { cwd: root });
  try { await git(["worktree", "add", "-B", `crew/${job.id}`, path, "origin/main"], { cwd: root }); }
  catch { await git(["worktree", "remove", "--force", path], { cwd: root }).catch(() => {}); await git(["worktree", "add", "-B", `crew/${job.id}`, path, "origin/main"], { cwd: root }); }
  return path;
}
export function isAllowedDiff({ names, untracked = [], changed }) {
  const invalid = names.some((name) => !/^patient\/(?:helper\/)?[^/]+\.js$/.test(name) || name.includes("tests"));
  return names.length > 0 && untracked.length === 0 && !invalid && changed <= 200;
}

export async function inspectDiff(worktree, root = process.cwd()) {
  const base = (await git(["merge-base", "origin/main", "HEAD"], { cwd: worktree })).trim();
  const diff = await git(["diff", "--no-ext-diff", "--unified=0", base, "--"], { cwd: worktree });
  const names = (await git(["diff", "--name-only", base, "--"], { cwd: worktree })).trim().split("\n").filter(Boolean);
  const status = await git(["status", "--porcelain", "--untracked-files=all"], { cwd: worktree });
  const untracked = status.split("\n").filter((line) => line.startsWith("?? ")).map((line) => line.slice(3));
  names.push(...untracked);
  let changed = 0; for (const line of diff.split("\n")) if (/^[+-]/.test(line) && !/^(\+\+\+|---)/.test(line)) changed += 1;
  return { diff, names, changed, valid: isAllowedDiff({ names, untracked, changed }), untracked, root, relative: relative(root, worktree).split(sep).join("/") };
}
export async function runPatientTests(worktree, root = process.cwd()) {
  const mocha = join(root, "node_modules", ".bin", "mocha");
  return run(mocha, ["--ui=qunit", "patient/tests"], { cwd: worktree });
}
export async function cleanupWorktree(path, root = process.cwd()) { await git(["worktree", "remove", "--force", path], { cwd: root }).catch(() => {}); }
export async function readDiff(path) { return readFile(path, "utf8"); }
