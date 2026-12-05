"""逐字节核对用户回传的 repair0000；只读本地文件，不访问设备。"""
import hashlib
import json
import struct
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parents[3]
folder = root / 'recovery/repair0000'
sha = lambda data: hashlib.sha256(data).hexdigest()
before = (folder / 'before384.bin').read_bytes()
repeat = (folder / 'before384-repeat.bin').read_bytes()
target = (folder / 'target256.bin').read_bytes()
after = (folder / 'after384.bin').read_bytes()
window = (root / 'recovery/run0006/window-16MiB.bin').read_bytes()
good = (root.parent / '13_GBA-ELinkRecoveryTool-By-NDSL/backups/2026-12-03/04-G-restore0000-success/recovered-boot128.bin').read_bytes()
assert len(before) == len(repeat) == len(after) == 0x60000
assert len(target) == 0x40000
assert sha(before) == '33ea463e90b01bd969b31aa9509a6c70e11155ad979d0d9efc5bdf5ddef73f60'
assert sha(target) == 'da2b3786010f3fd1fa04c4524e18ee17ccbd931740deedfc8c9cea37c0c303cf'
assert sha(good) == '78954e06e26b273e37276988925e779451afc23fa5f36d3889a4c580245dd117'
assert before == repeat == window[:0x60000]
assert after == target + before[0x40000:]
assert after[:0x20000] == good
assert after[0x10000:0x20000] == before[0x10000:0x20000]
assert after[0x40000:] == before[0x40000:]
menu_diff = [i for i in range(0x20000) if before[0x20000 + i] != after[0x20000 + i]]
assert menu_diff == [0xe80, 0xe81]
row_start = 0x20000 + 0xe + 9 * 0x198
assert after[row_start:row_start + 2] == b'\0\0'
assert struct.unpack_from('<I', after, row_start + 0x18)[0] == 0x03f60000
assert after[0x36000:] == before[0x36000:]
log = (folder / 'repair.txt').read_text()
assert 'ID maker=001c device=00fa stable=1 array_unchanged=1' in log
assert 'status=0080 erases=5 pages=597' in log
assert 'FINAL code=0;' in log
result = {
    'date_asia_tokyo': '2026-12-06', 'session': 'repair0000',
    'before384_sha256': sha(before), 'target256_sha256': sha(target),
    'after384_sha256': sha(after), 'boot128_sha256': sha(after[:0x20000]),
    'menu128_sha256': sha(after[0x20000:0x40000]),
    'maker': '001C', 'device': '00FA', 'erases_reported': 5, 'pages_reported': 597,
    'all_file_comparisons_passed': True, 'restored_boot_matches_previous_good': True,
    'retained_boot_half_preserved': True, 'first_game_front128k_preserved': True,
    'menu_changed_offsets': [hex(i) for i in menu_diff],
    'deleted_slot9_stays_deleted': True, 'slot9_save_address': '0x03F60000',
    'journal_preserved': True,
    'user_report': 'GBA 卡带已经复活',
    'limits': '仅核对回传前384KiB及本次操作日志；未复测整卡游戏存档、RTS、所有擦除边界或其他型号',
}
print(json.dumps(result, indent=2, ensure_ascii=True))
