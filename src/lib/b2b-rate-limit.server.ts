/**
 * Rate limit em memória para chamadas de enriquecimento B2B.
 *
 * Observação de arquitetura: cada instância serverless tem seu próprio mapa,
 * então isto protege contra loops/cliques repetidos na mesma instância, não
 * substitui um limitador distribuído (Redis/Postgres) para múltiplas réplicas.
 */
const buckets = new Map<string, number[]>();

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  now?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export function checkB2BRateLimit(key: string, options: RateLimitOptions): RateLimitResult {
  const { limit, windowMs } = options;
  if (!Number.isFinite(limit) || limit <= 0) {
    return { allowed: true, remaining: Number.POSITIVE_INFINITY, retryAfterMs: 0 };
  }

  const now = options.now ?? Date.now();
  const hits = (buckets.get(key) ?? []).filter((timestamp) => now - timestamp < windowMs);

  if (hits.length >= limit) {
    buckets.set(key, hits);
    const oldest = hits[0] ?? now;
    return { allowed: false, remaining: 0, retryAfterMs: Math.max(windowMs - (now - oldest), 0) };
  }

  hits.push(now);
  buckets.set(key, hits);
  return { allowed: true, remaining: Math.max(limit - hits.length, 0), retryAfterMs: 0 };
}

export function resetB2BRateLimitForTests(): void {
  buckets.clear();
}
