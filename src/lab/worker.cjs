"use strict";
// One short-lived process: seeds, saves or reads data through a library's own API.
const { join, resolve } = require("node:path");

const [phase, library, operation, librariesDir, size] = process.argv.slice(2);
const file = resolve("data.json");
const pad = (letter) => letter.repeat(Number(size));
const OLD = { value: "old", pad: pad("o") };
const NEW = { value: "new", pad: pad("n") };
const KEEP = { value: "keep", pad: pad("k") };
const load = () => require(join(librariesDir, library));

const jsonfile = {
  seed: () => load().writeFileSync(file, { changed: OLD, untouched: KEEP }),
  save: () => load()[operation](file, { changed: NEW, untouched: KEEP }),
  read: () => load().readFileSync(file)
};

function openSimple() {
  const Database = load();
  return new Database(file, { asyncWrite: operation === "setAsync" });
}
const simpleJsonDb = {
  seed: () => {
    const database = openSimple();
    database.JSON({ changed: OLD, untouched: KEEP });
    database.sync();
  },
  save: () => {
    const database = openSimple();
    if (operation === "delete") return database.delete("changed");
    if (operation !== "sync") return database.set("changed", NEW);
    database.JSON({ changed: NEW, untouched: KEEP });
    return database.sync();
  },
  read: () => openSimple().JSON()
};

function openStore() {
  const Store = load();
  return new Store({ path: file });
}
const dataStore = {
  seed: () => openStore().set({ changed: OLD, untouched: KEEP }),
  save: () => {
    const store = openStore();
    if (operation === "del") return store.del("changed");
    if (operation === "set") return store.set("changed", NEW);
    store.data.changed = NEW;
    return store.writeFile();
  },
  read: () => ({ ...openStore().data })
};

async function openPersist() {
  const storage = load();
  await storage.init({ dir: resolve("storage") });
  return storage;
}
const nodePersist = {
  seed: async () => {
    const storage = await openPersist();
    await storage.setItem("changed", OLD);
    await storage.setItem("untouched", KEEP);
  },
  save: async (arm) => {
    const storage = await openPersist();
    arm();
    if (operation === "removeItem") return storage.removeItem("changed");
    return storage[operation]("changed", NEW);
  },
  read: async () => {
    const storage = await openPersist();
    // values() parses every file in the folder, as real programs do.
    await storage.values();
    return { changed: await storage.getItem("changed"), untouched: await storage.getItem("untouched") };
  }
};

const LIBRARIES = {
  "jsonfile": jsonfile,
  "simple-json-db": simpleJsonDb,
  "data-store": dataStore,
  "node-persist": nodePersist
};

async function main() {
  const steps = LIBRARIES[library];
  if (phase === "seed") {
    await steps.seed();
  } else if (phase === "save") {
    const arm = () => globalThis.blackout.arm();
    if (library !== "node-persist") arm();
    await steps.save(arm);
    process.once("beforeExit", () => globalThis.blackout.finish());
  } else {
    process.stdout.write(JSON.stringify(await steps.read()));
  }
}

main().catch((error) => {
  process.stderr.write(String(error.message));
  process.exitCode = 1;
});
