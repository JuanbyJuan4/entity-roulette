import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractKillers, isValidRemoteKillers } from '../shared/killers-source';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/characters.json', import.meta.url), 'utf8'));

describe('extractKillers', () => {
  it('filtra killers del objeto indexado, recorta y deduplica', () => {
    expect(extractKillers(fixture)).toEqual(['The Trapper', 'The Nurse', 'The Onryō', 'The Terrifier', 'The Twins']);
  });
  it('acepta array de objetos y array de strings', () => {
    expect(extractKillers([{ name: 'The Hag', role: 'KILLER' }, { name: 'Meg', role: 'survivor' }])).toEqual(['The Hag']);
    expect(extractKillers([' The Wraith ', '', 'the wraith', 'The Blight'])).toEqual(['The Wraith', 'The Blight']);
  });
  it('lanza con formato inesperado', () => {
    for (const bad of [null, 42, 'x', { foo: 'bar' }, {}, [{ id: 1 }]]) {
      expect(() => extractKillers(bad)).toThrowError('Formato de respuesta inesperado');
    }
  });
  it('lanza si no hay killers', () => {
    expect(() => extractKillers([{ name: 'Dwight', role: 'survivor' }])).toThrowError('La fuente no contiene killers');
  });
});

describe('isValidRemoteKillers', () => {
  it('exige mínimo 20 y strings no vacíos', () => {
    expect(isValidRemoteKillers(Array.from({ length: 20 }, (_, i) => `K${i}`))).toBe(true);
    expect(isValidRemoteKillers(Array.from({ length: 19 }, (_, i) => `K${i}`))).toBe(false);
    expect(isValidRemoteKillers([...Array.from({ length: 19 }, (_, i) => `K${i}`), '  '])).toBe(false);
  });
});
