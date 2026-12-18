// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SlotMachineStage } from '../src/components/SlotMachineStage';
import { buildSlotReels } from '../src/slots';
import type { SpinStageHandle } from '../src/stage';

const KILLERS = ['The Trapper', 'The Nurse', 'The Shape'];
const PORTRAITS: Record<string, string> = {
  'the trapper': '/portraits/the-trapper.png',
  'the nurse': '/portraits/the-nurse.png',
  'the shape': '/portraits/the-shape.png',
};
const VIEWPORT_HEIGHT = 180;

function installFakeRaf() {
  let now = 0;
  let nextId = 1;
  const queue = new Map<number, FrameRequestCallback>();

  const raf = vi.fn((cb: FrameRequestCallback) => {
    const id = nextId;
    nextId += 1;
    queue.set(id, cb);
    return id;
  });
  const caf = vi.fn((id: number) => {
    queue.delete(id);
  });

  vi.stubGlobal('requestAnimationFrame', raf);
  vi.stubGlobal('cancelAnimationFrame', caf);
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

  return { raf, caf, flush };
}

function centralCells(container: HTMLElement, winnerIndex: number): HTMLElement[] {
  const layout = buildSlotReels(KILLERS, winnerIndex, VIEWPORT_HEIGHT);
  const reels = container.querySelectorAll<HTMLElement>('.slot-reel');
  return [...reels].map((reel) => {
    const cells = reel.querySelectorAll<HTMLElement>('.slot-cell');
    return cells[layout.restSlot];
  });
}

