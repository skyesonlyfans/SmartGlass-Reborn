# SmartGlass Reborn protocol v1

Transport: HTTP/1.1 on TCP **3600** for REST, WebSocket (RFC 6455) on the same
port at `/ws` for live sync. All bodies are UTF-8 JSON. Every message has
`v: 1` and a `type`. Full machine-readable schema: `protocol/schema.json`;
worked examples: `protocol/examples/`.

## Pairing

```
POST /api/v1/pair        { "pin": "246810", "deviceName": "Skye's iPhone" }
200                      { "ok": true, "token": "<32 hex>", "console": { ... } }
403                      { "ok": false, "error": "bad_pin" }
```

The PIN is shown on the console's TV screen (and log) at boot. The token is a
bearer credential for the rest of the session:

- REST: `Authorization: Bearer <token>`
- WebSocket: `ws://<console>:3600/ws?token=<token>` (browsers can't set WS headers)

## REST

| Route | Auth | Purpose |
|---|---|---|
| `GET /` | – | Embedded landing page (points at the full web app) |
| `GET /api/v1/status` | – | Liveness + console name + whether pairing is open |
| `POST /api/v1/pair` | PIN | Exchange PIN for a token |
| `GET /api/v1/state` | token | Full state snapshot (polling fallback) |
| `POST /api/v1/command` | token | One command object (same shape as WS commands) |

CORS: all API responses carry `Access-Control-Allow-Origin: *`; `OPTIONS`
preflight is answered. (Auth is by token, never cookies, so a wildcard origin
does not leak credentials.)

## WebSocket messages

Server → client:

- `hello` — on connect: console info + full state.
- `state` — full state snapshot; sent on change and every 500 ms. Carries `rev`.
- `ack` — `{ "type":"ack", "rev": N, "for": "<command type>" }` after a command.
- `event` — notable events (pairing, launch, power) for the activity feed.
- `pong` — reply to `ping`.

Client → server: `ping`, and commands:

- `input.button` — `{ "button": "A", "pressed": true }` — buttons: `A B X Y LB RB
  LS RS BACK START GUIDE DPAD_UP DPAD_DOWN DPAD_LEFT DPAD_RIGHT`.
- `input.axis` — `{ "axis": "LX|LY|RX|RY", "value": -32768..32767 }` or
  `{ "axis": "LT|RT", "value": 0..255 }`.
- `text` — `{ "text": "..." }` — text entry into the console's focused field.
- `media` — `{ "action": "play|pause|stop|next|prev|ff|rw" }`.
- `launch` — `{ "titleId": "arcade-geometry" }` — an id from the state's library.
- `power` — `{ "action": "off|restart|guide" }`. On the XEX, `guide` opens the
  system UI hook, `restart`/`off` are logged and surfaced as events in v1 (a
  homebrew title does not hard-power the console without the user asking at the
  console too — see ROADMAP).

## State object

```json
{
  "console":  { "name": "Living Room 360", "model": "Xbox 360 (JTAG/RGH)", "ip": "192.168.1.42", "dash": "17559" },
  "power":    "on",
  "title":    { "id": "dashboard", "name": "SmartGlass Reborn", "kind": "homebrew" },
  "screen":   "#1b6ac9",
  "localPad":    { "connected": true,  "buttons": ["A"], "lx": 0, "ly": 0, "rx": 0, "ry": 0, "lt": 0, "rt": 0 },
  "remotePad":   { "connected": true,  "buttons": [],     "lx": 0, "ly": 0, "rx": 0, "ry": 0, "lt": 0, "rt": 0 },
  "clients": 1,
  "library": [ { "id": "dashboard", "name": "Dashboard", "kind": "system" } ],
  "rev": 42
}
```

`screen` is the console screen's current background colour as `#rrggbb` — the web
app mirrors it live, and the XEX computes it from the *remote* pad exactly the
way `protocol.js`'s `colorForPad()` does, so both ends agree bit-for-bit.
