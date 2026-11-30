# SmartGlass Reborn v1.0.0 — First public release

A homebrew re-imagining of Xbox SmartGlass for the Xbox 360: a static companion
web app synced live over your LAN to an XEX module on a JTAG/RGH console.
No cloud, no account, no Microsoft servers.

## Download

**SmartGlass-Reborn-v1.0.0.zip** — contains:
- `console-bundle/SmartGlassReborn.xex` — the console module (516,096 B, XEX2,
  title id 0x53475242, sha256 `7aa389b0e9da5842af9c5d72bfca7d4197e6a8029d351c4f716168a17b112a81`)
- `console-bundle/sgr.cfg` + README.txt — install steps and avatar config
- Full source: web app, XEX source, protocol spec, simulator, tests

## What's in it

- PIN pairing (PIN shown on the TV), live state sync both ways (WebSocket,
  REST fallback), reconnect with backoff
- Animated avatar mirror of the signed-in profile (real gamertag from XAM)
- Full companion controller, media transport, text entry
- GTA V + GTA Online (Refi) companion — live map, tap-to-waypoint, session
  stats — plus Minecraft and Forza Horizon modules
- Apps & games launcher, Aurora section, XBLGhost section
- Python simulator + in-app demo mode: try everything with no console
  (`python3 tools/simulator.py`, PIN 246810)

## Companion app

Live on GitHub Pages (demo mode + pairing where the browser's local-network
rules allow), and fully supported served from your own LAN — see the README's
HTTPS/LAN note.

## Known notes (honest)

- The XEX is built and verified in CI-style host tests, but has **not yet been
  run on real hardware** — treat the first console launch as a test launch.
- Reading a running retail game's internal memory (real GTA player position /
  cash) needs a per-game console plugin; v1 ships the complete companion
  surface and sync channel with simulator-grade data.
- Never port-forward port 3600; this is LAN homebrew.
