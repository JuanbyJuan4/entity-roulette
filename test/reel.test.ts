import { describe, expect, it } from 'vitest';
import {
  buildReel,
  CARD_GAP,
  CARD_WIDTH,
  offsetForSlot,
  portraitFor,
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
