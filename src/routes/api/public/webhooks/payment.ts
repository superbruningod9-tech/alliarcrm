import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  checkWebhookRateLimit,
  getClientIp,
  getTenantId,
  jsonError,
  jsonSuccess,
  readRawBodyWithLimit,
  timingSafeStringEqual,
} from "@/middleware/webhookSecurity";
import { logSecurityAudit } from "@/lib/security/audit.server";

type PaymentGateway = "kiwify" | "hotmart" | "asaas" | "stripe" | "mercadopago";

function asObj(v: unknown): Record<string, any> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {};
}

function detectGateway(queryGateway: string, body: any): PaymentGateway | null {
  const g = (queryGateway || "").toLowerCase();
  if (["kiwify", "hotmart", "asaas", "stripe", "mercadopago"].includes(g)) return g as PaymentGateway;
  if (body?.type === "checkout.order.paid" || body?.topic === "payment") return "mercadopago";
  if (body?.object === "event" || typeof body?.type === "string" && body.type.includes(".")) return "stripe";
  if (body?.event === "PAYMENT_RECEIVED" || body?.event === "PAYMENT_CONFIRMED") return "asaas";
  if (body?.event === "purchase.approved" || body?.data?.buyer?.email) return "hotmart";
  if (body?.order_status || body?.Customer?.email) return "kiwify";
  return null;
}

function getGatewaySecrets(gateway: PaymentGateway): string[] {
  const specific = process.env[`PAYMENT_WEBHOOK_SECRET_${gateway.toUpperCase()}`];
  const global = process.env["PAYMENT_WEBHOOK_SECRET"];
  const legacy = process.env[`WEBHOOK_SECRET_${gateway.toUpperCase()}`];
  return [specific, legacy, global].filter((v): v is string => typeof v === "string" && v.trim().length > 0);
}

function safeEq(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function verifyStripeSignature(raw: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => {
    const [k, ...rest] = p.trim().split("=");
    return [k, rest.join("=")];
  }));
  const t = parts["t"];
  const v1 = parts["v1"];
  if (!t || !v1 || !/^\d+$/.test(t) || !/^[a-f0-9]+$/i.test(v1)) return false;
  const age = Math.abs(Date.now() / 1000 - Number(t));
  if (age > 300) return false; // 5 min replay window
  const expected = createHmac("sha256", secret).update(`${t}.${raw}`, "utf8").digest("hex");
  return safeEq(expected, v1.toLowerCase());
}

function verifyHmacHex(raw: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const h = header.trim().replace(/^sha256=/i, "");
  if (!/^[a-f0-9]{64}$/i.test(h)) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest("hex");
  return safeEq(expected, h.toLowerCase());
}

function isAuthorized(request: Request, raw: string, gateway: PaymentGateway): boolean {
  const secrets = getGatewaySecrets(gateway);
  if (secrets.length === 0) return false;

  const auth = request.headers.get("authorization");
  const bearer = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : null;
  const xWebhookSecret = request.headers.get("x-webhook-secret");
  const hotmartTok = request.headers.get("x-hotmart-hottok");
  const genericSig = request.headers.get("x-webhook-signature") || request.headers.get("x-signature");
  const hubSig = request.headers.get("x-hub-signature-256");
  const stripeSig = request.headers.get("stripe-signature");
  const asaasToken = request.headers.get("asaas-access-token");

  for (const secret of secrets) {
    if (timingSafeStringEqual(bearer, secret)) return true;
    if (timingSafeStringEqual(xWebhookSecret, secret)) return true;
    if (gateway === "hotmart" && timingSafeStringEqual(hotmartTok, secret)) return true;
    if (gateway === "asaas" && timingSafeStringEqual(asaasToken, secret)) return true;
    if (hubSig && verifyHmacHex(raw, hubSig, secret)) return true;
    if (genericSig && (timingSafeStringEqual(genericSig, secret) || verifyHmacHex(raw, genericSig, secret))) return true;
    if (gateway === "stripe" && verifyStripeSignature(raw, stripeSig, secret)) return true;
  }
  return false;
}

