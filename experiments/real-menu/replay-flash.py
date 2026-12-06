"""在 Unicorn RAM 中执行原厂 Flash helper，记录其真正发出的命令与 DMA 数据。"""
import argparse, hashlib, json, pathlib, struct, sys
parser = argparse.ArgumentParser()
parser.add_argument('--pydeps')
args = parser.parse_args()
if args.pydeps:
    sys.path.insert(0, args.pydeps)
from unicorn import Uc, UC_ARCH_ARM, UC_MODE_ARM, UC_HOOK_CODE, UC_HOOK_MEM_READ, UC_HOOK_MEM_WRITE
from unicorn.arm_const import UC_ARM_REG_R0, UC_ARM_REG_R1, UC_ARM_REG_LR, UC_ARM_REG_PC, UC_ARM_REG_SP, UC_ARM_REG_CPSR

root = pathlib.Path(__file__).resolve().parent
rom = (root / 'output/fixture.gba').read_bytes()
report = json.loads((root / 'output/fixture.json').read_text(encoding='utf8'))
layout = report['layout']
menu = rom[layout['menuOffset']:layout['menuOffset'] + 27376]
# 精确验证仅改了保护判断的五条指令；恢复旧值后仍须匹配原厂完整资源哈希。
original_menu = bytearray(menu)
for offset, original, patched in [(0xcc0, 0xe243cc68, 0xe243cc69), (0xcc4, 0xe25ccf53, 0xe24cc04c),
                                  (0xcc8, 0x01d23ab2, 0xe35c0001), (0xccc, 0x0243cc64, 0x95d230a2),
                                  (0xcd0, 0x025ccf5d, 0x93530074)]:
    assert struct.unpack_from('<I', menu, offset)[0] == patched
    struct.pack_into('<I', original_menu, offset, original)
for offset, original, patched in [(0x06b8, 0xe1a02008, 0xe284200c), (0x1970, 0xe92d4ff0, 0xe12fff1e), (0x21e8, 0xe92d4ff8, 0xe12fff1e),
                                  (0x2758, 0x15c08491, 0xe5c05491), (0x27f0, 0xe3500004, 0xe35000ff),
                                  (0x2824, 0xe3500004, 0xe35000ff)]:
    assert struct.unpack_from('<I', menu, offset)[0] == patched
    struct.pack_into('<I', original_menu, offset, original)
for offset in (0x59fd, 0x5b21):
    assert menu[offset] == 0
    original_menu[offset] = 1
assert hashlib.sha256(original_menu).hexdigest() == '7a3706cb4889611823a016df41dca7307fcaffdce1ec40d08656aae60970ce76'

