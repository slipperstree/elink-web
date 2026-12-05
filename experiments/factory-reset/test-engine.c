// SPDX-License-Identifier: GPL-3.0-or-later
// 通用模式必须接受任何旧内容，仍拒绝错误目标、错误 ID、读回变化和越界擦除。
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "recovery.h"
static uint8_t before[REC_TOTAL], ram[REC_TOTAL], target[REC_SIZE], scratch[REC_TOTAL], corrupt[REC_SIZE];
static unsigned mode, commands, erases, pages, closes, reads, cases, stop_at;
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
 assert(at == 0x20000 || (at < 0x20000 && !(at & 0x3fff)));
 commands++; erases++; *status = 0x80;
 if (mode == 3 || (mode == 9 && erases == stop_at)) return 0;
 unsigned size = at == 0x20000 ? 0x20000 : 0x4000;
 if (mode == 4) { size = 0x40000; at = 0; }
 memset(ram + at, 255, size);
 if (mode == 5) ram[0x40000] ^= 1;
 return 1;
}
static int page(uint32_t at, const uint8_t *bytes, uint16_t *status) {
 assert(!(at & 255) && at <= 0x3ff00); commands++; pages++; *status = 0x80;
 if (mode == 6) return 0;
 for (unsigned i = 0; i < 256; i++) { assert((ram[at + i] & bytes[i]) == bytes[i]); ram[at + i] &= bytes[i]; }
 if (mode == 7) ram[at] ^= 1;
 return 1;
}
static void close_ram(void) { closes++; }
static RecBus bus = {read_ram, identify, erase, page, close_ram, NULL};
static void fixture(unsigned pattern, unsigned next_mode) {
 for (unsigned i = 0; i < REC_TOTAL; i++) before[i] = pattern == 0 ? 0 : pattern == 1 ? 255 : (uint8_t)((i * 73u) ^ (i >> 7) ^ pattern);
 memcpy(ram, before, REC_TOTAL); mode = next_mode; commands = erases = pages = closes = reads = 0;
}
static void check_success(void) {
 RecResult result; assert(rec_run(&bus, before, target, scratch, &result) == REC_OK);
 assert(!memcmp(ram, target, REC_SIZE)); assert(!memcmp(ram + REC_SIZE, before + REC_SIZE, REC_GUARD)); cases++;
}
int main(int argc, char **argv) {
 assert(argc == 2); FILE *file = fopen(argv[1], "rb"); assert(file);
 assert(fread(target, 1, REC_SIZE, file) == REC_SIZE && fgetc(file) == EOF); fclose(file);
 RecResult result;
 for (unsigned pattern = 0; pattern < 4; pattern++) { fixture(pattern, 0); check_success(); assert(erases == 9); }
 for (unsigned at = 0; at < REC_SIZE; at += 0x4000) {
  fixture(2, 0); memcpy(corrupt, target, REC_SIZE); corrupt[at] ^= 1;
  assert(rec_run(&bus, before, corrupt, scratch, &result) == REC_INPUT && !commands); cases++;
 }
 fixture(2, 0); ram[0] ^= 1;
 assert(rec_run(&bus, before, target, scratch, &result) == REC_CHANGED && !commands); cases++;
 for (unsigned i = 1; i <= 8; i++) {
  fixture(2, i); int expected[] = {0, REC_ID, REC_CHANGED, REC_ERASE, REC_SCOPE, REC_SCOPE, REC_PROGRAM, REC_VERIFY, REC_READ};
  assert(rec_run(&bus, before, target, scratch, &result) == expected[i]);
  if (i == 1 || i == 2 || i == 8) assert(!erases && !pages);
  if (i == 3 || i == 4 || i == 5) assert(erases == 1 && !pages);
  assert(closes > 0); cases++;
 }
 // 模拟每个块之前中断；下次启动把当时的数据作为新基线，仍能完成恢复。
 for (stop_at = 1; stop_at <= 9; stop_at++) {
  fixture(2, 9); assert(rec_run(&bus, before, target, scratch, &result) == REC_ERASE); cases++;
  memcpy(before, ram, REC_TOTAL); mode = 0; commands = erases = pages = closes = reads = 0;
  check_success(); assert(erases == 9);
 }
 // 第二次使用同一重置目标，只检查 ID 和数据，不重复消耗擦除次数。
 fixture(2, 0); memcpy(before, target, REC_SIZE); memcpy(ram, before, REC_TOTAL);
 check_success(); assert(!erases && !pages && commands == 1);
 printf("%u factory reset engine scenarios passed; RAM simulation only\n", cases);
 return 0;
}
