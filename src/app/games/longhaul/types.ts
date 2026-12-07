import type { RNG } from '../../../core';
import type { PhaseSpec } from './config';

export type LonghaulStatus = 'idle' | 'countdown' | 'playing' | 'paused' | 'gameover';

export interface Segment {
  readonly index: number;
  /** Per-segment change in lateral direction (positive = bends right). */
  readonly curve: number;
  /** World height at the near and far edge of the segment. */
  readonly y1: number;
  readonly y2: number;
}

export interface Track {
  readonly segments: readonly Segment[];
  /** Total loop length in world units. */
  readonly length: number;
}

export interface Rival {
  readonly id: number;
  /** Unwrapped world z (same axis as `state.position`). */
  z: number;
  /** Normalised lateral position, road edge = ±1. */
  x: number;
  targetX: number;
  /** Current and cruising speed, world units per second. */
  speed: number;
  baseSpeed: number;
  colour: number;
  /** Sign of (z - playerZ) at the end of the previous tick: +1 ahead, -1 behind. */
  side: 1 | -1;
  laneTimer: number;
}

export interface LonghaulInput {
  readonly steer: -1 | 0 | 1;
  readonly throttle: boolean;
  readonly brake: boolean;
}

export type Banner = 'day' | 'quota' | null;

export interface LonghaulState {
  status: LonghaulStatus;
  /** Status to return to when unpausing. */
  resumeStatus: LonghaulStatus;
  rng: RNG;
  track: Track;
  /** Camera z, unwrapped (never taken modulo the track length). */
  position: number;
  /** Normalised lateral position of the player, road edge = ±1. */
  playerX: number;
  speed: number;
  /** Smoothed steering input, used by the renderer to lean the car. */
  lean: number;
  crashTimer: number;
  countdownTimer: number;
  day: number;
  dayTicks: number;
  quota: number;
  /** Net cars passed today (passes minus times overtaken, floored at 0). */
  passedToday: number;
  quotaMet: boolean;
  passPoints: number;
  score: number;
  highScore: number;
  odometerM: number;
  banner: Banner;
  bannerTimer: number;
  /** Parallax offset of the background, in screen widths. */
  skyOffset: number;
  ticks: number;
  rivals: Rival[];
}

export interface PhaseSample {
  readonly from: PhaseSpec;
  readonly to: PhaseSpec;
  /** 0 = fully `from`, 1 = fully `to`. */
  readonly k: number;
}

export interface LonghaulStepEvents {
  passed: number;
  overtaken: number;
  crash: boolean;
  offRoad: boolean;
  quotaMet: boolean;
  dayCleared: boolean;
  gameOver: boolean;
  /** 1 = countdown beep, 2 = "go". */
  countdown: 0 | 1 | 2;
  phaseChanged: boolean;
  /** Once per second in the last stretch of a day while the quota is unmet. */
  timeWarning: boolean;
}