class NativeFlashReplay:
    def __init__(self, game_base, sector_size, mapping='linear', boot_title='Mits'):
        self.game_base, self.sector_size, self.mapping = game_base, sector_size, mapping
        self.owned_start = game_base + layout['stateOffset']
        self.owned_end = self.owned_start + 0x60000
        # 物理数组仅存在于当前 Python 进程，不存在任何 USB 或设备文件接口。
        self.flash = bytearray([0x69]) * 0x4000000
        self.flash[0xa0:0xa0 + len(boot_title)] = boot_title.encode('ascii')
        self.flash[game_base:game_base + len(rom)] = rom
        self.flash[self.owned_start:self.owned_end] = bytes([0x35]) * 0x60000
        self.mode, self.setup, self.page, self.remaining = 'array', None, None, 0
        self.failure, self.helper = None, None
        self.erases, self.program_pages = [], 0
        self.native_header_guard = False
        self.uc = Uc(UC_ARCH_ARM, UC_MODE_ARM)
        for start, length in [(0x02000000, 0x40000), (0x03000000, 0x8000),
                              (0x04000000, 0x1000), (0x08000000, 0x2000000)]:
            self.uc.mem_map(start, length)
        self.uc.mem_write(0x03000000, menu)
        # 原厂静态全局结构的 ROM 基址字段；其初始化不属于本次 helper 测试。
        self.uc.mem_write(0x03006b04, struct.pack('<I', 0x08000000))
        self.uc.reg_write(UC_ARM_REG_CPSR, 0x1f)
        self.uc.hook_add(UC_HOOK_CODE, self.code)
        self.uc.hook_add(UC_HOOK_MEM_READ, self.read_bus, begin=0x08000000, end=0x09ffffff)
        self.uc.hook_add(UC_HOOK_MEM_READ, self.read_dma, begin=0x040000de, end=0x040000df)
        self.uc.hook_add(UC_HOOK_MEM_WRITE, self.write_bus)

    def reject(self, reason):
        self.failure = reason
        self.uc.emu_stop()

    def physical(self, address):
        # 这是待验证的映射假设；错误的 zero-bank 分支用于负向测试。
        return (self.game_base if self.mapping == 'linear' else 0) + address - 0x08000000

    def code(self, emu, address, size, data):
        if address == 0x03000cd8:
            # 真实 ROM 自己进入停止写入的循环；这里只结束重放，不代替 ROM 拦截。
            self.native_header_guard = True
            return self.reject({'reason': 'observed-rom-boot-header-spin'})
        if address in (0x03000ca8, 0x03000e48):
            start = self.game_base + 2 * emu.reg_read(UC_ARM_REG_R0)
            self.helper = (start, start + 0x20000)

    def bounded(self, start, length):
        if not self.helper or not (self.owned_start <= start and start + length <= self.owned_end and
                                   self.helper[0] <= start and start + length <= self.helper[1]):
            self.reject({'reason': 'erase-or-program-outside-owned-block', 'address': start, 'length': length})
            return False
        return True

    def receive(self, address, value):
        physical = self.physical(address)
        if self.remaining:
            # 进入 0x41 页编程后，后续 128 个半字均为数据，不能误解为命令。
            expected = self.page + (128 - self.remaining) * 2
            if physical != expected or not self.bounded(physical, 2):
                if not self.failure: self.reject({'reason': 'noncontiguous-program-data', 'address': physical})
                return
            old = int.from_bytes(self.flash[physical:physical + 2], 'little')
            self.flash[physical:physical + 2] = (old & value).to_bytes(2, 'little')
            self.remaining -= 1
            if not self.remaining:
                self.mode = 'status'
                self.program_pages += 1
            return
        if value == 0xff:
            self.mode, self.setup = 'array', None
        elif value == 0x50:
            self.mode = 'status'
        elif value == 0x60:
            self.setup = ('unlock', physical)
        elif value == 0x20:
            self.setup = ('erase', physical)
        elif value == 0xd0 and self.setup:
            kind, target = self.setup
            self.setup = None
            if target != physical:
                return self.reject({'reason': 'confirmation-address-changed', 'address': physical})
            if kind == 'erase':
                start = physical // self.sector_size * self.sector_size
                if not self.bounded(start, self.sector_size): return
                self.flash[start:start + self.sector_size] = bytes([255]) * self.sector_size
                self.erases.append({'address': start, 'length': self.sector_size})
            self.mode = 'status'
        elif value == 0x41:
            if physical % 256 or not self.bounded(physical, 256): return
            self.page, self.remaining = physical, 128
        else:
            self.reject({'reason': 'unknown-command', 'address': physical, 'value': value})

    def read_bus(self, emu, access, address, size, value, data):
        if self.mode == 'status':
            payload = (0x80).to_bytes(size, 'little')
        else:
            start = self.physical(address)
            if start < 0 or start + size > len(self.flash):
                return self.reject({'reason': 'read-outside-window', 'address': start})
            payload = bytes(self.flash[start:start + size])
        # 只设置本次总线读数；不改变底层物理数组。
        emu.mem_write(address, payload)

    def read_dma(self, emu, access, address, size, value, data):
        emu.mem_write(0x040000de, bytes(2))

    def write_bus(self, emu, access, address, size, value, data):
        if 0x08000000 <= address < 0x0a000000:
            if size != 2: return self.reject({'reason': 'non-halfword-command'})
            self.receive(address, value)
        elif address == 0x040000de and value & 0x8000:
            source, target = struct.unpack('<II', emu.mem_read(0x040000d4, 8))
            count = struct.unpack('<H', emu.mem_read(0x040000dc, 2))[0]
            if value != 0x8000 or count != 128 or not (0x08000000 <= target < 0x0a000000):
                return self.reject({'reason': 'unsupported-dma'})
            payload = bytes(emu.mem_read(source, count * 2))
            for index in range(count):
                self.receive(target + index * 2, int.from_bytes(payload[index * 2:index * 2 + 2], 'little'))
                if self.failure: break

    def call(self, entry, offset, source=0):
        self.uc.reg_write(UC_ARM_REG_R0, offset // 2)
        self.uc.reg_write(UC_ARM_REG_R1, source)
        self.uc.reg_write(UC_ARM_REG_SP, 0x03007e00)
        self.uc.reg_write(UC_ARM_REG_LR, 0x03007fc0)
        self.uc.emu_start(0x03000000 + entry, 0x03007fc0, count=3000000)
        if not self.failure and self.uc.reg_read(UC_ARM_REG_PC) != 0x03007fc0:
            raise AssertionError('原厂 helper 未返回或超出指令预算')

def scenario(game_base, sector_size, mapping='linear', boot_title='Mits'):
    model = NativeFlashReplay(game_base, sector_size, mapping, boot_title)
    protected_before = hashlib.sha256(model.flash[:model.owned_start] + model.flash[model.owned_end:]).hexdigest()
    snapshot = bytearray()
    for index in range(3):
        payload = bytes((n * 31 + index * 53 + (n >> 8)) & 255 for n in range(0x20000))
        snapshot.extend(payload)
        offset = layout['stateOffset'] + index * 0x20000
        model.call(0xca8, offset)
        if model.failure: break
        model.uc.mem_write(0x02000000, payload)
        model.call(0xe48, offset, 0x02000000)
        if model.failure: break
    protected_after = hashlib.sha256(model.flash[:model.owned_start] + model.flash[model.owned_end:]).hexdigest()
    assert protected_before == protected_after, '快照之外的物理数组发生变化'
    expected_success = sector_size in (0x4000, 0x20000) and mapping == 'linear'
    if expected_success:
        assert not model.failure, model.failure
        assert model.flash[model.owned_start:model.owned_end] == snapshot, '实际命令模型产生的快照不一致'
        assert model.program_pages == 1536
    else:
        assert model.failure, '负向几何／映射假设未被拒绝'
    if mapping == 'zero-bank' and boot_title[:3] in ('Lit', 'Mit'):
        assert model.native_header_guard, '必须由 ROM 内保护拦截，不能只靠模拟器拦截'
        assert not model.erases and not model.program_pages, '保护必须发生在任何擦写之前'
        assert model.failure['reason'] == 'observed-rom-boot-header-spin'
    return {'gameBase': game_base, 'selector': game_base >> 14, 'sectorSizeHypothesis': sector_size,
            'mappingHypothesis': mapping, 'expectedSuccess': expected_success, 'rejection': model.failure,
            'zeroBankBootTitle': boot_title if mapping == 'zero-bank' else None,
            'nativeHeaderGuardObserved': model.native_header_guard,
            'eraseOperations': len(model.erases), 'programPages': model.program_pages,
            'protectedDataPreserved': True, 'snapshotMatched': expected_success, 'hardwareReady': False}

cases = []
for game_base in (0x40000, 0x60000, 0x1000000, 0x3000000):
    for geometry in (0x4000, 0x20000, 0x40000):
        cases.append(scenario(game_base, geometry))
    cases.append(scenario(game_base, 0x20000, 'zero-bank'))
cases.append(scenario(0x40000, 0x20000, 'zero-bank', 'Lite'))
for title in ('Mithras', 'Little', 'Fire', 'Mins'):
    cases.append(scenario(0x40000, 0x20000, 'zero-bank', title))
result = {'factoryHash': report['factoryHash'], 'nativeFlashHelpersExecutedInRam': True,
          'zeroBankMitsAndLiteStoppedByRom': True, 'unsafeGeometryStillStoppedByModel': True,
          'cases': cases, 'hardwareReady': False,
          'limitations': ['窗口到物理数组的线性偏移为假设，未证明实卡控制寄存器的语义',
                          'Flash 状态同步完成，未模拟真实时序、断电、错误状态及保护位',
                          '没有连接设备，没有执行宿主 EXE，也未允许 USB 写入']}
(root / 'output/replay-flash.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps(result, ensure_ascii=True))
