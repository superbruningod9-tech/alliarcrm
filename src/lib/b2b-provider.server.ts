import { b2bCompany, normalizeDomain, requireIndividualKey, type B2BCompany } from './b2b';

export { B2B_SOURCE_CATALOG, getB2BSource, getB2BSourcesByKind, getDefaultB2BSources, isB2BSourceAvailable } from './b2b-sources';
export type { B2BSourceInfo, B2BSourceKind } from './b2b-sources';

export type Provider = { verify: (key: string) => Promise<void>; enrich: (key: string, domains: string[]) => Promise<B2BCompany[]> };
async function apollo(path: string, key: string, body?: unknown) {
  const response = await fetch(`https://api.apollo.io/api/v1/${path}`, { method: body ? 'POST' : 'GET', headers: { 'X-Api-Key': requireIndividualKey(key), 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(25000) });
  if (!response.ok) {
    const raw = await response.text();
    // Redact credentials before surfacing provider errors, even if a provider echoes them.
    const safe = raw.split(key).join('[redacted]').slice(0, 1500);
    console.error(`Apollo [${response.status}]: ${safe}`);
    throw Error(`Apollo [${response.status}]: ${safe}`);
  }
  return response.json();
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Mapeia a organização do Apollo preservando os campos corporativos úteis. */
export function mapApolloOrganization(org: Record<string, unknown>): B2BCompany | null {
  const parsed = b2bCompany.safeParse({
    name: text(org['name']),
    company: text(org['name']),
    domain: text(org['primary_domain']),
    email: '',
    phone: text(org['phone']),
    industry: text(org['industry']),
    employees: finiteNumber(org['estimated_num_employees']),
    revenue: finiteNumber(org['annual_revenue']),
    linkedin: text(org['linkedin_url']),
    website: text(org['website_url']),
    city: text(org['city']),
    state: text(org['state']),
    country: text(org['country']),
    foundedYear: finiteNumber(org['founded_year']),
    description: text(org['short_description']),
    technologies: Array.isArray(org['technology_names'])
      ? org['technology_names'].filter((t): t is string => typeof t === 'string').slice(0, 100)
      : [],
  });
  return parsed.success ? parsed.data : null;
}

// Explicit server-side registry: adding a provider never permits arbitrary caller-supplied URLs.
export const b2bProviders: Record<string, Provider> = {
  apollo: {
    async verify(key) { await apollo('auth/health', key); },
    async enrich(key, domains) {
      const payload = await apollo('organizations/bulk_enrich', key, { domains: domains.map(normalizeDomain) });
      const organizations: unknown[] = Array.isArray(payload.organizations) ? payload.organizations : [];
      return organizations
        .filter((o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object')
        .flatMap((o) => {
          const mapped = mapApolloOrganization(o);
          return mapped ? [mapped] : [];
        });
    },
  },
};
