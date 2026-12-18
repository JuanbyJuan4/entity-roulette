import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSnapshot, SpinEvent } from '../shared/types';
import {
  addCustom,
  fetchSnapshot,
  removeKiller,
  requestSpin,
  resetKillers,
  subscribeEvents,
} from './api';
import { ManagePanel } from './components/ManagePanel';
import { Wheel, type WheelHandle } from './components/Wheel';

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function App() {
  const overlay = new URLSearchParams(window.location.search).get('overlay') === '1';

  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [wheelKillers, setWheelKillers] = useState<string[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const wheelRef = useRef<WheelHandle | null>(null);
  const snapshotRef = useRef<AppSnapshot | null>(null);
  const spinningRef = useRef(false);
  const spinRequestRef = useRef(false);
  const initializedRef = useRef(false);
  const pendingKillersRef = useRef<string[] | null>(null);
  const initialRotationAppliedRef = useRef(false);

  useEffect(() => {
    if (!overlay) return;
    document.documentElement.classList.add('overlay');
    document.body.classList.add('overlay');
    return () => {
      document.documentElement.classList.remove('overlay');
      document.body.classList.remove('overlay');
    };
  }, [overlay]);

  const applySnapshot = useCallback((snap: AppSnapshot): void => {
    snapshotRef.current = snap;
    setSnapshot(snap);
    setLoading(false);

    if (!initializedRef.current) {
      initializedRef.current = true;
      setWheelKillers(snap.killers);
      setResult(snap.lastSpin?.winner ?? null);
      return;
    }

    if (spinningRef.current) {
      pendingKillersRef.current = snap.killers;
    } else {
      setWheelKillers(snap.killers);
    }
  }, []);

  const applySpin = useCallback((spin: SpinEvent): void => {
    spinRequestRef.current = false;
    spinningRef.current = true;
    setSpinning(true);
    setResult(null);

    const elapsed = Date.now() - spin.startedAt;
    const remaining = spin.durationMs - elapsed;

    if (remaining <= 0) {
      spinRequestRef.current = false;
      spinningRef.current = false;
      setSpinning(false);
      wheelRef.current?.setRotation(spin.rotation);
      setResult(spin.winner);
      if (snapshotRef.current) {
        setWheelKillers(snapshotRef.current.killers);
      }
      pendingKillersRef.current = null;
      return;
    }

    const wheel = wheelRef.current;
    if (!wheel) {
      spinRequestRef.current = false;
      spinningRef.current = false;
      setSpinning(false);
      setResult(spin.winner);
      return;
    }

    wheel.spinTo(spin.rotation, remaining, () => {
      spinRequestRef.current = false;
      spinningRef.current = false;
      setSpinning(false);
      setResult(spin.winner);
      const latest = snapshotRef.current;
      if (latest) {
        setWheelKillers(latest.killers);
      } else if (pendingKillersRef.current) {
        setWheelKillers(pendingKillersRef.current);
      }
      pendingKillersRef.current = null;
    });
  }, []);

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
    if (!snapshot || initialRotationAppliedRef.current) return;
    initialRotationAppliedRef.current = true;
    wheelRef.current?.setRotation(snapshot.lastSpin?.rotation ?? 0);
  }, [snapshot]);

  const handleSpin = useCallback((): void => {
    const current = snapshotRef.current;
    if (!current || current.killers.length === 0) return;
    if (spinningRef.current || spinRequestRef.current) return;
    spinRequestRef.current = true;
    setError(null);
    void requestSpin().catch((err: unknown) => {
      spinRequestRef.current = false;
      setError(errorText(err, 'No se pudo girar la rueda'));
    });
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
      handleSpin();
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
      {overlay && error ? (
        <div className="error" role="alert">
          {error}
        </div>
      ) : null}
      <Wheel
        ref={wheelRef}
        killers={wheelKillers}
        onClick={overlay ? handleSpin : undefined}
      />
      <div id="result">
        {result ?? (snapshot.killers.length === 0 ? 'Agrega al menos 2 killers' : '')}
      </div>
      {!overlay ? (
        <>
          <div className="controls">
            <button
              id="spin-btn"
              type="button"
              disabled={spinning || snapshot.killers.length === 0}
              onClick={handleSpin}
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
