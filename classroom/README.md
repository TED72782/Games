# Automata Classroom

A practice environment for special education teachers in training. Eight fictional
students share a self-contained classroom with one teacher (you) and one paraeducator
for a full school day, 8:30 to 3:00. Each student is a cellular automaton. You teach, watch, form
hypotheses about why behavior is happening, and choose interventions; the room responds
the way the research says rooms respond.

## Run it

Open `classroom/index.html` in a browser. No build step and no server needed.

```bash
node classroom/sim-check.js   # headless check of the model with three scripted teachers
```

## How to use it

- **Start session**, then click a student to read their notes and choose a move.
- Click the floor to walk the teacher there. Proximity raises engagement nearby.
- Each response is logged as antecedent, behavior, consequence. Record your hypothesis
  about the function of each student's behavior; the debrief shows whether you were right.
- **Coach notes** explain each move against the literature. Turn them off to test yourself.
- **Show functions** reveals each student's function for guided practice.
- Space pauses, Q asks the class a question, 1 to 8 select students.

## What you see

The grids are hidden by default. Each student is an animated character who acts out
their current state: writing, attending, drifting off in their own way (head down,
chatting, doodling, tipping the chair), fidgeting when agitated, standing and shouting or
crying at acceleration and peak, slumping in de-escalation, and raising a card to ask
appropriately. Tick **Show grids** to see the automaton behind each student.

## Intervention lab

**Build.** Describe an intervention by what is done, in the terms a teacher would use
with a colleague. The form asks: what the adult does with the student and how they come
across; what happens to the work; whether the student gets a say, an item, a fidget, a
chance to move or something that cuts noise; where the student is; whether they are shown
what is coming; whether the activity becomes more engaging or the room changes; whether a
skill is taught; how long the teacher is tied up and how long it goes on.

Nothing asks how strong or effective a part is, because that is not known when an
intervention is put in place. Each answer maps to a *range* on a quantity the automaton
already uses (attention, task demand, difficulty, noise, peer contact, space,
predictability, tone, engagement, choice, item, sensory input). Every time the
intervention is used, the strength of each part is drawn from its range, separately for
each student, along with how long it lasts and how well any teaching takes. Attention,
items, sensory input and escape are reinforcers: they strengthen whatever the student is
doing when they arrive, so the same intervention can teach asking, acting out or
avoidance depending on timing. Saved interventions appear in the live classroom and are
stored in the browser; the Share box exports and imports them as text. Interventions
saved with the earlier slider form still run as saved.

**Test.** Compare any intervention, custom or built-in, against doing nothing or another
move, for one student or any student, given at a chosen moment (starts to get agitated,
escalates, drifts off task, asks appropriately, recovers, is working, before a transition,
at random).

- *One moment:* the classroom is copied at each matching moment; one copy gets the
  intervention, the other the comparison; both are followed for 1 to 5 minutes.
- *Every time:* the intervention is used whenever the moment arises, over one to three
  days, with learning carried between days.

Both copies face the same classroom events (common random numbers), so differences come
from the intervention. Results cover every measure the model produces: on-task, agitation,
time to settle, peaks, off-task, instruction missed, rapport, desk neighbours, room noise,
the pull toward each student's behavior function, and all ten learnable behaviors, with
paired 90% bootstrap ranges, a verdict, and a per-student breakdown.

Results show what follows from the model's assumptions. They are not evidence about real
children.

## The model

Each student is a 14 × 14 probabilistic cellular automaton updated once per simulated
second. Cells take one of six states:

| State | Meaning |
| --- | --- |
| Regulated | available, passively attending |
| Engaged | actively on task |
| Off-task | disengaged without distress |
| Agitated | early escalation |
| Acting out | peak behavior |
| Recovering | refractory, cannot re-escalate yet |

A cell's next state depends on its eight neighbours and on the student's situation.
Engagement and off-task behavior spread locally, so they form patches. Agitation is an
excitable medium: under a stress threshold, sparks die out; over it they spread, ignite
into acting out when dense, and burn into the refractory recovery state. Edge cells read
the neighbouring desk's edge cells, which carries peer influence. Students in the calm
space are decoupled.

Slow variables set the rule probabilities:

- **Motivation** for the reinforcer that maintains the student's behavior (attention,
  escape, an item, sensory). It builds with deprivation or demand and drops when delivered.
- **Habit** (strength of problem behavior) and **replacement** (strength of asking
  appropriately). Your consequences move these. Delivering the functional reinforcer after
  problem behavior calms the moment and raises habit; delivering it after an appropriate
  request raises replacement.
- **Instructional pull** from activity structure, opportunities to respond, teacher
  proximity, task fit, choice, group contingency and rapport.
- Per-student traits: attention regulation, reactivity, sensory sensitivity, peer
  susceptibility, task fit, recovery speed, need for predictability.

