import type { B2BContext } from "./b2b.server";
import { logSecurityAudit } from "@/lib/security/audit.server";

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message || "").toLowerCase();
  return e.code === "42P01" || e.code === "PGRST205" || msg.includes("does not exist") || msg.includes("could not find the table");
}

export interface B2BWebhook {
  id: string;
  url: string;
  events: string[];
  active: boolean;
  created_at: string;
}

export async function listB2BWebhooks(context: B2BContext, tenantId: string): Promise<B2BWebhook[]> {
  const { authorizeB2B } = await import("./b2b.server");
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as any;
  const { data, error } = await sb
    .from("b2b_webhooks")
    .select("id, url, events, active, created_at")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false });
  if (error) {
    if (isMissingTableError(error)) return [];
    throw error;
  }
  return (data ?? []).map((row: any) => ({
    id: row.id,
    url: row.url,
    events: row.events ?? [],
    active: row.active,
    created_at: row.created_at,
  }));
}

export async function createB2BWebhook(
  context: B2BContext,
  tenantId: string,
  input: { url: string; events: string[]; secret?: string }
) {
  const { authorizeB2B } = await import("./b2b.server");
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as any;
  const secret = input.secret || `whsec_${crypto.randomUUID().replace(/-/g, "")}`;
  const { data, error } = await sb
    .from("b2b_webhooks")
    .insert({ tenant_id: tenantId, url: input.url, secret, events: input.events, created_by: context.userId })
    .select("id, created_at")
    .single();
  if (error) {
    if (isMissingTableError(error)) throw Error("Webhooks indisponíveis: aplique a migration 20261130_b2b_webhooks.sql.");
    throw error;
  }
  void logSecurityAudit({ tenantId, actorUserId: context.userId, route: "/b2b/webhooks", action: "b2b_webhook_create", outcome: "ok", meta: { webhookId: data.id, events: input.events?.length ?? 0 } });
  return { id: data.id, secret, createdAt: data.created_at };
}

export async function deleteB2BWebhook(context: B2BContext, tenantId: string, webhookId: string) {
  const { authorizeB2B } = await import("./b2b.server");
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const sb = supabaseAdmin as any;
  const { error } = await sb.from("b2b_webhooks").delete().eq("id", webhookId).eq("tenant_id", tenantId);
  if (error) {
    if (isMissingTableError(error)) return { deleted: false };
    throw error;
  }
  void logSecurityAudit({ tenantId, actorUserId: context.userId, route: "/b2b/webhooks", action: "b2b_webhook_delete", outcome: "ok", meta: { webhookId } });
  return { deleted: true };
}

/** Disparo best-effort para webhooks ativos do tenant que assinam o evento. */
export async function dispatchB2BWebhook(tenantId: string, event: string, payload: unknown): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb = supabaseAdmin as any;
    const { data, error } = await sb
      .from("b2b_webhooks")
      .select("id, url, secret")
      .eq("tenant_id", tenantId)
      .eq("active", true)
      .contains("events", [event]);
    if (error || !data?.length) return;

    const body = JSON.stringify({ event, payload, sentAt: new Date().toISOString() });
    await Promise.allSettled(
      (data as { id: string; url: string; secret: string }[]).map(async (hook) => {
        const signature = createHmacSignature(hook.secret, body);
        try {
          await fetch(hook.url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Alliar-Signature": signature, "X-Alliar-Event": event },
            body,
            signal: AbortSignal.timeout(8000),
          });
        } catch (e) {
          console.warn(`B2B webhook ${hook.id} failed`, e instanceof Error ? e.message : e);
        }
      })
    );
  } catch (e) {
    if (!isMissingTableError(e)) console.warn("B2B webhook dispatch failed", e instanceof Error ? e.message : e);
  }
}

function createHmacSignature(secret: string, body: string): string {
  const { createHmac } = require("node:crypto");
  return createHmac("sha256", secret).update(body).digest("hex");
}
