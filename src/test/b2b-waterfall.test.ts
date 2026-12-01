import { beforeEach, describe, expect, it, vi } from "vitest";
import type { B2BCompany } from "../lib/b2b";
import { encryptB2B } from "../lib/b2b-crypto.server";

const hoisted = vi.hoisted(() => ({
  calls: [] as { provider: string; domains: string[] }[],
  upserted: [] as B2BCompany[],
  insertedJobs: [] as unknown[],
}));

vi.mock("@/lib/b2b-provider.server", () => ({
  b2bProviders: {
    apollo: {
      verify: vi.fn(async () => undefined),
      enrich: vi.fn(async (_key: string, domains: string[]) => {
        hoisted.calls.push({ provider: "apollo", domains });
        throw Error("Apollo indisponível");
      }),
    },
    backup: {
      verify: vi.fn(async () => undefined),
      enrich: vi.fn(async (_key: string, domains: string[]) => {
        hoisted.calls.push({ provider: "backup", domains });
        return domains.map((domain) => ({
          name: domain,
          company: domain,
          domain,
          email: "",
          phone: "+5511999999999",
          industry: "Tecnologia",
          employees: 120,
          revenue: 1000000,
          linkedin: "",
          website: "",
          city: "São Paulo",
          state: "SP",
          country: "Brasil",
          description: "",
          technologies: ["react"],
        }));
      }),
    },
  },
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const builder: any = {
        select: () => builder,
        update: () => builder,
        insert: (payload: unknown) => {
          hoisted.insertedJobs.push(payload);
          return builder;
        },
        upsert: async (payload: unknown) => {
          if (table === "b2b_companies") {
            hoisted.upserted.push(...(Array.isArray(payload) ? (payload as B2BCompany[]) : []));
          }
          return { data: null, error: null };
        },
        eq: () => builder,
        in: () => builder,
        gt: () => builder,
        gte: () => builder,
        lt: () => builder,
        order: () => builder,
        limit: () => builder,
        single: async () => ({ data: { id: "job-1" }, error: null }),
        maybeSingle: async () => {
          if (table === "b2b_connections") {
            return { data: { key_ciphertext: encryptB2B("provider-key") }, error: null };
          }
          if (table === "b2b_org_credentials") return { data: null, error: null };
          return { data: null, error: null };
        },
        then: (resolve: (value: unknown) => void) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return builder;
    },
  },
}));

import { enrichB2B, providerChain, type B2BContext } from "../lib/b2b.server";
import { resetB2BRateLimitForTests } from "../lib/b2b-rate-limit.server";

function context(): B2BContext {
  const roles: any = {
    select: () => ({
      eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: "admin" }, error: null }) }) }),
    }),
  };
  return { userId: "user-1", supabase: { from: () => roles } as any };
}

const input = { tenantId: "11111111-1111-4111-8111-111111111111", domains: ["a.com", "b.com"], provider: "apollo" as const, force: false };

describe("B2B — waterfall de provedores", () => {
  beforeEach(() => {
    hoisted.calls = [];
    hoisted.upserted = [];
    hoisted.insertedJobs = [];
    process.env["B2B_CREDENTIAL_ENCRYPTION_SECRET"] = "test-secret";
    process.env["B2B_PROVIDER_CHAIN"] = "backup";
    process.env["B2B_ENRICH_MAX_PER_HOUR"] = "1000";
    resetB2BRateLimitForTests();
  });

  it("ignora provedores não registrados e mantém o primário primeiro", () => {
    expect(providerChain("apollo")).toEqual(["apollo", "backup"]);
    process.env["B2B_PROVIDER_CHAIN"] = "nao-existe";
    expect(providerChain("apollo")).toEqual(["apollo"]);
  });

  it("cai para o próximo provedor quando o primário falha", async () => {
    const result = await enrichB2B(context(), input);

    expect(hoisted.calls.map((call) => call.provider)).toEqual(["apollo", "backup"]);
    expect(result.status).toBe("completed");
    expect(result.rows).toHaveLength(2);
    expect(result.providers).toEqual(["backup"]);
    expect(result.icp.every((entry) => entry.score > 0)).toBe(true);
  });

  it("persiste o payload rico e a pontuação de ICP", async () => {
    await enrichB2B(context(), input);
    expect(hoisted.upserted.length).toBe(2);
    const row = hoisted.upserted[0] as any;
    expect(row.entity_key).toBe("d:a.com");
    expect(row.icp_score).toBeGreaterThan(0);
    expect(row.attributes).toBeTruthy();
    expect(row.sources).toEqual(["backup"]);
  });
});
