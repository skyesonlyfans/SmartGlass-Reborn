# SmartGlass Reborn v2

A web client for the **Aurora NOVA REST API** on a JTAG/RGH Xbox 360.

v2 is a ground-up replacement for the rejected v1 concept (preserved in
this repo's git history and the v1.0.0 release, for history only). There
is no custom console-side code and no invented protocol: the console side is
**NOVA**, the plugin bundled with the Aurora dashboard, which already exposes
a documented REST API. This app is simply a browser front end for it — every
value on screen comes from a live NOVA response, and when a request fails the
app says so.

## Requirements

- A JTAG/RGH Xbox 360 running the standard setup: the **Aurora** dashboard
  (0.7b or newer) with the **NOVA** plugin's web server enabled.
  (Skye's console already runs Aurora with XBDM and JRPC2 alongside — that
  stack is untouched by this app; NOVA is the only piece v2 talks to.)
- The console and the phone/computer running this page on the **same LAN**.
- A modern browser.

## Setup

The only console-side step is NOVA itself:

1. In Aurora, make sure the **NOVA web server is enabled**.
2. Note the port and credentials. The documented defaults are port **9999**
   with username **`xboxhttp`** and password **`xboxhttp`** — if you changed
   them in Aurora, use yours in the app's Connect screen instead.
3. Open the app (see install routes below), enter the console's IP, and
   connect.

## Install routes

1. **On the console itself (same origin, most reliable):** copy the contents
   of `web/` into Aurora's WebUI folder — the `WebRoot` directory NOVA
   reports in its plugin info (typically
   `\Device\Harddisk0\Partition1\Aurora\Plugins\WebRoot`) — then open
   `http://<console-ip>:9999/` in your phone's browser. Page and API share an
   origin, so there is no cross-origin issue at all.
2. **Any static host (GitHub Pages or a LAN server):** serve `web/` from
   anywhere and point it at the console. **Honest caveat:** browsers only let
   the page call NOVA if NOVA answers cross-origin (CORS) requests. That
   behaviour is not covered by the NOVA documentation and is **unverified
   until a real console answers** — if connections fail from a hosted copy,
   use route 1.

## Features (each maps to a real NOVA endpoint)

| Screen | Endpoints |
| --- | --- |
| Connect | `POST /authenticate` (multipart form → Bearer JWT, one automatic re-auth on 401) |
| Console — running title | `GET /title` |
| Console — temperatures | `GET /temperature` (unit honours the schema's `celsius` flag) |
| Console — memory | `GET /memory` (used/free/total) |
| Console — system | `GET /system` (motherboard, type, serial, dashboard version; CPU key and DVD key masked until you explicitly reveal them) |
| Console — SMC | `GET /smc` (tray state, AV pack, orientation, DVD media, fan targets / shutdown temps) |
| Console — pause / resume | `POST /thread/state` (`suspend=1` / `suspend=0`) |
| Console — LiNK bandwidth | `GET /systemlink/bandwidth` |
| Console — plugin / DashLaunch info | `GET /plugin`, `GET /dashlaunch` |
| Profiles | `GET /profile`, gamerpics from `GET /image/profile` (BMP, decoded in-page) |
| Screenshots | `GET /screencapture/meta` (take), `GET /screencapture/meta/list`, `GET /image/screencapture`, `DELETE /screencapture` |
| Achievements | `GET /achievement` merged with `GET /achievement/player` by achievement id |
| Session | `GET /update/notification` |
| Launch | `POST /title/launch` (form fields `exec`, `path`, `type`) |

Launch favourites are stored in the browser's local storage. Note that NOVA
offers **no library-list endpoint**, so there is no game browser — paths are
entered manually or saved as favourites. The JWT is kept in memory and the
tab's session storage only; the NOVA password is never stored.

## Roadmap note

XBDM and JRPC2 are present on the target console, so a bridge layer speaking
to those plugins is possible later (memory access, richer title control).
That is **out of scope for v2 and is not built** — v2 speaks NOVA only.

## Verification

- `tests/nova.test.js` runs `web/js/nova.js` against `tools/mock_nova.py`
  (a test double built from the published schemas) and checks the auth flow,
  the 401 re-auth, the form fields, the image endpoints and deletes —
  23 checks, all passing.
- `tools/mock_nova.py` implements the documented endpoints with
  schema-shaped payloads and enforces Bearer auth with 401s, so the same
  checks can be run with the public `xbox360-nova` Python client.

## Status (honest)

Verified against the public `xbox360-nova` client library's wire behaviour
and a spec-faithful mock of the documented API. **The first connection to a
real console is the remaining proof** — until NOVA on real hardware answers
this client, nothing here is claimed as hardware-proven.

## Credits

- **xbox360-nova** by Hudson Brendon (MIT) — the Python NOVA client;
  `web/js/nova.js` is a port of its `NovaClient`, copying its endpoint
  paths, multipart form auth and re-auth behaviour.
- **Aurora developer documentation** by jrobiche (Unlicense) — the NOVA
  0.7b.2 r1622 endpoint and schema documentation this app is built against.
- Prior art: **Australis** (a NOVA web UI) and **ha-xbox360-aurora**
  (Hudson Brendon's Home Assistant integration for Aurora + NOVA).
- Aurora and NOVA are by the Phoenix / Aurora team. Not affiliated with
  Microsoft.
