// SPDX-License-Identifier: GPL-3.0-or-later
#include "core.h"
static uint16_t le16(const uint8_t *p) { return p[0] | (uint16_t)p[1] << 8; }
static uint32_t le32(const uint8_t *p) { return le16(p) | (uint32_t)le16(p + 2) << 16; }

int probe_allowed_control(uint32_t address, uint16_t value) {
    // 仅允许已追踪到的映射／读阵列控制；没有擦除、编程、ID 或 CFI 命令。
    switch (address) {
    case 0x0930eca8u: return value == 0x5354u;
    case 0x0802468au: return value == 0x9413u;
    case 0x08e12728u: return value <= 0x0fffu;
    case 0x08e1272au: return value == 0x8002u || value == 0x8000u;
    case 0x08000000u: return value == 0xffffu || value == 0xf0f0u || value == 0x00ffu;
    default: return 0;
    }
}

int probe_parse_menu(const uint8_t *menu, uint32_t length, ProbeRow *rows, uint32_t *count) {
    if (!menu || !rows || !count || length != 0x4000u) return 0;
    uint32_t end = 0x40000u, n = 0;
    int empty = 0;
    for (uint32_t slot = 0; slot < 32; slot++) {
        const uint8_t *p = menu + 0x0eu + slot * 0x198u;
        uint16_t status = le16(p);
        if (status == 0 || status == 0xffffu) { empty = 1; continue; }
        // 仅接受 Mits512M 的连续目录，拒绝猜测型号或损坏的地址／存档映射。
        uint32_t address = le32(p + 0x10), size = le32(p + 0x14), save = le32(p + 0x18);
        uint16_t selector = le16(p + 6);
        if (empty || address < end || (address & 0x1ffffu) || !size || size > 0x2000000u ||
            (size & 0x1ffffu) || address >= 0x3fc0000u || size > 0x3fc0000u - address ||
            selector != address >> 14 || save != 0x3ff0000u - slot * 0x10000u) return 0;
        rows[n].address = address; rows[n].length = size; rows[n].selector = selector;
        n++; end = address + size;
    }
    if (end > 0x3ff0000u - n * 0x10000u) return 0;
    *count = n;
    return 1;
}

uint32_t probe_crc32(const uint8_t *bytes, uint32_t length) {
    uint32_t crc = 0xffffffffu;
    for (uint32_t i = 0; i < length; i++) {
        crc ^= bytes[i];
        for (unsigned bit = 0; bit < 8; bit++) crc = (crc >> 1) ^ (0xedb88320u & (0u - (crc & 1u)));
    }
    return ~crc;
}
