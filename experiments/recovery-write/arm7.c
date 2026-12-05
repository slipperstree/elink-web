// SPDX-License-Identifier: GPL-3.0-or-later
#include <nds.h>
// ARM7 只提供输入和系统服务，不接触 Slot-2。
static void vcount(void) { inputGetAndSend(); }
int main(void) {
    readUserSettings(); irqInit(); fifoInit(); touchInit();
    initClockIRQTimer(LIBNDS_DEFAULT_TIMER_RTC); SetYtrigger(80); installSystemFIFO();
    irqSet(IRQ_VCOUNT, vcount); irqEnable(IRQ_VBLANK | IRQ_VCOUNT);
    for (;;) swiWaitForVBlank();
}
