/* SmartGlass Reborn — wire protocol v1 (pure logic, no DOM).
 * Shared verbatim by the browser app and the Node tests (UMD).
 * The XEX mirrors colorForPad() in sg_state.c — keep them in sync. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SGRProtocol = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const PORT = 3600;

  const BUTTONS = [
    'A', 'B', 'X', 'Y', 'LB', 'RB', 'LS', 'RS',
    'BACK', 'START', 'GUIDE',
    'DPAD_UP', 'DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT',
  ];
  const AXES = ['LX', 'LY', 'RX', 'RY', 'LT', 'RT'];
  const MEDIA_ACTIONS = ['play', 'pause', 'stop', 'next', 'prev', 'ff', 'rw'];
  const POWER_ACTIONS = ['off', 'restart', 'guide'];

  function emptyPad() {
    return { connected: false, buttons: [], lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0 };
  }

  function clampAxis(axis, value) {
    const v = Math.round(Number(value) || 0);
    if (axis === 'LT' || axis === 'RT') return Math.max(0, Math.min(255, v));
    return Math.max(-32768, Math.min(32767, v));
  }

  /* Apply a button press to a pad state (returns a new object). */
  function applyButton(pad, button, pressed) {
    if (!BUTTONS.includes(button)) throw new Error('unknown button: ' + button);
    const next = Object.assign({}, pad, { buttons: pad.buttons.slice(), connected: true });
    const i = next.buttons.indexOf(button);
    if (pressed && i < 0) next.buttons.push(button);
    if (!pressed && i >= 0) next.buttons.splice(i, 1);
    return next;
  }

  function applyAxis(pad, axis, value) {
    if (!AXES.includes(axis)) throw new Error('unknown axis: ' + axis);
    const next = Object.assign({}, pad, { connected: true });
    next[axis.toLowerCase()] = clampAxis(axis, value);
    return next;
  }

  /* The console screen colour for a pad — MUST match sg_state.c.
   * red = LX, green = RY, blue = RT, LT dims all three. */
  function colorForPad(pad) {
    const dim = 255 - (pad.rt !== undefined && pad.lt !== undefined ? pad.lt : 0);
    const r = Math.floor(((pad.lx + 32768) >> 8) * dim / 255);
    const g = Math.floor(((pad.ry + 32768) >> 8) * dim / 255);
    const b = Math.floor((pad.rt || 0) * dim / 255);
    const hex = (n) => n.toString(16).padStart(2, '0');
    return '#' + hex(r) + hex(g) + hex(b);
  }

  function msg(type, fields) {
    return Object.assign({ v: VERSION, type }, fields || {});
  }

  const Commands = {
    button: (button, pressed) => msg('input.button', { button, pressed: !!pressed }),
    axis: (axis, value) => msg('input.axis', { axis, value: clampAxis(axis, value) }),
    text: (text) => msg('text', { text: String(text).slice(0, 256) }),
    media: (action) => {
      if (!MEDIA_ACTIONS.includes(action)) throw new Error('unknown media action: ' + action);
      return msg('media', { action });
    },
    launch: (titleId) => msg('launch', { titleId: String(titleId) }),
    power: (action) => {
      if (!POWER_ACTIONS.includes(action)) throw new Error('unknown power action: ' + action);
      return msg('power', { action });
    },
    /* In-game companion action, routed by the console to the active game module. */
    game: (game, action, data) => msg('game.action', { game, action, data: data || {} }),
    /* Aurora dashboard section actions. */
    aurora: (action, data) => msg('aurora.action', { action, data: data || {} }),
    /* XBLGhost stealth section actions. */
    ghost: (action, data) => msg('ghost.action', { action, data: data || {} }),
    ping: () => msg('ping', {}),
  };

  /* Validate + normalise an inbound server message. Returns null if invalid. */
  function parseServerMessage(raw) {
    let m;
    try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return null; }
    if (!m || typeof m !== 'object' || typeof m.type !== 'string') return null;
    if (m.v !== undefined && m.v !== VERSION) return null;
    return m;
  }

  function isValidPin(pin) { return /^[0-9]{6}$/.test(String(pin || '')); }

  function isValidIp(ip) {
    const parts = String(ip || '').trim().split('.');
    return parts.length === 4 && parts.every((p) => /^[0-9]{1,3}$/.test(p) && +p <= 255);
  }

  function wsUrl(ip, token) { return 'ws://' + ip + ':' + PORT + '/ws?token=' + encodeURIComponent(token); }
  function apiBase(ip) { return 'http://' + ip + ':' + PORT + '/api/v1'; }
  function statusUrl(ip) { return 'http://' + ip + ':' + PORT + '/api/v1/status'; }

  /* --- Nearby-console discovery (PairDrop-style) ---
   * Browsers cannot listen for UDP/mDNS announcements, so the companion
   * scans the local /24: GET /api/v1/status is unauthenticated by design
   * and answers only on a console running the module. */
  function subnetOf(ip) {
    if (!isValidIp(ip)) return null;
    return String(ip).trim().split('.').slice(0, 3).join('.');
  }
  function isConsoleStatus(obj) {
    return !!obj && obj.ok === true && obj.name === 'SmartGlass Reborn' && obj.protocol === VERSION;
  }
  /* Pull an IPv4 address out of a WebRTC ICE candidate line, if present. */
  function ipFromIceCandidate(candidate) {
    const m = /([0-9]{1,3}\.){3}[0-9]{1,3}/.exec(String(candidate || ''));
    return m && isValidIp(m[0]) ? m[0] : null;
  }
  const COMMON_SUBNETS = ['192.168.1', '192.168.0', '10.0.0', '172.16.0', '192.168.4'];

  /* Deterministic avatar descriptor → render seed. The XEX sends the signed-in
   * profile's avatar descriptor; the companion renders an animated idle avatar
   * from it. Same descriptor always renders the same avatar. */
  function avatarSeed(descriptor) {
    const s = JSON.stringify(descriptor || {});
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  return {
    VERSION, PORT, BUTTONS, AXES, MEDIA_ACTIONS, POWER_ACTIONS,
    emptyPad, clampAxis, applyButton, applyAxis, colorForPad,
    msg, Commands, parseServerMessage, isValidPin, isValidIp,
    wsUrl, apiBase, statusUrl, avatarSeed,
    subnetOf, isConsoleStatus, ipFromIceCandidate, COMMON_SUBNETS,
  };
});
