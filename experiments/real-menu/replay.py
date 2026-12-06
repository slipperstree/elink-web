"""原厂 ARM 启动/热键的受控 RAM 重放，不执行 Flash 擦除或编程。"""
import argparse, hashlib, json, pathlib, struct, sys
parser = argparse.ArgumentParser()
parser.add_argument('--pydeps', help='已安装 Unicorn 的本地 Python 包目录')
args = parser.parse_args()
if args.pydeps:
    sys.path.insert(0, args.pydeps)
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_ARM, UC_HOOK_CODE, UC_HOOK_INTR, UC_HOOK_MEM_WRITE, UC_HOOK_MEM_READ, UC_HOOK_MEM_INVALID
from unicorn.arm_const import UC_ARM_REG_PC, UC_ARM_REG_SP, UC_ARM_REG_CPSR

root = pathlib.Path(__file__).resolve().parent
rom = (root / 'output/fixture.gba').read_bytes()
report = json.loads((root / 'output/fixture.json').read_text(encoding='utf8'))
layout = report['layout']
uc = Uc(UC_ARCH_ARM, UC_MODE_ARM)
for start, size in [(0x02000000, 0x40000), (0x03000000, 0x8000),
                    (0x04000000, 0x1000), (0x05000000, 0x1000),
                    (0x06000000, 0x18000), (0x07000000, 0x1000),
                    (0x08000000, 0x2000000), (0x0e000000, 0x10000),
                    (0x02040000, 0x1000)]:
    uc.mem_map(start, size)
uc.mem_write(0x08000000, rom)
uc.reg_write(UC_ARM_REG_CPSR, 0x1f)
uc.reg_write(UC_ARM_REG_SP, 0x03007d00)
uc.emu_start(0x08000000, 0x080000c0, count=5000)
assert uc.reg_read(UC_ARM_REG_PC) == 0x080000c0, '启动未回到原游戏入口'
irq = struct.unpack('<I', uc.mem_read(0x03007ffc, 4))[0]
assert irq == 0x08000000 + layout['irqOffset'] + 0x3c, '原厂 IRQ 未正确安装'

# 空闲按键应将中断转发给原游戏，不能误入菜单。
uc.mem_write(0x03007ff4, struct.pack('<I', 0x08000120))
uc.mem_write(0x04000130, struct.pack('<H', 0x3ff))
uc.reg_write(UC_ARM_REG_CPSR, 0x12)
uc.reg_write(UC_ARM_REG_SP, 0x03007d00)
uc.emu_start(irq, 0x08000120, count=5000)
assert uc.reg_read(UC_ARM_REG_PC) == 0x08000120, '空闲中断未转发'

# SRAM 窗口只用两个 RAM 数组模拟；真实硬件位义与映射仍未验证。
banks = [bytearray(0x10000), bytearray(0x10000)]
bank = 0
controls = []
def writes(emu, access, address, size, value, data):
    global bank
    if address == 0x040000de and value & 0x8000:
        # Unicorn 不模拟 GBA DMA；这里只实现当前路径使用的立即半字复制。
        source, target = struct.unpack('<II', emu.mem_read(0x040000d4, 8))
        count = struct.unpack('<H', emu.mem_read(0x040000dc, 2))[0] or 0x10000
        assert value == 0x8000, '尚未实现的 DMA 模式'
        try:
            emu.mem_write(target, bytes(emu.mem_read(source, count * 2)))
        except Exception as error:
            raise RuntimeError(f'DMA 范围异常 PC={emu.reg_read(UC_ARM_REG_PC):#x}, source={source:#x}, target={target:#x}, length={count * 2:#x}') from error
    elif address == 0x08e1272a:
        # ARM 立即数 #128,#24 是旋转编码，实际值为 0x8000，而非 0x80。
        # 两个控制值来自原厂指令的实测重放，不外推到其它型号。
        assert value in (0x8002, 0x8000), f'未知窗口控制值 {value:#x}'
        banks[bank][:] = emu.mem_read(0x0e000000, 0x10000)
        bank = int(value == 0x8000)
        emu.mem_write(0x0e000000, bytes(banks[bank]))
        controls.append(value)
    # 到达菜单前只允许原厂窗口控制和读阵列复位；不接受 NOR 擦除/编程。
    elif 0x08000000 <= address < 0x0a000000:
        if address in (0x0930eca8, 0x0802468a):
            assert value in (0x5354, 0x9413)
        else:
            assert address == 0x08000000 and value in (0xffff, 0xf0f0, 0xff), f'意外的 Flash 命令 {address:#x}: {value:#x}'

