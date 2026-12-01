// src/middleware/webhookSecurity.ts
// Middleware de segurança para webhooks públicos: parsing limitado, validação Zod,
// autenticação por token em tempo constante, sanitização e rate limiting por IP+tenant.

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

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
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

export function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: SECURITY_HEADERS,
  });
}

export function jsonSuccess<T>(payload: T, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: SECURITY_HEADERS });
}

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim().slice(0, 64);
  return (req.headers.get("x-real-ip") ?? "unknown").slice(0, 64);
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
  if (expected) {
    if (!authHeader?.startsWith("Bearer ")) {
      return { valid: false, error: jsonError(401, "Missing Bearer token") };
    }
    if (!timingSafeEqual(authHeader.slice(7).trim(), expected)) {
      return { valid: false, error: jsonError(401, "Invalid token") };
    }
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
