// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import type { AppSnapshot, SpinEvent } from '../shared/types';

const wheelSpies = vi.hoisted(() => ({
  setRotation: vi.fn(),
  spinTo: vi.fn(),
}));

vi.mock('../src/components/Wheel', async () => {
  const React = await import('react');

  const MockWheel = React.forwardRef<unknown, { killers: string[]; onClick?: () => void }>(
    function MockWheel(props, ref) {
      React.useImperativeHandle(ref, () => ({
        setRotation: (rotation: number) => wheelSpies.setRotation(rotation),
        spinTo: (targetRotation: number, durationMs: number, onDone: () => void) =>
          wheelSpies.spinTo(targetRotation, durationMs, onDone),
      }));
      return React.createElement(
        'div',
        { 'data-testid': 'wheel' },
        props.killers.join('|'),
        props.onClick
          ? React.createElement(
              'button',
              { 'data-testid': 'wheel-click', onClick: props.onClick },
              'click rueda',
            )
          : null,
      );
    },
  );

  return { Wheel: MockWheel };
});

const BASE_SNAPSHOT: AppSnapshot = {
  killers: ['The Trapper', 'The Nurse', 'The Shape'],
  source: 'seed',
  savedAt: null,
  lastSpin: null,
};

const DEFAULT_SPIN: SpinEvent = {
  spinId: 's-default',
  winner: 'The Nurse',
  winnerIndex: 1,
  rotation: 10,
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
  spinResponse?: SpinEvent;
  spinError?: { status: number; body: { error: string } };
  postSnapshot?: AppSnapshot;
  postError?: { status: number; body: { error: string } };
}

function mockFetch(options: MockFetchOptions = {}) {
  const snapshot = options.snapshot ?? BASE_SNAPSHOT;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';
    if (url === '/api/state') return jsonResponse(snapshot);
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
  });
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
  wheelSpies.setRotation.mockClear();
  wheelSpies.spinTo.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
  document.documentElement.classList.remove('overlay');
  document.body.classList.remove('overlay');
});

