// SPDX-License-Identifier: GPL-3.0-or-later
#include <nds.h>
#include <nds/arm9/dldi.h>
#include <fat.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <errno.h>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>
#include "core.h"
void probe_guard(void);
int probe_select(uint16_t selector, uint16_t mode);
int probe_read(uint32_t offset, uint8_t *bytes, uint32_t length);
static uint8_t menu[0x4000], check_menu[0x4000], boot[0x20000], boot_check[0x20000], sample[256], repeated[256];
static ProbeRow rows[32];
static uint32_t reference[32][4];
static FILE *logfile;
static int log_failed;

static int note(const char *label, unsigned slot, uint32_t offset, uint32_t crc, int match) {
    printf("%s s%u +%lx %08lx %d\n", label, slot, (unsigned long)offset, (unsigned long)crc, match);
    if (logfile && (fprintf(logfile, "%s slot=%u offset=%08lx crc32=%08lx match=%d\n", label, slot,
        (unsigned long)offset, (unsigned long)crc, match) < 0 || fflush(logfile) || fsync(fileno(logfile)))) log_failed = 1;
    return !log_failed;
}

static uint32_t sample_offset(const ProbeRow *row, unsigned index) {
    if (index == 0) return 0;
    if (index == 1) return 0x200;
    if (index == 2) return (row->length / 2) & ~1u;
    return row->length - 256;
}

static int stable_read(uint32_t offset, uint8_t *data, uint32_t length) {
    // 只用于 256 字节样本；两次不一致立即停止，不据此推断映射。
    return length == 256 && probe_read(offset, data, length) && probe_read(offset, repeated, length) && !memcmp(data, repeated, length);
}

static void stop(void) { for (;;) swiWaitForVBlank(); }

