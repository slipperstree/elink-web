"""重放实际链接 ARM 函数；卡带空间仅是 Unicorn RAM，不访问任何设备。"""
import argparse
import hashlib
import json
import pathlib
import struct
import sys

parser = argparse.ArgumentParser()
parser.add_argument('--pydeps')
parser.add_argument('--factory', action='store_true', help='验证完整引导重置版的扩展白名单')
parser.add_argument('--diagnostic', action='store_true', help='仅验证没有擦写入口的映射检查版')
parser.add_argument('--artifact-root', help='实际 ELF 与报告所在目录')
parser.add_argument('--build-dir', default='build', help='相对 artifact-root 的 ELF 目录')
args = parser.parse_args()
if args.pydeps:
    sys.path.insert(0, args.pydeps)
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_ARM, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE
from unicorn.arm_const import UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_SP, UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_CPSR, UC_CPU_ARM_946

root = pathlib.Path(args.artifact_root).resolve() if args.artifact_root else pathlib.Path(__file__).resolve().parent
elf = (root / args.build_dir / 'arm9.elf').read_bytes()
u = Uc(UC_ARCH_ARM, UC_MODE_ARM)
u.ctl_set_cpu_model(UC_CPU_ARM_946)
u.mem_map(0x02000000, 0x1000000)
mapped = set(range(0x02000000, 0x03000000, 4096))
phoff, = struct.unpack_from('<I', elf, 28)
phsize, phcount = struct.unpack_from('<HH', elf, 42)
for index in range(phcount):
    kind, offset, address, _, size, memory, _, _ = struct.unpack_from('<8I', elf, phoff + index * phsize)
    if kind != 1:
        continue
    for page in range(address & ~4095, (address + memory + 4095) & ~4095, 4096):
        if page not in mapped:
            u.mem_map(page, 4096)
            mapped.add(page)
    u.mem_write(address, elf[offset:offset + size])
u.mem_map(0x04000000, 4096)
u.mem_map(0x08000000, 0x2000000)
symbols = {}
for line in (root / args.build_dir / 'arm9.symbols').read_text().splitlines():
    parts = line.split()
    if len(parts) == 3:
        symbols[parts[2]] = int(parts[0], 16)
writes, reads, cases = [], [], []
state = {}

def reset(status=0x80):
    writes.clear()
    reads.clear()
    state.clear()
    state.update(identifier=False, payload=0, status=status)
    u.mem_write(0x04000208, struct.pack('<I', 1))

def write(emu, access, address, size, value, data):
    assert size == 2
    writes.append((address, value))
    if state['payload']:
        state['payload'] -= 1
    elif value == 0x41:
        state['payload'] = 128
    elif address == 0x08000000 and value == 0x90:
        state['identifier'] = True
    elif value in (0x50, 0xff):
        state['identifier'] = False

def read(emu, access, address, size, value, data):
    assert size == 2
    reads.append(address)
    answer = (0x1c if address == 0x08000000 else 0xfa) if state['identifier'] else state['status']
    emu.mem_write(address, struct.pack('<H', answer))

u.hook_add(UC_HOOK_MEM_WRITE, write, begin=0x08000000, end=0x09ffffff)
u.hook_add(UC_HOOK_MEM_READ, read, begin=0x08000000, end=0x09ffffff)

def call(name, *args):
    for register, value in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2), args):
        u.reg_write(register, value)
    u.reg_write(UC_ARM_REG_CPSR, 0x1f)
    u.reg_write(UC_ARM_REG_SP, 0x02ffe000)
    u.reg_write(UC_ARM_REG_LR, 0x02fff000)
    u.emu_start(symbols[name], 0x02fff000, count=200000)
    assert u.reg_read(UC_ARM_REG_PC) == 0x02fff000, name
    assert struct.unpack('<I', u.mem_read(0x04000208, 4))[0] == 1
    return u.reg_read(UC_ARM_REG_R0)

