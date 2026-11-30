#!/usr/bin/env python3
"""mock_nova.py — a test double of the REAL Aurora NOVA REST API.

This is NOT a console and NOT a product feature. It implements the documented
NOVA 0.7b.2 r1622 endpoints (jrobiche, "Aurora developer documentation",
Unlicense) with example-shaped payloads taken from the published JSON
schemas, so clients of the real API — xbox360-nova (Python) and this repo's
web/js/nova.js — can be verified against the documented wire protocol
without hardware.

Behaviour copied from the real API documentation:
  * POST /authenticate takes form fields username/password (multipart per
    the docs; urlencoded also accepted — see parse_multipart) and
    returns {"token": "..."}; wrong credentials get HTTP 401.
  * Every other endpoint requires "Authorization: Bearer <token>" and
    answers 401 without a valid one.
  * Images are BMP bytes; unknown uuids get 404; DELETE answers 204.

Test-double-only choices and controls (NOT part of the NOVA API, labelled
as such):
  * Issuing a new token invalidates the previous one. The real API
    documentation does not state this either way; the double does it so
    clients' re-auth-on-401 path can be exercised.
  * POST /__test/expire-token  — invalidate the current token immediately.
  * GET  /__test/stats         — {auth_count, last_launch, last_thread_state}.

CORS headers (Access-Control-Allow-Origin: *) are a test-double convenience
for browser development against this mock. Whether real NOVA answers
cross-origin requests is NOT documented and is unverified.

Usage: python3 tools/mock_nova.py [port]   (default 9999)
Credentials: xboxhttp / xboxhttp (the documented NOVA defaults),
override with MOCK_NOVA_USER / MOCK_NOVA_PASS.
"""

import json
import os
import struct
import sys
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

USERNAME = os.environ.get("MOCK_NOVA_USER", "xboxhttp")
PASSWORD = os.environ.get("MOCK_NOVA_PASS", "xboxhttp")

TITLE_ID = "0x4D5307ED"


def make_bmp(width, height, pixel_fn):
    """Minimal uncompressed 32bpp BMP (BGRA), bottom-up rows."""
    row = width * 4
    pixels = bytearray()
    for y in range(height - 1, -1, -1):  # bottom-up
        for x in range(width):
            r, g, b = pixel_fn(x, y)
            pixels += bytes((b, g, r, 255))
    header_size = 14 + 40
    file_size = header_size + len(pixels)
    out = bytearray()
    out += b"BM"
    out += struct.pack("<IHHI", file_size, 0, 0, header_size)
    out += struct.pack(
        "<IiiHHIIiiII", 40, width, height, 1, 32, 0, len(pixels), 2835, 2835, 0, 0
    )
    out += pixels
    return bytes(out)


