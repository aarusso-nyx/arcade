import type { LonghaulPhaseId } from '../../../core';

/**
 * Long Haul tuning. World units follow the classic segment-projection
 * convention: the road is a list of fixed-length segments, `roadWidth` is the
 * half-width of the tarmac, and speeds are in world units per second.
 *
 * Values marked GUESS were picked for feel on a first pass and are expected
 * to move after playtesting.
 */
export interface LonghaulConfig {
  readonly width: number;
  readonly height: number;
  /** Height of the 3D viewport; the dashboard fills the rest. */
  readonly viewHeight: number;
  readonly tickIntervalMs: number;

  readonly segmentLength: number;
  readonly rumbleLength: number;
  readonly roadWidth: number;
  readonly lanes: number;
  readonly cameraHeight: number;
  readonly fieldOfViewDeg: number;
  readonly drawDistance: number;
  readonly trackSegments: number;
  readonly trackSeed: number;

  readonly maxSpeed: number;
  readonly accel: number;
  readonly braking: number;
  readonly coastDecel: number;
  readonly offRoadDecel: number;
  readonly offRoadLimit: number;
  readonly steerRate: number;
  readonly centrifugal: number;
  /** Speedometer reading at `maxSpeed`; also fixes the odometer scale. */
  readonly topKmh: number;

  readonly dayLengthTicks: number;
  readonly firstDayQuota: number;
  readonly quotaStep: number;
  readonly maxQuota: number;
  readonly trophyDays: number;
  readonly warningTicks: number;
  readonly countdownTicks: number;
  readonly bannerTicks: number;

  readonly rivalCount: number;
  readonly rivalAheadSegments: number;
  readonly rivalBehindSegments: number;
  /** Rival cruising speed range as a fraction of `maxSpeed`. */
  readonly rivalMinSpeed: number;
  readonly rivalMaxSpeed: number;
  /** Added to both rival speed bounds per completed day (capped). */
  readonly rivalSpeedPerDay: number;
  /** Extra lateral jitter per completed day, in normalised road units. */
  readonly rivalSpreadPerDay: number;
  /** Car half-width in normalised road units (road edge = ±1). */
  readonly carHalfWidth: number;
  readonly carLength: number;
  readonly crashTicks: number;

  readonly pointsPerPass: number;
  readonly pointsPerBonusPass: number;
  readonly dayBonus: number;
  readonly storageKey: string;
}

const TICK_MS = 1000 / 60;

export const DEFAULT_CONFIG: LonghaulConfig = {
  width: 640,
  height: 480,
  viewHeight: 392,
  tickIntervalMs: TICK_MS,

  segmentLength: 200,
  rumbleLength: 3,
  roadWidth: 2000,
  lanes: 3,
  cameraHeight: 1000,
  fieldOfViewDeg: 100,
  drawDistance: 220,
  trackSegments: 2600,
  trackSeed: 0x10a6,

  maxSpeed: 12000, // one segment per tick
  accel: 12000 / 3.8, // ESTIMATE: ~3.8 s from standstill to top speed
  braking: 12000 / 1.6,
  coastDecel: 12000 / 9,
  offRoadDecel: 12000 / 1.8,
  offRoadLimit: 12000 / 3.5,
  steerRate: 2.4, // road half-widths per second at full speed
  centrifugal: 0.32,
  topKmh: 210,

  dayLengthTicks: 210 * 60, // ~3.5 minutes per day, as reported for the original
  firstDayQuota: 200, // original: 200 cars on day 1 (instruction booklet)
  quotaStep: 100,
  maxQuota: 300, // original: 300 cars on every later day
  trophyDays: 5, // original: a trophy for lasting 5 days or more
  warningTicks: 10 * 60, // original: a tone warns the day is nearly over (length ESTIMATE)
  countdownTicks: 180,
  bannerTicks: 150,

  rivalCount: 21,
  rivalAheadSegments: 170,
  rivalBehindSegments: 26,
  rivalMinSpeed: 0.14,
  rivalMaxSpeed: 0.34,
  rivalSpeedPerDay: 0.025, // original: later days bring faster cars...
  rivalSpreadPerDay: 0.08, // ...spread more widely across the road
  carHalfWidth: 0.17,
  carLength: 320,
  crashTicks: 40,

  pointsPerPass: 10,
  pointsPerBonusPass: 25,
  dayBonus: 500,
  storageKey: 'highScore',
};

/** Normalised lateral lane centres (road edge = ±1). */
export const LANE_CENTRES = [-0.62, 0, 0.62] as const;

export interface PhaseSpec {
  readonly id: LonghaulPhaseId;
  /** Start of the phase as a fraction of the day, in [0, 1). */
  readonly start: number;
  /** Segments of visibility before fog swallows everything. */
  readonly visibility: number;
  /** Steering / cornering grip multiplier (1 = dry tarmac). */
  readonly grip: number;
  /** Rival bodies are hidden; only their tail-lights read. */
  readonly dark: boolean;
  readonly celestial: 'sun' | 'moon' | 'none';
  /** Height of the sun/moon above the horizon, 0..1 of the sky. */
  readonly celestialHeight: number;
  readonly snowfall: boolean;
}

/**
 * The day cycle, in the order the original's documentation gives it: sunny
 * morning, snow, dusk, night, fog, dawn (see docs/longhaul/engineering.md for
 * sources). No source publishes per-phase durations, so the `start` values
 * are ESTIMATES that split the ~3.5 minute day.
 */
export const PHASES: readonly PhaseSpec[] = [
  { id: 'day',   start: 0.0,  visibility: 220, grip: 1,    dark: false, celestial: 'sun',  celestialHeight: 0.7,  snowfall: false },
  { id: 'snow',  start: 0.24, visibility: 140, grip: 0.55, dark: false, celestial: 'sun',  celestialHeight: 0.5,  snowfall: true },
  { id: 'dusk',  start: 0.4,  visibility: 190, grip: 1,    dark: false, celestial: 'sun',  celestialHeight: 0.08, snowfall: false },
  { id: 'night', start: 0.52, visibility: 120, grip: 1,    dark: true,  celestial: 'moon', celestialHeight: 0.6,  snowfall: false },
  { id: 'fog',   start: 0.74, visibility: 34,  grip: 0.9,  dark: false, celestial: 'none', celestialHeight: 0,    snowfall: false },
  { id: 'dawn',  start: 0.88, visibility: 200, grip: 1,    dark: false, celestial: 'sun',  celestialHeight: 0.15, snowfall: false },
];

/** Fraction of the day over which one phase cross-fades into the next. */
export const PHASE_BLEND = 0.035;

export function cameraDepth(cfg: LonghaulConfig): number {
  return 1 / Math.tan(((cfg.fieldOfViewDeg / 2) * Math.PI) / 180);
}

/** Distance from the camera to the player's car, in world units. */
export function playerZOffset(cfg: LonghaulConfig): number {
  return cfg.cameraHeight * cameraDepth(cfg);
}

export function metersPerUnit(cfg: LonghaulConfig): number {
  return cfg.topKmh / 3.6 / cfg.maxSpeed;
}

export function quotaForDay(day: number, cfg: LonghaulConfig): number {
  return Math.min(cfg.maxQuota, cfg.firstDayQuota + (day - 1) * cfg.quotaStep);
}
