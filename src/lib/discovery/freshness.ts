/**
 * Indicadores de frescor dos dados de um lead.
 *
 * Baseado em datas reais (lastVerifiedAt / lastEnrichedAt / lastDiscoveredAt).
 * Nunca inventa datas.
 */

export type FreshnessStatus = "recente" | "verificar" | "desatualizado" | "nunca_verificado";

export interface FreshnessInfo {
  status: FreshnessStatus;
  label: string;
  ageDays: number | null;
  lastDate: string | null;
  shouldReEnrich: boolean;
}

const DAY = 24 * 60 * 60 * 1000;

export function computeFreshness(lead: {
  lastVerifiedAt?: string;
  lastEnrichedAt?: string;
  lastDiscoveredAt?: string;
}): FreshnessInfo {
  const last = lead.lastVerifiedAt || lead.lastEnrichedAt || lead.lastDiscoveredAt;
  if (!last) {
    return {
      status: "nunca_verificado",
      label: "Dados nunca verificados",
      ageDays: null,
      lastDate: null,
      shouldReEnrich: true,
    };
  }
  const t = new Date(last).getTime();
  if (Number.isNaN(t)) {
    return {
      status: "nunca_verificado",
      label: "Data inválida — verificar",
      ageDays: null,
      lastDate: last,
      shouldReEnrich: true,
    };
  }
  const ageDays = Math.floor((Date.now() - t) / DAY);
  if (ageDays <= 30) {
    return { status: "recente", label: "Atualizado recentemente", ageDays, lastDate: last, shouldReEnrich: false };
  }
  if (ageDays <= 90) {
    return { status: "verificar", label: "Verificar novamente", ageDays, lastDate: last, shouldReEnrich: true };
  }
  return { status: "desatualizado", label: "Desatualizado", ageDays, lastDate: last, shouldReEnrich: true };
}

export function isStale(lead: { lastVerifiedAt?: string; lastEnrichedAt?: string; lastDiscoveredAt?: string }, days = 90): boolean {
  return computeFreshness(lead).status === "desatualizado" ||
    (computeFreshness(lead).status === "nunca_verificado");
}

export function selectFieldsToRefresh(lead: {
  phones?: unknown[];
  emails?: unknown[];
  website?: string;
  fiscal?: unknown;
  socials?: Record<string, string>;
}): string[] {
  // Sugere quais campos re-enriquecer com base no que está faltando.
  const fields: string[] = [];
  if (!lead.phones || lead.phones.length === 0) fields.push("telefones");
  if (!lead.emails || lead.emails.length === 0) fields.push("emails");
  if (!lead.website) fields.push("website");
  if (!lead.fiscal) fields.push("fiscal");
  if (!lead.socials || Object.keys(lead.socials).length === 0) fields.push("redes_sociais");
  return fields;
}