def capture_pixels(seed):
    def fn(x, y):
        return ((x + seed) % 256, (y * 255) // 360, (x * y + seed) % 256)

    return fn


PROFILE_COLORS = [(64, 128, 224), (224, 128, 64), (64, 200, 120), (180, 80, 200)]


class State:
    def __init__(self):
        self.token = None
        self.token_serial = 0
        self.auth_count = 0
        self.captures = {}  # filename -> (meta dict, bmp bytes)
        self.counters = {"achievements": 2, "profiles": 1, "screencapture": 0, "title": 1}
        self.last_launch = None
        self.last_thread_state = None


STATE = State()

TITLE = {
    "disc": {"count": 1, "current": 0},
    "mediaid": "0x2A3F9C1D",
    "path": "\\Device\\Harddisk0\\Partition1\\Games\\MockGame\\default.xex",
    "resolution": {"height": 720, "width": 1280},
    "titleid": TITLE_ID,
    "tuver": 3,
    "version": {"base": "0x00000003", "current": "0x00000005"},
}

TEMPERATURE = {"case": 41.0, "celsius": True, "cpu": 62.5, "gpu": 58.0, "memory": 49.5}

MEMORY = {"free": 423395328, "total": 536870912, "used": 113475584}

SYSTEM = {
    "console": {"motherboard": "Trinity", "type": "Retail"},
    "consoleid": "012345678901",
    "cpukey": "0123456789ABCDEF0123456789ABCDEF",
    "dvdkey": "FEDCBA9876543210FEDCBA9876543210",
    "serial": "012345678901",
    "version": {"build": 17559, "major": 2, "minor": 0, "qfe": 0},
}

SMC = {
    "avpack": 1,
    "dvdmediatype": 1,
    "smcversion": "3.1",
    "temperature": {
        "celsius": True,
        "max": {"cpu": 85.0, "gpu": 80.0, "memory": 80.0},
        "target": {"cpu": 75.0, "gpu": 70.0, "memory": 70.0},
    },
    "tiltstate": 1,
    "traystate": 4,
}

PROFILES = [
    {"gamerscore": 12500, "gamertag": "MockPlayer", "index": 0, "signedin": 1, "xuid": "0000000000000001"},
    {"gamerscore": 0, "gamertag": "", "index": 1, "signedin": 0, "xuid": "0000000000000000"},
]

BANDWIDTH = {"bytes": {"downstream": 1048576, "upstream": 262144}, "rate": {"downstream": 12.5, "upstream": 3.25}}

ACHIEVEMENTS = [
    {
        "cred": 15,
        "hidden": 0,
        "id": 1,
        "imageid": 0,
        "strings": {"caption": "Mock Achievement One", "description": "Unlocked text one.", "unachieved": "Locked text one."},
        "type": 1,
    },
    {
        "cred": 25,
        "hidden": 0,
        "id": 2,
        "imageid": 1,
        "strings": {"caption": "Mock Achievement Two", "description": "Unlocked text two.", "unachieved": "Locked text two."},
        "type": 3,
    },
]

ACHIEVEMENT_PLAYER = [
    {"id": 1, "player": [1, 0, 0, 0]},
    {"id": 2, "player": [0, 0, 0, 0]},
]

PLUGIN = {
    "features": {
        "achievements": 1,
        "debugger": 1,
        "gamepad": 1,
        "httpdaemon": 1,
        "multidisc": 1,
        "network": 0,
        "systemlink": 1,
        "threads": 1,
        "trainers": 0,
    },
    "path": {
        "launcher": "\\Device\\Harddisk0\\Partition1\\Aurora\\Aurora.xex",
        "root": "\\Device\\Harddisk0\\Partition1\\Aurora\\Plugins",
        "user": "\\Device\\Harddisk0\\Partition1\\Aurora\\Plugins\\UserData",
        "web": "\\Device\\Harddisk0\\Partition1\\Aurora\\Plugins\\WebRoot",
    },
    "version": {"api": 3, "number": {"build": 1622, "major": 0, "minor": 7, "type": 2}},
}

DASHLAUNCH = {
    "options": [
        {"id": 0, "category": "Net", "name": "pingpatch", "value": "true"},
        {"id": 1, "category": "Behavior", "name": "contpatch", "value": "false"},
        {"id": 2, "category": "Behavior", "name": "xblapatch", "value": "false"},
        {"id": 3, "category": "Behavior", "name": "licpatch", "value": "false"},
        {"id": 4, "category": "Behavior", "name": "nxemini", "value": "true"},
        {"id": 5, "category": "Plugins", "name": "plugin1", "value": "Hdd1:\\Plugins\\XBDM.xex"},
        {"id": 6, "category": "Plugins", "name": "plugin2", "value": "Hdd1:\\Plugins\\JRPC2.xex"},
        {"id": 7, "category": "Paths", "name": "Default", "value": "Hdd1:\\Aurora\\Aurora.xex"},
    ],
    "version": {"kernel": 17559, "number": {"build": 0, "major": 3, "minor": 21}},
}


def parse_multipart(handler):
    ctype = handler.headers.get("Content-Type", "")
    if "application/x-www-form-urlencoded" in ctype:
        # The real xbox360-nova Python client sends plain-string form
        # fields urlencoded (aiohttp FormData behaviour), and real NOVA
        # accepts it — the working Home Assistant integration is the
        # evidence. The docs name multipart; accept both, like the
        # real server evidently does.
        length = int(handler.headers.get("Content-Length", 0))
        body = handler.rfile.read(length).decode("utf-8", "replace")
        return {k: v[0] for k, v in parse_qs(body, keep_blank_values=True).items()}
    if "multipart/form-data" not in ctype:
        return {}
    boundary = None
    for part in ctype.split(";"):
        part = part.strip()
        if part.startswith("boundary="):
            boundary = part[len("boundary="):].strip().strip('"')
    if not boundary:
        return {}
    length = int(handler.headers.get("Content-Length", 0))
    body = handler.rfile.read(length)
    fields = {}
    delimiter = b"--" + boundary.encode()
    for chunk in body.split(delimiter):
        if b"\r\n\r\n" not in chunk:
            continue
        head, _, value = chunk.partition(b"\r\n\r\n")
        name = None
        for line in head.split(b"\r\n"):
            if line.lower().startswith(b"content-disposition:"):
                for seg in line.split(b";"):
                    seg = seg.strip()
                    if seg.startswith(b'name="') and seg.endswith(b'"'):
                        name = seg[6:-1].decode()
        if name is not None:
            fields[name] = value.rstrip(b"\r\n").decode("utf-8", "replace") if value.endswith(b"\r\n") else value.decode("utf-8", "replace")
    return fields


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("mock_nova: %s\n" % (fmt % args))

    # -- helpers ---------------------------------------------------------
    def _send(self, code, body=b"", content_type="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _authed(self):
        auth = self.headers.get("Authorization", "")
        return STATE.token is not None and auth == "Bearer " + STATE.token

    def _require_auth(self):
        if self._authed():
            return True
        self._send(401, {"error": "unauthorized"})
        return False

    # -- CORS preflight (test-double convenience) ------------------------
    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Content-Length", "0")
        self.end_headers()

    # -- routes ----------------------------------------------------------
    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path == "/__test/expire-token":
            STATE.token = None
            self._send(200, {"expired": True})
            return
        if path == "/authenticate":
            fields = parse_multipart(self)
            if fields.get("username") == USERNAME and fields.get("password") == PASSWORD:
                STATE.token_serial += 1
                STATE.auth_count += 1
                STATE.token = "mock-jwt-%d" % STATE.token_serial
                self._send(200, {"token": STATE.token})
            else:
                self._send(401, {"error": "unauthorized"})
            return
        if not self._require_auth():
            return
        if path == "/thread/state":
            fields = parse_multipart(self)
            if "suspend" not in fields:
                self._send(400, {"error": "missing suspend field"})
                return
            STATE.last_thread_state = fields
            self._send(202, {})
            return
        if path == "/title/launch":
            fields = parse_multipart(self)
            if not all(k in fields for k in ("exec", "path", "type")):
                self._send(400, {"error": "missing exec/path/type field"})
                return
            STATE.last_launch = fields
            STATE.counters["title"] += 1
            self._send(202, {}, content_type="text/html")
            return
        self._send(404, {"error": "not found"})

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)
        if path == "/__test/stats":
            self._send(200, {
                "auth_count": STATE.auth_count,
                "last_launch": STATE.last_launch,
                "last_thread_state": STATE.last_thread_state,
            })
            return
        if not self._require_auth():
            return
        if path == "/title":
            self._send(200, TITLE)
        elif path == "/temperature":
            self._send(200, TEMPERATURE)
        elif path == "/memory":
            self._send(200, MEMORY)
        elif path == "/system":
            self._send(200, SYSTEM)
        elif path == "/smc":
            self._send(200, SMC)
        elif path == "/profile":
            self._send(200, PROFILES)
        elif path == "/systemlink/bandwidth":
            self._send(200, BANDWIDTH)
        elif path == "/achievement":
            self._send(200, ACHIEVEMENTS)
        elif path == "/achievement/player":
            self._send(200, ACHIEVEMENT_PLAYER)
        elif path == "/update/notification":
            self._send(200, dict(STATE.counters))
        elif path == "/plugin":
            self._send(200, PLUGIN)
        elif path == "/dashlaunch":
            self._send(200, DASHLAUNCH)
        elif path == "/screencapture/meta":
            meta = self._take_capture()
            self._send(200, meta)
        elif path == "/screencapture/meta/list":
            self._send(200, [m for m, _ in STATE.captures.values()])
        elif path == "/image/profile":
            idx_raw = (query.get("uuid") or [""])[0]
            try:
                idx = int(idx_raw)
            except ValueError:
                idx = -1
            if 0 <= idx < len(PROFILES):
                color = PROFILE_COLORS[idx % len(PROFILE_COLORS)]
                bmp = make_bmp(64, 64, lambda x, y, c=color: c)
                self._send(200, bmp, content_type="image/bmp")
            else:
                self._send(404, {"error": "not found"})
        elif path == "/image/screencapture":
            name = (query.get("uuid") or [""])[0]
            entry = STATE.captures.get(name)
            if entry is None:
                self._send(404, {"error": "not found"})
            else:
                self._send(200, entry[1], content_type="image/bmp")
        else:
            self._send(404, {"error": "not found"})

    def do_DELETE(self):
        parsed = urlparse(self.path)
        if parsed.path != "/screencapture":
            self._send(404, {"error": "not found"})
            return
        if not self._require_auth():
            return
        query = parse_qs(parsed.query)
        name = (query.get("uuid") or [""])[0]
        if not name:
            self._send(400, {"error": "invalid filename"})
            return
        if name not in STATE.captures:
            self._send(404, {"error": "not found"})
            return
        del STATE.captures[name]
        self._send(204)

    def _take_capture(self):
        now = datetime.now(timezone.utc)
        timestamp = now.strftime("%Y%m%d%H%M%S") + "%03d" % (now.microsecond // 1000)
        filename = TITLE_ID[2:] + timestamp
        bmp = make_bmp(640, 360, capture_pixels(len(filename) % 251))
        meta = {
            "filename": filename,
            "filesize": len(bmp),
            "info": {"format": "A8R8G8B8", "height": 360, "width": 640},
            "timestamp": timestamp,
            "titleid": TITLE_ID,
        }
        STATE.captures[filename] = (meta, bmp)
        STATE.counters["screencapture"] += 1
        return meta


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get("MOCK_NOVA_PORT", "9999"))
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print("mock_nova listening on port %d (test double of the Aurora NOVA API)" % port, flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
