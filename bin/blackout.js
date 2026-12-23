#!/usr/bin/env node
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { attackAll, CASES } from "../src/lab.js";

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(args) {
  const options = { mode: "full", seed: 1, kills: 20, librariesDir: path.join(root, "libraries") };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--random") options.mode = "random";
    else if (args[i] === "--seed") options.seed = Number(args[++i]);
    else if (args[i] === "--kills") options.kills = Number(args[++i]);
    else if (args[i] === "--libraries") options.librariesDir = path.resolve(args[++i]);
    else if (args[i] === "--original") options.original = true;
    else if (!options.library) options.library = args[i];
    else throw new Error(`unknown argument: ${args[i]}`);
  }
  return options;
}

async function originalLibrariesDir() {
  const stateDir = path.join(root, ".state");
  await mkdir(stateDir, { recursive: true });
  const dir = await mkdtemp(path.join(stateDir, "originals-"));
  try {
    const archivePath = path.join(dir, "libraries.tar");
    await execFileAsync("git", ["archive", "--format=tar", "--output", archivePath, "originals", "libraries"], { cwd: root });
    await execFileAsync("tar", ["-xf", archivePath, "-C", dir]);
    await rm(archivePath, { force: true });
    return dir;
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

function printResult(result) {
  const status = result.lost ? "LOST     " : "SURVIVED ";
  const suffix = result.lost ? ` (${result.failures.find(item => item.verdict === "lost")?.detail || "the library can no longer read the data"})` : "";
  console.log(`${status} ${result.library} ${result.operation}    ${result.lost} of ${result.kills} kills lost the data${suffix}`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const cases = options.library ? CASES.filter(item => item.library === options.library || item.id === options.library) : CASES;
  if (!cases.length) throw new Error(`unknown library or case: ${options.library}`);
  let librariesDir = options.librariesDir;
  let temporary;
  if (options.original) {
    temporary = await originalLibrariesDir();
    librariesDir = path.join(temporary, "libraries");
  }
  try {
    const results = await attackAll({ ...options, librariesDir, cases, onResult: printResult });
    const lost = results.reduce((sum, result) => sum + result.lost, 0);
    const total = results.reduce((sum, result) => sum + result.kills, 0);
    console.log(`Total: ${lost} of ${total} kills lost the data.`);
    if (lost) process.exitCode = 1;
  } finally {
    if (temporary) await rm(temporary, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 2;
});
