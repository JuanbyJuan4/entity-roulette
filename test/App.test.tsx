// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import type { AppSnapshot, SpinEvent } from '../shared/types';

const reelSpies = vi.hoisted(() => ({
  centerOn: vi.fn(),
  spinTo: vi.fn(),
}));

vi.mock('../src/components/LootReel', async () => {
  const React = await import('react');

  const MockLootReel = React.forwardRef<
    unknown,
    { killers: string[]; portraits: Record<string, string>; onClick?: () => void }
  >(function MockLootReel(props, ref) {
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

const BASE_SNAPSHOT: AppSnapshot = {
  killers: ['The Trapper', 'The Nurse', 'The Shape'],
  source: 'seed',
  savedAt: null,
  lastSpin: null,
};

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
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      if (url === '/api/state') return jsonResponse(snapshot);
      if (url === '/portraits/index.json') {
        if (options.portraits === 'error') {
          return jsonResponse({ error: 'No encontrado' }, 404);
        }
        return jsonResponse(options.portraits ?? DEFAULT_PORTRAITS);
      }
      if (url === '/api/spin' && method === 'POST') {
        if (options.spinError) {
          return jsonResponse(options.spinError.body, options.spinError.status);
        }
        return jsonResponse(options.spinResponse ?? DEFAULT_SPIN);
      }
      if (url.startsWith('/api/killers') && method === 'POST') {
        if (options.postError) {
          return jsonResponse(options.postError.body, options.postError.status);
        }
        return jsonResponse(options.postSnapshot ?? snapshot);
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

    const result = document.getElementById('result');
    expect(result?.textContent).toContain('The Shape');
    expect(result?.textContent).not.toContain('GANADOR');
    const img = result?.querySelector('img');
    expect(img?.getAttribute('alt')).toBe('The Shape');
    expect(img?.getAttribute('src')).toBe('/portraits/the-shape.png');
    expect(screen.getByText('3 killers')).toBeTruthy();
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
      name: 'GIRAR',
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
    await screen.findByRole('button', { name: 'GIRAR' });

    fireEvent.keyDown(window, { code: 'Space' });
    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));
  });

  it('barra espaciadora ignora eventos repetidos (event.repeat)', async () => {
    const fetchMock = mockFetch();
    render(<App />);
    await screen.findByRole('button', { name: 'GIRAR' });

    fireEvent.keyDown(window, { code: 'Space', repeat: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(spinCalls(fetchMock)).toHaveLength(0);

    fireEvent.keyDown(window, { code: 'Space', repeat: false });
    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));
  });

  it('barra espaciadora ignorada en input y botones del panel', async () => {
    const fetchMock = mockFetch();
    render(
      <>
        <App />
        <input data-testid="texto" />
      </>,
    );
    await screen.findByRole('button', { name: 'GIRAR' });

    const input = screen.getByTestId('texto') as HTMLInputElement;
    input.focus();
    fireEvent.keyDown(input, { code: 'Space' });

    const removeButton = screen.getByRole('button', { name: 'Quitar The Shape' });
    removeButton.focus();
    fireEvent.keyDown(removeButton, { code: 'Space' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Restaurar lista' }), {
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
    const button = screen.getByRole('button', { name: 'GIRAR' }) as HTMLButtonElement;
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
      name: 'GIRAR',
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
      name: 'GIRAR',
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
    await screen.findByRole('button', { name: 'GIRAR' });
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
      name: 'GIRAR',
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
    const zeroButton = screen.getByRole('button', { name: 'GIRAR' }) as HTMLButtonElement;
    expect(zeroButton.disabled).toBe(true);
    first.unmount();

    mockFetch({
      snapshot: { ...BASE_SNAPSHOT, killers: ['The Trapper'] },
    });
    render(<App />);
    await screen.findByText('1 killers');
    const oneButton = screen.getByRole('button', { name: 'GIRAR' }) as HTMLButtonElement;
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
    expect(screen.queryByRole('button', { name: 'GIRAR' })).toBeNull();
    expect(document.getElementById('pool-count')).toBeNull();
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

  it('agrega un killer desde el panel y actualiza reel y panel', async () => {
    const updated: AppSnapshot = {
      ...BASE_SNAPSHOT,
      killers: ['The Trapper', 'The Nurse', 'The Shape', 'Nuevo'],
    };
    const fetchMock = mockFetch({ postSnapshot: updated });
    render(<App />);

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
    await screen.findByRole('button', { name: 'GIRAR' });

    fireEvent.click(screen.getByRole('button', { name: 'Quitar The Shape' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => url === '/api/killers/remove');
      expect(call).toBeTruthy();
      expect(call?.[1]).toMatchObject({
        method: 'POST',
        body: JSON.stringify({ name: 'The Shape' }),
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Restaurar lista' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => url === '/api/killers/reset');
      expect(call).toBeTruthy();
      expect(call?.[1]).toMatchObject({ method: 'POST' });
    });
  });

  it('muestra error de POST en #panel-error en modo control', async () => {
    mockFetch({ postError: { status: 500, body: { error: 'Fallo' } } });
    render(<App />);
    await screen.findByRole('button', { name: 'GIRAR' });

    const input = document.getElementById('add-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Nuevo' } });
    fireEvent.submit(document.getElementById('add-form') as HTMLFormElement);

    await waitFor(() => {
      const panelError = document.getElementById('panel-error');
      expect(panelError?.textContent).toBe('Fallo');
    });
    expect(document.getElementById('panel-error')?.getAttribute('role')).toBe('alert');
  });

  it('muestra error de giro en #panel-error en modo control', async () => {
    mockFetch({ spinError: { status: 409, body: { error: 'No hay killers en la ruleta' } } });
    render(<App />);
    const button = await screen.findByRole('button', { name: 'GIRAR' });

    fireEvent.click(button);

    await waitFor(() => {
      const panelError = document.getElementById('panel-error');
      expect(panelError?.textContent).toBe('No hay killers en la ruleta');
    });
    expect(document.getElementById('panel-error')?.getAttribute('role')).toBe('alert');
  });
});
