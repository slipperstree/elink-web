# elink-web

> Local experimental branch: RTS is integrated into the main page but has not been deployed. The v4 hardware fixture passed on NDSL / ELink1 Mits512M; the main-page generation, write and save/load path also passed the user hardware test. High-address RTS remains untested on hardware.

### Real-time save (local experiment)

When adding or replacing a ROM, “Enable real-time save (experimental)” is off by default. The preview includes the menu, 384 KiB snapshot and alignment. Insufficient space blocks writing. RTS currently requires an identified **ELink1 Mits512M V3.39C**. The entire allocatable game area is available; high-address RTS has not been hardware-tested. Other models and unsupported ROM entry points are blocked.

Clicking Write applies the selected SRAM conversion first, then RTS, stores and checks the patched ROM in browser storage, writes it and forces readback verification. A download button is provided afterwards. Back up the original ROM, ordinary save, boot and menu first.

Press **L+R+Start** in-game. Cheats and guides are disabled. Create a real-time save before loading one, and do not load snapshots from older patch versions. The factory runtime reserves 52 bytes of EWRAM; display, audio and game compatibility limitations remain.

On first use, select your own original `ELINK.EXE` (2,932,224 bytes; SHA-256 `ee9e47844348448774abc2817651019354ceb12df910f6c3a44e171ff4cf4e7d`). It is verified and cached locally, never executed or uploaded. The production site does not distribute the EXE. Development mode can reuse the existing local experiment file.

