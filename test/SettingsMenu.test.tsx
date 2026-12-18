// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsMenu } from '../src/components/SettingsMenu';
import type { AppSnapshot } from '../shared/types';

const BASE_SNAPSHOT: AppSnapshot = {
  killers: ['The Trapper', 'The Nurse', 'The Shape'],
  source: 'seed',
  savedAt: null,
  lastSpin: null,
  roster: [
    { name: 'The Trapper', active: true, custom: false },
    { name: 'The Nurse', active: true, custom: false },
    { name: 'The Shape', active: true, custom: false },
  ],
  settings: { revealSeconds: 10, spinSeconds: 4, volume: 60, design: 'reel' },
};

function renderMenu(snapshot: AppSnapshot = BASE_SNAPSHOT) {
  const onSettings = vi.fn();
  render(
    <SettingsMenu
      open
      snapshot={snapshot}
      portraits={{}}
      error={null}
      onClose={vi.fn()}
      onAdd={vi.fn()}
      onRemove={vi.fn()}
      onRestore={vi.fn()}
      onReset={vi.fn()}
      onSettings={onSettings}
      onPreviewSound={vi.fn()}
    />,
  );
  return { onSettings };
}

afterEach(cleanup);

describe('SettingsMenu selector Diseño', () => {
  it('muestra las opciones Lootbox, Cartas y Tragamonedas con Lootbox marcado por defecto', () => {
    renderMenu();

    expect(screen.getByRole('heading', { name: 'Diseño' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Diseño del sorteo' })).toBeTruthy();
    expect(
      screen.getByText('Elige cómo se ve el sorteo en la ventana y en el overlay.'),
    ).toBeTruthy();

    const lootbox = screen.getByRole('radio', { name: 'Lootbox' }) as HTMLInputElement;
    const cards = screen.getByRole('radio', { name: 'Cartas' }) as HTMLInputElement;
    const slots = screen.getByRole('radio', { name: 'Tragamonedas' }) as HTMLInputElement;
    expect(lootbox.value).toBe('reel');
    expect(cards.value).toBe('cards');
    expect(slots.value).toBe('slots');
    expect(lootbox.checked).toBe(true);
    expect(cards.checked).toBe(false);
    expect(slots.checked).toBe(false);
  });

  it('mantiene las demás secciones del menú', () => {
    renderMenu();

    expect(screen.getByRole('heading', { name: 'Overlay de OBS' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Giro' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Killers' })).toBeTruthy();
  });

  it('la sección Diseño aparece antes que Overlay de OBS en el DOM', () => {
    renderMenu();

    const design = screen.getByRole('heading', { name: 'Diseño' });
    const overlay = screen.getByRole('heading', { name: 'Overlay de OBS' });
    expect(
      design.compareDocumentPosition(overlay) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('clic en Cartas llama a onSettings con design cards', () => {
    const { onSettings } = renderMenu();

    fireEvent.click(screen.getByRole('radio', { name: 'Cartas' }));
    expect(onSettings).toHaveBeenCalledWith({ design: 'cards' });
  });

  it('clic en Tragamonedas llama a onSettings con design slots', () => {
    const { onSettings } = renderMenu();

    fireEvent.click(screen.getByRole('radio', { name: 'Tragamonedas' }));
    expect(onSettings).toHaveBeenCalledWith({ design: 'slots' });
  });

  it('con design cards en el snapshot marca Cartas', () => {
    renderMenu({
      ...BASE_SNAPSHOT,
      settings: { ...BASE_SNAPSHOT.settings, design: 'cards' },
    });

    expect((screen.getByRole('radio', { name: 'Lootbox' }) as HTMLInputElement).checked).toBe(
      false,
    );
    expect((screen.getByRole('radio', { name: 'Cartas' }) as HTMLInputElement).checked).toBe(true);
    expect(
      (screen.getByRole('radio', { name: 'Tragamonedas' }) as HTMLInputElement).checked,
    ).toBe(false);
  });
});
