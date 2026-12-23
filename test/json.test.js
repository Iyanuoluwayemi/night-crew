import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

test("--json prints only aggregate and jsonfile case results", async () => {
  const { stdout, stderr } = await exec(process.execPath, [
    "bin/blackout.js", "--json", "--random", "--kills", "1", "jsonfile"
  ]);
  assert.equal(stderr, "");
  const output = JSON.parse(stdout);
  assert.deepEqual(Object.keys(output), ["kills", "survived", "lost", "results"]);
  assert.equal(output.kills, output.survived + output.lost);
  assert.equal(output.results.length, 2);
  for (const result of output.results) {
    assert.deepEqual(Object.keys(result), ["library", "operation", "kills", "survived", "lost"]);
    assert.equal(result.library, "jsonfile");
    assert.equal(result.kills, result.survived + result.lost);
  }
  assert.deepEqual(output.results.map(({ operation }) => operation), ["writeFile", "writeFileSync"]);
});
