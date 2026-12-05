// SPDX-License-Identifier: GPL-3.0-or-later
#include <nds.h>
#include <nds/arm9/dldi.h>
#include <fat.h>
#include <stdio.h>
#include <stdarg.h>
#include <stdint.h>
#include <string.h>
#include <errno.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>
#include "core.h"
#include "recovery.h"
#include "assets.h"
void slot2_guard(void);
uint32_t slot2_permissions(void);
void slot2_timing(void);
int slot2_read(uint32_t, uint8_t *, uint32_t);
static uint8_t before[REC_TOTAL] __attribute__((aligned(32)));
static uint8_t scratch[REC_TOTAL] __attribute__((aligned(32)));
static PrintConsole top, bottom;
static char directory[80], logpath[112];
static FILE *logfile;
static int log_failed, prepared, attempted;
static void stop(void) { for (;;) swiWaitForVBlank(); }
static int durable_close(FILE *file) {
 int ok = fflush(file) == 0;
 if (fsync(fileno(file))) ok = 0;
 if (fclose(file)) ok = 0;
 return ok;
}
static void close_log(void) {
 if (logfile) { if (!durable_close(logfile)) log_failed = 1; logfile = NULL; }
}
static void say(const char *format, ...) {
 char row[256]; va_list args; va_start(args, format); vsnprintf(row, sizeof(row), format, args); va_end(args);
 consoleSelect(&bottom); printf("%s\n", row);
 if (logfile && (fprintf(logfile, "%s\n", row) < 0 || fflush(logfile) || fsync(fileno(logfile)))) log_failed = 1;
}
static void screen(const char *message) {
 consoleSelect(&top); consoleClear();
#ifdef REC_DIAGNOSTIC_ONLY
 printf("ELink Mapping Check v0.2\nMits512M / ELink 1 ONLY\nNO FLASH ERASE / PROGRAM\n\n");
 printf("A: backup visible window,\nselect ZERO, read ID,\nbackup ZERO-mapped window.\n\nUSB MUST be disconnected\n\n");
 printf("%s\n\n", message);
 printf("Save mapcheckNNNN directory.\nNo write confirmation exists.\nPower off when complete.\n");
#else
#ifdef REC_FACTORY_RESET
 printf("ELink Factory Reset v0.1\nMits512M / ELink 1 ONLY\nERASES GAME LIST / SAVE MAP\n\n");
 printf("Restores full 128KiB boot\nResets 128KiB menu\nID must be 001C / 00FA\nUSB MUST be disconnected\n\n");
#else
 printf("ELink Incident Recovery v0.1\nEXPERIMENTAL - ERASE + WRITE\nOnly this 2026-12-06 snapshot\n\n");
 printf("Changes: menu + first 64KiB\nID must be 001C / 00FA\nUSB MUST be disconnected\n\n");
#endif
 printf("A: backup + ID + data checks\nRelease all buttons, then\nhold L+R+START 2 seconds.\nB: disarm BEFORE writing\n\n");
 printf("%s\n\n", message);
 printf("Do NOT power off while writing.\nNo cancel after erase begins.\nOne attempt per program boot.\n");
#endif
 consoleSelect(&bottom);
}
static int verify_file(const char *path, const uint8_t *expected, uint32_t length) {
 FILE *file = fopen(path, "rb"); if (!file) return 0;
 uint8_t chunk[1024]; int ok = 1;
 for (uint32_t offset = 0; offset < length; offset += sizeof(chunk)) {
  unsigned count = length - offset; if (count > sizeof(chunk)) count = sizeof(chunk);
  if (fread(chunk, 1, count, file) != count || memcmp(chunk, expected + offset, count)) { ok = 0; break; }
 }
 if (ok && fgetc(file) != EOF) ok = 0;
 if (ferror(file)) ok = 0;
 if (fclose(file)) ok = 0;
 return ok;
}
static int save(const char *name, const uint8_t *data, uint32_t length) {
 char path[128], part[136], hash[65];
 snprintf(path, sizeof(path), "%s/%s", directory, name); snprintf(part, sizeof(part), "%s.part", path);
 int fd = open(part, O_WRONLY | O_CREAT | O_EXCL, 0666); if (fd < 0) return 0;
 FILE *file = fdopen(fd, "wb"); if (!file) { close(fd); return 0; }
 int ok = fwrite(data, 1, length, file) == length;
 if (!durable_close(file)) ok = 0;
 if (ok) ok = verify_file(part, data, length);
 if (ok) ok = rename(part, path) == 0;
 if (!ok) { say("SD SAVE FAILED: %s", name); return 0; }
 hash_hex(data, length, hash); say("SAVED %s bytes=%lu SHA256=%s", name, (unsigned long)length, hash);
 return !log_failed;
}
static int session(void) {
 close_log(); log_failed = 0;
 if (mkdir("fat:/ELINK", 0777) && errno != EEXIST) return 0;
 for (unsigned i = 0; i < 10000; i++) {
#ifdef REC_DIAGNOSTIC_ONLY
  snprintf(directory, sizeof(directory), "fat:/ELINK/mapcheck%04u", i);
#elif defined(REC_FACTORY_RESET)
  snprintf(directory, sizeof(directory), "fat:/ELINK/reset%04u", i);
#else
  snprintf(directory, sizeof(directory), "fat:/ELINK/repair%04u", i);
#endif
  if (!mkdir(directory, 0777)) goto found;
  if (errno != EEXIST) return 0;
 }
 return 0;
found:
 snprintf(logpath, sizeof(logpath), "%s/repair.txt", directory);
 int fd = open(logpath, O_WRONLY | O_CREAT | O_EXCL, 0666); if (fd < 0) return 0;
 logfile = fdopen(fd, "w"); if (!logfile) { close(fd); return 0; }
#ifdef REC_DIAGNOSTIC_ONLY
 say("ELink Mapping Check v0.2; NO FLASH ERASE / PROGRAM compiled in");
#elif defined(REC_FACTORY_RESET)
 say("ELink Factory Reset v0.1; Mits512M only; general reset not yet tested on hardware");
 say("Restores boot128 + empty menu128; all 32 save pointers initialized; all game rows disabled.");
 say("Accepts arbitrary BEFORE bytes; stable reads and chip ID are mandatory.");
#else
 say("ELink Incident Recovery v0.1; first physical erase validation pending");
#endif
 say("DLDI %.48s", io_dldi_data->friendlyName);
#ifndef REC_FACTORY_RESET
 say("BEFORE384 SHA256 %s", REC_BEFORE_HASH);
#endif
 say("TARGET256 SHA256 %s", REC_TARGET_HASH);
#ifdef REC_DIAGNOSTIC_ONLY
 say("A performs mapping / array reset / ID commands AFTER backups. No erase/program path exists.");
#else
 say("A performs mapping / reset / ID commands only AFTER backups. No erase until hold.");
#endif
 return !log_failed;
}
static int prepare(void) {
 prepared = 0;
 if (attempted) { say("One write attempt per boot; keep results, do not retry."); return 0; }
 if (!session()) { say("STOP: SD log unavailable"); return 0; }
 screen("Reading 384KiB twice...");
 if (!slot2_read(0, before, REC_TOTAL) || !slot2_read(0, scratch, REC_TOTAL) || memcmp(before, scratch, REC_TOTAL)) {
  say("STOP: unstable reads, no commands sent"); goto fail;
 }
 if (rec_validate(before, rec_target)) { say("STOP: snapshot/target hash mismatch, no commands sent"); goto fail; }
#ifdef REC_FACTORY_RESET
 // 先保留“当前可见窗口”，它可能已经被游戏映射占用，不代表物理引导区。
 if (!save("visible384.bin", before, REC_TOTAL) || !save("visible384-repeat.bin", scratch, REC_TOTAL) || !save("target256.bin", rec_target, REC_SIZE)) goto fail;
#else
 if (!save("before384.bin", before, REC_TOTAL) || !save("before384-repeat.bin", scratch, REC_TOTAL) || !save("target256.bin", rec_target, REC_SIZE)) goto fail;
#endif
 // ID 是控制命令，不是纯读取；先持久化意图、再进入短暂命令事务。
 say("ID INTENT: mapping zero, identifier 90, reset; NO ERASE/PROGRAM");
 close_log(); if (log_failed) return 0;
 uint16_t maker = 0, device = 0;
 int idok = rec_hw_identify(&maker, &device);
 int readok = slot2_read(0, scratch, REC_TOTAL);
 int unchanged = readok && !memcmp(before, scratch, REC_TOTAL);
 logfile = fopen(logpath, "a"); if (!logfile) { log_failed = 1; return 0; }
 say("ID maker=%04x device=%04x stable=%d array_unchanged=%d", maker, device, idok, unchanged);
#ifdef REC_FACTORY_RESET
 if (!idok || maker != 0x001c || device != 0x00fa || !readok) { say("STOP: ID/read mismatch, no erase/program"); goto fail; }
 // 只有通用重置版允许零映射与原始可见窗口不同；随后重新双读、备份真实操作基线。
 // 后面的 rec_run 仍会检查这份基线，不能悄悄用游戏窗口的备份来恢复零地址区域。
 memcpy(before, scratch, REC_TOTAL);
 if (!slot2_read(0, scratch, REC_TOTAL) || memcmp(before, scratch, REC_TOTAL)) { say("STOP: zero-mapped reads unstable, no erase/program"); goto fail; }
 if (!save("before384.bin", before, REC_TOTAL) || !save("before384-repeat.bin", scratch, REC_TOTAL)) goto fail;
 char boot_hash[65]; hash_hex(before, BOOT_SIZE, boot_hash);
 say("ZERO_MAPPED_BOOT SHA256=%s known_good=%d", boot_hash, !strcmp(boot_hash, REC_BOOT_HASH));
 say("Visible mapping changed=%d; A has NOT erased or programmed anything.", !unchanged);
#else
 if (!idok || maker != 0x001c || device != 0x00fa || !unchanged) { say("STOP: ID/mapping mismatch, no erase/program"); goto fail; }
#endif
#ifdef REC_DIAGNOSTIC_ONLY
 say("CHECK COMPLETE: supported ID, visible and zero-mapped backups verified. NO erase/program.");
#else
 say("PRECHECK READY: supported ID profile, backups verified. Geometry is profile-based, not measured.");
#endif
 close_log(); if (log_failed) return 0;
#ifndef REC_DIAGNOSTIC_ONLY
 prepared = 1;
#endif
 return 1;
fail:
 close_log(); return 0;
}
#ifndef REC_DIAGNOSTIC_ONLY
static void progress(uint32_t block, uint32_t offset) {
 consoleSelect(&top); printf("\x1b[15;0HBlock %lu/%u  +%06lx\n", (unsigned long)(block + 1), REC_BLOCK_COUNT, (unsigned long)offset); consoleSelect(&bottom);
}
static void attempt(void) {
 prepared = 0; attempted = 1;
 logfile = fopen(logpath, "a"); if (!logfile) { say("STOP: cannot log intent, no erase/program"); return; }
#ifdef REC_FACTORY_RESET
 say("WRITE INTENT: hold complete; RESET menu 20000..3FFFF, then FULL boot 00000..1FFFF. Game list and save associations discarded.");
#else
 say("WRITE INTENT: hold complete; menu 20000..3FFFF, then boot 00000..0FFFF.");
#endif
 close_log(); if (log_failed) { say("STOP: intent log failed, no erase/program"); return; }
 screen("WRITING - KEEP POWER ON");
 RecBus bus = {slot2_read, rec_hw_identify, rec_hw_erase, rec_hw_page, rec_hw_close, progress}; RecResult result;
 // 擦写期间不调用 SD 驱动。任何失败均停止，不自动重试或重启卡带。
 int code = rec_run(&bus, before, rec_target, scratch, &result);
 int readok = slot2_read(0, scratch, REC_TOTAL);
 logfile = fopen(logpath, "a"); if (!logfile) log_failed = 1;
 say("RESULT code=%d maker=%04x device=%04x offset=%08lx status=%04x erases=%u pages=%u", code, result.maker, result.device, (unsigned long)result.offset, result.status, result.erases, result.pages);
 if (readok) {
  if (!save("after384.bin", scratch, REC_TOTAL)) log_failed = 1;
  int match = !memcmp(scratch, rec_target, REC_SIZE) && !memcmp(scratch + REC_SIZE, before + REC_SIZE, REC_GUARD);
  say("AFTER target256_match=%d first_game_guard_match=%d", !memcmp(scratch, rec_target, REC_SIZE), !memcmp(scratch + REC_SIZE, before + REC_SIZE, REC_GUARD));
  if (!match && !code) code = REC_VERIFY;
 } else if (!code) code = REC_READ;
 say("FINAL code=%d; no automatic retry. Preserve all files.", code);
 close_log();
 screen(code ? "STOPPED. Keep repair files." : log_failed ? "Matched, but SD log FAILED!" : "SUCCESS: matched. Power off.");
}
#endif
int main(void) {
 videoSetMode(MODE_0_2D); videoSetModeSub(MODE_0_2D); vramSetBankA(VRAM_A_MAIN_BG); vramSetBankC(VRAM_C_SUB_BG);
 consoleInit(&top, 0, BgType_Text4bpp, BgSize_T_256x256, 31, 0, true, true);
 consoleInit(&bottom, 0, BgType_Text4bpp, BgSize_T_256x256, 31, 0, false, true); lcdMainOnTop();
 defaultExceptionHandler(); slot2_guard(); screen("Checking Slot-1 storage...");
 if (isDSiMode() || (slot2_permissions() & 0xf000u) != 0x6000u) { say("STOP: DS/Lite MPU guard required"); stop(); }
 unsigned features = io_dldi_data->ioInterface.features;
 if (!dldiIsValid(io_dldi_data) || (features & FEATURE_SLOT_GBA) || !(features & FEATURE_SLOT_NDS) || !(features & FEATURE_MEDIUM_CANREAD) || !(features & FEATURE_MEDIUM_CANWRITE)) { say("STOP: Slot-1 read/write DLDI required"); stop(); }
 dldiSetMode(DLDI_MODE_ARM9); if (!fatInitDefault()) { say("STOP: SD mount failed"); stop(); }
 slot2_timing(); screen("Ready. A makes verified backups.");
#ifndef REC_DIAGNOSTIC_ONLY
 unsigned hold = 0; int released = 0;
#endif
 for (;;) {
  swiWaitForVBlank(); scanKeys(); unsigned down = keysDown(), held = keysHeld();
  if (down & KEY_A) {
   int ok = prepare();
#ifdef REC_DIAGNOSTIC_ONLY
   screen(ok ? "CHECK SAVED. Keep files." : "CHECK STOPPED. See log.");
#else
   screen(ok ? "PRECHECK READY. Release keys." : "CHECK STOPPED. See log."); released = 0; hold = 0;
#endif
  }
#ifndef REC_DIAGNOSTIC_ONLY
  if (!prepared) continue;
  if (!held) released = 1;
  if (down & KEY_B) { prepared = 0; hold = 0; screen("Disarmed. No erase/program."); continue; }
  if (released && held == (KEY_L | KEY_R | KEY_START)) { if (++hold >= 120) { attempt(); hold = 0; released = 0; } }
  else hold = 0;
#else
  (void)held;
#endif
 }
}
