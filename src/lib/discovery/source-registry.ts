import type { B2BSourceInfo, B2BSourceStatus, SourceName } from "./types";

interface SourceDefinition {
  id: SourceName;
  name: string;
  description: string;
  category: B2BSourceInfo["category"];
  costTier: B2BSourceInfo["costTier"];
  requiresKey: boolean;
  requiresAuthorization: boolean;
  attribution?: string;
  docsUrl: string;
  keyEnvVar?: string;
  howToGetKey?: string;
  rateLimitNote: string;
  defaultEnabled: boolean;
  defaultAuthorized: boolean;
}

const SOURCE_DEFINITIONS: SourceDefinition[] = [
  {
    id: "osm",
    name: "OpenStreetMap / Overpass API",
    description: "Descoberta geográfica de estabelecimentos, POIs, categorias e tags comerciais por área/quadtree.",
    category: "descoberta_geo",
    costTier: "gratuito",
    requiresKey: false,
    requiresAuthorization: false,
    attribution: "© OpenStreetMap contributors (ODbL)",
    docsUrl: "https://wiki.openstreetmap.org/wiki/Overpass_API",
    rateLimitNote: "4 mirrors públicos com fallback e intervalo entre lotes.",
    defaultEnabled: true,
    defaultAuthorized: true,
  },
  {
    id: "nominatim",
    name: "OpenStreetMap Nominatim",
    description: "Geocodificação de cidades/bairros e busca complementar de estabelecimentos com extratags.",
    category: "descoberta_geo",
    costTier: "gratuito",
    requiresKey: false,
    requiresAuthorization: false,
    attribution: "© OpenStreetMap contributors (ODbL)",
    docsUrl: "https://nominatim.org/release-docs/latest/api/Search/",
    rateLimitNote: "Máximo 1 req/s com User-Agent identificável.",
    defaultEnabled: true,
    defaultAuthorized: true,
  },
  {
    id: "brasil_api",
    name: "BrasilAPI (CNPJ)",
    description: "Consulta cadastral de CNPJ: razão social, nome fantasia, situação, CNAE, QSA e endereço.",
    category: "cadastro_fiscal",
    costTier: "gratuito",
    requiresKey: false,
    requiresAuthorization: false,
    attribution: "BrasilAPI (dados públicos RFB)",
    docsUrl: "https://brasilapi.com.br/docs#tag/CNPJ",
    rateLimitNote: "Cache local de 7 dias e lotes controlados.",
    defaultEnabled: true,
    defaultAuthorized: true,
  },
  {
    id: "open_cnpj",
    name: "OpenCNPJ",
    description: "Consulta cadastral gratuita por CNPJ como fonte complementar e validação cruzada.",
    category: "cadastro_fiscal",
    costTier: "gratuito",
    requiresKey: false,
    requiresAuthorization: false,
    attribution: "OpenCNPJ / Dados Públicos RFB",
    docsUrl: "https://opencnpj.org/",
    rateLimitNote: "Cache de 7 dias, timeout de 5s e fallback automático.",
    defaultEnabled: true,
    defaultAuthorized: true,
  },
  {
    id: "receitaws",
    name: "ReceitaWS (Pública)",
    description: "Consulta complementar de CNPJ utilizada como fallback quando outras fontes falham.",
    category: "cadastro_fiscal",
    costTier: "gratuito",
    requiresKey: false,
    requiresAuthorization: false,
    attribution: "ReceitaWS",
    docsUrl: "https://developers.receitaws.com.br/",
    rateLimitNote: "Plano gratuito limitado a 3 requisições/minuto.",
    defaultEnabled: true,
    defaultAuthorized: true,
  },
  {
    id: "cep_api",
    name: "BrasilAPI CEP v2 + ViaCEP",
    description: "Enriquecimento e validação de endereço, bairro, município, UF e coordenadas via CEP.",
    category: "descoberta_geo",
    costTier: "gratuito",
    requiresKey: false,
    requiresAuthorization: false,
    attribution: "BrasilAPI / ViaCEP",
    docsUrl: "https://brasilapi.com.br/docs#tag/CEP-V2",
    rateLimitNote: "Cache em memória de 30 dias.",
    defaultEnabled: true,
    defaultAuthorized: true,
  },
  {
    id: "rfb_dados_abertos",
    name: "Receita Federal — Dados Abertos",
    description: "Processamento incremental server-side de arquivos públicos da RFB por UF, município, CNAE e situação.",
    category: "dados_abertos",
    costTier: "gratuito",
    requiresKey: false,
    requiresAuthorization: false,
    attribution: "Receita Federal do Brasil — Dados Abertos",
    docsUrl: "https://dadosabertos.rfb.gov.br/CNPJ/",
    rateLimitNote: "Processamento incremental sob demanda (nunca carrega base inteira no navegador).",
    defaultEnabled: true,
    defaultAuthorized: true,
  },
  {
    id: "ibge",
    name: "IBGE Localidades API",
    description: "Catálogo oficial de UFs e municípios brasileiros para normalização geográfica e filtros RFB.",
    category: "dados_abertos",
    costTier: "gratuito",
    requiresKey: false,
    requiresAuthorization: false,
    attribution: "IBGE — Serviço de Dados",
    docsUrl: "https://servicodados.ibge.gov.br/api/docs/localidades",
    rateLimitNote: "Cache de 30 dias.",
    defaultEnabled: true,
    defaultAuthorized: true,
  },
  {
    id: "site",
    name: "Crawler Seguro de Sites + RDAP Registro.br",
    description: "Extração ética de contatos publicados em sites oficiais (com proteção SSRF) e CNPJ via RDAP .br.",
    category: "enriquecimento_web",
    costTier: "gratuito",
    requiresKey: false,
    requiresAuthorization: false,
    attribution: "Registro.br RDAP / Sites oficiais",
    docsUrl: "https://registro.br/tecnologia/ferramentas/rdap/",
    rateLimitNote: "Respeita timeout de 4.5s e apenas URLs públicas seguras.",
    defaultEnabled: true,
    defaultAuthorized: true,
  },
  {
    id: "google_maps",
    name: "Google Places API (New)",
    description: "Descoberta de estabelecimentos com telefone, site, avaliação e place_id.",
    category: "descoberta_geo",
    costTier: "freemium_chave",
    requiresKey: true,
    requiresAuthorization: true,
    attribution: "Google Maps Platform",
    docsUrl: "https://developers.google.com/maps/documentation/places/web-service/op-overview",
    keyEnvVar: "GOOGLE_PLACES_API_KEY",
    howToGetKey: "Crie uma chave no Google Cloud Console (Places API New) e defina GOOGLE_PLACES_API_KEY no backend.",
    rateLimitNote: "Depende de cota/crédito da conta Google Cloud.",
    defaultEnabled: false,
    defaultAuthorized: false,
  },
  {
    id: "geoapify",
    name: "Geoapify Places & Geocoding",
    description: "Geocodificação e pesquisa complementar de locais por categoria e raio.",
    category: "descoberta_geo",
    costTier: "freemium_chave",
    requiresKey: true,
    requiresAuthorization: true,
    attribution: "Powered by Geoapify",
    docsUrl: "https://apidocs.geoapify.com/docs/places/",
    keyEnvVar: "GEOAPIFY_API_KEY",
    howToGetKey: "Cadastre-se em geoapify.com (cota gratuita diária limitada), gere a API key e configure GEOAPIFY_API_KEY no backend.",
    rateLimitNote: "Desativada por padrão até configuração da chave e autorização explícita.",
    defaultEnabled: false,
    defaultAuthorized: false,
  },
  {
    id: "brave_search",
    name: "Brave Search API",
    description: "Descoberta de sites oficiais, páginas de contato e presença pública na web.",
    category: "enriquecimento_web",
    costTier: "pago_chave",
    requiresKey: true,
    requiresAuthorization: true,
    attribution: "Brave Search API",
    docsUrl: "https://brave.com/search/api/",
    keyEnvVar: "BRAVE_SEARCH_API_KEY",
    howToGetKey: "Crie uma conta em api.search.brave.com, configure um plano autorizado e defina BRAVE_SEARCH_API_KEY no backend.",
    rateLimitNote: "Não possui plano gratuito ilimitado; desativada por padrão até autorização.",
    defaultEnabled: false,
    defaultAuthorized: false,
  },
  {
    id: "hunter",
    name: "Hunter.io",
    description: "Busca e verificação de e-mails corporativos associados a domínios empresariais.",
    category: "contatos_email",
    costTier: "freemium_chave",
    requiresKey: true,
    requiresAuthorization: true,
    attribution: "Hunter.io",
    docsUrl: "https://hunter.io/api-documentation",
    keyEnvVar: "HUNTER_API_KEY",
    howToGetKey: "Crie uma conta em hunter.io, copie sua API Key e defina HUNTER_API_KEY no backend.",
    rateLimitNote: "Cota mensal limitada; diferencia e-mail verificado de encontrado e nunca inventa endereços.",
    defaultEnabled: false,
    defaultAuthorized: false,
  },
  {
    id: "apollo",
    name: "Apollo.io (Conta B2B)",
    description: "Enriquecimento corporativo por domínio usando a chave individual conectada em Configurações.",
    category: "enriquecimento_web",
    costTier: "pago_chave",
    requiresKey: true,
    requiresAuthorization: true,
    attribution: "Apollo.io",
    docsUrl: "https://apolloio.github.io/apollo-api-docs/",
    keyEnvVar: "b2b_connections (por usuário)",
    howToGetKey: "Conecte sua própria chave Apollo em Configurações > Sua conta B2B.",
    rateLimitNote: "Consome créditos individuais da sua conta Apollo.",
    defaultEnabled: true,
    defaultAuthorized: true,
  },
];

