"""执行原厂保存/载入的上层流程；Flash helper 由严格限界的 RAM 替身接管。"""
import hashlib, json, pathlib, runpy, struct
root = pathlib.Path(__file__).resolve().parent
# 复用启动/热键重放得到的 RAM 菜单和寄存器环境，不使用真实卡带或商业 ROM。
context = runpy.run_path(str(root / 'replay.py'), run_name='__main__')
uc, layout = context['uc'], context['layout']
from unicorn import UC_HOOK_CODE, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE, UC_MEM_READ
from unicorn.arm_const import UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_SP, UC_ARM_REG_CPSR

state = 0x08000000 + layout['stateOffset']
end = state + 0x60000
intents = []
stop = 0x03007fc0

def return_to_caller(emu):
    emu.reg_write(UC_ARM_REG_PC, emu.reg_read(UC_ARM_REG_LR))

def intercept(emu, address, size, data):
    if address in (0x030005ac, 0x03000410):
        # 清屏和绘字与保存地址无关，避免把菜单渲染误算为本测试覆盖范围。
        return_to_caller(emu)
    elif address in (0x03000ca8, 0x03000e48):
        target = 0x08000000 + 2 * emu.reg_read(UC_ARM_REG_R0)
        assert target % 0x20000 == 0 and state <= target and target + 0x20000 <= end, f'越界 Flash 意图 {target:#x}'
        operation = 'erase' if address == 0x03000ca8 else 'program'
        source = emu.reg_read(UC_ARM_REG_R1)
        if operation == 'erase':
            payload = bytes([255]) * 0x20000
        else:
            assert source in (0x02000000, 0x02020000), f'未知编程源地址 {source:#x}'
            payload = bytes(emu.mem_read(source, 0x20000))
        # 只是写 Unicorn RAM，既不运行 NOR helper，也没有外部设备接口。
        emu.mem_write(target, payload)
        intents.append({'operation': operation, 'gameOffset': target - 0x08000000, 'length': 0x20000})
        return_to_caller(emu)

def dma_complete(emu, access, address, size, value, data):
    # DMA 在上一个写钩子里同步复制完成，轮询时返回已完成状态。
    emu.mem_write(0x040000de, bytes(2))

uc.hook_add(UC_HOOK_CODE, intercept)
uc.hook_add(UC_HOOK_MEM_READ, dma_complete, begin=0x040000de, end=0x040000df)
uc.mem_map(0x0e010000, 0x10000)

def sram_mirror(emu, access, address, size, value, data):
    # 原厂载入第二窗口时使用 SRAM+0x10000；本重放显式将高地址
    # 映射回当前 64 KiB 窗口，不把这个模拟假设当成 ELink 实测结论。
    target = 0x0e000000 + address - 0x0e010000
    if access == UC_MEM_READ:
        emu.mem_write(address, bytes(emu.mem_read(target, size)))
    else:
        emu.mem_write(target, value.to_bytes(size, 'little'))

uc.hook_add(UC_HOOK_MEM_READ | UC_HOOK_MEM_WRITE, sram_mirror, begin=0x0e010000, end=0x0e01ffff)

# 使用非全零数据检查逐字节往返，而不是只验证几个寄存器或空白快照。
ewram = bytes((i * 29 + (i >> 10)) & 255 for i in range(0x40000))
bank0 = bytearray((i * 13 + 7) & 255 for i in range(0x10000))
bank1 = bytes((i * 19 + 11) & 255 for i in range(0x10000))
bank0[4] = 2  # 原厂读取该字段，决定是否需要恢复第二个窗口。
context['banks'][0][:] = bank0
context['banks'][1][:] = bank1
uc.mem_write(0x0e000000, bytes(context['banks'][context['bank']]))
uc.mem_write(0x02000000, ewram)
before_rom = bytes(uc.mem_read(0x08000000, len(context['rom'])))
uc.reg_write(UC_ARM_REG_CPSR, 0x1f)
uc.reg_write(UC_ARM_REG_SP, 0x03007e00)
uc.reg_write(UC_ARM_REG_LR, stop)
uc.emu_start(0x03000f80, stop, count=3000000)
assert uc.reg_read(UC_ARM_REG_PC) == stop, '保存流程未返回'
assert bytes(uc.mem_read(0x02000000, 0x40000)) == ewram, '保存后临时 EWRAM 未恢复'
assert bytes(uc.mem_read(state, 0x40000)) == ewram, 'EWRAM 快照不匹配'
assert bytes(uc.mem_read(state + 0x40000, 0x20000)) == bytes(bank0) + bank1, 'SRAM 快照不匹配'
after_rom = bytes(uc.mem_read(0x08000000, len(context['rom'])))
assert before_rom[:layout['stateOffset']] == after_rom[:layout['stateOffset']], '快照前的代码区域被修改'
assert before_rom[layout['stateOffset'] + 0x60000:] == after_rom[layout['stateOffset'] + 0x60000:], '快照后的区域被修改'

# 破坏工作 RAM，再执行原厂载入上层流程；在其跳转恢复入口之前停止。
uc.mem_write(0x02000000, bytes([0xa5]) * 0x40000)
context['banks'][0][:] = bytes([0x5a]) * 0x10000
context['banks'][1][:] = bytes([0xc3]) * 0x10000
uc.mem_write(0x0e000000, bytes(context['banks'][context['bank']]))
resume = struct.unpack('<I', uc.mem_read(0x03007ff4, 4))[0]
uc.reg_write(UC_ARM_REG_SP, 0x03007e00)
uc.emu_start(0x030010c4, resume, count=3000000)
assert uc.reg_read(UC_ARM_REG_PC) == resume, '载入流程未回到恢复入口'
assert bytes(uc.mem_read(0x02000000, 0x40000)) == ewram, '载入 EWRAM 不匹配'
assert bytes(uc.mem_read(0x0e000000, 0x10000)) == bytes(bank0), '第一个 SRAM 窗口未恢复'
assert bytes(context['banks'][1]) == bank1, '第二个 SRAM 窗口未恢复'
assert [x['gameOffset'] for x in intents] == [layout['stateOffset'] + offset for offset in (0, 0, 0x20000, 0x20000, 0x40000, 0x40000)]
result = {'ewramRoundTrip': True, 'bothSramWindowsRoundTrip': True, 'codeOutsideStatePreserved': True,
          'stateHash': hashlib.sha256(ewram + bytes(bank0) + bank1).hexdigest(), 'intents': intents,
          'nativeFlashHelpersExecuted': False, 'hardwareReady': False,
          'limitations': ['Flash helper 为受限 RAM 替身，不验证真实擦除几何和地址映射',
                          'SRAM 高地址按当前 64 KiB 窗口镜像建模',
                          '未执行最后的 CPU/图像状态恢复', '只测试自制 ROM 的 model 3 资源']}
(root / 'output/replay-save.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps(result, ensure_ascii=True))
