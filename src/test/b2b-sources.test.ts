import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getSourceIntelligenceSummary,
  isSourceAvailable,
  listB2BSources,
  recordSourceError,
  recordSourceSuccess,
  resetSourceTelemetryForTests,
  setB2BSourceState,
} from "../lib/discovery/source-registry";
import { lookupCnpjUnified, lookupOpenCnpj, lookupReceitaWs } from "../lib/discovery/open-cnpj";
import { lookupCep } from "../lib/discovery/cep";
import { listMunicipiosByUf, listUFs } from "../lib/discovery/ibge";
import { searchBrave, searchGeoapify, searchHunterDomain } from "../lib/discovery/gated-sources";
import {
  listScopedB2BSources,
  setScopedB2BSourceScope,
  setScopedB2BSourceState,
} from "../lib/b2b-sources.server";
import type { B2BContext } from "../lib/b2b.server";

function mockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe("B2B Source Registry & Telemetry (mocked)", () => {
  beforeEach(() => {
    resetSourceTelemetryForTests();
  });

  it("lists all 14 sources and keeps gated sources disabled without API keys", () => {
    const sources = listB2BSources();
    expect(sources.length).toBe(14);
    expect(isSourceAvailable("osm")).toBe(true);
    expect(isSourceAvailable("open_cnpj")).toBe(true);
    expect(isSourceAvailable("cep_api")).toBe(true);
    expect(isSourceAvailable("ibge")).toBe(true);

    // Fontes pagas/com chave permanecem desativadas sem chave
    expect(isSourceAvailable("geoapify")).toBe(false);
    expect(isSourceAvailable("brave_search")).toBe(false);
    expect(isSourceAvailable("hunter")).toBe(false);

    const res = setB2BSourceState("geoapify", { enabled: true, authorized: true });
    expect(res.ok).toBe(false);
    expect(res.error).toContain("GEOAPIFY_API_KEY");
  });

  it("records successes, errors, rate limits, and builds intelligence summary", () => {
    recordSourceSuccess("osm", 12, 5);
    recordSourceSuccess("open_cnpj", 0, 8);
    recordSourceError("receitaws", "HTTP 429", true);

    expect(isSourceAvailable("receitaws")).toBe(false);
    const summary = getSourceIntelligenceSummary();
    expect(summary.totalCompaniesFound).toBe(12);
    expect(summary.totalFieldsEnriched).toBe(13);
    expect(summary.topDiscoverySource?.id).toBe("osm");
    expect(summary.topEnrichmentSource?.id).toBe("open_cnpj");
    expect(summary.highestErrorSource?.id).toBe("receitaws");
  });
});

