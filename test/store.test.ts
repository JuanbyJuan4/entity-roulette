import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  defaultPersistedState,
  loadPersistedState,
  loadSeed,
  parsePersistedState,
  savePersistedState,
} from '../server/store';
import type { PersistedState } from '../shared/types';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'ruleta-store-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  const { rm } = await import('node:fs/promises');
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('defaultPersistedState', () => {
  it('devuelve el estado vacío por defecto', () => {
    expect(defaultPersistedState()).toEqual({
      edits: { removed: [], custom: [] },
      lastRemote: null,
      lastSpin: null,
      settings: { revealSeconds: null, spinSeconds: null, volume: null, design: null },
    });
  });
});

describe('parsePersistedState', () => {
  const valid: PersistedState = {
    edits: { removed: ['the nurse'], custom: ['my killer'] },
    lastRemote: { killers: ['The Trapper', 'The Nurse'], savedAt: '2026-12-17T00:00:00.000Z' },
    lastSpin: {
      spinId: 'spin-1',
      winner: 'The Trapper',
      winnerIndex: 0,
      durationMs: 4000,
      startedAt: 1765000000000,
    },
    settings: { revealSeconds: 20, spinSeconds: 6, volume: 60, design: 'cards' },
  };

  it('conserva un estado válido', () => {
    expect(parsePersistedState(valid)).toEqual(valid);
  });

  it('acepta un estado viejo con rotation y conserva los campos válidos', () => {
    const legacy = {
      ...valid,
      lastSpin: { ...valid.lastSpin!, rotation: 10 },
    };
    const parsed = parsePersistedState(legacy);
    expect(parsed.lastSpin).toEqual(valid.lastSpin);
    expect(parsed.lastSpin && 'rotation' in parsed.lastSpin).toBe(false);
  });

  it('cae a defaults con valores nulos, vacíos o basura', () => {
    const defaults = defaultPersistedState();
    expect(parsePersistedState(null)).toEqual(defaults);
    expect(parsePersistedState(undefined)).toEqual(defaults);
    expect(parsePersistedState({})).toEqual(defaults);
    expect(parsePersistedState('hola')).toEqual(defaults);
    expect(parsePersistedState({ edits: 'x', lastRemote: 3, lastSpin: [] })).toEqual(defaults);
  });

  it('normaliza removed/custom, ignora no-strings y deduplica', () => {
    const parsed = parsePersistedState({
      edits: {
        removed: [1, '', '  The Nurse ', 'the nurse', 'THE SHAPE', null],
        custom: [null, '  My Killer ', 'my killer', 42, ''],
      },
    });
    expect(parsed.edits).toEqual({
      removed: ['the nurse', 'the shape'],
      custom: ['my killer'],
    });
  });

  it('descarta lastRemote si killers o savedAt son inválidos', () => {
    expect(parsePersistedState({ lastRemote: { killers: ['A', ''], savedAt: 'x' } }).lastRemote).toBeNull();
    expect(parsePersistedState({ lastRemote: { killers: ['A', 7], savedAt: 'x' } }).lastRemote).toBeNull();
    expect(parsePersistedState({ lastRemote: { killers: ['A'], savedAt: 123 } }).lastRemote).toBeNull();
    expect(parsePersistedState({ lastRemote: { killers: 'A', savedAt: 'x' } }).lastRemote).toBeNull();
    expect(parsePersistedState({ lastRemote: { killers: ['A'], savedAt: 'x' } }).lastRemote).toEqual({
      killers: ['A'],
      savedAt: 'x',
    });
  });

  it('descarta lastSpin si falta spinId o un campo numérico no es finito', () => {
    const base = valid.lastSpin!;
    expect(parsePersistedState({ lastSpin: { ...base, spinId: undefined } }).lastSpin).toBeNull();
    expect(parsePersistedState({ lastSpin: { ...base, winner: 1 } }).lastSpin).toBeNull();
    expect(parsePersistedState({ lastSpin: { ...base, winnerIndex: '0' } }).lastSpin).toBeNull();
    expect(parsePersistedState({ lastSpin: { ...base, durationMs: null } }).lastSpin).toBeNull();
    expect(parsePersistedState({ lastSpin: { ...base, startedAt: '1' } }).lastSpin).toBeNull();
    expect(parsePersistedState({ lastSpin: { ...base, winnerIndex: Number.NaN } }).lastSpin).toBeNull();
    expect(parsePersistedState({ lastSpin: { ...base, durationMs: Number.POSITIVE_INFINITY } }).lastSpin).toBeNull();
    expect(parsePersistedState({ lastSpin: { ...base, startedAt: Number.NaN } }).lastSpin).toBeNull();
    expect(parsePersistedState({ lastSpin: base }).lastSpin).toEqual(base);
  });
});

