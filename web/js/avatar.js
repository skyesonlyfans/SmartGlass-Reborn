/* SmartGlass Reborn — animated avatar mirror.
 * Renders the signed-in profile's avatar on a canvas with the idle animation
 * language of the 360 dashboard avatar: breathing, sway, blinking, the
 * occasional look-around and a wave when tapped. The avatar is drawn from the
 * profile's avatar descriptor (colours + style ids the console reports), so
 * the same signed-in avatar always mirrors as the same character.
 * The original rendered the console's 3D avatar model; a homebrew companion
 * has no access to those proprietary assets, so we re-draw the descriptor —
 * honestly labelled in the UI as a "mirror drawing". */
(function (root) {
  'use strict';

  const SKIN = { light: '#f2c9a0', medium: '#d9a06b', tan: '#b97f4e', deep: '#8a5a33' };

  function drawAvatar(ctx, w, h, desc, t, wave) {
    const skin = SKIN[desc.skin] || SKIN.light;
    const cx = w / 2;
    const ground = h * 0.94;
    const s = h / 340;                       // design height 340
    const breathe = Math.sin(t / 900) * 2;   // idle breathing
    const sway = Math.sin(t / 2400) * 3;     // gentle sway
    const blink = (t % 3600) < 120;          // blink every ~3.6 s
    const look = Math.sin(t / 5200) * 4;     // look around
    const waveAmt = wave > 0 ? Math.sin(Math.min(1, wave) * Math.PI) : 0;
    const waveSwing = waveAmt * Math.sin(t / 90) * 0.5;

    ctx.clearRect(0, 0, w, h);
    // soft floor shadow
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.ellipse(cx, ground, 52 * s, 9 * s, 0, 0, Math.PI * 2); ctx.fill();

    const hipY = ground - 96 * s + breathe * 0.3;
    const shoulderY = hipY - 74 * s + breathe;
    const headR = 30 * s;
    const headY = shoulderY - headR - 16 * s + breathe * 1.4;
    const headX = cx + sway + look * 0.4;

    ctx.lineCap = 'round';
    // legs
    ctx.strokeStyle = desc.bottomColor || '#33507a';
    ctx.lineWidth = 17 * s;
    ctx.beginPath();
    ctx.moveTo(cx + sway * 0.4 - 11 * s, hipY); ctx.lineTo(cx - 13 * s, ground - 12 * s);
    ctx.moveTo(cx + sway * 0.4 + 11 * s, hipY); ctx.lineTo(cx + 15 * s, ground - 12 * s);
    ctx.stroke();
    // shoes
    ctx.fillStyle = desc.shoes === 'boots' ? '#3a2c20' : '#e8e8ec';
    ctx.beginPath();
    ctx.ellipse(cx - 15 * s, ground - 6 * s, 13 * s, 7 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 17 * s, ground - 6 * s, 13 * s, 7 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    // torso
    ctx.strokeStyle = desc.topColor || '#7ac74f';
    ctx.lineWidth = 44 * s;
    ctx.beginPath();
    ctx.moveTo(cx + sway * 0.4, hipY);
    ctx.lineTo(cx + sway, shoulderY);
    ctx.stroke();
    // left arm (hangs, slight swing)
    ctx.strokeStyle = skin;
    ctx.lineWidth = 13 * s;
    const swing = Math.sin(t / 900) * 3 * s;
    ctx.beginPath();
    ctx.moveTo(cx + sway - 24 * s, shoulderY + 4 * s);
    ctx.lineTo(cx + sway - 32 * s + swing, shoulderY + 52 * s);
    ctx.stroke();
    // right arm (waves when waveAmt > 0)
    ctx.beginPath();
    ctx.moveTo(cx + sway + 24 * s, shoulderY + 4 * s);
    if (waveAmt > 0.05) {
      const ax = cx + sway + 34 * s, ay = shoulderY - 26 * s + waveSwing * 10 * s;
      ctx.lineTo(ax, ay);
    } else {
      ctx.lineTo(cx + sway + 32 * s - swing, shoulderY + 52 * s);
    }
    ctx.stroke();
    // head
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(headX, headY, headR, 0, Math.PI * 2); ctx.fill();
    // hair
    ctx.fillStyle = desc.hairColor || '#2b2b30';
    const hair = desc.hair || 'short';
    ctx.beginPath();
    if (hair === 'bald') { /* nothing */ }
    else if (hair === 'long') {
      ctx.arc(headX, headY - 2 * s, headR + 2 * s, Math.PI, Math.PI * 2);
      ctx.rect(headX - headR - 2 * s, headY - 2 * s, 9 * s, 44 * s);
      ctx.rect(headX + headR - 7 * s, headY - 2 * s, 9 * s, 44 * s);
      ctx.fill();
    } else if (hair === 'ponytail') {
      ctx.arc(headX, headY - 3 * s, headR + 1 * s, Math.PI, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.ellipse(headX + headR + 4 * s, headY + 12 * s, 7 * s, 22 * s, 0.3, 0, Math.PI * 2); ctx.fill();
    } else if (hair === 'mohawk') {
      ctx.rect(headX - 5 * s, headY - headR - 12 * s, 10 * s, 20 * s); ctx.fill();
    } else { // short / bob
      ctx.arc(headX, headY - 3 * s, headR + 1 * s, Math.PI, Math.PI * 2);
      if (hair === 'bob') { ctx.rect(headX - headR - 1 * s, headY - 3 * s, 7 * s, 26 * s); ctx.rect(headX + headR - 6 * s, headY - 3 * s, 7 * s, 26 * s); }
      ctx.fill();
    }
    // face: eyes (blink = lines), smile
    ctx.strokeStyle = '#26221f';
    ctx.lineWidth = 2.4 * s;
    const ey = headY + 1 * s, ex = 11 * s;
    for (const dx of [-ex, ex]) {
      ctx.beginPath();
      if (blink) { ctx.moveTo(headX + dx + look - 4 * s, ey); ctx.lineTo(headX + dx + look + 4 * s, ey); }
      else { ctx.arc(headX + dx + look, ey, 3.4 * s, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); }
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(headX + look, headY + 9 * s, 9 * s, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    // accessory: cap / glasses / headphones
    if (desc.accessory === 'cap') {
      ctx.fillStyle = desc.topColor || '#c94f4f';
      ctx.beginPath(); ctx.arc(headX, headY - 8 * s, headR + 1 * s, Math.PI, Math.PI * 2); ctx.fill();
      ctx.fillRect(headX - headR - 6 * s, headY - 10 * s, (headR + 6 * s) * 2, 4 * s);
    } else if (desc.accessory === 'glasses') {
      ctx.strokeStyle = '#1c1c22'; ctx.lineWidth = 2.2 * s;
      ctx.strokeRect(headX - ex - 8 * s + look, ey - 6 * s, 16 * s, 12 * s);
      ctx.strokeRect(headX + ex - 8 * s + look, ey - 6 * s, 16 * s, 12 * s);
    } else if (desc.accessory === 'headphones') {
      ctx.strokeStyle = '#1c1c22'; ctx.lineWidth = 5 * s;
      ctx.beginPath(); ctx.arc(headX, headY - 4 * s, headR + 4 * s, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
      ctx.fillStyle = '#1c1c22';
      ctx.fillRect(headX - headR - 8 * s, headY - 6 * s, 8 * s, 18 * s);
      ctx.fillRect(headX + headR, headY - 6 * s, 8 * s, 18 * s);
    }
  }

  /* Start animating a canvas for a descriptor. Returns {setDescriptor, wave, stop}. */
  function animate(canvas, descriptor) {
    const ctx = canvas.getContext('2d');
    let desc = descriptor || {};
    let raf = 0, waveStart = -1, stopped = false;
    function frame(now) {
      if (stopped) return;
      const wave = waveStart > 0 ? (now - waveStart) / 1400 : 0;
      if (wave >= 1) waveStart = -1;
      drawAvatar(ctx, canvas.width, canvas.height, desc, now, wave > 0 && wave < 1 ? wave : 0);
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return {
      setDescriptor(d) { desc = d || {}; },
      wave() { waveStart = performance.now(); },
      stop() { stopped = true; cancelAnimationFrame(raf); },
    };
  }

  root.SGRAvatar = { drawAvatar, animate, SKIN };
})(typeof globalThis !== 'undefined' ? globalThis : this);
