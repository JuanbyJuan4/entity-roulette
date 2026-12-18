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
import { portraitFor } from '../reel';
import {
  buildSlotReels,
  SLOT_CELL_GAP,
  SLOT_CELL_HEIGHT,
  SLOT_REEL_COUNT,
  slotOffsetForCell,
  slotReelProgress,
  slotSpinTarget,
  type SlotCell,
  type SlotReelLayout,
} from '../slots';
import type { SpinStageHandle, SpinStageProps } from '../stage';
import { KillerCard } from './KillerCard';

const SLOT_VIEWPORT_HEIGHT = 180;
const SLOT_STRIDE = SLOT_CELL_HEIGHT + SLOT_CELL_GAP;

function indexForName(list: string[], name: string | null): number {
  if (list.length === 0) return -1;
  if (name !== null) {
    const index = list.indexOf(name);
    if (index >= 0) return index;
  }
  return 0;
}

function slotAtOffset(offset: number, viewportHeight: number): number {
  return Math.round(
    (viewportHeight / 2 - SLOT_CELL_HEIGHT / 2 - offset) / SLOT_STRIDE,
  );
}

function sameOffsets(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function cellsForSpin(
  layout: SlotReelLayout,
  killers: string[],
  requiredLength: number,
): SlotCell[] {
  if (killers.length === 0) return [];
  if (layout.cells.length >= requiredLength) return layout.cells;
  const cells = layout.cells.slice();
  for (let slot = cells.length; slot < requiredLength; slot += 1) {
    const killer = killers[slot % killers.length];
    cells.push({ key: `${slot}-${killer}`, killer, slot });
  }
  return cells;
}

export const SlotMachineStage: ForwardRefExoticComponent<
  SpinStageProps & RefAttributes<SpinStageHandle>
> = forwardRef<SpinStageHandle, SpinStageProps>(function SlotMachineStage(
  { killers, portraits, onClick, onSpeed },
  ref,
): ReactElement {
  const [winnerName, setWinnerName] = useState<string | null>(() => {
    const index = indexForName(killers, null);
    return index >= 0 ? killers[index] : null;
  });
  const [spinning, setSpinning] = useState(false);
  const [offsets, setOffsets] = useState<number[]>(() => {
    const index = indexForName(killers, null);
    if (index < 0) return Array.from({ length: SLOT_REEL_COUNT }, () => 0);
    const layout = buildSlotReels(killers, index, SLOT_VIEWPORT_HEIGHT);
    return Array.from({ length: SLOT_REEL_COUNT }, () => layout.restOffset);
  });
  const [requiredLength, setRequiredLength] = useState(0);

  const killersRef = useRef(killers);
  killersRef.current = killers;
  const offsetsRef = useRef(offsets);
  const winnerNameRef = useRef<string | null>(winnerName);
  const spinningRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const onDoneRef = useRef<(() => void) | null>(null);
  const onSpeedRef = useRef(onSpeed);
  onSpeedRef.current = onSpeed;

  const winnerIndexForLayout = indexForName(killers, winnerName);
  const layout = useMemo(
    () =>
      buildSlotReels(
        killers,
        winnerIndexForLayout >= 0 ? winnerIndexForLayout : 0,
        SLOT_VIEWPORT_HEIGHT,
      ),
    [killers, winnerIndexForLayout],
  );
  const cells = useMemo(
    () => cellsForSpin(layout, killers, requiredLength),
    [layout, killers, requiredLength],
  );

  const applyOffsets = useCallback((next: number[]): void => {
    offsetsRef.current = next;
    setOffsets(next);
  }, []);

  const cancelAnimation = useCallback((): void => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    onDoneRef.current = null;
  }, []);

  const settleOn = useCallback(
    (list: string[], name: string | null): void => {
      const index = indexForName(list, name);
      const resolved = index >= 0 ? list[index] : null;
      winnerNameRef.current = resolved;
      setWinnerName(resolved);
      if (index < 0) {
        applyOffsets(Array.from({ length: SLOT_REEL_COUNT }, () => 0));
        return;
      }
      const nextLayout = buildSlotReels(list, index, SLOT_VIEWPORT_HEIGHT);
      applyOffsets(
        Array.from({ length: SLOT_REEL_COUNT }, () => nextLayout.restOffset),
      );
    },
    [applyOffsets],
  );

  const centerOn = useCallback(
    (nextWinner: string | null): void => {
      cancelAnimation();
      spinningRef.current = false;
      setSpinning(false);
      settleOn(killersRef.current, nextWinner);
    },
    [cancelAnimation, settleOn],
  );

  const spinTo = useCallback(
    (nextWinner: string, durationMs: number, onDone: () => void): void => {
      cancelAnimation();
      const list = killersRef.current;

      if (list.length === 0) {
        spinningRef.current = false;
        setSpinning(false);
        winnerNameRef.current = null;
        setWinnerName(null);
        applyOffsets(Array.from({ length: SLOT_REEL_COUNT }, () => 0));
        onSpeedRef.current?.(0);
        onDone();
        return;
      }

      const index = indexForName(list, nextWinner);
      const name = list[index];
      winnerNameRef.current = name;
      const startLayout = buildSlotReels(list, index, SLOT_VIEWPORT_HEIGHT);

      if (durationMs <= 0) {
        spinningRef.current = false;
        setSpinning(false);
        setWinnerName(name);
        applyOffsets(
          Array.from({ length: SLOT_REEL_COUNT }, () => startLayout.restOffset),
        );
        onSpeedRef.current?.(0);
        onDone();
        return;
      }

      const starts: number[] = [];
      const targets: number[] = [];
      let maxTargetSlot = 0;
      for (let reelIndex = 0; reelIndex < SLOT_REEL_COUNT; reelIndex += 1) {
        const from = offsetsRef.current[reelIndex] ?? startLayout.restOffset;
        const currentSlot = slotAtOffset(from, SLOT_VIEWPORT_HEIGHT);
        const targetSlot = slotSpinTarget(currentSlot, index, list.length);
        starts.push(from);
        targets.push(slotOffsetForCell(targetSlot, SLOT_VIEWPORT_HEIGHT));
        if (targetSlot > maxTargetSlot) maxTargetSlot = targetSlot;
      }
      if (maxTargetSlot + 1 > startLayout.cells.length) {
        setRequiredLength((current) => Math.max(current, maxTargetSlot + 1));
      }

      spinningRef.current = true;
      setSpinning(true);
      setWinnerName(name);
      onDoneRef.current = onDone;
      const startTime = performance.now();

      const step = (now: number): void => {
        const elapsed = now - startTime;
        const t = Math.max(0, Math.min(1, elapsed / durationMs));

        if (t < 1) {
          if (killersRef.current.length === 0) {
            rafRef.current = null;
            spinningRef.current = false;
            setSpinning(false);
            winnerNameRef.current = null;
            setWinnerName(null);
            applyOffsets(Array.from({ length: SLOT_REEL_COUNT }, () => 0));
            onSpeedRef.current?.(0);
            const done = onDoneRef.current;
            onDoneRef.current = null;
            done?.();
            return;
          }
          const next = starts.map(
            (from, reelIndex) =>
              from + (targets[reelIndex] - from) * slotReelProgress(t, reelIndex),
          );
          applyOffsets(next);
          onSpeedRef.current?.((1 - t) ** 3);
          rafRef.current = requestAnimationFrame(step);
          return;
        }

        rafRef.current = null;
        spinningRef.current = false;
        setSpinning(false);
        onSpeedRef.current?.(0);
        settleOn(killersRef.current, winnerNameRef.current);
        const done = onDoneRef.current;
        onDoneRef.current = null;
        done?.();
      };

      rafRef.current = requestAnimationFrame(step);
    },
    [applyOffsets, cancelAnimation, settleOn],
  );

  useImperativeHandle(ref, () => ({ spinTo, centerOn }), [spinTo, centerOn]);

  useEffect(() => {
    if (spinningRef.current) return;
    const list = killers;
    const index = indexForName(list, winnerNameRef.current);
    const name = index >= 0 ? list[index] : null;
    winnerNameRef.current = name;
    setWinnerName(name);
    if (index < 0) {
      applyOffsets(Array.from({ length: SLOT_REEL_COUNT }, () => 0));
      return;
    }
    const nextLayout = buildSlotReels(list, index, SLOT_VIEWPORT_HEIGHT);
    const next = Array.from({ length: SLOT_REEL_COUNT }, () => nextLayout.restOffset);
    if (!sameOffsets(offsetsRef.current, next)) applyOffsets(next);
  }, [killers, applyOffsets]);

  useEffect(() => {
    return () => {
      cancelAnimation();
    };
  }, [cancelAnimation]);

  const hasWinner = !spinning && winnerName !== null && layout.cells.length > 0;
  const stageClassNames = ['slot-stage'];
  if (spinning) stageClassNames.push('is-spinning');
  if (hasWinner) stageClassNames.push('is-winner');

  return (
    <div
      className={stageClassNames.join(' ')}
      role="img"
      aria-label="Ruleta de killers"
      onClick={onClick}
    >
      <div className="slot-machine">
        {Array.from({ length: SLOT_REEL_COUNT }, (_, reelIndex) => {
          const offset = offsets[reelIndex] ?? layout.restOffset;
          return (
            <div
              key={reelIndex}
              className={hasWinner ? 'slot-reel is-winner' : 'slot-reel'}
            >
              <div
                className="slot-strip"
                style={{ transform: `translateY(${offset}px)` }}
              >
                {cells.map((cell) => (
                  <div key={cell.key} className="slot-cell">
                    <KillerCard
                      name={cell.killer}
                      image={portraitFor(portraits, cell.killer)}
                    />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        <div
          className={hasWinner ? 'slot-payline is-winner' : 'slot-payline'}
          aria-hidden="true"
        />
      </div>
    </div>
  );
});
