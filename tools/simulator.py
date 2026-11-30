#!/usr/bin/env python3
"""SmartGlass Reborn — mock console simulator.

Implements the exact v1 protocol of the XEX (REST + WebSocket on :3600) and
serves the companion web app, so the full pairing/input/state loop can be
tried and tested without a console:

    python3 tools/simulator.py [--port 3600] [--serve-only]

Pair with the PIN printed at startup (default 246810, override SGR_PIN).
--serve-only skips the console simulation API auth (still serves the app).
Stdlib only.
"""
import argparse
import base64
import hashlib
import json
import os
import socket
import struct
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
PIN = os.environ.get("SGR_PIN", "246810")
SERVE_ONLY = False  # set by --serve-only: static app host, no simulated console API
TOKEN = "simulatortoken0123456789abcdef"

BUTTONS = ["A", "B", "X", "Y", "LB", "RB", "LS", "RS", "BACK", "START", "GUIDE",
           "DPAD_UP", "DPAD_DOWN", "DPAD_LEFT", "DPAD_RIGHT"]

LIBRARY = [
    {"id": "gta5", "name": "Grand Theft Auto V", "kind": "game"},
    {"id": "gta-online", "name": "GTA Online (Refi)", "kind": "game"},
    {"id": "minecraft", "name": "Minecraft: Xbox 360 Edition", "kind": "game"},
    {"id": "forza-horizon", "name": "Forza Horizon", "kind": "game"},
    {"id": "halo4", "name": "Halo 4", "kind": "game"},
    {"id": "skyrim", "name": "The Elder Scrolls V: Skyrim", "kind": "game"},
    {"id": "dashboard", "name": "Dashboard", "kind": "system"},
    {"id": "app-netflix", "name": "Netflix", "kind": "app"},
    {"id": "app-youtube", "name": "YouTube", "kind": "app"},
    {"id": "app-viu", "name": "Viu", "kind": "app"},
    {"id": "app-twitch", "name": "Twitch", "kind": "app"},
    {"id": "app-spotify", "name": "Spotify", "kind": "app"},
    {"id": "app-ie", "name": "Internet Explorer", "kind": "app"},
    {"id": "app-media", "name": "Media Player", "kind": "app"},
    {"id": "app-settings", "name": "Settings", "kind": "system"},
]


def empty_pad():
    return {"connected": False, "buttons": [], "lx": 0, "ly": 0, "rx": 0, "ry": 0, "lt": 0, "rt": 0}


def color_for_pad(pad):
    dim = 255 - pad["lt"]
    r = ((pad["lx"] + 32768) >> 8) * dim // 255
    g = ((pad["ry"] + 32768) >> 8) * dim // 255
    b = pad["rt"] * dim // 255
    return "#%02x%02x%02x" % (r, g, b)


