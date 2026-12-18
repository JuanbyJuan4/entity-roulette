import { describe, expect, it } from 'vitest';
import {
  buildReel,
  CARD_GAP,
  CARD_WIDTH,
  offsetForSlot,
  portraitFor,
  slotAtOffset,
  SPIN_MIN_TRAVEL,
  spinTargetSlot,
} from '../src/reel';

const VIEWPORT = 720;
const STRIDE = CARD_WIDTH + CARD_GAP;

describe('offsetForSlot', () => {
  it('usa las constantes de tarjeta 112x148 con gap 14', () => {
    expect(CARD_WIDTH).toBe(112);
    expect(CARD_GAP).toBe(14);
  });

  it('centra la tarjeta del slot bajo el marcador', () => {
    for (const slot of [0, 1, 5, 44]) {
      const offset = offsetForSlot(slot, VIEWPORT);
      const center = slot * STRIDE + CARD_WIDTH / 2 + offset;
      expect(center).toBe(VIEWPORT / 2);
    }
  });
});

describe('slotAtOffset', () => {
  it('es la inversa de offsetForSlot y cambia a mitad de camino entre ranuras', () => {
    for (const slot of [0, 1, 7, 120]) {
      expect(slotAtOffset(offsetForSlot(slot, VIEWPORT), VIEWPORT)).toBe(slot);
    }
    const base = offsetForSlot(3, VIEWPORT);
    expect(slotAtOffset(base - STRIDE * 0.4, VIEWPORT)).toBe(3);
    expect(slotAtOffset(base - STRIDE * 0.6, VIEWPORT)).toBe(4);
  });
});

describe('spinTargetSlot', () => {
  it('cae en el ganador, siempre hacia adelante y recorre entre SPIN_MIN_TRAVEL y una vuelta más', () => {
    for (const n of [1, 3, 45]) {
      for (const current of [0, 7, 90]) {
        for (let winner = 0; winner < n; winner += 1) {
          const slot = spinTargetSlot(current, winner, n);
          expect(slot % n).toBe(winner);
          expect(slot - current).toBeGreaterThanOrEqual(SPIN_MIN_TRAVEL);
          expect(slot - current).toBeLessThan(SPIN_MIN_TRAVEL + n);
        }
      }
    }
  });

  it('la cinta tiene tarjetas para el giro más largo desde el reposo', () => {
    for (const n of [1, 3, 45]) {
      const killers = Array.from({ length: n }, (_, index) => `K${index}`);
      for (let winner = 0; winner < n; winner += 1) {
        const rest = buildReel(killers, winner, VIEWPORT).targetSlot;
        for (let next = 0; next < n; next += 1) {
          const slot = spinTargetSlot(rest, next, n);
          expect(slot + 4).toBeLessThan(buildReel(killers, 0, VIEWPORT).cards.length);
        }
      }
    }
  });
});

describe('buildReel', () => {
  it.each([1, 3, 45])('construye una cinta válida para n = %i', (n) => {
    const killers = Array.from({ length: n }, (_, index) => `Killer ${index}`);
    const winnerIndex = n - 1;

    const layout = buildReel(killers, winnerIndex, VIEWPORT);

    expect(layout.cards.length).toBeGreaterThanOrEqual(48);
    expect(layout.targetSlot).toBeGreaterThanOrEqual(0);
    expect(layout.targetSlot).toBeLessThan(layout.cards.length);
    expect(layout.cards[layout.targetSlot].slot).toBe(layout.targetSlot);
    expect(layout.cards[layout.targetSlot].killer).toBe(killers[winnerIndex]);
    expect(layout.targetOffset).toBe(offsetForSlot(layout.targetSlot, VIEWPORT));
    expect(new Set(layout.cards.map((card) => card.key)).size).toBe(layout.cards.length);
  });

  it('normaliza winnerIndex negativo o fuera de rango', () => {
    const killers = ['A', 'B', 'C'];

    expect(buildReel(killers, -1, VIEWPORT).cards[buildReel(killers, -1, VIEWPORT).targetSlot].killer).toBe('C');
    expect(buildReel(killers, 4, VIEWPORT).cards[buildReel(killers, 4, VIEWPORT).targetSlot].killer).toBe('B');
  });

  it('con n === 0 devuelve un layout vacío', () => {
    expect(buildReel([], 0, VIEWPORT)).toEqual({
      cards: [],
      targetSlot: 0,
      targetOffset: 0,
    });
  });
});

describe('portraitFor', () => {
  const portraits: Record<string, string> = {
    'the onryō': '/portraits/the-onryo.png',
  };

  it('encuentra el retrato normalizando el nombre', () => {
    expect(portraitFor(portraits, '  The Onryō ')).toBe('/portraits/the-onryo.png');
  });

  it('devuelve null si no existe o está vacío', () => {
    expect(portraitFor(portraits, 'The Nurse')).toBeNull();
    expect(portraitFor({ 'the nurse': '' }, 'The Nurse')).toBeNull();
    expect(
      portraitFor({ 'the nurse': 123 as unknown as string }, 'The Nurse'),
    ).toBeNull();
  });
});
