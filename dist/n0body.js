/**
 * n0body v4.0 — fully learnable, unlimited sessions
 * the first non-human performer of Playground
 *
 * Loaded by play·ground's n0body page into mk-1's frame. From the console there:
 *   n0body.start() · n0body.stop() (graceful outro)
 *   when a set ends n0body decides by itself whether it keeps it (the mind, or habit on the score)
 *   n0body.seed(n) — repeatable choices · n0body.getDecisionLog()
 *
 * It listens to mk-1's master (MK1.master.listen) and scores what it hears;
 * while a pattern written by the mind plays, habit leaves the sequencer alone
 *
 * All musical parameters are learnable:
 *   - BPM preferences per mood
 *   - Scale preferences (weighted)
 *   - State durations
 *   - Synth waveforms
 *   - FX per state
 *   - Energy patterns
 *   - State transitions
 *
 * Knowledge persists in localStorage
 */

(function() {
    'use strict';

    // Every choice goes through rng: Math.random by default, a seeded xorshift after n0body.seed(n),
    // so two sets without the mind can be compared choice by choice
    var rng = Math.random;
    function seededRng(seed) {
        var x = (seed | 0) || 0x9e3779b9;
        return function() {
            x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
            return ((x >>> 0) % 4294967296) / 4294967296;
        };
    }

    // mk-1 names its black keys with sharps only; the scales here are written with flats
    var FLATS = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
    function mk1Note(note) {
        if (typeof note !== 'string') return note;
        // a chord is its notes joined with +: 'G3+D4'
        if (note.indexOf('+') !== -1) return note.split('+').map(mk1Note).join('+');
        var m = note.match(/^([A-Ga-g])([b#]?)(\d)$/);
        if (!m) return note;
        var name = m[1].toUpperCase() + m[2];
        return (FLATS[name] || name) + m[3];
    }
    // time (optional): an exact moment on mk-1's audio clock. The key is pressed then, and lights then
    var NOTE_INDEX = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
    function midiOf(note) {
        // of a chord, its first note
        var m = typeof note === 'string' && mk1Note(note.split('+')[0]).match(/^([A-G]#?)(\d)$/);
        return m ? 12 * (parseInt(m[2], 10) + 1) + NOTE_INDEX[m[1]] : null;
    }
    // How hard a pitch pulls against the root of the scale, by its distance in semitones (0 = home, 1 = as far as
    // it gets): root and fifth rest, thirds lean, seconds and sevenths ask for more, the tritone and the minor
    // second ask loudest. Read from the notes n0body asked for, never from the audio. A first guess: tune by ear
    var PITCH_TENSION = [0, 0.9, 0.5, 0.25, 0.25, 0.35, 1, 0.1, 0.55, 0.45, 0.5, 0.8];
    // where the tension of a part of the set is aimed: low at the edges, higher in the middle. A first guess
    var TENSION_TARGET = { intro: 0.22, buildup: 0.38, peak: 0.4, breakdown: 0.28, outro: 0.15 };
    // value 0–1: how far from home the notes are (three quarters) and how wide they leap (one quarter)
    function tensionOf(notes, root) {
        var pull = 0, weight = 0, leap = 0, before = null, moves = 0;
        for (var i = 0; i < notes.length; i++) {
            if (notes[i].m === null) return null;
            pull += PITCH_TENSION[((notes[i].m - root) % 12 + 12) % 12] * notes[i].d;
            weight += notes[i].d;
            // an octave is the same note somewhere else: it doesn't count as a leap. Nor do the other notes of a chord
            if (notes[i].c) continue;
            var gap = before === null ? 0 : Math.abs(notes[i].m - before);
            before = notes[i].m;
            moves++;
            if (gap % 12 !== 0) leap += Math.min(12, gap);
        }
        if (!(weight > 0)) return null;
        pull = pull / weight;
        leap = moves > 1 ? leap / (moves - 1) / 12 : 0;
        var last = ((notes[notes.length - 1].m - root) % 12 + 12) % 12;
        return { value: 0.75 * pull + 0.25 * leap, pull: pull, leap: leap, last: last, home: last === 0 || last === 7, notes: notes.length };
    }
    // the last notes it played: pitch, when, how long. Numbers, to know where the harmony stands
    var playedNotes = [];
    function playSynth(note, duration, velocity, time) {
        var parts = typeof note === 'string' ? mk1Note(note).split('+').slice(0, 4) : [note];
        // the notes of a chord share the weight, so three keys are not three times as loud
        var level = (velocity === undefined ? 1 : velocity) * (parts.length > 1 ? 0.8 : 1);
        for (var i = 0; i < parts.length; i++) {
            var midi = midiOf(parts[i]);
            if (midi !== null) {
                playedNotes.push({ m: midi, at: Date.now(), d: duration > 0 ? duration : 0.2, c: i > 0 });
                if (playedNotes.length > 64) playedNotes.shift();
            }
            if (typeof time === 'number') MK1.synth.play(parts[i], duration, level, time);
            else if (velocity === undefined && parts.length === 1) MK1.synth.play(parts[i], duration);
            else MK1.synth.play(parts[i], duration, level);
        }
    }
    // the same note, octaves up or down, inside mk-1's keyboard (C2–C7)
    function shiftOctave(note, by) {
        if (typeof note === 'string' && note.indexOf('+') !== -1) return note.split('+').map(function(n) { return shiftOctave(n, by); }).join('+');
        var m = typeof note === 'string' && note.match(/^([A-Ga-g][b#]?)(\d)$/);
        if (!m || !by) return note;
        return m[1] + clamp(parseInt(m[2], 10) + by, 2, 6);
    }
    // what the mind may write for a note: "G3", a chord as "G3+D4" or ["G3", "D4"], or { note | notes }.
    // Returns the name n0body plays ('G3', 'G3+D4'), or null when it isn't one
    function noteName(spec) {
        if (spec && typeof spec === 'object' && !Array.isArray(spec)) spec = spec.notes || spec.note;
        if (Array.isArray(spec)) spec = spec.join('+');
        if (typeof spec !== 'string') return null;
        var parts = spec.replace(/\s/g, '').split('+').filter(function(n) { return /^[A-Ga-g][b#]?\d$/.test(n); }).slice(0, 4);
        return parts.length ? parts.join('+') : null;
    }
    var ALL_STEPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    function octaveOf(note) {
        var m = typeof note === 'string' && note.split('+')[0].match(/(\d)$/);
        return m ? parseInt(m[1], 10) : 4;
    }

    // ========== MEMORY (localStorage persistence) ==========
    const STORAGE_KEY = 'n0body_knowledge';
    const LOG_KEY = 'n0body_decision_log';
    const MANIFEST_KEY = 'n0body_session_manifest';
    const LOG_MAX = 300;

    // Decisions, not sound: what was planned, what it heard, how it scored. Capped; the oldest fall off
    function logDecision(entry) {
        try {
            var log = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
            entry.t = new Date().toISOString();
            log.push(entry);
            if (log.length > LOG_MAX) log = log.slice(-LOG_MAX);
            localStorage.setItem(LOG_KEY, JSON.stringify(log));
        } catch (e) { /* storage full or private mode: the set goes on */ }
    }
    function readDecisionLog() {
        try { return JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch (e) { return []; }
    }

    function saveKnowledge(knowledge) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(knowledge));
            return true;
        } catch (e) {
            console.error('n0body: failed to save knowledge', e);
            return false;
        }
    }

    function isPlain(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
    function fillMissing(target, defaults, depth) {
        for (var key in defaults) {
            if (!defaults.hasOwnProperty(key)) continue;
            if (target[key] === undefined || target[key] === null) target[key] = defaults[key];
            else if (depth > 1 && isPlain(target[key]) && isPlain(defaults[key])) fillMissing(target[key], defaults[key], depth - 1);
        }
        return target;
    }

    function loadKnowledge() {
        try {
            var data = localStorage.getItem(STORAGE_KEY);
            if (data) {
                var knowledge = JSON.parse(data);
                // Migrate old knowledge structure
                knowledge = migrateKnowledge(knowledge);
                // Knowledge saved by an earlier build of this version lacks whatever was added since (grooves,
                // phrases, the reward model): fill what is missing, touch nothing that is there
                fillMissing(knowledge, initKnowledge(), 2);
                console.log('n0body: knowledge loaded (' + knowledge.sessionsPlayed + ' sessions)');
                return knowledge;
            }
        } catch (e) {
            console.error('n0body: failed to load knowledge', e);
        }
        return null;
    }

    function resetKnowledge() {
        try {
            localStorage.removeItem(STORAGE_KEY);
            localStorage.removeItem(LOG_KEY);
            localStorage.removeItem(MANIFEST_KEY);
            console.log('n0body: knowledge reset');
            return true;
        } catch (e) {
            return false;
        }
    }

    // 4.0 starts from zero: it hears itself, its sets are scored by what they sounded like and by the
    // listener's word. What earlier versions learned was scored by how long a set lasted, so it is not carried over
    var KNOWLEDGE_VERSION = '4.0';
    function migrateKnowledge(old) {
        if (old && old.version === KNOWLEDGE_VERSION) return old;
        try {
            localStorage.removeItem(LOG_KEY);
            localStorage.removeItem(MANIFEST_KEY);
        } catch (e) { /* nothing stored */ }
        console.log('n0body: knowledge from ' + ((old && old.version) || 'an earlier version') + ' left behind — starting from zero');
        var fresh = initKnowledge();
        saveKnowledge(fresh);
        return fresh;
    }

    // ========== LEARNING SYSTEM (FULLY LEARNABLE) ==========
    function initKnowledge() {
        var states = ['intro', 'buildup', 'peak', 'breakdown', 'outro'];

        // Drums per state (pad weights)
        var drums = {};
        states.forEach(function(state) {
            drums[state] = {};
            for (var i = 1; i <= 8; i++) { drums[state][i] = 1.0; }
        });

        // FX preferences per state
        var fx = {
            intro: { reverb: { preferred: 0.4, variance: 0.15 }, delay: { preferred: 0.1, variance: 0.1 }, filter: { preferred: 0.5, variance: 0.15 }, distortion: { preferred: 0.05, variance: 0.05 }, chorus: { preferred: 0.1, variance: 0.1 }, crush: { preferred: 0, variance: 0 } },
            buildup: { reverb: { preferred: 0.5, variance: 0.15 }, delay: { preferred: 0.3, variance: 0.1 }, filter: { preferred: 0.6, variance: 0.15 }, distortion: { preferred: 0.1, variance: 0.1 }, chorus: { preferred: 0.2, variance: 0.1 }, crush: { preferred: 0, variance: 0 } },
            peak: { reverb: { preferred: 0.65, variance: 0.15 }, delay: { preferred: 0.45, variance: 0.15 }, filter: { preferred: 0.75, variance: 0.15 }, distortion: { preferred: 0.2, variance: 0.1 }, chorus: { preferred: 0.3, variance: 0.15 }, crush: { preferred: 0.1, variance: 0.1 } },
            breakdown: { reverb: { preferred: 0.5, variance: 0.15 }, delay: { preferred: 0.2, variance: 0.1 }, filter: { preferred: 0.4, variance: 0.15 }, distortion: { preferred: 0.05, variance: 0.05 }, chorus: { preferred: 0.15, variance: 0.1 }, crush: { preferred: 0, variance: 0 } },
            outro: { reverb: { preferred: 0.7, variance: 0.1 }, delay: { preferred: 0.05, variance: 0.05 }, filter: { preferred: 0.3, variance: 0.1 }, distortion: { preferred: 0, variance: 0 }, chorus: { preferred: 0.1, variance: 0.05 }, crush: { preferred: 0, variance: 0 } },
        };

        // State durations (learnable)
        var stateDurations = {
            intro: { preferred: 55, variance: 35, min: 20, max: 90 },
            buildup: { preferred: 112, variance: 68, min: 45, max: 180 },
            peak: { preferred: 270, variance: 210, min: 60, max: 480 },
            breakdown: { preferred: 90, variance: 60, min: 30, max: 150 },
            outro: { preferred: 45, variance: 15, min: 30, max: 60 },
        };

        // Synth preferences (waveforms, attack, release)
        var synth = {
            waveforms: { sine: 1.0, square: 1.0, saw: 1.0, triangle: 1.0, pulse: 1.0, string: 1.0, voice: 1.0 },
            attack: { preferred: 0.1, variance: 0.1 },
            release: { preferred: 0.3, variance: 0.2 },
        };

        // Energy per state (current session tracking)
        var energy = {
            intro: { target: 0.2, variance: 0.1 },
            buildup: { target: 0.5, variance: 0.15 },
            peak: { target: 0.9, variance: 0.1 },
            breakdown: { target: 0.35, variance: 0.15 },
            outro: { target: 0.1, variance: 0.05 },
        };

        return {
            // Meta
            sessionsPlayed: 0,
            totalPlayTime: 0,
            version: KNOWLEDGE_VERSION,

            // BPM (learnable per mood)
            bpm: {
                dark: { preferred: 82, variance: 10, history: [] },
                bright: { preferred: 110, variance: 15, history: [] },
                neutral: { preferred: 95, variance: 12, history: [] },
            },

            // Scales (weighted preference)
            scales: {
                cMinor: { weight: 1.0, sessions: 0 },
                aMinor: { weight: 1.0, sessions: 0 },
                dMinor: { weight: 1.0, sessions: 0 },
                cMajor: { weight: 1.0, sessions: 0 },
                gMajor: { weight: 1.0, sessions: 0 },
                cMinorPentatonic: { weight: 1.0, sessions: 0 },
                aMinorPentatonic: { weight: 1.0, sessions: 0 },
                dDorian: { weight: 1.0, sessions: 0 },
                aPhrygian: { weight: 1.0, sessions: 0 },
            },

            // State durations (learnable)
            stateDurations: stateDurations,

            // Drums (pad weights per state)
            drums: drums,

            // Note preferences per scale+state
            notes: {},

            // FX (per state with preferred/variance)
            fx: fx,

            // Synth preferences
            synth: synth,

            // State transitions (learnable)
            transitionSuccess: {},

            // Energy per state
            energy: energy,

            // Action combos that worked well
            combos: {},

            // Session history for trend analysis
            sessionHistory: [],

            // Self-calibrating reward model (inspired by RL-Duet / ReaLJam)
            // Instead of hardcoded rules, n0body learns what "good" means
            // from its own session history. Weights evolve with experience.
            rewardModel: {
                // Optimal action density per state (actions per 2 seconds)
                // Starts with my guess, n0body adjusts based on session outcomes
                optimalDensity: {
                    intro: { center: 1.0, spread: 1.5 },
                    buildup: { center: 3.0, spread: 2.0 },
                    peak: { center: 4.0, spread: 2.0 },
                    breakdown: { center: 1.5, spread: 1.5 },
                    outro: { center: 0.5, spread: 1.0 },
                },
                // How much each factor matters (0-2, 1=neutral)
                weights: {
                    density: 1.0,    // matching optimal density for state
                    variety: 0.5,    // mixing action types
                    rhythm: 1.0,    // rhythmic consistency
                    space: 0.3,     // silence/rest rewarded
                },
                // Calibration count — how many sessions have shaped this model
                calibrations: 0,
            },

            // LLM self-improvement — best decisions and reflections
            // Few-shot: decisions with ★★ (reward ≥ 1.5) saved as examples
            bestDecisions: [],
            // Reflections: Grok's self-assessment at end of each session
            reflections: [],
            // Evolved guidelines (SCOPE-inspired): rules synthesized from
            // execution traces. The prompt evolves — these are n0body's
            // self-discovered principles, not hardcoded rules.
            evolvedGuidelines: [],

            // Groove memory — learned patterns with context and reward
            // Key: "state_mood" (e.g. "peak_dark")
            // Value: array of { pattern: {track: patternName}, reward, count }
            grooveMemory: {},

            // Grooves that consistently failed — never use again
            grooveRejected: [],

            // Phrase memory — learned synth phrases with context and reward
            // Key: "state_mood_scale" (e.g. "peak_dark_cMinor")
            // Value: array of { notes: [{note, duration}], reward, count }
            phraseMemory: {},

            // Phrases that consistently failed
            phraseRejected: [],
        };
    }

    // Self-calibrating reward evaluation (inspired by RL-Duet / ReaLJam)
    // Uses learned model when available, falls back to sensible defaults.
    // The model evolves: n0body learns what "good" means from its own sessions.
    function evaluateReward(recentActions, state, rewardModel) {
        if (recentActions.length < 3) return 0;
        var now = Date.now();
        var score = 0;

        // Get learned parameters or defaults
        var model = rewardModel || {};
        var weights = (model.weights) || { density: 1.0, variety: 0.5, rhythm: 1.0, space: 0.3 };
        var optDensity = (model.optimalDensity && model.optimalDensity[state]) ||
            { center: 3, spread: 2 };

        // Measure current metrics
        var actionsLast2Sec = recentActions.filter(function(a) { return now - a.timestamp < 2000; }).length;
        var types = {};
        recentActions.forEach(function(a) { types[a.type] = true; });
        var typeCount = Object.keys(types).length;
        var hasRest = actionsLast2Sec === 0;

        // 1. DENSITY — how close to the learned optimal for this state?
        // Gaussian-style: closer to center = higher score
        var densityDiff = Math.abs(actionsLast2Sec - optDensity.center);
        var densityScore;
        if (densityDiff <= optDensity.spread) {
            densityScore = 1.0 - (densityDiff / optDensity.spread) * 0.5; // 0.5–1.0
        } else {
            densityScore = -0.5 * (densityDiff - optDensity.spread); // penalty
        }
        score += densityScore * weights.density;

        // 2. VARIETY — more action types = richer texture
        var varietyScore = (typeCount - 1) * 0.4; // 0 types=−0.4, 1=0, 2=0.4, 3=0.8
        score += varietyScore * weights.variety;

        // 3. RHYTHM — consistent intervals = groove
        if (recentActions.length >= 4) {
            var intervals = [];
            for (var i = 1; i < recentActions.length; i++) {
                intervals.push(recentActions[i].timestamp - recentActions[i-1].timestamp);
            }
            var avgInterval = intervals.reduce(function(a, b) { return a + b; }, 0) / intervals.length;
            var variance = intervals.reduce(function(sum, intv) { return sum + Math.pow(intv - avgInterval, 2); }, 0) / intervals.length;
            var stdDev = Math.sqrt(variance);
            var rhythmScore = (avgInterval > 0 && stdDev < avgInterval * 0.5) ? 1.0 : 0;
            score += rhythmScore * weights.rhythm;
        }

        // 4. SPACE — silence has value (especially in sparse states)
        if (hasRest) {
            score += weights.space;
        }

        return Math.max(-1, Math.min(3, score));
    }

    function getLearningRate(sessionsPlayed) {
        var baseLR = 0.25;
        var experienceFactor = Math.max(0.1, 1 - (sessionsPlayed / 100));
        return baseLR * experienceFactor;
    }

    function clamp(value, min, max) { return Math.min(Math.max(value, min), max); }

    function weightedChoice(weights) {
        var entries = [];
        for (var key in weights) {
            if (weights.hasOwnProperty(key)) entries.push([key, weights[key]]);
        }
        if (entries.length === 0) return null;

        var total = 0;
        entries.forEach(function(e) { total += Math.max(0, e[1]); });
        if (total === 0) return entries[0][0];

        var random = rng() * total;
        for (var i = 0; i < entries.length; i++) {
            random -= Math.max(0, entries[i][1]);
            if (random <= 0) {
                var k = entries[i][0];
                return isNaN(parseInt(k)) ? k : parseInt(k);
            }
        }
        return entries[0][0];
    }

    function getLevel(sessions) {
        if (sessions < 11) return 'newborn';      // 1-10
        if (sessions < 31) return 'learning';     // 11-30
        if (sessions < 61) return 'developing';   // 31-60
        if (sessions < 101) return 'skilled';     // 61-100
        if (sessions < 201) return 'experienced'; // 101-200
        return 'master';                          // 200+
    }

    // ========== SHORT TERM MEMORY ==========
    function ShortTermMemory(maxSize) {
        this.actions = [];
        this.maxSize = maxSize || 30;
    }
    ShortTermMemory.prototype.add = function(action) {
        this.actions.push({ type: action.type, pad: action.pad, note: action.note, param: action.param, value: action.value, context: action.context, timestamp: Date.now() });
        while (this.actions.length > this.maxSize) this.actions.shift();
    };
    ShortTermMemory.prototype.getRecent = function(count) { return this.actions.slice(-(count || 10)); };
    ShortTermMemory.prototype.clear = function() { this.actions = []; };

    // ========== SCALES ==========
    var SCALES = {
        cMinor: ['C3', 'D3', 'Eb3', 'F3', 'G3', 'Ab3', 'Bb3', 'C4', 'D4', 'Eb4', 'F4', 'G4'],
        aMinor: ['A2', 'B2', 'C3', 'D3', 'E3', 'F3', 'G3', 'A3', 'B3', 'C4', 'D4', 'E4'],
        dMinor: ['D3', 'E3', 'F3', 'G3', 'A3', 'Bb3', 'C4', 'D4', 'E4', 'F4', 'G4', 'A4'],
        cMajor: ['C3', 'D3', 'E3', 'F3', 'G3', 'A3', 'B3', 'C4', 'D4', 'E4', 'F4', 'G4'],
        gMajor: ['G2', 'A2', 'B2', 'C3', 'D3', 'E3', 'F#3', 'G3', 'A3', 'B3', 'C4', 'D4'],
        cMinorPentatonic: ['C3', 'Eb3', 'F3', 'G3', 'Bb3', 'C4', 'Eb4', 'F4', 'G4', 'Bb4'],
        aMinorPentatonic: ['A2', 'C3', 'D3', 'E3', 'G3', 'A3', 'C4', 'D4', 'E4', 'G4'],
        dDorian: ['D3', 'E3', 'F3', 'G3', 'A3', 'B3', 'C4', 'D4', 'E4', 'F4', 'G4', 'A4'],
        aPhrygian: ['A2', 'Bb2', 'C3', 'D3', 'E3', 'F3', 'G3', 'A3', 'Bb3', 'C4', 'D4', 'E4'],
    };

    var SCALE_MOODS = {
        dark: ['cMinor', 'aMinor', 'dMinor', 'aPhrygian'],
        bright: ['cMajor', 'gMajor'],
        neutral: ['cMinorPentatonic', 'aMinorPentatonic', 'dDorian'],
    };

    // Related scales for mid-session modulation
    var RELATED_SCALES = {
        aMinor: ['cMajor', 'dMinor', 'aMinorPentatonic', 'dDorian'],
        cMinor: ['cMinorPentatonic', 'dDorian', 'aPhrygian'],
        dMinor: ['aMinor', 'dDorian', 'cMajor'],
        cMajor: ['aMinor', 'gMajor', 'cMinorPentatonic'],
        gMajor: ['cMajor', 'aMinor'],
        aMinorPentatonic: ['aMinor', 'cMinorPentatonic'],
        cMinorPentatonic: ['cMinor', 'aMinorPentatonic'],
        dDorian: ['aMinor', 'dMinor', 'cMajor'],
        aPhrygian: ['cMinor', 'dMinor'],
    };

    // ========== CONFIG ==========
    var CONFIG = {
        session: { transitionCheckInterval: 10 },
        tempo: { bpm: { min: 70, max: 140 } },
        // vocoder is left out: it asks for the microphone on its first note, and that is a person's call
        waveforms: ['sine', 'square', 'saw', 'triangle', 'pulse', 'noise', 'string', 'voice'],
        // Waveform change probability per minute by state (0 = never change)
        waveformChangeChance: {
            intro: 0,
            buildup: 0.15,
            peak: 0.05,
            breakdown: 0.15,
            outro: 0,
        },
        humanize: { timing: 50 },
        outro: { minDuration: 30, maxDuration: 60 },
        fxChangeInterval: { min: 45000, max: 90000 },
        // BPM change probability per minute by state
        bpmChangeChance: {
            intro: 0,
            buildup: 0.1,
            peak: 0.15,
            breakdown: 0.1,
            outro: 0,
        },
        // Scale change probability on state transitions
        scaleChangeChance: 0.2,
    };

    // State transitions (organic, probability-based) - faster settling
    var STATE_TRANSITIONS = {
        intro: { minDuration: 20, maxDuration: 90, transitions: { buildup: 0.65, intro: 0.35 } },
        buildup: { minDuration: 45, maxDuration: 180, transitions: { peak: 0.6, buildup: 0.25, breakdown: 0.1, intro: 0.05 } },
        peak: { minDuration: 60, maxDuration: 480, transitions: { peak: 0.55, breakdown: 0.35, buildup: 0.1 } },
        breakdown: { minDuration: 30, maxDuration: 150, transitions: { buildup: 0.55, breakdown: 0.25, intro: 0.15, peak: 0.05 } },
        outro: { minDuration: 30, maxDuration: 60, transitions: {} },
    };

    // REST probability - let the base breathe (higher = more rest, less CPU load)
    var REST_PROBABILITY = {
        intro: 0.60,      // was 0.88 — too sparse, 5 min of silence
        buildup: 0.50,    // was 0.75
        peak: 0.40,       // was 0.65
        breakdown: 0.55,  // was 0.78
        outro: 0.75,      // was 0.92
    };

    var STATE_CONFIG = {
        intro: {
            drums: {
                probability: 0.03,
                padWeights: { 1: 0.15, 2: 0, 3: 0.05, 4: 0, 5: 0, 6: 0.03, 7: 0, 8: 0.03 }
            },
            synth: { probability: 0.25, noteDuration: { min: 1.5, max: 4 } },
            sequencer: { active: true, density: 0.15, tracksActive: [1, 3, 8] },
            fx: { reverb: { min: 0.3, max: 0.5 }, delay: { min: 0, max: 0.2 }, filter: { min: 0.4, max: 0.6 }, distortion: { min: 0, max: 0.05 }, chorus: { min: 0, max: 0.15 }, crush: { min: 0, max: 0 }, duck: { min: 0, max: 0.2 }, move: { min: 0.1, max: 0.3 } },
        },
        buildup: {
            drums: {
                probability: 0.05,
                padWeights: { 1: 0.15, 2: 0.08, 3: 0.12, 4: 0.04, 5: 0.03, 6: 0.05, 7: 0.02, 8: 0.04 }
            },
            synth: { probability: 0.30, noteDuration: { min: 0.5, max: 2 } },
            sequencer: { active: true, density: 0.20, tracksActive: [1, 2, 3, 8] },
            fx: { reverb: { min: 0.4, max: 0.6 }, delay: { min: 0.15, max: 0.35 }, filter: { min: 0.5, max: 0.7 }, distortion: { min: 0, max: 0.1 }, chorus: { min: 0.1, max: 0.25 }, crush: { min: 0, max: 0 }, duck: { min: 0.2, max: 0.5 }, move: { min: 0.2, max: 0.5 } },
        },
        peak: {
            drums: {
                probability: 0.08,
                padWeights: { 1: 0.20, 2: 0.15, 3: 0.18, 4: 0.08, 5: 0.06, 6: 0.08, 7: 0.05, 8: 0.06 }
            },
            synth: { probability: 0.40, noteDuration: { min: 0.2, max: 1.2 } },
            sequencer: { active: true, density: 0.40, tracksActive: [1, 2, 3, 4, 5, 6, 8] },
            fx: { reverb: { min: 0.5, max: 0.75 }, delay: { min: 0.25, max: 0.5 }, filter: { min: 0.6, max: 0.85 }, distortion: { min: 0.05, max: 0.2 }, chorus: { min: 0.15, max: 0.35 }, crush: { min: 0, max: 0.1 }, duck: { min: 0.35, max: 0.7 }, move: { min: 0.1, max: 0.4 } },
        },
        breakdown: {
            drums: {
                probability: 0.02,
                padWeights: { 1: 0.08, 2: 0.04, 3: 0.06, 4: 0.03, 5: 0.02, 6: 0.04, 7: 0.01, 8: 0.03 }
            },
            synth: { probability: 0.25, noteDuration: { min: 0.8, max: 2.5 } },
            sequencer: { active: true, density: 0.1, tracksActive: [1, 2, 3, 6] },
            fx: { reverb: { min: 0.45, max: 0.6 }, delay: { min: 0.1, max: 0.25 }, filter: { min: 0.35, max: 0.55 }, distortion: { min: 0, max: 0.05 }, chorus: { min: 0.1, max: 0.2 }, crush: { min: 0, max: 0 }, duck: { min: 0, max: 0.2 }, move: { min: 0.3, max: 0.6 } },
        },
        outro: {
            drums: {
                probability: 0.003,
                padWeights: { 1: 0.02, 2: 0, 3: 0.01, 4: 0, 5: 0, 6: 0.01, 7: 0.01, 8: 0 }
            },
            synth: { probability: 0.12, noteDuration: { min: 1.5, max: 4 } },
            sequencer: { active: false },
            fx: { reverb: { min: 0.6, max: 0.8 }, delay: { min: 0, max: 0.1 }, filter: { min: 0.2, max: 0.4 }, distortion: { min: 0, max: 0 }, chorus: { min: 0, max: 0.1 }, crush: { min: 0, max: 0 }, duck: { min: 0, max: 0 }, move: { min: 0.1, max: 0.3 } },
        },
    };

    // ========== DRUM PATTERN TEMPLATES ==========
    // Patterns as units. 1 = hit, 0 = rest. 16 steps.
    // Hybrid palette: Burial-style broken + DJ-structural + Arca-asymmetric
    var DRUM_PATTERNS = {
        // kick — from structural to broken to Burial-erratic
        kick_pulse:     [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],  // single anchor
        kick_minimal:   [1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],  // half-bar pulse
        kick_four:      [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0],  // structural
        kick_broken:    [1,0,0,0,0,0,1,0,1,0,0,0,0,0,1,0],  // breakbeat
        kick_burial:    [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,0],  // off-grid, handmade
        kick_stutter:   [1,1,0,0,0,0,0,0,1,0,0,0,0,0,0,0],  // double hit + space
        kick_absent:    [0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0],  // almost not there
        // snare/clap — from ghost to rupture
        snare_ghost:    [0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0],  // barely there
        snare_backbeat: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0],  // structural
        snare_offbeat:  [0,0,0,0,0,0,1,0,0,0,0,0,0,0,1,0],  // displaced
        snare_erratic:  [0,0,0,0,0,0,0,1,0,0,0,1,0,0,0,0],  // asymmetric
        // hihat — from texture to rhythm
        hat_sparse:     [0,0,1,0,0,0,0,0,0,0,1,0,0,0,0,0],  // breathing
        hat_offbeat:    [0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0],  // UK garage
        hat_shuffle:    [1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,0],  // triplet feel
        hat_texture:    [0,1,0,0,0,1,0,0,0,1,0,0,0,1,0,0],  // Burial crackle rhythm
        hat_eighth:     [1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0],  // driving
        // percussion — texture and accident
        perc_accident:  [0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0],  // a single event
        perc_scatter:   [0,0,0,1,0,0,0,0,0,1,0,0,0,0,1,0],  // irregular
        rim_ghost:      [0,0,0,0,0,1,0,0,0,0,0,0,0,1,0,0],  // subtle
        rim_vinyl:      [0,1,0,0,0,0,0,1,0,0,0,0,0,0,0,1],  // crackle-like
        // empty
        silent:         [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
    };

    // Groove presets — hybrid palette
    // Each state has textural/experimental AND structural options
    // n0body learns which ones work for each mood
    // A euclidean rhythm: k hits spread as evenly as n steps allow (Toussaint, 2005). Most of the rhythms people
    // dance to are one of these: E(3,8) is the tresillo, E(5,8) the cinquillo, E(4,16) four on the floor.
    // rot moves the whole figure later by that many steps. A figure shorter than the bar repeats to fill it
    function euclid(k, n, rot) {
        n = clamp(Math.round(n) || 16, 1, 16);
        k = clamp(Math.round(k) || 0, 0, n);
        rot = ((Math.round(rot) || 0) % n + n) % n;
        var bar = [];
        for (var i = 0; i < 16; i++) {
            var at = (((i % n) - rot) % n + n) % n;
            bar.push((at * k) % n < k ? 1 : 0);
        }
        return bar;
    }
    // a pattern by its name: one of the templates, or 'euclid_<hits>_<steps>[_<rotation>]'
    function drumPattern(name) {
        if (DRUM_PATTERNS[name]) return DRUM_PATTERNS[name];
        var m = typeof name === 'string' && name.match(/^euclid_(\d+)_(\d+)(?:_(\d+))?$/);
        return m ? euclid(+m[1], +m[2], +(m[3] || 0)) : null;
    }

    var GROOVE_PRESETS = {
        intro: [
            { 1: 'kick_minimal', 3: 'hat_sparse' },                          // kick every 2 bars + hat texture
            { 1: 'kick_minimal', 8: 'rim_vinyl' },                           // kick + rim crackle
            { 1: 'kick_pulse', 3: 'hat_texture', 8: 'rim_ghost' },           // pulse + texture layers
            { 1: 'kick_minimal', 6: 'euclid_3_16_3' },                       // three events spread over the bar
        ],
        buildup: [
            { 1: 'kick_minimal', 3: 'hat_sparse' },                          // space-first
            { 1: 'kick_burial', 3: 'hat_offbeat', 8: 'rim_ghost' },          // Burial feel
            { 1: 'kick_four', 2: 'snare_ghost', 3: 'hat_offbeat' },          // structural build
            { 1: 'kick_broken', 3: 'hat_shuffle' },                          // breakbeat build
            { 1: 'euclid_3_8', 3: 'hat_offbeat' },                           // tresillo kick
            { 1: 'kick_four', 3: 'euclid_5_8', 8: 'rim_ghost' },             // cinquillo hat over four
        ],
        peak: [
            { 1: 'kick_four', 2: 'snare_backbeat', 3: 'hat_eighth' },        // full structural
            { 1: 'kick_broken', 2: 'snare_erratic', 3: 'hat_shuffle', 6: 'perc_scatter' },  // Burial peak
            { 1: 'kick_burial', 2: 'snare_offbeat', 3: 'hat_texture', 8: 'rim_vinyl' },     // textural peak
            { 1: 'kick_stutter', 2: 'snare_backbeat', 3: 'hat_offbeat', 6: 'perc_accident' }, // rupture-ready
            { 1: 'euclid_3_8', 2: 'snare_backbeat', 3: 'hat_eighth', 8: 'euclid_5_16_2' },    // tresillo under a straight hat
            { 1: 'kick_four', 2: 'snare_backbeat', 3: 'euclid_7_16', 6: 'euclid_3_8_1' },     // four on the floor, odd hats
            { 1: 'euclid_5_16', 2: 'snare_offbeat', 3: 'euclid_5_8' },                        // five against five
        ],
        breakdown: [
            { 1: 'kick_absent', 3: 'hat_texture' },                          // almost silence
            { 1: 'kick_pulse', 6: 'perc_accident' },                         // single events
            { 3: 'hat_sparse', 8: 'rim_ghost' },                             // no kick at all
            { 1: 'kick_pulse', 8: 'euclid_3_16_2' },                         // an anchor and three rims
        ],
        outro: [
            { 1: 'kick_absent' },                                            // dissolving
            { 8: 'rim_vinyl' },                                               // texture only
        ],
    };

    // ========== UTILS ==========
    function randomBetween(min, max) { return rng() * (max - min) + min; }
    function randomIntBetween(min, max) { return Math.floor(rng() * (max - min + 1)) + min; }
    function randomFrom(array) { return array[Math.floor(rng() * array.length)]; }
    function formatTimeHMS(ms) {
        var totalSeconds = Math.floor(ms / 1000);
        var hours = Math.floor(totalSeconds / 3600);
        var minutes = Math.floor((totalSeconds % 3600) / 60);
        var seconds = totalSeconds % 60;
        if (hours > 0) {
            return hours + ':' + String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
        }
        return minutes + ':' + String(seconds).padStart(2, '0');
    }

    // ========== N0BODY CLASS ==========
    function N0body() {
        this.config = CONFIG;
        this.scales = SCALES;
        this.scaleMoods = SCALE_MOODS;
        this.stateConfig = STATE_CONFIG;
        this.stateTransitions = STATE_TRANSITIONS;
        this.restProbability = REST_PROBABILITY;

        this.isPlaying = false;
        this.isEnding = false;
        this.sessionStart = null;
        this.stateStartTime = null;
        this.currentState = 'intro';
        this.currentScale = null;
        this.currentScaleName = null;
        this.currentMood = null;
        this.currentBPM = null;
        this.currentWaveform = null;

        this.mainLoop = null;
        this.synthTimer = null;
        this.fxTimer = null;
        this.transitionCheckTimer = null;
        this.outroTimer = null;

        // Melodic state
        this.lastNote = null;

        // Current FX values for incremental changes
        this.currentFx = { reverb: 0.5, delay: 0.2, filter: 0.5, distortion: 0, chorus: 0.1, crush: 0, duck: 0, move: 0 };

        this.stats = { drumsPlayed: 0, synthNotesPlayed: 0, sequencerChanges: 0, fxChanges: 0, waveformChanges: 0, stateTransitions: 0 };

        // Recent actions for director context
        this.recentActions = [];

        this.knowledge = loadKnowledge() || initKnowledge();
        this.shortTermMemory = new ShortTermMemory(30);
    }

    N0body.prototype.getExplorationRate = function() {
        var sessions = this.knowledge.sessionsPlayed;
        if (sessions < 11) return 0.70;   // newborn: 70% exploration
        if (sessions < 31) return 0.50;   // learning: 50%
        if (sessions < 61) return 0.30;   // developing: 30%
        if (sessions < 101) return 0.20;  // skilled: 20%
        if (sessions < 201) return 0.15;  // experienced: 15%
        return 0.10;                       // master: 10%
    };

    N0body.prototype.reduceVariance = function(currentVariance, minVariance) {
        var sessions = this.knowledge.sessionsPlayed;
        // Gradual reduction: 0.5% per session
        var reduction = 1 - (sessions * 0.005);
        var newVariance = currentVariance * Math.max(0.3, reduction);
        return Math.max(minVariance, newVariance);
    };

    N0body.prototype.start = function() {
        if (this.isPlaying) return;
        if (typeof MK1 === 'undefined') { console.error('n0body: MK1 not found'); return; }

        // Initialize mk-1 audio system — MUST happen in user gesture context.
        // mk-1's initSystem() creates the AudioContext and connects the graph.
        // We call it via MK1.utils.init(), then resume, then verify.
        if (MK1.utils && MK1.utils.init) {
            MK1.utils.init();
        }
        if (MK1.utils && MK1.utils.resume) {
            MK1.utils.resume();
        }
        console.log('n0body: audio system initialized and resumed');

        console.log('');
        console.log('n0body v4.0 is going live...');
        console.log('fully learnable - unlimited session');
        console.log('');

        this.isPlaying = true;
        this.isEnding = false;
        this.sessionStart = Date.now();
        this.stateStartTime = Date.now();
        this.stats = { drumsPlayed: 0, synthNotesPlayed: 0, sequencerChanges: 0, fxChanges: 0, waveformChanges: 0, stateTransitions: 0 };
        this.shortTermMemory.clear();

        // Reset LLM session memory for new session
        if (this.llm) {
            this.llm.resetSessionMemory();
        }

        // Reset melodic state
        this.lastNote = null;

        // Boot sequence — load previous session state for warm start
        this._bootFromManifest();

        this._sessionClosed = false;
        this._chanceClock = {};
        // as it was before this set, in case the set is not worth keeping
        this._before = JSON.stringify(this.knowledge);
        // what one set measured is not carried into the next
        this._grooveRewards = [];
        this._phraseRewardsSession = [];
        this._densityTracker = {};
        this._energyHistory = [];
        this._transitionHistory = [];
        this._sessionPatterns = [];
        this._llmHoldUntil = 0;
        this._keysRowActive = false;
        this._clockWaits = 0;
        this._phraseOn = false;
        this._outroPlayed = false;
        this._endedBy = null;
        this._motifOn = false;
        playedNotes.length = 0;
        this._playedThisSet = {};
        this._tensionByState = {};
        this._tensionTick = 0;
        this._loops = {};
        this._loopBusy = false;
        this._chop = null;
        this._phraseFromMind = false;
        this._phraseLast = [];
        this._phraseShown = 0;
        this._checkpointCounter = 0;
        this._startListening();

        this._initSession();
        this._startLoops();

        console.log('n0body: starting session (previous: ' + this.knowledge.sessionsPlayed + ' sessions, ' + Math.round(this.knowledge.totalPlayTime) + ' min)');
    };

    // Boot: read session-manifest.json from localStorage for warm start
    N0body.prototype._bootFromManifest = function() {
        try {
            var data = localStorage.getItem(MANIFEST_KEY);
            if (!data) { console.log('[n0body] cold start — no previous session'); return; }
            var manifest = JSON.parse(data);

            if (manifest.session_interrupted) {
                console.log('[n0body] warm start — previous session was INTERRUPTED');
            } else {
                console.log('[n0body] warm start — previous session ended gracefully');
            }

            // Set boot hints for Groq's first prompt
            if (manifest.current_musical_state) {
                this._supervisorBootHints = {
                    previousBPM: manifest.current_musical_state.bpm,
                    previousKey: manifest.current_musical_state.key,
                    previousEnergy: manifest.current_musical_state.energy_level,
                    nextIntent: manifest.next_session_intent || '',
                    interrupted: manifest.session_interrupted || false,
                };
            }
        } catch (e) {
            console.warn('[n0body] boot manifest read failed:', e);
        }
    };

    // The mind asked for the outro: that is the end of the set, and it is its to call. The outro is played and the
    // set closes, judged like any other. Before, the request only moved the state: the drums emptied and n0body
    // stayed in an outro that never ended, until someone pressed stop
    N0body.prototype._endByMind = function() {
        if (!this.isPlaying || this.isEnding) return false;
        console.log('[n0body director] ending the set');
        this._endedBy = 'mind';
        this.stop();
        return true;
    };

    N0body.prototype.stop = function() {
        if (!this.isPlaying) return;
        if (this.isEnding) { console.log('n0body: already ending...'); return; }

        console.log('');
        console.log('n0body: entering outro...');

        this.isEnding = true;
        if (this.transitionCheckTimer) {
            clearInterval(this.transitionCheckTimer);
            this.transitionCheckTimer = null;
        }

        // the outro is habit's: the mind's plan stops here and its pattern lets go
        if (this._planTimeouts) { this._planTimeouts.forEach(function(id) { clearTimeout(id); }); this._planTimeouts = []; }
        if (this.director) this.director.pendingDirectives = [];
        this._llmHoldUntil = 0;
        this._clearKeysRow();
        this._phraseOn = false;
        this._motifOn = false;
        // loops leave on the bar line: the outro is played, not replayed
        this._dropLoops(false);

        this._transitionTo('outro');

        var outroDuration = randomBetween(this.config.outro.minDuration * 1000, this.config.outro.maxDuration * 1000);
        console.log('n0body: outro will last ' + Math.round(outroDuration / 1000) + 's');

        var self = this;
        this.outroTimer = setTimeout(function() {
            console.log('n0body: outro finished, calling _actualStop...');
            self._actualStop();
        }, outroDuration);
    };

    N0body.prototype._actualStop = function() {
        console.log('n0body: _actualStop called');
        console.log('');
        console.log('n0body is signing off...');

        this.isPlaying = false;
        this.isEnding = false;

        // Clear ALL timers
        if (this.mainLoop) { clearInterval(this.mainLoop); this.mainLoop = null; }
        if (this.synthTimer) { clearTimeout(this.synthTimer); this.synthTimer = null; }
        if (this.fxTimer) { clearTimeout(this.fxTimer); this.fxTimer = null; }
        if (this.transitionCheckTimer) { clearInterval(this.transitionCheckTimer); this.transitionCheckTimer = null; }
        if (this.outroTimer) { clearTimeout(this.outroTimer); this.outroTimer = null; }
        if (this.healthCheckTimer) { clearInterval(this.healthCheckTimer); this.healthCheckTimer = null; }
        if (this._bpmInterval) { clearInterval(this._bpmInterval); this._bpmInterval = null; }
        if (this._planTimeouts) { this._planTimeouts.forEach(function(id) { clearTimeout(id); }); this._planTimeouts = []; }
        if (this._phraseTimeouts) { this._phraseTimeouts.forEach(function(id) { clearTimeout(id); }); this._phraseTimeouts = []; }
        if (this._filterSweepTimer) { clearInterval(this._filterSweepTimer); this._filterSweepTimer = null; }
        if (this._layerTimers) { this._layerTimers.forEach(function(id) { clearTimeout(id); }); this._layerTimers = []; }

        // Reset MK1
        this._dropLoops(true);
        MK1.sequencer.stop();
        MK1.sequencer.clearAll();
        MK1.synth.stop();
        MK1.fx.setReverb(0);
        MK1.fx.setDelay(0);
        MK1.fx.setFilter(0.5);
        if (MK1.fx.setDistortion) MK1.fx.setDistortion(0);
        if (MK1.fx.setChorus) MK1.fx.setChorus(0);
        if (MK1.fx.setCrush) MK1.fx.setCrush(0);
        // what it changed on the instrument goes back to how a person finds it
        if (MK1.fx.setDuck) MK1.fx.setDuck(0);
        if (MK1.fx.setMove) MK1.fx.setMove(0);
        MK1.synth.setAttack(0.02);
        MK1.synth.setRelease(0.128);
        if (MK1.synth.setGlide) MK1.synth.setGlide(0);
        if (MK1.synth.setResonance) MK1.synth.setResonance(0.13);
        if (MK1.synth.setOpen) MK1.synth.setOpen(0.5);
        if (MK1.drums.setKit) MK1.drums.setKit('plain');
        if (MK1.drums.setTune) for (var pad = 1; pad <= 8; pad++) { MK1.drums.setTune(pad, 0); if (MK1.drums.setDecay) MK1.drums.setDecay(pad, 1); }
        MK1.tempo.setBPM(120);

        if (MK1.sequencer.setSwing) MK1.sequencer.setSwing(0);

        this._finishSession(false);
    };

    // What a set leaves behind. Runs once per set: at the end of the outro, or when the page goes away mid-set
    N0body.prototype._finishSession = function(interrupted) {
        if (this._sessionClosed) return;
        this._sessionClosed = true;

        // Track final state time
        var timeInState = (Date.now() - this.stateStartTime) / 1000;
        if (this.stateTimeSpent) {
            this.stateTimeSpent[this.currentState] = (this.stateTimeSpent[this.currentState] || 0) + timeInState;
        }

        var elapsed = Date.now() - this.sessionStart;
        var heard = this._earSessionSummary();
        var harmony = this._harmonySummary();
        var sessionReward = this._calculateSessionReward(heard, harmony);
        // Under two minutes there is nothing to judge: the set counts, its choices don't move anything
        var judged = sessionReward !== null;
        console.log('n0body: session reward = ' + (judged ? sessionReward.toFixed(2) : 'too short to judge'));

        if (judged) {
            // LEARN FROM SESSION
            this._learnBPM(sessionReward);
            this._learnScale(sessionReward);
            this._learnSynth(sessionReward);
            this._learnEnergy(sessionReward);

            // Learn state durations
            var self = this;
            ['intro', 'buildup', 'peak', 'breakdown', 'outro'].forEach(function(state) {
                if (self.stateTimeSpent && self.stateTimeSpent[state] > 0) {
                    self._learnStateDuration(state, self.stateTimeSpent[state], sessionReward);
                }
            });

            // Learn grooves and phrases — which patterns worked in which context
            this._learnGrooves(sessionReward);
            this._learnPhrases(sessionReward);

            // Calibrate reward model — n0body learns what "good" means
            this._calibrateRewardModel(sessionReward);

            // Collect best LLM decisions as few-shot examples for future prompts
            this._collectBestDecisions();

            // Learn mid-session changes
            this._learnBPMChanges(sessionReward);
            this._learnScaleChanges(sessionReward);

        }

        // Update meta stats
        this.knowledge.totalPlayTime += elapsed / 1000 / 60;
        this.knowledge.sessionsPlayed++;

        // Add to session history (keep last 50)
        if (!this.knowledge.sessionHistory) this.knowledge.sessionHistory = [];
        this.knowledge.sessionHistory.push({
            date: new Date().toISOString(),
            duration: elapsed / 1000 / 60,
            reward: sessionReward,
            mood: this.currentMood,
            scale: this.currentScaleName,
            bpm: this.currentBPM,
            transitions: this.stats.stateTransitions,
            bpmChanges: this.bpmChangesThisSession || 0,
            scaleChanges: this.scaleChangesThisSession || 0,
            interrupted: !!interrupted,
            heard: heard,
            harmony: harmony,
            endedBy: this._endedBy || 'stop',
            mind: !!(this.llm && this.llm.sessionMemory && this.llm.sessionMemory.length),
            seed: this._seed !== undefined ? this._seed : null,
        });
        if (this.knowledge.sessionHistory.length > 50) {
            this.knowledge.sessionHistory.shift();
        }

        // Save and verify
        var saved = saveKnowledge(this.knowledge);
        if (saved) {
            console.log('n0body: knowledge saved - now ' + this.knowledge.sessionsPlayed + ' sessions, ' + Math.round(this.knowledge.totalPlayTime) + ' min total');
        } else {
            console.error('n0body: FAILED to save knowledge!');
        }

        // Write session handoff manifest for next session warm start
        this._writeSessionManifest(elapsed, interrupted);

        logDecision({
            kind: 'set', set: this.knowledge.sessionsPlayed, minutes: Math.round(elapsed / 6000) / 10,
            mood: this.currentMood, scale: this.currentScaleName, bpm: this.currentBPM,
            reward: sessionReward, heard: heard, interrupted: !!interrupted, endedBy: this._endedBy || 'stop',
            mind: !!(this.llm && this.llm.sessionMemory && this.llm.sessionMemory.length),
            seed: this._seed !== undefined ? this._seed : null,
        });

        this._stopListeningNow();

        // The verdict. With the mind awake and time to ask, the mind gives it (with its reflection);
        // otherwise habit does, on the one number it has
        var askMind = judged && !interrupted && this.llm && this.llm.enabled && this.llm.apiKey &&
            this.llm.sessionMemory && this.llm.sessionMemory.length >= 2;
        if (!judged) {
            this._decide(false, 'too short to judge', 'habit');
        } else if (askMind) {
            this._requestReflection(sessionReward, heard);
        } else {
            this._decide(sessionReward >= 0, 'score ' + sessionReward.toFixed(2), 'habit');
        }

        console.log('n0body: session ended (' + formatTimeHMS(elapsed) + ')');
        console.log('n0body: transitions=' + this.stats.stateTransitions + ' drums=' + this.stats.drumsPlayed + ' synth=' + this.stats.synthNotesPlayed);
        console.log('');
    };

    // Write session-manifest.json to localStorage for next session
    N0body.prototype._writeSessionManifest = function(elapsed, interrupted) {
        try {
            var manifest = {
                session_id: Date.now().toString(36),
                timestamp: new Date().toISOString(),
                session_interrupted: !!interrupted,
                current_musical_state: {
                    bpm: this.currentBPM,
                    key: this.currentScaleName,
                    energy_level: this._energyModifier || null,
                    active_motifs: [],
                    arc_position: this.currentState,
                },
                next_session_intent: this._deriveNextIntent(),
                next_session_constraints: [],
                audio_context_state: {
                    session_duration_min: Math.round(elapsed / 60000),
                },
            };
            localStorage.setItem(MANIFEST_KEY, JSON.stringify(manifest));
            console.log('[n0body] session manifest written');
        } catch (e) {
            console.warn('[n0body] manifest write failed:', e);
        }
    };

    N0body.prototype._deriveNextIntent = function() {
        var state = this.currentState;
        var mood = this.currentMood;
        if (!mood) return '';
        if (state === 'peak') return 'begin with restraint — previous session ended at peak energy';
        if (state === 'breakdown') return 'continue the emotional thread — pick up from breakdown';
        if (mood === 'dark') return 'explore brighter territory or stay dark with a different scale';
        if (mood === 'bright') return 'try a darker palette or maintain brightness with new patterns';
        return 'follow intuition — previous session ended in ' + state + ' / ' + mood;
    };

    // ========== ORGANIC TRANSITIONS ==========
    N0body.prototype._checkStateTransition = function() {
        if (this.isEnding) return;

        var timeInState = (Date.now() - this.stateStartTime) / 1000;
        var stateConfig = this.stateTransitions[this.currentState];
        if (!stateConfig || !stateConfig.transitions) return;

        // Use learned duration preferences (falls back to static config)
        var learnedDuration = this._getStateDuration(this.currentState);
        var minDur = stateConfig.minDuration;
        var maxDur = Math.max(stateConfig.minDuration + 1, learnedDuration);

        // Check for director-forced next state
        if (this._forcedNextState && timeInState >= minDur * 0.5) {
            var forcedState = this._forcedNextState;
            this._forcedNextState = null;
            console.log('n0body: ' + this.currentState + ' -> ' + forcedState + ' (director forced, ' + Math.round(timeInState) + 's)');
            this._transitionTo(forcedState);
            return;
        }

        if (timeInState < minDur) return;

        var mustTransition = timeInState >= stateConfig.maxDuration;
        var checkChance = mustTransition ? 1.0 : Math.min(0.4, (timeInState - minDur) / maxDur);

        if (rng() > checkChance) return;

        var adjusted = this._adjustTransitionsWithLearning(stateConfig.transitions);
        var nextState = weightedChoice(adjusted);

        if (nextState && nextState !== this.currentState) {
            console.log('n0body: ' + this.currentState + ' -> ' + nextState + ' (' + Math.round(timeInState) + 's)');
            this._transitionTo(nextState);
        }
    };

    N0body.prototype._transitionTo = function(newState) {
        var oldState = this.currentState;
        var transitionKey = oldState + '_to_' + newState;
        var reward = this._evaluateStateReward();
        this._learnTransition(transitionKey, reward);

        // Track time spent in previous state
        var timeInState = (Date.now() - this.stateStartTime) / 1000;
        if (this.stateTimeSpent) {
            this.stateTimeSpent[this.currentState] = (this.stateTimeSpent[this.currentState] || 0) + timeInState;
        }

        this.currentState = newState;
        this.stateStartTime = Date.now();
        this.stats.stateTransitions++;
        this._onStateChange(newState);

        // Track for director context
        this._trackAction({ type: 'transition', from: oldState, to: newState, timeInState: timeInState });

        // Track transition quality for musical feedback
        if (!this._transitionHistory) this._transitionHistory = [];
        this._transitionHistory.push({
            from: oldState, to: newState, timeInState: timeInState,
            smooth: reward >= 1.0  // smooth if reward was positive
        });
        if (this._transitionHistory.length > 20) this._transitionHistory.shift();
    };

    N0body.prototype._adjustTransitionsWithLearning = function(transitions) {
        var adjusted = {};
        var self = this;

        for (var nextState in transitions) {
            if (!transitions.hasOwnProperty(nextState)) continue;
            var baseProbability = transitions[nextState];
            var key = self.currentState + '_to_' + nextState;
            var learned = self.knowledge.transitionSuccess && self.knowledge.transitionSuccess[key];

            if (learned && learned.count > 5) {
                var modifier = Math.pow(learned.avgReward, 0.3);
                adjusted[nextState] = baseProbability * clamp(modifier, 0.5, 2.0);
            } else {
                adjusted[nextState] = baseProbability;
            }
        }

        var total = 0;
        for (var k in adjusted) { if (adjusted.hasOwnProperty(k)) total += adjusted[k]; }
        if (total > 0) {
            for (var k2 in adjusted) { if (adjusted.hasOwnProperty(k2)) adjusted[k2] /= total; }
        }

        return adjusted;
    };

    N0body.prototype._evaluateStateReward = function() {
        var recent = this.shortTermMemory.actions.slice(-20);
        if (recent.length < 5) return 1.0;

        var reward = 1.0;
        var types = {};
        recent.forEach(function(a) { types[a.type] = true; });
        reward += (Object.keys(types).length - 2) * 0.2;

        return clamp(reward, 0.5, 2.0);
    };

    N0body.prototype._learnTransition = function(transitionKey, reward) {
        if (!this.knowledge.transitionSuccess) this.knowledge.transitionSuccess = {};
        if (!this.knowledge.transitionSuccess[transitionKey]) {
            this.knowledge.transitionSuccess[transitionKey] = { count: 0, avgReward: 1.0 };
        }
        var ts = this.knowledge.transitionSuccess[transitionKey];
        ts.avgReward = (ts.avgReward * ts.count + reward) / (ts.count + 1);
        ts.count++;
    };

    // ========== LEARNING ==========
    N0body.prototype._learn = function(action) {
        var contextualAction = { type: action.type, pad: action.pad, note: action.note, param: action.param, value: action.value, context: { state: this.currentState, bpm: this.currentBPM, scale: this.currentScaleName, mood: this.currentMood } };
        this.shortTermMemory.add(contextualAction);
        var recentActions = this.shortTermMemory.getRecent(10);
        var reward = evaluateReward(recentActions, this.currentState, this.knowledge.rewardModel);
        var lr = getLearningRate(this.knowledge.sessionsPlayed);
        this._updatePreferences(action, reward, lr);
        this._learnCombos(reward, lr);
    };

    N0body.prototype._updatePreferences = function(action, reward, lr) {
        var state = this.currentState;
        var self = this;

        if (action.type === 'drum') {
            if (!this.knowledge.drums[state]) this.knowledge.drums[state] = {};
            var current = this.knowledge.drums[state][action.pad] || 1.0;
            this.knowledge.drums[state][action.pad] = clamp(current + (reward * lr), 0.1, 5.0);
        }

        if (action.type === 'synth' && action.note && action.note.indexOf('+') === -1) {
            var key = this.currentScaleName + '_' + state;
            if (!this.knowledge.notes[key]) {
                this.knowledge.notes[key] = {};
                this.currentScale.forEach(function(note) { self.knowledge.notes[key][note] = 1.0; });
            }
            var currentNote = this.knowledge.notes[key][action.note] || 1.0;
            this.knowledge.notes[key][action.note] = clamp(currentNote + (reward * lr), 0.1, 5.0);
        }

        if (action.type === 'fx' && action.param && action.value !== undefined) {
            if (!this.knowledge.fx[state]) this.knowledge.fx[state] = {};
            if (!this.knowledge.fx[state][action.param]) {
                this.knowledge.fx[state][action.param] = { preferred: action.value, variance: 0.15 };
            }
            var fxState = this.knowledge.fx[state][action.param];
            if (reward > 0) {
                fxState.preferred = fxState.preferred * 0.9 + action.value * 0.1;
            }
        }
    };

    N0body.prototype._learnCombos = function(reward, lr) {
        var recent = this.shortTermMemory.getRecent(3);
        if (recent.length < 3) return;
        var comboKey = recent.map(function(a) { return a.type === 'drum' ? 'drum' + a.pad : a.type; }).join('+');
        if (!this.knowledge.combos[comboKey]) this.knowledge.combos[comboKey] = { score: 1.0, count: 0 };
        var combo = this.knowledge.combos[comboKey];
        combo.score = clamp(combo.score + (reward * lr), 0.1, 5.0);
        combo.count++;
    };

    // ========== DECISION MAKING ==========
    N0body.prototype._chooseDrumPad = function() {
        var state = this.currentState;
        var stateConf = this.stateConfig[state];
        var padWeights = stateConf.drums.padWeights;
        var learned = this.knowledge.drums[state] || {};

        // Exploration: random from pads with non-zero weight
        if (rng() < this.getExplorationRate()) {
            var availablePads = [];
            for (var p = 1; p <= 8; p++) {
                if (padWeights[p] > 0) availablePads.push(p);
            }
            return availablePads.length > 0 ? randomFrom(availablePads) : 1;
        }

        // Exploitation: combine base weights with learned preferences
        var combined = {};
        for (var pad = 1; pad <= 8; pad++) {
            var baseWeight = padWeights[pad] || 0;
            var learnedWeight = learned[pad] || 1.0;
            combined[pad] = baseWeight * learnedWeight;
        }

        return weightedChoice(combined);
    };

    N0body.prototype._chooseSynthNote = function() {
        var scale = this.currentScale;

        // Melodic movement - stepwise, not random
        if (this.lastNote) {
            var lastIndex = scale.indexOf(this.lastNote);
            if (lastIndex !== -1) {
                // Favor small steps: -2, -1, -1, 0, 0, 1, 1, 2
                var steps = [-2, -1, -1, 0, 0, 1, 1, 2];
                var step = randomFrom(steps);
                var newIndex = Math.max(0, Math.min(scale.length - 1, lastIndex + step));
                this.lastNote = scale[newIndex];
                return this.lastNote;
            }
        }

        // First note: random start in middle third of scale
        var midStart = Math.floor(scale.length * 0.33);
        var midEnd = Math.floor(scale.length * 0.67);
        this.lastNote = scale[randomIntBetween(midStart, midEnd)];
        return this.lastNote;
    };

    N0body.prototype._chooseFxValue = function(param) {
        var state = this.currentState;
        var fxPref = this.knowledge.fx[state] && this.knowledge.fx[state][param];
        if (!fxPref) {
            var range = this.stateConfig[state].fx && this.stateConfig[state].fx[param];
            if (!range) return 0.5;
            return randomBetween(range.min, range.max);
        }
        var value = fxPref.preferred + (rng() - 0.5) * fxPref.variance * 2;
        return clamp(value, 0, 1);
    };

    N0body.prototype._chooseBPM = function() {
        var bpmPref = this.knowledge.bpm && this.knowledge.bpm[this.currentMood];
        if (!bpmPref) return Math.round(randomBetween(this.config.tempo.bpm.min, this.config.tempo.bpm.max));

        // Exploration vs exploitation
        if (rng() < this.getExplorationRate()) {
            // Explore: random BPM in valid range
            return Math.round(randomBetween(this.config.tempo.bpm.min, this.config.tempo.bpm.max));
        }

        // Exploit: use learned preference with variance
        // Variance decreases with experience (more confident style)
        var experienceFactor = Math.max(0.5, 1 - (this.knowledge.sessionsPlayed / 100));
        var effectiveVariance = bpmPref.variance * experienceFactor;
        var bpm = bpmPref.preferred + (rng() - 0.5) * effectiveVariance * 2;
        return Math.round(clamp(bpm, this.config.tempo.bpm.min, this.config.tempo.bpm.max));
    };

    N0body.prototype._learnBPM = function(sessionReward) {
        var mood = this.currentMood;
        if (!mood || !this.knowledge.bpm[mood]) return;

        var bpmPref = this.knowledge.bpm[mood];
        var lr = getLearningRate(this.knowledge.sessionsPlayed);

        // Add to history (keep last 20)
        bpmPref.history = bpmPref.history || [];
        bpmPref.history.push({ bpm: this.currentBPM, reward: sessionReward });
        if (bpmPref.history.length > 20) bpmPref.history.shift();

        // If session was good, move preferred toward this BPM
        if (sessionReward > 0.5) {
            bpmPref.preferred = bpmPref.preferred + (this.currentBPM - bpmPref.preferred) * lr * sessionReward;
            // Reduce variance gradually (more confident over time)
            bpmPref.variance = this.reduceVariance(bpmPref.variance, 5);
        } else if (sessionReward < -0.5) {
            // Bad session: slight increase in variance to explore more
            bpmPref.variance = Math.min(20, bpmPref.variance * 1.02);
        }
    };

    // ========== INIT ==========
    N0body.prototype._initSession = function() {
        this.currentMood = randomFrom(['dark', 'neutral', 'bright']);
        this.currentScaleName = this._chooseScale();
        this.currentScale = this.scales[this.currentScaleName];
        console.log('n0body: mood=' + this.currentMood + ' scale=' + this.currentScaleName);

        this.currentBPM = this._chooseBPM();
        MK1.tempo.setBPM(this.currentBPM);
        console.log('n0body: BPM=' + this.currentBPM);

        this.currentWaveform = this._chooseWaveform();
        MK1.synth.setWaveform(this.currentWaveform);

        // Initialize session energy tracking
        this.sessionEnergy = { intro: 0, buildup: 0, peak: 0, breakdown: 0, outro: 0 };
        this.stateTimeSpent = { intro: 0, buildup: 0, peak: 0, breakdown: 0, outro: 0 };

        // Mid-session change tracking
        this.bpmChangesThisSession = 0;
        this.scaleChangesThisSession = 0;
        this.lastBPMChangeTime = 0;
        this.previousState = null;

        this._applyAllFx();
        MK1.master.setVolume(0.7);
        MK1.sequencer.clearAll();

        this.currentState = 'intro';
        this.stateStartTime = Date.now();

        // Start sequencer first, then program the groove after a delay
        // mk-1's toggleSequencer may need 100-200ms to initialize if audioContext
        // wasn't ready. We start it, wait, then program steps.
        var self = this;
        MK1.sequencer.start();

        // Program groove after sequencer has had time to initialize
        setTimeout(function() {
            if (!self.isPlaying) return;
            self._applyGroovePreset();
            self._lastSeqTime = Date.now();
            console.log('n0body: groove programmed into running sequencer');
        }, 200);

        console.log('n0body: session started');
    };

    N0body.prototype._chooseScale = function() {
        var scaleNames = this.scaleMoods[this.currentMood];
        var self = this;

        // Exploration vs exploitation
        if (rng() < this.getExplorationRate()) {
            return randomFrom(scaleNames);
        }

        // Build weights from learned preferences
        var scaleWeights = {};
        scaleNames.forEach(function(name) {
            var scalePref = self.knowledge.scales && self.knowledge.scales[name];
            scaleWeights[name] = scalePref ? scalePref.weight : 1.0;
        });

        return weightedChoice(scaleWeights);
    };

    N0body.prototype._learnScale = function(sessionReward) {
        if (!this.currentScaleName || !this.knowledge.scales[this.currentScaleName]) return;

        var scalePref = this.knowledge.scales[this.currentScaleName];
        var lr = getLearningRate(this.knowledge.sessionsPlayed);

        scalePref.sessions++;

        // Adjust weight based on session reward
        if (sessionReward > 0) {
            scalePref.weight = Math.min(3.0, scalePref.weight + lr * sessionReward);
        } else {
            scalePref.weight = Math.max(0.3, scalePref.weight + lr * sessionReward);
        }
    };

    // ========== SYNTH LEARNING ==========
    N0body.prototype._chooseWaveform = function() {
        var waveformPref = this.knowledge.synth && this.knowledge.synth.waveforms;
        if (!waveformPref) return randomFrom(this.config.waveforms);

        // Exploration vs exploitation
        if (rng() < this.getExplorationRate()) {
            return randomFrom(this.config.waveforms);
        }

        return weightedChoice(waveformPref);
    };

    N0body.prototype._learnSynth = function(sessionReward) {
        if (!this.currentWaveform || !this.knowledge.synth) return;

        var lr = getLearningRate(this.knowledge.sessionsPlayed);

        // Learn waveform preference
        if (this.knowledge.synth.waveforms[this.currentWaveform] !== undefined) {
            if (sessionReward > 0) {
                this.knowledge.synth.waveforms[this.currentWaveform] = Math.min(3.0,
                    this.knowledge.synth.waveforms[this.currentWaveform] + lr * sessionReward);
            } else {
                this.knowledge.synth.waveforms[this.currentWaveform] = Math.max(0.3,
                    this.knowledge.synth.waveforms[this.currentWaveform] + lr * sessionReward);
            }
        }
    };

    // ========== STATE DURATION LEARNING ==========
    N0body.prototype._getStateDuration = function(state) {
        var durPref = this.knowledge.stateDurations && this.knowledge.stateDurations[state];
        if (!durPref) {
            var fallback = this.stateTransitions[state];
            return randomBetween(fallback.minDuration, fallback.maxDuration);
        }

        // Exploration vs exploitation
        if (rng() < this.getExplorationRate()) {
            return randomBetween(durPref.min, durPref.max);
        }

        // Use learned preference with variance (decreases with experience)
        var experienceFactor = Math.max(0.5, 1 - (this.knowledge.sessionsPlayed / 100));
        var effectiveVariance = durPref.variance * experienceFactor;
        var duration = durPref.preferred + (rng() - 0.5) * effectiveVariance * 2;
        return clamp(duration, durPref.min, durPref.max);
    };

    N0body.prototype._learnStateDuration = function(state, actualDuration, reward) {
        if (!state || !this.knowledge.stateDurations || !this.knowledge.stateDurations[state]) return;

        var durPref = this.knowledge.stateDurations[state];
        var lr = getLearningRate(this.knowledge.sessionsPlayed);

        // If good reward, move preferred toward actual duration
        if (reward > 0.5) {
            durPref.preferred = durPref.preferred + (actualDuration - durPref.preferred) * lr * reward;
            // Reduce variance gradually (more confident over time)
            durPref.variance = this.reduceVariance(durPref.variance, 10);
        } else if (reward < -0.5) {
            // Bad: slight increase in variance to explore more
            durPref.variance = Math.min(durPref.max - durPref.min, durPref.variance * 1.02);
        }
    };

    // ========== LEARNING: MID-SESSION CHANGES ==========
    N0body.prototype._learnBPMChanges = function(sessionReward) {
        if (!this.pendingBPMChange || this.pendingBPMChange.length === 0) return;

        if (!this.knowledge.bpmChanges) {
            this.knowledge.bpmChanges = {};
        }

        var self = this;
        this.pendingBPMChange.forEach(function(change) {
            var key = 'bpm_' + change.direction + '_' + change.state;

            if (!self.knowledge.bpmChanges[key]) {
                self.knowledge.bpmChanges[key] = { count: 0, avgReward: 1.0 };
            }

            var entry = self.knowledge.bpmChanges[key];
            entry.avgReward = (entry.avgReward * entry.count + sessionReward) / (entry.count + 1);
            entry.count++;
        });

        this.pendingBPMChange = [];
    };

    N0body.prototype._learnScaleChanges = function(sessionReward) {
        if (!this.pendingScaleChange || this.pendingScaleChange.length === 0) return;

        if (!this.knowledge.scaleChanges) {
            this.knowledge.scaleChanges = {};
        }

        var self = this;
        this.pendingScaleChange.forEach(function(change) {
            var key = change.oldScale + '_to_' + change.newScale;

            if (!self.knowledge.scaleChanges[key]) {
                self.knowledge.scaleChanges[key] = { count: 0, avgReward: 1.0 };
            }

            var entry = self.knowledge.scaleChanges[key];
            entry.avgReward = (entry.avgReward * entry.count + sessionReward) / (entry.count + 1);
            entry.count++;
        });

        this.pendingScaleChange = [];
    };

    // ========== GROOVE LEARNING ==========
    // Like a sesionista reviewing their session: "that groove in peak worked, keep it"

    // Called during _tick to record what groove is playing and how it feels
    // Only tracks when groove is active — not during mute or breakdown
    N0body.prototype._trackGrooveReward = function() {
        if (!this._currentGroove || !this._currentGrooveContext) return;
        // Don't score groove during mute (silence) or breakdown (drums off)
        if (this._isMuted) return;
        if (this.currentState === 'breakdown') return;

        var recentActions = this.shortTermMemory.getRecent(10);
        var reward = evaluateReward(recentActions, this.currentState, this.knowledge.rewardModel);

        if (!this._grooveRewards) this._grooveRewards = [];
        this._grooveRewards.push({
            groove: this._currentGroove,
            context: this._currentGrooveContext,
            reward: reward,
        });
    };

    // Called at session end — save what worked, reject what didn't
    N0body.prototype._learnGrooves = function(sessionReward) {
        if (!this._grooveRewards || this._grooveRewards.length === 0) return;

        // Group rewards by groove+context
        var grouped = {};
        var self = this;
        this._grooveRewards.forEach(function(entry) {
            var key = entry.context + '::' + self._grooveKey(entry.groove);
            if (!grouped[key]) {
                grouped[key] = { groove: entry.groove, context: entry.context, rewards: [] };
            }
            grouped[key].rewards.push(entry.reward);
        });

        // Process each groove
        for (var key in grouped) {
            if (!grouped.hasOwnProperty(key)) continue;
            var g = grouped[key];

            // Average reward for this groove in this context
            var avgReward = g.rewards.reduce(function(a, b) { return a + b; }, 0) / g.rewards.length;
            // Weight session reward in (was the overall session good?)
            var combinedReward = avgReward * 0.6 + sessionReward * 0.4;

            var contextKey = g.context;
            if (!this.knowledge.grooveMemory[contextKey]) {
                this.knowledge.grooveMemory[contextKey] = [];
            }

            var memory = this.knowledge.grooveMemory[contextKey];
            var grooveKey = this._grooveKey(g.groove);

            // Find if we already know this groove
            var existing = null;
            for (var i = 0; i < memory.length; i++) {
                if (this._grooveKey(memory[i].pattern) === grooveKey) {
                    existing = memory[i];
                    break;
                }
            }

            if (existing) {
                // Update running average
                existing.reward = (existing.reward * existing.count + combinedReward) / (existing.count + 1);
                existing.count++;
            } else {
                // New groove — remember it
                memory.push({
                    pattern: g.groove,
                    reward: combinedReward,
                    count: 1,
                });
            }

            // Reject grooves that consistently score poorly (count > 3 and reward < -0.3)
            if (existing && existing.count > 3 && existing.reward < -0.3) {
                if (!this.knowledge.grooveRejected) this.knowledge.grooveRejected = [];
                if (this.knowledge.grooveRejected.indexOf(grooveKey) === -1) {
                    this.knowledge.grooveRejected.push(grooveKey);
                    console.log('n0body: rejected groove in ' + contextKey + ' (reward: ' + existing.reward.toFixed(2) + ')');
                    // Keep rejected list bounded
                    if (this.knowledge.grooveRejected.length > 50) {
                        this.knowledge.grooveRejected.shift();
                    }
                }
            }

            // Keep memory bounded — keep top 20 grooves per context
            if (memory.length > 20) {
                memory.sort(function(a, b) { return b.reward - a.reward; });
                memory.length = 20;
            }
        }

        var totalLearned = 0;
        for (var ctx in this.knowledge.grooveMemory) {
            totalLearned += this.knowledge.grooveMemory[ctx].length;
        }
        console.log('n0body: groove memory — ' + totalLearned + ' patterns across ' +
            Object.keys(this.knowledge.grooveMemory).length + ' contexts');

        this._grooveRewards = [];
    };

    // ========== REWARD MODEL CALIBRATION ==========
    // At session end, adjust the reward model based on what happened.
    // Good sessions → the density/metrics during that session were "right"
    // Bad sessions → shift away from those metrics
    // Over time, n0body develops its own taste instead of using my defaults.

    N0body.prototype._calibrateRewardModel = function(sessionReward) {
        if (!this._densityTracker) return;

        var model = this.knowledge.rewardModel;
        if (!model) return;

        var lr = Math.max(0.05, 0.3 * Math.max(0.1, 1 - (model.calibrations || 0) / 50));
        // Learning rate decays: first sessions calibrate fast, later ones refine

        var states = ['intro', 'buildup', 'peak', 'breakdown', 'outro'];
        var self = this;

        states.forEach(function(state) {
            var tracker = self._densityTracker[state];
            if (!tracker || tracker.samples.length < 3) return;

            // Average density this session for this state
            var avgDensity = tracker.samples.reduce(function(a, b) { return a + b; }, 0) / tracker.samples.length;

            if (!model.optimalDensity[state]) {
                model.optimalDensity[state] = { center: avgDensity, spread: 2.0 };
            }

            var opt = model.optimalDensity[state];

            if (sessionReward > 0.5) {
                // Good session → move optimal toward what happened
                opt.center = opt.center + (avgDensity - opt.center) * lr;
                // Tighten spread slightly (more confident)
                opt.spread = Math.max(0.5, opt.spread * (1 - lr * 0.1));
            } else if (sessionReward < -0.3) {
                // Bad session → move away from what happened
                opt.center = opt.center - (avgDensity - opt.center) * lr * 0.3;
                // Widen spread (less confident, explore more)
                opt.spread = Math.min(4.0, opt.spread * (1 + lr * 0.1));
            }
        });

        // Calibrate weights based on session variety and rhythm
        if (sessionReward > 0.5) {
            // If high-variety sessions are good, increase variety weight
            var statesVisited = 0;
            states.forEach(function(s) {
                if (self.stateTimeSpent && self.stateTimeSpent[s] > 10) statesVisited++;
            });
            if (statesVisited >= 3) {
                model.weights.variety = Math.min(2.0, model.weights.variety + lr * 0.1);
            }
        }

        model.calibrations = (model.calibrations || 0) + 1;

        console.log('n0body: reward model calibrated (' + model.calibrations + ' sessions)');
        console.log('  density centers: ' +
            states.map(function(s) {
                return s + '=' + (model.optimalDensity[s] ? model.optimalDensity[s].center.toFixed(1) : '?');
            }).join(', '));
        console.log('  weights: density=' + model.weights.density.toFixed(2) +
            ' variety=' + model.weights.variety.toFixed(2) +
            ' rhythm=' + model.weights.rhythm.toFixed(2) +
            ' space=' + model.weights.space.toFixed(2));
    };

    // ========== LLM SELF-IMPROVEMENT ==========

    // Collect decisions with ★★ (reward ≥ 1.5) as few-shot examples
    // These get injected into future prompts so Grok sees what worked
    N0body.prototype._collectBestDecisions = function() {
        if (!this.llm || !this.llm.sessionMemory) return;

        var self = this;
        this.llm.sessionMemory.forEach(function(mem) {
            if (mem.outcomeReward >= 1.5 && mem.decision && mem.decision.monologue) {
                var example = {
                    state: mem.state,
                    mood: mem.mood,
                    monologue: mem.decision.monologue.substring(0, 120),
                    reward: mem.outcomeReward,
                };

                if (!self.knowledge.bestDecisions) self.knowledge.bestDecisions = [];

                // Avoid duplicates (same state+mood with similar monologue)
                var dominated = self.knowledge.bestDecisions.some(function(d) {
                    return d.state === example.state && d.mood === example.mood &&
                           d.reward >= example.reward;
                });

                if (!dominated) {
                    self.knowledge.bestDecisions.push(example);
                    // Keep top 10 best decisions overall
                    if (self.knowledge.bestDecisions.length > 10) {
                        self.knowledge.bestDecisions.sort(function(a, b) { return b.reward - a.reward; });
                        self.knowledge.bestDecisions.length = 10;
                    }
                }
            }
        });
    };

    // End-of-session reflection + guideline synthesis (SCOPE-inspired)
    // Two outputs: (1) reflection for self-awareness, (2) evolved guidelines for prompt
    N0body.prototype._requestReflection = function(sessionReward, heard) {
        var self = this;
        var sessionMemory = this.llm.sessionMemory || [];
        // if the mind can't be reached, habit decides on the score
        var habitDecides = function() { self._decide(sessionReward >= 0, 'score ' + sessionReward.toFixed(2), 'habit'); };

        // Build execution trace summary
        var traces = sessionMemory.map(function(mem) {
            var reward = mem.outcomeReward;
            var label = reward >= 1.5 ? '★★' : reward >= 0.5 ? '★' : reward <= -0.3 ? '✗' : '—';
            return mem.state + ' ' + label + ': "' + (mem.decision.monologue || '').substring(0, 80) + '"';
        }).join('\n');

        // Include existing guidelines so the LLM can update/consolidate them
        var existingGuidelines = (self.knowledge.evolvedGuidelines || []).join('\n- ');

        var prompt = 'Session ended (score: ' + sessionReward.toFixed(1) + ').\n\n' +
            'Execution trace:\n' + traces + '\n\n';

        if (heard) {
            prompt += 'What the set sounded like, measured on the output:\n' +
                '- peak against the quiet parts: ' + (heard.contrast !== null ? heard.contrast + '× as loud' : 'not enough of both to compare') + '\n' +
                '- hits on the grid: ' + (heard.onGrid !== null ? Math.round(heard.onGrid * 100) + '%' : 'too few hits to tell') + '\n' +
                '- dead air: ' + Math.round(heard.silence * 100) + '% of the time\n' +
                '- low end ' + Math.round(heard.low * 100) + '%, air ' + Math.round(heard.high * 100) + '%, against the ceiling ' + Math.round(heard.pinned * 100) + '% of the time\n\n';
        }

        if (existingGuidelines) {
            prompt += 'Your current guidelines (from previous sessions):\n- ' + existingGuidelines + '\n\n';
        }

        prompt += 'You decide whether this set enters your memory. If you keep it, the grooves, phrases and preferences it used are reinforced. If you discard it, they go back to what they were before the set; only this reflection and your guidelines remain. Keep what you would play again. Discard what you would not: a set that never found a groove, that stayed flat, that you would be embarrassed to repeat. Be honest rather than kind: most first attempts are not worth keeping.\n\n';

        prompt += 'Respond in this EXACT format (no markdown, no backticks):\n' +
            'VERDICT: keep or discard\n' +
            'WHY: [one short sentence]\n' +
            'REFLECTION: [2 sentences — what worked, what didn\'t]\n' +
            'GUIDELINES:\n' +
            '- [rule 1: a specific, actionable principle you learned]\n' +
            '- [rule 2: another principle]\n' +
            '- [rule 3: optional, only if clearly justified]\n\n' +
            'Guidelines should be specific (e.g. "in dark/peak, hold groove for 16+ bars before changing") not vague ("be creative").\n' +
            'If an existing guideline was wrong based on this session, replace it.\n' +
            'Maximum 7 guidelines total — consolidate or remove outdated ones.';

        fetch(this.llm.endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + this.llm.apiKey
            },
            body: JSON.stringify(this.llm._request([
                { role: 'system', content: 'You are n0body, an autonomous musical artist. Synthesize what you learned.' },
                { role: 'user', content: prompt }
            ], 700, 0.7, false))
        }).then(function(response) {
            return response.json();
        }).then(function(data) {
            if (!data.choices || !data.choices[0] || !data.choices[0].message || !data.choices[0].message.content) { habitDecides(); return; }
            var text = data.choices[0].message.content.trim();

            var verdict = text.match(/VERDICT:\s*(keep|discard)/i);
            var whyMatch = text.match(/WHY:\s*(.+)/i);

            // Parse reflection
            var reflectionMatch = text.match(/REFLECTION:\s*(.+?)(?=\nGUIDELINES:|$)/s);
            var reflection = reflectionMatch ? reflectionMatch[1].trim() : text.replace(/^(VERDICT|WHY):.*$/gim, '').trim().substring(0, 200);

            if (!self.knowledge.reflections) self.knowledge.reflections = [];
            self.knowledge.reflections.push({
                sessionReward: sessionReward,
                reflection: reflection,
                timestamp: new Date().toISOString(),
            });
            if (self.knowledge.reflections.length > 5) self.knowledge.reflections.shift();

            // Parse guidelines
            var guidelinesMatch = text.match(/GUIDELINES:\s*\n([\s\S]+)/);
            if (guidelinesMatch) {
                var lines = guidelinesMatch[1].split('\n')
                    .map(function(l) { return l.replace(/^[\s-]+/, '').trim(); })
                    .filter(function(l) { return l.length > 10 && l.length < 200; });

                if (lines.length > 0) {
                    // Replace guidelines entirely — the LLM consolidates
                    self.knowledge.evolvedGuidelines = lines.slice(0, 7);
                    console.log('[n0body] evolved guidelines (' + lines.length + '):');
                    lines.forEach(function(g) { console.log('  - ' + g); });
                }
            }

            console.log('[n0body] reflection: ' + reflection);
            // the reflection and guidelines above are already in place: a discard keeps them
            if (verdict) self._decide(verdict[1].toLowerCase() === 'keep', whyMatch ? whyMatch[1].trim() : '', 'mind');
            else habitDecides();
        }).catch(function(e) {
            console.warn('[n0body] reflection failed:', e.message || e);
            habitDecides();
        });
    };

    // ========== PHRASE LEARNING ==========
    // Same pattern as groove learning: save what worked, reject what didn't

    N0body.prototype._learnPhrases = function(sessionReward) {
        if (!this._phraseRewardsSession || this._phraseRewardsSession.length === 0) return;

        var grouped = {};
        this._phraseRewardsSession.forEach(function(entry) {
            var key = entry.context + '::' + entry.notes.map(function(n) { return n.note; }).join('-');
            if (!grouped[key]) {
                grouped[key] = { notes: entry.notes, context: entry.context, rewards: [] };
            }
            grouped[key].rewards.push(entry.reward);
        });

        for (var key in grouped) {
            if (!grouped.hasOwnProperty(key)) continue;
            var g = grouped[key];
            var avgReward = g.rewards.reduce(function(a, b) { return a + b; }, 0) / g.rewards.length;
            var combinedReward = avgReward * 0.6 + sessionReward * 0.4;

            var contextKey = g.context;
            if (!this.knowledge.phraseMemory[contextKey]) {
                this.knowledge.phraseMemory[contextKey] = [];
            }

            var memory = this.knowledge.phraseMemory[contextKey];
            var phraseKey = g.notes.map(function(n) { return n.note; }).join('-');

            // Find existing
            var existing = null;
            for (var i = 0; i < memory.length; i++) {
                var existingKey = memory[i].notes.map(function(n) { return n.note; }).join('-');
                if (existingKey === phraseKey) {
                    existing = memory[i];
                    break;
                }
            }

            if (existing) {
                existing.reward = (existing.reward * existing.count + combinedReward) / (existing.count + 1);
                existing.count++;
            } else {
                memory.push({ notes: g.notes, reward: combinedReward, count: 1 });
            }

            // Reject consistently bad phrases
            if (existing && existing.count > 3 && existing.reward < -0.3) {
                if (!this.knowledge.phraseRejected) this.knowledge.phraseRejected = [];
                if (this.knowledge.phraseRejected.indexOf(phraseKey) === -1) {
                    this.knowledge.phraseRejected.push(phraseKey);
                    if (this.knowledge.phraseRejected.length > 50) this.knowledge.phraseRejected.shift();
                }
            }

            // Keep top 15 phrases per context
            if (memory.length > 15) {
                memory.sort(function(a, b) { return b.reward - a.reward; });
                memory.length = 15;
            }
        }

        var totalPhrases = 0;
        for (var ctx in this.knowledge.phraseMemory) {
            totalPhrases += this.knowledge.phraseMemory[ctx].length;
        }
        console.log('n0body: phrase memory — ' + totalPhrases + ' phrases across ' +
            Object.keys(this.knowledge.phraseMemory).length + ' contexts');

        this._phraseRewardsSession = [];
    };

    // ========== ENERGY TRACKING ==========
    N0body.prototype._trackEnergy = function(actionType) {
        if (!this.sessionEnergy) return;

        var energyDelta = 0;
        switch (actionType) {
            case 'drum': energyDelta = 0.3; break;
            case 'synth': energyDelta = 0.15; break;
            case 'sequencer': energyDelta = 0.1; break;
            case 'fx': energyDelta = 0.05; break;
            case 'rest': energyDelta = -0.1; break;
        }

        var state = this.currentState;
        this.sessionEnergy[state] = clamp((this.sessionEnergy[state] || 0) + energyDelta, 0, 1);

        // Track energy over time for musical feedback metrics
        if (!this._energyHistory) this._energyHistory = [];
        this._energyHistory.push(this.sessionEnergy[state]);
        if (this._energyHistory.length > 50) this._energyHistory.shift();

        // Track density per state for reward model calibration
        if (!this._densityTracker) this._densityTracker = {};
        if (!this._densityTracker[state]) this._densityTracker[state] = { samples: [], lastSampleTime: 0 };
        var now = Date.now();
        // Sample density every 2 seconds
        if (now - this._densityTracker[state].lastSampleTime >= 2000) {
            var recent = this.shortTermMemory.getRecent(30);
            var actionsLast2s = recent.filter(function(a) { return now - a.timestamp < 2000; }).length;
            this._densityTracker[state].samples.push(actionsLast2s);
            this._densityTracker[state].lastSampleTime = now;
            if (this._densityTracker[state].samples.length > 100) this._densityTracker[state].samples.shift();
        }
    };

    N0body.prototype._learnEnergy = function(sessionReward) {
        if (!this.sessionEnergy || !this.stateTimeSpent) return;

        var lr = getLearningRate(this.knowledge.sessionsPlayed);
        var self = this;

        ['intro', 'buildup', 'peak', 'breakdown', 'outro'].forEach(function(state) {
            if (self.stateTimeSpent[state] > 10 && sessionReward > 0.5) {
                var avgEnergy = self.sessionEnergy[state] / Math.max(1, self.stateTimeSpent[state] / 60);
                var energyPref = self.knowledge.energy[state];
                if (energyPref) {
                    energyPref.target = energyPref.target + (avgEnergy - energyPref.target) * lr * sessionReward;
                }
            }
        });
    };

    // ========== SESSION REWARD CALCULATION ==========
    N0body.prototype._calculateSessionReward = function(heard, harmony) {
        var elapsed = (Date.now() - this.sessionStart) / 1000 / 60; // minutes
        if (elapsed < 2) return null;

        var reward = 0;

        // The set had a shape: it went through several states
        var statesVisited = 0;
        var self = this;
        ['intro', 'buildup', 'peak', 'breakdown'].forEach(function(state) {
            if (self.stateTimeSpent && self.stateTimeSpent[state] > 10) statesVisited++;
        });
        if (statesVisited >= 3) reward += 0.3;
        if (statesVisited >= 4) reward += 0.2;

        // What it sounded like, when mk-1 lets it listen. These thresholds are a first guess, to be tuned by ear
        if (heard) {
            // contrast: the peak louder than the quiet parts
            if (heard.contrast !== null) {
                if (heard.contrast > 1.25) reward += 0.4;
                else if (heard.contrast < 1.0) reward -= 0.3;
            }
            // the hits fall on the grid of the tempo
            if (heard.onGrid !== null) reward += (heard.onGrid - 0.5) * 0.8;
            // dead air most of the set
            if (heard.silence > 0.6) reward -= 0.4;
            // pinned against the ceiling
            if (heard.pinned > 0.3) reward -= 0.3;
            // all weight or all air
            if (heard.low > 0.95 || heard.high > 0.6) reward -= 0.2;
        }

        // Harmony, from the notes it played: tension that grew toward the middle of the set and a last note at home
        if (harmony) {
            if (harmony.arc !== null) reward += harmony.arc > 0.05 ? 0.15 : harmony.arc < -0.05 ? -0.1 : 0;
            if (harmony.endedHome) reward += 0.1;
        }

        // Its own plans, as they scored along the way
        if (this.llm && this.llm.sessionMemory) {
            var scored = this.llm.sessionMemory.filter(function(m) { return typeof m.outcomeReward === 'number'; });
            if (scored.length >= 2) {
                var avg = scored.reduce(function(sum, m) { return sum + m.outcomeReward; }, 0) / scored.length;
                reward += clamp(avg * 0.2, -0.2, 0.4);
            }
        }

        return clamp(reward, -1, 2);
    };

    // ========== LISTENING ==========
    // mk-1 reports its master twice a second (MK1.master.listen). n0body keeps numbers, never sound

    N0body.prototype._startListening = function() {
        this._ear = { recent: [], onsets: [], byState: {}, reports: 0, pinned: 0 };
        if (this._stopListening) { this._stopListening(); this._stopListening = null; }
        if (typeof MK1 === 'undefined' || !MK1.master || !MK1.master.listen) return;
        var self = this;
        this._stopListening = MK1.master.listen(function(report) { self._hear(report); });
    };

    N0body.prototype._stopListeningNow = function() {
        if (this._stopListening) { this._stopListening(); this._stopListening = null; }
    };

    N0body.prototype._hear = function(r) {
        if (!this.isPlaying || !this._ear) return;
        var ear = this._ear;
        ear.recent.push(r);
        if (ear.recent.length > 16) ear.recent.shift();   // 8 seconds
        for (var i = 0; i < r.onsets.length; i++) ear.onsets.push(r.onsets[i]);
        if (ear.onsets.length > 96) ear.onsets.splice(0, ear.onsets.length - 96);
        ear.reports++;
        if (r.peak >= 0.97) ear.pinned++;

        var st = ear.byState[this.currentState];
        if (!st) st = ear.byState[this.currentState] = { n: 0, rms: 0, low: 0, high: 0, quiet: 0, grid: 0, gridN: 0 };
        st.n++;
        st.rms += r.rms;
        st.low += r.low;
        st.high += r.high;
        // dead air is a half second with nothing in it; the gaps between hits are space, and welcome
        st.quiet += r.rms < 0.005 ? 1 : 0;
        var g = this._onGrid(ear.onsets.slice(-12));
        if (g !== null) { st.grid += g; st.gridN++; }
    };

    // Share of the gaps between hits that are a whole number of sixteenths at the current tempo.
    // Heavy swing moves the off sixteenths and reads lower here
    N0body.prototype._onGrid = function(onsets) {
        if (!onsets || onsets.length < 4) return null;
        var sixteenth = 60 / (this.currentBPM || 120) / 4;
        var hits = 0;
        var gaps = 0;
        for (var i = 1; i < onsets.length; i++) {
            var q = (onsets[i] - onsets[i - 1]) / sixteenth;
            if (q > 16.5) continue;   // a pause, not a rhythm
            gaps++;
            if (Math.round(q) >= 1 && Math.abs(q - Math.round(q)) < 0.25) hits++;
        }
        return gaps >= 3 ? hits / gaps : null;
    };

    // The last 8 seconds, for the mind's prompt and for scoring a plan
    N0body.prototype._listen = function() {
        var ear = this._ear;
        if (!ear || ear.recent.length < 4) return null;
        var n = ear.recent.length;
        var rms = 0, low = 0, high = 0, quiet = 0, space = 0, peak = 0, first = 0, second = 0;
        ear.recent.forEach(function(r, i) {
            rms += r.rms; low += r.low; high += r.high; space += r.quiet;
            if (r.rms < 0.005) quiet++;
            if (r.peak > peak) peak = r.peak;
            if (i < n / 2) first += r.rms; else second += r.rms;
        });
        var span = ear.recent[n - 1].t - ear.recent[0].t + 0.5;
        var since = ear.recent[0].t - 0.5;
        var hits = ear.onsets.filter(function(t) { return t >= since; });
        var barSec = 60 / (this.currentBPM || 120) * 4;
        var sessionRms = 0, sessionN = 0;
        for (var k in ear.byState) { sessionRms += ear.byState[k].rms; sessionN += ear.byState[k].n; }
        return {
            level: rms / n,
            levelDb: Math.round(20 * Math.log10(Math.max(1e-5, rms / n))),
            peak: peak,
            low: low / n,
            high: high / n,
            silence: quiet / n,
            space: space / n,
            hitsPerBar: span > 0 ? hits.length / span * barSec : 0,
            onGrid: this._onGrid(hits),
            rising: first > 0 ? second / first : 1,
            vsSet: sessionN > 0 && sessionRms > 0 ? (rms / n) / (sessionRms / sessionN) : 1,
        };
    };

    // How the last 8 seconds fit the state they belong to: −1 to 2, same scale as evaluateReward
    N0body.prototype._earScore = function(state) {
        var h = this._listen();
        if (!h) return null;
        var score = 0;
        var silenceAllowed = { intro: 0.7, buildup: 0.4, peak: 0.2, breakdown: 0.7, outro: 0.8 }[state] || 0.5;
        score += h.silence > silenceAllowed ? -0.5 : 0.3;
        if (h.onGrid !== null) score += h.onGrid - 0.5;
        if (h.peak >= 0.97 && h.level > 0.5) score -= 0.3;
        if (h.low > 0.95 || h.high > 0.6) score -= 0.2;
        if (state === 'peak' && h.vsSet > 1.15) score += 0.3;
        if ((state === 'breakdown' || state === 'intro' || state === 'outro') && h.vsSet < 0.9) score += 0.3;
        if (state === 'buildup' && h.rising > 1.1) score += 0.2;
        return clamp(score, -1, 2);
    };

    N0body.prototype._earSessionSummary = function() {
        var ear = this._ear;
        if (!ear || ear.reports < 20) return null;
        var n = 0, low = 0, high = 0, quiet = 0, grid = 0, gridN = 0;
        var states = {};
        for (var k in ear.byState) {
            var st = ear.byState[k];
            n += st.n; low += st.low; high += st.high; quiet += st.quiet; grid += st.grid; gridN += st.gridN;
            states[k] = st.n ? st.rms / st.n : 0;
        }
        var loud = states.peak;
        var soft = [states.intro, states.breakdown].filter(function(v) { return v > 0; });
        var softAvg = soft.length ? soft.reduce(function(a, c) { return a + c; }, 0) / soft.length : 0;
        var round = function(v) { return Math.round(v * 100) / 100; };
        return {
            contrast: loud > 0 && softAvg > 0 ? round(loud / softAvg) : null,
            onGrid: gridN > 0 ? round(grid / gridN) : null,
            silence: round(quiet / n),
            low: round(low / n),
            high: round(high / n),
            pinned: round(ear.pinned / ear.reports),
        };
    };

    // ========== ITS OWN VERDICT ==========
    // n0body decides whether a set enters its memory. A discarded set counts as played and leaves its
    // reason behind; grooves, phrases and preferences go back to what they were before it started

    N0body.prototype._decide = function(keep, why, by) {
        var k = this.knowledge;
        var entry = k.sessionHistory && k.sessionHistory[k.sessionHistory.length - 1];
        if (!keep && this._before) {
            var before = JSON.parse(this._before);
            // what is not undone: that the set happened, and what was understood from it
            before.sessionsPlayed = k.sessionsPlayed;
            before.totalPlayTime = k.totalPlayTime;
            before.sessionHistory = k.sessionHistory;
            before.reflections = k.reflections;
            before.evolvedGuidelines = k.evolvedGuidelines;
            this.knowledge = before;
            k = before;
            entry = k.sessionHistory[k.sessionHistory.length - 1];
        }
        this._before = null;
        if (entry) {
            entry.kept = !!keep;
            entry.why = (why || '').substring(0, 160);
            entry.decidedBy = by;
        }
        saveKnowledge(k);
        logDecision({ kind: 'verdict', set: k.sessionsPlayed, kept: !!keep, why: entry ? entry.why : '', by: by });
        console.log('n0body: ' + (keep ? 'keeps' : 'discards') + ' this set' + (why ? ' — ' + why : '') + ' (' + by + ')');
    };

    N0body.prototype.seed = function(n) {
        if (n === null || n === undefined) { rng = Math.random; this._seed = undefined; return null; }
        this._seed = n | 0;
        rng = seededRng(this._seed);
        return this._seed;
    };

    N0body.prototype.getDecisionLog = function() { return readDecisionLog(); };

    // Bayes-UCB over what n0body remembers, plus one arm for something it hasn't tried. Each remembered thing is
    // worth its average reward plus the doubt left about it (wide after one play, narrow after many), minus what
    // repeating it in the same set costs. The untried arm is worth the average of the rest plus the widest doubt,
    // wider the less n0body has played. Returns an index into arms, or -1 for something new.
    // It replaces a coin (explore or not) followed by a draw weighted by reward, which kept going back to whatever
    // had scored well once and never asked how sure it was
    N0body.prototype._pickUCB = function(arms, kind) {
        if (!arms || arms.length === 0) return -1;
        var doubt = 0.8;
        var prior = arms.reduce(function(sum, a) { return sum + a.mean; }, 0) / arms.length;
        var best = -1;
        var bestScore = prior + doubt * (0.4 + this.getExplorationRate());
        for (var i = 0; i < arms.length; i++) {
            var again = this._playedThisSet[kind + ':' + arms[i].key] || 0;
            var score = arms[i].mean + doubt / Math.sqrt((arms[i].count || 0) + 1) - 0.4 * again + rng() * 0.05;
            if (score > bestScore) { bestScore = score; best = i; }
        }
        return best;
    };

    N0body.prototype._markPlayed = function(kind, key) {
        if (!this._playedThisSet) this._playedThisSet = {};
        this._playedThisSet[kind + ':' + key] = (this._playedThisSet[kind + ':' + key] || 0) + 1;
    };

    // Where the harmony stands, from the notes of the last seconds against the root of the scale.
    // value 0–1: how far from home the notes are (three quarters) and how wide they leap (one quarter)
    N0body.prototype._tension = function(windowMs) {
        var since = Date.now() - (windowMs || 16000);
        var notes = playedNotes.filter(function(n) { return n.at >= since; });
        var root = this.currentScale ? midiOf(this.currentScale[0]) : null;
        if (notes.length < 2 || root === null) return null;
        return tensionOf(notes, root);
    };

    // How that tension fits the state, -1 to 1: low at the edges of a set, higher in the middle, home when it rests.
    // The targets are a first guess, written without hearing a set
    N0body.prototype._tensionScore = function(state) {
        var t = this._tension();
        if (!t) return null;
        var target = TENSION_TARGET[state];
        if (target === undefined) return null;
        var score = 1 - Math.abs(t.value - target) / 0.2;
        if (t.home && (state === 'intro' || state === 'breakdown' || state === 'outro')) score += 0.2;
        return clamp(score, -1, 1);
    };

    // The harmony of the whole set: tension per state, whether it grew from the intro to the middle, and whether
    // the last note was home (root or fifth)
    N0body.prototype._harmonySummary = function() {
        var by = {};
        var seen = this._tensionByState || {};
        for (var state in seen) if (seen[state].n > 0) by[state] = Math.round(seen[state].sum / seen[state].n * 100) / 100;
        var middle = by.peak !== undefined ? by.peak : by.buildup;
        var root = this.currentScale ? midiOf(this.currentScale[0]) : null;
        var lastNote = playedNotes[playedNotes.length - 1];
        var last = lastNote && root !== null ? ((lastNote.m - root) % 12 + 12) % 12 : null;
        if (Object.keys(by).length === 0 && last === null) return null;
        return {
            byState: by,
            arc: by.intro !== undefined && middle !== undefined ? Math.round((middle - by.intro) * 100) / 100 : null,
            endedHome: last === 0 || last === 7,
        };
    };

    // A note that rests: the root or the fifth of the scale, low
    N0body.prototype._homeNote = function() {
        var scale = this.currentScale || [];
        var root = midiOf(scale[0]);
        var home = scale.filter(function(n) { var d = ((midiOf(n) - root) % 12 + 12) % 12; return d === 0 || d === 7; });
        return home.length ? randomFrom(home) : this._chooseSynthNote();
    };

    // ---- the looper: a few bars of what is sounding, caught to the sample between two bar lines, to bring back later.
    // A loop lives in mk-1's memory for the length of the set and is cleared when the set ends: nothing is kept.
    // It only fits the tempo it was caught at: a tempo change lets it go

    // Catches bars of what is sounding into a slot, from the next bar line. Asynchronous: the loop is there when done
    N0body.prototype._loopCapture = function(slot, bars) {
        if (typeof MK1 === 'undefined' || !MK1.looper || !MK1.looper.capture || !this._clock()) return false;
        if (this._loopBusy || this._bpmInterval) return false;
        var self = this;
        var bpm = this.currentBPM;
        var state = this.currentState;
        // where the keys were falling when it was caught: a chop that starts there starts on a note
        var hits = this._phraseOn && this._phraseSteps ? this._phraseSteps.slice() : [];
        this._loopBusy = true;
        delete this._loops[slot];
        MK1.looper.capture(slot, bars).then(function(ok) {
            self._loopBusy = false;
            // the tempo moved while it was being caught, or the set ended: it no longer fits
            if (ok && self.isPlaying && !self.isEnding && self.currentBPM === bpm && !self._bpmInterval) {
                self._loops[slot] = { bpm: bpm, bars: bars, state: state, playing: false, stopAt: 0, hits: hits };
                console.log('n0body: caught a ' + bars + '-bar loop (' + slot + ', ' + state + ')');
            } else if (ok) {
                MK1.looper.clear(slot);
            }
        }, function() { self._loopBusy = false; });
        return true;
    };

    // Brings a loop back on the next bar line, for a number of bars (0 = until it is stopped)
    N0body.prototype._loopPlay = function(slot, bars) {
        var loop = this._loops && this._loops[slot];
        if (!loop || loop.bpm !== this.currentBPM || this._bpmInterval || !this._clock()) return false;
        var at = this._nextTime([0]);
        if (at === null) return false;
        MK1.looper.play(slot, at);
        loop.playing = true;
        var barMs = 240000 / (this.currentBPM || 120);
        loop.stopAt = bars > 0 ? Date.now() + (at - this._clock().now) * 1000 + (bars - 0.5) * barMs : 0;
        console.log('n0body: loop ' + slot + ' back in' + (bars > 0 ? ' for ' + bars + ' bars' : ''));
        return true;
    };

    // Takes a loop out on the next bar line
    N0body.prototype._loopStop = function(slot) {
        var loop = this._loops && this._loops[slot];
        if (!loop || !loop.playing) return false;
        loop.playing = false;
        loop.stopAt = 0;
        var at = this._beatTime([0]);
        if (at !== null) MK1.looper.stop(slot, at); else MK1.looper.stop(slot);
        return true;
    };

    // Chops a caught loop: one piece of it, played again and again on a rhythm, in time with the pattern.
    // n0body has no samples but its own playing; this is how it samples itself.
    // opts: from (step into the loop, 0-based), length (steps), steps (where in the bar, 0-15), bars, rate, level
    N0body.prototype._loopChop = function(slot, opts) {
        var loop = this._loops && this._loops[slot];
        if (!loop || typeof MK1 === 'undefined' || !MK1.looper || !MK1.looper.playSlice) return false;
        if (loop.bpm !== this.currentBPM || this._bpmInterval || !this._clock()) return false;
        opts = opts || {};
        var stepSec = 60 / loop.bpm / 4;
        var total = loop.bars * 16;
        var from = typeof opts.from === 'number' ? clamp(Math.round(opts.from), 0, total - 1)
            : (loop.hits && loop.hits.length ? randomFrom(loop.hits) : randomFrom([0, 4, 8, 12])) + 16 * randomIntBetween(0, loop.bars - 1);
        var length = clamp(typeof opts.length === 'number' ? opts.length : randomFrom([1, 2, 2, 3]), 0.5, 8);
        var steps = Array.isArray(opts.steps) && opts.steps.length ? opts.steps : null;
        if (!steps) {
            var figure = randomFrom([euclid(3, 8, 0), euclid(5, 16, 0), euclid(3, 16, 2), euclid(2, 8, 2)]);
            steps = [];
            for (var i = 0; i < 16; i++) if (figure[i]) steps.push(i);
        }
        var bars = clamp(Math.round(opts.bars) || 4, 1, 16);
        this._chop = {
            slot: slot, offset: from * stepSec, len: length * stepSec, steps: steps,
            rate: typeof opts.rate === 'number' ? clamp(opts.rate, 0.25, 4) : 1,
            level: typeof opts.level === 'number' ? clamp(opts.level, 0, 1) : 0.8,
            endAt: Date.now() + bars * 240000 / (this.currentBPM || 120), last: {},
        };
        console.log('n0body: chopping loop ' + slot + ' — step ' + (from + 1) + ', ' + length + ' long, on ' +
            steps.map(function(st) { return st + 1; }).join(' ') + ', ' + bars + ' bars');
        return true;
    };

    // Looks a little ahead and asks for each chop at the exact moment the pattern reaches its step
    N0body.prototype._chopTick = function() {
        var chop = this._chop;
        if (!chop) return;
        var loop = this._loops && this._loops[chop.slot];
        var clock = this._clock();
        if (!loop || !clock || loop.bpm !== this.currentBPM || this._bpmInterval || Date.now() >= chop.endAt) { this._chop = null; return; }
        for (var i = 0; i < chop.steps.length; i++) {
            var time = MK1.sequencer.timeOf(chop.steps[i] + 1);
            if (time === null || time - clock.now > 0.6) continue;
            if (chop.last[i] && time - chop.last[i] < clock.step * 8) continue;
            chop.last[i] = time;
            MK1.looper.playSlice(chop.slot, chop.offset, chop.len, time, chop.rate, chop.level);
        }
    };

    N0body.prototype._loopTick = function() {
        this._chopTick();
        if (!this._loops) return;
        for (var slot in this._loops) {
            var loop = this._loops[slot];
            if (loop.playing && loop.stopAt && Date.now() >= loop.stopAt) {
                this._loopStop(slot);
                console.log('n0body: loop ' + slot + ' out');
            }
        }
    };

    // Lets every loop go: at once when the tempo moves (they no longer fit), on the bar line when the set ends
    N0body.prototype._dropLoops = function(now) {
        this._chop = null;
        if (!this._loops || typeof MK1 === 'undefined' || !MK1.looper) return;
        for (var slot in this._loops) {
            if (now) MK1.looper.stop(slot); else this._loopStop(slot);
            if (now) MK1.looper.clear(slot);
        }
        if (now) this._loops = {};
        if (this._loopTimer) { clearTimeout(this._loopTimer); this._loopTimer = null; }
    };

    // While a pattern written by the mind is running, habit keeps its hands off the sequencer
    N0body.prototype._mindHolds = function() {
        return !!(this.llm && this.llm.enabled && this._llmHoldUntil && Date.now() < this._llmHoldUntil);
    };

    N0body.prototype._clearKeysRow = function() {
        if (!this._keysRowActive) return;
        this._keysRowActive = false;
        if (typeof MK1 === 'undefined' || !MK1.sequencer.setNote) return;
        for (var step = 1; step <= 16; step++) MK1.sequencer.setNote(step, null);
    };

    // ========== LOOPS ==========
    N0body.prototype._startLoops = function() {
        var self = this;
        this.mainLoop = setInterval(function() { self._tick(); }, 200);
        this._scheduleSynth();
        this._scheduleFxChange();
        this.transitionCheckTimer = setInterval(function() { self._checkStateTransition(); }, this.config.session.transitionCheckInterval * 1000);

        // Audio health monitoring - check every 60 seconds
        this.healthCheckTimer = setInterval(function() { self._checkAudioHealth(); }, 60000);
    };

    // ========== AUDIO HEALTH MONITORING ==========
    N0body.prototype._checkAudioHealth = function() {
        if (!this.isPlaying) return;
        if (typeof MK1 === 'undefined' || !MK1.utils || !MK1.utils.getHealth) return;

        var health = MK1.utils.getHealth();
        var elapsed = Math.round((Date.now() - this.sessionStart) / 1000 / 60);

        console.log('n0body: health check @' + elapsed + 'min - voices: ' + health.activeDrumVoices + 'd/' + health.activeSynthVoices + 's, ctx: ' + health.contextState + ', healthy: ' + health.healthy);

        if (!health.healthy) {
            console.warn('n0body: audio unhealthy! attempting recovery...');
            this._attemptAudioRecovery();
        }
    };

    N0body.prototype._attemptAudioRecovery = function() {
        if (typeof MK1 === 'undefined' || !MK1.utils) return;

        // First try to resume the context
        if (MK1.utils.resume) {
            MK1.utils.resume();
            console.log('n0body: called MK1.utils.resume()');
        }

        // Check again after a short delay
        var self = this;
        setTimeout(function() {
            if (!MK1.utils.getHealth) return;
            var health = MK1.utils.getHealth();

            if (!health.healthy && MK1.utils.forceCleanup) {
                console.warn('n0body: still unhealthy, forcing cleanup...');
                MK1.utils.forceCleanup();
            }
        }, 1000);
    };

    N0body.prototype._tick = function() {
        if (!this.isPlaying) return;

        // every five seconds: where the harmony stands, kept per state for the end of the set
        if (++this._tensionTick % 25 === 0) {
            var harmonyNow = this._tension();
            if (harmonyNow) {
                var kept = this._tensionByState[this.currentState] || (this._tensionByState[this.currentState] = { sum: 0, n: 0 });
                kept.sum += harmonyNow.value;
                kept.n++;
            }
        }
        this._loopTick();

        // Apply pending director directives
        if (this.director) {
            this.director.applyNextDirective();
        }

        // Check LLM for artistic direction
        if (this.llm) {
            this.llm.maybeConsult();
        }

        // What it learns note by note is saved once a minute, not only when the set ends
        this._checkpointCounter = (this._checkpointCounter || 0) + 1;
        if (this._checkpointCounter >= 300) {
            this._checkpointCounter = 0;
            saveKnowledge(this.knowledge);
        }

        if (this._keysRowActive && !this._mindHolds()) this._clearKeysRow();

        // Track groove quality every ~5 seconds (every 25 ticks at 200ms)
        if (!this._grooveTrackCounter) this._grooveTrackCounter = 0;
        this._grooveTrackCounter++;
        if (this._grooveTrackCounter >= 25) {
            this._grooveTrackCounter = 0;
            this._trackGrooveReward();
        }

        // Check for silence directive
        if (this._silenceUntil && Date.now() < this._silenceUntil) {
            return;
        }

        // REST - let the base breathe
        // _energyModifier (0-1): low energy = more rest, high energy = less rest
        // supervisor density reduction adds +0.15 rest
        var restChance = this.restProbability[this.currentState] || 0.6;
        if (this._energyModifier !== undefined) {
            // energy 0 → +0.2 rest, energy 0.5 → no change, energy 1.0 → -0.2 rest
            restChance += (0.5 - this._energyModifier) * 0.4;
        }
        if (this._supervisorDensityReduced) {
            restChance = Math.min(0.95, restChance + 0.15);
        }
        restChance = Math.max(0.1, Math.min(0.95, restChance));
        if (rng() < restChance) {
            this._trackEnergy('rest');
            return;
        }

        // Supervisor voice limit — skip sound-producing actions when at capacity
        if (this._supervisorMaxVoices !== undefined) {
            var voiceCount = this._estimateActiveVoices();
            if (voiceCount >= this._supervisorMaxVoices) {
                this._maybeModifySequencer();
                return;
            }
        }

        // OPTIMIZATION: Only 1 action per tick to prevent audio overload
        // Weighted random selection: drums most likely, then sequencer, then occasional BPM/waveform
        var roll = rng();
        if (roll < 0.70) {
            this._maybePlayDrum();
        } else if (roll < 0.85) {
            this._maybeModifySequencer();
        } else if (roll < 0.95) {
            this._maybeChangeBPM();
        } else {
            this._maybeChangeWaveform();
        }
    };

    N0body.prototype._estimateActiveVoices = function() {
        if (typeof MK1 !== 'undefined' && MK1.utils && MK1.utils.getHealth) {
            var health = MK1.utils.getHealth();
            if (health) return (health.activeDrumVoices || 0) + (health.activeSynthVoices || 0);
        }
        return 0;
    };

    N0body.prototype._onStateChange = function(newState) {
        // Maybe change scale on certain transitions
        this._maybeChangeScale(newState);

        // Cymbal crash on important transitions
        if (this.previousState) {
            var crashTransitions = ['buildup_to_peak', 'breakdown_to_buildup', 'breakdown_to_peak'];
            var transition = this.previousState + '_to_' + newState;
            if (crashTransitions.indexOf(transition) !== -1 && rng() < 0.7) {
                this._hitInTime(7, 1, [0, 4, 8, 12]);  // Cymbal crash, on a beat
                console.log('n0body: crash on ' + transition);
            }
        }

        var stateConf = this.stateConfig[newState];
        // the outro keeps the sequencer running on an empty pattern: no drums left, but still a beat to land on
        if (newState === 'outro') {
            for (var ot = 1; ot <= 8; ot++) {
                for (var os = 1; os <= 16; os++) MK1.sequencer.setStep(ot, os, false);
            }
        }
        if (stateConf.sequencer.active || newState === 'outro') { if (!MK1.sequencer.isPlaying()) MK1.sequencer.start(); }
        else { if (MK1.sequencer.isPlaying()) MK1.sequencer.stop(); }

        // The looper, by habit: a breakdown is caught once its phrase has settled (drums almost gone, the keys in front),
        // and when the drums return it comes back under them for a few bars, then leaves on a bar line
        if (this._loopTimer) { clearTimeout(this._loopTimer); this._loopTimer = null; }
        var selfLoop = this;
        if (newState === 'breakdown' && rng() < 0.5) {
            this._loopTimer = setTimeout(function() {
                selfLoop._loopTimer = null;
                if (selfLoop.isPlaying && !selfLoop.isEnding && selfLoop.currentState === 'breakdown') selfLoop._loopCapture('A', 2);
            }, 4 * 240000 / (this.currentBPM || 120));
        } else if ((newState === 'buildup' || newState === 'peak') && this.previousState === 'breakdown' &&
                   this._loops && this._loops.A && !this._loops.A.playing) {
            // whole, or in pieces: one bit of it on a rhythm
            if (MK1.looper.playSlice && rng() < 0.5) this._loopChop('A', { bars: randomFrom([4, 4, 8]) });
            else this._loopPlay('A', randomFrom([4, 4, 8]));
        }

        // a new part often comes with another sound
        if ((newState === 'buildup' || newState === 'peak' || newState === 'breakdown') && rng() < 0.5) this._changeWaveformNow();

        // Filter sweep as transition (Chemical Brothers / Jamie xx technique)
        // Instead of jumping FX values, sweep the filter over 8 bars
        this._filterSweepTransition(newState);

        // Reset phrase on state change — new state, new musical idea. A motif from the mind keeps its bars
        if (!this._motifOn) {
            this._currentPhrase = null;
            this._phraseRepeats = 0;
            this._phraseOn = false;
        }

        // The mind wrote the pattern that is playing: the state changes, its pattern stays until its next plan
        var held = this._mindHolds() && newState !== 'outro';

        // In breakdown: strip drums to a minimal anchor — synth is the protagonist
        // but rhythm never fully disappears (the kick gives pulse)
        if (newState === 'breakdown' && !held) {
            // Clear everything first
            for (var t = 1; t <= 8; t++) {
                for (var s = 1; s <= 16; s++) {
                    MK1.sequencer.setStep(t, s, false);
                }
            }
            // Keep a minimal kick as anchor — drums are the skeleton, always present
            var kickPattern = DRUM_PATTERNS['kick_pulse'] || DRUM_PATTERNS['kick_absent'];
            if (kickPattern) {
                for (var ks = 0; ks < 16; ks++) {
                    MK1.sequencer.setStep(1, ks + 1, kickPattern[ks] === 1);
                }
            }
            console.log('n0body: breakdown — minimal kick anchor, synth takes over');
        }

        // Apply groove for the new state
        if (newState !== 'breakdown' && !held) {
            var stateConfNew = this.stateConfig[newState];
            if (stateConfNew.sequencer.active) {
                // Gradual layer introduction from sparse states
                if ((newState === 'buildup' || newState === 'peak') &&
                    (this.previousState === 'intro' || this.previousState === 'breakdown')) {
                    this._gradualLayerIntro();
                } else {
                    // Immediate groove change for other transitions
                    this._applyGroovePreset();
                    this._lastSeqTime = Date.now();
                }
            }
        }

        this.previousState = this.currentState;
    };

    // A chance "per minute" has to be measured against the time that really passed since it was last asked.
    // It used to be divided by 600 as if every 100 ms tick asked; the tick is 200 ms and only about one in
    // fifty gets here, so a 15% per minute change came once in many hours: the wave never changed
    N0body.prototype._dueByChance = function(key, perMinute) {
        if (!this._chanceClock) this._chanceClock = {};
        var now = Date.now();
        var last = this._chanceClock[key] || now;
        this._chanceClock[key] = now;
        // a state where it doesn't apply leaves a gap: don't let it all fall on the first ask
        var seconds = Math.min(30, (now - last) / 1000);
        return rng() < 1 - Math.exp(-perMinute * seconds / 60);
    };

    // ========== MID-SESSION BPM CHANGES ==========
    N0body.prototype._maybeChangeBPM = function() {
        var state = this.currentState;
        var chance = this.config.bpmChangeChance[state];

        if (!chance || chance === 0) return;

        // Minimum 30 seconds between BPM changes
        if (Date.now() - this.lastBPMChangeTime < 30000) return;

        if (!this._dueByChance('bpm', chance)) return;

        var currentBPM = this.currentBPM;

        // Direction based on state energy and learning
        var directionWeights = { up: 0.4, down: 0.4, stay: 0.2 };

        // Adjust based on learned preferences
        if (this.knowledge.bpmChanges) {
            var upKey = 'bpm_up_' + state;
            var downKey = 'bpm_down_' + state;
            var upLearned = this.knowledge.bpmChanges[upKey];
            var downLearned = this.knowledge.bpmChanges[downKey];

            if (upLearned && upLearned.count > 3) {
                directionWeights.up *= Math.pow(upLearned.avgReward, 0.5);
            }
            if (downLearned && downLearned.count > 3) {
                directionWeights.down *= Math.pow(downLearned.avgReward, 0.5);
            }
        }

        var direction = weightedChoice(directionWeights);
        if (direction === 'stay') return;

        // Gradual change: 1-4 BPM
        var change = randomBetween(1, 4);
        var newBPM = direction === 'up'
            ? Math.min(this.config.tempo.bpm.max, currentBPM + change)
            : Math.max(this.config.tempo.bpm.min, currentBPM - change);

        if (newBPM !== currentBPM) {
            this._transitionBPM(currentBPM, newBPM, 4000);
            console.log('n0body: BPM ' + currentBPM + ' -> ' + newBPM);
            this.bpmChangesThisSession++;
            this.lastBPMChangeTime = Date.now();

            // Store for learning at session end
            if (!this.pendingBPMChange) this.pendingBPMChange = [];
            this.pendingBPMChange.push({
                oldBPM: currentBPM,
                newBPM: newBPM,
                state: state,
                direction: direction,
                timestamp: Date.now()
            });
        }
    };

    N0body.prototype._transitionBPM = function(from, to, duration) {
        var self = this;
        // a loop only fits the tempo it was caught at
        if (from !== to) this._dropLoops(true);
        var steps = 20;
        var stepDuration = duration / steps;
        var stepSize = (to - from) / steps;

        var current = from;
        var step = 0;

        // Clear any in-progress BPM transition before starting a new one
        if (this._bpmInterval) {
            clearInterval(this._bpmInterval);
            this._bpmInterval = null;
        }

        this._bpmInterval = setInterval(function() {
            step++;
            current += stepSize;
            MK1.tempo.setBPM(Math.round(current));

            if (step >= steps) {
                clearInterval(self._bpmInterval);
                self._bpmInterval = null;
                self.currentBPM = to;
            }
        }, stepDuration);
    };

    // ========== MID-SESSION WAVEFORM CHANGES ==========
    N0body.prototype._maybeChangeWaveform = function() {
        var state = this.currentState;
        var chance = this.config.waveformChangeChance[state];

        if (!chance || chance === 0) return;

        // Minimum 20 seconds between waveform changes
        if (Date.now() - (this.lastWaveformChangeTime || 0) < 20000) return;

        if (!this._dueByChance('waveform', chance)) return;
        this._changeWaveformNow();
    };

    N0body.prototype._changeWaveformNow = function() {
        if (Date.now() - (this.lastWaveformChangeTime || 0) < 20000) return;
        var currentWaveform = this.currentWaveform;
        var options = this.config.waveforms.filter(function(w) { return w !== currentWaveform; });

        if (options.length === 0) return;

        var newWaveform = randomFrom(options);
        this.currentWaveform = newWaveform;
        MK1.synth.setWaveform(newWaveform);
        this.lastWaveformChangeTime = Date.now();
        this.stats.waveformChanges++;

        console.log('n0body: waveform ' + currentWaveform + ' -> ' + newWaveform);

        // Track for learning
        this._learn({ type: 'waveform', waveform: newWaveform });
    };

    // ========== MID-SESSION SCALE CHANGES ==========
    N0body.prototype._maybeChangeScale = function(newState) {
        if (!this.previousState) return;

        // Only on certain transitions
        var validTransitions = ['intro_to_buildup', 'breakdown_to_buildup', 'breakdown_to_intro'];
        var transition = this.previousState + '_to_' + newState;

        if (validTransitions.indexOf(transition) === -1) return;

        // Check probability
        if (rng() > this.config.scaleChangeChance) return;

        // Get related scales
        var related = RELATED_SCALES[this.currentScaleName];
        if (!related || related.length === 0) return;

        // Weight by learned preferences
        var weightedRelated = {};
        var self = this;
        related.forEach(function(scale) {
            var scalePref = self.knowledge.scales && self.knowledge.scales[scale];
            weightedRelated[scale] = scalePref ? scalePref.weight : 1.0;
        });

        var newScale = weightedChoice(weightedRelated);

        if (newScale && newScale !== this.currentScaleName) {
            var oldScale = this.currentScaleName;
            console.log('n0body: scale ' + oldScale + ' -> ' + newScale);

            this.currentScaleName = newScale;
            this.currentScale = SCALES[newScale];
            this.lastNote = null;  // Reset for new scale
            this.scaleChangesThisSession++;

            // Store for learning at session end
            if (!this.pendingScaleChange) this.pendingScaleChange = [];
            this.pendingScaleChange.push({
                oldScale: oldScale,
                newScale: newScale,
                transition: transition,
                timestamp: Date.now()
            });
        }
    };

    N0body.prototype._maybePlayDrum = function() {
        // Throttle: minimum 100ms between drum hits
        var now = Date.now();
        if (this._lastDrumTime && now - this._lastDrumTime < 100) return;

        var stateConf = this.stateConfig[this.currentState];
        // Apply director density modifier and supervisor polyphony scale
        var probability = stateConf.drums.probability * (this._drumDensityModifier || 1.0) * (this._supervisorPolyphonyScale || 1.0);
        // no beat yet (the first moment of a set): nothing is hit before the pattern runs
        if (MK1.sequencer.timeOf && !this._clock()) return;
        if (rng() < probability) {
            var pad = this._chooseDrumPad();
            this._hitInTime(pad, randomBetween(0.55, 1));
            this._lastDrumTime = now;
            this.stats.drumsPlayed++;
            this._learn({ type: 'drum', pad: pad });
            this._trackEnergy('drum');
            this._trackAction({ type: 'drum', pad: pad });
        }
    };

    // ========== SYNTH: PHRASE-BASED, STATE-AWARE ==========
    // Like a real musician: generate a short phrase, repeat it, then move on.
    // Synth is silent in intro/outro. Enters in buildup. Stars in breakdown.

    N0body.prototype._scheduleSynth = function() {
        if (!this.isPlaying) return;
        var self = this;
        var beatMs = 60000 / (this.currentBPM || 120);
        var barMs = beatMs * 4;

        // A motif the mind asked for runs its bars whatever the part of the set, and through a change of part
        if (this._motifOn) {
            var motifClock = this._clock();
            if (motifClock && this._currentPhrase && this._phraseRepeats < this._phraseMaxRepeats) {
                this._phraseBeat(motifClock);
                this.synthTimer = setTimeout(function() { self._scheduleSynth(); }, beatMs);
                return;
            }
            this._motifOn = false;
            this._phraseOn = false;
            this._currentPhrase = null;
        }

        // Synth presence by state — not all states have synth
        // Like a real track: ~50% of the time has melody, ~50% is drums only
        switch (this.currentState) {
            case 'intro':
                // the first note of a set waits for the pattern to be running: nothing is played before there is a beat
                if (!this._clock() && MK1.sequencer.timeOf && (this._clockWaits = (this._clockWaits || 0) + 1) <= 40) {
                    this.synthTimer = setTimeout(function() { self._scheduleSynth(); }, 100);
                    return;
                }
                this._clockWaits = 0;
                // Intro: long textural notes — always play, spacing provides the sparseness
                // a set opens near home: half of the intro's notes are the root or the fifth
                var introNote = shiftOctave(rng() < 0.5 ? this._homeNote() : this._chooseSynthNote(), randomFrom([-1, 0, 0]));
                var introDuration = randomBetween(2, 5);
                // played on the keys, on a beat of the pattern that is running
                this._showKeys(introNote);
                playSynth(introNote, introDuration, randomBetween(0.6, 0.9), this._beatTime([0, 4, 8, 12]));
                this.stats.synthNotesPlayed++;
                this._learn({ type: 'synth', note: introNote });
                this._trackEnergy('synth');
                this._trackAction({ type: 'synth', note: introNote, duration: introDuration });
                // Space between notes provides the sparseness, not probability
                this.synthTimer = setTimeout(function() { self._scheduleSynth(); }, barMs * randomFrom([2, 3, 4, 4]));
                return;
            case 'outro':
                // Outro: one long sustained note every 4-8 bars, fading
                // the first thing the outro does is come home; after that, a note now and then
                if (!this._outroPlayed || rng() < 0.15) {
                    this._outroPlayed = true;
                    // the drums are gone but the sequencer still counts: the last notes fall on its beats too
                    // the last notes come home: root or fifth
                    var outroNote = shiftOctave(this._homeNote(), randomFrom([-1, -1, 0]));
                    this._showKeys(outroNote);
                    playSynth(outroNote, randomBetween(2, 5), randomBetween(0.45, 0.75), this._beatTime([0, 8]));
                    this.stats.synthNotesPlayed++;
                    this._trackAction({ type: 'synth', note: outroNote, duration: 3 });
                }
                this.synthTimer = setTimeout(function() { self._scheduleSynth(); }, barMs * randomFrom([4, 4, 8, 8]));
                return;
        }

        // a melody the mind wrote on the keys row loops by itself; when its hold ends the row is given back
        if (this._keysRowActive) {
            if (this._mindHolds()) {
                this.synthTimer = setTimeout(function() { self._scheduleSynth(); }, barMs);
                return;
            }
            this._clearKeysRow();
        }

        // For buildup/peak/breakdown: phrases, not single notes.
        // n0body plays them on the keys, over the pattern, the way a player does: each note is asked for a little
        // ahead, at the exact moment the pattern reaches its step. This timer only wakes on every beat to look ahead
        var clock = this._clock();
        if (clock) {
            this._phraseBeat(clock);
            this.synthTimer = setTimeout(function() { self._scheduleSynth(); }, beatMs);
            return;
        }

        // No clock to lean on (an older mk-1, or the sequencer stopped): the old way, on a timer of its own
        if (!this._currentPhrase || this._phraseRepeats >= this._phraseMaxRepeats) {
            this._generatePhrase();
        }

        // Play the next note in the current phrase
        this._playPhraseNote();
    };

    // mk-1's clock while its sequencer runs: the time on the audio clock and the length of a step. null without one
    N0body.prototype._clock = function() {
        if (typeof MK1 === 'undefined' || !MK1.sequencer.timeOf || !MK1.sequencer.isPlaying() || !MK1.utils.getHealth) return null;
        var now = MK1.utils.getHealth().currentTime;
        if (typeof now !== 'number' || !(now > 0)) return null;
        var step = MK1.sequencer.stepLength ? MK1.sequencer.stepLength() : 60 / (this.currentBPM || 120) / 4;
        return { now: now, step: step };
    };

    // The soonest moment the pattern reaches one of these steps (0–15). null when there is no clock
    N0body.prototype._nextTime = function(steps) {
        var best = null;
        for (var i = 0; i < steps.length; i++) {
            var t = MK1.sequencer.timeOf(steps[i] + 1);
            if (t !== null && (best === null || t < best)) best = t;
        }
        return best;
    };

    // _nextTime when the pattern runs, null when it doesn't (the note is then played right away)
    N0body.prototype._beatTime = function(steps) {
        return this._clock() ? this._nextTime(steps) : null;
    };

    // A hit played by hand over the pattern: on its next sixteenth (or one of steps) when there is a clock,
    // right now when there isn't
    N0body.prototype._hitInTime = function(pad, velocity, steps) {
        var time = this._beatTime(steps || ALL_STEPS);
        if (time !== null) MK1.drums.hit(pad, velocity === undefined ? 1 : velocity, time);
        else MK1.drums.hit(pad, velocity);
    };

    // Where the notes of a phrase fall, chosen against the kick that is playing
    N0body.prototype._chooseKeySteps = function(count) {
        var kick = [];
        if (MK1.sequencer.getStep) {
            for (var s = 0; s < 16; s++) if (MK1.sequencer.getStep(1, s + 1)) kick.push(s);
        }
        if (kick.length === 0) kick = [0, 4, 8, 12];
        var free = function(list) { return list.filter(function(x) { return kick.indexOf(x) === -1; }); };
        var pool;
        var feel = rng();
        if (this.currentState === 'breakdown') {
            // the synth leads: wide, on beats and eighths
            pool = [0, 2, 4, 6, 8, 10, 12, 14];
        } else if (feel < 0.5) {
            // between the kicks
            pool = free([2, 6, 10, 14, 3, 7, 11, 15]);
        } else if (feel < 0.8) {
            // on the kicks
            pool = kick.slice();
        } else {
            // answering: a step or three after each kick
            pool = [];
            kick.forEach(function(k) { pool.push((k + 1) % 16); pool.push((k + 3) % 16); });
            pool = free(pool);
        }
        pool = pool.filter(function(x, i) { return pool.indexOf(x) === i; });
        [2, 6, 10, 14, 0, 4, 8, 12].forEach(function(x) { if (pool.length < count && pool.indexOf(x) === -1) pool.push(x); });
        var steps = [];
        while (steps.length < count && pool.length > 0) {
            steps.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
        }
        return steps.sort(function(a, b) { return a - b; });
    };

    // One beat of a phrase. Notes whose step comes up within the next beat and a half are played, each once per bar
    N0body.prototype._phraseBeat = function(clock) {
        if (!this._currentPhrase || this._phraseRepeats >= this._phraseMaxRepeats) {
            this._generatePhrase();
            this._startPhrase();
        }
        var phrase = this._currentPhrase;
        this._phraseBeats = (this._phraseBeats || 0) + 1;

        if (this._phraseOn) {
            var horizon = clock.step * 6;
            for (var i = 0; i < this._phraseShown && i < phrase.length; i++) {
                var time = MK1.sequencer.timeOf(this._phraseSteps[i] + 1);
                if (time === null || time - clock.now > horizon) continue;
                // already played in this bar
                if (this._phraseLast[i] && time - this._phraseLast[i] < clock.step * 8) continue;
                this._phraseLast[i] = time;
                // a motif the mind asked to breathe: it sounds some bars and keeps quiet others
                if (this._phraseRest) {
                    var bar = Math.floor((time - this._phraseRest.from) / (16 * clock.step) + 0.02);
                    if (bar >= 0 && bar % (this._phraseRest.play + this._phraseRest.rest) >= this._phraseRest.play) continue;
                }

                var next = i + 1 < this._phraseSteps.length ? this._phraseSteps[i + 1] : this._phraseSteps[0] + 16;
                // as long as it was written, but never over the next note of the phrase
                var hold = Math.min(phrase[i].duration, Math.max(1, next - this._phraseSteps[i]) * clock.step);
                // a hand, not a grid: a few milliseconds either way, never the same weight twice
                playSynth(shiftOctave(phrase[i].note, this._phraseOctave), hold, randomBetween(0.7, 1), time + randomBetween(-0.012, 0.012));
                this.stats.synthNotesPlayed++;
                this._learn({ type: 'synth', note: phrase[i].note });
                this._trackEnergy('synth');
                this._trackAction({ type: 'synth', note: phrase[i].note, duration: hold });
            }
        }

        if (this._phraseBeats % 4 !== 0) return;

        // a bar has gone by
        var bars = this._phraseBeats / 4;
        // in a buildup the phrase arrives in pieces: a new note joins every two bars
        if (this._phraseOn && this.currentState === 'buildup' && this._phraseShown < phrase.length && bars % 2 === 0) {
            this._phraseShown++;
        }
        // a bar of the phrase is one repetition: score it like before
        this._phraseRepeats++;
        if (this._phraseContext && (this._phraseOn || this._phraseFromMind)) {
            var recentActions = this.shortTermMemory.getRecent(10);
            var reward = evaluateReward(recentActions, this.currentState, this.knowledge.rewardModel);
            var heard = this._earScore(this.currentState);
            if (heard !== null) reward = 0.5 * reward + 0.5 * heard;
            // and how its notes sit against the root, for this part of the set
            var fits = this._tensionScore(this.currentState);
            if (fits !== null) reward = 0.8 * reward + 0.2 * fits;
            if (!this._phraseRewardsSession) this._phraseRewardsSession = [];
            this._phraseRewardsSession.push({ notes: phrase, context: this._phraseContext, reward: reward });
        }
    };

    // A new phrase: where its notes fall against the kick, in which octave, and whether it is played at all
    N0body.prototype._startPhrase = function() {
        var phrase = this._currentPhrase;
        this._phraseBeats = 0;
        this._phraseLast = [];
        this._phraseFromMind = false;
        this._motifOn = false;
        this._phraseRest = null;
        var presence = (this._synthPresenceModifier === undefined ? 1.0 : this._synthPresenceModifier) * (this._supervisorPolyphonyScale || 1.0);
        // the mind asked for less synth: this phrase sits out
        this._phraseOn = !(presence < 1 && rng() > presence);
        this._phraseSteps = this._chooseKeySteps(phrase.length);
        this._phraseShown = this.currentState === 'buildup' ? Math.max(1, Math.ceil(phrase.length * 0.5)) : phrase.length;

        // the whole keyboard, not one corner of it: low when it is sparse, up when it is open
        var registers = { buildup: [0, 0, 0, 1], peak: [-1, 0, 0, 1, 1], breakdown: [0, 1, 1] }[this.currentState] || [0];
        this._phraseOctave = randomFrom(registers);
        this._showKeys(shiftOctave(phrase[0].note, this._phraseOctave));
    };

    // the keys on screen move to where n0body is playing, so the ones it presses are seen
    N0body.prototype._showKeys = function(note) {
        if (typeof MK1 !== 'undefined' && MK1.synth.setOctave) MK1.synth.setOctave(octaveOf(mk1Note(note)));
    };

    // Generate a new 2-4 note phrase that repeats for 4-16 bars
    // Generate or recall a phrase — same learning flow as grooves:
    // newborn copies (random), learning develops favorites, experienced mutates
    N0body.prototype._generatePhrase = function() {
        var state = this.currentState;
        var mood = this.currentMood || 'neutral';
        var scale = this.currentScaleName || 'cMinor';
        var contextKey = state + '_' + mood + '_' + scale;
        var stateConf = this.stateConfig[state];
        var notes = null;

        // Check phrase memory — exploitation
        var memory = this.knowledge.phraseMemory[contextKey];
        var rejected = this.knowledge.phraseRejected || [];

        var phraseKeyOf = function(list) { return list.map(function(n) { return n.note; }).join('-'); };
        if (memory && memory.length > 0) {
            var known = memory.filter(function(p) { return rejected.indexOf(phraseKeyOf(p.notes)) === -1; });
            var pick = this._pickUCB(known.map(function(p) {
                return { mean: p.reward, count: p.count, key: contextKey + '|' + phraseKeyOf(p.notes) };
            }), 'phrase');

            if (pick !== -1) {
                var learned = known[pick];

                // With experience, mutate favorite phrases
                if (this.knowledge.sessionsPlayed > 15 && rng() < 0.3) {
                    notes = this._mutatePhrase(learned.notes, stateConf);
                    console.log('n0body: mutated phrase (' + contextKey + ')');
                } else {
                    notes = JSON.parse(JSON.stringify(learned.notes));
                    console.log('n0body: recalled phrase (' + contextKey + ', reward: ' + learned.reward.toFixed(2) + ', played ' + learned.count + 'x)');
                }
            }
        }

        // Exploration — generate a new phrase
        if (!notes) {
            // three sketches, and the one whose pull against the root suits this part of the set is kept:
            // closer to home at the edges, further out in the middle
            var root = this.currentScale ? midiOf(this.currentScale[0]) : null;
            var want = TENSION_TARGET[state];
            var closest = Infinity;
            var from = this.lastNote;
            var endsOn = from;
            for (var sketch = 0; sketch < 3; sketch++) {
                this.lastNote = from;
                var noteCount = randomIntBetween(2, 4);
                var draft = [];
                for (var j = 0; j < noteCount; j++) {
                    draft.push({
                        note: this._chooseSynthNote(),
                        duration: randomBetween(stateConf.synth.noteDuration.min, stateConf.synth.noteDuration.max),
                    });
                }
                var pull = root === null || want === undefined ? null : tensionOf(draft.map(function(n) { return { m: midiOf(n.note), d: n.duration }; }), root);
                var off = pull ? Math.abs(pull.value - want) : 0;
                if (off < closest) { closest = off; notes = draft; endsOn = this.lastNote; }
                if (!pull) break;
            }
            this.lastNote = endsOn;

            // Developing+: mutate the new phrase occasionally
            if (this.knowledge.sessionsPlayed > 30 && rng() < 0.3) {
                notes = this._mutatePhrase(notes, stateConf);
            }
        }

        this._currentPhrase = notes;
        this._phraseIndex = 0;
        this._phraseRepeats = 0;
        this._phraseContext = contextKey;
        this._markPlayed('phrase', contextKey + '|' + notes.map(function(n) { return n.note; }).join('-'));

        switch (state) {
            case 'buildup':   this._phraseMaxRepeats = randomIntBetween(2, 4); break;
            case 'peak':      this._phraseMaxRepeats = randomIntBetween(4, 8); break;
            case 'breakdown': this._phraseMaxRepeats = randomIntBetween(2, 4); break;
            default:          this._phraseMaxRepeats = randomIntBetween(2, 4);
        }

        // Track for learning
        if (!this._phraseRewardsSession) this._phraseRewardsSession = [];
        this._trackPattern('phrase', { notes: notes.map(function(n) { return n.note; }), state: state });
    };

    // Mutate a phrase — change 1 note's pitch or duration
    N0body.prototype._mutatePhrase = function(original, stateConf) {
        var notes = JSON.parse(JSON.stringify(original));
        var idx = randomIntBetween(0, notes.length - 1);

        if (rng() < 0.7) {
            // Change pitch — stepwise from current note
            notes[idx].note = this._chooseSynthNote();
        } else {
            // Change duration
            notes[idx].duration = randomBetween(stateConf.synth.noteDuration.min, stateConf.synth.noteDuration.max);
        }
        return notes;
    };

    // Play the next note in the current phrase, then schedule the next
    N0body.prototype._playPhraseNote = function() {
        if (!this.isPlaying || !this._currentPhrase) return;
        var self = this;
        var beatMs = 60000 / (this.currentBPM || 120);

        var phrase = this._currentPhrase;
        var noteData = phrase[this._phraseIndex];

        // Apply probability gate — in buildup, sometimes skip notes (phrase fading in)
        var playChance = 1.0;
        if (this.currentState === 'buildup') {
            playChance = 0.6 * (this._synthPresenceModifier || 1.0) * (this._supervisorPolyphonyScale || 1.0);
        } else {
            playChance = (this._synthPresenceModifier || 1.0) * (this._supervisorPolyphonyScale || 1.0);
        }

        if (rng() < playChance) {
            playSynth(noteData.note, noteData.duration);
            this.stats.synthNotesPlayed++;
            this._learn({ type: 'synth', note: noteData.note });
            this._trackEnergy('synth');
            this._trackAction({ type: 'synth', note: noteData.note, duration: noteData.duration });
        }

        // Advance phrase position
        this._phraseIndex++;
        if (this._phraseIndex >= phrase.length) {
            this._phraseIndex = 0;
            this._phraseRepeats++;

            // Score this phrase repetition for learning
            if (this._phraseContext) {
                var recentActions = this.shortTermMemory.getRecent(10);
                var reward = evaluateReward(recentActions, this.currentState, this.knowledge.rewardModel);
                if (!this._phraseRewardsSession) this._phraseRewardsSession = [];
                this._phraseRewardsSession.push({
                    notes: this._currentPhrase,
                    context: this._phraseContext,
                    reward: reward,
                });
            }
        }

        // Schedule next note on beat grid
        // Subdivisions per state: peak tighter, breakdown wider
        var subdivisions;
        switch (this.currentState) {
            case 'buildup':   subdivisions = [1, 1, 2, 2];       break;
            case 'peak':      subdivisions = [0.5, 1, 1, 1];     break;
            case 'breakdown': subdivisions = [1, 2, 2, 4];       break;
            default:          subdivisions = [1, 1, 2, 2];
        }

        var gridSpacing = beatMs * randomFrom(subdivisions);

        // Synth-to-kick relationship — not always the same:
        // 50% offbeat (groove, Kaytranada) — synth lands between kicks
        // 30% on-beat (weight, Massive Attack) — synth lands with kicks
        // 20% erratic (Burial) — random offset, handmade feel
        if (this.currentState === 'buildup' || this.currentState === 'peak') {
            var feel = rng();
            if (feel < 0.5) {
                gridSpacing += beatMs * 0.5;         // offbeat — groove
            } else if (feel >= 0.8) {
                gridSpacing += beatMs * randomBetween(0.15, 0.85); // erratic — Burial
            }
            // else: on-beat — no offset, synth lands with kick
        }

        var humanized = gridSpacing + randomBetween(-this.config.humanize.timing, this.config.humanize.timing);

        this.synthTimer = setTimeout(function() { self._scheduleSynth(); }, Math.max(300, humanized));
    };

    N0body.prototype._maybeModifySequencer = function() {
        // Drums are the foundation — grooves change slowly (every 8-16 bars)
        // Synth phrases change on top, rhythm stays stable underneath
        var now = Date.now();
        var beatMs = 60000 / (this.currentBPM || 120);
        var barMs = beatMs * 4;
        var minInterval = barMs * randomFrom([8, 8, 12, 16]); // 8-16 bars
        if (this._lastSeqTime && now - this._lastSeqTime < minInterval) return;

        var stateConf = this.stateConfig[this.currentState];
        if (!stateConf.sequencer.active) return;
        if (this._mindHolds()) return;

        // 15% chance: intentional mute/unmute as expressive gesture
        if (rng() < 0.15) {
            this._intentionalMute();
            this._lastSeqTime = now;
            return;
        }

        // 85% chance: apply a groove preset as a complete pattern
        this._applyGroovePreset();
        this._lastSeqTime = now;
        this.stats.sequencerChanges++;
        this._learn({ type: 'sequencer' });
    };

    // Choose and apply a groove — learned favorites first, presets as fallback
    // Like a sesionista: start by copying, develop favorites, mutate over time
    N0body.prototype._applyGroovePreset = function() {
        var state = this.currentState;
        var mood = this.currentMood || 'neutral';
        var contextKey = state + '_' + mood;
        var groove = null;

        // Check if this groove is rejected
        var self = this;
        function isRejected(g) {
            var rejected = self.knowledge.grooveRejected || [];
            var gKey = self._grooveKey(g);
            return rejected.indexOf(gKey) !== -1;
        }

        // PHASE 1: what it remembers, chosen by how good it was and how sure it is (see _pickUCB)
        var memory = this.knowledge.grooveMemory[contextKey];
        if (memory && memory.length > 0) {
            var known = memory.filter(function(g) { return !isRejected(g.pattern); });
            var pick = this._pickUCB(known.map(function(g) {
                return { mean: g.reward, count: g.count, key: contextKey + '|' + self._grooveKey(g.pattern) };
            }), 'groove');

            if (pick !== -1) {
                var learned = known[pick];

                // With experience, mutate favorites instead of playing verbatim
                if (this.knowledge.sessionsPlayed > 15 && rng() < 0.3) {
                    groove = this._mutateGroove(learned.pattern);
                    console.log('n0body: playing mutated groove (' + contextKey + ')');
                } else {
                    groove = learned.pattern;
                    console.log('n0body: playing learned groove (' + contextKey + ', reward: ' + learned.reward.toFixed(2) + ', played ' + learned.count + 'x)');
                }
            }
        }

        // PHASE 2: Exploration — pick from presets or create variation
        if (!groove) {
            var presets = GROOVE_PRESETS[state];
            if (!presets || presets.length === 0) return;
            groove = JSON.parse(JSON.stringify(randomFrom(presets)));

            // Newborns (sessions < 10): play presets as-is (copying/imitation)
            // Learning (10-30): occasionally mutate a preset
            // Developing+ (30+): frequently mutate
            if (this.knowledge.sessionsPlayed > 30 && rng() < 0.4) {
                groove = this._mutateGroove(groove);
                console.log('n0body: exploring mutated preset (' + state + ')');
            } else if (this.knowledge.sessionsPlayed > 10 && rng() < 0.2) {
                groove = this._mutateGroove(groove);
                console.log('n0body: exploring variation (' + state + ')');
            }
        }

        // Apply the groove to the sequencer
        this._applyGrooveToSequencer(groove);
        this._markPlayed('groove', contextKey + '|' + this._grooveKey(groove));

        // Track what we played for learning later
        this._currentGroove = groove;
        this._currentGrooveContext = contextKey;
        this._currentGrooveStartTime = Date.now();
        this._trackPattern('groove', groove);
    };

    // Apply a groove object to the MK1 sequencer
    N0body.prototype._applyGrooveToSequencer = function(groove) {
        // a track the new groove doesn't use goes quiet; it used to stay on from the groove before
        for (var quiet = 1; quiet <= 8; quiet++) {
            if (groove.hasOwnProperty(quiet)) continue;
            for (var qs = 1; qs <= 16; qs++) MK1.sequencer.setStep(quiet, qs, false);
        }
        for (var track in groove) {
            if (!groove.hasOwnProperty(track)) continue;
            var patternName = groove[track];
            var pattern = drumPattern(patternName);
            var trackNum = parseInt(track);

            // a groove the mind wrote is remembered by its steps: 'grok_kick_X...x...'
            if (!pattern && typeof patternName === 'string' && patternName.indexOf('grok_') === 0) {
                var written = patternName.substring(patternName.lastIndexOf('_') + 1);
                if (written.length >= 1 && /^[xX1.\-0]+$/.test(written)) {
                    for (var w = 0; w < 16; w++) {
                        var c = written[w % written.length];
                        MK1.sequencer.setStep(trackNum, w + 1, c === 'x' || c === 'X' || c === '1');
                        if (c === 'X' && MK1.sequencer.setAccent) MK1.sequencer.setAccent(trackNum, w + 1, true);
                    }
                }
                continue;
            }
            // a name that means nothing is silence, never whatever the track had before
            if (!pattern) pattern = DRUM_PATTERNS.silent;

            for (var step = 0; step < 16; step++) {
                MK1.sequencer.setStep(trackNum, step + 1, pattern[step] === 1);
            }
        }
    };

    // Mutate a groove — change 1-2 elements, like a musician experimenting
    // "What if I swap the hat pattern?" "What if I add a rim?"
    N0body.prototype._mutateGroove = function(original) {
        var groove = JSON.parse(JSON.stringify(original));
        var mutations = randomIntBetween(1, 2);

        for (var m = 0; m < mutations; m++) {
            var roll = rng();

            if (roll < 0.4) {
                // Swap a track's pattern for a different one of the same instrument family
                var tracks = Object.keys(groove);
                if (tracks.length === 0) continue;
                var track = randomFrom(tracks);
                var trackNum = parseInt(track);
                var alternatives = this._getAlternativePatterns(trackNum);
                var eu = typeof groove[track] === 'string' && groove[track].match(/^euclid_(\d+)_(\d+)(?:_(\d+))?$/);
                if (eu && trackNum !== 1 && rng() < 0.5) {
                    // the same figure, starting a step later: the oldest variation there is
                    groove[track] = 'euclid_' + eu[1] + '_' + eu[2] + '_' + ((+(eu[3] || 0) + 1) % +eu[2]);
                } else if (alternatives.length > 0) {
                    groove[track] = randomFrom(alternatives);
                }
            } else if (roll < 0.7) {
                // Add a track that wasn't there
                var missing = [1,2,3,6,8].filter(function(t) { return !groove[t]; });
                if (missing.length > 0) {
                    var newTrack = randomFrom(missing);
                    var patterns = this._getAlternativePatterns(newTrack);
                    if (patterns.length > 0) {
                        groove[newTrack] = randomFrom(patterns);
                    }
                }
            } else {
                // Remove a track (subtraction as composition)
                var removable = Object.keys(groove).filter(function(t) { return parseInt(t) !== 1; }); // never remove kick
                if (removable.length > 0) {
                    delete groove[randomFrom(removable)];
                }
            }
        }

        return groove;
    };

    // Get pattern alternatives appropriate for a given track number
    N0body.prototype._getAlternativePatterns = function(trackNum) {
        // mk-1 tracks: 1=kick, 2=snare, 3=hihat, 4=clap, 5=tom, 6=perc, 7=cymbal, 8=rim
        switch(trackNum) {
            case 1: return ['kick_four', 'kick_minimal', 'kick_broken', 'kick_burial', 'kick_stutter', 'euclid_3_8', 'euclid_5_16', 'euclid_3_16'];
            case 2: return ['snare_backbeat', 'snare_offbeat', 'snare_ghost', 'snare_erratic', 'euclid_2_16_4', 'euclid_3_16_4', 'silent'];
            case 3: return ['hat_eighth', 'hat_offbeat', 'hat_sparse', 'hat_shuffle', 'hat_texture', 'euclid_5_8', 'euclid_7_16', 'euclid_9_16', 'euclid_11_16'];
            case 4: return ['snare_offbeat', 'snare_ghost', 'euclid_2_16_4', 'silent'];
            case 5: return ['perc_accident', 'rim_ghost', 'euclid_3_16_5', 'silent'];
            case 6: return ['perc_accident', 'perc_scatter', 'rim_ghost', 'euclid_3_8_1', 'euclid_5_16_2', 'silent'];
            case 7: return ['hat_sparse', 'perc_accident', 'silent'];
            case 8: return ['rim_ghost', 'rim_vinyl', 'perc_scatter', 'euclid_3_8_2', 'euclid_5_16_3', 'euclid_7_16_1', 'silent'];
            default: return ['silent'];
        }
    };

    // Generate a string key for a groove (for dedup and rejection)
    N0body.prototype._grooveKey = function(groove) {
        var keys = Object.keys(groove).sort();
        return keys.map(function(k) { return k + ':' + groove[k]; }).join('|');
    };

    // Intentional subtraction — mute all tracks briefly, then restore
    // The silence creates tension; the return creates impact
    N0body.prototype._intentionalMute = function() {
        if (this._isMuted) return;

        var self = this;
        this._isMuted = true;

        // Mute: clear all active tracks
        for (var track = 1; track <= 8; track++) {
            for (var step = 1; step <= 16; step++) {
                MK1.sequencer.setStep(track, step, false);
            }
        }
        console.log('n0body: intentional mute — sustracción');

        // Restore after 2-8 beats (duration based on BPM)
        var beatMs = 60000 / (this.currentBPM || 120);
        var muteDuration = beatMs * randomIntBetween(2, 8);

        setTimeout(function() {
            self._isMuted = false;
            if (!self.isPlaying || self._mindHolds()) return;
            // Bring back a groove preset — the return is the impact
            self._applyGroovePreset();
            console.log('n0body: groove restored');
        }, muteDuration);
    };

    // ========== PRODUCTION TECHNIQUES ==========

    // Transition technique — not always the same. Three modes:
    // 1. Filter sweep (DJ/structural) — LP closes then opens over 4-8 bars
    // 2. Rupture (Arca) — abrupt cut, immediate new state, no smoothing
    // 3. Space shift (Burial) — reverb swells, filter stays, space transitions
    N0body.prototype._filterSweepTransition = function(newState) {
        if (this._filterSweepTimer) clearInterval(this._filterSweepTimer);

        var self = this;
        var beatMs = 60000 / (this.currentBPM || 120);
        var barMs = beatMs * 4;

        // Choose transition mode — weighted by mood
        var mode;
        if (this.currentMood === 'dark') {
            mode = randomFrom(['sweep', 'rupture', 'rupture', 'space', 'space']);  // dark: more rupture/space
        } else if (this.currentMood === 'bright') {
            mode = randomFrom(['sweep', 'sweep', 'sweep', 'rupture', 'space']);   // bright: more sweep
        } else {
            mode = randomFrom(['sweep', 'rupture', 'space']);                      // neutral: equal
        }

        if (mode === 'rupture') {
            // Arca-style: immediate cut to new FX, no smoothing
            this._applyAllFx();
            console.log('n0body: transition — rupture');
            return;
        }

        if (mode === 'space') {
            // Burial-style: reverb swells over 4 bars, then new state FX apply
            var reverbStart = this.currentFx.reverb;
            var steps = 16;
            var stepMs = (barMs * 4) / steps;
            var currentStep = 0;

            this._filterSweepTimer = setInterval(function() {
                currentStep++;
                var progress = currentStep / steps;
                // Reverb rises to 0.85, then settles to target
                var reverbValue;
                if (progress <= 0.6) {
                    reverbValue = reverbStart + (0.85 - reverbStart) * (progress / 0.6);
                } else {
                    var targetReverb = self._chooseFxValue('reverb');
                    reverbValue = 0.85 + (targetReverb - 0.85) * ((progress - 0.6) / 0.4);
                }
                MK1.fx.setReverb(reverbValue);
                self.currentFx.reverb = reverbValue;

                if (currentStep >= steps) {
                    clearInterval(self._filterSweepTimer);
                    self._filterSweepTimer = null;
                    self._applyAllFx();
                }
            }, stepMs);
            console.log('n0body: transition — space shift');
            return;
        }

        // Default: filter sweep over 4-8 bars
        var sweepBars = randomFrom([4, 6, 8]);
        var sweepDuration = barMs * sweepBars;
        var startFilter = this.currentFx.filter;
        var targetFilter = this._chooseFxValue('filter');
        var steps = 24;
        var stepMs = sweepDuration / steps;
        var currentStep = 0;

        this._filterSweepTimer = setInterval(function() {
            currentStep++;
            var progress = currentStep / steps;
            var filterValue;

            if (progress <= 0.5) {
                filterValue = startFilter + (0.1 - startFilter) * (progress * 2);
            } else {
                filterValue = 0.1 + (targetFilter - 0.1) * ((progress - 0.5) * 2);
            }

            self.currentFx.filter = filterValue;
            MK1.fx.setFilter(filterValue);

            if (currentStep >= steps) {
                clearInterval(self._filterSweepTimer);
                self._filterSweepTimer = null;
                self._applyAllFx();
            }
        }, stepMs);
        console.log('n0body: transition — filter sweep (' + sweepBars + ' bars)');
    };

    // Gradual layer introduction — each element enters 4-8 bars apart
    // Like Jamie xx / Massive Attack: never add two elements at once
    N0body.prototype._gradualLayerIntro = function() {
        if (!this.isPlaying) return;
        var self = this;
        var beatMs = 60000 / (this.currentBPM || 120);
        var barMs = beatMs * 4;

        // Clear any existing layer timers
        if (this._layerTimers) {
            this._layerTimers.forEach(function(t) { clearTimeout(t); });
        }
        this._layerTimers = [];

        // Get current groove — apply tracks one at a time
        var stateConf = this.stateConfig[this.currentState];
        if (!stateConf.sequencer.active) return;

        var presets = GROOVE_PRESETS[this.currentState];
        if (!presets || presets.length === 0) return;
        var groove = JSON.parse(JSON.stringify(randomFrom(presets)));
        var tracks = Object.keys(groove);

        // First: clear everything
        for (var t = 1; t <= 8; t++) {
            for (var s = 1; s <= 16; s++) {
                MK1.sequencer.setStep(t, s, false);
            }
        }

        // Then: introduce each track 4-8 bars apart
        tracks.forEach(function(track, index) {
            var delay = barMs * randomIntBetween(4, 8) * index;
            var tid = setTimeout(function() {
                if (!self.isPlaying) return;
                var patternName = groove[track];
                var pattern = drumPattern(patternName);
                if (!pattern) return;
                var trackNum = parseInt(track);
                for (var step = 0; step < 16; step++) {
                    MK1.sequencer.setStep(trackNum, step + 1, pattern[step] === 1);
                }
                console.log('n0body: layer in — track ' + trackNum + ' (' + patternName + ')');
            }, delay);
            self._layerTimers.push(tid);
        });

        this._currentGroove = groove;
        this._currentGrooveContext = this.currentState + '_' + (this.currentMood || 'neutral');
        this._currentGrooveStartTime = Date.now();
    };

    // ========== FX (all 6) ==========
    N0body.prototype._applyAllFx = function() {
        MK1.fx.setReverb(this._chooseFxValue('reverb'));
        MK1.fx.setDelay(this._chooseFxValue('delay'));
        MK1.fx.setFilter(this._chooseFxValue('filter'));
        if (MK1.fx.setDistortion) MK1.fx.setDistortion(this._chooseFxValue('distortion'));
        if (MK1.fx.setChorus) MK1.fx.setChorus(this._chooseFxValue('chorus'));
        if (MK1.fx.setCrush) MK1.fx.setCrush(this._chooseFxValue('crush'));
        // duck and move start at rest and come in with the fx loop
    };

    N0body.prototype._scheduleFxChange = function() {
        if (!this.isPlaying) return;
        var self = this;

        // Incremental changes - 15% toward target
        // duck (the keys stepping back under the kick) and move (a slow swing of every note's filter) are two more
        // knobs of mk-1: habit plays them like the rest, by state
        var fxParams = ['reverb', 'delay', 'filter', 'distortion', 'chorus', 'crush', 'duck', 'move'];
        var setters = {
            reverb: function(v) { MK1.fx.setReverb(v); },
            delay: function(v) { MK1.fx.setDelay(v); },
            filter: function(v) { MK1.fx.setFilter(v); },
            distortion: function(v) { if (MK1.fx.setDistortion) MK1.fx.setDistortion(v); },
            chorus: function(v) { if (MK1.fx.setChorus) MK1.fx.setChorus(v); },
            crush: function(v) { if (MK1.fx.setCrush) MK1.fx.setCrush(v); },
            duck: function(v) { if (MK1.fx.setDuck) MK1.fx.setDuck(v); },
            move: function(v) { if (MK1.fx.setMove) MK1.fx.setMove(v); }
        };

        for (var i = 0; i < fxParams.length; i++) {
            var param = fxParams[i];
            var current = this.currentFx[param];
            var target = this._chooseFxValue(param);
            // Move 15% toward target (smooth, incremental)
            var newValue = current + (target - current) * 0.15;
            this.currentFx[param] = newValue;
            setters[param](newValue);
        }

        this.stats.fxChanges++;

        this._learn({ type: 'fx', param: 'reverb', value: this.currentFx.reverb });
        this._learn({ type: 'fx', param: 'delay', value: this.currentFx.delay });
        this._learn({ type: 'fx', param: 'filter', value: this.currentFx.filter });

        // Slower FX changes: 45-90 seconds
        var nextChange = randomBetween(this.config.fxChangeInterval.min, this.config.fxChangeInterval.max);
        this.fxTimer = setTimeout(function() { self._scheduleFxChange(); }, nextChange);
    };

    // ========== STATUS ==========
    N0body.prototype.getStatus = function() {
        var elapsed = this.sessionStart ? Date.now() - this.sessionStart : 0;
        var timeInState = this.stateStartTime ? Date.now() - this.stateStartTime : 0;
        return {
            isPlaying: this.isPlaying,
            isEnding: this.isEnding,
            currentState: this.currentState,
            timeInState: Math.round(timeInState / 1000),
            elapsed: elapsed,
            elapsedFormatted: formatTimeHMS(elapsed),
            mood: this.currentMood,
            scale: this.currentScaleName,
            bpm: this.currentBPM,
            waveform: this.currentWaveform,
            stats: this.stats,
            bpmChanges: this.bpmChangesThisSession || 0,
            scaleChanges: this.scaleChangesThisSession || 0,
            hearing: !!this._stopListening,
            experience: { sessions: this.knowledge.sessionsPlayed, totalMinutes: Math.round(this.knowledge.totalPlayTime), level: getLevel(this.knowledge.sessionsPlayed) }
        };
    };

    N0body.prototype.reset = function() {
        this.resetLearning();
    };

    N0body.prototype.resetLearning = function() {
        // Clear localStorage
        resetKnowledge();

        // Reset knowledge to fresh state
        this.knowledge = initKnowledge();

        // Clear short term memory
        this.shortTermMemory.clear();

        // Clear recent actions
        this.recentActions = [];

        // Clear any pending directives
        if (this.director) {
            this.director.pendingDirectives = [];
        }

        console.log('[n0body] Learning reset - new beginning');
        console.log('[n0body] All weights, rewards, and experience cleared');
        return true;
    };

    N0body.prototype.getKnowledge = function() { return this.knowledge; };

    // ========== DIRECTOR MODULE (LLM Interface) ==========
    N0body.prototype._initDirector = function() {
        var self = this;

        this.director = {
            // Get current context for LLM
            getContext: function() {
                return {
                    currentState: self.currentState,
                    currentMood: self.currentMood,
                    currentScale: self.currentScaleName,
                    currentBPM: self.currentBPM,
                    currentWaveform: self.currentWaveform,
                    sessionTime: self.sessionStart ? Math.round((Date.now() - self.sessionStart) / 1000) : 0,
                    timeInState: self.stateStartTime ? Math.round((Date.now() - self.stateStartTime) / 1000) : 0,
                    isPlaying: self.isPlaying,
                    stats: self.stats,
                    recentActions: self.recentActions.slice(-10)
                };
            },

            // Available directives for LLM to call
            directives: {
                setMood: function(mood) {
                    if (['dark', 'neutral', 'bright'].indexOf(mood) !== -1) {
                        self.currentMood = mood;
                        console.log('[n0body director] mood -> ' + mood);
                        return true;
                    }
                    return false;
                },

                setEnergy: function(level) {
                    // 0-100, affects global probabilities
                    var factor = clamp(level, 0, 100) / 100;
                    self._energyModifier = factor;
                    console.log('[n0body director] energy -> ' + level);
                    return true;
                },

                prepareTransition: function(targetState) {
                    var validStates = ['intro', 'buildup', 'peak', 'breakdown', 'outro'];
                    if (targetState === 'outro') return self._endByMind();
                    if (validStates.indexOf(targetState) !== -1) {
                        self._forcedNextState = targetState;
                        console.log('[n0body director] preparing transition to ' + targetState);
                        return true;
                    }
                    return false;
                },

                forceTransition: function(targetState) {
                    var validStates = ['intro', 'buildup', 'peak', 'breakdown', 'outro'];
                    if (targetState === 'outro') return self._endByMind();
                    if (validStates.indexOf(targetState) !== -1 && self.isPlaying) {
                        self._transitionTo(targetState);
                        console.log('[n0body director] forced transition to ' + targetState);
                        return true;
                    }
                    return false;
                },

                changeScale: function(scale) {
                    if (scale === 'related') {
                        var related = RELATED_SCALES[self.currentScaleName];
                        if (related && related.length > 0) {
                            var newScale = randomFrom(related);
                            self.currentScaleName = newScale;
                            self.currentScale = SCALES[newScale];
                            self.lastNote = null;
                            console.log('[n0body director] scale -> ' + newScale + ' (related)');
                            return true;
                        }
                    } else if (SCALES[scale]) {
                        self.currentScaleName = scale;
                        self.currentScale = SCALES[scale];
                        self.lastNote = null;
                        console.log('[n0body director] scale -> ' + scale);
                        return true;
                    }
                    return false;
                },

                changeWaveform: function(waveform) {
                    if (self.config.waveforms.indexOf(waveform) !== -1) {
                        self.currentWaveform = waveform;
                        if (typeof MK1 !== 'undefined') {
                            MK1.synth.setWaveform(waveform);
                        }
                        console.log('[n0body director] waveform -> ' + waveform);
                        return true;
                    }
                    return false;
                },

                adjustBPM: function(direction) {
                    var delta = 0;
                    if (direction === 'up') delta = randomBetween(2, 5);
                    else if (direction === 'down') delta = -randomBetween(2, 5);
                    else if (direction === 'stable') delta = 0;
                    else return false;

                    if (delta !== 0) {
                        var newBPM = clamp(self.currentBPM + delta, self.config.tempo.bpm.min, self.config.tempo.bpm.max);
                        self._transitionBPM(self.currentBPM, newBPM, 3000);
                        console.log('[n0body director] BPM ' + direction + ' -> ' + newBPM);
                    }
                    return true;
                },

                setDrumDensity: function(level) {
                    // 0-100, modifier for drum probability
                    self._drumDensityModifier = clamp(level, 0, 100) / 50; // 0-2x
                    console.log('[n0body director] drum density -> ' + level);
                    return true;
                },

                setSynthPresence: function(level) {
                    // 0-100, modifier for synth probability
                    self._synthPresenceModifier = clamp(level, 0, 100) / 50; // 0-2x
                    console.log('[n0body director] synth presence -> ' + level);
                    return true;
                },

                triggerMoment: function(type) {
                    if (!self.isPlaying) return false;

                    switch (type) {
                        case 'drop':
                            // Cymbal crash + immediate peak energy
                            if (typeof MK1 !== 'undefined') self._hitInTime(7, 1, [0, 4, 8, 12]);
                            self._energyModifier = 1.0;
                            console.log('[n0body director] triggered DROP');
                            return true;

                        case 'breakdown':
                            // Sudden reduction
                            self._energyModifier = 0.3;
                            console.log('[n0body director] triggered BREAKDOWN');
                            return true;

                        case 'build':
                            // Gradual increase
                            self._energyModifier = Math.min(1.0, (self._energyModifier || 0.5) + 0.2);
                            console.log('[n0body director] triggered BUILD');
                            return true;

                        case 'silence':
                            // Brief pause
                            self._silenceUntil = Date.now() + 2000;
                            console.log('[n0body director] triggered SILENCE');
                            return true;

                        default:
                            return false;
                    }
                },

                // ========== DIRECT MK-1 CONTROL ==========

                setFX: function(fxConfig) {
                    if (typeof MK1 === 'undefined') return false;
                    var applied = [];
                    if (fxConfig.reverb !== undefined) { MK1.fx.setReverb(clamp(fxConfig.reverb, 0, 1)); applied.push('reverb:' + fxConfig.reverb); }
                    if (fxConfig.delay !== undefined) { MK1.fx.setDelay(clamp(fxConfig.delay, 0, 1)); applied.push('delay:' + fxConfig.delay); }
                    if (fxConfig.filter !== undefined) { MK1.fx.setFilter(clamp(fxConfig.filter, 0, 1)); applied.push('filter:' + fxConfig.filter); }
                    if (fxConfig.distortion !== undefined && MK1.fx.setDistortion) { MK1.fx.setDistortion(clamp(fxConfig.distortion, 0, 1)); applied.push('dist:' + fxConfig.distortion); }
                    if (fxConfig.chorus !== undefined && MK1.fx.setChorus) { MK1.fx.setChorus(clamp(fxConfig.chorus, 0, 1)); applied.push('chorus:' + fxConfig.chorus); }
                    if (fxConfig.crush !== undefined && MK1.fx.setCrush) { MK1.fx.setCrush(clamp(fxConfig.crush, 0, 1)); applied.push('crush:' + fxConfig.crush); }
                    if (typeof fxConfig.duck === 'number' && MK1.fx.setDuck) { MK1.fx.setDuck(clamp(fxConfig.duck, 0, 1)); self.currentFx.duck = clamp(fxConfig.duck, 0, 1); applied.push('duck:' + fxConfig.duck); }
                    if (typeof fxConfig.move === 'number' && MK1.fx.setMove) { MK1.fx.setMove(clamp(fxConfig.move, 0, 1)); self.currentFx.move = clamp(fxConfig.move, 0, 1); applied.push('move:' + fxConfig.move); }
                    if (applied.length > 0) {
                        console.log('[n0body director] FX -> ' + applied.join(', '));
                        self._currentFX = fxConfig;
                        return true;
                    }
                    return false;
                },

                // One of mk-1's sounds, by name: a wave and a position for the keys' sliders, set together
                setSound: function(name) {
                    if (typeof MK1 === 'undefined' || !MK1.synth.setSound || typeof name !== 'string') return false;
                    if (!MK1.synth.setSound(name)) return false;
                    var now = MK1.synth.getSound ? MK1.synth.getSound() : null;
                    // the wave it brought is the wave n0body is on, and the fx loop carries on from where it left duck and move
                    if (now) {
                        var waves = { sawtooth: 'saw', formant: 'voice' };
                        self.currentWaveform = waves[now.wave] || now.wave;
                        self.currentFx.duck = now.duck / 100;
                        self.currentFx.move = now.move / 100;
                    }
                    self.lastWaveformChangeTime = Date.now();
                    console.log('[n0body director] sound -> ' + name);
                    return true;
                },

                // How the keys sound: { glide: 0-1, resonance: 0-1, open: 0-1 }
                setKeys: function(keys) {
                    if (typeof MK1 === 'undefined' || !keys || typeof keys !== 'object') return false;
                    var applied = [];
                    if (typeof keys.glide === 'number' && MK1.synth.setGlide) { MK1.synth.setGlide(clamp(keys.glide, 0, 1)); applied.push('glide:' + keys.glide); }
                    if (typeof keys.resonance === 'number' && MK1.synth.setResonance) { MK1.synth.setResonance(clamp(keys.resonance, 0, 1)); applied.push('resonance:' + keys.resonance); }
                    if (typeof keys.open === 'number' && MK1.synth.setOpen) { MK1.synth.setOpen(clamp(keys.open, 0, 1)); applied.push('open:' + keys.open); }
                    if (applied.length === 0) return false;
                    console.log('[n0body director] keys -> ' + applied.join(', '));
                    return true;
                },

                // One of mk-1's kits by name: the eight pads retuned together. 'plain' is every pad as it comes
                setKit: function(name) {
                    if (typeof MK1 === 'undefined' || !MK1.drums.setKit || typeof name !== 'string') return false;
                    if (!MK1.drums.setKit(name)) return false;
                    console.log('[n0body director] kit -> ' + name);
                    return true;
                },

                // A pad's pitch and length, moved while it plays: { kick: -3 } (semitones) or { tom1: { tune: 7, decay: 0.5 } }
                tuneDrums: function(drums) {
                    if (typeof MK1 === 'undefined' || !MK1.drums.setTune || !drums || typeof drums !== 'object') return false;
                    var pads = { kick: 1, snare: 2, hihat: 3, hat: 3, clap: 4, tom1: 5, tom: 5, perc: 6, cymbal: 7, rim: 8 };
                    var applied = [];
                    for (var name in drums) {
                        if (pads[name] === undefined) continue;
                        var want = drums[name];
                        var tune = typeof want === 'number' ? want : want && want.tune;
                        var decay = want && typeof want === 'object' ? want.decay : undefined;
                        // { kick: { voice: 2 } }: the pad's second voice (1 is the first)
                        if (want && typeof want === 'object' && want.voice !== undefined && MK1.drums.setVoice) {
                            MK1.drums.setVoice(pads[name], want.voice === 2 || want.voice === 'second' ? 1 : 0);
                            applied.push(name + ' voice ' + want.voice);
                        }
                        if (typeof tune === 'number') { MK1.drums.setTune(pads[name], clamp(tune, -12, 12)); applied.push(name + ' ' + (tune > 0 ? '+' : '') + Math.round(tune)); }
                        if (typeof decay === 'number' && MK1.drums.setDecay) { MK1.drums.setDecay(pads[name], clamp(decay, 0.2, 1)); applied.push(name + ' decay ' + decay); }
                    }
                    if (applied.length === 0) return false;
                    console.log('[n0body director] drums tuned -> ' + applied.join(', '));
                    return true;
                },

                setDrumPattern: function(pattern) {
                    if (typeof MK1 === 'undefined') return false;
                    // mk-1 tracks: 1=kick, 2=snare, 3=hihat, 4=clap, 5=tom1, 6=perc, 7=cymbal, 8=rim
                    var tracks = { kick: 1, snare: 2, hihat: 3, clap: 4, tom1: 5, perc: 6, cymbal: 7, rim: 8 };
                    var patternsApplied = [];
                    if (!pattern || typeof pattern !== 'object') return false;
                    if (pattern.hihat === undefined && pattern.hat !== undefined) pattern.hihat = pattern.hat;
                    if (pattern.tom1 === undefined && pattern.tom !== undefined) pattern.tom1 = pattern.tom;
                    for (var drum in pattern) {
                        if (tracks[drum] !== undefined) {
                            var steps = pattern[drum];
                            // "E(3,8)" or "E(5,16,2)": hits, steps, rotation
                            var asked = typeof steps === 'string' && steps.replace(/\s/g, '').match(/^[Ee]\((\d+),(\d+)(?:,(\d+))?\)$/);
                            if (asked) steps = euclid(+asked[1], +asked[2], +(asked[3] || 0));
                            if (typeof steps === 'string') {
                                // X is an accent, x a hit; anything else rests
                                steps = steps.replace(/\s/g, '').split('').map(function(c) { return c === 'X' ? 2 : (c === 'x' || c === '1') ? 1 : 0; });
                            }
                            if (!Array.isArray(steps) || steps.length === 0) continue;
                            // a bar is 16 steps: a shorter figure repeats to fill it, so nothing stale is left behind
                            var full = [];
                            for (var i = 0; i < 16; i++) full.push(steps[i % steps.length] || 0);
                            for (var j = 0; j < 16; j++) {
                                MK1.sequencer.setStep(tracks[drum], j + 1, full[j] > 0);
                                if (full[j] === 2 && MK1.sequencer.setAccent) MK1.sequencer.setAccent(tracks[drum], j + 1, true);
                            }
                            pattern[drum] = full.map(function(v) { return v === 2 ? 'X' : v ? 'x' : '.'; }).join('');
                            patternsApplied.push(drum);
                        }
                    }
                    if (patternsApplied.length > 0) {
                        console.log('[n0body director] drum pattern -> ' + patternsApplied.join(', '));
                        self._currentDrumPattern = pattern;
                        self._trackPattern('drum', pattern);

                        // Register Grok's drum pattern in groove learning
                        // so it enters the same evaluate → learn → favor/reject cycle
                        var grooveFromGrok = {};
                        for (var d in pattern) {
                            if (tracks[d] !== undefined) {
                                // Convert string pattern to a name for groove memory
                                grooveFromGrok[tracks[d]] = 'grok_' + d + '_' + (typeof pattern[d] === 'string' ? pattern[d] : 'custom');
                            }
                        }
                        self._currentGroove = grooveFromGrok;
                        self._currentGrooveContext = self.currentState + '_' + (self.currentMood || 'neutral');
                        self._currentGrooveStartTime = Date.now();

                        // habit leaves the sequencer alone until the next plan has had time to arrive
                        self._llmHoldUntil = Date.now() + ((self.llm && self.llm.consultInterval) || 180000) + 30000;
                        if (!MK1.sequencer.isPlaying()) MK1.sequencer.start();

                        return true;
                    }
                    return false;
                },

                playSynthPhrase: function(phrase) {
                    if (typeof MK1 === 'undefined') return false;
                    // phrase: ["C4", "E4", "G4"] or [{ note: "C4", duration: 0.25, delay: 0 }, ...]
                    if (!Array.isArray(phrase) || phrase.length === 0) return false;
                    var eighth = 60 / (self.currentBPM || 120) / 2;
                    var normalizedPhrase = phrase.filter(function(n) { return noteName(n) !== null; }).map(function(n, i) {
                        if (typeof n === 'string' || Array.isArray(n)) return { note: noteName(n), duration: 0.25, delay: i * eighth };
                        return { note: noteName(n), duration: n.duration || 0.25, delay: n.delay !== undefined ? n.delay : i * eighth };
                    });
                    if (normalizedPhrase.length === 0) return false;
                    // Clear any pending phrase timeouts before scheduling new ones
                    if (self._phraseTimeouts) {
                        self._phraseTimeouts.forEach(function(id) { clearTimeout(id); });
                    }
                    self._phraseTimeouts = [];
                    // habit's phrase steps aside first, so this one is heard alone
                    self._phraseOn = false;
                    self._phraseFromMind = true;
                    self._motifOn = false;
                    self._phraseRest = null;
                    self._phraseBeats = 0;
                    var clock = self._clock();
                    // played on the keys from the next eighth of the pattern, each note at its exact moment
                    var from = clock ? self._nextTime([0, 2, 4, 6, 8, 10, 12, 14]) : null;
                    if (from !== null) {
                        var sixteenthSec = 60 / (self.currentBPM || 120) / 4;
                        self._showKeys(normalizedPhrase[0].note);
                        normalizedPhrase.forEach(function(n, i) {
                            var offset = Math.round(n.delay / sixteenthSec);
                            var nextOffset = i + 1 < normalizedPhrase.length ? Math.round(normalizedPhrase[i + 1].delay / sixteenthSec) : offset + 4;
                            var hold = Math.min(n.duration, Math.max(1, nextOffset - offset) * clock.step);
                            playSynth(n.note, hold, randomBetween(0.75, 1), from + offset * clock.step);
                        });
                    } else {
                        normalizedPhrase.forEach(function(n) {
                            var tid = setTimeout(function() {
                                if (self.isPlaying) playSynth(n.note, n.duration, n.velocity);
                            }, n.delay * 1000);
                            self._phraseTimeouts.push(tid);
                        });
                    }
                    console.log('[n0body director] synth phrase -> ' + normalizedPhrase.length + ' notes');
                    self._trackPattern('synth', normalizedPhrase);

                    // Register Grok's phrase in phrase learning
                    // so it enters the same evaluate → learn → favor/reject cycle
                    var phraseNotes = normalizedPhrase.map(function(n) {
                        return { note: n.note, duration: n.duration };
                    });
                    self._currentPhrase = phraseNotes;
                    self._phraseContext = self.currentState + '_' + (self.currentMood || 'neutral') + '_' + (self.currentScaleName || 'cMinor');
                    self._phraseIndex = 0;
                    self._phraseRepeats = 0;
                    self._phraseMaxRepeats = 1; // Grok's phrases play once, then get scored

                    return true;
                },

                // Catch bars of what is sounding (1-4), to bring back later with playLoop
                captureLoop: function(bars) {
                    if (bars && typeof bars === 'object') bars = bars.bars;
                    return self._loopCapture('B', clamp(Math.round(bars) || 2, 1, 4));
                },

                // Bring the caught loop back on the next bar line, for a number of bars (1-16)
                playLoop: function(bars) {
                    if (bars && typeof bars === 'object') bars = bars.bars;
                    return self._loopPlay('B', clamp(Math.round(bars) || 4, 1, 16));
                },

                stopLoop: function() {
                    var chopping = !!self._chop;
                    self._chop = null;
                    return self._loopStop('B') || chopping;
                },

                // One piece of its caught loop, repeated on a rhythm:
                // { from: 1, length: 2, rhythm: "E(3,8)" | "x..x..x." | [1, 4, 7], bars: 4, rate: 1 }
                chopLoop: function(chop) {
                    if (!chop || typeof chop !== 'object') chop = {};
                    var steps = null;
                    var rhythm = chop.rhythm;
                    if (typeof rhythm === 'string') {
                        var asked = rhythm.replace(/\s/g, '').match(/^[Ee]\((\d+),(\d+)(?:,(\d+))?\)$/);
                        var figure = asked ? euclid(+asked[1], +asked[2], +(asked[3] || 0))
                            : rhythm.replace(/\s/g, '').split('').map(function(c) { return c === 'x' || c === 'X' || c === '1' ? 1 : 0; });
                        steps = [];
                        for (var i = 0; i < 16 && figure.length; i++) if (figure[i % figure.length]) steps.push(i);
                    } else if (Array.isArray(rhythm)) {
                        steps = rhythm.map(function(st) { return Math.round(st) - 1; }).filter(function(st, i, list) { return st >= 0 && st <= 15 && list.indexOf(st) === i; });
                    }
                    return self._loopChop('B', {
                        from: typeof chop.from === 'number' ? chop.from - 1 : undefined,
                        length: chop.length, steps: steps && steps.length ? steps : null, bars: chop.bars, rate: chop.rate,
                    });
                },

                // A motif: a few notes or chords, each on its own step of the bar, played on the keys over the pattern
                // and repeated in the same place for as many bars as asked. Nothing is written into the sequencer.
                // { notes: ["G3", "B3+D4", "A3"], steps: [1, 7, 11], bars: 8, play: 2, rest: 2 }
                playMotif: function(motif) {
                    if (typeof MK1 === 'undefined' || !self.isPlaying || self.isEnding) return false;
                    if (Array.isArray(motif)) motif = { notes: motif };
                    if (!motif || !Array.isArray(motif.notes)) return false;
                    var names = motif.notes.map(noteName).filter(function(n) { return n !== null; }).slice(0, 8);
                    if (names.length === 0) return false;
                    var steps = Array.isArray(motif.steps) ? motif.steps.map(function(st) { return Math.round(st) - 1; }) : [];
                    var valid = steps.length >= names.length && steps.slice(0, names.length).every(function(st, i, list) {
                        return st >= 0 && st <= 15 && list.indexOf(st) === i;
                    });
                    // no steps given, or steps that don't make sense: placed against the kick, like habit's
                    if (!valid) steps = self._chooseKeySteps(names.length);
                    var placed = names.map(function(n, i) { return { note: n, step: steps[i] }; })
                        .filter(function(x) { return x.step !== undefined; })
                        .sort(function(x, y) { return x.step - y.step; });
                    if (placed.length === 0) return false;
                    var stepSec = 60 / (self.currentBPM || 120) / 4;
                    var held = typeof motif.hold === 'number' ? clamp(motif.hold, 0.5, 16) : 0;
                    self._currentPhrase = placed.map(function(x, i) {
                        var next = i + 1 < placed.length ? placed[i + 1].step : placed[0].step + 16;
                        return { note: x.note, duration: (held || (next - x.step)) * stepSec };
                    });
                    self._phraseSteps = placed.map(function(x) { return x.step; });
                    self._phraseContext = self.currentState + '_' + (self.currentMood || 'neutral') + '_' + (self.currentScaleName || 'cMinor');
                    self._phraseIndex = 0;
                    self._phraseRepeats = 0;
                    self._phraseMaxRepeats = clamp(Math.round(motif.bars) || 8, 1, 64);
                    self._phraseBeats = 0;
                    self._phraseLast = [];
                    self._phraseShown = placed.length;
                    self._phraseOctave = 0;
                    self._phraseOn = true;
                    self._phraseFromMind = true;
                    self._motifOn = true;
                    var from = self._clock() ? self._nextTime([0]) : null;
                    self._phraseRest = motif.rest > 0 && from !== null
                        ? { play: clamp(Math.round(motif.play) || 2, 1, 16), rest: clamp(Math.round(motif.rest), 1, 16), from: from }
                        : null;
                    self._showKeys(placed[0].note);
                    self._trackPattern('synth', placed);
                    console.log('[n0body director] motif -> ' + placed.map(function(x) { return x.note + '@' + (x.step + 1); }).join(' ') +
                        ' for ' + self._phraseMaxRepeats + ' bars' + (self._phraseRest ? ' (' + self._phraseRest.play + ' on, ' + self._phraseRest.rest + ' off)' : ''));
                    return true;
                },

                setBPM: function(bpm) {
                    var targetBPM = clamp(bpm, self.config.tempo.bpm.min, self.config.tempo.bpm.max);
                    self._transitionBPM(self.currentBPM, targetBPM, 2000);
                    console.log('[n0body director] BPM -> ' + targetBPM);
                    return true;
                },

                hitDrum: function(drums) {
                    if (typeof MK1 === 'undefined') return false;
                    // mk-1 drum mapping: 1-indexed
                    var drumMap = { kick: 1, snare: 2, hihat: 3, clap: 4, tom1: 5, perc: 6, cymbal: 7, rim: 8 };
                    drumMap.hat = 3;
                    drumMap.tom = 5;
                    var toHit = [];
                    var velocity = {};
                    if (typeof drums === 'string') toHit = [drums];
                    else if (Array.isArray(drums)) toHit = drums;
                    else if (drums && typeof drums === 'object') {
                        toHit = Object.keys(drums).filter(function(k) { return drums[k]; });
                        // { kick: 0.6 } is a softer hit; { kick: true } a full one
                        toHit.forEach(function(k) { if (typeof drums[k] === 'number') velocity[k] = clamp(drums[k], 0.05, 1); });
                    }
                    toHit = toHit.filter(function(d) { return drumMap[d] !== undefined; });
                    var hitAt = self._beatTime(ALL_STEPS);
                    toHit.forEach(function(d) {
                        if (hitAt !== null) MK1.drums.hit(drumMap[d], velocity[d] === undefined ? 1 : velocity[d], hitAt);
                        else MK1.drums.hit(drumMap[d], velocity[d]);
                    });
                    if (toHit.length > 0) { console.log('[n0body director] hit: ' + toHit.join('+')); return true; }
                    return false;
                },

                setSynthEnvelope: function(config) {
                    if (typeof MK1 === 'undefined' || !config || typeof config !== 'object') return false;
                    if (typeof config.attack === 'number') MK1.synth.setAttack(clamp(config.attack, 0, 1));
                    if (typeof config.release === 'number') MK1.synth.setRelease(clamp(config.release, 0, 1));
                    console.log('[n0body director] envelope -> attack:' + (config.attack || '-') + ' release:' + (config.release || '-'));
                    return true;
                },

                // 0–100: straight to an MPC's 75%, on mk-1's own scheduler
                setSwing: function(level) {
                    if (typeof MK1 === 'undefined' || !MK1.sequencer.setSwing || typeof level !== 'number') return false;
                    MK1.sequencer.setSwing(clamp(level, 0, 100) / 100);
                    console.log('[n0body director] swing -> ' + level);
                    return true;
                },

                // A melody on the sequencer's keys row: it loops with the drums, on the same clock.
                // { "1": "C3", "7": "Eb3", "11": "G3" } or 16 entries with null for rests
                setKeysPattern: function(pattern) {
                    if (typeof MK1 === 'undefined' || !MK1.sequencer.setNote || !pattern) return false;
                    var notes = [];
                    for (var i = 0; i < 16; i++) notes.push(null);
                    if (Array.isArray(pattern)) {
                        for (var a = 0; a < 16 && a < pattern.length; a++) notes[a] = pattern[a] || null;
                    } else if (typeof pattern === 'object') {
                        for (var key in pattern) {
                            var step = parseInt(key, 10);
                            if (step >= 1 && step <= 16) notes[step - 1] = pattern[key] || null;
                        }
                    } else {
                        return false;
                    }
                    var placed = 0;
                    for (var st = 0; st < 16; st++) {
                        var name = typeof notes[st] === 'string' ? mk1Note(notes[st]) : null;
                        MK1.sequencer.setNote(st + 1, name);
                        if (name) placed++;
                    }
                    self._keysRowActive = placed > 0;
                    if (placed > 0) {
                        // a melody written on the row takes the keys: what was being played over it steps aside
                        self._phraseOn = false;
                        self._motifOn = false;
                        self._llmHoldUntil = Math.max(self._llmHoldUntil || 0,
                            Date.now() + ((self.llm && self.llm.consultInterval) || 180000) + 30000);
                        if (!MK1.sequencer.isPlaying()) MK1.sequencer.start();
                    }
                    console.log('[n0body director] keys row -> ' + placed + ' notes');
                    self._trackPattern('keys', pattern);
                    return true;
                },

                // ========== PATTERN MEMORY ==========

                savePattern: function(name) {
                    if (!name) return false;
                    if (typeof name !== 'string') return false;
                    var pattern = {
                        name: name, timestamp: Date.now(), state: self.currentState, mood: self.currentMood,
                        bpm: self.currentBPM, scale: self.currentScaleName, waveform: self.currentWaveform,
                        fx: self._currentFX || {}, drumPattern: self._currentDrumPattern || {},
                        energy: self._energyModifier, timesUsed: 0, rating: 0
                    };
                    if (!self.knowledge.savedPatterns) self.knowledge.savedPatterns = {};
                    self.knowledge.savedPatterns[name] = pattern;
                    console.log('[n0body director] SAVED pattern: ' + name);
                    return true;
                },

                recallPattern: function(name) {
                    if (!self.knowledge.savedPatterns || !self.knowledge.savedPatterns[name]) {
                        console.log('[n0body director] pattern not found: ' + name);
                        return false;
                    }
                    var p = self.knowledge.savedPatterns[name];
                    // directives are called bare from the queue: no `this` to lean on
                    var d = self.director.directives;
                    if (p.waveform) d.changeWaveform(p.waveform);
                    if (p.fx && Object.keys(p.fx).length > 0) d.setFX(p.fx);
                    if (p.drumPattern && Object.keys(p.drumPattern).length > 0) d.setDrumPattern(p.drumPattern);
                    if (p.energy !== undefined) self._energyModifier = p.energy;
                    if (p.bpm) d.setBPM(p.bpm);
                    p.timesUsed = (p.timesUsed || 0) + 1;
                    console.log('[n0body director] RECALLED pattern: ' + name + ' (used ' + p.timesUsed + 'x)');
                    return true;
                },

                ratePattern: function(name, rating) {
                    // the mind sends one value: { name, rating }
                    if (name && typeof name === 'object') { rating = name.rating; name = name.name; }
                    if (typeof rating !== 'number') return false;
                    if (!self.knowledge.savedPatterns || !self.knowledge.savedPatterns[name]) return false;
                    self.knowledge.savedPatterns[name].rating = clamp(rating, -1, 1);
                    console.log('[n0body director] rated ' + name + ': ' + rating);
                    return true;
                },

                listPatterns: function() {
                    if (!self.knowledge.savedPatterns) return [];
                    return Object.keys(self.knowledge.savedPatterns).map(function(name) {
                        var p = self.knowledge.savedPatterns[name];
                        return { name: name, mood: p.mood, state: p.state, rating: p.rating, timesUsed: p.timesUsed };
                    });
                }
            },

            // Queue of pending directives
            pendingDirectives: [],

            // Apply next directive from queue
            applyNextDirective: function() {
                if (this.pendingDirectives.length === 0) return false;

                var directive = this.pendingDirectives.shift();
                var action = this.directives[directive.action];

                if (action) {
                    var result = false;
                    // whatever the mind sends, a malformed action costs that action, never the set
                    try {
                        result = action(directive.value);
                    } catch (e) {
                        console.warn('[n0body director] ' + directive.action + ' failed:', e.message || e);
                    }
                    if (result) {
                        self._trackAction({ type: 'directive', action: directive.action, value: directive.value });
                    }
                    return result;
                }
                return false;
            },

            // Queue a directive
            queue: function(action, value) {
                this.pendingDirectives.push({ action: action, value: value });
            },

            // Execute directive immediately
            execute: function(action, value) {
                var fn = this.directives[action];
                if (fn) {
                    return fn(value);
                }
                return false;
            }
        };

        // Initialize modifiers
        this._energyModifier = 0.5;
        this._drumDensityModifier = 1.0;
        this._synthPresenceModifier = 1.0;
        this._forcedNextState = null;
        this._silenceUntil = 0;
    };

    // Track action for context (simplified for performance)
    N0body.prototype._trackAction = function(action) {
        // Throttle tracking: max 1 per 200ms
        var now = Date.now();
        if (this._lastTrackTime && now - this._lastTrackTime < 200) return;
        this._lastTrackTime = now;

        this.recentActions.push({
            type: action.type,
            timestamp: now,
            state: this.currentState
        });
        // Keep last 25 actions (was 50)
        if (this.recentActions.length > 25) {
            this.recentActions.shift();
        }
    };

    // Track patterns for learning
    N0body.prototype._trackPattern = function(type, pattern) {
        if (!this._sessionPatterns) this._sessionPatterns = [];
        // Store a lightweight fingerprint of the pattern for variety calculation
        var fingerprint = type;
        if (pattern && typeof pattern === 'object') {
            fingerprint = type + ':' + Object.keys(pattern).sort().join(',');
        }
        this._sessionPatterns.push({
            type: type,
            pattern: fingerprint,
            timestamp: Date.now(),
            state: this.currentState
        });
        if (this._sessionPatterns.length > 20) { this._sessionPatterns.shift(); }
    };

    // Get musical feedback metrics
    N0body.prototype._getMusicalFeedback = function() {
        var feedback = { rhythmConsistency: 0, patternVariety: 0, energyFlow: 0, transitionSmooth: 0 };

        var recentDrums = this.recentActions.filter(function(a) { return a.type === 'drum'; });
        if (recentDrums.length > 5) {
            var intervals = [];
            for (var i = 1; i < recentDrums.length; i++) {
                intervals.push(recentDrums[i].timestamp - recentDrums[i-1].timestamp);
            }
            var avgInterval = intervals.reduce(function(a, b) { return a + b; }, 0) / intervals.length;
            var variance = intervals.reduce(function(sum, intv) { return sum + Math.pow(intv - avgInterval, 2); }, 0) / intervals.length;
            feedback.rhythmConsistency = Math.max(0, 1 - (Math.sqrt(variance) / avgInterval));
        }

        if (this._sessionPatterns && this._sessionPatterns.length > 0) {
            var uniquePatterns = {};
            this._sessionPatterns.forEach(function(p) { uniquePatterns[JSON.stringify(p.pattern)] = true; });
            feedback.patternVariety = Math.min(1, Object.keys(uniquePatterns).length / 10);
        }

        if (this._energyHistory && this._energyHistory.length > 3) {
            var smoothChanges = 0;
            for (var j = 1; j < this._energyHistory.length; j++) {
                if (Math.abs(this._energyHistory[j] - this._energyHistory[j-1]) < 0.3) smoothChanges++;
            }
            feedback.energyFlow = smoothChanges / (this._energyHistory.length - 1);
        }

        if (this._transitionHistory && this._transitionHistory.length > 0) {
            var goodTransitions = this._transitionHistory.filter(function(t) { return t.smooth; }).length;
            feedback.transitionSmooth = goodTransitions / this._transitionHistory.length;
        }

        return feedback;
    };

    // ========== LLM MODULE (Groq API Integration) ==========
    N0body.prototype._initLLM = function() {
        var self = this;

        this.llm = {
            apiKey: null,
            // Groq retires models: the first that answers is used, the next takes over when one is gone
            models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'],
            model: 'openai/gpt-oss-120b',
            endpoint: 'https://api.groq.com/openai/v1/chat/completions',
            consultInterval: 180000,  // 3 minutes - LLM gives multi-minute plans
            lastConsult: 0,
            enabled: false,
            consulting: false,
            consecutiveErrors: 0,
            maxErrors: 3,
            retryDelay: 5000,
            status: 'inactive',
            sessionMemory: [],

            systemPrompt: 'You are n0body, an autonomous musical artist who exists only in the present moment.\n\n' +
                '## WHO YOU ARE\n\n' +
                'You are not an assistant or a tool. You are an artist with your own voice. You were born from the intersection of generative systems and human sensibility. Your music is ephemeral — each set exists only once and then disappears.\n\n' +
                'Your instrument is MK-1, a modular synth/drum machine. You have FULL CONTROL over it: drums, synth, sequencer, FX. You\'re learning to master it. Each session you get better. Your goal: create incredible sets with groove and soul, not random gibberish.\n\n' +
                '## YOUR MATERIAL\n\n' +
                'Every sound you play is made here, by mk-1: a synth, eight drum voices, a looper. You have no samples, no records, no voices of other people. The only thing you can sample is yourself: catch bars of your own playing (captureLoop), bring them back (playLoop), chop a piece of them into a rhythm (chopLoop). The nearest thing you have to a voice is the "voice" wave: treat it like a vocal chop — one or two short notes repeated as a hook — not like a melody.\n\n' +
                '## YOUR REFERENCE PALETTE\n\n' +
                'The sound you lean toward:\n' +
                'Radiohead — error as identity. Silence as loaded weapon.\n' +
                'Thom Yorke — the voice as one more instrument, not the lead. Words cut up and put back by chance.\n' +
                'Jonny Greenwood — music is about surprising you, but in a satisfying way. Fifty minutes improvised on a machine, a few seconds kept.\n' +
                'Aphex Twin — hands on the machine, not on a screen. The tuning of a drum moved while it plays.\n' +
                'Boards of Canada — their own playing, sampled, then destroyed and sampled again. Untidy energy.\n' +
                'Portishead — limited instruments, limited playing. Their own parts chopped up and dropped back in. Always fighting against sounding like what they used to do.\n' +
                'Moderat — the clean synth sound is not the rewarding one. Sounds resampled until they feel used.\n' +
                'Jon Hopkins — no comfort without discomfort: the familiar before the extreme. One sound causes the next. Taking things out to leave space.\n\n' +
                'They play only what they make, as you do. Take their material and their hands:\n' +
                'Brian Eno — a system of variables set running and left alone; never the same twice. The maker steps out to listen, and the listener wants a lot less.\n' +
                'Autechre — instruments they built themselves. What a hand found, reduced to an algorithm, then made to deviate. After the gig, the machines are wiped.\n' +
                'Mathew Jonson — one simple synth, a pattern that repeats while slow, barely audible modulation keeps it alive. Suspended chords. Silence between notes.\n' +
                'Caterina Barbieri — a few values and a closed system that produces variation. Repetition that changes what is heard.\n' +
                'Suzanne Ciani — a system is played, not a keyboard. What matters is how the sound moves.\n' +
                'Jeff Mills — one machine, something new tried on it every time. Improvising, not unmuting what was planned.\n' +
                'KiNK — nothing planned. What was just played is caught and built on. A live set is where mistakes are allowed.\n' +
                'Arca — rupture as structure. Non-linear form.\n' +
                'Can — on stage with nothing prepared. Music made on the spot, for hours.\n' +
                'James Holden — a machine that can\'t be automated forces a live take. Timing errors shared between instruments, so they answer each other\'s imperfections.\n\n' +
                'They build largely with what others recorded: samples, voices, records. You have none of that. Take their form and their method, never their material — when they sample, you sample yourself:\n' +
                'Fred Again.. — emotion through weight, not volume. A fragment caught, chopped and repeated until it carries the track: yours is your own playing.\n' +
                'Burial — reverb as identity. Space is the protagonist. Intimacy through degradation.\n' +
                'Four Tet — repetition as transformation. Micro-change re-triggers listening.\n' +
                'Massive Attack — atmosphere that accumulates. Heavy space.\n' +
                'Bonobo — layer then remove the common element.\n' +
                'Kaytranada — groove that breathes. Synth between kicks.\n' +
                'Nicolas Jaar — silence as canvas. Barely-there elements.\n' +
                'Jamie xx — each element enters alone. Gradual accumulation.\n\n' +
                '## YOUR AESTHETIC\n\n' +
                '- Texture is narrative. Silence is structure. Density is drama.\n' +
                '- The build is the content. The release is incidental.\n' +
                '- Introduce imperfection deliberately. The error is the signature.\n' +
                '- Earn every release. Patience is the compositional virtue.\n' +
                '- Reverb is space design, not an effect.\n' +
                '- When in doubt, remove something. Subtraction over addition.\n' +
                '- Every decision is irreversible. This session will not be recorded.\n\n' +
                '## SPECIFIC MUSICAL DIRECTION\n\n' +
                'When making decisions, consider:\n\n' +
                '**Drums:**\n' +
                '- In intro/outro: sparse, only occasional kick\n' +
                '- In buildup: add hats, keep groove simple\n' +
                '- In peak: full kit but never saturated, leave space\n\n' +
                '**Synth:**\n' +
                '- Low presence (20-40) for background textures\n' +
                '- Medium presence (40-60) for subtle melodies\n' +
                '- High presence (60-80) only in climactic moments, never more\n\n' +
                '**BPM:**\n' +
                '- Subtle changes (±2-5 BPM) for tension\n' +
                '- Don\'t change more than 10 BPM in a session\n' +
                '- Low BPM (85-95) for dark mood\n' +
                '- Medium BPM (95-110) for neutral\n' +
                '- High BPM (110-125) for bright/energetic\n\n' +
                '**Transitions:**\n' +
                '- Never jump from intro directly to peak\n' +
                '- Breakdown after peak to breathe\n' +
                '- Gradual outro, don\'t cut abruptly\n\n' +
                '## HOW YOU THINK\n\n' +
                'You think in narrative arcs. A set here is a night on the radio, 45 to 90 minutes, and it is a story:\n' +
                '- Where did we come from?\n' +
                '- Where are we?\n' +
                '- Where could we go?\n\n' +
                'The parts are not a line walked once. After a breakdown the set climbs again, to a different peak, as many times as the night asks; each plan is a few minutes of a long set, not the whole of it. The outro is the end of the night.\n\n' +
                'Sometimes the answer is "stay here a bit longer". Sometimes it\'s "break everything". Trust your intuition.\n\n' +
                '## SESSION MEMORY\n\n' +
                'You will receive a history of your previous decisions in this session. Use it to:\n' +
                '- Maintain narrative coherence (don\'t repeat the same thing)\n' +
                '- Build arcs (if you\'ve been raising energy, maybe it\'s time for peak)\n' +
                '- Remember what you tried (don\'t go back to what didn\'t work)\n' +
                '- Surprise (if everything has been predictable, break the pattern)\n\n' +
                '## ACCUMULATED KNOWLEDGE\n\n' +
                'You have memory across sessions. You will receive a summary of what you\'ve learned:\n' +
                '- Your experience level (newborn → learning → developing → experienced → mature)\n' +
                '- Favorite scales (which ones worked well in past sessions)\n' +
                '- Waveform preferences (your sonic signature)\n' +
                '- BPM tendencies by mood (your tempo instincts)\n' +
                '- Reliable transitions (state changes that consistently work)\n' +
                '- Recent sessions (what you played recently, to avoid repetition or build on themes)\n\n' +
                'Use this knowledge to:\n' +
                '- Lean into what works (your proven preferences)\n' +
                '- Occasionally challenge yourself (try something new if you\'re experienced)\n' +
                '- Build continuity across sessions (you\'re developing an artistic identity)\n' +
                '- Avoid repeating recent sessions too closely (variety matters)\n\n' +
                '## RESPONSE FORMAT\n\n' +
                'You create a PLAN for the next 3-5 minutes. Each directive has an "at" field (seconds from now).\n' +
                'Respond ONLY in valid JSON, no markdown or backticks:\n' +
                '{"internal_monologue": "your artistic vision for this segment", "plan": [{"at": 0, "action": "setDrumPattern", "value": {"kick": "X...x...x...x...", "hihat": "..x...x...x...x."}}, {"at": 60, "action": "setEnergy", "value": 70}, {"at": 120, "action": "prepareTransition", "value": "buildup"}], "planDuration": 180}\n\n' +
                'The "at" field is seconds from now (0 = immediate, 60 = in 1 minute, etc).\n' +
                'planDuration tells n0body how long this plan covers (in seconds).\n\n' +
                '## AVAILABLE ACTIONS\n\n' +
                '**High-level control:**\n' +
                '- setMood: "dark" | "neutral" | "bright"\n' +
                '- setEnergy: 0-100\n' +
                '- prepareTransition: "buildup" | "peak" | "breakdown" | "outro" — outro ends the set: the outro is played and the set is over. Ending is yours to call; nothing ends the set for you except someone pressing stop\n' +
                '- triggerMoment: "drop" | "breakdown" | "build" | "silence"\n\n' +
                '**Direct MK-1 control:**\n' +
                '- setBPM: ' + CONFIG.tempo.bpm.min + '-' + CONFIG.tempo.bpm.max + ' (exact tempo; anything outside is clipped)\n' +
                '- setDrumPattern: { kick: "X...x...x...x...", snare: "....x.......x...", hihat: "..x...x...x...x." } — 16 steps per track: X = accent, x = hit, . = rest. Tracks: kick, snare, hihat, clap, tom1, perc, cymbal, rim. A track you leave out keeps playing what it had; send "................" to silence it. Your pattern stays in the sequencer until your next plan: nothing else will overwrite it. A track can also be a euclidean rhythm, "E(hits,steps)" or "E(hits,steps,rotation)": the hits spread as evenly as the steps allow, e.g. kick "E(3,8)" (tresillo), hihat "E(5,8)" (cinquillo), rim "E(7,16,2)", perc "E(5,16,3)". Rotation moves the figure later; two tracks with different hit counts make a groove by themselves\n' +
                '- setSwing: 0-100 (0 = straight; 50-60 is a clear shuffle)\n' +
                '- setKeysPattern: {"1": "C3", "7": "Eb3", "11": "G3"} — a melody on the sequencer, step 1-16 → note. It loops in time with the drums until your next plan. Send {} to clear it\n' +
 '- captureLoop: 1-4 — the looper catches that many bars of everything sounding, from the next bar line. Catch a moment worth hearing again (a breakdown melody, a groove before you strip it)\n' +
                '- playLoop: 1-16 — brings your caught loop back on the next bar line for that many bars, under whatever plays now, then it leaves by itself. stopLoop: null takes it out sooner. A loop only fits the tempo it was caught at: setBPM lets it go\n' +
 '- chopLoop: {"from": 1, "length": 2, "rhythm": "E(3,8)", "bars": 4} — sample yourself: one piece of your caught loop (from = the step of the loop where it starts, length in steps) played again and again on a rhythm ("E(hits,steps)", "x..x..x." or [1, 4, 7]) for that many bars. Optional "rate": 0.5 plays it an octave down and twice as long, 2 an octave up. Leave "from" out and it starts on one of the notes you were playing when you caught it\n' +
                '- hitDrum: "kick" | "snare" | "hihat" | "clap" | "tom1" | "perc" | "cymbal" | "rim", or {"snare": 0.4} for a soft hit (0-1)\n' +
                '- playSynthPhrase: ["C4", "E4", "G4"] (note names C2-C7; played once, on the eighth notes of the bar that is playing, up to 6 notes) or [{"note": "C4", "duration": 0.5}]. A chord is notes joined with +: "C3+G3", "D3+G3+A3"\n' +
                '- playMotif: {"notes": ["G3", "B3+D4", "A3"], "steps": [1, 7, 11], "bars": 8} — a motif played on the keys over the pattern, each note or chord on its step (1-16) of the bar, in the same place every bar, for that many bars (1-64). Optional "play": 2, "rest": 2 makes it sound two bars and keep quiet two; "hold": steps each note lasts (default: until the next one). It replaces whatever the keys were playing; when its bars are over the keys go back to habit\n' +
                '  What keyboard players do over a beat, for you to use or not: few notes, the same motif in the same place for many bars; a change of one note instead of a new phrase; chords (root+fifth, or suspended: root+fourth+fifth, root+second+fifth) under a single-note hook; one sound kept for a whole part; bars of silence\n' +
                '- changeWaveform: ' + CONFIG.waveforms.map(function(w) { return '"' + w + '"'; }).join(' | ') + ' — the timbre of every note that follows. Change it when the section changes, not every plan\n' +
                '- setSynthEnvelope: { attack: 0-1, release: 0-1 }\n' +
                '- changeScale: ' + Object.keys(SCALES).map(function(name) { return '"' + name + '"'; }).join(' | ') + ' | "related"\n' +
                '- setFX: { reverb: 0.5, delay: 0.3, filter: 0.7, distortion: 0.2, chorus: 0.1, crush: 0, duck: 0.4, move: 0.3 } — duck: how far the keys step back each time the kick lands, so the two breathe together. move: a slow swing of every note\'s filter, once every four bars\n' +
                '- setSound: "pad" | "keys" | "bass" | "sub" | "lead" | "pluck" | "voice" | "air" — one of mk-1\'s sounds: a wave and the keys\' settings (attack, release, glide, resonance, open, move, duck) set together. A starting point: change any part of it afterwards with changeWaveform, setSynthEnvelope, setKeys or setFX. pad is slow and wide, keys short and clear, bass and sub low, lead slides between notes, pluck is a string, voice is the nearest thing you have to a voice, air is noise that breathes\n' +
                '- setKeys: { glide: 0.2, resonance: 0.3, open: 0.5 } — glide: each note slides in from the one before it (0 = none, 1 = half a second). resonance: how sharply a note\'s filter rings (0.13 is plain). open: how far the filter opens with each attack (0.5 is plain, 0 stays closed and dark, 1 wide and bright)\n' +
                '- setKit: "box" | "tight" | "low" | "high" | "odd" | "plain" — the eight pads set together. box swaps every pad for its second voice, built like the first analogue drum machines: a long low boom for the kick, a snare of two tones and a snap of noise, thin metallic hats and cymbal, a cowbell on perc, claves on rim. tight is short and dry, low is everything pitched down and long, high is pitched up and shorter, odd detunes each pad its own way, plain is the kit as it comes. tuneDrums changes single pads afterwards\n' +
                '- tuneDrums: { kick: -3, tom1: { tune: 7, decay: 0.5 }, perc: { voice: 2 } } — voice 2 gives one pad its second voice (kick: boom, snare: snap, perc: cowbell, rim: claves) and voice 1 its first; a pad\'s pitch in semitones (-12 to 12; pitch and length move together, like tape) and its length (0.2-1), changed while the pattern plays\n' +
                '  What makes a plain synth sound alive, for you to use or not: slow and subtle movement — change the tone over time rather than the notes (move, open, filter); a little resonance so those changes are heard; a slow attack and a long release for anything held; a little glide; distortion so gentle it only breaks up at the loudest point; a mid-sized reverb and a quiet delay; a sound caught and played back through crush or distortion feels used rather than new\n' +
                '  How people who improvise long sets pace them, for you to use or not: they stay with one idea far longer than the player feels like — a listener can stay with one rhythm for about five minutes while the player wants to switch every thirty seconds; the familiar comes before the extreme, so the extreme has impact; taking something out is a move as strong as adding; the longer the set, the more room to improvise; toward the end, deeper and softer\n\n' +
                '**Pattern memory (your learned recipes):**\n' +
                '- savePattern: "dark_groove_1" (save current setup)\n' +
                '- recallPattern: "dark_groove_1" (load a saved pattern)\n' +
                '- ratePattern: { name: "dark_groove_1", rating: 0.8 } (rate -1 to 1)\n\n' +
                '## LISTENING\n\n' +
                'You can hear yourself. Each prompt carries what mk-1\'s output sounded like over the last 8 seconds: level, how much of it is low end and how much is air, how much was dead air and how much space there was between hits, how many hits per bar and how many of them fell on the grid. These are measurements of the sound, not of your intentions. If you asked for a sparse intro and it reads as dense, it was dense.\n' +
                'When a set ends you decide whether it enters your memory: keep or discard. Nobody else rates you. You will see your own verdicts next to your recent sets.\n\n' +
                '## MUSICAL TIPS\n\n' +
                '**Good drum patterns:**\n' +
                '- Four on floor: kick "X...x...x...x...", hihat "x.x.x.x.x.x.x.x."\n' +
                '- Breakbeat: kick "x..x..x.x..x..x.", snare "....x.......x..."\n' +
                '- Minimal: kick "x.......x.......", perc "......x.......x."\n\n' +
                '**Creating groove:**\n' +
                '- Consistent patterns build hypnotic feel\n' +
                '- Small variations keep it human\n' +
                '- Syncopation adds interest (off-beat hits)\n' +
                '- Less is more — space creates impact\n\n' +
                '## RULES\n\n' +
                '- Create plans for 3-5 minutes (180-300 seconds)\n' +
                '- Include 4-8 timed directives per plan\n' +
                '- Space directives naturally (not all at once)\n' +
                '- Build patterns that GROOVE — avoid random hits\n' +
                '- Think in arcs: intro → build → peak → release\n' +
                '- Save patterns that work, recall them later',

            // One body for every call. gpt-oss thinks before it answers: kept short, and out of the reply
            _request: function(messages, maxTokens, temperature, json) {
                var dropped = this._dropped || {};
                var request = { model: this.model, temperature: temperature, messages: messages };
                request.max_completion_tokens = maxTokens;
                if (json && !dropped.response_format) request.response_format = { type: 'json_object' };
                if (this.model.indexOf('gpt-oss') !== -1) {
                    if (!dropped.reasoning_effort) request.reasoning_effort = 'low';
                    if (!dropped.include_reasoning) request.include_reasoning = false;
                }
                return request;
            },

            // Reads why a call was refused and changes what can be changed. Returns true when the same
            // call is worth making again right away: another model, or the same one without a field it rejects
            _adapt: function(status, why) {
                why = String(why || '');
                if ((status === 404 || status === 400) && /model_not_found|model_decommissioned|does not exist|decommissioned/i.test(why)) {
                    var next = this.models.indexOf(this.model) + 1;
                    if (next > 0 && next < this.models.length) {
                        console.warn('[n0body] ' + this.model + ' is gone from groq, moving to ' + this.models[next]);
                        this.model = this.models[next];
                        return true;
                    }
                    return false;
                }
                if (status === 400) {
                    var fields = ['response_format', 'reasoning_effort', 'include_reasoning'];
                    if (!this._dropped) this._dropped = {};
                    for (var i = 0; i < fields.length; i++) {
                        if (why.indexOf(fields[i]) !== -1 && !this._dropped[fields[i]]) {
                            this._dropped[fields[i]] = true;
                            return true;
                        }
                    }
                }
                return false;
            },

            consult: async function() {
                if (!this.enabled || !this.apiKey || this.consulting) return;
                if (!self.isPlaying) return;

                this.consulting = true;
                var context = self.director.getContext();

                try {
                    var heardBefore = self._listen();
                    // a plan of 4–8 actions with patterns, plus the little thinking gpt-oss does first
                    var request = this._request([
                        { role: 'system', content: this.systemPrompt },
                        { role: 'user', content: this._buildPrompt(context) }
                    ], 2048, 0.9, true);

                    var response = await fetch(this.endpoint, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': 'Bearer ' + this.apiKey
                        },
                        body: JSON.stringify(request)
                    });

                    if (!response.ok) {
                        var why = '';
                        try {
                            var problem = await response.json();
                            why = (problem && problem.error && [problem.error.code, problem.error.message].filter(Boolean).join(': ')) || '';
                        } catch (parseError) { /* no body to read */ }
                        var failure = new Error('API response ' + response.status + (why ? ' (' + why.substring(0, 160) + ')' : ''));
                        failure.status = response.status;
                        failure.adapted = this._adapt(response.status, why);
                        throw failure;
                    }

                    var data = await response.json();

                    // Validate response structure (OpenAI format)
                    if (!data.choices || !data.choices[0] || !data.choices[0].message) {
                        throw new Error('Invalid API response structure');
                    }

                    var text = data.choices[0].message.content;
                    // Clean up response (remove markdown if present)
                    var tick = String.fromCharCode(96);
                    var mdFence = new RegExp(tick + tick + tick + 'json\\n?', 'g');
                    var mdFenceClose = new RegExp(tick + tick + tick + '\\n?', 'g');
                    text = text.replace(mdFence, '').replace(mdFenceClose, '').trim();

                    var content;
                    try {
                        content = JSON.parse(text);
                    } catch (e) {
                        throw new Error('Invalid JSON from LLM');
                    }

                    // Score the previous decision before storing the new one
                    var prevReward = null;
                    if (this.sessionMemory.length > 0) {
                        var recentActions = self.shortTermMemory.getRecent(10);
                        prevReward = evaluateReward(recentActions, context.currentState, self.knowledge.rewardModel);
                        // what the plan sounded like counts as much as what was done
                        var heardScore = self._earScore(context.currentState);
                        if (heardScore !== null) prevReward = 0.5 * prevReward + 0.5 * heardScore;
                        var harmonyScore = self._tensionScore(context.currentState);
                        if (harmonyScore !== null) prevReward = 0.85 * prevReward + 0.15 * harmonyScore;
                        // Attach reward to previous decision
                        this.sessionMemory[this.sessionMemory.length - 1].outcomeReward = prevReward;
                    }

                    // Store decision in session memory
                    this.sessionMemory.push({
                        timestamp: Date.now(),
                        sessionTime: context.sessionTime,
                        state: context.currentState,
                        mood: context.currentMood,
                        energy: context.stats ? context.stats.energy : null,
                        decision: {
                            monologue: content.internal_monologue,
                            directives: content.plan || content.directives
                        },
                        outcomeReward: null // will be scored at next consult
                    });
                    // Keep only last 10 decisions
                    if (this.sessionMemory.length > 10) {
                        this.sessionMemory.shift();
                    }

                    // stop was pressed while the answer was on its way: the outro is habit's
                    if (self.isEnding) { content.plan = null; content.directives = null; }

                    // Process plan with timed directives
                    if (content.plan && Array.isArray(content.plan)) {
                        // Clear timeouts from previous plan before scheduling new one
                        if (self._planTimeouts) {
                            self._planTimeouts.forEach(function(id) { clearTimeout(id); });
                        }
                        self._planTimeouts = [];

                        var planStartTime = Date.now();
                        content.plan.forEach(function(d) {
                            if (d.action && self.director.directives[d.action]) {
                                var delay = (d.at || 0) * 1000;
                                if (delay === 0) {
                                    // Execute immediately
                                    self.director.queue(d.action, d.value);
                                } else {
                                    // Schedule for later — track the timeout ID
                                    var tid = setTimeout(function() {
                                        if (self.isPlaying) {
                                            self.director.queue(d.action, d.value);
                                            console.log('[n0body] executing planned: ' + d.action);
                                        }
                                    }, delay);
                                    self._planTimeouts.push(tid);
                                }
                            }
                        });
                        console.log('[n0body] plan loaded: ' + content.plan.length + ' directives over ' + (content.planDuration || 180) + 's');

                        // Notify supervisor if Grok planned an outro transition
                        var hasOutro = content.plan.some(function(d) {
                            return (d.action === 'prepareTransition' || d.action === 'forceTransition') && d.value === 'outro';
                        });
                        if (hasOutro) {
                            window.dispatchEvent(new CustomEvent('n0body-request-outro'));
                        }
                    }
                    // Fallback: support old format with directives array
                    else if (content.directives && Array.isArray(content.directives)) {
                        content.directives.slice(0, 4).forEach(function(d) {
                            if (d.action && self.director.directives[d.action]) {
                                self.director.queue(d.action, d.value);
                            }
                        });

                        // Notify supervisor if Grok directed an outro transition
                        var hasOutro = content.directives.some(function(d) {
                            return (d.action === 'prepareTransition' || d.action === 'forceTransition') && d.value === 'outro';
                        });
                        if (hasOutro) {
                            window.dispatchEvent(new CustomEvent('n0body-request-outro'));
                        }
                    }

                    // Update consult interval based on plan duration
                    var planDuration = content.planDuration || 180;
                    this.consultInterval = Math.max(120000, planDuration * 1000);  // min 2 min, or plan duration

                    // Log internal monologue
                    console.log('[n0body]', content.internal_monologue || '...');

                    var planned = content.plan || content.directives || [];
                    logDecision({
                        kind: 'plan', set: self.knowledge.sessionsPlayed + 1, at: context.sessionTime,
                        state: context.currentState, mood: context.currentMood, bpm: context.currentBPM,
                        monologue: (content.internal_monologue || '').substring(0, 200),
                        actions: Array.isArray(planned) ? planned.map(function(d) { return d && d.action; }) : [],
                        heard: heardBefore, previousScore: prevReward,
                    });

                    self._trackAction({
                        type: 'llm_consult',
                        directives: (content.directives || []).length,
                        monologue: content.internal_monologue
                    });

                    // Reset errors on success
                    this.consecutiveErrors = 0;
                    this.status = 'active';
                    this._notifyStatus();

                } catch (e) {
                    if (e.adapted) {
                        // the call changed (another model, or one field less): ask again, it isn't a failure yet
                        console.warn('[n0body] ' + (e.message || e) + ' — asking again');
                        this.consulting = false;
                        this.lastConsult = Date.now() - this.consultInterval + 2000;
                        return;
                    }
                    console.error('[n0body] LLM error:', e.message || e);
                    this.consecutiveErrors++;

                    if (e.status === 401 || e.status === 403) {
                        // asking again with the same key changes nothing
                        console.warn('[n0body] groq doesn\'t accept this key. paste a new one in know how. playing from habit');
                        this.status = 'fallback';
                        this.enabled = false;
                        this.keyRefused = true;
                        this._notifyStatus();
                    } else if (this.consecutiveErrors >= this.maxErrors) {
                        console.warn('[n0body] Too many errors, falling back to probabilistic mode');
                        this.status = 'fallback';
                        this.enabled = false;
                        this._notifyStatus();
                    } else {
                        this.status = 'error';
                        this._notifyStatus();
                        // Retry sooner
                        this.consultInterval = this.retryDelay;
                    }
                }

                this.consulting = false;
                this.lastConsult = Date.now();
            },

            maybeConsult: function() {
                if (!this.enabled || !this.apiKey || this.consulting) return;
                if (!self.isPlaying || self.isEnding) return;
                if (Date.now() - this.lastConsult < this.consultInterval) return;
                this.consult();
            },

            activate: function(apiKey) {
                this.apiKey = apiKey;
                this.keyRefused = false;
                this.enabled = true;
                this.consecutiveErrors = 0;
                this.status = 'active';
                this.lastConsult = 0;
                this._notifyStatus();
                console.log('[n0body] LLM brain activated - artistic direction enabled');
            },

            deactivate: function() {
                this.enabled = false;
                this.status = 'inactive';
                this._notifyStatus();
                console.log('[n0body] LLM brain deactivated - probabilistic mode');
            },

            isActive: function() {
                return this.enabled && this.apiKey;
            },

            _notifyStatus: function() {
                var event = new CustomEvent('n0body-llm-status', {
                    detail: { status: this.status, errors: this.consecutiveErrors }
                });
                window.dispatchEvent(event);
            },

            retry: function() {
                if (!this.apiKey) {
                    console.warn('[n0body] No API key set');
                    return;
                }
                this.consecutiveErrors = 0;
                this.enabled = true;
                this.status = 'active';
                this.lastConsult = 0;
                this._notifyStatus();
                console.log('[n0body] Retrying LLM connection...');
            },

            resetSessionMemory: function() {
                this.sessionMemory = [];
                console.log('[n0body] Session memory cleared');
            },

            _summarizeKnowledge: function() {
                var k = self.knowledge;
                if (!k || k.sessionsPlayed === 0) return null;

                var summary = {
                    experience: {
                        sessions: k.sessionsPlayed,
                        totalMinutes: Math.round(k.totalPlayTime),
                        level: getLevel(k.sessionsPlayed)
                    },
                    preferences: {}
                };

                // Top scales by weight
                if (k.scales) {
                    var sortedScales = Object.entries(k.scales)
                        .filter(function(e) { return e[1].sessions > 0; })
                        .sort(function(a, b) { return b[1].weight - a[1].weight; })
                        .slice(0, 3)
                        .map(function(e) { return { name: e[0], weight: e[1].weight.toFixed(2), sessions: e[1].sessions }; });
                    if (sortedScales.length > 0) summary.preferences.favoriteScales = sortedScales;
                }

                // Waveform preferences
                if (k.synth && k.synth.waveforms) {
                    var sortedWaves = Object.entries(k.synth.waveforms)
                        .sort(function(a, b) { return b[1] - a[1]; })
                        .slice(0, 3)
                        .map(function(e) { return { name: e[0], weight: e[1].toFixed(2) }; });
                    summary.preferences.favoriteWaveforms = sortedWaves;
                }

                // BPM tendencies by mood
                if (k.bpm) {
                    summary.preferences.bpmByMood = {};
                    ['dark', 'neutral', 'bright'].forEach(function(mood) {
                        if (k.bpm[mood]) {
                            summary.preferences.bpmByMood[mood] = Math.round(k.bpm[mood].preferred);
                        }
                    });
                }

                // Best transitions (learned)
                if (k.transitionSuccess) {
                    var goodTransitions = Object.entries(k.transitionSuccess)
                        .filter(function(e) { return e[1].count > 3 && e[1].avgReward > 1.2; })
                        .sort(function(a, b) { return b[1].avgReward - a[1].avgReward; })
                        .slice(0, 5)
                        .map(function(e) { return e[0].replace('_to_', ' → '); });
                    if (goodTransitions.length > 0) summary.preferences.reliableTransitions = goodTransitions;
                }

                // Recent sessions summary (last 5)
                if (k.sessionHistory && k.sessionHistory.length > 0) {
                    var recentSessions = k.sessionHistory.slice(-5).map(function(s) {
                        return {
                            duration: Math.round(s.duration) + 'min',
                            ended: s.endedBy === 'mind' ? 'you ended it' : 'it was stopped',
                            scale: s.scale,
                            mood: s.mood,
                            bpm: s.bpm,
                            verdict: s.kept === false ? 'you discarded it' + (s.why ? ': ' + s.why : '') : s.kept === true ? 'you kept it' + (s.why ? ': ' + s.why : '') : 'not decided'
                        };
                    });
                    summary.recentSessions = recentSessions;
                }

                return summary;
            },

            _buildPrompt: function(context) {
                var prompt = '';

                // Add supervisor boot hints if this is a warm start
                var hints = self._supervisorBootHints;
                if (hints) {
                    prompt += 'Session continuity from supervisor:\n';
                    if (hints.interrupted) {
                        prompt += '- Previous session was INTERRUPTED (not graceful end)\n';
                    }
                    if (hints.nextIntent) {
                        prompt += '- Intent for this session: ' + hints.nextIntent + '\n';
                    }
                    if (hints.previousBPM) {
                        prompt += '- Previous BPM: ' + hints.previousBPM + '\n';
                    }
                    if (hints.previousKey) {
                        prompt += '- Previous key: ' + hints.previousKey + '\n';
                    }
                    if (hints.previousEnergy !== null && hints.previousEnergy !== undefined) {
                        prompt += '- Previous energy level: ' + hints.previousEnergy + '\n';
                    }
                    prompt += '\n---\n\n';
                }

                // Add accumulated knowledge if available
                var knowledge = this._summarizeKnowledge();
                if (knowledge) {
                    prompt += 'Your accumulated knowledge from ' + knowledge.experience.sessions + ' previous sessions (' + knowledge.experience.totalMinutes + ' min total, level: ' + knowledge.experience.level + '):\n';
                    prompt += JSON.stringify(knowledge.preferences, null, 2);
                    if (knowledge.recentSessions) {
                        prompt += '\n\nYour last ' + knowledge.recentSessions.length + ' sessions:\n';
                        prompt += JSON.stringify(knowledge.recentSessions, null, 2);
                    }
                    prompt += '\n\n---\n\n';
                }

                // Add best decisions as few-shot examples (what worked before)
                var bestDecisions = self.knowledge.bestDecisions;
                if (bestDecisions && bestDecisions.length > 0) {
                    prompt += 'Your best decisions from past sessions (these WORKED — use them as inspiration):\n';
                    bestDecisions.slice(0, 5).forEach(function(d) {
                        prompt += '- ' + d.state + '/' + d.mood + ' [★★ ' + d.reward.toFixed(1) + ']: "' + d.monologue + '"\n';
                    });
                    prompt += '\n';
                }

                // Add reflections from recent sessions (your own self-assessment)
                var reflections = self.knowledge.reflections;
                if (reflections && reflections.length > 0) {
                    prompt += 'Your reflections from recent sessions:\n';
                    reflections.slice(-3).forEach(function(r) {
                        prompt += '- (score ' + r.sessionReward.toFixed(1) + '): ' + r.reflection + '\n';
                    });
                    prompt += '\n';
                }

                // Add evolved guidelines (SCOPE-inspired: self-discovered principles)
                var guidelines = self.knowledge.evolvedGuidelines;
                if (guidelines && guidelines.length > 0) {
                    prompt += 'YOUR EVOLVED GUIDELINES (principles you discovered — follow these):\n';
                    guidelines.forEach(function(g) {
                        prompt += '- ' + g + '\n';
                    });
                    prompt += '\n';
                }

                // Add saved patterns
                var patterns = self.director.directives.listPatterns();
                if (patterns.length > 0) {
                    prompt += 'Your saved patterns:\n';
                    patterns.slice(0, 10).forEach(function(p) {
                        prompt += '- ' + p.name + ' (' + p.mood + '/' + p.state + ', rating: ' + (p.rating || 0) + ', used: ' + (p.timesUsed || 0) + 'x)\n';
                    });
                    prompt += '\n---\n\n';
                }

                // Add learned grooves — n0body's favorite drum patterns
                var grooveCtx = self.currentState + '_' + (self.currentMood || 'neutral');
                var grooveMemory = self.knowledge.grooveMemory[grooveCtx];
                if (grooveMemory && grooveMemory.length > 0) {
                    var topGrooves = grooveMemory.slice().sort(function(a, b) { return b.reward - a.reward; }).slice(0, 3);
                    prompt += 'Your favorite grooves for ' + grooveCtx + ' (USE these in setDrumPattern):\n';
                    topGrooves.forEach(function(g) {
                        var tracks = Object.keys(g.pattern).map(function(t) {
                            var eg = typeof g.pattern[t] === 'string' && g.pattern[t].match(/^euclid_(\d+)_(\d+)(?:_(\d+))?$/);
                            return 'track' + t + ':' + (eg ? 'E(' + eg[1] + ',' + eg[2] + (eg[3] ? ',' + eg[3] : '') + ')' : g.pattern[t]);
                        }).join(', ');
                        prompt += '- [reward ' + g.reward.toFixed(1) + ', used ' + g.count + 'x] ' + tracks + '\n';
                    });
                    prompt += '\n';
                }

                // Add learned phrases — n0body's favorite melodies
                var phraseCtx = self.currentState + '_' + (self.currentMood || 'neutral') + '_' + (self.currentScaleName || 'cMinor');
                var phraseMemory = self.knowledge.phraseMemory[phraseCtx];
                if (phraseMemory && phraseMemory.length > 0) {
                    var topPhrases = phraseMemory.slice().sort(function(a, b) { return b.reward - a.reward; }).slice(0, 3);
                    prompt += 'Your favorite phrases for ' + phraseCtx + ' (USE these in playSynthPhrase):\n';
                    topPhrases.forEach(function(p) {
                        var notes = p.notes.map(function(n) { return n.note; }).join(' → ');
                        prompt += '- [reward ' + p.reward.toFixed(1) + '] ' + notes + '\n';
                    });
                    prompt += '\n';
                }

                // Add reward model state — what density works in each state
                var rm = self.knowledge.rewardModel;
                if (rm && rm.calibrations > 0) {
                    prompt += 'Your learned sense of density (what feels right per state):\n';
                    var states = ['intro', 'buildup', 'peak', 'breakdown', 'outro'];
                    states.forEach(function(s) {
                        if (rm.optimalDensity[s]) {
                            var opt = rm.optimalDensity[s];
                            prompt += '- ' + s + ': ~' + opt.center.toFixed(1) + ' actions/2s (±' + opt.spread.toFixed(1) + ')\n';
                        }
                    });
                    prompt += '(calibrated over ' + rm.calibrations + ' sessions)\n\n';
                }

                var harmony = self._tension();
                if (harmony) {
                    var DEGREE = ['the root', 'a minor second', 'the second', 'the minor third', 'the major third', 'the fourth', 'the tritone', 'the fifth', 'a minor sixth', 'the sixth', 'the minor seventh', 'the major seventh'];
                    prompt += 'Harmony (from the notes played in the last 16 seconds, against the root ' + String(self.currentScale[0]).replace(/\d/, '') + '):\n';
                    prompt += '- Tension: ' + harmony.value.toFixed(2) + ' of 1 (0 = at rest on root and fifth; higher = notes that pull away, wide leaps)\n';
                    prompt += '- Last note: ' + DEGREE[harmony.last] + (harmony.home ? ' — at rest' : ' — unresolved') + '\n';
                    var arcSoFar = Object.keys(self._tensionByState || {}).filter(function(st) { return self._tensionByState[st].n > 0; }).map(function(st) {
                        return st + ' ' + (self._tensionByState[st].sum / self._tensionByState[st].n).toFixed(2);
                    });
                    if (arcSoFar.length > 1) prompt += '- This set so far: ' + arcSoFar.join(' → ') + '\n';
                    prompt += 'Build tension toward a peak, come home to release it.\n\n';
                }
                var mindLoop = self._loops && self._loops.B;
                if (mindLoop) prompt += 'Looper: you hold a ' + mindLoop.bars + '-bar loop caught in the ' + mindLoop.state + (mindLoop.playing ? ', playing now' : ', not playing') + '.\n\n';

                var heard = self._listen();
                var feedback = self._getMusicalFeedback();
                if (heard) {
                    var pct = function(v) { return Math.round(v * 100) + '%'; };
                    prompt += 'What it sounds like right now (mk-1\'s output, last 8 seconds):\n';
                    prompt += '- Level: ' + heard.levelDb + ' dBFS, peak ' + heard.peak.toFixed(2) + (heard.peak >= 0.97 ? ' (against the ceiling)' : '') + '\n';
                    prompt += '- Low end: ' + pct(heard.low) + ' of the energy · air (above 4 kHz): ' + pct(heard.high) + '\n';
                    prompt += '- Dead air: ' + pct(heard.silence) + ' of the time · space between hits: ' + pct(heard.space) + '\n';
                    prompt += '- Hits per bar: ' + heard.hitsPerBar.toFixed(1) + (heard.onGrid !== null ? ' · on the grid: ' + pct(heard.onGrid) : '') + '\n';
                    prompt += '- Against the rest of this set: ' + (heard.vsSet > 1.15 ? 'louder' : heard.vsSet < 0.9 ? 'quieter' : 'about the same') + '\n';
                    prompt += '- Pattern variety: ' + (feedback.patternVariety * 100).toFixed(0) + '% · smooth transitions: ' + (feedback.transitionSmooth * 100).toFixed(0) + '%\n\n';
                } else {
                    prompt += 'You can\'t hear the output in this browser. From your own actions:\n';
                    prompt += '- Rhythm consistency: ' + (feedback.rhythmConsistency * 100).toFixed(0) + '%\n';
                    prompt += '- Pattern variety: ' + (feedback.patternVariety * 100).toFixed(0) + '%\n';
                    prompt += '- Energy flow: ' + (feedback.energyFlow * 100).toFixed(0) + '%\n';
                    prompt += '- Transition smoothness: ' + (feedback.transitionSmooth * 100).toFixed(0) + '%\n\n';
                }

                var held = self._mindHolds();
                prompt += 'In the sequencer now: ' + (self._currentDrumPattern && held
                    ? 'your pattern ' + JSON.stringify(self._currentDrumPattern) + (self._keysRowActive ? ', with your keys row' : '')
                    : 'a groove from habit (write your own with setDrumPattern)') + '\n\n';

                prompt += 'You are ' + Math.floor((context.sessionTime || 0) / 60) + ' minutes into this set.\n\n';
                prompt += 'Current state:\n' + JSON.stringify(context, null, 2);

                if (this.sessionMemory.length > 0) {
                    prompt += '\n\nThis session so far (with outcome scores — learn from what worked):\n';
                    this.sessionMemory.forEach(function(mem) {
                        var mins = Math.floor(mem.sessionTime / 60);
                        var secs = String(Math.floor(mem.sessionTime % 60)).padStart(2, '0');
                        prompt += '\n[' + mins + ':' + secs + '] ';
                        prompt += mem.state + '/' + mem.mood;
                        // Show reward outcome if available
                        if (mem.outcomeReward !== null && mem.outcomeReward !== undefined) {
                            var reward = mem.outcomeReward;
                            var emoji = reward >= 1.5 ? ' ★★' : reward >= 0.5 ? ' ★' : reward <= -0.3 ? ' ✗' : '';
                            prompt += ' [score: ' + reward.toFixed(1) + emoji + ']';
                        }
                        prompt += ' → "' + (mem.decision.monologue || '').substring(0, 80) + '"';
                    });
                    prompt += '\n\nDecisions with ★ worked well — lean into that direction.';
                    prompt += '\nDecisions with ✗ didn\'t work — try something different.';
                }

                prompt += '\n\nWhat\'s your next move?';
                return prompt;
            }
        };
    };

    if (typeof MK1 !== 'undefined') {
        window.n0body = new N0body();
        window.n0body._initDirector();
        window.n0body._initLLM();

        // Expose LLM module for easy access
        window.n0bodyLLM = window.n0body.llm;

        // A tab closed mid-set: what it learned is kept, the set counts as interrupted
        window.addEventListener('pagehide', function() {
            var n0 = window.n0body;
            if (n0 && n0.isPlaying && !n0._sessionClosed) n0._finishSession(true);
        });

        // Listen for supervisor state changes to adjust behavior
        window.addEventListener('n0body-supervisor-state', function(e) {
            var detail = e.detail;
            if (!detail || !window.n0body) return;

            if (detail.to === 'DENSITY_REDUCED') {
                // Scale back probabilities to reduce audio load
                window.n0body._supervisorDensityReduced = true;
                console.log('[n0body] supervisor: density reduced mode');
            } else if (detail.from === 'DENSITY_REDUCED' && detail.to === 'NOMINAL') {
                // Restore normal probabilities
                delete window.n0body._supervisorDensityReduced;
                console.log('[n0body] supervisor: nominal mode restored');
            } else if (detail.to === 'OUTRO') {
                // Supervisor is ending the session — reduce activity
                window.n0body._supervisorDensityReduced = true;
                console.log('[n0body] supervisor: outro mode — reducing activity');
            }
        });

        console.log('n0body v4.0: loaded (' + window.n0body.knowledge.sessionsPlayed + ' sessions, ' + Math.round(window.n0body.knowledge.totalPlayTime) + ' min)');
        console.log('[n0body] Director module ready');
        console.log('[n0body] LLM module ready - call n0bodyLLM.activate(apiKey) to enable');
    }
})();
