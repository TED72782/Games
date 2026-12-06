/* Automata Classroom: rendering and interaction. The model lives in model.js. */
(function () {
  'use strict';
  const M = window.ClassroomModel, N = M.N, S = M.S;
  const $ = id => document.getElementById(id);
  const room = $('room'), ctx = room.getContext('2d');
  const chart = $('chart'), cctx = chart.getContext('2d');
  const W = 880, H = 600, CELL = 7, TILE = CELL * N;
  const SX = 128, SY = 205, DX = 172, DY = 190;       // seat grid origin and spacing, px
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
    ['--bg', '--surface', '--ink', '--muted', '--line', '--accent', '--accent-ink', '--floor', '--desk', '--good', '--warn']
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
    if (s.inCalm) { const k = calmSlots().indexOf(id); return { x: 778, y: 150 + k * 92, size: 70 }; }
    const p = seatPx(id); return { x: p.x - TILE / 2, y: p.y - TILE / 2, size: TILE };
  }
  function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }

  // ---------- classroom drawing ----------
  function drawRoom(now) {
    const c = ctx, col = colors;
    c.clearRect(0, 0, W, H);
    c.fillStyle = col['--floor']; c.fillRect(0, 0, W, H);
    // whiteboard, door, calm space
    c.fillStyle = col['--surface']; c.strokeStyle = col['--line']; c.lineWidth = 2;
    rr(c, 170, 12, 440, 30, 5); c.fill(); c.stroke();
    c.fillStyle = col['--muted']; c.font = '13px "Atkinson Hyperlegible", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(sim.activity().name, 390, 28);
    c.fillStyle = col['--line']; c.fillRect(0, 60, 6, 70);
    c.save(); c.translate(18, 95); c.rotate(-Math.PI / 2); c.fillStyle = col['--muted']; c.fillText('door', 0, 0); c.restore();
    c.setLineDash([6, 5]); c.strokeStyle = col['--s-rec']; rr(c, 762, 120, 104, 440, 12); c.stroke(); c.setLineDash([]);
    c.fillStyle = col['--muted']; c.fillText('calm space', 814, 136);
    // visual timer when a warning is running
    if (sim.t < sim.flags.warning) { c.fillStyle = col['--accent']; c.fillText('visual timer on', 690, 28); }
    if (sim.flags.gbg) { c.fillStyle = col['--good']; c.textAlign = 'left'; c.fillText('team points on', 30, 28); c.textAlign = 'center'; }

    for (const s of sim.students) drawStudent(s, now);

    // paraeducator
    const P = sim.para;
    let px = 40, py = 300;
    if (P.id != null) { const r = tileRect(P.id); px = r.x - 18; py = r.y + r.size - 8; }
    c.fillStyle = col['--surface']; c.strokeStyle = col['--muted']; c.lineWidth = 2; rr(c, px - 12, py - 12, 24, 24, 6); c.fill(); c.stroke();
    c.fillStyle = col['--ink']; c.font = '700 13px "Atkinson Hyperlegible", sans-serif'; c.fillText('P', px, py + 1);

    // teacher
    const T = sim.teacher, tx = SX + T.x * DX, ty = SY + T.y * DY;
    c.beginPath(); c.arc(tx, ty, 15, 0, Math.PI * 2); c.fillStyle = col['--accent']; c.fill();
    c.fillStyle = col['--accent-ink']; c.fillText('T', tx, ty + 1);
    if (sim.t < T.busyUntil) { c.beginPath(); c.arc(tx, ty, 20, 0, Math.PI * 2); c.strokeStyle = col['--accent']; c.lineWidth = 2; c.setLineDash([4, 4]); c.stroke(); c.setLineDash([]); }
    c.beginPath(); c.arc(tx, ty, 1.4 * DX * 0.65, 0, Math.PI * 2); c.strokeStyle = col['--accent']; c.globalAlpha = 0.18; c.lineWidth = 1.5; c.stroke(); c.globalAlpha = 1;
  }

  function drawStudent(s, now) {
    const c = ctx, col = colors, id = s.id, seat = seatPx(id);
    const away = sim.t < s.until.away;
    // desk outline (always at the seat)
    c.fillStyle = col['--desk']; c.strokeStyle = col['--line']; c.lineWidth = 1.5;
    rr(c, seat.x - TILE / 2 - 8, seat.y - TILE / 2 - 8, TILE + 16, TILE + 16, 12); c.fill();
    if (away || s.inCalm) { c.setLineDash([5, 5]); c.stroke(); c.setLineDash([]); } else c.stroke();
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const ph = PHASES[s.phase] || PHASES.calm;
    if (!away) {
      const r = tileRect(id), cs = r.size / N;
      c.save(); rr(c, r.x, r.y, r.size, r.size, 8); c.clip();
      const cells = s.cells;
      for (let st = 0; st < 6; st++) {
        c.fillStyle = col[STATE_VARS[st]]; c.beginPath();
        for (let k = 0; k < cells.length; k++) if (cells[k] === st) c.rect(r.x + (k % N) * cs, r.y + Math.floor(k / N) * cs, cs - 0.6, cs - 0.6);
        c.fill();
      }
      c.restore();
      const hot = s.phase === 'peak' || s.phase === 'accel';
      c.lineWidth = hot ? 4 : 2.5; c.strokeStyle = col[ph[1]];
      rr(c, r.x - 2, r.y - 2, r.size + 4, r.size + 4, 9); c.stroke();
      if (id === selected) { c.lineWidth = 2; c.strokeStyle = col['--ink']; rr(c, r.x - 7, r.y - 7, r.size + 14, r.size + 14, 13); c.stroke(); }
      // badges above the tile
      const badges = [];
      if (s.requesting) badges.push(['asking', '--accent', true]);
      if (s.firstThen) badges.push(['first-then', '--good']);
      if (sim.t < s.until.ignore) badges.push(['ignoring', '--muted']);
      if (sim.t < s.until.brk) badges.push(['break', '--s-rec']);
      if (sim.t < s.until.hp) badges.push(['sensory aid', '--s-rec']);
      if (s.needsDebrief && s.phase === 'recovery') badges.push(['debrief?', '--accent']);
      let bx = r.x; c.font = '700 11px "Atkinson Hyperlegible", sans-serif'; c.textAlign = 'left';
      badges.slice(0, 2).forEach(b => {
        const w = c.measureText(b[0]).width + 12, pulse = b[2] && !reduceMotion ? 0.75 + 0.25 * Math.sin(now / 180) : 1;
        c.globalAlpha = pulse; c.fillStyle = col[b[1]]; rr(c, bx, r.y - 21, w, 16, 8); c.fill(); c.globalAlpha = 1;
        c.fillStyle = col['--surface']; c.fillText(b[0], bx + 6, r.y - 12.5); bx += w + 4;
      });
      c.textAlign = 'center';
      if (s.inCalm) { c.fillStyle = col['--ink']; c.font = '700 12px "Atkinson Hyperlegible", sans-serif'; c.fillText(s.name, r.x + r.size / 2, r.y + r.size + 10); }
    }
    c.fillStyle = col['--ink']; c.font = '700 14px "Atkinson Hyperlegible", sans-serif';
    c.fillText(s.name, seat.x, seat.y + TILE / 2 + 22);
    c.fillStyle = col['--muted']; c.font = '12px "Atkinson Hyperlegible", sans-serif';
    c.fillText(away ? 'at the office' : s.inCalm ? 'in calm space' : ph[0] + (s.phase === 'calm' && s.fr[S.OFF] > 0.4 ? ', off-task' : ''), seat.x, seat.y + TILE / 2 + 38);
    if (away || s.inCalm) { c.fillText(away ? 'out' : '', seat.x, seat.y); if (id === selected && away) { c.lineWidth = 2; c.strokeStyle = col['--ink']; rr(c, seat.x - TILE / 2 - 7, seat.y - TILE / 2 - 7, TILE + 14, TILE + 14, 13); c.stroke(); } }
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
    $('legend').innerHTML = M.STATE_NAMES.map((n, i) => '<span style="--c:var(' + STATE_VARS[i] + ')">' + n + '</span>').join('') + '<span style="--c:transparent">T teacher · P paraeducator · ring colour shows phase</span>';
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
      const atSeat = Math.abs(x - p.x) < TILE / 2 + 8 && y > p.y - TILE / 2 - 8 && y < p.y + TILE / 2 + 44;
      const atTile = x > r.x && x < r.x + r.size && y > r.y && y < r.y + r.size;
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
