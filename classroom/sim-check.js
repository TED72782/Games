/* Headless sanity check: node classroom/sim-check.js
 * Runs three scripted teachers through the session and prints outcomes. The model should
 * reward evidence-based practice: skilled > passive > reactive.
 */
const M = require('./model.js');

function esc(s) { return s.phase === 'agitation' || s.phase === 'accel' || s.phase === 'peak'; }

const policies = {
  passive() {},
  // Reprimands whatever is most disruptive, removes students who escalate.
  reactive(sim) {
    if (!sim.canAct()) return;
    const peak = sim.students.find(s => s.phase === 'peak');
    if (peak) return sim.act('office', peak.id);
    const worst = sim.students.filter(s => sim.t >= s.until.away && M.problemLevel(s) > 0.35)
      .sort((a, b) => M.problemLevel(b) - M.problemLevel(a))[0];
    if (worst && sim.t % 6 === 0) sim.act(worst.fn === 'tangible' && esc(worst) ? 'giveItem' : 'reprimand', worst.id);
  },
  // Antecedent strategies, high praise and OTR, function-matched responses.
  skilled(sim) {
    if (!sim.canAct()) return;
    const t = sim.t, act = sim.activity();
    if (t === 0) return sim.classAct('gbg');
    for (const seg of M.SCHEDULE) if (seg[0] === 'trans') {
      if (t === seg[1] - 45) return sim.classAct('precorrect');
      if (t === seg[1] - 30) return sim.classAct('warning');
    }
    const match = { attention: 'checkin', escape: 'help', tangible: 'firstThen', sensory: 'sensory' };
    const lost = sim.students.find(s => s.commOut && t >= s.until.away);
    if (lost) return sim.act('comm', lost.id);
    const reqr = sim.students.find(s => s.requesting);
    if (reqr) return sim.act(reqr.reqFn === 'escape' ? 'brk' : reqr.reqFn === 'attention' ? 'praise' : reqr.reqFn === 'tangible' ? 'giveItem' : 'sensory', reqr.id);
    const rough = sim.students.find(s => s.setting && !s.setting.good && !s.settingMet && t >= s.until.away && s.phase !== 'peak');
    if (rough && t > 5) return sim.act('checkin', rough.id);
    const hot = sim.students.find(s => (s.phase === 'accel' || s.phase === 'peak') && !s.inCalm && t >= s.until.away);
    if (hot) return sim.act('calmSpace', hot.id);
    const agi = sim.students.find(s => (s.phase === 'agitation' || s.phase === 'trigger') && !s.inCalm && t >= s.until.calm);
    if (agi) return sim.act(agi.fn === 'sensory' ? 'sensory' : agi.fn === 'escape' ? 'help' : agi.fn === 'tangible' ? 'firstThen' : 'checkin', agi.id);
    const deb = sim.students.find(s => s.needsDebrief && s.phase === 'recovery');
    if (deb) return sim.act('debrief', deb.id);
    if (act.led >= 0.5 && t % 15 === 0) return sim.classAct('otr');
    if (t % 10 === 5) {
      const off = sim.students.filter(s => s.fr[2] > 0.4 && !s.inCalm && t >= s.until.away)[0];
      if (off) return sim.act(off.fn === 'escape' ? 'help' : off.fn === 'tangible' && !off.firstThen ? 'firstThen' : off.fn === 'sensory' && t >= off.until.hp ? 'sensory' : 'prompt', off.id);
      const good = sim.students.filter(s => M.problemLevel(s) < 0.25 && t >= s.until.away && !s.inCalm)
        .sort((a, b) => (b.fn === 'attention' ? b.m : 0) - (a.fn === 'attention' ? a.m : 0) || b.m - a.m)[0];
      if (good) return sim.act('praise', good.id);
    }
  }
};

const seeds = [1, 2, 3];
for (const [name, policy] of Object.entries(policies)) {
  const acc = { on: 0, inc: 0, lost: 0, dH: 0, dAlt: 0, learned: 0, peer: 0, fr: 0 };
  const per = {}, learned = {};
  for (const seed of seeds) {
    const sim = new M.Sim({ seed });
    while (!sim.done) { policy(sim); sim.step(); }
    const r = sim.summary();
    r.students.forEach(st => { st.gained.forEach(k => { learned[k] = (learned[k] || 0) + 1; }); });
    acc.learned += r.learned; acc.peer += r.peerReinforced; acc.fr += r.friction; acc.on += r.onTask; acc.inc += r.incidents; acc.lost += r.lostMinutes;
    r.students.forEach(s => { acc.dH += s.dH / 8; acc.dAlt += s.dAlt / 8; (per[s.name] = per[s.name] || [0, 0]); per[s.name][0] += s.onTask; per[s.name][1] += s.incidents; });
  }
  const n = seeds.length;
  console.log(name.padEnd(9), 'on-task', (100 * acc.on / n).toFixed(0) + '%', '| peaks', (acc.inc / n).toFixed(1),
    '| student-min lost', (acc.lost / n).toFixed(1), '| habit', (acc.dH / n).toFixed(3), '| replacement', (acc.dAlt / n).toFixed(3),
    '| lesson learned', (100 * acc.learned / n).toFixed(0) + '%', '| peer laughs', (acc.peer / n).toFixed(1), '| friction', (acc.fr / n).toFixed(1));
  console.log('   ', Object.entries(per).map(([k, v]) => k + ' ' + (100 * v[0] / n).toFixed(0) + '%/' + (v[1] / n).toFixed(1)).join('  '));
  console.log('    newly learned per session:', Object.entries(learned).map(([k, v]) => k + ' ' + (v / n).toFixed(1)).join(', ') || 'nothing');
}

// Learning over a month of school days at the realistic learning speed.
// Run with: node classroom/sim-check.js long
if (process.argv[2] === 'long') {
console.log('\nOver 20 school days:');
for (const [name, policy] of Object.entries(policies)) {
  const first = {}; let carry = null, sim = null; const DAYS = 20;
  for (let d = 1; d <= DAYS; d++) {
    sim = new M.Sim({ seed: 100 + d, carry, day: d });
    while (!sim.done) { policy(sim); sim.step(); }
    sim.students.forEach(s => M.LEARN_KEYS.forEach(k => { const id = s.name + ':' + k; if (s.has[k] && !s.start[k + '_'] && first[id] == null && M.level(s, k) >= 0.5 && sim.day > 0 && !(d === 1 && s.start[k] >= 0.5)) first[id] = d; }));
    carry = sim.exportLearning();
  }
  const base = new M.Sim({ seed: 101 });
  const fresh = Object.entries(first).filter(([id]) => { const [n, k] = id.split(':'); return M.level(base.students.find(s => s.name === n), k) < 0.5; });
  const by = {}; fresh.forEach(([id, d]) => { const k = id.split(':')[1]; (by[k] = by[k] || []).push(d); });
  console.log(name.padEnd(9), Object.entries(by).map(([k, v]) => k + ': ' + v.length + ' students, first on day ' + Math.min(...v) + ', median day ' + v.sort((a, b) => a - b)[v.length >> 1]).join(' | ') || 'no new behaviors established');
}
}
