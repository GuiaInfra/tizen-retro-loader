#!/bin/sh
# Downloads the libretro-database DATs used by tests/test-library.js
set -e
cd "$(dirname "$0")/fixtures"
B=https://raw.githubusercontent.com/libretro/libretro-database/master/metadat
curl -fsSL -o "Sega - Master System - Mark III.dat" "$B/no-intro/Sega%20-%20Master%20System%20-%20Mark%20III.dat"
curl -fsSL -o "FBNeo - Arcade Games.dat" "$B/fbneo-split/FBNeo%20-%20Arcade%20Games.dat"
echo "fixtures ok"
