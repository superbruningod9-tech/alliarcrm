import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { b2bRow, b2bCompany, normalizeDomain } from './b2b';
const tenant = z.object({ tenantId: z.string().uuid() });
export const getB2BStatus = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.parse(input)).handler(async ({ context, data }) => (await import('./b2b.server')).b2bStatus(context, data.tenantId));
export const saveB2BConnection = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ apiKey: z.string().trim().min(8).max(512), scope: z.enum(['individual', 'organization']).default('individual') }).parse(input)).handler(async ({ context, data }) => (await import('./b2b.server')).connectB2B(context, data.tenantId, data.apiKey, data.scope));
export const removeB2BConnection = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ scope: z.enum(['individual', 'organization']).default('individual') }).parse(input)).handler(async ({ context, data }) => (await import('./b2b.server')).disconnectB2B(context, data.tenantId, data.scope));
export const saveOptionalB2BProviderFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ tenantId: z.string().uuid(), provider: z.enum(['serper', 'firecrawl']), apiKey: z.string().trim().min(8).max(512) }).parse(input))
  .handler(async ({ context, data }) => (await import('./b2b.server')).connectOptionalB2BProvider(context, data));
export const removeOptionalB2BProviderFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => z.object({ tenantId: z.string().uuid(), provider: z.enum(['serper', 'firecrawl']) }).parse(input))
  .handler(async ({ context, data }) => (await import('./b2b.server')).disconnectOptionalB2BProvider(context, data.tenantId, data.provider));
export const runB2BEnrichment = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ domains: z.array(z.string().max(300).transform(normalizeDomain)).min(1).max(10), provider: z.literal('apollo').default('apollo'), force: z.boolean().default(false) }).parse(input)).handler(async ({ context, data }) => (await import('./b2b.server')).enrichB2B(context, data));
export const retryB2BJob = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ jobId: z.string().uuid() }).parse(input)).handler(async ({ context, data }) => (await import('./b2b.server')).retryB2BJob(context, data.tenantId, data.jobId));
export const cancelB2BJob = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ jobId: z.string().uuid() }).parse(input)).handler(async ({ context, data }) => (await import('./b2b.server')).cancelB2BJob(context, data.tenantId, data.jobId));
export const deleteB2BJob = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ jobId: z.string().uuid() }).parse(input)).handler(async ({ context, data }) => (await import('./b2b.server')).deleteB2BJob(context, data.tenantId, data.jobId));
export const getB2BJobs = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ page: z.number().int().min(1).max(10000).default(1), size: z.number().int().min(1).max(100).default(10) }).parse(input)).handler(async ({ context, data }) => (await import('./b2b.server')).listB2BJobs(context, data));
export const importB2BRows = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ rows: z.array(b2bCompany).min(1).max(100) }).parse(input)).handler(async ({ context, data }) => (await import('./b2b.server')).importB2B(context, data.tenantId, data.rows));
export const getB2BMetrics = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.parse(input)).handler(async ({ context, data }) => (await import('./b2b.server')).metricB2B(context, data.tenantId));

export const issueB2BApiKey = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ name: z.string().trim().min(1).max(120) }).parse(input)).handler(async ({ context, data }) => (await import('./b2b-api-keys.server')).issueB2BApiKey(context, data.tenantId, data.name));
export const listB2BApiKeys = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.parse(input)).handler(async ({ context, data }) => (await import('./b2b-api-keys.server')).listB2BApiKeys(context, data.tenantId));
export const revokeB2BApiKey = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ keyId: z.string().uuid() }).parse(input)).handler(async ({ context, data }) => (await import('./b2b-api-keys.server')).revokeB2BApiKey(context, data.tenantId, data.keyId));

export const listB2BWebhooks = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.parse(input)).handler(async ({ context, data }) => (await import('./b2b-webhooks.server')).listB2BWebhooks(context, data.tenantId));
export const createB2BWebhook = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ url: z.string().url().max(500), events: z.array(z.string().max(80)).min(1).max(20), secret: z.string().max(200).optional() }).parse(input)).handler(async ({ context, data }) => (await import('./b2b-webhooks.server')).createB2BWebhook(context, data.tenantId, data.secret ? { url: data.url, events: data.events, secret: data.secret } : { url: data.url, events: data.events }));
export const deleteB2BWebhook = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ webhookId: z.string().uuid() }).parse(input)).handler(async ({ context, data }) => (await import('./b2b-webhooks.server')).deleteB2BWebhook(context, data.tenantId, data.webhookId));

export const exportB2BTenantData = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.parse(input)).handler(async ({ context, data }) => (await import('./b2b-gdpr.server')).exportB2BTenantData(context, data.tenantId));
export const purgeB2BTenantData = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(input => tenant.extend({ retentionDays: z.number().int().min(1).max(3650).default(90) }).parse(input)).handler(async ({ context, data }) => (await import('./b2b-gdpr.server')).purgeB2BTenantData(context, data.tenantId, data.retentionDays));

export const getCompanyDataFn = createServerFn({ method: 'POST' })
  .inputValidator(input =>
    z.object({
      cnpj: z.string().optional(),
      domain: z.string().optional(),
      name: z.string().optional(),
      city: z.string().optional(),
    }).parse(input)
  )
  .handler(async ({ data }) => {
    const { getCompanyData } = await import('./b2b.server');
    return getCompanyData(data.cnpj, data.domain, data.name, data.city);
  });

const sourceIdSchema = z.enum([
  'osm', 'google_maps', 'receita', 'brasil_api', 'open_cnpj', 'receitaws',
  'rfb_dados_abertos', 'cep_api', 'ibge', 'site', 'nominatim', 'geoapify',
  'brave_search', 'hunter', 'apollo', 'manual',
]);

export const getB2BSourcesFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => tenant.parse(input))
  .handler(async ({ context, data }) => {
    const { listScopedB2BSources } = await import('./b2b-sources.server');
    return listScopedB2BSources(context, data.tenantId);
  });

export const setB2BSourceStateFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input =>
    tenant.extend({
      sourceId: sourceIdSchema,
      enabled: z.boolean(),
      authorized: z.boolean().optional(),
    }).parse(input)
  )
  .handler(async ({ context, data }) => {
    const { setScopedB2BSourceState } = await import('./b2b-sources.server');
    return setScopedB2BSourceState(context, data.tenantId, data.sourceId, {
      enabled: data.enabled,
      ...(data.authorized !== undefined ? { authorized: data.authorized } : {}),
    });
  });

export const setB2BSourceScopeFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input =>
    tenant.extend({
      scope: z.enum(['organization', 'individual']),
    }).parse(input)
  )
  .handler(async ({ context, data }) => {
    const { setScopedB2BSourceScope } = await import('./b2b-sources.server');
    return setScopedB2BSourceScope(context, data.tenantId, data.scope);
  });

export const getSourceIntelligenceFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => tenant.parse(input))
  .handler(async ({ context, data }) => {
    const { getScopedSourceIntelligence } = await import('./b2b-sources.server');
    return getScopedSourceIntelligence(context, data.tenantId);
  });
