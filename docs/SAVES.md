# Save import/export implementation

Status: 2026-12-05. The user reported a successful gen-1 save export, confirmed that a GBA emulator loaded it, and subsequently reported that the updated import workflow worked. This is user-reported acceptance on one gen-1 cartridge, not evidence for every model or gen-2. Automated tests and agent browser checks use simulated USB devices; historical restoration was exercised with a simulated cart.

## Use

Save in-game, return to the cartridge menu and wait for `SMS saving` to finish before connecting. The tool reads persistent cartridge storage; it cannot recover newer unsaved SRAM contents.

Open a game's save manager, select a raw `.sav` belonging to that game and confirm the overwrite. Manual export is optional. Import reads and verifies the current save block and persists a browser backup before any write. Exports are 64 KiB. Imports accept exactly 512 bytes, 8 KiB, 32 KiB or 64 KiB, padding smaller files with FF. There is no save-type detection, patch conversion, 128 KiB truncation, or emulator save-state support.

Save backup history lists all pre-import versions, newest first, with date, title, slot and model. It is available without connecting a cartridge for downloading backups. Direct restore requires a matching model, slot and title; selection prepares an import dialog and still requires confirmation. A stored hash, when present, must match the backup. Older backups without a stored hash remain usable. Every restore creates another automatic backup of the current save. History is local to the browser and site origin.

Before writing, IndexedDB stores the previous selected save and the complete 128 KiB erase block, with model, slot, address and boot/menu hashes. Backup failure prevents writing. Diagnostics can download the latest selected save as `.sav`; clearing site data removes local backups. The paired block is retained internally for diagnosis, not exposed as a general raw-write facility.

## Vendor implementation evidence

Static analysis of the original `ELINK.EXE` gives these addresses:

| Function | Evidence |
| --- | --- |
| `0x419fdc` | Save base minus slot × 64 KiB: models 1/3 use `0x03ff0000`; models 2/4 use `0x07ff0000`. Slots are zero based. |
| `0x4110e0` | Read operation 2 uses word addresses and an inclusive final word. |
| `0x414000` | Save import retains the other 64 KiB half and writes a complete aligned 128 KiB block using operation 1. |
| `0x4141cd` | Reads the selected save back after writing. |
| `0x412b84` | Current-game journal spans menu offsets `0x16000..0x1ffff`. The last byte before the first FF selects the current slot; an empty journal means slot 0. |
| `0x4142d5..0x4142f0` | Sends operation 6 only when importing the current slot. Its address field is a **byte address**, with a zero end field and no payload. |
| `0x414430` | Sends finish operation 7. |

The position and current-slot condition of operation 6 indicate a save-cache refresh. This is an inference from the host utility. The mock does not execute cartridge firmware or prove cache/erase behavior on every flash model.

## Guards

- A known, non-inferred profile and a complete same-device boot/menu baseline are mandatory. The menu must contain the selected slot and its canonical save address.
- The entire paired erase block must be beyond every game's ROM and within the last 32 save slots. Ordinary operation framing still rejects arbitrary operation 6 commands.
- Before writing, boot/menu are checked and the complete save block is read twice. The selected save and complete block are automatically persisted; no manual-export state or hash is required from the UI.
- Only the selected 64 KiB half is replaced. Readback of the complete block, menu and full 128 KiB boot is mandatory. If the selected slot is current, the narrowly constructed operation 6 command follows, then these checks repeat.
- Operation 7 is sent only after verification; no reads follow it. Failures after writing starts invalidate the baseline and quarantine the session. There is no automatic retry or rollback.

Physical acceptance should first verify export against a vendor backup, then restore a disposable, backed-up game's save and confirm it loads after returning to the menu and rebooting. Gen-2 and each flash model need their own acceptance evidence.
