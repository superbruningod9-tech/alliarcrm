import { createFileRoute } from "@tanstack/react-router";
import {
  checkWebhookRateLimit,
  getClientIp,
  jsonError,
  jsonSuccess,
  readRawBodyWithLimit,
  timingSafeStringEqual,
  verifyHmacSha256Signature,
} from "@/middleware/webhookSecurity";
import { logSecurityAudit } from "@/lib/security/audit.server";

function extractMessageId(body: any): string | null {
  const msgs = body?.entry?.[0]?.changes?.[0]?.value?.messages;
  if (!Array.isArray(msgs)) return null;
  const id = msgs.find((m: any) => typeof m?.id === "string")?.id;
  return typeof id === "string" ? id.slice(0, 200) : null;
}

export const Route = createFileRoute("/api/public/webhooks/meta-messages")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ip = getClientIp(request);
        if (!(await checkWebhookRateLimit(`meta-msg-verify:${ip}`, 30, 60_000))) {
          return jsonError(429, "Too many requests");
        }
        const url = new URL(request.url);
        const mode = url.searchParams.get("hub.mode");
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge");
        const verify = process.env["META_WEBHOOK_VERIFY_TOKEN"];
        if (mode === "subscribe" && verify && timingSafeStringEqual(token, verify)) {
          return new Response(challenge ?? "", {
            status: 200,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
        return jsonError(403, "Forbidden");
      },
      POST: async ({ request }) => {
        const ip = getClientIp(request);
        if (!(await checkWebhookRateLimit(`meta-msg:${ip}`, 120, 60_000))) {
          void logSecurityAudit({ route: "/api/public/webhooks/meta-messages", action: "meta_messages_webhook", outcome: "denied", reason: "rate_limit", ip });
          return jsonError(429, "Too many requests");
        }

        const secret = process.env["META_APP_SECRET"];
        if (!secret) {
          // Falha expl?cita: n?o aceitar webhook sem segredo configurado.
          void logSecurityAudit({ route: "/api/public/webhooks/meta-messages", action: "meta_messages_webhook", outcome: "denied", reason: "not_configured", ip }); return jsonError(503, "Webhook n?o configurado");
        }

        const rawBody = await readRawBodyWithLimit(request, 1_048_576);
        if (!rawBody.ok) return rawBody.response;
        const raw = rawBody.text;

        if (!verifyHmacSha256Signature(raw, request.headers.get("x-hub-signature-256"), secret)) {
          void logSecurityAudit({ route: "/api/public/webhooks/meta-messages", action: "meta_messages_webhook", outcome: "denied", reason: "invalid_signature", ip }); return jsonError(401, "Invalid signature");
        }

        let body: any;
        try {
          body = JSON.parse(raw);
        } catch {
          return jsonError(400, "Invalid JSON");
        }

        const tenantId = process.env["META_WEBHOOK_TENANT_ID"];
        if (!tenantId) void logSecurityAudit({ route: "/api/public/webhooks/meta-messages", action: "meta_messages_webhook", outcome: "denied", reason: "tenant_not_configured", ip }); return jsonError(503, "Webhook tenant n?o configurado");

        // Idempot?ncia best-effort por message id (Meta pode reenviar).
        const mid = extractMessageId(body);
        if (mid) {
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { data: existing } = await supabaseAdmin
              .from("whatsapp_messages")
              .select("id")
              .eq("wa_id", mid)
              .maybeSingle();
            if (existing?.id) { void logSecurityAudit({ tenantId, route: "/api/public/webhooks/meta-messages", action: "meta_messages_webhook", outcome: "duplicate", ip }); return jsonSuccess({ ok: true, duplicate: true }); }
          } catch {
            // Se a checagem falhar, segue com upsert ignoreDuplicates abaixo.
          }
        }

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          for (const entry of body.entry ?? []) {
            for (const change of entry.changes ?? []) {
              const value = change.value ?? {};
              for (const msg of value.messages ?? []) {
                const from = String(msg.from ?? "").replace(/\D/g, "");
                const msgBody =
                  msg.text?.body ??
                  msg.button?.text ??
                  msg.interactive?.button_reply?.title ??
                  `[${msg.type ?? "message"}]`;
                const contact = { id: null as string | null };
                if (from) {
                  const byPhone = await supabaseAdmin
                    .from("contacts")
                    .select("id")
                    .eq("tenant_id", tenantId)
                    .or(`phone.eq.${from},phone.eq.+${from}`)
                    .limit(1)
                    .maybeSingle();
                  if (byPhone.data?.id) contact.id = byPhone.data.id as string;
                }
                let leadId: string | null = null;
                if (contact.id) {
                  const { data: lead } = await supabaseAdmin
                    .from("leads")
                    .select("id")
                    .eq("contact_id", contact.id)
                    .limit(1)
                    .maybeSingle();
                  leadId = (lead?.id as string | undefined) ?? null;
                }
                const msgRow = {
                  tenant_id: tenantId,
                  lead_id: leadId,
                  phone: from,
                  direction: "in",
                  kind: msg.type ?? "text",
                  body: String(msgBody ?? "").slice(0, 5000),
                  wa_id: msg.id,
                  channel: (body.object === "instagram" ? "instagram" : "whatsapp") as "instagram" | "whatsapp",
                  status: "received",
                  created_at: msg.timestamp
                    ? new Date(Number(msg.timestamp) * 1000).toISOString()
                    : new Date().toISOString(),
                };

                const ins = await supabaseAdmin
                  .from("whatsapp_messages")
                  .upsert(msgRow as any, { onConflict: "wa_id", ignoreDuplicates: true });
                if (ins.error) {
                  const legacy = { ...msgRow } as any;
                  delete legacy.channel;
                  const legIns = await supabaseAdmin
                    .from("whatsapp_messages")
                    .upsert(legacy, { onConflict: "wa_id", ignoreDuplicates: true });
                  if (legIns.error) throw legIns.error;
                }
                if (leadId) {
                  await supabaseAdmin.from("lead_events").insert({
                    tenant_id: tenantId,
                    lead_id: leadId,
                    kind: "msg",
                    text: `?? Mensagem recebida (${msgRow.channel}): ${String(msgBody ?? "").slice(0, 120)}`,
                  });
                  await supabaseAdmin
                    .from("leads")
                    .update({ updated_at: new Date().toISOString() })
                    .eq("id", leadId);
                }
              }
            }
          }
          void logSecurityAudit({ tenantId, route: "/api/public/webhooks/meta-messages", action: "meta_messages_webhook", outcome: "ok", ip });
          return jsonSuccess({ ok: true });
        } catch (e) {
          console.error("[meta-messages webhook]", e);
          return jsonError(500, "Webhook processing failed");
        }
      },
    },
  },
});
