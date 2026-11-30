import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Flame,
  FlaskConical,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  MessageSquare,
  Plug,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Unplug,
  Wrench,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { seo } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { useApp } from "@/lib/store";
import { getWebhookUrl } from "@/lib/integrations";
import {
  clearGatewaySecret,
  getIntegrationEvent,
  getIntegrationsOverview,
  listIntegrationEvents,
  saveGatewaySecret,
  saveMetaPageIds,
  savePaymentFlags,
  testIntegrationConnection,
} from "@/lib/integrations/functions";
import { waStatus, waTestSend } from "@/lib/whatsapp.functions";
import { PageHeader } from "@/components/alliar/Shell";
import { B2BSettings } from "@/components/alliar/B2BSettings";
import { B2BDashboard } from "@/components/alliar/B2BDashboard";
import { DriveConnect } from "@/components/alliar/DriveConnect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/integracoes")({
  head: () =>
    seo(
      "Central de Integrações",
      "Central inteligente de conexões da Alliar: status real, configuração segura, webhooks e diagnóstico.",
    ),
  component: IntegracoesPage,
});

const GATEWAYS = [
  {
    id: "kiwify",
    name: "Kiwify",
    hint: "Token do webhook (HMAC-SHA1)",
    doc: "Painel Kiwify > Apps > Webhooks",
  },
  {
    id: "hotmart",
    name: "Hotmart",
    hint: "HOTTOK do webhook",
    doc: "Painel Hotmart > Ferramentas > Webhook",
  },
  {
    id: "asaas",
    name: "Asaas",
    hint: "Token de acesso do webhook",
    doc: "Asaas > Integrações > Webhooks",
  },
  {
    id: "stripe",
    name: "Stripe",
    hint: "Signing secret (whsec_...)",
    doc: "Stripe > Developers > Webhooks > Signing secret",
  },
  {
    id: "mercadopago",
    name: "Mercado Pago",
    hint: "Chave secreta do webhook",
    doc: "Mercado Pago > Notificações > Webhooks",
  },
] as const;

type GatewayId = (typeof GATEWAYS)[number]["id"];
type PaymentFlagKey = "autoMoveToGanho" | "autoOpenPortalProject" | "autoSendPortalMagicLink";
const PAYMENT_FLAGS: { key: PaymentFlagKey; label: string }[] = [
  { key: "autoMoveToGanho", label: 'Mover lead para "Ganho"' },
  { key: "autoOpenPortalProject", label: "Criar projeto no Pós-Venda" },
  { key: "autoSendPortalMagicLink", label: "Enviar link do portal por WhatsApp" },
];

interface ProviderSummary {
  provider: string;
  total: number;
  processed: number;
  errors: number;
  ignored: number;
  duplicates: number;
  lastAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
}

interface Overview {
  gateways: {
    id: string;
    configured: boolean;
    secretHint: string | null;
    lastTestedAt: string | null;
    lastTestOk: boolean | null;
  }[];
  meta: {
    appSecretConfigured: boolean;
    verifyTokenConfigured: boolean;
    pageAccessTokenConfigured: boolean;
    pageIds: string[];
    configured: boolean;
    lastTestedAt: string | null;
    lastTestOk: boolean | null;
  };
  payments: {
    autoMoveToGanho: boolean;
    autoOpenPortalProject: boolean;
    autoSendPortalMagicLink: boolean;
  };
  whatsapp: { configuredFromEnv: boolean };
  googleAds: { implemented: boolean; requires: string[] };
  drive: {
    personal: { email: string | null } | null;
    operational: { email: string | null } | null;
    configured: boolean;
  };
  encryptionReady: boolean;
  events24h: { total: number; errors: number; lastAt: string | null };
  providerSummaries: ProviderSummary[];
}

interface EventRow {
  id: string;
  provider: string;
  external_event_id: string;
  event_type: string;
  status: string;
  http_status: number | null;
  attempts: number;
  error: string | null;
  received_at: string;
  processed_at: string | null;
  payload?: unknown;
}

const EVENT_STATUS: Record<string, { label: string; className: string }> = {
  received: { label: "Recebido", className: "bg-sky-500/10 text-sky-600" },
  processed: { label: "Processado", className: "bg-emerald-500/10 text-emerald-600" },
  ignored: { label: "Ignorado", className: "bg-muted text-muted-foreground" },
  error: { label: "Erro", className: "bg-red-500/10 text-red-600" },
  duplicate: { label: "Duplicado", className: "bg-amber-500/10 text-amber-600" },
};
function eventStatusMeta(status: string) {
  return EVENT_STATUS[status] ?? EVENT_STATUS["received"]!;
}

function Pill({
  children,
  tone = "muted",
}: {
  children: React.ReactNode;
  tone?: "ok" | "warn" | "danger" | "muted";
}) {
  const tones: Record<string, string> = {
    ok: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
    warn: "bg-amber-500/10 text-amber-600 border-amber-500/20",
    danger: "bg-red-500/10 text-red-600 border-red-500/20",
    muted: "bg-muted text-muted-foreground border-border",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
        tones[tone] ?? tones["muted"],
      )}
    >
      {children}
    </span>
  );
}

