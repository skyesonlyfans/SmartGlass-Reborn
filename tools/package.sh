#!/bin/sh
# Assemble dist/SmartGlassReborn/ (console bundle) and the source+release zip.
set -e
cd "$(dirname "$0")/.."
XEX="xex/build/smartglass-reborn.xex"
if [ ! -f "$XEX" ]; then
    echo "error: $XEX not built — see docs/BUILD.md" >&2
    exit 1
fi
head -c4 "$XEX" | grep -q XEX2 || { echo "error: $XEX lacks XEX2 magic" >&2; exit 1; }

rm -rf dist
mkdir -p dist/SmartGlassReborn
cp "$XEX" dist/SmartGlassReborn/SmartGlassReborn.xex
cp xex/sgr.cfg.example dist/SmartGlassReborn/sgr.cfg
cat > dist/SmartGlassReborn/README.txt <<'EOF'
SmartGlass Reborn — Xbox 360 homebrew companion
================================================

1. Copy this whole folder to your console (e.g. Hdd1:\Homebrew\SmartGlassReborn\).
2. Launch SmartGlassReborn.xex. The TV shows the console IP and a 6-digit PIN.
3. Open the companion web app (GitHub Pages, or serve web/ on your LAN —
   python3 tools/simulator.py --serve-only also works as a static host),
   enter the IP + PIN, and you're paired.
4. Optional: edit sgr.cfg to personalise the mirrored avatar.

Back on the physical controller exits. Never port-forward port 3600.
EOF

mkdir -p dist/release/smartglass-reborn/xex
cp -r README.md LICENSE Makefile docs protocol tools tests web .github dist/release/smartglass-reborn/
cp -r xex/src xex/CMakeLists.txt xex/run_host_tests.sh xex/sgr.cfg.example dist/release/smartglass-reborn/xex/
cp -r dist/SmartGlassReborn dist/release/smartglass-reborn/console-bundle
(cd dist/release && zip -qr ../SmartGlass-Reborn-v1.0.0.zip smartglass-reborn)
echo "built dist/SmartGlass-Reborn-v1.0.0.zip"
sha256sum dist/SmartGlass-Reborn-v1.0.0.zip
