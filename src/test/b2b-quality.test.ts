import { describe, expect, it } from "vitest";
import { b2bCompany, parseB2BCsvReport, type B2BCompany } from "../lib/b2b";
import {
  DEFAULT_B2B_ICP,
  entityKey,
  existingDomains,
  loadB2BIcp,
  rankByIcp,
  resolveEntities,
  scoreIcp,
} from "../lib/b2b-quality";

function company(overrides: Partial<B2BCompany> = {}): B2BCompany {
  return b2bCompany.parse({ name: "Empresa", company: "Empresa", domain: "empresa.com", ...overrides });
}

describe("B2B — importação parcial de CSV (#15)", () => {
  it("importa linhas válidas mesmo com linhas inválidas no lote", () => {
    const csv = [
      "name,company,domain,email,phone",
      "Ana,Acme,acme.com,ana@acme.com,(11) 99999-8888",
      "Carla,Beta,dominio_invalido,,",
      "Bruno,Beta,beta.com.br,bruno@beta.com.br,+55 21 3333-4444",
    ].join("\n");

    const report = parseB2BCsvReport(csv);
    expect(report.totalRows).toBe(3);
    expect(report.validRows).toBe(2);
    expect(report.invalidRows).toBe(1);
    expect(report.rows.map((row) => row.domain)).toEqual(["acme.com", "beta.com.br"]);
    expect(report.issues.some((issue) => issue.severity === "error" && issue.line === 3)).toBe(true);
  });

  it("normaliza contatos e sinaliza e-mail inválido sem descartar a linha (#16)", () => {
    const csv = [
      "nome,empresa,dominio,email,telefone",
      "Carla,Gama,gama.com,EMAIL-INVALIDO,(11) 98888-7777",
    ].join("\n");

    const report = parseB2BCsvReport(csv);
    expect(report.validRows).toBe(1);
    expect(report.rows[0]?.phone).toBe("+5511988887777");
    expect(report.rows[0]?.email).toBe("");
    expect(report.issues.some((issue) => issue.field === "email" && issue.severity === "warning")).toBe(true);
  });

  it("remove duplicatas do arquivo", () => {
    const csv = [
      "name,domain",
      "Acme,acme.com",
      "Acme LTDA,acme.com",
    ].join("\n");

    const report = parseB2BCsvReport(csv);
    expect(report.validRows).toBe(1);
    expect(report.duplicateRows).toBe(1);
  });
});

describe("B2B — resolução de entidades (#14)", () => {
  it("usa domínio como chave e nome normalizado como fallback", () => {
    expect(entityKey({ domain: "acme.com", name: "Acme", company: "Acme" })).toBe("d:acme.com");
    expect(entityKey({ domain: "", name: "Acme Ltda.", company: "Acme Ltda." })).toBe("n:acme");
    expect(entityKey({ domain: "", name: "ÁCME S.A.", company: "ÁCME S.A." })).toBe("n:acme");
  });

  it("mescla registros do mesmo domínio preservando o campo mais completo", () => {
    const merged = resolveEntities([
      company({ name: "Acme", industry: "", employees: undefined, technologies: ["react"] }),
      company({ name: "Acme Tecnologia", industry: "Software", employees: 80, technologies: ["node"] }),
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0]?.industry).toBe("Software");
    expect(merged[0]?.employees).toBe(80);
    expect(merged[0]?.technologies).toEqual(["react", "node"]);
    expect(merged[0]?.name).toBe("Acme Tecnologia");
  });

  it("identifica domínios já conhecidos", () => {
    expect(existingDomains(["a.com", "b.com"], [company({ domain: "b.com" })])).toEqual(["b.com"]);
  });
});

describe("B2B — qualificação por ICP (#18)", () => {
  const icp = {
    ...DEFAULT_B2B_ICP,
    industries: ["tecnologia", "software"],
    minEmployees: 20,
    maxEmployees: 500,
  };

  it("pontua 100 quando todos os critérios configurados batem", () => {
    const result = scoreIcp(
      company({ industry: "Tecnologia", employees: 120, country: "Brasil", email: "x@acme.com" }),
      icp
    );
    expect(result.score).toBe(100);
    expect(result.band).toBe("hot");
    expect(result.missing).toEqual([]);
  });

  it("penaliza apenas os critérios não atendidos", () => {
    const result = scoreIcp(company({ industry: "Varejo", employees: 5, country: "Brasil", phone: "+5511999999999" }), icp);
    expect(result.score).toBe(40); // país (15) + domínio (10) + contato (15) de 100
    expect(result.band).toBe("cold");
    expect(result.missing).toContain("setor fora do ICP");
    expect(result.missing).toContain("porte fora do ICP");
  });

  it("não penaliza critérios que a empresa não configurou", () => {
    const result = scoreIcp(company({ country: "Brasil", email: "x@acme.com" }), DEFAULT_B2B_ICP);
    expect(result.score).toBe(100);
  });

  it("carrega ICP por env e ignora JSON inválido", () => {
    expect(loadB2BIcp('{"industries":["saude"],"minEmployees":10}')).toMatchObject({
      industries: ["saude"],
      minEmployees: 10,
    });
    expect(loadB2BIcp("{invalido")).toBe(DEFAULT_B2B_ICP);
    expect(loadB2BIcp(undefined)).toBe(DEFAULT_B2B_ICP);
  });

  it("ordena por aderência ao ICP", () => {
    const ranked = rankByIcp(
      [
        company({ domain: "frio.com", industry: "Varejo", country: "Brasil", email: "a@frio.com" }),
        company({ domain: "quente.com", industry: "Software", employees: 100, country: "Brasil", email: "a@quente.com" }),
      ],
      icp
    );
    expect(ranked[0]?.company.domain).toBe("quente.com");
  });
});