function normalizeGatewayEvent(body: any, gateway: PaymentGateway) {
  let customerName = "Desconhecido";
  let customerEmail = "";
  let customerPhone = "";
  let amount = 0;
  let orderId = "";
  let paymentMethod = "unknown";
  let eventName = "unknown";

  if (gateway === "kiwify") {
    const b = body ?? {};
    eventName = String(b.order_status || "unknown");
    customerName = String(b.Customer?.full_name || b.customer?.name || customerName);
    customerEmail = String(b.Customer?.email || b.customer?.email || "");
    customerPhone = String(b.Customer?.mobile || b.customer?.mobile || "");
    amount = Number(b.Commissions?.charge_amount ? Number(b.Commissions.charge_amount) / 100 : b.amount || b.order_amount || 0) || 0;
    orderId = String(b.order_id || b.id || "");
    paymentMethod = String(b.payment_method || "pix");
  } else if (gateway === "hotmart") {
    const b = body?.data ?? body ?? {};
    const buyer = b.buyer ?? {};
    const purchase = b.purchase ?? {};
    eventName = String(body?.event || "unknown");
    customerName = String(buyer.name || customerName);
    customerEmail = String(buyer.email || "");
    customerPhone = String(buyer.checkout_phone || "");
    const rawAmount = Number(purchase.price?.value ?? purchase.original_offer_price?.value ?? 0);
    amount = rawAmount > 1000 ? rawAmount / 100 : rawAmount;
    orderId = String(purchase.transaction || b.transaction || "");
    paymentMethod = String(purchase.payment?.type || "pix");
  } else if (gateway === "asaas") {
    const b = body?.payment ?? body ?? {};
    eventName = String(body?.event || "unknown");
    customerName = String(b.customerName || b.customer_name || customerName);
    customerEmail = String(b.customerEmail || b.email || "");
    amount = Number(b.value ?? b.amount ?? 0) || 0;
    orderId = String(b.id || b.paymentId || "");
    paymentMethod = String(b.billingType || b.payment_method || "PIX");
  } else if (gateway === "stripe") {
    const obj = body?.data?.object ?? {};
    eventName = String(body?.type || "unknown");
    customerName = String(obj.customer_details?.name || obj.billing_details?.name || customerName);
    customerEmail = String(obj.customer_details?.email || obj.receipt_email || "");
    customerPhone = String(obj.customer_details?.phone || "");
    const cents = Number(obj.amount_total ?? obj.amount ?? obj.amount_received ?? 0);
    amount = cents > 0 ? cents / 100 : 0;
    orderId = String(obj.id || obj.payment_intent || "");
    paymentMethod = String(obj.payment_method_types?.[0] || obj.payment_method_details?.type || "card");
  } else if (gateway === "mercadopago") {
    const b = body?.data ?? body ?? {};
    eventName = String(body?.type || body?.action || "unknown");
    customerName = String(b.payer?.name || b.additional_info?.payer?.first_name || customerName);
    customerEmail = String(b.payer?.email || "");
    customerPhone = String(b.payer?.phone?.number || "");
    amount = Number(b.transaction_amount ?? b.total_paid_amount ?? 0) || 0;
    orderId = String(b.id || b.order?.id || "");
    paymentMethod = String(b.payment_method_id || b.payment_type_id || "pix");
  }

  return { customerName, customerEmail, customerPhone, amount, orderId, paymentMethod, eventName };
}

function isApprovedEvent(gateway: PaymentGateway, eventName: string, body: any): boolean {
  const e = eventName.toLowerCase();
  if (gateway === "kiwify") return e === "paid" || e === "approved";
  if (gateway === "hotmart") return e === "purchase.approved" || e === "purchase_approved";
  if (gateway === "asaas") return e === "payment_received" || e === "payment_confirmed";
  if (gateway === "stripe") return e === "checkout.session.completed" || e === "payment_intent.succeeded";
  if (gateway === "mercadopago") return e === "payment" || e === "payment.created" || String(body?.data?.status || body?.status || "").toLowerCase() === "approved";
  return false;
}

const memoryIdempotency = new Map<string, number>();
function memorySeen(key: string): boolean {
  const now = Date.now();
  if (memoryIdempotency.size > 5000) {
    for (const [k, ts] of memoryIdempotency) if (now - ts > 24 * 60 * 60 * 1000) memoryIdempotency.delete(k);
    if (memoryIdempotency.size > 5000) memoryIdempotency.clear();
  }
  if (memoryIdempotency.has(key)) return true;
  memoryIdempotency.set(key, now);
  return false;
}

async function reserveIdempotency(tenantId: string, source: string, eventKey: string, payloadHash: string) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any).from("webhook_events").insert({
      tenant_id: tenantId,
      source,
      event_key: eventKey,
      payload_hash: payloadHash,
      status: "received",
    });
    if (!error) return { ok: true as const, duplicate: false as const };
    const msg = String(error.message || "").toLowerCase();
    if (error.code === "23505" || msg.includes("duplicate") || msg.includes("unique")) {
      return { ok: true as const, duplicate: true as const };
    }
    if (error.code === "42P01" || msg.includes("does not exist")) {
      console.warn("[payment webhook] webhook_events table missing; using in-memory idempotency fallback");
      return { ok: true as const, duplicate: memorySeen(`${tenantId}:${source}:${eventKey}`), fallback: true as const };
    }
    console.error("[payment webhook] idempotency insert failed", error.message);
    return { ok: false as const, response: jsonError(500, "Webhook storage unavailable") };
  } catch (e) {
    console.error("[payment webhook] idempotency error", e);
    return { ok: true as const, duplicate: memorySeen(`${tenantId}:${source}:${eventKey}`), fallback: true as const };
  }
}

