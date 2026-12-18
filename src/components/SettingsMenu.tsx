import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactElement,
} from 'react';
import { MAX_SPIN_SECONDS, MIN_SPIN_SECONDS } from '../../shared/settings';
import type { AppSnapshot, RosterEntry, Settings, SpinDesign } from '../../shared/types';
import { formatSavedAt } from '../format';
import { portraitFor } from '../reel';
import { initials } from './KillerCard';

/** Opciones de tiempo visible del ganador en el overlay (0 = siempre). */
export const REVEAL_CHOICES = [5, 10, 20, 30, 0] as const;

const DESIGN_CHOICES: ReadonlyArray<{ value: SpinDesign; label: string }> = [
  { value: 'reel', label: 'Lootbox' },
  { value: 'cards', label: 'Cartas' },
  { value: 'slots', label: 'Tragamonedas' },
];

export interface SettingsMenuProps {
  open: boolean;
  snapshot: AppSnapshot;
  portraits: Record<string, string>;
  error: string | null;
  onClose: () => void;
  onAdd: (name: string) => void;
  onRemove: (name: string) => void;
  onRestore: (name: string) => void;
  onReset: () => void;
  onSettings: (patch: Partial<Settings>) => void;
  /** Reproduce un giro de muestra (fondo del giro y sonido del ganador) en esta ventana. */
  onPreviewSound: (volume: number) => void;
}


/** Espera tras mover el control de volumen antes de guardarlo. */
const VOLUME_SAVE_DELAY_MS = 250;

function sourceText(snapshot: AppSnapshot): string {
  const saved = formatSavedAt(snapshot.savedAt, new Date());
  if (snapshot.source === 'remote') return `Lista oficial actualizada ${saved}.`;
  if (snapshot.source === 'cache') return `Sin conexión: usando la lista guardada (${saved}).`;
  return 'Usando la lista incluida con la app.';
}

function revealLabel(seconds: number): string {
  return seconds === 0 ? 'Siempre' : `${seconds} s`;
}

function revealHint(seconds: number): string {
  return seconds === 0
    ? 'El ganador se queda en pantalla hasta el siguiente giro.'
    : `El ganador se ve ${seconds} segundos y el overlay vuelve a quedar vacío.`;
}

function RosterTile(props: {
  entry: RosterEntry;
  image: string | null;
  onToggle: () => void;
  onDelete: () => void;
}): ReactElement {
  const { entry, image, onToggle, onDelete } = props;
  const [failed, setFailed] = useState(false);
  const showImage = image !== null && !failed;
  const className = `roster-tile${entry.active ? ' is-active' : ''}${entry.custom ? ' is-custom' : ''}`;

  const face = (
    <>
      {showImage ? (
        <img src={image} alt="" onError={() => setFailed(true)} />
      ) : (
        <span className="roster-initials" aria-hidden="true">
          {initials(entry.name)}
        </span>
      )}
      <span className="roster-name">{entry.name}</span>
    </>
  );

  return (
    <li className={className}>
      {entry.custom ? (
        // Los personalizados siempre están en la ruleta: solo se pueden borrar.
        <div className="roster-toggle">{face}</div>
      ) : (
        <button
          type="button"
          className="roster-toggle"
          aria-pressed={entry.active}
          aria-label={`${entry.name}: ${entry.active ? 'en la ruleta' : 'fuera'}`}
          onClick={onToggle}
        >
          {face}
        </button>
      )}
      {entry.custom ? (
        <button
          type="button"
          className="roster-delete"
          aria-label={`Borrar ${entry.name}`}
          onClick={onDelete}
        >
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3 3l6 6M9 3l-6 6" />
          </svg>
        </button>
      ) : null}
    </li>
  );
}

