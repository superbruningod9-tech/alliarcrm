import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Download, RefreshCw, Search, Upload } from 'lucide-react';
import { useApp } from '@/lib/store';
import { useAuth } from '@/lib/auth';
import {
  type B2BCompany,
  type B2BCsvIssue,
  b2bCompany,
  parseB2BCsvReport,
  exportB2BCsv,
  normalizeDomain,
} from '@/lib/b2b';
import {
  getB2BJobs, getB2BMetrics, getB2BStatus, importB2BRows, runB2BEnrichment,
  retryB2BJob, cancelB2BJob, deleteB2BJob,
  issueB2BApiKey, listB2BApiKeys, revokeB2BApiKey,
  listB2BWebhooks, createB2BWebhook, deleteB2BWebhook,
  exportB2BTenantData, purgeB2BTenantData,
  saveOptionalB2BProviderFn, removeOptionalB2BProviderFn,
} from '@/lib/b2b.functions';
import { PageHeader } from './Shell';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';

const labels: Record<string, string> = {
  queued: 'Enfileirada',
  processing: 'Processando',
  completed: 'Concluída',
  failed: 'Falhou',
};

function downloadCsv(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function B2BDashboard({ embedded = false }: { embedded?: boolean } = {}) {
  const { tenantId, isAdmin, refresh } = useApp();
  const { user } = useAuth();
  const query = useQueryClient();
  const [domains, setDomains] = useState('');
  const [rows, setRows] = useState<B2BCompany[]>([]);
  const [icp, setIcp] = useState<Record<string, { score: number; band: string }>>({});
  const [issues, setIssues] = useState<B2BCsvIssue[]>([]);
  const [report, setReport] = useState<{ total: number; invalid: number; duplicates: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [newApiKey, setNewApiKey] = useState<string | null>(null);
  const [apiKeyName, setApiKeyName] = useState('Integração externa');
  const [optionalKeys, setOptionalKeys] = useState<Record<string, string>>({});
  const enabled = !!tenantId && isAdmin;

  const jobs = useQuery({
    queryKey: ['b2b-jobs', user?.id, tenantId, page],
    enabled,
    queryFn: () => getB2BJobs({ data: { tenantId: tenantId ?? '', page, size: 10 } }),
    refetchInterval: (query) => {
      const data = query.state.data as { jobs?: { status: string }[] } | undefined;
      return data?.jobs?.some((job) => job.status === 'queued' || job.status === 'processing') ? 3000 : false;
    },
  });
  const metrics = useQuery({
    queryKey: ['b2b-metrics', user?.id, tenantId],
    enabled,
    queryFn: () => getB2BMetrics({ data: { tenantId: tenantId ?? '' } }),
  });
  const status = useQuery({
    queryKey: ['b2b-connection', user?.id, tenantId],
    enabled,
    queryFn: () => getB2BStatus({ data: { tenantId: tenantId ?? '' } }),
  });
  const connected = status.data?.some((c) => c.provider === 'apollo');

  async function reload() {
    await Promise.all([
      query.invalidateQueries({ queryKey: ['b2b-jobs'] }),
      query.invalidateQueries({ queryKey: ['b2b-metrics'] }),
    ]);
  }

  async function enrich() {
    if (!tenantId) return;
    setBusy(true);
    try {
      const values = [...new Set(domains.split(/[\s,;]+/).filter(Boolean).map(normalizeDomain))];
      const result = await runB2BEnrichment({ data: { tenantId, domains: values, provider: 'apollo' } });
      if (result.status === 'queued') {
        toast.info('Consulta enfileirada. Os resultados aparecem aqui em instantes.');
      } else if (result.reused) {
        setRows(result.rows);
        setIcp(Object.fromEntries(result.icp.map((entry: { domain: string; score: number; band: string }) => [entry.domain, entry])));
        toast.success(`${result.rows.length} empresas reaproveitadas de uma consulta recente (sem novos créditos).`);
      } else {
        setRows(result.rows);
        setIcp(Object.fromEntries(result.icp.map((entry: { domain: string; score: number; band: string }) => [entry.domain, entry])));
        const cache = result.cacheHits > 0 ? ` · ${result.cacheHits} do cache, sem custo` : '';
        const known = result.existing.length > 0 ? ` · ${result.existing.length} já conhecidas` : '';
        const providers = result.providers.length > 1 ? ` · fontes: ${result.providers.join(' + ')}` : '';
        toast.success(`${result.rows.length} empresas retornadas${cache}${known}${providers}.`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Consulta falhou');
    } finally {
      setBusy(false);
      await reload();
    }
  }

  async function runJobAction(action: 'retry' | 'cancel' | 'delete', jobId: string) {
    if (!tenantId) return;
    setBusy(true);
    try {
      if (action === 'retry') await retryB2BJob({ data: { tenantId, jobId } });
      else if (action === 'cancel') await cancelB2BJob({ data: { tenantId, jobId } });
      else await deleteB2BJob({ data: { tenantId, jobId } });
      toast.success('Ação concluída.');
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Ação falhou');
    } finally {
      setBusy(false);
    }
  }
  async function saveOptional(provider: 'serper' | 'firecrawl') {
    if (!tenantId || !optionalKeys[provider]?.trim()) return;
    setBusy(true);
    try {
      await saveOptionalB2BProviderFn({
        data: { tenantId, provider, apiKey: optionalKeys[provider]!.trim() },
      });
      toast.success(`Chave ${provider} salva com criptografia no backend.`);
      setOptionalKeys((prev) => ({ ...prev, [provider]: '' }));
      await query.invalidateQueries({ queryKey: ['b2b-connection'] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar a chave.');
    } finally {
      setBusy(false);
    }
  }

  async function removeOptional(provider: 'serper' | 'firecrawl') {
    if (!tenantId) return;
    setBusy(true);
    try {
      await removeOptionalB2BProviderFn({ data: { tenantId, provider } });
      toast.success(`Conexão ${provider} removida.`);
      await query.invalidateQueries({ queryKey: ['b2b-connection'] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível remover a conexão.');
    } finally {
      setBusy(false);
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
      toast.error(e instanceof Error ? e.message : 'Importação falhou');
    } finally {
      setBusy(false);
    }
  }

  function download() {
    downloadCsv('alliar-empresas.csv', exportB2BCsv(rows));
  }

  function downloadIssues() {
    const header = 'linha,campo,severidade,mensagem';
    const body = issues.map((issue) =>
      [issue.line, issue.field ?? '', issue.severity, `"${issue.message.replace(/"/g, '""')}"`].join(',')
    );
    downloadCsv('alliar-csv-relatorio.csv', [header, ...body].join('\n'));
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-4xl">
        <PageHeader title="B2B Enrichment" />
        <p className="text-muted-foreground">Acesso restrito aos administradores da empresa.</p>
      </div>
    );
  }

  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      {!embedded && (
        <PageHeader title="B2B Enrichment">
          <Button asChild variant="outline">
            <Link to="/configuracoes">Sua conexão</Link>
          </Button>
        </PageHeader>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {Object.entries(labels).map(([key, label]) => (
          <div key={key} className="border-b py-3">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-2xl font-semibold">
              {metrics.error ? 'Indisponível' : metrics.data?.[key] ?? '—'}
            </p>
          </div>
        ))}
      </div>

      <section className="space-y-4">
        <h2 className="font-semibold">Empresas por domínio</h2>
        <div className="flex flex-wrap gap-3 text-sm">
          <span>Apollo · {connected ? 'Conta conectada' : 'Conta não conectada'}</span>
          {!connected && (
            <Link to="/configuracoes" className="text-primary underline">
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
              {busy ? 'Aguarde…' : 'Enriquecer empresas'}
            </Button>
            <span className="text-xs text-muted-foreground">
              Até 10 domínios por consulta · créditos da conta conectada · resultados recentes vêm do cache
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
              if (file.size > 1024 * 1024) throw Error('Arquivo acima de 1 MB.');
              const parsed = parseB2BCsvReport(await file.text());
              setRows(parsed.rows);
              setIssues(parsed.issues);
              setReport({ total: parsed.totalRows, invalid: parsed.invalidRows, duplicates: parsed.duplicateRows });
              if (parsed.validRows === 0) {
                toast.error('Nenhuma linha válida no CSV. Veja o relatório abaixo.');
              } else {
                toast.success(
                  `${parsed.validRows} válidas · ${parsed.invalidRows} com erro · ${parsed.duplicateRows} duplicadas. Revise antes de importar.`
                );
              }
            } catch (error) {
              setRows([]);
              setIssues([]);
              setReport(null);
              toast.error(error instanceof Error ? error.message : 'CSV inválido');
            }
            input.value = '';
          }}
        />
        <p className="text-xs text-muted-foreground">
          Até 100 linhas · nome, empresa, domínio, e-mail, telefone · linhas inválidas não bloqueiam as demais.
        </p>
        {issues.length > 0 && (
          <div className="space-y-2 rounded-md border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                Relatório: {errors.length} erro(s), {warnings.length} aviso(s)
              </p>
              <Button type="button" variant="outline" size="sm" onClick={downloadIssues}>
                <Download className="size-4" /> Baixar relatório
              </Button>
            </div>
            <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-muted-foreground">
              {issues.slice(0, 20).map((issue, i) => (
                <li key={i}>
                  Linha {issue.line}
                  {issue.field ? ` (${issue.field})` : ''}: {issue.message}
                </li>
              ))}
            </ul>
            {issues.length > 20 && (
              <p className="text-xs text-muted-foreground">+{issues.length - 20} itens no relatório completo.</p>
            )}
          </div>
        )}
      </section>

      {rows.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">
              Empresas ({rows.length})
              {report && (
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  de {report.total} linhas · {report.invalid} com erro · {report.duplicates} duplicadas
                </span>
              )}
            </h2>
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
                  <th>Setor</th>
                  <th>Funcionários</th>
                  <th>ICP</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => {
                  const score = row.domain ? icp[row.domain] : undefined;
                  return (
                    <tr key={i} className="border-b">
                      <td className="py-3 pr-4">{row.name}</td>
                      <td className="pr-4">{row.domain || '—'}</td>
                      <td className="pr-4">{row.email || '—'}</td>
                      <td>{row.phone || '—'}</td>
                      <td className="pr-4">{row.industry || '—'}</td>
                      <td>{row.employees ?? '—'}</td>
                      <td>
                        {score ? (
                          <span
                            title={score.band === 'hot' ? 'Alta aderência ao ICP' : score.band === 'warm' ? 'Aderência média' : 'Baixa aderência'}
                            className={
                              score.band === 'hot'
                                ? 'font-medium text-emerald-600'
                                : score.band === 'warm'
                                  ? 'text-amber-600'
                                  : 'text-muted-foreground'
                            }
                          >
                            {score.score}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="space-y-3 border-t pt-6">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Suas consultas</h2>
          <Button variant="ghost" size="icon" aria-label="Atualizar consultas" title="Atualizar consultas" onClick={() => void reload()}>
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
            <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm">
              <div className="min-w-0 space-y-1">
                <p>
                  {labels[job.status]} · {new Date(job.created_at).toLocaleString('pt-BR')}
                </p>
                <p className="break-all text-xs text-muted-foreground">
                  {Array.isArray(job.domains) ? job.domains.join(', ') : ''}
                </p>
                {job.error && <p className="break-words text-xs text-destructive">{job.error}</p>}
              </div>
              {job.status === 'completed' && (
                <Button
                  variant="outline"
                  onClick={() =>
                    setRows(
                      Array.isArray(job.results)
                        ? job.results.flatMap((r) => {
                            const parsed = b2bCompany.safeParse(r);
                            return parsed.success ? [parsed.data] : [];
                          })
                        : []
                    )
                  }
                >
                  Ver empresas
                </Button>
              )}
              {(job.status === 'failed' || job.status === 'completed') && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void runJobAction('retry', job.id)}>
                  Reexecutar
                </Button>
              )}
              {(job.status === 'queued' || job.status === 'processing') && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void runJobAction('cancel', job.id)}>
                  Cancelar
                </Button>
              )}
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void runJobAction('delete', job.id)}>
                Excluir
              </Button>
            </div>
          ))
        )}
        <div className="flex items-center justify-end gap-3">
          <span className="text-xs text-muted-foreground">
            Página {page} · {jobs.data?.total ?? 0} consultas
          </span>
          <Button variant="outline" size="icon" title="Página anterior" aria-label="Página anterior" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon" title="Próxima página" aria-label="Próxima página" disabled={page * 10 >= (jobs.data?.total ?? 0)} onClick={() => setPage((p) => p + 1)}>
            <ChevronRight />
          </Button>
        </div>
      </section>

      <section className="space-y-3 border-t pt-6">
        <h2 className="font-semibold">Governança e integrações</h2>
        <p className="text-sm text-muted-foreground">
          API keys para consumo externo, exportação de dados (LGPD) e retenção.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            aria-label="Nome da API key"
            value={apiKeyName}
            onChange={(e) => setApiKeyName(e.target.value)}
            className="max-w-xs"
          />
          <Button
            variant="outline"
            disabled={busy || !tenantId}
            onClick={async () => {
              if (!tenantId) return;
              setBusy(true);
              try {
                const result = await issueB2BApiKey({ data: { tenantId, name: apiKeyName } });
                setNewApiKey(result.key);
                toast.success('API key criada. Copie agora — ela não será exibida de novo.');
              } catch (e) {
                toast.error(e instanceof Error ? e.message : 'Falha ao criar API key');
              } finally {
                setBusy(false);
              }
            }}
          >
            Emitir API key
          </Button>
          <Button
            variant="outline"
            disabled={busy || !tenantId}
            onClick={async () => {
              if (!tenantId) return;
              setBusy(true);
              try {
                const bundle = await exportB2BTenantData({ data: { tenantId } });
                downloadCsv('alliar-b2b-export.json', JSON.stringify(bundle, null, 2));
                toast.success('Exportação concluída.');
              } catch (e) {
                toast.error(e instanceof Error ? e.message : 'Falha na exportação');
              } finally {
                setBusy(false);
              }
            }}
          >
            Exportar dados (LGPD)
          </Button>
          <Button
            variant="outline"
            disabled={busy || !tenantId}
            onClick={async () => {
              if (!tenantId) return;
              if (!confirm('Remover dados B2B com mais de 90 dias?')) return;
              setBusy(true);
              try {
                const result = await purgeB2BTenantData({ data: { tenantId, retentionDays: 90 } });
                toast.success(`Retenção aplicada: ${JSON.stringify(result.removed)}`);
                await reload();
              } catch (e) {
                toast.error(e instanceof Error ? e.message : 'Falha na retenção');
              } finally {
                setBusy(false);
              }
            }}
          >
            Aplicar retenção (90 dias)
          </Button>
        </div>
        {newApiKey && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
            <p className="font-medium">Nova API key (copie agora):</p>
            <code className="break-all">{newApiKey}</code>
            <p className="mt-1 text-xs text-muted-foreground">
              Use no header <code>X-B2B-API-Key</code> em <code>/api/public/b2b/*</code>.
            </p>
          </div>
        )}
      </section>

      <section className="space-y-4 border-t pt-6">
        <h2 className="font-semibold">Provedores pagos opcionais</h2>
        <p className="text-xs text-muted-foreground">
          A pesquisa B2B funciona 100% com fontes gratuitas. Serper e Firecrawl só são usados se você salvar a
          chave aqui e marcar a autorização explícita na aba de descoberta. As chaves ficam criptografadas no
          backend e nenhuma cobrança é feita sem autorização.
        </p>
        {(['serper', 'firecrawl'] as const).map((provider) => {
          const isConnected = Boolean(status.data?.some((c) => c.provider === provider));
          return (
            <div key={provider} className="flex flex-wrap items-center gap-2 border-b py-2 text-sm">
              <span className="w-24 font-medium capitalize">{provider}</span>
              <span className="text-xs text-muted-foreground">
                {isConnected ? 'Conectado' : 'Não conectado'}
              </span>
              <Input
                type="password"
                className="max-w-xs text-xs"
                aria-label={`Chave ${provider}`}
                placeholder="Cole sua chave de API"
                value={optionalKeys[provider] || ''}
                onChange={(e) =>
                  setOptionalKeys((prev) => ({ ...prev, [provider]: e.target.value }))
                }
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !tenantId || !optionalKeys[provider]?.trim()}
                onClick={() => void saveOptional(provider)}
              >
                Salvar
              </Button>
              {isConnected && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void removeOptional(provider)}>
                  Remover
                </Button>
              )}
            </div>
          );
        })}
      </section>

      <section className="space-y-3 border-t pt-6">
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
