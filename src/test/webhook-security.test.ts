import { describe, expect, it } from "vitest";
import { checkWebhookRateLimit, jsonError, readRawBodyWithLimit, timingSafeStringEqual, verifyHmacSha256Signature } from "@/middleware/webhookSecurity";
import { createHmac } from "node:crypto";

describe("webhook security helpers", () => {
  it("timingSafeStringEqual returns true for equal strings", () => {
    expect(timingSafeStringEqual("abc", "abc")).toBe(true);
  });
  it("timingSafeStringEqual returns false for different strings or nulls", () => {
    expect(timingSafeStringEqual("abc", "abd")).toBe(false);
    expect(timingSafeStringEqual("abc", "ab")).toBe(false);
    expect(timingSafeStringEqual(null, "a")).toBe(false);
    expect(timingSafeStringEqual("a", undefined)).toBe(false);
  });
  it("verifyHmacSha256Signature validates sha256 header", () => {
    const secret = "topsecret";
    const raw = JSON.stringify({ hello: "world" });
    const sig = "sha256=" + createHmac("sha256", secret).update(raw, "utf8").digest("hex");
    expect(verifyHmacSha256Signature(raw, sig, secret)).toBe(true);
    expect(verifyHmacSha256Signature(raw, sig, "wrong")).toBe(false);
    expect(verifyHmacSha256Signature(raw, "sha256=bad", secret)).toBe(false);
    expect(verifyHmacSha256Signature(raw, null, secret)).toBe(false);
  });

  it("checkWebhookRateLimit blocks after max requests in memory", async () => {
    const key = `test:${Date.now()}:${Math.random()}`;
    expect(await checkWebhookRateLimit(key, 2, 60_000)).toBe(true);
    expect(await checkWebhookRateLimit(key, 2, 60_000)).toBe(true);
    expect(await checkWebhookRateLimit(key, 2, 60_000)).toBe(false);
  });

  it("jsonError returns Retry-After for 429", async () => {
    const res = jsonError(429, "Too many requests");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
  });

  it("readRawBodyWithLimit rejects oversized body", async () => {
    const req = new Request("http://localhost/test", { method: "POST", body: "x".repeat(200) });
    const out = await readRawBodyWithLimit(req, 100);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.response.status).toBe(413);
  });

  it("readRawBodyWithLimit accepts valid body", async () => {
    const req = new Request("http://localhost/test", { method: "POST", body: '{"ok":true}' });
    const out = await readRawBodyWithLimit(req, 1024);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.text).toContain("ok");
  });
});
