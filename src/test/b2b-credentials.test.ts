import { beforeEach, describe, expect, it, vi } from "vitest";
import type { B2BContext } from "../lib/b2b.server";

const hoisted = vi.hoisted(() => ({
  individual: null as { key_ciphertext: string } | null,
  organization: null as { key_ciphertext: string; created_at: string } | null,
}));

vi.mock("@/integrations/supabase/client.server", () => {
  const tableResult = (table: string) => {
    if (table === "b2b_connections") return { data: hoisted.individual, error: null };
    if (table === "b2b_org_credentials") return { data: hoisted.organization, error: null };
    return { data: null, error: null };
  };
  return {
    supabaseAdmin: {
      from: (table: string) => {
        const builder: any = {
          select: () => builder,
          eq: () => builder,
          is: () => builder,
          maybeSingle: async () => tableResult(table),
          then: (resolve: (value: unknown) => void) =>
            Promise.resolve(
              table === "b2b_connections"
                ? { data: hoisted.individual ? [{ provider: "apollo", connected_at: "2026-11-30T00:00:00.000Z" }] : [], error: null }
                : { data: null, error: null }
            ).then(resolve),
        };
        return builder;
      },
    },
  };
});

import { b2bStatus, resolveB2BKey } from "../lib/b2b.server";
import { encryptB2B } from "../lib/b2b-crypto.server";

function context(role = "admin", userId = "user-1"): B2BContext {
  const roles: any = {
    select: () => ({
      eq: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { role }, error: null }) }),
      }),
    }),
  };
  return { userId, supabase: { from: () => roles } as any };
}

describe("B2B — credencial individual vs. compartilhada", () => {
  beforeEach(() => {
    process.env["B2B_CREDENTIAL_ENCRYPTION_SECRET"] = "test-secret";
    hoisted.individual = null;
    hoisted.organization = null;
  });

  it("prioriza a conta individual do usuário", async () => {
    hoisted.individual = { key_ciphertext: encryptB2B("individual-key") };
    hoisted.organization = { key_ciphertext: encryptB2B("org-key"), created_at: "2026-11-30T00:00:00.000Z" };

    await expect(resolveB2BKey(context(), "tenant-1", "apollo")).resolves.toBe("individual-key");
  });

  it("cai para a credencial da organização quando o usuário não conectou a própria conta", async () => {
    hoisted.organization = { key_ciphertext: encryptB2B("org-key"), created_at: "2026-11-30T00:00:00.000Z" };

    await expect(resolveB2BKey(context(), "tenant-1", "apollo")).resolves.toBe("org-key");
  });

  it("mantém o erro orientativo quando não há nenhuma credencial", async () => {
    await expect(resolveB2BKey(context(), "tenant-1", "apollo")).rejects.toThrow(
      "Conecte sua própria conta"
    );
  });

  it("expõe o escopo de cada conexão para a interface", async () => {
    hoisted.individual = { key_ciphertext: encryptB2B("individual-key") };
    hoisted.organization = { key_ciphertext: encryptB2B("org-key"), created_at: "2026-11-30T00:00:00.000Z" };

    const rows = await b2bStatus(context(), "tenant-1");
    expect(rows.filter((r) => r.provider === "apollo").map((r) => r.scope).sort()).toEqual([
      "individual",
      "organization",
    ]);
  });
});
