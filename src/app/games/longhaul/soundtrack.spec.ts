import { GEAR_TOPS, gearFor, noteFrequency, THEME } from './soundtrack';

describe('Long Haul soundtrack helpers', () => {
  it('maps speed to five gears with an rpm drop at every shift', () => {
    expect(gearFor(0).gear).toBe(1);
    expect(gearFor(1).gear).toBe(5);
    let prev = gearFor(0);
    for (let p = 0.005; p <= 1; p += 0.005) {
      const g = gearFor(p);
      expect(g.gear).toBeGreaterThanOrEqual(prev.gear);
      if (g.gear > prev.gear) expect(g.rpm).toBeLessThan(prev.rpm);
      else expect(g.rpm).toBeGreaterThanOrEqual(prev.rpm - 1e-9);
      expect(g.rpm).toBeGreaterThan(0);
      expect(g.rpm).toBeLessThanOrEqual(1);
      prev = g;
    }
    expect(GEAR_TOPS.length).toBe(5);
  });

  it('converts note names to equal-tempered frequencies', () => {
    expect(noteFrequency('A4')).toBeCloseTo(440, 6);
    expect(noteFrequency('A3')).toBeCloseTo(220, 6);
    expect(noteFrequency('C4')).toBeCloseTo(261.626, 2);
    expect(noteFrequency('F#3')).toBeCloseTo(184.997, 2);
    expect(() => noteFrequency('H2')).toThrow();
  });

  it('has a well-formed theme loop', () => {
    expect(THEME.lead.length).toBe(THEME.bass.length);
    expect(THEME.lead.length % 8).toBe(0);
    for (const n of [...THEME.lead, ...THEME.bass]) if (n) expect(noteFrequency(n)).toBeGreaterThan(50);
  });
});
