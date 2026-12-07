/* Classroom CA model. Pure logic, no DOM: runs in the browser and in Node (see sim-check.js).
 *
 * Each student is a 14x14 probabilistic cellular automaton with six cell states.
 * The automaton is an excitable medium (Greenberg & Hastings, 1978): agitation spreads
 * cell to cell, burns through to a refractory "recovery" state, and then resets. That
 * gives the seven-phase acting-out cycle (Colvin & Scott, 2015) as emergent behavior.
 * Desk neighbours exchange edge cells, which is the peer-influence channel.
 * One tick = one simulated second.
 */
(function (root) {
  'use strict';

  const N = 14, CELLS = N * N;
  const REG = 0, ENG = 1, OFF = 2, AGI = 3, ACT = 4, REC = 5;
  const STATE_NAMES = ['Regulated', 'Engaged', 'Off-task', 'Agitated', 'Acting out', 'Recovering'];

  // inst: counts as instructional time (on-task and missed instruction are measured only
  // there). rest: fatigue recovers. teach: how much lesson content the activity carries.
  const ACTIVITIES = {
    arrive: { name: 'Arrival', demand: 0.1, difficulty: 0.1, structure: 0.25, led: 0.3, noise: 0.3, peer: 1.2, still: 0.3, teach: 0, inst: false },
    meet: { name: 'Morning meeting', demand: 0.25, difficulty: 0.3, structure: 0.55, led: 0.9, noise: 0.2, peer: 0.9, still: 0.8, teach: 0.5, inst: true },
    whole: { name: 'Whole-group lesson', demand: 0.5, difficulty: 0.5, structure: 0.6, led: 1, noise: 0.12, peer: 0.6, still: 1, teach: 1, inst: true },
    seat: { name: 'Independent work', demand: 0.8, difficulty: 0.62, structure: 0.4, led: 0.25, noise: 0.08, peer: 0.8, still: 1, teach: 1, inst: true },
    group: { name: 'Partner work', demand: 0.6, difficulty: 0.5, structure: 0.45, led: 0.5, noise: 0.3, peer: 1.3, still: 0.6, teach: 0.9, inst: true },
    quiet: { name: 'Read-aloud', demand: 0.2, difficulty: 0.25, structure: 0.6, led: 1, noise: 0.08, peer: 0.5, still: 0.9, teach: 0.5, inst: true },
    specials: { name: 'Art', demand: 0.35, difficulty: 0.3, structure: 0.45, led: 0.4, noise: 0.3, peer: 1.1, still: 0.4, teach: 0.4, inst: true },
    close: { name: 'Closing circle', demand: 0.25, difficulty: 0.3, structure: 0.55, led: 0.9, noise: 0.2, peer: 0.9, still: 0.8, teach: 0.5, inst: true },
    trans: { name: 'Transition', demand: 0.2, difficulty: 0.2, structure: 0.12, led: 0.3, noise: 0.4, peer: 1.3, still: 0, teach: 0, inst: true },
    recess: { name: 'Recess', demand: 0, difficulty: 0, structure: 0.2, led: 0, noise: 0.3, peer: 1.4, still: 0, teach: 0, inst: false, rest: true },
    lunch: { name: 'Lunch', demand: 0, difficulty: 0, structure: 0.3, led: 0, noise: 0.45, peer: 1.3, still: 0.5, teach: 0, inst: false, rest: true },
    dismiss: { name: 'Pack up and dismissal', demand: 0.15, difficulty: 0.1, structure: 0.2, led: 0.3, noise: 0.4, peer: 1.3, still: 0, teach: 0, inst: false },
    move: { name: 'Movement break', demand: 0, difficulty: 0, structure: 0.5, led: 1, noise: 0.3, peer: 0.5, still: 0, teach: 0, inst: true }
  };
  // A full elementary school day, 8:30 to 3:00 (390 minutes). One tick is one second.
  const DAY_START = 8 * 3600 + 30 * 60;
  const PLAN = [
    ['arrive', 15, 'Arrival and unpacking'], ['meet', 15, 'Morning meeting'],
    ['whole', 20, 'Reading lesson'], ['trans', 2], ['seat', 25, 'Reading: independent work'], ['trans', 2], ['group', 20, 'Reading: partner work'], ['trans', 3],
    ['recess', 18, 'Morning recess'], ['trans', 3],
    ['whole', 20, 'Math lesson'], ['trans', 2], ['seat', 25, 'Math: independent work'], ['trans', 2], ['group', 18, 'Math: partner games'], ['trans', 5],
    ['lunch', 30, 'Lunch'], ['recess', 20, 'Lunch recess'], ['trans', 5],
    ['quiet', 15, 'Read-aloud'], ['specials', 40, 'Art'], ['trans', 3],
    ['whole', 20, 'Science lesson'], ['trans', 2], ['seat', 25, 'Writing: independent work'], ['trans', 2], ['group', 18, 'Centers with a partner'],
    ['close', 10, 'Closing circle'], ['dismiss', 5, 'Pack up and dismissal']
  ];
  const SCHEDULE = [];
  { let t = 0; for (const p of PLAN) { SCHEDULE.push([p[0], t, t + p[1] * 60, p[2] || 'Transition']); t += p[1] * 60; } }
  const SESSION_LEN = SCHEDULE[SCHEDULE.length - 1][2];
  const clock = t => { const x = DAY_START + Math.floor(t), h = Math.floor(x / 3600) % 24, m = Math.floor(x / 60) % 60; return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0'); };

  const FUNCTIONS = {
    attention: 'Attention', escape: 'Escape from task', tangible: 'Access to item', sensory: 'Sensory'
  };

  // Fictional students. Eligibility categories follow IDEA; the mix leans toward the
  // categories most often served in separate classes. Function of behavior is hidden
  // from the trainee unless they turn on "Show functions".
  const ROSTER = [
    { name: 'Maya', age: 9, elig: 'Autism',
      lr: { direct: 0.9, social: 0.8, env: 1.4, pos: 1.0, neg: 1.0, retain: 1.3 },
      strengths: 'Strong visual learner. Knows every line of the city rail map.',
      supports: 'Noise-reducing headphones, visual schedule, warning before changes.',
      fn: 'sensory', seek: false, h: 0.6, alt: 0.25,
      tr: { attn: 0.6, react: 0.7, sens: 0.95, social: 0.2, skill: 0.6, recov: 0.4, predict: 0.9, loud: 1 },
      beh: { on: 'working steadily', off: 'staring at the ceiling lights', agi: 'covering ears, humming', acc: 'rocking hard, pushing materials away', peak: 'screaming, dropped to the floor', rec: 'quiet, curled in the chair', req: 'pointing to the headphones' },
      ants: ['A chair scrapes loudly across the floor', 'Hallway noise as another class passes', 'The projector fan starts to whine'] },
    { name: 'Deshawn', age: 10, elig: 'Emotional disturbance',
      lr: { direct: 1.2, social: 1.0, env: 0.9, pos: 0.9, neg: 1.3, retain: 1.0 },
      strengths: 'Quick with mental math. Classmates follow his lead.',
      supports: 'Break card, shortened writing tasks, daily check-in.',
      fn: 'escape', h: 0.7, alt: 0.2,
      tr: { attn: 0.6, react: 0.9, sens: 0.3, social: 0.6, skill: 0.45, recov: 0.35, predict: 0.3, loud: 1 },
      beh: { on: 'working, pencil moving', off: 'head down on the desk', agi: 'muttering "this is stupid", pressing hard on the pencil', acc: 'arguing, refusing loudly', peak: 'threw the worksheet, kicking the desk', rec: 'slumped, not talking', req: 'holding up the break card' },
      ants: ['Reaches the written-response part of the task', 'Told to redo a messy answer', 'Gets a problem wrong in front of a peer'] },
    { name: 'Lucas', age: 9, elig: 'Other health impairment (ADHD)',
      lr: { direct: 1.3, social: 1.2, env: 0.9, pos: 1.1, neg: 1.1, retain: 0.7 },
      strengths: 'Vivid storyteller. Curious about everything.',
      supports: 'Seat near instruction, frequent feedback, movement jobs.',
      fn: 'attention', h: 0.6, alt: 0.3,
      tr: { attn: 0.25, react: 0.45, sens: 0.3, social: 0.8, skill: 0.6, recov: 0.8, predict: 0.2, loud: 1 },
      beh: { on: 'working, a bit wiggly', off: 'turned around, chatting', agi: 'calling out, half out of the seat', acc: 'louder jokes aimed at the teacher', peak: 'running around the room, shouting', rec: 'back in the seat, subdued', req: 'hand raised, waving' },
      ants: ['Teacher has been helping another student for a while', 'Teacher praises a classmate', 'Hand was up and nobody came'] },
    { name: 'Aaliyah', age: 10, elig: 'Specific learning disability (reading)',
      lr: { direct: 1.0, social: 0.9, env: 1.2, pos: 1.1, neg: 1.2, retain: 1.1 },
      strengths: 'Persistent. Detailed, expressive artist.',
      supports: 'Text read aloud, reduced reading load, extra time.',
      fn: 'escape', h: 0.5, alt: 0.35,
      tr: { attn: 0.6, react: 0.25, sens: 0.2, social: 0.5, skill: 0.3, recov: 0.7, predict: 0.3, loud: 0.4 },
      beh: { on: 'working slowly and carefully', off: 'doodling in the margin', agi: 'erasing hard, sighing, asking for the bathroom', acc: 'pushes the book away: "I can\'t"', peak: 'crying, ripped the page', rec: 'wiping eyes, looking down', req: 'quietly asking for help' },
      ants: ['Hits a dense paragraph of text', 'Asked to read a sentence aloud', 'Sees the neighbour is two pages ahead'] },
    { name: 'Mateo', age: 8, elig: 'Intellectual disability',
      lr: { direct: 0.8, social: 1.3, env: 1.0, pos: 1.0, neg: 1.0, retain: 1.2 },
      strengths: 'Warm and helpful. Remembers everyone\'s birthday.',
      supports: 'Picture cues, hands-on materials, peer buddy.',
      fn: 'attention', h: 0.55, alt: 0.25,
      tr: { attn: 0.4, react: 0.5, sens: 0.3, social: 0.9, skill: 0.3, recov: 0.7, predict: 0.5, loud: 0.9 },
      beh: { on: 'working with the counters', off: 'watching classmates', agi: 'loud vocalising, reaching toward neighbours', acc: 'out of the seat, pulling a peer\'s arm', peak: 'yelling, sweeping things off the desk', rec: 'sitting quietly, watching the teacher', req: 'tapping the "talk to me" card' },
      ants: ['Classmates are laughing together without him', 'Teacher walks past without stopping', 'Finishes a step and nobody notices'] },
    { name: 'Priya', age: 9, elig: 'Autism',
      lr: { direct: 1.1, social: 0.8, env: 1.3, pos: 1.0, neg: 1.0, retain: 1.4 },
      strengths: 'Remarkable memory. Expert on animals.',
      supports: 'First-then board, picture exchange cards, visual timer.',
      fn: 'tangible', h: 0.65, alt: 0.25, item: 'animal figurines',
      tr: { attn: 0.55, react: 0.65, sens: 0.6, social: 0.3, skill: 0.55, recov: 0.5, predict: 0.95, loud: 1 },
      beh: { on: 'working through the page', off: 'lining up erasers', agi: 'repeating "animals, animals", whining', acc: 'reaching for the shelf, crying', peak: 'on the floor, screaming and kicking', rec: 'quiet, holding her sleeve', req: 'handing over the "I want" picture card' },
      ants: ['Notices the animal figurines on the shelf', 'A classmate walks by holding a toy', 'The timer for her earned time ended'] },
    { name: 'Jordan', age: 10, elig: 'Emotional disturbance (anxiety)',
      lr: { direct: 0.9, social: 0.9, env: 1.1, pos: 0.9, neg: 1.3, retain: 1.1 },
      strengths: 'Thoughtful writer. Notices how others feel.',
      supports: 'Private feedback, "I need a minute" card, no cold-calling.',
      fn: 'escape', h: 0.55, alt: 0.2,
      tr: { attn: 0.65, react: 0.55, sens: 0.5, social: 0.4, skill: 0.5, recov: 0.3, predict: 0.6, loud: 0.15 },
      beh: { on: 'writing quietly', off: 'hood up, staring at the desk', agi: 'picking at a sleeve, breathing fast', acc: 'whispering "I can\'t do this", chair pushed back', peak: 'in tears, heading for the door', rec: 'hood up, very still', req: 'sliding the "I need a minute" card forward' },
      ants: ['Expects to be called on next', 'Partner asks to see the unfinished work', 'Sees a low mark on a returned paper'] },
    { name: 'Sam', age: 8, elig: 'Other health impairment and speech-language impairment',
      lr: { direct: 1.1, social: 1.1, env: 1.0, pos: 1.2, neg: 0.9, retain: 0.9 },
      strengths: 'Builds anything. Kind to younger students.',
      supports: 'Wobble cushion, movement breaks, communication board.',
      fn: 'sensory', seek: true, h: 0.5, alt: 0.3,
      tr: { attn: 0.35, react: 0.35, sens: 0.3, social: 0.6, skill: 0.5, recov: 0.8, predict: 0.3, loud: 0.8 },
      beh: { on: 'working, feet tapping', off: 'tipping the chair back', agi: 'drumming on the desk, up and wandering', acc: 'spinning, bumping into furniture', peak: 'climbing on the chair, crashing into things', rec: 'sitting, catching breath', req: 'pointing to the wobble cushion' },
      ants: ['Has been sitting still for a long stretch', 'Wobble cushion is out of reach', 'Recess was indoors today'] }
  ];

  // Second function, communication profile. Real behavior often serves more than one
  // purpose, and which one is in play shifts with the context (Beavers, Iwata & Lerman,
  // 2013). w2 is how strongly the second function pulls relative to the first.
  const EXTRA = [
    { fn2: 'escape', w2: 0.5, req2: 'signing "break" with both hands', ants2: ['Asked to write a full sentence'],
      comm: { label: 'Few spoken words. Points, gestures and a few signs.', verbal: 0.5, tool: null } },
    { fn2: 'attention', w2: 0.55, req2: 'calling "can you look at this?"', ants2: ['Classmates are watching to see what he does next'],
      comm: { label: 'Speaks fluently.', verbal: 1, tool: null } },
    { fn2: 'sensory', w2: 0.4, seek: true, req2: 'asking to stand up and stretch', ants2: ['Has been sitting still for a long stretch'],
      comm: { label: 'Speaks fluently, often before thinking.', verbal: 1, tool: null } },
    { fn2: 'attention', w2: 0.4, req2: 'asking "is this right?"', ants2: ['Finishes a hard line and nobody notices'],
      comm: { label: 'Speaks fluently. Reading and writing are the hard part.', verbal: 0.9, tool: null } },
    { fn2: 'tangible', w2: 0.4, item: 'the counting bears', req2: 'holding up the picture of the bears', ants2: ['The counting bears get put away'],
      comm: { label: 'Short phrases, backed up with picture cards.', verbal: 0.55, tool: 'picture cards' } },
    { fn2: 'sensory', w2: 0.5, req2: 'pressing her hands over her ears and looking at you', ants2: ['The room gets loud all at once'],
      comm: { label: 'Mostly non-speaking. Uses a picture exchange book.', verbal: 0.45, tool: 'picture book' } },
    { fn2: 'sensory', w2: 0.4, req2: 'pulling the hood up and pointing to the quiet corner', ants2: ['Several people are talking at once nearby'],
      comm: { label: 'Speaks well when calm. Goes silent when anxious, so early signs are easy to miss.', verbal: 1, tool: null, quiet: true } },
    { fn2: 'attention', w2: 0.5, req2: 'tapping your arm and pointing to his work', ants2: ['Built something and nobody looked'],
      comm: { label: 'Speech is hard to understand. Uses a communication board.', verbal: 0.65, tool: 'communication board' } }
  ];
  ROSTER.forEach((r, i) => Object.assign(r, EXTRA[i]));

  // Relationships between particular students: 1 friends, -1 friction. For friction, the
  // third entry is what tends to happen and who is on the receiving end.
  const RELATIONS = [
    { a: 2, b: 4, v: 1 }, { a: 1, b: 2, v: 1 }, { a: 3, b: 6, v: 1 },
    { a: 1, b: 6, v: -1, victim: 6, text: 'Deshawn makes a comment about Jordan\'s work' },
    { a: 7, b: 0, v: -1, victim: 0, text: 'Sam is drumming and bumping the desk right beside Maya' },
    { a: 4, b: 5, v: -1, victim: 5, text: 'Mateo reaches over and touches Priya\'s things' }
  ];
  const FRICTION = RELATIONS.filter(x => x.v < 0);
  const REL = ROSTER.map(() => ROSTER.map(() => 0));
  RELATIONS.forEach(r => { REL[r.a][r.b] = REL[r.b][r.a] = r.v; });

  // Setting events: things that happened before school and change the whole day
  // (Horner, Day & Day, 1997). The trainee sees only the clue at arrival.
  const SETTING = {
    sleep: { label: 'Slept badly', clue: 'yawning, slow to unpack', fatigue: 0.4, react: 0.1, attn: -0.12, base: 0.03 },
    meds: { label: 'Missed morning medication', clue: 'far more restless than usual from the first minute', attn: -0.2, react: 0.15, base: 0.02, only: /Other health/ },
    home: { label: 'Rough morning at home', clue: 'came in silent and would not look up', react: 0.15, recov: -0.1, base: 0.09, rapport: -0.08 },
    hungry: { label: 'Skipped breakfast', clue: 'asking when lunch is, head on arms', fatigue: 0.25, react: 0.12, attn: -0.08, base: 0.04 },
    bus: { label: 'Trouble on the bus', clue: 'came in arguing, bag shoved under the desk', react: 0.1, base: 0.06, pulse: 0.3 },
    good: { label: 'A good morning', clue: 'came in smiling and chatty', react: -0.1, base: -0.03, rapport: 0.05, good: true }
  };
  // Lunch is eaten in the cafeteria, at two tables in the usual seating order. Recess is on
  // the playground, where students choose an area. Whoever shares an area is a neighbour
  // for peer influence, so the playground has its own "seating plan".
  const ZONES = {
    climb: { name: 'climbing frame', x: 0, y: -0.2, slots: [[0, 0], [0.62, 0]] },
    swings: { name: 'swings', x: 2.68, y: -0.2, slots: [[0, 0], [0.62, 0]] },
    ball: { name: 'ball game', x: 0.75, y: 0.56, slots: [[0, 0], [0.62, 0], [1.24, 0], [1.86, 0]] },
    quiet: { name: 'bench under the tree', x: 0, y: 1.18, slots: [[0, 0], [0.62, 0]] },
    sand: { name: 'sandbox', x: 2.68, y: 1.18, slots: [[0, 0], [0.62, 0]] }
  };
  const PLAY = [
    { quiet: 5, sand: 2, swings: 2 }, { ball: 6, climb: 1 }, { ball: 4, climb: 3 }, { quiet: 3, swings: 3, sand: 2 },
    { ball: 3, sand: 3, climb: 1 }, { sand: 5, swings: 2 }, { quiet: 4, swings: 2 }, { climb: 5, swings: 3, ball: 1 }
  ];
  const SCENE_ANTS = {
    cafeteria: [['A tray crashes to the floor nearby', 0.35], ['Another class comes in and the noise swells', 0.3], ['Does not like what is on the tray', 0], ['A classmate reaches over and takes some food', 0]],
    playground: [['Lost a turn in the game', 0], ['A classmate would not give up their spot', 0], ['Was told "you can\'t play"', 0], ['A ball bounces past, close to the face', 0.15]]
  };
  const fnW = (s, kind) => s.fn === kind ? 1 : s.fn2 === kind ? s.w2 : 0;
  const mKey = (s, kind) => s.fn === kind ? 'm' : 'm2';

  // Individual interventions: label, how long the teacher is occupied (seconds).
  const ACTIONS = {
    praise: { label: 'Specific praise', dur: 3, group: 'reinforce' },
    firstThen: { label: 'First-then card', dur: 6, group: 'reinforce' },
    prompt: { label: 'Quiet redirect', dur: 3, group: 'prevent' },
    help: { label: 'Help with task', dur: 15, group: 'prevent' },
    choice: { label: 'Offer a choice', dur: 6, group: 'prevent' },
    sensory: { label: 'Sensory support', dur: 6, group: 'prevent' },
    comm: { label: 'Communication support', dur: 6, group: 'prevent' },
    checkin: { label: 'Calm check-in', dur: 8, group: 'deescalate' },
    brk: { label: 'Give a break', dur: 5, group: 'deescalate' },
    calmSpace: { label: 'Calm space', dur: 8, group: 'deescalate' },
    debrief: { label: 'Debrief', dur: 20, group: 'deescalate' },
    ignore: { label: 'Planned ignoring', dur: 1, group: 'react' },
    reprimand: { label: 'Reprimand', dur: 3, group: 'react' },
    giveItem: { label: 'Hand over item', dur: 4, group: 'react' },
    office: { label: 'Send to office', dur: 10, group: 'react' }
  };
  const CLASS_ACTIONS = {
    otr: { label: 'Ask the class', dur: 2 },
    precorrect: { label: 'Precorrect', dur: 10 },
    warning: { label: 'Transition warning', dur: 6 },
    quiet: { label: 'Lower noise and lights', dur: 5 },
    gbg: { label: 'Group contingency', dur: 20 },
    move: { label: 'Movement break', dur: 5 }
  };

  // Learnable behaviors. Each has a strength from 0 to 1; a student "has" one at 0.5 and
  // loses it below 0.35. Strength moves through direct consequences (operant learning),
  // watching what happens to desk neighbours (vicarious learning; Bandura, 1977; Kazdin,
  // 1973) and the conditions in the room. 'ask' and 'actout' are stored as s.alt and s.h.
  const LEARN = {
    ask: { label: 'Asks for what they need', good: true },
    selfcalm: { label: 'Calms self down', good: true },
    persist: { label: 'Sticks with hard work', good: true },
    helper: { label: 'Supports classmates', good: true },
    flex: { label: 'Handles changes', good: true },
    actout: { label: 'Acts out to get needs met', good: false },
    avoid: { label: 'Gives up or avoids work', good: false },
    copy: { label: 'Copies disruptive classmates', good: false },
    defy: { label: 'Pushes back at adults', good: false },
    depend: { label: 'Waits for an adult before starting', good: false }
  };
  const LEARN_KEYS = Object.keys(LEARN);
  // How fast a behavior changes is not a constant. It is the product of
  //   - the student's own learning profile (s.lr): sensitivity to direct consequences, to
  //     watching peers, to room conditions; how readily helpful vs unhelpful behaviors
  //     take hold; and how well established behaviors are retained;
  //   - the state of the student's automaton at that moment (s.recept, s.vuln), computed
  //     from the cell mix and how consolidated the engaged cells are;
  //   - rapport with the teacher and fatigue.
  const ROUTE_LABEL = { direct: 'what the teacher does', social: 'watching classmates', env: 'the conditions in the room' };
  // How much one 20-minute block moves a behavior. At 1 a behavior can become established
  // in a single block, which is useful for demonstration and far faster than life (it was
  // set for a 20-minute block; a day is now about twenty times longer). The
  // default puts a new behavior about two to four weeks of consistent daily teaching away,
  // in line with acquisition in functional communication training (often 5 to 20 sessions)
  // and the weeks-to-months range for habits (Lally et al., 2010). It is still an estimate.
  const LEARN_SPEED = 0.0023;
  function level(s, k) { return k === 'ask' ? s.alt : k === 'actout' ? s.h : s.L[k]; }

  const SIDES = ['L', 'R', 'U', 'D'];
  const NO_MODS = Object.freeze({ noise: 1, demand: 1, gap: 0, prox: 0, peers: 1, predict: 0, calm: 0, engage: 0, choice: 0, item: 0, sensory: 0 });
  const CE = new Uint8Array([0, 1, 0, 0, 0, 0, 0]), CO = new Uint8Array([0, 0, 1, 0, 0, 0, 0]), CA = new Uint8Array([0, 0, 0, 1, 2, 0, 0]);
  function rng32(seed) {
    let a = seed | 0;
    const f = function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.state = () => a;
    return f;
  }
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;

  function Sim(opts) {
    opts = opts || {};
    this.seed = opts.seed || 1;
    this.rand = rng32(this.seed);
    this.erand = rng32((this.seed * 7919 + 13) >>> 0);   // classroom events, kept apart so test branches share them
    this.t = Math.max(0, Math.min(SESSION_LEN - 1, opts.start || 0));
    this.t0 = this.t;
    this.day = opts.day || 1;
    this.learnSpeed = opts.learnSpeed == null ? LEARN_SPEED : opts.learnSpeed;
    this.learnEvents = [];
    this.done = false;
    this.students = ROSTER.map((r, i) => {
      const s = {
        id: i, def: r, name: r.name, fn: r.fn, fn2: r.fn2, w2: r.w2, tr: Object.assign({}, r.tr),
        cells: new Uint8Array(CELLS), next: new Uint8Array(CELLS), pad: new Uint8Array((N + 2) * (N + 2)).fill(6),
        fr: [0.6, 0.3, 0.1, 0, 0, 0], raw: [0, 0, 0, 0, 0, 0],
        h: r.h, h0: r.h, alt: r.alt, alt0: r.alt,
        m: 0.15, m2: 0.1, need: 0.15, lead: r.fn, reqFn: r.fn, base: 0, setting: null, settingMet: false, settingKnown: false,
        commOut: false, zone: null, spot: null, spent: 0, reqAfter: 0, reqMissed: 0, know: 0, acad: 0, chal: 0.3, audience: 0, lastLaugh: -9999, pulse: 0, burst: 0, fatigue: 0, rapport: 0.5, stress: 0,
        phase: 'calm', lastEsc: -9999, lastPeak: -9999, lastSaid: -9999, lastRec: -9999, incidents: 0, needsDebrief: false,
        lastA: null, lastATime: -9999, behavior: r.beh.on,
        until: { scaffold: 0, choice: 0, hp: 0, calm: 0, ignore: 0, brk: 0, away: 0, item: 0, noAud: 0 },
        inCalm: false, calmSince: 0, firstThen: null, requesting: 0,
        onSum: 0, ticks: 0, lostTicks: 0, hypothesis: null,
        nb: { L: null, R: null, U: null, D: null }, nbRel: { L: 0, R: 0, U: 0, D: 0 },
        L: { selfcalm: 0.15 + 0.2 * r.tr.recov * (1 - r.tr.react), persist: 0.15 + 0.25 * r.tr.attn, helper: 0.1 + 0.2 * r.tr.social,
          flex: 0.1 + 0.35 * (1 - r.tr.predict), avoid: 0.15 + 0.2 * (1 - r.tr.skill), copy: 0.1 + 0.25 * r.tr.social,
          defy: 0.1 + 0.2 * r.tr.react, depend: 0.12 },
        has: {}, why: {}, start: {}, gained: [], lost: [],
        laughAt: -1, laughT: 0, botherAt: -1, botherT: 0, annoyedBy: -1, unheard: false, selfCalmUntil: 0, lastSelf: -9999, helpingUntil: 0, helpingDir: 0, waiting: false, copyOf: null,
        transStart: -9999, transBad: false, gap: 0, prox: 0, lastSettle: -9999,
        lr: {}, coh: 0.5, recept: 1, vuln: 1,
        mods: [], peerOut: 1, predictMod: 0, modExcused: false,
        // the day's data sheet: counts, durations, and on-task by activity
        dEp: 0, dEpStart: -1, dEscT: 0, dDur: [], dOffT: 0, dReq: 0, dHon: 0, dMiss: 0, dLaugh: 0, dBother: 0, dAnt: [],
        dSegOn: SCHEDULE.map(() => 0), dSegN: SCHEDULE.map(() => 0)
      };
      // Individual learning profile, with some variation from one class to the next.
      for (const k in r.lr) s.lr[k] = r.lr[k] * (0.85 + 0.3 * this.rand());
      const carry = opts.carry && opts.carry[i];
      if (carry) { s.h = carry.h; s.alt = carry.alt; Object.assign(s.L, carry.L); if (carry.lr) Object.assign(s.lr, carry.lr); s.h0 = s.h; s.alt0 = s.alt;
        if (carry.skill != null) s.tr.skill = carry.skill; s.acad = carry.acad || 0; }
      // How the day started, before anyone walked through the door.
      const u = this.rand(), u2 = this.rand();
      let ev = null;
      if (opts.settings === false) ev = null;
      else if (opts.setting && opts.setting[i] !== undefined) ev = opts.setting[i];
      else if (u < 0.24) { const pool = Object.keys(SETTING).filter(k => !SETTING[k].good && (!SETTING[k].only || SETTING[k].only.test(r.elig))); ev = pool[Math.floor(u2 * pool.length)]; }
      else if (u > 0.9) ev = 'good';
      if (ev && SETTING[ev]) {
        const e = SETTING[ev]; s.setting = Object.assign({ key: ev }, e);
        s.tr.react = clamp(s.tr.react + (e.react || 0), 0.05, 1); s.tr.attn = clamp(s.tr.attn + (e.attn || 0), 0.05, 1); s.tr.recov = clamp(s.tr.recov + (e.recov || 0), 0.05, 1);
        s.base = e.base || 0; s.fatigue = e.fatigue || 0; s.rapport = clamp(s.rapport + (e.rapport || 0), 0, 1); s.pulse = e.pulse || 0;
      }
      LEARN_KEYS.forEach(k => { s.start[k] = level(s, k); s.has[k] = level(s, k) >= 0.5; });
      for (let k = 0; k < CELLS; k++) s.cells[k] = this.rand() < 0.55 ? ENG : (this.rand() < 0.75 ? REG : OFF);
      return s;
    });
    this.seats = this.students.map((s, i) => i);        // seat index -> student id
    this.teacher = { x: 1.5, y: -0.95, tx: 1.5, ty: -0.95, busyUntil: 0, withId: null, doing: '' };
    this.para = { id: null, since: 0, warned: false };
    this.flags = { precorrect: 0, warning: 0, quiet: 0, gbg: false, moveUntil: 0 };
    this.otrPulse = 0;
    this.noise = 0.1; this.spike = 0;
    this.segI = SCHEDULE.findIndex(g => this.t < g[2]);
    this.actKey = SCHEDULE[this.segI][0]; this.label = SCHEDULE[this.segI][3];
    this.onSum = 0; this.instTicks = 0;
    this.log = [];      // {t, kind:'action'|'event'|'obs', sid, text, tone, coach}
    this.abc = [];      // {t, sid, a, b, c}
    this.history = [];  // class on-task per tick
    this.stats = { praise: 0, reprimand: 0, otr: 0, ledTicks: 0, incidents: 0, lostTicks: 0,
      reinforcedProblem: 0, reinforcedAppropriate: 0, honored: 0, missed: 0, removals: 0, peerReinforced: 0, friction: 0 };
    this.enterScene(true);
    for (const s of this.students) if (s.setting) this.note('obs', s.id, s.name + ' this morning: ' + s.setting.clue + '.', s.setting.good ? 'good' : 'ok',
      s.setting.good ? '' : 'Something happened before school. An early, quiet check-in can take the edge off a hard start.');
  }

  Sim.prototype.seatOf = function (id) { return this.seats.indexOf(id); };
  Sim.prototype.scene = function () { return this.actKey === 'lunch' ? 'cafeteria' : this.actKey === 'recess' ? 'playground' : 'room'; };
  Sim.prototype.seatPos = function (id) {
    const s = this.students[id], sc = this.scene();
    if (sc === 'playground' && s.spot) return s.spot;
    const k = this.seatOf(id), p = { x: k % 4, y: Math.floor(k / 4) };
    if (sc === 'cafeteria') { p.x = 0.15 + p.x * 0.9; p.y = 0.16 + p.y * 0.82; }
    return p;
  };
  Sim.prototype.wireSeats = function () {
    if (this.scene() === 'playground') {
      for (const s of this.students) {
        const mates = this.students.filter(o => o !== s && o.zone === s.zone && s.zone);
        SIDES.forEach((side, q) => { s.nb[side] = mates[q] || null; s.nbRel[side] = mates[q] ? REL[s.id][mates[q].id] : 0; });
      }
      return;
    }
    for (let k = 0; k < 8; k++) {
      const s = this.students[this.seats[k]], c = k % 4, r = Math.floor(k / 4);
      s.nb.L = c > 0 ? this.students[this.seats[k - 1]] : null;
      s.nb.R = c < 3 ? this.students[this.seats[k + 1]] : null;
      s.nb.U = r > 0 ? this.students[this.seats[k - 4]] : null;
      s.nb.D = r < 1 ? this.students[this.seats[k + 4]] : null;
      for (const side of SIDES) s.nbRel[side] = s.nb[side] ? REL[s.id][s.nb[side].id] : 0;
    }
  };
  function placeIn(sim, s, zone) {
    const Z = ZONES[zone], taken = sim.students.filter(o => o !== s && o.zone === zone).map(o => o.slot);
    const k = Z.slots.findIndex((x, i) => taken.indexOf(i) < 0);
    if (k < 0) return false;
    s.zone = zone; s.slot = k; s.spot = { x: Z.x + Z.slots[k][0], y: Z.y + Z.slots[k][1] };
    return true;
  }
  // Called whenever the activity changes: moves the class between classroom, cafeteria
  // and playground and works out who is beside whom there.
  Sim.prototype.enterScene = function (silent) {
    const sc = this.scene();
    for (const s of this.students) { s.zone = null; s.spot = null; s.slot = -1; }
    if (sc === 'playground') {
      const order = this.students.slice().sort((a, b) => a.id - b.id).map(s => [this.rand(), s]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
      for (const s of order) {
        const w = Object.keys(ZONES).map(z => {
          const there = this.students.filter(o => o.zone === z);
          if (there.length >= ZONES[z].slots.length) return 0;
          let v = (PLAY[s.id][z] || 0.3);
          there.forEach(o => { v *= REL[s.id][o.id] > 0 ? 2.5 : REL[s.id][o.id] < 0 ? 0.4 : 1; });
          return v;
        });
        let u = this.rand() * w.reduce((a, b) => a + b, 0), k = 0;
        while (k < w.length - 1 && (u -= w[k]) > 0) k++;
        placeIn(this, s, Object.keys(ZONES)[k]);
      }
    }
    this.wireSeats();
    if (sc !== this.lastScene) {
      const T = this.teacher; T.x = T.tx = 1.5; T.y = T.ty = -0.95; T.withId = null;
      if (!silent && sc === 'cafeteria') this.note('event', null, 'The class walks to the cafeteria.', 'ok', 'Loud, crowded and loosely structured: the hardest room in the building for students who are sensitive to noise. The quiet table on the right is your calm space here. Seating is the same as in class, so friction between neighbours comes along.');
      if (!silent && sc === 'playground') this.note('event', null, 'The class goes out to the playground.', 'ok', 'Students choose where to play. Watch who ends up together and who is alone. Drag a student onto another play area to redirect them. Recess restores energy, and it is where peer trouble often starts.');
      if (!silent && sc === 'room' && this.lastScene) this.note('event', null, 'The class is back in the classroom.', 'ok');
    }
    this.lastScene = sc;
  };
  Sim.prototype.moveToZone = function (id, zone) {
    const s = this.students[id], T = this.teacher;
    if (this.scene() !== 'playground' || !ZONES[zone] || !s) return { ok: false, msg: 'That only works on the playground.' };
    if (this.t < T.busyUntil) return { ok: false, msg: 'You are still busy (' + T.doing + ').' };
    if (s.inCalm || this.t < s.until.away) return { ok: false, msg: s.name + ' is not on the playground.' };
    if (s.zone === zone) return { ok: false, msg: s.name + ' is already there.' };
    const from = s.zone, slot = s.slot, spot = s.spot, hot = s.phase === 'accel' || s.phase === 'peak';
    s.zone = null;
    if (!placeIn(this, s, zone)) { s.zone = from; s.slot = slot; s.spot = spot; return { ok: false, msg: 'The ' + ZONES[zone].name + ' is full.' }; }
    this.wireSeats();
    T.busyUntil = this.t + 5; T.doing = 'Redirecting ' + s.name; T.tx = s.spot.x + 0.45; T.ty = s.spot.y + 0.1; T.withId = id;
    const foe = SIDES.some(k => s.nbRel[k] < 0), friend = SIDES.some(k => s.nbRel[k] > 0), alone = !SIDES.some(k => s.nb[k]);
    if (hot) s.pulse += 0.15;
    const tone = hot || foe ? 'warn' : 'good';
    this.note('action', id, 'Redirected ' + s.name + ' to the ' + ZONES[zone].name + '.', tone,
      hot ? 'Moving a student who is already escalating is a demand. Give space first.'
        : foe ? s.name + ' is now beside a classmate they clash with.'
        : friend ? s.name + ' is now playing beside a friend.'
        : alone ? s.name + ' now has that area alone. That suits some students and leaves others out.'
        : 'Steering who plays where is the playground version of a seating plan.');
    this.abc.push({ t: this.t, sid: id, a: this.t - s.lastATime < 120 ? s.lastA : 'No clear trigger seen', b: s.behavior, c: 'Redirected to the ' + ZONES[zone].name, taught: 'none' });
    return { ok: true, tone: tone };
  };
  Sim.prototype.swapSeats = function (a, b) {
    if (this.scene() === 'playground') return false;
    const ka = this.seatOf(a), kb = this.seatOf(b);
    this.seats[ka] = b; this.seats[kb] = a; this.wireSeats();
    this.note('action', null, 'Moved ' + this.students[a].name + ' and ' + this.students[b].name + ' to each other\'s seats.', 'ok',
      'Seating changes who influences whom. Students pick up off-task and agitated behavior from desk neighbours, friends influence each other most, and students with friction set each other off.');
  };
  Sim.prototype.activity = function () {
    if (this.t < this.flags.moveUntil) return ACTIVITIES.move;
    return ACTIVITIES[this.actKey];
  };
  Sim.prototype.note = function (kind, sid, text, tone, coach) {
    if (this.quiet) return;
    this.log.push({ t: this.t, kind: kind, sid: sid, text: text, tone: tone || 'ok', coach: coach || '' });
    if (this.log.length > 400) this.log.shift();
  };

  // Multiplier on a nominal change d for behavior k arriving by a given route.
  Sim.prototype.learnRate = function (s, k, d, route) {
    const good = LEARN[k].good, constructive = good === (d > 0);
    let r = (s.lr[route] || 1) * this.learnSpeed;
    r *= constructive ? s.lr.pos * s.recept : s.lr.neg * s.vuln;   // automaton state gates what can be learned now
    if (route === 'direct') r *= 0.6 + 0.8 * s.rapport;            // students learn more from a teacher they trust
    if (constructive) r *= 1 - 0.3 * s.fatigue;
    if (d < 0 && s.has[k]) r /= s.lr.retain;                       // established behaviors resist fading
    return r;
  };
  Sim.prototype.learn = function (s, k, d, why, route) {
    d *= this.learnRate(s, k, d, route || (k === 'copy' ? 'social' : 'env'));
    if (k === 'ask') s.alt = clamp(s.alt + d, 0, 1);
    else if (k === 'actout') s.h = clamp(s.h + d, 0.05, 1);
    else s.L[k] = clamp(s.L[k] + d, 0, 1);
    if (why) s.why[k] = why;
  };
  // Classmates learn from what they watch happen to this student. Desk neighbours see
  // it best; the rest of the room sees less, and how much depends on how public the
  // event was (pub). A student in the calm space still sees part of it, and what happens
  // to a student in the calm space is partly out of view. The office is out of sight.
  Sim.prototype.vicarious = function (s, k, d, why, pub) {
    pub = pub == null ? 1 : pub;
    const good = LEARN[k].good, play = this.scene() === 'playground';
    for (const o of this.students) {
      if (o === s || this.t < o.until.away) continue;
      const side = (s.inCalm || o.inCalm) ? null : SIDES.find(q => s.nb[q] === o);
      let see, watching;
      if (side) {
        // What the observer's cells on the edge facing this student are doing decides how
        // much they take in: off-task and agitated edge cells are watching the disruption,
        // engaged and regulated ones notice good things happening next door.
        const e = edgeMix(o, side === 'L' ? 'R' : side === 'R' ? 'L' : side === 'U' ? 'D' : 'U');
        watching = good ? 0.5 + 1.0 * (e[ENG] + e[REG]) : 0.5 + 1.5 * (e[OFF] + e[AGI]);
        see = 1;
      } else {
        watching = good ? 0.5 + 1.0 * (o.fr[ENG] + o.fr[REG]) : 0.5 + 1.5 * (o.fr[OFF] + o.fr[AGI]);
        see = Math.min(0.6, (play ? 0.1 : 0.2) * pub) * (s.inCalm ? 0.5 : 1) * (o.inCalm ? 0.5 : 1);
      }
      this.learn(o, k, d * see * o.peerOut * o.tr.social * watching * (REL[o.id][s.id] > 0 ? 1.5 : REL[o.id][s.id] < 0 ? 0.5 : 1), why, 'social');
    }
  };
  function edgeMix(s, side) {
    const m = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < N; i++) m[s.cells[side === 'L' ? i * N : side === 'R' ? i * N + N - 1 : side === 'U' ? i : (N - 1) * N + i]] += 1 / N;
    return m;
  }
  Sim.prototype.checkLearning = function (s) {
    for (const k of LEARN_KEYS) {
      const v = level(s, k), def = LEARN[k];
      let gained = null;
      if (!s.has[k] && v >= 0.5) { s.has[k] = true; gained = true; }
      else if (s.has[k] && v < 0.35) { s.has[k] = false; gained = false; }
      if (gained === null) continue;
      (gained ? s.gained : s.lost).push(k);
      const text = gained ? s.name + (def.good ? ' has learned a new behavior: ' : ' has picked up a new behavior: ') + def.label.toLowerCase() + '.'
        : s.name + (def.good ? ' has stopped doing this: ' : ' has let go of this: ') + def.label.toLowerCase() + '.';
      this.note('learn', s.id, text, gained === def.good ? 'good' : 'warn', s.why[k] ? 'Why: ' + s.why[k] : '');
      this.learnEvents.push({ sid: s.id, key: k, gained: gained, good: def.good });
    }
  };
  Sim.prototype.exportLearning = function () {
    return this.students.map(s => ({ h: s.h, alt: s.alt, L: Object.assign({}, s.L), lr: Object.assign({}, s.lr),
      skill: clamp(s.tr.skill + 0.03 * s.know, 0, 0.95), acad: s.acad + s.know }));
  };

  function convert(sim, s, from, to, frac) {
    const c = s.cells;
    for (let k = 0; k < CELLS; k++) if (c[k] === from && sim.rand() < frac) c[k] = to;
  }
  function seedBlob(sim, s, size) {
    const x = 1 + Math.floor(sim.rand() * (N - 2)), y = 1 + Math.floor(sim.rand() * (N - 2));
    const pts = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
    for (let i = 0; i < (size || 5); i++) {
      const k = (y + pts[i][1]) * N + x + pts[i][0];
      if (s.cells[k] !== REC && s.cells[k] !== ACT) s.cells[k] = AGI;
    }
  }
  function problemLevel(s) { return s.fr[OFF] * 0.6 + s.fr[AGI] + s.fr[ACT]; }
  function excused(sim, s) { return sim.t < s.until.away || s.inCalm || sim.t < s.until.brk || sim.t < s.until.item || s.modExcused; }

  Sim.prototype.trigger = function (s, text, mag, second, coach) {
    mag *= 1 - 0.7 * s.predictMod;
    const mk = second ? 'm2' : 'm';
    s.pulse += mag * (second ? 0.5 + s.w2 : 1); s[mk] = clamp(s[mk] + mag * 0.6, 0, 1);
    seedBlob(this, s, 5);
    s.lastA = text; s.lastATime = this.t; s.dAnt.push({ t: this.t, a: text });
    this.note('event', s.id, s.name + ': ' + text.charAt(0).toLowerCase() + text.slice(1) + '.', 'ok', coach);
  };

  // Reinforcer delivery. Returns what the consequence taught, for coaching and the debrief.
  Sim.prototype.deliver = function (s, kind, g, calming) {
    const w = fnW(s, kind);
    if (!w) return 'none';
    const mk = mKey(s, kind), wasRequest = s.requesting > 0 && s.reqFn === kind;
    const prob = problemLevel(s);
    // A second function only works as a reinforcer while that need is actually in play.
    const live = w === 1 || wasRequest || s[mk] * w > 0.14;
    const worth = (0.4 + 1.2 * s[mk]) * w;        // a reinforcer teaches more when it is wanted more
    const up = k => g * worth * this.learnRate(s, k, 1, 'direct'), down = k => g * worth * this.learnRate(s, k, -1, 'direct');
    s[mk] = clamp(s[mk] - 0.8 * g, 0, 1);        // satiation: the behavior stops for now either way
    if (!live) return 'none';
    if (wasRequest) {
      s.alt = clamp(s.alt + 0.12 * up('ask'), 0, 1); s.h = clamp(s.h - 0.04 * down('actout'), 0.05, 1);
      s.requesting = 0; s.reqMissed = Math.max(0, s.reqMissed - 2); s.reqAfter = 0; this.stats.honored++; s.dHon++; this.stats.reinforcedAppropriate++;
      s.why.ask = 'Asked appropriately and it worked.'; s.why.actout = 'Asking now works better than acting out.';
      this.vicarious(s, 'ask', 0.03, 'Watched ' + s.name + ' ask appropriately and get a response.');
      return 'request';
    }
    if (prob > 0.3 && s.phase !== 'peak') {
      const soft = calming && (s.phase === 'agitation' || s.phase === 'trigger');
      s.h = clamp(s.h + (soft ? 0.02 : 0.07) * up('actout'), 0.05, 1);
      if (!soft) { this.stats.reinforcedProblem++; s.why.actout = 'Problem behavior got them what it works for.'; this.vicarious(s, 'copy', 0.05, 'Watched ' + s.name + '\'s problem behavior pay off.', s.phase === 'accel' ? 1.6 : 1); }
      return soft ? 'soft' : 'problem';
    }
    if (prob <= 0.3) {
      s.alt = clamp(s.alt + 0.03 * up('ask'), 0, 1); s.h = clamp(s.h - 0.015 * down('actout'), 0.05, 1);
      this.stats.reinforcedAppropriate++;
      return 'appropriate';
    }
    return 'none';
  };

  Sim.prototype.canAct = function () { return !this.done && this.t >= this.teacher.busyUntil; };

  // Behaviors the teacher can see stay visible until the teacher responds to the
  // student or the model lets them die down. Responding to a student clears theirs,
  // and stops classmates who were laughing at them.
  Sim.prototype.attend = function (s) {
    s.laughAt = -1; s.unheard = false;
    if (s.botherAt >= 0) { this.students[s.botherAt].annoyedBy = -1; s.botherAt = -1; }
    if (s.annoyedBy >= 0) { this.students[s.annoyedBy].botherAt = -1; s.annoyedBy = -1; }
    for (const o of this.students) if (o.laughAt === s.id) o.laughAt = -1;
  };
  Sim.prototype.fadeSeen = function (s) {
    const t = this.t, out = o => o.inCalm || t < o.until.away || t < o.until.brk;
    if (s.laughAt >= 0) {
      const v = this.students[s.laughAt];
      const showy = v.phase === 'agitation' || v.phase === 'accel' || v.fr[OFF] > 0.4;
      if (out(s) || out(v) || !showy || t < s.until.noAud || this.flags.gbg || t - s.laughT > 90 || s.phase === 'accel' || s.phase === 'peak' ||
        (t - s.laughT > 12 && s.fr[ENG] > 0.6) || !SIDES.some(k => s.nb[k] === v)) s.laughAt = -1;
    }
    if (s.botherAt >= 0) {
      const v = this.students[s.botherAt];
      if (out(s) || out(v) || t - s.botherT > 75 || v.pulse < 0.07 || v.phase === 'accel' || v.phase === 'peak' || (t - s.botherT > 10 && s.fr[ENG] > 0.6) || !SIDES.some(k => s.nb[k] === v)) { s.botherAt = -1; v.annoyedBy = -1; }
    }
    if (s.unheard && (t >= s.reqAfter || s.requesting || out(s) || s.phase === 'accel' || s.phase === 'peak')) s.unheard = false;
  };
  Sim.prototype.act = function (kind, id) {
    const A = ACTIONS[kind], s = this.students[id], T = this.teacher;
    if (!A || !s) return { ok: false, msg: 'Unknown action.' };
    if (this.done) return { ok: false, msg: 'The session has ended.' };
    if (this.t < T.busyUntil) return { ok: false, msg: 'You are still busy (' + T.doing + ').' };
    if (this.t < s.until.away) return { ok: false, msg: s.name + ' is out of the room.' };
    this.attend(s);
    const ph = s.phase, prob = problemLevel(s), hot = ph === 'accel' || ph === 'peak';
    const esc = ph === 'agitation' || hot;
    const offtask = !esc && s.fr[OFF] > 0.35;
    const req = s.requesting > 0, verbal = s.def.comm.verbal, wA = fnW(s, 'attention');
    let tone = 'ok', coach = '', taught = 'none';
    const p = this.seatPos(id);
    if (kind !== 'ignore') { T.tx = p.x + 0.45; T.ty = p.y + 0.1; T.withId = id; }
    T.busyUntil = this.t + A.dur; T.doing = A.label + ', ' + s.name;
    const behaviorNow = s.behavior;

    switch (kind) {
      case 'praise':
        this.stats.praise++;
        if (esc) { tone = 'warn'; coach = 'Praise needs something to praise. While a student is agitated, a calm private check-in fits better.'; }
        else if (offtask) { tone = 'ok'; coach = 'Praise works when it names what the student is doing right. Catch the next on-task moment, or praise a working neighbour.'; convert(this, s, OFF, REG, 0.15); taught = this.deliver(s, 'attention', 0.5); }
        else {
          tone = 'good'; coach = 'Behavior-specific praise for on-task work. Higher praise rates go with more on-task time (Sutherland et al., 2000; Caldarella et al., 2020).';
          convert(this, s, REG, ENG, 0.4); convert(this, s, OFF, ENG, 0.25);
          s.rapport = clamp(s.rapport + 0.05, 0, 1); taught = this.deliver(s, 'attention', 1);
          if (this.flags.gbg) convert(this, s, REG, ENG, 0.15);
          // A classmate who has just been praised for working is not an audience for a while.
          s.until.noAud = this.t + 90;
          if (SIDES.some(k => s.nb[k] && s.nb[k].audience > 0.25 && problemLevel(s.nb[k]) > 0.35))
            coach += ' It also takes away part of the audience for the classmate next to ' + s.name + '.';
        }
        break;
      case 'prompt':
        if (hot) { tone = 'warn'; coach = 'A demand during acceleration feeds the struggle. Lower your voice, give space, offer a way out (Colvin & Scott, 2015).'; s.pulse += 0.18; }
        else if (offtask || ph === 'trigger' || ph === 'agitation') { tone = 'good'; coach = 'Brief, private redirect back to the task. Follow it with praise as soon as the student starts.'; convert(this, s, OFF, REG, (0.3 + 0.3 * s.rapport) * (1 - 0.5 * s.L.defy) * (0.4 + 0.6 * verbal)); convert(this, s, REG, ENG, 0.2);
          if (verbal < 0.7) coach += ' Spoken directions alone carry less for ' + s.name + ': point, show or use a picture.'; }
        else { tone = 'ok'; coach = s.name + ' was already working. No prompt needed.'; }
        taught = this.deliver(s, 'attention', 0.3);
        break;
      case 'reprimand':
        this.stats.reprimand++; tone = 'warn';
        convert(this, s, OFF, REG, 0.6); s.rapport = clamp(s.rapport - 0.08, 0, 1);
        s.pulse += (0.2 * s.tr.react + (esc ? 0.25 : 0)) * (1 + s.L.defy);
        coach = esc ? 'A public correction during agitation often accelerates it. It also costs rapport.'
          : 'Reprimands can stop behavior for a moment, but they cost rapport, and they are attention. Watch whether the behavior comes back sooner.';
        taught = this.deliver(s, 'attention', 0.8);
        break;
      case 'ignore':
        s.until.ignore = this.t + 90;
        if (hot) { tone = 'warn'; coach = 'Unsafe behavior is not ignored. Keep supervising and protect the other students.'; }
        else if (prob < 0.25) { tone = 'ok'; coach = 'Nothing to ignore right now.'; }
        else {
          tone = 'ok'; coach = 'Planned ignoring only works when attention is what keeps the behavior going, and only alongside attention for the replacement behavior. Expect a brief burst first (Lerman et al., 1999).';
          if (wA) s.burst += 0.3 * wA * (1 - 0.7 * s.alt);
          if (wA && s.audience > 0.25) coach += ' Right now classmates are reacting to ' + s.name + ', so the attention has not stopped. Your ignoring only removes yours.';
        }
        break;
      case 'checkin':
        s.until.calm = Math.max(s.until.calm, this.t + 40); s.rapport = clamp(s.rapport + 0.03, 0, 1);
        if (ph === 'peak') { tone = 'ok'; coach = 'Little gets through at peak. Keep everyone safe and give space.'; }
        else if (ph === 'accel') { tone = 'ok'; coach = 'Keep it short and non-confrontational, then step back.'; convert(this, s, AGI, REG, 0.2); }
        else if (ph === 'agitation' || ph === 'trigger') { tone = 'good'; coach = 'Early, quiet empathy is the agitation-phase move: acknowledge, offer help or a moment (Colvin & Scott, 2015).'; convert(this, s, AGI, REG, 0.45 * (0.6 + 0.4 * verbal)); s.pulse *= 0.5; }
        else { tone = 'ok'; coach = 'A brief check-in is attention that does not depend on behavior. That helps students who work for attention.'; }
        if (s.setting && !s.setting.good && !s.settingMet) {
          s.settingMet = true; s.settingKnown = true; s.base *= 0.35; s.pulse *= 0.5; s.rapport = clamp(s.rapport + 0.06, 0, 1);
          if (tone !== 'warn') tone = 'good';
          coach = 'You checked in and found out why ' + s.name + ' came in off today: ' + s.setting.label.toLowerCase() + '. Knowing that, and being heard, takes some of the weight off the day. ' + coach;
        }
        taught = this.deliver(s, 'attention', 0.6, true);
        break;
      case 'comm': {
        const cm = s.def.comm, aided = !!cm.tool || cm.verbal < 0.8;
        if (hot && !s.commOut) { tone = 'warn'; coach = 'Not a teaching moment. During acceleration and peak, keep language to almost nothing and give space.'; break; }
        if (s.commOut) {
          s.commOut = false; tone = 'good'; s.pulse *= 0.6;
          coach = s.name + '\'s ' + cm.tool + ' is back within reach. A student with no way to ask has only behavior left to ask with (Carr & Durand, 1985).';
        } else if (aided) {
          tone = 'good'; coach = 'You showed ' + s.name + ' how to ask, using ' + (cm.tool ? 'the ' + cm.tool : 'gestures and signs') + ' yourself. Modelling on the student\'s own system is how aided communication is learned (Sennott, Light & McNaughton, 2016).';
        } else { tone = esc ? 'good' : 'ok'; coach = 'You prompted ' + s.name + ' to ask for what they need in words. Now honor the request when it comes.'; }
        if (!req && !hot && s.need > 0.3) { s.requesting = this.t + 30; s.reqFn = s.lead; coach += ' ' + s.name + ' is now asking. Answer it.'; }
        break;
      }
      case 'help':
        if (hot) { tone = 'warn'; coach = 'Too late for academic help. De-escalate first, teach later.'; }
        else {
          tone = 'good'; coach = 'Scaffolding the task removes the reason to escape it.';
          s.until.scaffold = this.t + 150; convert(this, s, OFF, REG, 0.35); convert(this, s, AGI, REG, 0.25);
          taught = this.deliver(s, 'escape', 0.45, true);
          const t2 = this.deliver(s, 'attention', 0.7, true); if (taught === 'none') taught = t2;
        }
        break;
      case 'choice':
        if (ph === 'peak') { tone = 'warn'; coach = 'Not during peak. Safety and space first.'; }
        else {
          tone = hot ? 'ok' : 'good';
          coach = 'Choice of order, materials or place to work reduces problem behavior (Shogren et al., 2004).';
          s.until.choice = this.t + 150; convert(this, s, AGI, REG, 0.2); convert(this, s, OFF, REG, 0.2);
          taught = this.deliver(s, 'escape', 0.35, true);
        }
        break;
      case 'brk':
        if (ph === 'peak') { tone = 'warn'; coach = 'At peak, use the calm space for safety. A break is for before or after.'; break; }
        s.until.brk = this.t + 45; s.fatigue = Math.max(0, s.fatigue - 0.3);
        if (req) { tone = 'good'; coach = s.name + ' asked the right way and it worked. That is how a replacement behavior gets stronger (Carr & Durand, 1985).'; }
        else if (ph === 'accel' || offtask) { tone = 'warn'; coach = 'A break straight after refusal or task avoidance can teach that avoiding earns a break. Prompt the break card first, then honor it.'; }
        else { tone = 'ok'; coach = 'Break given before things escalated. Next step: have ' + s.name + ' ask for it, then honor the request.'; }
        taught = this.deliver(s, 'escape', 1, true);
        break;
      case 'sensory':
        s.until.hp = this.t + 240; tone = hot ? 'ok' : 'good';
        coach = 'Reducing sensory load, or giving a regulated way to move, addresses behavior that is about sensation itself.';
        convert(this, s, AGI, REG, 0.3);
        taught = this.deliver(s, 'sensory', 1, true);
        break;
      case 'firstThen':
        if (hot) { tone = 'warn'; coach = 'Bargaining during acceleration rarely lands. De-escalate, then set up the first-then.'; }
        else {
          tone = 'good'; coach = 'First work, then the preferred item. The item is earned by the behavior you want.';
          s.firstThen = { earned: 0 }; convert(this, s, OFF, REG, 0.3 * (1.5 - 0.5 * verbal));
        }
        break;
      case 'giveItem':
        s.until.item = this.t + 60;
        if (prob > 0.3) { tone = 'warn'; coach = 'Handing over a preferred item during problem behavior stops it now and teaches it for next time.'; }
        else { tone = 'ok'; coach = 'Free access keeps things calm, at the cost of work time. Making it earnable (first-then) builds the skill.'; }
        convert(this, s, AGI, REG, 0.1 + 0.5 * fnW(s, 'tangible'));
        taught = this.deliver(s, 'tangible', 1);
        break;
      case 'calmSpace':
        s.inCalm = true; s.calmSince = this.t;
        if (esc) { tone = 'good'; coach = 'Space and less stimulation let agitation settle. Bring the student back in with a simple task.'; }
        else { tone = 'ok'; coach = s.name + ' was calm. Time away from instruction is lost learning.'; }
        taught = this.deliver(s, 'escape', 0.7, true);
        { const t2 = this.deliver(s, 'sensory', 0.7, true); if (taught === 'none') taught = t2; }
        break;
      case 'office':
        this.stats.removals++; s.until.away = this.t + 180; s.rapport = clamp(s.rapport - 0.1, 0, 1); tone = 'warn';
        coach = ph === 'peak' ? 'Safety comes first at peak. Where it is safe, the in-room calm space keeps the student closer to instruction.'
          : 'Removal ends the disruption for the class, but the student loses instruction, and for a student who wants out of the task it is a reward. Uncoached trainees drift toward removal (Cohen et al., 2020).';
        taught = this.deliver(s, 'escape', 1);
        { const t2 = this.deliver(s, 'attention', 0.5); if (taught === 'none') taught = t2; }
        s.inCalm = false; s.requesting = 0;
        break;
      case 'debrief':
        if (ph === 'deesc') { tone = 'warn'; coach = 'Too soon. During de-escalation the student is still fragile. Wait for recovery.'; s.pulse += 0.25; seedBlob(this, s, 5); }
        else if (s.needsDebrief && !esc) {
          tone = 'good'; coach = 'A short, blame-free debrief after recovery: what happened, what to try next time, back to routine.';
          s.alt = clamp(s.alt + 0.12 * verbal * this.learnSpeed, 0, 1); s.rapport = clamp(s.rapport + 0.05, 0, 1); s.needsDebrief = false;
          if (verbal < 0.7) coach += ' For ' + s.name + ', a talk-only debrief gives less. Use pictures or a short social story.';
        } else { tone = 'ok'; coach = 'Nothing to debrief right now.'; }
        break;
    }
    if (taught === 'problem' && tone !== 'warn') { tone = 'warn'; }
    // What this response teaches beyond the moment.
    const Lr = (k, d, why) => this.learn(s, k, d, why, 'direct');
    if (kind === 'praise' && tone === 'good') {
      Lr('persist', 0.04, 'Praised while working.'); Lr('defy', -0.03);
      this.vicarious(s, 'persist', 0.02, 'Watched ' + s.name + ' get praised for working.', 0.7);
      if (this.flags.gbg) Lr('helper', 0.03, 'Praise and team points for working together.');
    } else if (kind === 'prompt' && tone === 'ok') Lr('depend', 0.03, 'Prompted when no prompt was needed.');
    else if (kind === 'reprimand') Lr('defy', esc ? 0.09 : 0.05, esc ? 'Corrected in public while already upset.' : 'Corrected in public.');
    else if (kind === 'checkin') { if (ph === 'trigger' || ph === 'agitation') Lr('selfcalm', 0.05, 'Was helped to settle early, before things escalated.'); Lr('defy', -0.03); }
    else if (kind === 'help' && tone === 'good') {
      if (!offtask && !esc && !req && ph === 'calm' && s.gap < 0.35) Lr('depend', 0.05, 'Got help with work they could do alone.');
      else { Lr('persist', 0.03, 'Got support at the hard part and kept going.'); Lr('avoid', -0.03); }
    } else if (kind === 'choice' && tone === 'good') { Lr('persist', 0.02, 'Had a say in how to do the work.'); Lr('defy', -0.02); }
    else if (kind === 'brk') { if (req) Lr('avoid', -0.02); else if (tone === 'warn') Lr('avoid', 0.06, 'Got a break right after avoiding the task.'); }
    else if (kind === 'sensory') Lr('selfcalm', 0.03, 'Used a sensory tool to settle.');
    else if (kind === 'calmSpace') { if (esc) Lr('selfcalm', 0.04, 'Used the calm space to settle.'); else Lr('avoid', 0.03, 'Sent out of the lesson while calm.'); }
    else if (kind === 'office') {
      Lr('avoid', 0.06, 'Removed from the lesson.'); Lr('defy', 0.05, 'Removed from the room.');
      this.vicarious(s, 'copy', 0.03, 'Watched ' + s.name + ' leave the lesson after acting out.', 2);
    } else if (kind === 'debrief' && tone === 'good') { Lr('selfcalm', 0.08 * verbal, 'Talked through an incident afterwards.'); Lr('defy', -0.04); }
    else if (kind === 'comm' && tone !== 'warn') Lr('ask', s.def.comm.tool || verbal < 0.8 ? 0.05 : 0.02, 'An adult showed them how to ask.');
    if (tone === 'good' && s.recept < 0.5 && ['praise', 'help', 'choice', 'debrief', 'firstThen'].indexOf(kind) >= 0)
      coach += ' Little of it will stick yet, though: ' + s.name + ' is not settled enough to take much in. Skills are learned fastest when a student is calm and engaged.';
    this.note('action', id, A.label + ' → ' + s.name + ' (' + behaviorNow + ').', tone, coach);
    this.abc.push({ t: this.t, sid: id, a: this.t - s.lastATime < 120 ? s.lastA : 'No clear trigger seen', b: behaviorNow, c: A.label, taught: taught });
    return { ok: true, tone: tone, coach: coach, taught: taught };
  };

  Sim.prototype.classAct = function (kind) {
    const A = CLASS_ACTIONS[kind], T = this.teacher, F = this.flags;
    if (!A) return { ok: false, msg: 'Unknown action.' };
    if (this.done) return { ok: false, msg: 'The session has ended.' };
    if (this.t < T.busyUntil) return { ok: false, msg: 'You are still busy (' + T.doing + ').' };
    T.busyUntil = this.t + A.dur; T.doing = A.label; T.withId = null;
    let tone = 'good', coach = '';
    const act = this.activity();
    switch (kind) {
      case 'otr':
        this.stats.otr++; this.otrPulse = Math.min(1.2, this.otrPulse + 0.75 * act.led);
        if (act.led < 0.4) { tone = 'ok'; coach = 'Questions to the whole class interrupt independent work. Circulate and give feedback instead.'; }
        else coach = 'Frequent chances to respond keep students engaged. Aim for about 3 to 5 a minute in teacher-led instruction (Stichter et al., 2009; MacSuga-Gage & Simonsen, 2015).';
        T.tx = 1.5; T.ty = -0.95;
        this.note('action', null, 'Asked the class a question (choral response).', tone, this.stats.otr % 6 === 1 ? coach : '');
        return { ok: true };
      case 'precorrect':
        F.precorrect = this.t + 150;
        coach = 'Reminding students of expectations just before a known trouble spot prevents problems (Colvin et al., 1997).';
        break;
      case 'warning':
        F.warning = this.t + 150;
        coach = 'A countdown and the visual schedule make the change predictable, which matters most for students who rely on routine.';
        break;
      case 'quiet':
        F.quiet = this.t + 240; this.spike *= 0.3;
        coach = 'Lower noise and light reduce load for sensory-sensitive students before it turns into behavior.';
        break;
      case 'gbg':
        F.gbg = !F.gbg; tone = 'good';
        coach = F.gbg ? 'Group contingency on: teams earn points for following expectations. The Good Behavior Game has its largest effects for students with or at risk of EBD (Bowman-Perrott et al., 2016).'
          : 'Group contingency off.';
        break;
      case 'move':
        F.moveUntil = this.t + 90;
        this.students.forEach(s => { s.fatigue = Math.max(0, s.fatigue - 0.5); if (s.def.seek) this.deliver(s, 'sensory', 0.8); convert(this, s, OFF, REG, 0.5); });
        tone = 'ok';
        coach = 'A 90-second movement break resets fatigue and helps students who need to move. It costs instructional time, so use it when the room is flagging.';
        break;
    }
    this.note('action', null, A.label + '.', tone, coach);
    return { ok: true, tone: tone, coach: coach };
  };

  // ---------- user-defined interventions ----------
  // An intervention is described by what it does to the student's situation, never by how
  // well it works. Every lever maps onto a quantity the automaton already responds to, so
  // the effect on any student, in any phase, is worked out by the model.
  const LEVERS = [
    { key: 'attention', group: 'gives', label: 'Adult attention', min: 0, max: 1, hint: 'Talking with, praising, or staying near the student.' },
    { key: 'item', group: 'gives', label: 'Preferred item or activity', min: 0, max: 1, hint: 'Access to something the student likes. Full strength replaces the task.' },
    { key: 'sensory', group: 'gives', label: 'Movement or sensory input', min: 0, max: 1, hint: 'Fidgets, movement, deep pressure. Matters to students who seek sensation.' },
    { key: 'demand', group: 'gives', label: 'Task demand', min: -1, max: 1, hint: 'Left removes or shortens the task, which is escape. Right adds work.' },
    { key: 'noise', group: 'around', label: 'Noise and visual clutter', min: -1, max: 1, hint: 'Left is quieter: headphones, dimmer lights. Right is louder.' },
    { key: 'peers', group: 'around', label: 'Contact with classmates', min: -1, max: 1, hint: 'Left separates the student from peers, both ways. Right adds peer contact.' },
    { key: 'space', group: 'around', label: 'Space to settle', min: 0, max: 1, hint: 'A quiet spot and room to breathe.' },
    { key: 'predict', group: 'around', label: 'Predictability', min: 0, max: 1, hint: 'Visual schedule, warnings, set routines. Softens surprises and changes.' },
    { key: 'difficulty', group: 'around', label: 'Task difficulty', min: -1, max: 1, hint: 'Left is easier or scaffolded. Right is harder.' },
    { key: 'tone', group: 'how', label: 'Adult tone', min: -1, max: 1, hint: 'Left is warm and calm. Right is firm and demanding.' },
    { key: 'engage', group: 'how', label: 'Engagement', min: 0, max: 1, hint: 'Questions, active responding, interesting materials.' },
    { key: 'choice', group: 'how', label: 'Choice and control', min: 0, max: 1, hint: 'The student chooses order, materials or place.' }
  ];
  const LEVER_GROUPS = { gives: 'What it gives the student', around: 'What it changes around the student', how: 'How it is delivered' };

  // What a teacher actually knows about an intervention is what is done, not how strongly
  // each ingredient lands for a given child. So interventions are described by observable
  // answers. Each answer maps to a range on one or more levers, and the strength inside
  // that range is drawn afresh for every student every time the intervention is used.
  const PARTS = [
    { key: 'adult', q: 'What does the adult do with the student?', opts: [
      ['none', 'Nothing directly'], ['brief', 'A brief word or gesture', { attention: [0.15, 0.45] }],
      ['talk', 'Talks with the student for a while', { attention: [0.4, 0.8] }], ['stay', 'Stays beside the student', { attention: [0.6, 1] }]] },
    { key: 'tone', q: 'How does the adult come across?', opts: [
      ['plain', 'Matter-of-fact'], ['warm', 'Calm and warm', { tone: [-0.9, -0.3] }], ['firm', 'Firm or stern', { tone: [0.4, 1] }]] },
    { key: 'work', q: 'What happens to the student\'s work?', opts: [
      ['same', 'Carries on as before'], ['pause', 'Stops for now', { demand: [-1, -0.7] }], ['less', 'Is shortened', { demand: [-0.6, -0.2] }],
      ['easier', 'Is made easier or broken into steps', { difficulty: [-0.8, -0.3] }], ['harder', 'More or harder work is added', { demand: [0.2, 0.7], difficulty: [0.2, 0.6] }]] },
    { key: 'choice', q: 'Does the student get a say?', opts: [['no', 'No'], ['yes', 'Yes: chooses the order, materials or place', { choice: [0.4, 1] }]] },
    { key: 'thing', q: 'Does the student get something?', opts: [
      ['none', 'Nothing'], ['item', 'A favourite item or activity', { item: [0.6, 1] }], ['fidget', 'Something to fidget with', { sensory: [0.2, 0.6] }],
      ['move', 'A chance to get up and move', { sensory: [0.5, 1] }], ['quiet', 'Headphones or something else that cuts noise', { noise: [-1, -0.5] }]] },
    { key: 'place', q: 'Where is the student while it lasts?', opts: [
      ['seat', 'Where they already are'], ['corner', 'A quieter spot in the room', { space: [0.5, 1], peers: [-1, -0.6], noise: [-0.7, -0.2] }],
      ['apart', 'Moved away from classmates', { peers: [-1, -0.5] }], ['together', 'Paired with a classmate', { peers: [0.3, 0.9] }], ['out', 'Out of the room', null, true]] },
    { key: 'ahead', q: 'Is the student shown or told what is coming?', opts: [['no', 'No'], ['yes', 'Yes: a schedule, timer or warning', { predict: [0.4, 1] }]] },
    { key: 'active', q: 'Does it make the activity more engaging?', opts: [['no', 'No'], ['yes', 'Yes: questions, hands-on materials or a game', { engage: [0.3, 0.9] }]] },
    { key: 'room', q: 'Does it change the room itself?', opts: [['no', 'No'], ['quieter', 'Quieter or dimmer', { noise: [-0.8, -0.3] }], ['louder', 'Louder or busier', { noise: [0.3, 0.8] }]] }
  ];
  const TIMES = [[3, 'A few seconds'], [10, 'About ten seconds'], [20, 'About twenty seconds'], [30, 'Half a minute']];
  const LASTS = [[0, 'Only that moment'], [60, 'About a minute'], [180, 'A few minutes'], [300, 'About five minutes'], [600, 'About ten minutes']];
  function resolveDef(def, rnd) {
    if (!def.parts) return def;                       // older saved interventions carry exact levers
    const lev = {}; let out = false;
    for (const P of PARTS) {
      const o = P.opts.find(x => x[0] === def.parts[P.key]);
      if (!o) continue;
      if (o[3]) out = true;
      for (const k in (o[2] || {})) { const r = o[2][k], v = r[0] + (r[1] - r[0]) * rnd(); if (lev[k] === undefined || Math.abs(v) > Math.abs(lev[k])) lev[k] = v; }
    }
    return Object.assign({}, def, { levers: lev, outOfRoom: out, duration: Math.round((def.duration || 0) * (0.7 + 0.6 * rnd())),
      teach: def.teach && def.teach.skill ? { skill: def.teach.skill, strength: 0.4 + 0.6 * rnd() } : null });
  }

  const EXAMPLES = [
    { name: 'Noise-cancelling headphones', target: 'student', time: 3, duration: 300, parts: { thing: 'quiet' } },
    { name: 'Movement pass', target: 'student', time: 3, duration: 60, parts: { thing: 'move', work: 'pause' } },
    { name: 'Quiet corner with a timer', target: 'student', time: 10, duration: 60, parts: { place: 'corner', work: 'pause', ahead: 'yes' } },
    { name: 'Check-in, check-out', target: 'student', time: 10, duration: 180, parts: { adult: 'talk', tone: 'warm' } },
    { name: 'Teach a calm-down routine', target: 'student', time: 30, duration: 0, parts: { adult: 'talk', tone: 'warm' }, teach: { skill: 'selfcalm' } },
    { name: 'Firm warning', target: 'student', time: 3, duration: 0, parts: { adult: 'brief', tone: 'firm' } },
    { name: 'Visual schedule for the class', target: 'class', time: 20, duration: 600, parts: { ahead: 'yes' } },
    { name: 'Choice board', target: 'student', time: 10, duration: 180, parts: { choice: 'yes', active: 'yes' } },
    { name: 'Easier version of the task', target: 'student', time: 10, duration: 300, parts: { work: 'easier' } }
  ];

  Sim.prototype.modsFor = function (s) {
    if (!s.mods.length) return NO_MODS;
    const m = { noise: 1, demand: 1, gap: 0, prox: 0, peers: 1, predict: 0, calm: 0, engage: 0, choice: 0, item: 0, sensory: 0 };
    s.mods = s.mods.filter(x => x.until > this.t);
    for (const x of s.mods) {
      const v = x.v, g = k => v[k] || 0;
      m.noise *= clamp(1 + 0.8 * g('noise'), 0.2, 1.8);
      m.demand *= clamp(1 + g('demand'), 0, 2);
      m.gap += 0.5 * g('difficulty');
      m.prox = Math.max(m.prox, g('attention'));
      m.peers *= clamp(1 + g('peers'), 0, 2);
      m.predict = Math.max(m.predict, g('predict'));
      m.calm += 0.6 * g('space') + 0.3 * Math.max(0, -g('tone'));
      m.engage += g('engage'); m.choice = Math.max(m.choice, g('choice'));
      m.item = Math.max(m.item, g('item')); m.sensory = Math.max(m.sensory, g('sensory'));
    }
    return m;
  };

  Sim.prototype.applyIntervention = function (def, id, force) {
    const T = this.teacher, v = def.levers || {}, cls = def.target === 'class', hands = def.parts && def.parts.adult && def.parts.adult !== 'none';
    if (this.done) return { ok: false, msg: 'The session has ended.' };
    if (!force && this.t < T.busyUntil) return { ok: false, msg: 'You are still busy (' + T.doing + ').' };
    const targets = cls ? this.students.filter(s => this.t >= s.until.away) : [this.students[id]];
    if (!cls && (!targets[0] || this.t < targets[0].until.away)) return { ok: false, msg: 'That student is out of the room.' };
    T.busyUntil = this.t + (def.time || 0); T.doing = def.name + (cls ? '' : ', ' + targets[0].name);
    if (!cls && ((def.time || 0) >= 3 || (v.attention || 0) > 0 || hands)) { const p = this.seatPos(id); T.tx = p.x + 0.45; T.ty = p.y + 0.1; T.withId = id; }
    const notes = [], taught = [];
    for (const s of targets) {
      const behaviorNow = s.behavior, r = this.applyTo(s, resolveDef(def, this.rand));
      r.notes.forEach(n => notes.push(n)); r.taught.forEach(x => taught.push(x));
      this.abc.push({ t: this.t, sid: s.id, a: this.t - s.lastATime < 120 ? s.lastA : 'No clear trigger seen', b: behaviorNow, c: def.name, taught: r.taught[0] || 'none' });
    }
    const tone = notes.some(n => n[0] === 'warn') ? 'warn' : notes.some(n => n[0] === 'good') ? 'good' : 'ok';
    const seen = new Set(), coach = notes.filter(n => !seen.has(n[1]) && seen.add(n[1])).slice(0, 3).map(n => n[1]).join(' ');
    this.note('action', cls ? null : id, def.name + (cls ? ' (whole class).' : ' → ' + targets[0].name + '.'), tone, coach);
    return { ok: true, tone: tone, coach: coach, taught: taught };
  };

  Sim.prototype.applyTo = function (s, def) {
    const v = def.levers || {}, g = k => v[k] || 0, t = this.t, ph = s.phase, nm = s.name;
    this.attend(s);
    const esc = ph === 'agitation' || ph === 'accel' || ph === 'peak';
    const offtask = !esc && s.fr[OFF] > 0.35, req = s.requesting > 0;
    const notes = [], taught = [], dur = def.duration || 0, tone = g('tone');
    if (dur > 0) s.mods.push({ until: t + dur, v: v, name: def.name });
    const give = (kind, amt) => { if (amt > 0.05) { const r = this.deliver(s, kind, Math.min(1, amt), tone <= 0); if (r !== 'none') taught.push(r); } };
    give('attention', g('attention'));
    give('tangible', g('item'));
    give('sensory', s.def.seek ? g('sensory') : Math.max(-g('noise'), 0.6 * g('space')));
    give('escape', Math.max(def.outOfRoom ? 1 : 0, -g('demand')));
    if (def.outOfRoom) { s.until.away = t + Math.max(dur, 60); s.inCalm = false; s.requesting = 0; this.stats.removals++; }
    if (tone > 0) {
      s.pulse += 0.25 * tone * s.tr.react * (esc ? 2 : 1) * (1 + s.L.defy);
      s.rapport = clamp(s.rapport - 0.06 * tone, 0, 1);
      if (offtask) convert(this, s, OFF, REG, 0.4 * tone * (1 - 0.5 * s.L.defy));
      this.learn(s, 'defy', 0.05 * tone * (esc ? 1.6 : 1), 'Spoken to firmly' + (esc ? ' while already upset.' : '.'), 'direct');
    } else if (tone < 0) { s.rapport = clamp(s.rapport - 0.03 * tone, 0, 1); this.learn(s, 'defy', 0.02 * tone, null, 'direct'); }
    if (tone <= 0 && g('attention') >= 0.4 && s.setting && !s.setting.good && !s.settingMet) {
      s.settingMet = true; s.settingKnown = true; s.base *= 0.35;
      notes.push(['good', 'Warm one-to-one time let ' + nm + ' tell you about the morning: ' + s.setting.label.toLowerCase() + '.']);
    }
    if (def.teach && def.teach.skill) {
      this.learn(s, def.teach.skill, 0.07 * (def.teach.strength == null ? 1 : def.teach.strength), 'Was taught it directly.', 'direct');
      if (s.recept < 0.5) notes.push(['ok', nm + ' is not settled enough to take in much teaching right now.']);
    }
    const supportive = g('attention') >= 0.5 || g('difficulty') < -0.3;
    if (supportive && !esc && !offtask && !req && s.gap < 0.35 && s.fr[ENG] > 0.35) {
      this.learn(s, 'depend', 0.05, 'Got adult support they did not need.', 'direct');
      notes.push(['ok', nm + ' was managing alone. Support that is not needed builds waiting for an adult.']);
    }
    const escaped = def.outOfRoom ? 1 : Math.max(0, -g('demand'));
    if (escaped > 0.3 && (offtask || esc) && !req) this.learn(s, 'avoid', 0.06 * escaped, 'Got out of the task right after avoiding it.', 'direct');
    const soothing = Math.max(g('space'), -g('noise'), s.def.seek ? g('sensory') : 0, -g('peers'));
    if (soothing > 0.3 && esc) this.learn(s, 'selfcalm', 0.04 * soothing, 'Was given a way to settle.', 'direct');
    const draw = Math.max(g('engage'), g('choice'));
    if (draw > 0.3 && !esc) this.learn(s, 'persist', 0.02 * draw, 'Was drawn into the work.', 'direct');
    if (g('difficulty') < -0.3 && s.gap > 0.4 && !esc) { this.learn(s, 'avoid', -0.03, null, 'direct'); this.learn(s, 'persist', 0.02, 'Got support at the hard part.', 'direct'); }
    if (taught.includes('problem')) notes.push(['warn', 'It gave ' + nm + ' what the behavior is for, right after the behavior. That settles things now and strengthens the behavior.']);
    if (taught.includes('request')) notes.push(['good', 'It answered ' + nm + '\'s request, so asking gets stronger.']);
    if (taught.includes('appropriate')) notes.push(['good', esc ? 'It met ' + nm + '\'s need early, before problem behavior took hold.' : 'It gave ' + nm + ' what they want while they were doing well.']);
    if (tone > 0.3 && esc) notes.push(['warn', 'A firm tone while ' + nm + ' is upset adds stress.']);
    if (def.outOfRoom) notes.push(['warn', nm + ' misses instruction while out of the room.']);
    if (!notes.length) notes.push(['ok', 'Watch the next minute or two. Whether it helps depends on ' + nm + '\'s needs and phase.']);
    return { notes: notes, taught: taught };
  };

  // Exact copy of the simulation at this moment, used to compare two futures.
  Sim.prototype.clone = function () {
    const c = Object.create(Sim.prototype), dup = v => Array.isArray(v) ? v.map(x => x && typeof x === 'object' ? Object.assign({}, x) : x)
      : v instanceof Uint8Array ? v.slice() : v && typeof v === 'object' ? Object.assign({}, v) : v;
    for (const k of Object.keys(this)) if (k !== 'students' && k !== 'rand' && k !== 'erand') c[k] = dup(this[k]);
    c.rand = rng32(this.rand.state()); c.erand = rng32(this.erand.state());
    c.log = []; c.abc = []; c.learnEvents = [];
    c.students = this.students.map(s => {
      const n = {};
      for (const k of Object.keys(s)) n[k] = (k === 'def' || k === 'tr') ? s[k] : dup(s[k]);
      n.nb = { L: null, R: null, U: null, D: null };
      return n;
    });
    c.wireSeats();
    return c;
  };

  // ---------- test bench ----------
  const CONDITIONS = {
    escalate: { label: 'When a student starts to get agitated', test: (sim, s, p) => s.phase === 'agitation' && (p.ph === 'calm' || p.ph === 'trigger') },
    accel: { label: 'When a student escalates to acceleration', test: (sim, s, p) => s.phase === 'accel' && p.ph !== 'accel' && p.ph !== 'peak' && p.ph !== 'deesc' },
    offtask: { label: 'When a student drifts off task', test: (sim, s, p) => s.phase === 'calm' && s.fr[OFF] > 0.4 && p.off <= 0.4 },
    asking: { label: 'When a student asks appropriately', test: (sim, s, p) => s.requesting > 0 && !p.req },
    recovery: { label: 'When a student is recovering after an outburst', test: (sim, s, p) => s.phase === 'recovery' && p.ph !== 'recovery' },
    working: { label: 'While a student is working', test: (sim, s, p, r) => s.phase === 'calm' && s.fr[ENG] > 0.5 && r() < 1 / 40 },
    transition: { label: 'Just before a transition', test: sim => SCHEDULE.some(g => g[0] === 'trans' && sim.t === g[1] - 40) },
    random: { label: 'At a random moment', test: (sim, s, p, r) => r() < 1 / 200 }
  };
  const POLICIES = {
    none: { label: 'No other teaching moves', run: () => {} },
    routine: { label: 'Routine good practice: questions and praise', run: sim => {
      if (sim.t < sim.teacher.busyUntil) return;
      if (sim.activity().led >= 0.5 && sim.t % 15 === 0) { sim.classAct('otr'); return; }
      if (sim.t % 20 === 10) {
        const ok = sim.students.filter(s => s.fr[ENG] > 0.5 && sim.t >= s.until.away && !s.inCalm);
        if (ok.length) sim.act('praise', ok[(sim.t / 20 | 0) % ok.length].id);
      }
    } }
  };
  const METRICS = [
    { key: 'on', label: 'On-task', better: 1, unit: '%', scale: 1 },
    { key: 'learn', label: 'Lesson learned', better: 1, unit: { moment: 'pts', policy: 'pts per day' }, scale: 0.5 },
    { key: 'agi', label: 'Agitation', better: -1, unit: '%', scale: 1 },
    { key: 'settle', label: 'Time to settle', better: -1, unit: 's', scale: 5 },
    { key: 'peak', label: 'Reached peak', better: -1, unit: { moment: '% of trials', policy: 'per day' }, scale: { moment: 3, policy: 0.1 } },
    { key: 'off', label: 'Off-task', better: -1, unit: '%', scale: 1 },
    { key: 'lost', label: 'Instruction missed', better: -1, unit: { moment: 's', policy: 'min per day' }, scale: { moment: 5, policy: 0.3 } },
    { key: 'need', label: 'Pull toward the behavior\'s function', better: -1, unit: '%', scale: 2, detail: true },
    { key: 'rapport', label: 'Rapport with the teacher', better: 1, unit: 'pts', scale: 1 },
    { key: 'nbOn', label: 'Desk neighbours on-task', better: 1, unit: '%', scale: 1 },
    { key: 'nbAgi', label: 'Desk neighbours agitation', better: -1, unit: '%', scale: 1 },
    { key: 'noise', label: 'Room noise', better: -1, unit: '%', scale: 1, detail: true }
  ].concat(LEARN_KEYS.map(k => ({ key: 'L.' + k, label: LEARN[k].label, better: LEARN[k].good ? 1 : -1, unit: 'pts', scale: 0.5, learn: true })));

  // Follows a set of students through one future and reports every metric, per student.
  function Tracker(sim, ids, mode) {
    this.ids = ids; this.mode = mode; this.n = 0;
    this.nb = ids.map(id => { const s = sim.students[id]; return SIDES.map(k => s.nb[k]).filter(Boolean).map(o => o.id); });
    this.L0 = ids.map(id => LEARN_KEYS.map(k => level(sim.students[id], k)));
    this.r0 = ids.map(id => sim.students[id].rapport);
    this.k0 = ids.map(id => sim.students[id].acad + sim.students[id].know);
    this.acc = ids.map(() => ({ on: 0, agi: 0, off: 0, lost: 0, need: 0, nbOn: 0, nbAgi: 0, nbN: 0, peaks: 0, epSum: 0, epN: 0, pres: 0 }));
    this.ep = ids.map(id => { const s = sim.students[id]; return s.fr[AGI] + s.fr[ACT] > 0.08 ? 0 : -1; });
    this.prev = ids.map(id => sim.students[id].phase);
    this.noise = 0;
  }
  Tracker.prototype.step = function (sim) {
    this.n++; this.noise += sim.noise;
    this.ids.forEach((id, i) => {
      const s = sim.students[id], a = this.acc[i], f = s.fr, ag = f[AGI] + f[ACT];
      if (sim.activity().inst) { if (excused(sim, s)) a.lost++; else { a.pres++; a.on += f[ENG] + 0.5 * f[REG]; a.off += f[OFF]; } }
      a.agi += ag; a.need += s.need;
      if (s.phase === 'peak' && this.prev[i] !== 'peak') a.peaks++;
      this.prev[i] = s.phase;
      for (const o of this.nb[i]) { const q = sim.students[o]; if (excused(sim, q)) continue; a.nbOn += q.fr[ENG] + 0.5 * q.fr[REG]; a.nbAgi += q.fr[AGI] + q.fr[ACT]; a.nbN++; }
      if (this.ep[i] >= 0) { this.ep[i]++; if (ag < 0.06) { a.epSum += this.ep[i]; a.epN++; this.ep[i] = -1; if (this.mode === 'moment') this.ep[i] = -2; } }
      else if (this.ep[i] === -1 && this.mode === 'policy' && ag > 0.12) this.ep[i] = 0;
    });
  };
  Tracker.prototype.result = function (sim, days) {
    const n = Math.max(1, this.n), per = {};
    this.ids.forEach((id, i) => {
      const s = sim.students[id], a = this.acc[i], present = Math.max(1, a.pres), r = {};
      if (this.ep[i] >= 0) { a.epSum += this.ep[i]; a.epN++; }
      r.on = 100 * a.on / present; r.off = 100 * a.off / present; r.agi = 100 * a.agi / n; r.need = 100 * a.need / n;
      r.settle = a.epN ? a.epSum / a.epN : NaN;
      r.peak = this.mode === 'moment' ? (a.peaks ? 100 : 0) : a.peaks / days;
      r.lost = this.mode === 'moment' ? a.lost : a.lost / 60 / days;
      r.rapport = 100 * (s.rapport - this.r0[i]);
      r.learn = 100 * (s.acad + s.know - this.k0[i]) / days;
      r.nbOn = a.nbN ? 100 * a.nbOn / a.nbN : NaN; r.nbAgi = a.nbN ? 100 * a.nbAgi / a.nbN : NaN;
      r.noise = 100 * this.noise / n;
      LEARN_KEYS.forEach((k, j) => { r['L.' + k] = 100 * (level(s, k) - this.L0[i][j]); });
      per[id] = r;
    });
    return per;
  };

  function applySpec(sim, spec, id, force) {
    if (!spec) return;
    if (spec.kind === 'custom') return sim.applyIntervention(spec.def, id, force);
    if (force) sim.teacher.busyUntil = 0;
    return spec.cls ? sim.classAct(spec.key) : sim.act(spec.key, id);
  }
  const specIsClass = spec => !!spec && (spec.kind === 'custom' ? spec.def.target === 'class' : !!spec.cls);

  // cfg: { a, b, students: 'all' | id, when, mode: 'moment' | 'policy', window, days, trials, background, seed }
  function* runTest(cfg) {
    const br = rng32(cfg.seed || 777), bg = POLICIES[cfg.background || 'none'].run, C = CONDITIONS[cfg.when];
    const cls = specIsClass(cfg.a) || specIsClass(cfg.b), trials = [];
    const wants = s => cfg.students === 'all' || s.id === +cfg.students;
    const watch = sim => sim.students.map(s => ({ ph: s.phase, off: s.fr[OFF], req: s.requesting > 0 }));
    const hitIn = (sim, prev) => {
      if (C.test.length <= 1 || cfg.when === 'transition') return C.test(sim) ? (cls ? -1 : sim.students.filter(s => wants(s) && sim.t >= s.until.away && !s.inCalm).map(s => s.id)) : null;
      const order = sim.students.slice().sort(() => br() - 0.5);
      for (const s of order) if (wants(s) && sim.t >= s.until.away && !s.inCalm && C.test(sim, s, prev[s.id], br)) return s.id;
      return null;
    };
    if (cfg.mode === 'moment') {
      const W = cfg.window; let run = 0, work = 0;
      while (trials.length < cfg.trials && run < cfg.trials * 6) {
        // Each run starts somewhere different in the school day.
        const segs = SCHEDULE.filter(g => cfg.when === 'transition' ? g[0] === 'trans' : ACTIVITIES[g[0]].inst && g[0] !== 'trans'), g0 = segs[Math.floor(br() * segs.length)];
        const start = cfg.when === 'transition' ? Math.max(0, g0[1] - 150) : g0[1] + Math.floor(br() * Math.max(1, g0[2] - g0[1] - 300));
        const sim = new Sim({ seed: (cfg.seed || 777) + 1009 * run++, learnSpeed: cfg.learnSpeed, start: start }); sim.quiet = true;
        let prev = watch(sim), next = start + 30, per = 0;
        while (!sim.done && sim.t < SESSION_LEN - W && sim.t < start + 1500 && per < 3 && trials.length < cfg.trials) {
          bg(sim); sim.step(); work++;
          let hit = sim.t >= next ? hitIn(sim, prev) : null;
          if (Array.isArray(hit)) hit = hit.length ? hit[Math.floor(br() * hit.length)] : null;
          if (hit !== null) {
            const ids = cls ? sim.students.map(s => s.id) : [hit], A = sim.clone(), B = sim.clone();
            const ta = new Tracker(A, ids, 'moment'), tb = new Tracker(B, ids, 'moment');   // baseline taken before the intervention
            applySpec(A, cfg.a, hit, true); applySpec(B, cfg.b, hit, true);
            for (let k = 0; k < W; k++) { bg(A); A.step(); ta.step(A); bg(B); B.step(); tb.step(B); }
            trials.push({ A: ta.result(A, 1), B: tb.result(B, 1) });
            work += 2 * W; next = sim.t + 60; per++;
            yield { done: trials.length / cfg.trials };
          }
          prev = watch(sim);
          if (work % 500 === 0) yield { done: trials.length / cfg.trials };
        }
      }
    } else {
      const ids = (cfg.students === 'all' || cls) ? ROSTER.map((r, i) => i) : [+cfg.students];
      for (let r = 0; r < cfg.trials; r++) {
        const out = {};
        for (const side of ['A', 'B']) {
          const spec = cfg[side.toLowerCase()];
          let carry = null, tr = null, sim = null;
          for (let d = 0; d < cfg.days; d++) {
            sim = new Sim({ seed: (cfg.seed || 777) + 7919 * r + 131 * d, carry: carry, day: d + 1, learnSpeed: cfg.learnSpeed }); sim.quiet = true;
            if (!tr) tr = new Tracker(sim, ids, 'policy');
            let prev = watch(sim); const cool = {};
            while (!sim.done) {
              bg(sim); sim.step(); tr.step(sim);
              if (spec && !sim.done) {
                let hit = hitIn(sim, prev);
                if (Array.isArray(hit)) hit = hit.find(id => !(cool[id] > sim.t));
                if (hit != null && hit !== undefined && !(cool[hit] > sim.t)) {
                  const res = applySpec(sim, spec, hit, false);
                  if (res && res.ok !== false) cool[hit] = sim.t + 45;
                }
              }
              prev = watch(sim);
              if (sim.t % 400 === 0) yield { done: (r + (side === 'B' ? 0.5 : 0) + (d + sim.t / SESSION_LEN) / cfg.days / 2) / cfg.trials };
            }
            carry = sim.exportLearning();
          }
          out[side] = tr.result(sim, cfg.days);
        }
        trials.push(out);
      }
    }
    return trials;
  }

  // Paired comparison with a bootstrap 90% range. Per-student breakdown as well.
  function summarise(trials, seed) {
    const r = rng32(seed || 99), res = { all: {}, per: {}, n: trials.length };
    const stat = pairs => {
      pairs = pairs.filter(p => isFinite(p[0]) && isFinite(p[1]));
      const n = pairs.length; if (!n) return null;
      const d = pairs.map(p => p[0] - p[1]), mean = x => x.reduce((a, b) => a + b, 0) / x.length;
      const boots = [];
      for (let i = 0; i < 400; i++) { let s = 0; for (let j = 0; j < n; j++) s += d[Math.floor(r() * n)]; boots.push(s / n); }
      boots.sort((a, b) => a - b);
      return { a: mean(pairs.map(p => p[0])), b: mean(pairs.map(p => p[1])), d: mean(d), lo: boots[20], hi: boots[379], n: n };
    };
    for (const m of METRICS) {
      res.all[m.key] = stat(trials.map(t => { const ids = Object.keys(t.A), avg = side => ids.reduce((s, id) => s + (isFinite(t[side][id][m.key]) ? t[side][id][m.key] : 0), 0) / ids.filter(id => isFinite(t[side][id][m.key])).length; return [avg('A'), avg('B')]; }));
      ROSTER.forEach((x, id) => {
        const pairs = trials.filter(t => t.A[id]).map(t => [t.A[id][m.key], t.B[id][m.key]]);
        if (pairs.length) { (res.per[id] = res.per[id] || {})[m.key] = stat(pairs); }
      });
    }
    return res;
  }

  Sim.prototype.moveTeacher = function (x, y) {
    if (this.t < this.teacher.busyUntil) return false;
    this.teacher.tx = clamp(x, -0.6, 3.6); this.teacher.ty = clamp(y, -1.1, 1.9); this.teacher.withId = null;
    return true;
  };
  Sim.prototype.returnFromCalm = function (id) {
    const s = this.students[id];
    if (!s || !s.inCalm) return false;
    s.inCalm = false;
    const settled = s.fr[AGI] + s.fr[ACT] < 0.08;
    this.note('action', id, 'Brought ' + s.name + ' back from the calm space.', settled ? 'ok' : 'warn',
      settled ? 'Reintegration: start with a simple, familiar task before the full demand returns (Colvin & Scott, 2015).'
        : s.name + ' had not settled yet. Peers, noise and task demands all return at once.');
    this.abc.push({ t: this.t, sid: id, a: 'In the calm space', b: s.behavior, c: 'Brought back to desk', taught: 'none' });
    return true;
  };
  Sim.prototype.assignPara = function (id) {
    this.para.id = this.para.id === id ? null : id; this.para.since = this.t; this.para.warned = false;
    const who = this.para.id == null ? null : this.students[this.para.id].name;
    this.note('action', this.para.id, who ? 'Paraeducator now sitting with ' + who + '.' : 'Paraeducator back to circulating.', 'ok',
      who ? 'One-to-one adult support steadies a student. Plan to fade it: constant adult proximity can build dependence and separate students from peers (Giangreco et al., 1997).' : '');
  };

  // The automaton is stepped on a 16x16 padded copy of the grid. The one-cell border holds
  // what leaks in from the desk neighbour on each side (state 6 means nothing).
  const PW = N + 2, NONE = 6;
  function buildPad(sim, s, couple) {
    const p = s.pad, c = s.cells, gbg = sim.flags.gbg, R = sim.rand;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) p[(y + 1) * PW + x + 1] = c[y * N + x];
    for (let q = 0; q < 4; q++) {
      const side = SIDES[q], o = s.nb[side], rl = s.nbRel[side];
      // Friends pull each other along more, in both directions. Students in friction do
      // not pick up each other's engagement.
      const pr = !o || o.isolated || couple <= 0 ? 0 : couple * o.peerOut * (rl > 0 ? 1.5 : 1);
      for (let i = 0; i < N; i++) {
        const at = q === 0 ? (i + 1) * PW : q === 1 ? (i + 1) * PW + N + 1 : q === 2 ? i + 1 : (N + 1) * PW + i + 1;
        let v = NONE;
        if (pr > 0 && R() < pr) {
          v = o.cells[q === 0 ? i * N + N - 1 : q === 1 ? i * N : q === 2 ? (N - 1) * N + i : i];
          if ((rl < 0 && v === ENG) || (v === OFF && gbg && R() < 0.5)) v = NONE;
        }
        p[at] = v;
      }
    }
  }

  Sim.prototype.stepStudent = function (s, act) {
    const t = this.t, tr = s.tr, U = s.until, T = this.teacher;
    if (t < U.away) { s.isolated = true; if (act.inst) { s.lostTicks++; s.ticks++; s.dSegN[this.segI]++; this.stats.lostTicks++; } return; }
    if (U.away && t === U.away) { s.cells.fill(REG); s.m = 0.2; s.m2 = 0.1; s.pulse = 0; U.away = 0; this.note('obs', s.id, s.name + ' is back from the office.', 'ok'); }
    const mod = this.modsFor(s);
    s.peerOut = mod.peers; s.predictMod = mod.predict; s.modExcused = mod.demand <= 0.25 || mod.item >= 0.75;
    const onBreak = t < U.brk, hasItem = t < U.item || mod.item >= 0.75, hp = t < U.hp, ignoring = t < U.ignore;
    s.isolated = s.inCalm || mod.peers < 0.1;
    const p = this.seatPos(s.id);
    const d = Math.hypot(T.x - p.x, T.y - (p.y + 0.3));
    let prox = ignoring ? 0 : clamp(1 - d / 1.4, 0, 1);
    const withPara = this.para.id === s.id;
    if (withPara) prox = Math.max(prox, 0.7);
    prox = Math.max(prox, mod.prox);
    const noise = this.noise * (s.inCalm ? 0.3 : 1) * (hp ? 0.3 : 1) * mod.noise * (s.zone === 'quiet' ? 0.45 : s.zone === 'ball' ? 1.2 : 1);
    const chal = 2 * (act.difficulty - tr.skill) + 0.2 - (t < U.scaffold ? 0.5 : 0) - (withPara ? 0.25 : 0) + mod.gap;
    const gap = clamp(chal, 0, 1);
    s.chal = chal;
    const L = s.L, react = tr.react * (1 - 0.3 * L.selfcalm);
    s.gap = gap; s.prox = prox;

    // Desk neighbours: who is disruptive, who is working, and who this student is close to
    // or in friction with.
    let nbBad = 0, nbGood = 0, nbHelp = 0, relStress = 0, relCalm = 0, mates = 0;
    for (const side of SIDES) {
      const o = s.nb[side];
      if (!o || o.inCalm || t < o.until.away || s.inCalm) continue;
      const hotO = o.phase === 'accel' || o.phase === 'peak';
      mates++;
      if (hotO || problemLevel(o) > 0.55) nbBad++; else if (o.fr[ENG] > 0.5) nbGood++;
      if (o.has.helper && o.fr[ENG] > 0.4 && s.nbRel[side] >= 0) nbHelp++;
      if (s.nbRel[side] > 0) { if (hotO) relStress += 0.08; else if (problemLevel(o) < 0.25) relCalm += 0.08; }
      else if (s.nbRel[side] < 0) relStress += (0.025 * act.peer + 0.18 * (o.fr[AGI] + o.fr[ACT])) * mod.peers * o.peerOut;
    }

    // The moment-to-moment pull between neighbours leaves a small lasting trace: being
    // swept up by a disruptive neighbour makes it likelier next time, staying on task
    // beside one builds persistence, and so does working among classmates who work.
    if (mates && !s.isolated) {
      const up = s.fr[AGI] + s.fr[ACT];
      if (nbBad && up > 0.12) this.learn(s, 'copy', 0.00025, 'Got swept up when a classmate nearby was disruptive.', 'social');
      else if (nbBad && s.fr[ENG] > 0.5) this.learn(s, 'persist', 0.0002, 'Kept working beside a disruption.', 'env');
      else if (nbGood && act.inst && s.fr[ENG] > 0.5) this.learn(s, 'persist', 0.00003 * nbGood, 'Worked alongside classmates who were working.', 'social');
    }

    // Motivating operations: how much the student currently wants what each function of
    // the behavior gets. The stronger pull at this moment leads.
    const drive = (fn, m) => {
      if (fn === 'attention') return prox > 0.35 ? -0.006 * prox : s.zone ? (mates ? -0.003 : 0.0015 + 0.003 * tr.social) : 0.0028;   // playing with others is attention; being left out is not
      if (fn === 'escape') return (onBreak || s.inCalm) ? -0.02 : (0.006 * act.demand * mod.demand * (0.25 + gap) * (1 - 0.3 * L.persist) - 0.003 * (1 - act.demand * mod.demand)) * (t < U.choice ? 0.5 : 1) * (1 - 0.5 * mod.choice);
      if (fn === 'tangible') return hasItem ? -0.03 : mod.item > 0 ? -0.03 * mod.item : (s.firstThen ? 0 : 0.0022);
      if (s.def.seek) return (hp ? -0.004 : 0.003 * act.still - 0.01 * (1 - act.still)) - 0.008 * mod.sensory;
      return (clamp((noise - 0.15) * 1.8 * tr.sens, 0, 1) - m) * 0.03 + (noise > 0.2 ? 0.001 : 0);
    };
    s.m = clamp(s.m + drive(s.fn, s.m) - 0.04 * s.fr[ACT], 0, 1);   // acting out partly discharges the motivation
    s.m2 = clamp(s.m2 + drive(s.fn2, s.m2) - 0.04 * s.fr[ACT], 0, 1);
    s.lead = s.w2 * s.m2 > s.m ? s.fn2 : s.fn;
    s.need = Math.max(s.m, s.w2 * s.m2);
    s.pulse *= 0.985; s.burst *= 0.975;
    s.fatigue = clamp(s.fatigue + (act.rest ? -0.0012 : 0.00012 * act.demand * (1 - 0.4 * L.persist)), 0, 1);
    const stress = clamp(s.need * (0.3 + 0.7 * s.h) + 0.35 * noise * tr.sens + s.pulse + s.burst + s.base + relStress + (s.commOut && s.need > 0.35 ? 0.06 : 0), 0, 1.3);
    s.stress = stress;
    const calm = clamp((t < U.calm ? 0.6 : 0) + (s.inCalm ? 0.7 : 0) + (onBreak ? 0.4 : 0) + (hp ? 0.15 : 0) + (t < s.selfCalmUntil ? 0.45 : 0) + mod.calm + relCalm, 0, 1);

    // Extinction and its side effects while planned ignoring is running.
    if (ignoring && problemLevel(s) > 0.3) {
      // Teacher attention is withheld, but classmates may still be supplying it.
      const wAt = fnW(s, 'attention');
      if (wAt) s.h = clamp(s.h - 0.0012 * this.learnSpeed * wAt * (1 - 1.5 * s.audience), 0.05, 1);
      if (s.fn === 'escape') s.h = clamp(s.h + 0.0005 * this.learnSpeed, 0.05, 1);
    }

    let instr = act.structure * 0.75 + this.otrPulse * 0.35 * (0.4 + 0.6 * act.led) + prox * 0.25 +
      (s.firstThen ? 0.22 : 0) + (this.flags.gbg ? 0.12 : 0) + (t < U.choice ? 0.15 : 0) + s.rapport * 0.1 * (1 - 0.5 * L.defy) + 0.3 * mod.engage + 0.15 * mod.choice;
    instr += 0.07 * Math.min(2, nbHelp);
    instr *= (1 - 0.6 * gap) * (0.5 + 0.5 * tr.attn) * (1 - 0.35 * L.depend * (1 - prox));
    instr *= 0.3 + 0.7 * Math.min(1, mod.demand);
    if (onBreak || s.inCalm || hasItem || s.modExcused) instr = 0;
    instr = clamp(instr, 0, 1.1);

    // After a crisis a student is worn out for a good while: a second full outburst within
    // the hour is much less likely (the recovery phase in Colvin & Scott, 2015).
    s.spent *= 0.9998;
    const fresh = 1 - 0.9 * s.spent;
    const beta = 0.045 * Math.max(0, stress - 0.15) * react * fresh;
    const calmRate = Math.max(0.02, 0.055 + 0.10 * calm + 0.03 * L.selfcalm - 0.02 * stress);
    const accel = 0.05 + 0.06 * tr.react;
    const burn = 0.03 + 0.02 * tr.recov;
    const recover = 0.006 + 0.02 * tr.recov;
    const offBase = (onBreak || s.inCalm) ? 0 : (1 - 0.7 * Math.min(1, instr)) * (0.002 + 0.008 * (1 - tr.attn)) + 0.004 * s.fatigue + 0.005 * s.need * (1 - tr.react) + 0.012 * L.avoid * gap + (hasItem ? 0.05 : 0.05 * mod.item);
    const offSpread = 0.006 * (1 - 0.5 * Math.min(1, instr));
    const disengage = (0.006 + 0.01 * s.fatigue + 0.012 * (1 - tr.attn) * (1 - 0.5 * instr)) * (1 - 0.35 * L.persist) + ((onBreak || s.inCalm) ? 0.08 : 0);
    const reengage = (0.01 + 0.06 * instr) * (1 - 0.3 * L.avoid) + ((onBreak || s.inCalm) ? 0.05 : 0);
    const couple = s.inCalm ? 0 : clamp(0.5 * tr.social * act.peer * (1 + 0.8 * L.copy) * mod.peers, 0, 0.95);

    if (this.rand() < 0.025 * Math.max(0, stress - 0.15) * react * fresh) seedBlob(this, s, 5);

    // Slow learning from the conditions the student sits in.
    const calmPhase = s.phase === 'calm' || s.phase === 'trigger';
    s.waiting = false;
    if (!onBreak && !s.inCalm && !hasItem) {
      const fE = s.fr[ENG], fO = s.fr[OFF];
      if (fE > 0.5 && gap > 0.3) this.learn(s, 'persist', 0.00018, 'Kept working through hard material.');
      if (gap > 0.45 && fO > 0.4 && prox < 0.3) this.learn(s, 'avoid', 0.0004, 'Left alone with work that was too hard.');
      if (fE > 0.5) this.learn(s, 'avoid', -0.00008);
      if (nbBad) this.learn(s, 'copy', 0.0006 * tr.social * nbBad, 'Sat beside ongoing disruption.');
      else if (nbGood) this.learn(s, 'copy', -0.00008 * nbGood);
      if (this.flags.gbg && fE > 0.45) this.learn(s, 'helper', 0.00016, 'Earned team points by working alongside classmates.');
      if (withPara) this.learn(s, 'depend', 0.00035, 'Had an adult beside them for a long stretch.');
      else if (fE > 0.5 && prox < 0.25) this.learn(s, 'depend', -0.00012);
      if (s.rapport > 0.6) this.learn(s, 'defy', -0.00006);
      s.waiting = s.has.depend && !withPara && prox < 0.3 && calmPhase && fE < 0.4;
    }

    buildPad(this, s, couple);
    const c = s.cells, nx = s.next, R = this.rand, pd = s.pad;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const k = y * N + x, q = (y + 1) * PW + x + 1;
        const a0 = pd[q - PW - 1], a1 = pd[q - PW], a2 = pd[q - PW + 1], a3 = pd[q - 1], a4 = pd[q + 1], a5 = pd[q + PW - 1], a6 = pd[q + PW], a7 = pd[q + PW + 1];
        const nE = CE[a0] + CE[a1] + CE[a2] + CE[a3] + CE[a4] + CE[a5] + CE[a6] + CE[a7];
        const nO = CO[a0] + CO[a1] + CO[a2] + CO[a3] + CO[a4] + CO[a5] + CO[a6] + CO[a7];
        const nA = CA[a0] + CA[a1] + CA[a2] + CA[a3] + CA[a4] + CA[a5] + CA[a6] + CA[a7];
        const cur = c[k], r = R();
        let out = cur;
        if (cur === REG) {
          const pA = beta * nA, pE = 0.004 + instr * (0.025 + 0.042 * nE), pO = 0.5 * offBase + 2 * offSpread * nO;
          if (r < pA) out = AGI; else if (r < pA + pE) out = ENG; else if (r < pA + pE + pO) out = OFF;
        } else if (cur === ENG) {
          const pA = beta * nA * 0.5, pO = 0.35 * (0.5 * offBase + 2 * offSpread * nO);
          if (r < pA) out = AGI; else if (r < pA + pO) out = OFF; else if (r < pA + pO + disengage * (1.6 - 0.16 * nE)) out = REG;
        } else if (cur === OFF) {
          const pA = beta * nA * 1.3;
          if (r < pA) out = AGI; else if (r < pA + reengage * (1.5 - 0.14 * nO)) out = REG;
        } else if (cur === AGI) {
          if (nA >= 4 && r < accel) out = ACT;
          else { const r2 = R(); if (r2 < calmRate) out = REG; else if (r2 < calmRate + 0.008) out = REC; }
        } else if (cur === ACT) {
          if (r < burn) out = REC;
        } else if (r < recover) out = REG;
        nx[k] = out;
      }
    }
  };

  Sim.prototype.finishStudent = function (s, act) {
    const t = this.t;
    if (t < s.until.away) { s.phase = 'away'; s.behavior = 'at the office'; return 0; }
    const tmp = s.cells; s.cells = s.next; s.next = tmp;
    const cnt = [0, 0, 0, 0, 0, 0];
    let pairs = 0;
    for (let k = 0; k < CELLS; k++) {
      const v = s.cells[k]; cnt[v]++;
      if (v === ENG) { if (k % N < N - 1 && s.cells[k + 1] === ENG) pairs++; if (k + N < CELLS && s.cells[k + N] === ENG) pairs++; }
    }
    for (let i = 0; i < 6; i++) { s.raw[i] = cnt[i] / CELLS; s.fr[i] += (s.raw[i] - s.fr[i]) * 0.3; }
    // Learning state read off the automaton. Coherence: are engaged cells one solid block
    // or scattered specks? Receptivity: how open the student is to building a skill right
    // now. Vulnerability: how readily an unhelpful pattern takes hold right now.
    s.coh += ((cnt[ENG] ? pairs / (2 * cnt[ENG]) : 0) - s.coh) * 0.2;
    { const q = s.fr;
      s.recept = clamp((1.5 * q[ENG] + 1.0 * q[REG] + 0.5 * q[OFF] + 0.2 * q[AGI] + 0.05 * q[ACT] + 0.4 * q[REC]) * (0.7 + 0.6 * s.coh), 0.05, 1.8);
      s.vuln = clamp(0.6 + 1.6 * (q[AGI] + q[ACT]) + 0.5 * q[OFF] - 0.3 * q[ENG], 0.3, 2); }
    const f = s.fr, agi = f[AGI] + f[ACT], prev = s.phase;
    const recent = t - s.lastEsc < 400;
    let ph;
    if (f[ACT] > 0.2 || (prev === 'peak' && f[ACT] > 0.1)) ph = 'peak';
    else if (agi > 0.36 || f[ACT] > 0.06) ph = (prev === 'peak' || prev === 'deesc') && f[REC] > 0.25 ? 'deesc' : 'accel';
    else if (agi > 0.13) ph = (prev === 'peak' || prev === 'deesc' || prev === 'accel') && f[REC] > 0.2 ? 'deesc' : 'agitation';
    else if (f[REC] > 0.3 && recent) ph = 'deesc';
    else if (f[REC] > 0.1 && recent) ph = 'recovery';
    else if ((s.stress * s.tr.react > 0.2 || s.pulse > 0.12) && agi > 0.025) ph = 'trigger';
    else ph = 'calm';
    if (ph === 'agitation' || ph === 'accel' || ph === 'peak') { s.lastEsc = t; if (this.actKey === 'trans' || t - s.transStart < 60) s.transBad = true; }
    if (ph !== prev) {
      if (ph === 'calm' && prev === 'agitation' && t - s.lastPeak > 200 && t - s.lastSettle > 60) { s.lastSettle = t; this.learn(s, 'selfcalm', 0.025, 'Settled without things escalating.'); }
      if (ph === 'peak' && t - s.lastPeak > 90) this.learn(s, 'selfcalm', -0.02);
    }
    if (s.has.selfcalm && ph === 'agitation' && t >= s.selfCalmUntil && t - s.lastSelf > 40 && this.rand() < 0.03) {
      s.selfCalmUntil = t + 25; s.lastSelf = t; convert(this, s, AGI, REG, 0.3);
      this.note('obs', s.id, s.name + ' takes slow breaths without being asked.', 'good');
      this.vicarious(s, 'selfcalm', 0.015, 'Watched ' + s.name + ' calm down without help.', 0.6);
    }
    const B = s.def.beh;
    if (ph !== prev) {
      if (ph === 'peak') { s.needsDebrief = true; s.spent = 1; if (t - s.lastPeak > 90) { s.incidents++; this.stats.incidents++; } const fresh = t - s.lastPeak > 90; s.lastPeak = t; if (fresh) this.note('obs', s.id, s.name + ' is at peak: ' + B.peak + '.', 'warn'); }
      else if (ph === 'agitation' && (prev === 'calm' || prev === 'trigger') && t - s.lastSaid > 45 && !s.def.comm.quiet) { s.lastSaid = t; this.note('obs', s.id, s.name + ' looks agitated: ' + B.agi + '.', 'ok'); }
      else if (ph === 'accel' && prev !== 'peak' && prev !== 'deesc' && t - s.lastSaid > 30) { s.lastSaid = t; this.note('obs', s.id, s.name + ' is escalating: ' + B.acc + '.', 'warn'); }
      else if (ph === 'recovery' && s.needsDebrief && t - s.lastRec > 200) { s.lastRec = t; this.note('obs', s.id, s.name + ' is recovering. A short debrief is possible now.', 'ok'); }
    }
    s.phase = ph;
    // Data sheet: an episode runs from the first agitation until the student is settled.
    if (ph === 'agitation' || ph === 'accel' || ph === 'peak') { if (s.dEpStart < 0) { s.dEpStart = t; s.dEp++; } }
    else if (s.dEpStart >= 0 && ph !== 'deesc') { s.dDur.push(t - s.dEpStart); s.dEpStart = -1; }
    if (s.dEpStart >= 0) s.dEscT++;
    const ex = excused(this, s);
    this.fadeSeen(s);
    s.behavior = s.inCalm ? 'in the calm space' : t < s.until.brk ? 'on a short break' : t < s.until.item ? 'busy with a preferred item'
      : s.requesting ? (s.reqFn === s.fn ? B.req : s.def.req2) : ph === 'peak' ? B.peak : ph === 'accel' ? B.acc : ph === 'agitation' ? B.agi
      : (ph === 'deesc' || ph === 'recovery') ? B.rec : f[OFF] > 0.4 ? B.off : ph === 'trigger' ? 'restless, glancing around' : B.on;

    // Replacement behavior: the student asks for what they need instead of acting out.
    if (s.requesting) {
      if (t >= s.requesting) { s.requesting = 0; s.alt = clamp(s.alt - 0.03 * this.learnSpeed, 0, 1); this.stats.missed++; s.dMiss++; s.reqMissed++; s.reqAfter = t + Math.min(1800, 240 * s.reqMissed); s.unheard = true;   // a student who is not answered asks less and less
        this.note('obs', s.id, s.name + '\'s request went unanswered.', 'warn', 'Requests that get no response fade, and the old behavior comes back.'); }
    } else if (!ex && !s.commOut && t >= s.reqAfter && s.need > 0.42 && (ph === 'calm' || ph === 'trigger' || ph === 'agitation') && this.rand() < 0.02 * s.alt) {
      s.dReq++; s.requesting = t + 20 + Math.round(10 * s.def.comm.verbal); s.reqFn = s.lead;   // quieter ways of asking are easier to miss
      this.note('obs', s.id, s.name + ' is asking appropriately: ' + (s.reqFn === s.fn ? B.req : s.def.req2) + '.', 'good');
    }
    if (s.commOut && s.requesting) s.requesting = 0;

    // Peer attention. Classmates who are watching can reinforce disruptive behavior
    // whatever the teacher does (Solomon & Wahler, 1973; Broussard & Northup, 1997).
    const wA = fnW(s, 'attention');
    s.audience = 0;
    if (wA && !s.inCalm && !ex) {
      let aud = 0; const fans = [];
      for (const side of SIDES) {
        const o = s.nb[side];
        if (!o || o.inCalm || t < o.until.away) continue;
        const a = (o.fr[OFF] + o.fr[AGI] + 0.3 * o.fr[REG]) * o.tr.social * (s.nbRel[side] > 0 ? 1.6 : s.nbRel[side] < 0 ? 0.5 : 1) * (t < o.until.noAud ? 0.2 : 1) * o.peerOut;
        aud += a; if (a > 0.12) fans.push(o);
      }
      s.audience = clamp(aud * act.peer * (this.flags.gbg ? 0.4 : 1) * s.peerOut, 0, 1);
      const showy = ph === 'agitation' || ph === 'accel' || f[OFF] > 0.45;
      if (showy && fans.length && t - s.lastLaugh > 300 && this.rand() < 0.0015 * s.audience * (0.4 + 0.6 * s.tr.loud)) {
        const mk = mKey(s, 'attention');
        s.lastLaugh = t; this.stats.peerReinforced++; s.dLaugh++;
        s.h = clamp(s.h + 0.014 * (0.4 + 1.2 * s[mk]) * wA * this.learnRate(s, 'actout', 1, 'social'), 0.05, 1);
        s[mk] = clamp(s[mk] - 0.35, 0, 1);
        s.why.actout = 'Classmates laughed and watched.';
        fans.forEach(o => { o.laughAt = s.id; o.laughT = t; convert(this, o, ENG, OFF, 0.12); this.learn(o, 'copy', 0.03, 'Joined in laughing at ' + s.name + '.', 'social'); });
        this.vicarious(s, 'copy', 0.02, 'Saw classmates laugh at ' + s.name + '.', 1.4);
        this.note('obs', s.id, fans.map(o => o.name).join(' and ') + (fans.length > 1 ? ' laugh' : ' laughs') + ' at ' + s.name + '.', 'warn',
          'Peer attention is a reinforcer you do not hand out. Ignoring ' + s.name + ' yourself will not work while classmates supply it. Use a group contingency, praise the classmates who keep working, or change the seating.');
        this.abc.push({ t: t, sid: s.id, a: t - s.lastATime < 120 ? s.lastA : 'Classmates nearby were off task', b: s.behavior, c: 'Classmates laughed', taught: 'problem' });
      }
    }

    // Academic learning: time engaged, on work that is neither too hard nor too easy, in an
    // activity that teaches something (Vygotsky, 1978; Gettinger & Seibert, 2002).
    if (!ex) {
      const fit = clamp(1 - Math.abs(s.chal - 0.3) / 0.7, 0.2, 1);
      s.know = clamp(s.know + 0.00013 * f[ENG] * fit * act.teach * (1 + 0.4 * Math.min(1, this.otrPulse) * act.led) * (1 - 0.3 * s.fatigue) * (1 - 0.5 * s.know), 0, 1);
    }
    if (s.firstThen && !ex) {
      if (f[ENG] > 0.45) s.firstThen.earned++;
      if (s.firstThen.earned >= 45) {
        s.firstThen = null; s.until.item = t + 40;
        const was = fnW(s, 'tangible');
        if (was) { const mk = mKey(s, 'tangible'); s[mk] = clamp(s[mk] - 0.8, 0, 1); s.alt = clamp(s.alt + 0.1 * this.learnSpeed, 0, 1); s.h = clamp(s.h - 0.04 * this.learnSpeed, 0.05, 1); this.stats.reinforcedAppropriate++; }
        this.note('obs', s.id, s.name + ' finished the "first" and earned time with ' + (s.def.item || 'a preferred activity') + '.', 'good');
      }
    }
    if (s.inCalm && t - s.calmSince > 60 && f[AGI] + f[ACT] < 0.04 && f[REC] < 0.25) {
      s.inCalm = false; this.note('obs', s.id, s.name + ' is back from the calm space.', 'ok');
    }
    if (this.para.id === s.id && t % 30 === 0) { convert(this, s, OFF, REG, 0.3); }
    s.copyOf = null;
    for (const side of SIDES) {
      const o = s.nb[side];
      if (!o || o.inCalm || s.inCalm || t < o.until.away) continue;
      if (s.has.copy && o.fr[OFF] > 0.4 && s.copyOf == null) s.copyOf = o.id;
      if (s.has.helper && !ex && s.nbRel[side] >= 0 && f[ENG] > 0.5 && t > s.helpingUntil + 60 && (side === 'L' || side === 'R') && o.fr[OFF] > 0.4 && o.phase === 'calm' && this.rand() < 0.012) {
        s.helpingUntil = t + 12; s.helpingDir = side === 'L' ? -1 : 1; convert(this, o, OFF, REG, 0.3);
        this.note('obs', s.id, s.name + ' quietly helps ' + o.name + ' get back to work.', 'good');
      }
    }
    this.checkLearning(s);

    if (!act.inst) return 0;
    s.ticks++; s.dSegN[this.segI]++;
    if (ex) { s.lostTicks++; this.stats.lostTicks++; return 0; }
    const on = f[ENG] + 0.5 * f[REG];
    s.onSum += on; s.dSegOn[this.segI] += on;
    if (s.dEpStart < 0 && f[OFF] > 0.4) s.dOffT++;
    return on;
  };

  Sim.prototype.step = function () {
    if (this.done) return;
    const t = this.t, T = this.teacher;
    // Schedule
    if (t >= SCHEDULE[this.segI][2] && this.segI < SCHEDULE.length - 1) { this.segI++; this.changeActivity(SCHEDULE[this.segI][0], SCHEDULE[this.segI][3]); }
    const act = this.activity();
    if (act.led >= 0.5 && act !== ACTIVITIES.move) this.stats.ledTicks++;

    // Teacher walks toward target.
    const dx = T.tx - T.x, dy = T.ty - T.y, dist = Math.hypot(dx, dy);
    if (dist > 0.01) { const v = Math.min(0.4, dist); T.x += dx / dist * v; T.y += dy / dist * v; }

    this.otrPulse *= 0.93; this.spike *= 0.96;
    let loud = 0;
    for (const s of this.students) if (t >= s.until.away && !s.inCalm) loud += (1.2 * s.fr[ACT] + 0.4 * s.fr[AGI] + 0.1 * s.fr[OFF]) * s.tr.loud;
    this.noise = clamp(act.noise * (t < this.flags.quiet ? 0.5 : 1) + this.spike + loud * 0.35, 0, 1);

    // Function-relevant antecedents arrive now and then.
    if (t > 20 && act !== ACTIVITIES.move && this.erand() < 1 / 260) {
      const s = this.students[Math.floor(this.erand() * 8)];
      if (!excused(this, s) && (s.phase === 'calm' || s.phase === 'trigger') && t - s.lastATime > 90) {
        const second = this.erand() < 0.3, sc = this.scene();
        const list = second ? s.def.ants2 : s.def.ants; let text = list[Math.floor(this.erand() * list.length)];
        if (sc !== 'room') {                           // the cafeteria and playground have their own triggers
          const a = SCENE_ANTS[sc][Math.floor(this.erand() * 4)]; text = a[0];
          if (sc === 'playground' && !s.zone) text = null;
          else { this.spike += a[1]; if (a[1] && s.tr.sens > 0.5) s.pulse += 0.12; }
        } else if ((second ? s.fn2 : s.fn) === 'sensory' && !s.def.seek) this.spike += 0.3;
        if (text) this.trigger(s, text, 0.22 + 0.15 * this.erand(), second);
      }
    }
    // Friction between particular students, when they sit together.
    const e1 = this.erand(), e2 = this.erand();
    if (t > 20 && e1 < act.peer / 450) {
      const r = FRICTION[Math.floor(e2 * FRICTION.length)], a = this.students[r.a === r.victim ? r.b : r.a], v = this.students[r.victim];
      const adjacent = SIDES.some(k => v.nb[k] === a) && !v.inCalm && !a.inCalm;
      if (adjacent && !excused(this, a) && !excused(this, v) && a.peerOut * v.peerOut > 0.3 && (v.phase === 'calm' || v.phase === 'trigger') && t - v.lastATime > 60 && (problemLevel(a) > 0.2 || e2 * 3 % 1 < 0.4)) {
        this.stats.friction++;
        this.trigger(v, r.text, 0.24, false, 'These two set each other off when they sit together. Changing the seating removes the antecedent.');
        v.pulse += 0.1; v.dBother++;
        this.attend(a); a.botherAt = v.id; a.botherT = t; v.annoyedBy = a.id;
      }
    }
    // A communication system only works if the student can reach it.
    if (t > 30 && e1 > 1 - 1 / 9000) {
      const users = this.students.filter(s => s.def.comm.tool && !s.commOut && !excused(this, s));
      if (users.length) {
        const s = users[Math.floor(e2 * users.length)];
        s.commOut = true;
        this.note('event', s.id, s.name + '\'s ' + s.def.comm.tool + ' ' + ['has slid off the desk, out of reach', 'is buried under the worksheets', 'got left in the bag'][Math.floor(e2 * 97) % 3] + '.', 'warn',
          'Without it ' + s.name + ' cannot ask for anything. Use Communication support to put it back.');
      }
    }

    for (const s of this.students) this.stepStudent(s, act);
    let on = 0;
    for (const s of this.students) on += this.finishStudent(s, act);
    if (act.inst) { this.history.push(on / 8); this.onSum += on / 8; this.instTicks++; } else this.history.push(null);

    if (this.para.id != null && !this.para.warned && t - this.para.since > 360) {
      this.para.warned = true;
      this.note('obs', this.para.id, 'The paraeducator has been with ' + this.students[this.para.id].name + ' for six minutes.', 'ok',
        'Check whether the support can be faded. Students with a constant adult beside them interact less with peers and the teacher (Giangreco et al., 1997).');
    }
    this.t++;
    if (this.t >= SESSION_LEN) this.done = true;
  };

  Sim.prototype.changeActivity = function (key, label) {
    const F = this.flags, t = this.t, was = this.actKey;
    this.actKey = key; this.label = label || ACTIVITIES[key].name;
    this.enterScene();
    if (was === 'lunch') for (const s of this.students) if (s.setting && s.setting.key === 'hungry' && s.base > 0) { s.base = 0; s.fatigue = Math.max(0, s.fatigue - 0.2); }
    if (key === 'trans') {
      const pre = t < F.precorrect ? 0.45 : 0, warn = t < F.warning;   // precorrection is spoken, the warning uses the visual schedule
      for (const s of this.students) {
        if (excused(this, s)) continue;
        convert(this, s, ENG, REG, 0.5);
        const mag = (0.1 + 0.3 * s.tr.predict) * (1 - pre * (0.4 + 0.6 * s.def.comm.verbal)) * (warn ? 1 - 0.6 * s.tr.predict : 1) * (1 - 0.6 * s.L.flex) * (1 - 0.7 * s.predictMod);
        s.transStart = t; s.transBad = false;
        s.pulse += mag;
        if (mag > 0.2) { seedBlob(this, s, 5); s.lastA = 'Sudden change of activity'; s.lastATime = t; }
      }
      this.transPrepared = !!(pre || warn);
      this.note('event', null, 'Transition: materials away, next activity coming.', 'ok',
        pre || warn ? 'You prepared the class for this change, so it lands softer.'
          : 'Unannounced transitions are a common trigger. Precorrect and give a warning a minute or two ahead (Colvin et al., 1997).');
    } else {
      for (const s of this.students) {
        if (was !== 'trans' || excused(this, s)) continue;
        if (s.transBad) this.learn(s, 'flex', -0.03);
        else this.learn(s, 'flex', this.transPrepared ? 0.06 : 0.025, 'Got through a change of activity calmly' + (this.transPrepared ? ', with a warning beforehand.' : '.'));
      }
      this.note('event', null, this.label + ' begins.', 'ok');
    }
  };

  Sim.prototype.summary = function () {
    const st = this.stats, mean = this.onSum / Math.max(1, this.instTicks);
    return {
      onTask: mean, minutes: (this.t - this.t0) / 60, instMinutes: this.instTicks / 60, incidents: st.incidents,
      praise: st.praise, reprimand: st.reprimand,
      otrPerMin: st.ledTicks ? st.otr / (st.ledTicks / 60) : 0,
      lostMinutes: st.lostTicks / 60, removals: st.removals,
      reinforcedProblem: st.reinforcedProblem, reinforcedAppropriate: st.reinforcedAppropriate,
      honored: st.honored, missed: st.missed, peerReinforced: st.peerReinforced, friction: st.friction,
      learned: this.students.reduce((a, s) => a + s.know, 0) / this.students.length,
      students: this.students.map(s => ({
        name: s.name, fn: s.fn, fn2: s.fn2, seek: !!s.def.seek, hypothesis: s.hypothesis, learned: s.know,
        setting: s.setting ? s.setting.label : null, settingGood: !!(s.setting && s.setting.good), settingMet: s.settingMet,
        onTask: s.ticks ? s.onSum / s.ticks : 0, incidents: s.incidents,
        dH: s.h - s.h0, dAlt: s.alt - s.alt0, lost: s.lostTicks / 60,
        gained: s.gained.slice(), faded: s.lost.slice(), has: LEARN_KEYS.filter(k => s.has[k])
      }))
    };
  };

  const api = { Sim, N, CELLS, ROSTER, ACTIONS, CLASS_ACTIONS, ACTIVITIES, SCHEDULE, SESSION_LEN, DAY_START, clock, FUNCTIONS, STATE_NAMES, LEARN, LEARN_KEYS, ROUTE_LABEL, level, LEARN_SPEED, ZONES, REL, RELATIONS, SETTING, fnW, LEVERS, LEVER_GROUPS, PARTS, TIMES, LASTS, resolveDef, EXAMPLES, CONDITIONS, POLICIES, METRICS, runTest, summarise,
    S: { REG, ENG, OFF, AGI, ACT, REC }, problemLevel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ClassroomModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