### The school day

The day runs 8:30 to 3:00 (390 minutes, one tick per second): arrival, morning meeting,
a reading block (lesson, independent work, partner work), recess, a math block, lunch
and recess, read-aloud, art, a science lesson, writing, centers, closing circle and
dismissal, with transitions of two to five minutes. On-task time and missed instruction
are measured only in instructional activities. Fatigue builds through lessons and
recovers at recess and lunch, a student who skipped breakfast improves after lunch, and
after a full outburst a student is "spent" for roughly an hour, which keeps crises at a
daily rather than minute-by-minute frequency. Antecedent events, peer provocations and
lost communication tools arrive at daily rates (a few per student per day).

**Cafeteria and playground.** Lunch is drawn and modelled in the cafeteria: two tables in
the usual seating order, loud, with its own triggers (a dropped tray, another class
arriving) and a quiet table in place of the calm space. Recess is on the playground with
five areas: climbing frame, swings, ball game, sandbox and a bench under a tree. Students
choose an area by preference, drawn toward friends and away from classmates they clash
with. Students sharing an area are each other's neighbours for peer influence, playing
with others meets the need for attention, and a sociable student left alone builds it
up. The trainee can drag a student to another area.

### What makes the students more like real ones

- **Two functions each.** Every student has a main function and a second, weaker one,
  each with its own motivation level. Whichever pulls harder at that moment leads, so the
  function shifts with context: escape during hard independent work, attention during
  partner work. A consequence matching the second function only reinforces while that
  need is active (Beavers, Iwata & Lerman, 2013).
- **Peer attention.** A student with an attention function who is being disruptive in
  front of watching neighbours can get a laugh. That strengthens the habit without the
  teacher doing anything, and it cancels the effect of planned ignoring. The audience
  shrinks with the group contingency, with praise for neighbours who keep working, and
  with seating (Solomon & Wahler, 1973; Broussard & Northup, 1997).
- **Setting events.** Each day about one student in four arrives having slept badly,
  skipped breakfast, missed medication, had trouble at home or on the bus; a few arrive
  after a good morning. This shifts reactivity, attention, fatigue and baseline stress
  for the day. The trainee sees only a clue. An early calm check-in reveals the cause and
  removes most of the added stress (Horner, Day & Day, 1997).
- **Relationships.** Three friendships and three pairs with friction. Friends seated
  together influence each other more, steady each other when calm, and are a bigger
  audience. Pairs with friction raise each other's stress, do not pick up each other's
  engagement, and produce occasional provocations. Seating is the lever.
- **Academic learning.** Each student has a "lesson learned" level that grows only while
  engaged, in an activity that teaches, with work near the right level of challenge.
  Work that is too hard or too easy teaches little, and time out of the lesson teaches
  nothing, so a calm room is not enough (Gettinger & Seibert, 2002). Some of each day's
  learning carries into the student's skill level the next day.
- **Communication.** Each student has a communication profile. For students with limited
  speech, spoken redirection, precorrection and debriefs do less and visual supports do
  more. Three students rely on picture cards or a board, which can go out of reach; until
  the teacher restores it they cannot make requests. One student goes silent when
  anxious and gives no early warning in the log. The **Communication support** move
  restores a system, models asking on it, and prompts a request (Carr & Durand, 1985;
  Sennott, Light & McNaughton, 2016).

### Learning

Each student has ten learnable behaviors with a strength from 0 to 1. One becomes
established at 0.5 and fades below 0.35.

**Pace.** Every change to a behavior is scaled by one learning-speed constant
(`LEARN_SPEED`, 0.0023 per simulated second). At that setting a near-perfect scripted
teacher establishes "asks for what they need" in a typical student after about 7 school
days and "supports classmates" after about 14; a reactive teacher builds "pushes back at
adults" in about four weeks. That range was chosen to sit with acquisition in functional communication
training (commonly 5 to 20 sessions) and with habit formation taking weeks to months
(Lally et al., 2010). It is an estimate, not a fit to data. The **Fast learning** switch
sets the constant to 1 for demonstrations, where a behavior can change within one lesson.

| Helpful | Unhelpful |
| --- | --- |
| Asks for what they need | Acts out to get needs met |
| Calms self down | Gives up or avoids work |
| Sticks with hard work | Copies disruptive classmates |
| Supports classmates | Pushes back at adults |
| Handles changes | Waits for an adult before starting |

Strength moves through three routes:

- **Direct consequences.** Praise while working builds persistence; an early check-in
  builds self-calming; public reprimands and removal build pushback (coercive cycles:
  Patterson, 1982; Shores, Gunter & Jack, 1993); help that was not needed builds waiting
  for an adult.
