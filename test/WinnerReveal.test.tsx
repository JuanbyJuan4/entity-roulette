// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { WinnerReveal } from '../src/components/WinnerReveal';

afterEach(cleanup);

describe('WinnerReveal', () => {
  it('muestra solo la foto grande y el nombre, sin texto GANADOR', () => {
    const { container } = render(
      <WinnerReveal name="The Nurse" image="/portraits/the-nurse.png" />,
    );

    const img = screen.getByAltText('The Nurse') as HTMLImageElement;
    expect(img.tagName).toBe('IMG');
    expect(img.getAttribute('src')).toBe('/portraits/the-nurse.png');

    const name = container.querySelector('.winner-name');
    expect(name?.textContent).toBe('The Nurse');

    const visible = container.textContent ?? '';
    expect(visible).not.toContain('GANADOR');
    expect(visible.replace('The Nurse', '').trim()).toBe('');
  });

  it('sin imagen muestra placeholder de iniciales', () => {
    render(<WinnerReveal name="The Onryō" image={null} />);

    const placeholder =
      document.querySelector('.winner-placeholder') ??
      document.querySelector('.killer-card-placeholder');
    expect(placeholder?.textContent).toBe('TO');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('si la imagen falla muestra placeholder', () => {
    render(<WinnerReveal name="The Nurse" image="/portraits/the-nurse.png" />);

    fireEvent.error(screen.getByAltText('The Nurse'));

    expect(screen.queryByAltText('The Nurse')).toBeNull();
    const placeholder =
      document.querySelector('.winner-placeholder') ??
      document.querySelector('.killer-card-placeholder');
    expect(placeholder?.textContent).toBe('TN');
  });
});
