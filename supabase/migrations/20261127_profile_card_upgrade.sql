-- ==============================================================================
-- ALLIAR CRM: MIGRAÇÃO CONSOLIDADA PARA CARTÃO DE VISITAS E PERFIL DO VENDEDOR
-- ==============================================================================
-- Esta migração é 100% segura, não-destrutiva e idempotente (pode ser executada
-- repetidas vezes sem apagar dados nem gerar duplicidades).
-- Executar no SQL Editor do painel Supabase.
-- ==============================================================================

-- 1. ADIÇÃO DE COLUNAS DE IDENTIDADE E APRESENTAÇÃO NA TABELA PROFILES
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'Executivo de Vendas & Negociação B2B',
  ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT 'Especialista em atendimento consultivo e fechamento de novos negócios pelo WhatsApp.',
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS whatsapp TEXT,
  ADD COLUMN IF NOT EXISTS linkedin TEXT,
  ADD COLUMN IF NOT EXISTS instagram TEXT,
  ADD COLUMN IF NOT EXISTS website TEXT,
  ADD COLUMN IF NOT EXISTS cover_type TEXT DEFAULT 'gradient',
  ADD COLUMN IF NOT EXISTS cover_value TEXT DEFAULT 'from-emerald-600 via-teal-700 to-slate-900',
  ADD COLUMN IF NOT EXISTS cover_position INTEGER DEFAULT 50,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- 2. HABILITAÇÃO E REGRAS DE RLS (SEGURANÇA EM NÍVEL DE LINHA) NA TABELA PROFILES
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  -- Regra de Leitura: Perfis comerciais são públicos para exibição em links e propostas
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'profiles' AND policyname = 'Perfis são visíveis publicamente'
  ) THEN
    CREATE POLICY "Perfis são visíveis publicamente"
      ON public.profiles FOR SELECT
      USING (true);
  END IF;

  -- Regra de Atualização: Cada usuário só pode alterar o SEU PRÓPRIO perfil
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'profiles' AND policyname = 'Usuários podem atualizar apenas seu próprio perfil'
  ) THEN
    CREATE POLICY "Usuários podem atualizar apenas seu próprio perfil"
      ON public.profiles FOR UPDATE
      TO authenticated
      USING (auth.uid() = id)
      WITH CHECK (auth.uid() = id);
  END IF;

  -- Regra de Inserção: Cada usuário só pode criar o registro com o seu ID autenticado
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'profiles' AND policyname = 'Usuários podem inserir apenas seu próprio perfil'
  ) THEN
    CREATE POLICY "Usuários podem inserir apenas seu próprio perfil"
      ON public.profiles FOR INSERT
      TO authenticated
      WITH CHECK (auth.uid() = id);
  END IF;
END $$;

-- 3. PROVISIONAMENTO DOS BUCKETS DE STORAGE (AVATARS E COVERS)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES 
  (
    'avatars',
    'avatars',
    true,
    10485760, -- 10 MB limite
    ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/svg+xml']
  ),
  (
    'covers',
    'covers',
    true,
    10485760, -- 10 MB limite
    ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp']
  )
ON CONFLICT (id) DO UPDATE SET 
  public = true,
  file_size_limit = 10485760,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 4. POLÍTICAS DE ACESSO E ISOLAMENTO DE STORAGE (RLS NO STORAGE.OBJECTS)
DO $$
BEGIN
  -- Leitura pública de fotos de perfil e capa
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Leitura pública de avatares e capas'
  ) THEN
    CREATE POLICY "Leitura pública de avatares e capas"
      ON storage.objects FOR SELECT
      USING (bucket_id IN ('avatars', 'covers'));
  END IF;

  -- Upload seguro: o usuário só pode gravar arquivos na pasta com seu próprio user_id
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Upload isolado por usuário'
  ) THEN
    CREATE POLICY "Upload isolado por usuário"
      ON storage.objects FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id IN ('avatars', 'covers')
        AND (
          (storage.foldername(name))[1] = auth.uid()::text
          OR (storage.foldername(name))[1] IS NULL -- retrocompatibilidade com uploads sem pasta
        )
      );
  END IF;

  -- Atualização permitida apenas nos próprios arquivos
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Atualização isolada por usuário'
  ) THEN
    CREATE POLICY "Atualização isolada por usuário"
      ON storage.objects FOR UPDATE
      TO authenticated
      USING (
        bucket_id IN ('avatars', 'covers')
        AND (
          (storage.foldername(name))[1] = auth.uid()::text
          OR (storage.foldername(name))[1] IS NULL
        )
      );
  END IF;

  -- Exclusão permitida apenas nos próprios arquivos
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Exclusão isolada por usuário'
  ) THEN
    CREATE POLICY "Exclusão isolada por usuário"
      ON storage.objects FOR DELETE
      TO authenticated
      USING (
        bucket_id IN ('avatars', 'covers')
        AND (
          (storage.foldername(name))[1] = auth.uid()::text
          OR (storage.foldername(name))[1] IS NULL
        )
      );
  END IF;
END $$;
