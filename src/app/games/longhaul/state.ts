import { clamp, mulberry32, type RNG } from '../../../core';
import {
  DEFAULT_CONFIG,
  LANE_CENTRES,
  metersPerUnit,
  PHASE_BLEND,
  PHASES,
  playerZOffset,
  quotaForDay,
  type LonghaulConfig,
  type PhaseSpec,
} from './config';
import { buildTrack, segmentAt } from './track';
import type {
  LonghaulInput,
  LonghaulState,
  LonghaulStepEvents,
  PhaseSample,
  Rival,
} from './types';

const NO_INPUT: LonghaulInput = { steer: 0, throttle: false, brake: false };

function emptyEvents(): LonghaulStepEvents {
  return {
    passed: 0,
    overtaken: 0,
    crash: false,
    offRoad: false,
    quotaMet: false,
    dayCleared: false,
    gameOver: false,
    countdown: 0,
    phaseChanged: false,
    timeWarning: false,
  };
}

/** Days of difficulty ramp applied on top of day 1 (capped so traffic stays beatable). */
const rampDays = (state: LonghaulState): number => Math.min(state.day - 1, 6);

function randLane(state: LonghaulState, cfg: LonghaulConfig): number {
  const jitter = 0.12 + rampDays(state) * cfg.rivalSpreadPerDay;
  const x = LANE_CENTRES[Math.floor(state.rng() * LANE_CENTRES.length)] + (state.rng() - 0.5) * jitter;
  return clamp(x, -0.85, 0.85);
}

/** Rival cruising-speed bounds (fraction of max speed) for the current day. */
export function rivalSpeedRange(state: LonghaulState, cfg: LonghaulConfig = DEFAULT_CONFIG): [number, number] {
  const bump = rampDays(state) * cfg.rivalSpeedPerDay;
  return [Math.min(0.7, cfg.rivalMinSpeed + bump), Math.min(0.85, cfg.rivalMaxSpeed + bump)];
}

function randSpeed(state: LonghaulState, cfg: LonghaulConfig): number {
  const [lo, hi] = rivalSpeedRange(state, cfg);
  return (lo + state.rng() * (hi - lo)) * cfg.maxSpeed;
}

export function createInitialState(
  cfg: LonghaulConfig = DEFAULT_CONFIG,
  highScore = 0,
  seed = 1,
): LonghaulState {
  const state: LonghaulState = {
    status: 'idle',
    resumeStatus: 'idle',
    rng: mulberry32(seed),
    track: buildTrack(cfg),
    position: 0,
    playerX: 0,
    speed: 0,
    lean: 0,
    crashTimer: 0,
    countdownTimer: 0,
    day: 1,
    dayTicks: 0,
    quota: quotaForDay(1, cfg),
    passedToday: 0,
    quotaMet: false,
    passPoints: 0,
    score: 0,
    highScore,
    odometerM: 0,
    banner: null,
    bannerTimer: 0,
    skyOffset: 0,
    ticks: 0,
    rivals: [],
  };
  spawnField(state, cfg);
  return state;
}

/** Reset the run and start the countdown. Keeps the track and high score. */
export function startRun(state: LonghaulState, cfg: LonghaulConfig = DEFAULT_CONFIG, seed?: number): void {
  if (seed !== undefined) state.rng = mulberry32(seed);
  state.status = 'countdown';
  state.resumeStatus = 'countdown';
  state.countdownTimer = cfg.countdownTicks;
  state.position = 0;
  state.playerX = 0;
  state.speed = 0;
  state.lean = 0;
  state.crashTimer = 0;
  state.day = 1;
  state.dayTicks = 0;
  state.quota = quotaForDay(1, cfg);
  state.passedToday = 0;
  state.quotaMet = false;
  state.passPoints = 0;
  state.score = 0;
  state.odometerM = 0;
  state.banner = null;
  state.bannerTimer = 0;
  state.skyOffset = 0;
  state.ticks = 0;
  spawnField(state, cfg);
}

export function togglePause(state: LonghaulState): void {
  if (state.status === 'playing' || state.status === 'countdown') {
    state.resumeStatus = state.status;
    state.status = 'paused';
  } else if (state.status === 'paused') {
    state.status = state.resumeStatus;
  }
}

export function playerZ(state: LonghaulState, cfg: LonghaulConfig = DEFAULT_CONFIG): number {
  return state.position + playerZOffset(cfg);
}

export function remainingToday(state: LonghaulState): number {
  return Math.max(0, state.quota - state.passedToday);
}