class Console:
    def __init__(self):
        self.lock = threading.Lock()
        self.rev = 1
        self.event = ""
        self.clients = []
        self.state = {
            "console": {"name": "Living Room 360 (simulator)", "model": "Xbox 360 (JTAG/RGH)", "ip": "127.0.0.1", "dash": "17559"},
            "power": "on",
            "title": {"id": "dashboard", "name": "SmartGlass Reborn", "kind": "homebrew"},
            "screen": "#808000",
            "profile": {
                "gamertag": "SkyeProbably", "gamerscore": 12480, "presence": "Online — Dashboard",
                "avatar": {"skin": "light", "hair": "bob", "hairColor": "#23202a", "top": "tee",
                           "topColor": "#7ac74f", "bottom": "jeans", "bottomColor": "#33507a",
                           "shoes": "sneakers", "accessory": "none"},
            },
            "localPad": dict(empty_pad(), connected=True),
            "remotePad": empty_pad(),
            "clients": 0,
            "library": LIBRARY,
            "gameCompanion": {"gta": {"mode": "story", "character": "Franklin", "cash": 45210,
                                       "bank": 1289000, "wanted": 0, "player": {"x": 0.52, "y": 0.60},
                                       "waypoint": None, "radio": "Radio Mirror Park", "session": None}},
            "aurora": {"installed": True, "version": "1.3.0", "theme": "Default",
                       "games": [{"id": "gta5", "name": "Grand Theft Auto V", "trainers": 2},
                                 {"id": "minecraft", "name": "Minecraft: Xbox 360 Edition", "trainers": 0},
                                 {"id": "halo4", "name": "Halo 4", "trainers": 1}],
                       "updates": 1, "lastScan": "today"},
            "ghost": {"loaded": True, "stealth": True, "server": "Refi (GTA Online revival)",
                      "kvStatus": "Clean (simulated)", "spoofGold": False, "lastConnect": "today"},
            "rev": 1,
        }

    def snapshot(self):
        with self.lock:
            self.state["screen"] = color_for_pad(self.state["remotePad"])
            self.state["clients"] = len(self.clients)
            self.state["rev"] = self.rev
            return json.loads(json.dumps(self.state))

    def apply(self, cmd):
        with self.lock:
            s = self.state
            t = cmd.get("type")
            if t == "input.button":
                pad = s["remotePad"]
                pad["connected"] = True
                if cmd.get("pressed") and cmd["button"] not in pad["buttons"]:
                    pad["buttons"].append(cmd["button"])
                if not cmd.get("pressed") and cmd["button"] in pad["buttons"]:
                    pad["buttons"].remove(cmd["button"])
            elif t == "input.axis":
                s["remotePad"]["connected"] = True
                s["remotePad"][cmd["axis"].lower()] = cmd["value"]
            elif t == "launch":
                title = next((x for x in LIBRARY if x["id"] == cmd.get("titleId")), None)
                if not title:
                    return False
                s["title"] = {"id": title["id"], "name": title["name"], "kind": title["kind"]}
                s["profile"]["presence"] = "Playing " + title["name"]
                self.event = "Launched " + title["name"]
            elif t in ("media", "text", "power"):
                self.event = "%s: %s" % (t, cmd.get("action") or cmd.get("text", ""))
            elif t == "game.action":
                g = s["gameCompanion"]["gta"]
                if cmd.get("game") == "gta" and cmd.get("action") == "setWaypoint":
                    d = cmd.get("data", {})
                    g["waypoint"] = {"x": d.get("x"), "y": d.get("y"), "name": d.get("name", "Custom waypoint")}
                if cmd.get("game") == "gta" and cmd.get("action") == "joinOnline":
                    g["mode"] = "online"
                    g["session"] = {"server": "Refi", "players": 9, "rank": 5}
                if cmd.get("game") == "gta" and cmd.get("action") == "leaveOnline":
                    g["mode"] = "story"; g["session"] = None
                self.event = "Game companion %s: %s" % (cmd.get("game"), cmd.get("action"))
            elif t == "aurora.action":
                if cmd.get("action") == "scan":
                    s["aurora"]["lastScan"] = "just now"; s["aurora"]["updates"] = 0
                self.event = "Aurora: " + str(cmd.get("action"))
            elif t == "ghost.action":
                if cmd.get("action") == "toggleStealth":
                    s["ghost"]["stealth"] = not s["ghost"]["stealth"]
                if cmd.get("action") == "toggleSpoofGold":
                    s["ghost"]["spoofGold"] = not s["ghost"]["spoofGold"]
                self.event = "XBLGhost: " + str(cmd.get("action"))
            elif t == "ping":
                return True
            else:
                return False
            self.rev += 1
            return True

    def broadcast(self):
        snap = self.snapshot()
        dead = []
        for send in list(self.clients):
            try:
                send({"v": 1, "type": "state", "state": snap})
                if self.event:
                    send({"v": 1, "type": "event", "text": self.event})
            except Exception:
                dead.append(send)
        for send in dead:
            if send in self.clients:
                self.clients.remove(send)
        self.event = ""


CONSOLE = Console()

# ---------------- WebSocket (RFC 6455, server side) ----------------

def ws_accept(key):
    digest = hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()
    return base64.b64encode(digest).decode()


def ws_send(sock, payload):
    data = payload.encode() if isinstance(payload, str) else payload
    header = bytearray([0x81])
    if len(data) < 126:
        header.append(len(data))
    elif len(data) <= 0xFFFF:
        header.append(126); header += struct.pack(">H", len(data))
    else:
        header.append(127); header += struct.pack(">Q", len(data))
    sock.sendall(bytes(header) + data)


def ws_recv(sock):
    def read(n):
        buf = b""
        while len(buf) < n:
            chunk = sock.recv(n - len(buf))
            if not chunk:
                raise ConnectionError("closed")
            buf += chunk
        return buf
    hdr = read(2)
    opcode = hdr[0] & 0x0F
    masked = hdr[1] & 0x80
    length = hdr[1] & 0x7F
    if length == 126:
        length = struct.unpack(">H", read(2))[0]
    elif length == 127:
        length = struct.unpack(">Q", read(8))[0]
    mask = read(4) if masked else b"\x00" * 4
    payload = bytearray(read(length)) if length else bytearray()
    for i in range(len(payload)):
        payload[i] ^= mask[i % 4]
    return opcode, bytes(payload)


