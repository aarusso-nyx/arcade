import type { Sound } from '../../../core';

export const LONGHAUL_SFX: Record<string, Sound> = {
  beep:      { frequencies: [520],                   durationMs: 140, wave: 'square',   gain: 0.18 },
  go:        { frequencies: [1040],                  durationMs: 320, wave: 'square',   gain: 0.2 },
  pass:      { frequencies: [880, 1320],             durationMs: 60,  wave: 'triangle', gain: 0.12 },
  overtaken: { frequencies: [300, 220],              durationMs: 90,  wave: 'triangle', gain: 0.14 },
  crash:     { frequencies: [140, 90, 70, 55],       durationMs: 320, wave: 'sawtooth', gain: 0.26 },
  offroad:   { frequencies: [70],                    durationMs: 50,  wave: 'sawtooth', gain: 0.08 },
  quota:     { frequencies: [660, 880, 990, 1320],   durationMs: 420, wave: 'square',   gain: 0.2 },
  day:       { frequencies: [523, 659, 784, 1047, 1319], durationMs: 650, wave: 'triangle', gain: 0.24 },
  warning:   { frequencies: [1200],                  durationMs: 70,  wave: 'square',   gain: 0.14 },
  gameover:  { frequencies: [392, 330, 262, 196],    durationMs: 700, wave: 'sawtooth', gain: 0.22 },
};
