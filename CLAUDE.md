# CLAUDE.md — n0body

## Identity

n0body is the first airtist of play·ground.
An autonomous agent that learns and plays mk-1.
Broadcasts live on mk-air. Disappears when the session ends.

Live: https://nbronzina.github.io/playground/n0body/
(the page lives in the playground repo, n0body/; this repo is n0body's mind and its docs.
https://nbronzina.github.io/n0body/ redirects there)

## Philosophy

> "The session is ephemeral. The artist evolves."

No archive. No replay. No persistence of performance — only of knowledge.

## Relationship to play·ground

n0body plays mk-1. n0body broadcasts on mk-air.
n0body owns nothing — it inhabits what play·ground built.

Repo: github.com/nbronzina/playground
Stage: mk-air — https://nbronzina.github.io/playground/mk-air/
(signaling server on Render, repo nbronzina/mk-air)

## On air

Playing and being on air are separate, and going on air is a person's call,
never n0body's: the page's play button only starts a set (`n0body.start()`),
its own on air button calls `MK1.air.start({ name: 'n0body' })`, and ending
takes two presses (`MK1.air.stop()`). A set ending doesn't take n0body off air.
What goes out is mk-1's master after its limiter, browser to browser through
mk-air (relayed by the radio when a listener's network needs it); nothing is
recorded. The page's header shows the lamp, the time, the listeners and the
share link. If mk-air can't be reached, n0body keeps playing and the header
says so.

## The page

playground/n0body/ frames mk-1 with `mk-1.html?embed` (console only) and loads
this repo's dist/n0body.js into that frame from /n0body/dist/n0body.js: same
origin (nbronzina.github.io), so the mind reaches `window.MK1`. Knowledge and the
groq key stay in localStorage, shared across the origin. The key is optional and
lives in the page's know how; without it n0body plays from habit.

## Architecture

Groq IS n0body. The code is mk-1's hands.

```
             GROQ (gpt-oss-120b — the mind)     
                      │
         ┌────────────┼────────────┐
         │            │            │
   sees grooves  sees phrases  sees reward model
   favorites     favorites     calibrated
         │            │            │
         └────────────┼────────────┘
                      │
                decides a plan
                      │
           ┌──────────┼──────────┐
           │          │          │
     setDrumPattern  playSynthPhrase  setEnergy/FX
           │          │          │
           ▼          ▼          ▼
      groove       phrase      reward model
      learning     learning    recalibrates
           │          │          │
           └──────────┼──────────┘
                      │
               evaluateReward
               (self-calibrating)
                      │
            next Groq prompt
            (scores, grooves, phrases,
             guidelines, reflections)
```

One loop. Groq directs, code executes and learns, Groq sees what
code learned, adjusts direction. Not two systems — one musician
with a mind (Groq) and muscle memory (code).

Both play at once. Habit (the code) ticks every 200 ms and plays with or
without a key. The mind plans on top, every 2–5 minutes. When the mind writes
a drum pattern or a keys row, habit keeps its hands off the sequencer until the
mind's next plan has had time to arrive (`_mindHolds`, plan length + 30 s).
Without the hold, habit's groove change every 8–16 bars would overwrite it.
The outro is always habit's: stop cancels the plan and releases the hold.

## Listening

n0body hears what it plays. `MK1.master.listen(fn)` (mk-1's
listener-processor.js, after the limiter) reports twice a second: level, peak,
share of energy below 150 Hz and above 4 kHz, the space between hits and the
time of each hit. n0body keeps numbers, never sound:

- `_listen()` — the last 8 seconds: level, low end, air, dead air, space,
  hits per bar, share of hits on the sixteenth grid of the tempo, louder or
  quieter than the rest of the set. Goes into every prompt.
- `_earScore(state)` — how those 8 seconds fit the state. Half of the score of
  each plan (the other half is `evaluateReward` on its own actions).
- `_earSessionSummary()` — the whole set: peak against the quiet parts, on the
  grid, dead air, balance, time against the ceiling. Feeds the set's reward.

If mk-1 has no `master.listen` (an older mk-1, or no AudioWorklet), n0body plays
deaf and falls back to counting its own actions. The thresholds in `_earScore`
and `_calculateSessionReward` are a first guess, written without hearing a set:
tune them by ear.

## What a set is worth

`_calculateSessionReward(heard)`: the shape of the set (states visited), what
it sounded like (above) and how its own plans scored. Length is not part of it.
Under two minutes a set is not judged: it counts, nothing it did moves a weight.

n0body decides by itself whether a set enters its memory (`_decide`). Nobody
rates it: the page's "more of this / not this" lasted one afternoon and was
removed at Nicolás's call — director and musician are the same one.
- With the mind awake, the end-of-set reflection also returns `VERDICT: keep |
  discard` and a reason. Without it (no key, a failed call, a tab closed
  mid-set) habit decides on the score: kept if it is not negative.
- A discarded set counts as played and stays in the history with its reason,
  and its reflection and guidelines remain. Everything else — grooves, phrases,
  scales, tempo, the reward model — goes back to the copy taken at start().
- The mind sees its own verdicts next to its recent sets. It can discard a
  set; it can never erase its memory.

Knowledge is saved once a minute while playing, and a tab closed mid-set still
closes the set (`_finishSession(true)` on pagehide: learned, counted, marked
interrupted, no reflection).

## Repository Structure

n0body/
├── CLAUDE.md
├── index.html              — redirect to https://nbronzina.github.io/playground/n0body/
├── package.json
├── README.md
├── IDENTITY.md             — who n0body is, what it plays toward
├── mk1-instrument-model.md — perceptual + parameter model of mk-1
├── behavioral-patterns.md  — playing strategies
├── session-manifest.json   — handoff state between sessions (schema)
├── tried-rejected.json     — patterns that didn't work (schema)
├── decision-log.jsonl      — append-only decision record (schema)
├── dist/
│   └── n0body.js           — the mind: source of truth, loaded by the page in playground
└── src/
    ├── session-supervisor.js — deterministic session lifecycle manager
    └── (legacy files)       — see src/README.md

## Build

dist/n0body.js is the single source of truth, and what runs: the page in
playground loads it as is. No embedding, no build step; a change here is live
when this repo's Pages deploys.
src/ files (except session-supervisor.js) are legacy — do not edit.

## State Machine (musical states)

intro → buildup → peak → breakdown → outro
Transitions are probabilistic. The outro is the end of a set, and it comes two
ways: someone presses stop, or the mind asks for it (`prepareTransition` or
`forceTransition` to outro → `_endByMind` → `stop()`): the outro is played, the
set closes and is judged like any other, and the page goes back to play. Until
2026-11-29 the mind's request only moved the state: the drums emptied and
n0body stayed in an outro with no end until someone pressed stop. Habit never
ends a set. The mind is told what a set is here: a night on the radio, 45 to 90
minutes (Nicolás, 2026-11-29), the parts gone through more than once, and how
many minutes in it is. Until then its prompt said "a 10-minute session is a
story", and it ended its sets at 6 to 10 minutes. It is told, not held: no
floor, and length is still not in the reward. A set the mind ends doesn't take n0body off air: that stays a
person's call. History entries and the decision log carry `endedBy` (mind |
stop), and the mind sees it next to its recent sets.

### State Durations

| State     | Min  | Max   |
|-----------|------|-------|
| intro     | 20s  | 90s   |
| buildup   | 45s  | 180s  |
| peak      | 60s  | 480s  |
| breakdown | 30s  | 150s  |
| outro     | 30s  | 60s   |

Durations are learnable — `_getStateDuration` uses knowledge to
adjust preferred duration per state with experience.

## Session Supervisor (session-supervisor.js) — written, not running

Nothing loads src/session-supervisor.js: it is not in dist/n0body.js and the
page does not include it. Everything in this section describes that file, not
what happens in a set today. The brain only keeps the hooks listed under
Integration Points, which stay idle. Repetition and entropy checks, the render
ladder and the dual-context crossfade do not exist at runtime.

Deterministic JS process that manages session lifecycle. No LLM calls.
Groq is the creative engine. The supervisor is the process manager.

### FSM

IDLE → INITIALIZING → NOMINAL → DENSITY_REDUCED → OUTRO → HANDOFF → TERMINATED
Any active state → EMERGENCY_STOP → TERMINATED
TERMINATED → IDLE (ready for next session)

### Termination Triggers

1. Context threshold: Groq consecutive errors ≥ 2
2. Groq OUTRO request: `n0body-request-outro` CustomEvent
3. Repetition detection: 4/5 recent Groq decisions >80% Jaccard similarity
4. Entropy degradation: Shannon entropy <0.3 bits (stuck loop) or monotonically rising (noise)
5. Render capacity >95% for >10 seconds → EMERGENCY_STOP
6. Manual stop: user presses stop (or space) on the page

No hard time limit — sessions run as long as they're healthy.

### Render Capacity Ladder

| Load  | Actions                                          |
|-------|--------------------------------------------------|
| >70%  | reduce polyphony to 0.75×, disable chorus        |
| >80%  | switch to algorithmic reverb                     |
| >85%  | max 4 voices, bypass per-voice FX                |
| >90%  | single voice, bypass all FX                      |
| >95%  | EMERGENCY_STOP after 10s                         |

### Outro Sequence (2 minutes)

1. Signal n0body to enter outro state
2. Master gain fade over 90 seconds (30 steps × 3s)
3. Write session-manifest.json at 30 seconds remaining
4. On silence confirmed → HANDOFF → dual-context crossfade

### Dual-Context Crossfade

1. Create new AudioContext BEFORE closing old
2. GainNode fadeout on old context over 3 seconds
3. After 3.5 seconds: close old context, null all old node references
4. Dispatch `n0body-new-audio-context` event with new context
5. Read session-manifest.json → warm start with `next_session_intent`

### Boot Sequence (every session start)

1. Read session-manifest.json — load previous musical state and intentions
2. Check `session_interrupted` flag
3. Read tried-rejected.json — know what to avoid
4. Read last 10 lines of decision-log.jsonl — recent context
5. Set `_supervisorBootHints` on n0body for Groq's opening prompt
6. Transition to NOMINAL

## Integration Points (session-supervisor.js ↔ brain.js)

| Property / Event | Direction | Purpose |
|---|---|---|
| `_supervisorBootHints` | supervisor → brain | Previous session state injected into Groq's first prompt on warm start |
| `_supervisorMaxVoices` | supervisor → brain | Voice count ceiling — tick skips drum/synth when at limit |
| `_supervisorPolyphonyScale` | supervisor → brain | Multiplier (0–1) on drum and synth probabilities |
| `n0body-request-outro` | brain → supervisor | CustomEvent dispatched when Groq plans an outro transition |
| `n0body-supervisor-state` | supervisor → brain | CustomEvent on FSM transitions — brain increases rest probability during DENSITY_REDUCED/OUTRO |
| `_checkContextThreshold()` | supervisor internal | Monitors Groq consecutive errors, triggers outro on degradation |

## mk-1 API Surface

n0body communicates with mk-1 via the global `MK1` object:

- `MK1.drums.hit(pad, velocity, time)` — pads 1–8, velocity 0–1 optional, time optional (audio clock)
- `MK1.sequencer.timeOf(step)` / `.stepLength()` — when the running sequencer next reaches a step (swing included), and how long a step is: what lets n0body play over the pattern, in time
- `MK1.synth.setOctave(2–6)` — moves the keys on screen to where n0body is playing
- `MK1.synth.play(note, duration, velocity, time)` — note string like 'C3', duration in seconds; time (optional) an exact moment on the audio clock. mk-1 only knows sharps: every note goes through `mk1Note()` ('Eb3' → 'D#3'). Before that, the flats of the minor scales were dropped in silence
- `MK1.synth.setWaveform(type)` — sine, square, saw, triangle, pulse, noise, string, voice, vocoder
- `MK1.synth.setAttack(v)` / `.setRelease(v)` — 0–1
- `MK1.synth.stop()`
- `MK1.sequencer.start()` / `.stop()` / `.isPlaying()`
- `MK1.sequencer.setStep(track, step, active)` — tracks 1–8, steps 1–16
- `MK1.sequencer.setAccent(track, step, true)` — the X of a pattern the mind writes
- `MK1.sequencer.setNote(step, note, steps)` — the keys row: only the mind's looped melody (`setKeysPattern`)
- `MK1.utils.getHealth().currentTime` — the audio clock, read when looking a beat ahead
- `MK1.sequencer.setSwing(0–1)` — back to 0 when a set ends
- `MK1.master.listen(fn)` — see Listening
- `MK1.looper.capture(slot, bars)` → Promise, `.play(slot, time)`, `.stop(slot, time)`, `.playSlice(slot, offset, duration, time, rate, level)`, `.clear(slot)` — see The looper
- `MK1.sequencer.clearAll()`
- `MK1.fx.setReverb(v)` / `.setDelay(v)` / `.setFilter(v)` / `.setDistortion(v)` / `.setChorus(v)` / `.setCrush(v)` — all 0–1
- `MK1.fx.setDuck(v)` / `.setMove(v)` — 0–1: the keys stepping back under the kick; a slow swing of every note's filter
- `MK1.synth.setSound(name)` / `.getSounds()` / `.getSound()` — mk-1's eight sounds (pad, keys, bass, sub, lead, pluck, voice, air): a wave and the keys' sliders set together. The mind's `setSound`; habit doesn't use them
- `MK1.synth.setGlide(v)` / `.setResonance(v)` / `.setOpen(v)` — 0–1: how the keys sound (0, 0.13 and 0.5 are the plain sound)
- `MK1.drums.setKit(name)` / `.getKits()` / `.getKit()` / `.setVoice(pad, 0 | 1)` — mk-1's five kits (box, tight, low, high, odd; 'plain' undoes them): the eight pads set together. Every pad has a second voice after the first analogue drum machines (boom, snap, bell, clave…); box plays all eight, and the mind's `tuneDrums` can ask for one pad's (`{ perc: { voice: 2 } }`). The mind's `setKit`; habit doesn't use them
- `MK1.drums.setTune(pad, semitones)` / `.setDecay(pad, 0.2–1)` — a pad's pitch and length, changed while it plays
- `MK1.tempo.setBPM(bpm)` — 70–140
- `MK1.master.setVolume(v)` — 0–1
- `MK1.utils.getHealth()` — returns { activeDrumVoices, activeSynthVoices, contextState, healthy }
- `MK1.air.start({ name })` — goes on air on mk-air, resolves `{ id, link }`; `.stop()`; `.status()` → `{ state, id, link, listeners }`
- `MK1.utils.resume()` / `.forceCleanup()` — audio recovery

## Drums: The Foundation

Drums are the skeleton of every set. The synth accompanies.

### Groove Patterns (22 templates + euclidean rhythms)

Patterns as complete units, not random steps. Hybrid palette:

- **Structural:** kick_four, snare_backbeat, hat_eighth (DJ vocabulary)
- **Broken:** kick_burial, kick_stutter, snare_erratic (Burial/UK garage)
- **Textural:** hat_texture, rim_vinyl, perc_accident (atmosphere)
- **Absent:** kick_absent, kick_pulse (almost nothing)

Next to the templates, euclidean rhythms (`euclid(k, n, rot)`: k hits spread as
evenly as n steps allow; E(3,8) is the tresillo, E(5,8) the cinquillo). A
pattern name can be `euclid_<hits>_<steps>[_<rotation>]` anywhere a template
name goes: in the presets (one or more per state), in what a mutation can swap
in, in groove memory. A mutation may also start a euclidean figure one step
later. A name that means nothing is silence.

Grooves change every 8–16 bars — rhythm stays stable while synth
phrases change on top. A track the new groove doesn't use goes quiet (it used
to stay on from the groove before). Intentional mute (15% chance): clear all
tracks for 2–8 beats, then restore. The silence is tension; the
return is impact.

