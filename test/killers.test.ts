import { describe, expect, it } from 'vitest';
import { addCustomEdits, effectiveKillers, norm, removeKillerEdits, resetEdits } from '../shared/killers';

const empty = () => ({ removed: [], custom: [] });

describe('norm', () => {
  it('recorta y pasa a minúsculas', () => {
    expect(norm('  The Onryō ')).toBe('the onryō');
  });
});

describe('effectiveKillers', () => {
  it('mantiene orden remoto, añade custom al final y deduplica', () => {
    const edits = { removed: ['  the nurse '], custom: ['My Killer', 'The Trapper', 'my killer', ''] };
    expect(effectiveKillers(['The Trapper', 'The Nurse', 'The Shape', 'the trapper'], edits))
      .toEqual(['The Trapper', 'The Shape', 'My Killer']);
  });
  it('excluye removed aunque cambien mayúsculas/espacios', () => {
    const edits = { removed: ['the onryō'], custom: ['THE ONRYŌ', 'Nuevo'] };
    expect(effectiveKillers(['The Onryō'], edits)).toEqual(['Nuevo']);
  });
});

describe('addCustomEdits', () => {
  it('ignora vacíos y devuelve ediciones equivalentes', () => {
    expect(addCustomEdits(empty(), '   ')).toEqual(empty());
  });
  it('no duplica case-insensitive y no muta la entrada', () => {
    const input = { removed: [], custom: ['The Nurse'] };
    const out = addCustomEdits(input, 'the nurse');
    expect(out).toEqual(input);
    expect(input.custom).toEqual(['The Nurse']);
  });
  it('re-agregar saca de removed y añade al final', () => {
    const out = addCustomEdits({ removed: ['the nurse', 'other'], custom: [] }, '  The Nurse ');
    expect(out).toEqual({ removed: ['other'], custom: ['The Nurse'] });
  });
});

describe('removeKillerEdits', () => {
  it('añade normalizado a removed sin duplicar y quita de custom', () => {
    const input = { removed: ['the nurse'], custom: ['The Nurse', 'The Shape'] };
    const out = removeKillerEdits(input, ' THE NURSE ');
    expect(out).toEqual({ removed: ['the nurse'], custom: ['The Shape'] });
    expect(input.custom).toEqual(['The Nurse', 'The Shape']);
  });
});

describe('resetEdits', () => {
  it('devuelve listas vacías', () => {
    expect(resetEdits()).toEqual(empty());
  });
});
