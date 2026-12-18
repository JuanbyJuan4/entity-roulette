// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LootReel, type LootReelHandle } from '../src/components/LootReel';
import { buildReel } from '../src/reel';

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

  it('offset inicial usa el slot objetivo de buildReel (mitad de ciclo) y resalta la centrada', () => {
    const { container } = render(<LootReel killers={KILLERS} portraits={PORTRAITS} />);
    const layout = buildReel(KILLERS, 0, VIEWPORT);

    expect(layout.targetSlot).toBeGreaterThan(KILLERS.length);
    expect(offsetX(container)).toBe(layout.targetOffset);
    expect(container.querySelectorAll('.killer-card').length).toBe(layout.cards.length);

    const cards = container.querySelectorAll('.killer-card');
    expect(cards[layout.targetSlot].querySelector('.killer-card-name')?.textContent).toBe(
      'The Trapper',
    );
    const highlighted = container.querySelectorAll('.killer-card.highlight');
    expect(highlighted.length).toBe(1);
    expect(highlighted[0]).toBe(cards[layout.targetSlot]);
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
    expect(container.querySelectorAll('.killer-card.highlight').length).toBe(0);
    expect(offsetX(container)).toBe(0);
  });

  it('llama onClick al hacer clic en el viewport', () => {
    const onClick = vi.fn();
    render(<LootReel killers={KILLERS} portraits={PORTRAITS} onClick={onClick} />);

    fireEvent.click(screen.getByRole('img', { name: 'Ruleta de killers' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('centerOn centra por nombre en el targetSlot/targetOffset de mitad de ciclo y resalta', () => {
    const ref = createRef<LootReelHandle>();
    const { container } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.centerOn('The Nurse'));

    const layout = buildReel(KILLERS, 1, VIEWPORT);
    expect(offsetX(container)).toBe(layout.targetOffset);
    expect(offsetX(container)).not.toBe(
      VIEWPORT / 2 - (1 * (112 + 14) + 112 / 2),
    );

    const cards = container.querySelectorAll('.killer-card');
    expect(cards[layout.targetSlot].querySelector('.killer-card-name')?.textContent).toBe(
      'The Nurse',
    );
    const highlighted = container.querySelectorAll('.killer-card.highlight');
    expect(highlighted.length).toBe(1);
    expect(highlighted[0]).toBe(cards[layout.targetSlot]);
  });

  it('centerOn(null) centra en el primer killer', () => {
    const ref = createRef<LootReelHandle>();
    const { container } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.centerOn('The Shape'));
    act(() => ref.current?.centerOn(null));

    const layout = buildReel(KILLERS, 0, VIEWPORT);
    expect(offsetX(container)).toBe(layout.targetOffset);
    const cards = container.querySelectorAll('.killer-card');
    expect(cards[layout.targetSlot].querySelector('.killer-card-name')?.textContent).toBe(
      'The Trapper',
    );
  });

  it('spinTo con duración 0 centra al ganador por nombre, resalta y llama onDone una vez', () => {
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { container } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Shape', 0, onDone));

    const layout = buildReel(KILLERS, 2, VIEWPORT);
    expect(offsetX(container)).toBe(layout.targetOffset);
    const cards = container.querySelectorAll('.killer-card');
    const highlighted = container.querySelectorAll('.killer-card.highlight');
    expect(highlighted.length).toBe(1);
    expect(highlighted[0]).toBe(cards[layout.targetSlot]);
    expect(cards[layout.targetSlot].querySelector('.killer-card-name')?.textContent).toBe(
      'The Shape',
    );
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('re-renderizar con un array fresco pero igual no mueve el offset tras un spin', () => {
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { container, rerender } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Shape', 0, onDone));
    const afterSpin = offsetX(container);
    expect(afterSpin).toBe(buildReel(KILLERS, 2, VIEWPORT).targetOffset);
    expect(afterSpin).not.toBe(buildReel(KILLERS, 0, VIEWPORT).targetOffset);

    rerender(<LootReel ref={ref} killers={[...KILLERS]} portraits={PORTRAITS} />);

    expect(offsetX(container)).toBe(afterSpin);
  });

  it('re-renderizar con un array fresco durante la animación no la reinicia y no resalta', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { container, rerender } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Nurse', 4000, onDone));
    expect(container.querySelectorAll('.killer-card.highlight').length).toBe(0);
    act(() => flush(1000, 500));
    const midOffset = offsetX(container);
    const layout = buildReel(KILLERS, 1, VIEWPORT);
    expect(midOffset).not.toBe(layout.targetOffset);
    expect(container.querySelectorAll('.killer-card.highlight').length).toBe(0);

    rerender(<LootReel ref={ref} killers={[...KILLERS]} portraits={PORTRAITS} />);

    expect(offsetX(container)).toBe(midOffset);

    act(() => flush(3000, 500));

    expect(offsetX(container)).toBe(layout.targetOffset);
    expect(onDone).toHaveBeenCalledTimes(1);
    const cards = container.querySelectorAll('.killer-card');
    const highlighted = container.querySelectorAll('.killer-card.highlight');
    expect(highlighted.length).toBe(1);
    expect(highlighted[0]).toBe(cards[layout.targetSlot]);
  });

  it('un cambio real de la lista en reposo recentra en el ganador actual por nombre', () => {
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { container, rerender } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Shape', 0, onDone));
    expect(offsetX(container)).toBe(buildReel(KILLERS, 2, VIEWPORT).targetOffset);

    const nextKillers = ['The Nurse', 'The Shape', 'The Huntress', 'The Blight'];
    rerender(<LootReel ref={ref} killers={nextKillers} portraits={PORTRAITS} />);

    const layout = buildReel(nextKillers, 1, VIEWPORT);
    expect(offsetX(container)).toBe(layout.targetOffset);
    expect(container.querySelectorAll('.killer-card').length).toBe(layout.cards.length);
    const cards = container.querySelectorAll('.killer-card');
    const highlighted = container.querySelectorAll('.killer-card.highlight');
    expect(highlighted.length).toBe(1);
    expect(highlighted[0]).toBe(cards[layout.targetSlot]);
    expect(cards[layout.targetSlot].querySelector('.killer-card-name')?.textContent).toBe(
      'The Shape',
    );
  });

  it('un cambio de lista durante el giro se aplica al terminar resolviendo el ganador por nombre', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { container, rerender } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Shape', 4000, onDone));
    const nextKillers = ['The Nurse', 'The Shape'];
    rerender(<LootReel ref={ref} killers={nextKillers} portraits={PORTRAITS} />);
    act(() => flush(4000));

    const layout = buildReel(nextKillers, 1, VIEWPORT);
    expect(offsetX(container)).toBe(layout.targetOffset);
    const cards = container.querySelectorAll('.killer-card');
    const highlighted = container.querySelectorAll('.killer-card.highlight');
    expect(highlighted.length).toBe(1);
    expect(highlighted[0]).toBe(cards[layout.targetSlot]);
    expect(cards[layout.targetSlot].querySelector('.killer-card-name')?.textContent).toBe(
      'The Shape',
    );
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('spinTo anima con rAF hasta targetOffset y llama onDone', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { container } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Nurse', 4000, onDone));
    act(() => flush(4000));

    expect(offsetX(container)).toBe(buildReel(KILLERS, 1, VIEWPORT).targetOffset);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('onTick suena una vez por tarjeta que cruza la marca y se espacia al frenar', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const onTick = vi.fn();
    render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} onTick={onTick} />,
    );

    act(() => ref.current?.spinTo('The Nurse', 4000, vi.fn()));
    act(() => flush(1000, 16));
    const early = onTick.mock.calls.length;
    act(() => flush(3000, 16));
    const late = onTick.mock.calls.length - early;

    expect(early).toBeGreaterThan(0);
    // El primer cuarto del giro (rápido) tiene más clics que los tres cuartos finales.
    expect(early).toBeGreaterThan(late);
    // Nunca más de un clic por fotograma.
    expect(onTick.mock.calls.length).toBeLessThanOrEqual(Math.ceil(4000 / 16));
  });

  it('el giro avanza siempre hacia adelante, recorre al menos 50 tarjetas e informa la velocidad', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const onTick = vi.fn();
    const onSpeed = vi.fn();
    const { container } = render(
      <LootReel
        ref={ref}
        killers={KILLERS}
        portraits={PORTRAITS}
        onTick={onTick}
        onSpeed={onSpeed}
      />,
    );
    const start = offsetX(container);
    const offsets: number[] = [];

    // El ganador es el killer que ya está bajo la marca: antes no se movía nada.
    act(() => ref.current?.spinTo('The Trapper', 4000, vi.fn()));
    for (let i = 0; i < 250; i += 1) {
      act(() => flush(16, 16));
      offsets.push(offsetX(container));
    }

    const travelled = (start - Math.min(...offsets)) / (112 + 14);
    expect(travelled).toBeGreaterThanOrEqual(50);
    for (let i = 1; i < offsets.length - 1; i += 1) {
      expect(offsets[i]).toBeLessThanOrEqual(offsets[i - 1] + 1e-6);
    }
    expect(onTick.mock.calls.length).toBeGreaterThan(20);
    const speeds = onSpeed.mock.calls.map(([v]) => v as number);
    expect(speeds[0]).toBeGreaterThan(0.9);
    expect(speeds.at(-1)).toBe(0);
  });

  it('sin onTick el giro funciona igual', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    render(<LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />);
    act(() => ref.current?.spinTo('The Shape', 4000, onDone));
    act(() => flush(4000, 16));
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

    act(() => ref.current?.spinTo('The Trapper', 4000, firstDone));
    act(() => ref.current?.spinTo('The Shape', 4000, secondDone));
    act(() => flush(4000));

    expect(firstDone).not.toHaveBeenCalled();
    expect(secondDone).toHaveBeenCalledTimes(1);
    expect(offsetX(container)).toBe(buildReel(KILLERS, 2, VIEWPORT).targetOffset);
  });

  it('centerOn cancela un giro en curso sin llamar su onDone', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { container } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Shape', 4000, onDone));
    act(() => flush(1000, 500));
    expect(container.querySelectorAll('.killer-card.highlight').length).toBe(0);

    act(() => ref.current?.centerOn('The Nurse'));
    act(() => flush(4000));

    expect(onDone).not.toHaveBeenCalled();
    const layout = buildReel(KILLERS, 1, VIEWPORT);
    expect(offsetX(container)).toBe(layout.targetOffset);
    const cards = container.querySelectorAll('.killer-card');
    const highlighted = container.querySelectorAll('.killer-card.highlight');
    expect(highlighted.length).toBe(1);
    expect(highlighted[0]).toBe(cards[layout.targetSlot]);
    expect(cards[layout.targetSlot].querySelector('.killer-card-name')?.textContent).toBe(
      'The Nurse',
    );
  });

  it('al desmontar cancela la animación sin llamar onDone', () => {
    const { caf } = installFakeRaf();
    const ref = createRef<LootReelHandle>();
    const onDone = vi.fn();
    const { unmount } = render(
      <LootReel ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Nurse', 4000, onDone));
    unmount();

    expect(caf).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });
});
