import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { previewRomPreparation, prepareRomForWrite } from '../src/rom-preparation.js';
import { profiles, saveBase, romEnd, getRomSpace, prepareGamePlan } from '../src/cartridge.js';
import { directory } from './usb-device.js';
import { loadFactoryRealMenu } from '../experiments/real-menu/assets.js';
import { inspectRomSave } from '../src/rom-save.js';
import { PATCH_BY_SAVE_TYPE } from '../src/vendor/gba-save-patcher/js/patchers/sram-data.js';
import { hexToBytes } from '../src/vendor/gba-save-patcher/js/core/binary.js';

const boot = await readFile(new URL('./fixtures/boot-prefix.bin', import.meta.url));
function source(library = 'SRAM_V113', length = 0x80000) {
  const bytes = new Uint8Array(length).fill(255); bytes.set(boot);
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

test('RTS 支持跨过物理 32 MiB 边界及 40/48/50 MiB 的替换和追加', () => {
  const bytes = source();
  for (const address of [0x1f80000, 0x2800000, 0x3000000, 0x3200000]) {
    const old = directory([{ address, length: 0x100000 }], saveBase(profile));
    const replacement = previewRomPreparation(bytes, { ...config, menu: old, rtsEnabled: true });
    assert.equal(replacement.allocation.address, address);
    assert.equal(replacement.length, 0x100000);
    const before = directory([{ address: address - 0x20000, length: 0x20000 }], saveBase(profile));
    const appended = previewRomPreparation(bytes, { ...config, menu: before, replaceSlot: undefined, rtsEnabled: true });
    assert.equal(appended.allocation.address, address);
    assert.equal(appended.allocation.slot, 1);
    assert.equal(appended.allocation.address + appended.rtsLayout.stateOffset + 0x60000, address + 0x100000);
  }
  // 允许高物理地址不等于允许单个映射镜像超过 GBA 的 32 MiB 窗口。
  assert.throws(() => previewRomPreparation(source('SRAM_V113', 0x2000000), { ...config, rtsEnabled: true }), /realMenuSize/);
});

test('RTS 整体分配须避开动态尾部存档区；普通 ROM 能放下不代表带快照也能放下', () => {
  const entries = Array.from({ length: 7 }, (_, i) => ({ address: 0x40000 + i * 0x20000, length: 0x20000 }));
  entries.push({ address: 0x3e40000, length: 0x20000 });
  const before = directory(entries, saveBase(profile));
  const options = { ...config, menu: before, replaceSlot: undefined, rtsEnabled: true };
  const fits = previewRomPreparation(source(), options);
  assert.equal(fits.allocation.address, 0x3e60000);
  assert.equal(fits.allocation.address + fits.length, 0x3f60000);
  assert.equal(saveBase(profile) - 9 * 0x10000, 0x3f60000);
  const larger = source('SRAM_V113', 0xa0000);
  assert.ok(previewRomPreparation(larger, { ...options, rtsEnabled: false }));
  assert.ok(0x3e60000 + 0x120000 < romEnd(profile)); // 尚未越过固定 ROM 上界，但已侵入存档预留。
  assert.throws(() => previewRomPreparation(larger, options), /space/);
  const fixedTail = directory([{ address: romEnd(profile) - 0x80000, length: 0x80000 }], saveBase(profile));
  assert.throws(() => previewRomPreparation(source(), { ...options, menu: fixedTail }), /space/);
  assert.deepEqual(before, directory(entries, saveBase(profile)));
});

test('已有目录侵入存档擦除块时拒绝替换和追加，防止沿用越界旧槽', async () => {
  const entries = Array.from({ length: 8 }, (_, i) => ({ address: 0x40000 + i * 0x20000, length: 0x20000 }));
  entries.push({ address: 0x3f60000, length: 0x20000 });
  const bad = directory(entries, saveBase(profile)), untouched = bad.slice();
  assert.equal(saveBase(profile) - 8 * 0x10000, 0x3f70000);
  assert.throws(() => getRomSpace(bad, profile), /layout/);
  for (const replaceSlot of [undefined, 8]) for (const rtsEnabled of [false, true])
    assert.throws(() => previewRomPreparation(source(), { ...config, menu: bad, replaceSlot, rtsEnabled }), /layout/);
  let fileRead = false;
  await assert.rejects(prepareGamePlan({ profile, menu: bad, title: 'BAD', allocation: {},
    file: { size: 0x20000, async arrayBuffer() { fileRead = true; return new ArrayBuffer(0x20000); } } }), /layout/);
  assert.equal(fileRead, false); assert.deepEqual(bad, untouched);
});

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

test('RTS 拒绝未知或推断型号及不支持入口；高地址允许规划', () => {
  const bytes = source();
  for (const p of [profiles[1], profiles[4], { ...profile, inferred: true }, undefined])
    assert.throws(() => previewRomPreparation(bytes, { ...config, profile: p, rtsEnabled: true }), /realMenuModel/);
  const high = directory([{ address: 0x3000000, length: 0x100000 }], saveBase(profile));
  assert.equal(previewRomPreparation(bytes, { ...config, menu: high, rtsEnabled: true }).allocation.address, 0x3000000);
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

local('48 MiB 位置生成的完整 RTS 镜像能进入原有写入计划，菜单映射与尾部存档地址不变', async () => {
  const address = 0x3000000;
  const high = directory([{ address, length: 0x100000 }], saveBase(profile));
  const result = await prepareRomForWrite(source(), { ...config, menu: high, rtsEnabled: true, factory }, memoryStore());
  const prepared = await prepareGamePlan({ profile, menu: high, title: 'HIGH RTS',
    file: new File([result.bytes], result.name), allocation: result.allocation });
  assert.equal(prepared.allocation.address, address);
  assert.equal(prepared.payload.length, 0x100000);
  assert.equal(new DataView(prepared.payload.buffer).getUint32(0x100, true), 0x03007ff4);
  const candidate = new DataView(prepared.candidate.buffer);
  assert.equal(candidate.getUint16(0x0e + 6, true), address >>> 14);
  assert.equal(candidate.getUint32(0x0e + 0x10, true), address);
  assert.equal(candidate.getUint32(0x0e + 0x14, true), result.bytes.length);
  assert.equal(candidate.getUint32(0x0e + 0x18, true), 0x3ff0000);
  assert.deepEqual(high, directory([{ address, length: 0x100000 }], saveBase(profile)));
});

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
