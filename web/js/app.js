/*
 * SmartGlass Reborn v2 — UI for the Aurora NOVA client (js/nova.js).
 *
 * Every value shown comes from a live NOVA response. There is no offline
 * mode and no placeholder data: when a request fails, the screen says so.
 */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };

  var client = null;
  var currentScreen = "connect";
  var refreshTimer = null;

  /* ---------------- label maps (from the NOVA schema docs) ---------------- */
  var AV_PACK = { 0: "Unknown", 1: "HDMI", 2: "Component", 3: "VGA", 4: "Composite TV", 5: "Composite HD", 6: "HDMI Audio" };
  var TRAY_STATE = { 0: "Idle", 1: "Closing", 2: "Open", 3: "Opening", 4: "Closed", 5: "Error" };
  var TILT_STATE = { 0: "Vertical", 1: "Horizontal" };
  var DVD_MEDIA = { 0: "None", 1: "Xbox 360", 2: "Xbox (Classic)", 3: "Unknown", 4: "DVD Audio", 5: "DVD Movie", 6: "CD Video", 7: "CD Audio", 8: "CD Data", 9: "Game Movie Hybrid", 10: "HD DVD" };
  var ACH_TYPE = { 1: "Completion", 2: "Leveling", 3: "Unlock", 4: "Event", 5: "Tournament", 6: "Checkpoint", 7: "Other" };
  var PLUGIN_TYPE = { 1: "Alpha", 2: "Beta", 3: "Release" };
  var LAUNCH_TYPE_LABEL = { "-1": "None", "0": "xex", "1": "xbe", "2": "xex container", "3": "xbe container", "4": "XNA container" };

  /* ---------------- helpers ---------------- */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtBytes(n) {
    if (typeof n !== "number") return "—";
    var units = ["B", "KiB", "MiB", "GiB"];
    var v = n, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return v.toFixed(i === 0 ? 0 : 1) + " " + units[i];
  }

  function fmtTemp(v, celsius) {
    if (typeof v !== "number") return "—";
    return v.toFixed(1) + (celsius ? " °C" : " °F");
  }

  function kvTable(rows) {
    var html = '<table class="kv">';
    rows.forEach(function (r) {
      html += "<tr><th>" + esc(r[0]) + "</th><td>" + r[1] + "</td></tr>";
    });
    return html + "</table>";
  }

  function showError(err) {
    var box = $("error-box");
    var hint = $("error-hint");
    box.hidden = false;
    if (err instanceof Nova.NovaAuthError) {
      $("error-text").textContent = "NOVA refused the sign-in: " + err.message + " Check the username and password (in Aurora's NOVA settings if you changed them).";
      hint.hidden = true;
    } else if (err instanceof Nova.NovaConnectionError) {
      $("error-text").textContent = err.message;
      hint.hidden = false;
    } else if (err instanceof Nova.NovaHttpError) {
      $("error-text").textContent = "The console answered with HTTP " + err.status + ".";
      hint.hidden = true;
    } else {
      $("error-text").textContent = String(err && err.message ? err.message : err);
      hint.hidden = true;
    }
  }

  function clearError() {
    $("error-box").hidden = true;
  }

  function cardError(el, err) {
    el.innerHTML = "";
    var p = document.createElement("p");
    p.className = "note";
    p.textContent = "Could not load: " + (err && err.message ? err.message : err);
    el.appendChild(p);
  }

  /* ---------------- BMP decoding (NOVA images are BMP) ---------------- */
  function drawBmpToCanvas(arrayBuffer, canvas) {
    var bytes = new Uint8Array(arrayBuffer);
    var view = new DataView(arrayBuffer);
    if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
      throw new Error("Response was not a BMP image");
    }
    var dataOffset = view.getUint32(10, true);
    var width = view.getInt32(18, true);
    var heightRaw = view.getInt32(22, true);
    var bpp = view.getUint16(28, true);
    var compression = view.getUint32(30, true);
    if (compression !== 0 || (bpp !== 24 && bpp !== 32)) {
      throw new Error("Unsupported BMP format (bpp " + bpp + ", compression " + compression + ")");
    }
    var topDown = heightRaw < 0;
    var height = Math.abs(heightRaw);
    var bytesPerPixel = bpp / 8;
    var rowSize = Math.floor((bpp * width + 31) / 32) * 4;
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext("2d");
    var img = ctx.createImageData(width, height);
    for (var y = 0; y < height; y++) {
      var srcY = topDown ? y : height - 1 - y;
      for (var x = 0; x < width; x++) {
        var src = dataOffset + srcY * rowSize + x * bytesPerPixel;
        var dst = (y * width + x) * 4;
        img.data[dst] = bytes[src + 2];     // R
        img.data[dst + 1] = bytes[src + 1]; // G
        img.data[dst + 2] = bytes[src];     // B
        img.data[dst + 3] = bpp === 32 ? bytes[src + 3] : 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  /* ---------------- navigation ---------------- */
  function showScreen(name) {
    currentScreen = name;
    document.querySelectorAll(".screen").forEach(function (s) {
      s.hidden = s.id !== "screen-" + name;
    });
    document.querySelectorAll(".nav-btn").forEach(function (b) {
      b.classList.toggle("active", b.dataset.screen === name);
    });
    if (!client) return;
    if (name === "console") loadConsole();
    if (name === "profiles") loadProfiles();
    if (name === "screenshots") loadScreenshots();
    if (name === "achievements") loadAchievements();
    if (name === "session") loadSession();
  }

  document.querySelectorAll(".nav-btn").forEach(function (b) {
    b.addEventListener("click", function () { showScreen(b.dataset.screen); });
  });

  /* ---------------- connect ---------------- */
  try {
    var saved = JSON.parse(localStorage.getItem("sgr2.connection") || "null");
    if (saved) {
      if (saved.host) $("f-host").value = saved.host;
      if (saved.port) $("f-port").value = saved.port;
      if (saved.user) $("f-user").value = saved.user;
    }
  } catch (e) { /* no saved connection */ }

  $("connect-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    clearError();
    var host = $("f-host").value.trim();
    var port = parseInt($("f-port").value, 10) || 9999;
    var user = $("f-user").value;
    var pass = $("f-pass").value;
    try {
      localStorage.setItem("sgr2.connection", JSON.stringify({ host: host, port: port, user: user }));
    } catch (e) { /* storage unavailable */ }
    client = new Nova.NovaClient(host, port, user, pass);
    $("conn-status").textContent = "Connecting to " + host + ":" + port + "…";
    client.authenticate().then(function () {
      $("conn-status").textContent = "Connected to " + host + ":" + port + " (NOVA).";
      $("main-nav").hidden = false;
      showScreen("console");
    }).catch(function (err) {
      client = null;
      $("conn-status").textContent = "Not connected.";
      showError(err);
    });
  });

  /* ---------------- console screen ---------------- */
  function settle(promise, el, render) {
    return promise.then(function (data) {
      el.innerHTML = "";
      render(data, el);
    }).catch(function (err) {
      cardError(el, err);
    });
  }

  function loadConsole() {
    if (!client) return;
    settle(client.getTitle(), $("card-title"), function (t, el) {
      if (!t) { el.textContent = "No title data returned."; return; }
      el.innerHTML = kvTable([
        ["Title ID", '<span class="mono">' + esc(t.titleid) + "</span>"],
        ["Media ID", '<span class="mono">' + esc(t.mediaid) + "</span>"],
        ["Path", '<span class="mono">' + esc(t.path) + "</span>"],
        ["Resolution", esc(t.resolution ? t.resolution.width + " × " + t.resolution.height : "—")],
        ["Title update", "TU " + esc(t.tuver)],
        ["Version (base → current)", esc(t.version ? t.version.base + " → " + t.version.current : "—")],
        ["Disc", esc(t.disc ? t.disc.current + " of " + t.disc.count : "—")],
      ]);
    });
    settle(client.getTemperature(), $("card-temp"), function (t, el) {
      if (!t) { el.textContent = "No temperature data returned."; return; }
      el.innerHTML = kvTable([
        ["CPU", esc(fmtTemp(t.cpu, t.celsius))],
        ["GPU", esc(fmtTemp(t.gpu, t.celsius))],
        ["Memory", esc(fmtTemp(t.memory, t.celsius))],
        ["Case", esc(fmtTemp(t.case, t.celsius))],
        ["Unit", t.celsius ? "Celsius" : "Fahrenheit"],
      ]);
    });
    settle(client.getMemory(), $("card-memory"), function (m, el) {
      if (!m) { el.textContent = "No memory data returned."; return; }
      var pct = m.total ? Math.round((m.used / m.total) * 100) : 0;
      el.innerHTML = kvTable([
        ["Used", esc(fmtBytes(m.used))],
        ["Free", esc(fmtBytes(m.free))],
        ["Total", esc(fmtBytes(m.total))],
      ]) + '<div class="bar"><div style="width:' + pct + '%"></div></div><p class="note">' + pct + "% used</p>";
    });
    settle(client.getSystem(), $("card-system"), function (s, el) {
      if (!s) { el.textContent = "No system data returned."; return; }
      var showKeys = $("reveal-keys") && $("reveal-keys").checked;
      function key(v) {
        return showKeys ? '<span class="mono">' + esc(v) + "</span>" : "•••••••••••••••••••• (hidden)";
      }
      el.innerHTML = kvTable([
        ["Motherboard", esc(s.console ? s.console.motherboard : "—")],
        ["Console type", esc(s.console ? s.console.type : "—")],
        ["Serial", '<span class="mono">' + esc(s.serial) + "</span>"],
        ["Console ID", '<span class="mono">' + esc(s.consoleid) + "</span>"],
        ["Dashboard version", esc(s.version ? s.version.major + "." + s.version.minor + "." + s.version.build + "." + s.version.qfe : "—")],
        ["CPU key", key(s.cpukey)],
        ["DVD key", key(s.dvdkey)],
      ]) + '<label class="inline"><input type="checkbox" id="reveal-keys"' + (showKeys ? " checked" : "") + "> Reveal CPU / DVD keys</label>";
      $("reveal-keys").addEventListener("change", loadConsole);
    });
    settle(client.getSmc(), $("card-smc"), function (s, el) {
      if (!s) { el.textContent = "No SMC data returned."; return; }
      var unit = s.temperature && s.temperature.celsius;
      function temps(o) {
        return o ? "CPU " + fmtTemp(o.cpu, unit) + " · GPU " + fmtTemp(o.gpu, unit) + " · RAM " + fmtTemp(o.memory, unit) : "—";
      }
      el.innerHTML = kvTable([
        ["SMC version", esc(s.smcversion)],
        ["AV pack", esc(AV_PACK[s.avpack] || ("value " + s.avpack))],
        ["Tray state", esc(TRAY_STATE[s.traystate] || ("value " + s.traystate))],
        ["Orientation", esc(TILT_STATE[s.tiltstate] || ("value " + s.tiltstate))],
        ["DVD media type", esc(DVD_MEDIA[s.dvdmediatype] || ("value " + s.dvdmediatype))],
        ["Fan targets", esc(temps(s.temperature && s.temperature.target))],
        ["Shutdown at", esc(temps(s.temperature && s.temperature.max))],
      ]);
    });
    settle(client.getSystemlinkBandwidth(), $("card-bandwidth"), function (b, el) {
      if (!b) { el.textContent = "No bandwidth data returned."; return; }
      el.innerHTML = kvTable([
        ["Downloaded", esc(fmtBytes(b.bytes && b.bytes.downstream))],
        ["Uploaded", esc(fmtBytes(b.bytes && b.bytes.upstream))],
        ["Downstream rate", esc(b.rate ? b.rate.downstream : "—")],
        ["Upstream rate", esc(b.rate ? b.rate.upstream : "—")],
      ]);
    });
    settle(client.getPlugin(), $("card-plugin"), function (p, el) {
      if (!p) { el.textContent = "No plugin data returned."; return; }
      var n = p.version && p.version.number ? p.version.number : {};
      var typeLabel = PLUGIN_TYPE[n.type] ? " (" + PLUGIN_TYPE[n.type] + ")" : "";
      var feats = [];
      if (p.features) {
        Object.keys(p.features).sort().forEach(function (k) {
          feats.push(k + ": " + (p.features[k] === 0 ? "supported" : "not supported"));
        });
      }
      el.innerHTML = kvTable([
        ["NOVA version", esc(n.major + "." + n.minor + " build " + n.build + typeLabel)],
        ["API version", esc(p.version ? p.version.api : "—")],
        ["Launcher", '<span class="mono">' + esc(p.path && p.path.launcher) + "</span>"],
        ["Plugins root", '<span class="mono">' + esc(p.path && p.path.root) + "</span>"],
        ["WebRoot", '<span class="mono">' + esc(p.path && p.path.web) + "</span>"],
        ["Features", esc(feats.join(" · "))],
      ]) + '<p class="note">Feature flags as documented in the schema: 0 = supported, 1 = not supported.</p>';
    });
    settle(client.getDashlaunch(), $("card-dashlaunch"), function (d, el) {
      if (!d) { el.textContent = "No DashLaunch data returned."; return; }
      var n = d.version && d.version.number ? d.version.number : {};
      var html = kvTable([
        ["DashLaunch version", esc(n.major + "." + n.minor + "." + n.build)],
        ["Kernel", esc(d.version ? d.version.kernel : "—")],
      ]);
      if (Array.isArray(d.options) && d.options.length) {
        var rows = d.options.map(function (o) {
          return [o.category + " · " + o.name, '<span class="mono">' + esc(o.value) + "</span>"];
        });
        html += "<h4>Options</h4>" + kvTable(rows);
      }
      el.innerHTML = html;
    });
  }

  $("btn-refresh").addEventListener("click", loadConsole);
  $("auto-refresh").addEventListener("change", function () {
    if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
    if ($("auto-refresh").checked) {
      refreshTimer = setInterval(function () {
        if (client && currentScreen === "console") loadConsole();
      }, 5000);
    }
  });

  function threadState(suspend) {
    if (!client) return;
    clearError();
    client.setThreadState(suspend).then(function () {
      $("thread-feedback").textContent = suspend
        ? "Pause sent — NOVA was asked to suspend the running title's main thread."
        : "Resume sent — NOVA was asked to resume the running title's main thread.";
    }).catch(showError);
  }
  $("btn-pause").addEventListener("click", function () { threadState(true); });
  $("btn-resume").addEventListener("click", function () { threadState(false); });

  /* ---------------- profiles ---------------- */
  function loadProfiles() {
    if (!client) return;
    clearError();
    var list = $("profile-list");
    list.textContent = "Loading…";
    client.getProfile().then(function (profiles) {
      list.innerHTML = "";
      if (!profiles || !profiles.length) {
        list.textContent = "NOVA returned no profiles.";
        return;
      }
      profiles.forEach(function (p) {
        var div = document.createElement("div");
        div.className = "profile";
        var canvas = document.createElement("canvas");
        canvas.width = 64; canvas.height = 64;
        var who = document.createElement("div");
        who.className = "who";
        who.innerHTML =
          "<strong>" + esc(p.gamertag || "(no gamertag)") + "</strong><br>" +
          "Gamerscore: " + esc(p.gamerscore) + "<br>" +
          'XUID: <span class="mono">' + esc(p.xuid) + "</span><br>" +
          (p.signedin === 1 ? "Signed in" : "Not signed in") + " · Player " + (p.index + 1);
        div.appendChild(canvas);
        div.appendChild(who);
        list.appendChild(div);
        if (p.signedin === 1) {
          client.getProfileImage(p.index).then(function (buf) {
            if (buf) {
              try { drawBmpToCanvas(buf, canvas); } catch (e) { /* leave blank */ }
            }
          }).catch(function () { /* gamerpic unavailable — card still shows the profile */ });
        }
      });
    }).catch(showError);
  }
  $("btn-profiles-refresh").addEventListener("click", loadProfiles);

  /* ---------------- screenshots ---------------- */
  function loadScreenshots() {
    if (!client) return;
    clearError();
    var list = $("shot-list");
    list.textContent = "Loading…";
    client.listScreencaptures().then(function (shots) {
      list.innerHTML = "";
      if (!shots || !shots.length) {
        list.textContent = "No captures stored for the running title.";
        return;
      }
      shots.forEach(function (m) {
        var div = document.createElement("div");
        div.className = "shot";
        var meta = document.createElement("div");
        meta.className = "meta";
        meta.innerHTML =
          '<span class="mono">' + esc(m.filename) + "</span><br>" +
          esc(m.info ? m.info.width + " × " + m.info.height + " · " + m.info.format : "") +
          " · " + esc(fmtBytes(m.filesize)) + " · " + esc(m.timestamp);
        var viewBtn = document.createElement("button");
        viewBtn.type = "button";
        viewBtn.textContent = "View";
        viewBtn.addEventListener("click", function () { viewCapture(m.filename); });
        var delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", function () {
          if (!window.confirm("Delete capture " + m.filename + " from the console?")) return;
          client.deleteScreencapture(m.filename).then(loadScreenshots).catch(showError);
        });
        div.appendChild(meta);
        div.appendChild(viewBtn);
        div.appendChild(delBtn);
        list.appendChild(div);
      });
    }).catch(showError);
  }

  function viewCapture(filename) {
    if (!client) return;
    clearError();
    client.getScreencaptureImage(filename).then(function (buf) {
      if (!buf) {
        showError(new Error("Capture " + filename + " was not found on the console (404)."));
        return;
      }
      var canvas = $("shot-canvas");
      drawBmpToCanvas(buf, canvas);
      $("shot-viewer-name").textContent = filename;
      $("shot-viewer").hidden = false;
      var link = $("shot-download");
      if (link.href && link.href.indexOf("blob:") === 0) URL.revokeObjectURL(link.href);
      canvas.toBlob(function (blob) {
        if (blob) link.href = URL.createObjectURL(blob);
      }, "image/png");
    }).catch(showError);
  }

  $("btn-capture").addEventListener("click", function () {
    if (!client) return;
    clearError();
    client.takeScreencapture().then(function (meta) {
      loadScreenshots();
      if (meta && meta.filename) viewCapture(meta.filename);
    }).catch(showError);
  });
  $("btn-shots-refresh").addEventListener("click", loadScreenshots);

  /* ---------------- achievements ---------------- */
  function loadAchievements() {
    if (!client) return;
    clearError();
    var list = $("ach-list");
    list.textContent = "Loading…";
    Promise.all([client.getAchievement(), client.getAchievementPlayer()]).then(function (res) {
      var defs = res[0];
      var players = res[1];
      list.innerHTML = "";
      if (!defs || !defs.length) {
        list.textContent = "The running title has no achievements (NOVA returned none).";
        return;
      }
      var byId = {};
      (players || []).forEach(function (p) { byId[p.id] = p.player; });
      defs.forEach(function (a) {
        var unlocks = byId[a.id] || [];
        var p1Unlocked = unlocks[0] === 1;
        var div = document.createElement("div");
        div.className = "ach";
        var meta = document.createElement("div");
        meta.className = "meta";
        var playersHtml = [0, 1, 2, 3].map(function (i) {
          return "<span>P" + (i + 1) + " <b>" + (unlocks[i] === 1 ? "unlocked" : "locked") + "</b></span>";
        }).join(" ");
        meta.innerHTML =
          "<strong>" + esc(a.strings ? a.strings.caption : "") + "</strong> · " + esc(a.cred) + " G" +
          " · " + esc(ACH_TYPE[a.type] || ("type " + a.type)) + (a.hidden === 1 ? " · hidden" : "") + "<br>" +
          '<span class="desc">' + esc(a.strings ? (p1Unlocked ? a.strings.description : a.strings.unachieved) : "") + "</span><br>" +
          '<span class="players">' + playersHtml + "</span>";
        div.appendChild(meta);
        list.appendChild(div);
      });
    }).catch(showError);
  }
  $("btn-ach-refresh").addEventListener("click", loadAchievements);

  /* ---------------- session ---------------- */
  function loadSession() {
    if (!client) return;
    clearError();
    var el = $("session-counters");
    el.textContent = "Loading…";
    client.getUpdateNotification().then(function (n) {
      if (!n) { el.textContent = "No session data returned."; return; }
      el.innerHTML = kvTable([
        ["Titles launched", esc(n.title)],
        ["Profile sign-ins/outs", esc(n.profiles)],
        ["Screencaptures taken", esc(n.screencapture)],
        ["Achievement titles counter", esc(n.achievements)],
      ]) + '<p class="note">Per the schema, the achievements counter increments by 2 for each newly launched title that contains achievements, and the profiles counter also increments when a new title is launched.</p>';
    }).catch(function (err) { cardError(el, err); });
  }
  $("btn-session-refresh").addEventListener("click", loadSession);

  /* ---------------- launch + favourites ---------------- */
  function loadFavourites() {
    try {
      return JSON.parse(localStorage.getItem("sgr2.favourites") || "[]");
    } catch (e) {
      return [];
    }
  }
  function saveFavourites(favs) {
    try { localStorage.setItem("sgr2.favourites", JSON.stringify(favs)); } catch (e) { /* ignore */ }
  }

  function renderFavourites() {
    var favs = loadFavourites();
    var list = $("fav-list");
    list.innerHTML = "";
    if (!favs.length) {
      list.textContent = "No favourites saved on this device yet.";
      return;
    }
    favs.forEach(function (f, i) {
      var div = document.createElement("div");
      div.className = "fav";
      var meta = document.createElement("div");
      meta.className = "meta";
      meta.innerHTML = "<strong>" + esc(f.name) + "</strong><br>" +
        '<span class="mono">' + esc(f.path + "\\" + f.exec) + "</span> · " + esc(LAUNCH_TYPE_LABEL[String(f.type)] || f.type);
      var useBtn = document.createElement("button");
      useBtn.type = "button";
      useBtn.textContent = "Fill form";
      useBtn.addEventListener("click", function () {
        $("l-exec").value = f.exec;
        $("l-path").value = f.path;
        $("l-type").value = String(f.type);
      });
      var launchBtn = document.createElement("button");
      launchBtn.type = "button";
      launchBtn.textContent = "Launch";
      launchBtn.addEventListener("click", function () { doLaunch(f.exec, f.path, f.type); });
      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.textContent = "Remove";
      delBtn.addEventListener("click", function () {
        var all = loadFavourites();
        all.splice(i, 1);
        saveFavourites(all);
        renderFavourites();
      });
      div.appendChild(meta);
      div.appendChild(useBtn);
      div.appendChild(launchBtn);
      div.appendChild(delBtn);
      list.appendChild(div);
    });
  }

  function doLaunch(exec, path, type) {
    if (!client) {
      showError(new Error("Connect to the console first."));
      return;
    }
    clearError();
    client.launchTitle(exec, path, type).then(function () {
      $("launch-feedback").textContent = "Launch sent: " + path + "\\" + exec + " (type " + type + "). NOVA answers 202 when the title was launched.";
    }).catch(showError);
  }

  $("launch-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    doLaunch($("l-exec").value.trim(), $("l-path").value.trim(), parseInt($("l-type").value, 10));
  });

  $("btn-fav-add").addEventListener("click", function () {
    var exec = $("l-exec").value.trim();
    var path = $("l-path").value.trim();
    if (!exec || !path) {
      $("launch-feedback").textContent = "Fill in exec and path first, then save the favourite.";
      return;
    }
    var name = window.prompt("Name for this favourite:", exec);
    if (!name) return;
    var favs = loadFavourites();
    favs.push({ name: name, exec: exec, path: path, type: parseInt($("l-type").value, 10) });
    saveFavourites(favs);
    renderFavourites();
    $("launch-feedback").textContent = "Favourite saved on this device.";
  });

  renderFavourites();
})();
