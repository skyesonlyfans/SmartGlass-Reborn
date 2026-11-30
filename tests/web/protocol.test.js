/* Node tests for the shared protocol module the web app runs. */
const test = require('node:test');
const assert = require('node:assert');
const P = require('../../web/js/protocol.js');
const G = require('../../web/js/games.js');

test('colorForPad matches the XEX contract (sg_state.c)', () => {
  // Verified against the C host tests: same inputs, same outputs.
  assert.equal(P.colorForPad(P.emptyPad()), '#808000'); // centred sticks read 128,128,0
  const rt = P.applyAxis(P.emptyPad(), 'RT', 255);
  assert.equal(P.colorForPad(rt), '#8080ff');
  const dimmed = P.applyAxis(rt, 'LT', 255);
  assert.equal(P.colorForPad(dimmed), '#000000');
});

test('pad apply is immutable and validates names', () => {
  const a = P.emptyPad();
  const b = P.applyButton(a, 'A', true);
  assert.deepEqual(a.buttons, []);
  assert.deepEqual(b.buttons, ['A']);
  assert.deepEqual(P.applyButton(b, 'A', false).buttons, []);
  assert.throws(() => P.applyButton(a, 'NOPE', true));
  assert.throws(() => P.applyAxis(a, 'ZZ', 1));
});

test('axis clamping', () => {
  assert.equal(P.clampAxis('LX', 99999), 32767);
  assert.equal(P.clampAxis('LX', -99999), -32768);
  assert.equal(P.clampAxis('RT', 999), 255);
  assert.equal(P.clampAxis('RT', -5), 0);
});

test('command builders produce v1 messages', () => {
  assert.deepEqual(P.Commands.button('A', true), { v: 1, type: 'input.button', button: 'A', pressed: true });
  assert.equal(P.Commands.game('gta', 'setWaypoint', { x: 1 }).type, 'game.action');
  assert.equal(P.Commands.aurora('scan').type, 'aurora.action');
  assert.equal(P.Commands.ghost('toggleStealth').type, 'ghost.action');
  assert.throws(() => P.Commands.media('explode'));
  assert.throws(() => P.Commands.power('explode'));
});

test('server message parsing rejects junk', () => {
  assert.equal(P.parseServerMessage('not json'), null);
  assert.equal(P.parseServerMessage('{"v":2,"type":"state"}'), null);
  assert.equal(P.parseServerMessage('{"v":1,"type":"state"}').type, 'state');
  assert.equal(P.parseServerMessage('{"type":"state"}').type, 'state');
});

test('pin and ip validation', () => {
  assert.ok(P.isValidPin('246810'));
  assert.ok(!P.isValidPin('24681'));
  assert.ok(!P.isValidPin('abcdef'));
  assert.ok(P.isValidIp('192.168.1.42'));
  assert.ok(!P.isValidIp('192.168.1.256'));
  assert.ok(!P.isValidIp('localhost'));
});

test('urls', () => {
  assert.equal(P.apiBase('10.0.0.5'), 'http://10.0.0.5:3600/api/v1');
  assert.ok(P.wsUrl('10.0.0.5', 'a b').includes('token=a%20b'));
});

test('avatar seed is deterministic', () => {
  const d = { skin: 'light', hair: 'bob' };
  assert.equal(P.avatarSeed(d), P.avatarSeed({ skin: 'light', hair: 'bob' }));
  assert.notEqual(P.avatarSeed(d), P.avatarSeed({ skin: 'deep', hair: 'bob' }));
});

test('discovery helpers: subnet, status check, ICE ip', () => {
  assert.equal(P.subnetOf('192.168.1.42'), '192.168.1');
  assert.equal(P.subnetOf('nonsense'), null);
  assert.ok(P.isConsoleStatus({ ok: true, name: 'SmartGlass Reborn', protocol: 1 }));
  assert.ok(!P.isConsoleStatus({ ok: true, name: 'Other', protocol: 1 }));
  assert.ok(!P.isConsoleStatus(null));
  assert.equal(P.statusUrl('10.0.0.5'), 'http://10.0.0.5:3600/api/v1/status');
  assert.equal(
    P.ipFromIceCandidate('candidate:1 1 udp 2122260223 192.168.1.23 54321 typ host'),
    '192.168.1.23');
  assert.equal(P.ipFromIceCandidate('candidate:1 1 udp 1 abc-def.local 9 typ host'), null);
});

test('games catalogue: companions resolve by title', () => {
  assert.equal(G.companionForTitle('gta5').key, 'gta');
  assert.equal(G.companionForTitle('gta-online').key, 'gta');
  assert.equal(G.companionForTitle('minecraft').key, 'minecraft');
  assert.equal(G.companionForTitle('halo4'), null);
  assert.ok(G.APPS.some((a) => a.id === 'app-viu'));
});
