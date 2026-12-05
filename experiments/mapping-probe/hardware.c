// SPDX-License-Identifier: GPL-3.0-or-later
#include <nds.h>
#include "core.h"

static void permissions(int writable) {
    uint32_t value;
    // NTR MPU 区域 3 覆盖 Slot-2。关闭缓存、写缓冲和指令执行权限。
    __asm__ volatile("mrc p15,0,%0,c5,c0,2" : "=r"(value));
    value = (value & ~0xf000u) | (writable ? 0x3000u : 0x6000u);
    __asm__ volatile("mcr p15,0,%0,c5,c0,2" :: "r"(value) : "memory");
    __asm__ volatile("mrc p15,0,%0,c5,c0,3" : "=r"(value)); value &= ~0xf000u;
    __asm__ volatile("mcr p15,0,%0,c5,c0,3" :: "r"(value) : "memory");
    __asm__ volatile("mrc p15,0,%0,c2,c0,0" : "=r"(value)); value &= ~8u;
    __asm__ volatile("mcr p15,0,%0,c2,c0,0" :: "r"(value) : "memory");
    __asm__ volatile("mrc p15,0,%0,c2,c0,1" : "=r"(value)); value &= ~8u;
    __asm__ volatile("mcr p15,0,%0,c2,c0,1" :: "r"(value) : "memory");
    __asm__ volatile("mrc p15,0,%0,c3,c0,0" : "=r"(value)); value &= ~8u;
    __asm__ volatile("mcr p15,0,%0,c3,c0,0" :: "r"(value) : "memory");
    value = 0;
    __asm__ volatile("mcr p15,0,%0,c7,c10,4" :: "r"(value) : "memory");
}

void probe_guard(void) { permissions(0); }

__attribute__((noinline)) static int control_store(uint32_t address, uint16_t value) {
    if (!probe_allowed_control(address, value)) return 0;
    // 本程序唯一向卡带发送半字写入的位置，受上述地址＋数值白名单约束。
    *(volatile uint16_t *)address = value;
    __asm__ volatile("" ::: "memory");
    return 1;
}

static int select_register(uint32_t address, uint16_t value) {
    int ok = control_store(0x0930eca8u, 0x5354u) && control_store(0x0802468au, 0x9413u) &&
             control_store(0x0930eca8u, 0x5354u) && control_store(0x0802468au, 0x9413u) &&
             control_store(address, value) && control_store(0x08000000u, 0xffffu) &&
             control_store(0x08000000u, 0xf0f0u);
    for (volatile unsigned wait = 0; wait < 32; wait++) {}
    ok = control_store(0x08000000u, 0x00ffu) && ok;
    for (volatile unsigned wait = 0; wait < 32; wait++) {}
    return ok;
}

int probe_select(uint16_t selector, uint16_t mode) {
    if (selector > 0x0fffu || (mode != 0x8002u && mode != 0x8000u)) return 0;
    uint32_t interrupts = REG_IME; REG_IME = 0;
    permissions(1);
    // 分别执行原厂启动菜单的 0x28 选择、Real 菜单的 0x2A 选择。
    int ok = select_register(0x08e12728u, selector) && select_register(0x08e1272au, mode);
    permissions(0); REG_IME = interrupts;
    return ok;
}

int probe_read(uint32_t offset, uint8_t *bytes, uint32_t length) {
    if (!bytes || !length || (length & 1u) || (offset & 1u) || offset >= 0x2000000u || length > 0x2000000u - offset) return 0;
    const volatile uint16_t *source = (const volatile uint16_t *)(0x08000000u + offset);
    for (uint32_t i = 0; i < length; i += 2) {
        uint16_t value = *source++; bytes[i] = (uint8_t)value; bytes[i + 1] = (uint8_t)(value >> 8);
    }
    return 1;
}
