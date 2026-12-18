import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DEFAULT_DESIGN } from '../shared/settings';
import type { AppSnapshot, Settings, SpinDesign, SpinEvent } from '../shared/types';
import {
  addCustom,
  fetchPortraits,
  fetchSnapshot,
  installUpdate,
  removeKiller,
  requestSpin,
  resetKillers,
  restoreKiller,
  saveSettings,
  subscribeEvents,
} from './api';
import { CardsStage } from './components/CardsStage';
import { LootReel } from './components/LootReel';
import { SettingsMenu } from './components/SettingsMenu';
import { SlotMachineStage } from './components/SlotMachineStage';
import { WinnerReveal } from './components/WinnerReveal';
import { portraitFor } from './reel';
import { createSoundPlayer, type SoundPlayer } from './sound';
import type { SpinStageHandle } from './stage';

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function App() {
  const overlay = new URLSearchParams(window.location.search).get('overlay') === '1';

  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [activeDesign, setActiveDesign] = useState<SpinDesign>(DEFAULT_DESIGN);
  const [reelKillers, setReelKillers] = useState<string[]>([]);
  const [portraits, setPortraits] = useState<Record<string, string>>({});
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // En el overlay solo se muestra algo desde que empieza un giro.
  const [overlayShown, setOverlayShown] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const soundRef = useRef<SoundPlayer | null>(null);
  const volumeRef = useRef(60);

  const sound = useCallback((): SoundPlayer => {
    soundRef.current ??= createSoundPlayer(volumeRef.current);
    return soundRef.current;
  }, []);

  const reelRef = useRef<SpinStageHandle | null>(null);
  const snapshotRef = useRef<AppSnapshot | null>(null);
  const spinningRef = useRef(false);
  const spinPendingRef = useRef(false);
  const initializedRef = useRef(false);
  const pendingKillersRef = useRef<string[] | null>(null);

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
    setResult(next);
  }, []);

  const applySnapshot = useCallback(
    (snap: AppSnapshot): void => {
      snapshotRef.current = snap;
      setSnapshot(snap);
      volumeRef.current = snap.settings.volume;
      soundRef.current?.setVolume(snap.settings.volume);
      // El overlay descarga los sonidos ya, para que el primer giro los use.
      if (overlay) sound().preload();
      setLoading(false);

      if (!initializedRef.current) {
        initializedRef.current = true;
        // Sincroniza la escena inicial con el diseño guardado para evitar montar
        // Lootbox un instante de más, pero nunca la cambia con un giro en curso.
        if (!spinningRef.current) setActiveDesign(snap.settings.design);
        setReelKillers(snap.killers);
        setResultValue(snap.lastSpin ? snap.lastSpin.winner : null);
        return;
      }

      if (spinningRef.current) {
        pendingKillersRef.current = snap.killers;
        return;
      }

      setReelKillers(snap.killers);
    },
    [overlay, setResultValue, sound],
  );

  const applySpin = useCallback(
    (spin: SpinEvent): void => {
      spinningRef.current = true;
      setSpinning(true);
      setOverlayShown(true);
      setResultValue(null);
      // Los sonidos solo suenan en el overlay de OBS.
      if (overlay) sound().unlock();

      const remaining = spin.durationMs - (Date.now() - spin.startedAt);

      if (remaining <= 0) {
        spinningRef.current = false;
        setSpinning(false);
        const latest = snapshotRef.current;
        if (latest) setReelKillers(latest.killers);
        pendingKillersRef.current = null;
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

      reel.spinTo(spin.winner, remaining, () => {
        spinningRef.current = false;
        setSpinning(false);
        setResultValue(spin.winner);
        if (overlay) sound().reveal();
        const latest = snapshotRef.current;
        if (latest) {
          setReelKillers(latest.killers);
        } else if (pendingKillersRef.current) {
          setReelKillers(pendingKillersRef.current);
        }
        pendingKillersRef.current = null;
      });
    },
    [overlay, setResultValue, sound],
  );

  const handleSpeed = useCallback(
    (speed: number): void => {
      sound().spinSpeed(speed);
    },
    [sound],
  );

  const handlePreviewSound = useCallback(
    (volume: number): void => {
      const player = sound();
      player.setVolume(volume);
      player.unlock();
      player.preview();
    },
    [sound],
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

  const desiredDesign = snapshot?.settings.design ?? DEFAULT_DESIGN;

  useEffect(() => {
    if (!spinning && !spinningRef.current) setActiveDesign(desiredDesign);
  }, [desiredDesign, spinning]);

  useLayoutEffect(() => {
    if (!snapshot || spinning || spinningRef.current) return;
    if (reelKillers.length === 0) {
      reelRef.current?.centerOn(null);
      return;
    }
    const winner =
      result !== null && reelKillers.includes(result) ? result : reelKillers[0];
    reelRef.current?.centerOn(winner);
  }, [snapshot, reelKillers, result, spinning, activeDesign]);

  // Segundos que el overlay deja ver al ganador (0 = hasta el siguiente giro).
  const revealSeconds = snapshot?.settings.revealSeconds ?? 10;

  useEffect(() => {
    if (!overlay || !overlayShown || spinning || revealSeconds === 0) return;
    const timer = window.setTimeout(() => setOverlayShown(false), revealSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [overlay, overlayShown, spinning, revealSeconds]);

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

  const handleRestore = useCallback(
    (name: string): void => {
      setError(null);
      void restoreKiller(name)
        .then((snap) => {
          applySnapshot(snap);
          setError(null);
        })
        .catch((err: unknown) => {
          setError(errorText(err, 'No se pudo volver a meter el killer'));
        });
    },
    [applySnapshot],
  );

  const handleSettings = useCallback(
    (patch: Partial<Settings>): void => {
      setError(null);
      void saveSettings(patch)
        .then((snap) => {
          applySnapshot(snap);
          setError(null);
        })
        .catch((err: unknown) => {
          setError(errorText(err, 'No se pudieron guardar los ajustes'));
        });
    },
    [applySnapshot],
  );

  const [installing, setInstalling] = useState(false);

  const handleInstallUpdate = useCallback((): void => {
    setError(null);
    setInstalling(true);
    void installUpdate().catch((err: unknown) => {
      setInstalling(false);
      setError(errorText(err, 'No se pudo instalar la actualización'));
    });
  }, []);

  const closeMenu = useCallback((): void => {
    setMenuOpen(false);
    menuButtonRef.current?.focus();
  }, []);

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
      if (menuOpen) return;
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
  }, [handleSpin, menuOpen]);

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

  const stageProps = {
    killers: reelKillers,
    portraits,
    onClick: overlay ? () => void handleSpin() : undefined,
    onSpeed: overlay ? handleSpeed : undefined,
  };

  return (
    <div className={overlay && !overlayShown ? 'app overlay-hidden' : 'app'}>
      {activeDesign === 'cards' ? (
        <CardsStage ref={reelRef} {...stageProps} />
      ) : activeDesign === 'slots' ? (
        <SlotMachineStage ref={reelRef} {...stageProps} />
      ) : (
        <LootReel ref={reelRef} {...stageProps} />
      )}
      <div id="result">
        {snapshot.killers.length === 0 ? (
          'Agrega al menos 2 killers'
        ) : result ? (
          <WinnerReveal name={result} image={portraitFor(portraits, result)} />
        ) : (
          ''
        )}
      </div>
      {!overlay ? (
        <>
          <header className="app-brand">
            <h1 className="app-title">Entity Roulette</h1>
            {snapshot.appVersion ? (
              <span className="app-brand-version">v{snapshot.appVersion}</span>
            ) : null}
          </header>
          <div className="controls">
            <button
              id="spin-btn"
              type="button"
              disabled={spinning || snapshot.killers.length === 0}
              onClick={() => void handleSpin()}
            >
              Girar
            </button>
            <span id="pool-count">{snapshot.killers.length} {snapshot.killers.length === 1 ? 'killer' : 'killers'} en la ruleta</span>
          </div>
          <button
            ref={menuButtonRef}
            type="button"
            id="menu-btn"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3 5h14M3 10h14M3 15h14" />
            </svg>
            Ajustes
          </button>
          {snapshot.updateReady ? (
            <div className="update-banner" role="status">
              <span>
                La versión {snapshot.updateReady} está lista. Se instala al cerrar la app, o
                ahora si reinicias.
              </span>
              <button
                type="button"
                id="update-btn"
                disabled={installing}
                onClick={handleInstallUpdate}
              >
                {installing ? 'Reiniciando…' : 'Reiniciar y actualizar'}
              </button>
            </div>
          ) : null}
          {error && !menuOpen ? (
            <div className="error" role="alert">
              {error}
            </div>
          ) : null}
          <SettingsMenu
            open={menuOpen}
            snapshot={snapshot}
            portraits={portraits}
            error={error}
            onClose={closeMenu}
            onAdd={handleAdd}
            onRemove={handleRemove}
            onRestore={handleRestore}
            onReset={handleReset}
            onSettings={handleSettings}
            onPreviewSound={handlePreviewSound}
          />
        </>
      ) : null}
    </div>
  );
}
