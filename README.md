# Tizen Retro Loader

Retro game loader for Samsung Tizen TVs, based on RetroArch: cover flow library,
automatic box art, BIOS support and gamepad fixes.

Tested on a **Samsung QN50Q60D (2024, Tizen 9.0 / Chromium 120)**. It should work on
any Samsung TV with Tizen 6.5 or newer (2022+).

![Home](docs/screenshot-home.png)
![Library](docs/screenshot-library.png)

> Status: **0.5.0 (beta)**. Version 1.0 will come after more testing on real TVs.

## Features

- **Console "channels"**: one CRT-style tile per console, with its icon.
- **Cover flow library** per console, read from the USB drive.
- **Update covers**: identifies each ROM (arcade short name, CRC32 even inside
  `.zip`, exact or fuzzy file name) against the
  [libretro-database](https://github.com/libretro/libretro-database) DATs and downloads
  box art from [libretro-thumbnails](https://github.com/libretro-thumbnails). Covers
  are cached on the USB drive (`/retroarchplus/`).
- **Identify**: games not recognised are marked with `?`, with a suggested name,
  a database search and an optional file rename (never for arcade sets).
- **Search** and **jump 10 games** (L1/R1 or CH −/+).
- **BIOS**: everything in a `bios` folder at the root of the USB drive is loaded with
  the game (`neogeo.zip`, `scph1001.bin`, Sega CD, PC Engine CD…).
- **Multi-file discs**: `.cue` + `.bin` and `.m3u` playlists.
- **Gamepad fix**: pads already connected before the game starts now work in game.
- Quit always returns to the launcher; better audio defaults; menu on L3 + R3;
  FPS counter toggle.

## Install

1. Enable **Developer Mode** on the TV: Apps → App settings → type `12345` →
   On → enter the IP of your phone/PC → restart the TV (hold power 2 s).
2. Install [Apps2Samsung v3.3.1](https://github.com/Apps2Samsung/Apps2Samsung/releases/tag/v3.3.1)
   (Android, Windows, macOS, Linux; Windows: `winget install -e --id Apps2Samsung.Apps2Samsung`).
3. Build or download `TizenRetroLoader-x.y.z.wgt` and install it with
   **Install → WGT / TPK file**. Apps2Samsung signs it with your certificate.

The TV needs internet: emulator cores, covers, icons and game databases are
downloaded at runtime (nothing copyrighted is bundled).

## USB drive layout

```
/bios/neogeo.zip            Neo Geo (Metal Slug…)
/bios/scph1001.bin          PlayStation (optional)
/roms/sms/  /roms/snes/  /roms/psx/  /roms/arcade/ …   (any names work)
/retroarchplus/             created by the app: covers, game DB cache, library
```

Use only games and BIOS files you own.

## Retro Loader Prep (optional, PC)

A Windows tool (Node.js + 7-Zip) that turns a folder of downloaded games into a ready
USB drive: identifies each ROM by CRC against the libretro DATs, renames it, extracts
console archives, keeps arcade zips intact, validates BIOS by MD5, downloads covers and
writes the library in the app's format. Duplicates and files the app can't run go to the
Recycle Bin; a report explains every file. Download `RetroLoaderPrep-x.y.z.zip` from the
release; instructions (Portuguese) in [tools/preparar-pendrive/LEIAME.md](tools/preparar-pendrive/LEIAME.md).
Without it, the TV does the same identification with **Update covers**.

## Build

```sh
cd app && zip -r ../TizenRetroLoader.wgt . && cd ..
# add tizen/config.xml and an icon.png at the root of the .wgt
```

Tests (Node + jsdom, mocked Tizen filesystem):

```sh
npm i jsdom && tests/fetch-fixtures.sh && node tests/test-library.js
```

## Known limitations

- 32X: PicoDrive crashes on start in this build.
- N64 is experimental (slow); PS2/GameCube/Switch are out of reach of the TV CPU.
- Some Master System games need **Video → Vertical Sync off** for full speed, and
  European games need **PAL** (Core options → System → Refresh).

## Credits

Based on [Sype0/retroarch-tizen](https://github.com/Sype0/retroarch-tizen)
(original README in [docs/UPSTREAM.md](docs/UPSTREAM.md)) and on
[RetroArch / libretro](https://www.libretro.com/). Cover flow idea inspired by
USB Loader GX. Icons: libretro/retroarch-assets. Box art: libretro-thumbnails.

License: GPL-3.0. Not affiliated with Samsung, libretro or the RetroArch team.
