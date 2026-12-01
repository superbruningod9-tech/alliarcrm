// Exportação completa de leads B2B (CSV) com todos os campos disponíveis.

export interface ExportableLead {
  name?: string; brandName?: string; unitName?: string; companyType?: string;
  cnpj?: string; fiscal?: { razaoSocial?: string; cnaePrincipal?: { code: string; description: string }; cnaesSecundarios?: { code: string; description: string }[]; porte?: string; capitalSocial?: number; situacao?: string; socios?: { nome: string; qualificacao: string }[] };
  city?: string; state?: string; address?: string; cep?: string; neighborhood?: string; lat?: number; lng?: number;
  phones?: { e164: string; whatsappLikely?: boolean; confirmed?: boolean }[];
  emails?: { value: string; verificationStatus?: string }[];
  website?: string; socials?: Record<string, string>;
  category?: string; categories?: string[];
  rating?: number; reviewsCount?: number;
  score?: number; completeness?: { overallScore?: number };
  enrichedAt?: string; lastVerifiedAt?: string;
  sources?: string[];
  siteDiagnosis?: { technologies?: string[] };
  triggers?: string[];
  serviceOpportunities?: string[];
  tags?: string[]; notes?: string; status?: string;
}

const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;

export function buildExportRows(leads: ExportableLead[], columns?: string[]): string[][] {
  const allColumns = [
    "Nome", "Fantasia", "Razão social", "CNPJ", "CNAE principal", "CNAEs secundários",
    "Porte", "Capital social", "Situação", "Telefone", "WhatsApp", "Status WhatsApp",
    "E-mail", "Status e-mail", "Website", "Redes sociais", "Endereço", "CEP", "Bairro",
    "Cidade", "UF", "Latitude", "Longitude", "Categoria", "Score", "Completude",
    "Enriquecido em", "Verificado em", "Fontes", "Tecnologias", "Sinais",
    "Tags", "Observações", "Status comercial",
  ];
  const cols = columns && columns.length ? columns : allColumns;

  const header = cols;
  const rows = leads.map((l) => {
    const phone = l.phones?.[0]?.e164 ?? "";
    const wa = l.phones?.find((p) => p.whatsappLikely)?.e164 ?? "";
    const waStatus = l.phones?.find((p) => p.whatsappLikely)?.confirmed ? "confirmado" : (wa ? "não verificado" : "sem whatsapp");
    const email = l.emails?.[0]?.value ?? "";
    const emailStatus = l.emails?.[0]?.verificationStatus ?? "não verificado";
    const cnaesSec = l.fiscal?.cnaesSecundarios?.map((c) => `${c.code} ${c.description}`).join(" | ") ?? "";
    const socials = l.socials ? Object.entries(l.socials).map(([k, v]) => `${k}: ${v}`).join(" | ") : "";
    const techs = l.siteDiagnosis?.technologies?.join(" | ") ?? "";
    const sinais = [...(l.triggers ?? []), ...(l.serviceOpportunities ?? [])].join(" | ");
    const map: Record<string, unknown> = {
      "Nome": l.name ?? l.brandName ?? "",
      "Fantasia": l.brandName ?? "",
      "Razão social": l.fiscal?.razaoSocial ?? "",
      "CNPJ": l.cnpj ?? "",
      "CNAE principal": l.fiscal?.cnaePrincipal ? `${l.fiscal.cnaePrincipal.code} ${l.fiscal.cnaePrincipal.description}` : "",
      "CNAEs secundários": cnaesSec,
      "Porte": l.fiscal?.porte ?? "",
      "Capital social": l.fiscal?.capitalSocial ?? "",
      "Situação": l.fiscal?.situacao ?? "",
      "Telefone": phone,
      "WhatsApp": wa,
      "Status WhatsApp": waStatus,
      "E-mail": email,
      "Status e-mail": emailStatus,
      "Website": l.website ?? "",
      "Redes sociais": socials,
      "Endereço": l.address ?? "",
      "CEP": l.cep ?? "",
      "Bairro": l.neighborhood ?? "",
      "Cidade": l.city ?? "",
      "UF": l.state ?? "",
      "Latitude": l.lat ?? "",
      "Longitude": l.lng ?? "",
      "Categoria": l.category ?? (l.categories?.join(", ") ?? ""),
      "Score": l.score ?? "",
      "Completude": l.completeness?.overallScore ?? "",
      "Enriquecido em": l.enrichedAt ?? "",
      "Verificado em": l.lastVerifiedAt ?? "",
      "Fontes": l.sources?.join(", ") ?? "",
      "Tecnologias": techs,
      "Sinais": sinais,
      "Tags": l.tags?.join(", ") ?? "",
      "Observações": l.notes ?? "",
      "Status comercial": l.status ?? "",
    };
    return cols.map((c) => map[c]);
  });

  return [header, ...rows];
}

export function exportLeadsCsv(leads: ExportableLead[], filename = "leads-b2b.csv", columns?: string[]): void {
  const rows = buildExportRows(leads, columns);
  const content = "\ufeff" + rows.map((r) => r.map(esc).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
