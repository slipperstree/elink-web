import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("save import requires a file and overwrite confirmation but never a manual export", async () => {
  const source = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
  const start = source.indexOf("function closeOperation()");
  const end = source.indexOf("\nfunction operationDetails", start);
  const state = { busy: false, modal: false, snapshot: {}, profile: { model: 3 }, device: {}, revision: 0, saveHistory: null };
  const nodes = new Map();
  const element = () => ({ disabled: false, textContent: "", handlers: {}, addEventListener(name, handler) { this.handlers[name] = handler; }, showModal() {}, focus() {} });
  const dialog = element();
  Object.defineProperty(dialog, 'innerHTML', { set(html) {
    nodes.clear();
    nodes.set('#operation-dialog', dialog);
    for (const [,id] of html.matchAll(/id="([^"]+)"/g)) nodes.set('#' + id, element());
  } });
  nodes.set('#operation-dialog', dialog);
  let reads = 0;
  const backup = { data: new Uint8Array(65536), hash: 'backup-hash' };
  const context = vm.createContext({ state, modalOpener: '', document: { querySelector: selector => nodes.get(selector) },
    parseDirectory: () => [{slot:0,title:'GAME 1'},{slot:1,title:'GAME 2'}], readOnlyReason: () => null,
    escape: String, t: key => key, label: key => key, errorText: error => error.message,
    Blob, saveFile() {}, saveFilename: () => 'game.sav', log() {},
    async readGameSave() { reads++; return backup; },
    async loadSaveFile(file) { return { name: file.name, sourceLength: 65536 }; },
  });
  vm.runInContext(source.slice(start, end), context);
  context.render = () => { if (state.modal) context.renderSaveDialog(); };
  context.progress = () => context.render();
  const chooseAndConfirm = async () => {
    await nodes.get('#save-file').handlers.change({ target: { files: [{ name: 'game.sav' }] } });
    nodes.get('#save-confirm').handlers.change({ target: { checked: true } });
  };
  context.openSaveOperation(0);
  await chooseAndConfirm();
  assert.equal(nodes.get('#import-save').disabled, false);
  assert.equal(nodes.get('#save-import-hint').textContent, '');
  assert.equal(reads, 0);
  await nodes.get('#export-save').handlers.click();
  assert.equal(nodes.get('#import-save').disabled, false);
  context.closeOperation();
  context.openSaveOperation(0);
  assert.equal(state.saveOperation.original, null);
  await chooseAndConfirm();
  assert.equal(nodes.get('#import-save').disabled, false);
  assert.equal(nodes.get('#save-import-hint').textContent, '');
  assert.equal(reads, 1);
  context.closeOperation();
  context.openSaveOperation(1);
  assert.equal(state.saveOperation.original, null);
  assert.equal(nodes.get('#save-import-hint').textContent, 'saveNeedsFile');
  await chooseAndConfirm();
  assert.equal(nodes.get('#import-save').disabled, false);
  const clearStart = source.indexOf('function clearCart()');
  const clearEnd = source.indexOf('\nfunction readOnlyReason', clearStart);
  vm.runInContext(source.slice(clearStart, clearEnd), context);
  context.clearCart();
  assert.equal(state.saveHistory, null);
  context.openSaveOperation(0);
  assert.equal(state.saveOperation.original, null);
  assert.equal(nodes.get('#import-save').disabled, true);
});

test("refresh carries the existing profile across clearCart in the actual UI handler", async () => {
  const source = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
  const start = source.indexOf("async function connect(");
  const end = source.indexOf("\nfunction openOperation", start);
  assert.ok(start >= 0 && end > start);
  const device = {};
  const profile = { model: 3, inferred: false };
  const state = { device, profile, busy: false };
  let args;
  const connect = vm.runInNewContext("(" + source.slice(start, end) + ")", {
    state, supported: true, render() {}, progress() {}, log() {}, sha256: async()=>"hash",
    clearCart() { state.profile=null; state.device=null; state.snapshot=null; },
    selectDevice() { throw new Error("refresh must reuse the selected device"); },
    async readCartridge(...input) {
      args=input;
      return { menu:new Uint8Array(0x20000),boot:new Uint8Array(0x20000), profile,recognized:true };
    },
  });
  await connect(false,true);
  assert.equal(args[0],device);
  assert.equal(args[1],false);
  assert.equal(args[3],profile);
  assert.equal(state.profile,profile);
  assert.equal(state.error,null);
  assert.equal(state.busy,false);
});
