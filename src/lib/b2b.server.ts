import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { z } from 'zod';
import { b2bCompany, canManageB2B, normalizeDomain, requireIndividualKey, type B2BCompany } from './b2b';
import { decryptB2B, encryptB2B } from './b2b-crypto.server';
import { b2bProviders } from './b2b-provider.server';
import {
  mergeDomainResults,
  readCachedDomains,
  splitDomainsByCache,
  writeCachedDomains,
} from './b2b-enrichment-cache.server';
import { checkB2BRateLimit } from './b2b-rate-limit.server';
import { markCompaniesImported, readKnownCompanies, upsertB2BCompanies } from './b2b-companies.server';
import { loadB2BIcp, rankByIcp, resolveEntities } from './b2b-quality';

/**
 * Jobs criados por esta API são síncronos: se a requisição morrer entre o
 * INSERT e o UPDATE final, a linha fica presa em "queued"/"processing".
 * Depois deste intervalo ela é reconciliada como falha (sem apagar o job).
 */
export const STALE_JOB_TIMEOUT_MS = 15 * 60 * 1000;
export const STALE_JOB_ERROR =
  'Processamento interrompido antes da conclusão (timeout ou reinício do servidor). Reexecute a consulta.';

export type B2BContext = { supabase: SupabaseClient<Database>; userId: string; tenantId?: string; viaApiKey?: boolean };
export const tenantInput = z.object({ tenantId: z.string().uuid() });
export const enrichInput = tenantInput.extend({ domains: z.array(z.string().max(300).transform(normalizeDomain)).min(1).max(10), provider: z.literal('apollo').default('apollo'), force: z.boolean().default(false) });
export const jobsInput = tenantInput.extend({ page: z.number().int().min(1).max(10000).default(1), size: z.number().int().min(1).max(100).default(10) });
export const jobActionInput = tenantInput.extend({ jobId: z.string().uuid() });
export async function authorizeB2B(context: B2BContext, tenantId: string) {
  if (context.viaApiKey) {
    if (context.tenantId && context.tenantId !== tenantId) throw Error('Unauthorized');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const sb = supabaseAdmin as any;
    const { data, error } = await sb.from('user_roles').select('role').eq('user_id', context.userId).eq('tenant_id', tenantId).maybeSingle();
    if (error) throw error;
    if (!canManageB2B(data?.role)) throw Error('Somente administradores desta empresa podem gerenciar B2B.');
    return;
  }
  const { data, error } = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId).eq('tenant_id', tenantId).maybeSingle();
  if (error) throw error;
  if (!canManageB2B(data?.role)) throw Error('Somente administradores desta empresa podem gerenciar B2B.');
}

/**
 * Reconcilia jobs órfãos (processo morreu no meio) sem depender de colunas novas.
 * Escopo: mesmo tenant + mesmo usuário, nunca jobs de terceiros.
 */
export async function reapStaleB2BJobs(
  context: B2BContext,
  tenantId: string,
  now: Date = new Date()
): Promise<number> {
  try {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const cutoff = new Date(now.getTime() - STALE_JOB_TIMEOUT_MS).toISOString();
    const { data, error } = await supabaseAdmin
      .from('b2b_jobs')
      .update({ status: 'failed', error: STALE_JOB_ERROR, finished_at: now.toISOString() })
      .eq('tenant_id', tenantId)
      .eq('user_id', context.userId)
      .in('status', ['queued', 'processing'])
      .lt('created_at', cutoff)
      .select('id');
    if (error) throw error;
    return data?.length ?? 0;
  } catch (e) {
    // Nunca bloqueia a operação principal por causa da reconciliação.
    console.error('B2B stale job reconciliation failed', e instanceof Error ? e.message : e);
    return 0;
  }
}
export type B2BCredentialScope = 'individual' | 'organization';

function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const msg = (e.message || '').toLowerCase();
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

/** Credencial compartilhada da organização (tabela opcional, tolerante a migration pendente). */
async function readOrgCredential(tenantId: string, provider: string) {
  try {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const sb = supabaseAdmin as any;
    const { data, error } = await sb
      .from('b2b_org_credentials')
      .select('key_ciphertext, created_at')
      .eq('tenant_id', tenantId)
      .eq('provider', provider)
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error)) return null;
      throw error;
    }
    return data as { key_ciphertext: string; created_at: string } | null;
  } catch (e) {
    if (isMissingTableError(e)) return null;
    throw e;
  }
}

