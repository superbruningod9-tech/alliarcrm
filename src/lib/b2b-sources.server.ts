import type { B2BContext } from "./b2b.server";
import { canManageB2B } from "./b2b";
import type { B2BSourceInfo, SourceName } from "./discovery/types";
import {
  getSourceDefaultState,
  getSourceIntelligenceSummary,
  listB2BSources,
  validateB2BSourceState,
  type SourceIntelligenceSummary,
} from "./discovery/source-registry";

export type B2BSourceScope = "organization" | "individual";

/**
 * Fallback em memória quando a migration de persistência ainda não foi aplicada.
 * Chaveado por tenant + escopo + usuário: o estado NUNCA é compartilhado entre
 * tenants (o registry global só é usado como padrão/telemetria de leitura).
 */
type ScopedStateOverride = { enabled: boolean; authorized: boolean };
const memoryScopes = new Map<string, B2BSourceScope>();
const memoryStates = new Map<string, Map<SourceName, ScopedStateOverride>>();

function stateKey(tenantId: string, scope: B2BSourceScope, userId: string | null): string {
  return `${tenantId}:${scope}:${userId ?? "org"}`;
}

function readMemoryStates(
  tenantId: string,
  scope: B2BSourceScope,
  userId: string | null
): Map<SourceName, ScopedStateOverride> {
  return memoryStates.get(stateKey(tenantId, scope, scope === "individual" ? userId : null)) ?? new Map();
}

function writeMemoryState(
  tenantId: string,
  scope: B2BSourceScope,
  userId: string | null,
  sourceId: SourceName,
  state: ScopedStateOverride
): void {
  const key = stateKey(tenantId, scope, scope === "individual" ? userId : null);
  const map = memoryStates.get(key) ?? new Map<SourceName, ScopedStateOverride>();
  map.set(sourceId, state);
  memoryStates.set(key, map);
}

/** Apenas para testes: limpa o fallback em memória. */
export function resetScopedB2BMemoryForTests(): void {
  memoryScopes.clear();
  memoryStates.clear();
}

export interface ScopedB2BSourcesResponse {
  scope: B2BSourceScope;
  scopeUpdatedAt: string | null;
  scopeUpdatedBy: string | null;
  isAdmin: boolean;
  persistenceReady: boolean;
  persistenceWarning?: string;
  sources: B2BSourceInfo[];
  intelligence: SourceIntelligenceSummary;
}

interface ScopeRow {
  tenant_id: string;
  scope: string;
  updated_by: string | null;
  updated_at: string;
}

interface StateRow {
  id: string;
  source_id: string;
  enabled: boolean;
  authorized: boolean;
  updated_by: string | null;
  updated_at: string;
}

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message || "").toLowerCase();
  return (
    e.code === "42P01" ||
    e.code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

async function getMemberRole(context: B2BContext, tenantId: string): Promise<string> {
  const { data, error } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (error) throw error;
  if (!data?.role) {
    throw new Error("Acesso negado: você não pertence a esta organização.");
  }
  return data.role;
}

async function readTenantScope(
  context: B2BContext,
  tenantId: string
): Promise<{
  scope: B2BSourceScope;
  updatedAt: string | null;
  updatedBy: string | null;
  persistenceReady: boolean;
  persistenceWarning?: string;
}> {
  // Usa o cliente autenticado do usuário (com RLS) para garantir isolamento
  const sb = context.supabase as any;
  const { data, error } = await sb
    .from("b2b_source_scope_settings")
    .select("tenant_id, scope, updated_by, updated_at")
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return {
        scope: memoryScopes.get(tenantId) ?? "organization",
        updatedAt: null,
        updatedBy: null,
        persistenceReady: false,
        persistenceWarning:
          "Tabela de persistência no Supabase ainda não foi aplicada (migration pendente). Alterações ficam apenas em memória, isoladas por empresa, até aplicar a migration.",
      };
    }
    throw error;
  }

  const row = data as ScopeRow | null;
  const scope: B2BSourceScope = row?.scope === "individual" ? "individual" : "organization";
  return {
    scope,
    updatedAt: row?.updated_at ?? null,
    updatedBy: row?.updated_by ?? null,
    persistenceReady: true,
  };
}

