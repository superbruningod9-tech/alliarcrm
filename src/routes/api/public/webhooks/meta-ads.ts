/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute } from "@tanstack/react-router";
import {
  claimWebhookEvent,
  redactSecrets,
  updateWebhookEvent,
} from "@/lib/integrations/store.server";
import {
  findTenantByMetaPageId,
  processMetaLeadEvent,
  verifyMetaSignature,
} from "@/lib/integrations/meta.server";

const MAX_BODY_BYTES = 512 * 1024;

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const Route = createFileRoute("/api/public/webhooks/meta-ads")({
  server: {
    handlers: {
      // Validação do webhook pela Meta: usa o token do ambiente, nunca o navegador.
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const mode = url.searchParams.get("hub.mode");
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge");
        const expected = process.env["META_VERIFY_TOKEN"];

        if (!expected) return new Response("not configured", { status: 503 });
        if (mode === "subscribe" && token === expected) {
          return new Response(challenge || "OK", { status: 200 });
        }
        return new Response("Forbidden", { status: 403 });
      },

      POST: async ({ request }) => {
        const appSecret = process.env["META_APP_SECRET"];
        if (!appSecret) return json({ error: "not_configured" }, 503);

        const declared = Number(request.headers.get("content-length") ?? 0);
        if (declared > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

        const raw = await request.text();
        if (raw.length > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

        if (!verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), appSecret)) {
          return json({ error: "unauthorized" }, 401);
        }

        let body: any;
        try {
          body = JSON.parse(raw);
        } catch {
          return json({ error: "invalid_payload" }, 400);
        }

        const results: { status: string }[] = [];
        for (const entry of body?.entry ?? []) {
          const pageId = String(entry?.id ?? "");
          let tenantId: string | null = null;
          try {
            tenantId = await findTenantByMetaPageId(pageId);
          } catch {
            tenantId = null;
          }

          for (const change of entry?.changes ?? []) {
            const value = change?.value ?? {};
            const leadgenId = String(value.leadgen_id ?? "");
            if (!leadgenId) continue;

            // Sem mapeamento de página → não há como atribuir o lead a um tenant com segurança.
            if (!tenantId) {
              results.push({ status: "unmapped_page" });
              continue;
            }

            const claimed = await claimWebhookEvent({
              tenantId,
              provider: "meta_ads",
              externalEventId: `leadgen:${leadgenId}`,
              eventType: "leadgen",
              status: "received",
              httpStatus: 200,
              payload: redactSecrets({
                pageId,
                formId: String(value.form_id ?? ""),
                adId: String(value.ad_id ?? ""),
                leadgenId,
              }),
            });

            if (claimed.duplicate) {
              results.push({ status: "duplicate" });
              continue;
            }
            if (!claimed.id) {
              results.push({ status: "internal_error" });
              continue;
            }

            const outcome = await processMetaLeadEvent({
              tenantId,
              leadgenId,
              formId: String(value.form_id ?? ""),
              adId: String(value.ad_id ?? ""),
              pageId,
            });

            if (outcome.outcome === "processed") {
              await updateWebhookEvent(claimed.id, {
                status: "processed",
                httpStatus: 200,
                processedAt: new Date().toISOString(),
              });
              results.push({ status: "processed" });
            } else if (outcome.outcome === "configured_error") {
              await updateWebhookEvent(claimed.id, {
                status: "error",
                httpStatus: 200,
                error: outcome.error ?? "meta_configuration_error",
                processedAt: new Date().toISOString(),
              });
              results.push({ status: "configuration_error" });
            } else {
              await updateWebhookEvent(claimed.id, {
                status: "error",
                httpStatus: 500,
                error: outcome.error ?? "processing_failed",
                attempts: 1,
              });
              results.push({ status: "failed" });
            }
          }
        }

        // A Meta exige 200 para não desativar a assinatura; o resultado real fica no histórico.
        if (results.length === 0) {
          return json({ status: "ignored" });
        }

        return json({ status: "ok", results });
      },
    },
  },
});
