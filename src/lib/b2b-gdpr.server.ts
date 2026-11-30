import type { B2BContext } from "./b2b.server";

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message || "").toLowerCase();
  return e.code === "42P01" || e.code === "PGRST205" || msg.includes("does not exist") || msg.includes("could not find the table");
}

import type { Json } from '@/integrations/supabase/types';

export interface B2BExportBundle {
  tenantId: string;
  exportedAt: string;
  jobs: Json[];
  companies: Json[];
  webhooks: Json[];
  apiKeys: { id: string; name: string; prefix: string; created_at: string }[];
}

/** Exporta todos os dados B2B do tenant (LGPD — portabilidade). */
export async function exportB2BTenantData(context: B2BContext, tenantId: string): Promise<B2BExportBundle> {
  const { authorizeB2B } = await import("./b2b.server");
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as any;

  const [jobs, companies, webhooks, apiKeys] = await Promise.all([
    sb.from("b2b_jobs").select("*").eq("tenant_id", tenantId),
    sb.from("b2b_companies").select("*").eq("tenant_id", tenantId),
    sb.from("b2b_webhooks").select("id, url, events, active, created_at").eq("tenant_id", tenantId),
    sb.from("b2b_api_keys").select("id, name, key_prefix, created_at").eq("tenant_id", tenantId),
  ]);

  return {
    tenantId,
    exportedAt: new Date().toISOString(),
    jobs: (jobs.data ?? []) as Json[],
    companies: (companies.data ?? []) as Json[],
    webhooks: (webhooks.data ?? []) as Json[],
    apiKeys: (apiKeys.data ?? []).map((row: any) => ({
      id: row.id,
      name: row.name,
      prefix: row.key_prefix,
      created_at: row.created_at,
    })),
  };
}

/** Remove dados B2B com mais de `retentionDays` dias (retenção). */
export async function purgeB2BTenantData(context: B2BContext, tenantId: string, retentionDays: number) {
  const { authorizeB2B } = await import("./b2b.server");
  await authorizeB2B(context, tenantId);
  const days = Math.max(1, Math.min(Math.trunc(retentionDays || 90), 3650));
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as any;

  const results: Record<string, number> = {};
  for (const table of ["b2b_jobs", "b2b_enrichment_cache"]) {
    const { data, error } = await sb
      .from(table)
      .delete()
      .eq("tenant_id", tenantId)
      .lt("created_at", cutoff)
      .select("id");
    if (error && !isMissingTableError(error)) throw error;
    results[table] = (data ?? []).length;
  }

  // b2b_companies não tem created_at obrigatório na mesma semântica; usa enriched_at.
  const { data: companies, error: companiesError } = await sb
    .from("b2b_companies")
    .delete()
    .eq("tenant_id", tenantId)
    .lt("enriched_at", cutoff)
    .select("id");
  if (companiesError && !isMissingTableError(companiesError)) throw companiesError;
  results["b2b_companies"] = (companies ?? []).length;

  return { retentionDays: days, cutoff, removed: results };
}
