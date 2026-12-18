export interface SpinStageHandle {
  spinTo(winner: string, durationMs: number, onDone: () => void): void;
  centerOn(winner: string | null): void;
}

export interface SpinStageProps {
  killers: string[];
  portraits: Record<string, string>;
  onClick?: () => void;
  onSpeed?: (speed: number) => void;
}
