import { norm } from '../shared/killers';

export const CARD_WIDTH = 112;
export const CARD_GAP = 14;

export interface ReelCardItem {
  key: string;
  killer: string;
  slot: number;
}

export interface ReelLayout {
  cards: ReelCardItem[];
  targetSlot: number;
  targetOffset: number;
}

export function offsetForSlot(slot: number, viewportWidth: number): number {
  return viewportWidth / 2 - (slot * (CARD_WIDTH + CARD_GAP) + CARD_WIDTH / 2);
}

export function buildReel(
  killers: string[],
  winnerIndex: number,
  viewportWidth: number,
): ReelLayout {
  const n = killers.length;
  if (n === 0) {
    return { cards: [], targetSlot: 0, targetOffset: 0 };
  }

  const cycles = Math.max(3, Math.ceil(48 / n));
  const targetCycle = cycles - 2;
  const normalized = ((winnerIndex % n) + n) % n;
  const targetSlot = targetCycle * n + normalized;

  const cards: ReelCardItem[] = [];
  for (let slot = 0; slot < cycles * n; slot += 1) {
    const killer = killers[slot % n];
    cards.push({ key: `${slot}-${killer}`, killer, slot });
  }

  return {
    cards,
    targetSlot,
    targetOffset: offsetForSlot(targetSlot, viewportWidth),
  };
}

export function portraitFor(portraits: Record<string, string>, name: string): string | null {
  const value = portraits[norm(name)];
  return typeof value === 'string' && value !== '' ? value : null;
}
