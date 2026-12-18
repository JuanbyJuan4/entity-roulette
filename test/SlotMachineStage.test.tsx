// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SlotMachineStage } from '../src/components/SlotMachineStage';
import { portraitFor } from '../src/reel';
import {
  buildSlotReels,
  SLOT_CELL_GAP,
  SLOT_CELL_HEIGHT,
  slotOffsetForCell,
  slotReelProgress,
  slotSpinTarget,
} from '../src/slots';
import type { SpinStageHandle } from '../src/stage';

const KILLERS = ['The Trapper', 'The Nurse', 'The Shape'];
const PORTRAITS: Record<string, string> = {
  'the trapper': '/portraits/the-trapper.png',
  'the nurse': '/portraits/the-nurse.png',
  'the shape': '/portraits/the-shape.png',
};
const VIEWPORT_HEIGHT = 180;

vi.mock('../src/reel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/reel')>();
  return { ...actual, portraitFor: vi.fn(actual.portraitFor) };
});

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

function stripOffsets(container: HTMLElement): number[] {
  return [...container.querySelectorAll<HTMLElement>('.slot-strip')].map((strip) => {
    const match = strip.style.transform.match(/translateY\((-?[\d.]+)px\)/);
    return match ? Number(match[1]) : Number.NaN;
  });
}

function expectAllStripsOffset(container: HTMLElement, offset: number): void {
  const offsets = stripOffsets(container);
  expect(offsets.length).toBe(3);
  for (const value of offsets) expect(value).toBe(offset);
}

function centralCells(
  container: HTMLElement,
  winnerIndex: number,
  killers: string[] = KILLERS,
): HTMLElement[] {
  const layout = buildSlotReels(killers, winnerIndex, VIEWPORT_HEIGHT);
  const reels = container.querySelectorAll<HTMLElement>('.slot-reel');
  return [...reels].map((reel) => {
    const cells = reel.querySelectorAll<HTMLElement>('.slot-cell');
    return cells[layout.restSlot];
  });
}