/** True once the player has lasted `trophyDays` full days (the original's trophy). */
export function hasTrophy(state: LonghaulState, cfg: LonghaulConfig = DEFAULT_CONFIG): boolean {
  return state.day > cfg.trophyDays;
}

export function speedKmh(state: LonghaulState, cfg: LonghaulConfig = DEFAULT_CONFIG): number {
  return (state.speed / cfg.maxSpeed) * cfg.topKmh;
}

// ----- Day cycle ------------------------------------------------------------

/** Which phase is active at `t` (fraction of the day) and how far it has blended into the next. */
export function phaseAt(t: number): PhaseSample {
  const f = t - Math.floor(t);
  let i = PHASES.length - 1;
  for (let j = 0; j < PHASES.length; j++) {
    if (f >= PHASES[j].start) i = j;
  }
  const from = PHASES[i];
  const to = PHASES[(i + 1) % PHASES.length];
  const end = i + 1 < PHASES.length ? PHASES[i + 1].start : 1;
  const k = clamp((f - (end - PHASE_BLEND)) / PHASE_BLEND, 0, 1);
  return { from, to, k };
}

export function dayFraction(state: LonghaulState, cfg: LonghaulConfig = DEFAULT_CONFIG): number {
  // Clamp below 1 so the final frame of a lost day still reads as its last phase.
  return Math.min(state.dayTicks / cfg.dayLengthTicks, 0.9999);
}

/** Numeric phase properties, linearly blended across the transition. */
export function phaseEffects(sample: PhaseSample): { visibility: number; grip: number } {
  const { from, to, k } = sample;
  return {
    visibility: from.visibility + (to.visibility - from.visibility) * k,
    grip: from.grip + (to.grip - from.grip) * k,
  };
}

export function dominantPhase(sample: PhaseSample): PhaseSpec {
  return sample.k < 0.5 ? sample.from : sample.to;
}

// ----- Rivals ---------------------------------------------------------------

function makeRival(id: number, z: number, side: 1 | -1, state: LonghaulState, cfg: LonghaulConfig): Rival {
  const x = randLane(state, cfg);
  const speed = randSpeed(state, cfg);
  return {
    id,
    z,
    x,
    targetX: x,
    speed,
    baseSpeed: speed,
    colour: Math.floor(state.rng() * 1024),
    side,
    laneTimer: 120 + Math.floor(state.rng() * 360),
  };
}

function spawnField(state: LonghaulState, cfg: LonghaulConfig): void {
  const pz = playerZ(state, cfg);
  const seg = cfg.segmentLength;
  const span = cfg.rivalAheadSegments - 12;
  state.rivals = [];
  for (let i = 0; i < cfg.rivalCount; i++) {
    const z = pz + (12 + (span * (i + state.rng() * 0.6)) / cfg.rivalCount) * seg;
    state.rivals.push(makeRival(i, z, 1, state, cfg));
  }
}

/** Is there another rival close to (z, x)? Used to avoid stacking respawns. */
function crowded(state: LonghaulState, self: Rival, z: number, x: number, cfg: LonghaulConfig): boolean {
  for (const r of state.rivals) {
    if (r === self) continue;
    if (Math.abs(r.z - z) < cfg.segmentLength * 4 && Math.abs(r.x - x) < cfg.carHalfWidth * 3) return true;
  }
  return false;
}

function respawn(state: LonghaulState, r: Rival, ahead: boolean, pz: number, cfg: LonghaulConfig): void {
  const seg = cfg.segmentLength;
  const base = ahead
    ? pz + (cfg.rivalAheadSegments + state.rng() * 20) * seg
    : pz - (cfg.rivalBehindSegments + state.rng() * 10) * seg;
  r.z = base;
  r.x = randLane(state, cfg);
  for (let tries = 0; tries < 3 && crowded(state, r, r.z, r.x, cfg); tries++) r.x = randLane(state, cfg);
  r.targetX = r.x;
  r.baseSpeed = randSpeed(state, cfg);
  if (!ahead) {
    // A car arriving from behind must actually be faster than us, or it would
    // sit just outside the view forever.
    r.baseSpeed = Math.max(r.baseSpeed, Math.min(cfg.maxSpeed * 0.95, state.speed * 1.15 + cfg.maxSpeed * 0.05));
  }
  r.speed = r.baseSpeed;
  r.side = ahead ? 1 : -1;
}

