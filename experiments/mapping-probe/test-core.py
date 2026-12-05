"""重放实际编译的 ARM 检查函数；只访问模拟 RAM，不调用硬件函数。"""
import argparse, binascii, hashlib, json, pathlib, struct, sys
parser = argparse.ArgumentParser(); parser.add_argument('--pydeps'); args = parser.parse_args()
if args.pydeps: sys.path.insert(0, args.pydeps)
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_ARM
from unicorn.arm_const import UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3, UC_ARM_REG_LR, UC_ARM_REG_SP, UC_ARM_REG_CPSR, UC_ARM_REG_PC
root = pathlib.Path(__file__).resolve().parent
elf = (root / 'build/core-test.elf').read_bytes()
assert elf[:6] == b'\x7fELF\x01\x01'
uc = Uc(UC_ARCH_ARM, UC_MODE_ARM)
phoff = struct.unpack_from('<I', elf, 28)[0]
phsize, phcount = struct.unpack_from('<HH', elf, 42)
mapped = set()
for i in range(phcount):
    kind, offset, address, _, size, memsize, _, _ = struct.unpack_from('<8I', elf, phoff + i * phsize)
    if kind != 1: continue
    for page in range(address & ~4095, (address + memsize + 4095) & ~4095, 4096):
        if page not in mapped: uc.mem_map(page, 4096); mapped.add(page)
    uc.mem_write(address, elf[offset:offset + size])
uc.mem_map(0x02000000, 0x100000)
symbols = {}
for row in (root / 'build/core-test.symbols').read_text().splitlines():
    fields = row.split()
    if len(fields) == 3: symbols[fields[2]] = int(fields[0], 16)
def call(name, *values):
    for reg, value in zip((UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3), values): uc.reg_write(reg, value)
    uc.reg_write(UC_ARM_REG_CPSR, 0x1f); uc.reg_write(UC_ARM_REG_SP, 0x020fe000); uc.reg_write(UC_ARM_REG_LR, 0x020ff000)
    uc.emu_start(symbols[name], 0x020ff000, count=3000000)
    assert uc.reg_read(UC_ARM_REG_PC) == 0x020ff000
    return uc.reg_read(UC_ARM_REG_R0)
checks = 0
for address in (0, 0x08000000, 0x0802468a, 0x08e12728, 0x08e1272a, 0x0930eca8, 0x08000002, 0x08e12726):
    for value in (0, 0x10, 0x20, 0x41, 0x50, 0x60, 0x90, 0x98, 0xd0, 0xff, 0xfff, 0x1000, 0x5354, 0x8000, 0x8002, 0x9413, 0xf0f0, 0xffff):
        expected = ((address == 0x08000000 and value in (0xffff, 0xf0f0, 0xff)) or
                    (address == 0x0802468a and value == 0x9413) or
                    (address == 0x08e12728 and value <= 0xfff) or
                    (address == 0x08e1272a and value in (0x8000, 0x8002)) or
                    (address == 0x0930eca8 and value == 0x5354))
        assert bool(call('probe_allowed_control', address, value)) == expected, (address, value)
        checks += 1
def directory(rows):
    data = bytearray(0x4000)
    for slot, (address, length) in enumerate(rows):
        offset = 0xe + slot * 0x198
        struct.pack_into('<H', data, offset, 1); struct.pack_into('<H', data, offset + 6, address >> 14)
        struct.pack_into('<III', data, offset + 0x10, address, length, 0x3ff0000 - slot * 0x10000)
    return data
def parse(data, length=0x4000):
    uc.mem_write(0x02010000, bytes(data))
    return call('probe_parse_menu', 0x02010000, length, 0x02020000, 0x02030000)
valid = directory([(0x40000, 0x100000), (0x140000, 0x80000)])
assert parse(valid) == 1
assert struct.unpack('<I', uc.mem_read(0x02030000, 4))[0] == 2
assert struct.unpack('<IIH', uc.mem_read(0x0202000c, 10)) == (0x140000, 0x80000, 0x50)
assert parse(valid, 0x330e) == 0
bad_cases = []
for offset, value in [(0xe + 6, 0), (0xe + 0x18, 0), (0xe + 0x14, 0xffffffff), (0xe + 0x10, 0xffff0000)]:
    bad = valid.copy(); struct.pack_into('<I', bad, offset, value); bad_cases.append(bad)
bad_cases.append(directory([(0x40000, 0x100000), (0x60000, 0x20000)]))
gap = valid.copy(); struct.pack_into('<H', gap, 0xe, 0); bad_cases.append(gap)
for data in bad_cases: assert parse(data) == 0
tail_rows = [(0x40000, 0x2000000)]
for i in range(1, 31): tail_rows.append((tail_rows[-1][0] + tail_rows[-1][1], 0x20000))
last = tail_rows[-1][0] + tail_rows[-1][1]; tail_rows.append((last, 0x3fc0000 - last))
assert parse(directory(tail_rows)) == 0, '未保护 32 个普通存档槽的尾部空间'
uc.mem_write(0x02040000, b'123456789')
assert call('probe_crc32', 0x02040000, 9) == binascii.crc32(b'123456789') == 0xcbf43926
nds = (root / 'output/ELinkRTSAddressCheck.nds').read_bytes()
for offset in (0x20, 0x30):
    file_offset, entry, ram, size = struct.unpack_from('<4I', nds, offset)
    assert size > 0 and file_offset + size <= len(nds) and ram <= entry < ram + size
assembly = (root / 'build/arm9.asm').read_text()
start = assembly.index('<control_store>:')
body = assembly[start:assembly.find('\n\n', start)]
assert 'probe_allowed_control' in body and 'strh' in body
result = {'compiledWhitelistCases': checks, 'menuValidAndInvalidCases': 9, 'crc32KnownVector': True,
          'ndsSectionsWithinFile': True, 'cartStoreCallsWhitelist': True,
          'ndsSha256': hashlib.sha256(nds).hexdigest(), 'ndsBytes': len(nds),
          'physicalHardwareAccessed': False, 'limitations': ['未在实机运行', '仅审核应用的白名单写入口，未审计整套 SDK/DLDI']}
(root / 'test-result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps(result, ensure_ascii=True))
