import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useApp } from "@/lib/store";
import { brl } from "@/lib/pix";
import { seo } from "@/lib/seo";
import { PageHeader } from "@/components/alliar/Shell";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  HardDrive,
  Loader2,
  Printer,
  Search,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { uploadToDrive } from "@/lib/drive.functions";

type ProposalStatus = "rascunho" | "enviada" | "aceita" | "recusada" | "expirada";

const STATUS_META: Record<ProposalStatus, { label: string; badgeClass: string }> = {
  rascunho: {
    label: "Rascunho",
    badgeClass: "bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20",
  },
  enviada: {
    label: "Enviada",
    badgeClass: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
  },
  aceita: {
    label: "Aceita",
    badgeClass: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  },
  recusada: {
    label: "Recusada",
    badgeClass: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
  },
  expirada: {
    label: "Expirada",
    badgeClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  },
};

function normalizeStatus(status?: string | null): ProposalStatus {
  const s = (status || "enviada").toLowerCase();
  if (s === "rascunho" || s === "enviada" || s === "aceita" || s === "recusada" || s === "expirada") {
    return s;
  }
  if (s === "aprovada" || s === "paga" || s === "ganha") return "aceita";
  return "enviada";
}

function DriveButton({ name, content }: { name: string; content: string }) {
  const app = useApp();
  const up = useServerFn(uploadToDrive);
  const [busy, setBusy] = useState(false);

  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={busy || !app.tenantId}
      className="h-8 text-xs"
      onClick={async () => {
        setBusy(true);
        try {
          const r = await up({ data: { tenantId: app.tenantId!, name, content } });
          if (r.error) toast.error(r.error);
          else {
            toast.success(`Salvo no Drive ${r.account}`, {
              action: { label: "Abrir", onClick: () => window.open(r.link, "_blank") },
            });
          }
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Falha ao enviar");
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <HardDrive className="mr-1 size-3.5" />}
      Drive
    </Button>
  );
}

function printProposalHtml(params: {
  clientName: string;
  companyName?: string;
  base: number;
  discount: number;
  total: number;
  statusLabel: string;
  dateStr: string;
  sellerName: string;
}) {
  const win = window.open("", "_blank", "width=760,height=900");
  if (!win) {
    toast.error("Permita pop-ups para imprimir ou salvar a proposta em PDF.");
    return;
  }
  const safe = (v: string) =>
    v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  win.document.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Proposta Comercial - ${safe(params.clientName)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 40px; line-height: 1.5; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 24px; }
    .title { font-size: 22px; font-weight: 700; margin: 0; }
    .meta { font-size: 13px; color: #475569; margin-top: 4px; }
    .box { border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; margin-bottom: 20px; }
    .row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #f1f5f9; font-size: 14px; }
    .row.total { border-bottom: none; font-size: 18px; font-weight: 700; padding-top: 14px; color: #0f172a; }
    .footer { margin-top: 36px; font-size: 12px; color: #64748b; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">Proposta Comercial</h1>
      <p class="meta">Emitida em ${safe(params.dateStr)} • Status: ${safe(params.statusLabel)}</p>
    </div>
    <div class="meta" style="text-align:right">
      <strong>Consultor responsável</strong><br/>
      ${safe(params.sellerName)}
    </div>
  </div>
  <div class="box">
    <div class="row"><span>Cliente</span><strong>${safe(params.clientName)}</strong></div>
    ${params.companyName ? `<div class="row"><span>Empresa</span><span>${safe(params.companyName)}</span></div>` : ""}
    <div class="row"><span>Valor base</span><span>${safe(brl(params.base))}</span></div>
    <div class="row"><span>Desconto aplicado</span><span>${params.discount}%</span></div>
    <div class="row total"><span>Total da Proposta</span><span>${safe(brl(params.total))}</span></div>
  </div>
  <div class="footer">
    Documento gerado via Alliar CRM. Utilize Ctrl+P / Imprimir para salvar em PDF.
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
  win.document.close();
}

export const Route = createFileRoute("/_authenticated/propostas")({
  head: () => seo("Propostas", "Consulte as propostas salvas e os valores negociados da sua empresa."),
  component: Proposals,
});

function Proposals() {
  const app = useApp();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"todas" | ProposalStatus>("todas");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["proposals", app.tenantId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("proposals")
        .select("*")
        .eq("tenant_id", app.tenantId ?? "")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw error;
      return data;
    },
  });

  const enriched = useMemo(() => {
    return (query.data ?? []).map((p) => {
      const lead = app.leads.find((l) => l.id === p.lead_id);
      const status = normalizeStatus(p.status);
      return {
        ...p,
        lead,
        clientName: lead?.name ?? "Negócio",
        companyName: lead?.company ?? "",
        normalizedStatus: status,
      };
    });
  }, [query.data, app.leads]);

  const metrics = useMemo(() => {
    const totalCount = enriched.length;
    const openValue = enriched
      .filter((p) => p.normalizedStatus === "enviada" || p.normalizedStatus === "rascunho")
      .reduce((sum, p) => sum + (p.total ?? 0), 0);
    const accepted = enriched.filter((p) => p.normalizedStatus === "aceita");
    const acceptedValue = accepted.reduce((sum, p) => sum + (p.total ?? 0), 0);
    const approvalRate = totalCount > 0 ? Math.round((accepted.length / totalCount) * 100) : 0;
    return { totalCount, openValue, acceptedCount: accepted.length, acceptedValue, approvalRate };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter((p) => {
      if (statusFilter !== "todas" && p.normalizedStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        p.clientName.toLowerCase().includes(q) ||
        p.companyName.toLowerCase().includes(q)
      );
    });
  }, [enriched, search, statusFilter]);

  async function handleStatusChange(proposalId: string, leadId: string, newStatus: ProposalStatus) {
    setUpdatingId(proposalId);
    try {
      const { error } = await supabase
        .from("proposals")
        .update({ status: newStatus })
        .eq("id", proposalId);
      if (error) throw error;

      const label = STATUS_META[newStatus].label;
      if (leadId) {
        await app.addEvent(leadId, {
          kind: "proposta",
          text: `Status da proposta atualizado para "${label}".`,
        });
      }
      toast.success(`Proposta marcada como ${label}.`);
      await queryClient.invalidateQueries({ queryKey: ["proposals", app.tenantId] });
    } catch {
      toast.error("Não foi possível atualizar o status da proposta.");
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Propostas Comerciais"
        sub="Acompanhe status, valores negociados, exporte em PDF ou envie para o Google Drive."
      />

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border bg-card p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Total de Propostas</span>
            <FileText className="size-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-bold">{metrics.totalCount}</p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Em Aberto / Enviadas</span>
            <Clock className="size-4 text-blue-500" />
          </div>
          <p className="mt-2 text-2xl font-bold">{brl(metrics.openValue)}</p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Propostas Aceitas</span>
            <CheckCircle2 className="size-4 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-bold">{brl(metrics.acceptedValue)}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">{metrics.acceptedCount} fechada(s)</p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Taxa de Aprovação</span>
            <TrendingUp className="size-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-bold">{metrics.approvalRate}%</p>
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por cliente ou empresa..."
            className="pl-9 h-9 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(["todas", "rascunho", "enviada", "aceita", "recusada", "expirada"] as const).map((st) => {
            const active = statusFilter === st;
            const label = st === "todas" ? "Todas" : STATUS_META[st].label;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground hover:text-foreground border-border"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Lista / Tabela */}
      {query.isPending ? (
        <p className="text-sm text-muted-foreground">Carregando propostas…</p>
      ) : query.error ? (
        <p role="alert" className="text-sm text-rose-500">
          Não foi possível carregar as propostas.
        </p>
      ) : !filtered.length ? (
        <div className="rounded-2xl border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground">
            {enriched.length === 0
              ? "Nenhuma proposta salva. Abra um negócio para criar uma proposta."
              : "Nenhuma proposta corresponde aos filtros selecionados."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-2xs">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-xs uppercase tracking-wider text-muted-foreground bg-muted/30">
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">Valor base</th>
                <th className="py-3 px-3">Desconto</th>
                <th className="py-3 px-3">Total</th>
                <th className="py-3 px-3">Data</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const dateStr = new Date(p.created_at).toLocaleDateString("pt-BR");
                const meta = STATUS_META[p.normalizedStatus];
                const total = p.total ?? 0;

                return (
                  <tr key={p.id} className="border-b last:border-b-0 hover:bg-muted/20 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-foreground">{p.clientName}</div>
                      {p.companyName && (
                        <div className="text-xs text-muted-foreground">{p.companyName}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-3">
                      <select
                        aria-label={`Status da proposta de ${p.clientName}`}
                        value={p.normalizedStatus}
                        disabled={updatingId === p.id}
                        onChange={(e) =>
                          void handleStatusChange(p.id, p.lead_id, e.target.value as ProposalStatus)
                        }
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium bg-background cursor-pointer ${meta.badgeClass}`}
                      >
                        {(Object.keys(STATUS_META) as ProposalStatus[]).map((key) => (
                          <option key={key} value={key} className="text-foreground bg-background">
                            {STATUS_META[key].label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3.5 px-3">{brl(p.base)}</td>
                    <td className="py-3.5 px-3">{p.discount}%</td>
                    <td className="py-3.5 px-3 font-semibold">{brl(total)}</td>
                    <td className="py-3.5 px-3 text-muted-foreground">{dateStr}</td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {p.lead && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs gap-1"
                            onClick={() => app.select(p.lead_id)}
                          >
                            <ExternalLink className="size-3.5" /> Ficha
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs gap-1"
                          onClick={() =>
                            printProposalHtml({
                              clientName: p.clientName,
                              companyName: p.companyName,
                              base: p.base,
                              discount: p.discount,
                              total,
                              statusLabel: meta.label,
                              dateStr,
                              sellerName: app.userName,
                            })
                          }
                        >
                          <Printer className="size-3.5" /> PDF
                        </Button>
                        <DriveButton
                          name={`Proposta - ${p.clientName} - ${dateStr.replace(/\//g, "-")}.txt`}
                          content={`PROPOSTA COMERCIAL\n\nCliente: ${p.clientName}\nStatus: ${meta.label}\nValor base: ${brl(p.base)}\nDesconto: ${p.discount}%\nTotal: ${brl(total)}\nData: ${dateStr}\n`}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
