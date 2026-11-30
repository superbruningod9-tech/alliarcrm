/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isSupportedCurrency, parsePaymentEvent } from "@/lib/integrations/gateway-events.server";
import {
  verifyKiwifySignature,
  verifyMercadoPagoSignature,
  verifySharedHeader,
  verifyStripeSignature,
} from "@/lib/integrations/signatures.server";
import { verifyMetaSignature } from "@/lib/integrations/meta.server";
import { redactSecrets } from "@/lib/integrations/store.server";

const now = 1_800_000_000_000; // fixo, em ms

describe("assinaturas de webhook de pagamento", () => {
  it("valida Stripe com timestamp e HMAC-SHA256", () => {
    const secret = "whsec_test";
    const body = JSON.stringify({ id: "evt_1", type: "payment_intent.succeeded" });
    const ts = String(Math.floor(now / 1000));
    const sig = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");

    expect(verifyStripeSignature(body, `t=${ts},v1=${sig}`, secret, { now }).ok).toBe(true);
    expect(verifyStripeSignature(body, `t=${ts},v1=${"0".repeat(64)}`, secret, { now }).ok).toBe(
      false,
    );
    expect(verifyStripeSignature(body, null, secret, { now }).reason).toBe("missing_signature");
    expect(verifyStripeSignature(body, `t=${ts},v1=${sig}`, null).reason).toBe("missing_secret");
  });

  it("rejeita Stripe fora da tolerância de tempo", () => {
    const secret = "whsec_test";
    const body = "{}";
    const ts = String(Math.floor(now / 1000) - 3600);
    const sig = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
    expect(verifyStripeSignature(body, `t=${ts},v1=${sig}`, secret, { now }).reason).toBe(
      "timestamp_out_of_tolerance",
    );
  });

  it("valida Kiwify (HMAC-SHA1 do corpo)", () => {
    const secret = "kiwify_secret";
    const body = '{"order_id":"abc"}';
    const sig = createHmac("sha1", secret).update(body).digest("hex");
    expect(verifyKiwifySignature(body, sig, secret).ok).toBe(true);
    expect(verifyKiwifySignature(body, "deadbeef", secret).ok).toBe(false);
  });

  it("valida Mercado Pago no formato id/request-id/ts", () => {
    const secret = "mp_secret";
    const ts = String(Math.floor(now / 1000));
    const manifest = `id:123456;request-id:req-1;ts:${ts};`;
    const sig = createHmac("sha256", secret).update(manifest).digest("hex");
    expect(
      verifyMercadoPagoSignature({
        header: `ts=${ts},v1=${sig}`,
        requestId: "req-1",
        dataId: "123456",
        secret,
        now,
      }).ok,
    ).toBe(true);
  });

  it("compara tokens compartilhados com segurança", () => {
    expect(verifySharedHeader("token-abc", "token-abc").ok).toBe(true);
    expect(verifySharedHeader("token-abd", "token-abc").ok).toBe(false);
    expect(verifySharedHeader(null, "token-abc").reason).toBe("missing_signature");
  });

  it("valida assinatura Meta X-Hub-Signature-256", () => {
    const secret = "meta_app_secret";
    const body = '{"entry":[]}';
    const sig = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
    expect(verifyMetaSignature(body, sig, secret)).toBe(true);
    expect(verifyMetaSignature(body, "sha256=abc", secret)).toBe(false);
    expect(verifyMetaSignature(body, sig, null)).toBe(false);
  });
});

describe("normalização de eventos de pagamento", () => {
  it("interpreta Kiwify pago e mantém o valor real", () => {
    const result = parsePaymentEvent("kiwify", {
      order_id: "kw_1",
      order_status: "paid",
      order_amount: 250,
      customer: { full_name: "Cliente", email: "cliente@exemplo.com" },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.event.amount).toBe(250);
      expect(result.event.approved).toBe(true);
      expect(result.event.externalEventId).toBe("order:kw_1");
    }
  });

  it("rejeita evento sem valor em vez de inventar", () => {
    const result = parsePaymentEvent("kiwify", { order_id: "kw_2", order_status: "paid" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("valor_ausente");
  });

  it("converte centavos do Stripe", () => {
    const result = parsePaymentEvent("stripe", {
      id: "evt_1",
      type: "checkout.session.completed",
      data: {
        object: {
          amount_total: 19990,
          currency: "brl",
          payment_status: "paid",
          customer_details: { email: "x@y.com", name: "X" },
        },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.event.amount).toBe(199.9);
  });

  it("não aprova evento não aprovado do Stripe", () => {
    const result = parsePaymentEvent("stripe", {
      id: "evt_2",
      type: "payment_intent.created",
      data: { object: { amount: 1000, currency: "brl" } },
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.event.approved).toBe(false);
  });

  it("interpreta Asaas confirmado", () => {
    const result = parsePaymentEvent("asaas", {
      event: "PAYMENT_CONFIRMED",
      payment: { id: "pay_1", value: 99.5, status: "CONFIRMED", customer: { email: "a@b.com" } },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.event.approved).toBe(true);
      expect(result.event.amount).toBe(99.5);
    }
  });

  it("só aceita BRL quando a moeda é informada", () => {
    expect(isSupportedCurrency("BRL")).toBe(true);
    expect(isSupportedCurrency(null)).toBe(true);
    expect(isSupportedCurrency("USD")).toBe(false);
  });
});

describe("redaction de payload", () => {
  it("remove tokens, segredos e cartões", () => {
    const redacted = redactSecrets({
      token: "abc",
      authorization: "Bearer xyz",
      nested: { apiKey: "123", amount: 10 },
    }) as Record<string, any>;
    expect(redacted["token"]).toBe("[redigido]");
    expect(redacted["authorization"]).toBe("[redigido]");
    expect(redacted["nested"]["apiKey"]).toBe("[redigido]");
    expect(redacted["nested"]["amount"]).toBe(10);
  });
});
