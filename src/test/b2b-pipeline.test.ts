import { beforeEach, describe, expect, it, vi } from "vitest";
import { encryptB2B } from "../lib/b2b-crypto.server";
import {
  cacheTtlDays,
  DEFAULT_CACHE_DAYS,
  mergeDomainResults,
  splitDomainsByCache,
} from "../lib/b2b-enrichment-cache.server";
import { checkB2BRateLimit, resetB2BRateLimitForTests } from "../lib/b2b-rate-limit.server";
import { b2bCompany, type B2BCompany } from "../lib/b2b";

const hoisted = vi.hoisted(() => ({
  job: null as null | {
    id: string;
    tenant_id: string;
    user_id: string;
    provider: string;
    domains: string[];
    status: string;
  },
  keyCiphertext: "",
  enrichCalls: [] as string[][],
  completedResults: [] as unknown[],
}));

vi.mock("@/lib/b2b-provider.server", () => ({
  b2bProviders: {
    apollo: {
      verify: vi.fn(async () => undefined),
      enrich: vi.fn(async (_key: string, domains: string[]) => {
        hoisted.enrichCalls.push(domains);
        return domains.map((domain) => ({
          name: domain,
          company: domain,
          domain,
          email: "",
          phone: "",
        }));
      }),
    },
  },
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const ctx: { op: string; patch: any; filters: [string, unknown][] } = {
        op: "select",
        patch: null,
        filters: [],
      };
      const builder: any = {
        select: () => builder,
        update: (patch: any) => {
          ctx.op = "update";
          ctx.patch = patch;
          return builder;
        },
        insert: () => builder,
        upsert: async () => ({ data: null, error: null }),
        eq: (col: string, value: unknown) => {
          ctx.filters.push([col, value]);
          return builder;
        },
        in: (col: string, value: unknown) => {
          ctx.filters.push([col, value]);
          return builder;
        },
        gt: (col: string, value: unknown) => {
          ctx.filters.push([col, value]);
          return builder;
        },
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => {
          if (table === "b2b_jobs") return { data: hoisted.job, error: null };
          if (table === "b2b_connections") {
            return { data: { key_ciphertext: hoisted.keyCiphertext }, error: null };
          }
          if (table === "b2b_org_credentials") return { data: null, error: null };
          return { data: null, error: null };
        },
        single: async () => ({ data: { id: "job-1" }, error: null }),
        then: (resolve: (value: unknown) => void) => {
          if (table === "b2b_enrichment_cache") {
            return Promise.resolve({ data: [], error: null }).then(resolve);
          }
          if (table === "b2b_jobs" && ctx.op === "update") {
            if (ctx.patch.status === "processing") {
              const guard = ctx.filters.some(([col, value]) => col === "status" && value === "queued");
              if (guard && hoisted.job?.status === "queued") {
                hoisted.job.status = "processing";
                return Promise.resolve({ data: [{ id: hoisted.job.id }], error: null }).then(resolve);
              }
              return Promise.resolve({ data: [], error: null }).then(resolve);
            }
            if (ctx.patch.status === "completed") {
              hoisted.completedResults = ctx.patch.results ?? [];
              if (hoisted.job) hoisted.job.status = "completed";
              return Promise.resolve({ data: [{ id: "job-1" }], error: null }).then(resolve);
            }
            return Promise.resolve({ data: [], error: null }).then(resolve);
          }
          if (table === "b2b_jobs" && ctx.op === "select") {
            return Promise.resolve({
              data: hoisted.job?.status === "queued" ? [{ id: hoisted.job.id }] : [],
              error: null,
            }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return builder;
    },
  },
}));

import { processB2BJob, runB2BWorker, sameDomainSet } from "../lib/b2b.server";

function row(domain: string, name = domain): B2BCompany {
  return b2bCompany.parse({ name, company: name, domain, email: "", phone: "" });
}

describe("B2B — merge de cache por domínio", () => {
  it("preserva a ordem pedida, prioriza o cache e mantém sobras no fim", () => {
    const cached = new Map<string, B2BCompany>([["b.com", row("b.com", "Cache B")]]);
    const fresh = [row("a.com", "Fresh A"), row("b.com", "Fresh B")];

    const merged = mergeDomainResults(["a.com", "b.com", "c.com"], cached, fresh);
    expect(merged.map((r) => r.name)).toEqual(["Fresh A", "Cache B"]);
  });

  it("separa domínios com e sem cache", () => {
    const cached = new Map<string, B2BCompany>([["a.com", row("a.com")]]);
    expect(splitDomainsByCache(["a.com", "b.com"], cached)).toEqual({
      cachedDomains: ["a.com"],
      missingDomains: ["b.com"],
    });
  });

  it("respeita TTL configurável e desativa o cache com 0", () => {
    delete process.env["B2B_ENRICHMENT_CACHE_DAYS"];
    expect(cacheTtlDays()).toBe(DEFAULT_CACHE_DAYS);
    process.env["B2B_ENRICHMENT_CACHE_DAYS"] = "0";
    expect(cacheTtlDays()).toBe(0);
    process.env["B2B_ENRICHMENT_CACHE_DAYS"] = "9999";
    expect(cacheTtlDays()).toBe(365);
    process.env["B2B_ENRICHMENT_CACHE_DAYS"] = "abc";
    expect(cacheTtlDays()).toBe(DEFAULT_CACHE_DAYS);
    delete process.env["B2B_ENRICHMENT_CACHE_DAYS"];
  });
});

describe("B2B — detecção de consulta repetida", () => {
  it("compara conjuntos de domínios ignorando ordem e duplicatas", () => {
    expect(sameDomainSet(["a.com", "b.com"], ["b.com", "a.com", "a.com"])).toBe(true);
    expect(sameDomainSet(["a.com"], ["a.com", "b.com"])).toBe(false);
    expect(sameDomainSet([], [])).toBe(true);
  });
});

describe("B2B — rate limit por instância", () => {
  beforeEach(() => resetB2BRateLimitForTests());

  it("permite até o limite e informa quando tentar de novo", () => {
    const now = 1_000_000;
    const opts = { limit: 2, windowMs: 60_000, now };

    expect(checkB2BRateLimit("u1", opts).allowed).toBe(true);
    expect(checkB2BRateLimit("u1", opts).allowed).toBe(true);
    const blocked = checkB2BRateLimit("u1", opts);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(60_000);

    // Depois da janela volta a permitir.
    expect(checkB2BRateLimit("u1", { ...opts, now: now + 60_001 }).allowed).toBe(true);
    // Chaves diferentes não se afetam.
    expect(checkB2BRateLimit("u2", opts).allowed).toBe(true);
  });
});

describe("B2B — worker de fila", () => {
  beforeEach(() => {
    process.env["B2B_CREDENTIAL_ENCRYPTION_SECRET"] = "test-secret";
    hoisted.keyCiphertext = encryptB2B("apollo-key");
    hoisted.enrichCalls = [];
    hoisted.completedResults = [];
    hoisted.job = {
      id: "job-1",
      tenant_id: "tenant-1",
      user_id: "user-1",
      provider: "apollo",
      domains: ["a.com", "b.com"],
      status: "queued",
    };
  });

  it("faz claim atômico e persiste o resultado com enriquecimento", async () => {
    const result = await processB2BJob("job-1");
    expect(result.claimed).toBe(true);
    expect(result.rows).toBe(2);
    expect(hoisted.enrichCalls).toEqual([["a.com", "b.com"]]);
    expect(hoisted.job?.status).toBe("completed");
    expect(hoisted.completedResults).toHaveLength(2);
  });

  it("não processa o mesmo job duas vezes", async () => {
    const first = await processB2BJob("job-1");
    const second = await processB2BJob("job-1");
    expect(first.claimed).toBe(true);
    expect(second.claimed).toBe(false);
    expect(second.reason).toBe("not_queued");
  });

  it("worker processa a fila e ignora quando não há jobs", async () => {
    const first = await runB2BWorker(5);
    expect(first.processed).toBe(1);
    const second = await runB2BWorker(5);
    expect(second.processed).toBe(0);
    expect(second.results).toEqual([]);
  });
});
