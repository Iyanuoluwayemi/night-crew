import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { CASES } from "../src/lab.js";

const exec = promisify(execFile);

test("--help prints usage and all save operations without running attacks", async () => {
  const { stdout, stderr } = await exec(process.execPath, ["bin/blackout.js", "--help"]);
  assert.equal(stderr, "");
  assert.match(stdout, /^Usage: blackout \[options\] \[library-or-case\]/);
  assert.match(stdout, /Blackout tests whether libraries preserve saved data when interrupted by a process kill\./);

  for (const option of ["--help", "--random", "--seed <number>", "--kills <number>", "--libraries <path>", "--original", "--json", "[library-or-case]"]) {
    assert.ok(stdout.includes(option), `help should include ${option}`);
  }
  for (const library of [...new Set(CASES.map(item => item.library))]) {
    const operations = CASES.filter(item => item.library === library).map(item => item.operation);
    assert.ok(stdout.includes(`  ${library}: ${operations.join(", ")}`), `help should list operations for ${library}`);
  }
});