function StatusDot({ ok, warn }: { ok: boolean; warn?: boolean }) {
  return (
    <span
      className={cn(
        "size-2 rounded-full",
        ok ? "bg-emerald-500" : warn ? "bg-amber-500" : "bg-muted-foreground/40",
      )}
    />
  );
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR");
}

function IntegracoesPage() {
  const { tenantId } = useApp();
  const tenant = tenantId || "";
  const overviewFn = useServerFn(getIntegrationsOverview);
  const listEventsFn = useServerFn(listIntegrationEvents);
  const eventFn = useServerFn(getIntegrationEvent);
  const saveSecretFn = useServerFn(saveGatewaySecret);
  const clearSecretFn = useServerFn(clearGatewaySecret);
  const saveFlagsFn = useServerFn(savePaymentFlags);
  const savePagesFn = useServerFn(saveMetaPageIds);
  const testFn = useServerFn(testIntegrationConnection);
  const statusFn = useServerFn(waStatus);
  const testWaFn = useServerFn(waTestSend);

  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedGateway, setSelectedGateway] = useState<GatewayId>("kiwify");
  const [secretInput, setSecretInput] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [pageIdsInput, setPageIdsInput] = useState("");
  const [wa, setWa] = useState<{
    connected: boolean;
    number: string | null;
    quality: string | null;
    error: string | null;
  } | null>(null);
  const [waPhone, setWaPhone] = useState("");
  const [waText, setWaText] = useState("Olá! Esta é uma mensagem de teste da Alliar.");
  const [waTesting, setWaTesting] = useState(false);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [filterProvider, setFilterProvider] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [search, setSearch] = useState("");
  const [activeEvent, setActiveEvent] = useState<EventRow | null>(null);

  const loadOverview = useCallback(async () => {
    if (!tenant) return;
    setLoading(true);
    try {
      const data = (await overviewFn({ data: { tenantId: tenant } })) as Overview;
      setOverview(data);
      setPageIdsInput((data.meta.pageIds ?? []).join(", "));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao carregar integrações");
    } finally {
      setLoading(false);
    }
  }, [overviewFn, tenant]);

  const loadEvents = useCallback(async () => {
    if (!tenant) return;
    setEventsLoading(true);
    try {
      const rows = (await listEventsFn({
        data: {
          tenantId: tenant,
          provider: filterProvider || undefined,
          status: filterStatus ? (filterStatus as EventRow["status"]) : undefined,
          search: search.trim() || undefined,
          limit: 100,
        },
      })) as EventRow[];
      setEvents(rows);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao carregar histórico");
    } finally {
      setEventsLoading(false);
    }
  }, [filterProvider, filterStatus, listEventsFn, search, tenant]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);
  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);
  useEffect(() => {
    void statusFn()
      .then((s) => setWa(s as typeof wa))
      .catch(() => setWa(null));
  }, [statusFn]);

  const configuredGateways = useMemo(
    () => overview?.gateways.filter((g) => g.configured).length ?? 0,
    [overview],
  );
  const summaryByProvider = useMemo(() => {
    const map = new Map<string, ProviderSummary>();
    for (const s of overview?.providerSummaries ?? []) map.set(s.provider, s);
    return map;
  }, [overview]);

  const dashboard = useMemo(() => {
    const gatewaysConfigured = configuredGateways;
    const metaOk = Boolean(overview?.meta.configured && (overview.meta.pageIds.length ?? 0) > 0);
    const waOk = Boolean(wa?.connected);
    const drivePersonalOk = Boolean(overview?.drive.personal);
    const driveOperationalOk = Boolean(overview?.drive.operational);
    const connected =
      gatewaysConfigured +
      (metaOk ? 1 : 0) +
      (waOk ? 1 : 0) +
      (drivePersonalOk ? 1 : 0) +
      (driveOperationalOk ? 1 : 0);
    const withError = (overview?.events24h.errors ?? 0) > 0 ? 1 : 0;
    const pending = 9 - connected; // 5 gateways + meta + whatsapp + drive pessoal + drive operacional
    return { connected, pending, withError, total: 10 }; // +google ads placeholder
  }, [configuredGateways, overview, wa]);

  const copy = (text: string, label: string) => {
    void navigator.clipboard.writeText(text);
    toast.success(`${label} copiado`);
  };

  const runTest = async (
    provider: "kiwify" | "hotmart" | "asaas" | "stripe" | "mercadopago" | "meta_ads",
  ) => {
    if (!tenant) return;
    setBusy(`test-${provider}`);
    try {
      const result = await testFn({ data: { tenantId: tenant, provider } });
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
      await loadOverview();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no teste");
    } finally {
      setBusy(null);
    }
  };

  const saveSecret = async () => {
    if (!tenant) return;
    if (secretInput.trim().length < 8) {
      toast.error("Informe o token completo do provedor");
      return;
    }
    setBusy("secret");
    try {
      await saveSecretFn({
        data: { tenantId: tenant, provider: selectedGateway, secret: secretInput.trim() },
      });
      setSecretInput("");
      await loadOverview();
      toast.success("Token salvo no servidor (cifrado)");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao salvar token");
    } finally {
      setBusy(null);
    }
  };

  const disconnectGateway = async (gateway: GatewayId) => {
    if (!tenant) return;
    if (
      !window.confirm(
        `Desconectar ${gateway.toUpperCase()}? O endpoint deixará de aceitar eventos até nova configuração.`,
      )
    )
      return;
    setBusy(`disconnect-${gateway}`);
    try {
      await clearSecretFn({ data: { tenantId: tenant, provider: gateway } });
      await loadOverview();
      toast.success("Credencial removida");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao remover credencial");
    } finally {
      setBusy(null);
    }
  };

  const saveFlags = async (partial: Partial<Overview["payments"]>) => {
    if (!tenant || !overview) return;
    const next = { ...overview.payments, ...partial };
    setOverview({ ...overview, payments: next });
    try {
      await saveFlagsFn({ data: { tenantId: tenant, ...next } });
      toast.success("Regras de automação atualizadas");
    } catch (error) {
      setOverview(overview);
      toast.error(error instanceof Error ? error.message : "Falha ao salvar regras");
    }
  };

  const savePages = async () => {
    if (!tenant) return;
    const pageIds = pageIdsInput
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    setBusy("pages");
    try {
      await savePagesFn({ data: { tenantId: tenant, pageIds } });
      await loadOverview();
      toast.success("Páginas do Meta vinculadas a esta empresa");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao salvar páginas");
    } finally {
      setBusy(null);
    }
  };

  const testWhatsApp = async () => {
    if (!tenant) return;
    setWaTesting(true);
    try {
      const result = await testWaFn({ data: { tenantId: tenant, phone: waPhone, text: waText } });
      if (result.ok)
        toast.success(
          `Mensagem aceita pelo provedor${result.messageId ? ` (id ${result.messageId})` : ""}.`,
        );
      else toast.error(result.error ?? "Falha no envio");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no envio");
    } finally {
      setWaTesting(false);
    }
  };

  const openEvent = async (row: EventRow) => {
    setActiveEvent(row);
    try {
      const full = (await eventFn({ data: { tenantId: tenant, eventId: row.id } })) as EventRow;
      setActiveEvent(full);
    } catch {
      /* mantém resumo */
    }
  };

  const currentGateway = GATEWAYS.find((g) => g.id === selectedGateway)!;
  const gatewayState = overview?.gateways.find((g) => g.id === selectedGateway);

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <PageHeader
        title="Central de Integrações"
        sub="Conexões reais, status verificado e configuração segura. Nada é exibido como ativo sem confirmação."
      >
        <Button variant="outline" size="sm" onClick={() => void loadOverview()} disabled={loading}>
          <RefreshCw className={cn("mr-1.5 size-3.5", loading && "animate-spin")} /> Atualizar
        </Button>
      </PageHeader>

      {/* Dashboard resumo */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          icon={<Plug className="size-4" />}
          label="Conectadas / prontas"
          value={String(dashboard.connected)}
          tone="ok"
          detail="Gateways, Meta ou WhatsApp com configuração válida"
        />
        <SummaryCard
          icon={<Clock className="size-4" />}
          label="Pendentes / não configuradas"
          value={String(Math.max(0, dashboard.pending))}
          tone="warn"
          detail="Aguardam credenciais, páginas ou aprovação"
        />
        <SummaryCard
          icon={<AlertTriangle className="size-4" />}
          label="Erros em 24h"
          value={String(overview?.events24h.errors ?? 0)}
          tone={overview?.events24h.errors ? "danger" : "muted"}
          detail={
            overview?.events24h.lastAt
              ? `Último evento: ${formatDate(overview.events24h.lastAt)}`
              : "Sem eventos recentes"
          }
        />
        <SummaryCard
          icon={<Activity className="size-4" />}
          label="Eventos em 24h"
          value={String(overview?.events24h.total ?? 0)}
          tone="muted"
          detail="Recebidos pelo backend neste tenant"
        />
      </div>

      {!overview?.encryptionReady && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <strong>Cofre de credenciais não configurado.</strong> Defina{" "}
            <code className="rounded bg-muted px-1">INTEGRATION_ENCRYPTION_SECRET</code> (base64 de
            32 bytes) no servidor para salvar tokens.
            <span className="mt-1 block text-[11px] opacity-80">
              Gere com:{" "}
              <code>
                node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
              </code>
            </span>
          </div>
        </div>
      )}

      <Tabs defaultValue="visao" className="space-y-4">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 bg-muted/50 p-1 sm:grid-cols-4 lg:grid-cols-7">
          <TabsTrigger value="visao" className="text-xs">
            <ShieldCheck className="mr-1.5 size-3.5" />
            Visão geral
          </TabsTrigger>
          <TabsTrigger value="pagamentos" className="text-xs">
            <CreditCard className="mr-1.5 size-3.5" />
            Pagamentos
          </TabsTrigger>
          <TabsTrigger value="anuncios" className="text-xs">
            <Flame className="mr-1.5 size-3.5" />
            Meta & Ads
          </TabsTrigger>
          <TabsTrigger value="whatsapp" className="text-xs">
            <Smartphone className="mr-1.5 size-3.5" />
            WhatsApp
          </TabsTrigger>
          <TabsTrigger value="logs" className="text-xs">
            <Activity className="mr-1.5 size-3.5" />
            Histórico
          </TabsTrigger>
          <TabsTrigger value="drive" className="text-xs">
            <HardDrive className="mr-1.5 size-3.5" />
            Drive
          </TabsTrigger>
          <TabsTrigger value="b2b" className="text-xs">
            <Layers className="mr-1.5 size-3.5" />
            B2B
          </TabsTrigger>
        </TabsList>

        {/* VISÃO GERAL */}
        <TabsContent value="visao" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            <section className="rounded-lg border bg-card p-5">
              <h2 className="mb-3 text-sm font-semibold">Checklist de prontidão</h2>
              <div className="space-y-2 text-xs">
                <CheckItem
                  ok={Boolean(overview?.encryptionReady)}
                  label="Cofre de credenciais (INTEGRATION_ENCRYPTION_SECRET)"
                  hint="Necessário para salvar tokens de checkout com segurança."
                />
                <CheckItem
                  ok={configuredGateways > 0}
                  label={`${configuredGateways}/5 checkouts com segredo configurado`}
                  hint="Configure pelo menos o gateway usado pela operação."
                />
                <CheckItem
                  ok={Boolean(overview?.meta.configured)}
                  label="Meta App Secret + Verify Token (ambiente)"
                  hint="Variáveis META_APP_SECRET e META_VERIFY_TOKEN."
                />
                <CheckItem
                  ok={(overview?.meta.pageIds.length ?? 0) > 0}
                  label="Páginas Meta vinculadas ao tenant"
                  hint="Sem vínculo, lead não é atribuído com segurança."
                />
                <CheckItem
                  ok={Boolean(overview?.meta.pageAccessTokenConfigured)}
                  label="META_PAGE_ACCESS_TOKEN (leitura de leads)"
                  hint="Sem ele, evento Meta fica com erro de configuração."
                />
                <CheckItem
                  ok={Boolean(wa?.connected)}
                  label="WhatsApp Cloud API conectado"
                  hint="Necessário para teste real e envio de portal."
                />
                <CheckItem
                  ok={Boolean(overview?.drive.personal)}
                  label={`Drive Pessoal ${overview?.drive.personal?.email ? `(${overview.drive.personal.email})` : ""}`}
                  hint="Conta Google Drive individual do usuário. Conecte na aba Drive."
                />
                <CheckItem
                  ok={Boolean(overview?.drive.operational)}
                  label={`Drive Operacional ${overview?.drive.operational?.email ? `(${overview.drive.operational.email})` : ""}`}
                  hint="Conta compartilhada da empresa. Admin conecta na aba Drive."
                />
                <CheckItem
                  ok={(overview?.events24h.errors ?? 0) === 0}
                  label="Sem erros de webhook nas últimas 24h"
                  hint="Verifique a aba Histórico para diagnóstico."
                />
              </div>
            </section>

            <section className="rounded-lg border bg-card p-5">
              <h2 className="mb-3 text-sm font-semibold">Saúde por integração (7 dias)</h2>
              <div className="space-y-2">
                {["kiwify", "hotmart", "asaas", "stripe", "mercadopago", "meta_ads"].map((p) => {
                  const s = summaryByProvider.get(p);
                  const tone = !s
                    ? "muted"
                    : s.errors > 0
                      ? "danger"
                      : s.processed > 0
                        ? "ok"
                        : "warn";
                  return (
                    <div
                      key={p}
                      className="flex items-center justify-between rounded-md border bg-muted/10 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <StatusDot ok={tone === "ok"} warn={tone === "warn"} />
                        <span className="font-medium uppercase">{p}</span>
                      </div>
                      <div className="text-right text-muted-foreground">
                        {s ? (
                          <span>
                            {s.processed} ok · {s.errors} erro · {formatDate(s.lastAt)}
                          </span>
                        ) : (
                          <span>Sem eventos</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          <section className="rounded-lg border bg-card p-5">
            <h2 className="mb-3 text-sm font-semibold">Catálogo de integrações</h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              <CatalogCard
                category="Pagamentos"
                name="Checkouts & PIX"
                status={
                  configuredGateways > 0
                    ? `${configuredGateways}/5 configurados`
                    : "Não configurado"
                }
                tone={configuredGateways > 0 ? "ok" : "warn"}
                desc="Kiwify, Hotmart, Asaas, Stripe e Mercado Pago. Webhooks assinados, idempotentes e com histórico real."
              />
              <CatalogCard
                category="Marketing"
                name="Meta Lead Ads"
                status={overview?.meta.configured ? "Credenciais env OK" : "Pendente"}
                tone={overview?.meta.configured ? "ok" : "warn"}
                desc="Recebe leads do Facebook/Instagram por página vinculada. Valida assinatura e busca campos na Graph API."
              />
              <CatalogCard
                category="Comunicação"
                name="WhatsApp Cloud API"
                status={wa?.connected ? "Conectado" : "Não conectado"}
                tone={wa?.connected ? "ok" : "warn"}
                desc="Envio real via provedor. Teste real disponível quando conectado; sem sucesso fictício."
              />
              <CatalogCard
                category="Marketing"
                name="Google Ads"
                status="Requer aprovação externa"
                tone="warn"
                desc="Não implementado. Exige developer token aprovado, MCC e OAuth adwords."
              />
              <CatalogCard
                category="Armazenamento"
                name="Google Drive (Pessoal + Operacional)"
                status={
                  overview?.drive.personal || overview?.drive.operational
                    ? `${overview?.drive.personal ? "Pessoal ok" : "Pessoal pendente"} · ${overview?.drive.operational ? "Operacional ok" : "Operacional pendente"}`
                    : overview?.drive.configured
                      ? "Pronto para conectar"
                      : "Configuração de ambiente pendente"
                }
                tone={overview?.drive.personal || overview?.drive.operational ? "ok" : "warn"}
                desc="Conecte o Drive Pessoal (usuário) e o Drive Operacional (empresa/compartilhado). Requer GOOGLE_DRIVE_APP_USER_CONNECTOR_CLIENT_API_KEY, LOVABLE_API_KEY e APP_USER_CONNECTION_KEY_SECRET."
              />
              <CatalogCard
                category="CRM / Dados"
                name="B2B & CSV"
                status="Gerenciado na aba B2B"
                tone="muted"
                desc="Integração B2B existente. Não alterada por esta frente."
              />
            </div>
          </section>
        </TabsContent>

        {/* PAGAMENTOS */}
        <TabsContent value="pagamentos" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-5">
            {GATEWAYS.map((g) => {
              const state = overview?.gateways.find((i) => i.id === g.id);
              const selected = selectedGateway === g.id;
              const sum = summaryByProvider.get(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    setSelectedGateway(g.id);
                    setSecretInput("");
                  }}
                  className={cn(
                    "rounded-lg border p-3 text-left transition hover:border-primary/50",
                    selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "bg-card",
                  )}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-sm font-semibold">{g.name}</span>
                    <StatusDot ok={Boolean(state?.configured)} />
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {state?.configured ? `••••${state.secretHint ?? ""}` : "Não configurado"}
                  </div>
                  <div className="mt-1 text-[10px] text-muted-foreground">
                    {sum ? `${sum.processed} ok / ${sum.errors} erro` : "Sem eventos"}
                  </div>
                </button>
              );
            })}
          </div>

          <section className="space-y-4 rounded-lg border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <CreditCard className="size-4 text-primary" />
                  {currentGateway.name}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Assinatura verificada no servidor. Eventos inválidos/duplicados não geram efeitos
                  colaterais.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Pill tone={gatewayState?.configured ? "ok" : "warn"}>
                  {gatewayState?.configured ? "Segredo configurado" : "Aguardando configuração"}
                </Pill>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={busy === `test-${selectedGateway}`}
                  onClick={() => void runTest(selectedGateway)}
                >
                  {busy === `test-${selectedGateway}` ? (
                    <Loader2 className="mr-1 size-3 animate-spin" />
                  ) : (
                    <Wrench className="mr-1 size-3" />
                  )}
                  Testar
                </Button>
              </div>
            </div>

            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <InfoRow
                label="URL do webhook"
                value={getWebhookUrl(tenant, "payment", selectedGateway)}
                copyLabel="URL"
                onCopy={copy}
              />
              <div className="rounded-md border bg-muted/20 p-3">
                <div className="text-muted-foreground">Último teste</div>
                <div className="font-medium">
                  {formatDate(gatewayState?.lastTestedAt)}{" "}
                  {gatewayState?.lastTestOk === true ? (
                    <span className="text-emerald-600">(OK)</span>
                  ) : gatewayState?.lastTestOk === false ? (
                    <span className="text-red-600">(falha)</span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="rounded-md border bg-muted/10 p-3 text-xs">
              <div className="mb-1 font-medium">Como configurar</div>
              <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
                <li>Copie a URL do webhook e cadastre no provedor ({currentGateway.doc}).</li>
                <li>Cole o segredo/token abaixo e salve. O valor é cifrado no servidor.</li>
                <li>Use o modo teste/sandbox do provedor para enviar um evento real.</li>
                <li>
                  Confirme o resultado na aba Histórico. Sem evento assinado, nada é aprovado.
                </li>
              </ol>
            </div>

            <div className="grid gap-3 border-t pt-4 sm:grid-cols-[1fr_auto_auto]">
              <div>
                <label className="mb-1 block text-xs font-medium">{currentGateway.hint}</label>
                <Input
                  type="password"
                  autoComplete="off"
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder={
                    gatewayState?.configured
                      ? "•••••••• (salvar para substituir)"
                      : "Cole o token do provedor"
                  }
                  className="font-mono text-xs"
                  disabled={!overview?.encryptionReady}
                />
              </div>
              <div className="flex items-end">
                <Button
                  onClick={saveSecret}
                  disabled={!overview?.encryptionReady || busy === "secret" || !secretInput.trim()}
                  className="w-full text-xs sm:w-auto"
                >
                  {busy === "secret" ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="mr-1.5 size-3.5" />
                  )}
                  Salvar
                </Button>
              </div>
              <div className="flex items-end">
                <Button
                  variant="outline"
                  onClick={() => disconnectGateway(selectedGateway)}
                  disabled={!gatewayState?.configured || busy === `disconnect-${selectedGateway}`}
                  className="w-full text-xs sm:w-auto"
                >
                  <Unplug className="mr-1.5 size-3.5" />
                  Desconectar
                </Button>
              </div>
            </div>

            <div className="space-y-2 border-t pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Automações após pagamento aprovado
              </h3>
              <div className="grid gap-2 text-xs sm:grid-cols-3">
                {PAYMENT_FLAGS.map(({ key, label }) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center gap-2 rounded-md border bg-muted/20 p-2.5"
                  >
                    <input
                      type="checkbox"
                      className="rounded text-primary"
                      checked={overview?.payments[key] ?? false}
                      disabled={!overview}
                      onChange={(e) =>
                        void saveFlags({ [key]: e.target.checked } as Partial<Overview["payments"]>)
                      }
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Link do portal só é enviado após aceite real do provedor WhatsApp. Sem
                configuração/aceite, nada é marcado como enviado.
              </p>
            </div>
          </section>

          <section className="flex items-start gap-3 rounded-lg border bg-muted/20 p-4 text-xs text-muted-foreground">
            <FlaskConical className="mt-0.5 size-4 shrink-0 text-primary" />
            <p>
              <strong>Teste real:</strong> use o modo sandbox/teste do próprio gateway apontando
              para a URL acima. O Alliar não cria cobranças nem simula aprovação. Mercado Pago: para
              confirmação automática por API, configure <code>MERCADOPAGO_ACCESS_TOKEN</code> no
              servidor.
            </p>
          </section>
        </TabsContent>

        {/* META & ADS */}
        <TabsContent value="anuncios" className="space-y-4">
          <section className="space-y-4 rounded-lg border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <MessageSquare className="size-4 text-orange-500" />
                  Meta Lead Ads
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Assinatura HMAC validada. Tenant resolvido por <code>page_id</code> vinculado.
                  Campos do lead via Graph API.
                </p>
              </div>
              <div className="flex gap-2">
                <Pill tone={overview?.meta.configured ? "ok" : "warn"}>
                  {overview?.meta.configured ? "Credenciais env OK" : "Pendente"}
                </Pill>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={busy === "test-meta_ads"}
                  onClick={() => void runTest("meta_ads")}
                >
                  {busy === "test-meta_ads" ? (
                    <Loader2 className="mr-1 size-3 animate-spin" />
                  ) : (
                    <Wrench className="mr-1 size-3" />
                  )}
                  Testar
                </Button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <InfoRow
                label="URL de callback"
                value={getWebhookUrl(tenant, "meta_ads")}
                copyLabel="URL"
                onCopy={copy}
              />
              <div className="rounded-md border bg-muted/20 p-3 text-xs">
                <div className="text-muted-foreground">Verify token (env)</div>
                <div className="font-medium">
                  {overview?.meta.verifyTokenConfigured
                    ? "Configurado no servidor"
                    : "Ausente (META_VERIFY_TOKEN)"}
                </div>
              </div>
            </div>

            <div className="rounded-md border bg-muted/10 p-3 text-xs">
              <div className="mb-1 font-medium">Checklist Meta</div>
              <div className="grid gap-1 sm:grid-cols-2 text-muted-foreground">
                <CheckItem
                  ok={Boolean(overview?.meta.appSecretConfigured)}
                  label="META_APP_SECRET"
                />
                <CheckItem
                  ok={Boolean(overview?.meta.verifyTokenConfigured)}
                  label="META_VERIFY_TOKEN"
                />
                <CheckItem
                  ok={Boolean(overview?.meta.pageAccessTokenConfigured)}
                  label="META_PAGE_ACCESS_TOKEN"
                />
                <CheckItem
                  ok={(overview?.meta.pageIds.length ?? 0) > 0}
                  label="Páginas vinculadas ao tenant"
                />
              </div>
            </div>

            <div className="border-t pt-4">
              <label className="mb-1 block text-xs font-medium">
                IDs das páginas vinculadas a esta empresa
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={pageIdsInput}
                  onChange={(e) => setPageIdsInput(e.target.value)}
                  placeholder="Ex.: 1029384756, 5647382910"
                  className="font-mono text-xs"
                />
                <Button onClick={savePages} disabled={busy === "pages"} className="text-xs">
                  {busy === "pages" ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  ) : (
                    <Plug className="mr-1.5 size-3.5" />
                  )}
                  Vincular
                </Button>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Sem vínculo, o lead é descartado com segurança. Último teste:{" "}
                {formatDate(overview?.meta.lastTestedAt)}{" "}
                {overview?.meta.lastTestOk === true
                  ? "(OK)"
                  : overview?.meta.lastTestOk === false
                    ? "(falha)"
                    : ""}
              </p>
            </div>
          </section>

          <section className="space-y-3 rounded-lg border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <Globe className="size-4 text-blue-500" />
                  Google Ads
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Integração não implementada. Sem rota/webhook fictício.
                </p>
              </div>
              <Pill tone="warn">Requer aprovação externa</Pill>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
              {(overview?.googleAds.requires ?? []).map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </section>
        </TabsContent>

        {/* WHATSAPP */}
        <TabsContent value="whatsapp" className="space-y-4">
          <section className="space-y-4 rounded-lg border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <Smartphone className="size-4 text-emerald-500" />
                  WhatsApp Cloud API
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Status consultado no provedor. Envio de teste é real e só habilita com conexão
                  ativa.
                </p>
              </div>
              <Pill tone={wa?.connected ? "ok" : "warn"}>
                {wa?.connected ? "Conectado" : "Não conectado"}
              </Pill>
            </div>
            <div className="grid gap-2 text-xs sm:grid-cols-3">
              <div className="rounded-md border bg-muted/20 p-3">
                <span className="block text-muted-foreground">Número</span>
                <strong>{wa?.number ?? "—"}</strong>
              </div>
              <div className="rounded-md border bg-muted/20 p-3">
                <span className="block text-muted-foreground">Qualidade</span>
                <strong>{wa?.quality ?? "—"}</strong>
              </div>
              <div className="rounded-md border bg-muted/20 p-3">
                <span className="block text-muted-foreground">Diagnóstico</span>
                <strong className={wa?.error ? "text-red-600" : ""}>
                  {wa?.error ??
                    (wa?.connected ? "OK" : "Configure WHATSAPP_API_KEY/LOVABLE_API_KEY")}
                </strong>
              </div>
            </div>
            <div className="space-y-2 border-t pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Envio de teste real
              </h3>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={waPhone}
                  onChange={(e) => setWaPhone(e.target.value)}
                  placeholder="DDD + número"
                  className="max-w-xs text-xs"
                />
                <Input
                  value={waText}
                  onChange={(e) => setWaText(e.target.value)}
                  className="flex-1 text-xs"
                />
                <Button
                  onClick={testWhatsApp}
                  disabled={waTesting || !wa?.connected}
                  className="text-xs"
                >
                  {waTesting ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  ) : (
                    <MessageSquare className="mr-1.5 size-3.5" />
                  )}
                  Enviar
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                O retorno exibido vem do provedor. Nenhum sucesso é simulado.
              </p>
            </div>
          </section>
        </TabsContent>

        {/* HISTÓRICO */}
        <TabsContent value="logs" className="space-y-4">
          <section className="overflow-hidden rounded-lg border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold">Histórico de webhooks</h2>
                <p className="text-xs text-muted-foreground">
                  Eventos reais persistidos no servidor. Payloads redigidos.
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void loadEvents()}
                className="h-8 text-xs"
              >
                <RefreshCw className={cn("mr-1.5 size-3", eventsLoading && "animate-spin")} />
                Atualizar
              </Button>
            </div>
            <div className="flex flex-col gap-2 border-b px-5 py-3 sm:flex-row">
              <select
                value={filterProvider}
                onChange={(e) => setFilterProvider(e.target.value)}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="">Todos os provedores</option>
                {["kiwify", "hotmart", "asaas", "stripe", "mercadopago", "meta_ads"].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="">Todos os status</option>
                {Object.keys(EVENT_STATUS).map((s) => (
                  <option key={s} value={s}>
                    {eventStatusMeta(s).label}
                  </option>
                ))}
              </select>
              <div className="flex flex-1 items-center gap-2">
                <Search className="size-3.5 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por ID, evento ou erro"
                  className="h-8 text-xs"
                />
              </div>
            </div>
            <div className="divide-y text-xs">
              <div className="grid grid-cols-12 bg-muted/10 px-5 py-2.5 font-medium text-muted-foreground">
                <span className="col-span-2">Provedor</span>
                <span className="col-span-3">Evento</span>
                <span className="col-span-3">Status</span>
                <span className="col-span-3">Recebido</span>
                <span className="col-span-1 text-right">Ver</span>
              </div>
              {events.length === 0 ? (
                <p className="p-8 text-center text-muted-foreground">
                  {eventsLoading ? "Carregando..." : "Nenhum evento real recebido ainda."}
                </p>
              ) : (
                events.map((row) => {
                  const st = eventStatusMeta(row.status);
                  return (
                    <div
                      key={row.id}
                      className="grid grid-cols-12 items-center px-5 py-3 hover:bg-muted/30"
                    >
                      <span className="col-span-2 font-semibold uppercase">{row.provider}</span>
                      <span className="col-span-3 truncate pr-2 font-mono text-[11px] text-muted-foreground">
                        {row.event_type || row.external_event_id}
                      </span>
                      <span className="col-span-3">
                        <span className={cn("rounded px-1.5 py-0.5 font-medium", st.className)}>
                          {st.label}
                        </span>
                        {row.error && (
                          <span className="ml-1 text-[10px] text-red-600">{row.error}</span>
                        )}
                      </span>
                      <span className="col-span-3 text-[11px] text-muted-foreground">
                        {formatDate(row.received_at)}
                      </span>
                      <span className="col-span-1 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs text-primary"
                          onClick={() => void openEvent(row)}
                        >
                          Abrir
                        </Button>
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </TabsContent>

        <TabsContent value="drive" className="space-y-4">
          {!overview?.drive.configured && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <div>
                <strong>Configuração de ambiente pendente para Google Drive.</strong> Para conectar
                Drive Pessoal/Operacional, o servidor precisa de{" "}
                <code className="rounded bg-muted px-1">
                  GOOGLE_DRIVE_APP_USER_CONNECTOR_CLIENT_API_KEY
                </code>
                , <code className="rounded bg-muted px-1">LOVABLE_API_KEY</code> e{" "}
                <code className="rounded bg-muted px-1">APP_USER_CONNECTION_KEY_SECRET</code>.
              </div>
            </div>
          )}
          <section className="rounded-lg border bg-card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <HardDrive className="size-4 text-primary" />
                  Google Drive — Pessoal e Operacional
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Status real das conexões por usuário (pessoal) e por empresa
                  (operacional/compartilhado).
                </p>
              </div>
              <div className="flex gap-2">
                <Pill tone={overview?.drive.personal ? "ok" : "warn"}>
                  Pessoal:{" "}
                  {overview?.drive.personal
                    ? (overview.drive.personal.email ?? "conectado")
                    : "pendente"}
                </Pill>
                <Pill tone={overview?.drive.operational ? "ok" : "warn"}>
                  Operacional:{" "}
                  {overview?.drive.operational
                    ? (overview.drive.operational.email ?? "conectado")
                    : "pendente"}
                </Pill>
              </div>
            </div>
            <DriveConnect />
          </section>
        </TabsContent>
        <TabsContent value="b2b" className="space-y-6">
          <B2BSettings />
          <B2BDashboard embedded />
        </TabsContent>
      </Tabs>

      <Dialog open={!!activeEvent} onOpenChange={(o) => !o && setActiveEvent(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              Evento {activeEvent?.provider?.toUpperCase()} · {activeEvent?.external_event_id}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs text-muted-foreground">
            <div className="grid grid-cols-2 gap-2">
              <span>
                Status: <strong>{activeEvent?.status}</strong>
              </span>
              <span>Tentativas: {activeEvent?.attempts ?? 0}</span>
              <span>HTTP: {activeEvent?.http_status ?? "—"}</span>
              <span>Recebido: {activeEvent && formatDate(activeEvent.received_at)}</span>
              <span className="col-span-2">
                Processado: {formatDate(activeEvent?.processed_at)}
              </span>
            </div>
            {activeEvent?.error && (
              <p className="rounded bg-red-500/10 p-2 text-red-600">Erro: {activeEvent.error}</p>
            )}
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => copy(JSON.stringify(activeEvent?.payload ?? {}, null, 2), "Payload")}
              >
                <Copy className="mr-1 size-3" />
                Copiar payload
              </Button>
            </div>
            <pre className="max-h-80 overflow-y-auto rounded-md bg-muted p-4 text-[11px] leading-relaxed">
              {JSON.stringify(activeEvent?.payload ?? {}, null, 2)}
            </pre>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  tone,
  detail,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone: "ok" | "warn" | "danger" | "muted";
  detail: string;
}) {
  const toneCls = {
    ok: "text-emerald-600",
    warn: "text-amber-600",
    danger: "text-red-600",
    muted: "text-foreground",
  }[tone];
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between text-muted-foreground">
        <span className="text-xs font-medium">{label}</span>
        {icon}
      </div>
      <div className={cn("mt-1 text-2xl font-bold", toneCls)}>{value}</div>
      <div className="mt-1 text-[11px] text-muted-foreground">{detail}</div>
    </div>
  );
}

function CheckItem({ ok, label, hint }: { ok: boolean; label: string; hint?: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md px-1 py-1">
      {ok ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
      ) : (
        <XCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground/60" />
      )}
      <div>
        <div className={cn("font-medium", ok ? "text-foreground" : "text-muted-foreground")}>
          {label}
        </div>
        {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
      </div>
    </div>
  );
}

function CatalogCard({
  category,
  name,
  status,
  tone,
  desc,
}: {
  category: string;
  name: string;
  status: string;
  tone: "ok" | "warn" | "danger" | "muted";
  desc: string;
}) {
  return (
    <div className="rounded-lg border bg-muted/10 p-4">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          {category}
        </span>
        <Pill tone={tone}>{status}</Pill>
      </div>
      <div className="text-sm font-semibold">{name}</div>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{desc}</p>
    </div>
  );
}

function InfoRow({
  label,
  value,
  copyLabel,
  onCopy,
}: {
  label: string;
  value: string;
  copyLabel: string;
  onCopy: (v: string, l: string) => void;
}) {
  return (
    <div className="rounded-md border bg-muted/20 p-3">
      <div className="mb-1 text-muted-foreground">{label}</div>
      <div className="flex items-center gap-2">
        <code className="flex-1 overflow-x-auto rounded bg-background px-2 py-1 text-[11px]">
          {value}
        </code>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2"
          onClick={() => onCopy(value, copyLabel)}
        >
          <Copy className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
