// src/middleware/webhookSecurity.ts
// Middleware de segurança para webhooks públicos: parsing limitado, validação Zod,
// autenticação por token em tempo constante, sanitização e rate limiting por IP+tenant.

import { createHmac, timingSafeEqual as timingSafeEqualBytes } from "node:crypto";
import { z, type ZodSchema } from "zod";

/** Rate limiter em memória com poda para evitar crescimento ilimitado. */
class RateLimiter {
  private store = new Map<string, { count: number; reset: number }>();
  constructor(private maxRequests: number = 60, private windowMs: number = 60_000) {}

  private prune(now: number): void {
    if (this.store.size < 5_000) return;
    for (const [key, record] of this.store) {
      if (now > record.reset) this.store.delete(key);
    }
    if (this.store.size >= 5_000) this.store.clear();
  }

  isAllowed(key: string): boolean {
    const now = Date.now();
    this.prune(now);
    const record = this.store.get(key);
    if (!record || now > record.reset) {
      this.store.set(key, { count: 1, reset: now + this.windowMs });
      return true;
    }
    if (record.count < this.maxRequests) {
      record.count += 1;
      return true;
    }
    return false;
  }
}

const limiter = new RateLimiter(
  Number(process.env["RATE_LIMIT_MAX_REQUESTS"]) || 60,
  Number(process.env["RATE_LIMIT_WINDOW_MS"]) || 60_000,
);

const MAX_BODY_BYTES = 1_048_576; // 1 MB

/** Compara??o timing-safe para strings arbitr?rias. */
export function timingSafeStringEqual(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return timingSafeEqualBytes(a, b);
}

function timingSafeEqual(a: string, b: string): boolean {
  return timingSafeStringEqual(a, b);
}

/** Verifica HMAC SHA-256 (ex.: X-Hub-Signature-256: sha256=<hex>). */
export function verifyHmacSha256Signature(rawBody: string, header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const prefix = "sha256=";
  const raw = header.trim();
  if (!raw.toLowerCase().startsWith(prefix)) return false;
  const gotHex = raw.slice(prefix.length).trim();
  if (!/^[a-f0-9]{64}$/i.test(gotHex)) return false;
  const expectedHex = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const got = Buffer.from(gotHex.toLowerCase(), "hex");
  const expected = Buffer.from(expectedHex, "hex");
  if (got.length !== expected.length) return false;
  return timingSafeEqualBytes(got, expected);
}

function sanitizeString(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, 5_000);
}

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Type": "application/json",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

export function jsonError(status: number, message: string, extraHeaders?: Record<string, string>): Response {
  const headers: Record<string, string> = { ...SECURITY_HEADERS, ...(extraHeaders ?? {}) };
  if (status === 429 && !headers["Retry-After"]) headers["Retry-After"] = "60";
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers,
  });
}

export function jsonSuccess<T>(payload: T, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: SECURITY_HEADERS });
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim().slice(0, 64);
  return (req.headers.get("x-real-ip") ?? "unknown").slice(0, 64);
}

function clientIp(req: Request): string { return getClientIp(req); }

const namedLimiters = new Map<string, RateLimiter>();
function checkWebhookRateLimitMemory(key: string, maxRequests = 60, windowMs = 60_000): boolean {
  const k = `${maxRequests}:${windowMs}`;
  let rl = namedLimiters.get(k);
  if (!rl) { rl = new RateLimiter(maxRequests, windowMs); namedLimiters.set(k, rl); }
  return rl.isAllowed(key);
}

async function checkWebhookRateLimitDistributed(key: string, maxRequests: number, windowMs: number): Promise<boolean | null> {
  if (process.env["RATE_LIMIT_DISTRIBUTED"] !== "1") return null;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).rpc("consume_rate_limit", {
      p_key: key.slice(0, 500),
      p_max: maxRequests,
      p_window_ms: windowMs,
    });
    if (error) {
      const msg = String(error.message || "").toLowerCase();
      if (error.code === "42P01" || error.code === "42883" || msg.includes("does not exist")) return null; // migration not applied
      console.warn("[rate-limit] distributed check failed, falling back to memory", error.message);
      return null;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (row && typeof row.allowed === "boolean") return row.allowed;
    return null;
  } catch (e) {
    console.warn("[rate-limit] distributed check error, falling back to memory", e);
    return null;
  }
}

export async function checkWebhookRateLimit(key: string, maxRequests = 60, windowMs = 60_000): Promise<boolean> {
  const memAllowed = checkWebhookRateLimitMemory(key, maxRequests, windowMs);
  if (!memAllowed) return false;
  const distributed = await checkWebhookRateLimitDistributed(key, maxRequests, windowMs);
  if (distributed === null) return true; // fallback to memory result
  return distributed;
}

export async function readRawBodyWithLimit(req: Request, maxBytes = MAX_BODY_BYTES): Promise<{ ok: true; text: string } | { ok: false; response: Response }> {
  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, response: jsonError(413, "Payload too large") };
  }
  let text = "";
  try { text = await req.text(); } catch { return { ok: false, response: jsonError(400, "Invalid request body") }; }
  if (text.length > maxBytes) return { ok: false, response: jsonError(413, "Payload too large") };
  return { ok: true, text };
}

export function asJsonRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export async function validateWebhook<T>(
  req: Request,
  schema: ZodSchema<T>,
  tokenEnv = "API_WEBHOOK_TOKEN",
): Promise<{ valid: true; data: T } | { valid: false; error: Response }> {
  const tenant = getTenantId(req);
  const key = `${clientIp(req)}|${tenant}`;
  if (!limiter.isAllowed(key)) {
    return { valid: false, error: jsonError(429, "Too many requests – rate limit exceeded") };
  }

  const authHeader = req.headers.get("authorization");
  const expected = process.env[tokenEnv];
  if (!expected) {
    return { valid: false, error: jsonError(503, "Webhook auth not configured") };
  }
  if (!authHeader?.startsWith("Bearer ")) {
    return { valid: false, error: jsonError(401, "Missing Bearer token") };
  }
  if (!timingSafeEqual(authHeader.slice(7).trim(), expected)) {
    return { valid: false, error: jsonError(401, "Invalid token") };
  }

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) {
    return { valid: false, error: jsonError(413, "Payload too large") };
  }

  let text: string;
  try {
    text = await req.text();
  } catch {
    return { valid: false, error: jsonError(400, "Invalid request body") };
  }
  if (text.length > MAX_BODY_BYTES) {
    return { valid: false, error: jsonError(413, "Payload too large") };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { valid: false, error: jsonError(400, "Invalid JSON body") };
  }

  const sanitized = (function walk(value: unknown, depth: number): unknown {
    if (depth > 30) return null;
    if (Array.isArray(value)) return value.slice(0, 1_000).map((v) => walk(v, depth + 1));
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (k.length > 200) continue;
        out[k] = walk(v, depth + 1);
      }
      return out;
    }
    return sanitizeString(value);
  })(raw, 0);

  const result = schema.safeParse(sanitized as T);
  if (!result.success) {
    return { valid: false, error: jsonError(400, `Payload validation error: ${result.error.message}`) };
  }
  return { valid: true, data: result.data };
}

/** Helper to extract tenant id from query string – many routes use the `t` param. */
export function getTenantId(req: Request): string {
  try {
    const url = new URL(req.url);
    const t = url.searchParams.get("t");
    return t && /^[0-9a-f-]{1,64}$/i.test(t) ? t : "default";
  } catch {
    return "default";
  }
}
