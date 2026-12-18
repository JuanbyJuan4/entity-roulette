import { describe, expect, it } from 'vitest';
import { easeOutQuart } from '../shared/roulette';
import {
  SLOT_CELL_GAP,
  SLOT_CELL_HEIGHT,
  SLOT_MIN_TRAVEL,
  SLOT_REEL_COUNT,
  SLOT_STOP_FRACTIONS,
  buildSlotReels,
  slotOffsetForCell,
  slotReelProgress,
  slotSpinTarget,
} from '../src/slots';

function makeKillers(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `Killer ${index}`);
}

describe('slots helpers', () => {
  it('define 3 carriles con las fracciones de parada y métricas esperadas', () => {
    expect(SLOT_REEL_COUNT).toBe(3);
    expect(SLOT_STOP_FRACTIONS).toEqual([0.55, 0.78, 1]);
    expect(SLOT_CELL_HEIGHT).toBe(84);
    expect(SLOT_CELL_GAP).toBe(8);
    expect(SLOT_MIN_TRAVEL).toBe(18);
  });

  it('slotOffsetForCell centra la celda en la mitad del viewport', () => {
    const viewportHeight = 180;
    const stride = SLOT_CELL_HEIGHT + SLOT_CELL_GAP;
    for (const slot of [0, 1, 6, 42]) {
      const offset = slotOffsetForCell(slot, viewportHeight);
      expect(offset).toBe(
        viewportHeight / 2 - (slot * stride + SLOT_CELL_HEIGHT / 2),
      );
      expect(slot * stride + SLOT_CELL_HEIGHT / 2 + offset).toBe(viewportHeight / 2);
    }
  });

  it('buildSlotReels con lista vacía devuelve un layout vacío', () => {
    expect(buildSlotReels([], 0, 180)).toEqual({
      cells: [],
      restSlot: 0,
      restOffset: 0,
    });
  });

  it.each([
    [1, 0],
    [1, 1],
    [3, 0],
    [3, 2],
    [45, 0],
    [45, 44],
  ])(
    'buildSlotReels para n=%i y winnerIndex=%i arma celdas y centra al ganador',
    (n, winnerIndex) => {
      const killers = makeKillers(n);
      const viewportHeight = 180;
      const cycles = Math.max(2, Math.ceil(12 / n));
      const spinCycles = Math.ceil((SLOT_MIN_TRAVEL + n + 4) / n);
      const normalized = ((winnerIndex % n) + n) % n;
      const targetCycle = Math.max(1, cycles - 2);

      const layout = buildSlotReels(killers, winnerIndex, viewportHeight);

      expect(layout.cells.length).toBe((cycles + spinCycles) * n);
      expect(layout.restSlot).toBe(targetCycle * n + normalized);
      expect(layout.restSlot).toBeGreaterThanOrEqual(1);
      expect(layout.cells.length).toBeGreaterThan(layout.restSlot + 1);
      expect(layout.cells[layout.restSlot].killer).toBe(killers[normalized]);
      expect(layout.restOffset).toBe(slotOffsetForCell(layout.restSlot, viewportHeight));
      expect(layout.cells.every((cell, index) => cell.slot === index)).toBe(true);
      expect(layout.cells.every((cell) => cell.killer === killers[cell.slot % n])).toBe(true);
      expect(layout.cells[0].key).toBe(`0-${killers[0]}`);
    },
  );

  it('slotSpinTarget devuelve el primer slot del ganador al menos SLOT_MIN_TRAVEL por delante', () => {
    for (const n of [1, 3, 45]) {
      const killers = makeKillers(n);
      for (const currentSlot of [0, 5, 37]) {
        for (const winnerIndex of [0, n - 1]) {
          const target = slotSpinTarget(currentSlot, winnerIndex, n);
          expect(target).toBeGreaterThanOrEqual(currentSlot + SLOT_MIN_TRAVEL);
          expect(target % n).toBe(((winnerIndex % n) + n) % n);
          expect(killers[target % n]).toBe(killers[winnerIndex]);
          // Es el primero: uno menos ya no cumple la distancia mínima.
          expect(target - n).toBeLessThan(currentSlot + SLOT_MIN_TRAVEL);
        }
      }
    }
  });

  it('slotReelProgress va de 0 a 1, es monótona y cada carril para en su fracción', () => {
    for (let reel = 0; reel < SLOT_REEL_COUNT; reel += 1) {
      expect(slotReelProgress(0, reel)).toBe(0);
      expect(slotReelProgress(SLOT_STOP_FRACTIONS[reel], reel)).toBe(1);
      if (0.9 >= SLOT_STOP_FRACTIONS[reel]) {
        expect(slotReelProgress(0.9, reel)).toBe(1);
      } else {
        expect(slotReelProgress(0.9, reel)).toBeLessThan(1);
      }
      expect(slotReelProgress(1, reel)).toBe(1);
      expect(slotReelProgress(-0.5, reel)).toBe(0);
      expect(slotReelProgress(1.5, reel)).toBe(1);

      let previous = 0;
      for (let step = 1; step <= 100; step += 1) {
        const value = slotReelProgress(step / 100, reel);
        expect(value).toBeGreaterThanOrEqual(previous);
        expect(value).toBeLessThanOrEqual(1);
        previous = value;
      }
    }
  });

  it('slotReelProgress en 0.6 ya tiene el carril 0 en 1 mientras el carril 2 sigue por debajo', () => {
    expect(slotReelProgress(0.6, 0)).toBe(1);
    expect(slotReelProgress(0.6, 2)).toBeLessThan(1);
    expect(slotReelProgress(0.6, 2)).toBe(easeOutQuart(0.6));
    expect(slotReelProgress(0.5, 1)).toBe(easeOutQuart(0.5 / SLOT_STOP_FRACTIONS[1]));
  });
});
