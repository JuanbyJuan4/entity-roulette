// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LootReel, type LootReelHandle } from '../src/components/LootReel';
import { buildReel, offsetForSlot } from '../src/reel';

const KILLERS = ['The Trapper', 'The Nurse', 'The Shape'];
const PORTRAITS: Record<string, string> = {
  'the trapper': '/portraits/the-trapper.png',
  'the nurse': '/portraits/the-nurse.png',
  'the shape': '/portraits/the-shape.png',
};
const VIEWPORT = 720;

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
    let t = 0;
    let guard = 0;
    while (queue.size > 0 && guard < 1000) {
      guard += 1;
      const entries = [...queue.entries()];
      queue.clear();
      t = Math.min(totalMs, t + stepMs);
      now = t;
      for (const [, cb] of entries) cb(t);
    }
  };

  return { raf, caf, flush };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('LootReel', () => {
  it('renderiza tarjetas con retrato y nombre dentro del viewport', () => {
    const { container } = render(<LootReel killers={KILLERS} portraits={PORTRAITS} />);

    expect(screen.getByRole('img', { name: 'Ruleta de killers' })).toBeTruthy();
    expect(container.querySelector('.reel-marker')).toBeTruthy();
    expect(container.querySelectorAll('.killer-card').length).toBeGreaterThanOrEqual(48);
    expect(screen.getAllByAltText('The Trapper').length).toBeGreaterThan(0);
    expect(screen.getAllByAltText('The Nurse').length).toBeGreaterThan(0);
    expect(screen.getAllByText('The Shape').length).toBeGreaterThan(0);
  });

  it('sin retrato muestra placeholder de iniciales', () => {
    const { container } = render(
      <LootReel killers={['Custom Killer']} portraits={{}} />,
    );
    expect(container.querySelector('.killer-card-placeholder')?.textContent).toBe('CK');
  });

  it('sin killers renderiza viewport vacío sin romper', () => {
    const { container } = render(<LootReel killers={[]} portraits={{}} />);
    expect(container.querySelectorAll('.killer-card').length).toBe(0);
    expect(offsetX(container)).toBe(0);
  });

  it('llama onClick al hacer clic en el viewport', () => {
    const onClick = vi.fn();
    render(<LootReel killers={KILLERS} portraits={PORTRAITS} onClick={onClick} />);

    fireEvent.click(screen.getByRole('img', { name: 'Ruleta de killers' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('centerOn centra la tarjeta indicada con el offset esperado', () => {
    const ref = createRef<LootReelHandle>();
    const { container } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.centerOn(1));

    expect(offsetX(container)).toBe(offsetForSlot(1, VIEWPORT));
  });

  it('spinTo con duración 0 centra al ganador y llama onDone una vez', () => {
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { container } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo(2, 0, onDone));

    expect(offsetX(container)).toBe(buildReel(KILLERS, 2, VIEWPORT).targetOffset);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('spinTo anima con rAF hasta targetOffset y llama onDone', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { container } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo(1, 4000, onDone));
    act(() => flush(4000));

    expect(offsetX(container)).toBe(buildReel(KILLERS, 1, VIEWPORT).targetOffset);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('un segundo spinTo cancela el anterior sin llamar su onDone', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const firstDone = vi.fn();
    const secondDone = vi.fn();
    const { container } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo(0, 4000, firstDone));
    act(() => ref.current?.spinTo(2, 4000, secondDone));
    act(() => flush(4000));

    expect(firstDone).not.toHaveBeenCalled();
    expect(secondDone).toHaveBeenCalledTimes(1);
    expect(offsetX(container)).toBe(buildReel(KILLERS, 2, VIEWPORT).targetOffset);
  });

  it('al desmontar cancela la animación sin llamar onDone', () => {
    const { caf } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { unmount } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo(1, 4000, onDone));
    unmount();

    expect(caf).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });
});
