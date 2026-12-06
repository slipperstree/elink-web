/* SPDX-License-Identifier: GPL-3.0-or-later
 * 专门用于受控 RTS 实机测试，无 SRAM 写入、Flash 命令或商业游戏内容。
 * 只有打入的原厂 RTS 菜单会在用户选择保存时擦写预留快照区。
 */
#include <stdint.h>
#define REG16(a) (*(volatile uint16_t *)(a))
static volatile uint32_t frames;
static volatile uint32_t color;
static volatile uint32_t ram_ok;
static volatile uint32_t failed_address, failed_expected, failed_actual;
static volatile uint32_t front_page, draw_page, video_cursor;

static uint16_t palette_value(uint32_t i) {
    static const uint16_t colors[] = {0, 0x7fff, 0x3000, 0x0180, 0x0010, 0x03e0, 0x001f};
    return i < 7 ? colors[i] : (uint16_t)(i ^ 0x1234);
}

static int mismatch(uint32_t address, uint32_t expected, uint32_t actual) {
    /* 只保留第一次异常，后续重绘不能冲掉定位信息。 */
    if (ram_ok) { failed_address = address; failed_expected = expected; failed_actual = actual; }
    ram_ok = 0;
    return 0;
}

void irq_tick(void) {
    uint16_t flags = REG16(0x04000202);
    if (flags & 1) frames++;
    REG16(0x03007ff8) |= flags;
    REG16(0x04000202) = flags;
}

static uint8_t expected_byte(uint32_t index) {
    return (uint8_t)((index / 32) * 17 + 23);
}

static void initialize_memory(void) {
    /* 让 EWRAM 接近全区都可检查，但避开测试全局变量和原厂明确占用的 52 字节。 */
    for (uint32_t i = 0x1000; i < 0x40000; i++)
        ((volatile uint8_t *)0x02000000)[i] = expected_byte(i);
    for (uint32_t i = 0x1000; i < 0x6000; i++)
        ((volatile uint8_t *)0x03000000)[i] = expected_byte(i + 7);
    for (uint32_t i = 0; i < 512; i++) {
        ((volatile uint16_t *)0x05000000)[i] = palette_value(i);
        ((volatile uint16_t *)0x07000000)[i] = (uint16_t)(i ^ 0x4321);
    }
}

static int check_memory(void) {
    /* 只核对可读寄存器：BLDY(54h) 是只写，读回比较会在真机误报。 */
    uint16_t actual = REG16(0x04000050);
    if (actual != 0) return mismatch(0x04000050, 0, actual);
    uint16_t alpha = (color + 4) | ((12 - color) << 8);
    actual = REG16(0x04000052);
    if (actual != alpha) return mismatch(0x04000052, alpha, actual);
    for (uint32_t i = 0x1000; i < 0x40000; i++) {
        if (i >= 0x3e2a0 && i < 0x3e2d4) continue;
        uint8_t value = ((volatile uint8_t *)0x02000000)[i];
        if (value != expected_byte(i)) return mismatch(0x02000000 + i, expected_byte(i), value);
    }
    for (uint32_t i = 0x1000; i < 0x6000; i++) {
        uint8_t value = ((volatile uint8_t *)0x03000000)[i];
        if (value != expected_byte(i + 7)) return mismatch(0x03000000 + i, expected_byte(i + 7), value);
    }
    return 1;
}

static void check_video_memory(void) {
    /* 每次 VBlank 只检查 64 项，避免整区循环跨过可安全访问 OAM 的时间段。 */
    for (unsigned n = 0; n < 64; n++) {
        uint16_t line = REG16(0x04000006);
        if (line < 160 || line >= 226) return;
        uint32_t i = video_cursor;
        uint16_t value = ((volatile uint16_t *)0x05000000)[i];
        if (value != palette_value(i)) { mismatch(0x05000000 + i * 2, palette_value(i), value); return; }
        value = ((volatile uint16_t *)0x07000000)[i];
        if (value != (uint16_t)(i ^ 0x4321)) { mismatch(0x07000000 + i * 2, i ^ 0x4321, value); return; }
        video_cursor = (i + 1) & 511;
    }
}

static void flip_page(void) {
    /* Mode 4 双缓冲：完整绘制后台页之后，只在 VBlank 切换前台页。 */
    while (REG16(0x04000006) >= 160) {}
    while (REG16(0x04000006) < 160) {}
    front_page = draw_page;
    REG16(0x04000000) = 0x0404 | (front_page << 4);
    check_video_memory();
}

