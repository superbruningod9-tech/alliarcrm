/**
 * Verificação de assinatura dos webhooks de pagamento.
 *
 * Cada provedor usa um esquema próprio — nada aqui é inventado:
 * - Stripe: `Stripe-Signature: t=<ts>,v1=<hmac>` — HMAC-SHA256 de `${t}.${rawBody}`.
 * - Asaas: header `asaas-access-token` com o token configurado no painel.
 * - Hotmart: header `X-HOTMART-HOTTOK` com o HOTTOK configurado no painel.
 * - Kiwify: `?signature=<hmac>` — HMAC-SHA1 do corpo bruto com o token do webhook.
 * - Mercado Pago: `x-signature: ts=<ts>,v1=<hmac>` — HMAC-SHA256 do manifest
 *   `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`.
 *
 * Funções puras — não leem ambiente nem banco, para permitir teste isolado.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export interface VerificationResult {
  ok: boolean;
  reason?:
    "missing_signature" | "invalid_signature" | "timestamp_out_of_tolerance" | "missing_secret";
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function hmac(algorithm: "sha1" | "sha256", secret: string, payload: string): string {
  return createHmac(algorithm, secret).update(payload, "utf8").digest("hex");
}

interface SignatureParts {
  timestamp?: string;
  signatures: string[];
}

function parseKeyValueHeader(header: string): SignatureParts {
  const result: SignatureParts = { signatures: [] };
  for (const chunk of header.split(",")) {
    const segments = chunk.split("=");
    const rawKey = segments[0] ?? "";
    const key = rawKey.trim();
    const value = segments.slice(1).join("=").trim();
    if (!key || !value) continue;
    if (key === "t" || key === "ts") result.timestamp = value;
    if (key === "v1") result.signatures.push(value);
  }
  return result;
}

export function verifyStripeSignature(
  rawBody: string,
  header: string | null,
  secret: string | null,
  options: { toleranceSeconds?: number; now?: number } = {},
): VerificationResult {
  if (!secret) return { ok: false, reason: "missing_secret" };
  if (!header) return { ok: false, reason: "missing_signature" };
  const { timestamp, signatures } = parseKeyValueHeader(header);
  if (!timestamp || signatures.length === 0) return { ok: false, reason: "missing_signature" };

  const tolerance = options.toleranceSeconds ?? 300;
  const now = options.now ?? Date.now();
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return { ok: false, reason: "invalid_signature" };
  if (Math.abs(now / 1000 - ts) > tolerance) {
    return { ok: false, reason: "timestamp_out_of_tolerance" };
  }

  const expected = hmac("sha256", secret, `${timestamp}.${rawBody}`);
  const ok = signatures.some((signature) => safeEqual(expected, signature));
  return ok ? { ok: true } : { ok: false, reason: "invalid_signature" };
}

export function verifySharedHeader(
  headerValue: string | null,
  secret: string | null,
): VerificationResult {
  if (!secret) return { ok: false, reason: "missing_secret" };
  if (!headerValue) return { ok: false, reason: "missing_signature" };
  return safeEqual(headerValue.trim(), secret)
    ? { ok: true }
    : { ok: false, reason: "invalid_signature" };
}

export function verifyKiwifySignature(
  rawBody: string,
  signature: string | null,
  secret: string | null,
): VerificationResult {
  if (!secret) return { ok: false, reason: "missing_secret" };
  if (!signature) return { ok: false, reason: "missing_signature" };
  const expected = hmac("sha1", secret, rawBody);
  return safeEqual(expected, signature.trim().toLowerCase())
    ? { ok: true }
    : { ok: false, reason: "invalid_signature" };
}

export function verifyMercadoPagoSignature(params: {
  header: string | null;
  requestId: string | null;
  dataId: string | null;
  secret: string | null;
  toleranceSeconds?: number;
  now?: number;
}): VerificationResult {
  if (!params.secret) return { ok: false, reason: "missing_secret" };
  if (!params.header) return { ok: false, reason: "missing_signature" };
  const { timestamp, signatures } = parseKeyValueHeader(params.header);
  if (!timestamp || signatures.length === 0) return { ok: false, reason: "missing_signature" };
  if (!params.dataId) return { ok: false, reason: "invalid_signature" };

  const tolerance = params.toleranceSeconds ?? 300;
  const now = params.now ?? Date.now();
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return { ok: false, reason: "invalid_signature" };
  if (Math.abs(now / 1000 - ts) > tolerance) {
    return { ok: false, reason: "timestamp_out_of_tolerance" };
  }

  const normalizedId = /^[a-z0-9]+$/i.test(params.dataId)
    ? params.dataId.toLowerCase()
    : params.dataId;
  const manifest = `id:${normalizedId};request-id:${params.requestId ?? ""};ts:${timestamp};`;
  const expected = hmac("sha256", params.secret, manifest);
  const ok = signatures.some((signature) => safeEqual(expected, signature));
  return ok ? { ok: true } : { ok: false, reason: "invalid_signature" };
}
