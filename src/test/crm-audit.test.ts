import { describe, it, expect } from "vitest";
import { runCrmAudit } from "@/lib/crm-audit";
import type { Lead } from "@/lib/store";

const NOW = "2026-11-30T12:00:00.000Z";

function daysAgoIso(days: number): string {
  return new Date(Date.parse(NOW) - days * 24 * 60 * 60 * 1000).toISOString();
}

function makeLead(overrides: Partial<Lead> = {}): Lead {
  return {
    id: "lead-1",
    name: "Carlos Silva",
    company: "TechCorp",
    phone: "11999999999",
    value: 12000,
    stage: "novo",
    temp: "morno",
    priority: "média",
    owner: "Vendedor",
    lastContact: daysAgoIso(1),
    createdAt: daysAgoIso(2),
    updatedAt: daysAgoIso(1),
    timeline: [],
    ...overrides,
  };
}

describe("crm-audit (motor determinístico)", () => {
  it("não gera alertas com carteira vazia", () => {
    const result = runCrmAudit([], NOW);
    expect(result.alerts).toEqual([]);
    expect(result.counts.contato).toBe(0);
  });

  it("detecta contato incompleto sem telefone nem e-mail", () => {
    const result = runCrmAudit([makeLead({ id: "l1", phone: "", email: undefined })], NOW);
    const alert = result.alerts.find((a) => a.id === "contato-l1");
    expect(alert?.severity).toBe("critical");
    expect(alert?.detail).toContain("telefone");
  });

  it("detecta duplicação por empresa + telefone", () => {
    const result = runCrmAudit(
      [
        makeLead({ id: "l1", company: "Acme", phone: "11999999999" }),
        makeLead({ id: "l2", company: "acme", phone: "(11) 99999-9999" }),
      ],
      NOW
    );
    expect(result.alerts.some((a) => a.category === "duplicidade")).toBe(true);
  });

  it("detecta negociação parada e dados desatualizados", () => {
    const result = runCrmAudit(
      [makeLead({ id: "l3", stage: "negociacao", lastContact: daysAgoIso(40), updatedAt: daysAgoIso(40) })],
      NOW
    );
    expect(result.alerts.some((a) => a.id === "stall-l3")).toBe(true);
    expect(result.alerts.some((a) => a.id === "stale-l3")).toBe(true);
  });

  it("ignora negócios ganhos na auditoria", () => {
    const result = runCrmAudit([makeLead({ id: "l4", stage: "ganho", phone: "", updatedAt: daysAgoIso(90) })], NOW);
    expect(result.alerts).toEqual([]);
  });
});
