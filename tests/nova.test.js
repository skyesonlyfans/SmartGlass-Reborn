#!/usr/bin/env node
/*
 * tests/nova.test.js — verifies web/js/nova.js speaks the real Aurora NOVA
 * wire protocol, by running it against tools/mock_nova.py, a test double
 * built from the published NOVA 0.7b.2 r1622 documentation and schemas.
 *
 * Covers: multipart form auth, Bearer JWT, single re-auth on 401, form
 * fields for /title/launch and /thread/state, image endpoints (BMP bytes,
 * 404 -> null), screencapture take/list/delete, and typed errors.
 *
 * Run: node tests/nova.test.js   (exit code 0 = all pass)
 */
"use strict";

const { spawn } = require("child_process");
const path = require("path");
const assert = require("assert");

const {
  NovaClient,
  NovaAuthError,
  NovaConnectionError,
} = require(path.join(__dirname, "..", "web", "js", "nova.js"));

const PORT = 19999;
const BASE = "http://127.0.0.1:" + PORT;

let passed = 0;
let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log("PASS " + name);
  } catch (err) {
    failed++;
    console.log("FAIL " + name + " :: " + (err && err.message));
  }
}

async function waitForMock(proc) {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(BASE + "/__test/stats");
      if (r.ok) return;
    } catch (e) {
      /* not up yet */
    }
    await new Promise((res) => setTimeout(res, 100));
  }
  throw new Error("mock_nova did not start");
}

async function stats() {
  const r = await fetch(BASE + "/__test/stats");
  return r.json();
}

