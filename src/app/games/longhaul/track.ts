import { mod, mulberry32, type RNG } from '../../../core';
import type { LonghaulConfig } from './config';
import type { Segment, Track } from './types';

const easeIn = (a: number, b: number, t: number): number => a + (b - a) * t * t;
const easeInOut = (a: number, b: number, t: number): number =>
  a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);

interface Builder {
  readonly segments: Segment[];
  lastY: number;
}

function addSection(
  b: Builder,
  enter: number,
  hold: number,
  leave: number,
  curve: number,
  rise: number,
): void {
  const startY = b.lastY;
  const endY = startY + rise;
  const total = enter + hold + leave;
  const push = (c: number, n: number): void => {
    const i = b.segments.length;
    const y1 = b.lastY;
    const y2 = easeInOut(startY, endY, (n + 1) / total);
    b.segments.push({ index: i, curve: c, y1, y2 });
    b.lastY = y2;
  };
  let n = 0;
  for (let i = 0; i < enter; i++, n++) push(easeIn(0, curve, i / enter), n);
  for (let i = 0; i < hold; i++, n++) push(curve, n);
  for (let i = 0; i < leave; i++, n++) push(easeInOut(curve, 0, i / leave), n);
}

const between = (rng: RNG, lo: number, hi: number): number => lo + rng() * (hi - lo);
const pick = <T>(rng: RNG, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];

/**
 * Build a closed loop of road from a seed. The loop starts and ends on a
 * flat straight at height 0 so the seam is invisible. Hills are capped so the
 * road never climbs out of a ±`8 * segmentLength * 10` band.
 */
export function buildTrack(cfg: LonghaulConfig, seed: number = cfg.trackSeed): Track {
  const rng = mulberry32(seed);
  const b: Builder = { segments: [], lastY: 0 };
  const seg = cfg.segmentLength;
  const maxAbsY = seg * 80;
  const closing = 160;

  addSection(b, 0, 80, 0, 0, 0); // starting grid straight

  while (b.segments.length < cfg.trackSegments - closing) {
    const kind = pick(rng, ['straight', 'curve', 'curve', 'hill', 'curvyHill', 'sCurve'] as const);
    const dir = rng() < 0.5 ? -1 : 1;
    const riseFor = (lo: number, hi: number): number => {
      let r = (rng() < 0.5 ? -1 : 1) * between(rng, lo, hi) * seg;
      if (Math.abs(b.lastY + r) > maxAbsY) r = -r;
      return r;
    };
    switch (kind) {
      case 'straight':
        addSection(b, 10, Math.round(between(rng, 25, 70)), 10, 0, 0);
        break;
      case 'curve': {
        const len = Math.round(between(rng, 25, 60));
        addSection(b, len, Math.round(between(rng, 20, 70)), len, dir * between(rng, 1.5, 5), 0);
        break;
      }
      case 'hill': {
        const len = Math.round(between(rng, 30, 60));
        addSection(b, len, len, len, 0, riseFor(15, 45));
        break;
      }
      case 'curvyHill': {
        const len = Math.round(between(rng, 30, 55));
        addSection(b, len, len, len, dir * between(rng, 2, 4.5), riseFor(10, 35));
        break;
      }
      case 'sCurve': {
        const len = Math.round(between(rng, 20, 35));
        const c = between(rng, 2, 4);
        addSection(b, len, len, len, dir * c, 0);
        addSection(b, len, len, len, -dir * c, 0);
        break;
      }
    }
  }

  // Return to height 0 and finish on a straight.
  addSection(b, 40, 40, 40, 0, -b.lastY);
  addSection(b, 0, Math.max(10, cfg.trackSegments - b.segments.length), 0, 0, 0);

  // Snap the seam exactly to 0 to absorb floating point drift.
  const last = b.segments[b.segments.length - 1];
  b.segments[b.segments.length - 1] = { ...last, y2: 0 };

  return { segments: b.segments, length: b.segments.length * seg };
}

export function segmentAt(track: Track, z: number, cfg: LonghaulConfig): Segment {
  const n = track.segments.length;
  return track.segments[mod(Math.floor(z / cfg.segmentLength), n)];
}

/** Interpolated road height at world z. */
export function heightAt(track: Track, z: number, cfg: LonghaulConfig): number {
  const s = segmentAt(track, z, cfg);
  const t = mod(z, cfg.segmentLength) / cfg.segmentLength;
  return s.y1 + (s.y2 - s.y1) * t;
}
