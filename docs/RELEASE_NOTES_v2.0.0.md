# SmartGlass Reborn v2.0.0 — First real release

v2 replaces the v1 concept outright. v1 invented its own protocol between a
custom XEX and a web page; the two halves agreed with each other and nothing
else, and it was rejected for exactly that reason. The v1 material is kept in
`legacy-v1-concept/` for history only.

**v2 contains no console-side code of ours and no invented protocol.** The
console side is NOVA, the plugin bundled with the Aurora dashboard, and its
documented REST API. This release is a browser client for that API:

- Authentication exactly as documented and as implemented by the public
  `xbox360-nova` Python client: `POST /authenticate` with a multipart form,
  a Bearer JWT after that, and a single automatic re-auth on 401.
- Console screen: running title, temperatures, memory, system info (CPU/DVD
  keys masked behind an explicit reveal), SMC state, System Link bandwidth,
  NOVA plugin and DashLaunch info, plus Pause/Resume via
  `POST /thread/state`. Optional 5-second auto-refresh.
- Profiles with gamerpics (`/image/profile`, BMP decoded in-page).
- Screenshots: take, list, view (BMP → PNG download), delete.
- Achievements merged from `/achievement` and `/achievement/player`.
- Session counters from `/update/notification`.
- Launch via `POST /title/launch` with locally saved favourites. NOVA has no
  library-list endpoint, so there is deliberately no game browser.

## Download

**SmartGlass-Reborn-v2.0.0.zip** — the web app (`web/`), the spec-faithful
mock server (`tools/mock_nova.py`), the client tests (`tests/nova.test.js`)
and this documentation. There is no XEX in this package: NOVA on the console
is the server side.

## Requirements

Aurora 0.7b+ with NOVA's web server enabled (documented defaults: port 9999,
`xboxhttp` / `xboxhttp`), console and browser on the same LAN. Recommended
install: copy `web/` into NOVA's WebRoot on the console and browse to the
console's own address — same origin, no cross-origin problem. Hosting the
page elsewhere only works if the console's NOVA answers cross-origin
requests, which is unverified.

## Honest status

- The client was verified against a mock that implements the published
  NOVA 0.7b.2 r1622 documentation and schemas (jrobiche, Unlicense) and
  enforces the documented auth behaviour: 23 automated checks pass,
  covering auth, re-auth on 401, launch/thread-state form fields, image
  endpoints and deletes.
- **It has not yet been connected to a real console.** The first real
  connection is the remaining proof, and these notes will not claim
  otherwise.
- Nothing in v2 talks to Microsoft, Xbox Live, or any cloud service.

## Credits

Client logic ported from **xbox360-nova** (MIT, Hudson Brendon). API
documentation by **jrobiche** (Unlicense). Prior art: Australis and
ha-xbox360-aurora.
