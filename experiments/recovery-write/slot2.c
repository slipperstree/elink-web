#include <nds.h>
#include "core.h"
/* The only application Slot-2 data access. Offset and length are BYTE units.
 * Volatile const + halfword reads: no cached memcpy, DMA, ID/reset/CFI commands.
 * libnds 1.8.3 MPU region 3 is 0x08000000..0x0fffffff on NTR.
 * The guard additionally prevents ARM9 stores and instruction fetches there.
 */
void slot2_guard(void){
uint32_t p;
__asm__ volatile("mrc p15,0,%0,c5,c0,2":"=r"(p));p=(p&~0xf000u)|0x6000u;
__asm__ volatile("mcr p15,0,%0,c5,c0,2"::"r"(p):"memory");
__asm__ volatile("mrc p15,0,%0,c5,c0,3":"=r"(p));p&=~0xf000u;
__asm__ volatile("mcr p15,0,%0,c5,c0,3"::"r"(p):"memory");
__asm__ volatile("mrc p15,0,%0,c2,c0,0":"=r"(p));p&=~8u;
__asm__ volatile("mcr p15,0,%0,c2,c0,0"::"r"(p):"memory");
__asm__ volatile("mrc p15,0,%0,c2,c0,1":"=r"(p));p&=~8u;
__asm__ volatile("mcr p15,0,%0,c2,c0,1"::"r"(p):"memory");
__asm__ volatile("mrc p15,0,%0,c3,c0,0":"=r"(p));p&=~8u;
__asm__ volatile("mcr p15,0,%0,c3,c0,0"::"r"(p):"memory");
}
uint32_t slot2_permissions(void){uint32_t p;__asm__ volatile("mrc p15,0,%0,c5,c0,2":"=r"(p));return p;}
void slot2_timing(void){
/* EXMEMCNT only: ARM9 owner; 18-cycle first, 6-cycle second ROM access.
 * Preserve Slot-1 and other bits. This is a DS register, not a cart command. */
REG_EXMEMCNT=(REG_EXMEMCNT&~0x009cu)|0x000cu;
}
/* first_code is an EXMEMCNT host timing selector, never a cart command.
 * 0/1/2/3 = 10/8/6/18 first-access cycles; sequential access stays 6. */
__attribute__((noinline)) int slot2_read_timed(uint32_t offset,uint8_t *dst,uint32_t n,uint32_t first_code){
if(first_code>3||!range_ok(offset,n))return 0;
REG_EXMEMCNT=(REG_EXMEMCNT&~0x009cu)|(first_code<<2);
const volatile uint16_t *src=(const volatile uint16_t *)(0x08000000u+offset);
for(uint32_t i=0;i<n;i+=2){uint16_t v=*src++;dst[i]=(uint8_t)v;dst[i+1]=(uint8_t)(v>>8);}
return 1;
}

__attribute__((noinline)) int slot2_read(uint32_t offset,uint8_t *dst,uint32_t n){
return slot2_read_timed(offset,dst,n,3);
}