/**
 * Resolve a chave do provedor: a conta individual do usuário tem prioridade
 * (custo/atribuição claros) e a credencial da organização é o fallback.
 */
export async function resolveB2BKey(context: B2BContext, tenantId: string, provider: string): Promise<string> {
  return resolveB2BKeyForUser(context.userId, tenantId, provider);
}

export async function resolveB2BKeyForUser(userId: string, tenantId: string, provider: string): Promise<string> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const connection = await supabaseAdmin.from('b2b_connections').select('key_ciphertext').eq('user_id', userId).eq('tenant_id', tenantId).eq('provider', provider).maybeSingle();
  if (connection.error) throw connection.error;
  if (connection.data?.key_ciphertext) return requireIndividualKey(decryptB2B(connection.data.key_ciphertext));
  const org = await readOrgCredential(tenantId, provider);
  if (org?.key_ciphertext) return requireIndividualKey(decryptB2B(org.key_ciphertext));
  return requireIndividualKey(null);
}

export async function b2bStatus(context: B2BContext, tenantId: string) {
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data, error } = await supabaseAdmin.from('b2b_connections').select('provider,connected_at').eq('user_id', context.userId).eq('tenant_id', tenantId);
  if (error) throw error;
  const rows: { provider: string; connected_at: string; scope: B2BCredentialScope }[] =
    (data ?? []).map((row) => ({ ...row, scope: 'individual' as const }));
  const org = await readOrgCredential(tenantId, 'apollo');
  if (org) rows.push({ provider: 'apollo', connected_at: org.created_at, scope: 'organization' });
  return rows;
}
export async function connectB2B(
  context: B2BContext,
  tenantId: string,
  apiKey: string,
  scope: B2BCredentialScope = 'individual',
) {
  await authorizeB2B(context, tenantId);
  await b2bProviders['apollo']?.verify(apiKey);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  if (scope === 'organization') {
    const sb = supabaseAdmin as any;
    const { error } = await sb.from('b2b_org_credentials').upsert(
      {
        tenant_id: tenantId,
        provider: 'apollo',
        key_ciphertext: encryptB2B(apiKey),
        created_by: context.userId,
        updated_by: context.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'tenant_id,provider' }
    );
    if (error) {
      if (isMissingTableError(error)) {
        throw Error('Credencial compartilhada indisponível: aplique a migration 20261130_b2b_org_credentials.sql no Supabase.');
      }
      throw error;
    }
    void (await import('@/lib/security/audit.server')).logSecurityAudit({ tenantId, actorUserId: context.userId, route: '/b2b/credentials', action: 'b2b_connect', outcome: 'ok', meta: { provider: 'apollo', scope } });
    return { connected: true, scope };
  }
  const { error } = await supabaseAdmin.from('b2b_connections').upsert({ user_id: context.userId, tenant_id: tenantId, provider: 'apollo', key_ciphertext: encryptB2B(apiKey), connected_at: new Date().toISOString() });
  if (error) throw error;
  void (await import('@/lib/security/audit.server')).logSecurityAudit({ tenantId, actorUserId: context.userId, route: '/b2b/credentials', action: 'b2b_connect', outcome: 'ok', meta: { provider: 'apollo', scope } });
  return { connected: true, scope };
}
export async function disconnectB2B(context: B2BContext, tenantId: string, scope: B2BCredentialScope = 'individual') {
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  if (scope === 'organization') {
    const sb = supabaseAdmin as any;
    const { error } = await sb.from('b2b_org_credentials').delete().eq('tenant_id', tenantId).eq('provider', 'apollo');
    if (error) {
      if (isMissingTableError(error)) return { connected: false, scope };
      throw error;
    }
    void (await import('@/lib/security/audit.server')).logSecurityAudit({ tenantId, actorUserId: context.userId, route: '/b2b/credentials', action: 'b2b_disconnect', outcome: 'ok', meta: { provider: 'apollo', scope } });
    return { connected: false, scope };
  }
  const { error } = await supabaseAdmin.from('b2b_connections').delete().eq('user_id', context.userId).eq('tenant_id', tenantId).eq('provider', 'apollo');
  if (error) throw error;
  void (await import('@/lib/security/audit.server')).logSecurityAudit({ tenantId, actorUserId: context.userId, route: '/b2b/credentials', action: 'b2b_disconnect', outcome: 'ok', meta: { provider: 'apollo', scope } });
  return { connected: false, scope };
}
export const REUSE_WINDOW_MS = 5 * 60 * 1000;

