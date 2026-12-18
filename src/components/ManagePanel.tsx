import { useState, type FormEvent, type ReactElement } from 'react';
import type { AppSnapshot } from '../../shared/types';
import { formatSavedAt } from '../format';

export interface ManagePanelProps {
  snapshot: AppSnapshot;
  error: string | null;
  onAdd: (name: string) => void;
  onRemove: (name: string) => void;
  onReset: () => void;
}

function statusText(snapshot: AppSnapshot): string {
  const count = snapshot.killers.length;
  const saved = formatSavedAt(snapshot.savedAt, new Date());
  if (snapshot.source === 'remote') return `${count} killers · actualizado ${saved}`;
  if (snapshot.source === 'cache') {
    return `${count} killers · usando última lista guardada (${saved})`;
  }
  return `${count} killers · lista incluida`;
}

export function ManagePanel(props: ManagePanelProps): ReactElement {
  const { snapshot, error, onAdd, onRemove, onReset } = props;
  const [name, setName] = useState('');
  const [copyLabel, setCopyLabel] = useState('Copiar URL del overlay');

  const overlayUrl = `${window.location.origin}/?overlay=1`;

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
      setCopyLabel('¡Copiado!');
    } catch {
      setCopyLabel('No se pudo copiar');
    }
  };

  return (
    <section id="panel">
      <h2>Gestionar killers</h2>
      <form id="add-form" onSubmit={handleSubmit}>
        <input
          id="add-input"
          placeholder="Nombre del killer"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit">Agregar</button>
      </form>
      <ul id="killer-list">
        {snapshot.killers.map((killer) => (
          <li key={killer}>
            <span>{killer}</span>
            <button
              type="button"
              aria-label={`Quitar ${killer}`}
              onClick={() => onRemove(killer)}
            >
              Quitar
            </button>
          </li>
        ))}
      </ul>
      <button type="button" id="reset-btn" onClick={onReset}>
        Restaurar lista
      </button>
      <div id="status">{statusText(snapshot)}</div>
      <div id="overlay-box">
        <span>URL para OBS (fuente Navegador):</span>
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
      {error ? (
        <div id="panel-error" role="alert">
          {error}
        </div>
      ) : null}
    </section>
  );
}