function stepRivals(state: LonghaulState, pz: number, dt: number, cfg: LonghaulConfig): void {
  const seg = cfg.segmentLength;
  for (const r of state.rivals) {
    // Recover cruising speed after being blocked.
    r.speed += (r.baseSpeed - r.speed) * 0.02;

    const rel = r.z - pz;
    const dx = r.x - state.playerX;
    // A faster car closing from behind swings out to the side away from us.
    if (rel < 0 && rel > -seg * 10 && r.speed > state.speed && Math.abs(dx) < cfg.carHalfWidth * 3) {
      const options = LANE_CENTRES.filter((c) => Math.abs(c - state.playerX) > cfg.carHalfWidth * 3);
      if (options.length > 0) {
        r.targetX = options.reduce((best, c) => (Math.abs(c - r.x) < Math.abs(best - r.x) ? c : best));
      }
    } else if (rel > seg * 40) {
      // Far ahead: occasional lane changes so the traffic feels alive but
      // nothing swerves into you at point-blank range.
      if (--r.laneTimer <= 0) {
        r.targetX = randLane(state, cfg);
        r.laneTimer = 180 + Math.floor(state.rng() * 420);
      }
    }
    const steer = 0.9 * dt;
    r.x += clamp(r.targetX - r.x, -steer, steer);
    r.z += r.speed * dt;
  }
}

// ----- Step -----------------------------------------------------------------

export function stepLonghaul(
  state: LonghaulState,
  input: LonghaulInput = NO_INPUT,
  cfg: LonghaulConfig = DEFAULT_CONFIG,
): LonghaulStepEvents {
  const events = emptyEvents();
  const dt = cfg.tickIntervalMs / 1000;

  if (state.bannerTimer > 0 && --state.bannerTimer === 0) state.banner = null;

  switch (state.status) {
    case 'idle':
    case 'paused':
      return events;
    case 'countdown': {
      state.countdownTimer--;
      const third = Math.round(cfg.countdownTicks / 3);
      if (state.countdownTimer > 0 && state.countdownTimer % third === 0) events.countdown = 1;
      if (state.countdownTimer === cfg.countdownTicks - 1) events.countdown = 1;
      if (state.countdownTimer <= 0) {
        state.status = 'playing';
        events.countdown = 2;
      }
      return events;
    }
    case 'gameover':
      // Coast to a halt; the world keeps moving for the attract feel.
      state.speed = Math.max(0, state.speed - cfg.braking * 0.5 * dt);
      advance(state, 0, 1, dt, cfg);
      stepRivals(state, playerZ(state, cfg), dt, cfg);
      return events;
    case 'playing':
      break;
  }

  state.ticks++;
  const prevPhase = dominantPhase(phaseAt(dayFraction(state, cfg))).id;
  const { grip } = phaseEffects(phaseAt(dayFraction(state, cfg)));

  // --- Longitudinal
  const crashed = state.crashTimer > 0;
  if (crashed) {
    state.crashTimer--;
    state.speed -= cfg.coastDecel * dt;
  } else if (input.brake) {
    state.speed -= cfg.braking * dt;
  } else if (input.throttle) {
    state.speed += cfg.accel * dt;
  } else {
    state.speed -= cfg.coastDecel * dt;
  }
  if (Math.abs(state.playerX) > 1) {
    events.offRoad = state.speed > 0;
    if (state.speed > cfg.offRoadLimit) state.speed -= cfg.offRoadDecel * dt;
  }
  state.speed = clamp(state.speed, 0, cfg.maxSpeed);

  // --- Lateral
  const steer = crashed ? input.steer * 0.6 : input.steer;
  advance(state, steer, grip, dt, cfg);

  // --- Traffic
  stepRivals(state, playerZ(state, cfg), dt, cfg);
  resolveCollisions(state, playerZ(state, cfg), events, cfg);
  // A rear-end crash moves us back, so re-read our position before counting.
  const pz = playerZ(state, cfg);
  countPasses(state, pz, events);
  for (const r of state.rivals) {
    const rel = r.z - pz;
    if (rel < -cfg.rivalBehindSegments * 1.6 * cfg.segmentLength) respawn(state, r, true, pz, cfg);
    else if (rel > (cfg.rivalAheadSegments + 40) * cfg.segmentLength) {
      // It pulled away while we were slow. Sometimes bring it back from
      // behind (so being slow gets you passed), otherwise recycle it ahead so
      // a single crash doesn't flood the road behind us.
      const behind = state.speed < cfg.maxSpeed * 0.5 && state.rng() < 0.35;
      respawn(state, r, !behind, pz, cfg);
    }
  }

  // --- Quota and scoring
  if (events.passed > 0) {
    state.passPoints += events.passed * (state.quotaMet ? cfg.pointsPerBonusPass : cfg.pointsPerPass);
  }
  if (!state.quotaMet && state.passedToday >= state.quota) {
    state.quotaMet = true;
    events.quotaMet = true;
    state.banner = 'quota';
    state.bannerTimer = cfg.bannerTicks;
  }

  // --- Clock
  state.dayTicks++;
  const left = cfg.dayLengthTicks - state.dayTicks;
  if (!state.quotaMet && left > 0 && left <= cfg.warningTicks && left % 60 === 0) {
    events.timeWarning = true;
  }
  if (state.dayTicks >= cfg.dayLengthTicks) {
    if (state.quotaMet) {
      state.passPoints += cfg.dayBonus * state.day;
      state.day++;
      state.dayTicks = 0;
      state.quota = quotaForDay(state.day, cfg);
      state.passedToday = 0;
      state.quotaMet = false;
      state.banner = 'day';
      state.bannerTimer = cfg.bannerTicks;
      events.dayCleared = true;
    } else {
      state.dayTicks = cfg.dayLengthTicks;
      state.status = 'gameover';
      events.gameOver = true;
    }
  }
  if (dominantPhase(phaseAt(dayFraction(state, cfg))).id !== prevPhase) events.phaseChanged = true;

  state.score = state.passPoints + Math.floor(state.odometerM / 10);
  if (state.score > state.highScore) state.highScore = state.score;
  return events;
}

