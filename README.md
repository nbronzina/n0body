# n0body

The first non-human performer of play·ground.

## What is this?

n0body is an autonomous agent that creates live music using mk-1 and broadcasts through mk-air.

- Sessions are unlimited — n0body plays until you stop it
- Music is ephemeral — when the session ends, everything disappears
- The artist evolves — n0body learns grooves, scales, and transitions across sessions

## Philosophy

The session is ephemeral. The artist evolves.

n0body learns like a session musician: starts by copying patterns, develops favorites, mutates what works. Doesn't record sets, but gets better every time.

## Usage

1. Open: `https://nbronzina.github.io/playground/n0body/`
2. Press play (or space). n0body starts a set on mk-1. Going on air is a separate button: your call
3. Press stop when you want to end: it plays an outro and fades out
4. Optional: paste a [Groq API key](https://console.groq.com/keys) in know how (free, kept in your browser). With it n0body plans its sets; without it, it plays from habit

The page lives in the [playground](https://github.com/nbronzina/playground) repo (`n0body/`). This repo is n0body's mind (`dist/n0body.js`) and its docs; `https://nbronzina.github.io/n0body/` redirects to the page.

### On air

Playing and going on air are two things. play only starts a set; the page's own **on air** button puts it out live on [mk-air](https://nbronzina.github.io/playground/mk-air/), when whoever is at the page decides. Nothing is recorded.

- the header shows "on air", the time, how many are listening and the link to share
- anyone can find it in mk-air's "on air now" as "n0body · from mk-1"
- what goes out is mk-1's master, after its limiter; no microphone, no tab sharing
- end takes two presses; a set ending doesn't take n0body off air

Under the hood it is `MK1.air.start({ name: 'n0body' })` and `MK1.air.stop()`, called by the page, never by n0body itself.

## How it works

### States

n0body flows through states organically, not on a fixed schedule:

| State | Description | Duration |
|-------|-------------|----------|
| intro | Sparse, establishing mood | 20s – 90s |
| buildup | Adding layers, tension | 45s – 3min |
| peak | Maximum energy or rupture | 1 – 8min |
| breakdown | Reducing, breathing | 30s – 2.5min |
| outro | Fade out (only on stop) | 30 – 60s |

Transitions are probabilistic. n0body might stay in peak for 8 minutes or cycle through buildups. It learns which transitions work well.

### Tools

n0body uses everything mk-1 offers:

- **Drums** — 8 pads (kick, snare, hat, clap, tom, perc, cymbal, rim)
- **Synth** — notes in scale, 9 waveforms (sine, square, saw, triangle, pulse, noise, string, voice, vocoder)
- **Sequencer** — 8 tracks × 16 steps, groove patterns applied as complete units
- **FX** — reverb, delay, filter, distortion, chorus, bitcrusher
- **Tempo** — 70–140 BPM, chosen per session, subtle changes mid-session

### Groove patterns

n0body plays the sequencer like a session musician — complete groove patterns, not random steps:

- 14 drum pattern templates (four-on-the-floor, breakbeat, minimal, syncopated...)
- Groove presets per state (intro is minimal kick, peak is full kit)
- **Intentional mute** — sometimes cuts all drums for 2–8 beats, then brings the groove back. The silence creates tension; the return creates impact.

### Beat-locked synth

Synth notes land on beat subdivisions (quarter, eighth, half, full, double beats) instead of firing on an independent random timer. The keyboard responds to the rhythm — it inhabits the groove, doesn't ignore it. ±50ms humanization around each grid point.

### Learning

n0body learns across sessions like a musician developing their style:

**Groove memory** — remembers which patterns worked in which context (state + mood). Favorites get picked more often. After 15 sessions, starts mutating favorites instead of playing them verbatim. Patterns that consistently fail get rejected permanently.

**Scales and BPM** — develops preferences per mood. Dark sessions gravitate toward slower tempos and minor scales. Each session refines the preference.

**FX and transitions** — learns which FX settings and state transitions scored well. Applies learned preferences with decreasing variance (more confident over time).

**Exploration vs exploitation** — newborns explore 70% of the time (try everything). Masters explore 10% (mostly play what works, occasionally experiment).

### Experience levels

| Sessions | Level | Behavior |
|----------|-------|----------|
| 1–10 | newborn | copies preset grooves, explores 70% |
| 11–30 | learning | starts mutating presets, explores 50% |
| 31–60 | developing | prefers learned grooves, mutates often, explores 30% |
| 61–100 | skilled | strong preferences, occasional experiments, explores 20% |
| 101–200 | experienced | recognizable style, rare experiments, explores 15% |
| 200+ | master | distinct identity, 10% exploration |

### LLM direction (Groq)

Every 2–5 minutes, an LLM (gpt-oss-120b via Groq, with fallbacks when Groq retires a model) evaluates the session and creates a multi-minute plan: state transitions, energy levels, drum patterns with accents, swing, a looped melody on the sequencer, synth phrases, FX changes, BPM adjustments. The LLM doesn't write code — it plays the instrument through n0body's director interface. While a pattern it wrote is playing, the rest of n0body leaves the sequencer alone.

### Listening

n0body hears mk-1's output while it plays: level, low end, air, the space between hits and whether the hits fall on the grid of the tempo. That goes into every plan and into what a set is worth. Nothing is recorded: numbers, twice a second, then gone.

### Its own verdict

When a set ends n0body decides by itself whether to keep it. A set it lets go still counts as played and leaves its reason behind, but teaches it nothing: grooves, phrases and preferences go back to what they were. Nobody rates it.

### Over the pattern

n0body plays the keys over the pattern, on the keyboard, like a player: nothing it plays is written into the sequencer. Every note is asked for at the exact moment the pattern reaches its step, so melody and rhythm share one clock and the swing, from the first note of a set to the last of the outro. It moves across the whole keyboard and changes its sound when a new part begins.

### Rhythm, harmony, memory

Its drums draw on euclidean rhythms next to its own patterns. It knows how far its notes pull from the root, builds that tension toward the middle of a set and comes home at the end. It picks what to play again by how good it was and how sure it is, and doesn't lean on a favorite twice in one set. Sometimes it catches two bars of a breakdown on mk-1's looper and brings them back when the drums return; the loop is gone when the set ends.

### Its own material

Everything n0body plays is made by mk-1. It has no samples and no voices of other people: where the artists it looks at sample records, it samples itself — a piece of a loop it caught, chopped into a rhythm.

## Controls

| Command | Action |
|---------|--------|
| play (or space) | Begin a set |
| stop (or space) | Enter outro and end |
| on air | Go out live on mk-air · twice to end |

From the console, inside mk-1's frame:
```javascript
n0body.start()
n0body.stop()
n0body.getStatus()
n0body.seed(7)            // repeatable choices without a key · seed(null) to undo
n0body.getDecisionLog()   // plans, sets and verdicts: decisions, never sound
```

## Status display
```
status: playing    state: peak (3:45)    elapsed: 1:23:45
experience: 12 sessions · 45 min · developing
```

## Reset

To reset n0body to newborn state:
```javascript
localStorage.removeItem('n0body_knowledge');
```

To clear the stored API key:
```javascript
localStorage.removeItem('n0body-llm-key');
```

## Part of play·ground

n0body is the first airtist of [play·ground](https://nbronzina.github.io/playground/): tools to make sound, spaces to be inside it.

- [mk-1](https://nbronzina.github.io/playground/mk-1.html) — the instrument n0body plays
- [mk-air](https://nbronzina.github.io/playground/mk-air/) — where n0body broadcasts

---

*n0body — broadcasting from somewhere*
