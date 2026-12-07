import { supabase } from "@/integrations/supabase/client";

export interface UserApiKeys {
  // Prospecção B2B & Google Maps
  googlePlacesKey?: string;
  apolloKey?: string;
  serperKey?: string;
  firecrawlKey?: string;

  // Inteligência Artificial
  geminiKey?: string;
  openaiKey?: string;
  groqKey?: string;

  // WhatsApp & Mensageria
  whatsappApiUrl?: string;
  whatsappApiKey?: string;
  whatsappInstance?: string;
}

export interface ApiProviderRecommendation {
  id: keyof UserApiKeys | "brasilapi";
  category: "ai" | "b2b" | "whatsapp";
  name: string;
  badge: "Gratuito" | "Mais Famoso" | "Recomendado" | "Ultra Rápido";
  description: string;
  url: string;
  freeTier: string;
}

export const API_RECOMMENDATIONS: ApiProviderRecommendation[] = [
  // IA
  {
    id: "geminiKey",
    category: "ai",
    name: "Google Gemini AI",
    badge: "Gratuito",
    description:
      "Melhora o Copiloto de IA: responde perguntas, analisa fotos/vídeos/PDFs anexados e extrai contatos automaticamente. Como obter: acesse aistudio.google.com/app/apikey, faça login com Google e clique em 'Create API key'.",
    url: "https://aistudio.google.com/app/apikey",
    freeTier: "100% gratuito (até 15 requisições/minuto no Google AI Studio)",
  },
  {
    id: "openaiKey",
    category: "ai",
    name: "OpenAI ChatGPT",
    badge: "Mais Famoso",
    description: "Modelos GPT-4o e GPT-4o-mini com alta precisão comercial.",
    url: "https://platform.openai.com/api-keys",
    freeTier: "Créditos iniciais e custo por uso em centavos de dólar",
  },
  {
    id: "groqKey",
    category: "ai",
    name: "Groq Cloud (Llama 3.3)",
    badge: "Ultra Rápido",
    description:
      "Deixa o Copiloto de IA instantâneo nas respostas e sugestões de venda. Como obter: acesse console.groq.com/keys, crie conta gratuita e clique em 'Create API Key'.",
    url: "https://console.groq.com/keys",
    freeTier: "Camada gratuita generosa com limites altos por minuto",
  },

  // B2B
  {
    id: "brasilapi",
    category: "b2b",
    name: "BrasilAPI / Receita Federal",
    badge: "Gratuito",
    description: "Consulta oficial de CNPJs, razão social, endereço, sócios e CNAE.",
    url: "https://brasilapi.com.br",
    freeTier: "100% gratuito e público, sem cartão de crédito e já embutido no Alliar",
  },
  {
    id: "googlePlacesKey",
    category: "b2b",
    name: "Google Places API (Google Maps)",
    badge: "Recomendado",
    description:
      "Multiplica os resultados na Prospecção B2B trazendo empresas reais do Google Maps com telefone, site, endereço e avaliações. Como obter: acesse console.cloud.google.com/google/maps-apis, ative a 'Places API (New)' e crie uma chave em Credenciais.",
    url: "https://console.cloud.google.com/google/maps-apis",
    freeTier: "Google dá $200 dólares mensais grátis (equivale a ~6.000 buscas gratuitas/mês)",
  },
  {
    id: "apolloKey",
    category: "b2b",
    name: "Apollo.io B2B",
    badge: "Mais Famoso",
    description: "Enriquecimento de domínios corporativos com e-mails verificados de decisores.",
    url: "https://app.apollo.io/#/settings/integrations/api",
    freeTier: "Plano Free inclui créditos mensais para enriquecimento",
  },
  {
    id: "serperKey",
    category: "b2b",
    name: "Serper (Google Maps/Search)",
    badge: "Recomendado",
    description:
      "Busca Google Maps e Search para encontrar empresas com telefone, site e avaliações. Cobrança por uso após créditos grátis.",
    url: "https://serper.dev/api-key",
    freeTier:
      "2.500 consultas grátis no cadastro; depois cobrança por consulta (créditos). Cada cliente usa sua própria chave.",
  },
  {
    id: "firecrawlKey",
    category: "b2b",
    name: "Firecrawl (Scrape de sites)",
    badge: "Recomendado",
    description:
      "Extrai e-mails, WhatsApp e contatos de sites oficiais com maior confiabilidade que scrape simples.",
    url: "https://www.firecrawl.dev/",
    freeTier: "Plano gratuito com limite mensal; planos pagos por uso.",
  },
];

