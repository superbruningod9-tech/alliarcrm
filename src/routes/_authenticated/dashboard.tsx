import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  MessageCircle,
  PhoneCall,
  QrCode,
  Target,
  TrendingUp,
  AlertTriangle,
  ArrowUpRight,
  Zap,
  Users,
  Check,
  Building,
  Sparkles,
  Radar,
  Filter,
  ArrowRight,
  CheckCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useApp, type Stage } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { SellerCard } from "@/components/alliar/SellerCard";
import { FluidTabs } from "@/components/alliar/FluidTabs";
import { brl } from "@/lib/pix";
import { seo } from "@/lib/seo";
import { beep } from "@/lib/rules";
import {
  analyzeForgottenOpportunities,
  getNextBestMove,
  type RadarPriority,
} from "@/lib/radar-intelligence";
import { NewLead } from "@/components/alliar/NewLead";
import { PriorityBadge, TempBadge } from "@/components/alliar/Badges";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () =>
    seo(
      "Painel do Dia · Alliar CRM",
      "Cockpit comercial com metas diárias, Radar de Oportunidades Esquecidas, próximo melhor movimento e top negócios."
    ),
  component: Dashboard,
});

const tempScore = { quente: 3, morno: 2, frio: 1 } as const;
const prioScore = { alta: 3, "média": 2, baixa: 1 } as const;

const staggerContainer = { hidden: {}, show: { transition: { staggerChildren: 0.08 } } };
const staggerCard = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 350, damping: 30 } },
};

const STAGE_LABEL: Record<Stage, string> = {
  novo: "Novo",
  contato: "Em contato",
  proposta: "Proposta",
  negociacao: "Negociação",
  ganho: "Ganho",
};

const NEXT_STAGE: Record<Stage, Stage | null> = {
  novo: "contato",
  contato: "proposta",
  proposta: "negociacao",
  negociacao: "ganho",
  ganho: null,
};

