import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  KILLERS_SOURCE_URL,
  MIN_KILLERS,
  extractKillers,
  isValidRemoteKillers,
} from '../shared/killers-source';

export interface FetchKillersOptions {
  args: string[];
  seedPath: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  log?: (line: string) => void;
  errorLog?: (line: string) => void;
}

export interface FetchKillersResult {
  exitCode: number;
  written: boolean;
  killers: string[] | null;
}

interface ParsedArgs {
  dryRun: boolean;
  from: string | null;
}

function parseArgs(args: string[]): ParsedArgs {
  let dryRun = false;
  let from: string | null = null;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--from') {
      const value = args[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error('Falta el valor de --from');
      }
      from = value;
      i += 1;
      continue;
    }
    throw new Error(`Opción desconocida: ${arg}`);
  }

  return { dryRun, from };
}

export async function runFetchKillers(options: FetchKillersOptions): Promise<FetchKillersResult> {
  const {
    args,
    seedPath,
    fetchImpl = fetch,
    now = () => new Date(),
    log = console.log,
    errorLog = console.error,
  } = options;

  try {
    const { dryRun, from } = parseArgs(args);
    let raw: unknown;
    let source: string;

    if (from !== null) {
      raw = JSON.parse(await readFile(from, 'utf8'));
      source = from;
    } else {
      const res = await fetchImpl(KILLERS_SOURCE_URL, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`La fuente respondió ${res.status}`);
      raw = await res.json();
      source = KILLERS_SOURCE_URL;
    }

    const killers = extractKillers(raw);
    if (!isValidRemoteKillers(killers)) {
      throw new Error(`La fuente devolvió ${killers.length} killers (mínimo ${MIN_KILLERS})`);
    }

    log(String(killers.length));
    const payload = { updatedAt: now().toISOString(), source, killers };
    if (dryRun) {
      return { exitCode: 0, written: false, killers };
    }

    await mkdir(path.dirname(seedPath), { recursive: true });
    await writeFile(seedPath, JSON.stringify(payload, null, 2), 'utf8');
    return { exitCode: 0, written: true, killers };
  } catch (error) {
    errorLog(error instanceof Error ? error.message : String(error));
    return { exitCode: 1, written: false, killers: null };
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const seedPath = fileURLToPath(new URL('../data/killers.json', import.meta.url));
  const result = await runFetchKillers({
    args: process.argv.slice(2),
    seedPath,
    log: (line) => console.log(line),
    errorLog: (line) => console.error(line),
  });
  process.exitCode = result.exitCode;
}
