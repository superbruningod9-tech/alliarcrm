# API — Alliar CRM (B2B)

Base URL: `/api`. Todas as rotas autenticadas exigem `Authorization: Bearer <jwt>` ou, para consumo externo, o header `X-B2B-API-Key: <key>`.

## Saúde e observabilidade

- `GET /api/b2b/health` — status da fila B2B (`queued`, `processing`, `failed`), flags de ambiente.

## Enriquecimento B2B

- `POST /api/b2b/enrich` (ou `/api/public/b2b/enrich`)
  - Body: `{ tenantId, domains: string[], provider?: 'apollo', force?: boolean }`
  - Retorna: `{ jobId, rows: B2BCompany[], status, cacheHits, reused, existing, providers, icp }`.
  - Respeita cache por domínio, reuso de consulta (5 min), rate limit por usuário e waterfall de provedores (`B2B_PROVIDER_CHAIN`).

- `POST /api/b2b/jobs` (ou `/api/public/b2b/jobs`)
  - Query: `tenantId`, `page`, `size`.
  - Lista consultas do usuário.

- `POST /api/b2b/metrics` (ou `/api/public/b2b/metrics`)
  - Contagens por status.

## Worker assíncrono (opt-in)

- `POST /api/b2b/worker?limit=N`
  - Header: `X-B2B-Worker-Secret`.
  - Só atua quando `B2B_ASYNC_JOBS=1`. Processa a fila com claim atômico.

## Server functions (TanStack Start)

Conexão Apollo (individual ou organizacional):
- `getB2BStatus`, `saveB2BConnection`, `removeB2BConnection` (parâmetro `scope: 'individual' | 'organization'`).

Consultas:
- `runB2BEnrichment`, `getB2BJobs`, `getB2BMetrics`.
- `retryB2BJob`, `cancelB2BJob`, `deleteB2BJob`.

Importação:
- `importB2BRows` (até 100 linhas; retorna `{ imported, skipped }`).

Fontes de prospecção:
- `getB2BSources`, `setB2BSourceScope`, `setB2BSourceState`, `getB2BSourceState`.

API keys de tenant:
- `issueB2BApiKey`, `listB2BApiKeys`, `revokeB2BApiKey`.

Webhooks:
- `listB2BWebhooks`, `createB2BWebhook`, `deleteB2BWebhook`.
  - Eventos suportados: `b2b.enrichment.completed`.
  - Assinatura: header `X-Alliar-Signature` (HMAC-SHA256 do body com o segredo).

LGPD / retenção:
- `exportB2BTenantData` (portabilidade).
- `purgeB2BTenantData` (retenção por dias).

## Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `B2B_CREDENTIAL_ENCRYPTION_SECRET` | — | Segredo AES-256-GCM das credenciais. |
| `B2B_ASYNC_JOBS` | desligado | Liga a fila assíncrona. |
| `B2B_WORKER_SECRET` | — | Segredo do endpoint do worker. |
| `B2B_ENRICHMENT_CACHE_DAYS` | 30 | TTL do cache por domínio (0 desativa). |
| `B2B_ENRICH_MAX_PER_HOUR` | 30 | Rate limit por usuário. |
| `B2B_PROVIDER_CHAIN` | — | Provedores de fallback separados por vírgula. |
| `B2B_ICP_JSON` | — | ICP (indústrias, porte, países) em JSON. |

## Migrations pendentes

Aplicar manualmente no Supabase SQL Editor, nesta ordem:

1. `20261127_b2b_sources_persistence.sql`
2. `20261130_b2b_org_credentials.sql`
3. `20261130_b2b_enrichment_cache.sql`
4. `20261130_b2b_companies.sql`
5. `20261130_b2b_api_keys.sql`
6. `20261130_b2b_webhooks.sql`
