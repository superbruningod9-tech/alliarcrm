import type { Lead } from "@/lib/store";

/**
 * Motor determinístico de auditoria do CRM (Camada 1 do Alliar AI).
 *
 * Regras puras, sem depender de IA e sem custo de tokens.
 * Fonte: etapa 3 da implementação "Alliar AI Intelligence".
 */

export type CrmAuditCategory =
  | "contato"
  | "empresa"
  | "duplicidade"
  | "desatualizacao"
  | "negocio"
  | "tarefa";

export type CrmAuditSeverity = "critical" | "warning" | "info";

export interface CrmAuditAlert {
  id: string;
  category: CrmAuditCategory;
  severity: CrmAuditSeverity;
  title: string;
  detail: string;
  leadId?: string | undefined;
  company?: string | undefined;
  suggestedAction?: string | undefined;
}

export interface CrmAuditResult {
  alerts: CrmAuditAlert[];
  counts: Record<CrmAuditCategory, number>;
  generatedAt: string;
}

const DAY_MS = 86_400_000;

const STAGES_WITH_OPEN_DEAL = ["proposta", "negociacao"] as const;

function toTime(v?: string): number {
  if (!v) return 0;
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : t;
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = toTime(fromIso);
  const b = toTime(toIso);
  if (!a || !b) return 0;
  return Math.max(0, Math.round((b - a) / DAY_MS));
}

function lastActivityAt(lead: Lead): number {
  const timeline = lead.timeline ?? [];
  let lastEvent = 0;
  for (const e of timeline) {
    const t = toTime(e.at);
    if (t > lastEvent) lastEvent = t;
  }
  return Math.max(lastEvent, toTime(lead.lastContact), toTime(lead.updatedAt));
}

function normalizePhone(v?: string): string {
  return (v ?? "").replace(/\D/g, "");
}

function normalizeCompany(v?: string): string {
  return (v ?? "").trim().toLowerCase();
}