int main(void) {
    consoleDemoInit(); defaultExceptionHandler();
    printf("ELink RTS Address Check v0.2\nNDSL + Slot-1 SD\n\nNO FLASH ERASE / PROGRAM\nMapping + array-reset only\nUSB MUST be disconnected\n\nA: run one mapping check\nB: cancel without commands\n");
    if (isDSiMode()) { printf("STOP: DS/DS Lite required\n"); stop(); }
    probe_guard();
    REG_EXMEMCNT = (REG_EXMEMCNT & ~0x009cu) | 0x000cu;
    const unsigned features = io_dldi_data->ioInterface.features;
    if (!dldiIsValid(io_dldi_data) || (features & FEATURE_SLOT_GBA) || !(features & FEATURE_SLOT_NDS) ||
        !(features & FEATURE_MEDIUM_CANREAD) || !(features & FEATURE_MEDIUM_CANWRITE)) {
        printf("STOP: valid Slot-1 DLDI needed\nLaunch from R4/Pico menu\n"); stop();
    }
    dldiSetMode(DLDI_MODE_ARM9);
    if (!fatInitDefault()) { printf("STOP: SD mount failed\n"); stop(); }
    for (;;) { swiWaitForVBlank(); scanKeys(); unsigned keys = keysDown(); if (keys & KEY_B) stop(); if (keys & KEY_A) break; }
    if (mkdir("fat:/ELINK", 0777) && errno != EEXIST) { printf("STOP: cannot create log dir\n"); stop(); }
    char path[80]; int fd = -1;
    for (unsigned session = 0; session < 10000; session++) {
        snprintf(path, sizeof(path), "fat:/ELINK/map%04u.txt", session);
        fd = open(path, O_WRONLY | O_CREAT | O_EXCL, 0666);
        if (fd >= 0) break;
        if (errno != EEXIST) break;
    }
    if (fd < 0 || !(logfile = fdopen(fd, "w"))) { printf("STOP: cannot open new log\n"); stop(); }
    if (fprintf(logfile, "ELink RTS Address Check v0.2; no Flash erase/program; CRC32 is a fingerprint, not cryptographic proof\n") < 0 ||
        fflush(logfile) || fsync(fileno(logfile))) { fclose(logfile); printf("STOP: log storage failed\n"); stop(); }
    uint32_t count = 0, boot_crc = 0; int ok = 0, mismatches = 0, unproven = 0;
    if (!probe_select(0, 0x8002u) || !probe_read(0, boot, sizeof(boot)) || !probe_read(0, boot_check, sizeof(boot_check)) ||
        memcmp(boot, boot_check, sizeof(boot))) goto finish;
    // 用户的已恢复启动头为 Mits512M；其它启动版本不在本程序的验证范围。
    if (memcmp(boot + 0xa0, "Mits512M", 8)) { note("WRONG_BOOT", 0, 0, 0, 0); goto finish; }
    boot_crc = probe_crc32(boot, sizeof(boot));
    if (!probe_read(0x20000, menu, sizeof(menu)) || !probe_read(0x20000, check_menu, sizeof(check_menu)) ||
        memcmp(menu, check_menu, sizeof(menu)) || !probe_parse_menu(menu, sizeof(menu), rows, &count) || !count) {
        note("BAD_MENU", 0, 0, 0, 0); goto finish;
    }
    // 先在零映射下保存已有游戏的直接读取样本。超过可见 32 MiB 的位置
    // 没有独立基线，只能比较控制模式间一致性，报告为尚未证明。
    for (unsigned slot = 0; slot < count; slot++) for (unsigned i = 0; i < 4; i++) {
        uint32_t offset = rows[slot].address + sample_offset(&rows[slot], i);
        reference[slot][i] = 0;
        if (offset <= 0x2000000u - 256) {
            if (!stable_read(offset, sample, 256)) goto finish;
            reference[slot][i] = probe_crc32(sample, 256);
            if (!note("BASE", slot, offset, reference[slot][i], 1)) goto finish;
        }
    }
    for (unsigned slot = 0; slot < count; slot++) {
        uint32_t first_mode[4];
        for (unsigned mode = 0; mode < 2; mode++) {
            if (!probe_select(rows[slot].selector, mode ? 0x8000u : 0x8002u)) goto finish;
            for (unsigned i = 0; i < 4; i++) {
                uint32_t relative = sample_offset(&rows[slot], i), absolute = rows[slot].address + relative;
                if (!stable_read(relative, sample, 256)) goto finish;
                uint32_t crc = probe_crc32(sample, 256);
                int match = 1;
                if (i == 0 && (sample[3] != 0xeau || sample[0xb2] != 0x96u)) match = 0;
                if (!mode) first_mode[i] = crc;
                else if (crc != first_mode[i]) match = 0;
                if (absolute <= 0x2000000u - 256) { if (crc != reference[slot][i]) match = 0; }
                else unproven++;
                if (!match) mismatches++;
                if (!note(mode ? "MODE8000" : "MODE8002", slot, relative, crc, match)) goto finish;
            }
        }
    }
    ok = !mismatches;
finish:
    // 无论哪个检查失败，退出检测前都恢复零映射与只读 MPU 保护。
    int restored = probe_select(0, 0x8002u) && probe_read(0, boot_check, sizeof(boot_check)) &&
        probe_crc32(boot_check, sizeof(boot_check)) == boot_crc && !memcmp(boot, boot_check, sizeof(boot)) &&
        probe_read(0x20000, check_menu, sizeof(check_menu)) && !memcmp(menu, check_menu, sizeof(menu));
    probe_guard();
    fprintf(logfile, "SUMMARY samples_match=%d mismatches=%d high_window_unproven=%d boot_menu_restored=%d hardware_write_authorized=0\n",
        ok, mismatches, unproven, restored);
    int saved = !log_failed && fflush(logfile) == 0 && fsync(fileno(logfile)) == 0;
    if (fclose(logfile)) saved = 0;
    printf("\n%s\n%s\n%s\nLog: %s\nPower off to leave\n", ok && restored && saved ? "READ CHECK COMPLETE" : "STOP: CHECK LOG",
        unproven ? "High banks not independently proven" : "Visible samples checked",
        "Not permission to burn RTS", path);
    stop();
    return 0;
}