async function main() {
  const mockPath = path.join(__dirname, "..", "tools", "mock_nova.py");
  const proc = spawn("python3", [mockPath, String(PORT)], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    await waitForMock(proc);

    const client = new NovaClient("127.0.0.1", PORT, "xboxhttp", "xboxhttp");

    await check("authenticate returns a token", async () => {
      const token = await client.authenticate();
      assert.strictEqual(typeof token, "string");
      assert.ok(token.length > 0);
      assert.strictEqual(client.token, token);
    });

    await check("authenticate with wrong password -> NovaAuthError", async () => {
      const bad = new NovaClient("127.0.0.1", PORT, "xboxhttp", "wrong");
      await assert.rejects(() => bad.authenticate(), NovaAuthError);
    });

    await check("getTitle returns Title schema shape", async () => {
      const t = await client.getTitle();
      assert.strictEqual(t.titleid, "0x4D5307ED");
      assert.strictEqual(t.resolution.width, 1280);
      assert.strictEqual(t.resolution.height, 720);
      assert.ok("mediaid" in t && "path" in t && "tuver" in t);
      assert.ok("base" in t.version && "current" in t.version);
      assert.ok("count" in t.disc && "current" in t.disc);
    });

    await check("getTemperature returns Temperature schema shape", async () => {
      const t = await client.getTemperature();
      assert.strictEqual(t.celsius, true);
      for (const k of ["cpu", "gpu", "memory", "case"]) assert.strictEqual(typeof t[k], "number");
    });

    await check("getMemory returns Memory schema shape", async () => {
      const m = await client.getMemory();
      assert.strictEqual(m.total, 536870912);
      assert.strictEqual(m.used + m.free, m.total);
    });

    await check("getSystem returns System schema shape", async () => {
      const s = await client.getSystem();
      assert.strictEqual(s.console.motherboard, "Trinity");
      assert.strictEqual(s.console.type, "Retail");
      assert.strictEqual(s.cpukey.length, 32);
      assert.strictEqual(s.dvdkey.length, 32);
      assert.strictEqual(s.version.build, 17559);
    });

    await check("getSmc returns Smc schema shape", async () => {
      const s = await client.getSmc();
      assert.strictEqual(typeof s.traystate, "number");
      assert.strictEqual(typeof s.tiltstate, "number");
      assert.strictEqual(s.temperature.max.cpu, 85.0);
      assert.strictEqual(s.temperature.target.gpu, 70.0);
    });

    await check("getProfile returns ProfileEntry list", async () => {
      const p = await client.getProfile();
      assert.ok(Array.isArray(p));
      assert.strictEqual(p[0].gamertag, "MockPlayer");
      assert.strictEqual(p[0].signedin, 1);
      assert.ok("gamerscore" in p[0] && "xuid" in p[0] && "index" in p[0]);
    });

    await check("getSystemlinkBandwidth returns schema shape", async () => {
      const b = await client.getSystemlinkBandwidth();
      assert.strictEqual(typeof b.bytes.downstream, "number");
      assert.strictEqual(typeof b.rate.upstream, "number");
    });

    await check("401 triggers exactly one re-auth and the call succeeds", async () => {
      const before = (await stats()).auth_count;
      await fetch(BASE + "/__test/expire-token", { method: "POST" });
      const t = await client.getTitle();
      assert.strictEqual(t.titleid, "0x4D5307ED");
      const after = (await stats()).auth_count;
      assert.strictEqual(after, before + 1);
    });

    await check("launchTitle sends exec/path/type form fields", async () => {
      await client.launchTitle("default.xex", "\\Device\\Harddisk0\\Partition1\\Games\\MockGame", 0);
      const s = await stats();
      assert.deepStrictEqual(s.last_launch, {
        exec: "default.xex",
        path: "\\Device\\Harddisk0\\Partition1\\Games\\MockGame",
        type: "0",
      });
    });

    await check("setThreadState sends suspend=1 then suspend=0", async () => {
      await client.setThreadState(true);
      assert.strictEqual((await stats()).last_thread_state.suspend, "1");
      await client.setThreadState(false);
      assert.strictEqual((await stats()).last_thread_state.suspend, "0");
    });

    await check("getAchievement + getAchievementPlayer share ids", async () => {
      const defs = await client.getAchievement();
      const player = await client.getAchievementPlayer();
      assert.ok(Array.isArray(defs) && defs.length === 2);
      assert.ok("caption" in defs[0].strings && "cred" in defs[0]);
      assert.deepStrictEqual(player.map((p) => p.id), defs.map((d) => d.id));
      assert.strictEqual(player[0].player.length, 4);
    });

    await check("getProfileImage returns BMP bytes; unknown index -> null", async () => {
      const img = await client.getProfileImage(0);
      assert.ok(img instanceof ArrayBuffer);
      const head = Buffer.from(img.slice(0, 2)).toString("ascii");
      assert.strictEqual(head, "BM");
      const missing = await client.getProfileImage(99);
      assert.strictEqual(missing, null);
    });

    let captureName = null;
    await check("takeScreencapture returns ScreencaptureMeta", async () => {
      const meta = await client.takeScreencapture();
      assert.ok(meta.filename && meta.filename.length > 0);
      assert.strictEqual(meta.info.format, "A8R8G8B8");
      assert.ok(meta.filesize > 0);
      captureName = meta.filename;
    });

    await check("listScreencaptures contains the new capture", async () => {
      const list = await client.listScreencaptures();
      assert.ok(Array.isArray(list));
      assert.ok(list.some((m) => m.filename === captureName));
    });

    await check("getScreencaptureImage returns BMP bytes", async () => {
      const img = await client.getScreencaptureImage(captureName);
      assert.ok(img instanceof ArrayBuffer);
      assert.strictEqual(Buffer.from(img.slice(0, 2)).toString("ascii"), "BM");
    });

    await check("deleteScreencapture removes it; image then -> null", async () => {
      await client.deleteScreencapture(captureName);
      const list = await client.listScreencaptures();
      assert.ok(!list.some((m) => m.filename === captureName));
      const img = await client.getScreencaptureImage(captureName);
      assert.strictEqual(img, null);
    });

    await check("getUpdateNotification returns session counters", async () => {
      const n = await client.getUpdateNotification();
      for (const k of ["achievements", "profiles", "screencapture", "title"]) {
        assert.strictEqual(typeof n[k], "number");
      }
      assert.ok(n.screencapture >= 1);
    });

    await check("getPlugin returns Plugin schema shape", async () => {
      const p = await client.getPlugin();
      assert.strictEqual(p.version.number.build, 1622);
      assert.strictEqual(p.version.api, 3);
      assert.ok("network" in p.features && "web" in p.path);
    });

    await check("getDashlaunch returns Dashlaunch schema shape", async () => {
      const d = await client.getDashlaunch();
      assert.strictEqual(d.version.kernel, 17559);
      assert.ok(Array.isArray(d.options));
      assert.ok("category" in d.options[0] && "name" in d.options[0] && "value" in d.options[0]);
    });

    await check("fresh client auto-authenticates on first request", async () => {
      const fresh = new NovaClient("127.0.0.1", PORT, "xboxhttp", "xboxhttp");
      const m = await fresh.getMemory();
      assert.strictEqual(m.total, 536870912);
    });

    await check("unreachable console -> NovaConnectionError", async () => {
      const dead = new NovaClient("127.0.0.1", 1, "xboxhttp", "xboxhttp");
      await assert.rejects(() => dead.getTitle(), NovaConnectionError);
    });
  } finally {
    proc.kill();
  }

  console.log("---");
  console.log(passed + " passed, " + failed + " failed");
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("FATAL", err);
  process.exit(1);
});
