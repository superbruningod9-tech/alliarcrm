-- Alliar AI Intelligence — persistência de logs de uso de tools B2B
-- Aplicação autorizada em 2026-12-03.
-- Esta migration adiciona tracking detalhado de quais tools B2B foram usadas

create table if not exists public.ai_tool_usage_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  task text not null,  -- copilot, summary, grade, auditor, etc.
  tool_name text not null,  -- researchCompany, suggestB2BSearchTerms, diagnoseB2BSearch, answerB2BQuestion
  success boolean not null default true,
  execution_time_ms integer,
  created_at timestamptz not null default now(),
  unique (request_id, user_id, tool_name)
);

create index if not exists ai_tool_usage_logs_tenant_user_tool_idx
  on public.ai_tool_usage_logs (tenant_id, user_id, tool_name desc);

create index if not exists ai_tool_usage_logs_request_idx
  on public.ai_tool_usage_logs (request_id);

comment on table public.ai_tool_usage_logs is 'Logs de uso de tools B2B da IA - rastreia quali tools foram chamadas e com sucesso';
comment on column public.ai_tool_usage_logs.tool_name is 'Nome da tool B2B: researchCompany, suggestB2BSearchTerms, diagnoseB2BSearch, answerB2BQuestion';
comment on column public.ai_tool_usage_logs.success is 'Se a execução da tool foi bem-sucedida';
comment on column public.ai_tool_usage_logs.execution_time_ms is 'Tempo de execução da tool em milissegundos';