// Tags e anotações comerciais para leads B2B (localStorage, escopo por tenant).

export type CommercialStatus =
  | "novo" | "contatado" | "sem_interesse" | "retornar" | "reuniao"
  | "cliente_potencial" | "alto_fit" | "dados_incompletos" | "pesquisado";

export interface LeadAnnotation {
  leadKey: string;
  tenantId: string;
  tags: string[];
  status: CommercialStatus;
  notes: string;
  updatedAt: string;
}

const KEY = "alliar:lead-annotations";

function read(): Record<string, LeadAnnotation> {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Record<string, LeadAnnotation>) : {};
  } catch {
    return {};
  }
}

function write(data: Record<string, LeadAnnotation>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {}
}

export const SUGGESTED_TAGS = [
  "Prioridade", "Já contatado", "Sem interesse", "Retornar", "Reunião",
  "Cliente potencial", "Alto fit", "Dados incompletos", "Pesquisado", "Novo lead",
];

export function getAnnotation(tenantId: string, leadKey: string): LeadAnnotation | null {
  const data = read();
  return data[`${tenantId}:${leadKey}`] ?? null;
}

export function setAnnotation(tenantId: string, leadKey: string, patch: Partial<LeadAnnotation>): LeadAnnotation {
  const data = read();
  const key = `${tenantId}:${leadKey}`;
  const current = data[key] ?? {
    leadKey, tenantId, tags: [], status: "novo", notes: "", updatedAt: new Date().toISOString(),
  };
  const next: LeadAnnotation = { ...current, ...patch, updatedAt: new Date().toISOString() };
  data[key] = next;
  write(data);
  return next;
}

export function removeTag(tenantId: string, leadKey: string, tag: string): void {
  const ann = getAnnotation(tenantId, leadKey);
  if (!ann) return;
  setAnnotation(tenantId, leadKey, { tags: ann.tags.filter((t) => t !== tag) });
}

export function addTag(tenantId: string, leadKey: string, tag: string): void {
  const ann = getAnnotation(tenantId, leadKey);
  const tags = ann ? (ann.tags.includes(tag) ? ann.tags : [...ann.tags, tag]) : [tag];
  setAnnotation(tenantId, leadKey, { tags });
}

export function listAnnotations(tenantId: string): LeadAnnotation[] {
  return Object.values(read()).filter((a) => a.tenantId === tenantId);
}
