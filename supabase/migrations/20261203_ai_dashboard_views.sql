-- Alliar AI Intelligence — Views de Dashboard para observabilidade
-- Estas views facilitam a visualização dos dados coletados nas etapas 3-5

-- --------------------------------------------------------
-- View 1: Resumo geral de uso por task
-- --------------------------------------------------------
create or replace view public.vw_ai_usage_by_task as
select
  task,
  count(*) as total_requests,
  count(*) filter (where status = 'success') as successful_requests,
  count(*) filter (where status = 'error') as failed_requests,
  round(
    count(*) filter (where status = 'success')::numeric / nullif(count(*), 0) * 100,
    2
  ) as success_rate_pct,
  sum(input_tokens + output_tokens) as total_tokens,
  round(avg(execution_time_ms), 2) as avg_execution_time_ms,
  min(created_at) as first_request,
  max(created_at) as last_request
from public.ai_usage_logs
where status is not null
group by task
order by total_requests desc;

-- --------------------------------------------------------
-- View 2: Resumo de uso de tools B2B
-- --------------------------------------------------------
create or replace view public.vw_ai_tool_usage_summary as
select
  tool_name,
  count(*) as total_uses,
  count(*) filter (where success = true) as successful_uses,
  count(*) filter (where success = false) as failed_uses,
  round(
    count(*) filter (where success = true)::numeric / nullif(count(*), 0) * 100,
    2
  ) as success_rate_pct,
  round(avg(execution_time_ms), 2) as avg_execution_time_ms,
  listagg(distinct task, ', ') within group (order by task) as used_by_tasks,
  round(
    sum(case when success then 1 else 0 end)::numeric / nullif(count(*), 0) * 100,
    2
  ) as success_rate_filtered
from public.ai_tool_usage_logs
group by tool_name
order by total_uses desc;

-- --------------------------------------------------------
-- View 3: Top tasks por taxa de sucesso
-- --------------------------------------------------------
create or replace view public.vw_task_success_ranking as
select
  task,
  total_requests,
  successful_requests,
  failed_requests,
  success_rate_pct,
  avg_execution_time_ms,
  case
    when success_rate_pct >= 0.8 then '🟢 Excellent'
    when success_rate_pct >= 0.6 then '🟡 Good'
    when success_rate_pct >= 0.4 then '🟠 Fair'
    else '🔴 Needs Improvement'
  end as performance_tier
from public.vw_ai_usage_by_task
where total_requests >= 3  -- apenas tasks com suficientes dados
order by success_rate_pct desc, total_requests desc;

-- --------------------------------------------------------
-- View 4: Custo mensal estimado
-- --------------------------------------------------------
create or replace view public.vw_monthly_cost_estimate as
select
  date_trunc('month', created_at) as month,
  tenant_id,
  count(*) as total_requests,
  sum(input_tokens + output_tokens) as total_tokens,
  round(
    sum(
      case
        when provider = 'lovable-gateway' then 0.001
        when provider = 'groq' then 0.002
        when provider = 'anthropic' then 0.015
        when provider = 'openai' then 0.03
        when provider = 'gemini' then 0.005
        else 0.01
      end
    )::numeric,
    4
  ) as estimated_cost_usd,
  sum(case when status = 'error' then 1 else 0) as error_count
from public.ai_usage_logs
where provider is not null and status is not null
group by month, tenant_id
order by month desc
limit 12;

-- --------------------------------------------------------
-- View 5: Health do sistema - last 7 days
-- --------------------------------------------------------
create or replace view public.vw_ai_system_health as
with daily_stats as (
  select
    date(created_at) as date,
    count(*) as total_requests,
    count(*) filter (where status = 'success') as successful,
    count(*) filter (where status = 'error') as failed,
    sum(input_tokens + output_tokens) as total_tokens,
    round(avg(execution_time_ms), 2) as avg_response_time_ms
  from public.ai_usage_logs
  where created_at >= current_date - interval '7 days'
  group by date(created_at)
),
summary as (
  select
    count(*) as total_7d,
    sum(case when status = 'success' then 1 else 0 end) as success_7d,
    sum(case when status = 'error' then 1 else 0 end) as error_7d,
    sum(total_tokens) as total_tokens_7d,
    round(avg(avg_response_time_ms), 2) as avg_response_time_7d
  from daily_stats
)
select
  s.*,
  d.*::json as daily_breakdown
from summary s,
json_agg(daily_stats d) as daily_breakdown
order by date desc
limit 1;

-- Comment on views
comment on view public.vw_ai_usage_by_task is 'Resumo de uso da IA por task - total de requests, success rate e tempo médio de resposta';
comment on view public.vw_ai_tool_usage_summary is 'Resumo de uso de tools B2B - quais tools são mais usadas e suas taxas de sucesso';
comment on view public.vw_task_success_ranking is 'Ranking de tasks por sucesso - identifica quais tasks precisam de otimização';
comment on view public.vw_monthly_cost_estimate is 'Estimativa de custo mensal baseado em uso real por provedor';
comment on view public.vw_ai_system_health is 'Health do sistema IA - visão geral dos últimos 7 dias com breakdown diário';