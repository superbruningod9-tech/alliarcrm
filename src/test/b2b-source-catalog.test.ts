import { describe, expect, it } from "vitest";
import {
  B2B_SOURCE_CATALOG,
  getB2BSource,
  getB2BSourcesByKind,
  getDefaultB2BSources,
  isB2BSourceAvailable,
} from "../lib/b2b-sources";

describe("B2B source catalog", () => {
  it("mantém fontes gratuitas padrão para a pesquisa básica funcionar sem nenhuma credencial", () => {
    const defaults = getDefaultB2BSources();
    expect(defaults.map((s) => s.id)).toEqual(expect.arrayContaining(["osm", "receita", "web"]));
    for (const s of defaults) {
      expect(s.kind).toBe("free");
      expect(s.requiresKey).toBe(false);
      expect(s.enabledByDefault).toBe(true);
    }
  });

  it("classifica provedores pagos como opcionais, com chave e fora do padrão", () => {
    const paid = getB2BSourcesByKind("paid");
    expect(paid.length).toBeGreaterThan(0);
    for (const s of paid) {
      expect(s.kind).toBe("paid");
      expect(s.requiresKey).toBe(true);
      expect(s.enabledByDefault).toBe(false);
    }
    expect(B2B_SOURCE_CATALOG.some((s) => s.id === "serper")).toBe(true);
    expect(B2B_SOURCE_CATALOG.some((s) => s.id === "firecrawl")).toBe(true);
  });

  it("permite Google Places como fonte gratuita (crédito Google) com chave e não como padrão obrigatório", () => {
    const google = getB2BSource("google_places");
    expect(google).not.toBeNull();
    expect(google?.kind).toBe("free");
    expect(google?.requiresKey).toBe(true);
    expect(google?.enabledByDefault).toBe(false);
    expect(google?.costNote).toContain("grátis");
  });

  it("retorna fonte por id e avalia disponibilidade corretamente", () => {
    const web = getB2BSource("web");
    expect(web?.enabledByDefault).toBe(true);
    expect(isB2BSourceAvailable(web, true)).toBe(true);

    const serper = getB2BSource("serper");
    expect(isB2BSourceAvailable(serper, false)).toBe(false);
    expect(isB2BSourceAvailable(serper, true)).toBe(true);
  });

  it("mantém o B2B utilizável sem API paga configurada", () => {
    const requiredForBasic = getDefaultB2BSources().filter((s) => !s.enabledByDefault);
    expect(requiredForBasic).toEqual([]);
  });
});
