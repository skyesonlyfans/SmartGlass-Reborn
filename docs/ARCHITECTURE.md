# Architecture

## Pieces

### 1. Companion web app (`web/`)
Static, dependency-free, no build step. Three layers:

- `js/protocol.js` — the pure wire protocol: message builders, validation, the
  button map, and pad-state math. Shared verbatim between browser and Node tests
  (UMD export), so what the tests prove is what the page runs.
- `js/app.js` — `SmartGlassClient`: connection state machine
  (`idle → pairing → live ⇄ reconnecting`), WebSocket primary transport with
  REST-polling fallback, heartbeat, exponential-backoff reconnect, token storage.
  Also contains the in-page **demo console**, a simulator with the same message
  surface as the real protocol, used until a real console is paired.
- `index.html` + `css/app.css` — the UI: connection/pairing panel, dashboard
  (status, now-playing, live "screen mirror" swatch), touch controller, media
  transport, text input, library launcher, activity feed.

### 2. XEX module (`xex/`)
C, built with xsdk against `libxsdk.a`, following the SDK's own samples:

- `main.c` — boot (log, splash, GPU/present/text), the render loop, and local pad
  polling. The screen shows console name, IP, pairing PIN, connected clients and
  the last companion command; its background colour is *driven by companion
  input* (left stick X → red, right stick Y → green, right trigger → blue),
  which makes sync visible on the TV with no extra tooling.
- `sg_http.c` — HTTP/1.1 server on TCP 3600: REST API, CORS (the companion may be
  served from another origin), OPTIONS preflight, and a small embedded landing
  page. One thread accepts; each connection is handled on the accept thread
  except WebSocket upgrades, which get a bounded pool of client threads (4).
- `sg_ws.c` — RFC 6455 WebSocket: SHA-1 + Base64 handshake (`sg_sha1.c`,
  `sg_util.c`), masked client frame decode, text frame encode, ping/pong.
- `sg_state.c` — the single shared state (console info, companion pad, local pad,
  now-playing, pairing PIN, issued token, client count, event log ring) behind a
  mutex. State JSON is broadcast to WS clients on change and at 2 Hz.
- `sg_pair.c` — pairing: a 6-digit PIN generated at boot; `POST /api/v1/pair`
  with the right PIN returns a 32-hex-char session token. REST commands and the
  WS upgrade require `Authorization: Bearer <token>` (WS: `?token=` query, as
  browsers cannot set WS headers). Tokens persist for the session only.
- `sg_json.c` — a deliberately tiny JSON reader (string/int/bool field lookup).
  The protocol's messages are flat by design, so a full parser is unjustified.

Threads: main (render/input), accept loop, ≤4 WS clients. All shared state goes
through `sg_state`'s mutex; WS client sockets are owned by their thread.

### 3. Simulator (`tools/simulator.py`)
Stdlib-only Python implementing the same REST + WS surface and serving `web/`,
so the full pairing/input/state loop is testable without a console. Its PIN is
fixed (`246810`, override with `SGR_PIN`) to keep demos reproducible.

## Sync model

- **State flows down**: the console is the source of truth. It broadcasts a
  `state` message (see `protocol/`) on every change and every 500 ms.
- **Commands flow up**: `input.button`, `input.axis`, `text`, `media`, `launch`,
  `power` messages (WS) or `POST /api/v1/command` (REST). Commands are
  fire-and-forget with an `ack` reply carrying the applied state revision.
- **Revisions**: every state mutation bumps `rev`; clients drop out-of-order
  state, which makes the REST fallback and WS stream safe to interleave.

## The HTTPS/LAN caveat (read this before deploying to Pages)

GitHub Pages serves HTTPS. Browsers increasingly refuse HTTPS pages access to
plain HTTP/WS endpoints on private IPs (mixed content + Private Network Access).
In practice, current Chrome/Edge block it; Firefox may warn. Supported setups:

1. **LAN-hosted app (recommended):** serve `web/` from anything on your network —
   `python3 tools/simulator.py --serve-only`, `npx serve web`, a NAS, the
   console's own landing page links — over HTTP. Full sync, no browser fights.
2. **GitHub Pages:** works for the demo console and for consoles reached via a
   TLS-terminating tunnel you control; direct LAN sync depends on your browser's
   PNA policy (some allow it after a permission prompt for the local-network
   permission). The Pages deployment is included because it is the best showcase
   and demo surface, and the code is identical in both cases.

## Security posture

This is LAN homebrew: the PIN gate + bearer token keep casual devices out, and
traffic is unencrypted HTTP/WS inside your own network — the same posture as the
original SmartGlass's local discovery. Do not port-forward port 3600.