# ---------------- HTTP handler ----------------

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("[sim] " + (fmt % args) + "\n")

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def _authed(self):
        if self.headers.get("Authorization") == "Bearer " + TOKEN:
            return True
        qs = parse_qs(urlparse(self.path).query)
        return qs.get("token", [""])[0] == TOKEN

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if SERVE_ONLY and (path.startswith("/api") or path == "/ws"):
            return self._json(404, {"ok": False, "error": "serve_only"})
        if path == "/ws":
            return self._ws()
        if path == "/api/v1/status":
            return self._json(200, {"ok": True, "name": "SmartGlass Reborn", "protocol": 1,
                                    "clients": len(CONSOLE.clients), "pairing": "pin"})
        if path == "/api/v1/state":
            if not self._authed():
                return self._json(403, {"ok": False, "error": "unauthorized"})
            return self._json(200, CONSOLE.snapshot())
        return self._static(path)

    def do_POST(self):
        path = urlparse(self.path).path
        if SERVE_ONLY:
            return self._json(404, {"ok": False, "error": "serve_only"})
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            return self._json(400, {"ok": False, "error": "bad_json"})
        if path == "/api/v1/pair":
            if str(body.get("pin")) == PIN:
                return self._json(200, {"ok": True, "token": TOKEN})
            return self._json(403, {"ok": False, "error": "bad_pin"})
        if path == "/api/v1/command":
            if not self._authed():
                return self._json(403, {"ok": False, "error": "unauthorized"})
            if CONSOLE.apply(body):
                CONSOLE.broadcast()
                return self._json(200, {"ok": True, "rev": CONSOLE.rev})
            return self._json(400, {"ok": False, "error": "unknown_command"})
        return self._json(404, {"ok": False, "error": "not_found"})

    def _static(self, path):
        if path in ("/", ""):
            path = "/index.html"
        full = os.path.normpath(os.path.join(WEB, path.lstrip("/")))
        if not full.startswith(WEB) or not os.path.isfile(full):
            return self._json(404, {"ok": False, "error": "not_found"})
        ctype = {".html": "text/html", ".css": "text/css", ".js": "text/javascript",
                 ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json"}.get(
                     os.path.splitext(full)[1], "application/octet-stream")
        with open(full, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _ws(self):
        if not self._authed():
            return self._json(403, {"ok": False, "error": "unauthorized"})
        key = self.headers.get("Sec-WebSocket-Key")
        if not key:
            return self._json(400, {"ok": False, "error": "no_ws_key"})
        self.send_response(101, "Switching Protocols")
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", ws_accept(key))
        self.end_headers()
        sock = self.connection
        send_lock = threading.Lock()

        def send(obj):
            with send_lock:
                ws_send(sock, json.dumps(obj))

        CONSOLE.clients.append(send)
        try:
            send({"v": 1, "type": "hello", "state": CONSOLE.snapshot()})
            while True:
                opcode, payload = ws_recv(sock)
                if opcode == 8:
                    break
                if opcode == 9:
                    continue
                try:
                    cmd = json.loads(payload or b"{}")
                except ValueError:
                    continue
                if cmd.get("type") == "ping":
                    send({"v": 1, "type": "pong"})
                elif CONSOLE.apply(cmd):
                    send({"v": 1, "type": "ack", "rev": CONSOLE.rev, "for": cmd.get("type")})
                    CONSOLE.broadcast()
        except (ConnectionError, OSError):
            pass
        finally:
            if send in CONSOLE.clients:
                CONSOLE.clients.remove(send)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=3600)
    ap.add_argument("--serve-only", action="store_true",
                    help="serve only the static web app (no simulated console API) — a LAN host for the real XEX")
    args = ap.parse_args()
    global SERVE_ONLY
    SERVE_ONLY = args.serve_only
    server = ThreadingHTTPServer(("0.0.0.0", args.port), Handler)
    if SERVE_ONLY:
        print("SmartGlass Reborn web app (static) on http://localhost:%d" % args.port)
        print("Demo mode works offline; pair the app with your real console's IP + PIN.")
    else:
        print("SmartGlass Reborn simulator on http://localhost:%d" % args.port)
        print("Pairing PIN: %s   (token issued on pair)" % PIN)
        print("Open the app, enter IP 127.0.0.1 and the PIN above.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