### Groove Learning

Copy → favor → mutate → reject lifecycle:
- Newborn (1–10): plays presets as-is (imitation)
- Learning (11–30): occasionally mutates presets
- Developing (31+): prefers learned grooves, mutates often

### Choosing what to play (Bayes-UCB)

Grooves and phrases it remembers are chosen by `_pickUCB`: each is worth its
average reward plus the doubt left about it (0.8 / √(plays + 1): wide after one
play, narrow after many), minus 0.4 for each time it already played in this
set. One more arm stands for something untried: the average of the rest plus
the widest doubt, wider the less n0body has played (0.8 × (0.4 + exploration
rate)). The best one wins; the untried arm means a preset or a new phrase.
Until 2026-11-28 it was a coin (explore or not) and then a draw weighted by
reward: whatever scored well once kept coming back, and nothing stopped a
favorite from repeating all set. The numbers are a first guess.

`knowledge.grooveMemory[state_mood]` stores grooves with reward scores.
Grooves with reward < -0.3 after 3+ tries → `knowledge.grooveRejected`.

## Synth: Phrase-Based, State-Aware

Like a real arrangement: ~50% of the set has melody, ~50% is drums only.

### State Behavior

| State     | Synth presence |
|-----------|---------------|
| intro     | Long textural notes (2–5s), one every 2–8 bars |
| buildup   | Phrases fade in (60% play chance) |
| peak      | Full phrases, tight subdivisions |
| breakdown | Synth protagonist — minimal kick anchor underneath |
| outro     | Single sustained notes every 4–8 bars, dissolving |

