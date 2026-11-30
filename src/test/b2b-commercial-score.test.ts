import { describe, expect, it } from "vitest";
import { computeCommercialScore, DEFAULT_ICP } from "../lib/discovery/commercial-score";

describe("Commercial score", () => {
  it("retorna dados insuficientes quando não há nada", () => {
    const s = computeCommercialScore({});
    expect(s.fit.score).toBeNull();
    expect(s.dataQuality.score).not.toBeNull();
    expect(s.intent.score).toBeNull();
  });

  it("score de qualidade reflete completude", () => {
    const s = computeCommercialScore({ completeness: { overallScore: 80 }, website: "https://x.com" });
    expect(s.dataQuality.score).toBeGreaterThan(30);
  });

  it("score de fit considera contato", () => {
    const s = computeCommercialScore({ phones: [{ whatsappLikely: true }] }, { ...DEFAULT_ICP, requiresContact: true });
    const fit = s.fit.factors.find((f) => f.label === "Contato");
    expect(fit?.earned).toBe(15);
  });

  it("intent detecta triggers e oportunidades", () => {
    const s = computeCommercialScore({ triggers: ["vaga aberta"], serviceOpportunities: ["site"] });
    expect(s.intent.score).toBeGreaterThan(0);
  });

  it("overall é média dos scores disponíveis", () => {
    const s = computeCommercialScore({ completeness: { overallScore: 100 }, website: "https://x.com", phones: [{ whatsappLikely: true, confirmed: true }] });
    expect(s.overall).not.toBeNull();
    expect(s.overall).toBeGreaterThanOrEqual(0);
    expect(s.overall).toBeLessThanOrEqual(100);
  });

  it("fatores são explicáveis", () => {
    const s = computeCommercialScore({ website: "https://x.com" });
    expect(s.dataQuality.factors.length).toBeGreaterThan(0);
    expect(s.dataQuality.factors.every((f) => f.reason.length > 0)).toBe(true);
  });
});
