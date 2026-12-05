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

test('ROM patch choices stay in place and writing patches the browser-stored bytes before USB',async()=>{
  const source=await readFile(new URL('../src/main.js',import.meta.url),'utf8');
  const start=source.indexOf('function romWriteBlocked()'),end=source.indexOf('\nfunction renderDialog',start);
  const originalFile=new File([new Uint8Array(1024)],'game.gba');
  const state={busy:false,profile:{model:3},snapshot:new Uint8Array(0x20000),replaceSlot:0,plan:{file:originalFile},preview:{file:originalFile,title:'GAME',saveMetadata:{compatible:false,patchable:true,library:'EEPROM_V120'}}};
  const patched=new Uint8Array(1024).fill(0x42);let saved=0,downloadReads=0,writes=0,failPatch=false;
  const events=[],nodes=new Map(['#patch-sram','#keep-rom','#write'].map(id=>[id,{setAttribute(k,v){this[k]=v;}}]));
  const context=vm.createContext({state,File,Uint8Array,document:{querySelector:s=>nodes.get(s)},progress(){},render(){},log(){},clearCart(){state.preview=null;state.plan=null;},
    patchRomToSram(){events.push('patch');if(failPatch)throw Error('sramPatchFailed');return{bytes:patched,metadata:{compatible:true,patched:true}};},
    async savePatchedRom(bytes){assert.deepEqual(bytes,patched);saved++;return{id:'stored'};},
    async loadPatchedRom(id){assert.equal(id,'stored');downloadReads++;return{data:patched.slice()};},
    allocateRom(){return{slot:0,address:0x40000};},
    async applyPlan(device,plan){events.push('usb');writes++;assert.deepEqual(new Uint8Array(await plan.file.arrayBuffer()),patched);},
  });
  vm.runInContext(source.slice(start,end),context);
  assert.equal(context.romWriteBlocked(),true);
  context.selectRomSaveDecision('original');assert.equal(context.romWriteBlocked(),false);assert.equal(state.plan.file,originalFile);
  assert.equal(nodes.get('#keep-rom')['aria-pressed'],'true');
  context.selectRomSaveDecision('patch');
  assert.equal(nodes.get('#patch-sram')['aria-pressed'],'true');assert.equal(nodes.get('#keep-rom')['aria-pressed'],'false');
  assert.equal(saved,0,'choosing a patch must not run it');assert.equal(state.plan.file,originalFile);
  const wStart=source.indexOf('async function writeOperation()'),wEnd=source.indexOf('\nnavigator.usb?',wStart);
  vm.runInContext(source.slice(wStart,wEnd),context);
  await context.writeOperation();
  assert.equal(saved,1);assert.equal(downloadReads,1);
  assert.deepEqual(events,['patch','usb']);assert.equal(writes,1);assert.equal(state.resultPatchedRom.id,'stored');
  assert.equal(state.result,'success');assert.equal(state.busy,false);assert.equal(state.modal,false);
  state.plan={file:originalFile};state.preview={file:originalFile,title:'GAME',saveMetadata:{compatible:false,patchable:true},saveDecision:'patch'};
  failPatch=true;await context.writeOperation();
  assert.equal(writes,1,'patch failure must not open USB');assert.equal(state.modal,true);assert.equal(state.preview.file,originalFile);
  assert.equal(state.error.message,'sramPatchFailed');
  state.plan={kind:'truncate'};state.preview={saveMetadata:{compatible:false}};
  assert.equal(context.romWriteBlocked(),false,'save warnings do not block menu-only deletion');
});
