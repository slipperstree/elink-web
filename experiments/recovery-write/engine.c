// SPDX-License-Identifier: GPL-3.0-or-later
#include <string.h>
#include "core.h"
#include "recovery.h"
#include "assets.h"

int rec_validate(const uint8_t *before, const uint8_t *target) {
 char hash[65];
 if (!before || !target) return REC_INPUT;
 // 事故版绑定原始快照；重置版接受任意稳定的损坏数据，但仍核对固定目标。
#ifndef REC_FACTORY_RESET
 hash_hex(before, REC_TOTAL, hash);
 if (strcmp(hash, REC_BEFORE_HASH)) return REC_INPUT;
#endif
 hash_hex(target, REC_SIZE, hash);
 if (strcmp(hash, REC_TARGET_HASH)) return REC_INPUT;
 return REC_OK;
}
#ifndef REC_DIAGNOSTIC_ONLY
static int finish(const RecBus *bus, RecResult *result, unsigned code) {
 bus->close(); result->code = code; return (int)code;
}
int rec_run(const RecBus *bus, const uint8_t *before, const uint8_t *target, uint8_t *expected, RecResult *r) {
 if (!r) return REC_INPUT;
 memset(r, 0, sizeof(*r));
 if (!bus || !bus->read || !bus->identify || !bus->erase || !bus->page || !bus->close || !before || !target || !expected || expected == before || expected == target) {
  r->code = REC_INPUT; return REC_INPUT;
 }
 int code = rec_validate(before, target);
 if (code) { r->code = (unsigned)code; return code; }
 // 在任何控制命令前再次读取；准备阶段之后发生变化就不操作卡带。
 if (!bus->read(0, expected, REC_TOTAL)) { r->code = REC_READ; return REC_READ; }
 if (memcmp(expected, before, REC_TOTAL)) { r->code = REC_CHANGED; return REC_CHANGED; }
 if (!bus->identify(&r->maker, &r->device) || r->maker != 0x001c || r->device != 0x00fa) return finish(bus, r, REC_ID);
 if (!bus->read(0, expected, REC_TOTAL)) return finish(bus, r, REC_READ);
 if (memcmp(expected, before, REC_TOTAL)) return finish(bus, r, REC_CHANGED);
#ifdef REC_FACTORY_RESET
 // 已经是同一空菜单和完整正常引导时，只核验，不重复擦除以减少磨损。
 if (!memcmp(before, target, REC_SIZE)) return finish(bus, r, REC_OK);
#endif

 // 先处理菜单；重置版最后写含入口的第一个小扇区，减少中断时进入半修复引导的机会。
#ifdef REC_FACTORY_RESET
 const uint32_t starts[] = {0x20000u, 0x1c000u, 0x18000u, 0x14000u, 0x10000u, 0xc000u, 0x8000u, 0x4000u, 0};
 const uint32_t lengths[] = {0x20000u, 0x4000u, 0x4000u, 0x4000u, 0x4000u, 0x4000u, 0x4000u, 0x4000u, 0x4000u};
#else
 const uint32_t starts[] = {0x20000u, 0, 0x4000u, 0x8000u, 0xc000u};
 const uint32_t lengths[] = {0x20000u, 0x4000u, 0x4000u, 0x4000u, 0x4000u};
#endif
 for (unsigned block = 0; block < REC_BLOCK_COUNT; block++) {
  uint32_t start = starts[block], length = lengths[block];
  r->offset = start;
  if (bus->progress) bus->progress(block, start);
  r->erases++;
  if (!bus->erase(start, &r->status)) return finish(bus, r, REC_ERASE);
  // 每个擦除后核对完整 384 KiB：该块必须全 FF，其余部分必须保持预期。
  // 这里只是事后检测；若实际扇区比配置更大，可能已经改变邻接数据，必须停止并保留备份。
  memset(expected + start, 0xff, length);
  uint8_t page[REC_PAGE];
  for (uint32_t at = 0; at < REC_TOTAL; at += REC_PAGE) {
   if (!bus->read(at, page, REC_PAGE)) return finish(bus, r, REC_READ);
   if (memcmp(page, expected + at, REC_PAGE)) return finish(bus, r, REC_SCOPE);
  }
  for (uint32_t at = start; at < start + length; at += REC_PAGE) {
   r->offset = at;
   if (!memcmp(expected + at, target + at, REC_PAGE)) continue;
   r->pages++;
   if (!bus->page(at, target + at, &r->status)) return finish(bus, r, REC_PROGRAM);
   if (!bus->read(at, page, REC_PAGE)) return finish(bus, r, REC_READ);
   if (memcmp(page, target + at, REC_PAGE)) return finish(bus, r, REC_VERIFY);
   memcpy(expected + at, target + at, REC_PAGE);
  }
 }
 bus->close();
 // 最终两遍检查整个目标及邻接保护区；重置版包含完整 128 KiB 引导。
 uint8_t page[REC_PAGE];
 for (unsigned pass = 0; pass < 2; pass++) for (uint32_t at = 0; at < REC_TOTAL; at += REC_PAGE) {
  if (!bus->read(at, page, REC_PAGE)) return finish(bus, r, REC_READ);
  const uint8_t *wanted = at < REC_SIZE ? target + at : before + at;
  if (memcmp(page, wanted, REC_PAGE)) return finish(bus, r, REC_VERIFY);
 }
 r->code = REC_OK; return REC_OK;
}
#endif
