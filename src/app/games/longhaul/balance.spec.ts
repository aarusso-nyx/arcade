/**
 * Balance regression: the original's quotas (200 on day 1, 300 after) must
 * stay reachable. A lane-picking bot with perfect vision drives a full day;
 * it should clear day 1 comfortably and get close to the later-day quota.
 * (Dec 2026 tuning: day 1 nets ~300, later days 269-340 across seeds 1-3.)
 */
import { DEFAULT_CONFIG, type LonghaulConfig } from './config';
import { createInitialState, playerZ, startRun, stepLonghaul } from './state';
import type { LonghaulInput, LonghaulState } from './types';

function botInput(s: LonghaulState, cfg: LonghaulConfig): LonghaulInput {
  const pz = playerZ(s, cfg);
  let best = s.playerX;
  let bestScore = -Infinity;
  for (let lane = -0.85; lane <= 0.851; lane += 0.05) {
    let clear = 6000;
    for (const r of s.rivals) {
      const rel = r.z - pz;
      if (rel > -50 && Math.abs(r.x - lane) < 0.46) clear = Math.min(clear, rel);
    }
    const score = clear - Math.abs(lane - s.playerX) * 1500;
    if (score > bestScore) {
      bestScore = score;
      best = lane;
    }
  }
  let ahead = Infinity;
  for (const r of s.rivals) {
    const rel = r.z - pz;
    if (rel > -50 && Math.abs(r.x - s.playerX) < 0.36) ahead = Math.min(ahead, rel);
  }
  const brake = ahead < 700 && s.speed > 6000;
  const steer = best > s.playerX + 0.03 ? 1 : best < s.playerX - 0.03 ? -1 : 0;
  return { steer, throttle: !brake, brake };
}

function netPassesForDay(day: number, seed: number): number {
  const cfg = DEFAULT_CONFIG;
  const s = createInitialState(cfg, 0, seed);
  startRun(s, cfg, seed);
  s.status = 'playing';
  s.day = day;
  s.quota = Number.MAX_SAFE_INTEGER; // measure, don't end the day
  for (let i = 0; i < cfg.dayLengthTicks - 1; i++) stepLonghaul(s, botInput(s, cfg), cfg);
  return s.passedToday;
}

describe('Long Haul balance', () => {
  it('a competent bot clears the day-1 quota of 200', () => {
    expect(netPassesForDay(1, 1)).toBeGreaterThanOrEqual(DEFAULT_CONFIG.firstDayQuota);
  });

  it('the later-day quota of 300 is within reach (bot nets at least 85% of it)', () => {
    expect(netPassesForDay(2, 1)).toBeGreaterThanOrEqual(DEFAULT_CONFIG.maxQuota * 0.85);
  });
});
