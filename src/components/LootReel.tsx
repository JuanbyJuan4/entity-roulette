import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ForwardRefExoticComponent,
  type ReactElement,
  type RefAttributes,
} from 'react';
import { easeOutQuart } from '../../shared/roulette';
import { buildReel, offsetForSlot, portraitFor, slotAtOffset, spinTargetSlot } from '../reel';
import { KillerCard } from './KillerCard';

export interface LootReelHandle {
  spinTo(winner: string, durationMs: number, onDone: () => void): void;
  centerOn(winner: string | null): void;
}

export interface LootReelProps {
  killers: string[];
  portraits: Record<string, string>;
  onClick?: () => void;
  /** Se llama cada vez que una tarjeta nueva cruza la marca durante un giro. */
  onTick?: () => void;
  /** Velocidad relativa del giro en cada fotograma: 1 al arrancar, 0 al terminar. */
  onSpeed?: (speed: number) => void;
}

const FALLBACK_VIEWPORT = 720;

function indexForName(list: string[], name: string | null): number {
  if (list.length === 0) return -1;
  if (name !== null) {
    const index = list.indexOf(name);
    if (index >= 0) return index;
  }
  return 0;
}

function sameKillers(a: string[], b: string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export const LootReel: ForwardRefExoticComponent<LootReelProps & RefAttributes<LootReelHandle>> =
  forwardRef<LootReelHandle, LootReelProps>(function LootReel(
    { killers, portraits, onClick, onTick, onSpeed },
    ref,
  ): ReactElement {
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const [initialLayout] = useState(() => buildReel(killers, 0, FALLBACK_VIEWPORT));
    const [viewportWidth, setViewportWidth] = useState(FALLBACK_VIEWPORT);
    const [offset, setOffset] = useState<number>(initialLayout.targetOffset);
    const [highlightedSlot, setHighlightedSlot] = useState<number | null>(
      killers.length === 0 ? null : initialLayout.targetSlot,
    );
    const [stripKillers, setStripKillers] = useState<string[]>(killers);

    const offsetRef = useRef(offset);
    const viewportWidthRef = useRef(viewportWidth);
    const appliedKillersRef = useRef(killers);
    const pendingKillersRef = useRef<string[] | null>(null);
    const winnerNameRef = useRef<string | null>(killers.length > 0 ? killers[0] : null);
    const currentSlotRef = useRef(initialLayout.targetSlot);
    const rafRef = useRef<number | null>(null);
    const onDoneRef = useRef<(() => void) | null>(null);
    const onTickRef = useRef(onTick);
    onTickRef.current = onTick;
    const onSpeedRef = useRef(onSpeed);
    onSpeedRef.current = onSpeed;

    const applyOffset = useCallback((next: number): void => {
      offsetRef.current = next;
      setOffset(next);
    }, []);

    const cancelAnimation = useCallback((): void => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      onDoneRef.current = null;
    }, []);

    const flushPendingKillers = useCallback((): string[] | null => {
      const pending = pendingKillersRef.current;
      if (pending === null) return null;
      pendingKillersRef.current = null;
      appliedKillersRef.current = pending;
      setStripKillers(pending);
      return pending;
    }, []);

    const centerOn = useCallback(
      (winner: string | null): void => {
        cancelAnimation();
        flushPendingKillers();
        const list = appliedKillersRef.current;
        if (list.length === 0) {
          winnerNameRef.current = null;
          currentSlotRef.current = 0;
          setHighlightedSlot(null);
          applyOffset(0);
          return;
        }
        const index = indexForName(list, winner);
        const layout = buildReel(list, index, viewportWidthRef.current);
        winnerNameRef.current = list[index];
        currentSlotRef.current = layout.targetSlot;
        setHighlightedSlot(layout.targetSlot);
        applyOffset(layout.targetOffset);
      },
      [applyOffset, cancelAnimation, flushPendingKillers],
    );

    const spinTo = useCallback(
      (winner: string, durationMs: number, onDone: () => void): void => {
        cancelAnimation();
        flushPendingKillers();
        const list = appliedKillersRef.current;
        const width = viewportWidthRef.current;

        if (list.length === 0) {
          winnerNameRef.current = null;
          currentSlotRef.current = 0;
          setHighlightedSlot(null);
          applyOffset(0);
          onDone();
          return;
        }

        const index = indexForName(list, winner);
        winnerNameRef.current = list[index];
        const layout = buildReel(list, index, width);

        if (durationMs <= 0) {
          currentSlotRef.current = layout.targetSlot;
          setHighlightedSlot(layout.targetSlot);
          applyOffset(layout.targetOffset);
          onDone();
          return;
        }

        setHighlightedSlot(null);
        const from = offsetRef.current;
        // Siempre hacia adelante y recorriendo al menos SPIN_MIN_TRAVEL tarjetas.
        const target = offsetForSlot(
          spinTargetSlot(slotAtOffset(from, width), index, list.length),
          width,
        );
        onDoneRef.current = onDone;
        const startTime = performance.now();
        let lastSlot = slotAtOffset(from, width);

        const step = (now: number): void => {
          const elapsed = now - startTime;
          const t = Math.max(0, Math.min(1, elapsed / durationMs));

          if (t < 1) {
            const next = from + (target - from) * easeOutQuart(t);
            applyOffset(next);
            // Derivada de easeOutQuart normalizada: 1 al arrancar, 0 al parar.
            onSpeedRef.current?.((1 - t) ** 3);
            const slot = slotAtOffset(next, viewportWidthRef.current);
            if (slot !== lastSlot) {
              lastSlot = slot;
              onTickRef.current?.();
            }
            rafRef.current = requestAnimationFrame(step);
            return;
          }

          rafRef.current = null;
          onSpeedRef.current?.(0);
          const pending = flushPendingKillers();
          const finishList = pending ?? appliedKillersRef.current;
          if (finishList.length === 0) {
            winnerNameRef.current = null;
            currentSlotRef.current = 0;
            setHighlightedSlot(null);
            applyOffset(0);
          } else {
            const finishIndex = indexForName(finishList, winnerNameRef.current);
            winnerNameRef.current = finishList[finishIndex];
            const finishLayout = buildReel(finishList, finishIndex, viewportWidthRef.current);
            currentSlotRef.current = finishLayout.targetSlot;
            setHighlightedSlot(finishLayout.targetSlot);
            applyOffset(finishLayout.targetOffset);
          }

          const done = onDoneRef.current;
          onDoneRef.current = null;
          done?.();
        };

        rafRef.current = requestAnimationFrame(step);
      },
      [applyOffset, cancelAnimation, flushPendingKillers],
    );

    useImperativeHandle(ref, () => ({ spinTo, centerOn }), [spinTo, centerOn]);

    useEffect(() => {
      const contentChanged = !sameKillers(appliedKillersRef.current, killers);
      const widthChanged = viewportWidthRef.current !== viewportWidth;

      if (!contentChanged && !widthChanged) {
        if (rafRef.current !== null) {
          pendingKillersRef.current = null;
        }
        return;
      }

      if (rafRef.current !== null) {
        pendingKillersRef.current = contentChanged ? killers : null;
        viewportWidthRef.current = viewportWidth;
        return;
      }

      if (contentChanged) {
        pendingKillersRef.current = null;
        appliedKillersRef.current = killers;
        setStripKillers(killers);
      }
      viewportWidthRef.current = viewportWidth;

      if (killers.length === 0) {
        winnerNameRef.current = null;
        currentSlotRef.current = 0;
        setHighlightedSlot(null);
        applyOffset(0);
        return;
      }

      if (contentChanged) {
        const index = indexForName(killers, winnerNameRef.current);
        winnerNameRef.current = killers[index];
        const layout = buildReel(killers, index, viewportWidth);
        currentSlotRef.current = layout.targetSlot;
        setHighlightedSlot(layout.targetSlot);
        applyOffset(layout.targetOffset);
        return;
      }

      applyOffset(offsetForSlot(currentSlotRef.current, viewportWidth));
    }, [killers, viewportWidth, applyOffset]);

    useEffect(() => {
      const element = viewportRef.current;
      if (!element) return;

      const measure = (): void => {
        const rect = element.getBoundingClientRect();
        const measured = rect.width || element.clientWidth || 0;
        setViewportWidth(measured > 0 ? measured : FALLBACK_VIEWPORT);
      };

      measure();

      let observer: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(() => measure());
        observer.observe(element);
      }
      window.addEventListener('resize', measure);

      return () => {
        observer?.disconnect();
        window.removeEventListener('resize', measure);
      };
    }, []);

    useEffect(() => {
      return () => cancelAnimation();
    }, [cancelAnimation]);

    const cards = useMemo(() => buildReel(stripKillers, 0, 0).cards, [stripKillers]);

    return (
      <div
        ref={viewportRef}
        className="reel-viewport"
        role="img"
        aria-label="Ruleta de killers"
        onClick={onClick}
      >
        <div className="reel-strip" style={{ transform: `translate3d(${offset}px, 0, 0)` }}>
          {cards.map((card) => (
            <KillerCard
              key={card.key}
              name={card.killer}
              image={portraitFor(portraits, card.killer)}
              highlight={highlightedSlot === card.slot}
            />
          ))}
        </div>
        <div className="reel-marker" />
      </div>
    );
  });