describe('parsePersistedState: ajustes', () => {
  it('descarta ajustes inválidos y acepta estados sin ajustes', () => {
    expect(parsePersistedState({}).settings).toEqual({
      revealSeconds: null,
      spinSeconds: null,
      volume: null,
      design: null,
    });
    expect(
      parsePersistedState({ settings: { revealSeconds: -1, spinSeconds: 99, volume: 101 } }).settings,
    ).toEqual({ revealSeconds: null, spinSeconds: null, volume: null, design: null });
    expect(
      parsePersistedState({ settings: { revealSeconds: 2.5, spinSeconds: '5' } }).settings,
    ).toEqual({ revealSeconds: null, spinSeconds: null, volume: null, design: null });
    expect(
      parsePersistedState({ settings: { revealSeconds: 0, spinSeconds: 8, volume: 60 } }).settings,
    ).toEqual({ revealSeconds: 0, spinSeconds: 8, volume: 60, design: null });
  });

  it('acepta diseños válidos y guarda el diseño elegido', () => {
    expect(parsePersistedState({ settings: { design: 'cards' } }).settings.design).toBe('cards');
    expect(parsePersistedState({ settings: { design: 'slots' } }).settings.design).toBe('slots');
    expect(parsePersistedState({ settings: { design: 'reel' } }).settings.design).toBe('reel');
  });

  it('descarta diseños inválidos y estados viejos sin design', () => {
    for (const bad of ['box', '', 3, null, true]) {
      expect(parsePersistedState({ settings: { design: bad } }).settings.design).toBeNull();
    }
    expect(
      parsePersistedState({ settings: { revealSeconds: 0, spinSeconds: 8, volume: 60 } }).settings
        .design,
    ).toBeNull();
  });
});

describe('savePersistedState / loadPersistedState', () => {
  it('hace roundtrip en un archivo temporal y no deja .tmp', async () => {
    const dir = await makeTempDir();
    const file = path.join(dir, 'nested', 'state.json');
    const state: PersistedState = {
      edits: { removed: ['the nurse'], custom: ['my killer'] },
      lastRemote: { killers: ['The Trapper'], savedAt: '2026-12-17T00:00:00.000Z' },
      lastSpin: {
        spinId: 'spin-1',
        winner: 'The Trapper',
        winnerIndex: 0,
        durationMs: 4000,
        startedAt: 1765000000000,
      },
      settings: { revealSeconds: 0, spinSeconds: null, volume: null, design: 'slots' },
    };

    await savePersistedState(file, state);

    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(state);
    expect(await loadPersistedState(file)).toEqual(state);
    await expect(stat(`${file}.tmp`)).rejects.toThrow();
  });

  it('serializa escrituras concurrentes sin colisionar el .tmp', async () => {
    const dir = await makeTempDir();
    const file = path.join(dir, 'state.json');
    const states: PersistedState[] = Array.from({ length: 10 }, (_, index) => ({
      edits: { removed: [], custom: [`killer ${index}`] },
      lastRemote: null,
      lastSpin: null,
      settings: { revealSeconds: null, spinSeconds: null, volume: null, design: null },
    }));

    await Promise.all(states.map((state) => savePersistedState(file, state)));

    expect((await loadPersistedState(file)).edits.custom).toEqual(['killer 9']);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(states[9]);
    await expect(stat(`${file}.tmp`)).rejects.toThrow();
  });

  it('devuelve defaults si el archivo no existe o el JSON es inválido', async () => {
    const dir = await makeTempDir();
    const defaults = defaultPersistedState();

    expect(await loadPersistedState(path.join(dir, 'missing.json'))).toEqual(defaults);

    const broken = path.join(dir, 'broken.json');
    await writeFile(broken, '{no json');
    expect(await loadPersistedState(broken)).toEqual(defaults);

    const badShape = path.join(dir, 'bad-shape.json');
    await writeFile(badShape, '"texto"');
    expect(await loadPersistedState(badShape)).toEqual(defaults);
  });
});

describe('loadSeed', () => {
  it('recorta, elimina vacíos y deduplica sin distinguir mayúsculas', async () => {
    const dir = await makeTempDir();
    const file = path.join(dir, 'killers.json');
    await writeFile(
      file,
      JSON.stringify({
        updatedAt: '2026-01-01T00:00:00.000Z',
        source: 'test',
        killers: [' The Nurse ', '', 'the nurse', 'The Shape'],
      }),
    );

    expect(await loadSeed(file)).toEqual({
      killers: ['The Nurse', 'The Shape'],
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('devuelve semilla vacía si el archivo no existe o es inválido', async () => {
    const dir = await makeTempDir();
    const empty = { killers: [], updatedAt: null };

    expect(await loadSeed(path.join(dir, 'missing.json'))).toEqual(empty);

    const broken = path.join(dir, 'broken.json');
    await writeFile(broken, '{no json');
    expect(await loadSeed(broken)).toEqual(empty);

    const badShape = path.join(dir, 'bad.json');
    await writeFile(badShape, JSON.stringify({ killers: 'no', updatedAt: 5 }));
    expect(await loadSeed(badShape)).toEqual(empty);
  });

  it('usa updatedAt null si el campo no es string', async () => {
    const dir = await makeTempDir();
    const file = path.join(dir, 'killers.json');
    await writeFile(file, JSON.stringify({ updatedAt: 123, source: 'test', killers: ['A'] }));

    expect(await loadSeed(file)).toEqual({ killers: ['A'], updatedAt: null });
  });
});