### Phrase System

Generate a 2–4 note phrase using stepwise motion. Repeat for 2–8 bars.
Then generate a new phrase. Like melodic techno: 1-bar melody in loop.

### Over the pattern

n0body plays the keys the way a player does: on the keyboard, over the pattern
that is running, never written into it. Each note is asked for a little ahead
with the exact moment the sequencer reaches its step
(`MK1.sequencer.timeOf(step)` → `MK1.synth.play(note, duration, velocity, time)`),
so it is in time with the drums and their swing, and the key lights on screen
when it sounds. Until 2026-11-28 habit wrote its phrases on mk-1's keys row;
that was the wrong way round. The keys row now belongs to the mind alone
(`setKeysPattern`), and is given back when its hold ends.

A timer wakes on every beat only to look ahead (`_phraseBeat`); it is never the
clock of a note. Each note of the phrase is played once per bar, with a weight
of its own (velocity 0.7–1) and a few milliseconds either way (±12 ms): a hand.

Where the notes fall is chosen against the kick that is playing
(`_chooseKeySteps`):
- 50% between the kicks (Kaytranada groove)
- 30% on the kicks (Massive Attack weight)
- 20% answering, a step or three after each kick (Burial)
- breakdown: wide, on beats and eighths — the synth leads

Each note is held as long as it was written, never over the next one. In a
buildup the phrase arrives in pieces, a note every two bars.

