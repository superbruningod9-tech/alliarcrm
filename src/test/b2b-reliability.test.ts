import { beforeEach, describe, expect, it, vi } from "vitest";
import type { B2BContext } from "../lib/b2b.server";

const hoisted = vi.hoisted(() => ({
  adminUpdates: [] as { patch: Record<string, unknown>; filters: { op: string; col: string; val: unknown }[] }[],
}));

vi.mock("@/lib/discovery/crawler", () => ({
  crawlSite: vi.fn(async () => ({
    diagnosis: { hasSite: true, reachable: true, https: true },
    record: {
      phones: ["(11) 3333-4444"],
      emails: ["contato@empresa-crawler.com.br"],
      whatsapp: ["(11) 99999-8888"],
      socials: { instagram: "https://instagram.com/empresa" },
      cnpj: "19131243000197",
    },
  })),
  crawlSiteDeep: vi.fn(async () => ({
    diagnosis: { hasSite: true, reachable: true, https: true },
    record: {
      phones: ["(11) 3333-4444"],
      emails: ["contato@empresa-crawler.com.br"],
      whatsapp: ["(11) 99999-8888"],
      socials: { instagram: "https://instagram.com/empresa" },
      cnpj: "19131243000197",
    },
  })),
  isOfficialSiteCandidate: vi.fn(() => true),
  extractFromHtml: vi.fn(),
  isSafePublicUrl: vi.fn(() => true),
  KEY_PATHS: [],
}));

vi.mock("@/lib/discovery/open-cnpj", () => ({
  lookupCnpjUnified: vi.fn(async () => ({
    profile: {
      cnpj: "19131243000197",
      razaoSocial: "EMPRESA CRAWLER LTDA",
      nomeFantasia: "EMPRESA CRAWLER",
      situacao: "ATIVA",
      socios: [{ nome: "Sócio Teste", qualificacao: "Sócio" }],
    },
    sourcesConsulted: ["brasil_api"],
    divergences: [],
  })),
  lookupOpenCnpj: vi.fn(),
  lookupReceitaWs: vi.fn(),
  lookupCnpj: vi.fn(),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => {
      const filters: { op: string; col: string; val: unknown }[] = [];
      const builder: any = {
        update: (patch: Record<string, unknown>) => {
          hoisted.adminUpdates.push({ patch, filters });
          return builder;
        },
        eq: (col: string, val: unknown) => {
          filters.push({ op: "eq", col, val });
          return builder;
        },
        in: (col: string, val: unknown) => {
          filters.push({ op: "in", col, val });
          return builder;
        },
        lt: (col: string, val: unknown) => {
          filters.push({ op: "lt", col, val });
          return builder;
        },
        select: async () => ({ data: [{ id: "job-stale" }], error: null }),
      };
      return builder;
    },
  },
}));

import { getCompanyData, reapStaleB2BJobs, STALE_JOB_ERROR } from "../lib/b2b.server";
import {
  listScopedB2BSources,
  resetScopedB2BMemoryForTests,
  setScopedB2BSourceScope,
  setScopedB2BSourceState,
} from "../lib/b2b-sources.server";
import { listB2BSources, resetSourceTelemetryForTests } from "../lib/discovery/source-registry";

describe("B2B — CNPJ descoberto pelo crawler", () => {
  it("preenche o perfil fiscal quando o CNPJ vem do site (regressão do import quebrado)", async () => {
    const result = await getCompanyData(undefined, "empresa-crawler.com.br");
    expect(result.fiscal?.razaoSocial).toBe("EMPRESA CRAWLER LTDA");
    expect(result.fiscal?.cnpj).toBe("19131243000197");
    expect(result.qsa).toBe("Sócio Teste (Sócio)");
    expect(result.email).toBe("contato@empresa-crawler.com.br");
  });
});

