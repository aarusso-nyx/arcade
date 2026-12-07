import { DEFAULT_CONFIG } from './config';
import { buildTrack, heightAt, segmentAt } from './track';

describe('Long Haul track', () => {
  it('is deterministic for a seed and differs across seeds', () => {
    const a = buildTrack(DEFAULT_CONFIG, 7);
    const b = buildTrack(DEFAULT_CONFIG, 7);
    const c = buildTrack(DEFAULT_CONFIG, 8);
    expect(a.segments.map((s) => s.curve)).toEqual(b.segments.map((s) => s.curve));
    expect(a.segments.map((s) => s.curve)).not.toEqual(c.segments.map((s) => s.curve));
  });

  it('closes the loop flat at height 0 with continuous heights', () => {
    const t = buildTrack(DEFAULT_CONFIG);
    const segs = t.segments;
    expect(segs[0].y1).toBe(0);
    expect(segs[segs.length - 1].y2).toBe(0);
    expect(segs[segs.length - 1].curve).toBe(0);
    for (let i = 1; i < segs.length; i++) {
      expect(Math.abs(segs[i].y1 - segs[i - 1].y2)).toBeLessThan(1e-6);
    }
    expect(t.length).toBe(segs.length * DEFAULT_CONFIG.segmentLength);
    expect(segs.length).toBeGreaterThanOrEqual(DEFAULT_CONFIG.trackSegments);
  });

  it('has both left and right bends and some hills', () => {
    const segs = buildTrack(DEFAULT_CONFIG).segments;
    expect(segs.some((s) => s.curve > 1)).toBeTrue();
    expect(segs.some((s) => s.curve < -1)).toBeTrue();
    expect(segs.some((s) => Math.abs(s.y1) > DEFAULT_CONFIG.segmentLength * 5)).toBeTrue();
  });

  it('wraps lookups around the loop, including negative z', () => {
    const t = buildTrack(DEFAULT_CONFIG);
    const L = t.length;
    expect(segmentAt(t, 1234 + L * 3, DEFAULT_CONFIG)).toBe(segmentAt(t, 1234, DEFAULT_CONFIG));
    expect(segmentAt(t, -1, DEFAULT_CONFIG)).toBe(t.segments[t.segments.length - 1]);
    expect(heightAt(t, 5000 + L, DEFAULT_CONFIG)).toBeCloseTo(heightAt(t, 5000, DEFAULT_CONFIG), 6);
  });
});