export async function listScopedB2BSources(
  context: B2BContext,
  tenantId: string
): Promise<ScopedB2BSourcesResponse> {
  const role = await getMemberRole(context, tenantId);
  const isAdmin = canManageB2B(role);
  const scopeInfo = await readTenantScope(context, tenantId);

  const baseSources = listB2BSources();
  const persistedMap = new Map<string, StateRow>();
  let persistenceReady = scopeInfo.persistenceReady;
  let persistenceWarning = scopeInfo.persistenceWarning;

  if (persistenceReady) {
    const sb = context.supabase as any;
    let query = sb
      .from("b2b_source_states")
      .select("id, source_id, enabled, authorized, updated_by, updated_at")
      .eq("tenant_id", tenantId)
      .eq("scope_type", scopeInfo.scope);

    if (scopeInfo.scope === "individual") {
      query = query.eq("user_id", context.userId);
    } else {
      query = query.is("user_id", null);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        persistenceReady = false;
        persistenceWarning =
          "Tabela b2b_source_states ainda não foi aplicada (migration pendente).";
      } else {
        throw error;
      }
    } else if (Array.isArray(data)) {
      for (const row of data as StateRow[]) {
        persistedMap.set(row.source_id, row);
      }
    }
  }

  const overrides = readMemoryStates(
    tenantId,
    scopeInfo.scope,
    context.userId
  );

  const mergedSources: B2BSourceInfo[] = baseSources.map((src) => {
    const saved = persistedMap.get(src.id);
    const memory = saved ? null : overrides.get(src.id);
    if (!saved && !memory && !persistenceReady) return src;

    const defaults = getSourceDefaultState(src.id);
    const rawEnabled = saved ? saved.enabled : memory ? memory.enabled : defaults.enabled;
    const authorized = saved ? saved.authorized : memory ? memory.authorized : defaults.authorized;
    const enabled = src.requiresKey && src.id !== "apollo" && !src.hasKeyConfigured ? false : rawEnabled;

    let status = src.status;
    if (src.requiresKey && src.id !== "apollo" && !src.hasKeyConfigured) {
      status = "desativada_sem_chave";
    } else if (!enabled || (src.requiresAuthorization && !authorized)) {
      status = "desativada";
    } else if (status === "desativada") {
      status = src.requestsCount > 0 ? "ativa" : "disponivel";
    }

    return {
      ...src,
      enabled,
      authorized,
      status,
    };
  });

  return {
    scope: scopeInfo.scope,
    scopeUpdatedAt: scopeInfo.updatedAt,
    scopeUpdatedBy: scopeInfo.updatedBy,
    isAdmin,
    persistenceReady,
    ...(persistenceWarning ? { persistenceWarning } : {}),
    sources: mergedSources,
    intelligence: getSourceIntelligenceSummary(),
  };
}

export async function setScopedB2BSourceScope(
  context: B2BContext,
  tenantId: string,
  newScope: B2BSourceScope
): Promise<{
  ok: boolean;
  scope: B2BSourceScope;
  persistenceReady: boolean;
  persistenceWarning?: string;
  updatedAt: string;
  updatedBy: string;
}> {
  const role = await getMemberRole(context, tenantId);
  if (!canManageB2B(role)) {
    throw new Error("Somente administradores desta empresa podem alterar o escopo das fontes B2B.");
  }

  const now = new Date().toISOString();
  const sb = context.supabase as any;

  const { error } = await sb.from("b2b_source_scope_settings").upsert(
    {
      tenant_id: tenantId,
      scope: newScope,
      updated_by: context.userId,
      updated_at: now,
    },
    { onConflict: "tenant_id" }
  );

  if (error) {
    if (isMissingTableError(error)) {
      memoryScopes.set(tenantId, newScope);
      return {
        ok: true,
        scope: newScope,
        persistenceReady: false,
        persistenceWarning:
          "Migration pendente no Supabase: aplique supabase/migrations/20261127_b2b_sources_persistence.sql para persistir o escopo. A alteração vale apenas para esta instância até lá.",
        updatedAt: now,
        updatedBy: context.userId,
      };
    }
    throw error;
  }

  memoryScopes.set(tenantId, newScope);

  return {
    ok: true,
    scope: newScope,
    persistenceReady: true,
    updatedAt: now,
    updatedBy: context.userId,
  };
}