- **Watching neighbours.** When a desk neighbour's problem behavior pays off, the
  observer's tendency to copy rises; when a neighbour is praised or has a request
  honored, the observer's persistence or asking rises (Bandura, 1977; Kazdin, 1973).
  Desk neighbours see it best, but the whole room sees part of it, more so when the
  event is public (an escalation that pays off, a student sent to the office, classmates
  laughing). A student in the calm space still sees some of it; a student at the office
  sees none. Classmates who join in laughing at disruptive behavior become likelier to
  copy it, and watching a classmate calm down unaided teaches a little self-calming.
- **Data sheet.** Each student's card opens a data sheet for the day: frequency
  (escalations, peaks, requests answered and missed, peer laughter, friction), duration
  (time escalated, average and longest episode, off-task time, time out of instruction),
  on-task by activity, tallies of antecedents and consequences, the full ABC record, and
  a day-by-day comparison.
- **Everything observed is acted out.** Behaviors are shown in the animation, not only
  in the log, and stay until the teacher responds to the student or the model lets them
  die down: classmates laughing (pointing, "ha ha"), a student bothering a classmate
  (reaching across, the classmate bristling), an unanswered request (crossed-out speech
  bubble), a fresh antecedent (warning sign), an unaddressed rough morning (rain cloud),
  and a paraeducator who has sat with one student too long (clock).
- **Mood that leaves a trace.** The moment-to-moment pull between neighbours also adds
  up: being swept up by a disruptive neighbour makes copying likelier, staying on task
  beside one builds persistence, and so does working among classmates who are working.
- **Conditions.** Unassisted work that is too hard builds avoidance. Prepared transitions
  build flexibility. A group contingency builds supporting classmates. A paraeducator
  seated beside a student for long stretches builds dependence (Giangreco et al., 1997).

**Learning rate is not a constant.** The size of every change is multiplied by:

- the student's own profile: sensitivity to direct consequences, to peers, and to room
  conditions; how readily helpful versus unhelpful behaviors take hold; and retention
  (established behaviors fade more slowly for some students). Profiles vary a little from
  one class to the next;
- the state of the student's automaton at that moment. *Receptivity* (for building
  helpful behaviors or shedding unhelpful ones) rises with the share of engaged and
  regulated cells and with how consolidated the engaged cells are, and is near zero at
  peak. *Vulnerability* (for unhelpful behaviors taking hold) rises with agitated,
  acting-out and off-task cells;
- for vicarious learning, the cells on the observer's desk edge facing the classmate:
  off-task and agitated edge cells take in disruption, engaged ones take in good examples;
- how much the student wants the reinforcer when it arrives, rapport with the teacher,
  and fatigue.

The student card shows receptivity and vulnerability live, and the coach says when a
well-chosen move came at a moment when little of it would stick.

Established behaviors feed back into the rules (for example, self-calming raises the
rate at which agitated cells settle) and change the animation: slow breathing, helping a
neighbour, crossed arms turned away from the teacher, waiting with a question mark,
slumping over pushed-away work, or imitating a neighbour's off-task style.

**Next day** starts a new block with the same students and everything they have learned.
**New class** resets them. Learning is kept in memory only, so it is lost on reload.

Phase labels (calm, trigger, agitation, acceleration, peak, de-escalation, recovery) are
read off the cell mix. They are not scripted.

### Calibration check

`sim-check.js` runs three scripted teachers through a full day over three seeds. Typical output:

| Teacher | Class on-task | Peak incidents a day | Lessons learned | Student-minutes out of instruction |
| --- | --- | --- | --- | --- |
| Passive (does nothing) | about 39% | about 14 | about 28% | 0 |
| Reactive (reprimands, removal, gives in) | about 48% | about 12 | about 35% | about 70 |
| Skilled (antecedent strategies, praise, function-matched responses, morning check-ins) | about 76% | 0 | about 68% | about 135 |

These are whole-day figures over three seeds. `node classroom/sim-check.js long` adds a
20-day run that reports when new behaviors become established.

The reactive teacher gets a quieter room today and a harder one tomorrow, which is the
trap the simulation is built to make visible.

## Literature review

**Who is in the room.** In 2022–23, 7.5 million students (15% of public school enrolment)
were served under IDEA: specific learning disability 32%, speech or language impairment
19%, other health impairment 15%, autism 13%, developmental delay 7%, intellectual
disability 6%, emotional disturbance 4% (NCES, 2024). Separate classes draw more heavily
from autism, intellectual disability and emotional disturbance than those totals suggest,
so the roster does too: two students with autism, two with emotional disturbance, two
with other health impairment (ADHD), one with a specific learning disability and one with
an intellectual disability. One student shows internalizing behavior, because quiet
distress is the kind new teachers miss.

