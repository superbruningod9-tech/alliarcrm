import { createHash } from "node:crypto";

export type SecurityAuditOutcome = "ok" | "denied" | "error" | "duplicate" | "ignored";

export interface SecurityAuditEvent {
  tenantId?: string | null;
  actorUserId?: string | null;
  actorKeyId?: string | null;
  route: string;
  action: string;
  outcome: SecurityAuditOutcome;
  reason?: string | null;
  ip?: string | null;
  requestId?: string | null;
  meta?: Record<string, unknown>;
}

function hashIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const salt = process.env["SECURITY_AUDIT_IP_SALT"] || "alliar-security";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

function safeMeta(meta: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!meta) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (/secret|token|password|authorization|signature|apikey|api_key/i.test(k)) {
      out[k] = "[redacted]";
      continue;
    }
    if (typeof v === "string") out[k] = v.slice(0, 500);
    else if (typeof v === "number" || typeof v === "boolean" || v === null) out[k] = v;
    else out[k] = "[complex]";
  }
  return out;
}

export async function logSecurityAudit(event: SecurityAuditEvent): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const row = {
      tenant_id: event.tenantId ?? null,
      actor_user_id: event.actorUserId ?? null,
      actor_key_id: event.actorKeyId ?? null,
      route: event.route.slice(0, 200),
      action: event.action.slice(0, 100),
      outcome: event.outcome,
      reason: event.reason?.slice(0, 500) ?? null,
      ip_hash: hashIp(event.ip),
      request_id: event.requestId?.slice(0, 200) ?? null,
      meta: safeMeta(event.meta),
    };
    const { error } = await (supabaseAdmin as any).from("security_audit_log").insert(row);
    if (error) {
      const msg = String(error.message || "").toLowerCase();
      if (error.code === "42P01" || msg.includes("does not exist")) return; // migration not applied yet
      console.warn("[security-audit] insert failed", error.message);
    }
  } catch (e) {
    console.warn("[security-audit] failed", e);
  }
}
