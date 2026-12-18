import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKillerService, NoKillersError, type KillerService, type KillerServiceOptions } from '../server/service';
import type { AppEvent, PersistedState, SeedFile } from '../shared/types';

const SEED_KILLERS = ['The Trapper', 'The Nurse', 'The Shape'];
const SEED_UPDATED_AT = '2026-01-01T00:00:00.000Z';

interface SetupOptions extends Partial<KillerServiceOptions> {
  seedData?: SeedFile | null;
}

interface Harness {
  service: KillerService;
  dir: string;
  seedPath: string;
  stateFile: string;
  now: () => Date;
  setClockMinutes(minutes: number): void;
}

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function mkService(opts: SetupOptions = {}): Promise<Harness> {
  const dir = await mkdtemp(path.join(tmpdir(), 'ruleta-service-'));
  tempDirs.push(dir);
  const seedPath = opts.seedPath ?? path.join(dir, 'seed.json');
  const stateFile = opts.stateFile ?? path.join(dir, 'state.json');

  if (!opts.seedPath) {
    const seedData =
      opts.seedData === undefined
        ? { updatedAt: SEED_UPDATED_AT, source: 'test', killers: SEED_KILLERS }
        : opts.seedData;
    if (seedData !== null) await writeFile(seedPath, JSON.stringify(seedData));
  }

  let clock = new Date('2026-12-17T12:00:00.000Z');
  const now = () => clock;

  const { seedData: _seedData, ...rest } = opts;
  const service = createKillerService({
    stateFile,
    seedPath,
    fetchImpl: async () => {
      throw new Error('offline');
    },
    now,
    ...rest,
  });

  return {
    service,
    dir,
    seedPath,
    stateFile,
    now,
    setClockMinutes(minutes: number) {
      clock = new Date(clock.getTime() + minutes * 60_000);
    },
  };
}

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function makeCharacters(count: number): Array<{ name: string; role: string }> {
  return Array.from({ length: count }, (_, i) => ({ name: `Killer ${i + 1}`, role: 'killer' }));
}

function killerNames(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `Killer ${i + 1}`);
}

function waitForEvent<E extends AppEvent['type']>(
  service: KillerService,
  type: E,
): Promise<Extract<AppEvent, { type: E }>> {
  return new Promise((resolve, reject) => {
    let unsubscribe = (): void => {};
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error(`Timeout esperando evento ${type}`));
    }, 1000);
    unsubscribe = service.subscribe((event) => {
      if (event.type === type) {
        clearTimeout(timer);
        unsubscribe();
        resolve(event as Extract<AppEvent, { type: E }>);
      }
    });
  });
}

async function ready(harness: Harness): Promise<void> {
  await harness.service.init();
  await harness.service.refreshIfStale();
}