describe("B2B — reconciliação de jobs órfãos", () => {
  beforeEach(() => {
    hoisted.adminUpdates.length = 0;
  });

  it("marca como failed apenas jobs do próprio tenant/usuário, sem apagar histórico", async () => {
    const context = { userId: "user-1", supabase: {} as B2BContext["supabase"] };
    const before = new Date("2026-11-30T12:00:00.000Z");
    const reaped = await reapStaleB2BJobs(context, "tenant-1", before);

    expect(reaped).toBe(1);
    expect(hoisted.adminUpdates).toHaveLength(1);
    const entry = hoisted.adminUpdates[0]!;
    const { patch, filters } = entry;
    expect(patch["status"]).toBe("failed");
    expect(patch["error"]).toBe(STALE_JOB_ERROR);
    expect(patch["finished_at"]).toBe(before.toISOString());
    expect(filters).toContainEqual({ op: "eq", col: "tenant_id", val: "tenant-1" });
    expect(filters).toContainEqual({ op: "eq", col: "user_id", val: "user-1" });
    expect(filters).toContainEqual({ op: "in", col: "status", val: ["queued", "processing"] });
    expect(filters.some((f: { op: string; col: string }) => f.op === "lt" && f.col === "created_at")).toBe(true);
  });
});

describe("B2B — fallback em memória isolado por tenant", () => {
  function missingTableContext(role: string, userId: string): B2BContext {
    const missing = () => ({ code: "42P01", message: 'relation "public.x" does not exist' });

    function brokenBuilder(): any {
      const builder: any = {
        select: () => builder,
        eq: () => builder,
        is: () => builder,
        maybeSingle: async () => ({ data: null, error: missing() }),
        upsert: async () => ({ data: null, error: missing() }),
        insert: async () => ({ data: null, error: missing() }),
        update: () => ({ eq: async () => ({ data: null, error: missing() }) }),
        then: (resolve: (value: unknown) => void) =>
          Promise.resolve({ data: null, error: missing() }).then(resolve),
      };
      return builder;
    }

    const roles: any = {
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { role }, error: null }),
          }),
        }),
      }),
    };

    return {
      userId,
      supabase: {
        from: (table: string) => (table === "user_roles" ? roles : brokenBuilder()),
      } as any,
    };
  }

  beforeEach(() => {
    resetSourceTelemetryForTests();
    resetScopedB2BMemoryForTests();
  });

  it("não compartilha enabled/authorized entre tenants quando a migration não foi aplicada", async () => {
    const adminA = missingTableContext("admin", "admin-a");
    const adminB = missingTableContext("admin", "admin-b");

    const viewA = await listScopedB2BSources(adminA, "tenant-a");
    expect(viewA.persistenceReady).toBe(false);
    expect(viewA.scope).toBe("organization");

    const saved = await setScopedB2BSourceState(adminA, "tenant-a", "osm", { enabled: false });
    expect(saved.ok).toBe(true);
    expect(saved.persistenceReady).toBe(false);

    const afterA = await listScopedB2BSources(adminA, "tenant-a");
    expect(afterA.sources.find((s) => s.id === "osm")?.enabled).toBe(false);

    // Outro tenant continua com o padrão e o registry global não foi mutado.
    const afterB = await listScopedB2BSources(adminB, "tenant-b");
    expect(afterB.sources.find((s) => s.id === "osm")?.enabled).toBe(true);
    expect(listB2BSources().find((s) => s.id === "osm")?.enabled).toBe(true);
  });

  it("mantém o escopo por tenant em memória e permite personalização individual", async () => {
    const adminA = missingTableContext("admin", "admin-a");
    const adminB = missingTableContext("admin", "admin-b");
    const sellerA = missingTableContext("vendedor", "seller-a");

    const scope = await setScopedB2BSourceScope(adminA, "tenant-a", "individual");
    expect(scope.ok).toBe(true);
    expect(scope.persistenceReady).toBe(false);

    expect((await listScopedB2BSources(adminA, "tenant-a")).scope).toBe("individual");
    expect((await listScopedB2BSources(adminB, "tenant-b")).scope).toBe("organization");

    const sellerSaved = await setScopedB2BSourceState(sellerA, "tenant-a", "open_cnpj", {
      enabled: false,
    });
    expect(sellerSaved.ok).toBe(true);
    expect(
      (await listScopedB2BSources(sellerA, "tenant-a")).sources.find((s) => s.id === "open_cnpj")
        ?.enabled
    ).toBe(false);
  });
});
