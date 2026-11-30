// Mapa de calor de densidade empresarial a partir de coordenadas reais.

export interface HeatPoint { lat: number; lng: number; weight: number; }

export interface HeatGrid {
  cells: { lat: number; lng: number; count: number; intensity: number }[];
  maxCount: number;
  totalCount: number;
}

export function buildHeatGrid(points: HeatPoint[], cellSizeDeg = 0.01): HeatGrid {
  const buckets = new Map<string, { lat: number; lng: number; count: number; weight: number }>();
  for (const p of points) {
    const key = `${Math.floor(p.lat / cellSizeDeg)}:${Math.floor(p.lng / cellSizeDeg)}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.weight += p.weight;
    } else {
      buckets.set(key, { lat: p.lat, lng: p.lng, count: 1, weight: p.weight });
    }
  }
  const cells = [...buckets.values()].map((b) => ({ lat: b.lat, lng: b.lng, count: b.count, intensity: 0 }));
  const maxCount = cells.reduce((m, c) => Math.max(m, c.count), 0) || 1;
  for (const c of cells) c.intensity = c.count / maxCount;
  return { cells, maxCount, totalCount: points.length };
}

export function filterHeatPoints(points: HeatPoint[], filter: { category?: string; minScore?: number }): HeatPoint[] {
  // Filtering is done by caller before building grid; this is a pass-through helper.
  return points;
}
