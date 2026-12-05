// 验证空菜单可被 Web 解析并添加第一个游戏，不与现有游戏快照绑定。
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { parseDirectory, getRomSpace, allocateRom, prepareGamePlan, profiles } from '../../src/cartridge.js';
const target = new Uint8Array(readFileSync(new URL('./build/target256.bin', import.meta.url)));
const menu = target.slice(0x20000), profile = profiles[3];
assert.equal(parseDirectory(menu).length, 0);
getRomSpace(menu, profile);
const view = new DataView(menu.buffer);
for (let slot = 0; slot < 32; slot++) {
 assert.equal(view.getUint16(0xe + slot * 0x198, true), 0);
 assert.equal(view.getUint32(0xe + slot * 0x198 + 0x18, true), 0x03ff0000 - slot * 0x10000);
}
assert(menu.subarray(0x16000).every(value => value === 255));
const bytes = new Uint8Array(192); bytes[0xb2] = 0x96;
const file = new File([bytes], 'first.gba');
const allocation = allocateRom(menu, file.size, undefined, profile);
assert.equal(allocation.slot, 0); assert.equal(allocation.address, 0x40000);
const result = await prepareGamePlan({ profile, menu, file, allocation, title: 'FIRST GAME' });
const rows = parseDirectory(result.candidate);
assert.equal(rows.length, 1); assert.equal(rows[0].slot, 0); assert.equal(rows[0].saveAddress, 0x03ff0000);
assert.deepEqual(menu, target.slice(0x20000));
console.log('Empty menu, 32 canonical save pointers, empty journal and first ROM append passed. Native empty-menu rendering remains untested.');
