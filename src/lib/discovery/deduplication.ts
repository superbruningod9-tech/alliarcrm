/**
 * deduplication.ts — Consolidação inteligente de leads duplicados
 *
 * Em vez de simplesmente descartar duplicatas, este módulo FUNDE os dados
 * complementares encontrados em fontes diferentes, priorizando informações
 * mais completas e preservando a origem de cada campo.
 *
 * Chaves de identificação (prioridade):
 *   1. CNPJ normalizado
 *   2. Domínio do website
 *   3. Telefone principal normalizado
 *   4. Nome + cidade normalizados (fallback)
 */

import type { MasterLead, PhoneInfo, SourceName, FiscalProfile, SiteDiagnosis } from "./types";

// ─── Helpers de normalização ──────────────────────────────────────

function normalizeCnpj(cnpj?: string): string | null {
  if (!cnpj) return null;
  const digits = cnpj.replace(/\D/g, "");
  return digits.length >= 11 ? digits : null;
}

function extractDomain(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`)
      .hostname.replace(/^www\./, "")
      .toLowerCase();
  } catch {
    return null;
  }
}

function normalizePhone(p: string): string {
  return p.replace(/[\s\-().+]/g, "");
}

function normalizeName(name?: string): string {
  if (!name) return "";
  return name
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ─── Geração de chaves de deduplicação ────────────────────────────

/** Retorna todas as chaves possíveis para um lead (pode ter mais de uma). */
function generateKeys(lead: MasterLead): string[] {
  const keys: string[] = [];

  const cnpj = normalizeCnpj(lead.cnpj);
  if (cnpj) keys.push(`cnpj:${cnpj}`);

  const domain = extractDomain(lead.website);
  if (domain) keys.push(`domain:${domain}`);

  if (lead.phones?.length) {
    for (const p of lead.phones.slice(0, 3)) {
      const norm = normalizePhone(p.e164 || p.national || "");
      if (norm.length >= 8) keys.push(`phone:${norm}`);
    }
  }

  // Fallback: nome + cidade
  const nName = normalizeName(lead.name);
  const nCity = normalizeName(lead.city);
  if (nName.length > 2 && nCity.length > 1) {
    keys.push(`namecity:${nName}|${nCity}`);
  }

  return keys;
}

// ─── Utilitários de merge ─────────────────────────────────────────

function uniqueSources(a: SourceName[], b: SourceName[]): SourceName[] {
  return [...new Set([...a, ...b])];
}

/** Merge de arrays de PhoneInfo sem duplicar por e164. */
function mergePhones(existing: PhoneInfo[], incoming: PhoneInfo[]): PhoneInfo[] {
  const map = new Map<string, PhoneInfo>();
  for (const p of existing) {
    const key = normalizePhone(p.e164 || p.national);
    map.set(key, p);
  }
  for (const p of incoming) {
    const key = normalizePhone(p.e164 || p.national);
    const prev = map.get(key);
    if (prev) {
      prev.sources = uniqueSources(prev.sources, p.sources);
      prev.confirmed = prev.confirmed || prev.sources.length >= 2;
      if (!prev.type || prev.type === "unknown") prev.type = p.type;
    } else {
      map.set(key, { ...p });
    }
  }
  return Array.from(map.values());
}

/** Merge de arrays de emails sem duplicar por valor normalizado. */
function mergeEmails(
  existing: { value: string; sources: SourceName[] }[],
  incoming: { value: string; sources: SourceName[] }[]
): { value: string; sources: SourceName[] }[] {
  const map = new Map<string, { value: string; sources: SourceName[] }>();
  for (const e of existing) map.set(e.value.toLowerCase(), { ...e });
  for (const e of incoming) {
    const key = e.value.toLowerCase();
    const prev = map.get(key);
    if (prev) {
      prev.sources = uniqueSources(prev.sources, e.sources);
    } else {
      map.set(key, { ...e });
    }
  }
  return Array.from(map.values());
}

/** Merge de categorias sem repetição. */
function mergeCategories(a: string[], b: string[]): string[] {
  return [...new Set([...a, ...b])];
}

/** Merge de reviews sem duplicar (por texto). */
function mergeReviews(
  a: { text: string; rating: number; date?: string }[],
  b: { text: string; rating: number; date?: string }[]
): { text: string; rating: number; date?: string }[] {
  const seen = new Set(a.map(r => r.text));
  const merged = [...a];
  for (const r of b) {
    if (!seen.has(r.text)) {
      merged.push(r);
      seen.add(r.text);
    }
  }
  return merged;
}

/** Merge de socials — preserva valores já preenchidos. */
function mergeSocials(
  a: Record<string, string>,
  b: Record<string, string>
): Record<string, string> {
  const result = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (v && (!result[k] || result[k].length < v.length)) {
      result[k] = v;
    }
  }
  return result;
}

/** Merge de fieldSources — concatena as fontes de cada campo. */
function mergeFieldSources(
  a: Record<string, SourceName[]>,
  b: Record<string, SourceName[]>
): Record<string, SourceName[]> {
  const result: Record<string, SourceName[]> = { ...a };
  for (const [field, sources] of Object.entries(b)) {
    result[field] = uniqueSources(result[field] || [], sources);
  }
  return result;
}

/** Escolhe o FiscalProfile mais completo. */
function mergeFiscal(a?: FiscalProfile, b?: FiscalProfile): FiscalProfile | undefined {
  if (!a) return b;
  if (!b) return a;
  // Conta campos preenchidos para escolher o mais completo
  const countFields = (f: FiscalProfile) =>
    Object.values(f).filter(v => v !== undefined && v !== null && v !== "").length;
  return countFields(a) >= countFields(b) ? a : b;
}

/** Escolhe o SiteDiagnosis mais completo. */
function mergeSiteDiagnosis(a?: SiteDiagnosis, b?: SiteDiagnosis): SiteDiagnosis | undefined {
  if (!a) return b;
  if (!b) return a;
  const countFields = (s: SiteDiagnosis) =>
    Object.values(s).filter(v => v !== undefined && v !== null && v !== "").length;
  return countFields(a) >= countFields(b) ? a : b;
}

// ─── Lógica principal de merge ────────────────────────────────────

/**
 * Funde `incoming` em `existing`, preservando dados manuais e complementando
 * campos vazios ou incompletos do lead existente.
 */
function mergeLeads(existing: MasterLead, incoming: MasterLead): MasterLead {
  const manual = existing.manualOverrides || {};
  const merged = { ...existing };

  // --- Campos escalares: preencher se vazio e não protegido por manual ---
  const scalarFields: (keyof MasterLead)[] = [
    "brandName", "unitName", "displayName", "companyType", "relationType",
    "cnpj", "cnpjRoot", "cnpjBranch", "cnpjDigit",
    "address", "city", "state", "cep", "neighborhood",
    "lat", "lng", "website", "openingHours", "category",
    "rating", "reviewsCount", "claimed", "photosCount",
    "sizeCategory", "isNetwork", "networkName", "networkUnitsCount",
  ];

  for (const field of scalarFields) {
    if (manual[field]) continue; // campo protegido por override manual
    const existingVal = existing[field];
    const incomingVal = incoming[field];
    if (incomingVal !== undefined && incomingVal !== null && incomingVal !== "") {
      if (existingVal === undefined || existingVal === null || existingVal === "") {
        (merged as any)[field] = incomingVal;
      }
    }
  }

  // --- Nome: preferir o mais longo (geralmente mais completo) ---
  if (!manual["name"] && incoming.name && incoming.name.length > (existing.name?.length || 0)) {
    merged.name = incoming.name;
  }

  // --- Arrays: merge preservando existentes ---
  merged.phones = mergePhones(existing.phones || [], incoming.phones || []);
  merged.emails = mergeEmails(existing.emails || [], incoming.emails || []);
  merged.categories = mergeCategories(existing.categories || [], incoming.categories || []);
  merged.reviews = mergeReviews(existing.reviews || [], incoming.reviews || []);
  merged.socials = mergeSocials(existing.socials || {}, incoming.socials || {});
  merged.sources = uniqueSources(existing.sources || [], incoming.sources || []);
  merged.triggers = [...new Set([...(existing.triggers || []), ...(incoming.triggers || [])])];
  merged.fieldSources = mergeFieldSources(existing.fieldSources || {}, incoming.fieldSources || {});

  // --- Objetos complexos: preferir o mais completo ---
  merged.fiscal = mergeFiscal(existing.fiscal, incoming.fiscal);
  merged.siteDiagnosis = mergeSiteDiagnosis(existing.siteDiagnosis, incoming.siteDiagnosis);

  // --- ContactChannels: merge se ambos existem ---
  if (incoming.contactsDetailed && existing.contactsDetailed) {
    const ec = existing.contactsDetailed;
    const ic = incoming.contactsDetailed;
    merged.contactsDetailed = {
      ...ec,
      landlinePhones: mergePhones(ec.landlinePhones || [], ic.landlinePhones || []),
      mobilePhones: mergePhones(ec.mobilePhones || [], ic.mobilePhones || []),
      whatsappPhones: mergePhones(ec.whatsappPhones || [], ic.whatsappPhones || []),
      commercialEmails: mergeEmails(
        ec.commercialEmails || [],
        ic.commercialEmails || []
      ) as any,
      supportEmails: mergeEmails(
        ec.supportEmails || [],
        ic.supportEmails || []
      ) as any,
      socials: mergeSocials(ec.socials || {}, ic.socials || {}),
      officialWebsite: ec.officialWebsite || ic.officialWebsite,
      commercialEmail: ec.commercialEmail || ic.commercialEmail,
      supportEmail: ec.supportEmail || ic.supportEmail,
      landline: ec.landline || ic.landline,
      mobilePhone: ec.mobilePhone || ic.mobilePhone,
      whatsapp: ec.whatsapp || ic.whatsapp,
      personalContacts: [
        ...(ec.personalContacts || []),
        ...(ic.personalContacts || []).filter(
          pc => !(ec.personalContacts || []).some(e => e.name === pc.name)
        ),
      ],
    };
  } else if (incoming.contactsDetailed) {
    merged.contactsDetailed = incoming.contactsDetailed;
  }

  // --- Score: manter o maior ---
  merged.score = Math.max(existing.score || 0, incoming.score || 0);
  if (incoming.relevanceScore && (!existing.relevanceScore || incoming.relevanceScore > existing.relevanceScore)) {
    merged.relevanceScore = incoming.relevanceScore;
    merged.relevanceReasons = incoming.relevanceReasons;
  }

  // --- Confidence: recalcular com base nas sources consolidadas ---
  merged.confidenceScore = Math.min(merged.sources.length / 5, 1) * 100;
  merged.confidenceReasons = merged.sources.map(s => `Confirmado em: ${s}`);

  // --- Timestamps ---
  merged.lastDiscoveredAt = new Date().toISOString();

  return merged;
}

// ─── Função pública exportada ─────────────────────────────────────

/**
 * Consolida uma lista de leads eliminando duplicatas e fundindo
 * dados complementares. Retorna a lista deduplicated com dados enriquecidos.
 */
export function dedupeLeads(leads: MasterLead[]): MasterLead[] {
  // Mapa: chave de dedup → lead consolidado
  const consolidated = new Map<string, MasterLead>();
  // Mapa: chave de dedup → chave canônica (para unificar múltiplas chaves do mesmo lead)
  const canonicalKey = new Map<string, string>();

  for (const lead of leads) {
    const keys = generateKeys(lead);

    if (keys.length === 0) {
      // Sem chaves identificáveis — manter como está, sem risco de duplicar
      consolidated.set(`orphan:${Date.now()}-${Math.random()}`, lead);
      continue;
    }

    // Encontrar se alguma chave já foi vista
    let existingCanonical: string | undefined;
    for (const k of keys) {
      const c = canonicalKey.get(k);
      if (c) {
        existingCanonical = c;
        break;
      }
    }

    if (existingCanonical) {
      // Merge com o lead existente
      const existing = consolidated.get(existingCanonical)!;
      const merged = mergeLeads(existing, lead);
      consolidated.set(existingCanonical, merged);

      // Registrar todas as novas chaves como apontando para o canônico
      for (const k of keys) {
        canonicalKey.set(k, existingCanonical);
      }
    } else {
      // Novo lead — registrar com a primeira chave como canônica
      const canon = keys[0]!;
      consolidated.set(canon, lead);
      for (const k of keys) {
        canonicalKey.set(k, canon);
      }
    }
  }

  return Array.from(consolidated.values());
}

// Re-export helpers para testes
export { generateKeys, mergeLeads, normalizeCnpj, extractDomain, normalizePhone, normalizeName };