export interface EnrichResult {
  jobId: string;
  rows: B2BCompany[];
  status: 'queued' | 'completed';
  cacheHits: number;
  reused: boolean;
  /** Domínios que já existiam de consultas anteriores (economia de créditos). */
  existing: string[];
  /** Provedores efetivamente consultados, na ordem do waterfall. */
  providers: string[];
  /** Qualificação ICP (0–100) por domínio, respeitando `B2B_ICP_JSON`. */
  icp: { domain: string; score: number; band: 'hot' | 'warm' | 'cold' }[];
}

function icpSummary(rows: B2BCompany[]): EnrichResult['icp'] {
  const icp = loadB2BIcp();
  return rankByIcp(rows, icp).map(({ company, icp: result }) => ({
    domain: company.domain,
    score: result.score,
    band: result.band,
  }));
}

function uniqueDomains(domains: string[]): string[] {
  return [...new Set(domains)];
}

export function sameDomainSet(a: string[], b: string[]): boolean {
  const left = [...new Set(a)].sort();
  const right = [...new Set(b)].sort();
  return left.length === right.length && left.every((domain, i) => domain === right[i]);
}

function parseDomains(value: Json | null): string[] {
  return Array.isArray(value) ? value.filter((d): d is string => typeof d === 'string') : [];
}

function asyncJobsEnabled(): boolean {
  return process.env['B2B_ASYNC_JOBS'] === '1';
}

/** Evita cobrança dupla em cliques repetidos: reaproveita job idêntico recente. */
async function findReusableJob(
  context: B2BContext,
  tenantId: string,
  provider: string,
  domains: string[]
): Promise<{ id: string; status: string; results: unknown } | null> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const cutoff = new Date(Date.now() - REUSE_WINDOW_MS).toISOString();
  const { data, error } = await supabaseAdmin
    .from('b2b_jobs')
    .select('id, status, results, domains')
    .eq('tenant_id', tenantId)
    .eq('user_id', context.userId)
    .eq('provider', provider)
    .in('status', ['processing', 'completed'])
    .gte('created_at', cutoff)
    .order('created_at', { ascending: false })
    .limit(10);
  if (error) throw error;

  for (const job of data ?? []) {
    if (sameDomainSet(parseDomains(job.domains), domains)) {
      return { id: job.id, status: job.status, results: job.results };
    }
  }
  return null;
}

function assertB2BRateLimit(context: B2BContext, tenantId: string): void {
  const limit = Number(process.env['B2B_ENRICH_MAX_PER_HOUR'] ?? 30);
  const result = checkB2BRateLimit(`${tenantId}:${context.userId}:enrich`, {
    limit,
    windowMs: 60 * 60 * 1000,
  });
  if (!result.allowed) {
    const minutes = Math.max(Math.ceil(result.retryAfterMs / 60000), 1);
    throw Error(`Limite de consultas B2B atingido. Tente novamente em ${minutes} min.`);
  }
}

/**
 * Waterfall de provedores: o primário primeiro e, se falhar ou não cobrir todos
 * os domínios, os demais da env `B2B_PROVIDER_CHAIN` (ex.: "apollo,other").
 * Só entram provedores realmente registrados no servidor.
 */
export function providerChain(primary: string): string[] {
  const configured = (process.env['B2B_PROVIDER_CHAIN'] ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set([primary, ...configured])].filter((id) => !!b2bProviders[id]);
}