interface RuntimeState {
  enabled: boolean;
  authorized: boolean;
  companiesFound: number;
  fieldsEnriched: number;
  requestsCount: number;
  errorCount: number;
  lastError?: string;
  lastSyncAt?: string;
  rateLimitedUntil?: number;
}

const runtimeMap = new Map<SourceName, RuntimeState>();

function getEnvKeyConfigured(def: SourceDefinition): boolean {
  if (!def.requiresKey) return true;
  if (typeof process === "undefined" || !process.env) return false;
  if (def.id === "google_maps") {
    return Boolean(process.env["GOOGLE_PLACES_API_KEY"] || process.env["VITE_GOOGLE_PLACES_API_KEY"] || process.env["GOOGLE_MAPS_API_KEY"]);
  }
  if (def.keyEnvVar && def.keyEnvVar !== "b2b_connections (por usuário)") {
    return Boolean(process.env[def.keyEnvVar]);
  }
  return false;
}

function getOrInitState(def: SourceDefinition): RuntimeState {
  let state = runtimeMap.get(def.id);
  if (!state) {
    const hasKey = getEnvKeyConfigured(def);
    // Para Google Maps: mantém comportamento existente (ativa automaticamente se houver chave configurada no ambiente)
    const autoGoogle = def.id === "google_maps" && hasKey;
    state = {
      enabled: autoGoogle ? true : def.defaultEnabled,
      authorized: autoGoogle ? true : def.defaultAuthorized,
      companiesFound: 0,
      fieldsEnriched: 0,
      requestsCount: 0,
      errorCount: 0,
    };
    runtimeMap.set(def.id, state);
  }
  return state;
}

