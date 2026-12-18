export function pickIndex(count: number, random: () => number = Math.random): number {
  if (count <= 0) return -1;
  return Math.floor(random() * count);
}

export function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** Arranque brusco y frenada larga. */
export function easeOutQuart(t: number): number {
  return 1 - (1 - t) ** 4;
}
