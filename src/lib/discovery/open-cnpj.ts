import type { FiscalProfile, SourceName } from "./types";
import { isValidCnpj, onlyDigits } from "./merge";
import { lookupCnpj as lookupBrasilApi } from "./receita";
import { isSourceAvailable, recordSourceError, recordSourceSuccess } from "./source-registry";

const openCnpjCache = new Map<string, { data: FiscalProfile | null; exp: number }>();
const receitawsCache = new Map<string, { data: FiscalProfile | null; exp: number }>();
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function calcAgeYears(abertura?: string): number | undefined {
  if (!abertura) return undefined;
  const t = new Date(abertura).getTime();
  if (Number.isNaN(t)) return undefined;
  return Math.max(0, Math.floor((Date.now() - t) / (365.25 * 864e5)));
}

/**
 * Consulta gratuita ao OpenCNPJ (https://api.opencnpj.org/{cnpj}).
 * Trata indisponibilidade, rate limit (429) e timeouts sem quebrar o fluxo.
 */
export async function lookupOpenCnpj(
  cnpj: string,
  fetchImpl: typeof fetch = fetch,
  useCache = true
): Promise<FiscalProfile | null> {
  if (!isSourceAvailable("open_cnpj")) return null;

  const c = onlyDigits(cnpj);
  if (!isValidCnpj(c)) return null;

  if (useCache) {
    const cached = openCnpjCache.get(c);
    if (cached && cached.exp > Date.now()) return cached.data;
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetchImpl(`https://api.opencnpj.org/${c}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/json", "User-Agent": "AlliarCRM-B2B/1.0" },
    });
    clearTimeout(timer);

    if (res.status === 404) {
      if (useCache) openCnpjCache.set(c, { data: null, exp: Date.now() + 24 * 60 * 60 * 1000 });
      recordSourceSuccess("open_cnpj", 0, 0);
      return null;
    }

    if (res.status === 429) {
      recordSourceError("open_cnpj", "Rate limit OpenCNPJ (HTTP 429)", true);
      return null;
    }

    if (!res.ok) {
      recordSourceError("open_cnpj", `HTTP ${res.status}`);
      return null;
    }

    const j: any = await res.json();
    const isMatriz = j.matriz_filial
      ? /matriz/i.test(String(j.matriz_filial))
      : c.slice(8, 12) === "0001";

    const telefones: string[] = Array.isArray(j.telefones)
      ? j.telefones
          .map((t: any) => (typeof t === "string" ? t : [t.ddd, t.numero].filter(Boolean).join("")))
          .filter(Boolean)
      : [j.ddd_telefone_1, j.ddd_telefone_2].filter(Boolean);

    const capitalRaw = j.capital_social;
    const capitalSocial =
      typeof capitalRaw === "number"
        ? capitalRaw
        : typeof capitalRaw === "string"
        ? Number(capitalRaw.replace(/\./g, "").replace(",", ".")) || undefined
        : undefined;

    const cnaeCode = j.cnae_principal ? String(j.cnae_principal) : undefined;
    const profile: FiscalProfile = {
      cnpj: c,
      razaoSocial: j.razao_social || undefined,
      nomeFantasia: j.nome_fantasia || undefined,
      situacao: j.situacao_cadastral || undefined,
      situacaoData: j.data_situacao_cadastral || undefined,
      abertura: j.data_inicio_atividade || undefined,
      idadeAnos: calcAgeYears(j.data_inicio_atividade),
      porte: j.porte_empresa || j.porte || undefined,
      capitalSocial,
      cnaePrincipal: cnaeCode
        ? { code: cnaeCode, description: j.cnae_principal_descricao ?? "" }
        : undefined,
      cnaesSecundarios: Array.isArray(j.cnaes_secundarios)
        ? j.cnaes_secundarios.map((x: any) => ({
            code: String(x.codigo ?? x),
            description: String(x.descricao ?? ""),
          }))
        : undefined,
      socios: Array.isArray(j.QSA || j.qsa)
        ? (j.QSA || j.qsa).map((s: any) => ({
            nome: s.nome_socio || s.nome || "",
            qualificacao: s.qualificacao_socio || s.qualificacao || "",
            faixaEtaria: s.faixa_etaria,
          }))
        : undefined,
      email: j.email || undefined,
      telefones,
      enderecoCadastral: {
        logradouro: j.logradouro,
        numero: j.numero,
        complemento: j.complemento,
        bairro: j.bairro,
        municipio: j.municipio,
        uf: j.uf,
        cep: j.cep ? onlyDigits(j.cep) : undefined,
      },
      isMatriz,
      tipoUnidade: isMatriz ? "matriz" : "filial",
    };

    if (useCache) openCnpjCache.set(c, { data: profile, exp: Date.now() + CACHE_TTL_MS });
    recordSourceSuccess("open_cnpj", 0, 5);
    return profile;
  } catch (err) {
    recordSourceError("open_cnpj", err instanceof Error ? err.message : "Erro de rede OpenCNPJ");
    return null;
  }
}

/**
 * Fallback público ReceitaWS (plano gratuito: até 3 req/min).
 */
export async function lookupReceitaWs(
  cnpj: string,
  fetchImpl: typeof fetch = fetch,
  useCache = true
): Promise<FiscalProfile | null> {
  if (!isSourceAvailable("receitaws")) return null;

  const c = onlyDigits(cnpj);
  if (!isValidCnpj(c)) return null;

  if (useCache) {
    const cached = receitawsCache.get(c);
    if (cached && cached.exp > Date.now()) return cached.data;
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetchImpl(`https://receitaws.com.br/v1/cnpj/${c}`, {
      signal: ctrl.signal,
      headers: { Accept: "application/json", "User-Agent": "AlliarCRM-B2B/1.0" },
    });
    clearTimeout(timer);

    if (res.status === 429) {
      recordSourceError("receitaws", "Rate limit ReceitaWS (HTTP 429)", true);
      return null;
    }
    if (!res.ok) {
      recordSourceError("receitaws", `HTTP ${res.status}`);
      return null;
    }

    const j: any = await res.json();
    if (j.status === "ERROR") {
      recordSourceSuccess("receitaws", 0, 0);
      return null;
    }

    const isMatriz = j.tipo === "MATRIZ" || c.slice(8, 12) === "0001";
    const profile: FiscalProfile = {
      cnpj: c,
      razaoSocial: j.nome || undefined,
      nomeFantasia: j.fantasia || undefined,
      situacao: j.situacao || undefined,
      situacaoData: j.data_situacao || undefined,
      abertura: j.abertura || undefined,
      porte: j.porte || undefined,
      capitalSocial: j.capital_social ? Number(j.capital_social) || undefined : undefined,
      cnaePrincipal: j.atividade_principal?.[0]
        ? { code: String(j.atividade_principal[0].code), description: j.atividade_principal[0].text ?? "" }
        : undefined,
      cnaesSecundarios: Array.isArray(j.atividades_secundarias)
        ? j.atividades_secundarias.map((a: any) => ({ code: String(a.code), description: a.text ?? "" }))
        : undefined,
      socios: Array.isArray(j.qsa)
        ? j.qsa.map((s: any) => ({ nome: s.nome ?? "", qualificacao: s.qual ?? "" }))
        : undefined,
      email: j.email || undefined,
      telefones: j.telefone ? String(j.telefone).split("/").map((t) => t.trim()).filter(Boolean) : [],
      enderecoCadastral: {
        logradouro: j.logradouro,
        numero: j.numero,
        complemento: j.complemento,
        bairro: j.bairro,
        municipio: j.municipio,
        uf: j.uf,
        cep: j.cep ? onlyDigits(j.cep) : undefined,
      },
      isMatriz,
      tipoUnidade: isMatriz ? "matriz" : "filial",
    };

    if (useCache) receitawsCache.set(c, { data: profile, exp: Date.now() + CACHE_TTL_MS });
    recordSourceSuccess("receitaws", 0, 4);
    return profile;
  } catch (err) {
    recordSourceError("receitaws", err instanceof Error ? err.message : "Erro de rede ReceitaWS");
    return null;
  }
}