/** Cache-first + waterfall: só chama provedor para domínios ainda desconhecidos. */
async function executeEnrichment(
  userId: string,
  tenantId: string,
  providerId: string,
  domains: string[]
): Promise<{ rows: B2BCompany[]; cacheHits: number; providers: string[]; existing: string[] }> {
  const known = await readKnownCompanies(tenantId, domains);
  const cached = await readCachedDomains(tenantId, providerId, domains);
  for (const [domain, company] of known) if (!cached.has(domain)) cached.set(domain, company);

  const { missingDomains } = splitDomainsByCache(domains, cached);
  const fresh: B2BCompany[] = [];
  const usedProviders: string[] = [];
  let pending = missingDomains;
  let lastError: unknown = null;

  for (const candidate of providerChain(providerId)) {
    if (!pending.length) break;
    try {
      const key = await resolveB2BKeyForUser(userId, tenantId, candidate);
      const provider = b2bProviders[candidate];
      if (!provider) continue;
      const found = resolveEntities(await provider.enrich(key, pending));
      usedProviders.push(candidate);
      fresh.push(...found);
      await writeCachedDomains(tenantId, candidate, found);
      const foundDomains = new Set(found.map((row) => row.domain));
      pending = pending.filter((domain) => !foundDomains.has(domain));
    } catch (e) {
      // Um provedor indisponível não pode derrubar o waterfall inteiro.
      lastError = e;
      console.warn(`B2B provider "${candidate}" failed`, e instanceof Error ? e.message : e);
    }
  }

  if (pending.length === missingDomains.length && !fresh.length && lastError) {
    throw lastError instanceof Error ? lastError : Error('Enriquecimento falhou');
  }

  const rows = resolveEntities(mergeDomainResults(domains, cached, fresh));
  await upsertB2BCompanies(tenantId, providerId, rows, usedProviders.length ? usedProviders : [providerId]);

  return {
    rows,
    cacheHits: domains.length - missingDomains.length,
    providers: usedProviders,
    existing: domains.filter((domain) => known.has(domain)),
  };
}

/** Salva chave de provedor opcional (Serper/Firecrawl) criptografada, sem chamada paga de verificação. */
export const optionalProviderInput = tenantInput.extend({
  provider: z.enum(['serper', 'firecrawl']),
  apiKey: z.string().trim().min(8).max(512),
});

