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
  rotation: number;
  durationMs: number;
  startedAt: number;
}

export interface PersistedState {
  edits: KillerEdits;
  lastRemote: LastRemote | null;
  lastSpin: SpinEvent | null;
}

export type KillerSource = 'remote' | 'cache' | 'seed';

export interface AppSnapshot {
  killers: string[];
  source: KillerSource;
  savedAt: string | null;
  lastSpin: SpinEvent | null;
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
