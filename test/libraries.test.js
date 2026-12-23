import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { mkdtemp, rm, readFile, readdir, lstat, stat, symlink, chmod } from "node:fs/promises";
import { createRequire } from "node:module";

const root = path.resolve(process.env.LIBRARIES_DIR || "libraries");
const require = createRequire(import.meta.url);
const jsonfile = require(path.join(root, "jsonfile"));
const JSONdb = require(path.join(root, "simple-json-db"));
const dataStore = require(path.join(root, "data-store"));
const persist = require(path.join(root, "node-persist"));

async function inTemp(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "libraries-test-"));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

const mode = async file => (await stat(file)).mode & 0o777;

test("jsonfile writeFile promise round trip", () => inTemp(async dir => {
  const file = path.join(dir, "data.json");
  await jsonfile.writeFile(file, { value: 42 });
  assert.deepEqual(await jsonfile.readFile(file), { value: 42 });
}));
test("jsonfile writeFile callback form", () => inTemp(async dir => {
  const file = path.join(dir, "data.json");
  await new Promise((resolve, reject) => jsonfile.writeFile(file, { value: 7 }, err => err ? reject(err) : resolve()));
  assert.deepEqual(jsonfile.readFileSync(file), { value: 7 });
}));
test("jsonfile writeFileSync round trip", () => inTemp(async dir => {
  const file = path.join(dir, "data.json");
  jsonfile.writeFileSync(file, { value: 3 });
  assert.deepEqual(jsonfile.readFileSync(file), { value: 3 });
}));
test("jsonfile spaces and EOL options produce exact text", () => inTemp(async dir => {
  const file = path.join(dir, "data.json");
  await jsonfile.writeFile(file, { a: 1 }, { spaces: 2, EOL: "\r\n" });
  assert.equal(await readFile(file, "utf8"), '{\r\n  "a": 1\r\n}\r\n');
}));
test("jsonfile mode applies to a new file", () => inTemp(async dir => {
  const file = path.join(dir, "data.json");
  jsonfile.writeFileSync(file, {}, { mode: 0o600 });
  assert.equal(await mode(file), 0o600);
}));
test("jsonfile preserves an existing file mode for both writers", () => inTemp(async dir => {
  for (const [name, save] of [["async", (f) => jsonfile.writeFile(f, { n: 1 })], ["sync", (f) => jsonfile.writeFileSync(f, { n: 2 })]]) {
    const file = path.join(dir, `${name}.json`); fs.writeFileSync(file, "{}"); await chmod(file, 0o640);
    await save(file); assert.equal(await mode(file), 0o640);
  }
}));
test("jsonfile saves through symlinks for both writers", () => inTemp(async dir => {
  for (const [name, save] of [["async", f => jsonfile.writeFile(f, { n: 1 })], ["sync", f => jsonfile.writeFileSync(f, { n: 2 })]]) {
    const target = path.join(dir, `${name}-target`), link = path.join(dir, `${name}-link`);
    fs.writeFileSync(target, "{}"); await symlink(target, link); await save(link);
    assert.equal((await lstat(link)).isSymbolicLink(), true); assert.deepEqual(jsonfile.readFileSync(target), { n: name === "async" ? 1 : 2 });
  }
}));
test("jsonfile missing directory reports ENOENT in both forms", () => inTemp(async dir => {
  await assert.rejects(jsonfile.writeFile(path.join(dir, "missing", "x"), {}), { code: "ENOENT" });
  assert.throws(() => jsonfile.writeFileSync(path.join(dir, "missing", "x"), {}), { code: "ENOENT" });
}));
test("jsonfile circular writes fail and preserve old data", () => inTemp(async dir => {
  const file = path.join(dir, "data.json"); fs.writeFileSync(file, '{"old":true}'); const circular = {}; circular.self = circular;
  await assert.rejects(jsonfile.writeFile(file, circular)); assert.deepEqual(jsonfile.readFileSync(file), { old: true });
  assert.throws(() => jsonfile.writeFileSync(file, circular)); assert.deepEqual(jsonfile.readFileSync(file), { old: true });
}));
test("jsonfile supports custom fs with only the four file methods", () => inTemp(async dir => {
  const file = path.join(dir, "data.json");
  const custom = { writeFile: fs.writeFile.bind(fs), writeFileSync: fs.writeFileSync.bind(fs), readFile: fs.readFile.bind(fs), readFileSync: fs.readFileSync.bind(fs) };
  await jsonfile.writeFile(file, { ok: true }, { fs: custom }); assert.deepEqual(await jsonfile.readFile(file, { fs: custom }), { ok: true });
  jsonfile.writeFileSync(file, { sync: true }, { fs: custom }); assert.deepEqual(jsonfile.readFileSync(file, { fs: custom }), { sync: true });
}));
test("jsonfile parallel writes leave one valid value", () => inTemp(async dir => {
  const file = path.join(dir, "data.json"); await Promise.all(Array.from({ length: 25 }, (_, n) => jsonfile.writeFile(file, { n })));
  assert.equal(Number.isInteger(jsonfile.readFileSync(file).n), true);
}));
test("jsonfile saves leave only the data file", () => inTemp(async dir => {
  await jsonfile.writeFile(path.join(dir, "data.json"), { ok: true }); assert.deepEqual(await readdir(dir), ["data.json"]);
}));