function computeStatus(def: SourceDefinition, state: RuntimeState, hasKey: boolean): B2BSourceStatus {
  if (def.requiresKey && def.id !== "apollo" && !hasKey) return "desativada_sem_chave";
  if (!state.enabled || (def.requiresAuthorization && !state.authorized)) return "desativada";
  if (state.rateLimitedUntil && state.rateLimitedUntil > Date.now()) return "limite_atingido";
  if (state.lastError && state.errorCount > 0 && state.requestsCount === state.errorCount) return "erro";
  return state.requestsCount > 0 ? "ativa" : "disponivel";
}

export function listB2BSources(): B2BSourceInfo[] {
  return SOURCE_DEFINITIONS.map((def) => {
    const state = getOrInitState(def);
    const hasKey = getEnvKeyConfigured(def);
    return {
      id: def.id,
      name: def.name,
      description: def.description,
      category: def.category,
      costTier: def.costTier,
      requiresKey: def.requiresKey,
      requiresAuthorization: def.requiresAuthorization,
      ...(def.attribution ? { attribution: def.attribution } : {}),
      docsUrl: def.docsUrl,
      ...(def.keyEnvVar ? { keyEnvVar: def.keyEnvVar } : {}),
      ...(def.howToGetKey ? { howToGetKey: def.howToGetKey } : {}),
      rateLimitNote: def.rateLimitNote,
      enabled: state.enabled,
      authorized: state.authorized,
      hasKeyConfigured: hasKey,
      status: computeStatus(def, state, hasKey),
      companiesFound: state.companiesFound,
      fieldsEnriched: state.fieldsEnriched,
      requestsCount: state.requestsCount,
      errorCount: state.errorCount,
      ...(state.lastError ? { lastError: state.lastError } : {}),
      ...(state.lastSyncAt ? { lastSyncAt: state.lastSyncAt } : {}),
    };
  });
}

