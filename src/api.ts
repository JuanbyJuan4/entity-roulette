import type { AppEvent, AppSnapshot, Settings, SpinEvent } from '../shared/types';

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof (body as { error: unknown }).error === 'string'
    ) {
      return (body as { error: string }).error;
    }
  } catch {
    // Respuesta sin JSON válido: usar el mensaje de respaldo.
  }
  return fallback;
}

async function parseSnapshot(res: Response, fallback: string): Promise<AppSnapshot> {
  if (!res.ok) throw new Error(await readError(res, fallback));
  return (await res.json()) as AppSnapshot;
}

function postInit(body?: unknown): RequestInit {
  if (body === undefined) return { method: 'POST' };
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export async function fetchSnapshot(): Promise<AppSnapshot> {
  const res = await fetch('/api/state', { cache: 'no-store' });
  return parseSnapshot(res, 'No se pudo cargar la lista de killers');
}

export async function fetchPortraits(): Promise<Record<string, string>> {
  try {
    const res = await fetch('/portraits/index.json', { cache: 'no-store' });
    if (!res.ok) return {};
    const body: unknown = await res.json();
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return {};
    const portraits: Record<string, string> = {};
    for (const [name, value] of Object.entries(body)) {
      if (typeof value === 'string' && value !== '') {
        portraits[name] = value;
      }
    }
    return portraits;
  } catch {
    return {};
  }
}

export async function addCustom(name: string): Promise<AppSnapshot> {
  const res = await fetch('/api/killers/custom', postInit({ name }));
  return parseSnapshot(res, 'No se pudo agregar el killer');
}

export async function removeKiller(name: string): Promise<AppSnapshot> {
  const res = await fetch('/api/killers/remove', postInit({ name }));
  return parseSnapshot(res, 'No se pudo quitar el killer');
}

/** Cierra la app e instala la versión ya descargada; la app se vuelve a abrir sola. */
export async function installUpdate(): Promise<void> {
  const res = await fetch('/api/update/install', postInit());
  if (!res.ok) throw new Error(await readError(res, 'No se pudo instalar la actualización'));
}

export async function resetKillers(): Promise<AppSnapshot> {
  const res = await fetch('/api/killers/reset', postInit());
  return parseSnapshot(res, 'No se pudo restablecer la lista');
}

export async function requestSpin(): Promise<SpinEvent> {
  const res = await fetch('/api/spin', postInit());
  if (!res.ok) throw new Error(await readError(res, 'No se pudo girar la ruleta'));
  return (await res.json()) as SpinEvent;
}

export function subscribeEvents(onEvent: (event: AppEvent) => void): () => void {
  const source = new EventSource('/api/events');

  const onState = (event: MessageEvent<string>): void => {
    try {
      const snapshot = JSON.parse(event.data) as AppSnapshot;
      onEvent({ type: 'state', snapshot });
    } catch {
      // Ignorar eventos mal formados.
    }
  };

  const onSpin = (event: MessageEvent<string>): void => {
    try {
      const spin = JSON.parse(event.data) as SpinEvent;
      onEvent({ type: 'spin', spin });
    } catch {
      // Ignorar eventos mal formados.
    }
  };

  source.addEventListener('state', onState);
  source.addEventListener('spin', onSpin);

  return () => {
    source.close();
  };
}

export async function restoreKiller(name: string): Promise<AppSnapshot> {
  const res = await fetch('/api/killers/restore', postInit({ name }));
  return parseSnapshot(res, 'No se pudo volver a meter el killer');
}

export async function saveSettings(patch: Partial<Settings>): Promise<AppSnapshot> {
  const res = await fetch('/api/settings', postInit(patch));
  return parseSnapshot(res, 'No se pudieron guardar los ajustes');
}
