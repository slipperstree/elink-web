// SPDX-License-Identifier: GPL-3.0-or-later
// 原厂恢复 BLDCNT 后跳过 BLDALPHA/BLDY；补上这两个可读寄存器，避免旧画面混合参数残留。
export function installDisplayRestore(bytes, layout) {
  const hook = layout.irqOffset + 0x63c;
  const stub = layout.stateOffset - 0x100;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const branch = (from, to) => {
    const displacement = to - from - 8;
    if (displacement % 4 || displacement < -0x2000000 || displacement >= 0x2000000) throw new Error('realMenuDisplayRestore');
    return (0xea000000 | ((displacement / 4) & 0xffffff)) >>> 0;
  };
  if (bytes.length !== layout.imageLength || stub < layout.menuOffset + 0x7fc0 ||
      stub + 24 > layout.stateOffset || view.getUint32(hook, true) !== 0xe0c121b0 ||
      view.getUint32(hook - 4, true) !== 0xe0d021b0 ||
      !bytes.subarray(stub, stub + 24).every(value => value === 0)) throw new Error('realMenuDisplayRestore');
  const words = [
    0xe0c120b2, // strh r2,[r1],#2：原本的 BLDCNT。
    0xe15020be, // ldrh r2,[r0,#-14]：备份中的 BLDALPHA；r0 已前进到 IO+0x60。
    0xe0c120b2, // strh r2,[r1],#2
    0xe15020bc, // ldrh r2,[r0,#-12]：备份中的 BLDY。
    0xe0c120bc, // strh r2,[r1],#12：r1 对齐回原流程的 IO+0x60。
    branch(stub + 20, hook + 4),
  ];
  const jump = branch(hook, stub);
  // 辅助代码只从 ROM 执行，放在菜单复制范围之外，不占用菜单 BSS 或游戏 RAM。
  words.forEach((word, index) => view.setUint32(stub + 4 * index, word, true));
  view.setUint32(hook, jump, true);
  return { hookOffset: hook, stubOffset: stub, romBytes: 24, addedRamBytes: 0,
    registers: ['BLDALPHA', 'BLDY'], hardwareVerified: false };
}
