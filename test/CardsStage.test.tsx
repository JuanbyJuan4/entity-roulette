// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CardsStage } from '../src/components/CardsStage';
import type { SpinStageHandle } from '../src/stage';

const KILLERS = ['The Trapper', 'The Nurse', 'The Shape'];
const PORTRAITS: Record<string, string> = {
  'the trapper': '/portraits/the-trapper.png',
  'the nurse': '/portraits/the-nurse.png',
  'the shape': '/portraits/the-shape.png',
};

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

function centerCard(container: HTMLElement): HTMLElement {
  const cards = container.querySelectorAll<HTMLElement>('.cards-card');
  return cards[2];
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('CardsStage', () => {
  it('en reposo con centerOn muestra la central boca arriba con el killer y las laterales boca abajo', () => {
    const ref = createRef<SpinStageHandle>();
    const { container } = render(
      <CardsStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.centerOn('The Nurse'));

    const cards = container.querySelectorAll<HTMLElement>('.cards-card');
    expect(cards.length).toBe(5);
    const center = cards[2];
    expect(center.classList.contains('is-winner')).toBe(true);
    expect(center.querySelector('.killer-card-name')?.textContent).toBe('The Nurse');
    expect(center.querySelector('img')?.getAttribute('alt')).toBe('The Nurse');
    expect(center.querySelector('img')?.getAttribute('src')).toBe('/portraits/the-nurse.png');

    for (const index of [0, 1, 3, 4]) {
      const card = cards[index];
      expect(card.classList.contains('cards-card-back')).toBe(true);
      expect(card.querySelector('img')).toBeNull();
      expect(card.textContent).not.toContain('The');
    }
    expect(container.querySelectorAll('.cards-card-back').length).toBe(4);
    expect(container.querySelectorAll('img[alt]').length).toBe(1);
  });

  it('ya en reposo inicial muestra la primera carta como ganadora', () => {
    const { container } = render(
      <CardsStage killers={KILLERS} portraits={PORTRAITS} />,
    );

    const center = centerCard(container);
    expect(center.classList.contains('is-winner')).toBe(true);
    expect(center.querySelector('.killer-card-name')?.textContent).toBe('The Trapper');
    expect(container.querySelectorAll('.cards-card').length).toBe(5);
  });

  it('spinTo con duración 0 salta al resultado y llama onDone una vez', () => {
    const ref = createRef<SpinStageHandle>();
    const onDone = vi.fn();
    const { container } = render(
      <CardsStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Shape', 0, onDone));

    expect(onDone).toHaveBeenCalledTimes(1);
    const center = centerCard(container);
    expect(center.classList.contains('is-winner')).toBe(true);
    expect(center.classList.contains('cards-card-front')).toBe(true);
    expect(center.querySelector('.killer-card-name')?.textContent).toBe('The Shape');
    expect(center.querySelector('img')?.getAttribute('alt')).toBe('The Shape');
  });

  it('spinTo con duración anima sin resaltar, informa velocidad decreciente y termina en el ganador', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<SpinStageHandle>();
    const onDone = vi.fn();
    const onSpeed = vi.fn();
    const { container } = render(
      <CardsStage
        ref={ref}
        killers={KILLERS}
        portraits={PORTRAITS}
        onSpeed={onSpeed}
      />,
    );

    act(() => ref.current?.spinTo('The Shape', 4000, onDone));
    expect(container.querySelectorAll('.is-winner').length).toBe(0);

    act(() => flush(1000, 500));
    expect(container.querySelectorAll('.is-winner').length).toBe(0);
    expect(onDone).not.toHaveBeenCalled();
    const midName = centerCard(container).querySelector('.killer-card-name')?.textContent;
    expect(KILLERS).toContain(midName);

    act(() => flush(3000, 500));

    expect(onDone).toHaveBeenCalledTimes(1);
    const center = centerCard(container);
    expect(center.classList.contains('is-winner')).toBe(true);
    expect(center.querySelector('.killer-card-name')?.textContent).toBe('The Shape');
    expect(center.querySelector('img')?.getAttribute('alt')).toBe('The Shape');

    const speeds = onSpeed.mock.calls.map(([value]) => value as number);
    expect(speeds.length).toBeGreaterThan(1);
    expect(speeds[0]).toBeGreaterThan(0);
    for (let index = 1; index < speeds.length; index += 1) {
      expect(speeds[index]).toBeLessThanOrEqual(speeds[index - 1]);
    }
    expect(speeds.at(-1)).toBe(0);
  });

  it('centerOn a mitad de giro cancela la animación sin llamar onDone', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<SpinStageHandle>();
    const onDone = vi.fn();
    const { container } = render(
      <CardsStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Shape', 4000, onDone));
    act(() => flush(1000, 500));
    expect(container.querySelectorAll('.is-winner').length).toBe(0);

    act(() => ref.current?.centerOn('The Trapper'));
    act(() => flush(4000));

    expect(onDone).not.toHaveBeenCalled();
    const center = centerCard(container);
    expect(center.classList.contains('is-winner')).toBe(true);
    expect(center.querySelector('.killer-card-name')?.textContent).toBe('The Trapper');
  });

  it('un segundo spinTo cancela el anterior sin llamar su onDone', () => {
    const { flush } = installFakeRaf();
    const ref = createRef<SpinStageHandle>();
    const firstDone = vi.fn();
    const secondDone = vi.fn();
    const { container } = render(
      <CardsStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Trapper', 4000, firstDone));
    act(() => ref.current?.spinTo('The Shape', 4000, secondDone));
    act(() => flush(4000));

    expect(firstDone).not.toHaveBeenCalled();
    expect(secondDone).toHaveBeenCalledTimes(1);
    const center = centerCard(container);
    expect(center.classList.contains('is-winner')).toBe(true);
    expect(center.querySelector('.killer-card-name')?.textContent).toBe('The Shape');
  });

  it('al desmontar cancela la animación sin llamar onDone', () => {
    const { caf } = installFakeRaf();
    const ref = createRef<SpinStageHandle>();
    const onDone = vi.fn();
    const { unmount } = render(
      <CardsStage ref={ref} killers={KILLERS} portraits={PORTRAITS} />,
    );

    act(() => ref.current?.spinTo('The Nurse', 4000, onDone));
    unmount();

    expect(caf).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('llama onClick al hacer clic en la raíz', () => {
    const onClick = vi.fn();
    render(<CardsStage killers={KILLERS} portraits={PORTRAITS} onClick={onClick} />);

    fireEvent.click(screen.getByRole('img', { name: 'Ruleta de killers' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('sin killers muestra 5 reversos sin resaltado y spinTo llama onDone una vez', () => {
    const ref = createRef<SpinStageHandle>();
    const onDone = vi.fn();
    const { container } = render(<CardsStage ref={ref} killers={[]} portraits={{}} />);

    expect(container.querySelectorAll('.cards-card').length).toBe(5);
    expect(container.querySelectorAll('.cards-card-back').length).toBe(5);
    expect(container.querySelectorAll('.is-winner').length).toBe(0);
    expect(container.querySelectorAll('img').length).toBe(0);

    act(() => ref.current?.spinTo('The Shape', 4000, onDone));

    expect(onDone).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('.is-winner').length).toBe(0);
  });

  it('sin retrato muestra el placeholder de iniciales en la carta central', () => {
    const ref = createRef<SpinStageHandle>();
    const { container } = render(
      <CardsStage ref={ref} killers={['Custom Killer']} portraits={{}} />,
    );

    act(() => ref.current?.centerOn('Custom Killer'));

    const center = centerCard(container);
    expect(center.classList.contains('is-winner')).toBe(true);
    expect(center.querySelector('.killer-card-placeholder')?.textContent).toBe('CK');
    expect(center.querySelector('img')).toBeNull();
  });
});
