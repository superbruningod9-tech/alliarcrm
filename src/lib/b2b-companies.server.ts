import { b2bCompany, type B2BCompany } from "./b2b";
import { entityKey, loadB2BIcp, resolveEntities, scoreIcp } from "./b2b-quality";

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

/**
 * Persiste o payload corporativo rico por tenant + domínio.
 * Tolerante a migration pendente: nunca derruba o enriquecimento.
 */
export async function upsertB2BCompanies(
  tenantId: string,
  provider: string,
  rows: B2BCompany[],
  sources: string[] = [provider]
): Promise<void> {
  const resolved = resolveEntities(rows).filter((row) => row.domain);
  if (!resolved.length) return;

  const icp = loadB2BIcp();
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const now = new Date().toISOString();
    const { error } = await sb.from("b2b_companies").upsert(
      resolved.map((row) => ({
        tenant_id: tenantId,
        domain: row.domain,
        entity_key: entityKey(row),
        name: row.name,
        company: row.company,
        attributes: row,
        provider,
        sources,
        icp_score: scoreIcp(row, icp).score,
        enriched_at: now,
        updated_at: now,
      })),
      { onConflict: "tenant_id,domain" }
    );
    if (error && !isMissingTableError(error)) {
      console.error("B2B company persistence failed", error.message);
    }
  } catch (e) {
    if (!isMissingTableError(e)) {
      console.error("B2B company persistence failed", e instanceof Error ? e.message : e);
    }
  }
}

/**
 * Empresas já enriquecidas anteriormente para este tenant (pré-checagem de
 * duplicados). Retorna mapa domínio → payload rico.
 */
export async function readKnownCompanies(
  tenantId: string,
  domains: string[]
): Promise<Map<string, B2BCompany>> {
  const found = new Map<string, B2BCompany>();
  if (!domains.length) return found;

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data, error } = await sb
      .from("b2b_companies")
      .select("domain, attributes")
      .eq("tenant_id", tenantId)
      .in("domain", domains);
    if (error) {
      if (isMissingTableError(error)) return found;
      throw error;
    }
    for (const row of (data ?? []) as { domain: string; attributes: unknown }[]) {
      const parsed = b2bCompany.safeParse(row.attributes);
      if (parsed.success) found.set(row.domain, parsed.data);
    }
  } catch (e) {
    if (!isMissingTableError(e)) {
      console.error("B2B known company read failed", e instanceof Error ? e.message : e);
    }
  }
  return found;
}

/** Marca/atualiza o status de uso da empresa no funil (após importação). */
export async function markCompaniesImported(tenantId: string, domains: string[]): Promise<void> {
  if (!domains.length) return;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { error } = await sb
      .from("b2b_companies")
      .update({ imported_at: new Date().toISOString() })
      .eq("tenant_id", tenantId)
      .in("domain", domains);
    if (error && !isMissingTableError(error)) {
      console.error("B2B import flag failed", error.message);
    }
  } catch (e) {
    if (!isMissingTableError(e)) {
      console.error("B2B import flag failed", e instanceof Error ? e.message : e);
    }
  }
}
