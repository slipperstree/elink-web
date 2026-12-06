import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { previewRomPreparation, prepareRomForWrite } from '../src/rom-preparation.js';
import { profiles, saveBase } from '../src/cartridge.js';
import { directory } from './usb-device.js';
import { loadFactoryRealMenu } from '../experiments/real-menu/assets.js';
import { inspectRomSave } from '../src/rom-save.js';
import { PATCH_BY_SAVE_TYPE } from '../src/vendor/gba-save-patcher/js/patchers/sram-data.js';
import { hexToBytes } from '../src/vendor/gba-save-patcher/js/core/binary.js';

const boot = await readFile(new URL('./fixtures/boot-prefix.bin', import.meta.url));
function source(library = 'SRAM_V113') {
  const bytes = new Uint8Array(0x80000).fill(255); bytes.set(boot);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0xea00002e, true); view.setUint32(0xc0, 0xeafffffe, true);
  view.setUint32(0x100, 0x03007ffc, true);
  bytes.fill(0, 0xa0, 0xac); bytes.set(new TextEncoder().encode('RTS INT TEST'), 0xa0);
  bytes[0xbe] = bytes[0xbf] = 0;
  bytes.set(new TextEncoder().encode(library + '\0'), 0x200);
  const info = PATCH_BY_SAVE_TYPE[library];
  if (info?.type === 'simple') info.steps.forEach((step, i) => {
    const id = step.identifier, at = 0x1000 + i * 0x1000;
    if (id.marker) bytes.set(hexToBytes(id.marker), at);
    else for (const [offset, value] of id.checks) bytes[at + offset] = value;
  });
  return bytes;
}
const profile = profiles[3];
const menu = directory([{ address: 0x40000, length: 0x100000 }, { address: 0x140000, length: 0x20000 }], saveBase(profile));
const config = { menu, profile, replaceSlot: 0, filename: 'game.gba' };

test('默认普通 ROM 原长分配，RTS 预览计入完整快照且不修改源 ROM/目录', () => {
  const bytes = source(), original = bytes.slice(), originalMenu = menu.slice();
  assert.equal(previewRomPreparation(bytes, config).length, 0x80000);
  const enabled = previewRomPreparation(bytes, { ...config, rtsEnabled: true });
  assert.equal(enabled.length, 0x100000);
  assert.equal(enabled.allocation.address + enabled.rtsLayout.stateOffset, 0xe0000);
  assert.deepEqual(bytes, original); assert.deepEqual(menu, originalMenu);
  const small = directory([{ address: 0x40000, length: 0x80000 }], saveBase(profile));
  assert.throws(() => previewRomPreparation(bytes, { ...config, menu: small, rtsEnabled: true }), /replacementSpace/);
  assert.equal(previewRomPreparation(bytes, { ...config, menu: small }).length, 0x80000);
});

test('RTS 拒绝未测型号、猜测型号、高地址与不支持入口，普通烧录仍可规划', () => {
  const bytes = source();
  for (const p of [profiles[1], profiles[4], { ...profile, inferred: true }, undefined])
    assert.throws(() => previewRomPreparation(bytes, { ...config, profile: p, rtsEnabled: true }), /realMenuModel/);
  const high = directory([{ address: 0x3000000, length: 0x100000 }], saveBase(profile));
  assert.throws(() => previewRomPreparation(bytes, { ...config, menu: high, rtsEnabled: true }), /realMenuAddressScope/);
  assert.equal(previewRomPreparation(bytes, { ...config, menu: high }).length, 0x80000);
  const otherEntry = bytes.slice(); new DataView(otherEntry.buffer).setUint32(0, 0xea0000ee, true);
  assert.throws(() => previewRomPreparation(otherEntry, { ...config, rtsEnabled: true }), /realMenuEntry/);
});

test('普通 SRAM ROM 不依赖原厂文件或补丁缓存', async () => {
  const bytes = source();
  const result = await prepareRomForWrite(bytes, config, { save() { throw Error('unneeded cache'); } });
  assert.deepEqual(result.bytes, bytes); assert.equal(result.record, null); assert.equal(result.verifyRequired, false);
});

let factory;
try { factory = await loadFactoryRealMenu(new Uint8Array(await readFile(new URL('../experiments/real-menu/private/ELINK.EXE', import.meta.url)))); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const local = (name, run) => test(name, { skip: !factory && 'Requires user-provided factory file' }, run);
function memoryStore(corrupt = false) {
  let data; const events = [];
  return { events, async save(bytes, name, kind) { events.push(['save', name, kind]); data = bytes.slice(); return { id: 'rts', name, sourceType: kind }; },
    async load() { events.push(['load']); const bytes = data.slice(); if (corrupt) bytes[0x200] ^= 1; return { data: bytes }; } };
}

local('SRAM 先转换，再生成 RTS；重新读取缓存后的同一字节用于写入，源文件保持不变', async () => {
  const bytes = source('EEPROM_V120'), before = bytes.slice(), storage = memoryStore();
  const result = await prepareRomForWrite(bytes, { ...config, saveDecision: 'patch', rtsEnabled: true, factory }, storage);
  assert.equal(result.bytes.length, 0x100000); assert.equal(result.verifyRequired, true);
  assert.equal(inspectRomSave(result.bytes).compatible, true);
  assert.equal(new DataView(result.bytes.buffer).getUint32(0x100, true), 0x03007ff4);
  assert.equal(result.rtsReport.version, 5);
  assert.equal(result.rtsReport.runtimeCapabilities.cheats, 'disabled-no-data');
  assert.equal(result.rtsReport.runtimeCapabilities.guide, 'disabled-no-data');
  assert.deepEqual(result.rtsReport.runtimeDisplayRestore.registers, ['BLDALPHA']);
  assert.equal(result.name, 'game-sram-rts.gba');
  assert.deepEqual(storage.events.map(row => row[0]), ['save', 'load']);
  assert.deepEqual(bytes, before);
});

local('缓存损坏、资源缺失或 SRAM 决策缺失均停止准备；不产生可写结果', async () => {
  await assert.rejects(prepareRomForWrite(source(), { ...config, rtsEnabled: true, factory }, memoryStore(true)), /patchStorage/);
  await assert.rejects(prepareRomForWrite(source(), { ...config, rtsEnabled: true }), /realMenuFactoryRequired/);
  await assert.rejects(prepareRomForWrite(source('EEPROM_V120'), { ...config, rtsEnabled: true, factory }), /romSaveDecision/);
});

local('异步缓存期间调用者改变 ROM/目录，不会改变已经确定的生成内容和分配', async () => {
  const bytes = source(), mutableMenu = menu.slice(), storage = memoryStore();
  const save = storage.save;
  storage.save = async (...args) => { bytes.fill(0); mutableMenu.fill(255); return save(...args); };
  const result = await prepareRomForWrite(bytes, { ...config, menu: mutableMenu, rtsEnabled: true, factory }, storage);
  assert.equal(result.allocation.address, 0x40000); assert.equal(result.bytes[0xb2], 0x96);
});