function expectWinnerShown(container: HTMLElement, winnerIndex: number, name: string): void {
  for (const cell of centralCells(container, winnerIndex)) {
    expect(cell.querySelector('img')?.getAttribute('alt')).toBe(name);
    expect(cell.textContent).toContain(name);
  }
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SlotMachineStage', () => {
  it('en reposo con centerOn alinea los 3 carriles en el ganador y enciende la escena', () => {
    const ref = createRef<SpinStageHandle>();
    const { container } = render(
      <SlotMachineStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.centerOn('The Nurse'));

    expect(container.querySelectorAll('.slot-reel').length).toBe(3);
    expect(container.querySelectorAll('.slot-payline').length).toBe(1);
    const stage = container.querySelector<HTMLElement>('.slot-stage');
    expect(stage?.classList.contains('is-winner')).toBe(true);
    expect(container.querySelector('.slot-payline')?.classList.contains('is-winner')).toBe(true);
    expectWinnerShown(container, 1, 'The Nurse');
    expect(centralCells(container, 1)[0].querySelector('img')?.getAttribute('src')).toBe(
      '/portraits/the-nurse.png',
    );
  });

  it('ya en reposo inicial alinea los 3 carriles en el primero', () => {
    const { container } = render(
      <SlotMachineStage killers={KILLERS} portraits={PORTRAITS} />,
    );

    const stage = container.querySelector<HTMLElement>('.slot-stage');
    expect(stage?.classList.contains('is-winner')).toBe(true);
    expectWinnerShown(container, 0, 'The Trapper');
  });

  it('spinTo con duración 0 salta al ganador y llama done una sola vez', () => {
    const ref = createRef<SpinStageHandle>();
    const done = vi.fn();
    const { container } = render(
      <SlotMachineStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Shape', 0, done));

    expect(done).toHaveBeenCalledTimes(1);
    const stage = container.querySelector<HTMLElement>('.slot-stage');
    expect(stage?.classList.contains('is-winner')).toBe(true);
    expectWinnerShown(container, 2, 'The Shape');
  });

  it('spinTo con duración anima sin resaltar, informa velocidad decreciente y termina en el ganador', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<SpinStageHandle>();
    const done = vi.fn();
    const onSpeed = vi.fn();
    const { container } = render(
      <SlotMachineStage
        ref={ref}
        killers={KILLERS}
        portraits={PORTRAITS}
        onSpeed={onSpeed}
      />,
    );

    act(() => ref.current?.spinTo('The Shape', 4000, done));
    expect(container.querySelectorAll('.is-winner').length).toBe(0);

    act(() => flush(1000, 500));
    expect(container.querySelectorAll('.is-winner').length).toBe(0);
    expect(done).not.toHaveBeenCalled();

    act(() => flush(3000, 500));

    expect(done).toHaveBeenCalledTimes(1);
    const stage = container.querySelector<HTMLElement>('.slot-stage');
    expect(stage?.classList.contains('is-winner')).toBe(true);
    expect(container.querySelectorAll('.slot-reel.is-winner').length).toBe(3);
    expect(container.querySelector('.slot-payline')?.classList.contains('is-winner')).toBe(true);
    expectWinnerShown(container, 2, 'The Shape');

    const speeds = onSpeed.mock.calls.map(([value]) => value as number);
    expect(speeds.length).toBeGreaterThan(1);
    expect(speeds[0]).toBeGreaterThan(0);
    for (let index = 1; index < speeds.length; index += 1) {
      expect(speeds[index]).toBeLessThanOrEqual(speeds[index - 1]);
    }
    expect(speeds.at(-1)).toBe(0);
  });

  it('centerOn a mitad de giro cancela la animación sin llamar done', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<SpinStageHandle>();
    const done = vi.fn();
    const { container } = render(
      <SlotMachineStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Shape', 4000, done));
    act(() => flush(1000, 500));
    expect(container.querySelectorAll('.is-winner').length).toBe(0);

    act(() => ref.current?.centerOn('The Trapper'));
    act(() => flush(4000));

    expect(done).not.toHaveBeenCalled();
    const stage = container.querySelector<HTMLElement>('.slot-stage');
    expect(stage?.classList.contains('is-winner')).toBe(true);
    expectWinnerShown(container, 0, 'The Trapper');
  });

  it('un segundo spinTo cancela el anterior sin llamar su onDone', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<SpinStageHandle>();
    const firstDone = vi.fn();
    const secondDone = vi.fn();
    const { container } = render(
      <SlotMachineStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Trapper', 4000, firstDone));
    act(() => ref.current?.spinTo('The Shape', 4000, secondDone));
    act(() => flush(4000));

    expect(firstDone).not.toHaveBeenCalled();
    expect(secondDone).toHaveBeenCalledTimes(1);
    const stage = container.querySelector<HTMLElement>('.slot-stage');
    expect(stage?.classList.contains('is-winner')).toBe(true);
    expectWinnerShown(container, 2, 'The Shape');
  });

  it('al desmontar cancela la animación sin llamar onDone', () => {
    const { caf } = installFakeRaf();
    const ref = createRef<SpinStageHandle>();
    const done = vi.fn();
    const { unmount } = render(
      <SlotMachineStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Nurse', 4000, done));
    unmount();

    expect(caf).toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
  });

  it('llama onClick al hacer clic en la raíz', () => {
    const onClick = vi.fn();
    render(
      <SlotMachineStage
        killers={KILLERS}
        portraits={PORTRAITS}
        onClick={onClick}
      />,
    );

    fireEvent.click(screen.getByRole('img', { name: 'Ruleta de killers' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('sin killers no muestra celdas ni resaltado y spinTo llama done una vez', () => {
    const ref = createRef<SpinStageHandle>();
    const done = vi.fn();
    const { container } = render(
      <SlotMachineStage ref={ref} killers={[]} portraits={{}} />,
    );

    expect(container.querySelectorAll('.slot-cell').length).toBe(0);
    expect(container.querySelectorAll('.is-winner').length).toBe(0);
    const stage = container.querySelector<HTMLElement>('.slot-stage');
    expect(stage?.classList.contains('is-winner')).toBe(false);

    act(() => ref.current?.spinTo('The Shape', 4000, done));

    expect(done).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('.is-winner').length).toBe(0);
  });

  it('sin retrato muestra el placeholder de iniciales en la celda central', () => {
    const ref = createRef<SpinStageHandle>();
    const { container } = render(
      <SlotMachineStage ref={ref} killers={['Custom Killer']} portraits={{}} />,
    );

    act(() => ref.current?.centerOn('Custom Killer'));

    const layout = buildSlotReels(['Custom Killer'], 0, VIEWPORT_HEIGHT);
    const reels = container.querySelectorAll<HTMLElement>('.slot-reel');
    for (const reel of reels) {
      const cell = reel.querySelectorAll<HTMLElement>('.slot-cell')[layout.restSlot];
      expect(cell.querySelector('.killer-card-placeholder')?.textContent).toBe('CK');
      expect(cell.querySelector('img')).toBeNull();
    }
  });
});