export function Dashboard() {
  const app = useApp();
  const { user } = useAuth();
  const [topMode, setTopMode] = useState<"Prioridade" | "Valor" | "Recentes">("Prioridade");
  const profileAvatarQuery = useQuery({
    queryKey: ["profile-avatar", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("avatar_url").eq("id", user?.id ?? "").maybeSingle();
      return data;
    },
  });
  const avatarUrl = profileAvatarQuery.data?.avatar_url || app.userAvatar || "";
  const sellerRole = app.structure === "equipe" ? "Modo Equipe · Alliar CRM" : "Modo Solo · Alliar CRM";

  const [dailyGoal, setDailyGoal] = useState<number>(10000);
  const [editingGoal, setEditingGoal] = useState(false);
  const [tempGoalInput, setTempGoalInput] = useState("10000");

  // Estado do Radar de Oportunidades
  const [radarFilter, setRadarFilter] = useState<"todas" | RadarPriority>("todas");
  const [resolvedRadarIds, setResolvedRadarIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem("alliar:radar_resolved");
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  });

  const open = useMemo(() => app.leads.filter((l) => l.stage !== "ganho"), [app.leads]);
  const won = useMemo(() => app.leads.filter((l) => l.stage === "ganho"), [app.leads]);

  // Saudação personalizada conforme horário
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Bom dia";
    if (h < 18) return "Boa tarde";
    return "Boa noite";
  }, []);

  // Vendas ganhas hoje (dados reais)
  const todayWonValue = useMemo(() => {
    const today = new Date().toLocaleDateString("pt-BR");
    const wonToday = won.filter((l) => {
      const d = new Date(l.updatedAt || l.createdAt).toLocaleDateString("pt-BR");
      return d === today;
    });
    return wonToday.reduce((s, l) => s + (l.value || 0), 0);
  }, [won]);

  const totalWonValue = useMemo(
    () => won.reduce((s, l) => s + (l.value || 0), 0),
    [won]
  );

  const conversionRate = useMemo(
    () => (app.leads.length > 0 ? Math.round((won.length / app.leads.length) * 100) : 0),
    [app.leads.length, won.length]
  );

  const goalPercent = Math.min(100, Math.round((todayWonValue / dailyGoal) * 100)) || 0;

  // Radar de Oportunidades Esquecidas (Motor Determinístico)
  const radarOpportunities = useMemo(
    () => analyzeForgottenOpportunities(app.leads, resolvedRadarIds),
    [app.leads, resolvedRadarIds]
  );

  const filteredRadar = useMemo(() => {
    if (radarFilter === "todas") return radarOpportunities;
    return radarOpportunities.filter((op) => op.priority === radarFilter);
  }, [radarOpportunities, radarFilter]);

  const nextBestMove = useMemo(() => getNextBestMove(app.leads), [app.leads]);

  // Top 3 negócios com maior prioridade e valor
  const top = useMemo(() => {
    const sorted = [...open];
    if (topMode === "Valor") {
      sorted.sort((a, b) => b.value - a.value);
    } else if (topMode === "Recentes") {
      sorted.sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() -
          new Date(a.updatedAt || a.createdAt).getTime(),
      );
    } else {
      sorted.sort(
        (a, b) =>
          tempScore[b.temp] + prioScore[b.priority] - (tempScore[a.temp] + prioScore[a.priority]) ||
          b.value - a.value,
      );
    }
    return sorted.slice(0, 3);
  }, [open, topMode]);

  // Data formatada em português
  const formattedToday = useMemo(() => {
    const now = new Date();
    return now.toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
  }, []);

  // Follow-ups pendentes: leads em estágio contato ou proposta (dados reais)
  const followUpLeads = useMemo(() => {
    return open.filter((l) => l.stage === "contato" || l.stage === "proposta").slice(0, 4);
  }, [open]);

  const handleQuickWin = (leadId: string, leadName: string) => {
    app.updateLead(leadId, { stage: "ganho" });
    beep(990);
    toast.success(`Parabéns! Venda de ${leadName} movida para Ganho!`);
  };

  const handleAdvanceStage = (leadId: string, currentStage: Stage, leadName: string) => {
    const next = NEXT_STAGE[currentStage];
    if (!next) return;
    app.updateLead(leadId, { stage: next });
    toast.success(`${leadName} avançou para "${STAGE_LABEL[next]}"`);
  };

  const handleMarkRadarResolved = (leadId: string, leadName: string) => {
    setResolvedRadarIds((prev) => {
      const next = new Set(prev);
      next.add(leadId);
      try {
        localStorage.setItem("alliar:radar_resolved", JSON.stringify([...next]));
      } catch {}
      return next;
    });
    toast.success(`Oportunidade "${leadName}" marcada como analisada no Radar.`);
  };

  const handleWhatsApp = (phone: string, name: string) => {
    const cleanPhone = phone.replace(/\D/g, "");
    if (!cleanPhone) {
      toast.error("Contato sem número de telefone cadastrado.");
      return;
    }
    const e164 = cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`;
    const msg = encodeURIComponent(
      `Olá ${name}, tudo bem? Aqui é da equipe Alliar. Gostaria de dar continuidade ao nosso atendimento!`
    );
    window.open(`https://wa.me/${e164}?text=${msg}`, "_blank");
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-12">
      {/* CABEÇALHO DO COCKPIT COMERCIAL */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border/70 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex size-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Cockpit Comercial · {formattedToday}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-1">
            {greeting}, {app.userName.split(" ")[0] || "Vendedor"}
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Acompanhe suas metas, recupere oportunidades esquecidas e acelere fechamentos.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild className="rounded-xl text-xs">
            <Link to="/metrics">
              <TrendingUp className="mr-1.5 size-3.5 text-primary" />
              Métricas B2B
            </Link>
          </Button>
          <NewLead />
        </div>
      </div>

      {/* CARD DO VENDEDOR — foto real do perfil do CRM (tema Mint Glass) */}
      <div className="flex justify-start">
        <SellerCard
          name={app.userName || "Vendedor"}
          role={sellerRole}
          avatarUrl={avatarUrl}
          coverUrl={avatarUrl || undefined}
          statusLabel={`${open.length} negócio(s) ativo(s)`}
        />
      </div>

      {/* DESTAQUE INTELIGENTE: SEU PRÓXIMO MELHOR MOVIMENTO */}
      {nextBestMove && (
        <section className="rounded-2xl border border-primary/30 bg-gradient-to-r from-primary/10 via-primary/5 to-card p-5 shadow-sm transition-all">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary-foreground">
                  <Sparkles className="size-3" /> Seu Próximo Melhor Movimento
                </span>
                <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                  {nextBestMove.reasonLabel}
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-foreground">
                {nextBestMove.lead.name}{" "}
                <span className="text-muted-foreground font-normal text-sm">
                  ({nextBestMove.lead.company || "Empresa"}) · {brl(nextBestMove.lead.value)}
                </span>
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {nextBestMove.explanation} <strong>Ação sugerida:</strong> {nextBestMove.recommendedAction}.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                size="sm"
                variant="outline"
                onClick={() => app.select(nextBestMove.lead.id)}
                className="rounded-xl text-xs gap-1"
              >
                Abrir Ficha <ArrowRight className="size-3.5" />
              </Button>
              {nextBestMove.lead.phone && (
                <Button
                  size="sm"
                  onClick={() => handleWhatsApp(nextBestMove.lead.phone, nextBestMove.lead.name)}
                  className="rounded-xl text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <MessageCircle className="size-3.5" /> Abordar no WhatsApp
                </Button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* INDICADORES CHAVE (DADOS REAIS DO CRM) */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Meta Financeira Hoje */}
        <div className="rounded-2xl border bg-card p-4 shadow-2xs flex flex-col justify-between transition-all hover:border-primary/30">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-semibold flex items-center gap-1.5">
              <Target className="size-3.5 text-primary" /> Meta de Hoje
            </span>
            <button
              onClick={() => {
                if (editingGoal) {
                  const val = parseFloat(tempGoalInput);
                  if (val > 0) setDailyGoal(val);
                  setEditingGoal(false);
                } else {
                  setEditingGoal(true);
                }
              }}
              className="text-[11px] font-medium text-primary hover:underline"
            >
              {editingGoal ? "Salvar" : "Ajustar"}
            </button>
          </div>
          <div className="my-2">
            <p className="text-2xl font-bold tracking-tight">{brl(todayWonValue)}</p>
            {editingGoal ? (
              <input
                type="number"
                value={tempGoalInput}
                onChange={(e) => setTempGoalInput(e.target.value)}
                className="mt-1 w-full rounded-lg border px-2 py-1 text-xs font-semibold bg-background"
                placeholder="Meta em R$"
              />
            ) : (
              <p className="text-xs text-muted-foreground">de {brl(dailyGoal)} · Total ganho: {brl(totalWonValue)}</p>
            )}
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-muted-foreground font-medium">
              <span>Progresso hoje</span>
              <span>{goalPercent}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                style={{ width: `${goalPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Conversão & Fechamentos */}
        <div className="rounded-2xl border bg-card p-4 shadow-2xs flex flex-col justify-between transition-all hover:border-primary/30">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="size-3.5 text-emerald-500" /> Vendas & Conversão
            </span>
          </div>
          <div className="my-2">
            <p className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
              {won.length} <span className="text-sm font-semibold text-muted-foreground">({conversionRate}%)</span>
            </p>
            <p className="text-xs text-muted-foreground">
              {won.length} ganho{won.length !== 1 ? "s" : ""} de {app.leads.length} lead{app.leads.length !== 1 ? "s" : ""}
            </p>
          </div>
          <Link to="/metrics" className="text-[11px] font-medium text-primary hover:underline flex items-center gap-1">
            Ver painel de conversão <ArrowUpRight className="size-3" />
          </Link>
        </div>

        {/* Radar de Atenção */}
        <div className="rounded-2xl border bg-card p-4 shadow-2xs flex flex-col justify-between transition-all hover:border-amber-500/40">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-semibold flex items-center gap-1.5">
              <Radar className="size-3.5 text-amber-500" /> Radar de Recuperação
            </span>
            {radarOpportunities.filter((r) => r.priority === "alta").length > 0 && (
              <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-500">
                {radarOpportunities.filter((r) => r.priority === "alta").length} urgente(s)
              </span>
            )}
          </div>
          <div className="my-2">
            <p className="text-2xl font-bold tracking-tight text-amber-600 dark:text-amber-400">
              {radarOpportunities.length}
            </p>
            <p className="text-xs text-muted-foreground">
              Oportunidade{radarOpportunities.length !== 1 ? "s" : ""} precisando de atenção
            </p>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Potencial: <strong>{brl(radarOpportunities.reduce((s, r) => s + (r.lead.value || 0), 0))}</strong>
          </span>
        </div>

        {/* Pipeline em Aberto */}
        <div className="rounded-2xl border bg-card p-4 shadow-2xs flex flex-col justify-between transition-all hover:border-primary/30">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-semibold flex items-center gap-1.5">
              <Zap className="size-3.5 text-purple-500" /> Pipeline Ativo
            </span>
            <span className="text-[11px] text-muted-foreground">{open.length} abertos</span>
          </div>
          <div className="my-2">
            <p className="text-2xl font-bold tracking-tight text-foreground">
              {brl(open.reduce((s, l) => s + (l.value || 0), 0))}
            </p>
            <p className="text-xs text-muted-foreground">Total em aberto no funil</p>
          </div>
          <Link to="/pipeline" className="text-[11px] font-medium text-primary hover:underline flex items-center gap-1">
            Abrir funil Kanban <ArrowUpRight className="size-3" />
          </Link>
        </div>
      </section>

      {/* ABAS DO COCKPIT: VISÃO GERAL VS RADAR DE OPORTUNIDADES ESQUECIDAS */}
      <Tabs defaultValue="overview" className="space-y-5">
        <TabsList className="rounded-xl p-1 h-10">
          <TabsTrigger value="overview" className="rounded-lg text-xs font-semibold gap-1.5">
            <Flame className="size-3.5 text-orange-500" /> Visão Geral & Top Negócios
          </TabsTrigger>
          <TabsTrigger value="radar" className="rounded-lg text-xs font-semibold gap-1.5">
            <Radar className="size-3.5 text-amber-500" /> Radar de Oportunidades ({radarOpportunities.length})
          </TabsTrigger>
        </TabsList>

        {/* ABA 1: VISÃO GERAL */}
        <TabsContent value="overview" className="space-y-6">
          {/* TOP 3 NEGÓCIOS DE ALTA PROBABILIDADE */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <Flame className="size-4 text-orange-500" /> Top 3 Negócios para Fechar Hoje
                </h2>
                <p className="text-xs text-muted-foreground">
                  Priorizados por temperatura, prioridade e valor financeiro.
                </p>
              </div>
              <Link to="/pipeline" className="text-xs font-medium text-primary hover:underline flex items-center gap-1">
                Ver funil completo <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <FluidTabs
                tabs={["Prioridade", "Valor", "Recentes"]}
                activeTab={topMode}
                onChange={(tab) => setTopMode(tab as typeof topMode)}
              />
            </div>

            {app.loading ? (
              <p className="text-sm text-muted-foreground py-6 text-center">Carregando negócios...</p>
            ) : !top.length ? (
              <div className="rounded-2xl border border-dashed p-8 text-center bg-card/50">
                <p className="text-sm text-muted-foreground">
                  Nenhum negócio em aberto no momento. Cadastre novas oportunidades para começar seu dia.
                </p>
                <div className="mt-4 flex justify-center">
                  <NewLead />
                </div>
              </div>
            ) : (
              <motion.div className="space-y-3" variants={staggerContainer} initial="hidden" animate="show">
                {top.map((l, i) => (
                  <motion.div
                    key={l.id}
                    variants={staggerCard}
                    whileHover={{ y: -3 }}
                    className="group flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl border bg-card p-4 transition-all hover:border-primary/50 hover:shadow-md"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 font-bold text-primary text-base">
                        #{i + 1}
                      </span>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => app.select(l.id)}
                            className="font-semibold text-base text-foreground hover:text-primary transition text-left truncate"
                          >
                            {l.name}
                          </button>
                          <TempBadge t={l.temp} />
                          <PriorityBadge p={l.priority} />
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Building className="size-3" /> {l.company || "Empresa B2B"}
                          </span>
                          <span>·</span>
                          <span>Responsável: <b>{l.owner}</b></span>
                          <span>·</span>
                          <span>Último contato: {l.lastContact}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between md:justify-end gap-3 pt-2 md:pt-0 border-t md:border-t-0">
                      <div className="text-left md:text-right">
                        <span className="text-xs text-muted-foreground block">Valor do negócio</span>
                        <span className="text-lg font-bold text-foreground">{brl(l.value)}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        {l.phone && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleWhatsApp(l.phone, l.name)}
                            className="h-8 gap-1 rounded-xl text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                          >
                            <MessageCircle className="size-3.5" />
                            WhatsApp
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => handleQuickWin(l.id, l.name)}
                          className="h-8 gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <Check className="size-3.5" />
                          Ganho
                        </Button>
                      </div>
                    </div>
                </motion.div>
              ))}
            </motion.div>
          )}
          </section>

          {/* GRID: ACOMPANHAMENTOS + RESUMO RÁPIDO DO RADAR */}
          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-2xl border bg-card p-5 space-y-4">
              <div className="flex items-center justify-between border-b pb-3">
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <Calendar className="size-4 text-primary" /> Follow-ups & Propostas em Aberto
                  </h2>
                  <p className="text-xs text-muted-foreground">Leads em contato ou com proposta enviada</p>
                </div>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                  {followUpLeads.length} ativo(s)
                </span>
              </div>

              <div className="space-y-2.5">
                {followUpLeads.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Nenhum follow-up pendente. Avance leads no funil para acompanhá-los aqui.
                  </p>
                ) : (
                  followUpLeads.map((l) => (
                    <div
                      key={l.id}
                      onClick={() => app.select(l.id)}
                      className="flex items-center justify-between gap-3 rounded-xl border bg-muted/20 p-3 text-xs cursor-pointer hover:bg-muted/40 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">{l.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {l.company || "Sem empresa"} · {STAGE_LABEL[l.stage]} · {brl(l.value)}
                        </p>
                      </div>
                      {l.phone && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleWhatsApp(l.phone, l.name);
                          }}
                          className="h-7 text-xs text-emerald-600 rounded-lg"
                        >
                          Contatar
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-2xl border bg-card p-5 space-y-4">
              <div className="flex items-center justify-between border-b pb-3">
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="size-4" /> Alertas do Radar de Vendas
                  </h2>
                  <p className="text-xs text-muted-foreground">Principais oportunidades em risco de esquecimento</p>
                </div>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500">
                  {radarOpportunities.length} alerta(s)
                </span>
              </div>

              <div className="space-y-2.5">
                {radarOpportunities.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Excelente! Nenhuma oportunidade esquecida no momento.
                  </p>
                ) : (
                  radarOpportunities.slice(0, 4).map((op) => (
                    <div
                      key={op.lead.id}
                      onClick={() => app.select(op.lead.id)}
                      className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs cursor-pointer hover:bg-amber-500/10 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-foreground truncate">{op.lead.name}</span>
                          <span className="text-[10px] font-bold text-foreground">{brl(op.lead.value)}</span>
                        </div>
                        <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5 truncate">
                          {op.reasonLabel} · {op.recommendedAction}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          app.select(op.lead.id);
                        }}
                        className="h-7 text-xs rounded-lg border-amber-500/30 shrink-0"
                      >
                        Recuperar
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </TabsContent>

        {/* ABA 2: RADAR DETALHADO DE OPORTUNIDADES ESQUECIDAS */}
        <TabsContent value="radar" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border bg-card p-4">
            <div className="space-y-0.5">
              <h2 className="text-sm font-bold flex items-center gap-1.5">
                <Radar className="size-4 text-amber-500" /> Radar Inteligente de Recuperação
              </h2>
              <p className="text-xs text-muted-foreground">
                Negócios classificados por urgência real, valor financeiro e dias sem movimentação.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Filter className="size-3.5 text-muted-foreground mr-1" />
              {(["todas", "alta", "media", "baixa"] as const).map((p) => (
                <Button
                  key={p}
                  size="sm"
                  variant={radarFilter === p ? "default" : "outline"}
                  onClick={() => setRadarFilter(p)}
                  className="h-7 rounded-lg text-xs capitalize"
                >
                  {p === "media" ? "Média" : p}
                </Button>
              ))}
            </div>
          </div>

          {filteredRadar.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-10 text-center bg-card/50 space-y-2">
              <CheckCheck className="size-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-semibold">Nenhuma oportunidade pendente nesta categoria</p>
              <p className="text-xs text-muted-foreground">
                Todos os seus leads neste filtro estão com acompanhamento em dia.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRadar.map((op) => (
                <div
                  key={op.lead.id}
                  className="rounded-2xl border bg-card p-4 shadow-2xs transition-all hover:border-primary/40 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            op.priority === "alta"
                              ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              : op.priority === "media"
                                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                : "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                          }`}
                        >
                          Prioridade {op.priority === "media" ? "Média" : op.priority}
                        </span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          {STAGE_LABEL[op.lead.stage]}
                        </span>
                        <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 flex items-center gap-1">
                          <Clock className="size-3" /> {op.reasonLabel}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-baseline gap-2 pt-0.5">
                        <button
                          onClick={() => app.select(op.lead.id)}
                          className="text-base font-bold text-foreground hover:text-primary text-left"
                        >
                          {op.lead.name}
                        </button>
                        <span className="text-xs text-muted-foreground">
                          · {op.lead.company || "Empresa não informada"} · Resp: {op.lead.owner}
                        </span>
                      </div>

                      <p className="text-xs text-muted-foreground">{op.explanation}</p>
                      <p className="text-xs text-foreground/90">
                        <strong>Última atividade:</strong> {op.lastActivityText}{" "}
                        <span className="text-muted-foreground">({op.lastActivityDate})</span>
                      </p>
                      <p className="text-xs text-primary font-medium">
                        Próxima ação recomendada: {op.recommendedAction}
                      </p>
                    </div>

                    <div className="text-left sm:text-right shrink-0">
                      <span className="text-[11px] text-muted-foreground block">Valor em risco</span>
                      <span className="text-xl font-extrabold text-foreground">{brl(op.lead.value)}</span>
                    </div>
                  </div>

                  {/* AÇÕES DIRETAS DO RADAR */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => app.select(op.lead.id)}
                      className="h-8 rounded-xl text-xs"
                    >
                      Abrir Ficha & IA
                    </Button>
                    {op.lead.phone && (
                      <Button
                        size="sm"
                        onClick={() => handleWhatsApp(op.lead.phone, op.lead.name)}
                        className="h-8 rounded-xl text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <MessageCircle className="size-3.5" /> WhatsApp
                      </Button>
                    )}
                    {NEXT_STAGE[op.lead.stage] && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleAdvanceStage(op.lead.id, op.lead.stage, op.lead.name)}
                        className="h-8 rounded-xl text-xs"
                      >
                        Avançar Etapa
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleMarkRadarResolved(op.lead.id, op.lead.name)}
                      className="h-8 rounded-xl text-xs text-muted-foreground ml-auto"
                    >
                      <CheckCheck className="size-3.5 mr-1" /> Marcar analisada
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* ATALHOS RÁPIDOS DE PRODUTIVIDADE */}
      <section className="rounded-2xl border bg-card p-5">
        <h2 className="text-sm font-semibold mb-3 flex items-center gap-1.5">
          <Zap className="size-4 text-primary" /> Ações Rápidas de Produtividade
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Button variant="outline" asChild className="h-auto py-3 rounded-xl flex flex-col items-center gap-1.5">
            <Link to="/forms">
              <CheckCircle2 className="size-4 text-emerald-500" />
              <span className="text-xs font-medium">Questionários & Forms</span>
            </Link>
          </Button>
          <Button variant="outline" asChild className="h-auto py-3 rounded-xl flex flex-col items-center gap-1.5">
            <Link to="/dialer">
              <PhoneCall className="size-4 text-blue-500" />
              <span className="text-xs font-medium">Discador Comercial</span>
            </Link>
          </Button>
          <Button variant="outline" asChild className="h-auto py-3 rounded-xl flex flex-col items-center gap-1.5">
            <Link to="/propostas">
              <QrCode className="size-4 text-purple-500" />
              <span className="text-xs font-medium">Propostas & PIX</span>
            </Link>
          </Button>
          <Button variant="outline" asChild className="h-auto py-3 rounded-xl flex flex-col items-center gap-1.5">
            <Link to="/treino">
              <Users className="size-4 text-amber-500" />
              <span className="text-xs font-medium">Treino com IA</span>
            </Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
