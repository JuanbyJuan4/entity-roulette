// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import type { AppSnapshot, SpinEvent } from '../shared/types';
import { buildReel } from '../src/reel';

const VIEWPORT = 720;

const BASE_SNAPSHOT: AppSnapshot = {
  killers: ['The Trapper', 'The Nurse', 'The Shape'],
  source: 'seed',
  savedAt: null,
  lastSpin: null,
  roster: ['The Trapper', 'The Nurse', 'The Shape'].map((name) => ({
    name,
    active: true,
    custom: false,
  })),
  settings: { revealSeconds: 10, spinSeconds: 4, volume: 60, design: 'reel' },
};

const PORTRAITS: Record<string, string> = {
  'the trapper': '/portraits/the-trapper.png',
  'the nurse': '/portraits/the-nurse.png',
  'the shape': '/portraits/the-shape.png',
};

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  url: string;
  closed = false;
  private listeners = new Map<string, Set<(event: { data: string }) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, callback: (event: { data: string }) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(callback);
  }

  close(): void {
    this.closed = true;
  }

  emit(type: string, payload: unknown): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const callback of [...set]) {
      callback({ data: JSON.stringify(payload) });
    }
  }
}

function latestEventSource(): FakeEventSource {
  const source = FakeEventSource.instances.at(-1);
  if (!source) throw new Error('No hay EventSource creado');
  return source;
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function offsetX(container: HTMLElement): number {
  const strip = container.querySelector('.reel-strip') as HTMLElement | null;
  const transform = strip?.style.transform ?? '';
  const match = transform.match(/translate3d\((-?[\d.]+)px/);
  return match ? Number(match[1]) : Number.NaN;
}

function installFakeRaf() {
  let now = 0;
  let nextId = 1;
  const queue = new Map<number, FrameRequestCallback>();

  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((cb: FrameRequestCallback) => {
      const id = nextId;
      nextId += 1;
      queue.set(id, cb);
      return id;
    }),
  );
  vi.stubGlobal(
    'cancelAnimationFrame',
    vi.fn((id: number) => {
      queue.delete(id);
    }),
  );
  vi.spyOn(performance, 'now').mockImplementation(() => now);

  const flush = (totalMs: number, stepMs = 500): void => {
    const end = now + totalMs;
    let guard = 0;
    while (queue.size > 0 && guard < 1000) {
      guard += 1;
      const entries = [...queue.entries()];
      queue.clear();
      now = Math.min(end, now + stepMs);
      for (const [, cb] of entries) cb(now);
    }
  };

  return { flush };
}

function installFetch(initial: AppSnapshot) {
  let current = initial;
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      if (url === '/api/state') return jsonResponse(current);
      if (url === '/portraits/index.json') return jsonResponse(PORTRAITS);
      if (url === '/api/spin' && method === 'POST') {
        return jsonResponse({
          spinId: 's-post',
          winner: 'The Shape',
          winnerIndex: 2,
          durationMs: 4000,
          startedAt: Date.now(),
        } satisfies SpinEvent);
      }
      if (url === '/api/killers/remove' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { name?: string };
        current = {
          ...current,
          killers: current.killers.filter((killer) => killer !== body.name),
          roster: current.roster.map((entry) =>
            entry.name === body.name ? { ...entry, active: false } : entry,
          ),
        };
        return jsonResponse(current);
      }
      return jsonResponse({ error: 'No encontrado' }, 404);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return {
    fetchMock,
    setSnapshot(next: AppSnapshot) {
      current = next;
    },
  };
}

async function waitForCenteredWinner(
  container: HTMLElement,
  killers: string[],
  winner: string,
): Promise<void> {
  const index = killers.indexOf(winner);
  expect(index).toBeGreaterThanOrEqual(0);
  const layout = buildReel(killers, index, VIEWPORT);

  await waitFor(() => {
    expect(offsetX(container)).toBe(layout.targetOffset);
  });
  await waitFor(() => {
    const cards = container.querySelectorAll('.killer-card');
    expect(cards.length).toBe(layout.cards.length);
    const highlighted = container.querySelectorAll('.killer-card.highlight');
    expect(highlighted.length).toBe(1);
    expect(highlighted[0]).toBe(cards[layout.targetSlot]);
    expect(cards[layout.targetSlot].querySelector('.killer-card-name')?.textContent).toBe(
      winner,
    );
  });
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
  document.documentElement.classList.remove('overlay');
  document.body.classList.remove('overlay');
});

describe('App + LootReel integración real', () => {
  it('quitar un killer antes del ganador durante el giro centra y revela al ganador correcto', async () => {
    const { flush } = installFakeRaf();
    installFetch(BASE_SNAPSHOT);
    const { container } = render(<App />);

    await screen.findByRole('button', { name: 'Girar' });
    await waitFor(() => {
      expect(container.querySelectorAll('.killer-card').length).toBe(
        buildReel(BASE_SNAPSHOT.killers, 0, VIEWPORT).cards.length,
      );
    });

    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-remove-before',
        winner: 'The Shape',
        winnerIndex: 2,
        durationMs: 4000,
        startedAt: Date.now(),
      } satisfies SpinEvent);
    });

    expect(container.querySelectorAll('.killer-card.highlight').length).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }));
    fireEvent.click(screen.getByRole('button', { name: 'The Trapper: en la ruleta' }));
    await screen.findByRole('button', { name: 'The Trapper: fuera' });
    // La lista del reel se difiere durante el giro.
    expect(container.querySelectorAll('.killer-card').length).toBe(
      buildReel(BASE_SNAPSHOT.killers, 0, VIEWPORT).cards.length,
    );

    act(() => flush(4000, 500));

    await waitFor(() => {
      expect(document.getElementById('result')?.textContent).toContain('The Shape');
    });
    const newKillers = ['The Nurse', 'The Shape'];
    await waitForCenteredWinner(container, newKillers, 'The Shape');

    const revealed = document.querySelector('.winner-reveal img');
    expect(revealed?.getAttribute('alt')).toBe('The Shape');
    expect(revealed?.getAttribute('src')).toBe('/portraits/the-shape.png');
  });

  it('estado y giro expirado reciente por nombre aunque cambie la lista antes del ganador', async () => {
    installFakeRaf();
    installFetch(BASE_SNAPSHOT);
    const { container } = render(<App />);

    await screen.findByRole('button', { name: 'Girar' });
    await waitForCenteredWinner(container, BASE_SNAPSHOT.killers, 'The Trapper');

    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-expired-1',
        winner: 'The Shape',
        winnerIndex: 2,
        durationMs: 4000,
        startedAt: Date.now() - 5000,
      } satisfies SpinEvent);
    });

    await waitFor(() => {
      expect(document.getElementById('result')?.textContent).toContain('The Shape');
    });
    await waitForCenteredWinner(container, BASE_SNAPSHOT.killers, 'The Shape');

    act(() => {
      latestEventSource().emit('state', {
        ...BASE_SNAPSHOT,
        killers: ['The Nurse', 'The Shape'],
      } satisfies AppSnapshot);
    });

    const newKillers = ['The Nurse', 'The Shape'];
    await waitForCenteredWinner(container, newKillers, 'The Shape');

    // winnerIndex obsoleto (2) con lista de 2 elementos: manda el nombre.
    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-expired-2',
        winner: 'The Shape',
        winnerIndex: 2,
        durationMs: 4000,
        startedAt: Date.now() - 5000,
      } satisfies SpinEvent);
    });

    await waitFor(() => {
      expect(document.getElementById('result')?.textContent).toContain('The Shape');
    });
    await waitForCenteredWinner(container, newKillers, 'The Shape');
  });
});
