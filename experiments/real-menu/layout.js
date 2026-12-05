// SPDX-License-Identifier: GPL-3.0-or-later
import { allocateRom } from '../../src/cartridge.js';

export const realMenuConstants = Object.freeze({
  block: 0x20000, stateLength: 0x60000, maxImage: 0x2000000,
  irqLength: 2836, menuLength: 27376, resumeOffset: 0x568,
  menuCopyLength: 0x7fc0, runtimeBias: 0x28000,
});
const align = (n, unit) => Math.ceil(n / unit) * unit;

export function planRealMenu(romLength, model = 3) {
  const c = realMenuConstants;
  // 第一阶段仅针对已经识别的 Mits512M；其它型号不能借用其硬件验证结论。
  if (model !== 3) throw new Error('realMenuModel');
  if (!Number.isSafeInteger(romLength) || romLength < 192 || romLength > c.maxImage) throw new Error('realMenuSize');
  // 保留完整输入 ROM，不裁剪零尾或 FF 尾；按 128 KiB 放置注入代码，
  // 避免原厂两套对齐公式在少数 ROM 长度下计算出不同的存档起点。
  const irqOffset = align(romLength, c.block);
  const menuOffset = irqOffset + c.irqLength;
  const resumeOffset = irqOffset + c.resumeOffset;
  const stateOffset = Math.floor((resumeOffset + c.runtimeBias) / c.block) * c.block;
  const imageLength = stateOffset + c.stateLength;
  if (menuOffset + c.menuCopyLength > stateOffset || imageLength > c.maxImage) throw new Error('realMenuSize');
  return Object.freeze({ model, romLength, irqOffset, menuOffset, resumeOffset, stateOffset,
    stateLength: c.stateLength, imageLength, addedBytes: imageLength - romLength,
    hardwareReady: false });
}

export function allocateRealMenu(menu, profile, romLength, replaceSlot) {
  const layout = planRealMenu(romLength, profile?.model);
  // 必须用扩容后的镜像长度重新分配；替换不能占用后一个游戏的空间。
  const allocation = allocateRom(menu, layout.imageLength, replaceSlot, profile);
  return Object.freeze({ ...layout, allocation: Object.freeze(allocation),
    logicalStateAddress: allocation.address + layout.stateOffset,
    logicalStateEnd: allocation.address + layout.imageLength });
}

export function assertRealMenuWritable() {
  // ROM 生成不等于允许 USB 写入。真实映射、擦除范围尚待实机确认，
  // 所以本阶段不提供可由 URL、浏览器缓存或勾选框解除的写入开关。
  throw new Error('realMenuHardwareUnverified');
}
