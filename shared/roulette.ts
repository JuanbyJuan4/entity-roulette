export const POINTER_ANGLE = -Math.PI / 2;

export function pickIndex(count: number, random: () => number = Math.random): number {
  if (count <= 0) return -1;
  return Math.floor(random() * count);
}

export function sectorCenter(index: number, count: number): number {
  return (index + 0.5) * ((2 * Math.PI) / count);
}

export function targetRotation(
  current: number,
  winnerIndex: number,
  count: number,
  extraTurns = 4,
): number {
  const raw = POINTER_ANGLE - sectorCenter(winnerIndex, count);
  const turns = Math.ceil((current + extraTurns * 2 * Math.PI - raw) / (2 * Math.PI));
  return raw + turns * 2 * Math.PI;
}

export function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}
