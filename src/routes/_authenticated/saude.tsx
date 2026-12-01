import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useApp } from "@/lib/store";
import { seo } from "@/lib/seo";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { aiAssist } from "@/lib/ai.functions";
import { useAiConfig } from "@/hooks/useAiConfig";
import { ignoreAlertFn, listIgnoredFn, reactivateAlertFn } from "@/lib/ai-persistence.functions";
import { AUDIT_SEGMENTS, dedupeAlerts, runCrmAudit, type CrmAuditAlert, type CrmAuditCategory, type CrmAuditSeverity } from "@/lib/crm-audit";
import { AlertTriangle, CheckCircle2, Info, Loader2, RefreshCw, RotateCcw, ShieldAlert, Sparkles } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/saude")({
  head: () =>
    seo("Saúde do CRM · Alliar CRM", "Auditoria automática de dados, negócios parados, duplicatas e tarefas pendentes."),
  component: SaudePage,
});

const SEV_META: Record<CrmAuditSeverity, { label: string; className: string }> = {
  critical: { label: "Crítico", className: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20" },
  warning: { label: "Atenção", className: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20" },
  info: { label: "Info", className: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20" },
};

type IgnoredRow = { alert_id: string; reason: string | null; active: boolean; created_at: string; updated_at: string };

export function SaudePage() {
  const app = useApp();
  const ai = useServerFn(aiAssist);
  const aiConfig = useAiConfig("auditor");
  const listIgnored = useServerFn(listIgnoredFn);
  const ignoreAlert = useServerFn(ignoreAlertFn);
  const reactivateAlert = useServerFn(reactivateAlertFn);

  const [severityFilter, setSeverityFilter] = useState<"all" | CrmAuditSeverity>("all");
  const [segment, setSegment] = useState<CrmAuditCategory | "all">("all");
  const [ignored, setIgnored] = useState<IgnoredRow[]>([]);
  const [aiReport, setAiReport] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  const audit = useMemo(() => runCrmAudit(app.leads), [app.leads]);
  const allAlerts = useMemo(() => dedupeAlerts(audit.alerts), [audit.alerts]);
  const ignoredIds = useMemo(() => new Set(ignored.filter((i) => i.active).map((i) => i.alert_id)), [ignored]);

  useEffect(() => {
    if (!app.tenantId) return;
    void listIgnored({ data: { tenantId: app.tenantId } })
      .then((r) => setIgnored(r.ignored))
      .catch(() => setIgnored([]));
  }, [app.tenantId]);

  const activeAlerts = useMemo(() => allAlerts.filter((a) => !ignoredIds.has(a.id)), [allAlerts, ignoredIds]);
  const filtered = useMemo(
    () => activeAlerts.filter((a) => (segment === "all" || a.category === segment) && (severityFilter === "all" || a.severity === severityFilter)),
    [activeAlerts, segment, severityFilter],
  );
  const counts = useMemo(() => {
    const c: Record<CrmAuditSeverity, number> = { critical: 0, warning: 0, info: 0 };
    for (const a of activeAlerts) c[a.severity] += 1;
    return c;
  }, [activeAlerts]);

  const segmentCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const s of AUDIT_SEGMENTS) out[s.id] = allAlerts.filter((a) => a.category === s.id && !ignoredIds.has(a.id)).length;
    return out;
  }, [allAlerts, ignoredIds]);

  const resolvedIgnored = ignored.filter((i) => !allAlerts.some((a) => a.id === i.alert_id));

  const runAiAudit = async () => {
    if (!aiConfig.confirmPaidUse()) {
      toast.error("Uso pago não autorizado ou limite atingido.");
      return;
    }
    setAiBusy(true);
    try {
      const payload = JSON.stringify({
        alerts: allAlerts.filter((a) => !ignoredIds.has(a.id)),
        tenant: app.tenants.find((t) => t.id === app.tenantId)?.name,
      });
      const r = await ai({
        data: {
          task: "auditor",
          context: payload.slice(0, 3500),
          messages: [{ role: "user", content: "Audite a saúde do CRM desta empresa e gere o relatório." }],
          provider: aiConfig.provider,
          model: aiConfig.model,
          apiKey: aiConfig.apiKey,
          fallbackProvider: aiConfig.fallbackProvider,
          tenantId: aiConfig.tenantId,
          requestId: aiConfig.newRequestId(),
          feature: "auditor",
          paidAuthorized: aiConfig.isPaid,
        },
      });
      if (r.blocked) { toast.error(r.reason ?? "Chamada bloqueada."); return; }
      if (r.error) { toast.error(r.error); return; }
      setAiReport(r.text);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao auditar com IA.");
    } finally {
      setAiBusy(false);
    }
  };

  const doIgnore = async (a: CrmAuditAlert) => {
    if (!app.tenantId) return;
    const reason = window.prompt(`Motivo para ignorar "${a.title}" (opcional):`) ?? null;
    try {
      await ignoreAlert({ data: { tenantId: app.tenantId, alertId: a.id, reason } });
      setIgnored((prev) => [...prev, { alert_id: a.id, reason, active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }]);
      toast.success("Alerta ignorado e salvo no servidor.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível ignorar o alerta.");
    }
  };

  const doReactivate = async (id: string) => {
    if (!app.tenantId) return;
    try {
      await reactivateAlert({ data: { tenantId: app.tenantId, alertId: id } });
      setIgnored((prev) => prev.filter((i) => i.alert_id !== id));
      toast.success("Alerta reativado.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível reativar o alerta.");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Saúde do CRM"
        sub="Auditoria automática por segmento, com alertas ignorados persistentes e relatório interpretado por IA."
        children={
          <Button size="sm" onClick={() => void runAiAudit()} disabled={aiBusy || activeAlerts.length === 0}>
            {aiBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            {aiBusy ? "Audindo…" : "Auditar com IA"}
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><ShieldAlert className="size-4 text-rose-500" /> Críticos</div>
          <div className="mt-2 text-2xl font-bold text-foreground">{counts.critical}</div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><AlertTriangle className="size-4 text-amber-500" /> Atenções</div>
          <div className="mt-2 text-2xl font-bold text-foreground">{counts.warning}</div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><Info className="size-4 text-blue-500" /> Info</div>
          <div className="mt-2 text-2xl font-bold text-foreground">{counts.info}</div>
        </div>
      </div>

      <section className="rounded-xl border bg-card p-4">
        <h2 className="text-sm font-bold text-foreground">Segmentos da auditoria</h2>
        <p className="mt-1 text-[10px] text-muted-foreground">Cada segmento possui indicadores, alertas e status próprios. Problemas repetidos são contados uma única vez.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <button
            onClick={() => setSegment("all")}
            className={`rounded-lg border p-3 text-left transition-colors ${segment === "all" ? "border-primary/50 bg-primary/10" : "bg-background"}`}
          >
            <p className="text-xs font-bold text-foreground">Todos os segmentos</p>
            <p className="mt-1 text-[10px] text-muted-foreground">{activeAlerts.length} alertas ativos</p>
          </button>
          {AUDIT_SEGMENTS.map((s) => (
            <button
              key={s.id}
              onClick={() => setSegment(s.id)}
              className={`rounded-lg border p-3 text-left transition-colors ${segment === s.id ? "border-primary/50 bg-primary/10" : "bg-background"}`}
            >
              <p className="text-xs font-bold text-foreground">{s.label}</p>
              <p className="mt-1 text-[10px] text-muted-foreground">{s.description}</p>
              <p className="mt-1 text-[11px] font-bold text-primary">{segmentCounts[s.id] ?? 0} alerta(s)</p>
            </button>
          ))}
        </div>
      </section>

      {aiReport && (
        <section className="rounded-xl border bg-card p-4">
          <h2 className="text-sm font-bold text-foreground">Relatório gerado por IA</h2>
          <div className="mt-3 whitespace-pre-wrap text-xs text-foreground leading-relaxed">{aiReport}</div>
        </section>
      )}

      {ignored.length > 0 && (
        <section className="rounded-xl border bg-card p-4">
          <h2 className="text-sm font-bold text-foreground">Alertas ignorados ({ignored.length})</h2>
          <div className="mt-3 divide-y divide-border/60">
            {ignored.map((i) => (
              <div key={i.alert_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-foreground break-all">{i.alert_id}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {i.reason ? `Motivo: ${i.reason}` : "Sem motivo"} · {new Date(i.created_at).toLocaleString("pt-BR")}
                    {resolvedIgnored.some((r) => r.alert_id === i.alert_id) && " · problema resolvido"}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => void doReactivate(i.alert_id)} className="gap-1.5">
                  <RotateCcw className="size-3.5" /> Reativar
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <h2 className="text-sm font-bold text-foreground">Alertas detectados</h2>
          <div className="flex flex-wrap gap-1.5">
            {(["all", "critical", "warning", "info"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSeverityFilter(s)}
                className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                  severityFilter === s ? "border-primary/50 bg-primary/10 text-primary" : "bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                {s === "all" ? "Todos" : SEV_META[s].label}
              </button>
            ))}
          </div>
        </div>
        <div className="divide-y divide-border/60">
          {filtered.length === 0 && <div className="p-8 text-center text-xs text-muted-foreground">Nenhum alerta no filtro selecionado. 🎉</div>}
          {filtered.map((a) => (
            <div key={a.id} className="flex items-start gap-3 p-4">
              <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border ${SEV_META[a.severity].className}`}>
                {a.severity === "critical" ? <ShieldAlert className="size-4" /> : a.severity === "warning" ? <AlertTriangle className="size-4" /> : <Info className="size-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-bold text-foreground">{a.title}</p>
                  <span className={`rounded-full border px-1.5 py-0.2 text-[9px] font-bold uppercase tracking-wide ${SEV_META[a.severity].className}`}>{SEV_META[a.severity].label}</span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed break-words">{a.detail}</p>
                {a.company && <p className="mt-0.5 text-[10px] text-muted-foreground">Empresa: {a.company}</p>}
                {a.suggestedAction && <p className="mt-1 text-[10px] text-primary font-medium">Sugestão: {a.suggestedAction}</p>}
              </div>
              <div className="flex shrink-0 flex-col gap-1">
                <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-emerald-600" title="Marcar como resolvido (ignorar)" onClick={() => void doIgnore(a)}>
                  <CheckCircle2 className="size-4" />
                </Button>
                <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" title="Reexecutar auditoria" onClick={() => void runAiAudit()} disabled={aiBusy}>
                  <RefreshCw className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
