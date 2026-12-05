"""从已核对的本地备份生成编译输入；原厂字节只进入忽略的 build/output。"""
from pathlib import Path
import hashlib
import struct

here = Path(__file__).resolve().parent
root = here.parents[3]
out = here / 'build'
out.mkdir(exist_ok=True)
window = (root / 'recovery/run0006/window-16MiB.bin').read_bytes()
good = (root.parent / '13_GBA-ELinkRecoveryTool-By-NDSL/backups/2026-12-03/04-G-restore0000-success/recovered-boot128.bin').read_bytes()
sha = lambda data: hashlib.sha256(data).hexdigest()
assert sha(window) == '6e1f771a71ff59938320e05dc622ac7ccc1b76668b961ea21077ddb3e480e8e0'
assert sha(good) == '78954e06e26b273e37276988925e779451afc23fa5f36d3889a4c580245dd117'
target = bytearray(window[:0x40000])
target[:0x20000] = good
struct.pack_into('<I', target, 0x20000 + 0xe + 9 * 0x198 + 0x18, 0x03f60000)
assert sha(target) == 'da2b3786010f3fd1fa04c4524e18ee17ccbd931740deedfc8c9cea37c0c303cf'
(out / 'assets.h').write_text('#define REC_BEFORE_HASH "' + sha(window[:0x60000]) + '"\n#define REC_TARGET_HASH "' + sha(target) + '"\nextern const unsigned char rec_target[0x40000];\n', encoding='utf-8')
(out / 'assets.c').write_text('const unsigned char rec_target[0x40000] __attribute__((aligned(32))) = {\n' + ',\n'.join(','.join(str(b) for b in target[i:i + 32]) for i in range(0, len(target), 32)) + '\n};\n', encoding='utf-8')
(out / 'before384.bin').write_bytes(window[:0x60000])
(out / 'target256.bin').write_bytes(target)
print('已准备本次专用编译输入；没有连接设备。')
