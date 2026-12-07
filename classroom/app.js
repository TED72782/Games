/* Automata Classroom: rendering and interaction. The model lives in model.js. */
(function () {
  'use strict';
  const M = window.ClassroomModel, N = M.N, S = M.S;
  const $ = id => document.getElementById(id);
  const room = $('room'), ctx = room.getContext('2d');
  const chart = $('chart'), cctx = chart.getContext('2d');
  const W = 880, H = 600, CELL = 7, TILE = CELL * N;
  const SX = 128, SY = 200, DX = 172, DY = 212;       // seat grid origin and spacing, px
  const TICKS_PER_SEC = 5;

  const PHASES = {
    calm: ['Calm', '--s-eng'], trigger: ['Trigger', '--s-off'], agitation: ['Agitation', '--s-agi'],
    accel: ['Acceleration', '--s-agi'], peak: ['Peak', '--s-act'], deesc: ['De-escalation', '--s-rec'],
    recovery: ['Recovery', '--s-rec'], away: ['Out of room', '--line']
  };
  const STATE_VARS = ['--s-reg', '--s-eng', '--s-off', '--s-agi', '--s-act', '--s-rec'];
  const GROUPS = [['reinforce', 'Reinforce'], ['prevent', 'Prevent'], ['deescalate', 'De-escalate'], ['react', 'React']];

  let sim, selected = 0, running = false, speed = 1, acc = 0, last = 0, swapMode = false;
  let showGrids = false;
  let colors = {}, feedLen = -1, cardKey = '', statusUntil = 0, debriefShown = false;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    ['--bg', '--surface', '--ink', '--muted', '--line', '--accent', '--accent-ink', '--floor', '--floor2', '--outline', '--desk', '--good', '--warn', '--grass', '--grass2', '--court', '--sand', '--wood', '--leaf', '--cafe', '--cafe2', '--table']
      .concat(STATE_VARS).forEach(v => { colors[v] = cs.getPropertyValue(v).trim(); });
  }
  const fmt = t => M.clock(t);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = v => Math.round(v * 100) + '%';

  // On a narrow screen the canvas is shown much smaller than it is drawn, so
  // text drawn in it is scaled up to stay readable.
  let TS = 1, chartW = 860;
  const fs = n => Math.round(n * TS);
  function fitCanvas(c, w, h) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = w * dpr; c.height = h * dpr;
    c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------- geometry ----------
  function seatPx(id) { const p = sim.seatPos(id); return { x: SX + p.x * DX, y: SY + p.y * DY }; }
  function calmSlots() { return sim.students.filter(s => s.inCalm).map(s => s.id); }
  function tileRect(id) {
    const s = sim.students[id];
    if (s.inCalm) { const k = calmSlots().indexOf(id); return { x: 781, y: 190 + k * 104, size: 66 }; }
    const p = seatPx(id); return { x: p.x - TILE / 2, y: p.y - TILE / 2, size: TILE };
  }
  function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }

  // ---------- classroom drawing ----------
  // Chunky top-down cartoon: thick outlines, big heads, squash-and-bounce reactions.
  // The cellular automaton is each student's desktop.
  const LOOKS = [
    { skin: '#c98a5a', hair: '#2a1a12', shirt: '#ef6f8b', style: 'bun' },
    { skin: '#7a4a2b', hair: '#17110d', shirt: '#3d8bfd', style: 'short' },
    { skin: '#f1c9a5', hair: '#b5651d', shirt: '#f4a62a', style: 'spiky' },
    { skin: '#8d5a3a', hair: '#1c120c', shirt: '#9b6bd6', style: 'puffs' },
    { skin: '#d9a273', hair: '#2e1d12', shirt: '#2fb38a', style: 'short' },
    { skin: '#b97a4e', hair: '#120c08', shirt: '#f2788f', style: 'long' },
    { skin: '#eac0a0', hair: '#5a3a22', shirt: '#6c7a89', style: 'curly' },
    { skin: '#f3d2b3', hair: '#d9a441', shirt: '#e2574c', style: 'spiky' }
  ];
  const tvis = { x: null, y: null, moving: false };
  function dot(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); }
  function shadow(c, x, y, w, h) { c.save(); c.globalAlpha = 0.16; c.fillStyle = '#000'; c.beginPath(); c.ellipse(x, y, w, h, 0, 0, Math.PI * 2); c.fill(); c.restore(); }

  function drawHair(c, L, r) {
    c.fillStyle = L.hair;
    if (L.style === 'long') { rr(c, -r - 2, -8, 9, 26, 4); c.fill(); c.stroke(); rr(c, r - 7, -8, 9, 26, 4); c.fill(); c.stroke(); }
    if (L.style === 'bun') { dot(c, 0, -r - 8, 7); c.fill(); c.stroke(); }
    if (L.style === 'puffs') { dot(c, -r + 1, -r + 1, 8); c.fill(); c.stroke(); dot(c, r - 1, -r + 1, 8); c.fill(); c.stroke(); }
    c.beginPath(); c.arc(0, -6, r + 1, Math.PI * 1.04, Math.PI * 1.96); c.closePath(); c.fill(); c.stroke();
    if (L.style === 'spiky') { c.beginPath(); c.moveTo(-12, -r - 2); c.lineTo(-7, -r - 11); c.lineTo(-2, -r - 3); c.lineTo(3, -r - 12); c.lineTo(8, -r - 3); c.lineTo(13, -r - 9); c.lineTo(14, -r + 2); c.closePath(); c.fill(); c.stroke(); }
    if (L.style === 'curly') for (let i = -2; i <= 2; i++) { dot(c, i * 7.5, -r - 1 + Math.abs(i) * 2.5, 5.5); c.fill(); c.stroke(); }
  }

  function drawKid(c, cx, cy, sc, s, now) {
    const L = LOOKS[s.id], ph = s.phase, mot = !reduceMotion, ol = colors['--outline'];
    const hot = ph === 'peak', agi = ph === 'agitation' || ph === 'accel', low = ph === 'deesc' || ph === 'recovery';
    const off = !hot && !agi && !low && s.fr[S.OFF] > 0.4;
    let ox = 0, oy = low ? 4 : 0, tilt = 0;
    if (mot) {
      if (hot) { ox = Math.sin(now / 35 + s.id) * 3.5; oy = -Math.abs(Math.sin(now / 95)) * 7; }
      else if (agi) ox = Math.sin(now / 45 + s.id) * (ph === 'accel' ? 2.4 : 1.2);
      else if (off) tilt = Math.sin(now / 900 + s.id) * 0.12;
      else if (!low) oy = Math.sin(now / 420 + s.id * 1.7) * 1.6;
    }
    c.save(); c.translate(cx + ox, cy + oy); c.scale(sc, sc);
    c.lineWidth = 3; c.strokeStyle = ol; c.lineJoin = 'round'; c.lineCap = 'round';
    c.fillStyle = L.shirt; rr(c, -22, 8, 44, 28, 11); c.fill(); c.stroke();
    if (s.requesting) {
      const hy = mot ? Math.sin(now / 140) * 3 : 0;
      c.fillStyle = L.shirt; rr(c, 20, -22 + hy, 10, 36, 5); c.fill(); c.stroke();
      c.fillStyle = L.skin; dot(c, 25, -27 + hy, 7.5); c.fill(); c.stroke();
    }
    c.rotate(tilt);
    c.fillStyle = L.skin; dot(c, 0, -4, 19); c.fill(); c.stroke();
    if (hot || ph === 'accel') { c.fillStyle = 'rgba(225,45,70,' + (hot ? 0.38 : 0.2) + ')'; dot(c, 0, -4, 18); c.fill(); }
    drawHair(c, L, 19);
    const look = off ? (s.id % 2 ? 4 : -4) : 0;
    c.fillStyle = '#1b1410'; c.strokeStyle = '#1b1410'; c.lineWidth = 2.4;
    if (low) { c.beginPath(); c.moveTo(-10, 0); c.lineTo(-4, 0); c.moveTo(4, 0); c.lineTo(10, 0); c.stroke(); }
    else { dot(c, -7 + look, -1, hot ? 3.2 : 2.7); c.fill(); dot(c, 7 + look, -1, hot ? 3.2 : 2.7); c.fill(); }
    if (hot || agi) { c.beginPath(); c.moveTo(-12, -9); c.lineTo(-4, -6); c.moveTo(12, -9); c.lineTo(4, -6); c.stroke(); }
    c.beginPath();
    if (hot) { c.ellipse(0, 8, 5, 5.5, 0, 0, Math.PI * 2); c.fill(); }
    else if (agi) { c.arc(0, 12, 5, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); }
    else if (off || low) { c.moveTo(-4, 8); c.lineTo(4, 8); c.stroke(); }
    else { c.arc(0, 4, 6, Math.PI * 0.15, Math.PI * 0.85); c.stroke(); }
    c.restore();
    if (hot || ph === 'accel') {                      // shake lines
      c.save(); c.strokeStyle = colors[hot ? '--s-act' : '--s-agi']; c.lineWidth = 3; c.lineCap = 'round';
      const k = mot ? 2 * Math.sin(now / 70) : 0, R = 27 * sc, y = cy - 6 * sc;
      [[-1, -0.5], [-1, 0.1], [1, -0.5], [1, 0.1]].forEach(d => { c.beginPath(); c.moveTo(cx + d[0] * R, y + d[1] * 20 * sc); c.lineTo(cx + d[0] * (R + 8 + k), y + d[1] * 30 * sc); c.stroke(); });
      c.restore();
    }
  }

  function drawAdult(c, x, y, shirt, letter, moving, now) {
    const ol = colors['--outline'], hop = moving && !reduceMotion ? -Math.abs(Math.sin(now / 85)) * 5 : 0;
    shadow(c, x, y + 20, 19, 6);
    c.save(); c.translate(x, y + hop); c.lineWidth = 3; c.strokeStyle = ol; c.lineJoin = 'round';
    c.fillStyle = shirt; rr(c, -17, -6, 34, 28, 12); c.fill(); c.stroke();
    c.fillStyle = '#e0ac7e'; dot(c, 0, -19, 15); c.fill(); c.stroke();
    c.fillStyle = '#3a2a20'; c.beginPath(); c.arc(0, -21, 16, Math.PI * 1.02, Math.PI * 1.98); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#1b1410'; dot(c, -5.5, -17, 2.3); c.fill(); dot(c, 5.5, -17, 2.3); c.fill();
    c.strokeStyle = '#1b1410'; c.lineWidth = 2.2; c.beginPath(); c.arc(0, -14, 4.5, Math.PI * 0.15, Math.PI * 0.85); c.stroke();
    c.fillStyle = '#fff'; c.font = '700 14px "Atkinson Hyperlegible", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(letter, 0, 9);
    c.restore();
  }

  const zonePx = z => { const Z = M.ZONES[z]; return { x: SX + (Z.x + Z.slots[Z.slots.length - 1][0] / 2) * DX, y: SY + Z.y * DY, w: Z.slots.length * 107 + 30 }; };
  function zoneAt(x, y) { for (const z in M.ZONES) { const p = zonePx(z); if (Math.abs(x - p.x) < p.w / 2 && y > p.y - 85 && y < p.y + 75) return z; } return null; }
  function drawPlayground(c, col, ol) {
    c.fillStyle = col['--grass']; c.fillRect(0, 0, W, H);
    c.fillStyle = col['--grass2'];
    for (let i = 0; i < 40; i++) { const x = (i * 197) % W, y = 70 + (i * 131) % (H - 80); rr(c, x, y, 46, 14, 7); c.fill(); }
    c.lineWidth = 3; c.strokeStyle = ol; c.textAlign = 'center'; c.textBaseline = 'middle';
    const P = {}; for (const z in M.ZONES) P[z] = zonePx(z);
    // ball court with painted lines
    { const p = P.ball; c.fillStyle = col['--court']; rr(c, p.x - p.w / 2, p.y - 64, p.w, 138, 14); c.fill(); c.stroke();
      c.save(); c.strokeStyle = col['--surface']; c.lineWidth = 3; c.beginPath(); c.moveTo(p.x, p.y - 60); c.lineTo(p.x, p.y + 70); c.stroke(); dot(c, p.x, p.y + 5, 34); c.stroke(); c.restore();
      c.fillStyle = col['--s-agi']; dot(c, p.x + 4, p.y + 52, 11); c.fill(); c.stroke(); }
    // sandbox
    { const p = P.sand; c.fillStyle = col['--wood']; rr(c, p.x - p.w / 2, p.y - 54, p.w, 124, 16); c.fill(); c.stroke();
      c.fillStyle = col['--sand']; rr(c, p.x - p.w / 2 + 9, p.y - 45, p.w - 18, 106, 10); c.fill(); c.stroke();
      c.fillStyle = col['--s-act']; rr(c, p.x - 9, p.y + 34, 18, 18, 4); c.fill(); c.stroke(); }
    // climbing frame
    { const p = P.climb, x0 = p.x - p.w / 2 + 8, x1 = p.x + p.w / 2 - 8; c.save(); c.lineWidth = 7; c.strokeStyle = col['--s-rec']; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x0, p.y + 44); c.lineTo(x0, p.y - 84); c.lineTo(x1, p.y - 84); c.lineTo(x1, p.y + 44); c.stroke();
      c.lineWidth = 4; for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(x0 + (x1 - x0) * i / 6, p.y - 84); c.lineTo(x0 + (x1 - x0) * i / 6, p.y - 60); c.stroke(); }
      for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(x0, p.y - 50 + i * 24); c.lineTo(x0 + 16, p.y - 50 + i * 24); c.stroke(); c.beginPath(); c.moveTo(x1, p.y - 50 + i * 24); c.lineTo(x1 - 16, p.y - 50 + i * 24); c.stroke(); }
      c.restore(); }
    // swings
    { const p = P.swings, x0 = p.x - p.w / 2 + 6, x1 = p.x + p.w / 2 - 6; c.save(); c.lineWidth = 7; c.strokeStyle = col['--s-agi']; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x0 - 6, p.y + 44); c.lineTo(x0 + 8, p.y - 86); c.lineTo(x1 - 8, p.y - 86); c.lineTo(x1 + 6, p.y + 44); c.stroke();
      c.lineWidth = 2.5; c.strokeStyle = ol;
      M.ZONES.swings.slots.forEach((sl, i) => {
        if (sim.students.some(s => s.zone === 'swings' && s.slot === i && !s.inCalm && sim.t >= s.until.away && poseOf(s) === 'swing')) return;
        const x = SX + (M.ZONES.swings.x + sl[0]) * DX; c.beginPath(); c.moveTo(x - 14, p.y - 86); c.lineTo(x - 16, p.y + 26); c.moveTo(x + 14, p.y - 86); c.lineTo(x + 16, p.y + 26); c.stroke(); c.fillStyle = col['--wood']; rr(c, x - 21, p.y + 24, 42, 9, 3); c.fill(); c.stroke(); });
      c.restore(); }
    // tree and bench
    { const p = P.quiet; c.fillStyle = col['--wood']; rr(c, p.x - p.w / 2 - 4, p.y - 40, 20, 70, 6); c.fill(); c.stroke();
      c.fillStyle = col['--leaf']; dot(c, p.x - p.w / 2 + 8, p.y - 66, 40); c.fill(); c.stroke(); dot(c, p.x - p.w / 2 + 50, p.y - 78, 30); c.fill(); c.stroke();
      c.fillStyle = col['--wood']; rr(c, p.x - p.w / 2 + 30, p.y + 22, p.w - 40, 12, 5); c.fill(); c.stroke(); }
    c.font = '700 ' + Math.round(12 * Math.min(TS, 1.45)) + 'px "Atkinson Hyperlegible", sans-serif'; c.fillStyle = col['--ink'];
    for (const z in P) { const n = M.ZONES[z].name; c.fillText(n.charAt(0).toUpperCase() + n.slice(1), P[z].x, P[z].y + (z === 'ball' ? 86 : M.ZONES[z].y < 0 ? -98 : 90)); }
    c.fillStyle = col['--surface']; c.fillRect(0, 0, W, 52); c.fillStyle = ol; c.fillRect(0, 50, W, 4);
  }
  function drawRoom(now) {
    const c = ctx, col = colors, ol = col['--outline'];
    c.clearRect(0, 0, W, H); c.lineJoin = 'round';
    const scene = sim.scene();
    if (scene === 'playground') drawPlayground(c, col, ol);
    else {
      const cafe = scene === 'cafeteria', sz = cafe ? 66 : 44;
      c.fillStyle = col[cafe ? '--cafe' : '--floor']; c.fillRect(0, 0, W, H);
      c.fillStyle = col[cafe ? '--cafe2' : '--floor2'];
      for (let y = 0; y * sz < H; y++) for (let x = (y % 2); x * sz < W; x += 2) c.fillRect(x * sz, 52 + y * sz, sz, sz);
      if (cafe) {                                      // serving counter along the back wall
        c.lineWidth = 3; c.strokeStyle = ol; c.fillStyle = col['--line']; rr(c, 90, 62, 600, 34, 8); c.fill(); c.stroke();
        c.fillStyle = col['--desk']; rr(c, 90, 58, 600, 24, 8); c.fill(); c.stroke();
        for (let i = 0; i < 5; i++) { c.fillStyle = [col['--s-off'], col['--s-eng'], col['--s-agi'], col['--s-rec'], col['--s-reg']][i]; rr(c, 130 + i * 112, 62, 70, 14, 5); c.fill(); c.stroke(); }
      }
    }
    // back wall, whiteboard, door, timer
    c.fillStyle = col['--surface']; c.fillRect(0, 0, W, 52); c.fillStyle = ol; c.fillRect(0, 50, W, 4);
    c.lineWidth = 3; c.strokeStyle = ol; c.fillStyle = col['--desk']; rr(c, 170, 9, 440, 34, 7); c.fill(); c.stroke();
    c.fillStyle = col['--ink']; c.font = '700 ' + fs(15) + 'px "Bricolage Grotesque", "Atkinson Hyperlegible", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(sim.t < sim.flags.moveUntil ? sim.activity().name : sim.label, 390, 27);
    if (scene !== 'playground') { c.fillStyle = col['--s-off']; rr(c, 14, 6, 46, 48, 5); c.fill(); c.stroke(); c.fillStyle = ol; dot(c, 50, 32, 3); c.fill(); }
    const warnOn = sim.t < sim.flags.warning;
    c.fillStyle = warnOn ? col['--accent'] : col['--desk']; rr(c, 628, 9, 118, 34, 17); c.fill(); c.stroke();
    c.fillStyle = warnOn ? col['--accent-ink'] : col['--ink']; c.fillText(Math.max(1, Math.ceil((M.SCHEDULE[sim.segI][2] - sim.t) / 60)) + (TS > 1.2 ? ' min' : ' min left'), 687, 27);
    if (sim.flags.gbg) { c.fillStyle = col['--good']; rr(c, 72, 13, 86, 26, 13); c.fill(); c.stroke(); c.fillStyle = col['--surface']; c.font = '700 ' + Math.round(12 * Math.min(TS, 1.45)) + 'px "Atkinson Hyperlegible", sans-serif'; c.fillText(TS > 1.2 ? 'points' : 'team points', 115, 27); }
    // calm space: rug and beanbag
    c.save(); c.globalAlpha = 0.22; c.fillStyle = col['--s-rec']; rr(c, 762, 120, 104, 440, 16); c.fill(); c.restore();
    c.setLineDash([8, 6]); c.strokeStyle = col['--s-rec']; rr(c, 762, 120, 104, 440, 16); c.stroke(); c.setLineDash([]);
    c.strokeStyle = ol; c.fillStyle = col['--s-rec']; c.beginPath(); c.ellipse(814, 528, 30, 20, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = col['--ink']; c.font = '700 ' + Math.round(12 * Math.min(TS, 1.45)) + 'px "Atkinson Hyperlegible", sans-serif'; c.fillText(scene === 'cafeteria' ? 'quiet table' : scene === 'playground' ? 'quiet bench' : 'calm space', 814, 136);

    if (scene === 'cafeteria' && !showGrids) {
      for (let row = 0; row < 2; row++) {
        const kids = sim.students.filter(s => Math.floor(sim.seatOf(s.id) / 4) === row);
        kids.forEach(s => drawStudent(s, now));
        const ty = seatPx(kids[0].id).y;                // long table in front of the row, a tray at each place
        shadow(c, 386, ty + 62, 300, 8);
        c.lineWidth = 3; c.strokeStyle = ol; c.fillStyle = col['--line']; rr(c, 86, ty + 32, 600, 22, 8); c.fill(); c.stroke();
        c.fillStyle = col['--table']; rr(c, 86, ty + 6, 600, 36, 10); c.fill(); c.stroke();
        kids.forEach(s => {
          if (s.inCalm || sim.t < s.until.away) return;
          const x = seatPx(s.id).x, bad = s.phase === 'peak' || s.phase === 'accel';
          c.save(); c.translate(x, ty + 23); if (bad) c.rotate(0.25);
          c.lineWidth = 2.5; c.fillStyle = col['--desk']; rr(c, -26, -11, 52, 22, 5); c.fill(); c.stroke();
          c.fillStyle = col['--s-off']; dot(c, -13, 0, 6); c.fill(); c.stroke(); c.fillStyle = col['--s-eng']; rr(c, 0, -6, 12, 12, 3); c.fill(); c.stroke();
          c.fillStyle = col['--surface']; rr(c, 15, -7, 8, 14, 2); c.fill(); c.stroke();
          c.restore();
        });
      }
    } else for (const s of sim.students) drawStudent(s, now);
    drawPops(now);
    drawDrag(now);

    const P = sim.para;
    let px = 44, py = 300;
    if (P.id != null) { const r = tileRect(P.id); px = r.x - 24; py = r.y + r.size * 0.45; }
    drawAdult(c, px, py, '#5f7f95', 'P', false, now);
    if (P.id != null && P.warned) {                     // has sat with one student for a long stretch
      c.lineWidth = 2.5; c.strokeStyle = colors['--outline']; c.fillStyle = colors['--surface']; dot(c, px - 2, py - 44, 10); c.fill(); c.stroke();
      const a2 = reduceMotion ? 0 : now / 900; c.beginPath(); c.moveTo(px - 2, py - 44); c.lineTo(px - 2, py - 51); c.moveTo(px - 2, py - 44); c.lineTo(px - 2 + Math.cos(a2) * 5, py - 44 + Math.sin(a2) * 5); c.stroke();
    }

    const T = sim.teacher, gx = SX + T.x * DX, gy = SY + T.y * DY;
    if (tvis.x == null || reduceMotion) { tvis.x = gx; tvis.y = gy; }
    tvis.x += (gx - tvis.x) * 0.2; tvis.y += (gy - tvis.y) * 0.2;
    tvis.moving = Math.hypot(gx - tvis.x, gy - tvis.y) > 1.5;
    c.beginPath(); c.ellipse(tvis.x, tvis.y + 14, 1.4 * DX * 0.62, 1.4 * DX * 0.42, 0, 0, Math.PI * 2);
    c.save(); c.globalAlpha = 0.08; c.fillStyle = col['--accent']; c.fill(); c.globalAlpha = 0.35; c.strokeStyle = col['--accent']; c.lineWidth = 2; c.setLineDash([3, 7]); c.stroke(); c.restore();
    drawAdult(c, tvis.x, tvis.y, col['--accent'], 'T', tvis.moving, now);
    if (sim.t < T.busyUntil) {                        // speech bubble while occupied
      const bx = tvis.x + 16, by = tvis.y - 52;
      c.lineWidth = 3; c.strokeStyle = ol; c.fillStyle = col['--surface']; rr(c, bx, by, 30, 20, 9); c.fill(); c.stroke();
      c.fillStyle = col['--ink']; for (let i = 0; i < 3; i++) { dot(c, bx + 8 + i * 7, by + 10 + (reduceMotion ? 0 : Math.sin(now / 160 + i) * 2), 2); c.fill(); }
    }
  }

  function deskBlock(c, x, y, size, top, ring, dashed) {
    const ol = colors['--outline'], d = size * 0.13;
    shadow(c, x + size / 2, y + size + d + 4, size * 0.56, 7);
    c.lineWidth = 3; c.strokeStyle = ol; c.fillStyle = colors['--line']; rr(c, x - 3, y + size - 8, size + 6, d + 10, 7); c.fill(); c.stroke();
    c.fillStyle = top; rr(c, x - 3, y - 3, size + 6, size + 6, 10); c.fill();
    if (dashed) c.setLineDash([6, 6]); c.stroke(); c.setLineDash([]);
    if (ring) { c.strokeStyle = ring; c.lineWidth = 4; rr(c, x + 1, y + 1, size - 2, size - 2, 7); }
  }

  function drawStudentGrid(s, now) {
    const c = ctx, col = colors, id = s.id, seat = seatPx(id);
    const away = sim.t < s.until.away;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const ph = PHASES[s.phase] || PHASES.calm;
    if (away || s.inCalm) deskBlock(c, seat.x - TILE / 2, seat.y - TILE / 2, TILE, col['--desk'], null, true);
    if (!away) {
      const r = tileRect(id), cs = r.size / N, sc = r.size / TILE, mid = r.x + r.size / 2;
      drawKid(c, mid, r.y - 16 * sc, sc, s, now);
      deskBlock(c, r.x, r.y, r.size, col['--s-reg'], null, false);
      c.save(); rr(c, r.x, r.y, r.size, r.size, 7); c.clip();
      const cells = s.cells;
      for (let st = 0; st < 6; st++) {
        c.fillStyle = col[STATE_VARS[st]]; c.beginPath();
        for (let k = 0; k < cells.length; k++) if (cells[k] === st) c.rect(r.x + (k % N) * cs, r.y + Math.floor(k / N) * cs, cs - 0.6, cs - 0.6);
        c.fill();
      }
      c.restore();
      const hot = s.phase === 'peak' || s.phase === 'accel';
      c.lineWidth = hot ? 5 : 3.5; c.strokeStyle = col[ph[1]]; rr(c, r.x, r.y, r.size, r.size, 7); c.stroke();
      if (id === selected) {
        c.lineWidth = 3; c.strokeStyle = col['--accent']; c.setLineDash([9, 6]); c.lineDashOffset = reduceMotion ? 0 : -now / 60;
        rr(c, r.x - 10, r.y - 10, r.size + 20, r.size + r.size * 0.13 + 17, 15); c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
      }
      const badges = [];
      if (s.requesting) badges.push(['asking!', '--accent', true]);
      if (s.commOut) badges.push(['can\'t ask', '--warn', true]);
      if (s.needsDebrief && s.phase === 'recovery') badges.push(['debrief?', '--accent']);
      if (s.firstThen) badges.push(['first-then', '--good']);
      if (sim.t < s.until.ignore) badges.push(['ignoring', '--muted']);
      if (sim.t < s.until.brk) badges.push(['break', '--s-rec']);
      if (sim.t < s.until.hp) badges.push(['sensory aid', '--s-rec']);
      { const md = s.mods.find(x => x.until > sim.t); if (md) badges.push([md.name.length > 16 ? md.name.slice(0, 15) + '…' : md.name, '--accent']); }
      const bs = Math.min(TS, 1.5); c.font = '700 ' + Math.round(11 * bs) + 'px "Atkinson Hyperlegible", sans-serif'; c.textAlign = 'left';
      badges.slice(0, 2).forEach((b, i) => {
        const w = c.measureText(b[0]).width + 14, bx = mid + 36 * sc, by = r.y - 44 * sc + i * 20 * bs + (b[2] && !reduceMotion ? Math.sin(now / 150) * 2 : 0);
        c.lineWidth = 2.5; c.strokeStyle = col['--outline']; c.fillStyle = col[b[1]]; rr(c, bx, by, w, 17 * bs, 8.5 * bs); c.fill(); c.stroke();
        c.fillStyle = col['--surface']; c.fillText(b[0], bx + 7, by + 9 * bs);
      });
      c.textAlign = 'center';
    } else if (id === selected) {
      c.lineWidth = 3; c.strokeStyle = col['--accent']; c.setLineDash([9, 6]); rr(c, seat.x - TILE / 2 - 10, seat.y - TILE / 2 - 10, TILE + 20, TILE + 30, 15); c.stroke(); c.setLineDash([]);
    }
    c.fillStyle = col['--ink']; c.font = '700 ' + fs(15) + 'px "Bricolage Grotesque", "Atkinson Hyperlegible", sans-serif';
    c.fillText(s.name, seat.x, seat.y + TILE / 2 + 31);
    c.fillStyle = col['--muted']; c.font = fs(12) + 'px "Atkinson Hyperlegible", sans-serif';
    c.fillText(away ? 'at the office' : s.inCalm ? 'in calm space' : (s.phase === 'calm' && !sim.activity().inst ? (sim.actKey === 'lunch' ? 'At lunch' : sim.actKey === 'recess' ? 'At recess' : 'Calm') : ph[0] + (s.phase === 'calm' && s.fr[S.OFF] > 0.4 ? (TS > 1.2 ? '' : ', off-task') : '')), seat.x, seat.y + TILE / 2 + 31 + fs(16));
  }

  // ---------- character mode: behaviour instead of grids ----------
  // The automaton still runs; its cell mix and phase pick the pose each student acts out.
  const OFF_STYLE = ['gaze', 'headdown', 'chat', 'doodle', 'watch', 'lineup', 'hood', 'tip'];
  const pops = [];
  function poseOf(s) {
    if (s.inCalm) return 'calmspace';
    if (sim.t < s.until.brk) return 'break';
    if (sim.t < s.until.item) return 'item';
    const ph = s.phase;
    if (ph === 'peak') return 'peak';
    if (ph === 'accel') return 'accel';
    if (sim.t < s.selfCalmUntil) return 'breathe';
    if (ph === 'agitation') return 'agi';
    if (ph === 'deesc') return 'deesc';
    if (ph === 'recovery') return 'recov';
    if (s.requesting) return 'ask';
    if (s.laughAt >= 0) return 'laugh';
    if (s.botherAt >= 0) return 'bother';
    if (s.unheard) return 'unheard';
    if (sim.t < s.helpingUntil) return 'helping';
    if (s.has.avoid && s.gap > 0.45 && s.fr[S.OFF] > 0.4) return 'giveup';
    if (s.waiting) return 'waiting';
    if (ph === 'trigger') return 'trigger';
    // Settled students at lunch and recess are eating or playing, whatever their cells say.
    const sc = sim.scene();
    if (sc === 'cafeteria') return s.fr[S.OFF] > 0.55 && OFF_STYLE[s.id] === 'chat' ? 'off' : 'eat';
    if (sc === 'playground' && s.zone) return PLAY_POSE[s.zone];
    if (s.fr[S.OFF] > 0.4) return 'off';
    return s.fr[S.ENG] > 0.42 ? 'work' : 'attend';
  }
  // Which way a classmate is from this student: 1 right, -1 left.
  function dirTo(s, id) { const a = seatPx(s.id), b = seatPx(id); return b.x === a.x ? (b.y < a.y ? -1 : 1) : b.x > a.x ? 1 : -1; }
  const PLAY_POSE = { climb: 'climb', swings: 'swing', ball: 'ballplay', sand: 'dig', quiet: 'read' };
  const swingOff = (s, t) => Math.sin(t / 520 + s.id * 1.7) * 14;
  function limb(c, x1, y1, x2, y2, color) {
    c.lineCap = 'round';
    c.strokeStyle = colors['--outline']; c.lineWidth = 12; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
    c.strokeStyle = color; c.lineWidth = 7; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
  }
  function bubble(c, x, y, w, h, tailX) {
    c.lineWidth = 3; c.strokeStyle = colors['--outline']; c.fillStyle = '#fff';
    c.beginPath(); c.moveTo(tailX - 5, y + h - 2); c.lineTo(tailX, y + h + 9); c.lineTo(tailX + 7, y + h - 2); c.closePath(); c.fill(); c.stroke();
    rr(c, x, y, w, h, 10); c.fill(); c.stroke();
    c.fillStyle = '#fff'; c.fillRect(tailX - 3, y + h - 5, 9, 4);
  }
  function burst(c, x, y, r, fill) {
    c.beginPath();
    for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, q = i % 2 ? r * 0.68 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q * 0.8); }
    c.closePath(); c.lineWidth = 3; c.strokeStyle = colors['--outline']; c.fillStyle = fill; c.fill(); c.stroke();
  }
  function star(c, x, y, r, color) {
    c.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, q = i % 2 ? r * 0.35 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
    c.closePath(); c.fillStyle = color; c.fill();
  }

  function drawToon(s, cx, cy, now, seated) {
    const c = ctx, L = LOOKS[s.id], ol = colors['--outline'], pose = poseOf(s), sn = Math.sin;
    const t = reduceMotion ? 0 : now, K = 1.25, quiet = s.id === 3 || s.id === 6;
    let style = OFF_STYLE[pose === 'off' && s.copyOf != null ? s.copyOf : s.id];
    const tdir = (tvis.x || 0) > cx ? 1 : -1;
    let ox = 0, oy = 0, rot = 0, headDy = 0, eyes = 'dot', mouth = 'smile', lx = 0, ly = 0, brows = false, flush = 0, hood = false;
    let hl = [-11, 25], hr = [11, 25], shake = 0, tears = false, paper = seated ? 'plain' : null, held = null;
    switch (pose) {
      case 'work': headDy = 3; ly = 3; hr = [9 + sn(t / 110) * 5, 24 + sn(t / 70) * 1.5]; paper = 'lines'; held = 'pencil'; break;
      case 'attend': oy = sn(t / 450 + s.id) * 1.5; ly = -2; if ((t / 1000 + s.id * 0.7) % 3.2 < 0.15) eyes = 'closed'; break;
      case 'trigger': lx = sn(t / 130) * 4; mouth = 'flat'; break;
      case 'ask': ly = -2; hr = [25 + sn(t / 140) * 3, -42]; held = 'card'; break;
      case 'off':
        mouth = 'flat';
        if (style === 'gaze') { ly = -4; lx = 2; mouth = 'o'; }
        else if (style === 'headdown') { headDy = 25; eyes = 'closed'; mouth = 'none'; hl = [-24, 26]; hr = [24, 26]; }
        else if (style === 'chat') { lx = 5; mouth = 'talk'; rot = 0.09; }
        else if (style === 'doodle') { headDy = 3; ly = 3; lx = 3; hr = [6 + sn(t / 300) * 6, 24 + Math.cos(t / 300) * 3]; paper = 'doodle'; held = 'pencil'; }
        else if (style === 'watch') { lx = sn(t / 700) * 5; ox = sn(t / 700) * 2; }
        else if (style === 'lineup') { headDy = 3; ly = 3; hr = [-14 + (Math.floor(t / 450) % 4) * 9, 23]; paper = 'blocks'; }
        else if (style === 'hood') { hood = true; headDy = 5; ly = 4; }
        else { rot = sn(t / 380) * 0.16; mouth = 'smile'; hl = [-10, sn(t / 90) > 0 ? 22 : 25]; hr = [10, sn(t / 90) > 0 ? 25 : 22]; }
        break;
      case 'agi':
        brows = true; mouth = 'frown'; ox = sn(t / 45 + s.id) * 1.3;
        if (s.id === 0) { hl = [-20, -19]; hr = [20, -19]; eyes = 'closed'; }
        else if (s.id === 7) { hl = [-11, sn(t / 60) > 0 ? 17 : 25]; hr = [11, sn(t / 60) > 0 ? 25 : 17]; }
        else if (quiet) { hl = [7, 14]; hr = [-7, 17]; brows = false; ly = 3; }
        else { hl = [-13, 24 + sn(t / 50) * 1.5]; hr = [13, 24 - sn(t / 50) * 1.5]; }
        break;
      case 'accel':
        flush = 0.2;
        if (quiet) { hl = [-8, -17]; hr = [8, -17]; eyes = 'closed'; mouth = 'frown'; ox = sn(t / 200) * 2; tears = true; paper = 'pushed'; }
        else { oy = -12; brows = true; mouth = 'open'; ox = sn(t / 45) * 2.2; hl = [-32, -6 + sn(t / 80) * 6]; hr = [32, -6 - sn(t / 80) * 6]; paper = 'pushed'; }
        break;
      case 'peak':
        flush = 0.38; shake = sn(t / 40) * 2.5; paper = 'flying';
        if (quiet) { hl = [-8, -17]; hr = [8, -17]; eyes = 'closed'; mouth = 'open'; ox = sn(t / 120) * 3; tears = true; }
        else { oy = -16 - Math.abs(sn(t / 95)) * 9; brows = true; mouth = 'open'; eyes = 'wide'; ox = sn(t / 35) * 3; hl = [-26 + sn(t / 60) * 5, -48]; hr = [26 + sn(t / 60) * 5, -48]; }
        break;
      case 'deesc': headDy = 25; eyes = 'closed'; mouth = 'none'; hl = [-24, 26]; hr = [24, 26]; paper = null; break;
      case 'recov': oy = 3; headDy = 3; eyes = 'half'; mouth = 'flat'; ly = 3; break;
      case 'break': eyes = 'happy'; hr = [11, -3]; rot = -0.05; held = 'cup'; paper = null; break;
      case 'item': eyes = 'happy'; hl = [-8, 18]; hr = [8, 18]; ly = 3; held = 'toy'; paper = null; break;
      case 'calmspace': eyes = 'closed'; hl = [-15, 30]; hr = [15, 30]; oy = sn(t / 900) * 1.5; break;
      // learned behaviors
      case 'breathe': eyes = 'closed'; mouth = 'o'; hl = [-6, 14]; hr = [6, 17]; oy = sn(t / 600) * 2; break;
      case 'helping': lx = 5 * s.helpingDir; rot = 0.1 * s.helpingDir; mouth = 'talk'; if (s.helpingDir > 0) hr = [34, 10]; else hl = [-34, 10]; break;
      case 'waiting': lx = 4 * tdir; ly = -2; mouth = 'flat'; hr = [19, -8 + sn(t / 300) * 2]; break;
      // seen behaviors that stay until the teacher responds or they die down
      case 'laugh': { const d = dirTo(s, s.laughAt), b = Math.abs(sn(t / 110)); lx = 5 * d; rot = 0.1 * d + sn(t / 110) * 0.05; oy = -b * 4; eyes = 'happy'; mouth = 'open';
        if (d > 0) { hr = [36, 2 + b * 3]; hl = [-6, 16]; } else { hl = [-36, 2 + b * 3]; hr = [6, 16]; } break; }
      case 'bother': { const d = dirTo(s, s.botherAt), k = sn(t / 160); lx = 5 * d; rot = 0.16 * d; ox = 5 * d; brows = true; mouth = 'smile';
        if (d > 0) hr = [42 + k * 5, 14 + k * 3]; else hl = [-42 - k * 5, 14 + k * 3]; break; }
      case 'unheard': headDy = 7; ly = 4; eyes = 'half'; mouth = 'frown'; hr = [15, 19]; held = 'card'; rot = 0.05; break;
      // lunch and recess
      case 'eat': { const u = (t / 1500 + s.id * 0.37) % 1, up = u < 0.35 ? Math.sin(u / 0.35 * Math.PI) : 0;
        hr = [10 - 6 * up, 24 - 22 * up]; held = up > 0.15 ? 'bite' : null; mouth = up > 0.7 ? 'open' : u > 0.35 && u < 0.8 ? 'chew' : 'smile'; ly = 2 - 2 * up; eyes = u > 0.4 && u < 0.5 ? 'closed' : 'dot'; break; }
      case 'swing': { const o = swingOff(s, t); ox = o; oy = -Math.abs(o) * 0.35; rot = -o * 0.016; hl = [-23, -9]; hr = [23, -9]; eyes = 'happy'; mouth = Math.abs(o) > 9 ? 'open' : 'smile'; break; }
      case 'climb': { const k = sn(t / 330 + s.id); oy = -24 + k * 3; hl = [-15, -33 + (k > 0 ? 5 : 0)]; hr = [15, -33 + (k > 0 ? 0 : 5)]; ox = k * 3; eyes = 'happy'; ly = -3; break; }
      case 'ballplay': { const b = Math.abs(sn(t / 260 + s.id)); oy = -b * 5; hr = [20, 6 - b * 16]; hl = [-14, 20]; held = 'ball'; eyes = 'happy'; lx = 3; break; }
      case 'dig': { const k = sn(t / 280 + s.id); headDy = 4; ly = 4; hl = [-10, 26 + k * 3]; hr = [12, 26 - k * 5]; held = 'spade'; break; }
      case 'read': headDy = 3; ly = 4; hl = [-9, 20]; hr = [9, 20]; held = 'book'; if ((t / 1000 + s.id) % 4 < 0.15) eyes = 'closed'; break;
      case 'giveup': headDy = 21; rot = 0.12; eyes = 'half'; mouth = 'frown'; hl = [-24, 26]; hr = [21, 24]; paper = 'pushed'; break;
    }
    if (s.has.defy && (pose === 'off' || pose === 'trigger' || (pose === 'agi' && s.id !== 0 && !quiet))) {   // arms crossed, turned away from the teacher
      style = 'defy'; hl = [8, 15]; hr = [-8, 18]; brows = true; lx = -5 * tdir; ly = 0; mouth = 'frown'; headDy = 0; rot = 0; hood = false;
      if (eyes === 'closed') eyes = 'dot';
      if (paper === 'doodle' || paper === 'blocks') paper = 'plain';
      held = null;
    }
    const inT = fn => { c.save(); c.translate(cx + ox, cy + oy); c.scale(K, K); c.rotate(rot); c.lineJoin = 'round'; c.lineCap = 'round'; fn(); c.restore(); };
    const head = () => {
      c.save(); c.translate(0, -16 + headDy); c.lineWidth = 3; c.strokeStyle = ol;
      if (hood) { c.fillStyle = L.shirt; dot(c, 0, -4, 23); c.fill(); c.stroke(); c.fillStyle = L.skin; dot(c, 0, -2, 16); c.fill(); c.stroke(); }
      else { c.fillStyle = L.skin; dot(c, 0, -4, 19); c.fill(); c.stroke(); }
      if (flush) { c.fillStyle = 'rgba(225,45,70,' + flush + ')'; dot(c, 0, -4, hood ? 15 : 18); c.fill(); }
      if (!hood) drawHair(c, L, 19);
      c.fillStyle = '#1b1410'; c.strokeStyle = '#1b1410'; c.lineWidth = 2.4;
      const ey = -1 + ly;
      [-7, 7].forEach(e => {
        const x = e + lx;
        if (eyes === 'closed') { c.beginPath(); c.moveTo(x - 3, ey); c.lineTo(x + 3, ey); c.stroke(); }
        else if (eyes === 'happy') { c.beginPath(); c.arc(x, ey + 2, 3.5, Math.PI, Math.PI * 2); c.stroke(); }
        else if (eyes === 'wide') { c.fillStyle = '#fff'; dot(c, x, ey, 5); c.fill(); c.stroke(); c.fillStyle = '#1b1410'; dot(c, x, ey, 2); c.fill(); }
        else { dot(c, x, ey + (eyes === 'half' ? 1 : 0), 2.6); c.fill(); if (eyes === 'half') { c.beginPath(); c.moveTo(x - 4, ey - 2); c.lineTo(x + 4, ey - 2); c.stroke(); } }
      });
      if (brows) { c.beginPath(); c.moveTo(-12, -9 + ly); c.lineTo(-4, -6 + ly); c.moveTo(12, -9 + ly); c.lineTo(4, -6 + ly); c.stroke(); }
      c.beginPath();
      if (mouth === 'smile') { c.arc(lx * 0.4, 4 + ly * 0.5, 6, Math.PI * 0.15, Math.PI * 0.85); c.stroke(); }
      else if (mouth === 'flat') { c.moveTo(-4 + lx * 0.4, 8 + ly * 0.5); c.lineTo(4 + lx * 0.4, 8 + ly * 0.5); c.stroke(); }
      else if (mouth === 'frown') { c.arc(0, 12 + ly * 0.5, 5, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); }
      else if (mouth === 'open') { c.ellipse(0, 8, 5, 5.5, 0, 0, Math.PI * 2); c.fill(); }
      else if (mouth === 'o') { c.arc(0, 8, 2.5, 0, Math.PI * 2); c.stroke(); }
      else if (mouth === 'chew') { c.ellipse(0, 8, 4 + sn(t / 90) * 1.2, 2.2 - sn(t / 90) * 1, 0, 0, Math.PI * 2); c.stroke(); }
      else if (mouth === 'talk') { c.ellipse(lx * 0.4, 8, 4, 1.5 + Math.abs(sn(t / 110)) * 3.5, 0, 0, Math.PI * 2); c.fill(); }
      if (tears) { c.fillStyle = '#4aa8ff'; [-13, 13].forEach((x, i) => { for (let j = 0; j < 2; j++) { dot(c, x, 3 + ((t / 7 + j * 13 + i * 5) % 26), 2.6); c.fill(); } }); }
      c.restore();
    };
    const headFirst = headDy < 12;

    if (seated) { c.lineWidth = 3; c.strokeStyle = ol; c.fillStyle = colors['--line']; rr(c, cx - 30, cy - 10, 60, 50, 12); c.fill(); c.stroke(); }
    else shadow(c, cx, cy + 46, pose === 'climb' ? 20 : 30, pose === 'climb' ? 5 : 8);
    if (pose === 'swing') {                              // chains and seat move with the rider
      c.lineWidth = 2.5; c.strokeStyle = ol; c.beginPath(); c.moveTo(cx - 22, cy - 72); c.lineTo(cx + ox - 29, cy + oy + 44); c.moveTo(cx + 22, cy - 72); c.lineTo(cx + ox + 29, cy + oy + 44); c.stroke();
      c.fillStyle = colors['--wood']; rr(c, cx + ox - 33, cy + oy + 41, 66, 10, 3); c.fill(); c.stroke();
    }
    inT(() => { c.lineWidth = 3; c.strokeStyle = ol; c.fillStyle = L.shirt; rr(c, -20, 0, 40, 36, 12); c.fill(); c.stroke(); if (headFirst) head(); });

    if (seated) {
      const dx = cx - 54 + shake, dy = cy + 20, dw = 108, dh = 36;
      shadow(c, cx, dy + dh + 16, 58, 7);
      c.lineWidth = 3; c.strokeStyle = ol; c.fillStyle = colors['--line']; rr(c, dx, dy + dh - 8, dw, 20, 7); c.fill(); c.stroke();
      c.fillStyle = colors['--desk']; rr(c, dx, dy, dw, dh, 9); c.fill(); c.stroke();
      const px = cx + shake - 17, py = dy + 6;
      c.lineWidth = 2;
      if (paper === 'blocks') ['#e85d75', '#3d8bfd', '#f4a62a', '#2fb38a'].forEach((col, i) => { c.fillStyle = col; rr(c, cx - 30 + i * 12, dy + 18, 9, 9, 2); c.fill(); c.stroke(); });
      else if (paper === 'flying') {
        for (let i = 0; i < 4; i++) {
          const p = ((t / 900 + i / 4) % 1), a = i * 1.9 + 0.6, r = 20 + p * 70;
          c.save(); c.globalAlpha = 1 - p * 0.8; c.translate(cx + Math.cos(a) * r, dy + 10 - Math.abs(Math.sin(a)) * r - p * 10); c.rotate(p * 5 + i);
          c.fillStyle = '#fff'; c.fillRect(-9, -6, 18, 12); c.strokeRect(-9, -6, 18, 12); c.restore();
        }
      } else if (paper) {
        c.save(); c.translate(px + 17, py + 12); if (paper === 'pushed') { c.translate(22, -4); c.rotate(0.45); }
        c.fillStyle = '#fff'; c.fillRect(-17, -11, 34, 22); c.strokeRect(-17, -11, 34, 22);
        c.strokeStyle = '#8fa0b3'; c.lineWidth = 1.6;
        if (paper === 'lines') { const n = 1 + Math.floor(t / 650) % 4; for (let i = 0; i < n; i++) { c.beginPath(); c.moveTo(-13, -6 + i * 5); c.lineTo(i === n - 1 ? -13 + ((t % 650) / 650) * 26 : 13, -6 + i * 5); c.stroke(); } }
        else if (paper === 'doodle') { c.strokeStyle = '#9b6bd6'; c.beginPath(); for (let i = 0; i < 40; i++) { const a = i * 0.5, r = i * 0.24; c.lineTo(Math.cos(a) * r - 3, Math.sin(a) * r); } c.stroke(); star(c, 9, -4, 4, '#f4a62a'); }
        else { for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(-13, -6 + i * 5); c.lineTo(13, -6 + i * 5); c.stroke(); } }
        c.restore();
      }
    }

    inT(() => {
      if (!headFirst) head();
      limb(c, -17, 9, hl[0], hl[1], L.shirt); limb(c, 17, 9, hr[0], hr[1], L.shirt);
      c.lineWidth = 2.5; c.strokeStyle = ol;
      if (held === 'pencil') { c.lineWidth = 5; c.strokeStyle = ol; c.beginPath(); c.moveTo(hr[0], hr[1] + 3); c.lineTo(hr[0] + 6, hr[1] - 13); c.stroke(); c.lineWidth = 2.6; c.strokeStyle = '#f4c430'; c.stroke(); c.lineWidth = 2.5; c.strokeStyle = ol; }
      if (held === 'card') { c.fillStyle = '#fff'; rr(c, hr[0] - 9, hr[1] - 22, 18, 15, 3); c.fill(); c.stroke(); star(c, hr[0], hr[1] - 14.5, 5, colors['--accent']); }
      if (held === 'bite') { c.fillStyle = colors['--s-off']; dot(c, hr[0] - 3, hr[1] - 7, 4.5); c.fill(); c.stroke(); }
      if (held === 'ball') { c.fillStyle = colors['--s-agi']; dot(c, hr[0] + 2, hr[1] - 12, 8); c.fill(); c.stroke(); }
      if (held === 'spade') { c.lineWidth = 4; c.beginPath(); c.moveTo(hr[0], hr[1]); c.lineTo(hr[0] + 9, hr[1] + 11); c.stroke(); c.lineWidth = 2.5; c.fillStyle = colors['--s-act']; rr(c, hr[0] + 5, hr[1] + 9, 10, 9, 3); c.fill(); c.stroke(); }
      if (held === 'book') { c.fillStyle = colors['--s-eng']; rr(c, -15, 10, 30, 18, 3); c.fill(); c.stroke(); c.beginPath(); c.moveTo(0, 10); c.lineTo(0, 28); c.stroke(); }
      if (held === 'cup') { c.fillStyle = '#4aa8ff'; rr(c, hr[0] - 6, hr[1] - 12, 12, 14, 3); c.fill(); c.stroke(); }
      if (held === 'toy') { c.fillStyle = '#f4a62a'; dot(c, -5, 9, 3.5); c.fill(); c.stroke(); dot(c, 5, 9, 3.5); c.fill(); c.stroke(); dot(c, 0, 15, 7.5); c.fill(); c.stroke(); c.fillStyle = '#1b1410'; dot(c, -2.5, 14, 1.2); c.fill(); dot(c, 2.5, 14, 1.2); c.fill(); }
      c.fillStyle = L.skin; dot(c, hl[0], hl[1], 6); c.fill(); c.stroke(); dot(c, hr[0], hr[1], 6); c.fill(); c.stroke();
    });

    // emotes above the head
    const hx = cx + ox, hy = cy + oy + (-16 + headDy - 4) * K - 30;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    if (pose === 'breathe') {
      c.strokeStyle = colors['--s-eng']; c.lineWidth = 3; c.globalAlpha = 0.5; dot(c, cx, cy - 6, 38 + sn(t / 600) * 7); c.stroke(); c.globalAlpha = 1;
    } else if (pose === 'helping') {
      const bxx = hx + (s.helpingDir > 0 ? 16 : -52); bubble(c, bxx, hy - 12, 36, 24, bxx + (s.helpingDir > 0 ? 8 : 24)); star(c, bxx + 18, hy, 7, colors['--good']);
    } else if (pose === 'waiting') {
      bubble(c, hx + 12, hy - 14, 30, 26, hx + 20); c.fillStyle = colors['--muted']; c.font = '700 17px "Bricolage Grotesque", sans-serif'; c.fillText('?', hx + 27, hy);
    } else if (pose === 'off' && style === 'headdown') {
      c.fillStyle = colors['--ink'];
      for (let i = 0; i < 3; i++) { const p = (t / 1800 + i / 3) % 1; c.globalAlpha = 1 - p; c.font = '700 ' + (11 + p * 9) + 'px "Bricolage Grotesque", sans-serif'; c.fillText('z', hx + 20 + p * 16, hy + 14 - p * 30); }
      c.globalAlpha = 1;
    } else if (pose === 'off' && style === 'gaze') {
      bubble(c, hx + 8, hy - 22, 40, 24, hx + 16); c.fillStyle = colors['--muted'];
      for (let i = 0; i < 3; i++) { dot(c, hx + 18 + i * 10, hy - 10 + sn(t / 250 + i) * 2, 2.6); c.fill(); }
    } else if (pose === 'off' && style === 'chat') {
      bubble(c, hx + 14, hy - 12, 44, 24, hx + 22); c.strokeStyle = colors['--muted']; c.lineWidth = 2.2;
      for (let j = 0; j < 2; j++) { c.beginPath(); for (let i = 0; i <= 6; i++) c.lineTo(hx + 21 + i * 5, hy - 4 + j * 8 + sn(i * 1.8 + t / 120 + j) * 2); c.stroke(); }
    } else if (pose === 'trigger' || (pose === 'agi' && quiet)) {
      c.fillStyle = '#4aa8ff'; c.strokeStyle = ol; c.lineWidth = 2;
      const d = (t / 22) % 16; c.beginPath(); c.moveTo(hx + 27, hy + 20 + d); c.arc(hx + 27, hy + 28 + d, 4.5, -0.6, Math.PI + 0.6); c.closePath(); c.fill(); c.stroke();
    } else if (pose === 'agi') {
      c.strokeStyle = colors['--s-agi']; c.lineWidth = 3.5; c.lineCap = 'round'; c.beginPath();
      const k = Math.floor(t / 110);
      for (let i = 0; i < 9; i++) c.lineTo(hx - 16 + i * 4 + sn(i * 7.3 + k) * 5, hy + 4 + sn(i * 3.1 + k * 1.7) * 8);
      c.stroke();
    } else if ((pose === 'accel' || pose === 'peak') && !quiet) {
      const big = pose === 'peak', r = big ? 23 + sn(t / 60) * 2 : 18;
      burst(c, hx + 34, hy + 4, r, big ? colors['--s-act'] : colors['--s-agi']);
      c.fillStyle = '#fff'; c.font = '700 ' + (big ? 20 : 15) + 'px "Bricolage Grotesque", sans-serif'; c.fillText(big ? '!!' : '#!', hx + 34, hy + 5);
    } else if (pose === 'deesc') {
      c.fillStyle = colors['--s-rec'];
      for (let i = 0; i < 3; i++) { const p = (t / 1500 + i / 3) % 1; c.globalAlpha = 0.7 * (1 - p); dot(c, hx + 22 + p * 12, hy + 16 - p * 24, 3 + p * 5); c.fill(); }
      c.globalAlpha = 1;
    } else if (pose === 'recov') {
      c.strokeStyle = colors['--s-rec']; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath();
      for (let i = 0; i < 26; i++) { const a = i * 0.45 + t / 500, r = i * 0.45; c.lineTo(hx + 24 + Math.cos(a) * r, hy + 8 + Math.sin(a) * r); }
      c.stroke();
    } else if (pose === 'break' || pose === 'item') {
      for (let i = 0; i < 2; i++) { const p = (t / 1400 + i / 2) % 1; c.globalAlpha = Math.sin(p * Math.PI); star(c, hx + (i ? 26 : -26), hy + 16 - p * 14, 6, '#f4c430'); }
      c.globalAlpha = 1;
    } else if (pose === 'calmspace') {
      c.strokeStyle = colors['--s-rec']; c.lineWidth = 3; c.globalAlpha = 0.45; dot(c, cx, cy + 4, 44 + sn(t / 900) * 7); c.stroke(); c.globalAlpha = 1;
    } else if (pose === 'laugh') {
      const d = dirTo(s, s.laughAt); c.fillStyle = colors['--s-agi'];
      for (let i = 0; i < 3; i++) { const p = (t / 1100 + i / 3) % 1; c.globalAlpha = Math.sin(p * Math.PI); c.font = '700 ' + Math.round((13 + p * 5) * Math.min(TS, 1.4)) + 'px "Bricolage Grotesque", sans-serif';
        c.lineWidth = 4; c.strokeStyle = colors['--surface']; c.strokeText('ha', hx + d * (22 + i * 13), hy + 16 - p * 22 - i * 5); c.fillText('ha', hx + d * (22 + i * 13), hy + 16 - p * 22 - i * 5); }
      c.globalAlpha = 1;
    } else if (pose === 'unheard') {
      c.save(); c.globalAlpha = 0.75; c.setLineDash([5, 4]); bubble(c, hx + 12, hy - 12, 38, 24, hx + 20); c.setLineDash([]); c.fillStyle = colors['--muted'];
      for (let i = 0; i < 3; i++) { dot(c, hx + 22 + i * 9, hy, 2.4); c.fill(); }
      c.strokeStyle = colors['--warn']; c.lineWidth = 3; c.beginPath(); c.moveTo(hx + 15, hy + 9); c.lineTo(hx + 47, hy - 9); c.stroke(); c.restore();
    } else if (pose === 'work' && (t / 1000 + s.id * 0.9) % 5 < 0.6) {
      star(c, hx + 24, hy + 18, 6, '#f4c430');
    }
    // Marks beside the head: being bothered by a classmate, something has just set the
    // student off, or a rough (or good) start to the day that has not been dealt with.
    const settled = s.phase === 'calm' || s.phase === 'trigger' || s.phase === 'agitation';
    const mx = cx + ox - 44, my = cy + oy - 34;
    if (s.annoyedBy >= 0 && settled) {
      const d = dirTo(s, s.annoyedBy), ax = cx + ox + d * 44, k = sn(t / 70) * 1.5;
      c.strokeStyle = colors['--s-act']; c.lineWidth = 3.5; c.lineCap = 'round';
      const ay = my + 30; c.beginPath(); c.moveTo(ax - 7 + k, ay - 7); c.lineTo(ax - 2, ay - 2); c.lineTo(ax - 7 - k, ay + 3); c.moveTo(ax + 7 - k, ay - 7); c.lineTo(ax + 2, ay - 2); c.lineTo(ax + 7 + k, ay + 3); c.stroke();
    }
    if (settled && s.pulse > 0.1 && !s.inCalm) {
      const b = Math.abs(sn(t / 170)) * 3;
      c.lineWidth = 2.5; c.strokeStyle = ol; c.fillStyle = '#f4c430'; c.beginPath(); c.moveTo(mx, my - 13 - b); c.lineTo(mx + 12, my + 8 - b); c.lineTo(mx - 12, my + 8 - b); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#1b1410'; c.font = '700 13px "Bricolage Grotesque", sans-serif'; c.fillText('!', mx, my + 1 - b);
    } else if (s.setting && !s.setting.good && !s.settingMet && s.base > 0 && settled) {
      c.lineWidth = 2.5; c.strokeStyle = ol; c.fillStyle = '#9aa7b8';
      c.beginPath(); c.arc(mx - 7, my, 7, Math.PI * 0.5, Math.PI * 1.5); c.arc(mx, my - 5, 8, Math.PI, Math.PI * 2); c.arc(mx + 8, my, 7, Math.PI * 1.5, Math.PI * 0.5); c.closePath(); c.fill(); c.stroke();
      c.strokeStyle = '#4aa8ff'; c.lineWidth = 2.2;
      for (let i = 0; i < 3; i++) { const p = (t / 700 + i / 3) % 1; c.globalAlpha = 1 - p; c.beginPath(); c.moveTo(mx - 7 + i * 7, my + 9 + p * 9); c.lineTo(mx - 9 + i * 7, my + 14 + p * 9); c.stroke(); }
      c.globalAlpha = 1;
    } else if (s.setting && s.setting.good && sim.t < 900 && settled) {
      c.lineWidth = 2.5; c.strokeStyle = '#f4a62a'; c.fillStyle = '#f4c430'; dot(c, mx, my, 7); c.fill(); c.stroke();
      for (let i = 0; i < 8; i++) { const a2 = i * Math.PI / 4 + t / 2500; c.beginPath(); c.moveTo(mx + Math.cos(a2) * 10, my + Math.sin(a2) * 10); c.lineTo(mx + Math.cos(a2) * 14, my + Math.sin(a2) * 14); c.stroke(); }
    }
  }

  function drawStudent(s, now) {
    if (showGrids) return drawStudentGrid(s, now);
    const c = ctx, col = colors, id = s.id, seat = seatPx(id), away = sim.t < s.until.away;
    const ph = PHASES[s.phase] || PHASES.calm;
    const inRoom = sim.scene() === 'room', lo = inRoom ? 0 : sim.scene() === 'cafeteria' ? -8 : -28;
    if ((away || s.inCalm) && inRoom) {                 // empty chair and desk
      c.lineWidth = 3; c.strokeStyle = col['--outline']; c.fillStyle = col['--line']; rr(c, seat.x - 30, seat.y - 24, 60, 50, 12); c.fill(); c.stroke();
      c.fillStyle = col['--line']; rr(c, seat.x - 54, seat.y + 34, 108, 20, 7); c.fill(); c.stroke();
      c.fillStyle = col['--desk']; rr(c, seat.x - 54, seat.y + 6, 108, 36, 9); c.fill(); c.stroke();
    }
    let bx = seat.x, by = seat.y - 14;
    if (!away) {
      if (s.inCalm) { const r = tileRect(id); bx = r.x + r.size / 2; by = r.y + 22; }
      drawToon(s, bx, by, now, !s.inCalm && inRoom);
      const badges = [];
      if (s.requesting) badges.push(['asking!', '--accent', true]);
      if (s.commOut) badges.push(['can\'t ask', '--warn', true]);
      if (s.needsDebrief && s.phase === 'recovery') badges.push(['debrief?', '--accent']);
      if (s.firstThen) badges.push(['first-then', '--good']);
      if (sim.t < s.until.ignore) badges.push(['ignoring', '--muted']);
      if (sim.t < s.until.brk) badges.push(['break', '--s-rec']);
      if (sim.t < s.until.hp) badges.push(['sensory aid', '--s-rec']);
      { const md = s.mods.find(x => x.until > sim.t); if (md) badges.push([md.name.length > 16 ? md.name.slice(0, 15) + '…' : md.name, '--accent']); }
      const bs = Math.min(TS, 1.5); c.font = '700 ' + Math.round(11 * bs) + 'px "Atkinson Hyperlegible", sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
      badges.slice(0, 2).forEach((b, i) => {
        const w = c.measureText(b[0]).width + 14, x = bx - 62, y = by - 70 - (bs - 1) * 20 + i * 20 * bs + (b[2] && !reduceMotion ? Math.sin(now / 150) * 2 : 0);
        c.lineWidth = 2.5; c.strokeStyle = col['--outline']; c.fillStyle = col[b[1]]; rr(c, x, y, w, 17 * bs, 8.5 * bs); c.fill(); c.stroke();
        c.fillStyle = col['--surface']; c.fillText(b[0], x + 7, y + 9 * bs);
      });
      if (s.inCalm) { c.textAlign = 'center'; c.fillStyle = col['--ink']; c.font = '700 ' + Math.round(12 * Math.min(TS, 1.45)) + 'px "Atkinson Hyperlegible", sans-serif'; c.fillText(s.name, bx, by + 60); }
    }
    if (id === selected) {
      c.lineWidth = 3; c.strokeStyle = col['--accent']; c.setLineDash([9, 6]); c.lineDashOffset = reduceMotion ? 0 : -now / 60;
      rr(c, seat.x - (inRoom ? 64 : 52), seat.y - 80, inRoom ? 128 : 104, 146 + lo * 0.6, 16); c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
    }
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = col['--ink']; c.font = '700 ' + fs(15) + 'px "Bricolage Grotesque", "Atkinson Hyperlegible", sans-serif';
    if (!inRoom && (away || s.inCalm)) c.globalAlpha = 0.5;
    c.fillText(s.name, seat.x, seat.y + TILE / 2 + 31 + lo);
    c.fillStyle = col['--muted']; c.font = fs(12) + 'px "Atkinson Hyperlegible", sans-serif';
    const seen = (s.phase === 'calm' || s.phase === 'trigger') && !s.requesting ? (s.laughAt >= 0 ? 'Laughing' : s.botherAt >= 0 ? 'Bothering ' + sim.students[s.botherAt].name : s.unheard ? 'Not answered' : '') : '';
    c.fillText(away ? 'at the office' : s.inCalm ? (inRoom ? 'in calm space' : 'at the quiet spot') : seen ? seen : (s.phase === 'calm' && !sim.activity().inst ? (TS > 1.2 && !inRoom ? '' : sim.actKey === 'lunch' ? 'At lunch' : sim.actKey === 'recess' ? 'At recess' : 'Calm') : ph[0] + (s.phase === 'calm' && s.fr[S.OFF] > 0.4 ? (TS > 1.2 ? '' : ', off-task') : '')), seat.x, seat.y + TILE / 2 + 31 + lo + fs(16)); c.globalAlpha = 1;
  }

  // Drag a student to the calm space, or back out of it.
  let drag = null, suppressClick = false;
  const inCalmZone = (x, y) => x > 750 && y > 108 && y < 572;
  function drawDrag(now) {
    if (!drag || !drag.active) return;
    const c = ctx, s = sim.students[drag.id], toCalm = !s.inCalm, over = inCalmZone(drag.x, drag.y);
    c.save();
    if (toCalm) {
      c.globalAlpha = over ? 0.4 : 0.2; c.fillStyle = colors['--s-rec']; rr(c, 762, 120, 104, 440, 16); c.fill();
      c.globalAlpha = 1; c.lineWidth = over ? 5 : 3; c.strokeStyle = colors['--s-rec']; rr(c, 762, 120, 104, 440, 16); c.stroke();
      c.fillStyle = colors['--ink']; c.font = '700 ' + Math.round(13 * Math.min(TS, 1.4)) + 'px "Atkinson Hyperlegible", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(over ? 'let go' : 'drop here', 814, 156);
      if (sim.scene() === 'playground') {
        const hz = zoneAt(drag.x, drag.y);
        for (const z in M.ZONES) { if (z === s.zone) continue; const p = zonePx(z); c.lineWidth = z === hz ? 5 : 2.5; c.strokeStyle = colors['--accent']; c.setLineDash([9, 6]); rr(c, p.x - p.w / 2, p.y - 86, p.w, 164, 16); c.stroke(); c.setLineDash([]); }
      }
    } else {
      const p = seatPx(s.id);
      c.lineWidth = 4; c.strokeStyle = colors['--accent']; c.setLineDash([9, 6]); rr(c, p.x - 64, p.y - 80, 128, 146, 16); c.stroke(); c.setLineDash([]);
    }
    c.globalAlpha = 0.85; drawToon(s, drag.x, drag.y - 12, now, false);
    c.restore();
  }

  function drawPops(now) {
    const c = ctx;
    for (let i = pops.length - 1; i >= 0; i--) {
      const p = pops[i], a = (now - p.t0) / (p.dur || 1500);
      if (a >= 1) { pops.splice(i, 1); continue; }
      c.save(); c.globalAlpha = a < 0.7 ? 1 : (1 - a) / 0.3; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '700 ' + fs(15) + 'px "Bricolage Grotesque", "Atkinson Hyperlegible", sans-serif';
      const y = p.y - (reduceMotion ? 20 : a * 34);
      const tw = c.measureText(p.text).width / 2 + 8, x = Math.max(tw, Math.min(W - tw, p.x));
      c.lineWidth = 5; c.strokeStyle = colors['--surface']; c.strokeText(p.text, x, y);
      c.fillStyle = colors[p.color]; c.fillText(p.text, x, y);
      if (p.star) for (let k = 0; k < 5; k++) star(c, p.x + Math.cos(k * 1.26) * (18 + a * 40), y - 6 + Math.sin(k * 1.26) * (12 + a * 26), 5, '#f4c430');
      c.restore();
    }
  }

  // ---------- chart ----------
  function drawChart() {
    const c = cctx, w = chartW, h = 110, col = colors, L = 34, R = 6, T = 8, B = 18;
    c.clearRect(0, 0, w, h);
    const pw = w - L - R, ph = h - T - B, X = t => L + pw * t / M.SESSION_LEN, Y = v => T + ph * (1 - v);
    c.font = '11px "Atkinson Hyperlegible", sans-serif'; c.textBaseline = 'middle';
    M.SCHEDULE.forEach((seg, i) => { if (seg[0] === 'trans' || !M.ACTIVITIES[seg[0]].inst) { c.fillStyle = col['--line']; c.globalAlpha = 0.5; c.fillRect(X(seg[1]), T, X(seg[2]) - X(seg[1]), ph); c.globalAlpha = 1; } });
    c.strokeStyle = col['--line']; c.lineWidth = 1; c.fillStyle = col['--muted']; c.textAlign = 'right';
    [0, 0.5, 1].forEach(v => { c.beginPath(); c.moveTo(L, Y(v)); c.lineTo(w - R, Y(v)); c.stroke(); c.fillText(pct(v), L - 5, Y(v)); });
    c.textAlign = 'center';
    for (let hr = 9; hr <= 15; hr += (w < 600 ? 2 : 1)) { const tt = hr * 3600 - M.DAY_START; c.fillText(M.clock(tt), Math.min(w - 16, Math.max(L + 14, X(tt))), h - 7); }
    const hist = sim.history; if (hist.length < 2) return;
    // One point per simulated minute; gaps where the class is not in instruction.
    const step = 60; c.strokeStyle = col['--s-eng']; c.lineWidth = 2;
    let lastX = null, lastY = 0, open = false;
    c.beginPath();
    for (let i = 0; i < hist.length; i += step) {
      let a = 0, n = 0; for (let j = i; j < Math.min(hist.length, i + step); j++) if (hist[j] != null) { a += hist[j]; n++; }
      if (n < step / 3) { open = false; continue; }
      lastX = X(i + step / 2); lastY = Y(a / n);
      if (open) c.lineTo(lastX, lastY); else c.moveTo(lastX, lastY);
      open = true;
    }
    c.stroke();
    if (lastX != null) { c.beginPath(); c.arc(lastX, lastY, 3.5, 0, Math.PI * 2); c.fillStyle = col['--s-eng']; c.fill(); }
  }

  // ---------- side panels ----------
  function renderCard(force) {
    const s = sim.students[selected], d = s.def, ph = PHASES[s.phase] || PHASES.calm;
    const showFn = $('showFn').checked;
    const abc = sim.abc.filter(a => a.sid === s.id).slice(-3).reverse();
    const key = [selected, s.phase, s.behavior, showFn, abc.length, s.hypothesis, Math.round(s.fr[1] * 20), Math.round(s.fr[2] * 20), Math.round((s.fr[3] + s.fr[4]) * 20), M.LEARN_KEYS.map(k => Math.round(M.level(s, k) * 25)).join('.'), Math.round(s.recept * 4), Math.round(s.vuln * 4), Math.round(s.know * 50), s.commOut, s.settingKnown, s.lead, sim.seats.join('')].join('|');
    if (!force && key === cardKey) return;
    // Do not rebuild while the trainee is using the hypothesis menu.
    if (!force && document.activeElement && document.activeElement.id === 'hyp') return;
    cardKey = key;
    const fnText = f => M.FUNCTIONS[f] + (f === 'sensory' ? (d.seek ? ' (seeks movement)' : ' (avoids noise)') : '');
    const fnLabel = fnText(s.fn) + '. Sometimes also: ' + fnText(s.fn2).toLowerCase() + '. Strongest pull right now: ' + M.FUNCTIONS[s.lead].toLowerCase() + '.';
    const names = v => sim.students.filter(o => M.REL[s.id][o.id] === v).map(o => o.name + (['L', 'R', 'U', 'D'].some(k => s.nb[k] === o) ? ' (sits next to)' : ''));
    const friends = names(1), foes = names(-1);
    $('card').innerHTML =
      '<div class="who"><h2>' + esc(s.name) + '</h2><span class="muted">age ' + d.age + ' · ' + esc(d.elig) + '</span>' +
      '<span class="pill" style="--c:var(' + ph[1] + ')">' + ph[0] + '</span><button class="btn small" type="button" data-sheet>Data sheet</button></div>' +
      '<p class="behavior">Right now: ' + esc(s.behavior) + '</p>' +
      '<div class="mix" role="img" aria-label="Share of cells in each state">' + s.fr.map((v, i) => '<i style="width:' + (v * 100).toFixed(1) + '%;background:var(' + STATE_VARS[i] + ')"></i>').join('') + '</div>' +
      '<div class="facts"><div><b>Strengths</b> ' + esc(d.strengths) + '</div><div><b>Supports on the plan</b> ' + esc(d.supports) + '</div>' +
      '<div><b>Communicates</b> ' + esc(d.comm.label) + (s.commOut ? ' <span class="no">The ' + esc(d.comm.tool) + ' is out of reach.</span>' : '') + '</div>' +
      '<div><b>With classmates</b> ' + esc((friends.length ? 'Friends with ' + friends.join(' and ') + '. ' : '') + (foes.length ? 'Friction with ' + foes.join(' and ') + '.' : '') || 'No strong ties either way.') + '</div>' +
      (s.setting ? '<div><b>This morning</b> ' + esc(s.setting.clue.charAt(0).toUpperCase() + s.setting.clue.slice(1)) + '.' + (s.settingKnown || showFn ? ' <i>' + esc(s.setting.label) + '.</i>' : '') + '</div>' : '') +
      (showFn ? '<div><b>Function of behavior</b> ' + esc(fnLabel) + '</div>' : '') + '</div>' +
      '<div class="lrow pos has know" title="How much of today\'s lesson has been learned. It grows while the student is engaged with work at the right level."><span>Today\'s lesson learned</span><i><b style="width:' + Math.round(s.know * 100) + '%"></b></i><em>' + Math.round(s.know * 100) + '%</em></div>' +
      '<div class="hyp"><label for="hyp">Your hypothesis: the behavior gets</label><select id="hyp">' +
      '<option value="">not sure yet</option>' + Object.keys(M.FUNCTIONS).map(k => '<option value="' + k + '"' + (s.hypothesis === k ? ' selected' : '') + '>' + M.FUNCTIONS[k].toLowerCase() + '</option>').join('') + '</select></div>' +
      '<h3>What ' + esc(s.name) + ' is learning</h3><div class="learn">' + [true, false].map(side => '<div>' + M.LEARN_KEYS.filter(k => M.LEARN[k].good === side).map(k => {
        const v = M.level(s, k), d = v - s.start[k], g = M.LEARN[k].good;
        return '<div class="lrow ' + (g ? 'pos' : 'neg') + (s.has[k] ? ' has' : '') + '" title="' + (s.has[k] ? 'Established' : 'Not established yet') + (s.why[k] ? '. ' + esc(s.why[k]) : '') + '"><span>' + M.LEARN[k].label +
          '</span><i><b style="width:' + Math.round(v * 100) + '%"></b></i><em>' + (d > 0.008 ? '▲' : d < -0.008 ? '▼' : '') + '</em></div>';
      }).join('') + '</div>').join('') + '</div>' + (() => {
        const lv = (v, a, b) => v > a ? 'high' : v > b ? 'medium' : 'low';
        const rc = lv(s.recept, 1.0, 0.6), vu = lv(s.vuln, 1.2, 0.85);
        const route = ['direct', 'social', 'env'].sort((a, b) => s.lr[b] * (b === 'social' ? s.tr.social * 1.8 : 1) - s.lr[a] * (a === 'social' ? s.tr.social * 1.8 : 1))[0];
        return '<div class="lstate"><span>Open to new skills right now <b class="' + (rc === 'high' ? 'yes' : rc === 'low' ? 'no' : '') + '">' + rc + '</b></span>' +
          '<span>Prone to pick up habits right now <b class="' + (vu === 'high' ? 'no' : vu === 'low' ? 'yes' : '') + '">' + vu + '</b></span></div>' +
          '<p class="note" style="margin:6px 0 0">' + esc(s.name) + ' learns most from ' + M.ROUTE_LABEL[route] + ', and what is learned ' +
          (s.lr.retain > 1.15 ? 'tends to last' : s.lr.retain < 0.9 ? 'fades quickly without practice' : 'lasts about as long as for most') +
          '. Bold means established. Arrows show change since the start of the day. ' + (sim.learnSpeed < 1 ? 'A new behavior takes weeks of consistent teaching to establish, so expect small movements each day.' : 'Fast learning is on: behaviors change within a single lesson, far quicker than in life.') + ' Hover a row for the reason.</p>';
      })() +
      '<h3>Antecedent, behavior, consequence</h3>' +
      (abc.length ? '<ul class="abc">' + abc.map(a => '<li><time>' + fmt(a.t) + '</time><b>A</b> ' + esc(a.a) + ' · <b>B</b> ' + esc(a.b) + ' · <b>C</b> ' + esc(a.c) + '</li>').join('') + '</ul>'
        : '<p class="note" style="margin:0">Each time you respond to ' + esc(s.name) + ', the note lands here. Look for the pattern in what comes before and what your response changes.</p>');
    $('hyp').addEventListener('change', e => { s.hypothesis = e.target.value || null; e.target.blur(); });
    $('target').textContent = 'with ' + s.name;
    $('paraBtn').textContent = sim.para.id === selected ? 'Paraeducator circulates' : 'Paraeducator sits with ' + s.name;
  }

  function buildMoves() {
    $('moves').innerHTML = GROUPS.map(g => '<h3>' + g[1] + '</h3><div class="moves">' +
      Object.keys(M.ACTIONS).filter(k => M.ACTIONS[k].group === g[0]).map(k => '<button class="btn" type="button" data-act="' + k + '">' + M.ACTIONS[k].label + '</button>').join('') + '</div>').join('') +
      '<h3>Your interventions</h3><div class="moves">' + (window.ClassroomLab ? window.ClassroomLab.list() : []).map(d =>
        '<button class="btn" type="button" data-custom="' + d.id + '"' + (d.target === 'class' ? ' data-customclass="1"' : '') + '>' + esc(d.name) + (d.target === 'class' ? ' (class)' : '') + '</button>').join('') +
      '<button class="btn dashed" type="button" data-openlab>Build or test one…</button></div>';
    $('classMoves').innerHTML = Object.keys(M.CLASS_ACTIONS).map(k => '<button class="btn" type="button" data-class="' + k + '">' + M.CLASS_ACTIONS[k].label + (k === 'otr' ? ' (Q)' : '') + '</button>').join('');
    $('gridsBtn').hidden = !showGrids;
    $('legend').innerHTML = M.STATE_NAMES.map((n, i) => '<span style="--c:var(' + STATE_VARS[i] + ')">' + n + '</span>').join('') + '<span style="--c:transparent">T teacher · P paraeducator · ' + (showGrids ? 'desk rim colour shows phase</span><button type="button" data-grids>What do the grids show?</button>' : 'each student acts out their current state</span>');
  }

  function status(msg, hold) { $('status').textContent = msg; statusUntil = performance.now() + (hold || 3500); }

  function renderFeed() {
    if (sim.log.length === feedLen) return;
    feedLen = sim.log.length;
    const coachOn = $('coachOn').checked;
    const items = sim.log.slice(-45).reverse();
    $('feed').innerHTML = items.length ? items.map(e =>
      '<li class="' + (e.kind === 'event' ? 'event' : coachOn || e.kind === 'obs' || e.kind === 'learn' ? e.tone : '') + '"><time>' + fmt(e.t) + '</time>' + esc(e.text) +
      (coachOn && e.coach ? '<span class="coach"><b>Coach:</b> ' + esc(e.coach) + '</span>' : '') + '</li>').join('')
      : '<li>New here? Open <b>Instructions</b> in the top bar. Press <b>Start session</b>. Click a student to read their notes, then choose a move. Click the floor to walk the teacher there. Drag a student onto the calm space to send them there. Students near you stay on task more. Space pauses, Q asks the class a question, 1 to 8 select students.</li>';
  }

  function renderMeters() {
    const hist = sim.history, n = hist.length, sum = sim.summary();
    let recent = 0, rn = 0; for (let i = Math.max(0, n - 10); i < n; i++) if (hist[i] != null) { recent += hist[i]; rn++; }
    $('mOn').textContent = rn ? pct(recent / rn) : '–';
    $('mAvg').textContent = sum.instMinutes ? pct(sum.onTask) : '–';
    $('mPR').textContent = sum.praise + ' : ' + sum.reprimand;
    $('mOtr').textContent = sum.otrPerMin.toFixed(1);
    $('mNoise').textContent = sim.noise < 0.2 ? 'low' : sim.noise < 0.4 ? 'medium' : 'high';
    $('mPeaks').textContent = sum.incidents;
    $('mLearn').textContent = pct(sum.learned);
    $('clock').textContent = fmt(sim.t);
    $('actName').textContent = sim.t < sim.flags.moveUntil ? sim.activity().name : sim.label;
    { const seg = M.SCHEDULE[sim.segI], nx = M.SCHEDULE[sim.segI + 1], done = Math.min(100, 100 * (sim.t - seg[1]) / (seg[2] - seg[1]));
      $('schedNow').textContent = seg[3];
      $('schedTime').textContent = M.clock(seg[1]) + ' to ' + M.clock(seg[2]) + ' · ' + Math.max(0, Math.ceil((seg[2] - sim.t) / 60)) + ' min left';
      $('playhead').style.width = done + '%'; $('playhead').parentNode.setAttribute('aria-valuenow', Math.round(done));
      $('schedNext').textContent = nx ? 'Next: ' + nx[3] + ' at ' + M.clock(nx[1]) : 'End of the school day at ' + M.clock(seg[2]); }
    const T = sim.teacher, busy = sim.t < T.busyUntil;
    $('busyBar').style.width = busy ? Math.min(100, 100 * (T.busyUntil - sim.t) / 20) + '%' : '0';
    if (performance.now() > statusUntil) $('status').textContent = busy ? 'Busy: ' + T.doing : swapMode ? 'Click the student to swap seats with ' + sim.students[selected].name + '.' : '';
    const outOfRoom = sim.t < sim.students[selected].until.away;
    document.querySelectorAll('[data-act]').forEach(b => { b.disabled = busy || outOfRoom || sim.done; });
    document.querySelectorAll('[data-custom]').forEach(b => { b.disabled = busy || sim.done || (outOfRoom && !b.dataset.customclass); });
    document.querySelectorAll('[data-class]').forEach(b => { b.disabled = busy || sim.done; });
    const g = document.querySelector('[data-class="gbg"]'); if (g) g.setAttribute('aria-pressed', sim.flags.gbg);
  }

  // ---------- debrief ----------
  function showDebrief() {
    debriefShown = true; running = false; updatePlay();
    const r = sim.summary();
    const trend = (v, up, down) => v > 0.04 ? up : v < -0.04 ? down : 'about the same';
    const fnName = s => M.FUNCTIONS[s.fn] + (s.fn === 'sensory' ? (s.seek ? ', seeking' : ', avoiding') : '');
    const hit = s => s.hypothesis === s.fn ? ' ✓' : s.hypothesis === s.fn2 ? ' (second function)' : ' ✗';
    const right = r.students.filter(s => s.hypothesis === s.fn).length, guessed = r.students.filter(s => s.hypothesis).length;
    const ratio = r.reprimand ? (r.praise / r.reprimand).toFixed(1) + ' to 1' : r.praise ? 'all praise' : 'none given';
    const points = [];
    if (r.minutes < 60) points.push('This was a short run. Teach a full day to see patterns develop.');
    if (r.otrPerMin < 3) points.push('Questions to the class averaged ' + r.otrPerMin.toFixed(1) + ' a minute during teacher-led time. Around 3 to 5 keeps more students responding (Stichter et al., 2009).');
    if (r.reprimand > r.praise) points.push('Reprimands outnumbered praise. On-task time climbs steadily as that ratio shifts toward praise (Caldarella et al., 2020).');
    if (r.reinforcedProblem) points.push(r.reinforcedProblem + ' of your responses handed a student what their problem behavior works for. It settles the moment and strengthens the behavior. See the "problem behavior" column.');
    if (r.missed) points.push(r.missed + ' appropriate request' + (r.missed > 1 ? 's' : '') + ' went unanswered. Honoring requests is what makes them replace acting out (Carr & Durand, 1985).');
    if (r.honored) points.push('You honored ' + r.honored + ' appropriate request' + (r.honored > 1 ? 's' : '') + '. Those students are now more likely to ask next time.');
    if (r.removals) points.push('You sent students out ' + r.removals + ' time' + (r.removals > 1 ? 's' : '') + '. Check the function column: for escape-maintained behavior, removal is the reward.');
    if (r.peerReinforced) points.push('Classmates laughed at or egged on disruptive behavior ' + r.peerReinforced + ' time' + (r.peerReinforced > 1 ? 's' : '') + '. That is reinforcement you did not deliver and cannot ignore away. A group contingency, praise for classmates who keep working, and seating all cut it down.');
    if (r.friction) points.push('Students with friction between them set each other off ' + r.friction + ' time' + (r.friction > 1 ? 's' : '') + '. Check who sits beside whom.');
    const rough = r.students.filter(s => s.setting && !s.settingGood), missedAm = rough.filter(s => !s.settingMet);
    if (rough.length) points.push(rough.length + ' student' + (rough.length > 1 ? 's' : '') + ' came in carrying something from before school (noted under their names below).' + (missedAm.length ? ' You did not check in with ' + missedAm.map(s => s.name).join(' or ') + '. An early calm check-in softens a hard start.' : ' You checked in with each of them.'));
    points.push('On average students learned ' + pct(r.learned) + ' of today\'s lesson. Calm is not the goal by itself: time out of the lesson, free access to preferred items and work that is too easy all keep the room quiet and teach little.');
    const gp = [], gn = [];
    r.students.forEach(st => st.gained.forEach(k => (M.LEARN[k].good ? gp : gn).push(st.name)));
    if (gp.length) points.push(gp.length + ' new positive behavior' + (gp.length > 1 ? 's were' : ' was') + ' learned today (' + [...new Set(gp)].join(', ') + ').');
    if (gn.length) points.push(gn.length + ' new unhelpful behavior' + (gn.length > 1 ? 's were' : ' was') + ' picked up today (' + [...new Set(gn)].join(', ') + '). Open each student\'s card and hover the row to see why.');
    if (!points.length) points.push('Clean session. Try it again with coach notes off, or with a different seed for new events.');
    $('debriefBody').innerHTML =
      '<p>Day ' + sim.day + ', ' + M.clock(0) + ' to ' + M.clock(sim.t) + ' (' + (r.instMinutes / 60).toFixed(1) + ' hours of instruction). Class on-task averaged <b>' + pct(r.onTask) + '</b>, with <b>' + r.incidents + '</b> peak incident' + (r.incidents === 1 ? '' : 's') +
      ' and <b>' + Math.round(r.lostMinutes) + '</b> student-minutes away from instruction (out of ' + Math.round(r.instMinutes * 8) + ').'  + ' Praise to reprimand: <b>' + ratio + '</b> (' + r.praise + ' : ' + r.reprimand + ').</p>' +
      '<h3>What to take from it</h3><ul>' + points.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' +
      '<h3>Student by student</h3><div class="tablewrap"><table><thead><tr><th>Student</th><th>Function</th><th>Your hypothesis</th><th>On-task</th><th>Lesson</th><th>Peaks</th><th>Learned</th><th>Faded</th></tr></thead><tbody>' +
      r.students.map(s => '<tr><td>' + esc(s.name) + (s.setting ? '<br><span class="muted">' + esc(s.setting) + '</span>' : '') + '</td><td>' + esc(fnName(s)) + '<br><span class="muted">also ' + esc(M.FUNCTIONS[s.fn2].toLowerCase()) + '</span></td><td class="' + (s.hypothesis ? (s.hypothesis === s.fn ? 'yes' : 'no') : '') + '">' +
        (s.hypothesis ? esc(M.FUNCTIONS[s.hypothesis]) + hit(s) : 'none recorded') + '</td><td>' + pct(s.onTask) + '</td><td>' + pct(s.learned) + '</td><td>' + s.incidents + '</td><td>' +
        (s.gained.length ? s.gained.map(k => '<span class="' + (M.LEARN[k].good ? 'yes' : 'no') + '">' + M.LEARN[k].label + '</span>').join('<br>') : '–') + '</td><td>' +
        (s.faded.length ? s.faded.map(k => '<span class="' + (M.LEARN[k].good ? 'no' : 'yes') + '">' + M.LEARN[k].label + '</span>').join('<br>') : '–') + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p class="note">Hypotheses: ' + right + ' of ' + guessed + ' recorded were correct. Green is a change for the better, orange a change for the worse. Students keep what they learned if you continue to the next day.</p>' +
      '<p><button class="btn primary" type="button" data-next>Teach the next day</button> <button class="btn" type="button" data-new>Start a new class</button></p>';
    $('debrief').classList.add('open');
  }

  // ---------- student data sheet ----------
  // The record a teacher would keep on one student: how often, how long, when, what
  // came before and what followed, and how the days compare.
  const dayLog = [];
  const dur = v => { v = Math.round(v); return v < 60 ? v + ' s' : Math.floor(v / 60) + ' min' + (v % 60 >= 1 && v < 600 ? ' ' + (v % 60) + ' s' : ''); };
  function dayRow(s) {
    const open = s.dEpStart >= 0 ? sim.t - s.dEpStart : 0, durs = open ? s.dDur.concat([open]) : s.dDur;
    return { on: s.ticks ? s.onSum / s.ticks : null, mins: s.ticks / 60, ep: s.dEp, peaks: s.incidents, escT: s.dEscT, longest: durs.length ? Math.max.apply(null, durs) : 0,
      avg: durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : 0, offT: s.dOffT, lost: s.lostTicks, req: s.dReq, hon: s.dHon, miss: s.dMiss, laugh: s.dLaugh, bother: s.dBother, know: s.know };
  }
  function tally(list) {
    const m = {}; list.forEach(x => { m[x] = (m[x] || 0) + 1; });
    return Object.keys(m).map(k => [k, m[k]]).sort((a, b) => b[1] - a[1]);
  }
  function showSheet() {
    running = false; updatePlay();
    const s = sim.students[selected], r = dayRow(s), abc = sim.abc.filter(a => a.sid === s.id);
    const cell = (v, label) => '<div class="meter"><b>' + v + '</b><span>' + label + '</span></div>';
    const hrs = r.mins / 60, rate = hrs > 0.25 ? (r.ep / hrs).toFixed(1) + ' per hour of instruction' : 'too early for a rate';
    const segs = M.SCHEDULE.map((g, i) => [g, s.dSegN[i], s.dSegOn[i]]).filter(x => x[1] > 0);
    const ants = tally(s.dAnt.map(x => x.a)), cons = tally(abc.map(a => a.c));
    const taught = { problem: 'strengthened the problem behavior', request: 'answered a request', appropriate: 'reinforced appropriate behavior', soft: 'settled early signs' };
    const tt = tally(abc.filter(a => taught[a.taught]).map(a => taught[a.taught]));
    const list = (rows, none) => rows.length ? '<ul class="tally">' + rows.map(x => '<li><b>' + x[1] + '×</b> ' + esc(x[0]) + '</li>').join('') + '</ul>' : '<p class="note">' + none + '</p>';
    const drow = (label, d, now) => '<tr' + (now ? ' class="now"' : '') + '><td>' + label + '</td><td>' + (d.on == null ? 'n/a' : pct(d.on)) + '</td><td>' + d.ep + '</td><td>' + d.peaks + '</td><td>' + dur(d.escT) + '</td><td>' + d.hon + ' of ' + d.req + '</td><td>' + pct(d.know) + '</td></tr>';
    $('sheetTitle').textContent = s.name + ': data sheet';
    $('sheetBody').innerHTML =
      '<p class="muted">Day ' + sim.day + ', ' + fmt(sim.t0 || 0) + ' to ' + fmt(sim.t) + '. ' + Math.round(r.mins) + ' minutes of instruction observed.</p>' +
      '<h3>How often</h3><div class="meters">' +
      cell(r.ep, 'escalations (' + rate + ')') + cell(r.peaks, 'reached peak') +
      cell(r.hon + ' of ' + r.req, 'requests answered' + (r.miss ? ' · ' + r.miss + ' missed' : '')) +
      cell(r.laugh, 'times classmates laughed') + cell(r.bother, 'times bothered by a classmate') + cell(s.dAnt.length, 'triggers seen') + '</div>' +
      '<h3>How long</h3><div class="meters">' +
      cell(r.on == null ? 'n/a' : pct(r.on), 'of instruction on task') + cell(dur(r.escT), 'escalated in total') +
      cell(r.ep ? dur(r.avg) : 'none', 'average escalation' + (r.ep ? ' · longest ' + dur(r.longest) : '')) +
      cell(dur(r.offT), 'off task while calm') + cell(dur(r.lost), 'out of instruction') + cell(pct(r.know), 'of today\'s lesson learned') + '</div>' +
      '<h3>On task by activity</h3>' + (segs.length ? '<div class="segs">' + segs.map(x => { const v = x[2] / x[1];
        return '<div class="segrow"><span>' + fmt(x[0][1]) + ' ' + esc(x[0][3]) + '</span><i><b style="width:' + Math.round(v * 100) + '%"></b></i><em>' + pct(v) + '</em></div>'; }).join('') + '</div>'
        : '<p class="note">No instruction time yet.</p>') +
      '<h3>What came before</h3>' + list(ants, 'No triggers seen yet.') +
      '<h3>What followed</h3>' + list(cons, 'You have not responded to ' + esc(s.name) + ' yet.') +
      (tt.length ? '<p class="note">Effect of those consequences: ' + tt.map(x => x[1] + '× ' + x[0]).join(', ') + '.</p>' : '') +
      '<h3>Across days</h3><div class="tablewrap"><table><thead><tr><th>Day</th><th>On task</th><th>Escalations</th><th>Peaks</th><th>Time escalated</th><th>Requests answered</th><th>Lesson learned</th></tr></thead><tbody>' +
      dayLog.map(d => drow('Day ' + d.day, d.rows[s.id])).join('') + drow('Day ' + sim.day + (sim.done ? '' : ' so far'), r, true) + '</tbody></table></div>' +
      '<h3>Antecedent, behavior, consequence: full record for today</h3>' +
      (abc.length ? '<ul class="abc long">' + abc.slice().reverse().map(a => '<li><time>' + fmt(a.t) + '</time><b>A</b> ' + esc(a.a) + ' · <b>B</b> ' + esc(a.b) + ' · <b>C</b> ' + esc(a.c) + '</li>').join('') + '</ul>'
        : '<p class="note">Nothing recorded yet. A record is added each time you respond to ' + esc(s.name) + ', and when classmates do.</p>');
    $('sheet').classList.add('open');
  }

  // ---------- interaction ----------
  function newSim(carry, day) {
    sim = new M.Sim({ seed: (Date.now() % 100000) + 1, carry: carry || null, day: day || 1, learnSpeed: $('fastLearn').checked ? 1 : undefined });
    document.querySelectorAll('.overlay').forEach(o => o.classList.remove('open')); pops.length = 0;
    $('dayNo').textContent = 'Day ' + sim.day;
    for (let i = 0; i < 12; i++) sim.step();          // settle the grids so the room opens mid-lesson
    sim.t = 0; sim.history.length = 0; sim.log.length = 0; sim.stats.ledTicks = 0; sim.learnEvents.length = 0;
    if (sim.day > 1) sim.note('event', null, 'Day ' + sim.day + ' begins. Students bring what they learned yesterday.', 'ok');
    if (!carry) dayLog.length = 0;
    sim.students.forEach(s => { s.onSum = 0; s.ticks = 0; s.know = 0; s.dSegOn[0] = s.dSegN[0] = 0; s.dAnt.length = 0;
      if (s.setting) sim.note('obs', s.id, s.name + ' this morning: ' + s.setting.clue + '.', s.setting.good ? 'good' : 'ok', s.setting.good ? '' : 'Something happened before school. An early, quiet check-in can take the edge off a hard start.'); });
    running = false; debriefShown = false; feedLen = -1; cardKey = ''; swapMode = false; acc = 0;
    $('swapBtn').setAttribute('aria-pressed', 'false');
    snaps.length = 0; keep();
    updatePlay(); renderAll(true);
  }

  // ---------- rewind and restart ----------
  // A copy of the classroom is kept for every simulated minute. Rewinding puts
  // a copy back, so the same minute can be taught again a different way.
  const snaps = [];
  function keep() {
    const h = sim.history; sim.history = [];
    const c = sim.clone(); sim.history = h;
    snaps.push({ t: sim.t, sim: c, hist: h.length, abc: sim.abc.length, last: sim.log[sim.log.length - 1] || null, log: snaps.length ? null : sim.log.slice() });
  }
  function tick() { sim.step(); if (sim.t % 60 === 0 && sim.t > snaps[snaps.length - 1].t) keep(); }
  function restore(i) {
    const sn = snaps[i], cur = sim; snaps.length = i + 1;
    sim = sn.sim.clone();
    sim.history = cur.history.slice(0, sn.hist); sim.abc = cur.abc.slice(0, sn.abc);
    if (sn.log) sim.log = sn.log.slice();
    else { const k = cur.log.indexOf(sn.last); sim.log = k >= 0 ? cur.log.slice(0, k + 1) : cur.log.filter(e => e.t < sn.t); }
    sim.learnSpeed = $('fastLearn').checked ? 1 : M.LEARN_SPEED;
    document.querySelectorAll('.overlay').forEach(o => o.classList.remove('open')); pops.length = 0;
    running = false; debriefShown = false; feedLen = -1; cardKey = ''; swapMode = false; acc = 0;
    $('swapBtn').setAttribute('aria-pressed', 'false');
    buildMoves(); updatePlay(); renderAll(true);
  }
  function rewind() {
    let i = snaps.length - 1;
    while (i > 0 && snaps[i].t > sim.t - 20) i--;      // at least 20 seconds back, to the minute before
    restore(i);
  }
  {
    const rb = $('rewindBtn'); let hold = 0, rpt = 0, held = false;
    const stop = () => { clearTimeout(hold); clearInterval(rpt); };
    rb.addEventListener('pointerdown', () => { held = false; stop(); hold = setTimeout(() => { held = true; rpt = setInterval(rewind, 110); }, 450); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => rb.addEventListener(ev, stop));
    rb.addEventListener('click', () => { if (held) { held = false; return; } rewind(); });
    const rs = $('resetBtn'); let armed = 0;
    const disarm = () => { clearTimeout(armed); armed = 0; rs.lastChild.textContent = ''; rs.classList.remove('armed'); };
    rs.addEventListener('click', () => {
      if (!armed && sim.t > 0) { rs.lastChild.textContent = 'Tap again to restart'; rs.classList.add('armed'); armed = setTimeout(disarm, 3000); return; }
      disarm(); restore(0);
    });
    // Tap or drag back along the bar to rewind within the current activity.
    const hit = $('schedHit'); let scrub = false;
    const seek = e => {
      const b = hit.getBoundingClientRect(), seg = M.SCHEDULE[sim.segI];
      const tt = seg[1] + Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * (seg[2] - seg[1]);
      if (tt >= sim.t - 30) return;
      let i = snaps.length - 1; while (i > 0 && snaps[i].t > tt + 30) i--;
      if (snaps[i].t < sim.t) restore(i);
    };
    hit.addEventListener('pointerdown', e => { scrub = true; hit.setPointerCapture(e.pointerId); seek(e); });
    hit.addEventListener('pointermove', e => { if (scrub) seek(e); });
    ['pointerup', 'pointercancel'].forEach(ev => hit.addEventListener(ev, () => { scrub = false; }));
  }
  $('fastLearn').addEventListener('change', e => { sim.learnSpeed = e.target.checked ? 1 : M.LEARN_SPEED; cardKey = ''; });
  function nextDay() { dayLog.push({ day: sim.day, rows: sim.students.map(dayRow) }); newSim(sim.exportLearning(), sim.day + 1); }
  function updatePlay() {
    $('play').textContent = sim.done ? 'Session over' : running ? 'Pause' : sim.t === 0 ? 'Start session' : 'Resume';
    $('play').disabled = sim.done;
  }
  function toggleRun() { if (sim.done) return; running = !running; last = performance.now(); updatePlay(); }
  function select(id) { selected = id; cardKey = ''; renderCard(true); }
  function doAct(kind) {
    const r = sim.act(kind, selected);
    if (!r.ok) status(r.msg);
    else {
      const p = seatPx(selected), coachOn = $('coachOn').checked;
      pops.push({ x: p.x, y: p.y - 86, text: M.ACTIONS[kind].label, t0: performance.now(), star: coachOn && r.tone === 'good',
        color: !coachOn ? '--ink' : r.tone === 'good' ? '--good' : r.tone === 'warn' ? '--warn' : '--ink' });
      if (!running && !sim.done) status('Done. The room is paused: press Resume to see the effect.');
    }
    renderAll(true);
  }
  function doCustom(id) {
    const def = window.ClassroomLab && window.ClassroomLab.get(id);
    if (!def) return;
    const r = sim.applyIntervention(def, selected);
    if (!r.ok) status(r.msg);
    else {
      const p = def.target === 'class' ? { x: 390, y: 160 } : seatPx(selected), coachOn = $('coachOn').checked;
      pops.push({ x: p.x, y: p.y - 86, text: def.name, t0: performance.now(), star: coachOn && r.tone === 'good',
        color: !coachOn ? '--ink' : r.tone === 'good' ? '--good' : r.tone === 'warn' ? '--warn' : '--ink' });
      if (!running && !sim.done) status('Done. The room is paused: press Resume to see the effect.');
    }
    renderAll(true);
  }
  function doClass(kind) {
    const r = sim.classAct(kind);
    if (!r.ok) status(r.msg);
    renderAll();
  }
  function renderAll(force) { renderCard(force); renderFeed(); renderMeters(); drawRoom(performance.now()); drawChart(); }

  function canvasXY(e) { const b = room.getBoundingClientRect(); return [(e.clientX - b.left) * W / b.width, (e.clientY - b.top) * H / b.height]; }
  function studentAt(x, y) {
    for (const s of sim.students) {
      const p = seatPx(s.id), r = tileRect(s.id);
      const atSeat = !s.inCalm && Math.abs(x - p.x) < TILE / 2 + 8 && y > p.y - TILE / 2 - 50 && y < p.y + TILE / 2 + 54;
      const atTile = x > r.x - 10 && x < r.x + r.size + 10 && y > r.y - 40 && y < r.y + r.size + 30;
      if (atSeat || atTile) return s;
    }
    for (const s of sim.students) { const p = seatPx(s.id); if (Math.abs(x - p.x) < TILE / 2 + 8 && Math.abs(y - p.y) < TILE / 2 + 54) return s; }
    return null;
  }
  room.addEventListener('pointerdown', e => {
    if (e.button) return;
    const [x, y] = canvasXY(e), s = studentAt(x, y);
    if (s && sim.t >= s.until.away && !sim.done) drag = { id: s.id, sx: x, sy: y, x: x, y: y, active: false };
  });
  window.addEventListener('pointermove', e => {
    if (!drag) return;
    [drag.x, drag.y] = canvasXY(e);
    if (!drag.active && Math.hypot(drag.x - drag.sx, drag.y - drag.sy) > 12) { drag.active = true; select(drag.id); room.style.cursor = 'grabbing'; }
  });
  const endDrag = e => {
    if (!drag) return;
    const d = drag; drag = null; room.style.cursor = '';
    if (!d.active || e.type === 'pointercancel') return;
    suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
    const s = sim.students[d.id], over = inCalmZone(d.x, d.y);
    const zn = !over && !s.inCalm && sim.scene() === 'playground' ? zoneAt(d.x, d.y) : null;
    if (zn && zn !== s.zone) { const r = sim.moveToZone(d.id, zn); if (!r.ok) status(r.msg); renderAll(true); }
    else if (over && !s.inCalm) doAct('calmSpace');
    else if (!over && s.inCalm) { sim.returnFromCalm(d.id); renderAll(true); }
    else if (!over) status(sim.scene() === 'playground' ? 'Drop ' + s.name + ' on another play area, or on the quiet bench.' : 'Drop ' + s.name + ' on the calm space to send them there.');
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  room.addEventListener('click', e => {
    if (suppressClick) return;
    const [x, y] = canvasXY(e), s = studentAt(x, y);
    if (s) {
      if (swapMode && s.id !== selected) { if (sim.swapSeats(selected, s.id) === false) status('On the playground, drag a student to another play area instead.'); swapMode = false; $('swapBtn').setAttribute('aria-pressed', 'false'); renderAll(true); return; }
      select(s.id); renderAll(); return;
    }
    if (!sim.moveTeacher((x - SX) / DX, (y - SY) / DY)) status('You are still busy (' + sim.teacher.doing + ').');
    if (!running) { sim.teacher.x = sim.teacher.tx; sim.teacher.y = sim.teacher.ty; }
    renderAll();
  });
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'), c = e.target.closest('[data-class]'), sp = e.target.closest('[data-speed]');
    const cu = e.target.closest('[data-custom]');
    if (cu) { doCustom(cu.dataset.custom); return; }
    if (e.target.closest('[data-openlab]')) { window.ClassroomLab.open('build'); return; }
    if (e.target.closest('[data-sheet]')) { showSheet(); return; }
    if (e.target.closest('[data-next]')) nextDay();
    else if (e.target.closest('[data-new]')) newSim();
    else if (a) doAct(a.dataset.act);
    else if (c) doClass(c.dataset.class);
    else if (sp) { speed = +sp.dataset.speed; document.querySelectorAll('[data-speed]').forEach(b => b.setAttribute('aria-pressed', b === sp)); }
    else if (e.target.closest('[data-close]') || e.target.classList.contains('overlay')) document.querySelectorAll('.overlay').forEach(o => o.classList.remove('open'));
  });
  $('play').addEventListener('click', toggleRun);
  $('newBtn').addEventListener('click', () => newSim());
  $('nextBtn').addEventListener('click', nextDay);
  $('endBtn').addEventListener('click', showDebrief);
  $('skipBtn').addEventListener('click', () => {
    if (sim.done) return;
    const from = sim.segI; let n = 0;
    while (!sim.done && sim.segI === from && n++ < 3000) tick();
    sim.learnEvents.length = 0; feedLen = -1; cardKey = ''; updatePlay(); renderAll(true);
  });
  const openGrids = () => { running = false; updatePlay(); $('grids').classList.add('open'); };
  $('gridsBtn').addEventListener('click', openGrids);
  $('moreBtn').addEventListener('click', () => { const o = $('extra').classList.toggle('open'); $('moreBtn').setAttribute('aria-expanded', o); $('moreBtn').textContent = o ? 'Less' : 'More'; });
  $('helpBtn').addEventListener('click', () => { running = false; updatePlay(); $('help').classList.add('open'); });
  $('legend').addEventListener('click', e => { if (e.target.closest('[data-grids]')) openGrids(); });
  $('aboutBtn').addEventListener('click', () => { running = false; updatePlay(); $('about').classList.add('open'); });
  $('paraBtn').addEventListener('click', () => { sim.assignPara(selected); renderAll(true); });
  $('swapBtn').addEventListener('click', () => { swapMode = !swapMode; $('swapBtn').setAttribute('aria-pressed', swapMode); renderMeters(); });
  $('gridsOn').addEventListener('change', e => { showGrids = e.target.checked; buildMoves(); renderAll(true); });
  $('coachOn').addEventListener('change', () => { feedLen = -1; renderFeed(); });
  $('showFn').addEventListener('change', () => renderCard(true));
  document.addEventListener('keydown', e => {
    if (e.target.closest('select, input, button') && e.key === ' ') return;
    if (e.target.closest('select, input')) return;
    if (e.key === 'Escape') document.querySelectorAll('.overlay').forEach(o => o.classList.remove('open'));
    else if (e.key === ' ') { e.preventDefault(); toggleRun(); }
    else if (e.key === 'q' || e.key === 'Q') doClass('otr');
    else if (e.key >= '1' && e.key <= '8') { select(sim.seats[+e.key - 1]); renderAll(); }
  });
  const themeWatch = () => { readColors(); renderAll(true); };
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeWatch);
  new MutationObserver(themeWatch).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  function frame(now) {
    if (running && !sim.done) {
      acc += Math.min(0.25, (now - last) / 1000) * TICKS_PER_SEC * speed;
      let n = 0;
      while (acc >= 1 && n < 400 && !sim.done) { tick(); acc -= 1; n++; }
      while (sim.learnEvents.length) {
        const ev = sim.learnEvents.shift(), p = seatPx(ev.sid);
        pops.push({ x: p.x, y: p.y - 96 - 18 * pops.filter(q => q.dur && Math.abs(q.y - (p.y - 96)) < 60).length, t0: now, dur: 3200, star: ev.gained && ev.good, color: ev.gained === ev.good ? '--good' : '--warn',
          text: (ev.gained ? (ev.good ? 'Learned: ' : 'Picked up: ') : (ev.good ? 'Stopped: ' : 'Let go: ')) + M.LEARN[ev.key].label.toLowerCase() });
      }
      if (n) { renderCard(); renderFeed(); renderMeters(); drawChart(); }
      if (sim.done && !debriefShown) { updatePlay(); showDebrief(); }
    }
    last = now;
    drawRoom(now);
    requestAnimationFrame(frame);
  }

  fitCanvas(room, W, H);
  function fitText() {
    const cw = room.clientWidth || W;
    TS = Math.max(1, Math.min(1.7, 620 / cw));
    const nw = cw < 560 ? 430 : 860;
    if (nw !== chartW || !fitText.done) { chartW = nw; fitCanvas(chart, chartW, 110); fitText.done = true; }
    const lg = $('legend'), wide = !window.matchMedia('(max-width: 620px)').matches;
    const home = wide ? $('schedule') : $('chart');
    if (lg.previousElementSibling !== home) home.after(lg);
    lg.classList.toggle('moved', !wide);
  }
  fitText(); window.addEventListener('resize', () => { fitText(); drawChart(); });
  readColors(); buildMoves(); newSim();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => renderAll(true));
  requestAnimationFrame(frame);
  $('labBtn').addEventListener('click', () => window.ClassroomLab.open('build'));
  window.__classroom = { get sim() { return sim; }, refreshMoves: () => { buildMoves(); renderMeters(); }, pause: () => { running = false; updatePlay(); } };
})();
