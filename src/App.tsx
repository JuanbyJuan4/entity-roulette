import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSnapshot, SpinEvent } from '../shared/types';
import {
  addCustom,
  fetchPortraits,
  fetchSnapshot,
  removeKiller,
  requestSpin,
  resetKillers,
  subscribeEvents,
} from './api';
import { LootReel, type LootReelHandle } from './components/LootReel';
import { ManagePanel } from './components/ManagePanel';
import { WinnerReveal } from './components/WinnerReveal';
import { portraitFor } from './reel';

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function App() {
  const overlay = new URLSearchParams(window.location.search).get('overlay') === '1';

  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [reelKillers, setReelKillers] = useState<string[]>([]);
  const [portraits, setPortraits] = useState<Record<string, string>>({});
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reelRef = useRef<LootReelHandle | null>(null);
  const snapshotRef = useRef<AppSnapshot | null>(null);
  const spinningRef = useRef(false);
  const spinPendingRef = useRef(false);
  const initializedRef = useRef(false);
  const pendingKillersRef = useRef<string[] | null>(null);
  const resultRef = useRef<string | null>(null);
  const initialCenterRef = useRef<number | null>(null);

  useEffect(() => {
    if (!overlay) return;
    document.documentElement.classList.add('overlay');
    document.body.classList.add('overlay');
    return () => {
      document.documentElement.classList.remove('overlay');
      document.body.classList.remove('overlay');
    };
  }, [overlay]);

  const setResultValue = useCallback((next: string | null): void => {
    resultRef.current = next;
    setResult(next);
  }, []);

  const applySnapshot = useCallback(
    (snap: AppSnapshot): void => {
      snapshotRef.current = snap;
      setSnapshot(snap);
      setLoading(false);

      if (!initializedRef.current) {
        initializedRef.current = true;
        setReelKillers(snap.killers);
        if (snap.lastSpin) {
          setResultValue(snap.lastSpin.winner);
          const index = snap.killers.indexOf(snap.lastSpin.winner);
          initialCenterRef.current = index >= 0 ? index : 0;
        } else {
          setResultValue(null);
          initialCenterRef.current = 0;
        }
        return;
      }

      if (spinningRef.current) {
        pendingKillersRef.current = snap.killers;
        return;
      }

      setReelKillers(snap.killers);
      const currentResult = resultRef.current;
      const index = currentResult !== null ? snap.killers.indexOf(currentResult) : -1;
      reelRef.current?.centerOn(index >= 0 ? index : 0);
    },
    [setResultValue],
  );

  const applySpin = useCallback(
    (spin: SpinEvent): void => {
      spinningRef.current = true;
      setSpinning(true);
      setResultValue(null);

      const remaining = spin.durationMs - (Date.now() - spin.startedAt);

      if (remaining <= 0) {
        spinningRef.current = false;
        setSpinning(false);
        const latest = snapshotRef.current;
        if (latest) setReelKillers(latest.killers);
        pendingKillersRef.current = null;
        reelRef.current?.centerOn(spin.winnerIndex);
        setResultValue(spin.winner);
        return;
      }

      const reel = reelRef.current;
      if (!reel) {
        spinningRef.current = false;
        setSpinning(false);
        setResultValue(spin.winner);
        return;
      }

      reel.spinTo(spin.winnerIndex, remaining, () => {
        spinningRef.current = false;
        setSpinning(false);
        setResultValue(spin.winner);
        const latest = snapshotRef.current;
        if (latest) {
          setReelKillers(latest.killers);
        } else if (pendingKillersRef.current) {
          setReelKillers(pendingKillersRef.current);
        }
        pendingKillersRef.current = null;
      });
    },
    [setResultValue],
  );

  useEffect(() => {
    let cancelled = false;

    const unsubscribe = subscribeEvents((event) => {
      if (cancelled) return;
      if (event.type === 'state') {
        applySnapshot(event.snapshot);
      } else {
        applySpin(event.spin);
      }
    });

    fetchPortraits()
      .then((next) => {
        if (!cancelled) setPortraits(next);
      })
      .catch(() => {
        if (!cancelled) setPortraits({});
      });

    fetchSnapshot()
      .then((snap) => {
        if (!cancelled) applySnapshot(snap);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoading(false);
        setError(errorText(err, 'No se pudo cargar la lista de killers'));
      });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [applySnapshot, applySpin]);

  useEffect(() => {
    if (!snapshot) return;
    const target = initialCenterRef.current;
    if (target === null) return;
    initialCenterRef.current = null;
    reelRef.current?.centerOn(target);
  }, [snapshot]);

  const handleSpin = useCallback(async (): Promise<void> => {
    const current = snapshotRef.current;
    if (!current || current.killers.length === 0) return;
    if (spinningRef.current || spinPendingRef.current) return;
    spinPendingRef.current = true;
    setError(null);
    try {
      await requestSpin();
    } catch (err: unknown) {
      setError(errorText(err, 'No se pudo girar la ruleta'));
    } finally {
      spinPendingRef.current = false;
    }
  }, []);

  const handleAdd = useCallback(
    (name: string): void => {
      setError(null);
      void addCustom(name)
        .then((snap) => {
          applySnapshot(snap);
          setError(null);
        })
        .catch((err: unknown) => {
          setError(errorText(err, 'No se pudo agregar el killer'));
        });
    },
    [applySnapshot],
  );

  const handleRemove = useCallback(
    (name: string): void => {
      setError(null);
      void removeKiller(name)
        .then((snap) => {
          applySnapshot(snap);
          setError(null);
        })
        .catch((err: unknown) => {
          setError(errorText(err, 'No se pudo quitar el killer'));
        });
    },
    [applySnapshot],
  );

  const handleReset = useCallback((): void => {
    setError(null);
    void resetKillers()
      .then((snap) => {
        applySnapshot(snap);
        setError(null);
      })
      .catch((err: unknown) => {
        setError(errorText(err, 'No se pudo restablecer la lista'));
      });
  }, [applySnapshot]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable ||
          target.closest('button') !== null
        ) {
          return;
        }
      }
      event.preventDefault();
      void handleSpin();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSpin]);

  if (!snapshot) {
    if (overlay) return null;
    return (
      <div className="app">
        {error ? (
          <div className="error" role="alert">
            {error}
          </div>
        ) : (
          <div className="status">{loading ? 'Cargando…' : ''}</div>
        )}
      </div>
    );
  }

  return (
    <div className="app">
      <LootReel
        ref={reelRef}
        killers={reelKillers}
        portraits={portraits}
        onClick={overlay ? () => void handleSpin() : undefined}
      />
      <div id="result">
        {result ? (
          <WinnerReveal name={result} image={portraitFor(portraits, result)} />
        ) : snapshot.killers.length === 0 ? (
          'Agrega al menos 2 killers'
        ) : (
          ''
        )}
      </div>
      {!overlay ? (
        <>
          <div className="controls">
            <button
              id="spin-btn"
              type="button"
              disabled={spinning || snapshot.killers.length === 0}
              onClick={() => void handleSpin()}
            >
              GIRAR
            </button>
            <span id="pool-count">{snapshot.killers.length} killers</span>
          </div>
          <ManagePanel
            snapshot={snapshot}
            error={error}
            onAdd={handleAdd}
            onRemove={handleRemove}
            onReset={handleReset}
          />
        </>
      ) : null}
    </div>
  );
}
