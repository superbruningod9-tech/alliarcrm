import { describe, expect, it } from "vitest";
import { computeFreshness, isStale, selectFieldsToRefresh } from "../lib/discovery/freshness";

describe("Freshness", () => {
  it("nunca verificado quando sem data", () => {
    const f = computeFreshness({});
    expect(f.status).toBe("nunca_verificado");
    expect(f.shouldReEnrich).toBe(true);
  });

  it("recente quando <30 dias", () => {
    const recent = new Date(Date.now() - 5 * 864e5).toISOString();
    const f = computeFreshness({ lastVerifiedAt: recent });
    expect(f.status).toBe("recente");
    expect(f.shouldReEnrich).toBe(false);
  });

  it("desatualizado quando >90 dias", () => {
    const old = new Date(Date.now() - 120 * 864e5).toISOString();
    const f = computeFreshness({ lastEnrichedAt: old });
    expect(f.status).toBe("desatualizado");
    expect(f.shouldReEnrich).toBe(true);
  });

  it("verificar quando entre 30 e 90 dias", () => {
    const mid = new Date(Date.now() - 60 * 864e5).toISOString();
    const f = computeFreshness({ lastDiscoveredAt: mid });
    expect(f.status).toBe("verificar");
  });

  it("isStale combina desatualizado e nunca verificado", () => {
    expect(isStale({})).toBe(true);
    const recent = new Date(Date.now() - 5 * 864e5).toISOString();
    expect(isStale({ lastVerifiedAt: recent })).toBe(false);
  });

  it("selectFieldsToRefresh lista campos faltantes", () => {
    const fields = selectFieldsToRefresh({ phones: [], emails: [], socials: {} });
    expect(fields).toContain("telefones");
    expect(fields).toContain("emails");
    expect(fields).toContain("website");
    expect(fields).toContain("fiscal");
    expect(fields).toContain("redes_sociais");
  });

  it("selectFieldsToRefresh retorna vazio quando completo", () => {
    const fields = selectFieldsToRefresh({ phones: [{}], emails: [{}], website: "https://x.com", fiscal: {}, socials: { ig: "x" } });
    expect(fields).toEqual([]);
  });
});
