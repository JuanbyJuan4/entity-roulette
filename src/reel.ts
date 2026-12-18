import { norm } from '../shared/killers';

export const CARD_WIDTH = 112;
export const CARD_GAP = 14;
/** Tarjetas mínimas que recorre un giro antes de llegar al ganador. */
export const SPIN_MIN_TRAVEL = 50;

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

/** Inversa de offsetForSlot: la ranura que queda bajo la marca central con ese desplazamiento. */
export function slotAtOffset(offset: number, viewportWidth: number): number {
  return Math.round((viewportWidth / 2 - CARD_WIDTH / 2 - offset) / (CARD_WIDTH + CARD_GAP));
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
  // Vueltas extra a la derecha para que un giro pueda recorrer SPIN_MIN_TRAVEL tarjetas
  // (más hasta una vuelta para llegar al ganador) desde cualquier posición de reposo.
  const spinCycles = Math.ceil((SPIN_MIN_TRAVEL + n + 8) / n);

  const cards: ReelCardItem[] = [];
  for (let slot = 0; slot < (cycles + spinCycles) * n; slot += 1) {
    const killer = killers[slot % n];
    cards.push({ key: `${slot}-${killer}`, killer, slot });
  }

  return {
    cards,
    targetSlot,
    targetOffset: offsetForSlot(targetSlot, viewportWidth),
  };
}

/**
 * Ranura de destino de un giro: la primera del ganador que queda al menos
 * SPIN_MIN_TRAVEL tarjetas por delante de la actual. El giro siempre avanza.
 */
export function spinTargetSlot(currentSlot: number, winnerIndex: number, n: number): number {
  const normalized = ((winnerIndex % n) + n) % n;
  const minSlot = currentSlot + SPIN_MIN_TRAVEL;
  const base = Math.ceil((minSlot - normalized) / n) * n + normalized;
  return base;
}

export function portraitFor(portraits: Record<string, string>, name: string): string | null {
  const value = portraits[norm(name)];
  return typeof value === 'string' && value !== '' ? value : null;
}
