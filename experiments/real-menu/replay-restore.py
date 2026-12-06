"""执行原厂恢复尾段及等价 BIOS IRQ 返回；全程仅操作 Unicorn 内存。"""
import json
import pathlib
import runpy
import struct
import sys

if '--pydeps' in sys.argv:
    sys.path.insert(0, sys.argv[sys.argv.index('--pydeps') + 1])
from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE, UC_MEM_READ
from unicorn.arm_const import *

root = pathlib.Path(__file__).resolve().parent
thumb_source = '--thumb-source' in sys.argv
if thumb_source:
    sys.argv.remove('--thumb-source')
regs = [UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3,
        UC_ARM_REG_R4, UC_ARM_REG_R5, UC_ARM_REG_R6, UC_ARM_REG_R7,
        UC_ARM_REG_R8, UC_ARM_REG_R9, UC_ARM_REG_R10, UC_ARM_REG_R11,
        UC_ARM_REG_R12, UC_ARM_REG_SP, UC_ARM_REG_LR]
case = {'phase': 'enter', 'expected': None}


def pattern(length, salt):
    # 分块重复但非全零：让 RLE 可压缩，也让地址错位/遗漏恢复很容易暴露。
    return bytes(((i // (4 if thumb_source else 32)) * 17 + salt) & 255 for i in range(length))


def cpu_snapshot(uc):
    cpsr = uc.reg_read(UC_ARM_REG_CPSR)
    uc.reg_write(UC_ARM_REG_CPSR, 0x1f)
    result = {'system': [uc.reg_read(r) for r in regs]}
    for mode in (0x11, 0x13, 0x17, 0x1b):
        uc.reg_write(UC_ARM_REG_CPSR, mode)
        indices = regs[8:14] if mode == 0x11 else [UC_ARM_REG_SP]
        result[hex(mode)] = [uc.reg_read(r) for r in indices]
    uc.reg_write(UC_ARM_REG_CPSR, cpsr)
    result['cpsr'] = cpsr
    return result


def seed_game(ctx, salt, thumb=False):
    uc = ctx['uc']
    game_cpsr = 0xa000001f | (0x20 if thumb else 0)
    # 游戏数据必须在按热键之前写入；不能事后伪造备份上下文来证明恢复。
    for address, length in ((0x02000000, 0x40000), (0x03000000, 0x8000),
                            (0x05000000, 0x400), (0x06000000, 0x18000), (0x07000000, 0x400)):
        uc.mem_write(address, pattern(length, salt + (address >> 24)))
    irq = 0x08000000 + ctx['layout']['irqOffset'] + 0x3c
    uc.mem_write(0x03007ffc, struct.pack('<I', irq))
    uc.mem_write(0x03007ff4, struct.pack('<I', 0x08000120))
    # 只设置稳定、可读的显示寄存器；只读 VCOUNT/动态 DISPSTAT 不做逐位比较。
    uc.mem_write(0x04000000, bytes(0x400))
    display = {0x00: 0x1043, 0x04: 0x8, 0x08: 0x1c00, 0x0a: 0x1d01,
               0x0c: 0x1e02, 0x0e: 0x1f03, 0x48: 0x1234, 0x4a: 0x2345,
               0x50: 0x0841, 0x52: 0x0808}
    for offset, value in display.items():
        uc.mem_write(0x04000000 + offset, struct.pack('<H', value ^ (salt & 3)))
    # 只写寄存器的总线读值不是先前写入值；在备份中放入毒值，禁止恢复器读取它。
    uc.mem_write(0x04000054, struct.pack('<H', 0xbeef ^ salt))
    uc.mem_write(0x04000130, struct.pack('<H', 0xf7))
    uc.mem_write(0x04000200, struct.pack('<H', 1))
    uc.mem_write(0x04000208, struct.pack('<H', 1))
    for mode in (0x11, 0x13, 0x17, 0x1b):
        uc.reg_write(UC_ARM_REG_CPSR, mode)
        if mode == 0x11:
            for i, reg in enumerate(regs[8:13]):
                uc.reg_write(reg, 0xf1000000 + i * 0x101 + salt)
        uc.reg_write(UC_ARM_REG_SP, 0x03007000 - (mode - 0x10) * 0x100)
    uc.reg_write(UC_ARM_REG_CPSR, game_cpsr)
    for i, reg in enumerate(regs):
        uc.reg_write(reg, 0x10203040 + i * 0x010101 + salt)
    uc.reg_write(UC_ARM_REG_SP, 0x03007800)
    uc.reg_write(UC_ARM_REG_LR, 0x08000201 if thumb else 0x08000200)
    case['return_pc'] = 0x080000c0
    case['expected'] = {
        'cpu': cpu_snapshot(uc),
        'regions': {address: bytes(uc.mem_read(address, length)) for address, length in
                    ((0x02000000, 0x40000), (0x03000000, 0x8000),
                     (0x05000000, 0x400), (0x06000000, 0x18000), (0x07000000, 0x400))},
        'display': {o: bytes(uc.mem_read(0x04000000 + o, 2)) for o in display},
    }
    # 显式模拟异常进入；下面的小 BIOS 桥只实现 IRQ 调用/返回协议，无原厂 BIOS 文件。
    uc.reg_write(UC_ARM_REG_CPSR, 0x92)
    uc.reg_write(UC_ARM_REG_SPSR, game_cpsr)
    uc.reg_write(UC_ARM_REG_SP, 0x03007d00)
    uc.reg_write(UC_ARM_REG_LR, case['return_pc'] + 4)


def prepare_hotkey(ctx):
    def reject_write_only_read(emu, access, address, size, value, data):
        raise AssertionError('BLDY is write-only; CPU read must not be treated as saved brightness')
    ctx['uc'].hook_add(UC_HOOK_MEM_READ, reject_write_only_read, begin=0x04000054, end=0x04000055)
    ctx['uc'].mem_map(0, 0x4000)
    # push {r0-r3,ip,lr}; 设置 BIOS 返回地址；调用 03007FFC；pop; subs pc,lr,#4。
    for address, word in {0x100: 0xe92d500f, 0x104: 0xe28fe02c,
                          0x108: 0xe59f000c, 0x10c: 0xe590f000,
                          0x11c: 0x03007ffc, 0x138: 0xe8bd500f,
                          0x13c: 0xe25ef004}.items():
        ctx['uc'].mem_write(address, struct.pack('<I', word))
    seed_game(ctx, 7, thumb=thumb_source)
    return 0x100


ctx = runpy.run_path(str(root / 'replay.py'), run_name='__main__',
                     init_globals={'prepare_hotkey': prepare_hotkey})
uc, layout = ctx['uc'], ctx['layout']
live = ctx['writes'].__globals__
compressed_windows = (bytes(uc.mem_read(0x0e000000, 16)) if live['bank'] == 0 else live['banks'][0])[4]
assert compressed_windows == (2 if thumb_source else 1), compressed_windows
state = 0x08000000 + layout['stateOffset']
intents = []


def intercept(emu, address, size, data):
    if address == case['return_pc']:
        emu.emu_stop()
    elif address in (0x030005ac, 0x03000410):
        # 跳过菜单绘制和提示，不跳过任何游戏状态保存/恢复指令。
        emu.reg_write(UC_ARM_REG_PC, emu.reg_read(UC_ARM_REG_LR))
    elif address in (0x03000ca8, 0x03000e48):
        target = 0x08000000 + 2 * emu.reg_read(UC_ARM_REG_R0)
        assert target % 0x20000 == 0 and state <= target < state + 0x60000
        payload = bytes([255]) * 0x20000
        operation = 'erase'
        if address == 0x03000e48:
            operation = 'program'
            source = emu.reg_read(UC_ARM_REG_R1)
            assert source in (0x02000000, 0x02020000)
            payload = bytes(emu.mem_read(source, 0x20000))
        emu.mem_write(target, payload)
        intents.append((operation, target - 0x08000000))
        emu.reg_write(UC_ARM_REG_PC, emu.reg_read(UC_ARM_REG_LR))


def dma_complete(emu, access, address, size, value, data):
    emu.mem_write(0x040000de, bytes(2))


uc.hook_add(UC_HOOK_CODE, intercept)
uc.hook_add(UC_HOOK_MEM_READ, dma_complete, begin=0x040000de, end=0x040000df)
uc.mem_map(0x0e010000, 0x10000)


def mirror_sram(emu, access, address, size, value, data):
    target = address - 0x10000
    if access == UC_MEM_READ:
        emu.mem_write(address, bytes(emu.mem_read(target, size)))
    else:
        emu.mem_write(target, value.to_bytes(size, 'little'))


uc.hook_add(UC_HOOK_MEM_READ | UC_HOOK_MEM_WRITE, mirror_sram,
            begin=0x0e010000, end=0x0e01ffff)


def restore(entry):
    uc.emu_start(entry, 0, count=5000000)
    assert uc.reg_read(UC_ARM_REG_PC) == case['return_pc'], hex(uc.reg_read(UC_ARM_REG_PC))
    expected = case['expected']
    actual_cpu = cpu_snapshot(uc)
    assert actual_cpu == expected['cpu'], (actual_cpu, expected['cpu'])
    comparisons = {}
    for address, before in expected['regions'].items():
        after = bytes(uc.mem_read(address, len(before)))
        differences = [i for i, (a, b) in enumerate(zip(before, after)) if a != b]
        # 原厂先在这里写入 11 个寄存器 + 4 个 DMA 控制字，再压缩 EWRAM。
        # 因而这 52 字节是原厂保留工作区，不能伪称游戏可任意使用全部 256 KiB。
        if address == 0x02000000:
            differences = [i for i in differences if not 0x3e2a0 <= i < 0x3e2d4]
        # 本回放 IRQ SP=03007D00，BIOS 帧及压缩函数栈共占用下面 60 字节。
        if address == 0x03000000:
            differences = [i for i in differences if not 0x7cc4 <= i < 0x7d00]
        assert not differences, (hex(address), len(differences), [hex(i) for i in differences[:16]])
        comparisons[hex(address)] = True
    for offset, before in expected['display'].items():
        assert bytes(uc.mem_read(0x04000000 + offset, 2)) == before, hex(offset)
    return {'cpuRegisters': True, 'cpsrIncludingThumbAndFlags': True,
            'bankedRegistersSavedByFactory': True, 'memoryRegions': comparisons,
            'displayRegisters': len(expected['display'])}


original = case['expected']
# 必须走真正的“保存并返回游戏”包装：它在 SAVE 后切回 SRAM 0，不能直接跳恢复入口。
uc.reg_write(UC_ARM_REG_CPSR, 0x1f)
uc.reg_write(UC_ARM_REG_SP, 0x03007e00)
first = restore(0x03001094)
# 第二次进入菜单时使用不同游戏状态；LOAD 必须恢复第一次保存的快照，而非刚退出的状态。
seed_game(ctx, 41, thumb=not thumb_source)
uc.emu_start(0x100, 0, count=4000000)
assert uc.reg_read(UC_ARM_REG_PC) == 0x03000000
case['expected'] = original
uc.reg_write(UC_ARM_REG_CPSR, 0x1f)
uc.reg_write(UC_ARM_REG_SP, 0x03007e00)
second = restore(0x030010c4)
assert intents == [(operation, layout['stateOffset'] + delta)
                   for delta in (0, 0x20000, 0x40000) for operation in ('erase', 'program')]
result = {'sourceInstructionSet': 'Thumb' if thumb_source else 'ARM',
          'factoryHash': ctx['report']['factoryHash'], 'fixtureHash': ctx['result']['fixtureHash'],
          'compressedSramWindows': compressed_windows,
          'writeOnlyBldyCpuReadRejected': True,
          'excludedGameMemoryRanges': [{'address': '0x0203e2a0', 'length': 52, 'reason': 'factory register workspace'},
                                       {'address': '0x03007cc4', 'length': 60, 'reason': 'configured BIOS/native IRQ stack'}],
          'saveThenResume': first, 'differentStateThenLoad': second,
          'flashIntents': intents, 'hardwareReady': False,
          'limitations': ['BIOS IRQ calling convention modeled; no physical BIOS or scanline timing',
                          'Flash helpers bounded RAM stubs; SRAM windows modeled',
                          'No live audio FIFO, timer phase or DMA scheduler',
                          'Other exception-mode LR/SPSR are not saved by the factory path',
                          'IWRAM IRQ stack 03007CC4..03007CFF excluded; callback slots compared',
                          'Factory reserves EWRAM 0203E2A0..0203E2D3 (52 bytes); original game bytes there are not restored']}
(root / ('output/replay-restore-thumb.json' if thumb_source else 'output/replay-restore-arm.json')).write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(result))
