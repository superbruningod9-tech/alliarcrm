/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { generateApiKey, hashApiKey } from "./lead-ingest.server";

const tenantInput = z.object({ tenantId: z.string().uuid() });

async function assertAdmin(context: any, tenantId: string) {
  const sb = context.supabase as any;
  const { data, error } = await sb
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw error;
  if (data?.role !== "admin")
    throw new Error("Somente administradores podem gerenciar chaves de API.");
}

export const listTenantApiKeys = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => tenantInput.parse(input))
  .handler(async ({ context, data }) => {
    await assertAdmin(context, data.tenantId);
    const sb = context.supabase as any;
    const { data: rows, error } = await sb
      .from("tenant_api_keys")
      .select("id,name,key_prefix,scopes,last_used_at,revoked_at,created_at,created_by")
      .eq("tenant_id", data.tenantId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return rows ?? [];
  });

export const createTenantApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    tenantInput
      .extend({ name: z.string().trim().min(1).max(80).default("Chave n8n") })
      .parse(input),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context, data.tenantId);
    const { raw, prefix, hash } = generateApiKey();
    const sb = context.supabase as any;
    const { data: row, error } = await sb
      .from("tenant_api_keys")
      .insert({
        tenant_id: data.tenantId,
        created_by: context.userId,
        name: data.name.trim().slice(0, 80),
        key_prefix: prefix,
        key_hash: hash,
        scopes: ["leads:ingest"],
      })
      .select("id,name,key_prefix,scopes,created_at")
      .single();
    if (error) throw error;
    return { ...row, secret: raw };
  });

export const revokeTenantApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => tenantInput.extend({ keyId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    await assertAdmin(context, data.tenantId);
    const sb = context.supabase as any;
    const { error } = await sb
      .from("tenant_api_keys")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", data.keyId)
      .eq("tenant_id", data.tenantId);
    if (error) throw error;
    return { ok: true };
  });

export const listLeadIngestLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    tenantInput.extend({ limit: z.number().int().min(1).max(50).default(20) }).parse(input),
  )
  .handler(async ({ context, data }) => {
    await assertAdmin(context, data.tenantId);
    const sb = context.supabase as any;
    const { data: rows, error } = await sb
      .from("lead_ingest_log")
      .select(
        "id,source,status,received_count,accepted_count,merged_count,rejected_count,errors,created_at,idempotency_key,api_key_id",
      )
      .eq("tenant_id", data.tenantId)
      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (error) throw error;
    return rows ?? [];
  });
