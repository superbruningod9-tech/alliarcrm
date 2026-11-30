/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute } from "@tanstack/react-router";
import { createHash } from "node:crypto";
import {
  claimWebhookEvent,
  getTenantIntegration,
  redactSecrets,
  updateWebhookEvent,
} from "@/lib/integrations/store.server";
import {
  enrichMercadoPagoBody,
  isSupportedCurrency,
  parsePaymentEvent,
  type PaymentGateway,
} from "@/lib/integrations/gateway-events.server";
import {
  verifyKiwifySignature,
  verifyMercadoPagoSignature,
  verifySharedHeader,
  verifyStripeSignature,
  type VerificationResult,
} from "@/lib/integrations/signatures.server";
import { processApprovedPayment } from "@/lib/integrations/payment-processor.server";

const GATEWAYS: PaymentGateway[] = ["kiwify", "hotmart", "asaas", "stripe", "mercadopago"];
const MAX_BODY_BYTES = 512 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function bodyHash(raw: string): string {
  return createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

export const Route = createFileRoute("/api/public/webhooks/payment")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = new URL(request.url);
        const tenantId = url.searchParams.get("t") ?? "";
        const gatewayParam = (url.searchParams.get("gateway") ?? "").toLowerCase();

        if (!UUID_RE.test(tenantId)) return json({ error: "invalid_endpoint" }, 404);
        if (!GATEWAYS.includes(gatewayParam as PaymentGateway)) {
          return json({ error: "invalid_endpoint" }, 404);
        }
        const gateway = gatewayParam as PaymentGateway;

        const declaredLength = Number(request.headers.get("content-length") ?? 0);
        if (declaredLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

        const raw = await request.text();
        if (raw.length > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

        let body: any;
        try {
          body = JSON.parse(raw);
        } catch {
          return json({ error: "invalid_payload" }, 400);
        }

        // 1. A integração precisa existir e estar configurada para este tenant.
        const integration = await getTenantIntegration(tenantId, gateway).catch(() => null);
        if (!integration?.secret) {
          return json({ error: "gateway_not_configured" }, 503);
        }

        // 2. Assinatura real, conforme o esquema de cada provedor.
        const headers = request.headers;
        let verification: VerificationResult;
        if (gateway === "stripe") {
          verification = verifyStripeSignature(
            raw,
            headers.get("stripe-signature"),
            integration.secret,
          );
        } else if (gateway === "kiwify") {
          const signature = url.searchParams.get("signature") ?? headers.get("x-kiwify-signature");
          verification = verifyKiwifySignature(raw, signature, integration.secret);
        } else if (gateway === "mercadopago") {
          verification = verifyMercadoPagoSignature({
            header: headers.get("x-signature"),
            requestId: headers.get("x-request-id"),
            dataId: body?.data?.id ? String(body.data.id) : null,
            secret: integration.secret,
          });
        } else if (gateway === "asaas") {
          verification = verifySharedHeader(headers.get("asaas-access-token"), integration.secret);
        } else {
          verification = verifySharedHeader(headers.get("x-hotmart-hottok"), integration.secret);
        }

        if (!verification.ok) {
          // Não persistimos payload não autenticado para evitar poluição por terceiros.
          return json({ error: "unauthorized" }, 401);
        }

        // 3. Enriquecimento seguro (Mercado Pago: consulta API apenas com token configurado).
        const normalizedBody =
          gateway === "mercadopago" ? await enrichMercadoPagoBody(body) : body;

        // 4. Normalização estrita (sem valores inventados).
        const parsed = parsePaymentEvent(gateway, normalizedBody, {
          kiwifyAmountUnit: integration.config["amountUnit"] === "cents" ? "cents" : "brl",
        });

        if (!parsed.ok) {
          const hash = bodyHash(raw);
          const claimed = await claimWebhookEvent({
            tenantId,
            provider: gateway,
            externalEventId: `invalid:${hash}`,
            eventType: "invalid",
            status: "error",
            httpStatus: 422,
            error: parsed.error,
          }).catch(() => ({ id: null, duplicate: true }));
          if (!claimed.duplicate && claimed.id) {
            await updateWebhookEvent(claimed.id, {
              status: "error",
              httpStatus: 422,
              error: parsed.error,
              processedAt: new Date().toISOString(),
            });
          }
          return json({ error: parsed.error }, 422);
        }

        const event = parsed.event;

        if (!isSupportedCurrency(event.currency)) {
          return json({ error: "unsupported_currency" }, 422);
        }

        // 4. Idempotência por (tenant, provedor, evento externo).
        const claimed = await claimWebhookEvent({
          tenantId,
          provider: gateway,
          externalEventId: event.externalEventId,
          eventType: event.eventType,
          status: "received",
          httpStatus: 200,
          payload: redactSecrets({
            eventType: event.eventType,
            amount: event.amount,
            currency: event.currency,
            paymentMethod: event.paymentMethod,
            approved: event.approved,
          }),
        });

        if (claimed.duplicate) {
          return json({ status: "duplicate" }, 200);
        }
        if (!claimed.id) return json({ error: "internal_error" }, 500);

        // 5. Eventos não aprovados são registrados e ignorados (sem efeito colateral).
        if (!event.approved) {
          await updateWebhookEvent(claimed.id, {
            status: "ignored",
            httpStatus: 200,
            processedAt: new Date().toISOString(),
          });
          return json({ status: "ignored" }, 200);
        }

        try {
          const result = await processApprovedPayment({
            tenantId,
            gateway,
            event,
            portalBaseUrl: url.origin,
          });
          await updateWebhookEvent(claimed.id, {
            status: "processed",
            httpStatus: 200,
            processedAt: new Date().toISOString(),
            payload: redactSecrets({
              eventType: event.eventType,
              amount: event.amount,
              currency: event.currency,
              paymentMethod: event.paymentMethod,
              createdLead: result.createdLead,
              movedToWon: result.movedToWon,
              ticketProtocol: result.ticketProtocol,
              whatsappQueued: result.whatsappQueued,
            }),
          });
          return json({ status: "processed" }, 200);
        } catch (error) {
          await updateWebhookEvent(claimed.id, {
            status: "error",
            httpStatus: 500,
            error: "processing_failed",
            processedAt: new Date().toISOString(),
            attempts: 1,
          }).catch(() => undefined);
          console.error("[webhook:payment] processing failed", {
            gateway,
            tenantId,
            eventId: event.externalEventId,
            message: error instanceof Error ? error.message : "unknown",
          });
          return json({ error: "processing_failed" }, 500);
        }
      },
    },
  },
});
