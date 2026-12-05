import test from 'node:test';
import assert from 'node:assert/strict';
import { createTruncatePlan, prepareGamePlan, applyPlan, importGameSave, profiles, saveBase, parseDirectory } from '../src/cartridge.js';
import { directory } from './usb-device.js';

const profile = profiles[3], rowSize = 0x198, rowStart = 0x0e;
function menuWithActive(slot = 9) {
  const menu = directory(Array.from({ length: 10 }, (_, i) => ({ address: 0x40000 + i * 0x20000, length: 0x20000 })), saveBase(profile));
  menu.set([5, slot, 2, slot, 255], 0x16000);
  return menu;
}

test('删除活动存档槽及包含它的后缀在生成计划前拒绝，原目录不变', () => {
  const menu = menuWithActive(), before = menu.slice();
  for (const slot of [0, 8, 9]) assert.throws(() => createTruncatePlan(menu, slot, profile), /activeSaveDeletion/);
  assert.deepEqual(menu, before);
});

test('删除非活动后缀只清状态，保留存档地址、ROM 地址、名称和活动日志', () => {
  const menu = menuWithActive(2), before = menu.slice();
  const plan = createTruncatePlan(menu, 9, profile);
  assert.equal(parseDirectory(plan.candidate).length, 9);
  for (let slot = 0; slot < 32; slot++) {
    const start = rowStart + slot * rowSize;
    assert.deepEqual(plan.candidate.subarray(start + 2, start + rowSize), menu.subarray(start + 2, start + rowSize));
  }
  assert.equal(new DataView(plan.candidate.buffer).getUint32(rowStart + 9 * rowSize + 0x18, true), saveBase(profile) - 9 * 0x10000);
  assert.deepEqual(plan.candidate.subarray(0x16000), menu.subarray(0x16000));
  assert.deepEqual(menu, before);
});

test('事故形状：日志指向已清零的槽 9 时，所有业务写入均在 USB 前拒绝', async () => {
  const menu = menuWithActive();
  menu.fill(0, rowStart + 9 * rowSize, rowStart + 32 * rowSize);
  const before = menu.slice(); let opened = false;
  const device = { open() { opened = true; throw new Error('不应访问 USB'); } };
  const plan = { kind: 'truncate', profile, menu, slot: 8 };
  await assert.rejects(prepareGamePlan(plan), /saveCacheState/);
  await assert.rejects(applyPlan(device, plan, () => {}), /saveCacheState/);
  await assert.rejects(importGameSave(device, { profile, menu, slot: 0, file: { size: 65536 } }), /saveCacheState/);
  assert.equal(opened, false);
  assert.deepEqual(menu, before);
});

test('活动槽即使已隐藏，只要地址异常也不能借删除操作继续写入', () => {
  const menu = menuWithActive();
  const view = new DataView(menu.buffer);
  view.setUint16(rowStart + 9 * rowSize, 0, true);
  view.setUint32(rowStart + 9 * rowSize + 0x18, 0x20000, true);
  assert.throws(() => createTruncatePlan(menu, 8, profile), /saveCacheState/);
});