describe('init y refresco remoto', () => {
  it('init resuelve sin esperar a la red y sirve la semilla', async () => {
    const fetchImpl = vi.fn(() => new Promise<Response>(() => {}));
    const h = await mkService({ fetchImpl, upstreamTimeoutMs: 50 });
    await h.service.init();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(h.service.getSnapshot()).toEqual({
      killers: SEED_KILLERS,
      source: 'seed',
      savedAt: SEED_UPDATED_AT,
      lastSpin: null,
      roster: SEED_KILLERS.map((name) => ({ name, active: true, custom: false })),
      settings: { revealSeconds: 10, spinSeconds: 4, volume: 60, design: 'reel' },
    });
  });

  it('refresh en segundo plano actualiza remoto, persiste y respeta el TTL', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(makeCharacters(22)));
    const h = await mkService({ fetchImpl });

    const stateEvent = waitForEvent(h.service, 'state');
    await h.service.init();
    const event = await stateEvent;

    const snapshot = h.service.getSnapshot();
    expect(snapshot.source).toBe('remote');
    expect(snapshot.killers).toEqual(killerNames(22));
    expect(snapshot.savedAt).toBe(h.now().toISOString());
    expect(event.type).toBe('state');
    if (event.type === 'state') {
      expect(event.snapshot.source).toBe('remote');
    }

    const persisted = JSON.parse(await readFile(h.stateFile, 'utf8')) as PersistedState;
    expect(persisted.lastRemote).toEqual({
      killers: killerNames(22),
      savedAt: h.now().toISOString(),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await h.service.refreshIfStale();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    h.setClockMinutes(5);
    await h.service.refreshIfStale();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('usa la cache persistida sin red y la semilla cuando no hay cache', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(makeCharacters(22)));
    const a = await mkService({ fetchImpl });
    await ready(a);
    const remoteSnapshot = a.service.getSnapshot();
    expect(remoteSnapshot.source).toBe('remote');

    const rejecting = async (): Promise<Response> => {
      throw new Error('offline');
    };
    const b = await mkService({ stateFile: a.stateFile, seedPath: a.seedPath, fetchImpl: rejecting });
    await b.service.init();
    const before = b.service.getSnapshot();
    expect(before.source).toBe('cache');
    expect(before.killers).toEqual(remoteSnapshot.killers);
    expect(before.savedAt).toBe(remoteSnapshot.savedAt);

    await b.service.refreshIfStale();
    const after = b.service.getSnapshot();
    expect(after.source).toBe('cache');
    expect(after.killers).toEqual(remoteSnapshot.killers);
    expect(after.savedAt).toBe(remoteSnapshot.savedAt);

    const c = await mkService({ fetchImpl: rejecting });
    await ready(c);
    expect(c.service.getSnapshot()).toEqual({
      killers: SEED_KILLERS,
      source: 'seed',
      savedAt: SEED_UPDATED_AT,
      lastSpin: null,
      roster: SEED_KILLERS.map((name) => ({ name, active: true, custom: false })),
      settings: { revealSeconds: 10, spinSeconds: 4, volume: 60, design: 'reel' },
    });
  });

  it('una respuesta remota inválida no pisa la última lista válida', async () => {
    let mode: 'valid' | 'short' | 'badjson' = 'valid';
    const fetchImpl = vi.fn(async () => {
      if (mode === 'short') return jsonResponse(['A', 'B', 'C', 'D', 'E']);
      if (mode === 'badjson') return new Response('{no json', { status: 200 });
      return jsonResponse(makeCharacters(22));
    });
    const h = await mkService({ fetchImpl });
    await ready(h);
    const good = h.service.getSnapshot();
    expect(good.source).toBe('remote');
    expect(good.killers).toEqual(killerNames(22));

    mode = 'short';
    h.setClockMinutes(6);
    await h.service.refreshIfStale();
    let snapshot = h.service.getSnapshot();
    expect(snapshot.source).toBe('cache');
    expect(snapshot.killers).toEqual(good.killers);

    mode = 'badjson';
    h.setClockMinutes(6);
    await h.service.refreshIfStale();
    snapshot = h.service.getSnapshot();
    expect(snapshot.source).toBe('cache');
    expect(snapshot.killers).toEqual(good.killers);
  });

  it('una edición durante un refresh en curso persiste ambos cambios sin rechazar', async () => {
    let resolveFetch!: (response: Response) => void;
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const h = await mkService({ fetchImpl });
    await h.service.init();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const refreshPromise = h.service.refreshIfStale();
    const editPromise = h.service.addCustom('The Onryō');
    resolveFetch(jsonResponse(makeCharacters(22)));

    const [edited] = await Promise.all([editPromise, refreshPromise]);
    expect(edited.killers).toContain('The Onryō');

    const snapshot = h.service.getSnapshot();
    expect(snapshot.source).toBe('remote');
    expect(snapshot.killers).toEqual([...killerNames(22), 'The Onryō']);

    const persisted = JSON.parse(await readFile(h.stateFile, 'utf8')) as PersistedState;
    expect(persisted.lastRemote?.killers).toEqual(killerNames(22));
    expect(persisted.edits).toEqual({ removed: [], custom: ['The Onryō'] });
  });

  it('un estado HTTP no ok se trata como fallo sin tocar la lista', async () => {
    let ok = true;
    const fetchImpl = vi.fn(async () => {
      if (!ok) return new Response('error', { status: 503 });
      return jsonResponse(makeCharacters(22));
    });
    const h = await mkService({ fetchImpl });
    await ready(h);
    const good = h.service.getSnapshot();

    ok = false;
    h.setClockMinutes(6);
    await h.service.refreshIfStale();
    const snapshot = h.service.getSnapshot();
    expect(snapshot.source).toBe('cache');
    expect(snapshot.killers).toEqual(good.killers);
  });
});

