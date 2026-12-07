/**
 * Perf-budget test for Long Haul: one simulation tick plus a full render
 * (sky, ~220 projected road segments, rivals, dashboard) at the default
 * 640x480 config, in the worst-visibility-cost phase (full daylight).
 */
import { bench, formatBenchResult } from '../../../core/perf/bench';
import { DEFAULT_CONFIG } from './config';
import { renderLonghaul } from './renderer';
import { createInitialState, startRun, stepLonghaul } from './state';

const BUDGET_MS = 2.0;

describe('longhaul perf budget', () => {
  it(`one tick + render ≤ ${BUDGET_MS} ms mean`, () => {
    const cfg = DEFAULT_CONFIG;
    const state = createInitialState(cfg, 0, 9);
    startRun(state, cfg, 9);
    state.status = 'playing';
    state.speed = cfg.maxSpeed * 0.8;
    state.dayTicks = Math.round(0.15 * cfg.dayLengthTicks);
    const canvas = document.createElement('canvas');
    canvas.width = cfg.width;
    canvas.height = cfg.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for perf test');
    const input = { steer: 0 as const, throttle: true, brake: false };

    const result = bench(
      () => {
        stepLonghaul(state, input, cfg);
        state.dayTicks = Math.round(0.15 * cfg.dayLengthTicks);
        renderLonghaul(ctx, state, cfg, 0);
      },
      { budgetMs: BUDGET_MS, iterations: 200, warmup: 20 },
    );
    // eslint-disable-next-line no-console
    console.log('[perf] longhaul', formatBenchResult(result));
    expect(result.meanMs).withContext(formatBenchResult(result)).toBeLessThan(BUDGET_MS);
  });
});