def interrupt(emu, number, data):
    # 此路径的 BIOS RegisterRamReset(8) 仅清理显示内存；此重放关注控制流，
    # 不声称验证 BIOS 或完整图像/音频恢复，因此明确将它建模为空操作。
    assert number == 2, f'未知异常 {number}'

def instruction(emu, address, size, data):
    # 菜单在 RAM 中的入口即本次重放终点，绝不执行菜单内的保存/载入函数。
    if address == 0x03000000:
        emu.emu_stop()

def invalid_memory(emu, access, address, size, value, data):
    raise RuntimeError(f'未映射访问 PC={emu.reg_read(UC_ARM_REG_PC):#x}, address={address:#x}, size={size}, access={access}')

def mirror_read(emu, access, address, size, value, data):
    # 压缩例程在结束判断之前有一次超出 256 KiB 的前瞻读取。
    # 将该页按 EWRAM 镜像处理，不扩大真正的状态快照或允许未知地址。
    emu.mem_write(address, bytes(emu.mem_read(0x02000000 + address - 0x02040000, size)))

uc.hook_add(UC_HOOK_MEM_WRITE, writes)
uc.hook_add(UC_HOOK_INTR, interrupt)
uc.hook_add(UC_HOOK_CODE, instruction)
uc.hook_add(UC_HOOK_MEM_INVALID, invalid_memory)
uc.hook_add(UC_HOOK_MEM_READ, mirror_read, begin=0x02040000, end=0x02040fff)
uc.mem_write(0x04000130, struct.pack('<H', 0xf7))
uc.reg_write(UC_ARM_REG_CPSR, 0x12)
uc.reg_write(UC_ARM_REG_SP, 0x03007d00)
if 'prepare_hotkey' in globals():
    # 完整恢复回放在此植入可核对的游戏状态；普通启动回放仍走原入口。
    hotkey_start = prepare_hotkey(globals())
else:
    hotkey_start = irq
try:
    uc.emu_start(hotkey_start, 0, count=3000000)
except Exception:
    print(f'IRQ replay stopped at PC={uc.reg_read(UC_ARM_REG_PC):#x}, controls={controls}', flush=True)
    raise
assert uc.reg_read(UC_ARM_REG_PC) == 0x03000000, '热键未进入原厂菜单 RAM 入口'
assert bytes(uc.mem_read(0x03000000, 0x100)) == rom[layout['menuOffset']:layout['menuOffset'] + 0x100]
assert bytes(uc.mem_read(0x03000cc0, 20)) == rom[layout['menuOffset'] + 0xcc0:layout['menuOffset'] + 0xcd4]
result = {'factoryHash': report['factoryHash'], 'fixtureHash': hashlib.sha256(rom).hexdigest(),
          'startupToGame': True, 'idleIrqForwarded': True, 'hotkeyToMenu': True,
          'menuBytesMatched': True, 'runtimeBootGuardCopied': True, 'windowControlValues': controls,
          'flashEraseOrProgramExecuted': False, 'hardwareReady': False,
          'limitations': ['BIOS 显示复位建模为空操作', 'SRAM 窗口为 RAM 数组假设', 'EWRAM 前瞻读取按镜像建模', '未运行保存/载入和真实硬件']}
(root / 'output/replay.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps(result, ensure_ascii=True))
