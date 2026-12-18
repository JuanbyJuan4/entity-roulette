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

    const offsetRef = useRef(offset);
    const viewportWidthRef = useRef(viewportWidth);
    const killersRef = useRef(killers);
    const winnerIndexRef = useRef<number | null>(null);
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

    const centerOn = useCallback(
      (winnerIndex: number): void => {
        cancelAnimation();
        const list = killersRef.current;
        const n = list.length;
        if (n === 0) {
          winnerIndexRef.current = null;
          applyOffset(0);
          return;
        }
        const normalized = normalizeIndex(winnerIndex, n);
        winnerIndexRef.current = normalized;
        applyOffset(offsetForSlot(normalized, viewportWidthRef.current));
      },
      [applyOffset, cancelAnimation],
    );

    const spinTo = useCallback(
      (winnerIndex: number, durationMs: number, onDone: () => void): void => {
        cancelAnimation();
        const list = killersRef.current;
        const width = viewportWidthRef.current;
        const n = list.length;

        if (n === 0) {
          winnerIndexRef.current = null;
          applyOffset(0);
          onDone();
          return;
        }

        winnerIndexRef.current = normalizeIndex(winnerIndex, n);
        const layout = buildReel(list, winnerIndex, width);

        if (durationMs <= 0) {
          applyOffset(layout.targetOffset);
          onDone();
          return;
        }

        const from = offsetRef.current;
        const target = layout.targetOffset;
        onDoneRef.current = onDone;
        const startTime = performance.now();

        const step = (now: number): void => {
          const elapsed = now - startTime;
          const t = Math.max(0, Math.min(1, elapsed / durationMs));
          applyOffset(from + (target - from) * easeOutCubic(t));

          if (t < 1) {
            rafRef.current = requestAnimationFrame(step);
            return;
          }

          rafRef.current = null;
          const done = onDoneRef.current;
          onDoneRef.current = null;
          done?.();
        };

        rafRef.current = requestAnimationFrame(step);
      },
      [applyOffset, cancelAnimation],
    );

    useImperativeHandle(ref, () => ({ spinTo, centerOn }), [spinTo, centerOn]);

    useEffect(() => {
      killersRef.current = killers;
      viewportWidthRef.current = viewportWidth;

      if (rafRef.current === null) {
        if (killers.length === 0) {
          winnerIndexRef.current = null;
          applyOffset(0);
        } else {
          const current = winnerIndexRef.current ?? 0;
          const normalized = normalizeIndex(current, killers.length);
          winnerIndexRef.current = normalized;
          applyOffset(offsetForSlot(normalized, viewportWidth));
        }
      }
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

    const cards = useMemo(
      () => buildReel(killers, 0, viewportWidth).cards,
      [killers, viewportWidth],
    );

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
