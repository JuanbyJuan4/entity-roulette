import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ForwardRefExoticComponent,
  type ReactElement,
  type RefAttributes,
} from 'react';
import {
  CARD_COUNT,
  CARD_FAN_POSES,
  cardFlickerIndex,
  cardShufflePose,
  cardWinnerIndex,
} from '../cards';
import { portraitFor } from '../reel';
import type { SpinStageHandle, SpinStageProps } from '../stage';
import { KillerCard } from './KillerCard';

const CENTER_SLOT = 2;

function winnerNameFor(killers: string[], winner: string | null): string | null {
  const index = cardWinnerIndex(killers, winner);
  return index >= 0 ? killers[index] : null;
}

export const CardsStage: ForwardRefExoticComponent<
  SpinStageProps & RefAttributes<SpinStageHandle>
> = forwardRef<SpinStageHandle, SpinStageProps>(function CardsStage(
  { killers, portraits, onClick, onSpeed },
  ref,
): ReactElement {
  const [winner, setWinner] = useState<string | null>(() => winnerNameFor(killers, null));
  const [spinning, setSpinning] = useState(false);
  const [progress, setProgress] = useState(0);

  const killersRef = useRef(killers);
  killersRef.current = killers;
  const rafRef = useRef<number | null>(null);
  const onDoneRef = useRef<(() => void) | null>(null);
  const onSpeedRef = useRef(onSpeed);
  onSpeedRef.current = onSpeed;
  const spinningRef = useRef(false);
  const winnerNameRef = useRef<string | null>(null);

  const cancelAnimation = useCallback((): void => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    onDoneRef.current = null;
  }, []);

  const centerOn = useCallback(
    (nextWinner: string | null): void => {
      cancelAnimation();
      spinningRef.current = false;
      setSpinning(false);
      setProgress(0);
      setWinner(winnerNameFor(killersRef.current, nextWinner));
    },
    [cancelAnimation],
  );

  const spinTo = useCallback(
    (nextWinner: string, durationMs: number, onDone: () => void): void => {
      cancelAnimation();
      const list = killersRef.current;

      if (list.length === 0) {
        spinningRef.current = false;
        setSpinning(false);
        setProgress(0);
        setWinner(null);
        onSpeedRef.current?.(0);
        onDone();
        return;
      }

      if (durationMs <= 0) {
        spinningRef.current = false;
        setSpinning(false);
        setProgress(0);
        setWinner(winnerNameFor(list, nextWinner));
        onSpeedRef.current?.(0);
        onDone();
        return;
      }

      winnerNameRef.current = nextWinner;
      spinningRef.current = true;
      setSpinning(true);
      setProgress(0);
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
            setProgress(0);
            setWinner(null);
            onSpeedRef.current?.(0);
            const done = onDoneRef.current;
            onDoneRef.current = null;
            done?.();
            return;
          }
          setProgress(t);
          onSpeedRef.current?.((1 - t) ** 3);
          rafRef.current = requestAnimationFrame(step);
          return;
        }

        rafRef.current = null;
        spinningRef.current = false;
        setSpinning(false);
        setProgress(0);
        setWinner(winnerNameFor(killersRef.current, winnerNameRef.current));
        onSpeedRef.current?.(0);
        const done = onDoneRef.current;
        onDoneRef.current = null;
        done?.();
      };

      rafRef.current = requestAnimationFrame(step);
    },
    [cancelAnimation],
  );

  useImperativeHandle(ref, () => ({ spinTo, centerOn }), [spinTo, centerOn]);

  useEffect(() => {
    if (spinningRef.current) return;
    setWinner((currentWinner) => {
      const next = winnerNameFor(killers, currentWinner);
      return currentWinner === next ? currentWinner : next;
    });
  }, [killers]);

  useEffect(() => {
    return () => {
      cancelAnimation();
    };
  }, [cancelAnimation]);

  const flickerName =
    spinning && killers.length > 0 ? killers[cardFlickerIndex(progress, killers.length)] : null;
  const displayName = spinning ? flickerName : winner;
  const hasWinnerHighlight = !spinning && winner !== null;

  return (
    <div
      className={spinning ? 'cards-stage is-spinning' : 'cards-stage'}
      role="img"
      aria-label="Ruleta de killers"
      onClick={onClick}
    >
      {Array.from({ length: CARD_COUNT }, (_, slot) => {
        const pose = CARD_FAN_POSES[slot] ?? CARD_FAN_POSES[CENTER_SLOT];
        const center = slot === CENTER_SLOT;
        const faceName = center ? displayName : null;
        const showFace = faceName !== null;
        const shuffle = spinning ? cardShufflePose(progress, slot) : null;
        const dx = pose.x + (shuffle?.dx ?? 0);
        const dy = shuffle?.dy ?? 0;
        const rotation = pose.rotation + (shuffle?.rotate ?? 0);

        const classNames = ['cards-card'];
        if (center) classNames.push('cards-card-center');
        classNames.push(showFace ? 'cards-card-front' : 'cards-card-back');
        if (center && hasWinnerHighlight) classNames.push('is-winner');

        return (
          <div
            key={slot}
            className={classNames.join(' ')}
            style={{
              transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${rotation}deg) scale(${pose.scale})`,
              zIndex: pose.z,
            }}
          >
            {faceName !== null ? (
              <KillerCard name={faceName} image={portraitFor(portraits, faceName)} />
            ) : (
              <div className="cards-card-back-pattern" aria-hidden="true" />
            )}
          </div>
        );
      })}
    </div>
  );
});
