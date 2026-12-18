import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runFetchKillers } from '../scripts/fetch-killers';
import { KILLERS_SOURCE_URL } from '../shared/killers-source';

const NOW = new Date('2026-12-17T12:00:00.000Z');

async function makeTempDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'ruleta-fetch-killers-'));
}

function characters(n: number): Record<string, { name: string; role: string }> {
  const result: Record<string, { name: string; role: string }> = {
    '0': { name: 'Survivor', role: 'survivor' },
  };
  for (let i = 1; i <= n; i += 1) {
    result[String(i)] = { name: `Killer ${i}`, role: 'killer' };
  }
  return result;
}

async function makeCharactersFile(dir: string, n: number): Promise<string> {
  const filePath = path.join(dir, `characters-${n}.json`);
  await writeFile(filePath, JSON.stringify(characters(n)), 'utf8');
  return filePath;
}

async function makeSeedWithOriginal(dir: string): Promise<string> {
  const seedPath = path.join(dir, 'killers.json');
  await writeFile(seedPath, 'ORIGINAL', 'utf8');
  return seedPath;
}

describe('runFetchKillers', () => {
  it('con --from y --dry-run no escribe y devuelve 22 killers', async () => {
    const dir = await makeTempDir();
    const seedPath = await makeSeedWithOriginal(dir);
    const fromPath = await makeCharactersFile(dir, 22);
    const log = vi.fn();

    const result = await runFetchKillers({
      args: ['--from', fromPath, '--dry-run'],
      seedPath,
      now: () => NOW,
      log,
    });

    expect(result.exitCode).toBe(0);
    expect(result.written).toBe(false);
    expect(result.killers).toHaveLength(22);
    expect(log.mock.calls.flat().join('\n')).toContain('22');
    expect(await readFile(seedPath, 'utf8')).toBe('ORIGINAL');
  });

  it('con --from escribe payload con updatedAt, source y killers', async () => {
    const dir = await makeTempDir();
    const seedPath = path.join(dir, 'nested', 'killers.json');
    const fromPath = await makeCharactersFile(dir, 22);

    const result = await runFetchKillers({
      args: ['--from', fromPath],
      seedPath,
      now: () => NOW,
      log: vi.fn(),
    });

    expect(result.exitCode).toBe(0);
    expect(result.written).toBe(true);
    expect(result.killers).toHaveLength(22);
    const seed = JSON.parse(await readFile(seedPath, 'utf8'));
    expect(seed).toEqual({
      updatedAt: NOW.toISOString(),
      source: fromPath,
      killers: Array.from({ length: 22 }, (_, i) => `Killer ${i + 1}`),
    });
  });

  it('si fetch falla sale con 1 y no toca la semilla', async () => {
    const dir = await makeTempDir();
    const seedPath = await makeSeedWithOriginal(dir);
    const errorLog = vi.fn();
    const fetchImpl = vi.fn().mockRejectedValue(new Error('offline'));

    const result = await runFetchKillers({
      args: [],
      seedPath,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      errorLog,
      log: vi.fn(),
    });

    expect(result).toEqual({ exitCode: 1, written: false, killers: null });
    expect(await readFile(seedPath, 'utf8')).toBe('ORIGINAL');
    expect(errorLog).toHaveBeenCalledWith('offline');
  });

  it('si la fuente trae menos de 20 killers no escribe', async () => {
    const dir = await makeTempDir();
    const seedPath = await makeSeedWithOriginal(dir);
    const fromPath = await makeCharactersFile(dir, 19);
    const errorLog = vi.fn();

    const result = await runFetchKillers({
      args: ['--from', fromPath],
      seedPath,
      errorLog,
      log: vi.fn(),
    });

    expect(result).toEqual({ exitCode: 1, written: false, killers: null });
    expect(await readFile(seedPath, 'utf8')).toBe('ORIGINAL');
    expect(errorLog).toHaveBeenCalledWith('La fuente devolvió 19 killers (mínimo 20)');
  });

  it('usa KILLERS_SOURCE_URL por defecto', async () => {
    const dir = await makeTempDir();
    const seedPath = path.join(dir, 'killers.json');
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify(characters(22)), { status: 200 }),
    );

    const result = await runFetchKillers({
      args: [],
      seedPath,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      now: () => NOW,
      log: vi.fn(),
    });

    expect(result.exitCode).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(KILLERS_SOURCE_URL);
    const seed = JSON.parse(await readFile(seedPath, 'utf8'));
    expect(seed.source).toBe(KILLERS_SOURCE_URL);
    expect(seed.updatedAt).toBe(NOW.toISOString());
    expect(seed.killers).toHaveLength(22);
  });

  it('--from inexistente o JSON inválido sale con 1 sin escribir', async () => {
    const dir = await makeTempDir();
    const seedPath = await makeSeedWithOriginal(dir);
    const invalidPath = path.join(dir, 'invalid.json');
    await writeFile(invalidPath, '{ not json', 'utf8');
    const errorLog = vi.fn();

    const missing = await runFetchKillers({
      args: ['--from', path.join(dir, 'missing.json')],
      seedPath,
      errorLog,
      log: vi.fn(),
    });
    const invalid = await runFetchKillers({
      args: ['--from', invalidPath],
      seedPath,
      errorLog,
      log: vi.fn(),
    });

    expect(missing).toEqual({ exitCode: 1, written: false, killers: null });
    expect(invalid).toEqual({ exitCode: 1, written: false, killers: null });
    expect(errorLog).toHaveBeenCalledTimes(2);
    expect(await readFile(seedPath, 'utf8')).toBe('ORIGINAL');
  });

  it('rechaza flags desconocidos y --from sin valor sin escribir', async () => {
    const dir = await makeTempDir();
    const seedPath = await makeSeedWithOriginal(dir);
    const errorLog = vi.fn();

    const unknown = await runFetchKillers({
      args: ['--wat'],
      seedPath,
      errorLog,
      log: vi.fn(),
    });
    const noValue = await runFetchKillers({
      args: ['--from'],
      seedPath,
      errorLog,
      log: vi.fn(),
    });

    expect(unknown).toEqual({ exitCode: 1, written: false, killers: null });
    expect(noValue).toEqual({ exitCode: 1, written: false, killers: null });
    expect(errorLog).toHaveBeenCalledTimes(2);
    expect(await readFile(seedPath, 'utf8')).toBe('ORIGINAL');
  });
});
