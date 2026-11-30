import { b2bCompany, type B2BCompany } from "./b2b";

export const DEFAULT_CACHE_DAYS = 30;

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message || "").toLowerCase();
  return (
    e.code === "42P01" ||
    e.code === "PGRST205" ||
    e.code === "42703" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

/** TTL do cache de enriquecimento (0 desativa o cache). */
export function cacheTtlDays(): number {
  const raw = Number(process.env["B2B_ENRICHMENT_CACHE_DAYS"] ?? DEFAULT_CACHE_DAYS);
  if (!Number.isFinite(raw)) return DEFAULT_CACHE_DAYS;
  return Math.min(Math.max(Math.trunc(raw), 0), 365);
}

/**
 * Mantém a ordem dos domínios pedidos e usa o cache como fonte primária.
 * Resultados sem domínio (ou de domínio não solicitado) ficam no final.
 */
export function mergeDomainResults(
  domains: string[],
  cached: Map<string, B2BCompany>,
  fresh: B2BCompany[]
): B2BCompany[] {
  const freshByDomain = new Map<string, B2BCompany>();
  for (const row of fresh) {
    if (row.domain && !freshByDomain.has(row.domain)) freshByDomain.set(row.domain, row);
  }

  const merged: B2BCompany[] = [];
  const used = new Set<string>();
  for (const domain of domains) {
    const row = cached.get(domain) ?? freshByDomain.get(domain);
    if (row) {
      merged.push(row);
      used.add(domain);
    }
  }

  for (const row of fresh) {
    if (!row.domain || !used.has(row.domain)) merged.push(row);
  }
  return merged;
}

export function splitDomainsByCache(domains: string[], cached: Map<string, B2BCompany>) {
  return {
    cachedDomains: domains.filter((domain) => cached.has(domain)),
    missingDomains: domains.filter((domain) => !cached.has(domain)),
  };
}

export async function readCachedDomains(
  tenantId: string,
  provider: string,
  domains: string[]
): Promise<Map<string, B2BCompany>> {
  const found = new Map<string, B2BCompany>();
  if (!domains.length || cacheTtlDays() <= 0) return found;

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data, error } = await sb
      .from("b2b_enrichment_cache")
      .select("domain, payload, expires_at")
      .eq("tenant_id", tenantId)
      .eq("provider", provider)
      .in("domain", domains)
      .gt("expires_at", new Date().toISOString());

    if (error) {
      if (isMissingTableError(error)) return found;
      throw error;
    }
    for (const row of (data ?? []) as { domain: string; payload: unknown }[]) {
      const parsed = b2bCompany.safeParse(row.payload);
      if (parsed.success) found.set(row.domain, parsed.data);
    }
  } catch (e) {
    if (isMissingTableError(e)) return found;
    console.error("B2B enrichment cache read failed", e instanceof Error ? e.message : e);
  }
  return found;
}

export async function writeCachedDomains(
  tenantId: string,
  provider: string,
  rows: B2BCompany[]
): Promise<void> {
  const days = cacheTtlDays();
  const cacheable = rows.filter((row) => row.domain);
  if (days <= 0 || !cacheable.length) return;

  const now = new Date();
  const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { error } = await sb.from("b2b_enrichment_cache").upsert(
      cacheable.map((row) => ({
        tenant_id: tenantId,
        provider,
        domain: row.domain,
        payload: row,
        fetched_at: now.toISOString(),
        expires_at: expiresAt,
      })),
      { onConflict: "tenant_id,provider,domain" }
    );
    if (error && !isMissingTableError(error)) {
      console.error("B2B enrichment cache write failed", error.message);
    }
  } catch (e) {
    if (!isMissingTableError(e)) {
      console.error("B2B enrichment cache write failed", e instanceof Error ? e.message : e);
    }
  }
}