describe('ediciones', () => {
  it('addCustom añade al final, normaliza duplicados y persiste', async () => {
    const h = await mkService();
    await ready(h);
    const events: AppEvent[] = [];
    h.service.subscribe((event) => events.push(event));

    const added = await h.service.addCustom('The Onryō');
    expect(added.killers).toEqual([...SEED_KILLERS, 'The Onryō']);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'state', snapshot: added });

    const same = await h.service.addCustom('  the onryō ');
    expect(same.killers).toEqual(added.killers);
    expect(events).toHaveLength(1);

    const blank = await h.service.addCustom('   ');
    expect(blank.killers).toEqual(added.killers);
    expect(events).toHaveLength(1);

    const removed = await h.service.remove('The Nurse');
    expect(removed.killers).toEqual(['The Trapper', 'The Shape', 'The Onryō']);
    expect(events).toHaveLength(2);

    const restored = await h.service.addCustom('The Nurse');
    expect(restored.killers).toEqual(['The Trapper', 'The Nurse', 'The Shape', 'The Onryō']);
    expect(events).toHaveLength(3);

    const persisted = JSON.parse(await readFile(h.stateFile, 'utf8')) as PersistedState;
    expect(persisted.edits).toEqual({ removed: [], custom: ['The Onryō', 'The Nurse'] });

    const reseted = await h.service.reset();
    expect(reseted.killers).toEqual(SEED_KILLERS);
    expect(events).toHaveLength(4);
    const persistedAfterReset = JSON.parse(await readFile(h.stateFile, 'utf8')) as PersistedState;
    expect(persistedAfterReset.edits).toEqual({ removed: [], custom: [] });
  });

  it('las ediciones persisten en una instancia nueva con el mismo stateFile', async () => {
    const h = await mkService();
    await ready(h);
    await h.service.addCustom('The Onryō');
    await h.service.remove('The Nurse');

    const second = await mkService({ stateFile: h.stateFile, seedPath: h.seedPath });
    await ready(second);
    const snapshot = second.service.getSnapshot();
    // parsePersistedState normaliza custom con norm al recargar.
    expect(snapshot.killers).toEqual(['The Trapper', 'The Shape', 'the onryō']);
    expect(snapshot.source).toBe('seed');
  });

  it('no muta el arreglo devuelto por getSnapshot al editar', async () => {
    const h = await mkService();
    await ready(h);
    const before = h.service.getSnapshot();
    const snapshotKillers = before.killers;
    snapshotKillers.push('Mutado Externo');
    await h.service.addCustom('The Onryō');
    expect(h.service.getSnapshot().killers).toEqual([...SEED_KILLERS, 'The Onryō']);
  });
});

describe('giro', () => {
  it('elige ganador, evento y persiste lastSpin sin rotation', async () => {
    let rnd = 0;
    let counter = 0;
    const h = await mkService({
      random: () => rnd,
      createId: () => `spin-${++counter}`,
    });
    await ready(h);
    const events: AppEvent[] = [];
    h.service.subscribe((event) => events.push(event));

    const nextSpin = waitForEvent(h.service, 'spin');
    const first = await h.service.spin();
    const spinEvent = await nextSpin;

    expect('rotation' in first).toBe(false);
    expect(first).toEqual({
      spinId: 'spin-1',
      winner: 'The Trapper',
      winnerIndex: 0,
      durationMs: 4000,
      startedAt: h.now().getTime(),
    });
    expect(spinEvent.spin).toEqual(first);
    expect(h.service.getSnapshot().lastSpin).toEqual(first);

    rnd = 0.999;
    const second = await h.service.spin();
    expect(second.spinId).toBe('spin-2');
    expect(second.winner).toBe('The Shape');
    expect(second.winnerIndex).toBe(2);
    expect('rotation' in second).toBe(false);
    expect(second.durationMs).toBe(4000);
    expect(second.startedAt).toBe(h.now().getTime());
    expect(events.filter((event) => event.type === 'spin')).toHaveLength(2);

    const secondInstance = await mkService({ stateFile: h.stateFile, seedPath: h.seedPath });
    await ready(secondInstance);
    expect(secondInstance.service.getSnapshot().lastSpin).toEqual(second);
  });

  it('rechaza con NoKillersError si la lista está vacía', async () => {
    const h = await mkService({
      seedData: { updatedAt: SEED_UPDATED_AT, source: 'test', killers: [] },
    });
    await ready(h);

    await expect(h.service.spin()).rejects.toBeInstanceOf(NoKillersError);
    await expect(h.service.spin()).rejects.toThrow('No hay killers en la ruleta');
  });

  it('con un solo killer elige ese ganador sin rotation', async () => {
    const h = await mkService({
      seedData: { updatedAt: SEED_UPDATED_AT, source: 'test', killers: ['Only Killer'] },
      random: () => 0,
      createId: () => 'solo-1',
    });
    await ready(h);

    const spin = await h.service.spin();
    expect(spin.winner).toBe('Only Killer');
    expect(spin.winnerIndex).toBe(0);
    expect('rotation' in spin).toBe(false);
  });
});