export async function connectOptionalB2BProvider(
  context: B2BContext,
  input: z.infer<typeof optionalProviderInput>,
) {
  await authorizeB2B(context, input.tenantId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { error } = await supabaseAdmin.from('b2b_connections').upsert({
    user_id: context.userId,
    tenant_id: input.tenantId,
    provider: input.provider,
    key_ciphertext: encryptB2B(input.apiKey),
    connected_at: new Date().toISOString(),
  });
  if (error) throw error;
  return { connected: true, verified: false };
}

export async function disconnectOptionalB2BProvider(
  context: B2BContext,
  tenantId: string,
  provider: 'serper' | 'firecrawl',
) {
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { error } = await supabaseAdmin
    .from('b2b_connections')
    .delete()
    .eq('user_id', context.userId)
    .eq('tenant_id', tenantId)
    .eq('provider', provider);
  if (error) throw error;
  return { connected: false };
}

export async function enrichB2B(
  context: B2BContext,
  input: z.infer<typeof enrichInput>,
): Promise<EnrichResult> {
  await authorizeB2B(context, input.tenantId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const domains = uniqueDomains(input.domains);
  await reapStaleB2BJobs(context, input.tenantId);

  if (!input.force) {
    const reusable = await findReusableJob(context, input.tenantId, input.provider, domains);
    if (reusable) {
      if (reusable.status === 'processing') {
        throw Error('Já existe uma consulta em andamento para estes domínios. Aguarde a conclusão.');
      }
      const rows = Array.isArray(reusable.results)
        ? reusable.results.flatMap((row) => {
            const parsed = b2bCompany.safeParse(row);
            return parsed.success ? [parsed.data] : [];
          })
        : [];
      return {
        jobId: reusable.id,
        rows,
        status: 'completed',
        cacheHits: 0,
        reused: true,
        existing: domains,
        providers: [],
        icp: icpSummary(rows),
      };
    }
  }

  assertB2BRateLimit(context, input.tenantId);

  if (asyncJobsEnabled()) {
    const job = await supabaseAdmin
      .from('b2b_jobs')
      .insert({ tenant_id: input.tenantId, user_id: context.userId, provider: input.provider, domains, status: 'queued' })
      .select('id')
      .single();
    if (job.error) throw job.error;
    return { jobId: job.data.id, rows: [], status: 'queued', cacheHits: 0, reused: false, existing: [], providers: [], icp: [] };
  }

  // Insere já como "processing": evita o estado intermediário "queued" que
  // ficaria órfão se a requisição morresse entre INSERT e UPDATE.
  const job = await supabaseAdmin.from('b2b_jobs').insert({ tenant_id: input.tenantId, user_id: context.userId, provider: input.provider, domains, status: 'processing' }).select('id').single();
  if (job.error) throw job.error;
  const id = job.data.id;
  try {
    const { rows, cacheHits, existing, providers } = await executeEnrichment(
      context.userId,
      input.tenantId,
      input.provider,
      domains
    );
    const saved = await supabaseAdmin.from('b2b_jobs').update({ status: 'completed', results: rows as Json, finished_at: new Date().toISOString() }).eq('id', id);
    if (saved.error) throw saved.error;
    void (await import('./b2b-webhooks.server')).dispatchB2BWebhook(input.tenantId, 'b2b.enrichment.completed', { jobId: id, domains, rows: rows.length });
    return { jobId: id, rows, status: 'completed', cacheHits, reused: false, existing, providers, icp: icpSummary(rows) };
  } catch (e) {
    const error = e instanceof Error ? e.message : 'Enriquecimento falhou';
    const saved = await supabaseAdmin.from('b2b_jobs').update({ status: 'failed', error, finished_at: new Date().toISOString() }).eq('id', id);
    if (saved.error) console.error('B2B job status could not be saved', saved.error.message);
    throw Error(error);
  }
}

export interface WorkerJobResult {
  jobId: string;
  claimed: boolean;
  rows?: number;
  cacheHits?: number;
  failed?: string;
  reason?: string;
}

/** Processa um job enfileirado com claim atômico (status queued -> processing). */
export async function processB2BJob(jobId: string): Promise<WorkerJobResult> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data: job, error } = await supabaseAdmin
    .from('b2b_jobs')
    .select('id, tenant_id, user_id, provider, domains, status')
    .eq('id', jobId)
    .maybeSingle();
  if (error) throw error;
  if (!job) return { claimed: false, jobId, reason: 'not_found' };

  const claim = await supabaseAdmin
    .from('b2b_jobs')
    .update({ status: 'processing' })
    .eq('id', jobId)
    .eq('status', 'queued')
    .select('id');
  if (claim.error) throw claim.error;
  if (!claim.data?.length) return { claimed: false, jobId, reason: 'not_queued' };

  const domains = parseDomains(job.domains);
  try {
    const { rows, cacheHits } = await executeEnrichment(job.user_id, job.tenant_id, job.provider, domains);
    const saved = await supabaseAdmin
      .from('b2b_jobs')
      .update({ status: 'completed', results: rows as Json, error: null, finished_at: new Date().toISOString() })
      .eq('id', jobId);
    if (saved.error) throw saved.error;
    void (await import('./b2b-webhooks.server')).dispatchB2BWebhook(job.tenant_id, 'b2b.enrichment.completed', { jobId, rows: rows.length });
    return { claimed: true, jobId, rows: rows.length, cacheHits };
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Enriquecimento falhou';
    const saved = await supabaseAdmin
      .from('b2b_jobs')
      .update({ status: 'failed', error: message, finished_at: new Date().toISOString() })
      .eq('id', jobId);
    if (saved.error) console.error('B2B job status could not be saved', saved.error.message);
    return { claimed: true, jobId, failed: message };
  }
}

