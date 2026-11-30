# Roadmap

**v1 (this release)** — pairing by PIN, live state sync, companion controller
(sticks/triggers/buttons), media transport, text entry, library launcher surface,
activity feed, simulator + demo mode, GitHub Pages deployment.

Next, in rough order:

- Launch real titles from the library (Xam launch-by-path from a `library.cfg`
  beside the XEX), instead of the v1 surface-and-log behaviour.
- Power actions with at-console confirmation for `off`/`restart`.
- On-screen keyboard hook: route `text` into the system keyboard result.
- Multiple paired devices with per-device names and revoke.
- mDNS/Bonjour advertisement so the app finds the console without typing an IP.
- Optional TLS via a self-signed cert for browsers that demand it for PNA.
- Screenshots: pull the front buffer over the API for a true screen mirror.
