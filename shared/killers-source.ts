import { norm } from './killers';

export const KILLERS_SOURCE_URL = 'https://dbd.tricky.lol/api/characters';
export const MIN_KILLERS = 20;

const FORMAT_ERROR = 'Formato de respuesta inesperado';
const EMPTY_ERROR = 'La fuente no contiene killers';

type CharacterEntry = { name: string; role?: unknown };

function collectUnique(names: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const name of names) {
    const trimmed = name.trim();
    if (trimmed === '') continue;
    const key = norm(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

function parseEntry(value: unknown): CharacterEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(FORMAT_ERROR);
  }
  const name = (value as { name?: unknown }).name;
  if (typeof name !== 'string') throw new Error(FORMAT_ERROR);
  return { name, role: (value as { role?: unknown }).role };
}

function isKiller(entry: CharacterEntry): boolean {
  return typeof entry.role === 'string' && entry.role.trim().toLowerCase() === 'killer';
}

export function extractKillers(raw: unknown): string[] {
  const names: string[] = [];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        names.push(item);
        continue;
      }
      const entry = parseEntry(item);
      if (isKiller(entry)) names.push(entry.name);
    }
  } else if (typeof raw === 'object' && raw !== null) {
    const entries = Object.values(raw as Record<string, unknown>);
    if (entries.length === 0) throw new Error(FORMAT_ERROR);
    for (const item of entries) {
      const entry = parseEntry(item);
      if (isKiller(entry)) names.push(entry.name);
    }
  } else {
    throw new Error(FORMAT_ERROR);
  }

  const killers = collectUnique(names);
  if (killers.length === 0) throw new Error(EMPTY_ERROR);
  return killers;
}

export function isValidRemoteKillers(killers: string[]): boolean {
  return (
    killers.length >= MIN_KILLERS &&
    killers.every((name) => typeof name === 'string' && name.trim() !== '')
  );
}
