"""核对纯读取窗口与事故快照；仅处理本地文件，不向卡带发送命令。"""
import hashlib
import json
import struct
import re
import zlib
from pathlib import Path

root = Path(__file__).resolve().parents[3]
folder = root / 'recovery'
original = next(p.parent for p in folder.glob('*/elink-menu.bin'))
window_path = folder / 'run0006/window-16MiB.bin'
window = window_path.read_bytes()
if len(window) != 16 * 1024 * 1024:
    raise ValueError('窗口长度不符，停止分析')

# 对照 SD 原日志逐块校验，避免只相信整体文件名和长度。
log = (folder / 'run0006/diagnostic.txt').read_text()
checks = re.findall(r'ROM offset=([0-9a-f]{8}) CRC32=([0-9a-f]{8}) repeat_diff=(\d+)', log)
if len(checks) != 128:
    raise ValueError('128 个块的日志记录不完整')
for index, (address, crc, differences) in enumerate(checks):
    offset = int(address, 16)
    if offset != index * 0x20000 or int(differences) != 0 or zlib.crc32(window[offset:offset + 0x20000]) != int(crc, 16):
        raise ValueError(f'窗口块校验失败：{address}')
if f'Captured bytes={len(window)} SHA256={hashlib.sha256(window).hexdigest()}' not in log or 'COMPLETE. unstable_blocks=0' not in log:
    raise ValueError('整体日志校验未通过')

def sha(data):
    return hashlib.sha256(data).hexdigest()

menu = window[0x20000:0x40000]
old_menu = (original / 'elink-menu.bin').read_bytes()
old_boot = (original / 'elink-boot128.bin').read_bytes()
rows = []
for slot in range(32):
    row = menu[0xe + slot * 0x198:0xe + (slot + 1) * 0x198]
    status, = struct.unpack_from('<H', row)
    address, length, save = struct.unpack_from('<III', row, 0x10)
    if status not in (0, 0xffff) or slot == 9:
        rows.append({'slot': slot, 'status': status, 'address': address,
                     'length': length, 'save_address': save,
                     'title': row[0x1c:0x3a].split(b'\0')[0].decode('gb18030', errors='replace'),
                     'entire_row_zero': not any(row),
                     # 只报告已落在本次可见窗口内的 ROM，不推断窗口外内容。
                     'gba_header_hex': window[address:address + 192].hex() if 0x40000 <= address and address + 192 <= len(window) else None})
journal = menu[0x16000:]
end = journal.find(b'\xff')
used = journal if end < 0 else journal[:end]
diff = [i for i, (a, b) in enumerate(zip(menu, old_menu)) if a != b]
result = {'window': str(window_path), 'length': len(window), 'sha256': sha(window),
          'log_blocks_verified': len(checks), 'unstable_blocks': 0,
          'boot_sha256': sha(window[:0x20000]), 'boot_equal_web_snapshot': window[:0x20000] == old_boot,
          'run0005': {p.name: {'sha256': sha(p.read_bytes()), 'equal_web_snapshot': p.read_bytes() == old_boot}
                      for p in sorted((folder / 'run0005').glob('boot-pass*.bin'))},
          'menu_sha256': sha(menu), 'menu_equal_web_snapshot': menu == old_menu,
          'menu_changed_count': len(diff), 'menu_first_changed': min(diff) if diff else None,
          'menu_last_changed': max(diff) if diff else None,
          'journal_prefix_hex': journal[:32].hex(), 'active_slot': used[-1] if used else None,
          'rows': rows,
          'first512k_blocks': [{'address': i, 'sha256': sha(window[i:i + 0x20000]),
                               'all_ff': all(b == 255 for b in window[i:i + 0x20000])}
                              for i in range(0, 0x80000, 0x20000)]}
print(json.dumps(result, indent=2, ensure_ascii=True))