export async function setScopedB2BSourceState(
  context: B2BContext,
  tenantId: string,
  sourceId: SourceName,
  options: { enabled: boolean; authorized?: boolean }
): Promise<{
  ok: boolean;
  error?: string;
  scope: B2BSourceScope;
  persistenceReady: boolean;
  persistenceWarning?: string;
  source?: B2BSourceInfo;
}> {
  const role = await getMemberRole(context, tenantId);
  const scopeInfo = await readTenantScope(context, tenantId);

  if (scopeInfo.scope === "organization" && !canManageB2B(role)) {
    throw new Error(
      "Somente administradores desta empresa podem alterar fontes B2B no modo compartilhado."
    );
  }

  // Valida regras da fonte (chave obrigatória, autorização, etc.) sem vazar
  // estado global entre tenants: o fallback em memória é sempre por tenant.
  if (!scopeInfo.persistenceReady) {
    const validation = validateB2BSourceState(sourceId, options);
    if (!validation.ok) {
      return {
        ok: false,
        ...(validation.error ? { error: validation.error } : {}),
        scope: scopeInfo.scope,
        persistenceReady: false,
        ...(scopeInfo.persistenceWarning ? { persistenceWarning: scopeInfo.persistenceWarning } : {}),
      };
    }
    writeMemoryState(tenantId, scopeInfo.scope, context.userId, sourceId, {
      enabled: validation.enabled,
      authorized: validation.authorized,
    });
    return {
      ok: true,
      scope: scopeInfo.scope,
      persistenceReady: false,
      persistenceWarning:
        scopeInfo.persistenceWarning ??
        "Estado mantido apenas em memória nesta instância (migration pendente).",
    };
  }

  const validation = validateB2BSourceState(sourceId, options);
  if (!validation.ok) {
    return {
      ok: false,
      ...(validation.error ? { error: validation.error } : {}),
      scope: scopeInfo.scope,
      persistenceReady: true,
    };
  }

  const sb = context.supabase as any;
  const now = new Date().toISOString();
  const targetUserId = scopeInfo.scope === "individual" ? context.userId : null;

  let existingQuery = sb
    .from("b2b_source_states")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("scope_type", scopeInfo.scope)
    .eq("source_id", sourceId);

  if (targetUserId) {
    existingQuery = existingQuery.eq("user_id", targetUserId);
  } else {
    existingQuery = existingQuery.is("user_id", null);
  }

  const { data: existing, error: selErr } = await existingQuery.maybeSingle();
  if (selErr) {
    if (isMissingTableError(selErr)) {
      writeMemoryState(tenantId, scopeInfo.scope, context.userId, sourceId, {
        enabled: validation.enabled,
        authorized: validation.authorized,
      });
      return {
        ok: true,
        scope: scopeInfo.scope,
        persistenceReady: false,
        persistenceWarning:
          "Tabela b2b_source_states ainda não foi aplicada (migration pendente). Estado mantido em memória, isolado por empresa.",
      };
    }
    throw selErr;
  }

  const payload = {
    tenant_id: tenantId,
    scope_type: scopeInfo.scope,
    user_id: targetUserId,
    source_id: sourceId,
    enabled: validation.enabled,
    authorized: validation.authorized,
    updated_by: context.userId,
    updated_at: now,
  };

  if (existing?.id) {
    const { error: updErr } = await sb
      .from("b2b_source_states")
      .update({
        enabled: payload.enabled,
        authorized: payload.authorized,
        updated_by: payload.updated_by,
        updated_at: payload.updated_at,
      })
      .eq("id", existing.id);
    if (updErr) throw updErr;
  } else {
    const { error: insErr } = await sb.from("b2b_source_states").insert(payload);
    if (insErr) throw insErr;
  }

  return {
    ok: true,
    scope: scopeInfo.scope,
    persistenceReady: true,
  };
}

export async function getScopedSourceIntelligence(context: B2BContext, tenantId: string) {
  await getMemberRole(context, tenantId);
  return getSourceIntelligenceSummary();
}
