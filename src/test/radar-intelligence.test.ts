import { describe, it, expect } from "vitest";
import {
  daysSince,
  analyzeForgottenOpportunities,
  getNextBestMove,
  analyzeLeadContext,
} from "@/lib/radar-intelligence";
import type { Lead } from "@/lib/store";

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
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
    ownerId: "user-1",
    lastContact: "Hoje",
    createdAt: daysAgoIso(0),
    updatedAt: daysAgoIso(0),
    timeline: [],
    proposalOpen: false,
    ...overrides,
  };
}

describe("radar-intelligence", () => {
  it("daysSince handles missing, invalid, and past dates", () => {
    expect(daysSince(undefined)).toBe(0);
    expect(daysSince("invalid-date")).toBe(0);
    expect(daysSince(daysAgoIso(0))).toBe(0);
    expect(daysSince(daysAgoIso(5))).toBe(5);
  });

  it("analyzeForgottenOpportunities ignores ganho leads and resolvedIds", () => {
    const leads = [
      makeLead({ id: "l1", stage: "ganho", updatedAt: daysAgoIso(10) }),
      makeLead({ id: "l2", stage: "proposta", updatedAt: daysAgoIso(5) }),
    ];
    const resolved = new Set(["l2"]);
    expect(analyzeForgottenOpportunities(leads, resolved)).toEqual([]);
  });

  it("detects proposta_sem_retorno when proposalOpen or >= 2 days", () => {
    const openProp = makeLead({
      id: "p1",
      stage: "proposta",
      proposalOpen: true,
      updatedAt: daysAgoIso(0),
      timeline: [{ at: "Hoje", kind: "proposta", text: "Enviada" }],
    });
    const oldProp = makeLead({
      id: "p2",
      stage: "proposta",
      proposalOpen: false,
      updatedAt: daysAgoIso(3),
      timeline: [{ at: "3d", kind: "proposta", text: "Enviada" }],
    });

    const ops = analyzeForgottenOpportunities([openProp, oldProp]);
    expect(ops).toHaveLength(2);
    expect(ops.every((o) => o.reasonCode === "proposta_sem_retorno")).toBe(true);
    expect(ops.every((o) => o.priority === "alta")).toBe(true);
  });

  it("detects negociacao_estagnada, sem_contato_inicial, esquecido_em_contato, recuperacao_antiga, and risco_perda", () => {
    const leads: Lead[] = [
      makeLead({ id: "neg", stage: "negociacao", updatedAt: daysAgoIso(4), timeline: [{ at: "4d", kind: "nota", text: "Ok" }] }),
      makeLead({ id: "novo", stage: "novo", timeline: [] }),
      makeLead({ id: "contato", stage: "contato", updatedAt: daysAgoIso(5), timeline: [{ at: "5d", kind: "msg", text: "Oi" }] }),
      makeLead({ id: "antiga", stage: "contato", updatedAt: daysAgoIso(15), timeline: [{ at: "15d", kind: "msg", text: "Oi" }] }),
      makeLead({ id: "quente", stage: "contato", temp: "quente", updatedAt: daysAgoIso(2), timeline: [{ at: "2d", kind: "msg", text: "Oi" }] }),
    ];

    const ops = analyzeForgottenOpportunities(leads);
    const byId = Object.fromEntries(ops.map((o) => [o.lead.id, o]));

    expect(byId["neg"]?.reasonCode).toBe("negociacao_estagnada");
    expect(byId["novo"]?.reasonCode).toBe("sem_contato_inicial");
    expect(byId["contato"]?.reasonCode).toBe("esquecido_em_contato");
    expect(byId["antiga"]?.reasonCode).toBe("recuperacao_antiga");
    expect(byId["quente"]?.reasonCode).toBe("risco_perda");
  });

  it("sorts opportunities by urgencyScore descending and getNextBestMove returns top item", () => {
    const low = makeLead({
      id: "low",
      stage: "novo",
      temp: "frio",
      priority: "baixa",
      value: 1000,
      timeline: [],
    });
    const high = makeLead({
      id: "high",
      stage: "proposta",
      temp: "quente",
      priority: "alta",
      value: 50000,
      updatedAt: daysAgoIso(6),
      timeline: [{ at: "6d", kind: "proposta", text: "Proposta enviada" }],
    });

    const ops = analyzeForgottenOpportunities([low, high]);
    expect(ops[0]?.lead.id).toBe("high");
    expect(getNextBestMove([low, high])?.lead.id).toBe("high");
    expect(getNextBestMove([])).toBeNull();
  });

  it("analyzeLeadContext extracts objections, needs, attentionPoints, and contextual message", () => {
    const lead = makeLead({
      stage: "proposta",
      phone: "",
      value: 0,
      updatedAt: daysAgoIso(4),
      timeline: [
        { at: "5d", kind: "call", text: "Cliente precisa de automação para a equipe" },
        { at: "4d", kind: "nota", text: "Achou o preço caro e pediu desconto" },
      ],
    });

    const ctx = analyzeLeadContext(lead);
    expect(ctx.summary).toContain("Carlos Silva");
    expect(ctx.identifiedNeeds).toHaveLength(1);
    expect(ctx.recordedObjections).toHaveLength(1);
    expect(ctx.attentionPoints).toContain("Telefone não cadastrado — dificulta contato direto.");
    expect(ctx.attentionPoints).toContain("Valor da oportunidade ainda não foi preenchido.");
    expect(ctx.attentionPoints).toContain("Proposta em aberto aguardando retorno ou confirmação.");
    expect(ctx.suggestedWhatsappMessage).toContain("Carlos Silva");
    expect(ctx.suggestedWhatsappMessage).toContain("proposta");
  });
});