export function runCrmAudit(leads: Lead[], nowIso: string = new Date().toISOString()): CrmAuditResult {
  const now = toTime(nowIso);
  const alerts: CrmAuditAlert[] = [];
  const open = leads.filter((l) => l.stage !== "ganho");

  // 1. Contatos incompletos (sem telefone ou sem e-mail)
  for (const l of open) {
    const missing: string[] = [];
    if (!l.phone) missing.push("telefone");
    if (!l.email) missing.push("e-mail");
    if (missing.length > 0) {
      alerts.push({
        id: `contato-${l.id}`,
        category: "contato",
        severity: missing.length >= 2 ? "critical" : "warning",
        title: "Contato com informações incompletas",
        detail: `O lead ${l.name} está sem ${missing.join(" e ")}.`,
        leadId: l.id,
        company: l.company || undefined,
        suggestedAction: "Completar telefone/e-mail no contato ou cadastrar novo registro.",
      });
    }
  }

  // 2. Empresas com lacunas básicas (B2B sem CNPJ identificado)
  for (const l of open) {
    if (l.company && !l.cnpj && !l.domain) {
      alerts.push({
        id: `empresa-${l.id}`,
        category: "empresa",
        severity: "info",
        title: "Empresa sem identificação B2B",
        detail: `A empresa "${l.company}" não possui CNPJ identificado nem site/domínio cadastrado.`,
        leadId: l.id,
        company: l.company,
        suggestedAction: "Enriquecer empresa via B2B (BrasilAPI/OpenCNPJ/Apollo) para obter CNPJ e site.",
      });
    }
  }

  // 3. Possíveis duplicações (mesma empresa + mesmo telefone)
  const byKey = new Map<string, Lead[]>();
  for (const l of open) {
    const phone = normalizePhone(l.phone);
    const company = normalizeCompany(l.company);
    const key = `${company || "sem-empresa"}::${phone}`;
    const bucket = byKey.get(key) ?? [];
    bucket.push(l);
    byKey.set(key, bucket);
  }
  for (const bucket of byKey.values()) {
    if (bucket.length < 2) continue;
    const first = bucket[0];
    const rest = bucket.slice(1);
    if (!first) continue;
    for (const dup of rest) {
      alerts.push({
        id: `dup-${first.id}-${dup.id}`,
        category: "duplicidade",
        severity: "warning",
        title: "Possível duplicação de cadastro",
        detail: `Mesma empresa (${first.company}) e mesmo telefone (${first.phone}) encontrados em ${bucket.length} leads.`,
        leadId: first.id,
        company: first.company || undefined,
        suggestedAction: "Revisar e consolidar os registros no fluxo de deduplicação.",
      });
    }
  }

  // 4. Dados desatualizados (sem interação nos últimos 30 dias)
  const STALE_DAYS = 30;
  for (const l of open) {
    const last = lastActivityAt(l);
    const idleDays = Math.floor((now - last) / DAY_MS);
    if (idleDays > STALE_DAYS) {
      alerts.push({
        id: `stale-${l.id}`,
        category: "desatualizacao",
        severity: idleDays > 60 ? "critical" : "warning",
        title: "Lead sem dados atualizados",
        detail: `Nenhuma interação registrada nos últimos ${idleDays} dias.`,
        leadId: l.id,
        company: l.company || undefined,
        suggestedAction: "Executar follow-up ou atualização de dados.",
      });
    }
  }

  // 5. Oportunidades paradas (proposta/negociação sem atividade há 21 dias)
  const STALLED_DAYS = 21;
  for (const l of open) {
    if (!STAGES_WITH_OPEN_DEAL.includes(l.stage as (typeof STAGES_WITH_OPEN_DEAL)[number])) continue;
    const last = lastActivityAt(l);
    const idleDays = Math.floor((now - last) / DAY_MS);
    if (idleDays > STALLED_DAYS) {
      alerts.push({
        id: `stall-${l.id}`,
        category: "negocio",
        severity: "critical",
        title: "Negociação parada",
        detail: `Oportunidade em "${l.stage}" sem movimento há ${idleDays} dias.`,
        leadId: l.id,
        company: l.company || undefined,
        suggestedAction: "Acionar follow-up comercial ou reunião.",
      });
    }
  }

  // 6. Leads sem acompanhamento recente (sem evento de timeline nos últimos 14 dias)
  const UNFOLLOWED_DAYS = 14;
  for (const l of open) {
    const timeline = l.timeline ?? [];
    let lastEventAt = 0;
    for (const e of timeline) {
      const t = toTime(e.at);
      if (t > lastEventAt) lastEventAt = t;
    }
    const idleDays = Math.floor((now - lastEventAt) / DAY_MS);
    if (idleDays > UNFOLLOWED_DAYS) {
      alerts.push({
        id: `follow-${l.id}`,
        category: "desatualizacao",
        severity: "info",
        title: "Lead sem acompanhamento",
        detail: `Última interação registrada há ${idleDays} dias.`,
        leadId: l.id,
        company: l.company || undefined,
        suggestedAction: "Abrir conversa de acompanhamento.",
      });
    }
  }

  // 7. Tarefas (notas marcadas [TAREFA]) atrasadas há mais de 3 dias
  const TASK_AGE_DAYS = 3;
  for (const l of open) {
    const tasks = (l.timeline ?? []).filter((e) => e.kind === "nota" && (e.text ?? "").includes("[TAREFA]"));
    for (const t of tasks) {
      const ageDays = Math.floor((now - toTime(t.at)) / DAY_MS);
      if (ageDays > TASK_AGE_DAYS) {
        alerts.push({
          id: `task-${l.id}-${t.at}`,
          category: "tarefa",
          severity: "warning",
          title: "Tarefa pendente atrasada",
          detail: `[TAREFA] em ${l.name}: "${(t.text ?? "").replace(/^\[TAREFA\]\s*/, "")}" sem conclusão há ${ageDays} dias.`,
          leadId: l.id,
          company: l.company || undefined,
          suggestedAction: "Concluir ou realocar tarefa.",
        });
      }
    }
  }

  const counts = alerts.reduce<Record<CrmAuditCategory, number>>((acc, a) => {
    acc[a.category] = (acc[a.category] ?? 0) + 1;
    return acc;
  }, { contato: 0, empresa: 0, duplicidade: 0, desatualizacao: 0, negocio: 0, tarefa: 0 });

  return { alerts, counts, generatedAt: nowIso };
}

export const AUDIT_SEGMENTS: { id: CrmAuditCategory; label: string; description: string }[] = [
  { id: "contato", label: "Cadastro", description: "Contatos incompletos e informações faltantes." },
  { id: "empresa", label: "Qualidade de dados", description: "Empresas sem identificação B2B." },
  { id: "duplicidade", label: "Duplicidade", description: "Cadastros possivelmente repetidos." },
  { id: "desatualizacao", label: "Dados desatualizados", description: "Leads sem dados atualizados ou acompanhamento." },
  { id: "negocio", label: "Oportunidades paradas", description: "Negociações sem movimento recente." },
  { id: "tarefa", label: "Follow-ups pendentes", description: "Tarefas registradas e não concluídas." },
];

/** Remove alertas equivalentes (mesmo problema contado mais de uma vez). */
export function dedupeAlerts(alerts: CrmAuditAlert[]): CrmAuditAlert[] {
  const seen = new Set<string>();
  return alerts.filter((a) => {
    const key = `${a.category}:${a.leadId ?? ""}:${a.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Auditoria isolada por segmento, com os mesmos limites e regras determinísticas. */
export function runCrmAuditSegment(
  leads: Lead[],
  segment: CrmAuditCategory,
  nowIso: string = new Date().toISOString(),
): CrmAuditResult {
  const all = runCrmAudit(leads, nowIso);
  const alerts = dedupeAlerts(all.alerts.filter((a) => a.category === segment));
  const counts = { ...all.counts, [segment]: alerts.length };
  return { alerts, counts, generatedAt: all.generatedAt };
}

export const CRM_AUDIT_DAYS = {
  stale: 30,
  stalled: 21,
  unfollowed: 14,
  taskAge: 3,
} as const;