/** Chamado por um cron/worker autenticado: processa até `limit` jobs da fila. */
export async function runB2BWorker(limit = 5): Promise<{ processed: number; results: WorkerJobResult[] }> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data, error } = await supabaseAdmin
    .from('b2b_jobs')
    .select('id')
    .eq('status', 'queued')
    .order('created_at', { ascending: true })
    .limit(limit);
  if (error) throw error;

  const results: WorkerJobResult[] = [];
  for (const job of data ?? []) {
    results.push(await processB2BJob(job.id));
  }
  return { processed: results.filter((r) => r.claimed).length, results };
}
export async function listB2BJobs(context: B2BContext, input: z.infer<typeof jobsInput>) {
  await authorizeB2B(context, input.tenantId);
  await reapStaleB2BJobs(context, input.tenantId);
  const { data, count, error } = await context.supabase.from('b2b_jobs').select('*', { count: 'exact' }).eq('tenant_id', input.tenantId).eq('user_id', context.userId).order('created_at', { ascending: false }).order('id', { ascending: false }).range((input.page - 1) * input.size, input.page * input.size - 1);
  if (error) throw error;
  return { jobs: data, total: count ?? 0, page: input.page, size: input.size };
}
export async function importB2B(context: B2BContext, tenantId: string, rows: unknown) {
  await authorizeB2B(context, tenantId);
  // Payload rico é aceito; o RPC lê apenas os campos que interessam ao funil.
  const valid = z.array(b2bCompany).min(1).max(100).parse(rows);
  const { data, error } = await context.supabase.rpc('import_b2b_rows', { t: tenantId, rows: valid as Json });
  if (error) throw error;
  const result = data as { imported: number; skipped: number };
  const domains = [...new Set(valid.map((row) => row.domain).filter((domain): domain is string => !!domain))];
  await markCompaniesImported(tenantId, domains);
  return result;
}
export async function retryB2BJob(context: B2BContext, tenantId: string, jobId: string) {
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data, error } = await supabaseAdmin.from('b2b_jobs').select('provider, domains').eq('id', jobId).eq('tenant_id', tenantId).eq('user_id', context.userId).maybeSingle();
  if (error) throw error;
  if (!data) throw Error('Consulta não encontrada.');
  const domains = parseDomains(data.domains);
  const job = await supabaseAdmin.from('b2b_jobs').insert({ tenant_id: tenantId, user_id: context.userId, provider: data.provider, domains, status: 'queued' }).select('id').single();
  if (job.error) throw job.error;
  return { jobId: job.data.id };
}

export async function cancelB2BJob(context: B2BContext, tenantId: string, jobId: string) {
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { error } = await supabaseAdmin.from('b2b_jobs').update({ status: 'cancelled', finished_at: new Date().toISOString() }).eq('id', jobId).eq('tenant_id', tenantId).eq('user_id', context.userId).in('status', ['queued', 'processing']);
  if (error) throw error;
  return { cancelled: true };
}

export async function deleteB2BJob(context: B2BContext, tenantId: string, jobId: string) {
  await authorizeB2B(context, tenantId);
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { error } = await supabaseAdmin.from('b2b_jobs').delete().eq('id', jobId).eq('tenant_id', tenantId).eq('user_id', context.userId);
  if (error) throw error;
  return { deleted: true };
}

export async function metricB2B(context: B2BContext, tenantId: string) {
  await authorizeB2B(context, tenantId);
  await reapStaleB2BJobs(context, tenantId);
  const statuses = ['queued', 'processing', 'completed', 'failed'] as const;
  const counts = await Promise.all(statuses.map(async status => {
    const { count, error } = await context.supabase.from('b2b_jobs').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('user_id', context.userId).eq('status', status);
    if (error) throw error; return count ?? 0;
  }));
  return Object.fromEntries(statuses.map((status, i) => [status, counts[i] ?? 0]));
}
export async function b2bRequestContext(request: Request): Promise<B2BContext> {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) throw Error('Unauthorized');
  const url = process.env['SUPABASE_URL']; const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) throw Error('Configuração indisponível');
  const supabase = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authorization }, fetch: (input, init) => { const headers = new Headers(init?.headers); headers.set('apikey', key); return fetch(input, { ...init, headers }); } } });
  const { data, error } = await supabase.auth.getUser(authorization.slice(7));
  if (error || !data.user) throw Error('Unauthorized');
  return { supabase, userId: data.user.id };
}

/**
 * Enriquecimento B2B gratuito sob demanda (BrasilAPI + Crawler + OSM).
 * Não depende de worker offline, executa de forma síncrona para a interface.
 */
