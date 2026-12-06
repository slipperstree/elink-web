// SPDX-License-Identifier: GPL-3.0-or-later
import { planRealMenu } from './layout.js';
import { copyFactoryRealMenu } from './assets.js';
import { installBootHeaderGuard } from './boot-guard.js';
import { installDisplayRestore } from './display-restore.js';
import { disableUnsupportedMenus } from './menu-capabilities.js';

const read32 = (bytes, offset) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
const write32 = (bytes, offset, value) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value, true);
function find(bytes, pattern, from = 0, end = bytes.length) {
  if (!pattern.length) throw new Error('realMenuPattern');
  for (let at = bytes.indexOf(pattern[0], from); at >= 0 && at + pattern.length <= end; at = bytes.indexOf(pattern[0], at + 1)) {
    if (pattern.every((n, i) => bytes[at + i] === n)) return at;
  }
  return -1;
}

export function patchRealMenu(input, factory, { model = 3 } = {}) {
  if (!(input instanceof Uint8Array)) throw new Error('realMenuSize');
  const layout = planRealMenu(input.length, model);
  // 标准入口可由原厂启动器正确恢复。其它入口涉及额外重定位，暂时拒绝，
  // 不能把不认识的指令或已经打过 RTS 补丁的文件再次改写。
  if (read32(input, 0) !== 0xea00002e) throw new Error('realMenuEntry');
  // 原厂标题保护保守识别三字节前缀；这类游戏标题会误触发停写，生成前明确拒绝。
  if (['Lit', 'Mit'].includes(String.fromCharCode(...input.subarray(0xa0, 0xa3)))) throw new Error('realMenuProtectedTitle');
  const assets = copyFactoryRealMenu(factory);
  const runtimeBootGuard = installBootHeaderGuard(assets.menu, model);
  const runtimeCapabilities = disableUnsupportedMenus(assets.menu);
  if (find(input, assets.irq.subarray(0x124, 0x178)) >= 0) throw new Error('realMenuAlreadyPatched');
  const bytes = new Uint8Array(layout.imageLength).fill(0xff);
  bytes.set(input);
  const edits = [];
  const apply = (offset, replacement, reason) => {
    // 所有游戏兼容性修改只能落在原输入内，不能意外覆盖后追加的资源或快照。
    if (offset < 0 || offset + replacement.length > input.length) throw new Error('realMenuPatchRange');
    bytes.set(replacement, offset);
    edits.push({ offset, length: replacement.length, reason });
  };
  let callbacks = 0;
  // 原厂 0x40D42C：保留 BIOS 的中断入口给 Real 菜单，游戏回调迁至 0x03007FF4。
  const oldCallback = Uint8Array.of(0xfc, 0x7f, 0, 3);
  for (let offset = find(bytes, oldCallback, 192, input.length); offset >= 0; offset = find(bytes, oldCallback, offset + 4, input.length)) {
    apply(offset, Uint8Array.of(0xf4, 0x7f, 0, 3), 'irq-callback');
    callbacks++;
  }
  // 原厂 0x4152F8 / 0x415398：处理两类通过指令生成中断地址的写法。
  let genericFixes = 0;
  for (const fix of assets.generic) {
    const offset = find(bytes, fix.pattern, 0, Math.min(input.length, fix.limit ?? input.length));
    if (offset >= 0) { apply(offset, fix.replacement, 'factory-irq-fix'); genericFixes++; }
  }
  if (!callbacks && !genericFixes) throw new Error('realMenuIrqUnsupported');
  const title = new TextDecoder('ascii').decode(input.subarray(0xa0, 0xac)).split('\0')[0].trimEnd();
  if (title === assets.specialTitle) apply(0xb8, assets.specialHeader, 'factory-header-fix');
  for (const fix of assets.compatibility.filter(fix => fix.kind === 1 && fix.title === title)) {
    let count = 0;
    for (let at = find(bytes, fix.pattern, 0, input.length); at >= 0; at = find(bytes, fix.pattern, at + 1, input.length)) {
      apply(at, fix.replacement, 'factory-game-fix'); count++;
    }
    // 原厂会报告失败但上层未必处理；本实现直接拒绝产生不完整补丁。
    if (!count) throw new Error('realMenuCompatibility');
  }
  bytes.set(assets.irq, layout.irqOffset);
  bytes.set(assets.menu, layout.menuOffset);
  write32(bytes, layout.irqOffset + 4, read32(input, 0));
  // ARM B 的偏移以当前 PC+8 为基准，不能把字节偏移直接写成分支立即数。
  write32(bytes, 0, (0xea000000 | ((layout.irqOffset - 8) / 4)) >>> 0);
  // 原厂菜单会额外读取到 0x7FC0 字节。初始化整个代码区的空白，
  // 但快照区保持 FF，避免将尚未建立的快照误认为有效存档。
  bytes.fill(0, layout.menuOffset + assets.menu.length, layout.stateOffset);
  const runtimeDisplayRestore = installDisplayRestore(bytes, layout);
  const runtimeState = Math.floor((0x08000000 + layout.resumeOffset + 0x28000) / 0x20000) * 0x20000 - 0x08000000;
  if (runtimeState !== layout.stateOffset || layout.stateOffset + 0x60000 !== bytes.length) throw new Error('realMenuLayout');
  return { bytes, layout, report: { version: 4, title, factoryHash: factory.sourceHash, runtimeBootGuard, runtimeDisplayRestore, runtimeCapabilities,
    model, menu: factory.menu, callbacks, genericFixes, edits,
    hotkey: 'L+R+Start', hardwareReady: false,
    limitations: ['尚未验证 RTS 实机擦写和保存/载入', '仅支持 Mits512M 与标准 ARM 入口',
      '原厂占用 EWRAM 0x0203E2A0..0x0203E2D3 共 52 字节，不保留该处游戏数据',
      '不保证只写显示寄存器、音频 FIFO、定时器相位和 DMA 时序的无损恢复', '未配置金手指和攻略内容'] } };
}
