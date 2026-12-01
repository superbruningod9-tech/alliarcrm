import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Database,
  Globe,
  Info,
  Key,
  RefreshCw,
  ShieldAlert,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/lib/store";
import {
  getB2BSourcesFn,
  setB2BSourceScopeFn,
  setB2BSourceStateFn,
} from "@/lib/b2b.functions";
import type { B2BSourceScope } from "@/lib/b2b-sources.server";
import type { B2BSourceInfo, B2BSourceStatus, SourceName } from "@/lib/discovery/types";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

const STATUS_LABEL: Record<B2BSourceStatus, { text: string; cls: string }> = {
  ativa: { text: "Ativa", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
  disponivel: { text: "Disponível", cls: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30" },
  desativada: { text: "Desativada", cls: "bg-muted text-muted-foreground border-border" },
  desativada_sem_chave: { text: "Sem chave", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30" },
  erro: { text: "Erro", cls: "bg-destructive/15 text-destructive border-destructive/30" },
  limite_atingido: { text: "Limite atingido", cls: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30" },
};

const COST_LABEL: Record<B2BSourceInfo["costTier"], string> = {
  gratuito: "Gratuito",
  freemium_chave: "Freemium (chave)",
  pago_chave: "Pago (chave)",
};

export function B2BSourcesPanel() {
  const { tenantId } = useApp();
  const queryClient = useQueryClient();
  const [busySource, setBusySource] = useState<SourceName | null>(null);
  const [pendingScope, setPendingScope] = useState<B2BSourceScope | null>(null);
  const [busyScope, setBusyScope] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const queryKey = ["b2b-sources", tenantId];
  const {
    data,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey,
    enabled: Boolean(tenantId),
    queryFn: () => getB2BSourcesFn({ data: { tenantId: tenantId ?? "" } }),
  });

  if (!tenantId) return null;

  const isAdmin = data?.isAdmin ?? false;
  const currentScope: B2BSourceScope = data?.scope ?? "organization";

  async function handleToggleSource(src: B2BSourceInfo, nextEnabled: boolean) {
    if (!tenantId) return;
    setActionError(null);
    setBusySource(src.id);
    try {
      const res = await setB2BSourceStateFn({
        data: {
          tenantId,
          sourceId: src.id,
          enabled: nextEnabled,
          authorized: nextEnabled ? true : src.authorized,
        },
      });
      if (!res.ok) {
        const msg = res.error || "Não foi possível atualizar o estado da fonte.";
        setActionError(msg);
        toast.error(msg);
      } else {
        toast.success(`${src.name}: ${nextEnabled ? "ativada" : "desativada"}.`);
        if (res.persistenceWarning) {
          toast.warning(res.persistenceWarning);
        }
      }
      await queryClient.invalidateQueries({ queryKey });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro ao atualizar fonte B2B.";
      setActionError(msg);
      toast.error(msg);
    } finally {
      setBusySource(null);
    }
  }

  async function confirmScopeChange() {
    if (!tenantId || !pendingScope) return;
    setActionError(null);
    setBusyScope(true);
    try {
      const res = await setB2BSourceScopeFn({
        data: { tenantId, scope: pendingScope },
      });
      if (!res.ok) {
        const msg = res.persistenceWarning || "Não foi possível salvar o escopo no Supabase.";
        setActionError(msg);
        toast.error(msg);
      } else {
        toast.success(
          pendingScope === "organization"
            ? "Escopo alterado para Compartilhado por organização."
            : "Escopo alterado para Individual por usuário."
        );
      }
      setPendingScope(null);
      await queryClient.invalidateQueries({ queryKey });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro ao alterar escopo.";
      setActionError(msg);
      toast.error(msg);
    } finally {
      setBusyScope(false);
    }
  }

  return (
    <section className="space-y-6 border-t pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Database className="h-5 w-5 text-primary" />
            Fontes de Descoberta e Enriquecimento B2B
          </h2>
          <p className="text-sm text-muted-foreground">
            Gerencie provedores gratuitos e opcionais de dados B2B, acompanhe telemetria e defina o escopo de configuração.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <RefreshCw className={cn("h-4 w-4 mr-1.5", isFetching && "animate-spin")} />
          Atualizar
        </Button>
      </div>

      {/* Aviso de migration pendente */}
      {data && !data.persistenceReady && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200 flex items-start gap-2.5"
        >
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">Persistência em banco pendente de migration</p>
            <p className="text-xs opacity-90 mt-0.5">
              {data.persistenceWarning ||
                "Aplique supabase/migrations/20261127_b2b_sources_persistence.sql no Supabase para persistir escopo e estados entre reinicializações."}
            </p>
          </div>
        </div>
      )}

      {/* Erro explícito de carregamento ou ação */}
      {(error || actionError) && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive flex items-start gap-2.5"
        >
          <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">Falha na operação</p>
            <p className="text-xs mt-0.5">
              {actionError || (error instanceof Error ? error.message : "Erro ao carregar fontes B2B.")}
            </p>
          </div>
        </div>
      )}

      {/* Escopo das configurações */}
      <div className="rounded-xl border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Escopo das configurações</h3>
            <p className="text-xs text-muted-foreground">
              Define se as fontes ativadas/desativadas valem para toda a empresa ou individualmente por vendedor.
            </p>
          </div>
          {data?.scopeUpdatedAt && (
            <span className="text-xs text-muted-foreground">
              Atualizado em {new Date(data.scopeUpdatedAt).toLocaleString("pt-BR")}
            </span>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={!isAdmin || busyScope}
            onClick={() => {
              if (currentScope !== "organization") setPendingScope("organization");
            }}
            className={cn(
              "text-left rounded-lg border p-3 transition-colors",
              currentScope === "organization"
                ? "border-primary bg-primary/5"
                : "border-border hover:bg-muted/40",
              (!isAdmin || busyScope) && "opacity-75 cursor-not-allowed"
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium flex items-center gap-1.5">
                <Building2 className="h-4 w-4 text-primary" />
                Compartilhado por organização
              </span>
              {currentScope === "organization" && (
                <CheckCircle2 className="h-4 w-4 text-primary" />
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Todas as fontes habilitadas e autorizações são compartilhadas entre os usuários do tenant. Apenas administradores alteram.
            </p>
          </button>

          <button
            type="button"
            disabled={!isAdmin || busyScope}
            onClick={() => {
              if (currentScope !== "individual") setPendingScope("individual");
            }}
            className={cn(
              "text-left rounded-lg border p-3 transition-colors",
              currentScope === "individual"
                ? "border-primary bg-primary/5"
                : "border-border hover:bg-muted/40",
              (!isAdmin || busyScope) && "opacity-75 cursor-not-allowed"
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium flex items-center gap-1.5">
                <User className="h-4 w-4 text-primary" />
                Individual por usuário
              </span>
              {currentScope === "individual" && (
                <CheckCircle2 className="h-4 w-4 text-primary" />
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Cada usuário gerencia suas próprias fontes B2B sem interferir nas configurações dos demais usuários.
            </p>
          </button>
        </div>

        {!isAdmin && (
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5" />
            Somente administradores podem alterar o escopo global da organização.
            {currentScope === "organization" &&
              " No modo compartilhado, apenas administradores alteram as fontes."}
          </p>
        )}

        {/* Confirmação explícita ao alternar modo */}
        {pendingScope && (
          <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 space-y-2.5">
            <p className="text-sm font-medium">
              Confirmar alteração para{" "}
              {pendingScope === "organization"
                ? "Compartilhado por organização"
                : "Individual por usuário"}
              ?
            </p>
            <p className="text-xs text-muted-foreground">
              As configurações já salvas no modo anterior serão preservadas no Supabase e não serão perdidas.{" "}
              {pendingScope === "organization"
                ? "Ao confirmar, todos os usuários da organização passarão a utilizar o estado compartilhado gerenciado pelos administradores."
                : "Ao confirmar, cada usuário passará a utilizar suas próprias configurações individuais (ou o padrão caso ainda não tenha personalizado)."}
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busyScope}
                onClick={() => void confirmScopeChange()}
              >
                {busyScope ? "Salvando..." : "Confirmar alteração"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyScope}
                onClick={() => setPendingScope(null)}
              >
                Cancelar
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Resumo de inteligência */}
      {data?.intelligence && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border bg-card p-3">
            <p className="text-xs text-muted-foreground">Fontes ativas/disponíveis</p>
            <p className="text-xl font-semibold mt-0.5">{data.intelligence.activeSourcesCount}</p>
          </div>
          <div className="rounded-lg border bg-card p-3">
            <p className="text-xs text-muted-foreground">Empresas descobertas (sessão)</p>
            <p className="text-xl font-semibold mt-0.5">{data.intelligence.totalCompaniesFound}</p>
            {data.intelligence.topDiscoverySource && (
              <p className="text-xs text-muted-foreground mt-0.5">
                Líder: {data.intelligence.topDiscoverySource.name}
              </p>
            )}
          </div>
          <div className="rounded-lg border bg-card p-3">
            <p className="text-xs text-muted-foreground">Campos enriquecidos (sessão)</p>
            <p className="text-xl font-semibold mt-0.5">{data.intelligence.totalFieldsEnriched}</p>
            {data.intelligence.topEnrichmentSource && (
              <p className="text-xs text-muted-foreground mt-0.5">
                Líder: {data.intelligence.topEnrichmentSource.name}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Lista de fontes */}
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando fontes B2B...</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {(data?.sources ?? []).map((src) => {
            const badge = STATUS_LABEL[src.status];
            const missingKey = src.requiresKey && src.id !== "apollo" && !src.hasKeyConfigured;
            const lockedByScope = currentScope === "organization" && !isAdmin;
            const toggleDisabled = busySource === src.id || missingKey || lockedByScope;

            return (
              <div
                key={src.id}
                className="rounded-xl border bg-card p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold flex items-center gap-1.5">
                        <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                        {src.name}
                      </h4>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span
                          className={cn(
                            "text-[11px] px-2 py-0.5 rounded-full border font-medium",
                            badge.cls
                          )}
                        >
                          {badge.text}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full border bg-muted/50 text-muted-foreground">
                          {COST_LABEL[src.costTier]}
                        </span>
                      </div>
                    </div>

                    <Switch
                      checked={src.enabled && !missingKey}
                      disabled={toggleDisabled}
                      aria-label={`Alternar ${src.name}`}
                      onCheckedChange={(checked) => void handleToggleSource(src, checked)}
                    />
                  </div>

                  <p className="text-xs text-muted-foreground">{src.description}</p>

                  {missingKey && src.howToGetKey && (
                    <div className="rounded-md bg-muted/60 p-2 text-[11px] text-muted-foreground flex items-start gap-1.5">
                      <Key className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600" />
                      <span>
                        <strong>{src.keyEnvVar}:</strong> {src.howToGetKey}
                      </span>
                    </div>
                  )}

                  {src.lastError && (
                    <p className="text-[11px] text-destructive">Último erro: {src.lastError}</p>
                  )}
                </div>

                <div className="border-t pt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    Empresas: <strong>{src.companiesFound}</strong> · Campos:{" "}
                    <strong>{src.fieldsEnriched}</strong> · Req:{" "}
                    <strong>{src.requestsCount}</strong> · Erros:{" "}
                    <strong>{src.errorCount}</strong>
                  </span>
                  <span>{src.rateLimitNote}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
