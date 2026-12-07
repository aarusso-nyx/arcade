/**
 * Long Haul soundtrack: a continuous engine with automatic gears, phase-aware
 * ambience (wind/road, snow crunch, night crickets, fog muffling) and a small
 * original chiptune theme.
 *
 * The shared `core/audio` module only plays one-shot SFX, so this keeps its
 * own AudioContext. It is created lazily from a user gesture (`unlock()`), and
 * follows the arcade-wide mute flag via `setMuted()`.
 *
 * Pure helpers (`gearFor`, `noteFrequency`, `THEME`) are exported for tests.
 */
import type { LonghaulPhaseId } from '../../../core';

// ----- Pure helpers ----------------------------------------------------------

/** Upper speed bound (fraction of max) of each of the five gears. */
export const GEAR_TOPS = [0.16, 0.34, 0.54, 0.76, 1] as const;

export interface GearState {
  /** 1..5 */
  readonly gear: number;
  /** Normalised engine speed within the gear, 0..1. */
  readonly rpm: number;
}

export function gearFor(speedPct: number): GearState {
  const pct = Math.max(0, Math.min(1, speedPct));
  let lo = 0;
  for (let i = 0; i < GEAR_TOPS.length; i++) {
    const hi = GEAR_TOPS[i];
    if (pct <= hi || i === GEAR_TOPS.length - 1) {
      const within = (pct - lo) / (hi - lo);
      // Each gear starts around 30% rpm, so a shift is an audible drop.
      return { gear: i + 1, rpm: (i === 0 ? 0.12 : 0.3) + within * (i === 0 ? 0.83 : 0.65) };
    }
    lo = hi;
  }
  return { gear: 5, rpm: 0.95 };
}

