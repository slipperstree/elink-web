/* SPDX-License-Identifier: GPL-3.0-or-later */
ENTRY(_start)
SECTIONS {
  . = 0x080000c0;
  .text : { KEEP(*(.text.start)) *(.text*) *(.rodata*) }
  . = 0x02000000;
  .bss (NOLOAD) : { __bss_start = .; *(.bss*) *(COMMON) . = ALIGN(4); __bss_end = .; }
  .data : { *(.data*) }
  ASSERT(__bss_end < 0x02001000, "test globals exceed reserved area")
  ASSERT(SIZEOF(.data) == 0, "initialized RAM needs an explicit startup copy")
  /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.comment*) }
}
