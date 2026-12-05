import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { persistSaveBackup, listSaveBackups, latestSaveBackup } from '../src/safety.js';
import { loadSaveFile, saveFilename } from '../src/save-file.js';

test('browser save history preserves all versions, lists newest first and reports failed storage', async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const rows = new Map();
  let fail = false;
  const indexedDB = { open() {
    const request = {};
    queueMicrotask(() => {
      request.result = { createObjectStore() {}, close() {}, transaction() {
        const tx = { objectStore() { return {
          put(row) { queueMicrotask(() => {
            if (fail) tx.onerror();
            else { rows.set(row.id, structuredClone(row)); tx.oncomplete(); }
          }); },
          getAll() { const result = {}; queueMicrotask(() => { result.result = structuredClone([...rows.values()]); tx.oncomplete(); }); return result; },
        }; } };
        return tx;
      } };
      request.onupgradeneeded?.();
      request.onsuccess();
    });
    return request;
  } };
  try {
    Object.defineProperty(globalThis, 'window', { configurable:true, value:{} });
    Object.defineProperty(globalThis, 'indexedDB', { configurable:true, value:indexedDB });
    assert.deepEqual(await listSaveBackups(), []);
    await assert.rejects(latestSaveBackup(), /saveBackupMissing/);
    const data = new Uint8Array(65536).fill(0x42);
    await persistSaveBackup({ id:'first', date:'2026-12-05T01:00:00Z', slot:0, title:'GAME', model:3, data });
    data.fill(0x29);
    await persistSaveBackup({ id:'second', date:'2026-12-05T02:00:00Z', slot:0, title:'GAME', model:3, data });
    const all = await listSaveBackups();
    assert.deepEqual(all.map(row => row.id), ['second','first']);
    assert.ok(all[1].data.every(x => x === 0x42));
    assert.ok(all[0].data.every(x => x === 0x29));
    assert.equal((await latestSaveBackup()).id, 'second');
    fail = true;
    await assert.rejects(persistSaveBackup({id:'failed'}), /backupStorage/);
    assert.equal((await listSaveBackups()).length, 2);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis,'window',originalWindow); else delete globalThis.window;
    if (originalDb) Object.defineProperty(globalThis,'indexedDB',originalDb); else delete globalThis.indexedDB;
  }
});

test('historical restore checks target and integrity, and only prepares a new confirmation', async () => {
  const source = await readFile(new URL('../src/main.js', import.meta.url),'utf8');
  const start = source.indexOf('function historyTarget(');
  const end = source.indexOf('\nfunction renderSaveHistory',start);
  const history = { rows:[], error:null };
  const state = { busy:false, profile:{model:3}, snapshot:{}, saveHistory:history };
  let prepared = 0;
  const hash = data => createHash('sha256').update(data).digest('hex');
  const backup = {model:3,slot:0,title:'GAME',data:new Uint8Array(65536).fill(0x42)};
  backup.hash = hash(backup.data);
  const context = vm.createContext({ state, File, loadSaveFile, saveFilename, sha256:async data=>hash(data),
    readOnlyReason:()=> state.snapshot ? null : new Error('baselineRequired'),
    parseDirectory:()=>[{slot:0,title:'GAME'}], render() {},
    openSaveOperation(slot) { prepared++; state.saveHistory=null; state.saveOperation={slot,confirmed:false}; },
  });
  vm.runInContext(source.slice(start,end),context);
  for (const invalid of [{...backup,slot:1},{...backup,title:'OTHER'},{...backup,model:4},{...backup,data:new Uint8Array(512)}]) {
    assert.equal(context.historyTarget(invalid),null);
    await context.restoreSaveBackup(invalid);
  }
  assert.equal(prepared,0);
  await context.restoreSaveBackup({...backup,hash:'wrong'});
  assert.equal(history.error.message,'changed');
  assert.equal(prepared,0);
  await context.restoreSaveBackup(backup);
  assert.equal(prepared,1);
  assert.equal(state.saveOperation.confirmed,false);
  assert.equal(state.saveOperation.slot,0);
  assert.deepEqual(new Uint8Array(await state.saveOperation.file.arrayBuffer()),backup.data);
  state.snapshot=null;
  assert.equal(context.historyTarget(backup),null);
});
