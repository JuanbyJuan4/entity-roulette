export function formatSavedAt(savedAt: string | null, now: Date = new Date()): string {
  if (!savedAt) return 'sin fecha';
  const savedTime = new Date(savedAt).getTime();
  if (Number.isNaN(savedTime)) return 'sin fecha';

  const diff = now.getTime() - savedTime;
  if (diff < 60_000) return 'hace instantes';
  if (diff < 3_600_000) return `hace ${Math.floor(diff / 60_000)} min`;
  if (diff < 86_400_000) return `hace ${Math.floor(diff / 3_600_000)} h`;
  return `hace ${Math.floor(diff / 86_400_000)} días`;
}
