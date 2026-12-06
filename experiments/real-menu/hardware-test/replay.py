"""自制测试 ROM 的启动/普通中断/画面冒烟验证；没有模拟真实 LCD 时序。"""
import json
from pathlib import Path
import struct
import sys
if '--pydeps' in sys.argv:
    sys.path.insert(0, sys.argv[sys.argv.index('--pydeps') + 1])
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_ARM, UC_HOOK_MEM_WRITE, UC_HOOK_MEM_READ
from unicorn.arm_const import *

out = Path(__file__).resolve().parents[1] / 'output/hardware-test'
build = json.loads((out / 'build.json').read_text(encoding='utf8'))
rom = (out / f'ELinkRTSTest-v{build["version"]}.gba').read_bytes()
symbols = {line.split()[2]: int(line.split()[0], 16)
           for line in (out / 'symbols.txt').read_text().splitlines() if len(line.split()) == 3}
assert struct.unpack_from('<I', rom)[0] & 0xff000000 == 0xea000000
assert (sum(rom[0xa0:0xbe]) + 0x19) & 255 == 0
uc = Uc(UC_ARCH_ARM, UC_MODE_ARM)
for address, length in ((0, 0x4000), (0x02000000, 0x40000), (0x03000000, 0x8000),
                         (0x04000000, 0x1000), (0x05000000, 0x1000),
                         (0x06000000, 0x18000), (0x07000000, 0x1000), (0x08000000, 0x2000000)):
    uc.mem_map(address, length)
uc.mem_write(0x08000000, rom)
uc.mem_write(0x04000130, struct.pack('<H', 0x3ff))
uc.reg_write(UC_ARM_REG_CPSR, 0x1f)
uc.reg_write(UC_ARM_REG_SP, 0x03007f00)
ready = []
vcount_reads = 0
page_writes = []


def hardware_read(emu, access, address, size, value, data):
    global vcount_reads
    if address == 0x04000054:
        raise AssertionError('测试程序不能读取只写的 BLDY')
    if address == 0x04000006:
        # 仅供忙等/分段视频内存检查走通，不模拟真实扫描线时序。
        vcount_reads += 1
        emu.mem_write(address, struct.pack('<H', 0 if vcount_reads % 100 == 1 else 160))


def video_write(emu, access, address, size, value, data):
    if 0x05000000 <= address < 0x08000000:
        assert size >= 2, '视频内存不允许按字节写入'
    if address == 0x04000000:
        page_writes.append(value)


uc.hook_add(UC_HOOK_MEM_READ, hardware_read, begin=0x04000000, end=0x040003ff)
uc.hook_add(UC_HOOK_MEM_WRITE, video_write)


def io_write(emu, access, address, size, value, data):
    if address == 0x04000208 and value == 1:
        ready.append(True)
        emu.emu_stop()


hook = uc.hook_add(UC_HOOK_MEM_WRITE, io_write)
uc.emu_start(0x08000000, 0, count=6000000)
assert ready, f'未完成初始化：PC={uc.reg_read(UC_ARM_REG_PC):#x}'
uc.hook_del(hook)
u32 = lambda address: struct.unpack('<I', uc.mem_read(address, 4))[0]
assert u32(0x03007ffc) == 0x08000000 + build['layout']['irqOffset'] + 0x3c
assert u32(0x03007ff4) == symbols['irq_tick']
assert u32(symbols['frames']) == 0
resume = uc.reg_read(UC_ARM_REG_PC)
for address, word in {0x100: 0xe92d500f, 0x104: 0xe28fe02c, 0x108: 0xe59f000c,
                      0x10c: 0xe590f000, 0x11c: 0x03007ffc,
                      0x138: 0xe8bd500f, 0x13c: 0xe25ef004}.items():
    uc.mem_write(address, struct.pack('<I', word))
uc.mem_write(0x04000202, struct.pack('<H', 1))
uc.reg_write(UC_ARM_REG_CPSR, 0x92)
uc.reg_write(UC_ARM_REG_SPSR, 0x1f)
uc.reg_write(UC_ARM_REG_LR, resume + 4)
uc.emu_start(0x100, resume, count=10000)
assert uc.reg_read(UC_ARM_REG_PC) == resume
assert u32(symbols['frames']) == 1
uc.emu_start(resume, 0, count=5000000)
assert u32(symbols['ram_ok']) == 1
assert len(set(bytes(uc.mem_read(0x06000000, 240 * 160 * 2)))) > 2
# 故意破坏一个 EWRAM 哨兵，确认不是为了“变绿”而删掉实际内存检查。
uc.mem_write(0x02001234, b'\x00')
uc.mem_write(symbols['frames'], struct.pack('<I', 2))
uc.emu_start(uc.reg_read(UC_ARM_REG_PC), 0, count=5000000)
assert u32(symbols['ram_ok']) == 0
assert u32(symbols['failed_address']) == 0x02001234
assert u32(symbols['failed_actual']) == 0
assert u32(symbols['failed_expected']) != 0
assert 0x414 in page_writes and 0x404 in page_writes
result = {'patchedSha256': build['patchedSha256'], 'bootToMain': True,
          'nativeIrqAndGameCallbackInstalled': True, 'ordinaryVblankIncrementsCounter': True,
          'ramSentinelsPassBeforeInjectedError': True, 'injectedErrorReportedAtExactAddress': True,
          'writeOnlyBldyReadsRejected': True, 'mode4BothPagesUsed': True, 'bitmapDrawn': True, 'physicalTested': False,
          'limitations': ['IRQ event injected; no real display scanout or Flash erase/program']}
(out / 'replay.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(result))
