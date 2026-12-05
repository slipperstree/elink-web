// SPDX-License-Identifier: GPL-3.0-or-later
#ifndef ELINK_INCIDENT_RECOVERY_H
#define ELINK_INCIDENT_RECOVERY_H
#include <stdint.h>
#define REC_SIZE 0x40000u
#define REC_GUARD 0x20000u
#define REC_TOTAL (REC_SIZE + REC_GUARD)
#define REC_PAGE 256u
#ifdef REC_FACTORY_RESET
#define REC_BLOCK_COUNT 9u
#else
#define REC_BLOCK_COUNT 5u
#endif
typedef struct {
 int (*read)(uint32_t, uint8_t *, uint32_t);
 int (*identify)(uint16_t *, uint16_t *);
 int (*erase)(uint32_t, uint16_t *);
 int (*page)(uint32_t, const uint8_t *, uint16_t *);
 void (*close)(void);
 void (*progress)(uint32_t, uint32_t);
} RecBus;
typedef struct { unsigned code, erases, pages; uint32_t offset; uint16_t status, maker, device; } RecResult;
enum { REC_OK, REC_INPUT, REC_READ, REC_CHANGED, REC_ID, REC_ERASE, REC_SCOPE, REC_PROGRAM, REC_VERIFY };
int rec_validate(const uint8_t *, const uint8_t *);
int rec_run(const RecBus *, const uint8_t *, const uint8_t *, uint8_t *, RecResult *);
int rec_hw_identify(uint16_t *, uint16_t *);
int rec_hw_erase(uint32_t, uint16_t *);
int rec_hw_page(uint32_t, const uint8_t *, uint16_t *);
void rec_hw_close(void);
#endif