export function getB2BSource(id: SourceName): B2BSourceInfo | undefined {
  return listB2BSources().find((s) => s.id === id);
}

export function isSourceAvailable(id: SourceName): boolean {
  const def = SOURCE_DEFINITIONS.find((d) => d.id === id);
  if (!def) return false;
  const state = getOrInitState(def);
  const hasKey = getEnvKeyConfigured(def);
  if (def.requiresKey && !hasKey) return false;
  if (!state.enabled) return false;
  if (def.requiresAuthorization && !state.authorized) return false;
  if (state.rateLimitedUntil && state.rateLimitedUntil > Date.now()) return false;
  return true;
}

export function getSourceDefaultState(id: SourceName): { enabled: boolean; authorized: boolean } {
  const def = SOURCE_DEFINITIONS.find((d) => d.id === id);
  if (!def) return { enabled: false, authorized: false };
  const hasKey = getEnvKeyConfigured(def);
  const autoGoogle = def.id === "google_maps" && hasKey;
  return {
    enabled: autoGoogle ? true : def.defaultEnabled,
    authorized: autoGoogle ? true : def.defaultAuthorized,
  };
}

export function validateB2BSourceState(
  id: SourceName,
  options: { enabled: boolean; authorized?: boolean }
): { ok: boolean; error?: string; enabled: boolean; authorized: boolean } {
  const def = SOURCE_DEFINITIONS.find((d) => d.id === id);
  if (!def) return { ok: false, error: "Fonte desconhecida", enabled: false, authorized: false };
  const hasKey = getEnvKeyConfigured(def);

  if (options.enabled) {
    if (def.requiresKey && def.id !== "apollo" && !hasKey) {
      return {
        ok: false,
        error: `Chave de API ausente (${def.keyEnvVar}). Configure no backend antes de ativar.`,
        enabled: false,
        authorized: false,
      };
    }
    if (def.requiresAuthorization && options.authorized === false) {
      return {
        ok: false,
        error: "Fonte exige autorização explícita de uso/cota antes de ser ativada.",
        enabled: false,
        authorized: false,
      };
    }
    return {
      ok: true,
      enabled: true,
      authorized: options.authorized ?? true,
    };
  }

  return {
    ok: true,
    enabled: false,
    authorized: options.authorized ?? def.defaultAuthorized,
  };
}

