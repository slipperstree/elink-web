"""仅在 RAM 中生成事故恢复候选并模拟擦写；绝不输出可直接烧录的镜像。

模拟不能证明实卡扇区大小、映射及缓存行为。未核实这些条件前不可用于实机。
"""
import hashlib
import json
import struct
from pathlib import Path

root = Path(__file__).resolve().parents[3]
window = (root / 'recovery/run0006/window-16MiB.bin').read_bytes()
good = (root.parent / '13_GBA-ELinkRecoveryTool-By-NDSL/backups/2026-12-03/04-G-restore0000-success/recovered-boot128.bin').read_bytes()
sha = lambda data: hashlib.sha256(data).hexdigest()
if sha(window) != '6e1f771a71ff59938320e05dc622ac7ccc1b76668b961ea21077ddb3e480e8e0' or sha(good) != '78954e06e26b273e37276988925e779451afc23fa5f36d3889a4c580245dd117':
    raise ValueError('仅允许本次已核对的特定快照')

# 最小候选：恢复已知良好的引导；第 10 槽仍保持删除，仅补回规范存档地址。
# 不修改活动日志，避免把现有缓存关联到其他保留游戏，覆盖其正常存档。
# 这个隐藏槽能否被原厂完整流程安全处理，仍需原生代码验证。
slot = 9
pointer = 0x20000 + 0xe + slot * 0x198 + 0x18
expected_save = 0x04000000 - (slot + 1) * 0x10000
row_start = 0x20000 + 0xe + slot * 0x198
if any(window[row_start:row_start + 0x198]) or window[0x36000:0x36005] != bytes([5, 9, 2, 9, 255]):
    raise ValueError('事故目录结构已变化')
candidate = bytearray(window[:0x40000])
candidate[:0x20000] = good
struct.pack_into('<I', candidate, pointer, expected_save)
assert candidate[0x10000:0x20000] == window[0x10000:0x20000]
assert candidate[row_start:row_start + 2] == b'\0\0'
assert candidate[0x36000:] == window[0x36000:0x40000]
changes = [i for i, (a, b) in enumerate(zip(window, candidate)) if a != b]
assert all(i < 0x10000 or pointer <= i < pointer + 4 for i in changes)

cases = []
for block_size in (0x4000, 0x20000, 0x40000):
    # 完整擦除块先备份，然后用候选替换该块；此处仅模拟均匀几何。
    blocks = sorted({i // block_size * block_size for i in changes})
    simulated = bytearray(window)
    for address in blocks:
        preserved = bytes(candidate[address:address + block_size])
        assert len(preserved) == block_size
        simulated[address:address + block_size] = b'\xff' * block_size
        for page in range(0, block_size, 256):
            payload = preserved[page:page + 256]
            at = address + page
            assert all((simulated[at + i] & value) == value for i, value in enumerate(payload))
            simulated[at:at + len(payload)] = payload
    assert simulated[:0x40000] == candidate
    assert simulated[0x40000:] == window[0x40000:]
    cases.append({'hypothetical_sector_size': block_size, 'erase_block_addresses': blocks,
                  'restore_bytes': len(blocks) * block_size,
                  'candidate_matched': True, 'neighbouring_rom_preserved': True})

print(json.dumps({'hardware_ready': False, 'image_written': False,
                  'reason': '实卡擦除几何、映射及隐藏活动槽的原厂缓存行为尚未验证',
                  'candidate_first256k_sha256': sha(candidate),
                  'changes': len(changes), 'save_pointer_offset': pointer,
                  'proposed_save_pointer': expected_save,
                  'menu_changed_bytes': [i - 0x20000 for i in changes if i >= 0x20000],
                  'cases': cases}, ensure_ascii=True, indent=2))
