/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Normalização dos payloads de pagamento.
 *
 * Regras deliberadas:
 * - Nunca inventa valor: se o montante não vier no payload, o evento é rejeitado.
 * - Nunca assume moeda: só rejeita quando o provedor informa uma moeda diferente de BRL.
 * - Só trata como aprovado os eventos explicitamente de aprovação.
 * - Não usa correspondência parcial de nomes para associar clientes.
 *
 * Funções puras para permitir teste isolado.
 */

export type PaymentGateway = "kiwify" | "hotmart" | "asaas" | "stripe" | "mercadopago";

export interface NormalizedPaymentEvent {
  gateway: PaymentGateway;
  externalEventId: string;
  eventType: string;
  approved: boolean;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  amount: number;
  currency: string | null;
  paymentMethod: string;
}

export type ParseResult =
  { ok: true; event: NormalizedPaymentEvent } | { ok: false; error: string };

function text(value: unknown, max = 200): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value).trim().slice(0, max);
}

function positiveAmount(value: unknown): number | null {
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100) / 100;
}

function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

export function parsePaymentEvent(
  gateway: PaymentGateway,
  body: any,
  options: { kiwifyAmountUnit?: "brl" | "cents" } = {},
): ParseResult {
  if (!body || typeof body !== "object") return { ok: false, error: "payload_invalido" };

  try {
    switch (gateway) {
      case "kiwify":
        return parseKiwify(body, options.kiwifyAmountUnit ?? "brl");
      case "hotmart":
        return parseHotmart(body);
      case "asaas":
        return parseAsaas(body);
      case "stripe":
        return parseStripe(body);
      case "mercadopago":
        return parseMercadoPago(body);
      default:
        return { ok: false, error: "gateway_desconhecido" };
    }
  } catch {
    return { ok: false, error: "payload_invalido" };
  }
}

function parseKiwify(body: any, amountUnit: "brl" | "cents"): ParseResult {
  const orderId = text(body.order_id ?? body.order_ref ?? body.id, 120);
  if (!orderId) return { ok: false, error: "identificador_ausente" };

  const status = text(body.order_status ?? body.status, 40).toLowerCase();
  const approved = status === "paid" || status === "approved";

  const rawAmount = body.order_amount ?? body.Commissions?.charge_amount;
  const parsed = positiveAmount(rawAmount);
  if (parsed === null) return { ok: false, error: "valor_ausente" };
  const amount = amountUnit === "cents" ? Math.round(parsed) / 100 : parsed;
  if (!(amount > 0)) return { ok: false, error: "valor_invalido" };

  return {
    ok: true,
    event: {
      gateway: "kiwify",
      externalEventId: `order:${orderId}`,
      eventType: text(body.webhook_event_type ?? "order_status", 60) || "order_status",
      approved,
      customerName: text(
        body.customer?.full_name ?? body.customer?.name ?? body.Customer?.full_name,
        160,
      ),
      customerEmail: normalizeEmail(text(body.customer?.email ?? body.Customer?.email, 200)),
      customerPhone: onlyDigits(text(body.customer?.mobile ?? body.customer?.phone, 40)),
      amount,
      currency: null,
      paymentMethod: text(body.payment_method ?? body.payment_type ?? "pix", 40) || "pix",
    },
  };
}

function parseHotmart(body: any): ParseResult {
  const purchase = body.data?.purchase ?? body.purchase ?? {};
  const transaction = text(purchase.transaction ?? body.id, 120);
  if (!transaction) return { ok: false, error: "identificador_ausente" };

  const eventType = text(body.event ?? body.event_type ?? "", 60).toUpperCase();
  const approved = eventType === "PURCHASE_APPROVED" || eventType === "PURCHASE_COMPLETE";

  const rawAmount = purchase.price?.value ?? body.data?.purchase?.price?.value ?? body.price;
  const parsed = positiveAmount(rawAmount);
  if (parsed === null) return { ok: false, error: "valor_ausente" };
  const amount = parsed;

  const buyer = body.data?.buyer ?? body.buyer ?? {};
  const currency = text(purchase.price?.currency_value ?? body.currency, 10).toUpperCase() || null;

  return {
    ok: true,
    event: {
      gateway: "hotmart",
      externalEventId: `purchase:${transaction}`,
      eventType: eventType || "purchase",
      approved,
      customerName: text(buyer.name ?? body.data?.subscriber?.name, 160),
      customerEmail: normalizeEmail(text(buyer.email ?? body.data?.subscriber?.email, 200)),
      customerPhone: onlyDigits(text(buyer.checkout_phone ?? buyer.phone, 40)),
      amount,
      currency,
      paymentMethod: text(purchase.payment_type ?? "pix", 40) || "pix",
    },
  };
}