test("simple-json-db set/get/has/delete round trip", () => inTemp(async dir => {
  const file = path.join(dir, "db.json"), db = new JSONdb(file); db.set("x", 1);
  const reopened = new JSONdb(file); assert.equal(reopened.get("x"), 1); assert.equal(reopened.has("x"), true); assert.equal(reopened.delete("x"), true); assert.equal(reopened.has("x"), false);
}));
test("simple-json-db asyncWrite reaches disk", () => inTemp(async dir => {
  const file = path.join(dir, "db.json"), db = new JSONdb(file, { asyncWrite: true }); db.set("x", 2);
  for (let i = 0; i < 100 && !fs.existsSync(file); i++) await new Promise(r => setTimeout(r, 5));
  assert.equal(new JSONdb(file).get("x"), 2);
}));
test("simple-json-db syncOnWrite false persists only after sync", () => inTemp(async dir => {
  const file = path.join(dir, "db.json"), db = new JSONdb(file, { syncOnWrite: false }); db.set("x", 4);
  assert.equal(fs.existsSync(file), false); db.sync(); assert.equal(new JSONdb(file).get("x"), 4);
}));
test("simple-json-db JSON replacement then sync", () => inTemp(async dir => {
  const file = path.join(dir, "db.json"), db = new JSONdb(file, { syncOnWrite: false });
  db.JSON({ replaced: true }); db.sync(); assert.deepEqual(new JSONdb(file).JSON(), { replaced: true });
}));
test("simple-json-db keeps existing file mode", () => inTemp(async dir => {
  const file = path.join(dir, "db.json"); fs.writeFileSync(file, "{}"); await chmod(file, 0o640);
  new JSONdb(file).set("x", 1); assert.equal(await mode(file), 0o640);
}));
test("simple-json-db saves through and retains symlink", () => inTemp(async dir => {
  const target = path.join(dir, "target"), link = path.join(dir, "link"); fs.writeFileSync(target, "{}"); await symlink(target, link);
  new JSONdb(link).set("x", 1); assert.equal((await lstat(link)).isSymbolicLink(), true); assert.equal(new JSONdb(target).get("x"), 1);
}));
test("simple-json-db leaves only its data file", () => inTemp(async dir => {
  new JSONdb(path.join(dir, "db.json")).set("x", 1); assert.deepEqual(await readdir(dir), ["db.json"]);
}));

