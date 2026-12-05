"""准备可重复使用的内置正常引导与空菜单，不依赖待修卡的内容。

首次从已确认的本地修复记录制作黄金文件；后续只需保留 private 内两个文件。
黄金文件不进入 Git，但会随私人离线恢复包保存。
"""
from pathlib import Path
import hashlib
import struct

here = Path(__file__).resolve().parent
root = here.parents[3]
private = here / 'private'
build = here / 'build'
private.mkdir(exist_ok=True)
build.mkdir(exist_ok=True)
sha = lambda data: hashlib.sha256(data).hexdigest()
boot_path = private / 'golden-boot128.bin'
menu_path = private / 'golden-empty-menu128.bin'
if not boot_path.exists() or not menu_path.exists():
    # 只在首次制作黄金文件时使用历史记录，以后运行 NDS 完全不需要这些附件。
    source = (root / 'recovery/repair0000/after384.bin').read_bytes()
    assert sha(source) == '2a4249b99971d8459a1d37ef60966e8db0c772bfa410a63d910102e578079fb5'
    boot = source[:0x20000]
    menu = bytearray(source[0x20000:0x40000])
    # 保留正常菜单的头部及界面背景，只清除所有游戏记录和活动日志。
    # 每个隐藏槽仍初始化安全地址，防止残留 SRAM 缓存回写到引导地址 0。
    for slot in range(32):
        row = 0xe + slot * 0x198
        menu[row:row + 0x198] = bytes(0x198)
        struct.pack_into('<I', menu, row + 0x18, 0x03ff0000 - slot * 0x10000)
    menu[0x16000:] = b'\xff' * (0x20000 - 0x16000)
    boot_path.write_bytes(boot)
    menu_path.write_bytes(menu)
boot = boot_path.read_bytes()
menu = menu_path.read_bytes()
assert len(boot) == len(menu) == 0x20000
assert sha(boot) == '78954e06e26b273e37276988925e779451afc23fa5f36d3889a4c580245dd117'
assert sha(menu) == '050936276c8b911958f68211bf2f16106ba578bb42999a38be6f06e0babfc471'
# 除了制作输入哈希，逐项检查空菜单的不变量，避免把带游戏的菜单误当模板。
assert menu[:4] != b'\xff' * 4
for slot in range(32):
    row = 0xe + slot * 0x198
    assert menu[row:row + 2] == b'\0\0'
    assert struct.unpack_from('<I', menu, row + 0x18)[0] == 0x03ff0000 - slot * 0x10000
assert menu[0x16000:] == b'\xff' * (0x20000 - 0x16000)
target = boot + menu
(build / 'assets.h').write_text('#define REC_TARGET_HASH "' + sha(target) + '"\n#define REC_BOOT_HASH "' + sha(boot) + '"\nextern const unsigned char rec_target[0x40000];\n', encoding='utf-8')
(build / 'assets.c').write_text('const unsigned char rec_target[0x40000] __attribute__((aligned(32))) = {\n' + ',\n'.join(','.join(str(b) for b in target[i:i + 32]) for i in range(0, len(target), 32)) + '\n};\n', encoding='utf-8')
(build / 'target256.bin').write_bytes(target)
(private / 'SHA256SUMS.txt').write_text(sha(boot) + '  golden-boot128.bin\n' + sha(menu) + '  golden-empty-menu128.bin\n', encoding='utf-8')
print('boot128 SHA256', sha(boot))
print('empty-menu128 SHA256', sha(menu))
print('target256 SHA256', sha(target))
