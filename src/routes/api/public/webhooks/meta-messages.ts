import { createFileRoute } from "@tanstack/react-router";
import crypto from "node:crypto";

function verifySignature(secret: string, raw: string, header: string | null) {
  if (!header?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const got = header.slice("sha256=".length);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(got));
  } catch {
    return false;
  }
}

export const Route = createFileRoute("/api/public/webhooks/meta-messages")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const mode = url.searchParams.get("hub.mode");
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge");
        const verify = process.env["META_WEBHOOK_VERIFY_TOKEN"];
        if (mode === "subscribe" && verify && token === verify) {
          return new Response(challenge || "OK", { status: 200 });
        }
        return new Response("Forbidden", { status: 403 });
      },

      POST: async ({ request }) => {
        const raw = await request.text();
        const secret = process.env["META_APP_SECRET"];
        if (secret && !verifySignature(secret, raw, request.headers.get("x-hub-signature-256"))) {
          return new Response("unauthorized", { status: 401 });
        }

        let payload: any;
        try {
          payload = JSON.parse(raw);
        } catch {
          return new Response("bad request", { status: 400 });
        }

        const tenantId = new URL(request.url).searchParams.get("t") || process.env["META_WEBHOOK_TENANT_ID"];
        if (!tenantId) return new Response("tenant required", { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const entries = Array.isArray(payload?.entry) ? payload.entry : [];

        for (const entry of entries) {
          const messaging = Array.isArray(entry?.messaging) ? entry.messaging : [];
          for (const event of messaging) {
            const senderId = String(event?.sender?.id || "");
            const text = event?.message?.text;
            if (!senderId || !text) continue;
            const channel = payload?.object === "instagram" ? "instagram" : "facebook";

            let contact: any = null;
            try {
              const byPhone = await supabaseAdmin
                .from("contacts")
                .select("id,tenant_id,phone")
                .eq("tenant_id", tenantId)
                .eq("phone", senderId)
                .limit(1)
                .maybeSingle();
              contact = byPhone.data;
            } catch {
              contact = null;
            }

            let leadId: string | null = null;
            if (contact?.id) {
              const { data: lead } = await supabaseAdmin.from("leads").select("id").eq("contact_id", contact.id).limit(1).maybeSingle();
              leadId = lead?.id ?? null;
            }

            const msgRow: any = {
              tenant_id: tenantId,
              lead_id: leadId,
              phone: senderId,
              channel,
              direction: "in",
              kind: "text",
              body: String(text).slice(0, 4000),
              status: "received",
              external_contact_id: senderId,
              wa_id: event?.message?.mid || null,
              metadata: { source: "meta_webhook", object: payload?.object ?? null },
            };
            const ins = await supabaseAdmin.from("whatsapp_messages").insert(msgRow);
            if (ins.error) {
              const { channel: _c, external_contact_id: _e, sender_name: _s, metadata: _m, ...legacy } = msgRow;
              await supabaseAdmin.from("whatsapp_messages").insert(legacy);
            }

            if (leadId) {
              await supabaseAdmin.from("lead_events").insert({
                tenant_id: tenantId,
                lead_id: leadId,
                kind: "whatsapp",
                text: `${channel === "instagram" ? "Instagram" : "Facebook"}: ${String(text).slice(0, 500)}`,
              });
              await supabaseAdmin.from("leads").update({ updated_at: new Date().toISOString() }).eq("id", leadId);
            }
          }
        }

        return new Response("ok", { status: 200 });
      },
    },
  },
});
