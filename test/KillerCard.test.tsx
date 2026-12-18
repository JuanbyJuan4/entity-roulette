// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { KillerCard } from '../src/components/KillerCard';

afterEach(cleanup);

describe('KillerCard', () => {
  it('con imagen muestra <img> con alt y src, y el nombre', () => {
    render(<KillerCard name="The Nurse" image="/portraits/the-nurse.png" />);

    const img = screen.getByAltText('The Nurse') as HTMLImageElement;
    expect(img.tagName).toBe('IMG');
    expect(img.getAttribute('src')).toBe('/portraits/the-nurse.png');
    expect(screen.getByText('The Nurse')).toBeTruthy();
    expect(document.querySelector('.killer-card-placeholder')).toBeNull();
  });

  it('sin imagen muestra iniciales de hasta dos palabras', () => {
    const { unmount } = render(<KillerCard name="The Onryō" image={null} />);
    expect(document.querySelector('.killer-card-placeholder')?.textContent).toBe('TO');
    unmount();

    render(<KillerCard name="" image={null} />);
    expect(document.querySelector('.killer-card-placeholder')?.textContent).toBe('?');
  });

  it('si la imagen falla cambia a placeholder', () => {
    render(<KillerCard name="The Nurse" image="/portraits/the-nurse.png" />);

    fireEvent.error(screen.getByAltText('The Nurse'));

    expect(screen.queryByAltText('The Nurse')).toBeNull();
    expect(document.querySelector('.killer-card-placeholder')?.textContent).toBe('TN');
  });

  it('aplica la clase highlight cuando corresponde', () => {
    const { container, rerender } = render(
      <KillerCard name="The Nurse" image={null} highlight />,
    );
    expect(container.querySelector('.killer-card')?.classList.contains('highlight')).toBe(true);

    rerender(<KillerCard name="The Nurse" image={null} />);
    expect(container.querySelector('.killer-card')?.classList.contains('highlight')).toBe(false);
  });
});
