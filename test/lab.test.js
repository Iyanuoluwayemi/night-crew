import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { CASES, attackCase } from '../src/lab.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const state = path.join(root, '.state');

async function fixture(body) {
  await mkdir(state, { recursive: true });
  const dir = await mkdtemp(path.join(state, 'fixture-'));
  const library = path.join(dir, 'jsonfile');
  await mkdir(library);
  await writeFile(path.join(library, 'package.json'), JSON.stringify({ type: 'commonjs', main: 'index.js' }));
  await writeFile(path.join(library, 'index.js'), body);
  return dir;
}

async function testFixture(name, body, expected) {
  const dir = await fixture(body);
  try {
    const result = await attackCase({ caseId: `jsonfile:${name}`, librariesDir: dir, mode: 'full', timeoutMs: 3000 });
    assert.equal(result.kills, result.survived + result.lost);
    assert.equal(result.lost > 0, expected === 'lost');
    const random = await attackCase({ caseId: `jsonfile:${name}`, librariesDir: dir, mode: 'random', kills: 3, seed: 11, timeoutMs: 3000 });
    assert.equal(random.kills, random.survived + random.lost);
    return random;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

test('plain overwrite and delete-then-rename lose data', async () => {
  await testFixture('writeFile', "const fs=require('fs'); exports.writeFileSync=(f,v)=>fs.writeFileSync(f,JSON.stringify(v)); exports.writeFile=(f,v)=>fs.promises.writeFile(f,JSON.stringify(v)); exports.readFileSync=f=>JSON.parse(fs.readFileSync(f));", 'lost');
  const body = "const fs=require('fs'); exports.writeFileSync=(f,v)=>{const t=f+'.tmp';if(fs.existsSync(f))fs.unlinkSync(f);fs.writeFileSync(t,JSON.stringify(v));fs.renameSync(t,f)}; exports.writeFile=(f,v)=>fs.promises.unlink(f).then(()=>fs.promises.writeFile(f+'.tmp',JSON.stringify(v))).then(()=>fs.promises.rename(f+'.tmp',f)); exports.readFileSync=f=>JSON.parse(fs.readFileSync(f));";
  await testFixture('writeFile', body, 'lost');
});

test('temp rename remains readable under full and random attacks', async () => {
  const body = "const fs=require('fs'); exports.writeFileSync=(f,v)=>{const t=f+'.tmp';fs.writeFileSync(t,JSON.stringify(v));fs.renameSync(t,f)}; exports.writeFile=(f,v)=>fs.promises.writeFile(f+'.tmp',JSON.stringify(v)).then(()=>fs.promises.rename(f+'.tmp',f)); exports.readFileSync=f=>JSON.parse(fs.readFileSync(f));";
  const random = await testFixture('writeFile', body, 'survived');
  const dir = await fixture(body);
  try {
    const repeat = await attackCase({ caseId: 'jsonfile:writeFile', librariesDir: dir, mode: 'random', kills: 3, seed: 11 });
    assert.deepEqual(random.failures.map(item => [item.step, item.torn]), repeat.failures.map(item => [item.step, item.torn]));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('file-handle atomic writes survive and in-place writes lose data', async () => {
  const atomic = "const fs=require('fs'); exports.writeFileSync=(f,v)=>fs.writeFileSync(f,JSON.stringify(v)); exports.writeFile=(f,v)=>fs.promises.open(f+'.tmp','w').then(async h=>{await h.writeFile(JSON.stringify(v));await h.sync();await h.close();await fs.promises.rename(f+'.tmp',f)}); exports.readFileSync=f=>JSON.parse(fs.readFileSync(f));";
  await testFixture('writeFile', atomic, 'survived');
  const plain = "const fs=require('fs'); exports.writeFileSync=(f,v)=>fs.writeFileSync(f,JSON.stringify(v)); exports.writeFile=(f,v)=>fs.promises.writeFile(f,JSON.stringify(v)); exports.readFileSync=f=>JSON.parse(fs.readFileSync(f));";
  const dir = await fixture(plain);
  try {
    const result = await attackCase({ caseId: 'jsonfile:writeFileSync', librariesDir: dir, mode: 'full' });
    assert.ok(result.lost > 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a no-op save is a setup failure', async () => {
  const dir = await fixture("exports.writeFileSync=()=>{}; exports.writeFile=()=>Promise.resolve(); exports.readFileSync=()=>({});");
  await assert.rejects(attackCase({ caseId: 'jsonfile:writeFileSync', librariesDir: dir, mode: 'random', kills: 1 }), /does not store the new data/i);
  await rm(dir, { recursive: true, force: true });
});

test('case list and seeded choices are stable', async () => {
  assert.equal(CASES.length, 12);
  const dir = await fixture("const fs=require('fs'); exports.writeFileSync=(f,v)=>fs.writeFileSync(f,JSON.stringify(v)); exports.writeFile=(f,v)=>fs.writeFile(f,JSON.stringify(v)); exports.readFileSync=f=>JSON.parse(fs.readFileSync(f));");
  try {
    const a = await attackCase({ caseId: 'jsonfile:writeFileSync', librariesDir: dir, mode: 'random', kills: 2, seed: 7 });
    const b = await attackCase({ caseId: 'jsonfile:writeFileSync', librariesDir: dir, mode: 'random', kills: 2, seed: 7 });
    assert.deepEqual(a.failures.map(x => [x.step, x.torn]), b.failures.map(x => [x.step, x.torn]));
    assert.equal(a.kills, a.survived + a.lost);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