export async function getCompanyData(cnpj?: string, domain?: string, name?: string, city?: string) {
  let fiscal: any = null;
  let siteDiagnosis: any = null;
  const phones: string[] = [];
  let whatsapp: string | null = null;
  let email: string | null = null;
  let socials: Record<string, string> = {};
  let qsa: any = null;

  // 1. BrasilAPI via CNPJ
  const cleanCnpj = cnpj?.replace(/\D/g, "");
  if (cleanCnpj && cleanCnpj.length === 14) {
    try {
      const { lookupCnpjUnified } = await import("./discovery/open-cnpj");
      const { lookupCep } = await import("./discovery/cep");
      const cnpjResult = await lookupCnpjUnified(cleanCnpj);
      fiscal = cnpjResult.profile;
      // Enriquecimento CEP se disponível (não inventa coordenadas)
      if (fiscal?.enderecoCadastral?.cep) {
        const cepInfo = await lookupCep(fiscal.enderecoCadastral.cep);
        if (cepInfo) {
          fiscal.enderecoCadastral = {
            ...fiscal.enderecoCadastral,
            logradouro: fiscal.enderecoCadastral.logradouro || cepInfo.street,
            bairro: fiscal.enderecoCadastral.bairro || cepInfo.neighborhood,
            municipio: fiscal.enderecoCadastral.municipio || cepInfo.city,
            uf: fiscal.enderecoCadastral.uf || cepInfo.state,
            ...(cepInfo.lat != null && cepInfo.lng != null ? { lat: cepInfo.lat, lng: cepInfo.lng } : {}),
          } as any;
        }
      }
      if (fiscal) {
        if (fiscal.telefones) phones.push(...fiscal.telefones);
        if (fiscal.email) email = fiscal.email;
        if (fiscal.socios?.length) qsa = fiscal.socios[0];
      }
    } catch (e) {
      console.warn("[getCompanyData] Erro ao consultar CNPJ:", e);
    }
  }

  // 2. Crawler de site se domain ou website disponível
  let targetUrl = domain ? (domain.startsWith("http") ? domain : `https://${domain}`) : undefined;
  if (!targetUrl && name && city) {
    try {
      const { searchNominatim } = await import("./discovery/osm");
      const nom = await searchNominatim(name, city, undefined, 2);
      if (nom[0]?.website) targetUrl = nom[0].website;
      if (nom[0]?.phones?.length) phones.push(...nom[0].phones);
    } catch {}
  }

  if (targetUrl) {
    try {
      const { crawlSiteDeep } = await import("./discovery/crawler");
      const { record, diagnosis } = await crawlSiteDeep(targetUrl, { maxPages: 4 });
      siteDiagnosis = diagnosis;
      if (record.phones) phones.push(...record.phones);
      if (record.whatsapp?.[0]) whatsapp = record.whatsapp[0];
      if (record.emails?.[0] && !email) email = record.emails[0];
      if (record.socials) socials = { ...socials, ...record.socials };
      if (!cleanCnpj && record.cnpj) {
        const { lookupCnpjUnified } = await import("./discovery/open-cnpj");
        const unified = await lookupCnpjUnified(record.cnpj);
        fiscal = unified.profile;
        if (fiscal?.socios?.length) qsa = fiscal.socios[0];
      }
    } catch (e) {
      console.warn("[getCompanyData] Erro no crawler do site:", e);
    }
  }

  // 3. Google Places API (New) ou Presença Web Gratuita se faltar telefone
  if (phones.length === 0 && name) {
    const googleKey = process.env["GOOGLE_PLACES_API_KEY"] || process.env["VITE_GOOGLE_PLACES_API_KEY"];
    if (googleKey) {
      try {
        const { searchGooglePlacesNew } = await import("./discovery/lookup");
        const query = city ? `${name} em ${city} Brasil` : name;
        const gPlaces = await searchGooglePlacesNew({ query, apiKey: googleKey, pageSize: 1 });
        if (gPlaces[0]) {
          if (gPlaces[0].phones?.length) phones.push(...gPlaces[0].phones);
          if (gPlaces[0].website && !targetUrl) targetUrl = gPlaces[0].website;
        }
      } catch {}
    } else {
      try {
        const { discoverWebPresence } = await import("./discovery/lookup");
        const web = await discoverWebPresence(name, city, targetUrl);
        if (web.phones.length) phones.push(...web.phones);
        if (web.whatsapp && !whatsapp) whatsapp = web.whatsapp;
        if (web.website && !targetUrl) targetUrl = web.website;
        if (web.emails.length && !email) email = web.emails[0]!;
        if (web.socials) socials = { ...socials, ...web.socials };
      } catch {}
    }
  }

  return {
    phones: Array.from(new Set(phones)),
    whatsapp: whatsapp || phones.find((p) => p.replace(/\D/g, "").length >= 10) || null,
    email,
    socials,
    qsa: qsa ? (qsa.nome ? `${qsa.nome} (${qsa.qualificacao || "Sócio"})` : qsa) : null,
    fiscal,
    siteDiagnosis,
    website: targetUrl,
    domain: targetUrl ? targetUrl.replace(/^https?:\/\//, "").replace(/\/.*$/, "") : null,
  };
}
