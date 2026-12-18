// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ManagePanel } from '../src/components/ManagePanel';
import { formatSavedAt } from '../src/format';
import type { AppSnapshot } from '../shared/types';

const BASE_SNAPSHOT: AppSnapshot = {
  killers: ['The Trapper', 'The Nurse', 'The Shape'],
  source: 'seed',
  savedAt: null,
  lastSpin: null,
};

function renderPanel(overrides: Partial<AppSnapshot> = {}, error: string | null = null) {
  const onAdd = vi.fn();
  const onRemove = vi.fn();
  const onReset = vi.fn();
  render(
    <ManagePanel
      snapshot={{ ...BASE_SNAPSHOT, ...overrides }}
      error={error}
      onAdd={onAdd}
      onRemove={onRemove}
      onReset={onReset}
    />,
  );
  return { onAdd, onRemove, onReset };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  try {
    delete (navigator as unknown as { clipboard?: unknown }).clipboard;
  } catch {
    // navigator.clipboard no configurable: nada que limpiar.
  }
});

describe('ManagePanel', () => {
  it('renderiza killers, agrega con trim y limpia el input; ignora vacíos', () => {
    const { onAdd } = renderPanel();

    expect(document.getElementById('panel')).toBeTruthy();
    expect(screen.getByText('Gestionar killers')).toBeTruthy();
    const input = screen.getByPlaceholderText('Nombre del killer') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Agregar' })).toBeTruthy();
    expect(screen.getByText('The Trapper')).toBeTruthy();
    expect(screen.getByText('The Nurse')).toBeTruthy();
    expect(screen.getByText('The Shape')).toBeTruthy();

    const form = document.getElementById('add-form');
    expect(form).toBeTruthy();

    fireEvent.change(input, { target: { value: '  The Nurse  ' } });
    fireEvent.submit(form as HTMLFormElement);

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith('The Nurse');
    expect(input.value).toBe('');

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.submit(form as HTMLFormElement);

    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('quitar killer y restaurar lista llaman a sus callbacks', () => {
    const { onRemove, onReset } = renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Quitar The Shape' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith('The Shape');

    fireEvent.click(screen.getByRole('button', { name: 'Restaurar lista' }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('estado exacto para source remote', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:10:00.000Z'));
    renderPanel({ source: 'remote', savedAt: '2026-12-17T12:05:00.000Z' });
    expect(document.getElementById('status')?.textContent).toBe(
      '3 killers · actualizado hace 5 min',
    );
  });

  it('estado exacto para source cache', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:10:00.000Z'));
    renderPanel({ source: 'cache', savedAt: '2026-12-17T12:05:00.000Z' });
    expect(document.getElementById('status')?.textContent).toBe(
      '3 killers · usando última lista guardada (hace 5 min)',
    );
  });

  it('estado exacto para source seed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:10:00.000Z'));
    renderPanel({ source: 'seed', savedAt: null });
    expect(document.getElementById('status')?.textContent).toBe('3 killers · lista incluida');
  });

  it('muestra la URL del overlay y la copia al portapapeles', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    renderPanel();

    const url = `${window.location.origin}/?overlay=1`;
    expect(document.getElementById('overlay-url')?.textContent).toBe(url);

    const button = screen.getByRole('button', { name: 'Copiar URL del overlay' });
    fireEvent.click(button);

    await waitFor(() => expect(button.textContent).toBe('¡Copiado!'));
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it('muestra "No se pudo copiar" si falla el portapapeles', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denegado'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    renderPanel();

    const button = screen.getByRole('button', { name: 'Copiar URL del overlay' });
    fireEvent.click(button);

    await waitFor(() => expect(button.textContent).toBe('No se pudo copiar'));
  });

  it('muestra el error en #panel-error con role alert', () => {
    renderPanel({}, 'Fallo');
    const panelError = document.getElementById('panel-error');
    expect(panelError).toBeTruthy();
    expect(panelError?.textContent).toBe('Fallo');
    expect(panelError?.getAttribute('role')).toBe('alert');
  });
});

describe('formatSavedAt', () => {
  const NOW = new Date('2026-12-17T12:10:00.000Z');

  it('devuelve "sin fecha" para null o fecha inválida', () => {
    expect(formatSavedAt(null, NOW)).toBe('sin fecha');
    expect(formatSavedAt('no-es-fecha', NOW)).toBe('sin fecha');
  });

  it('devuelve "hace instantes" para menos de 60 s', () => {
    expect(formatSavedAt('2026-12-17T12:09:30.000Z', NOW)).toBe('hace instantes');
  });

  it('devuelve minutos para menos de 60 min', () => {
    expect(formatSavedAt('2026-12-17T12:05:00.000Z', NOW)).toBe('hace 5 min');
  });

  it('devuelve horas para menos de 24 h', () => {
    expect(formatSavedAt('2026-12-17T09:10:00.000Z', NOW)).toBe('hace 3 h');
  });

  it('devuelve días a partir de 24 h', () => {
    expect(formatSavedAt('2026-12-15T12:10:00.000Z', NOW)).toBe('hace 2 días');
  });
});
