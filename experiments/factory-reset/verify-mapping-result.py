"""只读核对 mapcheck0000，区分当前可见游戏与零映射下实际引导。"""
from pathlib import Path
import hashlib
import json
import struct

here = Path(__file__).resolve().parent
root = here.parents[3]
folder = root / 'recovery/mapcheck0000'
visible = (folder / 'visible384.bin').read_bytes()
visible_repeat = (folder / 'visible384-repeat.bin').read_bytes()
zero = (folder / 'before384.bin').read_bytes()
zero_repeat = (folder / 'before384-repeat.bin').read_bytes()
repaired = (root / 'recovery/repair0000/after384.bin').read_bytes()
sha = lambda data: hashlib.sha256(data).hexdigest()
assert len(visible) == len(zero) == len(repaired) == 0x60000
assert visible == visible_repeat and zero == zero_repeat
assert sha(visible) == '98d8ed90f3205a211eade763fc86f53e0227863d9f8e09cf4fab2fc4c4967809'
assert sha(zero) == '26122cd6d10126decb7cac250cd6085700847f45fa99ae542cd5452c52265e3d'
assert visible[0xa0:0xac] == b'OugonTaiyo_A'
assert sha(zero[:0x20000]) == '78954e06e26b273e37276988925e779451afc23fa5f36d3889a4c580245dd117'
assert zero[:0x20000] == repaired[:0x20000]
assert zero[0x40000:] == repaired[0x40000:]
menu_changes = [i for i in range(0x20000) if zero[0x20000 + i] != repaired[0x20000 + i]]
assert menu_changes == [0x16004]
assert repaired[0x36004] == 255 and zero[0x36004] == 8
assert zero[0x36000:0x36006] == bytes([5, 9, 2, 9, 8, 255])
pointer = struct.unpack_from('<I', zero, 0x20000 + 0xe + 9 * 0x198 + 0x18)[0]
assert pointer == 0x03f60000
log = (folder / 'repair.txt').read_text()
assert 'ID maker=001c device=00fa stable=1 array_unchanged=0' in log
assert 'known_good=1' in log
result = {
    'date_asia_tokyo': '2026-12-06', 'session': 'mapcheck0000',
    'visible384_sha256': sha(visible), 'zero_mapped384_sha256': sha(zero),
    'both_read_pairs_identical': True,
    'visible_gba_title': visible[0xa0:0xac].split(b'\0')[0].decode('ascii'),
    'zero_mapped_boot128_sha256': sha(zero[:0x20000]),
    'zero_boot_matches_successful_repair': True,
    'first_game_front128k_matches_repair': True,
    'menu_changed_offsets_since_repair': [hex(value) for value in menu_changes],
    'menu_change': '活动日志在原有 05 09 02 09 后追加 08；除此之外菜单不变',
    'active_slot': 8, 'deleted_slot9_save_pointer_still_valid': True,
    'user_observations': [
        '映射检查后，重新开机从 NDSL 菜单选择 GBA 已回到 ELink 游戏列表',
        '再次从列表启动黄金太阳、读取存档、关机后，连续两次开机又直接进入黄金太阳',
    ],
    'conclusion': '正常引导仍在；当前直接启动黄金太阳与可见窗口映射一致，无需为这次现象重复重刷引导',
    'unknown': '映射跨关机保留的底层原因及其他游戏是否复发，未验证；不能声称默认开机返回菜单已永久修复',
}
print(json.dumps(result, ensure_ascii=True, indent=2))
