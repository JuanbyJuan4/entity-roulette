// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import type { AppSnapshot, SpinEvent } from '../shared/types';

const reelSpies = vi.hoisted(() => ({
  centerOn: vi.fn(),
  spinTo: vi.fn(),
  hasOnTick: vi.fn(),
}));

const cardsSpies = vi.hoisted(() => ({
  centerOn: vi.fn(),
  spinTo: vi.fn(),
}));

const slotsSpies = vi.hoisted(() => ({
  centerOn: vi.fn(),
  spinTo: vi.fn(),
}));

const soundSpies = vi.hoisted(() => ({
  setVolume: vi.fn(),
  preload: vi.fn(),
  spinSpeed: vi.fn(),
  reveal: vi.fn(),
  preview: vi.fn(),
  unlock: vi.fn(),
}));

vi.mock('../src/sound', () => ({
  createSoundPlayer: () => soundSpies,
  volumeToGain: (v: number) => (v / 100) ** 2,
}));

vi.mock('../src/components/LootReel', async () => {
  const React = await import('react');

  const MockLootReel = React.forwardRef<
    unknown,
    {
      killers: string[];
      portraits: Record<string, string>;
      onClick?: () => void;
      onTick?: () => void;
    }
  >(function MockLootReel(props, ref) {
    reelSpies.hasOnTick(props.onTick !== undefined);
    React.useImperativeHandle(ref, () => ({
      centerOn: (winner: string | null) => reelSpies.centerOn(winner),
      spinTo: (winner: string, durationMs: number, onDone: () => void) =>
        reelSpies.spinTo(winner, durationMs, onDone),
    }));
    return React.createElement(
      'div',
      { 'data-testid': 'reel' },
      props.killers.join('|'),
      props.onClick
        ? React.createElement(
            'button',
            { 'data-testid': 'reel-click', onClick: props.onClick },
            'click reel',
          )
        : null,
    );
  });

  return { LootReel: MockLootReel };
});

vi.mock('../src/components/CardsStage', async () => {
  const React = await import('react');

  const MockCardsStage = React.forwardRef<
    unknown,
    {
      killers: string[];
      portraits: Record<string, string>;
      onClick?: () => void;
      onSpeed?: (speed: number) => void;
    }
  >(function MockCardsStage(props, ref) {
    React.useImperativeHandle(ref, () => ({
      centerOn: (winner: string | null) => cardsSpies.centerOn(winner),
      spinTo: (winner: string, durationMs: number, onDone: () => void) =>
        cardsSpies.spinTo(winner, durationMs, onDone),
    }));
    return React.createElement(
      'div',
      { 'data-testid': 'cards-stage' },
      props.killers.join('|'),
      props.onClick
        ? React.createElement(
            'button',
            { 'data-testid': 'cards-click', onClick: props.onClick },
            'click cards',
          )
        : null,
      props.onSpeed
        ? React.createElement(
            'button',
            { 'data-testid': 'cards-speed', onClick: () => props.onSpeed?.(0.5) },
            'speed cards',
          )
        : null,
    );
  });

  return { CardsStage: MockCardsStage };
});

vi.mock('../src/components/SlotMachineStage', async () => {
  const React = await import('react');

  const MockSlotMachineStage = React.forwardRef<
    unknown,
    {
      killers: string[];
      portraits: Record<string, string>;
      onClick?: () => void;
      onSpeed?: (speed: number) => void;
    }
  >(function MockSlotMachineStage(props, ref) {
    React.useImperativeHandle(ref, () => ({
      centerOn: (winner: string | null) => slotsSpies.centerOn(winner),
      spinTo: (winner: string, durationMs: number, onDone: () => void) =>
        slotsSpies.spinTo(winner, durationMs, onDone),
    }));
    return React.createElement(
      'div',
      { 'data-testid': 'slot-stage' },
      props.killers.join('|'),
      props.onClick
        ? React.createElement(
            'button',
            { 'data-testid': 'slots-click', onClick: props.onClick },
            'click slots',
          )
        : null,
      props.onSpeed
        ? React.createElement(
            'button',
            { 'data-testid': 'slots-speed', onClick: () => props.onSpeed?.(0.5) },
            'speed slots',
          )
        : null,
    );
  });

  return { SlotMachineStage: MockSlotMachineStage };
});

function rosterOf(killers: string[]): AppSnapshot['roster'] {
  return killers.map((name) => ({ name, active: true, custom: false }));
}

const BASE_SNAPSHOT: AppSnapshot = {
  killers: ['The Trapper', 'The Nurse', 'The Shape'],
  source: 'seed',
  savedAt: null,
  lastSpin: null,
  roster: rosterOf(['The Trapper', 'The Nurse', 'The Shape']),
  settings: { revealSeconds: 10, spinSeconds: 4, volume: 60, design: 'reel' },
};

async function openMenu(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'Ajustes' }));
  await screen.findByRole('dialog', { name: 'Ajustes' });
}

const DEFAULT_PORTRAITS: Record<string, string> = {
  'the trapper': '/portraits/the-trapper.png',
  'the nurse': '/portraits/the-nurse.png',
  'the shape': '/portraits/the-shape.png',
};

