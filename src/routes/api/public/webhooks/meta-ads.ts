import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { processMetaAdsWebhook } from "@/lib/integrations";
import {
  checkWebhookRateLimit,
  getClientIp,
  getTenantId,
  jsonError,
  jsonSuccess,
  readRawBodyWithLimit,
  timingSafeStringEqual,
  verifyHmacSha256Signature,
} from "@/middleware/webhookSecurity";
import { logSecurityAudit } from "@/lib/security/audit.server";

const metaAdsSchema = z.object({
  leadName: z.string().trim().min(1).max(200),
  leadPhone: z.string().trim().max(60).optional().default(""),
  leadEmail: z.string().trim().max(320).optional().default(""),
  campaignName: z.string().trim().max(200).optional(),
  adName: z.string().trim().max(200).optional(),
  formId: z.string().trim().max(200).optional(),
  eventId: z.string().trim().max(200).optional(),
});

const memoryIdem = new Map<string, number>();
function seen(key: string): boolean {
  const now = Date.now();
  if (memoryIdem.size > 5000) {
    for (const [k, ts] of memoryIdem) if (now - ts > 24 * 3600 * 1000) memoryIdem.delete(k);
    if (memoryIdem.size > 5000) memoryIdem.clear();
  }
  if (memoryIdem.has(key)) return true;
  memoryIdem.set(key, now);
  return false;
}

async function reserve(tenantId: string, eventKey: string) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any).from("webhook_events").insert({
      tenant_id: tenantId, source: "meta_ads", event_key: eventKey, status: "received",
    });
    if (!error) return { duplicate: false };
    const msg = String(error.message || "").toLowerCase();
    if (error.code === "23505" || msg.includes("duplicate") || msg.includes("unique")) return { duplicate: true };
    if (error.code === "42P01" || msg.includes("does not exist")) return { duplicate: seen(`${tenantId}:meta_ads:${eventKey}`) };
    return { duplicate: false }; // fail-open on storage error would be bad for dedupe, but we already authenticated; log
  } catch {
    return { duplicate: seen(`${tenantId}:meta_ads:${eventKey}`) };
  }
}

export const Route = createFileRoute("/api/public/webhooks/meta-ads")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ip = getClientIp(request);
        if (!(await checkWebhookRateLimit(`meta-ads-verify:${ip}`, 30, 60_000))) return jsonError(429, "Too many requests");
        const url = new URL(request.url);
        const mode = url.searchParams.get("hub.mode");
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge");
        const verify = process.env["META_WEBHOOK_VERIFY_TOKEN"] || process.env["META_VERIFY_TOKEN"];
        if (mode === "subscribe" && verify && timingSafeStringEqual(token, verify)) {
          return new Response(challenge ?? "", { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
        return jsonError(403, "Forbidden");
      },
      POST: async ({ request }) => {
        const tenantId = getTenantId(request);
        const ip = getClientIp(request);
        if (!(await checkWebhookRateLimit(`meta-ads:${tenantId}:${ip}`, 60, 60_000))) { void logSecurityAudit({ tenantId, route: "/api/public/webhooks/meta-ads", action: "meta_ads_webhook", outcome: "denied", reason: "rate_limit", ip }); return jsonError(429, "Too many requests"); }

        const rawBody = await readRawBodyWithLimit(request, 1_048_576);
        if (!rawBody.ok) return rawBody.response;
        const raw = rawBody.text;

        const appSecret = process.env["META_APP_SECRET"];
        const hubSig = request.headers.get("x-hub-signature-256");
        const bearer = request.headers.get("authorization")?.startsWith("Bearer ") ? request.headers.get("authorization")!.slice(7).trim() : null;
        const apiToken = process.env["API_WEBHOOK_TOKEN"];

        let authed = false;
        if (appSecret && hubSig) {
          authed = verifyHmacSha256Signature(raw, hubSig, appSecret);
        } else if (apiToken && bearer) {
          authed = timingSafeStringEqual(bearer, apiToken);
        } else if (appSecret || apiToken) {
          authed = false;
        } else {
          void logSecurityAudit({ tenantId, route: "/api/public/webhooks/meta-ads", action: "meta_ads_webhook", outcome: "denied", reason: "not_configured", ip }); return jsonError(503, "Webhook n?o configurado");
        }
        if (!authed) { void logSecurityAudit({ tenantId, route: "/api/public/webhooks/meta-ads", action: "meta_ads_webhook", outcome: "denied", reason: "invalid_auth", ip }); return jsonError(401, "Unauthorized"); }

        let payload: unknown;
        try { payload = JSON.parse(raw); } catch { return jsonError(400, "Invalid JSON body"); }
        const parsed = metaAdsSchema.safeParse(payload);
        if (!parsed.success) return jsonError(400, "Payload validation error");

        const eventKey = parsed.data.eventId || `${parsed.data.leadPhone}:${parsed.data.leadEmail}:${parsed.data.campaignName || ""}:${parsed.data.formId || ""}`.slice(0, 300);
        const dedupe = await reserve(tenantId, eventKey);
        if (dedupe.duplicate) { void logSecurityAudit({ tenantId, route: "/api/public/webhooks/meta-ads", action: "meta_ads_webhook", outcome: "duplicate", ip }); return jsonSuccess({ ok: true, duplicate: true }); }

        try {
          const result = await processMetaAdsWebhook({
            tenantId,
            leadName: parsed.data.leadName,
            leadPhone: parsed.data.leadPhone || "",
            ...(parsed.data.leadEmail ? { leadEmail: parsed.data.leadEmail } : {}),
            ...(parsed.data.campaignName ? { campaignName: parsed.data.campaignName } : {}),
            ...(parsed.data.adName ? { adName: parsed.data.adName } : {}),
            ...(parsed.data.formId ? { formId: parsed.data.formId } : {}),
          });
          void logSecurityAudit({ tenantId, route: "/api/public/webhooks/meta-ads", action: "meta_ads_webhook", outcome: "ok", ip, meta: { leadId: result.leadId } }); return jsonSuccess({ ok: true, leadId: result.leadId });
        } catch (e) {
          console.error("[meta-ads webhook]", e);
          return jsonError(500, "Webhook processing failed");
        }
      },
    },
  },
});
