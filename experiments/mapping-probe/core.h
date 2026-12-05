// SPDX-License-Identifier: GPL-3.0-or-later
#ifndef ELINK_MAPPING_PROBE_CORE_H
#define ELINK_MAPPING_PROBE_CORE_H
#include <stdint.h>
#include <stddef.h>
typedef struct { uint32_t address, length; uint16_t selector; } ProbeRow;
int probe_allowed_control(uint32_t address, uint16_t value);
int probe_parse_menu(const uint8_t *menu, uint32_t length, ProbeRow *rows, uint32_t *count);
uint32_t probe_crc32(const uint8_t *bytes, uint32_t length);
#endif
