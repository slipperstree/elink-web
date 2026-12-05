"""对 NDS 实际链接的控制／读取函数进行 RAM 重放，审核所有 Slot-2 访问。"""
import argparse, hashlib, json, pathlib, struct, sys
parser = argparse.ArgumentParser(); parser.add_argument('--pydeps'); args = parser.parse_args()
if args.pydeps: sys.path.insert(0, args.pydeps)
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_ARM, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE
from unicorn.arm_const import UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_LR, UC_ARM_REG_SP, UC_ARM_REG_CPSR, UC_ARM_REG_PC, UC_CPU_ARM_946
root = pathlib.Path(__file__).resolve().parent
elf = (root / 'build/arm9.elf').read_bytes()
uc = Uc(UC_ARCH_ARM, UC_MODE_ARM)
uc.ctl_set_cpu_model(UC_CPU_ARM_946)
uc.mem_map(0x02000000, 0x1000000)
mapped = set(range(0x02000000, 0x03000000, 4096))
phoff = struct.unpack_from('<I', elf, 28)[0]; phsize, phcount = struct.unpack_from('<HH', elf, 42)
for i in range(phcount):
    kind, offset, address, _, size, memsize, _, _ = struct.unpack_from('<8I', elf, phoff + i * phsize)
    if kind != 1: continue
    for page in range(address & ~4095, (address + memsize + 4095) & ~4095, 4096):
        if page not in mapped: uc.mem_map(page, 4096); mapped.add(page)
    uc.mem_write(address, elf[offset:offset + size])
uc.mem_map(0x04000000, 0x1000); uc.mem_map(0x08000000, 0x2000000)
symbols = {}
for row in (root / 'build/arm9.symbols').read_text().splitlines():
    parts = row.split()
    if len(parts) == 3: symbols[parts[2]] = int(parts[0], 16)
writes, reads = [], []
def allowed(address, value):
    return ((address == 0x0930eca8 and value == 0x5354) or (address == 0x0802468a and value == 0x9413) or
            (address == 0x08e12728 and value <= 0xfff) or (address == 0x08e1272a and value in (0x8002, 0x8000)) or
            (address == 0x08000000 and value in (0xffff, 0xf0f0, 0xff)))
def write(emu, access, address, size, value, data):
    assert size == 2 and allowed(address, value), (hex(address), size, hex(value))
    writes.append({'address': address, 'value': value})
def read(emu, access, address, size, value, data): reads.append((address, size))
uc.hook_add(UC_HOOK_MEM_WRITE, write, begin=0x08000000, end=0x09ffffff)
uc.hook_add(UC_HOOK_MEM_READ, read, begin=0x08000000, end=0x09ffffff)
def call(name, *values):
    for reg, value in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2), values): uc.reg_write(reg, value)
    uc.reg_write(UC_ARM_REG_CPSR, 0x1f); uc.reg_write(UC_ARM_REG_SP, 0x02ffe000); uc.reg_write(UC_ARM_REG_LR, 0x02fff000)
    try:
        uc.emu_start(symbols[name], 0x02fff000, count=100000)
    except Exception:
        pc = uc.reg_read(UC_ARM_REG_PC)
        print(f'controlled replay stopped PC={pc:#x}, bytes={bytes(uc.mem_read(pc, 4)).hex()}', flush=True)
        raise
    assert uc.reg_read(UC_ARM_REG_PC) == 0x02fff000
    return uc.reg_read(UC_ARM_REG_R0)
cases = []
for selector, mode in [(s, m) for s in (0, 0x10, 0x18, 0x400, 0xc00, 0xfff) for m in (0x8002, 0x8000)] + [(0x1000, 0x8002), (0x10, 0)]:
    writes.clear(); reads.clear(); uc.mem_write(0x04000208, struct.pack('<I', 1))
    accepted = selector <= 0xfff and mode in (0x8002, 0x8000)
    assert bool(call('probe_select', selector, mode)) == accepted
    expected = []
    if accepted:
        for address, value in ((0x08e12728, selector), (0x08e1272a, mode)):
            expected += [{'address': 0x0930eca8, 'value': 0x5354}, {'address': 0x0802468a, 'value': 0x9413}] * 2
            expected += [{'address': address, 'value': value}] + [{'address': 0x08000000, 'value': v} for v in (0xffff, 0xf0f0, 0xff)]
    assert writes == expected and not reads
    assert struct.unpack('<I', uc.mem_read(0x04000208, 4))[0] == 1
    cases.append({'selector': selector, 'mode': mode, 'accepted': accepted, 'cartStores': len(writes)})
writes.clear(); reads.clear()
sample = bytes(i & 255 for i in range(256)); uc.mem_write(0x08000200, sample)
assert call('probe_read', 0x200, 0x020f0000, 256) == 1
assert bytes(uc.mem_read(0x020f0000, 256)) == sample and not writes and len(reads) == 128
for offset, length in ((1, 256), (0, 255), (0x2000000, 2), (0x1fffffe, 4)):
    reads.clear(); assert call('probe_read', offset, 0x020f0000, length) == 0 and not reads
result = {'linkedElfSha256': hashlib.sha256(elf).hexdigest(), 'cases': cases,
          'allSlot2StoresMatchedWhitelist': True, 'readsUseHalfwordsAndRejectOutOfRange': True,
          'interruptEnableRestored': True, 'physicalHardwareAccessed': False,
          'limitations': ['ARM 指令在 Unicorn 中执行，不代表实卡映射和 MPU 的实机验证']}
(root / 'hardware-audit.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps(result, ensure_ascii=True))
