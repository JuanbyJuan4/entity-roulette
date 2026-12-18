import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runFetchPortraits } from '../scripts/fetch-portraits';

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

async function makeTempDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'ruleta-fetch-portraits-'));
}

interface Paths {
  seedPath: string;
  portraitsDir: string;
  indexPath: string;
}

async function makePaths(killers: string[]): Promise<Paths> {
  const dir = await makeTempDir();
  const seedPath = path.join(dir, 'data', 'killers.json');
  const portraitsDir = path.join(dir, 'public', 'portraits');
  const indexPath = path.join(portraitsDir, 'index.json');
  await mkdir(path.dirname(seedPath), { recursive: true });
  await writeFile(seedPath, JSON.stringify({ killers }), 'utf8');
  return { seedPath, portraitsDir, indexPath };
}

function headerValue(init: RequestInit | undefined, name: string): string | null {
  const headers = init?.headers;
  if (!headers) return null;
  if (headers instanceof Headers) return headers.get(name);
  if (Array.isArray(headers)) {
    const found = headers.find(([key]) => key.toLowerCase() === name.toLowerCase());
    return found ? found[1] : null;
  }
  const record = headers as Record<string, string>;
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === name.toLowerCase()) return value;
  }
  return null;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function imageResponse(bytes: Uint8Array = PNG_BYTES): Response {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return new Response(buffer, {
    status: 200,
    headers: { 'content-type': 'image/png' },
  });
}

function wikiHandler(
  portraits: Record<string, string>,
  titlesFor: Record<string, string[]>,
): (input: RequestInfo | URL) => Promise<Response> {
  return async (input) => {
    const url = new URL(String(input));
    const action = url.searchParams.get('action');
    if (action === 'query' && url.searchParams.get('list') === 'search') {
      const query = url.searchParams.get('srsearch') ?? '';
      const killer = query.replace(/ portrait$/i, '');
      return jsonResponse({
        query: { search: (titlesFor[killer] ?? []).map((title) => ({ title })) },
      });
    }
    if (action === 'query' && url.searchParams.get('prop') === 'imageinfo') {
      const title = url.searchParams.get('titles') ?? '';
      const imageUrl = portraits[title];
      if (!imageUrl) return jsonResponse({ query: { pages: {} } });
      return jsonResponse({
        query: { pages: { '1': { title, imageinfo: [{ url: imageUrl }] } } },
      });
    }
    if (portraits[`__image__:${String(input)}`]) {
      return imageResponse();
    }
    if (url.hostname === 'deadbydaylight.wiki.gg' && url.pathname.startsWith('/images/')) {
      return imageResponse();
    }
    return new Response('not found', { status: 404 });
  };
}