function expectWinnerShown(
  container: HTMLElement,
  winnerIndex: number,
  name: string,
  killers: string[] = KILLERS,
): void {
  for (const cell of centralCells(container, winnerIndex, killers)) {
    expect(cell).toBeTruthy();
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
    const layout = buildSlotReels(KILLERS, 1, VIEWPORT_HEIGHT);
    expectAllStripsOffset(container, layout.restOffset);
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
    const layout = buildSlotReels(KILLERS, 0, VIEWPORT_HEIGHT);
    expectAllStripsOffset(container, layout.restOffset);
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
    const layout = buildSlotReels(KILLERS, 2, VIEWPORT_HEIGHT);
    expectAllStripsOffset(container, layout.restOffset);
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
    const initialLayout = buildSlotReels(KILLERS, 0, VIEWPORT_HEIGHT);
    const finalLayout = buildSlotReels(KILLERS, 2, VIEWPORT_HEIGHT);
    const startOffset = initialLayout.restOffset;

    act(() => ref.current?.spinTo('The Shape', 4000, done));
    expect(container.querySelectorAll('.is-winner').length).toBe(0);

    act(() => flush(1000, 500));
    expect(container.querySelectorAll('.is-winner').length).toBe(0);
    expect(done).not.toHaveBeenCalled();

    const stride = SLOT_CELL_HEIGHT + SLOT_CELL_GAP;
    const currentSlot = Math.round(
      (VIEWPORT_HEIGHT / 2 - SLOT_CELL_HEIGHT / 2 - startOffset) / stride,
    );
    const targetSlot = slotSpinTarget(currentSlot, 2, KILLERS.length);
    const targetOffset = slotOffsetForCell(targetSlot, VIEWPORT_HEIGHT);
    const midOffsets = stripOffsets(container);
    expect(midOffsets.length).toBe(3);
    for (let reelIndex = 0; reelIndex < 3; reelIndex += 1) {
      const expected =
        startOffset +
        (targetOffset - startOffset) * slotReelProgress(0.25, reelIndex);
      expect(midOffsets[reelIndex]).toBeCloseTo(expected, 6);
      expect(midOffsets[reelIndex]).not.toBe(finalLayout.restOffset);
      expect(Math.abs(midOffsets[reelIndex] - targetOffset)).toBeLessThan(
        Math.abs(startOffset - targetOffset),
      );
    }

    act(() => flush(3000, 500));

    expect(done).toHaveBeenCalledTimes(1);
    const stage = container.querySelector<HTMLElement>('.slot-stage');
    expect(stage?.classList.contains('is-winner')).toBe(true);
    expect(container.querySelectorAll('.slot-reel.is-winner').length).toBe(3);
    expect(container.querySelector('.slot-payline')?.classList.contains('is-winner')).toBe(true);
    expectAllStripsOffset(container, finalLayout.restOffset);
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
    expectAllStripsOffset(
      container,
      buildSlotReels(KILLERS, 0, VIEWPORT_HEIGHT).restOffset,
    );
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
    expectAllStripsOffset(
      container,
      buildSlotReels(KILLERS, 2, VIEWPORT_HEIGHT).restOffset,
    );
    expectWinnerShown(container, 2, 'The Shape');
  });

  it('un cambio real de lista en reposo recentra en el ganador actual sin dejar celdas desfasadas', () => {
    const ref = createRef<SpinStageHandle>();
    const done = vi.fn();
    const { container, rerender } = render(
      <SlotMachineStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Shape', 0, done));
    expectAllStripsOffset(
      container,
      buildSlotReels(KILLERS, 2, VIEWPORT_HEIGHT).restOffset,
    );

    const nextKillers = ['The Nurse', 'The Shape', 'The Huntress', 'The Blight'];
    rerender(<SlotMachineStage ref={ref} killers={nextKillers} portraits={PORTRAITS} />);

    const layout = buildSlotReels(nextKillers, 1, VIEWPORT_HEIGHT);
    expectAllStripsOffset(container, layout.restOffset);
    expect(container.querySelectorAll('.slot-cell').length).toBe(3 * layout.cells.length);
    expectWinnerShown(container, 1, 'The Shape', nextKillers);
  });

  it('un acortamiento de lista a mitad de giro se difiere y se aplica centrado al terminar', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<SpinStageHandle>();
    const done = vi.fn();
    const longKillers = Array.from({ length: 45 }, (_, index) => `Killer ${index}`);
    const nextKillers = ['Killer 1', 'Killer 2', 'Killer 3'];
    const oldLayout = buildSlotReels(longKillers, 0, VIEWPORT_HEIGHT);
    const { container, rerender } = render(
      <SlotMachineStage ref={ref} killers={longKillers} portraits={{}} />,
    );
    expect(container.querySelectorAll('.slot-cell').length).toBe(
      3 * oldLayout.cells.length,
    );

    act(() => ref.current?.spinTo('Killer 2', 4000, done));
    act(() => flush(1000, 500));
    const midOffsets = stripOffsets(container);
    expect(container.querySelectorAll('.is-winner').length).toBe(0);

    rerender(<SlotMachineStage ref={ref} killers={nextKillers} portraits={{}} />);

    // Durante el giro siguen las celdas y offsets de la lista anterior.
    expect(container.querySelectorAll('.slot-cell').length).toBe(
      3 * oldLayout.cells.length,
    );
    expect(stripOffsets(container)).toEqual(midOffsets);
    expect(container.querySelectorAll('.is-winner').length).toBe(0);

    act(() => flush(3000, 500));

    expect(done).toHaveBeenCalledTimes(1);
    const nextLayout = buildSlotReels(nextKillers, 1, VIEWPORT_HEIGHT);
    expectAllStripsOffset(container, nextLayout.restOffset);
    expect(container.querySelectorAll('.slot-cell').length).toBe(
      3 * nextLayout.cells.length,
    );
    const stage = container.querySelector<HTMLElement>('.slot-stage');
    expect(stage?.classList.contains('is-winner')).toBe(true);
    for (const cell of centralCells(container, 1, nextKillers)) {
      expect(cell).toBeTruthy();
      expect(cell.textContent).toContain('Killer 2');
    }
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

  it('durante el giro no vuelve a renderizar las celdas de los carriles en cada fotograma', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<SpinStageHandle>();
    const longKillers = Array.from({ length: 45 }, (_, index) => `Killer ${index}`);
    const { container } = render(
      <SlotMachineStage ref={ref} killers={longKillers} portraits={{}} />,
    );
    const cellsBefore = [...container.querySelectorAll<HTMLElement>('.slot-cell')];
    expect(cellsBefore.length).toBe(
      3 * buildSlotReels(longKillers, 0, VIEWPORT_HEIGHT).cells.length,
    );
    act(() => ref.current?.spinTo('Killer 2', 4000, () => {}));
    vi.mocked(portraitFor).mockClear();
    act(() => flush(1000, 500));

    expect(vi.mocked(portraitFor)).not.toHaveBeenCalled();
    const cellsAfter = [...container.querySelectorAll<HTMLElement>('.slot-cell')];
    expect(cellsAfter.length).toBe(cellsBefore.length);
    expect(cellsAfter[0]).toBe(cellsBefore[0]);
    expect(cellsAfter.at(-1)).toBe(cellsBefore.at(-1));
    const offsets = stripOffsets(container);
    expect(offsets.length).toBe(3);
    expect(offsets.some((offset) => offset !== offsets[0])).toBe(true);
  });

  it('sin retrato muestra el placeholder de iniciales en la celda central', () => {
    const ref = createRef<SpinStageHandle>();
    const { container } = render(
      <SlotMachineStage ref={ref} killers={['Custom Killer']} portraits={{}} />,
    );

    act(() => ref.current?.centerOn('Custom Killer'));

    const layout = buildSlotReels(['Custom Killer'], 0, VIEWPORT_HEIGHT);
    expectAllStripsOffset(container, layout.restOffset);
    const reels = container.querySelectorAll<HTMLElement>('.slot-reel');
    for (const reel of reels) {
      const cell = reel.querySelectorAll<HTMLElement>('.slot-cell')[layout.restSlot];
      expect(cell.querySelector('.killer-card-placeholder')?.textContent).toBe('CK');
      expect(cell.querySelector('img')).toBeNull();
    }
  });
});