describe('suscripción', () => {
  it('un suscriptor que lanza no interrumpe a los demás ni rechaza refreshIfStale', async () => {
    let resolveFetch!: (response: Response) => void;
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const h = await mkService({ fetchImpl });
    await h.service.init();

    const events: AppEvent[] = [];
    h.service.subscribe(() => {
      throw new Error('suscriptor roto');
    });
    h.service.subscribe((event) => events.push(event));

    const refreshPromise = h.service.refreshIfStale();
    resolveFetch(jsonResponse(makeCharacters(22)));

    await expect(refreshPromise).resolves.toBeUndefined();
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('state');
    expect(h.service.getSnapshot().source).toBe('remote');
  });

  it('recibe eventos y deja de recibirlos tras desuscribir', async () => {
    const h = await mkService();
    await ready(h);
    const events: AppEvent[] = [];
    const unsubscribe = h.service.subscribe((event) => events.push(event));

    await h.service.addCustom('Killer Nuevo');
    expect(events).toHaveLength(1);

    unsubscribe();
    await h.service.addCustom('Otro Killer');
    expect(events).toHaveLength(1);
  });
});

describe('actualizaciones', () => {
  it('setUpdateReady avisa una sola vez por versión', async () => {
    const { service } = await mkService({ appVersion: '1.0.0' });
    await service.init();
    expect(service.getSnapshot()).toMatchObject({ appVersion: '1.0.0' });
    expect(service.getSnapshot()).not.toHaveProperty('updateReady');

    const events: unknown[] = [];
    service.subscribe((event) => events.push(event));
    service.setUpdateReady('1.1.0');
    service.setUpdateReady('1.1.0');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'state', snapshot: { updateReady: '1.1.0' } });
  });
});

describe('roster y ajustes', () => {
  it('roster incluye quitados y personalizados; restore vuelve a meter un killer', async () => {
    const h = await mkService();
    await ready(h);

    await h.service.addCustom('The Onryō');
    const removed = await h.service.remove('The Nurse');
    expect(removed.killers).toEqual(['The Trapper', 'The Shape', 'The Onryō']);
    expect(removed.roster).toEqual([
      { name: 'The Trapper', active: true, custom: false },
      { name: 'The Nurse', active: false, custom: false },
      { name: 'The Shape', active: true, custom: false },
      { name: 'The Onryō', active: true, custom: true },
    ]);

    const restored = await h.service.restore('the nurse');
    expect(restored.killers).toEqual(['The Trapper', 'The Nurse', 'The Shape', 'The Onryō']);
    const persisted = JSON.parse(await readFile(h.stateFile, 'utf8')) as PersistedState;
    expect(persisted.edits).toEqual({ removed: [], custom: ['The Onryō'] });
  });

  it('updateSettings persiste, emite estado y cambia la duración del giro', async () => {
    const h = await mkService();
    await ready(h);
    const events: AppEvent[] = [];
    h.service.subscribe((event) => events.push(event));

    expect(h.service.getSnapshot().settings).toEqual({
      revealSeconds: 10,
      spinSeconds: 4,
      volume: 60,
      design: 'reel',
    });

    const snap = await h.service.updateSettings({ revealSeconds: 0, spinSeconds: 7, volume: 60 });
    expect(snap.settings).toEqual({ revealSeconds: 0, spinSeconds: 7, volume: 60, design: 'reel' });
    expect(events.at(-1)).toEqual({ type: 'state', snapshot: snap });

    const persisted = JSON.parse(await readFile(h.stateFile, 'utf8')) as PersistedState;
    expect(persisted.settings).toEqual({
      revealSeconds: 0,
      spinSeconds: 7,
      volume: 60,
      design: null,
    });

    const spin = await h.service.spin();
    expect(spin.durationMs).toBe(7000);
  });

  it('updateSettings guarda design, emite estado y lo persiste en disco', async () => {
    const h = await mkService();
    await ready(h);
    const events: AppEvent[] = [];
    h.service.subscribe((event) => events.push(event));

    const snap = await h.service.updateSettings({ design: 'cards' });
    expect(snap.settings).toEqual({ revealSeconds: 10, spinSeconds: 4, volume: 60, design: 'cards' });
    expect(events.at(-1)).toEqual({ type: 'state', snapshot: snap });

    const persisted = JSON.parse(await readFile(h.stateFile, 'utf8')) as PersistedState;
    expect(persisted.settings).toEqual({
      revealSeconds: null,
      spinSeconds: null,
      volume: null,
      design: 'cards',
    });
  });

  it('un estado persistido viejo sin design arranca con design reel', async () => {
    const h = await mkService();
    await writeFile(
      h.stateFile,
      JSON.stringify({
        edits: { removed: [], custom: [] },
        lastRemote: null,
        lastSpin: null,
        settings: { revealSeconds: 0, spinSeconds: 7, volume: 30 },
      }),
    );
    await ready(h);

    expect(h.service.getSnapshot().settings).toEqual({
      revealSeconds: 0,
      spinSeconds: 7,
      volume: 30,
      design: 'reel',
    });
  });
});