describe("OpenCNPJ, ReceitaWS, CEP, IBGE & Gated Sources (mocked fetch)", () => {
  beforeEach(() => {
    resetSourceTelemetryForTests();
  });

  it("lookupOpenCnpj parses valid response and handles 429", async () => {
    const fetchOk = vi.fn().mockResolvedValue(
      mockResponse(200, {
        razao_social: "EMPRESA TESTE LTDA",
        nome_fantasia: "EMPRESA TESTE",
        situacao_cadastral: "Ativa",
        data_inicio_atividade: "2018-05-10",
        cnae_principal: "6201501",
        cnae_principal_descricao: "Desenvolvimento de software",
        cep: "01001-000",
        municipio: "SAO PAULO",
        uf: "SP",
      })
    );
    const prof = await lookupOpenCnpj("19131243000197", fetchOk as any, false);
    expect(prof?.razaoSocial).toBe("EMPRESA TESTE LTDA");
    expect(prof?.enderecoCadastral?.cep).toBe("01001000");

    const fetch429 = vi.fn().mockResolvedValue(mockResponse(429, {}));
    const rateLimited = await lookupOpenCnpj("19131243000197", fetch429 as any, false);
    expect(rateLimited).toBeNull();
    expect(isSourceAvailable("open_cnpj")).toBe(false);
  });

  it("lookupReceitaWs parses valid response", async () => {
    const fetchOk = vi.fn().mockResolvedValue(
      mockResponse(200, {
        status: "OK",
        nome: "BANCO DO BRASIL SA",
        fantasia: "BANCO DO BRASIL",
        situacao: "ATIVA",
        tipo: "MATRIZ",
        atividade_principal: [{ code: "6421200", text: "Bancos comerciais" }],
        cep: "70.040-912",
      })
    );
    const prof = await lookupReceitaWs("00000000000191", fetchOk as any, false);
    expect(prof?.razaoSocial).toBe("BANCO DO BRASIL SA");
    expect(prof?.isMatriz).toBe(true);
  });

  it("lookupCnpjUnified cascades and detects situacao divergences", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("brasilapi.com.br")) {
        return mockResponse(200, {
          cnpj: "19131243000197",
          razao_social: "OPEN KNOWLEDGE BRASIL",
          descricao_situacao_cadastral: "ATIVA",
        });
      }
      if (url.includes("opencnpj.org")) {
        return mockResponse(200, {
          razao_social: "OPEN KNOWLEDGE BRASIL",
          nome_fantasia: "OKBR",
          situacao_cadastral: "BAIXADA",
        });
      }
      return mockResponse(404, {});
    });

    const result = await lookupCnpjUnified("19131243000197", fetchMock as any, true);
    expect(result.sourcesConsulted).toEqual(["brasil_api", "open_cnpj"]);
    expect(result.profile?.nomeFantasia).toBe("OKBR");
    expect(result.divergences.length).toBe(1);
    expect(result.divergences[0]?.field).toBe("situacao");
  });

  it("lookupCep uses BrasilAPI v2 and falls back to ViaCEP without inventing coordinates", async () => {
    const fetchViaCep = vi.fn(async (url: string) => {
      if (url.includes("brasilapi.com.br")) return mockResponse(500, {});
      return mockResponse(200, {
        logradouro: "Praça da Sé",
        bairro: "Sé",
        localidade: "São Paulo",
        uf: "SP",
      });
    });

    const cepData = await lookupCep("01001-000", fetchViaCep as any, false);
    expect(cepData?.street).toBe("Praça da Sé");
    expect(cepData?.lat).toBeUndefined();
    expect(cepData?.lng).toBeUndefined();
  });

  it("IBGE functions parse municipalities and UFs", async () => {
    const fetchIbge = vi.fn(async (url: string) => {
      if (url.includes("/municipios")) {
        return mockResponse(200, [{ id: 3550308, nome: "São Paulo", microrregiao: { mesorregiao: { UF: { nome: "São Paulo" } } } }]);
      }
      return mockResponse(200, [{ sigla: "SP", nome: "São Paulo" }]);
    });

    const muns = await listMunicipiosByUf("SP", fetchIbge as any, false);
    expect(muns[0]?.nome).toBe("São Paulo");
    const ufs = await listUFs(fetchIbge as any);
    expect(ufs[0]?.sigla).toBe("SP");
  });

  it("gated sources return empty/null when disabled", async () => {
    expect(await searchGeoapify("clinica")).toEqual([]);
    expect(await searchBrave("clinica")).toEqual([]);
    expect(await searchHunterDomain("exemplo.com.br")).toBeNull();
  });
});

