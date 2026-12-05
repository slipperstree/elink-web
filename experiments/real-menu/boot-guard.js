// SPDX-License-Identifier: GPL-3.0-or-later
// 原厂保护只识别 Lite；本卡为 Mits。就地替换判断，避免占用未知的 IWRAM 全局区。
const instructions = Object.freeze([
  [0xcc0, 0xe243cc68, 0xe243cc69], // sub ip,r3,#0x6900
  [0xcc4, 0xe25ccf53, 0xe24cc04c], // sub ip,ip,#0x4c；Li/Mi 得到 0/1
  [0xcc8, 0x01d23ab2, 0xe35c0001], // cmp ip,#1
  [0xccc, 0x0243cc64, 0x95d230a2], // ldrbls r3,[r2,#0xa2]
  [0xcd0, 0x025ccf5d, 0x93530074], // cmpls r3,#'t'
]);

export function installBootHeaderGuard(menu, model = 3) {
  if (model !== 3) throw new Error('realMenuModel');
  if (!(menu instanceof Uint8Array) || menu.length !== 27376) throw new Error('realMenuBootGuard');
  const view = new DataView(menu.buffer, menu.byteOffset, menu.byteLength);
  // 先验证所有旧指令，再修改；未知资源或重复补丁都拒绝，不能留下半打补丁的菜单。
  if (view.getUint32(0xcd4, true) !== 0x1a000000 || view.getUint32(0xcd8, true) !== 0xeafffffe ||
      instructions.some(([offset, original]) => view.getUint32(offset, true) !== original)) throw new Error('realMenuBootGuard');
  for (const [offset, , replacement] of instructions) view.setUint32(offset, replacement, true);
  // 保留原厂停止写入的自旋路径。只认 Lit/Mit 前缀会保守拒绝同前缀游戏，不能当成通用 ROM 支持。
  return Object.freeze({ model, protectedPrefixes: Object.freeze(['Lit', 'Mit']),
    eraseEntry: 0xca8, haltOffset: 0xcd8, instructionOffsets: Object.freeze(instructions.map(([offset]) => offset)),
    addedRamBytes: 0, onProtectedHeader: 'halt-before-erase', hardwareVerified: false });
}