function parseAsaas(body: any): ParseResult {
  const payment = body.payment ?? {};
  const paymentId = text(payment.id ?? body.id, 120);
  if (!paymentId) return { ok: false, error: "identificador_ausente" };

  const eventType = text(body.event ?? "", 60).toUpperCase();
  const paymentStatus = text(payment.status ?? "", 40).toUpperCase();
  const approved =
    (eventType === "PAYMENT_RECEIVED" || eventType === "PAYMENT_CONFIRMED") &&
    (paymentStatus === "" || paymentStatus === "RECEIVED" || paymentStatus === "CONFIRMED");

  const parsed = positiveAmount(payment.value ?? body.value);
  if (parsed === null) return { ok: false, error: "valor_ausente" };

  const customer = payment.customer ?? body.customer ?? {};

  return {
    ok: true,
    event: {
      gateway: "asaas",
      externalEventId: `payment:${paymentId}`,
      eventType: eventType || "payment",
      approved,
      customerName: text(payment.customerName ?? customer.name, 160),
      customerEmail: normalizeEmail(text(payment.customerEmail ?? customer.email, 200)),
      customerPhone: onlyDigits(text(payment.customerPhone ?? customer.mobilePhone, 40)),
      amount: parsed,
      currency: null,
      paymentMethod: text(payment.billingType ?? "pix", 40) || "pix",
    },
  };
}

function parseStripe(body: any): ParseResult {
  const eventId = text(body.id, 120);
  if (!eventId) return { ok: false, error: "identificador_ausente" };

  const type = text(body.type, 80);
  const object = body.data?.object ?? {};
  const approved =
    (type === "checkout.session.completed" || type === "payment_intent.succeeded") &&
    (object.payment_status === undefined ||
      object.payment_status === "paid" ||
      type === "payment_intent.succeeded");

  const rawAmount = object.amount_total ?? object.amount ?? object.amount_received;
  const parsed = positiveAmount(rawAmount);
  if (parsed === null) return { ok: false, error: "valor_ausente" };
  const amount = Math.round(parsed) / 100; // Stripe trabalha em centavos.
  if (!(amount > 0)) return { ok: false, error: "valor_invalido" };

  const currency = text(object.currency, 10).toLowerCase() || null;
  const phone = object.customer_details?.phone ?? object.billing_details?.phone ?? "";

  return {
    ok: true,
    event: {
      gateway: "stripe",
      externalEventId: `event:${eventId}`,
      eventType: type || "stripe.event",
      approved,
      customerName: text(object.customer_details?.name ?? object.billing_details?.name, 160),
      customerEmail: normalizeEmail(
        text(
          object.customer_details?.email ?? object.billing_details?.email ?? object.receipt_email,
          200,
        ),
      ),
      customerPhone: onlyDigits(text(phone, 40)),
      amount,
      currency,
      paymentMethod: text(object.payment_method_types?.[0] ?? "card", 40) || "card",
    },
  };
}

/**
 * Mercado Pago costuma enviar apenas o id no webhook. Quando
 * `MERCADOPAGO_ACCESS_TOKEN` está configurado, buscamos o pagamento real na API.
 * Sem token, não inventamos valor/aprovação — o evento falha como valor_ausente.
 */
export async function enrichMercadoPagoBody(body: any): Promise<any> {
  const dataId = text(body?.data?.id ?? body?.id, 120);
  const hasAmount = positiveAmount(body?.data?.transaction_amount ?? body?.transaction_amount) !== null;
  if (!dataId || hasAmount) return body;
  const token = process.env["MERCADOPAGO_ACCESS_TOKEN"];
  if (!token) return body;

  const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return body;
  const payment = (await res.json().catch(() => null)) as any;
  if (!payment || typeof payment !== "object") return body;

  return {
    ...body,
    data: {
      ...(body?.data ?? {}),
      id: dataId,
      status: payment.status ?? body?.data?.status,
      transaction_amount: payment.transaction_amount ?? body?.data?.transaction_amount,
      currency_id: payment.currency_id ?? body?.data?.currency_id,
      payment_method_id: payment.payment_method_id ?? body?.data?.payment_method_id,
      payer: payment.payer ?? body?.data?.payer,
    },
  };
}

function parseMercadoPago(body: any): ParseResult {
  const dataId = text(body.data?.id ?? body.id, 120);
  if (!dataId) return { ok: false, error: "identificador_ausente" };

  const type = text(body.type ?? body.topic, 60);
  const action = text(body.action ?? "", 60);
  const status = text(body.data?.status ?? "", 40).toLowerCase();
  const approved = type === "payment" && status === "approved";

  const parsed = positiveAmount(body.data?.transaction_amount ?? body.transaction_amount);
  if (parsed === null) return { ok: false, error: "valor_ausente" };

  const payer = body.data?.payer ?? body.payer ?? {};
  const currency = text(body.data?.currency_id ?? body.currency_id, 10).toUpperCase() || null;

  return {
    ok: true,
    event: {
      gateway: "mercadopago",
      externalEventId: `payment:${dataId}`,
      eventType: action || type || "payment",
      approved,
      customerName: text(
        payer.first_name ? `${payer.first_name} ${payer.last_name ?? ""}`.trim() : "",
        160,
      ),
      customerEmail: normalizeEmail(text(payer.email, 200)),
      customerPhone: onlyDigits(text(payer.phone?.number, 40)),
      amount: parsed,
      currency,
      paymentMethod: text(body.data?.payment_method_id ?? "pix", 40) || "pix",
    },
  };
}

/** Só aceitamos BRL quando o provedor informa a moeda. */
export function isSupportedCurrency(currency: string | null): boolean {
  return currency === null || currency === "" || currency.toUpperCase() === "BRL";
}