export function setB2BSourceState(
  id: SourceName,
  options: { enabled: boolean; authorized?: boolean }
): { ok: boolean; error?: string; source?: B2BSourceInfo } {
  const def = SOURCE_DEFINITIONS.find((d) => d.id === id);
  if (!def) return { ok: false, error: "Fonte desconhecida" };
  const state = getOrInitState(def);
  const hasKey = getEnvKeyConfigured(def);

  if (options.enabled) {
    if (def.requiresKey && def.id !== "apollo" && !hasKey) {
      return {
        ok: false,
        error: `Chave de API ausente (${def.keyEnvVar}). Configure no backend antes de ativar.`,
      };
    }
    if (def.requiresAuthorization && options.authorized === false) {
      return {
        ok: false,
        error: "Fonte exige autorização explícita de uso/cota antes de ser ativada.",
      };
    }
    state.enabled = true;
    if (options.authorized !== undefined) state.authorized = options.authorized;
    else if (!def.requiresAuthorization) state.authorized = true;
    else state.authorized = true;
  } else {
    state.enabled = false;
  }

  const source = getB2BSource(id);
  return source ? { ok: true, source } : { ok: true };
}

export function recordSourceSuccess(id: SourceName, companiesFound = 0, fieldsEnriched = 0): void {
  const def = SOURCE_DEFINITIONS.find((d) => d.id === id);
  if (!def) return;
  const state = getOrInitState(def);
  state.requestsCount += 1;
  state.companiesFound += Math.max(0, companiesFound);
  state.fieldsEnriched += Math.max(0, fieldsEnriched);
  state.lastSyncAt = new Date().toISOString();
  delete state.lastError;
  delete state.rateLimitedUntil;
}

export function recordSourceError(id: SourceName, errorMessage: string, isRateLimit = false): void {
  const def = SOURCE_DEFINITIONS.find((d) => d.id === id);
  if (!def) return;
  const state = getOrInitState(def);
  state.requestsCount += 1;
  state.errorCount += 1;
  state.lastError = errorMessage;
  state.lastSyncAt = new Date().toISOString();
  if (isRateLimit) {
    state.rateLimitedUntil = Date.now() + 60_000;
  }
}

export function resetSourceTelemetryForTests(): void {
  runtimeMap.clear();
}

export interface SourceIntelligenceSummary {
  topDiscoverySource: { id: SourceName; name: string; companiesFound: number } | null;
  topEnrichmentSource: { id: SourceName; name: string; fieldsEnriched: number } | null;
  highestErrorSource: { id: SourceName; name: string; errorRate: number; errorCount: number } | null;
  totalCompaniesFound: number;
  totalFieldsEnriched: number;
  activeSourcesCount: number;
}

export function getSourceIntelligenceSummary(): SourceIntelligenceSummary {
  const all = listB2BSources();
  const activeSourcesCount = all.filter((s) => s.status === "ativa" || s.status === "disponivel").length;
  const totalCompaniesFound = all.reduce((s, x) => s + x.companiesFound, 0);
  const totalFieldsEnriched = all.reduce((s, x) => s + x.fieldsEnriched, 0);

  const byDiscovery = [...all].filter((s) => s.companiesFound > 0).sort((a, b) => b.companiesFound - a.companiesFound);
  const byEnrich = [...all].filter((s) => s.fieldsEnriched > 0).sort((a, b) => b.fieldsEnriched - a.fieldsEnriched);
  const byError = [...all]
    .filter((s) => s.errorCount > 0 && s.requestsCount > 0)
    .map((s) => ({ id: s.id, name: s.name, errorRate: Math.round((s.errorCount / s.requestsCount) * 100), errorCount: s.errorCount }))
    .sort((a, b) => b.errorRate - a.errorRate || b.errorCount - a.errorCount);

  return {
    topDiscoverySource: byDiscovery[0]
      ? { id: byDiscovery[0].id, name: byDiscovery[0].name, companiesFound: byDiscovery[0].companiesFound }
      : null,
    topEnrichmentSource: byEnrich[0]
      ? { id: byEnrich[0].id, name: byEnrich[0].name, fieldsEnriched: byEnrich[0].fieldsEnriched }
      : null,
    highestErrorSource: byError[0] ?? null,
    totalCompaniesFound,
    totalFieldsEnriched,
    activeSourcesCount,
  };
}
