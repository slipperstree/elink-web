// SPDX-License-Identifier: GPL-3.0-or-later
#include <nds.h>
#include "recovery.h"
void slot2_guard(void);
static void wr(uint32_t address, uint16_t value) {
 *(volatile uint16_t *)address = value; __asm__ volatile("" ::: "memory");
}
static uint16_t rd(uint32_t address) { return *(const volatile uint16_t *)address; }
static void writable(void) {
 uint32_t permissions;
 __asm__ volatile("mrc p15,0,%0,c5,c0,2" : "=r"(permissions));
 permissions = (permissions & ~0xf000u) | 0x3000u;
 __asm__ volatile("mcr p15,0,%0,c5,c0,2" :: "r"(permissions) : "memory");
}
void rec_hw_close(void) {
 // 退出所有状态/识别模式后恢复 MPU 只读保护，不自动重启 GBA 引导。
 writable(); wr(0x08000000u, 0x0050u); wr(0x08000000u, 0x00ffu); slot2_guard();
}
int rec_hw_identify(uint16_t *maker, uint16_t *device) {
 if (!maker || !device) return 0;
 writable(); uint32_t irq = REG_IME; REG_IME = 0;
 // 与已使用过的 Restore64 相同的 SHOW3 AA10 零地址映射序列。
 wr(0x0930eca8u, 0x5354u); wr(0x0802468au, 0x9413u);
 wr(0x0930eca8u, 0x5354u); wr(0x0802468au, 0x9413u);
 wr(0x08e12728u, 0);
 wr(0x08000000u, 0xffffu); wr(0x08000000u, 0xf0f0u);
 for (volatile unsigned i = 0; i < 32; i++) {}
 wr(0x08000000u, 0x00ffu);
 for (volatile unsigned i = 0; i < 32; i++) {}
 wr(0x08000000u, 0x0090u);
 for (volatile unsigned i = 0; i < 32; i++) {}
 *maker = rd(0x08000000u); *device = rd(0x08000002u);
 uint16_t maker2 = rd(0x08000000u), device2 = rd(0x08000002u);
 rec_hw_close(); REG_IME = irq;
 return *maker == maker2 && *device == device2;
}
#ifndef REC_DIAGNOSTIC_ONLY
static int wait_ready(uint32_t address, uint16_t *status, unsigned remaining) {
 uint16_t value;
 do { value = rd(address); if (value & 0x0080u) break; } while (--remaining);
 *status = value;
 int ok = remaining && value == 0x0080u;
 wr(address, 0x0050u); wr(address, 0x00ffu);
 return ok;
}
int rec_hw_erase(uint32_t offset, uint16_t *status) {
 // 固定白名单：菜单 128 KiB 扇区及引导前四个 16 KiB 扇区。
#ifdef REC_FACTORY_RESET
 // 重置版另允许引导后四个小扇区，仍不允许任何游戏/存档区擦除命令。
 if (!status || !(offset == 0x20000u || (offset < 0x20000u && !(offset & 0x3fffu)))) return 0;
#else
 if (!status || !(offset == 0x20000u || offset == 0 || offset == 0x4000u || offset == 0x8000u || offset == 0xc000u)) return 0;
#endif
 writable(); uint32_t address = 0x08000000u + offset, irq = REG_IME; REG_IME = 0;
 // 原厂及 FlashGBX 配置：解锁块 60/D0，然后擦除 20/D0。
 wr(address, 0x0050u); wr(address, 0x0060u); wr(address, 0x00d0u);
 wr(address, 0x0020u); wr(address, 0x00d0u);
 REG_IME = irq;
 int ok = wait_ready(address, status, 20000000u); slot2_guard(); return ok;
}
int rec_hw_page(uint32_t offset, const uint8_t *bytes, uint16_t *status) {
 // 不给调用者任意写入范围；重置版仅扩展到完整引导，仍禁止游戏区编程。
#ifdef REC_FACTORY_RESET
 if (!bytes || !status || (offset & 255u) || offset >= REC_SIZE) return 0;
#else
 if (!bytes || !status || (offset & 255u) || !((offset < 0x10000u) || (offset >= 0x20000u && offset <= 0x3ff00u))) return 0;
#endif
 writable(); uint32_t address = 0x08000000u + offset, irq = REG_IME; REG_IME = 0;
 wr(address, 0x0041u);
 for (unsigned i = 0; i < REC_PAGE; i += 2) wr(address + i, bytes[i] | ((uint16_t)bytes[i + 1] << 8));
 REG_IME = irq;
 int ok = wait_ready(address, status, 2000000u); slot2_guard(); return ok;
}
#endif
