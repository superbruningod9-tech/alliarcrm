import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Download, RefreshCw, Search, Upload } from "lucide-react";
import { useApp } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { type B2BRow, parseB2BCsv, exportB2BCsv, normalizeDomain, b2bRow } from "@/lib/b2b";
import {
  getB2BJobs,
  getB2BMetrics,
  getB2BStatus,
  importB2BRows,
  runB2BEnrichment,
} from "@/lib/b2b.functions";
import { PageHeader } from "./Shell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
const labels: Record<string, string> = {
  queued: "Enfileirada",
  processing: "Processando",
  completed: "Concluída",
  failed: "Falhou",
};
export function B2BDashboard({ embedded = false }: { embedded?: boolean } = {}) {
  const { tenantId, isAdmin, refresh } = useApp();
  const { user } = useAuth();
  const query = useQueryClient();
  const [domains, setDomains] = useState("");
  const [rows, setRows] = useState<B2BRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const enabled = !!tenantId && isAdmin;
  const jobs = useQuery({
    queryKey: ["b2b-jobs", user?.id, tenantId, page],
    enabled,
    queryFn: () => getB2BJobs({ data: { tenantId: tenantId ?? "", page, size: 10 } }),
  });
  const metrics = useQuery({
    queryKey: ["b2b-metrics", user?.id, tenantId],
    enabled,
    queryFn: () => getB2BMetrics({ data: { tenantId: tenantId ?? "" } }),
  });
  const status = useQuery({
    queryKey: ["b2b-connection", user?.id, tenantId],
    enabled,
    queryFn: () => getB2BStatus({ data: { tenantId: tenantId ?? "" } }),
  });
  const connected = status.data?.some((c) => c.provider === "apollo");
  async function reload() {
    await Promise.all([
      query.invalidateQueries({ queryKey: ["b2b-jobs"] }),
      query.invalidateQueries({ queryKey: ["b2b-metrics"] }),
    ]);
  }
  async function enrich() {
    if (!tenantId) return;
    setBusy(true);
    try {
      const values = [
        ...new Set(
          domains
            .split(/[\s,;]+/)
            .filter(Boolean)
            .map(normalizeDomain),
        ),
      ];
      const result = await runB2BEnrichment({
        data: { tenantId, domains: values, provider: "apollo" },
      });
      setRows(result.rows);
      toast.success(`${result.rows.length} empresas retornadas pelo Apollo.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Consulta falhou");
    } finally {
      setBusy(false);
      await reload();
    }
  }
  async function importRows() {
    if (!tenantId) return;
    setBusy(true);
    try {
      const result = await importB2BRows({ data: { tenantId, rows } });
      toast.success(`${result.imported} importadas; ${result.skipped} já estavam no funil.`);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Importação falhou");
    } finally {
      setBusy(false);
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([exportB2BCsv(rows)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "alliar-empresas.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  if (!isAdmin)
    return (
      <div className="mx-auto max-w-4xl">
        <PageHeader title="B2B Enrichment" />
        <p className="text-muted-foreground">Acesso restrito aos administradores da empresa.</p>
      </div>
    );
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      {!embedded && (
        <PageHeader title="B2B Enrichment">
          <Button asChild variant="outline">
            <Link to="/integracoes">Sua conexão</Link>
          </Button>
        </PageHeader>
      )}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {Object.entries(labels).map(([key, label]) => (
          <div key={key} className="border-b py-3">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-2xl font-semibold">
              {metrics.error ? "Indisponível" : (metrics.data?.[key] ?? "—")}
            </p>
          </div>
        ))}
      </div>
      <section className="space-y-4">
        <h2 className="font-semibold">Empresas por domínio</h2>
        <div className="flex flex-wrap gap-3 text-sm">
          <span>Apollo · {connected ? "Sua conta conectada" : "Sua conta não conectada"}</span>
          {!connected && (
            <Link to="/integracoes" className="text-primary underline">
              Conectar sua conta
            </Link>
          )}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void enrich();
          }}
          className="space-y-3"
        >
          <Textarea
            aria-label="Domínios das empresas"
            placeholder="empresa.com.br"
            value={domains}
            onChange={(e) => setDomains(e.target.value)}
            maxLength={3000}
            required
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={busy || !connected || !tenantId}>
              <Search className="size-4" />
              {busy ? "Aguarde…" : "Enriquecer empresas"}
            </Button>
            <span className="text-xs text-muted-foreground">
              Até 10 domínios por consulta · créditos da sua conta Apollo
            </span>
          </div>
        </form>
      </section>
      <section className="space-y-4 border-t pt-6">
        <h2 className="font-semibold">Importar CSV</h2>
        <Input
          type="file"
          accept=".csv,text/csv"
          aria-label="Importar CSV B2B"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const input = e.target;
            try {
              if (file.size > 1024 * 1024) throw Error("Arquivo acima de 1 MB.");
              setRows(parseB2BCsv(await file.text()));
              toast.success("CSV validado. Revise as empresas antes de importar.");
            } catch (error) {
              setRows([]);
              toast.error(error instanceof Error ? error.message : "CSV inválido");
            }
            input.value = "";
          }}
        />
        <p className="text-xs text-muted-foreground">
          Até 100 linhas · nome, empresa, domínio, e-mail, telefone · nome obrigatório
        </p>
      </section>
      {rows.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">Empresas ({rows.length})</h2>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={download}>
                <Download className="size-4" />
                Exportar CSV
              </Button>
              <Button disabled={busy} onClick={() => void importRows()}>
                <Upload className="size-4" />
                Importar para o funil
              </Button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="py-3">Nome</th>
                  <th>Domínio</th>
                  <th>E-mail</th>
                  <th>Telefone</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i} className="border-b">
                    <td className="py-3 pr-4">{row.name}</td>
                    <td className="pr-4">{row.domain || "—"}</td>
                    <td className="pr-4">{row.email || "—"}</td>
                    <td>{row.phone || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="space-y-3 border-t pt-6">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Suas consultas</h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Atualizar consultas"
            title="Atualizar consultas"
            onClick={() => void reload()}
          >
            <RefreshCw className="size-4" />
          </Button>
        </div>
        {jobs.isLoading ? (
          <p>Carregando…</p>
        ) : jobs.error ? (
          <p role="alert" className="text-destructive">
            Não foi possível carregar as consultas.
          </p>
        ) : !jobs.data?.jobs.length ? (
          <p className="text-sm text-muted-foreground">Nenhuma consulta nesta página.</p>
        ) : (
          jobs.data.jobs.map((job) => (
            <div
              key={job.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm"
            >
              <div className="min-w-0 space-y-1">
                <p>
                  {labels[job.status]} · {new Date(job.created_at).toLocaleString("pt-BR")}
                </p>
                <p className="break-all text-xs text-muted-foreground">
                  {Array.isArray(job.domains) ? job.domains.join(", ") : ""}
                </p>
                {job.error && <p className="break-words text-xs text-destructive">{job.error}</p>}
              </div>
              {job.status === "completed" && (
                <Button
                  variant="outline"
                  onClick={() =>
                    setRows(
                      Array.isArray(job.results)
                        ? job.results.flatMap((r) => {
                            const parsed = b2bRow.safeParse(r);
                            return parsed.success ? [parsed.data] : [];
                          })
                        : [],
                    )
                  }
                >
                  Ver empresas
                </Button>
              )}
            </div>
          ))
        )}
        <div className="flex items-center justify-end gap-3">
          <span className="text-xs text-muted-foreground">
            Página {page} · {jobs.data?.total ?? 0} consultas
          </span>
          <Button
            variant="outline"
            size="icon"
            title="Página anterior"
            aria-label="Página anterior"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon"
            title="Próxima página"
            aria-label="Próxima página"
            disabled={page * 10 >= (jobs.data?.total ?? 0)}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      </section>
      <section className="space-y-3 border-t pt-6">
        <h2 className="font-semibold">Webhooks B2B</h2>
        <p className="text-sm text-muted-foreground">
          Nenhum webhook B2B cadastrado. O enriquecimento de empresas Apollo retorna pela consulta.
        </p>
        <p className="text-xs text-muted-foreground">
          E-mails pessoais, WhatsApp confirmado, CNPJ e sócios não são fornecidos por esta consulta.
        </p>
      </section>
    </div>
  );
}
