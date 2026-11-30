// Importação inteligente de CSV com mapeamento automático de colunas.
// Usa papaparse (já disponível). Sem dependências pagas.

import Papa from "papaparse";

export type CanonicalField =
  | "name" | "company" | "cnpj" | "phone" | "whatsapp" | "email"
  | "website" | "address" | "cep" | "city" | "state" | "category"
  | "cnae" | "notes" | "ignore";

export const CANONICAL_LABELS: Record<CanonicalField, string> = {
  name: "Nome",
  company: "Empresa",
  cnpj: "CNPJ",
  phone: "Telefone",
  whatsapp: "WhatsApp",
  email: "E-mail",
  website: "Website",
  address: "Endereço",
  cep: "CEP",
  city: "Cidade",
  state: "UF",
  category: "Categoria",
  cnae: "CNAE",
  notes: "Observações",
  ignore: "Ignorar",
};

// Mapeamento de sinônimos (normalizados) → campo canônico
const SYNONYMS: Record<string, CanonicalField> = {
  nome: "name", name: "name", "nome fantasia": "name", fantasia: "name",
  empresa: "company", "nome empresarial": "company", "razao social": "company",
  "razão social": "company", company: "company", organizacao: "company",
  cnpj: "cnpj", documento: "cnpj", "cnpj/cpf": "cnpj",
  telefone: "phone", tel: "phone", fone: "phone", phone: "phone", celular: "phone",
  celular1: "phone", "telefone 1": "phone",
  whatsapp: "whatsapp", wpp: "whatsapp", "whats app": "whatsapp",
  email: "email", "e-mail": "email", mail: "email", "e mail": "email",
  site: "website", website: "website", dominio: "website", "domínio": "website", url: "website", homepage: "website",
  endereco: "address", "endereço": "address", logradouro: "address", address: "address",
  cep: "cep", "código postal": "cep",
  cidade: "city", municipio: "city", "município": "city", city: "city",
  estado: "state", uf: "state", state: "state",
  categoria: "category", segmento: "category", category: "category", nicho: "category",
  cnae: "cnae", "cnae principal": "cnae",
  observacao: "notes", "observação": "notes", obs: "notes", notes: "notes", comentarios: "notes",
};

function normalizeHeader(h: string): string {
  return h.replace(/^\uFEFF/, "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export interface SmartImportPreview {
  headers: string[];
  rows: Record<string, string>[];
  mapping: Record<string, CanonicalField>; // header -> canonical
  totalRows: number;
  errors: { line: number; message: string }[];
}

export function parseSmartCsv(text: string): SmartImportPreview {
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim() });
  const fatal = parsed.errors.filter((e) => e.code !== "UndetectableDelimiter");
  if (fatal.length) throw new Error(`CSV inválido: ${fatal[0]?.message}`);
  if (!parsed.data.length) throw new Error("Arquivo vazio.");
  if (parsed.data.length > 5000) throw new Error("Máximo de 5000 linhas por importação.");

  const headers = parsed.meta.fields ?? [];
  const mapping: Record<string, CanonicalField> = {};
  for (const h of headers) {
    const norm = normalizeHeader(h);
    mapping[h] = SYNONYMS[norm] ?? "ignore";
  }

  const errors: { line: number; message: string }[] = [];
  parsed.data.forEach((row, i) => {
    const name = row[headers.find((h) => mapping[h] === "name") ?? ""] ?? "";
    const company = row[headers.find((h) => mapping[h] === "company") ?? ""] ?? "";
    if (!name.trim() && !company.trim()) {
      errors.push({ line: i + 2, message: "Linha sem nome/empresa — será ignorada." });
    }
  });

  return {
    headers,
    rows: parsed.data,
    mapping,
    totalRows: parsed.data.length,
    errors,
  };
}

export function applyMapping(
  preview: SmartImportPreview,
  mapping: Record<string, CanonicalField>
): Record<CanonicalField, string>[] {
  const nameHeader = Object.keys(mapping).find((h) => mapping[h] === "name");
  const companyHeader = Object.keys(mapping).find((h) => mapping[h] === "company");

  return preview.rows.map((row) => {
    const out: Record<string, string> = {};
    for (const h of preview.headers) {
      const field = mapping[h] ?? "ignore";
      if (field === "ignore") continue;
      const val = (row[h] ?? "").trim();
      if (val && !out[field]) out[field] = val;
    }
    // fallback name <- company
    if (!out["name"] && out["company"]) out["name"] = out["company"];
    if (!out["company"] && out["name"]) out["company"] = out["name"];
    return out as Record<CanonicalField, string>;
  }).filter((r) => (r["name"] || r["company"])?.trim());
}

export async function parseSmartFile(file: File): Promise<SmartImportPreview> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".txt")) {
    const text = await file.text();
    return parseSmartCsv(text);
  }
  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    const XLSX: any = await import("xlsx");
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    const headers: string[] = rows.length ? Object.keys(rows[0]) : [];
    const csv = [headers.join(","), ...rows.map((r: any) => headers.map((h: string) => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
    return parseSmartCsv(csv);
  }
  throw new Error("Formato não suportado. Use CSV ou XLSX.");
}
export function validateImportedRow(row: Record<CanonicalField, string>): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!(row.name || row.company)?.trim()) issues.push("sem nome");
  if (row.cnpj) {
    const digits = row.cnpj.replace(/\D/g, "");
    if (digits.length !== 14) issues.push("CNPJ inválido");
  }
  if (row.email) {
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(row.email)) issues.push("e-mail inválido");
  }
  return { ok: issues.length === 0, issues };
}
