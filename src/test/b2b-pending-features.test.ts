import { describe, expect, it } from "vitest";
import { parseSmartCsv, applyMapping, validateImportedRow } from "../lib/discovery/smart-import";
import { searchCnae, findCnaeByCode } from "../lib/discovery/cnae-catalog";
import { nextRadius, shouldExpand, buildHeatGrid } from "../lib/discovery/geo-expansion";
// @ts-ignore
import { buildHeatGrid as bhg } from "../lib/discovery/heat-map";
import { buildComparison } from "../lib/discovery/lead-comparison";

describe("Smart import", () => {
  it("detecta colunas por sinônimo", () => {
    const csv = "Empresa,CNPJ,E-mail,Telefone\nAcme,12345678000190,a@b.com,11999998888";
    const p = parseSmartCsv(csv);
    expect(p.mapping["Empresa"]).toBe("company");
    expect(p.mapping["CNPJ"]).toBe("cnpj");
    expect(p.mapping["E-mail"]).toBe("email");
    expect(p.mapping["Telefone"]).toBe("phone");
  });

  it("applyMapping produz linhas canônicas", () => {
    const csv = "Empresa,CNPJ\nAcme,12345678000190";
    const p = parseSmartCsv(csv);
    const rows = applyMapping(p, p.mapping);
    expect(rows[0]?.company).toBe("Acme");
    expect(rows[0]?.cnpj).toBe("12345678000190");
  });

  it("validateImportedRow detecta CNPJ inválido", () => {
    const r = validateImportedRow({ name: "X", company: "X", cnpj: "123" } as any);
    expect(r.ok).toBe(false);
    expect(r.issues).toContain("CNPJ inválido");
  });
});

describe("CNAE catalog", () => {
  it("busca por código", () => {
    const res = searchCnae("8640-2/02");
    expect(res.length).toBeGreaterThan(0);
    expect(res[0]?.code).toBe("8640-2/02");
  });

  it("busca por descrição", () => {
    const res = searchCnae("farmácia");
    expect(res.length).toBeGreaterThan(0);
  });

  it("findCnaeByCode", () => {
    expect(findCnaeByCode("8640-2/02")?.description).toContain("Laboratórios clínicos");
  });
});

describe("Geo expansion", () => {
  it("nextRadius dobra gradualmente", () => {
    expect(nextRadius(5)).toBe(10);
    expect(nextRadius(50)).toBeNull();
  });

  it("shouldExpand quando poucos resultados", () => {
    expect(shouldExpand(3)).toBe(true);
    expect(shouldExpand(20)).toBe(false);
  });
});

describe("Heat map", () => {
  it("buildHeatGrid agrupa por célula", () => {
    const g = bhg([{ lat: -30.0, lng: -51.0, weight: 1 }, { lat: -30.0, lng: -51.0, weight: 1 }, { lat: -23.0, lng: -46.0, weight: 1 }]);
    expect(g.totalCount).toBe(3);
    expect(g.maxCount).toBe(2);
    expect(g.cells.length).toBe(2);
  });
});

describe("Lead comparison", () => {
  it("buildComparison destaca diferenças", () => {
    const rows = buildComparison([{ name: "A", score: 80 }, { name: "B", score: 50 }]);
    const scoreRow = rows.find((r) => r.field === "Score");
    expect(scoreRow?.highlight).toBe(true);
    const nameRow = rows.find((r) => r.field === "Nome");
    expect(nameRow?.highlight).toBe(true);
  });
});