/** Integrate lateral motion, centrifugal drift and forward travel. */
function advance(state: LonghaulState, steer: number, grip: number, dt: number, cfg: LonghaulConfig): void {
  const pct = state.speed / cfg.maxSpeed;
  const seg = segmentAt(state.track, playerZ(state, cfg), cfg);
  // Steering needs some motion, but keeps useful authority at low speed so a
  // car slowed by a crash can still pull out from behind the car it hit.
  const dx = pct <= 0 ? 0 : cfg.steerRate * dt * Math.min(1, 0.45 + pct * 1.2);
  state.playerX += steer * dx * grip;
  // Low grip both weakens steering and strengthens the slide out of a bend.
  state.playerX -= dx * pct * seg.curve * cfg.centrifugal * (2 - grip);
  state.playerX = clamp(state.playerX, -2.2, 2.2);
  state.lean += (steer - state.lean) * 0.18;

  const travel = state.speed * dt;
  state.position += travel;
  state.odometerM += travel * metersPerUnit(cfg);
  state.skyOffset += seg.curve * pct * 0.0012;
}

function resolveCollisions(
  state: LonghaulState,
  pz: number,
  events: LonghaulStepEvents,
  cfg: LonghaulConfig,
): void {
  if (state.crashTimer > 0) return;
  for (const r of state.rivals) {
    const rel = r.z - pz;
    if (Math.abs(rel) >= cfg.carLength) continue;
    if (Math.abs(r.x - state.playerX) >= cfg.carHalfWidth * 2) continue;
    // Use which side the car was on last tick, not this tick: at top speed we
    // can move most of a car length per tick and would otherwise tunnel.
    if (r.side === 1) {
      // We ran into the back of it: drop behind and lose most of our speed.
      state.speed = Math.min(state.speed, r.speed * 0.55);
      state.position = r.z - cfg.carLength * 1.5 - playerZOffset(cfg);
      state.crashTimer = cfg.crashTicks;
      events.crash = true;
    } else {
      // It ran into us: it brakes and nudges us forward a little.
      r.speed = Math.min(r.speed, state.speed * 0.9);
      r.z = pz - cfg.carLength;
      state.speed = Math.min(cfg.maxSpeed, state.speed + cfg.maxSpeed * 0.05);
    }
    return;
  }
}

function countPasses(state: LonghaulState, pz: number, events: LonghaulStepEvents): void {
  for (const r of state.rivals) {
    const side: 1 | -1 = r.z - pz > 0 ? 1 : -1;
    if (side === r.side) continue;
    if (side === -1) {
      events.passed++;
      state.passedToday++;
    } else {
      events.overtaken++;
      // Once the quota is in the bag, being passed no longer costs anything.
      if (!state.quotaMet) state.passedToday = Math.max(0, state.passedToday - 1);
    }
    r.side = side;
  }
}
