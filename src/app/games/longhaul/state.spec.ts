import { DEFAULT_CONFIG, PHASES, playerZOffset, quotaForDay, type LonghaulConfig } from './config';
import {
  createInitialState,
  hasTrophy,
  rivalSpeedRange,
  phaseAt,
  phaseEffects,
  playerZ,
  remainingToday,
  startRun,
  stepLonghaul,
  togglePause,
} from './state';
import type { LonghaulInput, LonghaulState } from './types';

const GAS: LonghaulInput = { steer: 0, throttle: true, brake: false };
const IDLE: LonghaulInput = { steer: 0, throttle: false, brake: false };

/** A straight, flat track so lateral physics is easy to reason about. */
function flatState(cfg: LonghaulConfig = DEFAULT_CONFIG): LonghaulState {
  const s = createInitialState(cfg, 0, 42);
  s.track = {
    segments: s.track.segments.map((seg) => ({ ...seg, curve: 0, y1: 0, y2: 0 })),
    length: s.track.length,
  };
  return s;
}

function racing(cfg: LonghaulConfig = DEFAULT_CONFIG): LonghaulState {
  const s = flatState(cfg);
  startRun(s, cfg);
  s.status = 'playing';
  s.rivals = [];
  return s;
}

describe('Long Haul state', () => {
  it('starts idle, then a run counts down and goes green', () => {
    const s = createInitialState(DEFAULT_CONFIG, 99, 1);
    expect(s.status).toBe('idle');
    expect(s.highScore).toBe(99);
    expect(s.rivals.length).toBe(DEFAULT_CONFIG.rivalCount);

    startRun(s);
    expect(s.status).toBe('countdown');
    let beeps = 0;
    let go = 0;
    for (let i = 0; i < DEFAULT_CONFIG.countdownTicks; i++) {
      const e = stepLonghaul(s, GAS);
      if (e.countdown === 1) beeps++;
      if (e.countdown === 2) go++;
    }
    expect(s.status).toBe('playing');
    expect(beeps).toBe(3);
    expect(go).toBe(1);
    expect(s.speed).toBe(0); // no jump start
  });

  it('accelerates to and caps at top speed, then coasts down', () => {
    const s = racing();
    for (let i = 0; i < 60 * 10; i++) stepLonghaul(s, GAS);
    expect(s.speed).toBe(DEFAULT_CONFIG.maxSpeed);
    const before = s.position;
    stepLonghaul(s, GAS);
    expect(s.position - before).toBeCloseTo(DEFAULT_CONFIG.maxSpeed / 60, 6);
    for (let i = 0; i < 60; i++) stepLonghaul(s, IDLE);
    expect(s.speed).toBeLessThan(DEFAULT_CONFIG.maxSpeed);
    expect(s.odometerM).toBeGreaterThan(0);
  });

  it('cannot steer at a standstill, and slows down off the tarmac', () => {
    const s = racing();
    stepLonghaul(s, { steer: 1, throttle: false, brake: false });
    expect(s.playerX).toBe(0);

    s.speed = DEFAULT_CONFIG.maxSpeed;
    s.playerX = 1.5;
    const e = stepLonghaul(s, GAS);
    expect(e.offRoad).toBeTrue();
    expect(s.speed).toBeLessThan(DEFAULT_CONFIG.maxSpeed);
  });

  it('pushes the car outwards in a bend, more on snow', () => {
    const dry = racing();
    const wet = racing();
    for (const s of [dry, wet]) {
      s.track = { ...s.track, segments: s.track.segments.map((g) => ({ ...g, curve: 4 })) };
      s.speed = DEFAULT_CONFIG.maxSpeed;
    }
    const snowStart = PHASES.find((p) => p.id === 'snow')!.start;
    wet.dayTicks = Math.round((snowStart + 0.05) * DEFAULT_CONFIG.dayLengthTicks);
    for (let i = 0; i < 30; i++) {
      stepLonghaul(dry, GAS);
      stepLonghaul(wet, GAS);
    }
    expect(dry.playerX).toBeLessThan(0);
    expect(wet.playerX).toBeLessThan(dry.playerX);
  });

  it('counts a pass when we go by a car and un-counts it when it re-passes us', () => {
    const s = racing();
    const pz = playerZ(s);
    s.rivals = [
      { id: 0, z: pz + 50, x: 0.62, targetX: 0.62, speed: 0, baseSpeed: 0, colour: 0, side: 1, laneTimer: 999 },
    ];
    s.speed = DEFAULT_CONFIG.maxSpeed;
    let passed = 0;
    for (let i = 0; i < 3; i++) passed += stepLonghaul(s, GAS).passed;
    expect(passed).toBe(1);
    expect(s.passedToday).toBe(1);
    expect(remainingToday(s)).toBe(s.quota - 1);

    // Now it rockets past us.
    const r = s.rivals[0];
    r.baseSpeed = r.speed = DEFAULT_CONFIG.maxSpeed * 0.95;
    s.speed = 0;
    let overtaken = 0;
    for (let i = 0; i < 20 && overtaken === 0; i++) overtaken += stepLonghaul(s, IDLE).overtaken;
    expect(overtaken).toBe(1);
    expect(s.passedToday).toBe(0);
  });

  it('crashes into a slower car directly ahead and loses speed', () => {
    const s = racing();
    s.speed = DEFAULT_CONFIG.maxSpeed;
    const pz = playerZ(s);
    s.rivals = [
      { id: 0, z: pz + 150, x: 0, targetX: 0, speed: 3000, baseSpeed: 3000, colour: 0, side: 1, laneTimer: 999 },
    ];
    const e = stepLonghaul(s, GAS);
    expect(e.crash).toBeTrue();
    expect(s.crashTimer).toBe(DEFAULT_CONFIG.crashTicks);
    expect(s.speed).toBeLessThanOrEqual(3000);
    expect(s.rivals[0].z - playerZ(s)).toBeGreaterThan(0); // still behind it, no pass
    expect(s.passedToday).toBe(0);
  });

  it('clears the day when the quota is met and ends the race when it is not', () => {
    const cfg: LonghaulConfig = { ...DEFAULT_CONFIG, dayLengthTicks: 100 };
    const win = racing(cfg);
    win.passedToday = win.quota;
    let quota = false;
    let cleared = false;
    for (let i = 0; i < 100; i++) {
      const e = stepLonghaul(win, IDLE, cfg);
      quota ||= e.quotaMet;
      cleared ||= e.dayCleared;
    }
    expect(quota).toBeTrue();
    expect(cleared).toBeTrue();
    expect(win.day).toBe(2);
    expect(win.quota).toBe(quotaForDay(2, cfg));
    expect(win.passedToday).toBe(0);
    expect(win.score).toBeGreaterThanOrEqual(cfg.dayBonus);

    const lose = racing(cfg);
    let over = false;
    for (let i = 0; i < 100; i++) over ||= stepLonghaul(lose, IDLE, cfg).gameOver;
    expect(over).toBeTrue();
    expect(lose.status).toBe('gameover');
  });

  it('keeps passes made after the quota and ignores being passed', () => {
    const s = racing();
    s.quotaMet = true;
    s.passedToday = s.quota;
    const pz = playerZ(s);
    s.rivals = [
      { id: 0, z: pz - 10, x: 0.62, targetX: 0.62, speed: 11000, baseSpeed: 11000, colour: 0, side: -1, laneTimer: 999 },
    ];
    for (let i = 0; i < 3; i++) stepLonghaul(s, IDLE);
    expect(s.passedToday).toBe(s.quota);
  });

  it('pauses and resumes to the right status', () => {
    const s = racing();
    togglePause(s);
    expect(s.status).toBe('paused');
    const pos = s.position;
    stepLonghaul(s, GAS);
    expect(s.position).toBe(pos);
    togglePause(s);
    expect(s.status).toBe('playing');
  });

  it('is deterministic for a seed', () => {
    const run = (): number[] => {
      const s = createInitialState(DEFAULT_CONFIG, 0, 1234);
      startRun(s, DEFAULT_CONFIG, 1234);
      for (let i = 0; i < 60 * 40; i++) {
        stepLonghaul(s, { steer: i % 200 < 100 ? 1 : -1, throttle: true, brake: false });
      }
      return [s.position, s.playerX, s.passedToday, s.score, s.rivals[3].z];
    };
    expect(run()).toEqual(run());
  });

  it('cycles through every phase and blends at the boundaries', () => {
    const seen = new Set<string>();
    for (let t = 0; t < 1; t += 0.005) seen.add(phaseAt(t).from.id);
    expect([...seen].sort()).toEqual(PHASES.map((p) => p.id).sort());
    const fog = PHASES.find((p) => p.id === 'fog')!;
    expect(phaseAt(fog.start + 0.01).k).toBe(0);
    expect(phaseAt(fog.start - 0.0001).k).toBeGreaterThan(0.9);
    expect(phaseEffects(phaseAt(fog.start + 0.05)).visibility).toBe(fog.visibility);
    expect(playerZOffset(DEFAULT_CONFIG)).toBeGreaterThan(0);
  });

  it('uses the original quotas: 200 on day 1, 300 on every later day', () => {
    expect(quotaForDay(1, DEFAULT_CONFIG)).toBe(200);
    expect(quotaForDay(2, DEFAULT_CONFIG)).toBe(300);
    expect(quotaForDay(9, DEFAULT_CONFIG)).toBe(300);
    expect(DEFAULT_CONFIG.dayLengthTicks / 60).toBe(210);
  });

  it('follows the documented phase order: day, snow, dusk, night, fog, dawn', () => {
    expect(PHASES.map((p) => p.id)).toEqual(['day', 'snow', 'dusk', 'night', 'fog', 'dawn']);
  });

  it('beeps once a second near the end of the day while the quota is unmet', () => {
    const s = racing();
    s.dayTicks = DEFAULT_CONFIG.dayLengthTicks - DEFAULT_CONFIG.warningTicks - 1;
    let beeps = 0;
    for (let i = 0; i < DEFAULT_CONFIG.warningTicks - 1; i++) if (stepLonghaul(s, IDLE).timeWarning) beeps++;
    expect(beeps).toBe(DEFAULT_CONFIG.warningTicks / 60);

    const met = racing();
    met.quotaMet = true;
    met.dayTicks = DEFAULT_CONFIG.dayLengthTicks - 120;
    let any = false;
    for (let i = 0; i < 100; i++) any ||= stepLonghaul(met, IDLE).timeWarning;
    expect(any).toBeFalse();
  });

  it('awards the trophy after five full days', () => {
    const s = racing();
    s.day = 5;
    expect(hasTrophy(s)).toBeFalse();
    s.day = 6;
    expect(hasTrophy(s)).toBeTrue();
  });

  it('makes rivals faster on later days', () => {
    const s = racing();
    const [lo1, hi1] = rivalSpeedRange(s);
    s.day = 4;
    const [lo4, hi4] = rivalSpeedRange(s);
    expect(lo4).toBeGreaterThan(lo1);
    expect(hi4).toBeGreaterThan(hi1);
  });
});
