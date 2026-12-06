/* SPDX-License-Identifier: GPL-3.0-or-later
 * 专门用于受控 RTS 实机测试，无 SRAM 写入、Flash 命令或商业游戏内容。
 * 只有打入的原厂 RTS 菜单会在用户选择保存时擦写预留快照区。
 */
#include <stdint.h>
#define REG16(a) (*(volatile uint16_t *)(a))
static volatile uint32_t frames;
static volatile uint32_t color;
static volatile uint32_t ram_ok;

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
        ((volatile uint16_t *)0x05000000)[i] = (uint16_t)(i ^ 0x1234);
        ((volatile uint16_t *)0x07000000)[i] = (uint16_t)(i ^ 0x4321);
    }
}

static int check_memory(void) {
    /* 颜色切换时才写显示效果；每帧不重写，避免把 RTS 恢复错误悄悄掩盖掉。 */
    if (REG16(0x04000050) != 0x84 || REG16(0x04000054) != color * 4 ||
        REG16(0x04000052) != ((color + 4) | ((12 - color) << 8))) return 0;
    for (uint32_t i = 0x1000; i < 0x40000; i++) {
        if (i >= 0x3e2a0 && i < 0x3e2d4) continue;
        if (((volatile uint8_t *)0x02000000)[i] != expected_byte(i)) return 0;
    }
    for (uint32_t i = 0x1000; i < 0x6000; i++)
        if (((volatile uint8_t *)0x03000000)[i] != expected_byte(i + 7)) return 0;
    for (uint32_t i = 0; i < 512; i++) {
        if (((volatile uint16_t *)0x05000000)[i] != (uint16_t)(i ^ 0x1234)) return 0;
        if (((volatile uint16_t *)0x07000000)[i] != (uint16_t)(i ^ 0x4321)) return 0;
    }
    return 1;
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
    volatile uint16_t *screen = (volatile uint16_t *)0x06000000;
    for (unsigned row = y; row < y + h; row++)
        for (unsigned col = x; col < x + w; col++) screen[row * 240 + col] = pixel;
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
    text(x, y, output, 0x7fff);
}

int main(void) {
    REG16(0x04000208) = 0;
    initialize_memory();
    frames = 0; color = 0; ram_ok = 1;
    REG16(0x04000000) = 0x0403; /* Mode 3 + BG2；不用无法读取的滚动/仿射变化。 */
    REG16(0x04000020) = REG16(0x04000026) = 0x100;
    REG16(0x04000022) = REG16(0x04000024) = 0;
    *(volatile uint32_t *)0x04000028 = *(volatile uint32_t *)0x0400002c = 0;
    REG16(0x04000004) = 8;
    REG16(0x04000050) = 0x84; /* BG2 亮度增加；同时核对两个新增恢复寄存器。 */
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
            REG16(0x04000054) = color * 4;
            REG16(0x04000052) = (color + 4) | ((12 - color) << 8);
        }
        previous = keys;
        /* 每次重绘核对内存；若恢复失败，让错误留在屏幕上。 */
        if (!check_memory()) ram_ok = 0;
        static const uint16_t backgrounds[] = {0x3000, 0x0180, 0x0010};
        rect(0, 0, 240, 160, backgrounds[color]);
        text(12, 12, "ELINK RTS TEST", 0x7fff);
        text(12, 32, "FRAME", 0x7fff); number(66, 32, now);
        text(12, 48, "COLOR", 0x7fff); number(66, 48, color);
        text(12, 68, ram_ok ? "RAM OK" : "RAM FAIL", ram_ok ? 0x03e0 : 0x001f);
        text(12, 90, "A CHANGE COLOR", 0x7fff);
        text(12, 104, "L R START MENU", 0x7fff);
        rect((now / 4) % 208, 130, 32, 12, 0x7fff);
    }
}
