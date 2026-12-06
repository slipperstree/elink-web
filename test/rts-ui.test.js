import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { profiles, saveBase } from '../src/cartridge.js';
import { directory } from './usb-device.js';
import { planRealMenu } from '../experiments/real-menu/layout.js';
import { previewRomPreparation } from '../src/rom-preparation.js';

const source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
function harness(length = 0x100000) {
  const bytes = new Uint8Array(0x80000); new DataView(bytes.buffer).setUint32(0, 0xea00002e, true);
  const file = new File([bytes], 'game.gba'), menu = directory([{ address: 0x40000, length }], saveBase(profiles[3]));
  const state = { busy: false, modal: true, profile: profiles[3], snapshot: menu, replaceSlot: 0,
    verifyAfterWrite: false, rtsFactory: { verified: true },
    plan: { file }, preview: { file, sourceFile: file, sourceBytes: bytes, title: 'GAME', rtsEnabled: false, saveMetadata: { compatible: true } } };
  const events = [], dialog = { scrollTop: 35 };
  let fail = false;
  const patched = new Uint8Array(0x100000).fill(0x42);
  const context = vm.createContext({ state, File, Uint8Array, menuLength: 0x20000,
    previewRomPreparation, planRealMenu, document: { querySelector: () => dialog }, renderDialog() {},
    render() {}, progress() {}, log() {}, async restoreRtsFactory() { return null; },
    async prepareRomForWrite(input, options) {
      events.push('prepare'); assert.deepEqual(input, bytes); assert.equal(options.rtsEnabled, true);
      if (fail) throw Error('patchStorage');
      return { bytes: patched, name: 'game-rts.gba', record: { id: 'rts-record', sourceType: 'RTS' },
        saveMetadata: { compatible: true }, allocation: { slot: 0, address: 0x40000, length: 0x100000 } };
    },
    async applyPlan(device, plan, progress, options) {
      events.push('usb'); assert.equal(options.verifyAfterWrite, true);
      assert.equal(plan.allocation.length, 0x100000);
      assert.deepEqual(new Uint8Array(await plan.file.arrayBuffer()), patched);
    },
    clearCart() { state.preview = null; state.plan = null; },
  });
  vm.runInContext(source.slice(source.indexOf('function romWriteBlocked()'), source.indexOf('\nfunction renderDialog')), context);
  vm.runInContext(source.slice(source.indexOf('async function writeOperation()'), source.indexOf('\nnavigator.usb?')), context);
  return { state, context, events, dialog, file, setFail(value) { fail = value; } };
}

test('RTS 选择只更新预览，可关闭恢复原空间；选择阶段不生成、不缓存、不打开 USB', async () => {
  const { state, context, events, file, dialog } = harness();
  await context.enableSelectedRts(true);
  assert.equal(state.plan.allocation.length, 0x100000); assert.equal(state.plan.file, file);
  assert.equal(state.verifyAfterWrite, true); assert.equal(dialog.scrollTop, 35);
  assert.deepEqual(events, []);
  await context.enableSelectedRts(false);
  assert.equal(state.plan.allocation.length, 0x80000); assert.deepEqual(events, []);
});

test('RTS 空间不足或资源未准备时阻止写入，关闭 RTS 后恢复普通预览', async () => {
  const h = harness(0x80000);
  await h.context.enableSelectedRts(true);
  assert.equal(h.state.preview.error.message, 'replacementSpace'); assert.equal(h.context.romWriteBlocked(), true);
  await h.context.enableSelectedRts(false); assert.equal(h.context.romWriteBlocked(), false);
  const missing = harness(); missing.state.rtsFactory = null;
  await missing.context.enableSelectedRts(true);
  assert.equal(missing.context.romWriteBlocked(), true); assert.deepEqual(missing.events, []);
});

test('实际写入处理先准备并保存 RTS ROM，写入完整镜像且强制回读，失败时不进入 USB', async () => {
  const h = harness(); await h.context.enableSelectedRts(true);
  h.state.verifyAfterWrite = false;
  await h.context.writeOperation();
  assert.deepEqual(h.events, ['prepare', 'usb']); assert.equal(h.state.result, 'verified');
  assert.equal(h.state.resultPatchedRom.sourceType, 'RTS');
  const failed = harness(); await failed.context.enableSelectedRts(true); failed.setFail(true);
  await failed.context.writeOperation();
  assert.deepEqual(failed.events, ['prepare']); assert.equal(failed.state.error.message, 'patchStorage');
  assert.equal(failed.state.modal, true); assert.equal(failed.state.preview.file, failed.file);
});