/* 5x7 字模仅含测试页面使用的字符，避免字体或游戏素材依赖。 */
static const char alphabet[] = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
static const uint8_t font[][7] = {
 {14,17,19,21,25,17,14},{4,12,4,4,4,4,14},{14,17,1,2,4,8,31},
 {30,1,1,14,1,1,30},{2,6,10,18,31,2,2},{31,16,16,30,1,1,30},
 {14,16,16,30,17,17,14},{31,1,2,4,8,8,8},{14,17,17,14,17,17,14},
 {14,17,17,15,1,1,14},{14,17,17,31,17,17,17},{30,17,17,30,17,17,30},
 {14,17,16,16,16,17,14},{30,17,17,17,17,17,30},{31,16,16,30,16,16,31},
 {31,16,16,30,16,16,16},{14,17,16,23,17,17,15},{17,17,17,31,17,17,17},
 {14,4,4,4,4,4,14},{7,2,2,2,2,18,12},{17,18,20,24,20,18,17},
 {16,16,16,16,16,16,31},{17,27,21,21,17,17,17},{17,25,21,19,17,17,17},
 {14,17,17,17,17,17,14},{30,17,17,30,16,16,16},{14,17,17,17,21,18,13},
 {30,17,17,30,20,18,17},{15,16,16,14,1,1,30},{31,4,4,4,4,4,4},
 {17,17,17,17,17,17,14},{17,17,17,17,17,10,4},{17,17,17,21,21,21,10},
 {17,17,10,4,10,17,17},{17,17,10,4,4,4,4},{31,1,2,4,8,16,31}
};

static void rect(unsigned x, unsigned y, unsigned w, unsigned h, uint16_t pixel) {
    volatile uint16_t *screen = (volatile uint16_t *)(0x06000000 + draw_page * 0xa000);
    for (unsigned row = y; row < y + h; row++) {
        for (unsigned col = x; col < x + w;) {
            unsigned index = row * 240 + col;
            if (!(col & 1) && col + 1 < x + w) {
                screen[index / 2] = pixel | (pixel << 8); col += 2;
            } else {
                unsigned shift = (col & 1) * 8;
                screen[index / 2] = (screen[index / 2] & ~(255u << shift)) | (pixel << shift); col++;
            }
        }
    }
}

static void text(unsigned x, unsigned y, const char *value, uint16_t pixel) {
    for (; *value; value++, x += 6) {
        unsigned n = 0;
        while (alphabet[n] && alphabet[n] != *value) n++;
        if (!alphabet[n]) continue;
        for (unsigned row = 0; row < 7; row++)
            for (unsigned col = 0; col < 5; col++)
                if (font[n][row] & (16 >> col)) rect(x + col, y + row, 1, 1, pixel);
    }
}

static void number(unsigned x, unsigned y, uint32_t value) {
    char output[9]; output[8] = 0;
    for (int i = 7; i >= 0; i--) { output[i] = '0' + value % 10; value /= 10; }
    text(x, y, output, 1);
}

static void hexnumber(unsigned x, unsigned y, uint32_t value) {
    char output[9]; output[8] = 0;
    for (int i = 7; i >= 0; i--) { output[i] = "0123456789ABCDEF"[value & 15]; value >>= 4; }
    text(x, y, output, 1);
}

int main(void) {
    REG16(0x04000208) = 0;
    REG16(0x04000000) = 0x80; /* 初始化调色板/OAM 时强制关闭显示。 */
    initialize_memory();
    frames = 0; color = 0; ram_ok = 1;
    front_page = 0; draw_page = 1; video_cursor = 0;
    REG16(0x04000000) = 0x0404; /* Mode 4 双页，保持原厂恢复使用的单位仿射参数。 */
    REG16(0x04000020) = REG16(0x04000026) = 0x100;
    REG16(0x04000022) = REG16(0x04000024) = 0;
    *(volatile uint32_t *)0x04000028 = *(volatile uint32_t *)0x0400002c = 0;
    REG16(0x04000004) = 8;
    REG16(0x04000050) = 0; /* 不使用无法通用捕获的亮度效果；ALPHA 仍按状态核对。 */
    REG16(0x04000052) = 0x0c04;
    REG16(0x04000054) = 0;
    REG16(0x04000200) = 1;
    REG16(0x04000208) = 1;
    uint16_t previous = 0x3ff;
    uint32_t last = 0xffffffff;
    for (;;) {
        uint32_t now = frames;
        if (now == last) continue;
        last = now;
        uint16_t keys = REG16(0x04000130);
        if ((previous & 1) && !(keys & 1)) {
            color = (color + 1) % 3;
            REG16(0x04000052) = (color + 4) | ((12 - color) << 8);
        }
        previous = keys;
        /* 每次重绘核对内存；若恢复失败，让错误留在屏幕上。 */
        if (!check_memory()) ram_ok = 0;
        draw_page = front_page ^ 1;
        rect(0, 0, 240, 160, color + 2);
        text(12, 10, "ELINK RTS TEST V4", 1);
        text(12, 26, "FRAME", 1); number(66, 26, now);
        text(12, 38, "COLOR", 1); number(66, 38, color);
        text(12, 54, ram_ok ? "RAM OK" : "RAM FAIL", ram_ok ? 5 : 6);
        if (!ram_ok) {
            text(12, 68, "ADDR", 1); hexnumber(48, 68, failed_address);
            text(12, 80, "EXP", 1); hexnumber(48, 80, failed_expected);
            text(12, 92, "GOT", 1); hexnumber(48, 92, failed_actual);
        }
        text(12, 108, "A CHANGE COLOR", 1);
        text(12, 120, "L R START MENU", 1);
        rect((now / 4) % 208, 140, 32, 10, 1);
        flip_page();
    }
}
