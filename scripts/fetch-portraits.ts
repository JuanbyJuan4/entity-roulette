import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { norm } from '../shared/killers';

export interface FetchPortraitsOptions {
  seedPath: string;
  portraitsDir: string;
  indexPath: string;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
  errorLog?: (line: string) => void;
  attempts?: number;
  delayMs?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  userAgent?: string;
}

export interface FetchPortraitsResult {
  downloaded: number;
  skipped: number;
  missing: string[];
  index: Record<string, string>;
}

const WIKI_API = 'https://deadbydaylight.wiki.gg/api.php';
const DEFAULT_USER_AGENT = 'RuletaDBD/1.0 (fan stream tool)';
const DEFAULT_ATTEMPTS = 3;
const DEFAULT_DELAY_MS = 300;
const DEFAULT_RETRY_DELAY_MS = 1500;

interface RequestContext {
  fetchImpl: typeof fetch;
  userAgent: string;
  attempts: number;
  retryDelayMs: number;
  sleep: (ms: number) => Promise<void>;
}

class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number, url: string) {
    super(`HTTP ${status} al pedir ${url}`);
    this.status = status;
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function slug(name: string): string {
  const base = norm(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base === '' ? 'killer' : base;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((entry) => typeof entry === 'string');
}

function extractSeedKillers(raw: unknown): string[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('La semilla no es un objeto JSON válido');
  }
  const killers = (raw as { killers?: unknown }).killers;
  if (!Array.isArray(killers) || !killers.every((entry) => typeof entry === 'string')) {
    throw new Error('La semilla no contiene una lista de killers válida');
  }
  return killers;
}

async function loadIndex(indexPath: string): Promise<Record<string, string>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(indexPath, 'utf8'));
    return isStringRecord(parsed) ? { ...parsed } : {};
  } catch {
    return {};
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function isCandidateTitle(title: string): boolean {
  return (
    /^File:(?:T_UI_)?K\d+ /.test(title) &&
    title.includes('Portrait') &&
    title.includes('.png') &&
    !/render/i.test(title) &&
    !/\d+\.\d+\.\d+/.test(title)
  );
}

async function requestWithRetry(url: string, ctx: RequestContext): Promise<Response> {
  let lastError: unknown = new Error(`No se pudo obtener ${url}`);

  for (let attempt = 0; attempt < ctx.attempts; attempt += 1) {
    let res: Response | null = null;
    try {
      res = await ctx.fetchImpl(url, { headers: { 'User-Agent': ctx.userAgent } });
    } catch (error) {
      lastError = error;
    }

    if (res !== null) {
      if (res.ok) return res;
      if (res.status !== 429 && res.status < 500) {
        throw new HttpStatusError(res.status, url);
      }
      lastError = new HttpStatusError(res.status, url);
    }

    if (attempt < ctx.attempts - 1) {
      await ctx.sleep(ctx.retryDelayMs * 2 ** attempt);
    }
  }

  throw lastError;
}

async function searchTitles(query: string, ctx: RequestContext): Promise<string[]> {
  const url = `${WIKI_API}?action=query&list=search&srsearch=${encodeURIComponent(query)}&srnamespace=6&srlimit=10&format=json`;
  const res = await requestWithRetry(url, ctx);
  const data = (await res.json()) as {
    query?: { search?: Array<{ title?: unknown }> };
  };
  const results = data.query?.search ?? [];
  return results
    .map((entry) => entry.title)
    .filter((title): title is string => typeof title === 'string' && title !== '');
}

async function imageInfoUrl(title: string, ctx: RequestContext): Promise<string | null> {
  const url = `${WIKI_API}?action=query&titles=${encodeURIComponent(title)}&prop=imageinfo&iiprop=url&format=json`;
  const res = await requestWithRetry(url, ctx);
  const data = (await res.json()) as {
    query?: {
      pages?: Record<string, { imageinfo?: Array<{ url?: unknown }> }>;
    };
  };
  const pages = data.query?.pages ?? {};
  for (const page of Object.values(pages)) {
    const imageUrl = page.imageinfo?.[0]?.url;
    if (typeof imageUrl === 'string' && imageUrl !== '') return imageUrl;
  }
  return null;
}

async function resolvePortraitUrl(name: string, ctx: RequestContext): Promise<string | null> {
  for (const query of [`${name} Portrait`, `${name} portrait`]) {
    const titles = await searchTitles(query, ctx);
    const candidate = titles.find(isCandidateTitle);
    if (candidate === undefined) continue;
    const url = await imageInfoUrl(candidate, ctx);
    if (url !== null) return url;
  }
  return null;
}

export async function runFetchPortraits(
  options: FetchPortraitsOptions,
): Promise<FetchPortraitsResult> {
  const {
    seedPath,
    portraitsDir,
    indexPath,
    fetchImpl = fetch,
    log = console.log,
    errorLog = console.error,
    attempts = DEFAULT_ATTEMPTS,
    delayMs = DEFAULT_DELAY_MS,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
    sleep = defaultSleep,
    userAgent = DEFAULT_USER_AGENT,
  } = options;

  const seedRaw: unknown = JSON.parse(await readFile(seedPath, 'utf8'));
  const killers = extractSeedKillers(seedRaw);
  const index = await loadIndex(indexPath);

  const ctx: RequestContext = {
    fetchImpl,
    userAgent,
    attempts: Math.max(1, attempts),
    retryDelayMs,
    sleep,
  };

  let downloaded = 0;
  let skipped = 0;
  const missing: string[] = [];

  for (const name of killers) {
    const key = norm(name);
    const targetSlug = slug(name);

    const indexedPath = index[key];
    if (
      indexedPath !== undefined &&
      (await fileExists(path.join(portraitsDir, path.basename(indexedPath))))
    ) {
      skipped += 1;
      await sleep(delayMs);
      continue;
    }

    if (await fileExists(path.join(portraitsDir, `${targetSlug}.png`))) {
      index[key] = `/portraits/${targetSlug}.png`;
      skipped += 1;
      await sleep(delayMs);
      continue;
    }

    try {
      const imageUrl = await resolvePortraitUrl(name, ctx);
      if (imageUrl === null) {
        missing.push(name);
        errorLog(`Sin retrato para ${name}`);
      } else {
        const res = await requestWithRetry(imageUrl, ctx);
        const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
        if (!contentType.startsWith('image/')) {
          throw new Error(
            `Tipo de contenido inválido (${contentType || 'desconocido'}) para ${name}`,
          );
        }
        const bytes = Buffer.from(await res.arrayBuffer());
        await mkdir(portraitsDir, { recursive: true });
        await writeFile(path.join(portraitsDir, `${targetSlug}.png`), bytes);
        index[key] = `/portraits/${targetSlug}.png`;
        downloaded += 1;
        log(`Descargado retrato de ${name}`);
      }
    } catch (error) {
      missing.push(name);
      errorLog(`Error con ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }

    await sleep(delayMs);
  }

  const sortedIndex: Record<string, string> = {};
  for (const key of Object.keys(index).sort()) {
    sortedIndex[key] = index[key];
  }

  await mkdir(path.dirname(indexPath), { recursive: true });
  await writeFile(indexPath, JSON.stringify(sortedIndex, null, 2), 'utf8');

  return { downloaded, skipped, missing, index: sortedIndex };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const seedPath = fileURLToPath(new URL('../data/killers.json', import.meta.url));
  const portraitsDir = fileURLToPath(new URL('../public/portraits', import.meta.url));
  const indexPath = fileURLToPath(new URL('../public/portraits/index.json', import.meta.url));
  try {
    const result = await runFetchPortraits({
      seedPath,
      portraitsDir,
      indexPath,
      log: (line) => console.log(line),
      errorLog: (line) => console.error(line),
    });
    console.log(
      `Retratos: ${result.downloaded} descargados, ${result.skipped} omitidos, ${result.missing.length} faltantes (${Object.keys(result.index).length} en índice)`,
    );
    if (result.missing.length > 0) {
      console.error(`Faltantes: ${result.missing.join(', ')}`);
    }
    process.exitCode = Object.keys(result.index).length === 0 ? 1 : 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