const NOTE_INDEX: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** 'A4' -> 440 Hz; supports sharps ('F#3'). */
export function noteFrequency(note: string): number {
  const m = /^([A-G])(#?)(-?\d)$/.exec(note);
  if (!m) throw new Error(`bad note ${note}`);
  const midi = (Number(m[3]) + 1) * 12 + NOTE_INDEX[m[1]] + (m[2] ? 1 : 0);
  return 440 * Math.pow(2, (midi - 69) / 12);
}

type Step = string | null;

/**
 * "Overnight", an original 4-bar loop in A minor (i - VI - III - VII), in
 * eighth notes. `lead` and `bass` have the same number of steps.
 */
export const THEME: { readonly bpm: number; readonly lead: readonly Step[]; readonly bass: readonly Step[] } = {
  bpm: 132,
  lead: [
    'E5', null, 'A4', 'C5', 'E5', null, 'D5', 'C5',
    'C5', null, 'A4', 'F4', 'A4', 'C5', 'D5', null,
    'E5', null, 'G4', 'C5', 'E5', 'G5', 'E5', null,
    'D5', null, 'B4', 'G4', 'B4', 'D5', 'B4', 'A4',
  ],
  bass: [
    'A2', 'A3', 'A2', 'A3', 'A2', 'A3', 'E3', 'A3',
    'F2', 'F3', 'F2', 'F3', 'F2', 'F3', 'C3', 'F3',
    'C3', 'C4', 'C3', 'C4', 'C3', 'C4', 'G3', 'C4',
    'G2', 'G3', 'G2', 'G3', 'G2', 'G3', 'D3', 'B2',
  ],
};

// ----- Runtime ---------------------------------------------------------------

export type SoundtrackMode = 'title' | 'race' | 'paused' | 'over';

export interface SoundtrackFrame {
  readonly mode: SoundtrackMode;
  readonly speedPct: number;
  readonly offRoad: boolean;
  readonly phase: LonghaulPhaseId;
  /** Next phase and blend factor, for smooth ambience changes. */
  readonly nextPhase: LonghaulPhaseId;
  readonly blend: number;
}

export interface Soundtrack {
  /** Create/resume the AudioContext. Call from a user gesture. */
  unlock(): void;
  /** Push the current game state; call once per tick. Returns the gear. */
  update(frame: SoundtrackFrame): GearState;
  setMuted(muted: boolean): void;
  /** Silence everything while the tab is hidden. */
  suspend(): void;
  toggleMusic(): boolean;
  readonly musicOn: boolean;
  destroy(): void;
}

const MUSIC_KEY = 'arcade.longhaul.music';

function readMusicOn(): boolean {
  try {
    return localStorage.getItem(MUSIC_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function createSoundtrack(initiallyMuted: boolean): Soundtrack {
  let ctx: AudioContext | null = null;
  let muted = initiallyMuted;
  let musicOn = readMusicOn();
  let lastGear = 1;

  // Nodes, created on unlock.
  let master: GainNode | null = null;
  let engineA: OscillatorNode | null = null;
  let engineB: OscillatorNode | null = null;
  let engineFilter: BiquadFilterNode | null = null;
  let engineGain: GainNode | null = null;
  let windFilter: BiquadFilterNode | null = null;
  let windGain: GainNode | null = null;
  let crunchGain: GainNode | null = null;
  let envMuffle: BiquadFilterNode | null = null;
  let musicGain: GainNode | null = null;

  let nextStepTime = 0;
  let step = 0;
  let nextChirp = 0;

  const build = (c: AudioContext): void => {
    master = c.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(c.destination);

    // Engine: detuned saw + square sub through a lowpass that opens with rpm.
    engineFilter = c.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.Q.value = 4;
    engineGain = c.createGain();
    engineGain.gain.value = 0;
    engineA = c.createOscillator();
    engineA.type = 'sawtooth';
    engineB = c.createOscillator();
    engineB.type = 'square';
    engineA.connect(engineFilter);
    engineB.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    engineA.start();
    engineB.start();

    // Environment: looped noise -> bandpass (wind/road) and highpass (snow crunch),
    // both through a shared lowpass that closes in fog.
    const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (seed / 0x7fffffff) * 2 - 1;
    }
    const src = c.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    envMuffle = c.createBiquadFilter();
    envMuffle.type = 'lowpass';
    envMuffle.frequency.value = 6000;
    envMuffle.connect(master);
    windFilter = c.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.Q.value = 0.7;
    windGain = c.createGain();
    windGain.gain.value = 0;
    src.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(envMuffle);
    const crunch = c.createBiquadFilter();
    crunch.type = 'highpass';
    crunch.frequency.value = 2500;
    crunchGain = c.createGain();
    crunchGain.gain.value = 0;
    src.connect(crunch);
    crunch.connect(crunchGain);
    crunchGain.connect(envMuffle);
    src.start();

    musicGain = c.createGain();
    musicGain.gain.value = 0;
    musicGain.connect(master);
    nextStepTime = c.currentTime + 0.1;
  };

  const set = (p: AudioParam | undefined, v: number, c: AudioContext, tc = 0.05): void => {
    p?.setTargetAtTime(v, c.currentTime, tc);
  };

  const tone = (
    c: AudioContext,
    dest: AudioNode,
    freq: number,
    at: number,
    dur: number,
    type: OscillatorType,
    gain: number,
  ): void => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g);
    g.connect(dest);
    o.start(at);
    o.stop(at + dur + 0.02);
  };

  const scheduleMusic = (c: AudioContext, frame: SoundtrackFrame): void => {
    if (!musicGain) return;
    const stepDur = 60 / THEME.bpm / 2;
    if (nextStepTime < c.currentTime) nextStepTime = c.currentTime + 0.02;
    // Night and fog thin the arrangement to bass + a soft echo of the lead.
    const sparse = frame.phase === 'night' || frame.phase === 'fog';
    while (nextStepTime < c.currentTime + 0.15) {
      const i = step % THEME.lead.length;
      const lead = THEME.lead[i];
      const bass = THEME.bass[i];
      if (bass) tone(c, musicGain, noteFrequency(bass), nextStepTime, stepDur * 0.9, 'triangle', 0.5);
      if (lead && (!sparse || i % 4 === 0)) {
        tone(c, musicGain, noteFrequency(lead), nextStepTime, stepDur * (sparse ? 1.6 : 0.8), 'square', sparse ? 0.12 : 0.2);
      }
      nextStepTime += stepDur;
      step++;
    }
  };

  const crickets = (c: AudioContext, amount: number): void => {
    if (!envMuffle || amount < 0.05) return;
    if (c.currentTime < nextChirp) return;
    // A cricket "chirp" is three very short high sine pulses.
    for (let k = 0; k < 3; k++) {
      tone(c, envMuffle, 4300 + Math.random() * 300, c.currentTime + k * 0.045, 0.03, 'sine', 0.05 * amount);
    }
    nextChirp = c.currentTime + 0.35 + Math.random() * 0.9;
  };

  const phaseWeight = (frame: SoundtrackFrame, id: LonghaulPhaseId): number =>
    (frame.phase === id ? 1 - frame.blend : 0) + (frame.nextPhase === id ? frame.blend : 0);

  return {
    unlock(): void {
      if (!ctx) {
        type Win = typeof window & { webkitAudioContext?: typeof AudioContext };
        const Ctor = window.AudioContext ?? (window as Win).webkitAudioContext;
        if (!Ctor) return;
        try {
          ctx = new Ctor();
        } catch {
          return;
        }
        build(ctx);
      }
      if (ctx.state === 'suspended') void ctx.resume();
    },

    update(frame: SoundtrackFrame): GearState {
      const g = gearFor(frame.speedPct);
      const c = ctx;
      if (!c || !engineA || !engineB) return g;
      if (frame.mode === 'paused') {
        set(master?.gain, 0, c, 0.03);
        return g;
      }
      set(master?.gain, muted ? 0 : 0.5, c, 0.03);

      const racing = frame.mode === 'race';
      // Engine
      const rough = frame.offRoad ? Math.sin(c.currentTime * 70) * 6 : 0;
      const f = 38 + g.rpm * 120 + g.gear * 4 + rough;
      set(engineA.frequency, f, c, 0.04);
      set(engineB.frequency, f * 0.5 + 0.7, c, 0.04);
      set(engineFilter?.frequency, 300 + g.rpm * 1700 + frame.speedPct * 400, c);
      const engineLevel = racing || frame.mode === 'over' ? 0.05 + frame.speedPct * 0.05 : 0.025;
      set(engineGain?.gain, frame.mode === 'over' && frame.speedPct < 0.02 ? 0 : engineLevel, c, 0.1);
      if (racing && g.gear !== lastGear) {
        // Gear change: a quick dip in engine level.
        engineGain?.gain.setValueAtTime(engineLevel * 0.4, c.currentTime);
        engineGain?.gain.setTargetAtTime(engineLevel, c.currentTime + 0.06, 0.05);
      }
      lastGear = g.gear;

      // Environment
      const snow = phaseWeight(frame, 'snow');
      const night = phaseWeight(frame, 'night');
      const fog = phaseWeight(frame, 'fog');
      set(windFilter?.frequency, 400 + frame.speedPct * 1400 + (frame.offRoad ? -250 : 0), c, 0.1);
      set(windGain?.gain, (racing ? 0.015 + frame.speedPct * 0.05 : 0.01) + (frame.offRoad ? 0.05 : 0), c, 0.1);
      set(crunchGain?.gain, snow * (0.01 + frame.speedPct * 0.03), c, 0.2);
      set(envMuffle?.frequency, 6000 - fog * 5200, c, 0.3);
      crickets(c, night * (racing ? 1 - frame.speedPct * 0.6 : 1));

      // Music: louder on the title / game-over screens, quieter while racing.
      const musicLevel = !musicOn ? 0 : racing ? 0.05 : 0.11;
      set(musicGain?.gain, musicLevel, c, 0.3);
      if (musicOn) scheduleMusic(c, frame);
      return g;
    },

    setMuted(m: boolean): void {
      muted = m;
      if (ctx && master) master.gain.setTargetAtTime(m ? 0 : 0.5, ctx.currentTime, 0.02);
    },

    suspend(): void {
      if (ctx && ctx.state === 'running') void ctx.suspend();
    },

    toggleMusic(): boolean {
      musicOn = !musicOn;
      try {
        localStorage.setItem(MUSIC_KEY, musicOn ? 'on' : 'off');
      } catch {
        /* ignore */
      }
      return musicOn;
    },

    get musicOn(): boolean {
      return musicOn;
    },

    destroy(): void {
      if (ctx) void ctx.close().catch(() => undefined);
      ctx = null;
    },
  };
}
