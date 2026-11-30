/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Armazenamento server-side da Central de Integrações.
 *
 * - Segredos: AES-256-GCM com chave dedicada `INTEGRATION_ENCRYPTION_SECRET`
 *   (base64 de 32 bytes). Nunca são enviados ao cliente depois de salvos.
 * - Configurações não sensíveis ficam em `config jsonb`.
 * - Eventos de webhook são persistidos em `integration_webhook_events`.
 *
 * Este módulo é server-only: importe apenas de handlers/server functions.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type IntegrationProvider =
  "kiwify" | "hotmart" | "asaas" | "stripe" | "mercadopago" | "meta_ads" | "payments";

export interface TenantIntegration {
  provider: IntegrationProvider;
  config: Record<string, any>;
  secret: string | null;
  secretHint: string | null;
}

export interface WebhookEventInput {
  tenantId: string;
  provider: string;
  externalEventId: string;
  eventType: string;
  status: "received" | "processed" | "ignored" | "error" | "duplicate";
  httpStatus?: number;
  error?: string | null;
  payload?: Record<string, any>;
}

export interface WebhookEventRow {
  id: string;
  provider: string;
  external_event_id: string;
  event_type: string;
  status: string;
  http_status: number | null;
  attempts: number;
  error: string | null;
  payload: Record<string, any>;
  received_at: string;
  processed_at: string | null;
}

function encryptionKey(): Buffer {
  const raw = process.env["INTEGRATION_ENCRYPTION_SECRET"];
  if (!raw) {
    throw new Error(
      "INTEGRATION_ENCRYPTION_SECRET não configurado. Defina uma chave base64 de 32 bytes no backend.",
    );
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("INTEGRATION_ENCRYPTION_SECRET deve ser base64 de exatamente 32 bytes.");
  }
  return key;
}

/** Verdadeiro apenas se a chave mestra existe e tem o tamanho correto. */
export function isEncryptionReady(): boolean {
  try {
    encryptionKey();
    return true;
  } catch {
    return false;
  }
}

export function encryptIntegrationSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

export function decryptIntegrationSecret(stored: string): string {
  const buffer = Buffer.from(stored, "base64");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), buffer.subarray(0, 12));
  decipher.setAuthTag(buffer.subarray(12, 28));
  return Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()]).toString("utf8");
}

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
}

/** Lê a integração do tenant. Segredo é decifrado apenas no backend. */
export async function getTenantIntegration(
  tenantId: string,
  provider: IntegrationProvider,
): Promise<TenantIntegration | null> {
  const db = await admin();
  const { data, error } = await db
    .from("integration_settings")
    .select("config, secret_ciphertext, secret_hint")
    .eq("tenant_id", tenantId)
    .eq("provider", provider)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  let secret: string | null = null;
  if (data.secret_ciphertext) {
    try {
      secret = decryptIntegrationSecret(data.secret_ciphertext);
    } catch {
      // Chave mestra alterada/ausente: tratamos como não configurado em vez de falhar a requisição inteira.
      secret = null;
    }
  }
  return {
    provider,
    config: (data.config ?? {}) as Record<string, unknown>,
    secret,
    secretHint: data.secret_hint ?? null,
  };
}

export async function saveTenantIntegration(params: {
  tenantId: string;
  provider: IntegrationProvider;
  secret?: string | null;
  config?: Record<string, unknown>;
  updatedBy: string;
}): Promise<void> {
  const db = await admin();
  const patch: Record<string, unknown> = {
    tenant_id: params.tenantId,
    provider: params.provider,
    updated_by: params.updatedBy,
    updated_at: new Date().toISOString(),
  };
  // Só sobrescreve a configuração quando ela foi enviada — salvar um token
  // não pode apagar flags/páginas já configuradas.
  if (params.config !== undefined) patch["config"] = params.config;
  if (params.secret !== undefined) {
    if (params.secret === null || params.secret === "") {
      patch["secret_ciphertext"] = null;
      patch["secret_hint"] = null;
    } else {
      patch["secret_ciphertext"] = encryptIntegrationSecret(params.secret);
      patch["secret_hint"] = params.secret.slice(-4);
    }
  }

  const { error } = await db
    .from("integration_settings")
    .upsert(patch, { onConflict: "tenant_id,provider" });
  if (error) throw error;
}

export async function clearTenantIntegrationSecret(
  tenantId: string,
  provider: IntegrationProvider,
  updatedBy: string,
): Promise<void> {
  const db = await admin();
  const { error } = await db
    .from("integration_settings")
    .update({
      secret_ciphertext: null,
      secret_hint: null,
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    })
    .eq("tenant_id", tenantId)
    .eq("provider", provider);
  if (error) throw error;
}

/**
 * Reivindica um evento para processamento de forma idempotente.
 * Retorna `duplicate: true` quando (tenant, provider, external_event_id) já existe.
 */
