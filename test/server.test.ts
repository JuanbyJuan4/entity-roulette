import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppServer, type AppServer, type AppServerOptions } from '../server/app-server';
import type { AppSnapshot, SeedFile, SpinEvent } from '../shared/types';

const SEED_KILLERS = ['The Trapper', 'The Nurse', 'The Shape'];
const SEED_UPDATED_AT = '2026-01-01T00:00:00.000Z';
const SEED_DATA: SeedFile = { updatedAt: SEED_UPDATED_AT, source: 'test', killers: SEED_KILLERS };

const tempDirs: string[] = [];
const openServers: AppServer[] = [];

afterEach(async () => {
  await Promise.all(openServers.splice(0).map((appServer) => appServer.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

interface StartOptions extends Partial<AppServerOptions> {
  seedData?: SeedFile;
  stateContent?: string;
}

interface Harness {
  appServer: AppServer;
  baseUrl: string;
  port: number;
  tmpDir: string;
  distDir: string;
  seedPath: string;
  stateFile: string;
}

async function startServer(overrides: StartOptions = {}): Promise<Harness> {
  const tmpDir = await mkdtemp(path.join(tmpdir(), 'ruleta-server-'));
  tempDirs.push(tmpDir);
  const distDir = overrides.distDir ?? path.join(tmpDir, 'dist');
  if (!overrides.distDir) {
    await mkdir(path.join(distDir, 'assets'), { recursive: true });
    await writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Ruleta</title>');
    await writeFile(path.join(distDir, 'assets', 'app.js'), "console.log('ok');");
  }

  const seedPath = overrides.seedPath ?? path.join(tmpDir, 'seed.json');
  const stateFile = overrides.stateFile ?? path.join(tmpDir, 'state.json');
  if (!overrides.seedPath) {
    await writeFile(seedPath, JSON.stringify(overrides.seedData ?? SEED_DATA));
  }
  if (overrides.stateContent !== undefined) {
    await writeFile(stateFile, overrides.stateContent);
  }

  const appServer = await createAppServer({
    distDir,
    seedPath,
    stateFile,
    fetchImpl:
      overrides.fetchImpl ??
      (async () => {
        throw new Error('offline');
      }),
    remoteUrl: overrides.remoteUrl,
    ttlMs: overrides.ttlMs,
    upstreamTimeoutMs: overrides.upstreamTimeoutMs,
    spinDurationMs: overrides.spinDurationMs,
    now: overrides.now,
    random: overrides.random,
    createId: overrides.createId,
    appVersion: overrides.appVersion,
    installUpdate: overrides.installUpdate,
  });
  openServers.push(appServer);

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    appServer.server.once('error', onError);
    appServer.server.listen(0, '127.0.0.1', () => {
      appServer.server.removeListener('error', onError);
      resolve();
    });
  });

  const port = (appServer.server.address() as AddressInfo).port;
  return {
    appServer,
    baseUrl: `http://127.0.0.1:${port}`,
    port,
    tmpDir,
    distDir,
    seedPath,
    stateFile,
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeCharacters(
  count: number,
  prefix = 'Killer',
): Record<string, { name: string; role: string }> {
  const characters: Record<string, { name: string; role: string }> = {
    '0': { name: 'Survivor', role: 'survivor' },
  };
  for (let i = 1; i <= count; i++) {
    characters[String(i)] = { name: `${prefix} ${i}`, role: 'killer' };
  }
  return characters;
}

function killerNames(count: number, prefix = 'Killer'): string[] {
  return Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`);
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface JsonResult {
  status: number;
  headers: Headers;
  body: unknown;
}

async function httpJson(url: string, init?: RequestInit): Promise<JsonResult> {
  const response = await fetch(url, init);
  const text = await response.text();
  let body: unknown = null;
  if (text !== '') {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = text;
    }
  }
  return { status: response.status, headers: response.headers, body };
}

function postJson(url: string, body?: unknown): Promise<JsonResult> {
  if (body === undefined) return httpJson(url, { method: 'POST' });
  return httpJson(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function postRaw(url: string, body: string): Promise<JsonResult> {
  return httpJson(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

function rawRequest(
  port: number,
  requestPath: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: requestPath,
        method: options.method ?? 'GET',
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

interface SseMessage {
  event: string;
  data: unknown;
}

interface SseConnection {
  response: Response;
  next(timeoutMs?: number): Promise<SseMessage>;
  close(): void;
}

interface SseWaiter {
  resolve: (message: SseMessage) => void;
  reject: (error: unknown) => void;
}

async function openSse(url: string): Promise<SseConnection> {
  const controller = new AbortController();
  const response = await fetch(url, { signal: controller.signal });
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const queue: SseMessage[] = [];
  const waiters: SseWaiter[] = [];
  let buffer = '';
  let finished = false;
  let failure: unknown = null;

  const settleWaiter = (message: SseMessage): void => {
    const waiter = waiters.shift();
    if (waiter) waiter.resolve(message);
    else queue.push(message);
  };

  const pump = (async (): Promise<void> => {
    try {
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let separator = buffer.indexOf('\n\n');
        while (separator !== -1) {
          const block = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          separator = buffer.indexOf('\n\n');
          if (block.trim() === '' || block.startsWith(':')) continue;
          let event = 'message';
          const dataLines: string[] = [];
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) event = line.slice('event:'.length).trim();
            else if (line.startsWith('data:')) {
              dataLines.push(line.slice('data:'.length).trimStart());
            }
          }
          if (dataLines.length === 0) continue;
          settleWaiter({ event, data: JSON.parse(dataLines.join('\n')) as unknown });
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) failure = error;
    } finally {
      finished = true;
      for (const waiter of waiters.splice(0)) {
        waiter.reject(failure ?? new Error('SSE cerrado'));
      }
    }
  })();
  void pump;

  return {
    response,
    next(timeoutMs = 2000): Promise<SseMessage> {
      if (queue.length > 0) return Promise.resolve(queue.shift()!);
      if (finished) return Promise.reject(failure ?? new Error('SSE cerrado'));
      return new Promise<SseMessage>((resolve, reject) => {
        let waiter: SseWaiter | undefined;
        const timer = setTimeout(() => {
          if (waiter) {
            const index = waiters.indexOf(waiter);
            if (index !== -1) waiters.splice(index, 1);
          }
          reject(new Error('Timeout esperando evento SSE'));
        }, timeoutMs);
        waiter = {
          resolve: (message) => {
            clearTimeout(timer);
            resolve(message);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        };
        waiters.push(waiter);
      });
    },
    close(): void {
      controller.abort();
      void reader.cancel().catch(() => {});
    },
  };
}

async function readSse(
  url: string,
  count: number,
  timeoutMs = 2000,
): Promise<{ response: Response; events: SseMessage[] }> {
  const connection = await openSse(url);
  try {
    const events: SseMessage[] = [];
    for (let i = 0; i < count; i++) {
      events.push(await connection.next(timeoutMs));
    }
    return { response: connection.response, events };
  } finally {
    connection.close();
  }
}

async function waitForEvent(
  connection: SseConnection,
  eventName: string,
  timeoutMs = 2000,
): Promise<SseMessage> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`Timeout esperando evento ${eventName}`);
    const message = await connection.next(remaining);
    if (message.event === eventName) return message;
  }
}

describe('servidor HTTP', () => {
  it('responde con la semilla sin esperar al fetch pendiente y luego actualiza por SSE', async () => {
    const pending = deferred<Response>();
    const fetchImpl = vi.fn(() => pending.promise);
    const { baseUrl } = await startServer({ fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const initial = await httpJson(`${baseUrl}/api/killers`);
    expect(initial.status).toBe(200);
    expect(initial.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(initial.headers.get('cache-control')).toBe('no-store');
    expect(initial.body).toEqual({
      killers: SEED_KILLERS,
      source: 'seed',
      savedAt: SEED_UPDATED_AT,
      lastSpin: null,
      roster: SEED_KILLERS.map((name) => ({ name, active: true, custom: false })),
      settings: { revealSeconds: 10, spinSeconds: 4, volume: 60, design: 'reel' },
    });

    const sse = await openSse(`${baseUrl}/api/events`);
    try {
      const firstEvent = await sse.next();
      expect(firstEvent).toEqual({ event: 'state', data: initial.body });

      pending.resolve(jsonResponse(makeCharacters(22)));
      const remoteEvent = await waitForEvent(sse, 'state');
      const remoteSnapshot = remoteEvent.data as AppSnapshot;
      expect(remoteSnapshot.source).toBe('remote');
      expect(remoteSnapshot.killers).toEqual(killerNames(22));

      const after = await httpJson(`${baseUrl}/api/killers`);
      expect(after.status).toBe(200);
      const afterBody = after.body as AppSnapshot;
      expect(afterBody.source).toBe('remote');
      expect(afterBody.killers).toEqual(killerNames(22));
    } finally {
      sse.close();
    }
  });

  it('GET /api/state y GET /api/killers devuelven el mismo snapshot completo', async () => {
    const { baseUrl } = await startServer();
    const state = await httpJson(`${baseUrl}/api/state`);
    const killers = await httpJson(`${baseUrl}/api/killers`);

    expect(state.status).toBe(200);
    expect(killers.status).toBe(200);
    expect(state.body).toEqual(killers.body);
    expect(state.body).toEqual({
      killers: SEED_KILLERS,
      source: 'seed',
      savedAt: SEED_UPDATED_AT,
      lastSpin: null,
      roster: SEED_KILLERS.map((name) => ({ name, active: true, custom: false })),
      settings: { revealSeconds: 10, spinSeconds: 4, volume: 60, design: 'reel' },
    });
    expect(Object.keys(state.body as object).sort()).toEqual([
      'killers',
      'lastSpin',
      'roster',
      'savedAt',
      'settings',
      'source',
    ]);
  });

  it('respeta el TTL de 5 minutos entre refrescos remotos', async () => {
    let clock = new Date('2026-12-17T12:00:00.000Z');
    const now = () => clock;
    const fetchImpl = vi.fn(async () => jsonResponse(makeCharacters(22)));
    const { baseUrl, appServer } = await startServer({ fetchImpl, now });
    await appServer.service.refreshIfStale();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const first = await httpJson(`${baseUrl}/api/killers`);
    expect(first.status).toBe(200);
    const second = await httpJson(`${baseUrl}/api/killers`);
    expect(second.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    clock = new Date(clock.getTime() + 300_000 + 1);
    const third = await httpJson(`${baseUrl}/api/killers`);
    expect(third.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await appServer.service.refreshIfStale();
  });

  it('una respuesta remota inválida nunca pasa a remote y conserva la semilla', async () => {
    const pending = deferred<Response>();
    const fetchImpl = vi.fn(() => pending.promise);
    let clock = new Date('2026-12-17T12:00:00.000Z');
    const { baseUrl } = await startServer({ fetchImpl, now: () => clock });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const sse = await openSse(`${baseUrl}/api/events`);
    try {
      const initial = await sse.next();
      expect((initial.data as AppSnapshot).source).toBe('seed');
      expect((initial.data as AppSnapshot).killers).toEqual(SEED_KILLERS);

      pending.resolve(jsonResponse(makeCharacters(5)));
      const shortEvent = await waitForEvent(sse, 'state');
      expect((shortEvent.data as AppSnapshot).source).toBe('seed');
      expect((shortEvent.data as AppSnapshot).killers).toEqual(SEED_KILLERS);

      clock = new Date(clock.getTime() + 300_000 + 1);
      fetchImpl.mockImplementationOnce(async () => jsonResponse({ foo: 'bar' }));
      const badEventPromise = waitForEvent(sse, 'state');
      const got = await httpJson(`${baseUrl}/api/killers`);
      expect(got.status).toBe(200);
      const badEvent = await badEventPromise;
      expect((badEvent.data as AppSnapshot).source).toBe('seed');
      expect((badEvent.data as AppSnapshot).killers).toEqual(SEED_KILLERS);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    } finally {
      sse.close();
    }

    const final = await httpJson(`${baseUrl}/api/killers`);
    expect((final.body as AppSnapshot).source).toBe('seed');
    expect((final.body as AppSnapshot).killers).toEqual(SEED_KILLERS);
  });

  it('actualizaciones: versión en el estado e instalación solo si hay una lista', async () => {
    const installUpdate = vi.fn();
    const { baseUrl, appServer } = await startServer({ appVersion: '1.2.3', installUpdate });

    const state = await httpJson(`${baseUrl}/api/state`);
    expect(state.body).toMatchObject({ appVersion: '1.2.3' });
    expect(state.body).not.toHaveProperty('updateReady');

    const early = await postJson(`${baseUrl}/api/update/install`);
    expect(early.status).toBe(404);

    appServer.service.setUpdateReady('1.3.0');
    expect(appServer.service.getSnapshot().updateReady).toBe('1.3.0');

    const wrongMethod = await httpJson(`${baseUrl}/api/update/install`);
    expect(wrongMethod.status).toBe(405);

    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const ok = await postJson(`${baseUrl}/api/update/install`);
      expect(ok.status).toBe(202);
      expect(installUpdate).not.toHaveBeenCalled();
      vi.advanceTimersByTime(300);
      expect(installUpdate).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('actualizaciones: sin instalador configurado la ruta responde 404', async () => {
    const { baseUrl, appServer } = await startServer();
    appServer.service.setUpdateReady('9.9.9');
    expect((await postJson(`${baseUrl}/api/update/install`)).status).toBe(404);
  });

  it('restore y ajustes por HTTP, con validación', async () => {
    const server = await startServer();

    await postJson(`${server.baseUrl}/api/killers/remove`, { name: 'The Nurse' });
    const restored = await postJson(`${server.baseUrl}/api/killers/restore`, { name: 'The Nurse' });
    expect(restored.status).toBe(200);
    expect((restored.body as AppSnapshot).killers).toEqual(SEED_KILLERS);

    const saved = await postJson(`${server.baseUrl}/api/settings`, { revealSeconds: 20 });
    expect(saved.status).toBe(200);
    expect((saved.body as AppSnapshot).settings).toEqual({ revealSeconds: 20, spinSeconds: 4, volume: 60, design: 'reel' });

    for (const bad of [{}, { revealSeconds: -1 }, { revealSeconds: 500 }, { spinSeconds: 1 }, { volume: 101 }, { volume: 2.5 }, { spinSeconds: 'x' }]) {
      const res = await postJson(`${server.baseUrl}/api/settings`, bad);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'Ajustes inválidos' });
    }

    const wrongMethod = await httpJson(`${server.baseUrl}/api/settings`);
    expect(wrongMethod.status).toBe(405);
  });

  it('POST /api/settings guarda design, valida valores y lo expone en el snapshot', async () => {
    const { baseUrl } = await startServer();

    for (const bad of [{ design: 'box' }, { design: '' }, { design: 3 }]) {
      const res = await postJson(`${baseUrl}/api/settings`, bad);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'Ajustes inválidos' });
    }

    const saved = await postJson(`${baseUrl}/api/settings`, { design: 'slots' });
    expect(saved.status).toBe(200);
    expect((saved.body as AppSnapshot).settings).toEqual({
      revealSeconds: 10,
      spinSeconds: 4,
      volume: 60,
      design: 'slots',
    });

    const state = await httpJson(`${baseUrl}/api/state`);
    expect((state.body as AppSnapshot).settings.design).toBe('slots');
    const killers = await httpJson(`${baseUrl}/api/killers`);
    expect((killers.body as AppSnapshot).settings.design).toBe('slots');
  });

  it('aplica ediciones por HTTP, valida cuerpos y persiste tras reiniciar en otro puerto', async () => {
    const first = await startServer();

    const custom = await postJson(`${first.baseUrl}/api/killers/custom`, { name: 'Nuevo Killer' });
    expect(custom.status).toBe(200);
    expect((custom.body as AppSnapshot).killers).toEqual([...SEED_KILLERS, 'Nuevo Killer']);

    const removed = await postJson(`${first.baseUrl}/api/killers/remove`, { name: 'The Nurse' });
    expect(removed.status).toBe(200);
    expect((removed.body as AppSnapshot).killers).toEqual([
      'The Trapper',
      'The Shape',
      'Nuevo Killer',
    ]);

    const readded = await postJson(`${first.baseUrl}/api/killers/custom`, { name: 'The Nurse' });
    expect(readded.status).toBe(200);
    expect((readded.body as AppSnapshot).killers).toEqual([
      'The Trapper',
      'The Nurse',
      'The Shape',
      'Nuevo Killer',
    ]);
    expect((readded.body as AppSnapshot).killers).toContain('The Nurse');

    const reset = await postJson(`${first.baseUrl}/api/killers/reset`);
    expect(reset.status).toBe(200);
    expect((reset.body as AppSnapshot).killers).toEqual(SEED_KILLERS);

    const blank = await postJson(`${first.baseUrl}/api/killers/custom`, { name: '   ' });
    expect(blank.status).toBe(200);
    expect((blank.body as AppSnapshot).killers).toEqual(SEED_KILLERS);

    const missingName = await postJson(`${first.baseUrl}/api/killers/custom`, {});
    expect(missingName.status).toBe(400);
    expect(missingName.body).toEqual({ error: 'Cuerpo inválido' });
    expect(missingName.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(missingName.headers.get('cache-control')).toBe('no-store');

    const badBody = await postRaw(`${first.baseUrl}/api/killers/custom`, 'no json');
    expect(badBody.status).toBe(400);
    expect(badBody.body).toEqual({ error: 'Cuerpo inválido' });

    const wrongType = await postJson(`${first.baseUrl}/api/killers/remove`, { name: 42 });
    expect(wrongType.status).toBe(400);
    expect(wrongType.body).toEqual({ error: 'Cuerpo inválido' });

    const nonObject = await postJson(`${first.baseUrl}/api/killers/remove`, ['The Nurse']);
    expect(nonObject.status).toBe(400);
    expect(nonObject.body).toEqual({ error: 'Cuerpo inválido' });

    await postJson(`${first.baseUrl}/api/killers/custom`, { name: 'killer persistente' });
    await postJson(`${first.baseUrl}/api/killers/remove`, { name: 'The Nurse' });
    const beforeRestart = await httpJson(`${first.baseUrl}/api/state`);
    expect((beforeRestart.body as AppSnapshot).killers).toEqual([
      'The Trapper',
      'The Shape',
      'killer persistente',
    ]);

    await first.appServer.close();
    const blocker = http.createServer();
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => reject(error);
      blocker.once('error', onError);
      blocker.listen(first.port, '127.0.0.1', () => {
        blocker.removeListener('error', onError);
        resolve();
      });
    });
    try {
      const second = await startServer({ stateFile: first.stateFile, seedPath: first.seedPath });
      expect(second.port).not.toBe(first.port);
      const restored = await httpJson(`${second.baseUrl}/api/state`);
      expect(restored.status).toBe(200);
      expect(restored.body).toEqual(beforeRestart.body);
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });

  it('POST /api/spin responde SpinEvent sin rotation y difunde spin por SSE', async () => {
    const fixedNow = new Date('2026-12-17T12:00:00.000Z');
    let rnd = 0;
    let id = 0;
    const { baseUrl, appServer } = await startServer({
      random: () => rnd,
      createId: () => `spin-${++id}`,
      now: () => fixedNow,
    });

    const sse = await openSse(`${baseUrl}/api/events`);
    try {
      const initial = await sse.next();
      expect(initial.event).toBe('state');
      expect((initial.data as AppSnapshot).lastSpin).toBeNull();

      const firstResponse = await postJson(`${baseUrl}/api/spin`);
      expect(firstResponse.status).toBe(200);
      expect(firstResponse.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(firstResponse.headers.get('cache-control')).toBe('no-store');
      const first = firstResponse.body as SpinEvent;
      expect('rotation' in first).toBe(false);
      expect(first).toEqual({
        spinId: 'spin-1',
        winner: 'The Trapper',
        winnerIndex: 0,
        durationMs: 4000,
        startedAt: fixedNow.getTime(),
      });

      const spinEvent = await waitForEvent(sse, 'spin');
      expect(spinEvent.data).toEqual(first);

      rnd = 0.999;
      const secondResponse = await postJson(`${baseUrl}/api/spin`);
      expect(secondResponse.status).toBe(200);
      const second = secondResponse.body as SpinEvent;
      expect(second.spinId).toBe('spin-2');
      expect(second.winner).toBe('The Shape');
      expect(second.winnerIndex).toBe(2);
      expect('rotation' in second).toBe(false);
      expect(second).toEqual({
        spinId: 'spin-2',
        winner: 'The Shape',
        winnerIndex: 2,
        durationMs: 4000,
        startedAt: fixedNow.getTime(),
      });
      const secondEvent = await waitForEvent(sse, 'spin');
      expect(secondEvent.data).toEqual(second);

      const state = await httpJson(`${baseUrl}/api/state`);
      expect((state.body as AppSnapshot).lastSpin).toEqual(second);
    } finally {
      sse.close();
    }
    await appServer.service.refreshIfStale();
  });

  it('POST /api/spin responde 409 cuando no hay killers', async () => {
    const { baseUrl } = await startServer({
      seedData: { updatedAt: SEED_UPDATED_AT, source: 'test', killers: [] },
    });
    const response = await postJson(`${baseUrl}/api/spin`);
    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'No hay killers en la ruleta' });
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('POST /api/spin con un solo killer elige ese ganador', async () => {
    const fixedNow = new Date('2026-12-17T12:00:00.000Z');
    const { baseUrl } = await startServer({
      seedData: { updatedAt: SEED_UPDATED_AT, source: 'test', killers: ['Only Killer'] },
      random: () => 0,
      createId: () => 'solo-1',
      now: () => fixedNow,
    });
    const response = await postJson(`${baseUrl}/api/spin`);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      spinId: 'solo-1',
      winner: 'Only Killer',
      winnerIndex: 0,
      durationMs: 4000,
      startedAt: fixedNow.getTime(),
    });
  });

  it('GET /api/events inicia con cabeceras SSE y el snapshot actual', async () => {
    const { baseUrl, appServer } = await startServer();
    await appServer.service.refreshIfStale();
    const { response, events } = await readSse(`${baseUrl}/api/events`, 1);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('connection')).toBe('keep-alive');
    expect(events).toHaveLength(1);
    expect(events[0]?.event).toBe('state');
    expect(events[0]?.data).toEqual({
      killers: SEED_KILLERS,
      source: 'seed',
      savedAt: SEED_UPDATED_AT,
      lastSpin: null,
      roster: SEED_KILLERS.map((name) => ({ name, active: true, custom: false })),
      settings: { revealSeconds: 10, spinSeconds: 4, volume: 60, design: 'reel' },
    });
  });

  it('sirve estáticos de dist con tipos, sin salir de distDir y sin fallback SPA', async () => {
    const h = await startServer();
    await writeFile(path.join(h.tmpDir, 'secret.txt'), 'SUPER-SECRETO');
    await writeFile(path.join(h.distDir, 'secret.txt'), 'SECRETO-DIST');

    const index = await fetch(`${h.baseUrl}/`);
    expect(index.status).toBe(200);
    expect(index.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await index.text()).toContain('<title>Ruleta</title>');

    const js = await fetch(`${h.baseUrl}/assets/app.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(await js.text()).toBe("console.log('ok');");

    await writeFile(path.join(h.distDir, 'assets', 'f.ttf'), 'ttf');
    await writeFile(path.join(h.distDir, 'assets', 's.wav'), 'wav');
    for (const [file, type] of [
      ['f.ttf', 'font/ttf'],
      ['s.wav', 'audio/wav'],
    ]) {
      const res = await fetch(`${h.baseUrl}/assets/${file}`);
      expect(res.headers.get('content-type')).toBe(type);
      await res.text();
    }

    const post = await fetch(`${h.baseUrl}/`, { method: 'POST' });
    expect(post.status).toBe(405);
    await post.text();

    for (const traversalPath of [
      '/../secret.txt',
      '/%2e%2e/secret.txt',
      '/%2e%2e%2fsecret.txt',
    ]) {
      const res = await rawRequest(h.port, traversalPath);
      expect([400, 404]).toContain(res.status);
      expect(res.body).not.toContain('SUPER-SECRETO');
      expect(res.body).not.toContain('SECRETO-DIST');
    }

    const malformed = await rawRequest(h.port, '/%E0%A4%A');
    expect(malformed.status).toBe(400);

    const missing = await fetch(`${h.baseUrl}/no-existe.html`);
    expect(missing.status).toBe(404);
    await missing.text();

    const head = await fetch(`${h.baseUrl}/`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await head.text()).toBe('');
  });

  it('protege /api/* con Host/Origin loopback y respuestas JSON no-store', async () => {
    const { baseUrl, port } = await startServer();

    const evilHost = await rawRequest(port, '/api/state', {
      headers: { Host: 'evil.example' },
    });
    expect(evilHost.status).toBe(403);
    expect(JSON.parse(evilHost.body)).toEqual({ error: 'Origen no permitido' });
    expect(evilHost.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(evilHost.headers['cache-control']).toBe('no-store');

    const localhostHost = await rawRequest(port, '/api/state', {
      headers: { Host: `localhost:${port}` },
    });
    expect(localhostHost.status).toBe(200);
    expect(localhostHost.headers['cache-control']).toBe('no-store');

    const ipv4Host = await rawRequest(port, '/api/state', {
      headers: { Host: `127.0.0.1:${port}` },
    });
    expect(ipv4Host.status).toBe(200);

    const ipv6Host = await rawRequest(port, '/api/state', {
      headers: { Host: `[::1]:${port}` },
    });
    expect(ipv6Host.status).toBe(200);

    const wrongPort = port === 65535 ? port - 1 : port + 1;
    const hostWrongPort = await rawRequest(port, '/api/state', {
      headers: { Host: `127.0.0.1:${wrongPort}` },
    });
    expect(hostWrongPort.status).toBe(403);
    expect(JSON.parse(hostWrongPort.body)).toEqual({ error: 'Origen no permitido' });

    const hostWithoutPort = await rawRequest(port, '/api/state', {
      headers: { Host: 'localhost' },
    });
    expect(hostWithoutPort.status).toBe(403);

    const evilOrigin = await rawRequest(port, '/api/spin', {
      method: 'POST',
      headers: { Origin: 'http://evil.example' },
    });
    expect(evilOrigin.status).toBe(403);
    expect(JSON.parse(evilOrigin.body)).toEqual({ error: 'Origen no permitido' });
    expect(evilOrigin.headers['cache-control']).toBe('no-store');

    const invalidOrigin = await rawRequest(port, '/api/spin', {
      method: 'POST',
      headers: { Origin: 'not a url' },
    });
    expect(invalidOrigin.status).toBe(403);

    const originWrongPort = await rawRequest(port, '/api/spin', {
      method: 'POST',
      headers: { Origin: `http://127.0.0.1:${wrongPort}` },
    });
    expect(originWrongPort.status).toBe(403);
    expect(JSON.parse(originWrongPort.body)).toEqual({ error: 'Origen no permitido' });

    const originWrongProtocol = await rawRequest(port, '/api/spin', {
      method: 'POST',
      headers: { Origin: `https://127.0.0.1:${port}` },
    });
    expect(originWrongProtocol.status).toBe(403);

    const resetNoOrigin = await rawRequest(port, '/api/killers/reset', { method: 'POST' });
    expect(resetNoOrigin.status).toBe(200);
    expect(resetNoOrigin.headers['cache-control']).toBe('no-store');

    const resetValidOrigin = await rawRequest(port, '/api/killers/reset', {
      method: 'POST',
      headers: { Origin: `http://127.0.0.1:${port}` },
    });
    expect(resetValidOrigin.status).toBe(200);

    const customValidOrigin = await rawRequest(port, '/api/killers/custom', {
      method: 'POST',
      headers: {
        Origin: `http://127.0.0.1:${port}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Con Origen' }),
    });
    expect(customValidOrigin.status).toBe(200);

    const unknown = await rawRequest(port, '/api/nope');
    expect(unknown.status).toBe(404);
    expect(JSON.parse(unknown.body)).toEqual({ error: 'No encontrado' });
    expect(unknown.headers['cache-control']).toBe('no-store');

    const wrongMethod = await rawRequest(port, '/api/state', { method: 'PATCH' });
    expect(wrongMethod.status).toBe(405);
    expect(JSON.parse(wrongMethod.body)).toEqual({ error: 'Método no permitido' });
    expect(wrongMethod.headers['cache-control']).toBe('no-store');

    const headApi = await rawRequest(port, '/api/state', { method: 'HEAD' });
    expect(headApi.status).toBe(405);

    const state = await httpJson(`${baseUrl}/api/state`);
    expect(state.headers.get('cache-control')).toBe('no-store');
  });

  it('arranca y sirve la semilla cuando state.json está corrupto', async () => {
    const { baseUrl, appServer } = await startServer({ stateContent: '{roto' });
    await appServer.service.refreshIfStale();
    const { status, body } = await httpJson(`${baseUrl}/api/killers`);
    expect(status).toBe(200);
    expect(body).toEqual({
      killers: SEED_KILLERS,
      source: 'seed',
      savedAt: SEED_UPDATED_AT,
      lastSpin: null,
      roster: SEED_KILLERS.map((name) => ({ name, active: true, custom: false })),
      settings: { revealSeconds: 10, spinSeconds: 4, volume: 60, design: 'reel' },
    });
  });
});
