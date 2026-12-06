"""执行原生菜单分派与禁用入口，确认没有数据时不会进入解析或写入流程。"""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import sys
parser = argparse.ArgumentParser()
parser.add_argument('--pydeps')
args = parser.parse_args()
if args.pydeps:
    sys.path.insert(0, args.pydeps)
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_ARM, UC_HOOK_MEM_WRITE, UC_HOOK_CODE
from unicorn.arm_const import *
root = Path(__file__).resolve().parent
report = json.loads((root / 'output/fixture.json').read_text(encoding='utf8'))
rom = (root / 'output/fixture.gba').read_bytes()
layout = report['layout']
menu = rom[layout['menuOffset']:layout['menuOffset'] + 27376]
results = []
for slot, forced in [(4, False), (5, False), (4, True), (5, True)]:
    uc = Uc(UC_ARCH_ARM, UC_MODE_ARM)
    uc.mem_map(0x03000000, 0x8000)
    uc.mem_write(0x03000000, menu)
    uc.mem_write(0x03006af6, bytes([slot]))
    if forced:
        uc.mem_write(0x0300556c + slot * 0x124 + 1, b'\x01')
    uc.reg_write(UC_ARM_REG_CPSR, 0x1f)
    uc.reg_write(UC_ARM_REG_SP, 0x03007d00)
    uc.reg_write(UC_ARM_REG_R4, 0x03006af4)
    uc.reg_write(UC_ARM_REG_R6, 0x0300556c)
    writes = []
    uc.hook_add(UC_HOOK_MEM_WRITE, lambda e, a, address, size, value, d: writes.append(address))
    uc.emu_start(0x03002850, 0x03002874, count=100)
    assert uc.reg_read(UC_ARM_REG_PC) == 0x03002874
    assert uc.reg_read(UC_ARM_REG_SP) == 0x03007d00
    assert writes == [], writes
    results.append({'slot': slot, 'forcedEnabledFlag': forced, 'returnedToMainDispatch': True,
                    'cpuWrites': 0, 'romOrSramMapped': False})
for entry, end in [(0x27f0, 0x2808), (0x2824, 0x2838)]:
    uc.reg_write(UC_ARM_REG_R0, 4)
    writes.clear()
    uc.emu_start(0x03000000 + entry, 0x03000000 + end, count=10)
    assert uc.reg_read(UC_ARM_REG_PC) == 0x03000000 + end and writes == []
for flags in (0x1f, 0x4000001f):
    uc.reg_write(UC_ARM_REG_CPSR, flags)
    uc.reg_write(UC_ARM_REG_R0, 0x0300556c)
    uc.reg_write(UC_ARM_REG_R5, 0)
    uc.mem_write(0x030059fd, b'\x01')
    uc.emu_start(0x03002758, 0x03002760, count=10)
    assert bytes(uc.mem_read(0x030059fd, 1)) == b'\x00'
labels = []
def draw_intercept(emu, address, size, data):
    if address == 0x03000410:
        labels.append(emu.reg_read(UC_ARM_REG_R2))
        emu.reg_write(UC_ARM_REG_PC, emu.reg_read(UC_ARM_REG_LR))
uc.hook_add(UC_HOOK_CODE, draw_intercept)
for slot in (4, 5):
    row = 0x0300556c + slot * 0x124
    uc.reg_write(UC_ARM_REG_R4, row)
    uc.reg_write(UC_ARM_REG_R8, 0x03000000)  # 旧的通用“金手指已关闭”位图，不应再使用。
    uc.emu_start(0x030006a4, 0x030006c4, count=100)
    assert labels[-1] == row + 12, (slot, labels)
result = {'factoryHash': report['factoryHash'], 'fixtureHash': hashlib.sha256(rom).hexdigest(),
          'disabledMenuDispatchCases': results, 'leftRightCannotReenable': True,
          'startupDisablesRegardlessOfPriorFlags': True, 'disabledRowsUseTheirOwnLabels': True, 'hardwareReady': False}
(root / 'output/replay-capabilities.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(result))
