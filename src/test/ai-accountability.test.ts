import { describe, it, expect } from "vitest";
import { isPaidProvider, estimateCostUsd, normalizeTokenUsage } from "@/lib/ai-cost";
import { evaluateAiAccess } from "@/lib/ai-access";
import { monthStartIso } from "@/lib/ai-usage.server";
import { dedupeAlerts, runCrmAuditSegment } from "@/lib/crm-audit";
import type { Lead } from "@/lib/store";

const baseAccess = {
  isPaid: false,
  paidAuthorized: false,
  allowPaid: false,
  monthlyTokenLimit: 0,
  usedThisMonth: 0,
  hasTenant: true,
  persistenceReady: true,
};

describe("contabilização e segurança de IA", () => {
  it("classifica apenas provedores pagos", () => {
    expect(isPaidProvider("groq")).toBe(false);
    expect(isPaidProvider("gemini")).toBe(false);
    expect(isPaidProvider("anthropic")).toBe(true);
    expect(isPaidProvider("openai")).toBe(true);
  });

  it("normaliza tokens de formatos OpenAI, Anthropic e Gemini", () => {
    expect(normalizeTokenUsage({ prompt_tokens: 100, completion_tokens: 20 })).toEqual({ input: 100, output: 20, estimated: false });
    expect(normalizeTokenUsage({ usage: { input_tokens: 40, output_tokens: 10 } })).toEqual({ input: 40, output: 10, estimated: false });
    expect(normalizeTokenUsage({ usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3 } })).toEqual({ input: 7, output: 3, estimated: false });
    const estimated = normalizeTokenUsage(undefined, "abc");
    expect(estimated.estimated).toBe(true);
    expect(estimated.input).toBeGreaterThan(0);
  });

  it("estima custo somente quando há tabela de preços", () => {
    expect(estimateCostUsd("openai", "openai/gpt-4o-mini", 1_000_000, 0)).toBe(0.15);
    expect(estimateCostUsd("groq", "groq/llama-3.3-70b-versatile", 100, 100)).toBeNull();
  });

  it("bloqueia chamada paga sem autorização, saldo ou contabilização", () => {
    expect(evaluateAiAccess({ ...baseAccess, isPaid: true }).allowed).toBe(false);
    expect(evaluateAiAccess({ ...baseAccess, isPaid: true, paidAuthorized: true }).allowed).toBe(false);
    expect(evaluateAiAccess({ ...baseAccess, isPaid: true, paidAuthorized: true, allowPaid: true, hasTenant: false }).allowed).toBe(false);
    expect(evaluateAiAccess({ ...baseAccess, isPaid: true, paidAuthorized: true, allowPaid: true, persistenceReady: false }).allowed).toBe(false);
    expect(evaluateAiAccess({ ...baseAccess, isPaid: true, paidAuthorized: true, allowPaid: true }).allowed).toBe(true);
  });

  it("bloqueia ao atingir limite mensal e permite ilimitado", () => {
    expect(evaluateAiAccess({ ...baseAccess, monthlyTokenLimit: 100, usedThisMonth: 100 }).allowed).toBe(false);
    expect(evaluateAiAccess({ ...baseAccess, monthlyTokenLimit: 101, usedThisMonth: 100 }).allowed).toBe(true);
    expect(evaluateAiAccess({ ...baseAccess, monthlyTokenLimit: 10, usedThisMonth: 50, persistenceReady: false }).allowed).toBe(true);
  });

  it("usa início de mês UTC", () => {
    expect(monthStartIso().endsWith("-01T00:00:00.000Z")).toBe(true);
  });
});

describe("auditoria por segmento", () => {
  const lead: Lead = {
    id: "l1", name: "Empresa", company: "Acme", phone: "", value: 1000, stage: "novo",
    temp: "morno", priority: "média", owner: "V", lastContact: "2026-11-30", createdAt: "2026-11-30",
    updatedAt: "2026-11-30", timeline: [],
  };

  it("dedupe alertas equivalentes", () => {
    const a = { id: "1", category: "contato" as const, severity: "info" as const, title: "x", detail: "y" };
    expect(dedupeAlerts([a, { ...a, id: "2" }])).toHaveLength(1);
  });

  it("separa segmentos e mantém indicações por categoria", () => {
    const result = runCrmAuditSegment([lead], "contato", "2026-11-30T12:00:00.000Z");
    expect(result.alerts.every((a) => a.category === "contato")).toBe(true);
    expect(result.counts.contato).toBe(result.alerts.length);
    expect(runCrmAuditSegment([lead], "negocio", "2026-11-30T12:00:00.000Z").alerts).toHaveLength(0);
  });
});