describe("B2B Configurable Scope & Permissions (mocked Supabase)", () => {
  interface InMemDb {
    roles: { tenant_id: string; user_id: string; role: string }[];
    scopes: { tenant_id: string; scope: string; updated_by: string | null; updated_at: string }[];
    states: {
      id: string;
      tenant_id: string;
      scope_type: string;
      user_id: string | null;
      source_id: string;
      enabled: boolean;
      authorized: boolean;
      updated_by: string | null;
      updated_at: string;
    }[];
  }

  function makeContext(db: InMemDb, userId: string): B2BContext {
    const makeBuilder = (table: string) => {
      const filters: { col: string; val: unknown; op: "eq" | "is" }[] = [];
      const applyFilters = <T extends Record<string, any>>(rows: T[]) =>
        rows.filter((r) =>
          filters.every((f) => (f.op === "is" ? r[f.col] === f.val : r[f.col] === f.val))
        );

      const builder: any = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          filters.push({ col, val, op: "eq" });
          return builder;
        },
        is: (col: string, val: unknown) => {
          filters.push({ col, val, op: "is" });
          return builder;
        },
        maybeSingle: async () => {
          if (table === "user_roles") {
            return { data: applyFilters(db.roles)[0] ?? null, error: null };
          }
          if (table === "b2b_source_scope_settings") {
            return { data: applyFilters(db.scopes)[0] ?? null, error: null };
          }
          if (table === "b2b_source_states") {
            return { data: applyFilters(db.states)[0] ?? null, error: null };
          }
          return { data: null, error: null };
        },
        then: (resolve: (v: any) => void) => {
          if (table === "b2b_source_states") {
            return Promise.resolve({ data: applyFilters(db.states), error: null }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
        upsert: async (row: any) => {
          if (table === "b2b_source_scope_settings") {
            const idx = db.scopes.findIndex((s) => s.tenant_id === row.tenant_id);
            if (idx >= 0) db.scopes[idx] = row;
            else db.scopes.push(row);
          }
          return { error: null };
        },
        insert: async (row: any) => {
          if (table === "b2b_source_states") {
            db.states.push({ id: `st-${db.states.length + 1}`, ...row });
          }
          return { error: null };
        },
        update: (patch: any) => ({
          eq: async (_col: string, id: string) => {
            const row = db.states.find((s) => s.id === id);
            if (row) Object.assign(row, patch);
            return { error: null };
          },
        }),
      };
      return builder;
    };

    return {
      userId,
      supabase: { from: (table: string) => makeBuilder(table) } as any,
    };
  }

  beforeEach(() => {
    resetSourceTelemetryForTests();
  });

  it("enforces organization mode (admin only), individual mode (per-user), tenant isolation, and preserves settings across switches", async () => {
    const db: InMemDb = {
      roles: [
        { tenant_id: "tenant-1", user_id: "admin-1", role: "admin" },
        { tenant_id: "tenant-1", user_id: "seller-1", role: "vendedor" },
        { tenant_id: "tenant-2", user_id: "admin-2", role: "admin" },
      ],
      scopes: [],
      states: [],
    };

    const admin1 = makeContext(db, "admin-1");
    const seller1 = makeContext(db, "seller-1");
    const admin2 = makeContext(db, "admin-2");

    // 1. Padrão é organization
    const initial = await listScopedB2BSources(seller1, "tenant-1");
    expect(initial.scope).toBe("organization");
    expect(initial.isAdmin).toBe(false);

    // 2. Vendedor comum NÃO pode alterar fonte no modo organization nem mudar o escopo
    await expect(
      setScopedB2BSourceState(seller1, "tenant-1", "osm", { enabled: false })
    ).rejects.toThrow("Somente administradores");

    await expect(
      setScopedB2BSourceScope(seller1, "tenant-1", "individual")
    ).rejects.toThrow("Somente administradores");

    // 3. Admin altera fonte no modo organization -> vendedor enxerga
    await setScopedB2BSourceState(admin1, "tenant-1", "osm", { enabled: false });
    const sellerViewOrg = await listScopedB2BSources(seller1, "tenant-1");
    expect(sellerViewOrg.sources.find((s) => s.id === "osm")?.enabled).toBe(false);

    // 4. Isolamento entre tenants: tenant-2 continua com osm habilitado e admin-1 não acessa tenant-2
    const tenant2View = await listScopedB2BSources(admin2, "tenant-2");
    expect(tenant2View.sources.find((s) => s.id === "osm")?.enabled).toBe(true);
    await expect(listScopedB2BSources(admin1, "tenant-2")).rejects.toThrow("Acesso negado");

    // 5. Admin muda escopo para individual -> vendedor passa a poder personalizar sem afetar organization
    await setScopedB2BSourceScope(admin1, "tenant-1", "individual");
    await setScopedB2BSourceState(seller1, "tenant-1", "open_cnpj", { enabled: false });

    const sellerInd = await listScopedB2BSources(seller1, "tenant-1");
    expect(sellerInd.scope).toBe("individual");
    expect(sellerInd.sources.find((s) => s.id === "open_cnpj")?.enabled).toBe(false);

    // 6. Admin volta para organization -> configuração anterior da organização (osm=false) foi preservada!
    await setScopedB2BSourceScope(admin1, "tenant-1", "organization");
    const backToOrg = await listScopedB2BSources(seller1, "tenant-1");
    expect(backToOrg.scope).toBe("organization");
    expect(backToOrg.sources.find((s) => s.id === "osm")?.enabled).toBe(false);
    expect(backToOrg.sources.find((s) => s.id === "open_cnpj")?.enabled).toBe(true);
  });
});

describe("Re-enrichment resilience & safe merging", () => {
  it("enrichSingleLead survives when lead has missing categories, null website, and network failure", async () => {
    const { enrichSingleLead } = await import("../lib/discovery/enrichment");
    const mockFailingFetch = vi.fn().mockRejectedValue(new Error("Network timeout"));

    const bareLead: any = {
      key: "lead-bare-1",
      name: "Empresa Sem Categorias",
      sources: ["site"],
      fieldSources: {},
      phones: [],
      emails: [],
      score: 50,
      triggers: [],
    };

    const res = await enrichSingleLead(bareLead, { forceRefresh: true }, mockFailingFetch as any);
    expect(res).toBeDefined();
    expect(res.name).toBe("Empresa Sem Categorias");
    expect(res.phones).toBeDefined();
    expect(res.emails).toBeDefined();
    expect(res.completeness).toBeDefined();
    expect(res.completeness!.overallScore).toBeGreaterThanOrEqual(0);
  });
});