export function SettingsMenu(props: SettingsMenuProps): ReactElement | null {
  const {
    open,
    snapshot,
    portraits,
    error,
    onClose,
    onAdd,
    onRemove,
    onRestore,
    onReset,
    onSettings,
    onPreviewSound,
  } = props;
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [copyLabel, setCopyLabel] = useState('Copiar');

  const overlayUrl = `${window.location.origin}/?overlay=1`;
  const { revealSeconds, spinSeconds, volume } = snapshot.settings;
  const [volumeDraft, setVolumeDraft] = useState(volume);
  const volumeTimer = useRef<number | null>(null);

  useEffect(() => {
    if (volumeTimer.current === null) setVolumeDraft(volume);
  }, [volume]);

  useEffect(
    () => () => {
      if (volumeTimer.current !== null) window.clearTimeout(volumeTimer.current);
    },
    [],
  );

  const changeVolume = (next: number): void => {
    setVolumeDraft(next);
    if (volumeTimer.current !== null) window.clearTimeout(volumeTimer.current);
    volumeTimer.current = window.setTimeout(() => {
      volumeTimer.current = null;
      onSettings({ volume: next });
    }, VOLUME_SAVE_DELAY_MS);
  };

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const roster = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q === ''
      ? snapshot.roster
      : snapshot.roster.filter((entry) => entry.name.toLowerCase().includes(q));
  }, [snapshot.roster, query]);

  if (!open) return null;

  const activeCount = snapshot.roster.filter((entry) => entry.active).length;

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onAdd(trimmed);
    setName('');
  };

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(overlayUrl);
      setCopyLabel('Copiada');
    } catch {
      setCopyLabel('No se pudo copiar');
    }
  };

  return (
    <div className="menu-layer">
      <div className="menu-scrim" onClick={onClose} aria-hidden="true" />
      <aside
        id="menu"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="menu"
      >
        <header className="menu-head">
          <h2 id={titleId}>Ajustes</h2>
          <button
            ref={closeRef}
            type="button"
            className="menu-close"
            aria-label="Cerrar ajustes"
            onClick={onClose}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </header>

        <div className="menu-body">
          <section className="menu-section design-section" aria-labelledby={`${titleId}-design`}>
            <h3 id={`${titleId}-design`}>Diseño</h3>
            <fieldset className="design-field">
              <legend>Diseño del sorteo</legend>
              <div className="segmented">
                {DESIGN_CHOICES.map((choice) => (
                  <label key={choice.value} className="segment">
                    <input
                      type="radio"
                      name="design"
                      value={choice.value}
                      checked={snapshot.settings.design === choice.value}
                      onChange={() => onSettings({ design: choice.value })}
                    />
                    <span>{choice.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="hint">
              Elige cómo se ve el sorteo en la ventana y en el overlay.
            </p>
          </section>

          <section className="menu-section" aria-labelledby={`${titleId}-obs`}>
            <h3 id={`${titleId}-obs`}>Overlay de OBS</h3>
            <fieldset className="reveal-field">
              <legend>Tiempo visible del ganador</legend>
              <div className="segmented">
                {REVEAL_CHOICES.map((seconds) => (
                  <label key={seconds} className="segment">
                    <input
                      type="radio"
                      name="reveal"
                      value={seconds}
                      checked={revealSeconds === seconds}
                      onChange={() => onSettings({ revealSeconds: seconds })}
                    />
                    <span>{revealLabel(seconds)}</span>
                  </label>
                ))}
              </div>
              <p className="hint">{revealHint(revealSeconds)}</p>
            </fieldset>
            <div className="volume-field">
              <div className="volume-head">
                <label htmlFor={`${titleId}-volume`}>Volumen de los sonidos</label>
                <output htmlFor={`${titleId}-volume`} id="volume-value">
                  {volumeDraft === 0 ? 'Silencio' : `${volumeDraft} %`}
                </output>
              </div>
              <div className="volume-row">
                <input
                  id={`${titleId}-volume`}
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={volumeDraft}
                  style={{ '--fill': `${volumeDraft}%` } as CSSProperties}
                  onChange={(event) => changeVolume(Number(event.target.value))}
                />
                <button
                  type="button"
                  id="preview-sound-btn"
                  disabled={volumeDraft === 0}
                  onClick={() => onPreviewSound(volumeDraft)}
                >
                  Probar
                </button>
              </div>
              <p className="hint">
                Suenan solo en el overlay. En OBS, activa «Controlar audio mediante OBS» en la
                fuente Navegador para mezclarlos.
              </p>
            </div>
            <div className="url-row">
              <code id="overlay-url">{overlayUrl}</code>
              <button
                type="button"
                id="copy-overlay-btn"
                onClick={() => {
                  void handleCopy();
                }}
              >
                {copyLabel}
              </button>
            </div>
            <p className="hint">Pégala en una fuente Navegador de OBS.</p>
          </section>

          <section className="menu-section" aria-labelledby={`${titleId}-spin`}>
            <h3 id={`${titleId}-spin`}>Giro</h3>
            <div className="stepper-row">
              <span id={`${titleId}-spin-label`}>Duración del giro</span>
              <div className="stepper" role="group" aria-labelledby={`${titleId}-spin-label`}>
                <button
                  type="button"
                  aria-label="Menos tiempo"
                  disabled={spinSeconds <= MIN_SPIN_SECONDS}
                  onClick={() => onSettings({ spinSeconds: spinSeconds - 1 })}
                >
                  −
                </button>
                <output id="spin-seconds" aria-live="polite">
                  {spinSeconds}
                  <small> s</small>
                </output>
                <button
                  type="button"
                  aria-label="Más tiempo"
                  disabled={spinSeconds >= MAX_SPIN_SECONDS}
                  onClick={() => onSettings({ spinSeconds: spinSeconds + 1 })}
                >
                  +
                </button>
              </div>
            </div>
          </section>

          <section className="menu-section roster-section" aria-labelledby={`${titleId}-killers`}>
            <div className="roster-head">
              <h3 id={`${titleId}-killers`}>Killers</h3>
              <span id="roster-count">
                {activeCount} de {snapshot.roster.length} en la ruleta
              </span>
            </div>
            <p className="hint">Toca un retrato para sacarlo o volver a meterlo.</p>
            <input
              type="search"
              className="roster-search"
              placeholder="Buscar killer"
              aria-label="Buscar killer"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {roster.length === 0 ? (
              <p className="roster-empty">Ningún killer coincide con «{query.trim()}».</p>
            ) : (
              <ul className="roster-grid" id="killer-list">
                {roster.map((entry) => (
                  <RosterTile
                    key={entry.name}
                    entry={entry}
                    image={portraitFor(portraits, entry.name)}
                    onToggle={() => (entry.active ? onRemove(entry.name) : onRestore(entry.name))}
                    onDelete={() => onRemove(entry.name)}
                  />
                ))}
              </ul>
            )}
            <form id="add-form" className="add-form" onSubmit={handleSubmit}>
              <input
                id="add-input"
                placeholder="Nombre del killer"
                aria-label="Nombre del killer nuevo"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <button type="submit">Agregar</button>
            </form>
            <div className="roster-foot">
              <span id="status">{sourceText(snapshot)}</span>
              <button type="button" id="reset-btn" className="link-btn" onClick={onReset}>
                Restaurar lista original
              </button>
            </div>
          </section>

          {error ? (
            <div id="panel-error" role="alert">
              {error}
            </div>
          ) : null}
          {snapshot.appVersion ? (
            <p className="hint app-version">Versión {snapshot.appVersion}</p>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
