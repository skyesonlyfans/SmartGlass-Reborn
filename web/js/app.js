/* SmartGlass Reborn — companion app.
 * SmartGlassClient talks the v1 protocol to a real XEX or the Python
 * simulator; until paired it runs an in-page demo console with the same
 * message surface, so the app is fully explorable offline. */
(function () {
  'use strict';
  const P = window.SGRProtocol;
  const G = window.SGRGames;
  const $ = (id) => document.getElementById(id);

  /* ---------------- Demo console (in-page simulator) ---------------- */
  function defaultState() {
    return {
      console: { name: 'Living Room 360', model: 'Xbox 360 (JTAG/RGH)', ip: 'demo', dash: '17559' },
      power: 'on',
      title: { id: 'dashboard', name: 'SmartGlass Reborn', kind: 'homebrew' },
      screen: '#404040',
      profile: {
        gamertag: 'SkyeProbably', gamerscore: 12480, presence: 'Online — Dashboard',
        avatar: { skin: 'light', hair: 'bob', hairColor: '#23202a', top: 'tee', topColor: '#7ac74f', bottom: 'jeans', bottomColor: '#33507a', shoes: 'sneakers', accessory: 'none' },
      },
      localPad: Object.assign(P.emptyPad(), { connected: true }),
      remotePad: P.emptyPad(),
      clients: 1,
      library: G.GAMES.concat(G.APPS),
      gameCompanion: {
        gta: {
          mode: 'story', character: 'Franklin', cash: 45210, bank: 1289000, wanted: 0,
          player: { x: 0.52, y: 0.60 }, waypoint: null, radio: 'Radio Mirror Park',
          session: null,
        },
      },
      aurora: {
        installed: true, version: '1.3.0', theme: 'Default',
        games: [
          { id: 'gta5', name: 'Grand Theft Auto V', trainers: 2 },
          { id: 'minecraft', name: 'Minecraft: Xbox 360 Edition', trainers: 0 },
          { id: 'halo4', name: 'Halo 4', trainers: 1 },
        ],
        updates: 1, lastScan: 'today',
      },
      ghost: { loaded: true, stealth: true, server: 'Refi (GTA Online revival)', kvStatus: 'Clean (simulated)', spoofGold: false, lastConnect: 'today' },
      rev: 1,
    };
  }

  class DemoConsole {
    constructor(onState) {
      this.state = defaultState();
      this.onState = onState;
      this.listeners = [];
      this.tick = setInterval(() => this.idle(), 900);
    }
    idle() {
      // The demo player wanders Los Santos a little; local pad idles.
      const g = this.state.gameCompanion.gta;
      g.player.x = Math.min(0.95, Math.max(0.05, g.player.x + (Math.random() - 0.5) * 0.02));
      g.player.y = Math.min(0.95, Math.max(0.05, g.player.y + (Math.random() - 0.5) * 0.02));
      this.push();
    }
    push() { this.state.rev++; this.state.screen = P.colorForPad(this.state.remotePad); this.onState(this.state, 'demo'); }
    handle(cmd) {
      const s = this.state;
      switch (cmd.type) {
        case 'input.button': s.remotePad = P.applyButton(s.remotePad, cmd.button, cmd.pressed); break;
        case 'input.axis': s.remotePad = P.applyAxis(s.remotePad, cmd.axis, cmd.value); break;
        case 'launch': {
          const t = s.library.find((x) => x.id === cmd.titleId);
          if (t) { s.title = { id: t.id, name: t.name, kind: t.kind }; s.profile.presence = 'Playing ' + t.name; this.event('Launched ' + t.name); }
          break;
        }
        case 'media': this.event('Media: ' + cmd.action); break;
        case 'text': this.event('Text sent: "' + cmd.text + '"'); break;
        case 'power': this.event('Power: ' + cmd.action + ' (simulated)'); if (cmd.action === 'guide') s.title = { id: 'dashboard', name: 'Guide', kind: 'system' }; break;
        case 'game.action': this.gameAction(cmd); break;
        case 'aurora.action': this.event('Aurora: ' + cmd.action); if (cmd.action === 'scan') { s.aurora.lastScan = 'just now'; s.aurora.updates = 0; } break;
        case 'ghost.action': {
          if (cmd.action === 'toggleStealth') s.ghost.stealth = !s.ghost.stealth;
          if (cmd.action === 'toggleSpoofGold') s.ghost.spoofGold = !s.ghost.spoofGold;
          this.event('XBLGhost: ' + cmd.action);
          break;
        }
      }
      this.push();
    }
    gameAction(cmd) {
      const s = this.state, g = s.gameCompanion.gta;
      if (cmd.game === 'gta') {
        if (cmd.action === 'setWaypoint' && cmd.data) { g.waypoint = { x: cmd.data.x, y: cmd.data.y, name: cmd.data.name || 'Custom waypoint' }; this.event('GTA waypoint set: ' + g.waypoint.name); }
        if (cmd.action === 'callContact') this.event('Calling ' + (cmd.data.contact || 'contact') + '… (in-game phone)');
        if (cmd.action === 'requestVehicle') this.event('Mechanic is delivering your vehicle');
        if (cmd.action === 'quickGps') this.event('Quick GPS → nearest Pay \'n Spray');
        if (cmd.action === 'joinOnline') { g.mode = 'online'; g.session = { server: 'Refi', players: 9, rank: 5 }; s.title = { id: 'gta-online', name: 'GTA Online (Refi)', kind: 'game' }; this.event('Joining GTA Online on Refi…'); }
        if (cmd.action === 'leaveOnline') { g.mode = 'story'; g.session = null; this.event('Left GTA Online'); }
      } else {
        this.event(cmd.game + ': ' + cmd.action);
      }
    }
    event(text) { this.listeners.forEach((fn) => fn(text)); }
    onEvent(fn) { this.listeners.push(fn); }
    stop() { clearInterval(this.tick); }
  }

  /* ---------------- Real console client ---------------- */
  class SmartGlassClient {
    constructor(onState, onEvent) {
      this.onState = onState; this.onEvent = onEvent;
      this.ip = localStorage.getItem('sgr.ip') || '';
      this.token = localStorage.getItem('sgr.token') || '';
      this.ws = null; this.mode = 'demo'; this.backoff = 1000; this.lastRev = -1;
      this.pollTimer = null; this.heartbeat = null;
    }
    async pair(ip, pin) {
      const res = await fetch(P.apiBase(ip) + '/pair', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, deviceName: navigator.platform || 'Web companion' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) throw new Error(body.error || ('pairing failed (' + res.status + ')'));
      this.ip = ip; this.token = body.token;
      localStorage.setItem('sgr.ip', ip); localStorage.setItem('sgr.token', this.token);
      this.connect();
      return body.console;
    }
    connect() {
      if (!this.ip || !this.token) return;
      this.mode = 'live';
      const url = P.wsUrl(this.ip, this.token);
      try { this.ws = new WebSocket(url); } catch (e) { this.startPolling(); return; }
      this.ws.onopen = () => {
        this.backoff = 1000; this.stopPolling();
        this.heartbeat = setInterval(() => this.send(P.Commands.ping()), 15000);
        this.onEvent('Connected to console (WebSocket)');
      };
      this.ws.onmessage = (ev) => {
        const m = P.parseServerMessage(ev.data);
        if (!m) return;
        if ((m.type === 'state' || m.type === 'hello') && m.state) {
          if (m.state.rev === undefined || m.state.rev >= this.lastRev) { this.lastRev = m.state.rev || 0; this.onState(m.state, 'live'); }
        }
        if (m.type === 'event' && m.text) this.onEvent(m.text);
      };
      this.ws.onclose = () => {
        clearInterval(this.heartbeat);
        this.startPolling();
        setTimeout(() => { if (this.mode === 'live') this.connect(); }, this.backoff);
        this.backoff = Math.min(15000, this.backoff * 2);
      };
      this.ws.onerror = () => { try { this.ws.close(); } catch (e) {} };
    }
    startPolling() {
      if (this.pollTimer || !this.ip) return;
      const poll = async () => {
        try {
          const r = await fetch(P.apiBase(this.ip) + '/state', { headers: { Authorization: 'Bearer ' + this.token } });
          if (r.ok) { const s = await r.json(); if (s.rev >= this.lastRev) { this.lastRev = s.rev; this.onState(s, 'live (polling)'); } }
        } catch (e) { /* console unreachable; keep polling quietly */ }
      };
      poll();
      this.pollTimer = setInterval(poll, 1500);
    }
    stopPolling() { clearInterval(this.pollTimer); this.pollTimer = null; }
    send(cmd) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(cmd)); return true; }
      if (this.mode === 'live' && this.ip) {
        fetch(P.apiBase(this.ip) + '/command', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.token },
          body: JSON.stringify(cmd),
        }).catch(() => {});
        return true;
      }
      return false;
    }
    disconnect() {
      this.mode = 'demo'; this.stopPolling(); clearInterval(this.heartbeat);
      if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; }
      localStorage.removeItem('sgr.token'); this.token = '';
    }
  }

  /* ---------------- UI ---------------- */
  const feed = [];
  let state = defaultState();
  let transport = 'demo';
  const demo = new DemoConsole((s, t) => { if (transport === 'demo') render(s, t); });
  demo.onEvent(addFeed);
  const client = new SmartGlassClient(
    (s, t) => { transport = t; render(s, t); },
    addFeed,
  );
  const avatarCtl = window.SGRAvatar.animate($('avatarCanvas'), state.profile.avatar);
  $('avatarCanvas').addEventListener('click', () => avatarCtl.wave());

  function addFeed(text) {
    feed.unshift(new Date().toLocaleTimeString() + ' — ' + text);
    if (feed.length > 30) feed.pop();
    $('feed').innerHTML = feed.map((f) => '<li>' + f.replace(/</g, '&lt;') + '</li>').join('');
  }

  function send(cmd) {
    if (transport === 'demo' || client.mode !== 'live') demo.handle(cmd);
    else if (!client.send(cmd)) demo.handle(cmd);
  }

  function render(s, t) {
    state = s; transport = t;
    $('transportBadge').textContent = t === 'demo' ? 'Demo console' : 'Live · ' + t;
    $('consoleName').textContent = s.console.name;
    $('consoleMeta').textContent = s.console.model + ' · dash ' + s.console.dash + ' · ' + s.console.ip;
    $('nowPlaying').textContent = s.title.name;
    $('powerState').textContent = s.power;
    $('clientCount').textContent = s.clients;
    $('screenSwatch').style.background = s.screen;
    $('screenHex').textContent = s.screen;
    // profile + avatar mirror
    $('gamertag').textContent = s.profile.gamertag;
    $('gamerscore').textContent = s.profile.gamerscore.toLocaleString() + ' G';
    $('presence').textContent = s.profile.presence;
    avatarCtl.setDescriptor(s.profile.avatar);
    // pads
    $('localPad').textContent = padSummary(s.localPad);
    $('remotePad').textContent = padSummary(s.remotePad);
    document.querySelectorAll('[data-btn]').forEach((el) => {
      el.classList.toggle('pressed', s.remotePad.buttons.includes(el.dataset.btn));
    });
    renderLibrary(s); renderCompanion(s); renderAurora(s); renderGhost(s);
  }
  function padSummary(p) {
    if (!p.connected) return 'not connected';
    const parts = [];
    if (p.buttons.length) parts.push(p.buttons.join(' '));
    if (p.lx || p.ly) parts.push('L ' + p.lx + ',' + p.ly);
    if (p.rx || p.ry) parts.push('R ' + p.rx + ',' + p.ry);
    if (p.lt) parts.push('LT ' + p.lt);
    if (p.rt) parts.push('RT ' + p.rt);
    return parts.length ? parts.join(' · ') : 'idle';
  }

  function renderLibrary(s) {
    const mk = (items, el) => {
      el.innerHTML = '';
      items.forEach((item) => {
        const b = document.createElement('button');
        b.className = 'tile' + (s.title.id === item.id ? ' running' : '');
        b.innerHTML = '<span class="tile-name"></span><span class="tile-kind"></span>';
        b.querySelector('.tile-name').textContent = item.name;
        b.querySelector('.tile-kind').textContent = item.kind + (s.title.id === item.id ? ' · running' : '');
        b.addEventListener('click', () => send(P.Commands.launch(item.id)));
        el.appendChild(b);
      });
    };
    mk(s.library.filter((x) => x.kind === 'game' || x.kind === 'system'), $('gamesGrid'));
    mk(s.library.filter((x) => x.kind === 'app'), $('appsGrid'));
  }

  /* --- Game companion panels --- */
  function renderCompanion(s) {
    const mod = G.companionForTitle(s.title.id);
    const wrap = $('companion');
    if (!mod) { wrap.hidden = true; return; }
    wrap.hidden = false;
    $('companionTitle').textContent = mod.title + ' — ' + s.title.name;
    const acts = $('companionActions');
    acts.innerHTML = '';
    mod.actions.forEach((a) => {
      const b = document.createElement('button');
      b.textContent = a.label; b.className = 'chip';
      b.addEventListener('click', () => send(P.Commands.game(mod.key, a.action, a.data || {})));
      acts.appendChild(b);
    });
    if (mod.key === 'gta') renderGta(s); else { $('gtaPanel').hidden = true; drawMap(mod, null); }
  }

  function renderGta(s) {
    const g = s.gameCompanion && s.gameCompanion.gta;
    $('gtaPanel').hidden = !g;
    if (!g) return;
    $('gtaStats').innerHTML =
      '<div><b>Mode</b>' + (g.mode === 'online' ? 'GTA Online' : 'Story') + '</div>' +
      '<div><b>Character</b>' + g.character + '</div>' +
      '<div><b>Cash</b>$' + g.cash.toLocaleString() + '</div>' +
      '<div><b>Bank</b>$' + g.bank.toLocaleString() + '</div>' +
      '<div><b>Wanted</b>' + ('★'.repeat(g.wanted) || '—') + '</div>' +
      '<div><b>Radio</b>' + g.radio + '</div>' +
      (g.session ? '<div><b>Session</b>' + g.session.server + ' · ' + g.session.players + ' players · rank ' + g.session.rank + '</div>' : '');
    $('gtaOnlineBtn').textContent = g.mode === 'online' ? 'Leave GTA Online' : 'Join GTA Online (Refi)';
    drawMap(G.COMPANIONS.gta, g);
  }

  function drawMap(mod, g) {
    const c = $('mapCanvas'), ctx = c.getContext('2d');
    const w = c.width, h = c.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0e2a1e'; ctx.fillRect(0, 0, w, h);
    // stylised landmass
    ctx.fillStyle = '#275c3d';
    ctx.beginPath();
    ctx.moveTo(w * 0.08, h * 0.9); ctx.lineTo(w * 0.2, h * 0.35); ctx.lineTo(w * 0.42, h * 0.06);
    ctx.lineTo(w * 0.78, h * 0.12); ctx.lineTo(w * 0.93, h * 0.45); ctx.lineTo(w * 0.82, h * 0.9);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
    for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(w * i / 5, h * 0.08); ctx.lineTo(w * i / 5 + 20, h * 0.92); ctx.stroke(); }
    (mod.pois || []).forEach((poi) => {
      ctx.fillStyle = '#ffd34d';
      ctx.beginPath(); ctx.arc(poi.x * w, poi.y * h, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '11px system-ui';
      ctx.fillText(poi.name, poi.x * w + 8, poi.y * h + 4);
    });
    if (g) {
      if (g.waypoint) {
        ctx.fillStyle = '#c586ff';
        ctx.beginPath(); ctx.arc(g.waypoint.x * w, g.waypoint.y * h, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillText('Waypoint', g.waypoint.x * w + 10, g.waypoint.y * h - 6);
      }
      ctx.fillStyle = '#4dc3ff';
      ctx.beginPath(); ctx.arc(g.player.x * w, g.player.y * h, 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    c.onclick = (ev) => {
      const r = c.getBoundingClientRect();
      const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
      send(P.Commands.game(mod.key, 'setWaypoint', { x: +x.toFixed(3), y: +y.toFixed(3), name: 'Custom waypoint' }));
    };
  }

  function renderAurora(s) {
    if (!s.aurora) return;
    $('auroraMeta').textContent = 'Aurora ' + s.aurora.version + ' · theme ' + s.aurora.theme + ' · last scan ' + s.aurora.lastScan + (s.aurora.updates ? ' · ' + s.aurora.updates + ' update(s) available' : '');
    const el = $('auroraGames'); el.innerHTML = '';
    s.aurora.games.forEach((g) => {
      const row = document.createElement('div'); row.className = 'row';
      row.innerHTML = '<span></span><span class="muted"></span>';
      row.querySelector('span').textContent = g.name;
      row.querySelector('.muted').textContent = g.trainers ? g.trainers + ' trainer(s)' : 'no trainers';
      const b = document.createElement('button'); b.className = 'chip'; b.textContent = 'Launch in Aurora';
      b.addEventListener('click', () => send(P.Commands.aurora('launch', { id: g.id })));
      row.appendChild(b); el.appendChild(row);
    });
  }

  function renderGhost(s) {
    if (!s.ghost) return;
    $('ghostMeta').innerHTML =
      '<div><b>Plugin</b>' + (s.ghost.loaded ? 'loaded' : 'not loaded') + '</div>' +
      '<div><b>Stealth</b>' + (s.ghost.stealth ? 'on' : 'off') + '</div>' +
      '<div><b>Server</b>' + s.ghost.server + '</div>' +
      '<div><b>KV status</b>' + s.ghost.kvStatus + '</div>' +
      '<div><b>Gold spoof</b>' + (s.ghost.spoofGold ? 'on' : 'off') + '</div>' +
      '<div><b>Last connect</b>' + s.ghost.lastConnect + '</div>';
  }

  /* ---------------- Controls wiring ---------------- */
  document.querySelectorAll('[data-btn]').forEach((el) => {
    const btn = el.dataset.btn;
    const down = (e) => { e.preventDefault(); send(P.Commands.button(btn, true)); };
    const up = (e) => { e.preventDefault(); send(P.Commands.button(btn, false)); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('pointercancel', up);
  });
  document.querySelectorAll('[data-media]').forEach((el) =>
    el.addEventListener('click', () => send(P.Commands.media(el.dataset.media))));
  document.querySelectorAll('[data-power]').forEach((el) =>
    el.addEventListener('click', () => send(P.Commands.power(el.dataset.power))));
  document.querySelectorAll('[data-axis-range]').forEach((el) => {
    el.addEventListener('input', () => send(P.Commands.axis(el.dataset.axisRange, +el.value)));
    el.addEventListener('change', () => { send(P.Commands.axis(el.dataset.axisRange, 0)); el.value = 0; });
  });
  $('sendText').addEventListener('click', () => { send(P.Commands.text($('textInput').value)); $('textInput').value = ''; });
  $('gtaOnlineBtn').addEventListener('click', () => {
    const g = state.gameCompanion && state.gameCompanion.gta;
    send(P.Commands.game('gta', g && g.mode === 'online' ? 'leaveOnline' : 'joinOnline', {}));
  });
  $('auroraScan').addEventListener('click', () => send(P.Commands.aurora('scan', {})));
  $('auroraRefresh').addEventListener('click', () => send(P.Commands.aurora('refreshContent', {})));
  $('ghostStealth').addEventListener('click', () => send(P.Commands.ghost('toggleStealth', {})));
  $('ghostSpoof').addEventListener('click', () => send(P.Commands.ghost('toggleSpoofGold', {})));
  $('ghostReconnect').addEventListener('click', () => send(P.Commands.ghost('reconnect', {})));

  /* --- Nearby console discovery: subnet scan for the module's status port --- */
  async function detectLocalIp() {
    try {
      const pc = new RTCPeerConnection({ iceServers: [] });
      pc.createDataChannel('sgr');
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      return await new Promise((resolve) => {
        const done = (v) => { try { pc.close(); } catch (e) {} resolve(v); };
        const timer = setTimeout(() => done(null), 1200);
        pc.onicecandidate = (ev) => {
          if (!ev.candidate) return;
          const ip = P.ipFromIceCandidate(ev.candidate.candidate);
          if (ip && !ip.startsWith('169.254')) { clearTimeout(timer); done(ip); }
        };
      });
    } catch (e) { return null; }
  }

  async function probeConsole(ip, timeoutMs) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs || 700);
    try {
      const r = await fetch(P.statusUrl(ip), { signal: ctl.signal });
      if (!r.ok) return null;
      const body = await r.json();
      return P.isConsoleStatus(body) ? body : null;
    } catch (e) { return null; } finally { clearTimeout(timer); }
  }

  async function scanNearby() {
    const listEl = $('nearbyList');
    listEl.innerHTML = '';
    $('scanBtn').disabled = true;
    const subnets = [];
    const localIp = await detectLocalIp();
    const own = P.subnetOf(localIp || '');
    if (own) subnets.push(own);
    if (location.hostname && P.isValidIp(location.hostname)) {
      const hostSubnet = P.subnetOf(location.hostname);
      if (hostSubnet && !subnets.includes(hostSubnet)) subnets.push(hostSubnet);
    }
    for (const s of P.COMMON_SUBNETS) { if (subnets.length < 3 && !subnets.includes(s)) subnets.push(s); }

    const found = [];
    const seen = new Set();
    for (const subnet of subnets) {
      $('scanMsg').textContent = 'Scanning ' + subnet + '.x …';
      const hosts = [];
      for (let i = 1; i <= 254; i++) hosts.push(subnet + '.' + i);
      for (let at = 0; at < hosts.length; at += 32) {
        const batch = hosts.slice(at, at + 32);
        const results = await Promise.all(batch.map(async (ip) => ({ ip, st: await probeConsole(ip) })));
        for (const { ip, st } of results) {
          if (st && !seen.has(ip)) {
            seen.add(ip); found.push({ ip, st });
            const b = document.createElement('button');
            b.className = 'tile';
            b.innerHTML = '<span class="tile-name"></span><span class="tile-kind"></span>';
            b.querySelector('.tile-name').textContent = '📺 ' + (st.name || 'SmartGlass Reborn');
            b.querySelector('.tile-kind').textContent = ip + ' · ' + (st.clients || 0) + ' companion(s) · tap to use';
            b.addEventListener('click', () => {
              $('ipInput').value = ip;
              $('pinInput').focus();
              $('pairMsg').textContent = 'Console selected — enter the PIN from its TV.';
            });
            listEl.appendChild(b);
          }
        }
      }
      if (found.length && subnet === subnets[0]) break; // found on our own subnet: done
    }
    $('scanMsg').textContent = found.length ? found.length + ' console(s) found' : 'No consoles found — is the module running? You can still type the IP.';
    $('scanBtn').disabled = false;
    return found;
  }
  $('scanBtn').addEventListener('click', scanNearby);

  $('pairBtn').addEventListener('click', async () => {
    const ip = $('ipInput').value.trim(), pin = $('pinInput').value.trim();
    $('pairMsg').textContent = '';
    if (!P.isValidIp(ip)) { $('pairMsg').textContent = 'Enter the console IP shown on the TV (e.g. 192.168.1.42).'; return; }
    if (!P.isValidPin(pin)) { $('pairMsg').textContent = 'The PIN is 6 digits, shown on the TV.'; return; }
    try {
      $('pairMsg').textContent = 'Pairing…';
      await client.pair(ip, pin);
      demo.stop();
      $('pairMsg').textContent = 'Paired. You are live.';
      addFeed('Paired with ' + ip);
    } catch (e) { $('pairMsg').textContent = 'Pairing failed: ' + e.message; }
  });
  $('demoBtn').addEventListener('click', () => { client.disconnect(); transport = 'demo'; render(demo.state, 'demo'); addFeed('Back to demo console'); });
  $('ipInput').value = client.ip || '';

  // Keyboard as controller (handy on desktop): WASD = left stick, arrows = dpad.
  const keyBtn = { ArrowUp: 'DPAD_UP', ArrowDown: 'DPAD_DOWN', ArrowLeft: 'DPAD_LEFT', ArrowRight: 'DPAD_RIGHT', Enter: 'A', Escape: 'B' };
  window.addEventListener('keydown', (e) => { if (keyBtn[e.key] && !e.repeat && document.activeElement.tagName !== 'INPUT') send(P.Commands.button(keyBtn[e.key], true)); });
  window.addEventListener('keyup', (e) => { if (keyBtn[e.key] && document.activeElement.tagName !== 'INPUT') send(P.Commands.button(keyBtn[e.key], false)); });

  render(state, 'demo');
  addFeed('Demo console ready — pair a real console above, or just play.');
  if (client.ip && client.token) { client.connect(); addFeed('Reconnecting to saved console ' + client.ip + '…'); }
})();