const STORAGE_PREFIX = "alliar:byok_keys:";

/**
 * Carrega as chaves salvas do usuário / empresa
 */
export async function loadUserApiKeys(userId: string, tenantId?: string): Promise<UserApiKeys> {
  const defaults: UserApiKeys = {};
  if (!userId) return defaults;

  // 1. Tenta carregar do localStorage do usuário para resposta instantânea
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (raw) Object.assign(defaults, JSON.parse(raw));
  } catch { /* ignore */ }

  // 2. Sincroniza com o Supabase (tabela b2b_connections) se disponível
  try {
    const { data } = await supabase
      .from("b2b_connections")
      .select("provider,key_ciphertext")
      .eq("user_id", userId);

    if (data) {
      for (const row of data) {
        if (row.provider === "google_places") defaults.googlePlacesKey = row.key_ciphertext;
        if (row.provider === "apollo") defaults.apolloKey = row.key_ciphertext;
        if (row.provider === "serper") defaults.serperKey = row.key_ciphertext;
        if (row.provider === "firecrawl") defaults.firecrawlKey = row.key_ciphertext;
        if (row.provider === "gemini") defaults.geminiKey = row.key_ciphertext;
        if (row.provider === "openai") defaults.openaiKey = row.key_ciphertext;
        if (row.provider === "groq") defaults.groqKey = row.key_ciphertext;
        if (row.provider === "whatsapp_api") defaults.whatsappApiKey = row.key_ciphertext;
      }
    }
  } catch { /* ignore */ }

  return defaults;
}

/**
 * Salva as chaves de API com persistência no Supabase e no localStorage
 */
export async function saveUserApiKeys(
  userId: string,
  tenantId: string,
  keys: Partial<UserApiKeys>,
): Promise<UserApiKeys> {
  if (!userId) throw new Error("Usuário não autenticado");

  // Salva no localStorage local
  const current = await loadUserApiKeys(userId, tenantId);
  const updated: UserApiKeys = { ...current, ...keys };

  try {
    localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(updated));
  } catch { /* ignore */ }

  // Salva no banco de dados Supabase para persistência definitiva entre computadores e logins
  if (tenantId) {
    const entries: { provider: string; key: string | undefined }[] = [
      { provider: "google_places", key: keys.googlePlacesKey },
      { provider: "apollo", key: keys.apolloKey },
      { provider: "serper", key: keys.serperKey },
      { provider: "firecrawl", key: keys.firecrawlKey },
      { provider: "gemini", key: keys.geminiKey },
      { provider: "openai", key: keys.openaiKey },
      { provider: "groq", key: keys.groqKey },
      { provider: "whatsapp_api", key: keys.whatsappApiKey },
    ];

    for (const item of entries) {
      if (item.key !== undefined) {
        if (item.key.trim() === "") {
          // Remove chave
          try {
            await supabase
              .from("b2b_connections")
              .delete()
              .eq("user_id", userId)
              .eq("tenant_id", tenantId)
              .eq("provider", item.provider);
          } catch { /* ignore */ }
        } else {
          // Insere/atualiza chave
          try {
            await supabase.from("b2b_connections").upsert({
              user_id: userId,
              tenant_id: tenantId,
              provider: item.provider,
              key_ciphertext: item.key.trim(),
              connected_at: new Date().toISOString(),
            });
          } catch (e) {
            console.warn("Aviso ao salvar conexão no banco:", e);
          }
        }
      }
    }
  }

  return updated;
}
