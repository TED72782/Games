/* Intervention lab: build interventions from the model's own mechanisms, then test any
 * intervention against a comparison on any measure the model produces. */
(function () {
  'use strict';
  const M = window.ClassroomModel, C = () => window.__classroom;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const KEY = 'automata-classroom-interventions';
  const POSITIVE = M.LEARN_KEYS.filter(k => M.LEARN[k].good);

  // ---------- storage ----------
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(KEY) || '[]') || []; } catch (e) { saved = []; }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) { /* storage unavailable: kept for this visit only */ } };
  const get = id => saved.find(d => d.id === id);

  // ---------- shell ----------
  const lab = $('lab');
  lab.innerHTML =
    '<div class="sheet wide">' +
    '<button class="btn close" type="button" data-close>Close</button>' +
    '<h2 id="labTitle">Intervention lab</h2>' +
    '<div class="tabs" role="tablist"><button type="button" role="tab" id="tabBuild" aria-selected="true">Build</button><button type="button" role="tab" id="tabTest" aria-selected="false">Test</button></div>' +
    '<div id="paneBuild"></div><div id="paneTest" hidden></div></div>';
  function tab(which) {
    $('tabBuild').setAttribute('aria-selected', which === 'build'); $('tabTest').setAttribute('aria-selected', which === 'test');
    $('paneBuild').hidden = which !== 'build'; $('paneTest').hidden = which !== 'test';
    if (which === 'test') renderTestForm();
  }
  $('tabBuild').addEventListener('click', () => tab('build'));
  $('tabTest').addEventListener('click', () => tab('test'));
  function open(which) { if (C()) C().pause(); lab.classList.add('open'); tab(which || 'build'); }

  // ---------- build ----------
  let draft = null, confirmDel = false;
  const blank = () => ({ id: null, name: '', target: 'student', time: 5, duration: 120, levers: {}, teach: null, outOfRoom: false });
  const durText = s => s <= 0 ? 'Instant' : s < 60 ? s + ' s' : Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + s % 60 + ' s' : '');
  const lv = (v, k) => (v.levers && v.levers[k]) || 0;

  function renderBuild() {
    if (!draft) draft = blank();
    const d = draft, g = M.LEVER_GROUPS;
    $('paneBuild').innerHTML =
      '<div class="labgrid"><aside class="lablist">' +
      '<h3>Your interventions</h3>' +
      (saved.length ? '<ul>' + saved.map(x => '<li' + (x.id === d.id ? ' class="on"' : '') + '><button type="button" class="linkish" data-edit="' + x.id + '">' + esc(x.name) + '</button><span class="muted">' + (x.target === 'class' ? 'class' : 'student') + '</span></li>').join('') + '</ul>'
        : '<p class="note">None yet. Start from scratch or from an example.</p>') +
      '<div class="stack"><button class="btn" type="button" id="bNew">New from scratch</button>' +
      '<label for="bEx" class="muted">Start from an example</label><select id="bEx"><option value="">Choose…</option>' + M.EXAMPLES.map((e, i) => '<option value="' + i + '">' + esc(e.name) + '</option>').join('') + '</select></div>' +
      '</aside><form id="bForm" class="labform" novalidate>' +
      '<p class="note">Describe what the intervention does, not how well it works. The simulation works out the effect on each student from their needs and state.</p>' +
      '<div class="row2"><label for="bName">Name</label><input id="bName" type="text" maxlength="60" value="' + esc(d.name) + '" placeholder="For example: fidget tool"></div>' +
      '<div class="row2"><label for="bTarget">Used with</label><select id="bTarget"><option value="student"' + (d.target !== 'class' ? ' selected' : '') + '>one student</option><option value="class"' + (d.target === 'class' ? ' selected' : '') + '>the whole class</option></select></div>' +
      slider('bTime', 'Takes the teacher', d.time, 0, 30, 1, v => v + ' s', 'Time you are occupied and cannot do anything else.') +
      slider('bDur', 'Effect lasts', d.duration, 0, 600, 10, durText, 'How long the changes below stay in place. Instant means only the moment it is given.') +
      Object.keys(g).map(grp => '<fieldset><legend>' + g[grp] + '</legend>' + M.LEVERS.filter(l => l.group === grp).map(l =>
        slider('lv_' + l.key, l.label, lv(d, l.key), l.min, l.max, 0.1, v => v === 0 ? 'none' : (v > 0 && l.min < 0 ? '+' : '') + v.toFixed(1), l.hint)).join('') + '</fieldset>').join('') +
      '<fieldset><legend>What it teaches directly</legend>' +
      '<div class="row2"><label for="bTeach">Skill taught</label><select id="bTeach"><option value="">nothing directly</option>' + POSITIVE.map(k => '<option value="' + k + '"' + (d.teach && d.teach.skill === k ? ' selected' : '') + '>' + M.LEARN[k].label.toLowerCase() + '</option>').join('') + '</select></div>' +
      slider('bTeachS', 'Teaching strength', d.teach ? d.teach.strength : 1, 0.2, 1, 0.1, v => v.toFixed(1), 'How much is learned also depends on how settled the student is when it is taught.') +
      '<label class="check"><input type="checkbox" id="bOut"' + (d.outOfRoom ? ' checked' : '') + '> Takes the student out of the room</label></fieldset>' +
      '<div class="actions"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" id="bSaveTest">Save and test</button>' +
      (d.id ? '<button class="btn" type="button" id="bDel">' + (confirmDel ? 'Confirm delete' : 'Delete') + '</button>' : '') +
      '<span id="bMsg" class="muted" role="status"></span></div>' +
      '<details><summary>Share or import</summary><p class="note">Copy this text to share the intervention. Paste someone else\'s text here and press Load.</p>' +
      '<textarea id="bJson" rows="4"></textarea><div class="actions"><button class="btn" type="button" id="bCopy">Copy</button><button class="btn" type="button" id="bLoad">Load</button></div></details>' +
      '</form></div>';
    $('bJson').value = JSON.stringify(strip(readForm()));
  }
  function slider(id, label, val, min, max, step, show, hint) {
    return '<div class="lever"><div class="lever-top"><label for="' + id + '">' + label + '</label><output id="' + id + '_o">' + show(+val) + '</output></div>' +
      '<input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" data-show="' + id + '">' +
      (hint ? '<small>' + hint + '</small>' : '') + '</div>';
  }
  const shows = {};
  function readForm() {
    const d = { id: draft.id, name: $('bName').value.trim(), target: $('bTarget').value, time: +$('bTime').value, duration: +$('bDur').value, levers: {}, teach: null, outOfRoom: $('bOut').checked };
    M.LEVERS.forEach(l => { const v = Math.round(+$('lv_' + l.key).value * 10) / 10; if (v) d.levers[l.key] = v; });
    if ($('bTeach').value) d.teach = { skill: $('bTeach').value, strength: +$('bTeachS').value };
    return d;
  }
  const strip = d => { const x = Object.assign({}, d); delete x.id; return x; };
  function save(thenTest) {
    const d = readForm();
    if (!d.name) d.name = 'Untitled intervention';
    if (!d.id) d.id = 'c' + Date.now().toString(36);
    const i = saved.findIndex(x => x.id === d.id);
    if (i >= 0) saved[i] = d; else saved.push(d);
    persist(); draft = d; confirmDel = false; renderBuild();
    if (C()) C().refreshMoves();
    $('bMsg').textContent = 'Saved. It is now under "Your interventions" in Your moves.';
    if (thenTest) { testCfg.a = 'c:' + d.id; tab('test'); }
  }
  lab.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset && t.dataset.show) {
      const id = t.dataset.show, v = +t.value;
      const out = $(id + '_o');
      if (id === 'bTime') out.textContent = v + ' s';
      else if (id === 'bDur') out.textContent = durText(v);
      else if (id === 'bTeachS') out.textContent = v.toFixed(1);
      else { const l = M.LEVERS.find(x => 'lv_' + x.key === id); out.textContent = v === 0 ? 'none' : (v > 0 && l.min < 0 ? '+' : '') + v.toFixed(1); }
    }
    if (t.closest('#bForm') && t.id !== 'bJson') $('bJson').value = JSON.stringify(strip(readForm()));
  });
  lab.addEventListener('submit', e => { if (e.target.id === 'bForm') { e.preventDefault(); save(false); } });
  lab.addEventListener('change', e => {
    if (e.target.id === 'bEx' && e.target.value !== '') { draft = Object.assign(blank(), JSON.parse(JSON.stringify(M.EXAMPLES[+e.target.value]))); confirmDel = false; renderBuild(); $('bMsg').textContent = 'Example loaded. Adjust it, then save.'; }
    if (e.target.closest && e.target.closest('#paneTest')) readTestForm();
  });
  lab.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-close]')) { cancelRun(); lab.classList.remove('open'); return; }
    const ed = t.closest('[data-edit]');
    if (ed) { draft = JSON.parse(JSON.stringify(get(ed.dataset.edit))); confirmDel = false; renderBuild(); return; }
    if (t.id === 'bNew') { draft = blank(); confirmDel = false; renderBuild(); }
    else if (t.id === 'bSaveTest') save(true);
    else if (t.id === 'bDel') {
      if (!confirmDel) { confirmDel = true; t.textContent = 'Confirm delete'; return; }
      saved = saved.filter(x => x.id !== draft.id); persist(); draft = blank(); confirmDel = false; renderBuild(); if (C()) C().refreshMoves();
    } else if (t.id === 'bCopy') {
      const txt = $('bJson').value;
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => { $('bMsg').textContent = 'Copied.'; }, () => { $('bJson').select(); $('bMsg').textContent = 'Select the text and copy it.'; });
      else { $('bJson').select(); $('bMsg').textContent = 'Select the text and copy it.'; }
    } else if (t.id === 'bLoad') {
      try {
        const x = JSON.parse($('bJson').value);
        if (!x || typeof x !== 'object' || !x.levers) throw new Error('no levers');
        draft = Object.assign(blank(), x, { id: null }); renderBuild(); $('bMsg').textContent = 'Loaded. Save it to keep it.';
      } catch (err) { $('bMsg').textContent = 'That text is not an intervention. Copy it again from the Share box.'; }
    } else if (t.id === 'tRun') startRun();
    else if (t.id === 'tCancel') cancelRun();
  });

  // ---------- test ----------
  const testCfg = { a: '', b: '', students: 'all', when: 'escalate', mode: 'moment', window: 120, days: 1, precision: 'standard', background: 'none' };
  const PRECISION = { quick: { moment: 15, policy: 4 }, standard: { moment: 30, policy: 8 }, thorough: { moment: 60, policy: 16 } };
  function optionsFor(includeNothing) {
    const ind = Object.keys(M.ACTIONS), cls = Object.keys(M.CLASS_ACTIONS).filter(k => k !== 'gbg');
    return (includeNothing ? '<option value="">Doing nothing</option>' : '') +
      (saved.length ? '<optgroup label="Your interventions">' + saved.map(d => '<option value="c:' + d.id + '">' + esc(d.name) + (d.target === 'class' ? ' (class)' : '') + '</option>').join('') + '</optgroup>' : '') +
      '<optgroup label="Built-in moves">' + ind.map(k => '<option value="b:' + k + '">' + M.ACTIONS[k].label + '</option>').join('') + '</optgroup>' +
      '<optgroup label="Built-in whole-class moves">' + cls.map(k => '<option value="k:' + k + '">' + M.CLASS_ACTIONS[k].label + '</option>').join('') + '</optgroup>';
  }
  const sel = (html, v) => html.replace('value="' + v + '"', 'value="' + v + '" selected');
  function renderTestForm() {
    if (!testCfg.a) testCfg.a = saved.length ? 'c:' + saved[saved.length - 1].id : 'b:checkin';
    const t = testCfg;
    $('paneTest').innerHTML =
      '<p class="note">Each trial copies the classroom at a moment that meets your condition, gives the intervention in one copy and the comparison in the other, and follows both. The same classroom events happen in both copies, so the difference is down to what you did.</p>' +
      '<div class="testform">' +
      field('tA', 'Test', '<select id="tA">' + sel(optionsFor(false), t.a) + '</select>') +
      field('tB', 'Against', '<select id="tB">' + sel(optionsFor(true), t.b) + '</select>') +
      field('tWho', 'With', '<select id="tWho">' + sel('<option value="all">any student</option>' + M.ROSTER.map((r, i) => '<option value="' + i + '">' + r.name + '</option>').join(''), String(t.students)) + '</select>') +
      field('tWhen', 'Given', '<select id="tWhen">' + sel(Object.keys(M.CONDITIONS).map(k => '<option value="' + k + '">' + M.CONDITIONS[k].label.toLowerCase() + '</option>').join(''), t.when) + '</select>') +
      field('tMode', 'Test type', '<select id="tMode">' + sel('<option value="moment">One moment, then follow what happens</option><option value="policy">Every time it happens, over whole days</option>', t.mode) + '</select>') +
      (t.mode === 'moment'
        ? field('tWin', 'Follow for', '<select id="tWin">' + sel('<option value="60">1 minute</option><option value="120">2 minutes</option><option value="300">5 minutes</option>', String(t.window)) + '</select>')
        : field('tDays', 'Days', '<select id="tDays">' + sel('<option value="1">1 day</option><option value="3">3 days</option><option value="5">5 days (a week)</option><option value="10">10 days</option><option value="20">20 days (a month)</option>', String(t.days)) + '</select>')) +
      field('tBg', 'Rest of the teaching', '<select id="tBg">' + sel(Object.keys(M.POLICIES).map(k => '<option value="' + k + '">' + M.POLICIES[k].label + '</option>').join(''), t.background) + '</select>') +
      field('tPrec', 'Precision', '<select id="tPrec">' + sel('<option value="quick">Quick</option><option value="standard">Standard</option><option value="thorough">Thorough (slower)</option>', t.precision) + '</select>') +
      '</div><div class="actions"><button class="btn primary" type="button" id="tRun">Run test</button><button class="btn" type="button" id="tCancel" hidden>Cancel</button>' +
      '<div class="prog" aria-hidden="true"><i id="tBar"></i></div><span id="tMsg" class="muted" role="status"></span></div>' +
      '<div id="tOut">' + (lastResult ? lastResult : '') + '</div>';
  }
  const field = (id, label, control) => '<div class="tf"><label for="' + id + '">' + label + '</label>' + control + '</div>';
  function readTestForm() {
    const v = id => $(id) ? $(id).value : null, before = testCfg.mode;
    testCfg.a = v('tA'); testCfg.b = v('tB'); testCfg.students = v('tWho'); testCfg.when = v('tWhen'); testCfg.mode = v('tMode');
    if ($('tWin')) testCfg.window = +v('tWin'); if ($('tDays')) testCfg.days = +v('tDays');
    testCfg.background = v('tBg'); testCfg.precision = v('tPrec');
    if (testCfg.mode !== before) renderTestForm();
  }
  function spec(v) {
    if (!v) return null;
    const k = v.slice(2);
    if (v[0] === 'c') return get(k) ? { kind: 'custom', def: get(k) } : null;
    return { kind: 'builtin', key: k, cls: v[0] === 'k' };
  }
  const specName = v => !v ? 'doing nothing' : v[0] === 'c' ? (get(v.slice(2)) || { name: '?' }).name : v[0] === 'k' ? M.CLASS_ACTIONS[v.slice(2)].label : M.ACTIONS[v.slice(2)].label;

  let job = null, lastResult = '';
  function startRun() {
    readTestForm();
    if (testCfg.a === testCfg.b) { $('tMsg').textContent = 'Choose two different things to compare.'; return; }
    const cfg = {
      a: spec(testCfg.a), b: spec(testCfg.b), students: testCfg.students, when: testCfg.when, mode: testCfg.mode,
      window: testCfg.window, days: testCfg.days, learnSpeed: fast() ? 1 : undefined, background: testCfg.background,
      trials: PRECISION[testCfg.precision][testCfg.mode], seed: 4242
    };
    const label = { a: specName(testCfg.a), b: specName(testCfg.b) };
    job = { gen: M.runTest(cfg), cfg: cfg, label: label, t0: performance.now() };
    $('tRun').disabled = true; $('tCancel').hidden = false; $('tMsg').textContent = 'Running…'; $('tBar').style.width = '0';
    const tick = () => {
      if (!job) return;
      const until = performance.now() + 30;
      let x;
      while (performance.now() < until) {
        x = job.gen.next();
        if (x.done) { finish(x.value); return; }
      }
      if (x && x.value) $('tBar').style.width = Math.round(100 * Math.min(1, x.value.done)) + '%';
      setTimeout(tick, 0);
    };
    setTimeout(tick, 0);
  }
  function cancelRun() { if (!job) return; job = null; if ($('tRun')) { $('tRun').disabled = false; $('tCancel').hidden = true; $('tMsg').textContent = 'Cancelled.'; } }
  function finish(trials) {
    const j = job; job = null;
    $('tRun').disabled = false; $('tCancel').hidden = true; $('tBar').style.width = '100%';
    if (!trials.length) { $('tMsg').textContent = 'No moments matched that condition. Try another student or condition.'; return; }
    const secs = ((performance.now() - j.t0) / 1000).toFixed(1);
    $('tMsg').textContent = trials.length + ' trials in ' + secs + ' s.';
    lastResult = renderResults(M.summarise(trials, 7), j);
    $('tOut').innerHTML = lastResult;
  }

  // ---------- results ----------
  const unitOf = (m, mode) => typeof m.unit === 'object' ? m.unit[mode] : m.unit;
  const fast = () => { const c = document.getElementById('fastLearn'); return !!(c && c.checked); };
  const scaleOf = (m, mode) => m.learn && !fast() ? (mode === 'moment' ? 0.03 : 0.2) : typeof m.scale === 'object' ? m.scale[mode] : m.scale;
  function fmtVal(m, v, mode) {
    const u = unitOf(m, mode);
    if (!isFinite(v)) return '–';
    if (u === '%' || u === '% of trials') return Math.round(v) + '%';
    if (u === 's') return Math.round(v) + ' s';
    if (u === 'min per day') return v.toFixed(1) + ' min';
    if (u === 'per day') return v.toFixed(2);
    return (v >= 0 ? '+' : '') + v.toFixed(m.learn && Math.abs(v) < 1 ? 2 : 1);
  }
  function fmtDiff(m, v, mode, bare) {
    const u = unitOf(m, mode), sgn = v > 0 ? '+' : v < 0 ? '−' : '', a = Math.abs(v);
    const num = u === 'per day' || (m.learn && a < 1) ? a.toFixed(2) : a < 10 ? a.toFixed(1) : Math.round(a);
    if (bare) return sgn + num;
    return sgn + num + (u === '%' || u === '% of trials' ? ' pts' : u === 's' ? ' s' : u === 'min per day' ? ' min' : u === 'pts' ? ' pts' : '');
  }
  function verdict(m, v, mode) {
    if (!v) return ['none', '–'];
    const clear = (v.lo > 0 || v.hi < 0) && Math.abs(v.d) >= scaleOf(m, mode);
    if (!clear) return ['flat', 'No clear change'];
    return v.d * m.better > 0 ? ['good', 'Better'] : ['bad', 'Worse'];
  }
  function renderResults(S, j) {
    const mode = j.cfg.mode, A = j.label.a, B = j.label.b;
    const who = j.cfg.students === 'all' ? 'any student' : M.ROSTER[+j.cfg.students].name;
    const head = '<h3>' + esc(A) + ' compared with ' + esc(B) + '</h3><p class="note">' + esc(M.CONDITIONS[j.cfg.when].label) + ', with ' + who + '. ' +
      (mode === 'moment' ? 'Followed for ' + (j.cfg.window / 60) + ' min after each of ' + S.n + ' moments.' : 'Given every time over ' + j.cfg.days + ' day' + (j.cfg.days > 1 ? 's' : '') + ', in ' + S.n + ' repeat runs.') +
      ' Ranges are 90% ranges across trials.</p>';
    const rows = M.METRICS.map(m => ({ m: m, v: S.all[m.key] })).filter(r => r.v);
    const clear = rows.map(r => ({ r: r, vd: verdict(r.m, r.v, mode) })).filter(x => !x.r.m.detail && (x.vd[0] === 'good' || x.vd[0] === 'bad'))
      .sort((x, y) => Math.abs(y.r.v.d) / scaleOf(y.r.m, mode) - Math.abs(x.r.v.d) / scaleOf(x.r.m, mode));
    let summary = clear.length
      ? '<ul class="findings">' + clear.slice(0, 5).map(x => '<li class="' + x.vd[0] + '"><b>' + x.r.m.label + '</b> ' + fmtDiff(x.r.m, x.r.v.d, mode) +
          ' <span class="muted">(' + fmtDiff(x.r.m, x.r.v.lo, mode, true) + ' to ' + fmtDiff(x.r.m, x.r.v.hi, mode, true) + ')</span> ' + x.vd[1].toLowerCase() + (spread(S, x.r.m, mode)) + '</li>').join('') + '</ul>'
      : '<p>No clear difference on any measure. Either the two do much the same here, or the effect is too small to separate from chance at this precision.</p>';
    const table = (title, list) => '<h3>' + title + '</h3><div class="tablewrap"><table class="results"><thead><tr><th>Measure</th><th>' + esc(short(A)) + '</th><th>' + esc(short(B)) + '</th><th>Difference</th><th>90% range</th><th></th></tr></thead><tbody>' +
      list.map(r => { const vd = verdict(r.m, r.v, mode); return '<tr><td>' + r.m.label + '</td><td>' + fmtVal(r.m, r.v.a, mode) + '</td><td>' + fmtVal(r.m, r.v.b, mode) + '</td><td>' + fmtDiff(r.m, r.v.d, mode) +
        '</td><td class="muted">' + fmtDiff(r.m, r.v.lo, mode, true) + ' to ' + fmtDiff(r.m, r.v.hi, mode, true) + '</td><td><span class="chip ' + vd[0] + '">' + vd[1] + '</span></td></tr>'; }).join('') + '</tbody></table></div>';
    const now = rows.filter(r => !r.m.learn), learn = rows.filter(r => r.m.learn);
    const per = Object.keys(S.per).map(Number).filter(id => S.per[id].on && S.per[id].on.n);
    const pm = k => M.METRICS.find(m => m.key === k);
    const cell = (id, k) => { const v = S.per[id][k], m = pm(k); if (!v) return '<td>–</td>'; const vd = verdict(m, v, mode); return '<td class="' + (vd[0] === 'good' ? 'yes' : vd[0] === 'bad' ? 'no' : '') + '">' + fmtDiff(m, v.d, mode) + '</td>'; };
    const biggest = id => {
      const l = M.LEARN_KEYS.map(k => ({ k: k, v: S.per[id]['L.' + k] })).filter(x => x.v).sort((a, b) => Math.abs(b.v.d) - Math.abs(a.v.d))[0];
      if (!l || Math.abs(l.v.d) < 0.5) return '<td>–</td>';
      const good = l.v.d * (M.LEARN[l.k].good ? 1 : -1) > 0;
      return '<td class="' + (good ? 'yes' : 'no') + '">' + M.LEARN[l.k].label + ' ' + fmtDiff(pm('L.' + l.k), l.v.d, mode) + '</td>';
    };
    const perTable = per.length > 1 ? '<h3>Student by student</h3><div class="tablewrap"><table class="results"><thead><tr><th>Student</th><th>Trials</th><th>On-task</th><th>Agitation</th><th>Reached peak</th><th>Largest learning change</th></tr></thead><tbody>' +
      per.map(id => '<tr><td>' + M.ROSTER[id].name + '</td><td>' + S.per[id].on.n + '</td>' + cell(id, 'on') + cell(id, 'agi') + cell(id, 'peak') + biggest(id) + '</tr>').join('') + '</tbody></table></div>' : '';
    return head + '<h3>What changed</h3>' + summary + table('In the moment', now) + table('What students learn', learn) + perTable +
      '<p class="note">These results follow from the simulation\'s assumptions about why students behave as they do. They show what to expect if those assumptions hold, and are a way to rehearse reasoning about an intervention. They are not evidence that it works with real students. That needs data from a real classroom, for example a single-case design.</p>';
  }
  const short = s => s.length > 22 ? s.slice(0, 21) + '…' : s;
  function spread(S, m, mode) {
    const ids = Object.keys(S.per).map(Number).filter(id => S.per[id][m.key] && S.per[id][m.key].n >= 3);
    if (ids.length < 2) return '';
    const v = ids.map(id => ({ id: id, d: S.per[id][m.key].d })).sort((a, b) => (b.d - a.d) * m.better);
    const best = v[0], worst = v[v.length - 1], sc = scaleOf(m, mode);
    if (Math.abs(best.d - worst.d) < 2 * sc) return '';
    const opposite = worst.d * m.better < -sc;
    return '. Most for ' + M.ROSTER[best.id].name + (opposite ? ', the other way for ' + M.ROSTER[worst.id].name : ', least for ' + M.ROSTER[worst.id].name);
  }

  window.ClassroomLab = { list: () => saved.slice(), get: get, open: open };
  renderBuild();
  if (C()) C().refreshMoves();
})();
