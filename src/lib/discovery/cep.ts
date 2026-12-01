import { onlyDigits } from "./merge";
import { isSourceAvailable, recordSourceError, recordSourceSuccess } from "./source-registry";

export interface CepData {
  cep: string;
  street?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  lat?: number;
  lng?: number;
  source: "brasil_api" | "cep_api";
}

const cepCache = new Map<string, { data: CepData | null; exp: number }>();
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Consulta CEP via BrasilAPI CEP v2 (com coordenadas quando disponíveis) e fallback ViaCEP.
 */
export async function lookupCep(
  rawCep: string,
  fetchImpl: typeof fetch = fetch,
  useCache = true
): Promise<CepData | null> {
  if (!isSourceAvailable("cep_api")) return null;

  const cep = onlyDigits(rawCep);
  if (cep.length !== 8) return null;

  if (useCache) {
    const cached = cepCache.get(cep);
    if (cached && cached.exp > Date.now()) return cached.data;
  }

  // 1. BrasilAPI CEP v2
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetchImpl(`https://brasilapi.com.br/api/cep/v2/${cep}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/json", "User-Agent": "AlliarCRM-B2B/1.0" },
    });
    clearTimeout(timer);

    if (res.ok) {
      const j: any = await res.json();
      const lat = j.location?.coordinates?.latitude ? Number(j.location.coordinates.latitude) : undefined;
      const lng = j.location?.coordinates?.longitude ? Number(j.location.coordinates.longitude) : undefined;
      const data: CepData = {
        cep,
        street: j.street || undefined,
        neighborhood: j.neighborhood || undefined,
        city: j.city || undefined,
        state: j.state || undefined,
        lat: Number.isFinite(lat) ? lat : undefined,
        lng: Number.isFinite(lng) ? lng : undefined,
        source: "brasil_api",
      };
      if (useCache) cepCache.set(cep, { data, exp: Date.now() + CACHE_TTL_MS });
      recordSourceSuccess("cep_api", 0, 3);
      return data;
    }
  } catch {}

  // 2. Fallback ViaCEP
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetchImpl(`https://viacep.com.br/ws/${cep}/json/`, {
      signal: ctrl.signal,
      headers: { Accept: "application/json", "User-Agent": "AlliarCRM-B2B/1.0" },
    });
    clearTimeout(timer);

    if (res.ok) {
      const j: any = await res.json();
      if (!j.erro) {
        const data: CepData = {
          cep,
          street: j.logradouro || undefined,
          neighborhood: j.bairro || undefined,
          city: j.localidade || undefined,
          state: j.uf || undefined,
          source: "cep_api",
        };
        if (useCache) cepCache.set(cep, { data, exp: Date.now() + CACHE_TTL_MS });
        recordSourceSuccess("cep_api", 0, 2);
        return data;
      }
    }
  } catch (err) {
    recordSourceError("cep_api", err instanceof Error ? err.message : "Erro ao consultar CEP");
  }

  return null;
}
