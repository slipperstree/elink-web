// SPDX-License-Identifier: GPL-3.0-or-later
// 使用真实事故备份作为 RAM 模拟输入；不包含任何操作系统设备接口。
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "recovery.h"
static uint8_t before[REC_TOTAL], target[REC_SIZE], ram[REC_TOTAL], scratch[REC_TOTAL], corrupt[REC_TOTAL];
static unsigned commands, erases, pages, closes, reads, mode;
static int read_ram(uint32_t at, uint8_t *bytes, uint32_t size) {
 assert(at <= REC_TOTAL && size <= REC_TOTAL - at); reads++;
 if (mode == 8 && reads == 2) return 0;
 memcpy(bytes, ram + at, size); return 1;
}
static int identify(uint16_t *maker, uint16_t *device) {
 commands++; *maker = mode == 1 ? 0xffff : 0x1c; *device = 0xfa;
 if (mode == 2) ram[0x10000] ^= 1;
 return 1;
}
static int erase(uint32_t at, uint16_t *status) {
 unsigned size = at == 0x20000 ? 0x20000 : 0x4000;
 assert(at == 0x20000 || at == 0 || at == 0x4000 || at == 0x8000 || at == 0xc000);
 commands++; erases++; *status = 0x80;
 if (mode == 3) return 0;
 if (mode == 4) size = 0x40000;
 if (mode == 4) at = 0;
 memset(ram + at, 255, size);
 if (mode == 5) ram[0x40000] ^= 1;
 return 1;
}
static int page(uint32_t at, const uint8_t *data, uint16_t *status) {
 assert(!(at & 255u) && (at < 0x10000 || (at >= 0x20000 && at <= 0x3ff00)));
 commands++; pages++; *status = 0x80;
 if (mode == 6) return 0;
 for (unsigned i = 0; i < 256; i++) { assert((ram[at + i] & data[i]) == data[i]); ram[at + i] &= data[i]; }
 if (mode == 7) ram[at] ^= 1;
 return 1;
}
static void close_ram(void) { closes++; }
static RecBus bus = {read_ram, identify, erase, page, close_ram, NULL};
static void reset(unsigned next_mode) {
 memcpy(ram, before, REC_TOTAL); commands = erases = pages = closes = reads = 0; mode = next_mode;
}
static void load(const char *name, uint8_t *data, size_t size) {
 FILE *file = fopen(name, "rb"); assert(file); assert(fread(data, 1, size, file) == size); assert(fgetc(file) == EOF); fclose(file);
}
int main(int argc, char **argv) {
 assert(argc == 3); load(argv[1], before, REC_TOTAL); load(argv[2], target, REC_SIZE);
 RecResult result;
 reset(0); assert(rec_run(&bus, before, target, scratch, &result) == REC_OK);
 assert(erases == 5 && result.erases == 5 && pages > 0);
 assert(!memcmp(ram, target, REC_SIZE)); assert(!memcmp(ram + REC_SIZE, before + REC_SIZE, REC_GUARD));
 assert(!memcmp(ram + 0x10000, before + 0x10000, 0x10000));
 printf("success: 5 erases, %u verified pages\n", pages);
 // 篡改引导、菜单、保护区或目标的任意抽样位，均须在控制命令前被哈希门槛拒绝。
 const unsigned positions[] = {0, 0xffff, 0x10000, 0x1ffff, 0x20000, 0x3ffff, 0x40000, 0x5ffff};
 for (unsigned i = 0; i < sizeof(positions) / sizeof(positions[0]); i++) {
  reset(0); memcpy(corrupt, before, REC_TOTAL); corrupt[positions[i]] ^= 1;
  assert(rec_run(&bus, corrupt, target, scratch, &result) == REC_INPUT); assert(!commands);
 }
 for (unsigned at = 0; at < REC_SIZE; at += 0x4000) {
  reset(0); memcpy(corrupt, target, REC_SIZE); corrupt[at] ^= 1;
  assert(rec_run(&bus, before, corrupt, scratch, &result) == REC_INPUT); assert(!commands);
 }
 reset(0); ram[0] ^= 1; assert(rec_run(&bus, before, target, scratch, &result) == REC_CHANGED); assert(!commands);
 for (unsigned i = 1; i <= 8; i++) {
  reset(i); int expected[] = {0, REC_ID, REC_CHANGED, REC_ERASE, REC_SCOPE, REC_SCOPE, REC_PROGRAM, REC_VERIFY, REC_READ};
  assert(rec_run(&bus, before, target, scratch, &result) == expected[i]);
  if (i == 1 || i == 2 || i == 8) assert(!erases && !pages);
  if (i == 3 || i == 4 || i == 5) assert(erases == 1 && !pages);
  assert(closes > 0);
 }
 reset(0); RecBus invalid = bus; invalid.page = NULL;
 assert(rec_run(&invalid, before, target, scratch, &result) == REC_INPUT); assert(!commands);
 assert(rec_run(&bus, before, target, (uint8_t *)before, &result) == REC_INPUT); assert(!commands);
 assert(rec_run(&bus, before, target, scratch, NULL) == REC_INPUT); assert(!commands);
 puts("37 engine scenarios passed; simulated RAM only, no physical device validation");
 return 0;
}