describe('App', () => {
  it('carga inicial: muestra rueda, contador, botón y resultado vacío', async () => {
    const fetchMock = mockFetch();
    render(<App />);

    const button = await screen.findByRole('button', { name: 'GIRAR' });
    expect(button).toBeTruthy();
    expect(screen.getByText('3 killers')).toBeTruthy();
    expect(screen.getByTestId('wheel').textContent).toBe('The Trapper|The Nurse|The Shape');
    expect(document.getElementById('result')?.textContent).toBe('');
    await waitFor(() => expect(wheelSpies.setRotation).toHaveBeenCalledWith(0));
    expect(latestEventSource().url).toBe('/api/events');
    expect(fetchMock).toHaveBeenCalledWith('/api/state', expect.anything());
  });

  it('giro completo por botón: POST /api/spin, animación SSE y resultado', async () => {
    const fetchMock = mockFetch();
    render(<App />);
    const button = (await screen.findByRole('button', { name: 'GIRAR' })) as HTMLButtonElement;

    fireEvent.click(button);
    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));

    const spin: SpinEvent = {
      spinId: 's1',
      winner: 'The Nurse',
      winnerIndex: 1,
      rotation: 10,
      durationMs: 4000,
      startedAt: Date.now(),
    };
    act(() => {
      latestEventSource().emit('spin', spin);
    });

    expect(button.disabled).toBe(true);
    expect(wheelSpies.spinTo).toHaveBeenCalledTimes(1);
    const [target, duration, onDone] = wheelSpies.spinTo.mock.calls[0] as [
      number,
      number,
      () => void,
    ];
    expect(target).toBe(10);
    expect(duration).toBeGreaterThan(0);
    expect(duration).toBeLessThanOrEqual(4000);

    act(() => {
      onDone();
    });

    expect(document.getElementById('result')?.textContent).toBe('The Nurse');
    expect(button.disabled).toBe(false);
  });

  it('giro con barra espaciadora y sin disparar desde input', async () => {
    const fetchMock = mockFetch();
    render(
      <>
        <App />
        <input data-testid="texto" />
      </>,
    );
    await screen.findByRole('button', { name: 'GIRAR' });

    fireEvent.keyDown(window, { code: 'Space' });
    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));

    const input = screen.getByTestId('texto') as HTMLInputElement;
    input.focus();
    fireEvent.keyDown(input, { code: 'Space' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(spinCalls(fetchMock)).toHaveLength(1);
  });

  it('no gira con la barra espaciadora cuando el foco está en un botón del panel', async () => {
    const fetchMock = mockFetch();
    render(<App />);
    await screen.findByRole('button', { name: 'GIRAR' });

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

  it('con 0 killers la barra espaciadora no llama a POST /api/spin', async () => {
    const fetchMock = mockFetch({
      snapshot: { ...BASE_SNAPSHOT, killers: [] },
    });
    render(<App />);
    await screen.findByText('Agrega al menos 2 killers');

    fireEvent.keyDown(window, { code: 'Space' });
    await act(async () => {
      await Promise.resolve();
    });

    expect(spinCalls(fetchMock)).toHaveLength(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('doble clic y espacio rápido no duplican POST /api/spin antes del evento spin', async () => {
    const fetchMock = mockFetch();
    render(<App />);
    const button = await screen.findByRole('button', { name: 'GIRAR' });

    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.keyDown(window, { code: 'Space' });

    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(spinCalls(fetchMock)).toHaveLength(1);
  });

  it('con 0 killers deshabilita el botón y muestra mensaje; con 1 killer lo habilita', async () => {
    mockFetch({
      snapshot: { ...BASE_SNAPSHOT, killers: [] },
    });
    const first = render(<App />);
    await screen.findByText('Agrega al menos 2 killers');
    const zeroButton = screen.getByRole('button', { name: 'GIRAR' }) as HTMLButtonElement;
    expect(zeroButton.disabled).toBe(true);
    first.unmount();

    wheelSpies.setRotation.mockClear();
    mockFetch({
      snapshot: { ...BASE_SNAPSHOT, killers: ['The Trapper'] },
    });
    render(<App />);
    await screen.findByText('1 killers');
    const oneButton = screen.getByRole('button', { name: 'GIRAR' }) as HTMLButtonElement;
    expect(oneButton.disabled).toBe(false);
    expect(screen.queryByText('Agrega al menos 2 killers')).toBeNull();
  });

  it('overlay en carga inicial: no muestra Cargando… y aplica la clase overlay', async () => {
    window.history.replaceState({}, '', '/?overlay=1');
    let resolveSnapshot!: (response: Response) => void;
    const pendingState = new Promise<Response>((resolve) => {
      resolveSnapshot = resolve;
    });
    const fetchMock = vi.fn((input: RequestInfo | URL): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === '/api/state') return pendingState;
      return Promise.resolve(jsonResponse({ error: 'No encontrado' }, 404));
    });
    vi.stubGlobal('fetch', fetchMock);

    const view = render(<App />);

    expect(screen.queryByText('Cargando…')).toBeNull();
    expect(view.container.textContent).toBe('');
    expect(document.documentElement.classList.contains('overlay')).toBe(true);
    expect(document.body.classList.contains('overlay')).toBe(true);

    resolveSnapshot(jsonResponse(BASE_SNAPSHOT));
    await screen.findByTestId('wheel');
    view.unmount();
    expect(document.documentElement.classList.contains('overlay')).toBe(false);
    expect(document.body.classList.contains('overlay')).toBe(false);
  });

  it('overlay abierto tarde muestra lastSpin sin animar y en overlay oculta controles', async () => {
    const lastSpin: SpinEvent = {
      spinId: 'old',
      winner: 'The Shape',
      winnerIndex: 2,
      rotation: 7,
      durationMs: 4000,
      startedAt: Date.now() - 10_000,
    };
    mockFetch({ snapshot: { ...BASE_SNAPSHOT, lastSpin } });
    const first = render(<App />);
    await screen.findByRole('button', { name: 'GIRAR' });

    expect(document.getElementById('result')?.textContent).toBe('The Shape');
    await waitFor(() => expect(wheelSpies.setRotation).toHaveBeenCalledWith(7));
    expect(wheelSpies.spinTo).not.toHaveBeenCalled();
    first.unmount();
    cleanup();

    wheelSpies.setRotation.mockClear();
    wheelSpies.spinTo.mockClear();
    window.history.replaceState({}, '', '/?overlay=1');
    const fetchMock = mockFetch();
    const overlayView = render(<App />);
    await screen.findByTestId('wheel');

    expect(screen.queryByRole('button', { name: 'GIRAR' })).toBeNull();
    expect(document.getElementById('pool-count')).toBeNull();
    expect(document.getElementById('panel')).toBeNull();
    expect(document.getElementById('result')).toBeTruthy();
    expect(screen.getByTestId('wheel')).toBeTruthy();
    expect(document.documentElement.classList.contains('overlay')).toBe(true);
    expect(document.body.classList.contains('overlay')).toBe(true);

    fireEvent.click(screen.getByTestId('wheel-click'));
    await waitFor(() => expect(spinCalls(fetchMock)).toHaveLength(1));

    overlayView.unmount();
    expect(document.documentElement.classList.contains('overlay')).toBe(false);
    expect(document.body.classList.contains('overlay')).toBe(false);
  });

  it('overlay a mitad de giro: spin expirado aplica rotación y ganador directo', async () => {
    mockFetch();
    render(<App />);
    await screen.findByRole('button', { name: 'GIRAR' });
    wheelSpies.setRotation.mockClear();
    wheelSpies.spinTo.mockClear();

    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-expired',
        winner: 'The Shape',
        winnerIndex: 2,
        rotation: 12.5,
        durationMs: 4000,
        startedAt: Date.now() - 5000,
      } satisfies SpinEvent);
    });

    expect(wheelSpies.setRotation).toHaveBeenCalledWith(12.5);
    expect(wheelSpies.spinTo).not.toHaveBeenCalled();
    expect(document.getElementById('result')?.textContent).toBe('The Shape');
    const button = screen.getByRole('button', { name: 'GIRAR' }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it('overlay a mitad de giro: anima solo el tiempo restante', async () => {
    mockFetch();
    render(<App />);
    await screen.findByRole('button', { name: 'GIRAR' });
    wheelSpies.spinTo.mockClear();

    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-mid',
        winner: 'The Nurse',
        winnerIndex: 1,
        rotation: 15,
        durationMs: 4000,
        startedAt: Date.now() - 1000,
      } satisfies SpinEvent);
    });

    expect(wheelSpies.spinTo).toHaveBeenCalledTimes(1);
    const [target, duration] = wheelSpies.spinTo.mock.calls[0] as [number, number, () => void];
    expect(target).toBe(15);
    expect(duration).toBeGreaterThan(0);
    expect(duration).toBeLessThanOrEqual(3000);
  });

  it('actualiza la lista pendiente al terminar un giro en curso', async () => {
    mockFetch();
    render(<App />);
    await screen.findByRole('button', { name: 'GIRAR' });

    act(() => {
      latestEventSource().emit('spin', {
        spinId: 's-pending',
        winner: 'The Nurse',
        winnerIndex: 1,
        rotation: 10,
        durationMs: 4000,
        startedAt: Date.now(),
      } satisfies SpinEvent);
    });
    expect(wheelSpies.spinTo).toHaveBeenCalledTimes(1);
    const onDone = wheelSpies.spinTo.mock.calls[0][2] as () => void;
    expect(screen.getByTestId('wheel').textContent).toBe('The Trapper|The Nurse|The Shape');

    act(() => {
      latestEventSource().emit('state', {
        ...BASE_SNAPSHOT,
        killers: ['A', 'B'],
      } satisfies AppSnapshot);
    });

    expect(screen.getByTestId('wheel').textContent).toBe('The Trapper|The Nurse|The Shape');

    act(() => {
      onDone();
    });

    expect(screen.getByTestId('wheel').textContent).toBe('A|B');
    expect(document.getElementById('result')?.textContent).toBe('The Nurse');
  });

  it('muestra error de giro en role="alert"', async () => {
    mockFetch({ spinError: { status: 409, body: { error: 'No hay killers en la ruleta' } } });
    render(<App />);
    const button = await screen.findByRole('button', { name: 'GIRAR' });

    fireEvent.click(button);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('No hay killers en la ruleta');
  });

  it('agrega un killer desde el panel y actualiza rueda y panel', async () => {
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
      expect(screen.getByTestId('wheel').textContent).toBe(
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

  it('muestra el error de un POST en #panel-error', async () => {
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

  it('en overlay muestra el error como alert sin panel', async () => {
    window.history.replaceState({}, '', '/?overlay=1');
    mockFetch({ spinError: { status: 409, body: { error: 'No hay killers en la ruleta' } } });
    render(<App />);
    await screen.findByTestId('wheel');

    fireEvent.click(screen.getByTestId('wheel-click'));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('No hay killers en la ruleta');
    expect(document.getElementById('panel')).toBeNull();
  });
});
