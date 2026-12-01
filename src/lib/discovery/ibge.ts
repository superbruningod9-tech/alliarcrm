import { isSourceAvailable, recordSourceError, recordSourceSuccess } from "./source-registry";

export interface IbgeMunicipio {
  id: number;
  nome: string;
  uf: string;
  ufSigla: string;
  codigoIbge: string;
}

const municipioCache = new Map<string, { data: IbgeMunicipio[]; exp: number }>();
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Lista municípios de uma UF via API IBGE Localidades (100% gratuita, sem chave).
 * Resultado cacheado por 30 dias.
 */
export async function listMunicipiosByUf(
  uf: string,
  fetchImpl: typeof fetch = fetch,
  useCache = true
): Promise<IbgeMunicipio[]> {
  if (!isSourceAvailable("ibge")) return [];

  const sigla = uf.toUpperCase().trim();
  if (sigla.length !== 2) return [];

  if (useCache) {
    const cached = municipioCache.get(sigla);
    if (cached && cached.exp > Date.now()) return cached.data;
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetchImpl(
      `https://servicodados.ibge.gov.br/api/v1/localidades/estados/${sigla}/municipios?orderBy=nome`,
      {
        signal: ctrl.signal,
        headers: { Accept: "application/json", "User-Agent": "AlliarCRM-B2B/1.0" },
      }
    );
    clearTimeout(timer);

    if (!res.ok) {
      recordSourceError("ibge", `HTTP ${res.status}`);
      return [];
    }

    const items: any[] = await res.json();
    const data: IbgeMunicipio[] = items.map((m) => ({
      id: m.id,
      nome: m.nome,
      uf: m.microrregiao?.mesorregiao?.UF?.nome || sigla,
      ufSigla: sigla,
      codigoIbge: String(m.id),
    }));

    if (useCache) municipioCache.set(sigla, { data, exp: Date.now() + CACHE_TTL_MS });
    recordSourceSuccess("ibge", 0, data.length);
    return data;
  } catch (err) {
    recordSourceError("ibge", err instanceof Error ? err.message : "Erro IBGE");
    return [];
  }
}

const ufCache: { data: { sigla: string; nome: string }[] | null; exp: number } = { data: null, exp: 0 };

export async function listUFs(
  fetchImpl: typeof fetch = fetch
): Promise<{ sigla: string; nome: string }[]> {
  if (!isSourceAvailable("ibge")) return [];
  if (ufCache.data && ufCache.exp > Date.now()) return ufCache.data;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetchImpl(
      "https://servicodados.ibge.gov.br/api/v1/localidades/estados?orderBy=nome",
      { signal: ctrl.signal, headers: { Accept: "application/json", "User-Agent": "AlliarCRM-B2B/1.0" } }
    );
    clearTimeout(timer);
    if (!res.ok) return [];
    const items: any[] = await res.json();
    const data = items.map((u: any) => ({ sigla: u.sigla as string, nome: u.nome as string }));
    ufCache.data = data;
    ufCache.exp = Date.now() + CACHE_TTL_MS;
    recordSourceSuccess("ibge", 0, data.length);
    return data;
  } catch {
    return [];
  }
}
