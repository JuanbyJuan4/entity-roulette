import type { KillerEdits } from './types';

export function norm(name: string): string {
  return name.trim().toLowerCase();
}

export function effectiveKillers(remote: string[], edits: KillerEdits): string[] {
  const removed = new Set(edits.removed.map(norm));
  const seen = new Set<string>();
  const result: string[] = [];

  const append = (name: string): void => {
    const trimmed = name.trim();
    if (trimmed === '') return;
    const key = norm(trimmed);
    if (removed.has(key) || seen.has(key)) return;
    seen.add(key);
    result.push(trimmed);
  };

  for (const name of remote) append(name);
  for (const name of edits.custom) append(name);
  return result;
}

export function addCustomEdits(edits: KillerEdits, name: string): KillerEdits {
  const trimmed = name.trim();
  if (trimmed === '') return { removed: [...edits.removed], custom: [...edits.custom] };

  const key = norm(trimmed);
  const removed = edits.removed.filter((entry) => norm(entry) !== key);
  const alreadyCustom = edits.custom.some((entry) => norm(entry) === key);
  const custom = alreadyCustom ? [...edits.custom] : [...edits.custom, trimmed];
  return { removed, custom };
}

export function removeKillerEdits(edits: KillerEdits, name: string): KillerEdits {
  const key = norm(name);
  if (key === '') return { removed: [...edits.removed], custom: [...edits.custom] };

  const hasRemoved = edits.removed.some((entry) => norm(entry) === key);
  const removed = hasRemoved ? [...edits.removed] : [...edits.removed, key];
  const custom = edits.custom.filter((entry) => norm(entry) !== key);
  return { removed, custom };
}

export function resetEdits(): KillerEdits {
  return { removed: [], custom: [] };
}
