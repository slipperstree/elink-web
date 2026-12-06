// SPDX-License-Identifier: GPL-3.0-or-later
// 当前没有生成金手指/攻略的数据结构：禁用原厂入口，不能让解析器把其他内存当作有效数据。
export const capabilityWords = Object.freeze([
  [0x06b8, 0xe1a02008, 0xe284200c], // 灰色项使用自身名称位图，不能一律显示“金手指已关闭”。
  [0x1970, 0xe92d4ff0, 0xe12fff1e], // 攻略入口直接 bx lr，也覆盖菜单内的攻略快捷键。
  [0x21e8, 0xe92d4ff8, 0xe12fff1e], // 金手指入口直接返回，不读取模板自带的示例描述。
  [0x2758, 0x15c08491, 0xe5c05491], // 初始化时强制第 5 项不可执行，而非跟随残留启用状态。
  [0x27f0, 0xe3500004, 0xe35000ff], // 左键不再修改未实现的金手指状态。
  [0x2824, 0xe3500004, 0xe35000ff], // 右键同样不能重新启用此入口。
].map(row => Object.freeze(row)));
export const capabilityBytes = Object.freeze([0x59fd, 0x5b21]);

export function disableUnsupportedMenus(menu) {
  if (!(menu instanceof Uint8Array) || menu.length !== 27376) throw new Error('realMenuCapabilities');
  const view = new DataView(menu.buffer, menu.byteOffset, menu.byteLength);
  // 必须完整匹配已校验资源的原始指令/标志，再做任何写入，防止半补丁状态。
  if (capabilityWords.some(([at, original]) => view.getUint32(at, true) !== original) ||
      capabilityBytes.some(at => menu[at] !== 1)) throw new Error('realMenuCapabilities');
  for (const [at, , patched] of capabilityWords) view.setUint32(at, patched, true);
  for (const at of capabilityBytes) menu[at] = 0;
  return { cheats: 'disabled-no-data', guide: 'disabled-no-data', retainedVisibleRows: true,
    parserEntryGuards: [0x1970, 0x21e8], hardwareVerified: false };
}
