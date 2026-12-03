-- Webhook idempotency / replay defense (additive, safe)
create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null default 'default',
  source text not null,
  event_key text not null,
  payload_hash text,
  status text not null default 'received',
  response_status integer,
  error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, source, event_key)
);

create index if not exists webhook_events_received_at_idx on public.webhook_events(received_at desc);
create index if not exists webhook_events_source_idx on public.webhook_events(source, received_at desc);

alter table public.webhook_events enable row level security;

-- No policies: service_role only (backend/webhooks). This prevents client reads/writes.
comment on table public.webhook_events is 'Idempotency and audit trail for public webhooks. Service role only.';
