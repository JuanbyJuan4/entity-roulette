export const CARD_COUNT = 5;

export interface CardPose {
  x: number;
  rotation: number;
  scale: number;
  z: number;
}

/** Abanico simétrico de 5 cartas; la central (índice 2) queda al frente. */
export const CARD_FAN_POSES: readonly CardPose[] = [
  { x: -150, rotation: -18, scale: 0.88, z: 1 },
  { x: -82, rotation: -9, scale: 0.94, z: 2 },
  { x: 0, rotation: 0, scale: 1, z: 5 },
  { x: 82, rotation: 9, scale: 0.94, z: 2 },
  { x: 150, rotation: 18, scale: 0.88, z: 1 },
];

export function cardWinnerIndex(killers: string[], winner: string | null): number {
  if (killers.length === 0) return -1;
  if (winner !== null) {
    const index = killers.indexOf(winner);
    if (index >= 0) return index;
  }
  return 0;
}

/** Índice determinista de la carta que parpadea en la central durante el barajado. */
export function cardFlickerIndex(progress: number, count: number): number {
  if (count <= 0) return -1;
  const clamped = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  return Math.floor(clamped * 1000) % count;
}

/** Oscilación amortiguada de cada carta durante el barajado; 0 en los extremos. */
export function cardShufflePose(
  progress: number,
  slot: number,
): { dx: number; dy: number; rotate: number } {
  const clamped = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 1;
  if (clamped === 0 || clamped === 1) {
    return { dx: 0, dy: 0, rotate: 0 };
  }
  const envelope = Math.sin(Math.PI * clamped) ** 2;
  const angle = clamped * Math.PI * 4 + slot * 1.3;
  const direction = slot % 2 === 0 ? 1 : -1;
  return {
    dx: Math.cos(angle) * 28 * envelope * direction,
    dy: -Math.abs(Math.sin(angle)) * 16 * envelope,
    rotate: Math.sin(angle) * 12 * envelope * direction,
  };
}
