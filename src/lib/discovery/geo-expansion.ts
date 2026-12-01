// Expansão geográfica inteligente: dobra o raio gradualmente, evita re-pesquisar.

export interface ExpansionStep {
  radiusKm: number;
  cellsSearched: Set<string>;
}

export const EXPANSION_SEQUENCE = [5, 10, 20, 30, 50];

export function nextRadius(current: number, max = 50): number | null {
  const idx = EXPANSION_SEQUENCE.findIndex((r) => r > current);
  if (idx === -1) return null;
  const next = EXPANSION_SEQUENCE[idx]!;
  return next <= max ? next : null;
}

export function shouldExpand(resultsCount: number, threshold = 10): boolean {
  return resultsCount < threshold;
}

export function mergeCellsSearched(...sets: Set<string>[]): Set<string> {
  const out = new Set<string>();
  for (const s of sets) for (const c of s) out.add(c);
  return out;
}

export function cellKey(lat: number, lng: number, radiusKm: number): string {
  return `${lat.toFixed(3)}:${lng.toFixed(3)}:${radiusKm}`;
}
