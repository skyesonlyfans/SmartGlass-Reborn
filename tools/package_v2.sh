#!/bin/sh
# Build dist/SmartGlass-Reborn-v2.0.0.zip — web app + mock + tests + docs.
# v2 has no console-side code of ours (NOVA on the console is the server),
# so there is deliberately no XEX in this package.
set -eu
cd "$(dirname "$0")/.."
OUT="dist/SmartGlass-Reborn-v2.0.0.zip"
mkdir -p dist
rm -f "$OUT"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
PKG="$STAGE/SmartGlass-Reborn-v2.0.0"
mkdir -p "$PKG"
cp -r web "$PKG/web"
cp tools/mock_nova.py "$PKG/tools/mock_nova.py" 2>/dev/null || { mkdir -p "$PKG/tools"; cp tools/mock_nova.py "$PKG/tools/"; }
mkdir -p "$PKG/tests" "$PKG/docs"
cp tests/nova.test.js "$PKG/tests/"
cp README.md LICENSE "$PKG/"
cp docs/RELEASE_NOTES_v2.0.0.md "$PKG/docs/"
(cd "$STAGE" && zip -qr "$OLDPWD/$OUT" "SmartGlass-Reborn-v2.0.0")
echo "Built $OUT"
unzip -l "$OUT"
sha256sum "$OUT"
