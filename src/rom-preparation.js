// SPDX-License-Identifier: GPL-3.0-or-later
import { allocateRom, sha256 } from './cartridge.js';
import { inspectRomSave, patchRomToSram } from './rom-save.js';
import { savePatchedRom, loadPatchedRom } from './patched-roms.js';
import { planRealMenu } from '../experiments/real-menu/layout.js';
import { patchRealMenu } from '../experiments/real-menu/patch.js';

function assertRtsScope(profile, allocation, layout) {
  // 实机证据目前来自 Mits512M；高半区只有模式一致性，没有独立地址基线，暂不开放。
  if (profile?.model !== 3 || profile.window !== 0x04000000 || profile.inferred) throw new Error('realMenuModel');
  if (allocation.address < 0x40000 || allocation.address % 0x20000 ||
      allocation.length !== layout.imageLength || allocation.address + allocation.length > 0x2000000)
    throw new Error('realMenuAddressScope');
}

export function previewRomPreparation(source, { menu, profile, replaceSlot, rtsEnabled = false }) {
  if (!(source instanceof Uint8Array) || source.length < 192) throw new Error('header');
  let rtsLayout = null;
  if (rtsEnabled) {
    if (!profile || profile.model !== 3 || profile.inferred) throw new Error('realMenuModel');
    rtsLayout = planRealMenu(source.length, profile?.model);
    if (new DataView(source.buffer, source.byteOffset, source.byteLength).getUint32(0, true) !== 0xea00002e)
      throw new Error('realMenuEntry');
  }
  // SRAM 转换为原长原地修补；RTS 的完整快照、填充和菜单全部计入分配，预览时不打补丁。
  const length = rtsLayout?.imageLength ?? source.length;
  const allocation = allocateRom(menu, length, replaceSlot, profile);
  if (rtsEnabled) assertRtsScope(profile, allocation, rtsLayout);
  return { allocation, rtsLayout, length: allocation.length };
}

export async function prepareRomForWrite(source, options, storage = { save: savePatchedRom, load: loadPatchedRom }) {
  // 异步保存期间不再依赖调用者可变的数据，保证生成、下载和写入来自同一份已核对的内容。
  const input = source.slice();
  const config = { ...options, menu: options.menu.slice(), profile: { ...options.profile } };
  const preview = previewRomPreparation(input, config);
  let bytes = input, sramPatched = false, rtsReport = null;
  const metadata = inspectRomSave(input);
  if (!metadata.compatible && !['patch', 'original'].includes(config.saveDecision)) throw new Error('romSaveDecision');
  if (config.saveDecision === 'patch') {
    const result = patchRomToSram(bytes);
    bytes = result.bytes; sramPatched = result.changed;
  }
  // 固定顺序：先转换 SRAM，再安装捕获/恢复代码。IRQ 入口修正不能被后续 SRAM 转换覆盖。
  if (config.rtsEnabled) {
    if (!config.factory) throw new Error('realMenuFactoryRequired');
    const result = patchRealMenu(bytes, config.factory, { model: config.profile.model });
    bytes = result.bytes; rtsReport = result.report;
    if (bytes.length !== preview.rtsLayout.imageLength) throw new Error('realMenuLayout');
  }
  let record = null;
  const suffix = `${sramPatched ? '-sram' : ''}${config.rtsEnabled ? '-rts' : ''}`;
  const name = (config.filename || 'game.gba').replace(/\.gba$/i, '') + suffix + '.gba';
  if (sramPatched || config.rtsEnabled) {
    const expected = await sha256(bytes);
    record = await storage.save(bytes, name, config.rtsEnabled ? 'RTS' : metadata.library);
    const stored = await storage.load(record.id);
    const persisted = new Uint8Array(stored.data);
    if (persisted.length !== bytes.length || await sha256(persisted) !== expected) throw new Error('patchStorage');
    bytes = persisted;
  }
  const allocation = allocateRom(config.menu, bytes.length, config.replaceSlot, config.profile);
  if (config.rtsEnabled) assertRtsScope(config.profile, allocation, preview.rtsLayout);
  return { bytes, name, allocation, record, sramPatched, rtsReport,
    saveMetadata: inspectRomSave(bytes), verifyRequired: Boolean(config.rtsEnabled) };
}
