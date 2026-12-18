import {
  addCustomEdits,
  effectiveKillers,
  norm,
  removeKillerEdits,
  resetEdits,
} from '../shared/killers';
import { extractKillers, isValidRemoteKillers, KILLERS_SOURCE_URL } from '../shared/killers-source';
import { pickIndex } from '../shared/roulette';
import { effectiveSettings } from '../shared/settings';
import type {
  AppEvent,
  AppSnapshot,
  KillerEdits,
  KillerSource,
  PersistedState,
  RosterEntry,
  SeedData,
  SpinEvent,
  StoredSettings,
} from '../shared/types';
import { defaultPersistedState, loadPersistedState, loadSeed, savePersistedState } from './store';

export class NoKillersError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NoKillersError';
  }
}

export interface KillerServiceOptions {
  stateFile: string;
  seedPath: string;
  fetchImpl?: typeof fetch;
  remoteUrl?: string;
  ttlMs?: number;
  upstreamTimeoutMs?: number;
  spinDurationMs?: number;
  now?: () => Date;
  random?: () => number;
  createId?: () => string;
  /** Versión de la app que se muestra en el menú. */
  appVersion?: string;
}

export interface KillerService {
  init(): Promise<void>;
  getSnapshot(): AppSnapshot;
  addCustom(name: string): Promise<AppSnapshot>;
  remove(name: string): Promise<AppSnapshot>;
  reset(): Promise<AppSnapshot>;
  /** Vuelve a meter en la ruleta un killer quitado. */
  restore(name: string): Promise<AppSnapshot>;
  updateSettings(patch: Partial<StoredSettings>): Promise<AppSnapshot>;
  spin(): Promise<SpinEvent>;
  refreshIfStale(): Promise<void>;
  subscribe(listener: (event: AppEvent) => void): () => void;
  /** Avisa a las ventanas de que hay una versión nueva descargada. */
  setUpdateReady(version: string): void;
}

function editsEqual(a: KillerEdits, b: KillerEdits): boolean {
  return (
    a.removed.length === b.removed.length &&
    a.removed.every((entry, index) => entry === b.removed[index]) &&
    a.custom.length === b.custom.length &&
    a.custom.every((entry, index) => entry === b.custom[index])
  );
}

