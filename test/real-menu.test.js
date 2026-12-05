import test from 'node:test';
import assert from 'node:assert/strict';
import { planRealMenu, allocateRealMenu, assertRealMenuWritable } from '../experiments/real-menu/layout.js';
import { loadFactoryRealMenu, copyFactoryRealMenu } from '../experiments/real-menu/assets.js';
import { profiles, saveBase } from '../src/cartridge.js';
import { directory } from './usb-device.js';

test('原厂 Real 菜单：所有长度余数下，运行时保存地址均避开代码和菜单复制范围', () => {
  for (let tail = 0; tail < 0x20000; tail += 4) {
    const layout = planRealMenu(0x80000 + tail);
    const runtime = Math.floor((0x08000000 + layout.resumeOffset + 0x28000) / 0x20000) * 0x20000 - 0x08000000;
    assert.equal(runtime, layout.stateOffset);
    assert.ok(layout.menuOffset + 0x7fc0 <= runtime);
    assert.equal(layout.imageLength, runtime + 0x60000);
    assert.equal(layout.hardwareReady, false);
  }
});

test('原厂 Real 菜单：替换和追加均计入完整快照，保护后面的游戏与普通存档', () => {
  const p = profiles[3];
  const menu = directory([{ address: 0x40000, length: 0xa0000 }, { address: 0xe0000, length: 0x20000 }], saveBase(p));
  const before = menu.slice();
  assert.throws(() => allocateRealMenu(menu, p, 0x80000, 0), /replacementSpace/);
  assert.deepEqual(menu, before);
  const plan = allocateRealMenu(menu, p, 0x80000);
  assert.equal(plan.imageLength, 0x100000);
  assert.equal(plan.allocation.address, 0x100000);
  assert.equal(plan.logicalStateEnd, plan.allocation.address + plan.allocation.length);
  const full = directory([{ address: 0x40000, length: 0x2000000 }, { address: 0x2040000, length: 0x1f00000 }], saveBase(p));
  assert.throws(() => allocateRealMenu(full, p, 0x80000), /space/);
});

test('原厂 Real 菜单：拒绝型号猜测、越界、伪造资源和未经验证的硬件写入', async () => {
  for (const model of [undefined, null, 1, 2, 4, '3']) {
    if (model === undefined) continue;
    assert.throws(() => planRealMenu(0x80000, model), /realMenuModel/);
  }
  for (const size of [191, NaN, Infinity, 192.5, 0x2000000]) assert.throws(() => planRealMenu(size), /realMenuSize/);
  assert.doesNotThrow(() => planRealMenu(0x1f80000));
  assert.throws(() => planRealMenu(0x1f80001), /realMenuSize/);
  assert.throws(() => assertRealMenuWritable(), /realMenuHardwareUnverified/);
  assert.throws(() => copyFactoryRealMenu({ model: 3 }), /realMenuFactoryUnverified/);
  await assert.rejects(loadFactoryRealMenu(new Uint8Array(2932224)), /realMenuFactoryHash/);
});
