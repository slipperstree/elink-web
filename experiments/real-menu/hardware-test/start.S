/* SPDX-License-Identifier: GPL-3.0-or-later */
.syntax unified
.cpu arm7tdmi
.arm
.section .text.start,"ax",%progbits
.global _start
_start:
    /* 明确配置 BIOS IRQ 栈及游戏栈；标准 GBA 入口固定为 ROM+0xC0。 */
    mov r0, #0x12
    msr cpsr_c, r0
    ldr sp, =0x03007fa0
    mov r0, #0x1f
    msr cpsr_c, r0
    ldr sp, =0x03007f00
    ldr r0, =__bss_start
    ldr r1, =__bss_end
    mov r2, #0
1:  cmp r0, r1
    strlo r2, [r0], #4
    blo 1b
    ldr r0, =0x03007ffc
    ldr r1, =irq_tick
    str r1, [r0]
    bl main
2:  b 2b
.ltorg
