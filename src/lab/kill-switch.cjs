"use strict";
// Preloaded into the process that saves. While armed, it numbers every call that
// changes the disk, and can kill the process right before one of them, or part
// way through a write. With point 0 it only records the calls.
const fs = require("node:fs");
const { AsyncLocalStorage, AsyncResource } = require("node:async_hooks");
const { syncBuiltinESMExports } = require("node:module");

const real = {
  openSync: fs.openSync,
  writeSync: fs.writeSync,
  closeSync: fs.closeSync,
  writeFileSync: fs.writeFileSync
};
const point = Number(process.env.BLACKOUT_POINT || 0);
const cut = process.env.BLACKOUT_CUT ? Number(process.env.BLACKOUT_CUT) : null;
const tracePath = process.env.BLACKOUT_TRACE;
const insideCall = new AsyncLocalStorage();
const calls = [];
let armed = false;

const WRITES = new Set(["writeFile", "appendFile", "write"]);
const CHANGES = [
  "writeFile", "appendFile", "write", "writev", "open", "rename", "copyFile",
  "unlink", "rm", "truncate", "ftruncate", "link", "symlink", "chmod", "fchmod"
];
const HANDLE_CHANGES = ["writeFile", "appendFile", "write", "writev", "truncate", "chmod"];

function toBytes(data, encoding) {
  if (typeof data === "string") return Buffer.from(data, encoding || "utf8");
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

function encodingOf(options) {
  return typeof options === "string" ? options : options?.encoding;
}

// Describes a write so that it can be cut short: where, which bytes, how.
function describeWrite(name, target, args) {
  if (!WRITES.has(name)) return null;
  if (name !== "write") {
    const options = args[1];
    const flag = options?.flag || (name === "appendFile" ? "a" : "w");
    return { target, bytes: toBytes(args[0], encodingOf(options)), flag, mode: options?.mode, position: null };
  }
  const data = args[0];
  if (typeof data === "string") {
    const position = typeof args[1] === "number" ? args[1] : null;
    return { target, bytes: toBytes(data, args[2]), position };
  }
  const bytes = toBytes(data);
  const options = args[1] !== null && typeof args[1] === "object" ? args[1] : null;
  const offset = (options ? options.offset : args[1]) || 0;
  const length = (options ? options.length : args[2]) ?? bytes.length - offset;
  const position = (options ? options.position : args[3]) ?? null;
  return { target, bytes: bytes.subarray(offset, offset + length), position };
}

function writePart(write) {
  const part = write.bytes.subarray(0, cut);
  const isDescriptor = typeof write.target === "number";
  const fd = isDescriptor ? write.target : real.openSync(write.target, write.flag, write.mode);
  let done = 0;
  while (done < part.length) {
    const position = typeof write.position === "number" ? write.position + done : null;
    done += real.writeSync(fd, part, done, part.length - done, position);
  }
  if (!isDescriptor) real.closeSync(fd);
}

function saveTrace(extra) {
  real.writeFileSync(tracePath, JSON.stringify({ calls, ...extra }));
}

function die(step) {
  armed = false;
  saveTrace({ killedAt: step });
  process.kill(process.pid, "SIGKILL");
  // Never let the process run on while the signal is being delivered.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
}

function onChange(name, target, args) {
  const write = describeWrite(name, target, args);
  calls.push({ name, bytes: write?.bytes ? write.bytes.length : null });
  if (calls.length !== point) return;
  if (cut !== null && write?.bytes) insideCall.run(true, () => writePart(write));
  die(name);
}

function onlyReads(name, args) {
  if (name !== "open") return false;
  const flags = typeof args[1] === "function" ? undefined : args[1];
  return flags === undefined || flags === "r" || flags === "rs" || flags === fs.constants.O_RDONLY;
}

function wrap(owner, property, name, targetOf) {
  const original = owner[property];
  if (typeof original !== "function") return;
  owner[property] = function wrapped(...args) {
    if (!armed || insideCall.getStore() || onlyReads(name, args)) return original.apply(this, args);
    const [target, rest] = targetOf(this, args);
    onChange(name, target, rest);
    const passed = args.map((arg) => (typeof arg === "function" ? AsyncResource.bind(arg) : arg));
    // Node's own nested calls belong to this one, so they are not counted again.
    return insideCall.run(true, () => original.apply(this, passed));
  };
}

const firstArgument = (_self, args) => [args[0], args.slice(1)];
const handleDescriptor = (self, args) => [self.fd, args];

function wrapHandles() {
  const open = fs.promises.open;
  let ready = false;
  fs.promises.open = async function openHandle(...args) {
    const handle = await open.apply(this, args);
    if (!ready) {
      ready = true;
      const prototype = Object.getPrototypeOf(handle);
      for (const name of HANDLE_CHANGES) wrap(prototype, name, name, handleDescriptor);
    }
    return handle;
  };
}

for (const name of CHANGES) {
  wrap(fs, name, name, firstArgument);
  wrap(fs, `${name}Sync`, name, firstArgument);
  wrap(fs.promises, name, name, firstArgument);
}
wrapHandles();
syncBuiltinESMExports();

globalThis.blackout = {
  arm() { armed = true; },
  // The save is over: this is the last moment to pull the plug.
  finish() {
    if (!armed) return;
    if (point === calls.length + 1) die("after the save");
    armed = false;
    saveTrace({ killedAt: null });
  }
};
