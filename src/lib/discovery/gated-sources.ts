/**
 * Stubs para fontes que exigem chave de API (desativadas por padrão).
 * Cada uma verifica isSourceAvailable antes de executar e registra telemetria.
 * Para ativar: configurar a variável de ambiente correspondente no backend e
 * habilitar via setB2BSourceState(id, { enabled: true, authorized: true }).
 */
import type { EmailVerificationStatus } from "./types";
import { isSourceAvailable, recordSourceError, recordSourceSuccess } from "./source-registry";

// ──────────────────────────────────────────────────────────────
// GEOAPIFY
// ──────────────────────────────────────────────────────────────
export interface GeoapifyPlace {
  name: string;
  lat: number;
  lng: number;
  address?: string;
  city?: string;
  state?: string;
  categories?: string[];
  phone?: string;
  website?: string;
  source: "geoapify";
}

export async function searchGeoapify(
  query: string,
  lat?: number,
  lng?: number,
  radiusMeters = 5000,
  limit = 20,
  fetchImpl: typeof fetch = fetch
): Promise<GeoapifyPlace[]> {
  if (!isSourceAvailable("geoapify")) return [];

  const apiKey = typeof process !== "undefined" ? process.env?.["GEOAPIFY_API_KEY"] : undefined;
  if (!apiKey) return [];

  try {
    const params = new URLSearchParams({
      text: query,
      limit: String(limit),
      apiKey,
      lang: "pt",
      format: "json",
    });
    if (lat != null && lng != null) {
      params.set("filter", `circle:${lng},${lat},${radiusMeters}`);
      params.set("bias", `proximity:${lng},${lat}`);
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetchImpl(
      `https://api.geoapify.com/v1/geocode/search?${params}`,
      { signal: ctrl.signal, headers: { "User-Agent": "AlliarCRM-B2B/1.0" } }
    );
    clearTimeout(timer);

    if (res.status === 429) {
      recordSourceError("geoapify", "Rate limit Geoapify (429)", true);
      return [];
    }
    if (!res.ok) {
      recordSourceError("geoapify", `HTTP ${res.status}`);
      return [];
    }

    const j: any = await res.json();
    const results: GeoapifyPlace[] = (j.results || []).map((r: any) => ({
      name: r.name || r.formatted || query,
      lat: r.lat,
      lng: r.lon,
      address: r.formatted,
      city: r.city,
      state: r.state,
      categories: r.categories,
      phone: r.datasource?.raw?.phone,
      website: r.datasource?.raw?.website,
      source: "geoapify" as const,
    }));

    recordSourceSuccess("geoapify", results.length, 0);
    return results;
  } catch (err) {
    recordSourceError("geoapify", err instanceof Error ? err.message : "Erro Geoapify");
    return [];
  }
}

// ──────────────────────────────────────────────────────────────
// BRAVE SEARCH API
// ──────────────────────────────────────────────────────────────
export interface BraveSearchResult {
  title: string;
  url: string;
  description?: string;
  source: "brave_search";
}

export async function searchBrave(
  query: string,
  limit = 5,
  fetchImpl: typeof fetch = fetch
): Promise<BraveSearchResult[]> {
  if (!isSourceAvailable("brave_search")) return [];

  const apiKey = typeof process !== "undefined" ? process.env?.["BRAVE_SEARCH_API_KEY"] : undefined;
  if (!apiKey) return [];

  try {
    const params = new URLSearchParams({
      q: query,
      count: String(limit),
      search_lang: "pt-br",
      country: "BR",
    });

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetchImpl(`https://api.search.brave.com/res/v1/web/search?${params}`, {
      signal: ctrl.signal,
      headers: {
        Accept: "application/json",
        "Accept-Encoding": "gzip",
        "X-Subscription-Token": apiKey,
      },
    });
    clearTimeout(timer);

    if (res.status === 429) {
      recordSourceError("brave_search", "Rate limit Brave (429)", true);
      return [];
    }
    if (res.status === 401 || res.status === 403) {
      recordSourceError("brave_search", `Autenticação Brave falhou (${res.status})`);
      return [];
    }
    if (!res.ok) {
      recordSourceError("brave_search", `HTTP ${res.status}`);
      return [];
    }

    const j: any = await res.json();
    const results: BraveSearchResult[] = (j.web?.results || []).slice(0, limit).map((r: any) => ({
      title: r.title || "",
      url: r.url || "",
      description: r.description,
      source: "brave_search" as const,
    }));

    recordSourceSuccess("brave_search", 0, results.length);
    return results;
  } catch (err) {
    recordSourceError("brave_search", err instanceof Error ? err.message : "Erro Brave Search");
    return [];
  }
}

// ──────────────────────────────────────────────────────────────
// HUNTER.IO
// ──────────────────────────────────────────────────────────────
export interface HunterEmail {
  email: string;
  firstName?: string;
  lastName?: string;
  position?: string;
  confidence: number;
  verificationStatus: EmailVerificationStatus;
  sources: { domain: string; uri?: string }[];
}

export interface HunterDomainResult {
  domain: string;
  organization?: string;
  emails: HunterEmail[];
  quotaRemaining?: number;
  source: "hunter";
}

export async function searchHunterDomain(
  domain: string,
  fetchImpl: typeof fetch = fetch
): Promise<HunterDomainResult | null> {
  if (!isSourceAvailable("hunter")) return null;

  const apiKey = typeof process !== "undefined" ? process.env?.["HUNTER_API_KEY"] : undefined;
  if (!apiKey) return null;

  try {
    const params = new URLSearchParams({ domain, api_key: apiKey, limit: "10" });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetchImpl(`https://api.hunter.io/v2/domain-search?${params}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/json" },
    });
    clearTimeout(timer);

    if (res.status === 429) {
      recordSourceError("hunter", "Rate limit Hunter.io (429)", true);
      return null;
    }
    if (res.status === 401 || res.status === 403) {
      recordSourceError("hunter", `Autenticação Hunter falhou (${res.status})`);
      return null;
    }
    if (!res.ok) {
      recordSourceError("hunter", `HTTP ${res.status}`);
      return null;
    }

    const j: any = await res.json();
    const data = j.data || {};
    const meta = j.meta || {};

    const emails: HunterEmail[] = (data.emails || []).map((e: any) => {
      let vs: EmailVerificationStatus = "nao_verificado";
      if (e.verification?.status === "valid") vs = "verificado";
      else if (e.sources?.length > 0) vs = "encontrado";

      return {
        email: e.value,
        firstName: e.first_name || undefined,
        lastName: e.last_name || undefined,
        position: e.position || undefined,
        confidence: e.confidence ?? 0,
        verificationStatus: vs,
        sources: (e.sources || []).map((s: any) => ({
          domain: s.domain || domain,
          uri: s.uri,
        })),
      };
    });

    recordSourceSuccess("hunter", 0, emails.length);
    return {
      domain,
      organization: data.organization || undefined,
      emails,
      quotaRemaining: meta.params?.remaining,
      source: "hunter",
    };
  } catch (err) {
    recordSourceError("hunter", err instanceof Error ? err.message : "Erro Hunter.io");
    return null;
  }
}
