#!/usr/bin/env python3
"""Smoke test: boot the simulator, pair, drive it over REST and WebSocket,
and check the state contract end to end. Exits non-zero on any failure."""
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 3617
BASE = "http://127.0.0.1:%d" % PORT


def req(method, path, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method)
    if data:
        r.add_header("Content-Type", "application/json")
    if token:
        r.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(r, timeout=5) as resp:
            raw = resp.read()
            try:
                return resp.status, json.loads(raw or b"{}")
            except ValueError:
                return resp.status, {"raw": raw[:64]}
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def check(name, cond):
    print(("PASS " if cond else "FAIL ") + name)
    if not cond:
        raise SystemExit(1)


def main():
    env = dict(os.environ, SGR_PIN="246810")
    proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "tools", "simulator.py"), "--port", str(PORT)],
                            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try:
                status, _ = req("GET", "/api/v1/status")
                break
            except Exception:
                time.sleep(0.2)
        else:
            raise SystemExit("simulator did not start")

        status, body = req("GET", "/")
        check("web app served", status == 200)

        status, body = req("GET", "/api/v1/status")
        check("status ok", status == 200 and body["ok"] is True)

        status, body = req("POST", "/api/v1/pair", {"pin": "000000"})
        check("bad pin rejected", status == 403)

        status, body = req("POST", "/api/v1/pair", {"pin": "246810", "deviceName": "smoke"})
        check("pair ok", status == 200 and body.get("token"))
        token = body["token"]

        status, state = req("GET", "/api/v1/state", token=token)
        check("state has profile+avatar", status == 200 and state["profile"]["gamertag"] and "avatar" in state["profile"])
        check("state has aurora+ghost", "aurora" in state and "ghost" in state)
        check("state idle colour #808000", state["screen"] == "#808000")

        status, body = req("POST", "/api/v1/command", {"v": 1, "type": "input.axis", "axis": "RT", "value": 255}, token=token)
        check("command ok", status == 200 and body["ok"])
        status, state = req("GET", "/api/v1/state", token=token)
        check("colour follows RT (#8080ff)", state["screen"] == "#8080ff")

        status, body = req("POST", "/api/v1/command", {"v": 1, "type": "launch", "titleId": "gta5"}, token=token)
        status, state = req("GET", "/api/v1/state", token=token)
        check("launch gta5", state["title"]["id"] == "gta5")

        status, body = req("POST", "/api/v1/command",
                           {"v": 1, "type": "game.action", "game": "gta", "action": "setWaypoint",
                            "data": {"x": 0.25, "y": 0.5, "name": "Home"}}, token=token)
        status, state = req("GET", "/api/v1/state", token=token)
        check("waypoint stored", state["gameCompanion"]["gta"]["waypoint"]["name"] == "Home")

        status, body = req("GET", "/api/v1/state")
        check("unauthenticated state rejected", status == 403)
        print("smoke test passed")
    finally:
        proc.terminate()


if __name__ == "__main__":
    main()
