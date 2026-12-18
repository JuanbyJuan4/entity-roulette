import { easeOutQuart } from '../shared/roulette';

export const SLOT_REEL_COUNT = 3;
export const SLOT_STOP_FRACTIONS: readonly [number, number, number] = [0.55, 0.78, 1];
export const SLOT_CELL_HEIGHT = 84;
export const SLOT_CELL_GAP = 8;
export const SLOT_MIN_TRAVEL = 18;

export interface SlotCell {
  key: string;
  killer: string;
  slot: number;
}

export interface SlotReelLayout {
  cells: SlotCell[];
  restSlot: number;
  restOffset: number;
}

export function slotOffsetForCell(slot: number, viewportHeight: number): number {
  const stride = SLOT_CELL_HEIGHT + SLOT_CELL_GAP;
  return viewportHeight / 2 - (slot * stride + SLOT_CELL_HEIGHT / 2);
}

export function buildSlotReels(
  killers: string[],
  winnerIndex: number,
  viewportHeight: number,
): SlotReelLayout {
  const n = killers.length;
  if (n === 0) {
    return { cells: [], restSlot: 0, restOffset: 0 };
  }

  const cycles = Math.max(2, Math.ceil(12 / n));
  const spinCycles = Math.ceil((SLOT_MIN_TRAVEL + n + 4) / n);
  const targetCycle = Math.max(1, cycles - 2);
  const normalized = ((winnerIndex % n) + n) % n;
  const restSlot = targetCycle * n + normalized;

  const cells: SlotCell[] = [];
  const total = (cycles + spinCycles) * n;
  for (let slot = 0; slot < total; slot += 1) {
    const killer = killers[slot % n];
    cells.push({ key: `${slot}-${killer}`, killer, slot });
  }

  return {
    cells,
    restSlot,
    restOffset: slotOffsetForCell(restSlot, viewportHeight),
  };
}

/**
 * Ranura de destino de un giro: la primera del ganador que queda al menos
 * SLOT_MIN_TRAVEL celdas por delante de la actual. El giro siempre avanza.
 */
export function slotSpinTarget(currentSlot: number, winnerIndex: number, n: number): number {
  const normalized = ((winnerIndex % n) + n) % n;
  const minSlot = currentSlot + SLOT_MIN_TRAVEL;
  return Math.ceil((minSlot - normalized) / n) * n + normalized;
}

export function slotReelProgress(progress: number, reelIndex: number): number {
  const clamped = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const fraction = SLOT_STOP_FRACTIONS[reelIndex] ?? 1;
  const local = Math.min(1, clamped / fraction);
  return easeOutQuart(local);
}
