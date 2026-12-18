import { describe, expect, it } from 'vitest';
import { POINTER_ANGLE, easeOutCubic, pickIndex, sectorCenter, targetRotation } from '../shared/roulette';

const mod = (a: number, m: number) => ((a % m) + m) % m;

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

describe('sectorCenter', () => {
  it('centra el sector', () => {
    expect(sectorCenter(0, 4)).toBeCloseTo(Math.PI / 4);
    expect(sectorCenter(2, 4)).toBeCloseTo((2.5 * Math.PI) / 2);
  });
});

describe('targetRotation', () => {
  it('alinea el centro del sector ganador con el puntero', () => {
    for (const [idx, n] of [[0, 3], [2, 3], [4, 45], [0, 1]] as const) {
      const R = targetRotation(0, idx, n);
      expect(R).toBeGreaterThanOrEqual(4 * 2 * Math.PI);
      expect(mod(sectorCenter(idx, n) + R - POINTER_ANGLE, 2 * Math.PI)).toBeCloseTo(0, 9);
    }
  });
  it('respeta la rotación actual y extraTurns', () => {
    const current = targetRotation(0, 1, 5);
    const next = targetRotation(current, 3, 5);
    expect(next).toBeGreaterThanOrEqual(current + 4 * 2 * Math.PI);
    expect(mod(sectorCenter(3, 5) + next - POINTER_ANGLE, 2 * Math.PI)).toBeCloseTo(0, 9);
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
