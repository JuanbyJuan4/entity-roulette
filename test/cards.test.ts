import { describe, expect, it } from 'vitest';
import {
  CARD_COUNT,
  CARD_FAN_POSES,
  cardFlickerIndex,
  cardShufflePose,
  cardWinnerIndex,
} from '../src/cards';

describe('cards helpers', () => {
  it('define 5 cartas y 5 poses en abanico', () => {
    expect(CARD_COUNT).toBe(5);
    expect(CARD_FAN_POSES.length).toBe(5);
  });

  it('la pose central es simétrica, sin rotación, escala 1 y z máximo', () => {
    const center = CARD_FAN_POSES[2];
    expect(center.x).toBe(0);
    expect(center.rotation).toBe(0);
    expect(center.scale).toBe(1);
    const others = CARD_FAN_POSES.filter((_, index) => index !== 2);
    expect(center.z).toBeGreaterThan(Math.max(...others.map((pose) => pose.z)));
  });

  it('las poses laterales son simétricas alrededor de la central', () => {
    expect(CARD_FAN_POSES[0].x).toBe(-CARD_FAN_POSES[4].x);
    expect(CARD_FAN_POSES[1].x).toBe(-CARD_FAN_POSES[3].x);
    expect(CARD_FAN_POSES[0].rotation).toBe(-CARD_FAN_POSES[4].rotation);
    expect(CARD_FAN_POSES[1].rotation).toBe(-CARD_FAN_POSES[3].rotation);
    expect(CARD_FAN_POSES[0].scale).toBe(CARD_FAN_POSES[4].scale);
    expect(CARD_FAN_POSES[1].scale).toBe(CARD_FAN_POSES[3].scale);
  });

  it('cardWinnerIndex encuentra el ganador exacto o cae al primero', () => {
    expect(cardWinnerIndex(['A', 'B'], 'B')).toBe(1);
    expect(cardWinnerIndex(['A', 'B'], 'X')).toBe(0);
    expect(cardWinnerIndex(['A', 'B'], null)).toBe(0);
    expect(cardWinnerIndex([], 'A')).toBe(-1);
    expect(cardWinnerIndex([], null)).toBe(-1);
  });

  it('cardFlickerIndex es determinista y queda dentro del rango', () => {
    for (const count of [3, 45]) {
      for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
        const value = cardFlickerIndex(progress, count);
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(count);
        expect(cardFlickerIndex(progress, count)).toBe(value);
      }
    }
    expect(cardFlickerIndex(0.5, 0)).toBe(-1);
    expect(cardFlickerIndex(0.5, -2)).toBe(-1);
  });

  it('cardFlickerIndex limita el progreso a 0..1', () => {
    expect(cardFlickerIndex(-1, 7)).toBe(cardFlickerIndex(0, 7));
    expect(cardFlickerIndex(2, 7)).toBe(cardFlickerIndex(1, 7));
  });

  it('cardShufflePose arranca y termina en reposo para todos los slots', () => {
    for (let slot = 0; slot < CARD_COUNT; slot += 1) {
      expect(cardShufflePose(0, slot)).toEqual({ dx: 0, dy: 0, rotate: 0 });
      expect(cardShufflePose(1, slot)).toEqual({ dx: 0, dy: 0, rotate: 0 });
    }
  });

  it('cardShufflePose se mueve a mitad del barajado con valores finitos', () => {
    let anyNonZero = false;
    for (let slot = 0; slot < CARD_COUNT; slot += 1) {
      const pose = cardShufflePose(0.5, slot);
      expect(Number.isFinite(pose.dx)).toBe(true);
      expect(Number.isFinite(pose.dy)).toBe(true);
      expect(Number.isFinite(pose.rotate)).toBe(true);
      if (pose.dx !== 0 || pose.dy !== 0 || pose.rotate !== 0) anyNonZero = true;
    }
    expect(anyNonZero).toBe(true);
  });
});
