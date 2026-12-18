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
import { easeOutCubic } from '../../shared/roulette';
import { buildReel, offsetForSlot, portraitFor } from '../reel';
import { KillerCard } from './KillerCard';

export interface LootReelHandle {
  spinTo(winnerIndex: number, durationMs: number, onDone: () => void): void;
  centerOn(winnerIndex: number): void;
}

export interface LootReelProps {
  killers: string[];
  portraits: Record<string, string>;
  onClick?: () => void;
}

const FALLBACK_VIEWPORT = 720;

function normalizeIndex(index: number, count: number): number {
  return ((index % count) + count) % count;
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
    { killers, portraits, onClick },
    ref,
  ): ReactElement {
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const [viewportWidth, setViewportWidth] = useState(FALLBACK_VIEWPORT);
    const [offset, setOffset] = useState<number>(() =>
      killers.length === 0 ? 0 : offsetForSlot(0, FALLBACK_VIEWPORT),
    );
    const [stripKillers, setStripKillers] = useState<string[]>(killers);

    const offsetRef = useRef(offset);
    const viewportWidthRef = useRef(viewportWidth);
    const appliedKillersRef = useRef(killers);
    const pendingKillersRef = useRef<string[] | null>(null);
    const winnerIndexRef = useRef<number | null>(null);
    const currentSlotRef = useRef(0);
    const rafRef = useRef<number | null>(null);
    const onDoneRef = useRef<(() => void) | null>(null);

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
      (winnerIndex: number): void => {
        cancelAnimation();
        flushPendingKillers();
        const list = appliedKillersRef.current;
        const n = list.length;
        if (n === 0) {
          winnerIndexRef.current = null;
          currentSlotRef.current = 0;
          applyOffset(0);
          return;
        }
        const normalized = normalizeIndex(winnerIndex, n);
        winnerIndexRef.current = normalized;
        currentSlotRef.current = normalized;
        applyOffset(offsetForSlot(normalized, viewportWidthRef.current));
      },
      [applyOffset, cancelAnimation, flushPendingKillers],
    );

    const spinTo = useCallback(
      (winnerIndex: number, durationMs: number, onDone: () => void): void => {
        cancelAnimation();
        flushPendingKillers();
        const list = appliedKillersRef.current;
        const width = viewportWidthRef.current;
        const n = list.length;

        if (n === 0) {
          winnerIndexRef.current = null;
          currentSlotRef.current = 0;
          applyOffset(0);
          onDone();
          return;
        }

        winnerIndexRef.current = normalizeIndex(winnerIndex, n);
        const layout = buildReel(list, winnerIndex, width);

        if (durationMs <= 0) {
          currentSlotRef.current = layout.targetSlot;
          applyOffset(layout.targetOffset);
          onDone();
          return;
        }

        const from = offsetRef.current;
        const target = layout.targetOffset;
        onDoneRef.current = onDone;
        const startTime = performance.now();
        const layoutWidth = width;

        const step = (now: number): void => {
          const elapsed = now - startTime;
          const t = Math.max(0, Math.min(1, elapsed / durationMs));

          if (t < 1) {
            applyOffset(from + (target - from) * easeOutCubic(t));
            rafRef.current = requestAnimationFrame(step);
            return;
          }

          rafRef.current = null;
          const pending = flushPendingKillers();
          if (pending !== null) {
            if (pending.length === 0) {
              winnerIndexRef.current = null;
              currentSlotRef.current = 0;
              applyOffset(0);
            } else {
              const idx = normalizeIndex(winnerIndexRef.current ?? 0, pending.length);
              winnerIndexRef.current = idx;
              currentSlotRef.current = idx;
              applyOffset(offsetForSlot(idx, viewportWidthRef.current));
            }
          } else {
            currentSlotRef.current = layout.targetSlot;
            const finalWidth = viewportWidthRef.current;
            applyOffset(
              finalWidth === layoutWidth ? target : offsetForSlot(layout.targetSlot, finalWidth),
            );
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
        winnerIndexRef.current = null;
        currentSlotRef.current = 0;
        applyOffset(0);
        return;
      }

      if (contentChanged) {
        const winner = normalizeIndex(winnerIndexRef.current ?? 0, killers.length);
        winnerIndexRef.current = winner;
        currentSlotRef.current = winner;
        applyOffset(offsetForSlot(winner, viewportWidth));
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
            />
          ))}
        </div>
        <div className="reel-marker" />
      </div>
    );
  });