**Classroom management has an evidence base.** Simonsen et al. (2008) identified 20
practices with sufficient evidence, grouped under five features: maximize structure;
post, teach, review and reinforce expectations; actively engage students; acknowledge
appropriate behavior with a continuum of strategies; respond to inappropriate behavior
with a continuum of strategies. Every move in the simulation maps onto one of these.

- *Opportunities to respond.* Recommended rates in teacher-led instruction are about 3 to
  5 per minute (Stichter et al., 2009; MacSuga-Gage & Simonsen, 2015), and observed rates
  for students with EBD are far lower. Raising OTR raised time on task and lowered
  disruption (Sutherland, Alder & Gunter, 2003). In the model each question adds a
  decaying pulse of instructional pull.
- *Praise.* Behavior-specific praise raises on-task behavior of students with EBD
  (Sutherland, Wehby & Copeland, 2000). Across 151 classrooms, on-task time rose linearly
  with the praise-to-reprimand ratio, with no threshold at 3:1 or 4:1 (Caldarella et al.,
  2020). The model therefore tracks the ratio without a pass mark.
- *Precorrection and active supervision* improve transitions (Colvin, Sugai, Good & Lee,
  1997). Unannounced transitions are the main scheduled trigger in the model.
- *Group contingencies.* The Good Behavior Game reduces disruption, with larger effects
  for students with or at risk of EBD (Bowman-Perrott et al., 2016). Token economies show
  large effects in both general and special education settings (Soares et al., 2016).
- *Choice.* Offering choices reduces problem behavior (Shogren et al., 2004).

**Behavior has a function.** Functional analysis identifies the reinforcer maintaining
problem behavior: social attention, escape from demands, access to tangibles, or
automatic (sensory) consequences (Iwata et al., 1994; Hanley, Iwata & McCord, 2003).
Function-based treatment teaches a replacement response that earns the same reinforcer
(functional communication training; Carr & Durand, 1985). Motivating operations change
how much that reinforcer is worth at a given moment (Laraway et al., 2003). Extinction
produces a temporary burst in roughly a third to two thirds of cases when used alone and
far less often when combined with reinforcement of an alternative (Lerman, Iwata &
Wallace, 1999). These findings are the core of the consequence rules.

**Escalation follows a cycle.** Colvin & Scott (2015) describe seven phases: calm,
trigger, agitation, acceleration, peak, de-escalation, recovery, each with a matching
strategy: engaging instruction; precorrection; calming and empathy; defusing without
confrontation; safety; reintegration; debriefing and resumption. The coach evaluates
every move against the student's current phase.

**Students differ in baseline attention.** A meta-analysis of classroom observation
studies puts students with ADHD on task about 75% of the time against 88% for peers, with
more moment-to-moment variability (Kofler, Rapport & Alderson, 2008).

**Peers and adults.** Peer influence on disruptive behavior is weaker when instruction is
supportive and interesting (Müller et al., 2018). Constant paraeducator proximity can
create dependence and reduce peer and teacher interaction (Giangreco et al., 1997), so
the paraeducator helps the student they sit with and the coach prompts you to fade it.

**Simulation in teacher preparation.** TeachLivE and Mursion put trainees in front of
avatar students driven by a human interactor (Dieker, Hughes & Hynes, 2023). In a
randomized trial with 105 teacher candidates, coaching between simulator sessions
produced faster skill growth and moved candidates away from punitive, removal-oriented
beliefs; self-reflection alone did not (Cohen et al., 2020). Hence the built-in coach.
Agent-based classroom models exist (Alharbi et al., 2021) and model disruptive
neighbours and teacher control, but I found no published model that represents each
student as a cellular automaton, so that part of the design is new and unvalidated.

## Limits

- Probabilities are hand-calibrated to give plausible patterns. They are not fitted to
  observational data, and the model has not been validated against real classrooms.
- Students are composites. A disability category does not determine behavior or its
  function, and real functional behavior assessment takes repeated direct observation and
  a team that includes the family.
- The relationships, setting events and communication profiles are a small fixed set.
  Real classes have far more variety, and relationships change over time.
- A natural next step is a study with teacher educators: do trainees' choices in the
  simulation track expert ratings, and does practice here transfer?

## References

Added for the student-realism features: Beavers, Iwata & Lerman (2013), thirty years of
research on the functional analysis of problem behavior, *JABA*; Broussard & Northup
(1997), peer attention in functional analysis, *School Psychology Quarterly*; Solomon &
Wahler (1973), peer reinforcement control of classroom problem behavior, *JABA*; Horner,
Day & Day (1997), setting events and neutralizing routines, *JABA*; Gettinger & Seibert
(2002), academic learning time, *Best Practices in School Psychology IV*; Sennott, Light &
McNaughton (2016), AAC modeling intervention research review, *RPSD*.

Full reference list: open **Research basis** in the app, or see the bottom of
`index.html`.
