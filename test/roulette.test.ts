import { describe, expect, it } from 'vitest';
import { easeOutCubic, pickIndex } from '../shared/roulette';

describe('pickIndex', () => {
  it('devuelve -1 con count <= 0', () => {
    expect(pickIndex(0)).toBe(-1);
    expect(pickIndex(-3)).toBe(-1);
  });
  it('devuelve un entero en [0, count)', () => {
    for (const r of [0, 0.25, 0.5, 0.75, 0.9999]) {
      const i = pickIndex(3, () => r);
      expect(Number.isInteger(i)).toBe(true);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(3);
    }
  });
  it('usa random determinista', () => {
    expect(pickIndex(3, () => 0.999)).toBe(2);
    expect(pickIndex(3, () => 0)).toBe(0);
  });
});

describe('easeOutCubic', () => {
  it('extremos y monotonía', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.25)).toBeLessThan(easeOutCubic(0.5));
    expect(easeOutCubic(0.5)).toBeLessThan(easeOutCubic(0.75));
  });
});