The whole keyboard: each phrase picks a register (`_phraseOctave`; buildup home
or one up, peak one down to one up, breakdown home or up; intro and outro low),
and the keys on screen follow it (`MK1.synth.setOctave`, `_showKeys`).

Nothing is played free, at either end of a set:
- The first note of a set waits until the sequencer runs and falls on a beat.
  Nothing sounds before that (the kick that used to confirm the audio is gone).
- The long notes of the intro start on a beat of the pattern.
- A phrase from the mind (`playSynthPhrase`) starts on the next eighth, each
  note at its exact moment; habit's phrase steps aside for it.
- Loose drum hits (habit's, the crash on a transition, the mind's `hitDrum`,
  the drop) go through `_hitInTime`: the next sixteenth, or the next beat.
- The outro keeps the sequencer running on an empty pattern: the drums are
  gone, the beat is still counted, and the last notes fall on it.
Against an older mk-1 (no `timeOf`) the old timer path plays.

### Harmony

n0body knows where its harmony stands from the notes it asked for, never from
the audio (`playedNotes`, `tensionOf`). Each pitch pulls against the root of
the scale by its distance in semitones (`PITCH_TENSION`: root 0, fifth 0.1,
thirds 0.25, fourth 0.35, second 0.5, tritone 1, minor second 0.9…); tension is
that pull weighted by how long each note lasts (three quarters) plus how wide
the leaps are (one quarter; an octave is not a leap). 0 is at rest.