const DEFAULT_SPIN: SpinEvent = {
  spinId: 's-default',
  winner: 'The Nurse',
  winnerIndex: 1,
  durationMs: 4000,
  startedAt: 0,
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

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

interface MockFetchOptions {
  snapshot?: AppSnapshot;
  portraits?: Record<string, string> | 'error';
  spinResponse?: SpinEvent;
  spinError?: { status: number; body: { error: string } };
  postSnapshot?: AppSnapshot;
  postError?: { status: number; body: { error: string } };
}

function mockFetch(options: MockFetchOptions = {}) {
  const snapshot = options.snapshot ?? BASE_SNAPSHOT;
  let current = snapshot;
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      if (url === '/api/state') return jsonResponse(current);
      if (url === '/portraits/index.json') {
        if (options.portraits === 'error') {
          return jsonResponse({ error: 'No encontrado' }, 404);
        }
        return jsonResponse(options.portraits ?? DEFAULT_PORTRAITS);
      }
      if (url === '/api/update/install' && method === 'POST') {
        return jsonResponse({ ok: true }, 202);
      }
      if (url === '/api/spin' && method === 'POST') {
        if (options.spinError) {
          return jsonResponse(options.spinError.body, options.spinError.status);
        }
        return jsonResponse(options.spinResponse ?? DEFAULT_SPIN);
      }
      if (url === '/api/settings' && method === 'POST') {
        if (options.postError) {
          return jsonResponse(options.postError.body, options.postError.status);
        }
        if (options.postSnapshot) {
          current = options.postSnapshot;
          return jsonResponse(current);
        }
        const patch = init?.body
          ? (JSON.parse(String(init.body)) as Partial<AppSnapshot['settings']>)
          : {};
        current = { ...current, settings: { ...current.settings, ...patch } };
        return jsonResponse(current);
      }
      if (url.startsWith('/api/killers') && method === 'POST') {
        if (options.postError) {
          return jsonResponse(options.postError.body, options.postError.status);
        }
        return jsonResponse(options.postSnapshot ?? current);
      }
      return jsonResponse({ error: 'No encontrado' }, 404);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function spinCalls(fetchMock: ReturnType<typeof mockFetch>): unknown[][] {
  return fetchMock.mock.calls.filter(
    ([url, init]) =>
      url === '/api/spin' && (init as RequestInit | undefined)?.method === 'POST',
  );
}

function latestEventSource(): FakeEventSource {
  const source = FakeEventSource.instances.at(-1);
  if (!source) throw new Error('No hay EventSource creado');
  return source;
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  reelSpies.centerOn.mockClear();
  reelSpies.spinTo.mockClear();
  reelSpies.hasOnTick.mockClear();
  cardsSpies.centerOn.mockClear();
  cardsSpies.spinTo.mockClear();
  slotsSpies.centerOn.mockClear();
  slotsSpies.spinTo.mockClear();
  for (const spy of Object.values(soundSpies)) spy.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
  document.documentElement.classList.remove('overlay');
  document.body.classList.remove('overlay');
});

describe('App', () => {
  it('carga con último ganador: centerOn por nombre, resultado con foto y sin animar', async () => {
    const lastSpin: SpinEvent = {
      spinId: 'old',
      winner: 'The Shape',
      winnerIndex: 2,
      durationMs: 4000,
      startedAt: Date.now() - 10_000,
    };
    mockFetch({ snapshot: { ...BASE_SNAPSHOT, lastSpin } });
    render(<App />);

    await screen.findByTestId('reel');
    await waitFor(() => expect(reelSpies.centerOn).toHaveBeenCalledWith('The Shape'));
    expect(reelSpies.spinTo).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'Entity Roulette' })).toBeTruthy();
    // Sin versión (app web, no Electron) no se muestra la etiqueta.
    expect(document.querySelector('.app-brand-version')).toBeNull();

    const result = document.getElementById('result');
    expect(result?.textContent).toContain('The Shape');
    expect(result?.textContent).not.toContain('GANADOR');
    const img = result?.querySelector('img');
    expect(img?.getAttribute('alt')).toBe('The Shape');
    expect(img?.getAttribute('src')).toBe('/portraits/the-shape.png');
    expect(screen.getByText('3 killers en la ruleta')).toBeTruthy();
    expect(latestEventSource().url).toBe('/api/events');
  });

  it('carga sin último ganador: resultado vacío y centerOn del primer killer', async () => {
    mockFetch();
    render(<App />);

    await screen.findByTestId('reel');
    await waitFor(() => expect(reelSpies.centerOn).toHaveBeenCalledWith('The Trapper'));
    expect(document.getElementById('result')?.textContent).toBe('');
    expect(reelSpies.spinTo).not.toHaveBeenCalled();
  });

  it('retratos ausentes: índice 404 muestra placeholder de iniciales sin romper', async () => {
    const lastSpin: SpinEvent = {
      spinId: 'old',
      winner: 'The Shape',
      winnerIndex: 2,
      durationMs: 4000,
      startedAt: Date.now() - 10_000,
    };
    mockFetch({ snapshot: { ...BASE_SNAPSHOT, lastSpin }, portraits: 'error' });
    render(<App />);

    await screen.findByTestId('reel');
    const result = await waitFor(() => {
      const node = document.getElementById('result');
      if (!node?.querySelector('.winner-placeholder')) throw new Error('sin placeholder');
      return node;
    });
    expect(result.textContent).toContain('The Shape');
    expect(result.querySelector('.winner-placeholder')?.textContent).toBe('TS');
    expect(result.querySelector('img')).toBeNull();
  });

  it('giro completo por botón: POST /api/spin, SSE spin, spinTo, onDone y resultado', async () => {
    const fetchMock = mockFetch();
    render(<App />);
    const button = (await screen.findByRole('button', {
      name: 'Girar',
    })) as HTMLButtonElement;
    await waitFor(() => expect(reelSpies.centerOn).toHaveBeenCalled());

    fireEvent.click(button);
    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));

    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's1',
        winner: 'The Nurse',
        winnerIndex: 1,
        durationMs: 4000,
        startedAt: Date.now(),
      } satisfies SpinEvent);
    });

    expect(button.disabled).toBe(true);
    expect(reelSpies.spinTo).toHaveBeenCalledTimes(1);
    const [target, duration, onDone] = reelSpies.spinTo.mock.calls[0] as [
      string,
      number,
      () => void,
    ];
    expect(target).toBe('The Nurse');
    expect(duration).toBeGreaterThan(0);
    expect(duration).toBeLessThanOrEqual(4000);

    act(() => {
      onDone();
    });

    const result = document.getElementById('result');
    expect(result?.textContent).toContain('The Nurse');
    const img = result?.querySelector('img');
    expect(img?.getAttribute('alt')).toBe('The Nurse');
    expect(img?.getAttribute('src')).toBe('/portraits/the-nurse.png');
    expect(button.disabled).toBe(false);
    await waitFor(() => expect(reelSpies.centerOn).toHaveBeenCalledWith('The Nurse'));
  });

  it('barra espaciadora: Space en window envía POST /api/spin', async () => {
    const fetchMock = mockFetch();
    render(<App />);
    await screen.findByRole('button', { name: 'Girar' });

    fireEvent.keyDown(window, { code: 'Space' });
    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));
  });

  it('barra espaciadora ignora eventos repetidos (event.repeat)', async () => {
    const fetchMock = mockFetch();
    render(<App />);
    await screen.findByRole('button', { name: 'Girar' });

    fireEvent.keyDown(window, { code: 'Space', repeat: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(spinCalls(fetchMock)).toHaveLength(0);

    fireEvent.keyDown(window, { code: 'Space', repeat: false });
    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));
  });

  it('barra espaciadora ignorada en inputs, botones y con el menú abierto', async () => {
    const fetchMock = mockFetch();
    render(
      <>
        <App />
        <input data-testid="texto" />
      </>,
    );
    await screen.findByRole('button', { name: 'Girar' });

    const input = screen.getByTestId('texto') as HTMLInputElement;
    input.focus();
    fireEvent.keyDown(input, { code: 'Space' });

    await openMenu();
    fireEvent.keyDown(window, { code: 'Space' });
    const toggle = screen.getByRole('button', { name: 'The Shape: en la ruleta' });
    toggle.focus();
    fireEvent.keyDown(toggle, { code: 'Space' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Restaurar lista original' }), {
      code: 'Space',
    });
    fireEvent.keyDown(document.getElementById('copy-overlay-btn') as HTMLButtonElement, {
      code: 'Space',
    });

    await act(async () => {
      await Promise.resolve();
    });
    expect(spinCalls(fetchMock)).toHaveLength(0);
  });

  it('con 0 killers ni clic ni espacio hacen POST /api/spin', async () => {
    const fetchMock = mockFetch({
      snapshot: { ...BASE_SNAPSHOT, killers: [] },
    });
    render(<App />);
    await screen.findByText('Agrega al menos 2 killers');

    fireEvent.keyDown(window, { code: 'Space' });
    const button = screen.getByRole('button', { name: 'Girar' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    await act(async () => {
      await Promise.resolve();
    });

    expect(spinCalls(fetchMock)).toHaveLength(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('doble clic y espacio rápido no duplican POST; se recupera si no llega SSE', async () => {
    let resolveSpin!: (response: Response) => void;
    const pendingSpin = new Promise<Response>((resolve) => {
      resolveSpin = resolve;
    });
    const fetchMock = vi.fn(
      (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const method = init?.method ?? 'GET';
        if (url === '/api/state') return Promise.resolve(jsonResponse(BASE_SNAPSHOT));
        if (url === '/portraits/index.json') {
          return Promise.resolve(jsonResponse(DEFAULT_PORTRAITS));
        }
        if (url === '/api/spin' && method === 'POST') return pendingSpin;
        return Promise.resolve(jsonResponse({ error: 'No encontrado' }, 404));
      },
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    const button = (await screen.findByRole('button', {
      name: 'Girar',
    })) as HTMLButtonElement;

    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.keyDown(window, { code: 'Space' });

    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(spinCalls(fetchMock)).toHaveLength(1);

    await act(async () => {
      resolveSpin(jsonResponse(DEFAULT_SPIN));
      await pendingSpin;
    });

    fireEvent.click(button);
    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(2));
  });

  it('SSE tardío expirado: sin spinTo, centerOn y resultado inmediatos, botón habilitado', async () => {
    mockFetch();
    render(<App />);
    const button = (await screen.findByRole('button', {
      name: 'Girar',
    })) as HTMLButtonElement;
    await waitFor(() => expect(reelSpies.centerOn).toHaveBeenCalled());
    reelSpies.centerOn.mockClear();
    reelSpies.spinTo.mockClear();

    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-expired',
        winner: 'The Shape',
        winnerIndex: 2,
        durationMs: 4000,
        startedAt: Date.now() - 5000,
      } satisfies SpinEvent);
    });

    expect(reelSpies.spinTo).not.toHaveBeenCalled();
    await waitFor(() => expect(reelSpies.centerOn).toHaveBeenCalledWith('The Shape'));
    expect(document.getElementById('result')?.textContent).toContain('The Shape');
    expect(button.disabled).toBe(false);
  });

  it('SSE a mitad de giro: spinTo con duración restante', async () => {
    mockFetch();
    render(<App />);
    await screen.findByRole('button', { name: 'Girar' });
    reelSpies.spinTo.mockClear();

    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-mid',
        winner: 'The Nurse',
        winnerIndex: 1,
        durationMs: 4000,
        startedAt: Date.now() - 1000,
      } satisfies SpinEvent);
    });

    expect(reelSpies.spinTo).toHaveBeenCalledTimes(1);
    const [target, duration] = reelSpies.spinTo.mock.calls[0] as [string, number, () => void];
    expect(target).toBe('The Nurse');
    expect(duration).toBeGreaterThan(0);
    expect(duration).toBeLessThanOrEqual(3000);
  });

  it('cambio de lista durante giro se difiere hasta onDone y luego habilita botón', async () => {
    mockFetch();
    render(<App />);
    const button = (await screen.findByRole('button', {
      name: 'Girar',
    })) as HTMLButtonElement;

    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-pending',
        winner: 'The Nurse',
        winnerIndex: 1,
        durationMs: 4000,
        startedAt: Date.now(),
      } satisfies SpinEvent);
    });
    expect(reelSpies.spinTo).toHaveBeenCalledTimes(1);
    const onDone = reelSpies.spinTo.mock.calls[0][2] as () => void;
    expect(screen.getByTestId('reel').textContent).toBe('The Trapper|The Nurse|The Shape');

    act(() => {
      latestEventSource().emit('state', {
        ...BASE_SNAPSHOT,
        killers: ['A', 'B'],
      } satisfies AppSnapshot);
    });
    expect(screen.getByTestId('reel').textContent).toBe('The Trapper|The Nurse|The Shape');
    expect(button.disabled).toBe(true);

    act(() => {
      onDone();
    });

    expect(screen.getByTestId('reel').textContent).toBe('A|B');
    expect(document.getElementById('result')?.textContent).toContain('The Nurse');
    expect(button.disabled).toBe(false);
    await waitFor(() => expect(reelSpies.centerOn).toHaveBeenCalledWith('A'));
  });

  it('0 killers deshabilita y muestra mensaje; 1 killer habilita sin mensaje', async () => {
    mockFetch({
      snapshot: { ...BASE_SNAPSHOT, killers: [] },
    });
    const first = render(<App />);
    await screen.findByText('Agrega al menos 2 killers');
    const zeroButton = screen.getByRole('button', { name: 'Girar' }) as HTMLButtonElement;
    expect(zeroButton.disabled).toBe(true);
    first.unmount();

    mockFetch({
      snapshot: { ...BASE_SNAPSHOT, killers: ['The Trapper'] },
    });
    render(<App />);
    await screen.findByText('1 killer en la ruleta');
    const oneButton = screen.getByRole('button', { name: 'Girar' }) as HTMLButtonElement;
    expect(oneButton.disabled).toBe(false);
    expect(screen.queryByText('Agrega al menos 2 killers')).toBeNull();
  });

  it('0 killers con lastSpin persistido muestra el mensaje vacío y no el ganador viejo', async () => {
    const lastSpin: SpinEvent = {
      spinId: 'old',
      winner: 'The Shape',
      winnerIndex: 2,
      durationMs: 4000,
      startedAt: Date.now() - 10_000,
    };
    mockFetch({ snapshot: { ...BASE_SNAPSHOT, killers: [], lastSpin } });
    render(<App />);

    await screen.findByText('Agrega al menos 2 killers');
    const result = document.getElementById('result');
    expect(result?.textContent).toBe('Agrega al menos 2 killers');
    expect(result?.textContent).not.toContain('The Shape');
    expect(result?.querySelector('.winner-reveal')).toBeNull();
    await waitFor(() => expect(reelSpies.centerOn).toHaveBeenCalledWith(null));
  });

  it('overlay: clases, sin controles, último ganador visible, clic gira y sin errores visibles', async () => {
    window.history.replaceState({}, '', '/?overlay=1');
    let resolveSnapshot!: (response: Response) => void;
    const pendingState = new Promise<Response>((resolve) => {
      resolveSnapshot = resolve;
    });
    const lastSpin: SpinEvent = {
      spinId: 'old',
      winner: 'The Shape',
      winnerIndex: 2,
      durationMs: 4000,
      startedAt: Date.now() - 10_000,
    };
    let resolveSpin!: (response: Response) => void;
    const pendingSpin = new Promise<Response>((resolve) => {
      resolveSpin = resolve;
    });
    const fetchMock = vi.fn(
      (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const method = init?.method ?? 'GET';
        if (url === '/api/state') return pendingState;
        if (url === '/portraits/index.json') {
          return Promise.resolve(jsonResponse(DEFAULT_PORTRAITS));
        }
        if (url === '/api/spin' && method === 'POST') return pendingSpin;
        return Promise.resolve(jsonResponse({ error: 'No encontrado' }, 404));
      },
    );
    vi.stubGlobal('fetch', fetchMock);

    const view = render(<App />);

    expect(screen.queryByText('Cargando…')).toBeNull();
    expect(view.container.textContent).toBe('');
    expect(document.documentElement.classList.contains('overlay')).toBe(true);
    expect(document.body.classList.contains('overlay')).toBe(true);

    resolveSnapshot(jsonResponse({ ...BASE_SNAPSHOT, lastSpin }));
    await screen.findByTestId('reel');
    await waitFor(() => expect(reelSpies.centerOn).toHaveBeenCalledWith('The Shape'));

    expect(document.getElementById('panel')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Girar' })).toBeNull();
    expect(document.getElementById('pool-count')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Entity Roulette' })).toBeNull();
    expect(screen.queryByText('Cargando…')).toBeNull();
    const result = document.getElementById('result');
    expect(result?.textContent).toContain('The Shape');
    expect(result?.querySelector('img')?.getAttribute('src')).toBe('/portraits/the-shape.png');
    expect(reelSpies.spinTo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('reel-click'));
    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));
    await act(async () => {
      resolveSpin(jsonResponse({ error: 'No hay killers en la ruleta' }, 409));
      await pendingSpin;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByRole('alert')).toBeNull();

    view.unmount();
    expect(document.documentElement.classList.contains('overlay')).toBe(false);
    expect(document.body.classList.contains('overlay')).toBe(false);
  });

  it('overlay: oculto en reposo, visible al girar y se oculta tras mostrar el ganador', async () => {
    window.history.replaceState({}, '', '/?overlay=1');
    mockFetch({ snapshot: { ...BASE_SNAPSHOT, settings: { revealSeconds: 0.05, spinSeconds: 4, volume: 60, design: 'reel' } } });
    const view = render(<App />);

    await screen.findByTestId('reel');
    const app = view.container.querySelector('.app') as HTMLElement;
    expect(app.classList.contains('overlay-hidden')).toBe(true);

    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-ov',
        winner: 'The Nurse',
        winnerIndex: 1,
        durationMs: 4000,
        startedAt: Date.now(),
      } satisfies SpinEvent);
    });
    expect(app.classList.contains('overlay-hidden')).toBe(false);

    const [, , onDone] = reelSpies.spinTo.mock.calls[0] as [string, number, () => void];
    act(() => {
      onDone();
    });
    expect(app.classList.contains('overlay-hidden')).toBe(false);
    expect(document.getElementById('result')?.textContent).toContain('The Nurse');

    await waitFor(() => expect(app.classList.contains('overlay-hidden')).toBe(true));
  });

  it('overlay con tiempo visible "siempre" (0): el ganador se queda visible', async () => {
    window.history.replaceState({}, '', '/?overlay=1');
    mockFetch({ snapshot: { ...BASE_SNAPSHOT, settings: { revealSeconds: 0, spinSeconds: 4, volume: 60, design: 'reel' } } });
    const view = render(<App />);

    await screen.findByTestId('reel');
    const app = view.container.querySelector('.app') as HTMLElement;
    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-ov0',
        winner: 'The Nurse',
        winnerIndex: 1,
        durationMs: 4000,
        startedAt: Date.now(),
      } satisfies SpinEvent);
    });
    const [, , onDone] = reelSpies.spinTo.mock.calls[0] as [string, number, () => void];
    act(() => {
      onDone();
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(app.classList.contains('overlay-hidden')).toBe(false);
  });

  it('sonidos: solo el overlay suena al girar y al revelar', async () => {
    window.history.replaceState({}, '', '/?overlay=1');
    mockFetch();
    render(<App />);
    await screen.findByTestId('reel');
    // Sin sonido por tarjeta; los sonidos se descargan al abrir el overlay.
    expect(reelSpies.hasOnTick).toHaveBeenLastCalledWith(false);
    expect(soundSpies.preload).toHaveBeenCalled();

    act(() => {
      latestEventSource().emit('spin', { ...DEFAULT_SPIN, startedAt: Date.now() });
    });
    expect(soundSpies.unlock).toHaveBeenCalled();
    const [, , onDone] = reelSpies.spinTo.mock.calls[0] as [string, number, () => void];
    act(() => onDone());
    expect(soundSpies.reveal).toHaveBeenCalledTimes(1);
  });

  it('sonidos: la app normal no suena al girar', async () => {
    mockFetch();
    render(<App />);
    await screen.findByTestId('reel');
    expect(soundSpies.preload).not.toHaveBeenCalled();

    act(() => {
      latestEventSource().emit('spin', { ...DEFAULT_SPIN, startedAt: Date.now() });
    });
    const [, , onDone] = reelSpies.spinTo.mock.calls[0] as [string, number, () => void];
    act(() => onDone());
    expect(soundSpies.unlock).not.toHaveBeenCalled();
    expect(soundSpies.reveal).not.toHaveBeenCalled();
  });

  it('menú: el volumen se guarda tras soltar el control y Probar suena en la app', async () => {
    const fetchMock = mockFetch();
    render(<App />);
    await openMenu();

    const slider = screen.getByRole('slider', { name: 'Volumen de los sonidos' });
    fireEvent.change(slider, { target: { value: '30' } });
    fireEvent.change(slider, { target: { value: '25' } });
    expect(document.getElementById('volume-value')?.textContent).toBe('25 %');

    await waitFor(() => {
      const bodies = fetchMock.mock.calls
        .filter(([url]) => url === '/api/settings')
        .map(([, init]) => (init as RequestInit).body);
      expect(bodies).toEqual([JSON.stringify({ volume: 25 })]);
    });

    expect(screen.queryByText('Estilo de sonido')).toBeNull();
    expect(screen.queryByText('Sonidos propios')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Probar' }));
    expect(soundSpies.setVolume).toHaveBeenLastCalledWith(25);
    expect(soundSpies.preview).toHaveBeenCalledTimes(1);

    fireEvent.change(slider, { target: { value: '0' } });
    expect(document.getElementById('volume-value')?.textContent).toBe('Silencio');
    expect((screen.getByRole('button', { name: 'Probar' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('actualización lista: aviso con botón que reinicia, solo en la app', async () => {
    const fetchMock = mockFetch({
      snapshot: { ...BASE_SNAPSHOT, appVersion: '1.0.0', updateReady: '1.1.0' },
    });
    render(<App />);
    const button = await screen.findByRole('button', { name: 'Reiniciar y actualizar' });
    expect(document.querySelector('.app-brand-version')?.textContent).toBe('v1.0.0');
    expect(screen.getByRole('status').textContent).toContain('1.1.0');

    fireEvent.click(button);
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) => url === '/api/update/install' && init?.method === 'POST',
        ),
      ).toBe(true);
    });
    expect(screen.getByRole('button', { name: 'Reiniciando…' })).toBeTruthy();

    await openMenu();
    expect(screen.getByText('Versión 1.0.0')).toBeTruthy();
  });

  it('actualización lista: el overlay no muestra el aviso', async () => {
    window.history.replaceState({}, '', '/?overlay=1');
    mockFetch({ snapshot: { ...BASE_SNAPSHOT, updateReady: '1.1.0' } });
    render(<App />);
    await screen.findByTestId('reel');
    expect(screen.queryByText(/está lista/)).toBeNull();
  });

  it('la app normal nunca se oculta', async () => {
    mockFetch();
    const view = render(<App />);
    await screen.findByTestId('reel');
    const app = view.container.querySelector('.app') as HTMLElement;
    expect(app.classList.contains('overlay-hidden')).toBe(false);
  });

  it('agrega un killer desde el panel y actualiza reel y panel', async () => {
    const updated: AppSnapshot = {
      ...BASE_SNAPSHOT,
      killers: ['The Trapper', 'The Nurse', 'The Shape', 'Nuevo'],
      roster: [
        ...BASE_SNAPSHOT.roster,
        { name: 'Nuevo', active: true, custom: true },
      ],
    };
    const fetchMock = mockFetch({ postSnapshot: updated });
    render(<App />);
    await openMenu();

    const input = (await screen.findByPlaceholderText(
      'Nombre del killer',
    )) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Nuevo' } });
    fireEvent.submit(document.getElementById('add-form') as HTMLFormElement);

    await waitFor(() =>
      expect(screen.getByTestId('reel').textContent).toBe(
        'The Trapper|The Nurse|The Shape|Nuevo',
      ),
    );
    expect(document.getElementById('killer-list')?.textContent).toContain('Nuevo');
    const call = fetchMock.mock.calls.find(([url]) => url === '/api/killers/custom');
    expect(call).toBeTruthy();
    expect(call?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ name: 'Nuevo' }),
    });
    expect(input.value).toBe('');
  });

  it('quitar y restaurar llaman a los endpoints correctos', async () => {
    const fetchMock = mockFetch();
    render(<App />);
    await screen.findByRole('button', { name: 'Girar' });
    await openMenu();

    fireEvent.click(screen.getByRole('button', { name: 'The Shape: en la ruleta' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => url === '/api/killers/remove');
      expect(call).toBeTruthy();
      expect(call?.[1]).toMatchObject({
        method: 'POST',
        body: JSON.stringify({ name: 'The Shape' }),
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Restaurar lista original' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => url === '/api/killers/reset');
      expect(call).toBeTruthy();
      expect(call?.[1]).toMatchObject({ method: 'POST' });
    });
  });

  it('muestra error de POST en #panel-error en modo control', async () => {
    mockFetch({ postError: { status: 500, body: { error: 'Fallo' } } });
    render(<App />);
    await screen.findByRole('button', { name: 'Girar' });
    await openMenu();

    const input = document.getElementById('add-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Nuevo' } });
    fireEvent.submit(document.getElementById('add-form') as HTMLFormElement);

    await waitFor(() => {
      const panelError = document.getElementById('panel-error');
      expect(panelError?.textContent).toBe('Fallo');
    });
    expect(document.getElementById('panel-error')?.getAttribute('role')).toBe('alert');
  });

  it('muestra el error de giro en la pantalla principal', async () => {
    mockFetch({ spinError: { status: 409, body: { error: 'No hay killers en la ruleta' } } });
    render(<App />);
    const button = await screen.findByRole('button', { name: 'Girar' });

    fireEvent.click(button);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('No hay killers en la ruleta');
  });

  it('menú: volver a meter un killer quitado y guardar ajustes', async () => {
    const withRemoved: AppSnapshot = {
      ...BASE_SNAPSHOT,
      killers: ['The Trapper', 'The Shape'],
      roster: [
        { name: 'The Trapper', active: true, custom: false },
        { name: 'The Nurse', active: false, custom: false },
        { name: 'The Shape', active: true, custom: false },
      ],
    };
    const fetchMock = mockFetch({ snapshot: withRemoved });
    render(<App />);
    await openMenu();

    expect(document.getElementById('roster-count')?.textContent).toBe('2 de 3 en la ruleta');
    fireEvent.click(screen.getByRole('button', { name: 'The Nurse: fuera' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => url === '/api/killers/restore');
      expect(call?.[1]).toMatchObject({ method: 'POST', body: JSON.stringify({ name: 'The Nurse' }) });
    });

    fireEvent.click(screen.getByRole('radio', { name: 'Siempre' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => url === '/api/settings');
      expect(call?.[1]).toMatchObject({ body: JSON.stringify({ revealSeconds: 0 }) });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Más tiempo' }));
    await waitFor(() => {
      const bodies = fetchMock.mock.calls
        .filter(([url]) => url === '/api/settings')
        .map(([, init]) => (init as RequestInit).body);
      expect(bodies).toContain(JSON.stringify({ spinSeconds: 5 }));
    });
  });

  it('menú: filtra killers y se cierra con Escape devolviendo el foco', async () => {
    mockFetch();
    render(<App />);
    await openMenu();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar killer' }), {
      target: { value: 'nur' },
    });
    expect(document.getElementById('killer-list')?.textContent).toBe('The Nurse');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar killer' }), {
      target: { value: 'zzz' },
    });
    expect(screen.getByText('Ningún killer coincide con «zzz».')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ajustes' }));
  });

  it('diseño por defecto Lootbox: snapshot con design reel monta solo el reel', async () => {
    mockFetch({
      snapshot: { ...BASE_SNAPSHOT, settings: { ...BASE_SNAPSHOT.settings, design: 'reel' } },
    });
    render(<App />);

    await screen.findByTestId('reel');
    expect(screen.queryByTestId('cards-stage')).toBeNull();
    expect(screen.queryByTestId('slot-stage')).toBeNull();
  });

  it('diseño guardado Cartas: monta cards-stage y centra en el ganador actual', async () => {
    const lastSpin: SpinEvent = {
      spinId: 'old',
      winner: 'The Shape',
      winnerIndex: 2,
      durationMs: 4000,
      startedAt: Date.now() - 10_000,
    };
    mockFetch({
      snapshot: {
        ...BASE_SNAPSHOT,
        lastSpin,
        settings: { ...BASE_SNAPSHOT.settings, design: 'cards' },
      },
    });
    render(<App />);

    await screen.findByTestId('cards-stage');
    expect(screen.queryByTestId('reel')).toBeNull();
    expect(screen.queryByTestId('slot-stage')).toBeNull();
    await waitFor(() => expect(cardsSpies.centerOn).toHaveBeenCalledWith('The Shape'));
    expect(reelSpies.centerOn).not.toHaveBeenCalled();
  });

  it('diseño guardado Tragamonedas: monta slot-stage y centra en el ganador actual', async () => {
    const lastSpin: SpinEvent = {
      spinId: 'old',
      winner: 'The Shape',
      winnerIndex: 2,
      durationMs: 4000,
      startedAt: Date.now() - 10_000,
    };
    mockFetch({
      snapshot: {
        ...BASE_SNAPSHOT,
        lastSpin,
        settings: { ...BASE_SNAPSHOT.settings, design: 'slots' },
      },
    });
    render(<App />);

    await screen.findByTestId('slot-stage');
    expect(screen.queryByTestId('reel')).toBeNull();
    expect(screen.queryByTestId('cards-stage')).toBeNull();
    await waitFor(() => expect(slotsSpies.centerOn).toHaveBeenCalledWith('The Shape'));
    expect(reelSpies.centerOn).not.toHaveBeenCalled();
  });

  it('giro en Cartas: SSE spin llama cardsSpies.spinTo, onDone muestra resultado y habilita botón', async () => {
    mockFetch({
      snapshot: { ...BASE_SNAPSHOT, settings: { ...BASE_SNAPSHOT.settings, design: 'cards' } },
    });
    render(<App />);
    const button = (await screen.findByRole('button', {
      name: 'Girar',
    })) as HTMLButtonElement;
    await screen.findByTestId('cards-stage');

    act(() => {
      latestEventSource().emit('spin', { ...DEFAULT_SPIN, startedAt: Date.now() });
    });

    expect(button.disabled).toBe(true);
    expect(cardsSpies.spinTo).toHaveBeenCalledTimes(1);
    const [target, duration, onDone] = cardsSpies.spinTo.mock.calls[0] as [
      string,
      number,
      () => void,
    ];
    expect(target).toBe('The Nurse');
    expect(duration).toBeGreaterThan(0);
    expect(duration).toBeLessThanOrEqual(4000);
    expect(reelSpies.spinTo).not.toHaveBeenCalled();

    act(() => {
      onDone();
    });

    const result = document.getElementById('result');
    expect(result?.textContent).toContain('The Nurse');
    expect(result?.querySelector('img')?.getAttribute('src')).toBe('/portraits/the-nurse.png');
    expect(button.disabled).toBe(false);
  });

  it('giro en Tragamonedas: SSE spin llama slotsSpies.spinTo, onDone muestra resultado y habilita botón', async () => {
    mockFetch({
      snapshot: { ...BASE_SNAPSHOT, settings: { ...BASE_SNAPSHOT.settings, design: 'slots' } },
    });
    render(<App />);
    const button = (await screen.findByRole('button', {
      name: 'Girar',
    })) as HTMLButtonElement;
    await screen.findByTestId('slot-stage');

    act(() => {
      latestEventSource().emit('spin', { ...DEFAULT_SPIN, startedAt: Date.now() });
    });

    expect(button.disabled).toBe(true);
    expect(slotsSpies.spinTo).toHaveBeenCalledTimes(1);
    const [target, duration, onDone] = slotsSpies.spinTo.mock.calls[0] as [
      string,
      number,
      () => void,
    ];
    expect(target).toBe('The Nurse');
    expect(duration).toBeGreaterThan(0);
    expect(duration).toBeLessThanOrEqual(4000);
    expect(reelSpies.spinTo).not.toHaveBeenCalled();

    act(() => {
      onDone();
    });

    const result = document.getElementById('result');
    expect(result?.textContent).toContain('The Nurse');
    expect(result?.querySelector('img')?.getAttribute('src')).toBe('/portraits/the-nurse.png');
    expect(button.disabled).toBe(false);
  });

  it('cambio desde Ajustes: Cartas y Tragamonedas guardan design y cambian la escena', async () => {
    const fetchMock = mockFetch();
    render(<App />);
    await screen.findByTestId('reel');
    await openMenu();

    fireEvent.click(screen.getByRole('radio', { name: 'Cartas' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => url === '/api/settings');
      expect(call?.[1]).toMatchObject({
        method: 'POST',
        body: JSON.stringify({ design: 'cards' }),
      });
    });
    await screen.findByTestId('cards-stage');
    expect(screen.queryByTestId('reel')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: 'Tragamonedas' }));
    await waitFor(() => {
      const bodies = fetchMock.mock.calls
        .filter(([url]) => url === '/api/settings')
        .map(([, init]) => (init as RequestInit).body);
      expect(bodies).toContain(JSON.stringify({ design: 'slots' }));
    });
    await screen.findByTestId('slot-stage');
    expect(screen.queryByTestId('cards-stage')).toBeNull();
  });

  it('cambio por SSE en reposo: design slots desmonta reel, monta slot-stage y centra en el ganador actual', async () => {
    const lastSpin: SpinEvent = {
      spinId: 'old',
      winner: 'The Shape',
      winnerIndex: 2,
      durationMs: 4000,
      startedAt: Date.now() - 10_000,
    };
    mockFetch({ snapshot: { ...BASE_SNAPSHOT, lastSpin } });
    render(<App />);
    await screen.findByTestId('reel');
    await waitFor(() => expect(reelSpies.centerOn).toHaveBeenCalledWith('The Shape'));

    act(() => {
      latestEventSource().emit('state', {
        ...BASE_SNAPSHOT,
        lastSpin,
        settings: { ...BASE_SNAPSHOT.settings, design: 'slots' },
      } satisfies AppSnapshot);
    });

    await screen.findByTestId('slot-stage');
    expect(screen.queryByTestId('reel')).toBeNull();
    await waitFor(() => expect(slotsSpies.centerOn).toHaveBeenCalledWith('The Shape'));
  });

  it('spin SSE antes de que resuelva el snapshot inicial no deja la app atascada ni cambia la escena en giro', async () => {
    let resolveSnapshot!: (response: Response) => void;
    const pendingState = new Promise<Response>((resolve) => {
      resolveSnapshot = resolve;
    });
    const fetchMock = vi.fn(
      (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const method = init?.method ?? 'GET';
        if (url === '/api/state') return pendingState;
        if (url === '/portraits/index.json') {
          return Promise.resolve(jsonResponse(DEFAULT_PORTRAITS));
        }
        if (url === '/api/spin' && method === 'POST') {
          return Promise.resolve(jsonResponse(DEFAULT_SPIN));
        }
        return Promise.resolve(jsonResponse({ error: 'No encontrado' }, 404));
      },
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    const source = latestEventSource();

    // El evento state inicial llega por SSE (diseño reel) y monta la escena;
    // el giro empieza antes de que /api/state resuelva con diseño cards.
    act(() => {
      source.emit('state', BASE_SNAPSHOT);
    });
    await screen.findByTestId('reel');
    act(() => {
      source.emit('spin', { ...DEFAULT_SPIN, startedAt: Date.now() });
    });
    expect(reelSpies.spinTo).toHaveBeenCalledTimes(1);
    const onDone = reelSpies.spinTo.mock.calls[0][2] as () => void;

    await act(async () => {
      resolveSnapshot(
        jsonResponse({
          ...BASE_SNAPSHOT,
          settings: { ...BASE_SNAPSHOT.settings, design: 'cards' },
        }),
      );
      await pendingState;
    });

    // Mientras el giro sigue, la escena reel no se sustituye por cards.
    expect(screen.getByTestId('reel')).toBeTruthy();
    expect(screen.queryByTestId('cards-stage')).toBeNull();
    const button = screen.getByRole('button', { name: 'Girar' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    act(() => {
      onDone();
    });

    await screen.findByTestId('cards-stage');
    expect(screen.queryByTestId('reel')).toBeNull();
    expect(button.disabled).toBe(false);
    expect(reelSpies.spinTo).toHaveBeenCalledTimes(1);
  });

  it('cambio de diseño a mitad de giro se difiere hasta onDone y luego monta la escena nueva centrada', async () => {
    mockFetch();
    render(<App />);
    const button = (await screen.findByRole('button', {
      name: 'Girar',
    })) as HTMLButtonElement;
    await screen.findByTestId('reel');

    act(() => {
      latestEventSource().emit('spin', { ...DEFAULT_SPIN, startedAt: Date.now() });
    });
    expect(reelSpies.spinTo).toHaveBeenCalledTimes(1);
    const onDone = reelSpies.spinTo.mock.calls[0][2] as () => void;

    act(() => {
      latestEventSource().emit('state', {
        ...BASE_SNAPSHOT,
        settings: { ...BASE_SNAPSHOT.settings, design: 'cards' },
      } satisfies AppSnapshot);
    });

    expect(screen.getByTestId('reel')).toBeTruthy();
    expect(screen.queryByTestId('cards-stage')).toBeNull();
    expect(button.disabled).toBe(true);

    act(() => {
      onDone();
    });

    await screen.findByTestId('cards-stage');
    expect(screen.queryByTestId('reel')).toBeNull();
    expect(button.disabled).toBe(false);
    await waitFor(() => expect(cardsSpies.centerOn).toHaveBeenCalledWith('The Nurse'));
  });

  it.each([
    {
      design: 'cards' as const,
      stage: 'cards-stage',
      click: 'cards-click',
      speed: 'cards-speed',
    },
    {
      design: 'slots' as const,
      stage: 'slot-stage',
      click: 'slots-click',
      speed: 'slots-speed',
    },
  ])(
    'overlay con diseño $design: sin controles, oculto en reposo, clic en la escena gira y sin errores visibles',
    async ({ design, stage, click, speed }) => {
      window.history.replaceState({}, '', '/?overlay=1');
      const lastSpin: SpinEvent = {
        spinId: 'old',
        winner: 'The Shape',
        winnerIndex: 2,
        durationMs: 4000,
        startedAt: Date.now() - 10_000,
      };
      const fetchMock = mockFetch({
        snapshot: {
          ...BASE_SNAPSHOT,
          lastSpin,
          settings: { ...BASE_SNAPSHOT.settings, design },
        },
        spinError: { status: 409, body: { error: 'No hay killers en la ruleta' } },
      });
      const view = render(<App />);

      await screen.findByTestId(stage);
      expect(document.documentElement.classList.contains('overlay')).toBe(true);
      expect(document.body.classList.contains('overlay')).toBe(true);
      const app = view.container.querySelector('.app') as HTMLElement;
      expect(app.classList.contains('overlay-hidden')).toBe(true);
      expect(document.getElementById('panel')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Girar' })).toBeNull();
      expect(document.getElementById('pool-count')).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Entity Roulette' })).toBeNull();
      expect(document.getElementById('result')?.textContent).toContain('The Shape');

      // El overlay conecta onSpeed de la escena con el sonido del giro.
      fireEvent.click(screen.getByTestId(speed));
      expect(soundSpies.spinSpeed).toHaveBeenLastCalledWith(0.5);

      fireEvent.click(screen.getByTestId(click));
      await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );
});