export interface UnifiedCnpjResult {
  profile: FiscalProfile | null;
  sourcesConsulted: SourceName[];
  divergences: { field: string; values: { source: SourceName; value: string }[] }[];
}

/**
 * Cascata unificada de CNPJ (BrasilAPI -> OpenCNPJ -> ReceitaWS).
 * Mescla dados complementares sem sobrescrever informações melhores e detecta divergências.
 */
export async function lookupCnpjUnified(
  cnpj: string,
  fetchImpl: typeof fetch = fetch,
  crossValidate = true
): Promise<UnifiedCnpjResult> {
  const c = onlyDigits(cnpj);
  if (!isValidCnpj(c)) return { profile: null, sourcesConsulted: [], divergences: [] };

  const sourcesConsulted: SourceName[] = [];
  const profiles: { source: SourceName; data: FiscalProfile }[] = [];

  if (isSourceAvailable("brasil_api")) {
    const br = await lookupBrasilApi(c, fetchImpl);
    if (br) {
      recordSourceSuccess("brasil_api", 0, 5);
      sourcesConsulted.push("brasil_api");
      profiles.push({ source: "brasil_api", data: br });
    }
  }

  // Consulta OpenCNPJ se ainda não temos resultado ou se validação cruzada estiver ativa
  if (isSourceAvailable("open_cnpj") && (profiles.length === 0 || crossValidate)) {
    const oc = await lookupOpenCnpj(c, fetchImpl);
    if (oc) {
      sourcesConsulted.push("open_cnpj");
      profiles.push({ source: "open_cnpj", data: oc });
    }
  }

  // Fallback ReceitaWS apenas se nenhuma das duas respondeu
  if (profiles.length === 0 && isSourceAvailable("receitaws")) {
    const rw = await lookupReceitaWs(c, fetchImpl);
    if (rw) {
      sourcesConsulted.push("receitaws");
      profiles.push({ source: "receitaws", data: rw });
    }
  }

  if (profiles.length === 0) {
    return { profile: null, sourcesConsulted, divergences: [] };
  }

  // Mescla complementar preservando o primeiro valor mais completo
  const base: FiscalProfile = { ...profiles[0]!.data };
  const divergences: UnifiedCnpjResult["divergences"] = [];

  for (let i = 1; i < profiles.length; i++) {
    const { source, data: next } = profiles[i]!;
    if (!base.nomeFantasia && next.nomeFantasia) base.nomeFantasia = next.nomeFantasia;
    if (!base.email && next.email) base.email = next.email;
    if (!base.capitalSocial && next.capitalSocial) base.capitalSocial = next.capitalSocial;
    if ((!base.socios || base.socios.length === 0) && next.socios?.length) base.socios = next.socios;
    if (next.telefones?.length) {
      base.telefones = Array.from(new Set([...(base.telefones ?? []), ...next.telefones]));
    }
    // Detectar divergência de situação cadastral ou razão social
    if (base.situacao && next.situacao && base.situacao.toLowerCase() !== next.situacao.toLowerCase()) {
      divergences.push({
        field: "situacao",
        values: [
          { source: profiles[0]!.source, value: base.situacao },
          { source, value: next.situacao },
        ],
      });
    }
  }

  return { profile: base, sourcesConsulted, divergences };
}
