export interface KillerEdits {
  removed: string[];
  custom: string[];
}

export interface LastRemote {
  killers: string[];
  savedAt: string;
}

export interface SpinEvent {
  spinId: string;
  winner: string;
  winnerIndex: number;
  durationMs: number;
  startedAt: number;
}

export type SpinDesign = 'reel' | 'cards' | 'slots';

/** Ajustes guardados. `null` = usar el valor por defecto. */
export interface StoredSettings {
  /** Segundos que el overlay deja ver al ganador; 0 = no se oculta. */
  revealSeconds: number | null;
  /** Segundos que dura el giro. */
  spinSeconds: number | null;
  /** Volumen de los sonidos del overlay, de 0 (silencio) a 100. */
  volume: number | null;
  /** Diseño del sorteo; `null` = Lootbox (reel). */
  design: SpinDesign | null;
}

/** Ajustes efectivos que recibe la interfaz. */
export interface Settings {
  revealSeconds: number;
  spinSeconds: number;
  volume: number;
  design: SpinDesign;
}

export interface PersistedState {
  edits: KillerEdits;
  lastRemote: LastRemote | null;
  lastSpin: SpinEvent | null;
  settings: StoredSettings;
}

/** Un killer conocido: los activos están en la ruleta; los personalizados se pueden borrar. */
export interface RosterEntry {
  name: string;
  active: boolean;
  custom: boolean;
}

export type KillerSource = 'remote' | 'cache' | 'seed';

export interface AppSnapshot {
  killers: string[];
  source: KillerSource;
  savedAt: string | null;
  lastSpin: SpinEvent | null;
  roster: RosterEntry[];
  settings: Settings;
  /** Versión de la app instalada; ausente al desarrollar con Vite. */
  appVersion?: string | null;
  /** Versión nueva ya descargada, lista para instalar al reiniciar. */
  updateReady?: string | null;
}

export type AppEvent =
  | { type: 'state'; snapshot: AppSnapshot }
  | { type: 'spin'; spin: SpinEvent };

export interface SeedFile {
  updatedAt: string;
  source: string;
  killers: string[];
}

export interface SeedData {
  killers: string[];
  updatedAt: string | null;
}
