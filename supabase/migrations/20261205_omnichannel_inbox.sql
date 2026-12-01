-- Omnichannel inbox foundation (additive). Do not apply remotely without authorization.
-- Extends whatsapp_messages to support WhatsApp, Instagram and Facebook in one inbox.

alter table public.whatsapp_messages
  add column if not exists channel text not null default 'whatsapp';

alter table public.whatsapp_messages
  add column if not exists external_contact_id text;

alter table public.whatsapp_messages
  add column if not exists sender_name text;

alter table public.whatsapp_messages
  add column if not exists metadata jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'whatsapp_messages_channel_check'
      and conrelid = 'public.whatsapp_messages'::regclass
  ) then
    alter table public.whatsapp_messages
      add constraint whatsapp_messages_channel_check
      check (channel in ('whatsapp', 'instagram', 'facebook'));
  end if;
end $$;

create index if not exists idx_whatsapp_messages_tenant_channel_created
  on public.whatsapp_messages (tenant_id, channel, created_at desc);

create index if not exists idx_whatsapp_messages_tenant_lead_channel_created
  on public.whatsapp_messages (tenant_id, lead_id, channel, created_at desc);

comment on column public.whatsapp_messages.channel is 'Omnichannel origin: whatsapp, instagram, facebook';
