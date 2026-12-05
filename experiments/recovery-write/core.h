#ifndef ELINK_CORE_H
#define ELINK_CORE_H
#include <stddef.h>
#include <stdint.h>
#define BOOT_SIZE 0x20000u
#define WINDOW_SIZE 0x2000000u
typedef struct { uint32_t h[8]; uint64_t bits; size_t used; uint8_t block[64]; } Sha256;
void sha_init(Sha256 *s);
void sha_update(Sha256 *s,const void *data,size_t n);
void sha_final(Sha256 *s,uint8_t out[32]);
void hash_hex(const void *data,size_t n,char out[65]);
uint32_t crc32_update(uint32_t c,const void *data,size_t n);
size_t differences(const uint8_t *a,const uint8_t *b,size_t n,size_t *first);
int gba_checksum_ok(const uint8_t *h);
int range_ok(uint32_t offset,uint32_t length);
void decode_show(const uint8_t *in,uint8_t *out,size_t n);
#endif
