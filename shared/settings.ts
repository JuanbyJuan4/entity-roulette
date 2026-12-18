import type { Settings, SpinDesign, StoredSettings } from './types';

export const DEFAULT_REVEAL_SECONDS = 10;
export const MAX_REVEAL_SECONDS = 120;
export const MIN_SPIN_SECONDS = 2;
export const MAX_SPIN_SECONDS = 15;
export const DEFAULT_VOLUME = 60;
export const SPIN_DESIGNS = ['reel', 'cards', 'slots'] as const;
export const DEFAULT_DESIGN: SpinDesign = 'reel';

export function defaultStoredSettings(): StoredSettings {
  return { revealSeconds: null, spinSeconds: null, volume: null, design: null };
}

/** Segundos visibles válidos: entero de 0 (siempre visible) a MAX_REVEAL_SECONDS. */
export function isValidRevealSeconds(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_REVEAL_SECONDS
  );
}

/** Duración del giro válida: entero de MIN_SPIN_SECONDS a MAX_SPIN_SECONDS. */
export function isValidSpinSeconds(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_SPIN_SECONDS &&
    value <= MAX_SPIN_SECONDS
  );
}

/** Volumen válido: entero de 0 a 100. */
export function isValidVolume(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
}

export function isValidDesign(value: unknown): value is SpinDesign {
  return typeof value === 'string' && (SPIN_DESIGNS as readonly string[]).includes(value);
}

export function parseStoredSettings(value: unknown): StoredSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return defaultStoredSettings();
  }
  const raw = value as Record<string, unknown>;
  return {
    revealSeconds: isValidRevealSeconds(raw.revealSeconds) ? raw.revealSeconds : null,
    spinSeconds: isValidSpinSeconds(raw.spinSeconds) ? raw.spinSeconds : null,
    volume: isValidVolume(raw.volume) ? raw.volume : null,
    design: isValidDesign(raw.design) ? raw.design : null,
  };
}

export function effectiveSettings(stored: StoredSettings, defaultSpinMs: number): Settings {
  return {
    revealSeconds: stored.revealSeconds ?? DEFAULT_REVEAL_SECONDS,
    spinSeconds: stored.spinSeconds ?? Math.round(defaultSpinMs / 1000),
    volume: stored.volume ?? DEFAULT_VOLUME,
    design: stored.design ?? DEFAULT_DESIGN,
  };
}
