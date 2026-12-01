-- Perfil público / cartão Alliar (aditivo, não aplicado automaticamente)
-- Adiciona campos de identidade pública ao profiles para que outros membros do tenant possam ver o cartão.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role_title text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS linkedin text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS instagram text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS website text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cover_url text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cover_gradient text NOT NULL DEFAULT '';

-- Índice não necessário (lookup por id já é PK). RLS/policies existentes permanecem.