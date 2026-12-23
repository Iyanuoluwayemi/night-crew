#!/usr/bin/env node
import fs from "node:fs";
import { createServer, exportPage, readPanelData } from "../src/panel.js";

const args = process.argv.slice(2);
const value = key => {
  const index = args.indexOf(key);
  return index < 0 ? null : args[index + 1];
};
const statePath = value("--state") || ".state/shift.json";
const runs = value("--runs") || "runs";
function read() {
  return readPanelData(statePath, runs);
}
if (value("--export")) fs.writeFileSync(value("--export"), exportPage(read()));
else {
  const server = createServer({ state: statePath, runs });
  server.listen(Number(value("--port") || 4173), "127.0.0.1");
}
