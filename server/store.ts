import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { norm } from '../shared/killers';
import { defaultStoredSettings, parseStoredSettings } from '../shared/settings';
import type { KillerEdits, LastRemote, PersistedState, SeedData, SpinEvent } from '../shared/types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseNormalizedList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const key = norm(entry);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
  }
  return result;
}

function parseEdits(value: unknown): KillerEdits {
  const raw = isRecord(value) ? value : {};
  return {
    removed: parseNormalizedList(raw.removed),
    custom: parseNormalizedList(raw.custom),
  };
}

function parseLastRemote(value: unknown): LastRemote | null {
  if (!isRecord(value)) return null;
  const { killers, savedAt } = value;
  if (!Array.isArray(killers) || typeof savedAt !== 'string') return null;
  if (!killers.every((name) => typeof name === 'string' && name.trim() !== '')) return null;
  return {
    killers: killers.map((name) => (name as string).trim()),
    savedAt,
  };
}

function parseLastSpin(value: unknown): SpinEvent | null {
  if (!isRecord(value)) return null;
  const { spinId, winner, winnerIndex, durationMs, startedAt } = value;
  if (typeof spinId !== 'string' || typeof winner !== 'string') return null;
  if (
    typeof winnerIndex !== 'number' ||
    !Number.isFinite(winnerIndex) ||
    typeof durationMs !== 'number' ||
    !Number.isFinite(durationMs) ||
    typeof startedAt !== 'number' ||
    !Number.isFinite(startedAt)
  ) {
    return null;
  }
  return { spinId, winner, winnerIndex, durationMs, startedAt };
}

export function defaultPersistedState(): PersistedState {
  return {
    edits: { removed: [], custom: [] },
    lastRemote: null,
    lastSpin: null,
    settings: defaultStoredSettings(),
  };
}

export function parsePersistedState(raw: unknown): PersistedState {
  if (!isRecord(raw)) return defaultPersistedState();
  return {
    edits: parseEdits(raw.edits),
    lastRemote: parseLastRemote(raw.lastRemote),
    lastSpin: parseLastSpin(raw.lastSpin),
    settings: parseStoredSettings(raw.settings),
  };
}

export async function loadPersistedState(filePath: string): Promise<PersistedState> {
  try {
    const content = await readFile(filePath, 'utf8');
    const parsed: unknown = JSON.parse(content);
    return parsePersistedState(parsed);
  } catch {
    return defaultPersistedState();
  }
}

const writeQueues = new Map<string, Promise<void>>();

export function savePersistedState(filePath: string, state: PersistedState): Promise<void> {
  const key = path.resolve(filePath);
  const payload = JSON.stringify(state, null, 2);
  const previous = writeQueues.get(key) ?? Promise.resolve();
  const write = previous.catch(() => {}).then(async () => {
    await mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    await writeFile(tmpPath, payload, 'utf8');
    await rename(tmpPath, filePath);
  });
  writeQueues.set(key, write);
  void write.then(
    () => {
      if (writeQueues.get(key) === write) writeQueues.delete(key);
    },
    () => {
      if (writeQueues.get(key) === write) writeQueues.delete(key);
    },
  );
  return write;
}

export async function loadSeed(filePath: string): Promise<SeedData> {
  try {
    const content = await readFile(filePath, 'utf8');
    const parsed: unknown = JSON.parse(content);
    if (!isRecord(parsed) || !Array.isArray(parsed.killers)) {
      return { killers: [], updatedAt: null };
    }

    const seen = new Set<string>();
    const killers: string[] = [];
    for (const entry of parsed.killers) {
      if (typeof entry !== 'string') continue;
      const trimmed = entry.trim();
      if (trimmed === '') continue;
      const key = norm(trimmed);
      if (seen.has(key)) continue;
      seen.add(key);
      killers.push(trimmed);
    }

    const updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null;
    return { killers, updatedAt };
  } catch {
    return { killers: [], updatedAt: null };
  }
}
