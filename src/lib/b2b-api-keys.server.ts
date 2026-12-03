import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { B2BContext } from "./b2b.server";
import { logSecurityAudit } from "@/lib/security/audit.server";

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message || "").toLowerCase();
  return e.code === "42P01" || e.code === "PGRST205" || msg.includes("does not exist") || msg.includes("could not find the table");
}

function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export interface B2BApiKey {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export async function issueB2BApiKey(context: B2BContext, tenantId: string, name: string) {
  const { authorizeB2B } = await import("./b2b.server");
  await authorizeB2B(context, tenantId);
  const raw = `alliar_${randomBytes(24).toString("base64url")}`;
  const prefix = raw.slice(0, 12);
  const hash = hashKey(raw);

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as any;
  const { data, error } = await sb
    .from("b2b_api_keys")
    .insert({ tenant_id: tenantId, name, key_prefix: prefix, key_hash: hash, created_by: context.userId })
    .select("id, created_at")
    .single();
  if (error) {
    if (isMissingTableError(error)) throw Error("API keys indisponíveis: aplique a migration 20261130_b2b_api_keys.sql.");
    throw error;
  }
  void logSecurityAudit({ tenantId, actorUserId: context.userId, route: "/b2b/api-keys", action: "b2b_api_key_issue", outcome: "ok", meta: { keyId: data.id, prefix } });
  return { id: data.id, key: raw, prefix, createdAt: data.created_at };
}

export async function listB2BApiKeys(context: B2BContext, tenantId: string): Promise<B2BApiKey[]> {
  const { authorizeB2B } = await import("./b2b.server");
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as any;
  const { data, error } = await sb
    .from("b2b_api_keys")
    .select("id, name, key_prefix, created_at, last_used_at, revoked_at")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false });
  if (error) {
    if (isMissingTableError(error)) return [];
    throw error;
  }
  return (data ?? []).map((row: any) => ({
    id: row.id,
    name: row.name,
    prefix: row.key_prefix,
    created_at: row.created_at,
    last_used_at: row.last_used_at,
    revoked_at: row.revoked_at,
  }));
}

export async function revokeB2BApiKey(context: B2BContext, tenantId: string, keyId: string) {
  const { authorizeB2B } = await import("./b2b.server");
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as any;
  const { error } = await sb
    .from("b2b_api_keys")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", keyId)
    .eq("tenant_id", tenantId);
  if (error) {
    if (isMissingTableError(error)) return { revoked: false };
    throw error;
  }
  void logSecurityAudit({ tenantId, actorUserId: context.userId, route: "/b2b/api-keys", action: "b2b_api_key_revoke", outcome: "ok", meta: { keyId } });
  return { revoked: true };
}

/** Resolve uma API key para contexto B2B (ou null se inválida/revogada). */
export async function authenticateB2BApiKey(request: Request): Promise<B2BContext | null> {
  const provided = request.headers.get("x-b2b-api-key");
  if (!provided) return null;

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data, error } = await sb
      .from("b2b_api_keys")
      .select("id, tenant_id, created_by, key_hash, revoked_at")
      .eq("key_hash", hashKey(provided))
      .maybeSingle();
    if (error || !data || data.revoked_at) return null;

    // Comparação em tempo constante contra o hash armazenado.
    const providedHash = Buffer.from(hashKey(provided));
    const storedHash = Buffer.from(data.key_hash);
    if (providedHash.length !== storedHash.length || !timingSafeEqual(providedHash, storedHash)) return null;

    await sb
      .from("b2b_api_keys")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", data.id);

    // Para contexto de API key, usamos service role no servidor mas exigimos authorizeB2B/tenant binding em cada opera??o.
    return { supabase: supabaseAdmin as any, userId: data.created_by, tenantId: data.tenant_id, viaApiKey: true } as B2BContext;
  } catch {
    return null;
  }
}