test("data-store set/get/del/has round trip", () => inTemp(async dir => {
  const file = path.join(dir, "store.json"), store = dataStore("store", { path: file }); store.set("x", 1);
  assert.equal(store.get("x"), 1); assert.equal(store.has("x"), true); store.del("x"); assert.equal(store.has("x"), false);
}));
test("data-store new file has mode 0600", () => inTemp(async dir => {
  dataStore("store", { path: path.join(dir, "store.json") }).set("x", 1); assert.equal(await mode(path.join(dir, "store.json")), 0o600);
}));
test("data-store supports nested keys", () => inTemp(async dir => {
  const store = dataStore("store", { path: path.join(dir, "store.json") }); store.set("a.b", 8); assert.equal(store.get("a.b"), 8);
}));
test("data-store creates a missing parent directory", () => inTemp(async dir => {
  const file = path.join(dir, "nested", "store.json"); dataStore("store", { path: file }).set("x", 1); assert.equal(fs.existsSync(file), true);
}));
test("data-store saves through and retains symlink", () => inTemp(async dir => {
  const target = path.join(dir, "target"), link = path.join(dir, "link"); fs.writeFileSync(target, "{}"); await symlink(target, link);
  dataStore("store", { path: link }).set("x", 1); assert.equal((await lstat(link)).isSymbolicLink(), true); assert.equal(JSON.parse(await readFile(target)).x, 1);
}));
test("data-store leaves only its data file", () => inTemp(async dir => {
  dataStore("store", { path: path.join(dir, "store.json") }).set("x", 1); assert.deepEqual(await readdir(dir), ["store.json"]);
}));

async function makePersist(dir, options = {}) {
  const storage = persist.create({ dir, expiredInterval: 0, writeQueue: false, ...options }); await storage.init(); return storage;
}
test("node-persist set/get/remove/keys/values/length/clear", () => inTemp(async dir => {
  const store = await makePersist(dir); await store.setItem("a", 1); await store.setItem("b", 2);
  assert.equal(await store.getItem("a"), 1); assert.deepEqual((await store.keys()).sort(), ["a", "b"]); assert.deepEqual((await store.values()).sort(), [1, 2]); assert.equal(await store.length(), 2);
  await store.removeItem("a"); assert.equal(await store.getItem("a"), undefined); await store.clear(); assert.equal(await store.length(), 0);
  store.stopWriteQueueInterval(); store.stopExpiredKeysInterval();
}));
test("node-persist updateItem changes a value", () => inTemp(async dir => {
  const store = await makePersist(dir); await store.setItem("a", 1); await store.updateItem("a", 9); assert.equal(await store.getItem("a"), 9); store.stopWriteQueueInterval();
}));
test("node-persist parallel setItem leaves a valid value", () => inTemp(async dir => {
  const store = await makePersist(dir); await Promise.all(Array.from({ length: 25 }, (_, n) => store.setItem("a", n)));
  assert.equal(Number.isInteger(await store.getItem("a")), true); store.stopWriteQueueInterval();
}));
test("node-persist second create instance reads persisted values", () => inTemp(async dir => {
  const first = await makePersist(dir); await first.setItem("a", { x: 1 }); const second = await makePersist(dir);
  assert.deepEqual(await second.getItem("a"), { x: 1 }); first.stopWriteQueueInterval(); second.stopWriteQueueInterval();
}));
test("node-persist expires a TTL item", () => inTemp(async dir => {
  const store = await makePersist(dir); await store.setItem("a", 1, { ttl: 1 }); await new Promise(r => setTimeout(r, 10)); assert.equal(await store.getItem("a"), undefined); store.stopWriteQueueInterval();
}));
test("node-persist directory contains exactly one file per key", () => inTemp(async dir => {
  const store = await makePersist(dir); await Promise.all([store.setItem("a", 1), store.setItem("b", 2)]);
  assert.equal((await readdir(dir)).length, 2); store.stopWriteQueueInterval();
}));