export function createKillerService(options: KillerServiceOptions): KillerService {
  const stateFile = options.stateFile;
  const seedPath = options.seedPath;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const remoteUrl = options.remoteUrl ?? KILLERS_SOURCE_URL;
  const ttlMs = options.ttlMs ?? 300_000;
  const upstreamTimeoutMs = options.upstreamTimeoutMs ?? 8_000;
  const spinDurationMs = options.spinDurationMs ?? 4_000;
  const now = options.now ?? (() => new Date());
  const random = options.random ?? Math.random;
  const createId = options.createId ?? (() => globalThis.crypto.randomUUID());

  let state: PersistedState = defaultPersistedState();
  let seed: SeedData = { killers: [], updatedAt: null };
  let resolvedSource: KillerSource = 'seed';
  let lastAttemptAt: number | null = null;
  let inFlight: Promise<void> | null = null;
  const listeners = new Set<(event: AppEvent) => void>();

  function emit(event: AppEvent): void {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {
        // Un suscriptor defectuoso no debe interrumpir a los demás ni al servicio.
      }
    }
  }

  function buildSnapshot(): AppSnapshot {
    const base = state.lastRemote?.killers ?? seed.killers;
    const killers = effectiveKillers(base, state.edits);
    const savedAt =
      resolvedSource === 'seed' ? seed.updatedAt : (state.lastRemote?.savedAt ?? null);
    return {
      killers,
      source: resolvedSource,
      savedAt,
      lastSpin: state.lastSpin,
      roster: buildRoster(base, killers),
      settings: effectiveSettings(state.settings, spinDurationMs),
      // Solo cuando tienen valor, para no cambiar el estado al desarrollar.
      ...(options.appVersion ? { appVersion: options.appVersion } : {}),
      ...(updateReady ? { updateReady } : {}),
    };
  }

  function buildRoster(base: string[], active: string[]): RosterEntry[] {
    const activeKeys = new Set(active.map(norm));
    const baseKeys = new Set(base.map(norm));
    // Todos los killers conocidos (base + personalizados), activos o no.
    const all = effectiveKillers(base, { removed: [], custom: state.edits.custom });
    return all.map((name) => ({
      name,
      active: activeKeys.has(norm(name)),
      custom: !baseKeys.has(norm(name)),
    }));
  }

  function refreshIfStale(): Promise<void> {
    if (inFlight) return inFlight;
    if (lastAttemptAt !== null && now().getTime() - lastAttemptAt < ttlMs) {
      return Promise.resolve();
    }
    lastAttemptAt = now().getTime();

    let completed = false;
    const attempt = (async (): Promise<void> => {
      try {
        const res = await fetchImpl(remoteUrl, {
          signal: AbortSignal.timeout(upstreamTimeoutMs),
        });
        if (!res.ok) throw new Error(`Respuesta HTTP ${res.status}`);
        const raw: unknown = await res.json();
        const killers = extractKillers(raw);
        if (!isValidRemoteKillers(killers)) throw new Error('Lista remota inválida');
        state.lastRemote = { killers, savedAt: now().toISOString() };
        resolvedSource = 'remote';
        await savePersistedState(stateFile, state);
      } catch {
        resolvedSource = state.lastRemote ? 'cache' : 'seed';
      } finally {
        inFlight = null;
        completed = true;
        emit({ type: 'state', snapshot: buildSnapshot() });
      }
    })();

    if (!completed) inFlight = attempt;
    return attempt;
  }

  async function init(): Promise<void> {
    state = await loadPersistedState(stateFile);
    seed = await loadSeed(seedPath);
    resolvedSource = state.lastRemote ? 'cache' : 'seed';
    lastAttemptAt = null;
    inFlight = null;
    void refreshIfStale();
  }

  function getSnapshot(): AppSnapshot {
    void refreshIfStale();
    return buildSnapshot();
  }

  async function applyEdits(next: KillerEdits): Promise<AppSnapshot> {
    if (editsEqual(next, state.edits)) return getSnapshot();
    state.edits = next;
    await savePersistedState(stateFile, state);
    const snapshot = buildSnapshot();
    emit({ type: 'state', snapshot });
    return snapshot;
  }

  async function addCustom(name: string): Promise<AppSnapshot> {
    return applyEdits(addCustomEdits(state.edits, name));
  }

  async function remove(name: string): Promise<AppSnapshot> {
    return applyEdits(removeKillerEdits(state.edits, name));
  }

  async function reset(): Promise<AppSnapshot> {
    return applyEdits(resetEdits());
  }

  async function restore(name: string): Promise<AppSnapshot> {
    const key = norm(name);
    if (key === '') return getSnapshot();
    return applyEdits({
      removed: state.edits.removed.filter((entry) => norm(entry) !== key),
      custom: [...state.edits.custom],
    });
  }

  async function updateSettings(patch: Partial<StoredSettings>): Promise<AppSnapshot> {
    state.settings = { ...state.settings, ...patch };
    await savePersistedState(stateFile, state);
    const snapshot = buildSnapshot();
    emit({ type: 'state', snapshot });
    return snapshot;
  }

  async function spin(): Promise<SpinEvent> {
    const base = state.lastRemote?.killers ?? seed.killers;
    const list = effectiveKillers(base, state.edits);
    if (list.length === 0) throw new NoKillersError('No hay killers en la ruleta');

    const winnerIndex = pickIndex(list.length, random);
    const spinEvent: SpinEvent = {
      spinId: createId(),
      winner: list[winnerIndex],
      winnerIndex,
      durationMs: effectiveSettings(state.settings, spinDurationMs).spinSeconds * 1000,
      startedAt: now().getTime(),
    };

    state.lastSpin = spinEvent;
    await savePersistedState(stateFile, state);
    emit({ type: 'spin', spin: spinEvent });
    return spinEvent;
  }

  function subscribe(listener: (event: AppEvent) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  let updateReady: string | null = null;

  function setUpdateReady(version: string): void {
    if (updateReady === version) return;
    updateReady = version;
    emit({ type: 'state', snapshot: buildSnapshot() });
  }

  return {
    init,
    getSnapshot,
    addCustom,
    remove,
    reset,
    restore,
    updateSettings,
    spin,
    refreshIfStale,
    subscribe,
    setUpdateReady,
  };
}