Use online: **[https://gbaelink.com](https://gbaelink.com)**

Repository: [slipperstree/elink-web](https://github.com/slipperstree/elink-web) · Feedback: [Issues](https://github.com/slipperstree/elink-web/issues)

Independently maintained by MangoLoveCarrot (slipperstree), based on knktc's [elink2-web](https://github.com/knktc/elink2-web), with Git history and copyright notices preserved. The existing [contribution fork](https://github.com/slipperstree/elink2-web) and [upstream PR #2](https://github.com/knktc/elink2-web/pull/2) remain available for upstream contributions. Releases of this site do not depend on upstream merges.

> Independently maintained from the 2026-12-03 hardened version: ordinary operations cannot write the boot region. Menu and complete boot verification are mandatory. See [Safety and backups](docs/SAFETY.md). Build: `2026-12-05-independent-1`.

*[English](README.en.md) | [简体中文](README.md)*

Keep your old elink / elink2 flash cart going — flash GBA games from your browser.

## Origins and independent maintenance

The original author, knktc, built the first WebUSB tool to keep using an elink2 flash cart with a Game Boy Micro (GBM) on macOS, using Codex to analyze the original Windows software.

This maintained version adds gen-1 elink profiles, write-boundary protections, full boot/menu verification, automatic browser backups, and USB session recovery.

The current maintainer owns a gen-1 cart and has verified a Mits512M V3.39C on Windows with Chrome. The macOS/elink2 results below come from the original project; they are not new gen-2 tests by this maintainer.

![The original project's elink2 flash cart](assets/images/elink2-cart.webp)

Gen-1 elink and elink2 use the same USB framing but differ in model, ROM end and SHOW initialization resources, so the tool selects a profile for each supported model.

![An original elink (gen 1) flash cart](assets/images/elink1-cart.webp)

## Supported carts

The legacy initialization handshake uses the announced card type byte to select the address layout and SHOW initialization payload. This byte alone does not prove that the firmware is in its cold receiver state:

| Model | Name | Capacity | ROM end | Save base | Boot image |
| --- | --- | --- | --- | --- | --- |
| 1 | Fire512M F3.38 | 512 Mbit | `0x03FC0000` | `0x03FF0000` | `show1.bin` |
| 2 | Lite--1G-V3.39C | 1 Gbit | `0x07FC0000` | `0x07FF0000` | `show2.bin` |
| 3 | Mits512M V3.39C | 512 Mbit | `0x03FC0000` | `0x03FF0000` | `show3-mits512m.bin` |
| 4 | Mits1024 V3.39C / elink2 | 1 Gbit | `0x07E00000` | `0x07FF0000` | `show3.bin` |

Other differences:

- Every game also reserves a 64 KiB save slot counted down from the save base, so the appendable tail shrinks as games are added.
- A menu row counts as a game only when its leading status word is set; address/length fields left behind by deleted games can overlap and are not parsed as games.
- Direct reads may infer a size class from existing save slots, but inferred profiles are read-only. Writing requires a confirmed profile and a complete boot/menu baseline from the same device. A known full boot reference can identify the recovered card directly.
- Gen-1 menus may use text-only titles: a bitmap title is only added when an existing row already carries a valid 12px bitmap header. elink2 carts always get bitmap titles.

## Using the tool

A small, local-first web tool for elink and elink2. Connect the **Mini-USB port on the cart** to your computer, put the cart in a GBA, turn it on, then click **Connect cart**. Choose the connected device in Chrome’s USB picker and confirm. If the GBA already says `USB ONLINE`, use **Read directly**.

Currently supports viewing the cart storage map and game list, adding and replacing games, and deleting a selected game and all games after it.

### Windows: cart missing from the WebUSB picker

If your cart does not appear in the browser's USB picker, **install its WinUSB driver with Zadig first**. This applies to Windows only; macOS and Linux do not use Zadig.

1. Download and run the `.exe` from the [official Zadig website](https://zadig.akeo.ie/), approving administrator access. No separate Zadig installation is needed.
2. Put the cart in a powered-on GBA and connect the cart's Mini-USB port to your PC. In Zadig, select **Options → List All Devices**.
3. Select the cart and verify **USB ID: VID `3998`, PID `5893` (hexadecimal)**. It may be named `Unknown device`. **Stop if the ID differs; never select a keyboard, mouse, USB hub or another device.**
4. Select **WinUSB** as the target driver on the right. Click **Install Driver** or **Replace Driver** and wait for success.
5. Close Zadig, unplug USB and power-cycle the GBA, then reconnect USB. Refresh this page in desktop Chrome and choose the cart again.

This changes the Windows driver, not the cart's ROM. The original Windows utility may need its old driver restored. If Zadig cannot see the cart either, check power and a data-capable USB cable first. See the [official Zadig guide](https://github.com/pbatard/libwdi/wiki/Zadig).

### Browser compatibility and testing

The following setups have been tested with a physical cart and work correctly:

| Device | Operating system | Browser | Result |
| --- | --- | --- | --- |
| MacBook Pro 14-inch (M5) | macOS | Google Chrome | Works correctly |
| MacBook Pro 13-inch (2018, Intel Core i5) | macOS | Google Chrome | Works correctly |
| Desktop PC | Windows | Google Chrome | Read/write works on elink1 (Mits512M V3.39C) |

Other operating system and browser combinations await further testing.

This tool requires WebUSB. Desktop Chrome and Microsoft Edge support the API, but Edge has not yet been tested with this project on real hardware. Safari and Firefox currently do not support WebUSB and cannot connect to the cart through this tool. See [MDN's WebUSB compatibility information](https://developer.mozilla.org/en-US/docs/Web/API/USB#browser_compatibility). Open the page over HTTPS or localhost.

### Screenshots

**Connect the cart**

![Cart connection and USB device selection guide](assets/images/first-page-en.webp)

**Storage map and game list**

![Cart storage distribution and game list](assets/images/game-list-en.webp)

**Write a game and customize its menu title**

![Add a game, edit its menu title and preview the write](assets/images/write-game-en.webp)

### Planned features

- Cheat support

### Save import and export

Save in-game, return to the cartridge menu and wait for `SMS saving` to finish before connecting. Open the save manager beside a game, select that game's raw save and confirm the overwrite. The current save is automatically backed up in this browser before writing; manual export is optional. Read the cartridge again after completion.

Exports are 64 KiB. Imports accept 512 bytes, 8 KiB, 32 KiB or 64 KiB, padding smaller files with FF. There is no 128 KiB support, emulator save-state support or format conversion. The automatic backup includes the complete paired erase block; backup failure blocks writing. Open **Save backup history** from save management or diagnostics to view dated versions, download a `.sav` or prepare a restore. Direct restore requires matching model, game slot and game title, followed by overwrite confirmation. Restoring also backs up the current save first. Clearing site data deletes local history. Complete block, menu and boot readback are mandatory.

The user reported successful export, emulator loading and the updated import workflow on one gen-1 cartridge. Other models and gen-2 still need physical acceptance. See [save implementation notes](docs/SAVES.md) for protocol evidence and limitations.

### Development

Use Node.js 22.12+ (Node 24 LTS recommended).

```sh
npm ci
npm run dev
```

Open the localhost URL in desktop Chrome. WebUSB needs a secure context (HTTPS or localhost). Other apps using the cart must be closed. No USB operation starts automatically on page load. Initialization sends the fixed, checksum-verified SHOW payload matching the card type the cart announces.

```sh
npm test
npm run build
npm run preview
```

### Automatic deployment and upstream contributions

Cloudflare Pages project `elink-tool` deploys this repository's `main` branch using `npm test && npm run build`, with `dist` as its output directory. The production URL is [https://gbaelink.com](https://gbaelink.com); [https://elink-tool.pages.dev](https://elink-tool.pages.dev) remains available as an alternate URL.

Development, feedback and releases are managed here. Select reusable fixes for the contribution branch in `slipperstree/elink2-web` when opening upstream PRs, keeping this site's domain and maintainer information out of upstream changes.

### Current write boundaries

- USB VID/PID `3998:5893`, configuration 1/interface 0/alternate 0, and the complete GBA header (EA branch, logo, fixed byte and checksum) are checked. A generic GBA header alone is not an ELink identity. Profiles inferred from capacity or a 192-byte prefix are read-only; writes require a confirmed profile and a complete same-device baseline.
- The map reflects the model’s **64 MiB address window for 512 Mbit carts, 128 MiB for 1 Gbit carts**, not detected physical capacity. The first 256 KiB is boot/menu, and save slots sit at the end. Internal gaps are distinct from the appendable tail. Unknown/malformed layouts disable writing.
- Delete to end removes the selected game and all following entries from the menu (whole rows are cleared), reclaiming the continuous tail for new games. It updates only the menu; old ROM and save bytes remain until overwritten. The confirmation lists affected games and reclaimed space.
- Append uses a consecutive free menu slot and the continuous tail, and reuses the cart’s own row fields. Replacement must fit within the selected game’s extent. The ROM header is normalized and a menu title is generated per card type. SRAM patches are available for supported save libraries; save-format conversion is not implemented.
- Clicking Write game checks that the menu snapshot is current and that the cart identity matches, then writes the ROM and menu.
- ROM readback defaults on. Menu and complete 128 KiB boot verification are mandatory, including delete-to-end, even when ROM readback is explicitly disabled. The menu must match the saved same-device baseline. Failed verification prevents the finish command; no reads follow a successful finish command.
- Successful reads save a 128 KiB boot and 128 KiB menu backup in browser IndexedDB. The dashboard offers an export to a computer file; diagnostics can export the most recently saved backup and protocol log. Clearing site data removes browser backups.
- An uncertain session stays blocked across refresh. After unplugging USB and power-cycling the console, explicitly unlock it using the error panel. Unlocking sends no USB commands, discards old write baselines and is refused during an active operation.
- A partially failed write stops and requires inspection. There is no automatic retry or rollback. Keep the operation log.
- Real hardware behavior was established in the predecessor macOS/WebUSB prototype on one elink2 cart; gen-1 read/write has been verified on a Mits512M V3.39C. Other models should still be backed up first. Automated tests use a simulated USB device, not a physical cart.

### Provenance

Protocol framing, ROM header normalization, menu layout and SHOW initialization are based on reverse engineering of the vendor utilities. The gen-1 card types, address layouts and `show1.bin`, `show2.bin`, `show3-mits512m.bin` come from the original `ELINK.EXE`; `public/show3.bin` is the existing zero-padded SHOW3 initialization candidate extracted from the elink2 vendor utility. None of these are newly authored firmware images.

### Cart menu titles

New and replacement games can use a custom menu title. Titles use the cart's
legacy Chinese encoding and are limited to 29 bytes plus a NUL terminator.
The fixed 12px bitmap font is bundled locally from
[Fusion Pixel](https://github.com/TakWolf/fusion-pixel-font), release 2026.10.25;
its OFL and component licenses are in `public/menu-font-licenses`.
`python3 scripts/subset-menu-font.py /path/to/release.zip` reproduces the GBK subset.
The bitmap uses MSB-first set bits for text and zero bits for background.
The preview decodes the same bitmap bytes that will be written to the cart.

Menu glyphs are emboldened by one horizontal pixel with a blank column between
characters. The browser preview uses black ink on white; this display palette
does not alter the bitmap polarity or the cartridge menu's colors.

### ROM save compatibility and SRAM patching

Adding or replacing a ROM detects SRAM, EEPROM and FLASH library signatures. Supported non-SRAM results default to the recommended SRAM save patch. Choosing an option only updates the selection; writing generates and stores the patch before continuing to flash. A download button is shown on completion. Unknown or unsupported results still require an explicit choice to use the original ROM. Native SRAM and confirmed complete SRAM patches do not receive the incompatibility prompt again.

Detection and patch tables are adapted from [Lesserkuma/GBA_Save_Type_Patcher](https://github.com/Lesserkuma/GBA_Save_Type_Patcher), pinned at `34c375cae7dbfcf9369610b688d3a17ce7a1049a`. Complete hook sets and bounded, nonconflicting writes are required. Input files stay unchanged. EEPROM and standard FLASH saves up to 64 KiB are supported. FLASH1M's 128 KiB saves exceed the current save slot and are not automatically converted. Unknown/custom engines, Classic NES preprocessing, batteryless, RTC and waitstate patches are excluded. Static detection does not replace physical game-save acceptance.

Patched ROMs are stored and verified locally before a download link or write plan is offered. Diagnostics can download the last saved patched ROM. Files up to 512 KiB prefer localStorage; quota failures and larger ROMs use IndexedDB with a localStorage index. Files are never uploaded. Clearing site data deletes these files.

## License

The integrated distribution containing the SRAM patcher follows
[GPL-3.0-or-later](public/patcher-licenses/GPL-3.0.txt).
Original MIT files retain their [MIT License](LICENSE-MIT) and copyright notices.
See the [source/modification notice](public/patcher-licenses/NOTICE.txt) and
[complete upstream notices](public/patcher-licenses/THIRD_PARTY_NOTICES.md).
Complete source and modifications are published in this repository.
The following resources retain their separate terms:

- Fusion Pixel bitmap data (`src/menu-font.json`): SIL OFL 1.1;
  original and component notices are in [`public/menu-font-licenses`](public/menu-font-licenses).
- Lucide USB icon: [ISC license](public/lucide-license.txt).
- GitHub Octicons icon: [MIT license](public/octicons-license.txt), with its original copyright notice.
- `public/show1.bin`, `public/show2.bin`, `public/show3.bin`, `public/show3-mits512m.bin`
  and their build copies: vendor-derived initialization resources, excluded
  from this project's MIT license. No redistribution license has been
  identified; inclusion here does not grant redistribution rights.