async function markIdempotency(tenantId: string, source: string, eventKey: string, status: string, responseStatus: number, error?: string) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any)
      .from("webhook_events")
      .update({
        status,
        response_status: responseStatus,
        error: error?.slice(0, 500) ?? null,
        processed_at: new Date().toISOString(),
      })
      .eq("tenant_id", tenantId)
      .eq("source", source)
      .eq("event_key", eventKey);
  } catch {
    // best-effort
  }
}

function payloadHash(raw: string): string {
  return createHmac("sha256", "webhook-idempotency").update(raw, "utf8").digest("hex");
}

export const Route = createFileRoute("/api/public/webhooks/payment")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const tenantId = getTenantId(request);
        const ip = getClientIp(request);
        if (!(await checkWebhookRateLimit(`payment:${tenantId}:${ip}`, 60, 60_000))) {
          void logSecurityAudit({ tenantId, route: "/api/public/webhooks/payment", action: "payment_webhook", outcome: "denied", reason: "rate_limit", ip });
          return jsonError(429, "Too many requests");
        }

        const rawBody = await readRawBodyWithLimit(request, 1_048_576);
        if (!rawBody.ok) return rawBody.response;
        const raw = rawBody.text;

        let body: any;
        try {
          body = JSON.parse(raw);
        } catch {
          return jsonError(400, "Invalid JSON body");
        }

        const url = new URL(request.url);
        const queryGateway = (url.searchParams.get("gateway") || "").toLowerCase();
        const gateway = detectGateway(queryGateway, body);
        if (!gateway) return jsonError(400, "Gateway n?o reconhecido");

        if (getGatewaySecrets(gateway).length === 0) {
          void logSecurityAudit({ tenantId, route: "/api/public/webhooks/payment", action: "payment_webhook", outcome: "denied", reason: "not_configured", ip, meta: { gateway } });
          return jsonError(503, `Webhook ${gateway} n?o configurado`);
        }
        if (!isAuthorized(request, raw, gateway)) {
          void logSecurityAudit({ tenantId, route: "/api/public/webhooks/payment", action: "payment_webhook", outcome: "denied", reason: "invalid_signature", ip, meta: { gateway } });
          return jsonError(401, "Invalid webhook signature/token");
        }

        const normalized = normalizeGatewayEvent(body, gateway);
        const { customerName, customerEmail, customerPhone, amount, orderId, paymentMethod, eventName } = normalized;

        // Basic input guardrails
        const safeName = String(customerName || "").slice(0, 200) || "Desconhecido";
        const safeEmail = String(customerEmail || "").slice(0, 320);
        const safePhone = String(customerPhone || "").slice(0, 60);
        const safeOrderId = String(orderId || "").slice(0, 200);
        const safeAmount = Number.isFinite(amount) && amount >= 0 && amount < 1_000_000_000 ? amount : 0;

        const eventKey = `${gateway}:${safeOrderId || payloadHash(raw)}:${eventName.toLowerCase()}`;
        const reserve = await reserveIdempotency(tenantId, `payment:${gateway}`, eventKey, payloadHash(raw));
        if (!reserve.ok) return reserve.response;
        if (reserve.duplicate) { void logSecurityAudit({ tenantId, route: "/api/public/webhooks/payment", action: "payment_webhook", outcome: "duplicate", ip, meta: { gateway } }); return jsonSuccess({ ok: true, duplicate: true }); }

        if (!isApprovedEvent(gateway, eventName, body)) {
          await markIdempotency(tenantId, `payment:${gateway}`, eventKey, "ignored", 200);
          void logSecurityAudit({ tenantId, route: "/api/public/webhooks/payment", action: "payment_webhook", outcome: "ignored", reason: "event_not_approved", ip, meta: { gateway, event: eventName } });
          return jsonSuccess({ ok: true, ignored: true, reason: "event_not_approved" });
        }

        try {
          const { processPaymentWebhook } = await import("@/lib/integrations");
          const result = await processPaymentWebhook({
            tenantId,
            gateway,
            customerName: safeName,
            customerPhone: safePhone,
            customerEmail: safeEmail,
            amount: safeAmount,
            orderId: safeOrderId || eventKey,
            paymentMethod,
          });
          await markIdempotency(tenantId, `payment:${gateway}`, eventKey, "processed", 200);
          void logSecurityAudit({ tenantId, route: "/api/public/webhooks/payment", action: "payment_webhook", outcome: "ok", ip, meta: { gateway, orderId: safeOrderId } });
          return jsonSuccess(result);
        } catch (err) {
          console.error("[payment webhook] processing error", err);
          await markIdempotency(tenantId, `payment:${gateway}`, eventKey, "failed", 500, String(err));
          void logSecurityAudit({ tenantId, route: "/api/public/webhooks/payment", action: "payment_webhook", outcome: "error", reason: "processing_failed", ip, meta: { gateway } });
          return jsonError(500, "Internal processing error");
        }
      },
    },
  },
});