reset()
assert call('rec_hw_identify', 0x02f00000, 0x02f00002) == 1
expected = [(0x0930eca8, 0x5354), (0x0802468a, 0x9413)] * 2
expected += [(0x08e12728, 0)] + [(0x08000000, v) for v in (0xffff, 0xf0f0, 0xff, 0x90, 0x50, 0xff)]
assert writes == expected and reads == [0x08000000, 0x08000002] * 2
assert bytes(u.mem_read(0x02f00000, 4)) == bytes([0x1c, 0, 0xfa, 0])
cases.append({'operation': 'identify', 'stores': len(writes)})
if args.diagnostic:
    assert not any(name in symbols for name in ('rec_run', 'rec_hw_erase', 'rec_hw_page'))
    for maker, device in ((0, 0x02f00002), (0x02f00000, 0)):
        reset()
        assert call('rec_hw_identify', maker, device) == 0 and not writes and not reads
        cases.append({'operation': 'identify', 'null_argument_rejected': True})
    result = {'linked_elf_sha256': hashlib.sha256(elf).hexdigest(), 'cases': cases,
              'case_count': len(cases), 'exact_halfword_commands_matched': True,
              'erase_program_entry_points_absent': True, 'physical_hardware_accessed': False,
              'limitation': '只验证映射/识别命令代码，不证明实卡映射或断电保持行为'}
    (root / 'diagnostic-hardware-audit.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=True))
    sys.exit(0)
for offset in [0x20000, 0, 0x4000, 0x8000, 0xc000, 1, 0x10000, 0x1c000, 0x40000, 0xffffffff] + ([0x14000, 0x18000, 0x3c000] if args.factory else []):
    reset()
    valid = (offset == 0x20000 or (offset < 0x20000 and offset % 0x4000 == 0)) if args.factory else offset in (0x20000, 0, 0x4000, 0x8000, 0xc000)
    assert bool(call('rec_hw_erase', offset, 0x02f00100)) == valid
    assert writes == ([(0x08000000 + offset, v) for v in (0x50, 0x60, 0xd0, 0x20, 0xd0, 0x50, 0xff)] if valid else [])
    assert reads == ([0x08000000 + offset] if valid else [])
    cases.append({'operation': 'erase', 'offset': offset, 'accepted': valid, 'stores': len(writes)})
payload = bytes(index & 255 for index in range(256))
u.mem_write(0x02f01000, payload)
for offset in [0, 0x100, 0xff00, 0x20000, 0x3ff00, 1, 0x10000, 0x1ff00, 0x40000, 0xffffffff]:
    reset()
    valid = offset < 0x40000 and offset % 256 == 0 if args.factory else offset in (0, 0x100, 0xff00, 0x20000, 0x3ff00)
    assert bool(call('rec_hw_page', offset, 0x02f01000, 0x02f00100)) == valid
    expected = []
    if valid:
        address = 0x08000000 + offset
        expected = [(address, 0x41)] + [(address + i, struct.unpack_from('<H', payload, i)[0]) for i in range(0, 256, 2)] + [(address, 0x50), (address, 0xff)]
    assert writes == expected
    assert reads == ([0x08000000 + offset] if valid else [])
    cases.append({'operation': 'program', 'offset': offset, 'accepted': valid, 'stores': len(writes)})
for name, args in [('rec_hw_identify', (0, 0x02f00002)), ('rec_hw_erase', (0, 0)), ('rec_hw_page', (0, 0, 0x02f00100)), ('rec_hw_page', (0, 0x02f01000, 0))]:
    reset()
    assert call(name, *args) == 0 and not writes and not reads
    cases.append({'operation': name, 'null_argument_rejected': True})
for status in (0xa0, 0xffff):
    reset(status)
    assert call('rec_hw_erase', 0x20000, 0x02f00100) == 0
    assert len(writes) == 7
    cases.append({'operation': 'erase_status_failure', 'status': status})
result = {'linked_elf_sha256': hashlib.sha256(elf).hexdigest(), 'cases': cases,
          'case_count': len(cases), 'exact_halfword_commands_matched': True,
          'interrupts_restored': True, 'physical_hardware_accessed': False,
          'limitation': '仅验证编译后的 ARM 指令及地址白名单，不验证实卡响应和擦除几何'}
(root / 'hardware-audit.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(result, ensure_ascii=True))
