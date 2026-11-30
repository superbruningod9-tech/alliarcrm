// Comparação de 2-3 empresas (leads) lado a lado.

export interface ComparisonRow {
  field: string;
  values: (string | number | null)[];
  highlight: boolean; // true se há diferença
}

export interface LeadLike {
  name?: string;
  cnpj?: string;
  fiscal?: { cnaePrincipal?: { code: string; description: string }; porte?: string; capitalSocial?: number; situacao?: string };
  city?: string; state?: string; address?: string;
  phones?: { e164: string; whatsappLikely?: boolean }[];
  emails?: { value: string }[];
  website?: string;
  socials?: Record<string, string>;
  rating?: number; reviewsCount?: number;
  score?: number; completeness?: { overallScore?: number };
  enrichedAt?: string; lastVerifiedAt?: string;
  siteDiagnosis?: { technologies?: string[] };
  triggers?: string[];
  serviceOpportunities?: string[];
}

function val(lead: LeadLike, field: string): string | number | null {
  switch (field) {
    case "Nome": return lead.name ?? null;
    case "CNPJ": return lead.cnpj ?? null;
    case "CNAE": return lead.fiscal?.cnaePrincipal ? `${lead.fiscal.cnaePrincipal.code} ${lead.fiscal.cnaePrincipal.description}` : null;
    case "Porte": return lead.fiscal?.porte ?? null;
    case "Capital social": return lead.fiscal?.capitalSocial ?? null;
    case "Situação": return lead.fiscal?.situacao ?? null;
    case "Cidade/UF": return lead.city ? `${lead.city}/${lead.state ?? ""}` : null;
    case "Endereço": return lead.address ?? null;
    case "Telefone": return lead.phones?.[0]?.e164 ?? null;
    case "WhatsApp": return lead.phones?.find((p) => p.whatsappLikely)?.e164 ?? null;
    case "E-mail": return lead.emails?.[0]?.value ?? null;
    case "Website": return lead.website ?? null;
    case "Redes sociais": return lead.socials ? Object.keys(lead.socials).join(", ") || null : null;
    case "Rating": return lead.rating ?? null;
    case "Reviews": return lead.reviewsCount ?? null;
    case "Score": return lead.score ?? null;
    case "Completude": return lead.completeness?.overallScore ?? null;
    case "Tecnologias": return lead.siteDiagnosis?.technologies?.join(", ") ?? null;
    case "Sinais": return (lead.triggers?.length ?? 0) + (lead.serviceOpportunities?.length ?? 0) || null;
    case "Atualizado em": return lead.lastVerifiedAt || lead.enrichedAt || null;
    default: return null;
  }
}

export function buildComparison(leads: LeadLike[]): ComparisonRow[] {
  const fields = [
    "Nome", "CNPJ", "CNAE", "Porte", "Capital social", "Situação",
    "Cidade/UF", "Endereço", "Telefone", "WhatsApp", "E-mail", "Website",
    "Redes sociais", "Rating", "Reviews", "Score", "Completude",
    "Tecnologias", "Sinais", "Atualizado em",
  ];
  return fields.map((field) => {
    const values = leads.map((l) => val(l, field));
    const unique = new Set(values.map((v) => JSON.stringify(v)));
    return { field, values, highlight: unique.size > 1 };
  });
}
