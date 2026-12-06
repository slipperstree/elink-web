#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""核对 v0.2 实机日志；读取一致不等于授权擦写。"""
import argparse
import hashlib
import json
import re
from pathlib import Path


def verify(path):
    raw = path.read_bytes()
    lines = raw.decode('utf-8-sig').splitlines()
    assert lines[0] == ('ELink RTS Address Check v0.2; no Flash erase/program; '
                        'CRC32 is a fingerprint, not cryptographic proof')
    samples = {'BASE': {}, 'MODE8002': {}, 'MODE8000': {}}
    for line in lines[1:-1]:
        m = re.fullmatch(r'(BASE|MODE8002|MODE8000) slot=(\d+) offset=([0-9a-f]{8}) '
                         r'crc32=([0-9a-f]{8}) match=1', line)
        assert m, f'异常或不匹配记录：{line}'
        label, slot, offset, crc = m.groups()
        key = (int(slot), int(offset, 16))
        assert key not in samples[label], '重复取样记录'
        samples[label][key] = crc
    m = re.fullmatch(r'SUMMARY samples_match=1 mismatches=0 high_window_unproven=(\d+) '
                     r'boot_menu_restored=1 hardware_write_authorized=0', lines[-1])
    assert m, '日志未完整结束或检查未通过'
    modes = samples['MODE8002']
    assert modes == samples['MODE8000'], '两种模式的 CRC 不一致'
    slots = sorted({s for s, _ in modes})
    assert slots and slots == list(range(len(slots))), '游戏编号不连续'
    for slot in slots:
        offsets = sorted(o for s, o in modes if s == slot)
        # 这里只校验日志结构；不能用这几个点替代整个游戏或 Flash 几何验证。
        assert len(offsets) == 4 and offsets[:2] == [0, 0x200]
        length = offsets[-1] + 256
        assert length % 0x20000 == 0 and offsets[2] == (length // 2 & ~1)
    for slot in sorted({s for s, _ in samples['BASE']}):
        baseline = sorted((o, c) for (s, o), c in samples['BASE'].items() if s == slot)
        base = baseline[0][0]
        assert base >= 0x40000 and base % 0x20000 == 0
        for absolute, crc in baseline:
            assert absolute <= 0x2000000 - 256
            assert modes.get((slot, absolute - base)) == crc, '独立基线不匹配'
        expected = {o for s, o in modes if s == slot and base + o <= 0x2000000 - 256}
        assert {o - base for o, _ in baseline} == expected, '基线不完整'
    unproven = int(m.group(1))
    assert unproven == 2 * (len(modes) - len(samples['BASE']))
    return {
        'source': path.name, 'sourceSha256': hashlib.sha256(raw).hexdigest(),
        'probeVersion': '0.2', 'gameCount': len(slots),
        'uniqueGameSamplePoints': len(modes), 'modeSampleRecords': len(modes) * 2,
        'independentBaselinePoints': len(samples['BASE']),
        'highWindowUnprovenPoints': unproven // 2,
        'highWindowUnprovenModeRecords': unproven,
        'mismatches': 0, 'boot128KiBAndMenu16KiBUnchanged': True,
        'hardwareReady': False,
        'limitations': ['CRC32 fingerprints, not complete game comparison',
                        'High window has mode consistency only, no independent address baseline',
                        'No Flash erase/program or complete CPU/graphics restore tested'],
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('log', type=Path)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    report = json.dumps(verify(args.log), ensure_ascii=False, indent=2) + '\n'
    if args.output:
        args.output.write_text(report, encoding='utf-8')
    print(report, end='')
