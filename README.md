# SmartGlass Reborn

A homebrew re-imagining of Xbox SmartGlass for the Xbox 360.

Microsoft shut the original SmartGlass service down. **SmartGlass Reborn** brings the
idea back as two pieces you own end to end:

1. **A companion web app** — a static site (this repo's `web/` folder, deployable to
   GitHub Pages as-is) with a console dashboard, a full touch controller, media
   transport controls, text input, and a game library launcher.
2. **An XEX module** (`xex/`, built with the open xsdk toolchain) that runs on a
   JTAG/RGH Xbox 360 and serves a small HTTP + WebSocket API on your LAN. The web
   app pairs with it using a PIN shown on your TV and then syncs live, both ways:
   companion input drives the console (you can watch the console screen react),
   and the physical controller's state streams back to the web app.

No cloud, no account, no Microsoft servers. Your console, your network, your code.

**Companion app (live):** https://skyesonlyfans.github.io/SmartGlass-Reborn/
**Release:** [v1.0.0](https://github.com/skyesonlyfans/SmartGlass-Reborn/releases/tag/v1.0.0)

```
┌────────────────────────┐        LAN (HTTP 3600 / WS)       ┌──────────────────────┐
│  Companion web app     │  ─── pair (PIN) ───────────────▶  │  Xbox 360 (JTAG/RGH) │
│  GitHub Pages / local  │  ─── input · media · launch ──▶   │  SmartGlassReborn.xex│
│  phone · tablet · PC   │  ◀── state · pad · heartbeat ──   │  HTTP + WS server    │
└────────────────────────┘                                   └──────────────────────┘
```

## Quick start (no console needed)

A Python simulator implements the exact same protocol as the XEX, so you can try
the whole experience right now:

```sh
python3 tools/simulator.py            # serves the web app + a fake console on :3600
# open http://localhost:3600  →  pair with the PIN the simulator prints (default 246810)
```

Or open the web app in **Demo mode** (on by default until you pair) — a simulated
console lives entirely in the page.

## On real hardware

1. Build the XEX (see [docs/BUILD.md](docs/BUILD.md)) or use a prebuilt
   `SmartGlassReborn.xex` from a release.
2. Copy it to your console and launch it. The TV shows the console's IP and a
   6-digit pairing PIN.
3. Open the companion app and tap **Scan Wi-Fi**: consoles running the module on
   your network appear PairDrop-style (the app scans your subnet for the
   module's open port — browsers can't hear mDNS/UDP announcements, so a scan
   is the web-native way). Tap yours, enter the PIN, and you're paired. Manual
   IP entry always works too. The pairing token is stored on both ends; you
   only pair once per device.

## Repo layout

| Path | What it is |
|---|---|
| `web/` | The companion app. Vanilla HTML/CSS/JS, no build step. GitHub Pages ready. |
| `xex/` | The Xbox 360 module in C (xsdk): HTTP server, WebSocket server, pairing, state sync. |
| `protocol/` | The wire protocol: spec summary, JSON schema, example messages. |
| `tools/simulator.py` | A faithful mock console (HTTP + WebSocket) for development and demos. |
| `tests/` | Host tests for the C protocol code and Node tests for the JS protocol client. |
| `docs/` | Architecture, build guide, protocol notes, roadmap. |

## Features (from the original SmartGlass, rebuilt)

- **Dashboard + live state sync** both ways, with pairing by TV PIN.
- **Avatar mirror**: the signed-in profile (real gamertag read from XAM) with an
  animated idling avatar in the companion — breathing, swaying, blinking, and it
  waves when tapped. The avatar is drawn from the descriptor the console reports
  (personalise it via `sgr.cfg` beside the XEX); the original streamed the
  proprietary 3D model, which homebrew cannot redistribute.
- **Full companion controller** (D-pad, ABXY, bumpers, stick clicks, analogue
  stick/trigger sliders, keyboard control) — plus media transport and text entry.
- **In-game companions**: a per-game framework with a rich **GTA V / GTA Online**
  module (live Los Santos map with POIs, tap-to-set waypoint, player/stats/
  session sync, iFruit-style actions, Refi revival-server session support),
  plus **Minecraft** and **Forza Horizon** modules.
- **Open apps and games**: the whole library + app catalogue launches by tap.
- **Aurora section**: your Aurora library, trainer counts, scan/refresh, launch.
- **XBLGhost section**: plugin status (stealth, server, KV status, gold spoof)
  and toggles, reported by the console — never invented by the app.

## Honest status

- The web app, protocol, simulator, and host tests are complete and verified
  (`make test`: C host tests, 9 Node protocol tests, simulator smoke test).
- The XEX **is built**: `SmartGlassReborn.xex`, 516,096 bytes, XEX2 magic,
  title id 0x53475242 (sha256 in the release notes). But like all homebrew here,
  **hardware behaviour is only proven once it runs on a console** — the network
  code follows the same xsdk socket patterns its own test suite proves on
  hardware, but treat the first launch as a test launch.
- The GTA/Minecraft/Forza companion data path is complete end to end
  (app ⇄ protocol ⇄ XEX/simulator state). Reading a running retail game's
  internal memory (real player position, real cash) needs a per-game plugin on
  the console; v1 ships the companion surface and sync channel with
  simulator-grade data, and the XEX holds the session state — see ROADMAP.
- Browser reality check: a page served over **HTTPS** (GitHub Pages) may be
  blocked by your browser from talking to a plain-HTTP/WebSocket device on a
  private IP (mixed-content / Private Network Access rules). The reliable setups
  are: serve `web/` on your LAN (the simulator does this; so does any static
  file server), or load the mini landing page the XEX itself serves at
  `http://<console-ip>:3600/`. See `docs/ARCHITECTURE.md` for details.

## License

MIT. SmartGlass Reborn is an unofficial homebrew project, not affiliated with
Microsoft or Xbox. "SmartGlass" is referenced descriptively as the discontinued
service this project lovingly re-creates for hardware its owners already own.