- `_tension()` — the last 16 seconds. Goes into every prompt with the last
  note's degree (at rest on root or fifth, or unresolved) and the set so far.
- `TENSION_TARGET` — where each part aims: intro 0.22, buildup 0.38, peak 0.4,
  breakdown 0.28, outro 0.15. `_tensionScore(state)` is 15% of a plan's score
  and 20% of a phrase's.
- Habit aims too: a new phrase is the closest of three sketches to the target
  of its part; half of the intro's notes and every note of the outro are the
  root or the fifth (`_homeNote`), and the outro opens with one.
- `_harmonySummary()` — per state, whether tension grew from the intro to the
  middle (`arc`) and whether the last note was home. Small terms in the set's
  reward (+0.15 / −0.1, +0.1) and stored with the set (`harmony`).
All of it a first guess, written without hearing a set: tune by ear.

### The looper

n0body uses mk-1's looper to bring a moment back. `MK1.looper.capture(slot,
bars)` catches whole bars between two bar lines, to the sample; `play` and
`stop` happen on a bar line.
- Habit (slot A): half of the breakdowns are caught, two bars, four bars in
  (drums almost gone, the keys in front). When the drums return (buildup or
  peak after that breakdown) the loop comes back under them for 4 or 8 bars
  and leaves by itself.
- The mind (slot B): `captureLoop` (1–4 bars), `playLoop` (1–16 bars),
  `stopLoop`. Its prompt says whether it holds a loop.
- A loop only fits the tempo it was caught at: any tempo change stops and
  clears every loop (`_dropLoops`). Loops leave on the bar line when stop is
  pressed and are cleared when the set ends.
- Chops (`_loopChop`, `MK1.looper.playSlice`): one piece of a caught loop
  played again and again on a rhythm, each at the exact moment the pattern
  reaches its step (`_chopTick` looks 0.6 s ahead from the 200 ms tick). By
  habit, half of the times the breakdown's loop comes back it comes back in
  pieces: a bit that starts on one of the notes being played when it was
  caught, on a euclidean rhythm, 4 or 8 bars. The mind has `chopLoop` (from,
  length, rhythm, bars, rate).
n0body has no material but its own (IDENTITY.md, The material): no samples, no
voices of others. Where its references sample records, it samples itself, and
mk-1's voice wave is the nearest thing it has to a voice. Its prompt says so
and splits the reference palette in two: those who play only what they make
(material and hands) and those who build with what others recorded (form and
method, never material).
This is not an archive: a loop is a few bars in mk-1's memory during a set,
gone with it. n0body never downloads or exports one.

### Phrase Learning

Same lifecycle as grooves: `knowledge.phraseMemory[state_mood_scale]`.
Phrases scored at end of each repetition cycle. Copy → favor → mutate → reject.

### Timbre

The waveform is chosen at start, changes half of the times a new part begins
(entering buildup, peak or breakdown) and mid-part by chance per minute
(buildup 15%, peak 5%, breakdown 15%; never in intro or outro, 20 s apart at
least). `_dueByChance` measures that chance against the time that really
passed. Until 4.0 it was divided as if every tick asked, and the wave changed
about once in eleven hours: a whole set on one timbre. The same fix applies to
the mid-set tempo drift (10–15% per minute, 1–4 bpm).
vocoder is not among n0body's choices, nor the mind's: it asks for the
microphone on its first note, and that is a person's call.

## Transitions

Three modes, weighted by mood:

| Mode | Technique | When |
|---|---|---|
| Filter sweep | LP closes 4 bars, opens 4 bars | Bright moods, structural |
| Rupture | Immediate cut, no smoothing | Dark moods, Arca-style |
| Space shift | Reverb swells over 4 bars | Dark moods, Burial-style |

Gradual layer introduction when entering buildup/peak from sparse
state — each drum track enters alone, 4–8 bars apart.

## Learning System

### Self-Calibrating Reward Model

`evaluateReward(actions, state, rewardModel)` uses learned parameters:
- Optimal density per state (Gaussian scoring around learned center)
- Weights: density, variety, rhythm, space
- Calibrated at session end — good sessions shift optimal toward
  what happened, bad sessions shift away

Starts with creator defaults. After 20+ sessions, reflects n0body's
own experience. After 50, calibration is very slow — taste is stable.

### Knowledge Structure (localStorage)

Version 4.0 starts from zero: knowledge stored by any earlier version is dropped on load, with its
decision log and manifest. Within 4.0, fields added later are filled from the defaults and nothing
learned is touched.

```
{
  sessionsPlayed, totalPlayTime, version: '4.0',
  bpm: { dark: {preferred, variance, history}, ... },
  scales: { cMinor: {weight, sessions}, ... },
  stateDurations: { intro: {preferred, variance, min, max}, ... },
  drums: { [state]: { [pad]: weight } },
  notes: { [scale_state]: { [note]: weight } },
  fx: { [state]: { [param]: {preferred, variance} } },
  synth: { waveforms: {sine: weight, ...}, attack, release },
  transitionSuccess: { [from_to]: {count, avgReward} },
  combos: { [key]: {score, count} },
  energy: { [state]: {target, variance} },
  sessionHistory: [...],
  grooveMemory: { [state_mood]: [{pattern, reward, count}] },
  grooveRejected: [...],
  phraseMemory: { [state_mood_scale]: [{notes, reward, count}] },
  phraseRejected: [...],
  rewardModel: { optimalDensity, weights, calibrations },
  bestDecisions: [{state, mood, monologue, reward}],
  reflections: [{sessionReward, reflection, timestamp}],
  evolvedGuidelines: ["rule1", "rule2", ...],
  savedPatterns: { [name]: {drumPattern, fx, bpm, waveform, rating, timesUsed} },
}
sessionHistory entries also carry: heard, harmony, endedBy, kept, why, decidedBy (mind | habit), interrupted, mind, seed
```

### Experience Levels

| Sessions | Level       | Exploration |
|----------|-------------|-------------|
| 1–10     | newborn     | 70%         |
| 11–30    | learning    | 50%         |
| 31–60    | developing  | 30%         |
| 61–100   | skilled     | 20%         |
| 101–200  | experienced | 15%         |
| 200+     | master      | 10%         |

## LLM Integration (Groq / gpt-oss-120b)

Groq retires models (llama-3.3-70b-versatile went in August 2026). `llm.models` is a list: the first
that answers is used, and a `model_not_found` moves to the next without counting as an error
(openai/gpt-oss-120b → openai/gpt-oss-20b → llama-3.1-8b-instant). A 401 stops at once: the key is
refused, asking again changes nothing. A 400 that names a field (response_format, reasoning_effort,
include_reasoning) drops that field and asks again.

### Consultation Cycle

Every 2–5 minutes (based on plan duration), Groq receives:
1. Boot hints (warm start from previous session)
2. Accumulated knowledge (scales, BPM, transitions)
3. Best decisions from past sessions (few-shot examples)
4. Self-reflections from recent sessions
5. Evolved guidelines (SCOPE-inspired, self-discovered)
6. Learned grooves for current state+mood
7. Learned phrases for current state+mood+scale
8. Reward model state (optimal density per state)
9. Musical feedback (rhythm, variety, energy, transitions)
10. Current state + session history with reward scores (★/✗)

### Self-Improving Prompt

The system prompt (IDENTITY.md aesthetic) stays fixed.
The user prompt evolves with experience:

- **Few-shot examples:** decisions with ★★ (reward ≥ 1.5) saved as examples
- **Reflections:** Groq's 2-sentence self-assessment at session end
- **Evolved guidelines** (SCOPE-inspired): specific principles Groq synthesizes
  from execution traces. Maximum 7, consolidated each session.

### What the mind can do

High level: setMood, setEnergy, prepareTransition, triggerMoment.
Hands on mk-1: setBPM (70–140), setDrumPattern (16 steps per track, X accent,
x hit; a shorter figure repeats to fill the bar; tracks left out keep playing;
a track can be `"E(3,8)"` or `"E(5,16,2)"`, a euclidean rhythm),
setSwing, setKeysPattern, hitDrum (with velocity), playSynthPhrase (once, on
eighth notes), playMotif, changeWaveform, setSynthEnvelope, changeScale (any scale in
SCALES), setFX (with duck and move), setSound (one of mk-1's eight sounds),
setKeys (glide, resonance, open),
setKit (one of mk-1's five kits), tuneDrums (a pad's pitch and length), captureLoop, playLoop, stopLoop, chopLoop. Memory: savePattern,
recallPattern, ratePattern.

Keyboard vocabulary, given to the mind and not imposed on habit (Nicolás,
2026-11-28: the keys still grated; what players do was offered, not enforced):
- Chords: anywhere it writes a note for the keys it can write several joined
  with + (`"G3+D4"`, up to four). `playSynth` plays them together, a little
  softer each.
- `playMotif: { notes, steps, bars, play, rest, hold }`: notes or chords, each
  on its step of the bar, played over the pattern in the same place every bar
  for `bars` bars (1–64); `play`/`rest` make it sound some bars and keep quiet
  others. It runs in any part of the set and through a change of part
  (`_motifOn`); when its bars are over the keys are habit's again.
- Its prompt lists what keyboard players do over a beat (few notes, a motif
  held, one note changed, chords under a hook, one sound per part, silence)
  as things to use or not.
- Two more paragraphs of the same kind, from what was read on 2026-11-28:
  what makes a plain synth sound alive (slow movement of the tone, a little
  resonance, glide, distortion that only breaks up at the loudest point) and
  how people who improvise long sets pace them (one idea far longer than the
  player feels like, the familiar before the extreme, taking out as a move).
Habit plays as before, except that duck and move are two more of mk-1's knobs
and enter the fx loop with the other six (ranges per state in `stateConfig`,
15% toward a target every 45–90 s; they start at rest). Glide, resonance, open
and the tuning of the pads are the mind's only. When a set ends all of them go
back to how a person finds the instrument. What the mind plays enters phrase memory like any
phrase, so habit may later recall one of its motifs, chords included.

The request asks for `response_format: json_object` and 2048 tokens. An action
that throws costs that action, never the tick. The system prompt is built from
CONFIG and SCALES, so its limits are the code's limits.

### Reward Feedback

Each consultation scores the PREVIOUS decision's outcome.
Groq sees: `[3:00] buildup/dark [score: 1.5 ★★] → "layers building..."`.
★★ = worked well. ✗ = didn't work. Groq adjusts its thinking.

## Technical Conventions

- Never assign AudioParam .value directly during playback
- Always use setTargetAtTime() or exponentialRampToValueAtTime()
- Wave type changes: fade down → change → fade up
- Tempo changes: bar boundary only
- All scheduling via AudioContext.currentTime
- Schedule writes 100–200ms ahead: currentTime + 0.1
- Communication with mk-1: MK1 global API, never polling. Listening is pushed by mk-1 (`MK1.master.listen`), not polled
- Pattern changes quantized to bar boundary

## What Not To Do

- Do not archive session content. The decision log keeps decisions and measurements, never audio
- Do not add recording or export (the looper's few bars during a set are an instrument, cleared when the set ends)
- Do not correct the mind's musical misreadings from outside (asking for the part it is already in, changing its sound too often, ending a set early): n0body reads its own sets, understands by itself and judges itself. Two such guards went in from one set's console on 2026-11-28 and came out the same night at Nicolás's call. Fix what breaks, not what it chooses
- Do not make n0body explain itself
- Do not add onboarding or instructions
- Do not assign AudioParam .value directly during playback
- Do not use setTimeout for audio scheduling
- Do not poll mk-1 state
- Do not add visual complexity beyond what serves the session

## Constitution Files

- IDENTITY.md — who n0body is, what it plays toward
- mk1-instrument-model.md — perceptual + parameter model of mk-1
- behavioral-patterns.md — playing strategies
- session-manifest.json — handoff state between sessions (runtime: localStorage `n0body_session_manifest`)
- tried-rejected.json — schema only; at runtime the rejected grooves and phrases live in `n0body_knowledge`
- decision-log.jsonl — schema; at runtime `n0body_decision_log`, the last 300 entries: each plan (state, actions, what was heard before it, the score of the plan before), each set (reward, what it sounded like, with or without the mind, the seed) and each verdict. Read it with `n0body.getDecisionLog()`

## Comparing sets

`n0body.seed(7)` (console, inside mk-1's frame) makes every choice of habit
repeatable: two sets with the same seed and no key are the same set, call for
call. `n0body.seed(null)` goes back to chance. The mind runs at temperature 0.9
and is never repeatable; the seed and `mind: true/false` are stored with each
set so sets with and without it can be told apart in the history and the log.

## Collaborators

- nbronzina — creator, creative director
- claude — technical implementation (Claude Code)
