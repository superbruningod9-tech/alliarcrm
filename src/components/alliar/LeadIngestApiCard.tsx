import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Link2, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/lib/store";
import {
  createTenantApiKey,
  listLeadIngestLogs,
  listTenantApiKeys,
  revokeTenantApiKey,
} from "@/lib/lead-ingest.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function fmtDate(v?: string | null) {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("pt-BR");
}

export function LeadIngestApiCard() {
  const { tenantId, isAdmin } = useApp();
  const qc = useQueryClient();
  const [name, setName] = useState("n8n Prospecção");
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const endpoint = useMemo(() => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://SEU-DOMINIO";
    return `${origin}/api/public/leads/ingest`;
  }, []);

  const keysQuery = useQuery({
    queryKey: ["lead-ingest-keys", tenantId],
    enabled: !!tenantId && isAdmin,
    queryFn: () => listTenantApiKeys({ data: { tenantId: tenantId! } }),
  });

  const logsQuery = useQuery({
    queryKey: ["lead-ingest-logs", tenantId],
    enabled: !!tenantId && isAdmin,
    queryFn: () => listLeadIngestLogs({ data: { tenantId: tenantId!, limit: 15 } }),
  });

  const createMut = useMutation({
    mutationFn: () => createTenantApiKey({ data: { tenantId: tenantId!, name } }),
    onSuccess: (row: { secret: string }) => {
      setRevealedSecret(row.secret);
      setName("n8n Prospecção");
      void qc.invalidateQueries({ queryKey: ["lead-ingest-keys", tenantId] });
      toast.success("Chave criada. Copie agora: ela não será exibida novamente.");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Falha ao criar chave"),
  });

  const revokeMut = useMutation({
    mutationFn: (keyId: string) => revokeTenantApiKey({ data: { tenantId: tenantId!, keyId } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["lead-ingest-keys", tenantId] });
      toast.success("Chave revogada.");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Falha ao revogar"),
  });

  async function copy(text: string, label: string) {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    toast.success("Copiado!");
    setTimeout(() => setCopied(null), 1500);
  }

  if (!isAdmin || !tenantId) return null;

  const examplePayload = JSON.stringify(
    {
      source: "n8n_serper",
      leads: [
        {
          name: "Clínica Exemplo",
          phone: "(11) 99999-9999",
          email: "contato@exemplo.com.br",
          website: "https://exemplo.com.br",
          city: "São Paulo",
          neighborhood: "Moema",
          category: "clínica odontológica",
        },
      ],
    },
    null,
    2,
  );

  const curl = `curl -X POST "${endpoint}" \\
  -H "Authorization: Bearer SUA_CHAVE_ALK" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: lote-001" \\
  -d '${examplePayload.replace(/'/g, "'\\''")}'`;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border bg-card p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Link2 className="size-4 text-primary" /> API de Leads (n8n / Make / Zapier)
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Envie leads prospectados pelo seu n8n direto para o Alliar. A chave é por
              cliente/tenant, pode ser revogada, e os leads entram com dedupe por
              telefone/CNPJ/domínio.
            </p>
          </div>
          <span className="rounded-full border bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-600">
            POST seguro
          </span>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto]">
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="text-[11px] font-medium text-muted-foreground">Endpoint</div>
            <code className="mt-1 block break-all text-xs">{endpoint}</code>
          </div>
          <Button variant="outline" onClick={() => void copy(endpoint, "endpoint")}>
            {copied === "endpoint" ? (
              <Check className="mr-1.5 size-4" />
            ) : (
              <Copy className="mr-1.5 size-4" />
            )}{" "}
            Copiar
          </Button>
        </div>

        <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-800 dark:text-amber-200">
          <div className="flex items-center gap-2 font-medium">
            <ShieldAlert className="size-4" /> Créditos Serper / custos externos
          </div>
          <p className="mt-1">
            Se seu n8n usar Serper, a cobrança é da <strong>sua chave Serper</strong>. O Serper
            oferece créditos grátis iniciais e depois cobra por uso; quando os créditos acabam, as
            buscas falham. Configure alerta de saldo no painel do Serper e mantenha uma chave por
            cliente.
          </p>
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-[1fr_auto]">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome da chave (ex: n8n Prospecção)"
            maxLength={80}
          />
          <Button onClick={() => createMut.mutate()} disabled={createMut.isPending || !name.trim()}>
            <KeyRound className="mr-1.5 size-4" />{" "}
            {createMut.isPending ? "Gerando..." : "Gerar chave"}
          </Button>
        </div>

        {revealedSecret && (
          <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3">
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              Chave criada (copie agora — não será exibida novamente)
            </div>
            <div className="mt-2 flex gap-2">
              <code className="block flex-1 break-all rounded bg-background p-2 text-xs">
                {revealedSecret}
              </code>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void copy(revealedSecret, "secret")}
              >
                {copied === "secret" ? <Check className="size-4" /> : <Copy className="size-4" />}
              </Button>
            </div>
          </div>
        )}

        <div className="mt-5 space-y-2">
          <div className="text-xs font-medium text-muted-foreground">Chaves ativas</div>
          {(keysQuery.data ?? []).length === 0 ? (
            <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              Nenhuma chave criada.
            </div>
          ) : (
            <div className="space-y-2">
              {(keysQuery.data as Array<{id:string;name:string;key_prefix:string;scopes:string[];last_used_at?:string|null;revoked_at?:string|null;created_at:string}>).map((k) => (
                <div
                  key={k.id}
                  className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{k.name}</div>
                    <div className="text-xs text-muted-foreground">
                      <code>{k.key_prefix}...</code> · criada {fmtDate(k.created_at)} · último uso{" "}
                      {fmtDate(k.last_used_at)}
                    </div>
                  </div>
                  {k.revoked_at ? (
                    <span className="rounded-full bg-muted px-2 py-1 text-[11px]">Revogada</span>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-red-600"
                      onClick={() => revokeMut.mutate(k.id)}
                      disabled={revokeMut.isPending}
                    >
                      <Trash2 className="mr-1.5 size-3.5" /> Revogar
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="rounded-2xl border bg-card p-5">
        <h3 className="text-sm font-semibold">Exemplo para n8n (HTTP Request)</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Método POST, header <code>Authorization: Bearer alk_...</code>, JSON com{" "}
          <code>leads[]</code>. Use <code>Idempotency-Key</code> para evitar duplicar reenvios.
        </p>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-muted/30 p-3 text-[11px] leading-relaxed">
          {curl}
        </pre>
      </section>

      <section className="rounded-2xl border bg-card p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Últimos envios</h3>
          <Button size="sm" variant="ghost" onClick={() => void logsQuery.refetch()}>
            <RefreshCw className="size-4" />
          </Button>
        </div>
        <div className="mt-3 space-y-2">
          {(logsQuery.data ?? []).length === 0 ? (
            <div className="text-sm text-muted-foreground">Nenhum envio ainda.</div>
          ) : (
            (logsQuery.data as Array<{id:string;source:string;status:string;received_count:number;accepted_count:number;merged_count:number;rejected_count:number;errors:unknown;created_at:string}>).map((log) => (
              <div key={log.id} className="rounded-lg border p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{log.status}</span>
                  <span className="text-muted-foreground">{fmtDate(log.created_at)}</span>
                  <span className="text-muted-foreground">fonte: {log.source}</span>
                </div>
                <div className="mt-1 text-muted-foreground">
                  recebidos {log.received_count} · aceitos {log.accepted_count} · mesclados{" "}
                  {log.merged_count} · rejeitados {log.rejected_count}
                </div>
                {Array.isArray(log.errors) && log.errors.length > 0 && (
                  <pre className="mt-2 overflow-x-auto rounded bg-muted/30 p-2 text-[11px]">
                    {JSON.stringify(log.errors.slice(0, 5), null, 2)}
                  </pre>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
