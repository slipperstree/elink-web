// SPDX-License-Identifier: GPL-3.0-or-later
// 只读取经哈希确认的本地原厂文件，不执行 EXE，也不下载原厂资源。
const expectedHash = 'ee9e47844348448774abc2817651019354ceb12df910f6c3a44e171ff4cf4e7d';
const retained = new WeakMap();
const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');

export async function loadFactoryRealMenu(input) {
  if (!(input instanceof Uint8Array) || input.length !== 2932224) throw new Error('realMenuFactoryFile');
  // 先复制再校验，防止调用方在异步摘要期间或校验后修改原数组。
  const bytes = input.slice();
  if (await digest(bytes) !== expectedHash) throw new Error('realMenuFactoryHash');
  const view = new DataView(bytes.buffer);
  const pe = view.getUint32(0x3c, true), sections = pe + 24 + view.getUint16(pe + 20, true);
  const count = view.getUint16(pe + 6, true);
  const at = (address, length) => {
    const rva = address - 0x400000;
    for (let n = 0; n < count; n++) {
      const s = sections + n * 40, start = view.getUint32(s + 12, true), size = view.getUint32(s + 16, true);
      if (rva >= start && rva + length <= start + size) {
        const offset = view.getUint32(s + 20, true) + rva - start;
        return bytes.slice(offset, offset + length);
      }
    }
    throw new Error('realMenuFactoryRange');
  };
  const string = data => new TextDecoder('ascii').decode(data).split('\0')[0];
  // 原厂特殊游戏修正表：只提取到私有内存，不把这些字节提交到仓库。
  const compatibility = Array.from({ length: 13 }, (_, index) => {
    const row = at(0x5ac894 + index * 0x152, 0x152);
    return { kind: row[0], title: string(row.subarray(1, 33)),
      pattern: row.slice(35, 35 + row[34]),
      replacement: row.slice(138, 138 + new DataView(row.buffer).getUint16(136, true)) };
  });
  const pattern = address => { const size = at(address, 1)[0]; return at(address + 1, size); };
  const handle = Object.freeze({ sourceHash: expectedHash, model: 3, menu: 'REALMENU_LITE' });
  retained.set(handle, {
    irq: bytes.slice(2254260, 2254260 + 2836),
    menu: bytes.slice(2284124, 2284124 + 27376), compatibility,
    generic: [
      { pattern: pattern(0x5ad9ee), replacement: at(0x5ada07, 24), limit: 0x500 },
      { pattern: pattern(0x5ada28), replacement: at(0x5ada35, 12) },
    ],
    specialTitle: string(at(0x5ada4c, 12)), specialHeader: at(0x5ada1f, 4),
  });
  return handle;
}

export function copyFactoryRealMenu(handle) {
  const data = retained.get(handle);
  if (!data) throw new Error('realMenuFactoryUnverified');
  // 每次生成都取得独立副本，不能污染下一次 ROM 的原厂模板。
  return structuredClone(data);
}