export async function claimWebhookEvent(
  input: WebhookEventInput,
): Promise<{ id: string | null; duplicate: boolean }> {
  const db = await admin();
  const { data, error } = await db
    .from("integration_webhook_events")
    .insert({
      tenant_id: input.tenantId,
      provider: input.provider,
      external_event_id: input.externalEventId,
      event_type: input.eventType,
      status: input.status,
      http_status: input.httpStatus ?? null,
      error: input.error ?? null,
      payload: input.payload ?? {},
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") return { id: null, duplicate: true };
    throw error;
  }
  return { id: data.id as string, duplicate: false };
}

export async function updateWebhookEvent(
  id: string,
  patch: {
    status?: "received" | "processed" | "ignored" | "error" | "duplicate";
    httpStatus?: number;
    error?: string | null;
    attempts?: number;
    processedAt?: string | null;
    eventType?: string;
    payload?: Record<string, unknown>;
  },
): Promise<void> {
  const db = await admin();
  const row: Record<string, unknown> = {};
  if (patch.status !== undefined) row["status"] = patch.status;
  if (patch.httpStatus !== undefined) row["http_status"] = patch.httpStatus;
  if (patch.error !== undefined) row["error"] = patch.error;
  if (patch.attempts !== undefined) row["attempts"] = patch.attempts;
  if (patch.processedAt !== undefined) row["processed_at"] = patch.processedAt;
  if (patch.eventType !== undefined) row["event_type"] = patch.eventType;
  if (patch.payload !== undefined) row["payload"] = patch.payload;
  if (Object.keys(row).length === 0) return;
  const { error } = await db.from("integration_webhook_events").update(row).eq("id", id);
  if (error) throw error;
}

export async function listWebhookEvents(params: {
  tenantId: string;
  provider?: string | undefined;
  status?: string | undefined;
  search?: string | undefined;
  limit?: number | undefined;
}): Promise<Omit<WebhookEventRow, "payload">[]> {
  const db = await admin();
  let query = db
    .from("integration_webhook_events")
    .select(
      "id, provider, external_event_id, event_type, status, http_status, attempts, error, received_at, processed_at",
    )
    .eq("tenant_id", params.tenantId)
    .order("received_at", { ascending: false })
    .limit(Math.min(Math.max(params.limit ?? 50, 1), 200));

  if (params.provider) query = query.eq("provider", params.provider);
  if (params.status) query = query.eq("status", params.status);
  if (params.search?.trim()) {
    const term = params.search.trim().replace(/[%,()]/g, "");
    query = query.or(
      `external_event_id.ilike.%${term}%,event_type.ilike.%${term}%,error.ilike.%${term}%`,
    );
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Omit<WebhookEventRow, "payload">[];
}

export async function getWebhookEvent(
  tenantId: string,
  id: string,
): Promise<WebhookEventRow | null> {
  const db = await admin();
  const { data, error } = await db
    .from("integration_webhook_events")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return (data as WebhookEventRow) ?? null;
}

export async function countRecentEvents(
  tenantId: string,
  windowHours = 24,
): Promise<{ total: number; errors: number; lastAt: string | null }> {
  const db = await admin();
  const since = new Date(Date.now() - windowHours * 3_600_000).toISOString();
  const { data, error } = await db
    .from("integration_webhook_events")
    .select("status, received_at")
    .eq("tenant_id", tenantId)
    .gte("received_at", since)
    .order("received_at", { ascending: false });
  if (error) throw error;
  const rows = (data ?? []) as { status: string; received_at: string }[];
  return {
    total: rows.length,
    errors: rows.filter((r) => r.status === "error").length,
    lastAt: rows[0]?.received_at ?? null,
  };
}

export interface ProviderEventSummary {
  provider: string;
  total: number;
  processed: number;
  errors: number;
  ignored: number;
  duplicates: number;
  lastAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
}

/** Resumo por provedor para o dashboard (janela recente). */
export async function getProviderEventSummaries(
  tenantId: string,
  windowHours = 24 * 7,
): Promise<ProviderEventSummary[]> {
  const db = await admin();
  const since = new Date(Date.now() - windowHours * 3_600_000).toISOString();
  const { data, error } = await db
    .from("integration_webhook_events")
    .select("provider, status, error, received_at")
    .eq("tenant_id", tenantId)
    .gte("received_at", since)
    .order("received_at", { ascending: false })
    .limit(500);
  if (error) throw error;
  const rows = (data ?? []) as {
    provider: string;
    status: string;
    error: string | null;
    received_at: string;
  }[];
  const byProvider = new Map<string, ProviderEventSummary>();
  for (const row of rows) {
    const current = byProvider.get(row.provider) ?? {
      provider: row.provider,
      total: 0,
      processed: 0,
      errors: 0,
      ignored: 0,
      duplicates: 0,
      lastAt: null as string | null,
      lastStatus: null as string | null,
      lastError: null as string | null,
    };
    current.total += 1;
    if (row.status === "processed") current.processed += 1;
    if (row.status === "error") current.errors += 1;
    if (row.status === "ignored") current.ignored += 1;
    if (row.status === "duplicate") current.duplicates += 1;
    if (!current.lastAt) {
      current.lastAt = row.received_at;
      current.lastStatus = row.status;
      current.lastError = row.error;
    }
    byProvider.set(row.provider, current);
  }
  return Array.from(byProvider.values());
}

/** Remove credenciais de payloads antes de persistir/exibir. */
export function redactSecrets<T>(value: T, depth = 0): T {
  if (depth > 6) return "[profundidade máxima]" as unknown as T;
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item, depth + 1)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (
        /token|secret|authorization|password|passwd|card|cvv|pan|signature|api[_-]?key/i.test(key)
      ) {
        out[key] = "[redigido]";
      } else {
        out[key] = redactSecrets(item, depth + 1);
      }
    }
    return out as T;
  }
  return value;
}
