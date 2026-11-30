import type { B2BCompany } from './b2b';

/**
 * Qualidade de dados B2B: resolução de entidades, deduplicação e
 * qualificação por ICP (Ideal Customer Profile).
 *
 * Tudo aqui é puro — sem I/O — para poder ser testado e reutilizado tanto no
 * enriquecimento quanto na importação de CSV.
 */

const LEGAL_SUFFIXES =
  /\b(ltda|limitada|me|epp|eireli|sa|s\/a|s\.a\.?|inc|llc|ltd|corp|co|gmbh|plc)\b/gi;

/** Chave estável de empresa: domínio quando existe, senão nome normalizado. */
export function entityKey(row: Pick<B2BCompany, 'domain' | 'name' | 'company'>): string {
  if (row.domain) return `d:${row.domain}`;

  const base = row.company || row.name;
  const normalized = base
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(LEGAL_SUFFIXES, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `n:${normalized}`;
}

function mergeInto(target: B2BCompany, incoming: B2BCompany): B2BCompany {
  const pick = (a: string, b: string) => (a.length >= b.length ? a : b);
  return {
    name: pick(target.name, incoming.name),
    company: pick(target.company, incoming.company),
    domain: target.domain || incoming.domain,
    email: target.email || incoming.email,
    phone: target.phone || incoming.phone,
    industry: pick(target.industry, incoming.industry),
    ...(target.employees !== undefined || incoming.employees !== undefined
      ? { employees: Math.max(target.employees ?? 0, incoming.employees ?? 0) }
      : {}),
    ...(target.revenue !== undefined || incoming.revenue !== undefined
      ? { revenue: Math.max(target.revenue ?? 0, incoming.revenue ?? 0) }
      : {}),
    linkedin: pick(target.linkedin, incoming.linkedin),
    website: pick(target.website, incoming.website),
    city: pick(target.city, incoming.city),
    state: pick(target.state, incoming.state),
    country: pick(target.country, incoming.country),
    ...(target.foundedYear !== undefined || incoming.foundedYear !== undefined
      ? { foundedYear: target.foundedYear ?? incoming.foundedYear }
      : {}),
    description: pick(target.description, incoming.description),
    technologies: [...new Set([...target.technologies, ...incoming.technologies])].slice(0, 100),
  };
}

/**
 * Resolve entidades duplicadas vindas de provedores diferentes.
 * O primeiro registro define a ordem; os seguintes só completam campos vazios.
 */
export function resolveEntities(rows: B2BCompany[]): B2BCompany[] {
  const byKey = new Map<string, B2BCompany>();
  for (const row of rows) {
    const key = entityKey(row);
    if (key === 'n:') continue;
    const existing = byKey.get(key);
    byKey.set(key, existing ? mergeInto(existing, row) : row);
  }
  return [...byKey.values()];
}

/** Quais domínios pedidos já existem no resultado mesclado (pré-checagem). */
export function existingDomains(domains: string[], known: B2BCompany[]): string[] {
  const set = new Set(known.map((row) => row.domain).filter(Boolean));
  return domains.filter((domain) => set.has(domain));
}

export interface B2BIcp {
  /** Substrings (case-insensitive) aceitas em `industry`. Vazio = qualquer setor. */
  industries: string[];
  minEmployees?: number;
  maxEmployees?: number;
  /** Países aceitos, comparados por substring normalizada. */
  countries: string[];
  /** Exige domínio válido para pontuar. */
  requiresDomain: boolean;
  /** Exige e-mail ou telefone para pontuar. */
  requiresContact: boolean;
}

export interface B2BIcpResult {
  score: number;
  band: 'hot' | 'warm' | 'cold';
  matched: string[];
  missing: string[];
}

export const DEFAULT_B2B_ICP: B2BIcp = {
  industries: [],
  countries: ['brasil', 'brazil', 'br'],
  requiresDomain: true,
  requiresContact: true,
};

/** Configura o ICP por env (JSON). Em caso de JSON inválido, usa o padrão. */
export function loadB2BIcp(raw = process.env['B2B_ICP_JSON']): B2BIcp {
  if (!raw) return DEFAULT_B2B_ICP;
  try {
    const parsed = JSON.parse(raw) as Partial<B2BIcp>;
    return {
      industries: Array.isArray(parsed.industries)
        ? parsed.industries.filter((v): v is string => typeof v === 'string')
        : DEFAULT_B2B_ICP.industries,
      ...(typeof parsed.minEmployees === 'number' ? { minEmployees: parsed.minEmployees } : {}),
      ...(typeof parsed.maxEmployees === 'number' ? { maxEmployees: parsed.maxEmployees } : {}),
      countries: Array.isArray(parsed.countries)
        ? parsed.countries.filter((v): v is string => typeof v === 'string')
        : DEFAULT_B2B_ICP.countries,
      requiresDomain: parsed.requiresDomain ?? DEFAULT_B2B_ICP.requiresDomain,
      requiresContact: parsed.requiresContact ?? DEFAULT_B2B_ICP.requiresContact,
    };
  } catch {
    return DEFAULT_B2B_ICP;
  }
}

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

/**
 * Pontua 0–100 apenas sobre os critérios configurados, para que um ICP mais
 * restrito não penalize empresas por critérios que a empresa não definiu.
 */
export function scoreIcp(company: B2BCompany, icp: B2BIcp = DEFAULT_B2B_ICP): B2BIcpResult {
  const checks: { label: string; weight: number; ok: boolean; missing: string }[] = [];

  if (icp.industries.length) {
    const industry = normalize(company.industry);
    checks.push({
      label: 'setor',
      weight: 35,
      ok: !!industry && icp.industries.some((value) => industry.includes(normalize(value))),
      missing: 'setor fora do ICP',
    });
  }

  if (icp.minEmployees !== undefined || icp.maxEmployees !== undefined) {
    const employees = company.employees;
    const ok =
      employees !== undefined &&
      (icp.minEmployees === undefined || employees >= icp.minEmployees) &&
      (icp.maxEmployees === undefined || employees <= icp.maxEmployees);
    checks.push({
      label: 'porte',
      weight: 25,
      ok,
      missing: employees === undefined ? 'número de funcionários desconhecido' : 'porte fora do ICP',
    });
  }

  if (icp.countries.length) {
    const country = normalize(company.country);
    checks.push({
      label: 'país',
      weight: 15,
      ok: !!country && icp.countries.some((value) => normalize(value) === country || country.includes(normalize(value))),
      missing: 'país fora do ICP',
    });
  }

  if (icp.requiresDomain) {
    checks.push({ label: 'domínio', weight: 10, ok: !!company.domain, missing: 'sem domínio' });
  }

  if (icp.requiresContact) {
    checks.push({
      label: 'contato',
      weight: 15,
      ok: !!company.email || !!company.phone,
      missing: 'sem e-mail nem telefone',
    });
  }

  if (!checks.length) return { score: 0, band: 'cold', matched: [], missing: [] };

  const total = checks.reduce((sum, check) => sum + check.weight, 0);
  const earned = checks.reduce((sum, check) => sum + (check.ok ? check.weight : 0), 0);
  const score = Math.round((earned / total) * 100);
  const band: B2BIcpResult['band'] = score >= 80 ? 'hot' : score >= 50 ? 'warm' : 'cold';

  return {
    score,
    band,
    matched: checks.filter((check) => check.ok).map((check) => check.label),
    missing: checks.filter((check) => !check.ok).map((check) => check.missing),
  };
}

/** Anexa a pontuação de ICP a cada empresa, sem alterar o payload original. */
export function rankByIcp(rows: B2BCompany[], icp: B2BIcp = loadB2BIcp()) {
  return rows
    .map((row) => ({ company: row, icp: scoreIcp(row, icp) }))
    .sort((a, b) => b.icp.score - a.icp.score);
}
