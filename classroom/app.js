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
  let colors = {}, feedLen = -1, cardKey = '', statusUntil = 0, debriefShown = false;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    ['--bg', '--surface', '--ink', '--muted', '--line', '--accent', '--accent-ink', '--floor', '--floor2', '--outline', '--desk', '--good', '--warn']
      .concat(STATE_VARS).forEach(v => { colors[v] = cs.getPropertyValue(v).trim(); });
  }
  const fmt = t => String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = v => Math.round(v * 100) + '%';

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

  function drawRoom(now) {
    const c = ctx, col = colors, ol = col['--outline'];
    c.clearRect(0, 0, W, H); c.lineJoin = 'round';
    c.fillStyle = col['--floor']; c.fillRect(0, 0, W, H);
    c.fillStyle = col['--floor2'];
    for (let y = 0; y * 44 < H; y++) for (let x = (y % 2); x * 44 < W; x += 2) c.fillRect(x * 44, 52 + y * 44, 44, 44);
    // back wall, whiteboard, door, timer
    c.fillStyle = col['--surface']; c.fillRect(0, 0, W, 52); c.fillStyle = ol; c.fillRect(0, 50, W, 4);
    c.lineWidth = 3; c.strokeStyle = ol; c.fillStyle = col['--desk']; rr(c, 170, 9, 440, 34, 7); c.fill(); c.stroke();
    c.fillStyle = col['--ink']; c.font = '700 15px "Bricolage Grotesque", "Atkinson Hyperlegible", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(sim.activity().name, 390, 27);
    c.fillStyle = col['--s-off']; rr(c, 14, 6, 46, 48, 5); c.fill(); c.stroke(); c.fillStyle = ol; dot(c, 50, 32, 3); c.fill();
    const warnOn = sim.t < sim.flags.warning;
    c.fillStyle = warnOn ? col['--accent'] : col['--desk']; rr(c, 628, 9, 118, 34, 17); c.fill(); c.stroke();
    c.fillStyle = warnOn ? col['--accent-ink'] : col['--ink']; c.fillText(fmt(M.SESSION_LEN - sim.t) + ' left', 687, 27);
    if (sim.flags.gbg) { c.fillStyle = col['--good']; rr(c, 72, 13, 86, 26, 13); c.fill(); c.stroke(); c.fillStyle = col['--surface']; c.font = '700 12px "Atkinson Hyperlegible", sans-serif'; c.fillText('team points', 115, 27); }
    // calm space: rug and beanbag
    c.save(); c.globalAlpha = 0.22; c.fillStyle = col['--s-rec']; rr(c, 762, 120, 104, 440, 16); c.fill(); c.restore();
    c.setLineDash([8, 6]); c.strokeStyle = col['--s-rec']; rr(c, 762, 120, 104, 440, 16); c.stroke(); c.setLineDash([]);
    c.strokeStyle = ol; c.fillStyle = col['--s-rec']; c.beginPath(); c.ellipse(814, 528, 30, 20, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = col['--ink']; c.font = '700 12px "Atkinson Hyperlegible", sans-serif'; c.fillText('calm space', 814, 136);

    for (const s of sim.students) drawStudent(s, now);

    const P = sim.para;
    let px = 44, py = 300;
    if (P.id != null) { const r = tileRect(P.id); px = r.x - 24; py = r.y + r.size * 0.45; }
    drawAdult(c, px, py, '#5f7f95', 'P', false, now);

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

  function drawStudent(s, now) {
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
      if (s.needsDebrief && s.phase === 'recovery') badges.push(['debrief?', '--accent']);
      if (s.firstThen) badges.push(['first-then', '--good']);
      if (sim.t < s.until.ignore) badges.push(['ignoring', '--muted']);
      if (sim.t < s.until.brk) badges.push(['break', '--s-rec']);
      if (sim.t < s.until.hp) badges.push(['sensory aid', '--s-rec']);
      c.font = '700 11px "Atkinson Hyperlegible", sans-serif'; c.textAlign = 'left';
      badges.slice(0, 2).forEach((b, i) => {
        const w = c.measureText(b[0]).width + 14, bx = mid + 36 * sc, by = r.y - 44 * sc + i * 20 + (b[2] && !reduceMotion ? Math.sin(now / 150) * 2 : 0);
        c.lineWidth = 2.5; c.strokeStyle = col['--outline']; c.fillStyle = col[b[1]]; rr(c, bx, by, w, 17, 8.5); c.fill(); c.stroke();
        c.fillStyle = col['--surface']; c.fillText(b[0], bx + 7, by + 9);
      });
      c.textAlign = 'center';
    } else if (id === selected) {
      c.lineWidth = 3; c.strokeStyle = col['--accent']; c.setLineDash([9, 6]); rr(c, seat.x - TILE / 2 - 10, seat.y - TILE / 2 - 10, TILE + 20, TILE + 30, 15); c.stroke(); c.setLineDash([]);
    }
    c.fillStyle = col['--ink']; c.font = '700 15px "Bricolage Grotesque", "Atkinson Hyperlegible", sans-serif';
    c.fillText(s.name, seat.x, seat.y + TILE / 2 + 31);
    c.fillStyle = col['--muted']; c.font = '12px "Atkinson Hyperlegible", sans-serif';
    c.fillText(away ? 'at the office' : s.inCalm ? 'in calm space' : ph[0] + (s.phase === 'calm' && s.fr[S.OFF] > 0.4 ? ', off-task' : ''), seat.x, seat.y + TILE / 2 + 47);
  }

  // ---------- chart ----------
  function drawChart() {
    const c = cctx, w = 860, h = 110, col = colors, L = 34, R = 6, T = 8, B = 18;
    c.clearRect(0, 0, w, h);
    const pw = w - L - R, ph = h - T - B, X = t => L + pw * t / M.SESSION_LEN, Y = v => T + ph * (1 - v);
    c.font = '11px "Atkinson Hyperlegible", sans-serif'; c.textBaseline = 'middle';
    M.SCHEDULE.forEach((seg, i) => { if (seg[0] === 'trans') { c.fillStyle = col['--line']; c.globalAlpha = 0.5; c.fillRect(X(seg[1]), T, X(seg[2]) - X(seg[1]), ph); c.globalAlpha = 1; } });
    c.strokeStyle = col['--line']; c.lineWidth = 1; c.fillStyle = col['--muted']; c.textAlign = 'right';
    [0, 0.5, 1].forEach(v => { c.beginPath(); c.moveTo(L, Y(v)); c.lineTo(w - R, Y(v)); c.stroke(); c.fillText(pct(v), L - 5, Y(v)); });
    c.textAlign = 'center';
    [0, 5, 10, 15, 20].forEach(m => c.fillText(m + ' min', Math.min(w - 22, Math.max(L + 14, X(m * 60))), h - 7));
    const hist = sim.history; if (hist.length < 2) return;
    const step = 5; c.beginPath();
    let lastX = L, lastY = Y(0);
    for (let i = 0; i < hist.length; i += step) {
      let a = 0, n = 0; for (let j = Math.max(0, i - 10); j <= Math.min(hist.length - 1, i + 10); j++) { a += hist[j]; n++; }
      lastX = X(i); lastY = Y(a / n); if (i === 0) c.moveTo(lastX, lastY); else c.lineTo(lastX, lastY);
    }
    c.strokeStyle = col['--s-eng']; c.lineWidth = 2; c.stroke();
    c.lineTo(lastX, Y(0)); c.lineTo(L, Y(0)); c.closePath(); c.fillStyle = col['--s-eng']; c.globalAlpha = 0.14; c.fill(); c.globalAlpha = 1;
    c.beginPath(); c.arc(lastX, lastY, 3.5, 0, Math.PI * 2); c.fillStyle = col['--s-eng']; c.fill();
  }

  // ---------- side panels ----------
  function renderCard(force) {
    const s = sim.students[selected], d = s.def, ph = PHASES[s.phase] || PHASES.calm;
    const showFn = $('showFn').checked;
    const abc = sim.abc.filter(a => a.sid === s.id).slice(-3).reverse();
    const key = [selected, s.phase, s.behavior, showFn, abc.length, s.hypothesis, Math.round(s.fr[1] * 20), Math.round(s.fr[2] * 20), Math.round((s.fr[3] + s.fr[4]) * 20)].join('|');
    if (!force && key === cardKey) return;
    // Do not rebuild while the trainee is using the hypothesis menu.
    if (!force && document.activeElement && document.activeElement.id === 'hyp') return;
    cardKey = key;
    const fnLabel = M.FUNCTIONS[s.fn] + (s.fn === 'sensory' ? (d.seek ? ' (seeks movement)' : ' (avoids noise)') : '');
    $('card').innerHTML =
      '<div class="who"><h2>' + esc(s.name) + '</h2><span class="muted">age ' + d.age + ' · ' + esc(d.elig) + '</span>' +
      '<span class="pill" style="--c:var(' + ph[1] + ')">' + ph[0] + '</span></div>' +
      '<p class="behavior">Right now: ' + esc(s.behavior) + '</p>' +
      '<div class="mix" role="img" aria-label="Share of cells in each state">' + s.fr.map((v, i) => '<i style="width:' + (v * 100).toFixed(1) + '%;background:var(' + STATE_VARS[i] + ')"></i>').join('') + '</div>' +
      '<div class="facts"><div><b>Strengths</b> ' + esc(d.strengths) + '</div><div><b>Supports on the plan</b> ' + esc(d.supports) + '</div>' +
      (showFn ? '<div><b>Function of behavior</b> ' + esc(fnLabel) + '</div>' : '') + '</div>' +
      '<div class="hyp"><label for="hyp">Your hypothesis: the behavior gets</label><select id="hyp">' +
      '<option value="">not sure yet</option>' + Object.keys(M.FUNCTIONS).map(k => '<option value="' + k + '"' + (s.hypothesis === k ? ' selected' : '') + '>' + M.FUNCTIONS[k].toLowerCase() + '</option>').join('') + '</select></div>' +
      '<h3>Antecedent, behavior, consequence</h3>' +
      (abc.length ? '<ul class="abc">' + abc.map(a => '<li><time>' + fmt(a.t) + '</time><b>A</b> ' + esc(a.a) + ' · <b>B</b> ' + esc(a.b) + ' · <b>C</b> ' + esc(a.c) + '</li>').join('') + '</ul>'
        : '<p class="note" style="margin:0">Each time you respond to ' + esc(s.name) + ', the note lands here. Look for the pattern in what comes before and what your response changes.</p>');
    $('hyp').addEventListener('change', e => { s.hypothesis = e.target.value || null; e.target.blur(); });
    $('target').textContent = 'with ' + s.name;
    $('paraBtn').textContent = sim.para.id === selected ? 'Paraeducator circulates' : 'Paraeducator sits with ' + s.name;
  }

  function buildMoves() {
    $('moves').innerHTML = GROUPS.map(g => '<h3>' + g[1] + '</h3><div class="moves">' +
      Object.keys(M.ACTIONS).filter(k => M.ACTIONS[k].group === g[0]).map(k => '<button class="btn" type="button" data-act="' + k + '">' + M.ACTIONS[k].label + '</button>').join('') + '</div>').join('');
    $('classMoves').innerHTML = Object.keys(M.CLASS_ACTIONS).map(k => '<button class="btn" type="button" data-class="' + k + '">' + M.CLASS_ACTIONS[k].label + (k === 'otr' ? ' (Q)' : '') + '</button>').join('');
    $('legend').innerHTML = M.STATE_NAMES.map((n, i) => '<span style="--c:var(' + STATE_VARS[i] + ')">' + n + '</span>').join('') + '<span style="--c:transparent">T teacher · P paraeducator · desk rim colour shows phase</span><button type="button" data-grids>What do the grids show?</button>';
    const total = M.SESSION_LEN;
    $('schedule').innerHTML = M.SCHEDULE.map(seg => '<div data-from="' + seg[1] + '" data-to="' + seg[2] + '" style="width:' + (100 * (seg[2] - seg[1]) / total) + '%" title="' + M.ACTIVITIES[seg[0]].name + '">' +
      (seg[0] === 'trans' ? '' : M.ACTIVITIES[seg[0]].name) + '</div>').join('') + '<i id="playhead"></i>';
  }

  function status(msg, hold) { $('status').textContent = msg; statusUntil = performance.now() + (hold || 3500); }

  function renderFeed() {
    if (sim.log.length === feedLen) return;
    feedLen = sim.log.length;
    const coachOn = $('coachOn').checked;
    const items = sim.log.slice(-45).reverse();
    $('feed').innerHTML = items.length ? items.map(e =>
      '<li class="' + (e.kind === 'event' ? 'event' : coachOn || e.kind === 'obs' ? e.tone : '') + '"><time>' + fmt(e.t) + '</time>' + esc(e.text) +
      (coachOn && e.coach ? '<span class="coach"><b>Coach:</b> ' + esc(e.coach) + '</span>' : '') + '</li>').join('')
      : '<li>Press <b>Start session</b>. Click a student to read their notes, then choose a move. Click the floor to walk the teacher there. Students near you stay on task more. Space pauses, Q asks the class a question, 1 to 8 select students.</li>';
  }

  function renderMeters() {
    const hist = sim.history, n = hist.length, sum = sim.summary();
    let recent = 0; for (let i = Math.max(0, n - 10); i < n; i++) recent += hist[i];
    $('mOn').textContent = n ? pct(recent / Math.min(10, n)) : '–';
    $('mAvg').textContent = n ? pct(sum.onTask) : '–';
    $('mPR').textContent = sum.praise + ' : ' + sum.reprimand;
    $('mOtr').textContent = sum.otrPerMin.toFixed(1);
    $('mNoise').textContent = sim.noise < 0.2 ? 'low' : sim.noise < 0.4 ? 'medium' : 'high';
    $('mPeaks').textContent = sum.incidents;
    $('clock').textContent = fmt(sim.t);
    $('actName').textContent = sim.activity().name;
    $('playhead').style.left = (100 * sim.t / M.SESSION_LEN) + '%';
    document.querySelectorAll('#schedule div').forEach(d => d.classList.toggle('now', sim.t >= +d.dataset.from && sim.t < +d.dataset.to));
    const T = sim.teacher, busy = sim.t < T.busyUntil;
    $('busyBar').style.width = busy ? Math.min(100, 100 * (T.busyUntil - sim.t) / 20) + '%' : '0';
    if (performance.now() > statusUntil) $('status').textContent = busy ? 'Busy: ' + T.doing : swapMode ? 'Click the student to swap seats with ' + sim.students[selected].name + '.' : '';
    const outOfRoom = sim.t < sim.students[selected].until.away;
    document.querySelectorAll('[data-act]').forEach(b => { b.disabled = busy || outOfRoom || sim.done; });
    document.querySelectorAll('[data-class]').forEach(b => { b.disabled = busy || sim.done; });
    const g = document.querySelector('[data-class="gbg"]'); if (g) g.setAttribute('aria-pressed', sim.flags.gbg);
  }

  // ---------- debrief ----------
  function showDebrief() {
    debriefShown = true; running = false; updatePlay();
    const r = sim.summary();
    const trend = (v, up, down) => v > 0.04 ? up : v < -0.04 ? down : 'about the same';
    const fnName = s => M.FUNCTIONS[s.fn] + (s.fn === 'sensory' ? (s.seek ? ', seeking' : ', avoiding') : '');
    const right = r.students.filter(s => s.hypothesis === s.fn).length, guessed = r.students.filter(s => s.hypothesis).length;
    const ratio = r.reprimand ? (r.praise / r.reprimand).toFixed(1) + ' to 1' : r.praise ? 'all praise' : 'none given';
    const points = [];
    if (r.minutes < 3) points.push('This was a short run. Play a full block to see patterns develop.');
    if (r.otrPerMin < 3) points.push('Questions to the class averaged ' + r.otrPerMin.toFixed(1) + ' a minute during teacher-led time. Around 3 to 5 keeps more students responding (Stichter et al., 2009).');
    if (r.reprimand > r.praise) points.push('Reprimands outnumbered praise. On-task time climbs steadily as that ratio shifts toward praise (Caldarella et al., 2020).');
    if (r.reinforcedProblem) points.push(r.reinforcedProblem + ' of your responses handed a student what their problem behavior works for. It settles the moment and strengthens the behavior. See the "problem behavior" column.');
    if (r.missed) points.push(r.missed + ' appropriate request' + (r.missed > 1 ? 's' : '') + ' went unanswered. Honoring requests is what makes them replace acting out (Carr & Durand, 1985).');
    if (r.honored) points.push('You honored ' + r.honored + ' appropriate request' + (r.honored > 1 ? 's' : '') + '. Those students are now more likely to ask next time.');
    if (r.removals) points.push('You sent students out ' + r.removals + ' time' + (r.removals > 1 ? 's' : '') + '. Check the function column: for escape-maintained behavior, removal is the reward.');
    if (!points.length) points.push('Clean session. Try it again with coach notes off, or with a different seed for new events.');
    $('debriefBody').innerHTML =
      '<p>' + r.minutes.toFixed(1) + ' minutes taught. Class on-task averaged <b>' + pct(r.onTask) + '</b>, with <b>' + r.incidents + '</b> peak incident' + (r.incidents === 1 ? '' : 's') +
      ' and <b>' + r.lostMinutes.toFixed(1) + '</b> student-minutes away from instruction. Praise to reprimand: <b>' + ratio + '</b> (' + r.praise + ' : ' + r.reprimand + ').</p>' +
      '<h3>What to take from it</h3><ul>' + points.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' +
      '<h3>Student by student</h3><div class="tablewrap"><table><thead><tr><th>Student</th><th>Function</th><th>Your hypothesis</th><th>On-task</th><th>Peaks</th><th>Problem behavior</th><th>Asking appropriately</th></tr></thead><tbody>' +
      r.students.map(s => '<tr><td>' + esc(s.name) + '</td><td>' + esc(fnName(s)) + '</td><td class="' + (s.hypothesis ? (s.hypothesis === s.fn ? 'yes' : 'no') : '') + '">' +
        (s.hypothesis ? esc(M.FUNCTIONS[s.hypothesis]) + (s.hypothesis === s.fn ? ' ✓' : ' ✗') : 'none recorded') + '</td><td>' + pct(s.onTask) + '</td><td>' + s.incidents + '</td><td>' +
        trend(s.dH, 'stronger', 'weaker') + '</td><td>' + trend(s.dAlt, 'more likely', 'less likely') + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p class="note">Hypotheses: ' + right + ' of ' + guessed + ' recorded were correct. "Problem behavior" and "asking appropriately" show how your consequences shifted each student\'s learning over the session, which is what tomorrow\'s class inherits.</p>';
    $('debrief').classList.add('open');
  }

  // ---------- interaction ----------
  function newSim() {
    sim = new M.Sim({ seed: (Date.now() % 100000) + 1 });
    for (let i = 0; i < 12; i++) sim.step();          // settle the grids so the room opens mid-lesson
    sim.t = 0; sim.history.length = 0; sim.log.length = 0; sim.stats.ledTicks = 0;
    sim.students.forEach(s => { s.onSum = 0; s.ticks = 0; });
    running = false; debriefShown = false; feedLen = -1; cardKey = ''; swapMode = false; acc = 0;
    $('swapBtn').setAttribute('aria-pressed', 'false');
    updatePlay(); renderAll(true);
  }
  function updatePlay() {
    $('play').textContent = sim.done ? 'Session over' : running ? 'Pause' : sim.t === 0 ? 'Start session' : 'Resume';
    $('play').disabled = sim.done;
  }
  function toggleRun() { if (sim.done) return; running = !running; last = performance.now(); updatePlay(); }
  function select(id) { selected = id; cardKey = ''; renderCard(true); }
  function doAct(kind) {
    const r = sim.act(kind, selected);
    if (!r.ok) status(r.msg); else if (!running && !sim.done) status('Done. The room is paused: press Resume to see the effect.');
    renderAll(true);
  }
  function doClass(kind) {
    const r = sim.classAct(kind);
    if (!r.ok) status(r.msg);
    renderAll();
  }
  function renderAll(force) { renderCard(force); renderFeed(); renderMeters(); drawRoom(performance.now()); drawChart(); }

  room.addEventListener('click', e => {
    const b = room.getBoundingClientRect(), x = (e.clientX - b.left) * W / b.width, y = (e.clientY - b.top) * H / b.height;
    for (const s of sim.students) {
      const p = seatPx(s.id), r = tileRect(s.id);
      const atSeat = Math.abs(x - p.x) < TILE / 2 + 8 && y > p.y - TILE / 2 - 50 && y < p.y + TILE / 2 + 54;
      const atTile = x > r.x && x < r.x + r.size && y > r.y - 40 && y < r.y + r.size;
      if (atSeat || atTile) {
        if (swapMode && s.id !== selected) { sim.swapSeats(selected, s.id); swapMode = false; $('swapBtn').setAttribute('aria-pressed', 'false'); renderAll(true); return; }
        select(s.id); renderAll(); return;
      }
    }
    if (!sim.moveTeacher((x - SX) / DX, (y - SY) / DY)) status('You are still busy (' + sim.teacher.doing + ').');
    if (!running) { sim.teacher.x = sim.teacher.tx; sim.teacher.y = sim.teacher.ty; }
    renderAll();
  });
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]'), c = e.target.closest('[data-class]'), sp = e.target.closest('[data-speed]');
    if (a) doAct(a.dataset.act);
    else if (c) doClass(c.dataset.class);
    else if (sp) { speed = +sp.dataset.speed; document.querySelectorAll('[data-speed]').forEach(b => b.setAttribute('aria-pressed', b === sp)); }
    else if (e.target.closest('[data-close]') || e.target.classList.contains('overlay')) document.querySelectorAll('.overlay').forEach(o => o.classList.remove('open'));
  });
  $('play').addEventListener('click', toggleRun);
  $('newBtn').addEventListener('click', newSim);
  $('endBtn').addEventListener('click', showDebrief);
  const openGrids = () => { running = false; updatePlay(); $('grids').classList.add('open'); };
  $('gridsBtn').addEventListener('click', openGrids);
  $('legend').addEventListener('click', e => { if (e.target.closest('[data-grids]')) openGrids(); });
  $('aboutBtn').addEventListener('click', () => { running = false; updatePlay(); $('about').classList.add('open'); });
  $('paraBtn').addEventListener('click', () => { sim.assignPara(selected); renderAll(true); });
  $('swapBtn').addEventListener('click', () => { swapMode = !swapMode; $('swapBtn').setAttribute('aria-pressed', swapMode); renderMeters(); });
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
      while (acc >= 1 && n < 40 && !sim.done) { sim.step(); acc -= 1; n++; }
      if (n) { renderCard(); renderFeed(); renderMeters(); drawChart(); }
      if (sim.done && !debriefShown) { updatePlay(); showDebrief(); }
    }
    last = now;
    drawRoom(now);
    requestAnimationFrame(frame);
  }

  fitCanvas(room, W, H); fitCanvas(chart, 860, 110);
  readColors(); buildMoves(); newSim();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => renderAll(true));
  requestAnimationFrame(frame);
  window.__classroom = { get sim() { return sim; } };
})();
