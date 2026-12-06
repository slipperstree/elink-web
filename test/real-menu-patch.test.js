import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadFactoryRealMenu, copyFactoryRealMenu } from '../experiments/real-menu/assets.js';
import { patchRealMenu } from '../experiments/real-menu/patch.js';
import { capabilityWords, capabilityBytes } from '../experiments/real-menu/menu-capabilities.js';

// 可移植测试不携带原厂文件；本地开发时准备文件后才运行真实资源集成测试。
const path = new URL('../experiments/real-menu/private/ELINK.EXE', import.meta.url);
let original;
try { original = new Uint8Array(await readFile(path)); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const local = (name, run) => test(name, { skip: !original && '本地未准备原厂资源' }, run);
const read32 = (bytes, offset) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
function source(size = 0x80000, title = 'RTS TEST') {
  const data = new Uint8Array(size).fill(255), view = new DataView(data.buffer);
  view.setUint32(0, 0xea00002e, true);
  view.setUint32(0xc0, 0xeafffffe, true);
  view.setUint32(0x100, 0x03007ffc, true);
  data.fill(0, 0xa0, 0xc0); data.set(new TextEncoder().encode(title), 0xa0);
  return data;
}

local('真实原厂资源：入口、回调、菜单和快照布局一致，输入和资源模板均不被修改', async () => {
  const handle = await loadFactoryRealMenu(original);
  const assets = copyFactoryRealMenu(handle), input = source(), before = input.slice();
  const result = patchRealMenu(input, handle), { bytes, layout } = result;
  assert.deepEqual(input, before);
  assert.equal(8 + ((read32(bytes, 0) & 0xffffff) << 2), layout.irqOffset);
  assert.equal(read32(bytes, layout.irqOffset + 4), 0xea00002e);
  assert.equal(read32(bytes, 0x100), 0x03007ff4);
  // 运行时保护只替换原厂判断区的五条指令，其余资源逐字节保持原样。
  const actualMenu = bytes.subarray(layout.menuOffset, layout.menuOffset + assets.menu.length);
  const restoredMenu = actualMenu.slice();
  for (const [at, original, patched] of capabilityWords) {
    assert.equal(read32(actualMenu, at), patched);
    new DataView(restoredMenu.buffer).setUint32(at, original, true);
  }
  for (const at of capabilityBytes) { assert.equal(actualMenu[at], 0); restoredMenu[at] = 1; }
  assert.deepEqual(restoredMenu.subarray(0, 0xcc0), assets.menu.subarray(0, 0xcc0));
  assert.deepEqual(restoredMenu.subarray(0xcd4), assets.menu.subarray(0xcd4));
  assert.deepEqual(result.report.runtimeDisplayRestore.registers, ['BLDALPHA']);
  assert.deepEqual(result.report.runtimeDisplayRestore.excludedWriteOnly, ['BLDY']);
  assert.deepEqual(result.report.runtimeBootGuard.protectedPrefixes, ['Lit', 'Mit']);
  assert.equal(result.report.runtimeBootGuard.addedRamBytes, 0);
  assert.equal(read32(actualMenu, 0xccc), 0x95d230a2);
  assert.ok(bytes.subarray(layout.stateOffset).every(n => n === 255));
  assert.equal(result.report.callbacks, 1);
  assert.equal(result.report.hardwareReady, false);
  const again = patchRealMenu(input, handle);
  assert.deepEqual(bytes, again.bytes);
  assets.irq.fill(0); assets.menu.fill(0);
  assert.deepEqual(bytes, patchRealMenu(input, handle).bytes);
});

local('真实原厂资源：拒绝重复补丁、未知入口、缺失 IRQ 及特殊游戏不完整修正', async () => {
  const factory = await loadFactoryRealMenu(original), input = source();
  assert.throws(() => patchRealMenu(patchRealMenu(input, factory).bytes, factory), /realMenuEntry/);
  const noIrq = source(); noIrq.fill(255, 0x100, 0x104);
  assert.throws(() => patchRealMenu(noIrq, factory), /realMenuIrqUnsupported/);
  assert.throws(() => patchRealMenu(source(0x80000, 'Mithras'), factory), /realMenuProtectedTitle/);
  assert.throws(() => patchRealMenu(source(0x80000, 'Little Game'), factory), /realMenuProtectedTitle/);
  assert.throws(() => patchRealMenu(source(0x80000, 'MR ADVANCE'), factory), /realMenuCompatibility/);
  const bad = source(); bad[0] = 0;
  assert.throws(() => patchRealMenu(bad, factory), /realMenuEntry/);
  assert.deepEqual(input, source());
});

local('真实原厂资源：中断指令修正及全部匹配的游戏修正按原厂表应用', async () => {
  const factory = await loadFactoryRealMenu(original), assets = copyFactoryRealMenu(factory);
  const input = source(0x80000, 'MR ADVANCE');
  let offset = 0x1000;
  const expected = [];
  for (const fix of assets.compatibility.filter(x => x.kind === 1 && x.title === 'MR ADVANCE')) {
    input.set(fix.pattern, offset); expected.push({ offset, replacement: fix.replacement }); offset += 0x100;
  }
  input.set(assets.generic[0].pattern, 0x300);
  input.set(assets.generic[1].pattern, 0x2000);
  const before = input.slice(), result = patchRealMenu(input, factory);
  assert.deepEqual(input, before);
  assert.equal(result.report.genericFixes, 2);
  for (const { offset, replacement } of expected) assert.deepEqual(result.bytes.subarray(offset, offset + replacement.length), replacement);
  for (const [i, at] of [[0, 0x300], [1, 0x2000]]) {
    const replacement = assets.generic[i].replacement;
    assert.deepEqual(result.bytes.subarray(at, at + replacement.length), replacement);
  }
});

local('真实原厂资源：篡改 EXE 或伪造资源句柄不能生成 ROM', async () => {
  const bad = original.slice(); bad[2254260] ^= 1;
  await assert.rejects(loadFactoryRealMenu(bad), /realMenuFactoryHash/);
  const handle = await loadFactoryRealMenu(original);
  assert.throws(() => patchRealMenu(source(), { ...handle }), /realMenuFactoryUnverified/);
});