describe('runFetchPortraits', () => {
  it('descarga retratos felices, escribe archivos y escribe el índice normalizado y ordenado', async () => {
    const paths = await makePaths(['The Trapper', 'The Nurse']);
    const titles = {
      'The Trapper': ['File:K01 TheTrapper Portrait.png'],
      'The Nurse': ['File:K02 TheNurse Portrait.png'],
    };
    const portraits = {
      'File:K01 TheTrapper Portrait.png':
        'https://deadbydaylight.wiki.gg/images/K01_TheTrapper_Portrait.png',
      'File:K02 TheNurse Portrait.png':
        'https://deadbydaylight.wiki.gg/images/K02_TheNurse_Portrait.png',
    };
    const base = wikiHandler(portraits, titles);
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(headerValue(init, 'User-Agent')).toBe('RuletaDBD/1.0 (fan stream tool)');
      return base(input);
    });
    const sleep = vi.fn().mockResolvedValue(undefined);

    const result = await runFetchPortraits({
      ...paths,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep,
      delayMs: 25,
      log: vi.fn(),
      errorLog: vi.fn(),
    });

    expect(result.downloaded).toBe(2);
    expect(result.skipped).toBe(0);
    expect(result.missing).toEqual([]);
    expect(result.index).toEqual({
      'the nurse': '/portraits/the-nurse.png',
      'the trapper': '/portraits/the-trapper.png',
    });
    expect(await readFile(path.join(paths.portraitsDir, 'the-trapper.png'))).toEqual(
      Buffer.from(PNG_BYTES),
    );
    expect(await readFile(path.join(paths.portraitsDir, 'the-nurse.png'))).toEqual(
      Buffer.from(PNG_BYTES),
    );
    const rawIndex = await readFile(paths.indexPath, 'utf8');
    expect(rawIndex).toBe(
      JSON.stringify(
        {
          'the nurse': '/portraits/the-nurse.png',
          'the trapper': '/portraits/the-trapper.png',
        },
        null,
        2,
      ),
    );
    expect(sleep).toHaveBeenCalledWith(25);
    expect(fetchImpl).toHaveBeenCalled();
  });

  it('elige un candidato válido ignorando Render y archivos versionados', async () => {
    const paths = await makePaths(['The Shape']);
    const titles = {
      'The Shape': [
        'File:K07 TheShape Render.png',
        'File:K07 TheShape Portrait 7.1.0.png',
        'File:K07 TheShape Portrait.png',
        'File:K08 Another Portrait.png',
      ],
    };
    const portraits = {
      'File:K07 TheShape Portrait.png':
        'https://deadbydaylight.wiki.gg/images/K07_TheShape_Portrait.png',
    };
    const base = wikiHandler(portraits, titles);
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => base(input));

    const result = await runFetchPortraits({
      ...paths,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: vi.fn().mockResolvedValue(undefined),
      log: vi.fn(),
      errorLog: vi.fn(),
    });

    expect(result.downloaded).toBe(1);
    expect(result.missing).toEqual([]);
    expect(result.index).toEqual({ 'the shape': '/portraits/the-shape.png' });
    const imageInfoCalls = fetchImpl.mock.calls
      .map(([input]) => String(input))
      .filter((url) => url.includes('prop=imageinfo'));
    expect(imageInfoCalls).toHaveLength(1);
    expect(decodeURIComponent(imageInfoCalls[0] ?? '')).toContain(
      'File:K07 TheShape Portrait.png',
    );
  });

  it('reanuda sin llamar a fetchImpl cuando el índice y el archivo ya existen', async () => {
    const paths = await makePaths(['The Trapper', 'The Nurse']);
    const titles = {
      'The Trapper': ['File:K01 TheTrapper Portrait.png'],
      'The Nurse': ['File:K02 TheNurse Portrait.png'],
    };
    const portraits = {
      'File:K01 TheTrapper Portrait.png':
        'https://deadbydaylight.wiki.gg/images/K01_TheTrapper_Portrait.png',
      'File:K02 TheNurse Portrait.png':
        'https://deadbydaylight.wiki.gg/images/K02_TheNurse_Portrait.png',
    };
    const base = wikiHandler(portraits, titles);
    const firstFetch = vi.fn(async (input: RequestInfo | URL) => base(input));
    const sleep = vi.fn().mockResolvedValue(undefined);

    await runFetchPortraits({
      ...paths,
      fetchImpl: firstFetch as unknown as typeof fetch,
      sleep,
      log: vi.fn(),
      errorLog: vi.fn(),
    });

    const secondFetch = vi.fn(async () => {
      throw new Error('no debería llamar a fetch');
    });
    const result = await runFetchPortraits({
      ...paths,
      fetchImpl: secondFetch as unknown as typeof fetch,
      sleep,
      log: vi.fn(),
      errorLog: vi.fn(),
    });

    expect(result.downloaded).toBe(0);
    expect(result.skipped).toBe(2);
    expect(result.missing).toEqual([]);
    expect(result.index).toEqual({
      'the nurse': '/portraits/the-nurse.png',
      'the trapper': '/portraits/the-trapper.png',
    });
    expect(secondFetch).not.toHaveBeenCalled();
  });

  it('agrega al índice un archivo ya presente en disco sin descargar', async () => {
    const paths = await makePaths(['The Nurse']);
    await mkdir(paths.portraitsDir, { recursive: true });
    await writeFile(path.join(paths.portraitsDir, 'the-nurse.png'), PNG_BYTES);
    const fetchImpl = vi.fn(async () => {
      throw new Error('no debería llamar a fetch');
    });

    const result = await runFetchPortraits({
      ...paths,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: vi.fn().mockResolvedValue(undefined),
      log: vi.fn(),
      errorLog: vi.fn(),
    });

    expect(result.downloaded).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.missing).toEqual([]);
    expect(result.index).toEqual({ 'the nurse': '/portraits/the-nurse.png' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('reintenta tras un 429 con backoff y termina descargando', async () => {
    const paths = await makePaths(['The Trapper']);
    const titles = { 'The Trapper': ['File:K01 TheTrapper Portrait.png'] };
    const portraits = {
      'File:K01 TheTrapper Portrait.png':
        'https://deadbydaylight.wiki.gg/images/K01_TheTrapper_Portrait.png',
    };
    const base = wikiHandler(portraits, titles);
    let searchCalls = 0;
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('list=search')) {
        searchCalls += 1;
        if (searchCalls === 1) {
          return new Response('rate limited', { status: 429 });
        }
      }
      return base(input);
    });
    const sleep = vi.fn().mockResolvedValue(undefined);
    const errorLog = vi.fn();

    const result = await runFetchPortraits({
      ...paths,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep,
      attempts: 3,
      retryDelayMs: 100,
      delayMs: 5,
      log: vi.fn(),
      errorLog,
    });

    expect(result.downloaded).toBe(1);
    expect(result.missing).toEqual([]);
    expect(result.index).toEqual({ 'the trapper': '/portraits/the-trapper.png' });
    expect(sleep).toHaveBeenCalledWith(100);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('marca missing sin entrada en el índice cuando no hay retrato', async () => {
    const paths = await makePaths(['The Shape']);
    const titles = {
      'The Shape': ['File:K07 TheShape Render.png'],
    };
    const portraits = {
      'File:K07 TheShape Render.png':
        'https://deadbydaylight.wiki.gg/images/K07_TheShape_Render.png',
    };
    const base = wikiHandler(portraits, titles);
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => base(input));
    const errorLog = vi.fn();

    const result = await runFetchPortraits({
      ...paths,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: vi.fn().mockResolvedValue(undefined),
      log: vi.fn(),
      errorLog,
    });

    expect(result.downloaded).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.missing).toEqual(['The Shape']);
    expect(result.index).toEqual({});
    expect(errorLog).toHaveBeenCalled();
    expect(JSON.parse(await readFile(paths.indexPath, 'utf8'))).toEqual({});
    const secondSearch = fetchImpl.mock.calls
      .map(([input]) => String(input))
      .filter((url) => url.includes('list=search'));
    expect(secondSearch).toHaveLength(2);
    expect(decodeURIComponent(secondSearch[1] ?? '')).toContain('The Shape portrait');
  });

  it('normaliza "The Onryō" a clave "the onryō" y slug the-onryo', async () => {
    const paths = await makePaths(['The Onryō']);
    const titles = { 'The Onryō': ['File:K27 TheOnryo Portrait.png'] };
    const portraits = {
      'File:K27 TheOnryo Portrait.png':
        'https://deadbydaylight.wiki.gg/images/K27_TheOnryo_Portrait.png',
    };
    const base = wikiHandler(portraits, titles);
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => base(input));

    const result = await runFetchPortraits({
      ...paths,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: vi.fn().mockResolvedValue(undefined),
      log: vi.fn(),
      errorLog: vi.fn(),
    });

    expect(result.downloaded).toBe(1);
    expect(result.missing).toEqual([]);
    expect(result.index).toEqual({ 'the onryō': '/portraits/the-onryo.png' });
    expect(await readFile(path.join(paths.portraitsDir, 'the-onryo.png'))).toEqual(
      Buffer.from(PNG_BYTES),
    );
  });
});
