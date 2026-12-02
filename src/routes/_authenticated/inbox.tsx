import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useEffect, useRef, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bot,
  Check,
  CheckCheck,
  Loader2,
  Send,
  Sparkles,
  ExternalLink,
  Phone,
  MessageSquare,
  PlusCircle,
  User,
  Search,
  ArrowRight,
  ShieldAlert,
  Facebook,
  Instagram,
  Filter,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useApp } from "@/lib/store";
import { seo } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { aiAssist } from "@/lib/ai.functions";
import { waSend, waReceive } from "@/lib/whatsapp.functions";
import { toE164 } from "@/lib/whatsapp";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/_authenticated/inbox")({
  head: () =>
    seo(
      "Conversas Multicanal",
      "WhatsApp, Instagram e Facebook em uma única caixa de entrada. Responda todas as mensagens no mesmo lugar."
    ),
  component: InboxPage,
});

type Channel = "whatsapp" | "instagram" | "facebook";
type ChannelFilter = "all" | Channel;

const CHANNELS: { id: ChannelFilter; label: string; icon: typeof MessageSquare; color: string }[] = [
  { id: "all", label: "Todos", icon: Filter, color: "text-foreground" },
  { id: "whatsapp", label: "WhatsApp", icon: MessageSquare, color: "text-green-500" },
  { id: "instagram", label: "Instagram", icon: Instagram, color: "text-pink-500" },
  { id: "facebook", label: "Facebook", icon: Facebook, color: "text-blue-500" },
];

const CHANNEL_META: Record<Channel, { label: string; icon: typeof MessageSquare; badge: string; bubble: string }> = {
  whatsapp: { label: "WhatsApp", icon: MessageSquare, badge: "bg-green-500/15 text-green-600 dark:text-green-400", bubble: "bg-[#D9FDD3] text-[#111B21]" },
  instagram: { label: "Instagram", icon: Instagram, badge: "bg-pink-500/15 text-pink-600 dark:text-pink-400", bubble: "bg-gradient-to-br from-pink-500/90 to-purple-500/90 text-white" },
  facebook: { label: "Facebook", icon: Facebook, badge: "bg-blue-500/15 text-blue-600 dark:text-blue-400", bubble: "bg-blue-600 text-white" },
};

const SNIPPETS = [
  "Oi! Tudo bem? Como posso te ajudar hoje? 😊",
  "Acabei de preparar sua proposta personalizada, segue o link:",
  "Qual seria o melhor dia e horário para alinharmos os detalhes?",
  "Te envio a chave PIX para garantir essas condições exclusivas?",
  "Ficou alguma dúvida sobre o escopo que conversamos?",
];

function normalizeChannel(value: unknown): Channel {
  return value === "instagram" || value === "facebook" ? value : "whatsapp";
}

function InboxPage() {
  const { leads, select, structure, tenantId, refresh } = useApp();
  const qc = useQueryClient();
  const nav = useNavigate();
  const ai = useServerFn(aiAssist);
  const send = useServerFn(waSend);
  const receive = useServerFn(waReceive);

  const [activeId, setActive] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("all");
  const [composeChannel, setComposeChannel] = useState<Channel>("whatsapp");
  const [text, setText] = useState("");
  const [openInWhatsApp, setOpenInWhatsApp] = useState(true);
  const [tip, setTip] = useState("");
  const [busy, setBusy] = useState<"" | "send" | "ai" | "receive">("");

  const [replyDialogOpen, setReplyDialogOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [replyChannel, setReplyChannel] = useState<Channel>("whatsapp");

  const chatEndRef = useRef<HTMLDivElement>(null);

  const filteredLeads = leads.filter(
    (l) =>
      l.name.toLowerCase().includes(search.toLowerCase()) ||
      (l.phone && l.phone.includes(search)) ||
      (l.company && l.company.toLowerCase().includes(search.toLowerCase()))
  );

  const lead = leads.find((l) => l.id === activeId) ?? filteredLeads[0] ?? leads[0];

  const msgs = useQuery({
    queryKey: ["inbox", tenantId, lead?.id],
    enabled: !!lead && !!tenantId,
    refetchInterval: () => (typeof document !== "undefined" && document.hidden ? false : 10000),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("whatsapp_messages")
        .select("*")
        .eq("tenant_id", tenantId!)
        .eq("lead_id", lead!.id)
        .order("created_at", { ascending: true })
        .limit(300);
      if (error) throw error;
      return (data ?? []).map((m: any) => ({ ...m, channel: normalizeChannel(m.channel) as Channel }));
    },
  });

  const visibleMsgs = useMemo(() => {
    const all = msgs.data ?? [];
    return channelFilter === "all" ? all : all.filter((m) => m.channel === channelFilter);
  }, [msgs.data, channelFilter]);

  const availableChannels = useMemo(() => {
    const set = new Set<Channel>();
    for (const m of msgs.data ?? []) set.add(normalizeChannel(m.channel));
    if (lead?.phone) set.add("whatsapp");
    return Array.from(set);
  }, [msgs.data, lead?.phone]);

  useEffect(() => {
    if (channelFilter !== "all") setComposeChannel(channelFilter);
    else if (availableChannels.length > 0 && !availableChannels.includes(composeChannel)) {
      setComposeChannel(availableChannels[0]!);
    }
  }, [channelFilter, availableChannels, composeChannel]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [visibleMsgs.length]);

  useEffect(() => {
    if (!tenantId || !lead?.id) return;
    const channel = supabase
      .channel(`inbox-realtime-${lead.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "whatsapp_messages",
          filter: `lead_id=eq.${lead.id}`,
        },
        () => {
          void qc.invalidateQueries({ queryKey: ["inbox", tenantId, lead.id] });
          void qc.invalidateQueries({ queryKey: ["wa", tenantId, lead.id] });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [tenantId, lead?.id, qc]);

  if (!lead) {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <PageHeader title="Conversas Multicanal" sub="WhatsApp, Instagram e Facebook em um só lugar" />
        <div className="rounded-2xl border border-border bg-card p-12 text-center shadow-xs">
          <MessageSquare className="mx-auto size-12 text-primary/50 mb-3" />
          <h3 className="text-lg font-bold text-foreground">Nenhum cliente cadastrado ainda</h3>
          <p className="text-sm text-muted-foreground max-w-md mx-auto mt-1 mb-6">
            Adicione seu primeiro lead pelo Funil de Vendas ou pela aba Contatos para iniciar conversas.
          </p>
          <Button asChild className="bg-primary hover:bg-[#A84F2E] text-white">
            <Link to="/pipeline">Ir para o Funil de Vendas</Link>
          </Button>
        </div>
      </div>
    );
  }

  const cleanPhone = lead.phone ? toE164(lead.phone) : "";
  const meta = CHANNEL_META[composeChannel];

  const doSend = async (msgText: string) => {
    if (!msgText.trim() || !tenantId) return;
    setBusy("send");
    try {
      const res = await send({
        data: {
          tenantId,
          leadId: lead.id,
          text: msgText.trim(),
          channel: composeChannel,
        },
      });

      if (!res.ok) {
        toast.error(res.error || "Não foi possível enviar");
        return;
      }

      setText("");
      toast.success(`Mensagem registrada em ${CHANNEL_META[composeChannel].label}!`);
      await qc.invalidateQueries({ queryKey: ["inbox", tenantId, lead.id] });
      await qc.invalidateQueries({ queryKey: ["wa", tenantId, lead.id] });
      void refresh();

      if (composeChannel === "whatsapp" && openInWhatsApp && cleanPhone) {
        const waLink = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(msgText.trim())}`;
        window.open(waLink, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro no envio");
    } finally {
      setBusy("");
    }
  };

  const handleSaveClientReply = async () => {
    if (!replyText.trim() || !tenantId) return;
    setBusy("receive");
    try {
      const res = await receive({
        data: {
          tenantId,
          leadId: lead.id,
          text: replyText.trim(),
          channel: replyChannel,
        },
      });
      if (res.ok) {
        toast.success(`Resposta do cliente registrada (${CHANNEL_META[replyChannel].label})!`);
        setReplyText("");
        setReplyDialogOpen(false);
        await qc.invalidateQueries({ queryKey: ["inbox", tenantId, lead.id] });
      await qc.invalidateQueries({ queryKey: ["wa", tenantId, lead.id] });
        void refresh();
      } else {
        toast.error(res.error || "Não foi possível registrar");
      }
    } finally {
      setBusy("");
    }
  };

  const suggest = async () => {
    setBusy("ai");
    setTip("");
    try {
      const res = await ai({
        data: {
          kind: "coach" as any,
          text: `Você é um vendedor especialista no WhatsApp, Instagram e Facebook. Sugira uma resposta curta e persuasiva em português brasileiro no canal ${CHANNEL_META[composeChannel].label}. Dados do cliente: nome ${lead.name}${lead.company ? ` da empresa ${lead.company}` : ""}, etapa ${lead.stage}, valor R$${lead.value}. Últimas mensagens: ${(msgs.data ?? []).slice(-6).map((m: any) => `${m.direction === "in" ? "Cliente" : "Vendedor"} [${m.channel}]: ${m.body}`).join(" | ") || "Nenhuma mensagem anterior"}. Escreva apenas a resposta sugerida, pronta para enviar.`,
        },
      } as any);
      setTip(res.text || "");
    } catch {
      toast.error("IA indisponível no momento");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-4 h-[calc(100vh-7rem)] min-h-[600px] flex flex-col">
      <PageHeader
        title="Conversas Multicanal"
        sub="WhatsApp, Instagram e Facebook integrados em uma única caixa de entrada"
        right={
          <div className="hidden sm:flex items-center gap-2 text-xs font-medium text-muted-foreground bg-muted/50 px-3 py-1.5 rounded-lg border">
            <div className="size-2 rounded-full bg-green-500 animate-pulse" /> Canais conectados ao CRM
          </div>
        }
      />

      <div className="flex-1 min-h-0 grid gap-4 lg:grid-cols-[320px_1fr] xl:grid-cols-[340px_1fr_280px]">
        {/* COLUNA 1: Lista de Clientes */}
        <section className="flex flex-col rounded-2xl border border-border bg-card shadow-xs overflow-hidden min-h-0">
          <div className="p-3 border-b bg-card space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm">Clientes</h3>
              <Button variant="ghost" size="icon" className="size-7" onClick={() => nav({ to: "/contatos" })} title="Adicionar Contato">
                <PlusCircle className="size-4" />
              </Button>
            </div>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                placeholder="Buscar por nome ou número…"
                className="pl-9 h-9 bg-muted/30 border-transparent focus-visible:bg-background focus-visible:border-primary"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {filteredLeads.length === 0 ? (
              <p className="text-center text-xs text-muted-foreground py-8">Nenhum cliente encontrado.</p>
            ) : (
              filteredLeads.map((l) => {
                const active = l.id === lead.id;
                return (
                  <button
                    key={l.id}
                    onClick={() => {
                      setActive(l.id);
                      select(l.id);
                      setTip("");
                    }}
                    className={cn(
                      "w-full flex items-center gap-3 rounded-xl p-2.5 text-left transition-colors border",
                      active ? "bg-primary/10 border-primary/20" : "hover:bg-muted/60 border-transparent"
                    )}
                  >
                    <div className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-full font-bold text-sm",
                      active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                    )}>
                      {l.name.substring(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between items-baseline gap-2">
                        <p className={cn("truncate font-semibold text-sm", active ? "text-primary" : "text-foreground")}>
                          {l.name}
                        </p>
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground mt-0.5">
                        {l.company ? `${l.company} • ` : ""}{l.phone || "Sem telefone"}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* COLUNA 2: Chat Principal */}
        <section className="flex flex-col rounded-2xl border border-border bg-[#F0F2F5] dark:bg-[#111B21] shadow-xs overflow-hidden min-h-0 relative">
          <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-card/95 backdrop-blur px-4 py-3 z-10">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary font-bold">
                {lead.name.substring(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-sm truncate text-foreground flex items-center gap-2">
                  {lead.name}
                  {lead.phone && (
                    <a href={`tel:${lead.phone}`} className="text-muted-foreground hover:text-primary transition-colors" title="Ligar">
                      <Phone className="size-3.5" />
                    </a>
                  )}
                </h3>
                <p className="text-[11px] text-muted-foreground truncate">
                  {lead.company ? `${lead.company} • ` : ""}{lead.stage}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {cleanPhone && (
                <Button asChild variant="outline" size="sm" className="hidden sm:flex h-8 rounded-lg text-xs font-medium bg-background">
                  <a href={`https://wa.me/${cleanPhone}`} target="_blank" rel="noreferrer">
                    <ExternalLink className="mr-1.5 size-3.5" /> Abrir WhatsApp
                  </a>
                </Button>
              )}
              <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={() => nav({ to: '/pipeline', search: { lead: lead.id } as any })} title="Ver no Funil">
                <ArrowRight className="size-4" />
              </Button>
            </div>
          </div>

          <div className="px-4 py-2 border-b border-border/40 bg-card/80 flex flex-wrap gap-2">
            {CHANNELS.map((c) => {
              const Icon = c.icon;
              const active = channelFilter === c.id;
              const count = c.id === "all" ? (msgs.data?.length ?? 0) : (msgs.data ?? []).filter((m) => m.channel === c.id).length;
              return (
                <button
                  key={c.id}
                  onClick={() => setChannelFilter(c.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold border transition-colors",
                    active ? "bg-primary/10 border-primary/30 text-primary" : "bg-background border-border text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon className={cn("size-3.5", active ? "text-primary" : c.color)} />
                  {c.label}
                  <span className="opacity-70">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3 z-0 scroll-smooth">
            {msgs.isPending ? (
              <div className="flex justify-center py-10"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
            ) : visibleMsgs.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center space-y-3 opacity-60">
                <div className="size-16 rounded-full bg-background border shadow-sm flex items-center justify-center">
                  <MessageSquare className="size-8 text-muted-foreground" />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">Nenhuma mensagem neste canal</p>
                  <p className="text-xs text-muted-foreground max-w-[250px] mt-1">
                    O histórico unificado de WhatsApp, Instagram e Facebook aparece aqui.
                  </p>
                </div>
              </div>
            ) : (
              visibleMsgs.map((m: any) => {
                const out = m.direction === "out";
                const ch = normalizeChannel(m.channel);
                const cm = CHANNEL_META[ch];
                const Icon = cm.icon;
                return (
                  <div key={m.id} className={cn("flex flex-col max-w-[85%] sm:max-w-[75%]", out ? "ml-auto items-end" : "mr-auto items-start")}>
                    <div className={cn("mb-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium", cm.badge)}>
                      <Icon className="size-3" /> {cm.label}
                    </div>
                    <div
                      className={cn(
                        "px-3 py-2 text-[13.5px] leading-relaxed shadow-sm relative group",
                        out
                          ? cn("rounded-2xl rounded-tr-sm", ch === "whatsapp" ? cm.bubble : cm.bubble)
                          : "bg-white dark:bg-[#202C33] text-foreground rounded-2xl rounded-tl-sm border border-border/10 dark:border-none"
                      )}
                    >
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      <div className={cn(
                        "flex items-center justify-end gap-1 mt-1 text-[10px]",
                        out ? (ch === "whatsapp" ? "text-[#667781]" : "text-white/80") : "text-muted-foreground"
                      )}>
                        {new Date(m.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                        {out && (
                          <span className="ml-0.5" title={m.status}>
                            {m.status === "read" ? <CheckCheck className="size-3.5 text-[#53BDEB]" /> : <Check className="size-3.5" />}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="p-3 bg-card border-t border-border/60 z-10 w-full mb-safe">
            {tip && (
              <div className="mb-3 mx-1 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm animate-in fade-in slide-in-from-bottom-2">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-bold text-primary flex items-center gap-1.5 text-xs">
                    <Bot className="size-3.5" /> Sugestão da IA ({meta.label})
                  </span>
                  <button onClick={() => setTip("")} className="text-muted-foreground hover:text-foreground text-xs px-1">Fechar</button>
                </div>
                <p className="text-foreground/90 text-[13px] leading-relaxed mb-2">{tip}</p>
                <Button size="sm" className="h-7 text-xs bg-primary/10 text-primary hover:bg-primary/20" onClick={() => { setText(tip); setTip(""); }}>
                  Usar texto
                </Button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 mb-2 px-1">
              <span className="text-[11px] text-muted-foreground">Canal:</span>
              {(["whatsapp", "instagram", "facebook"] as Channel[]).map((c) => {
                const cm = CHANNEL_META[c];
                const Icon = cm.icon;
                const active = composeChannel === c;
                return (
                  <button
                    key={c}
                    onClick={() => setComposeChannel(c)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium border",
                      active ? cm.badge + " border-transparent" : "bg-background border-border text-muted-foreground"
                    )}
                  >
                    <Icon className="size-3.5" /> {cm.label}
                  </button>
                );
              })}
              <span className="ml-auto text-[11px] text-muted-foreground hidden sm:inline">
                {composeChannel === "whatsapp" ? (openInWhatsApp ? "Abre WhatsApp Web após salvar" : "Somente registra no CRM") : "Envio via API quando configurado"}
              </span>
            </div>

            <form
              className="flex items-end gap-2 bg-muted/40 p-1.5 rounded-[24px] border border-border/50 focus-within:border-primary/40 focus-within:bg-background transition-colors"
              onSubmit={(e) => {
                e.preventDefault();
                void doSend(text);
              }}
            >
              <Button type="button" variant="ghost" size="icon" className="shrink-0 rounded-full text-muted-foreground hover:text-primary" onClick={suggest} disabled={busy === "ai" || !lead} title="Sugerir resposta com IA">
                {busy === "ai" ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="size-5" />}
              </Button>

              <Textarea
                placeholder={`Mensagem via ${meta.label}...`}
                className="min-h-[44px] max-h-32 resize-none border-0 bg-transparent py-3 px-2 focus-visible:ring-0 shadow-none text-[14px]"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void doSend(text);
                  }
                }}
              />

              <Button type="submit" size="icon" className="shrink-0 rounded-full size-11 mb-0.5 shadow-sm" disabled={busy === "send" || !text.trim()}>
                {busy === "send" ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5 ml-0.5" />}
              </Button>
            </form>

            <div className="mt-2 flex items-center justify-between px-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-[70%]">
                {SNIPPETS.map((s, i) => (
                  <button key={i} type="button" onClick={() => setText(s)} className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[10px] font-medium text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors">
                    {s.substring(0, 20)}...
                  </button>
                ))}
              </div>

              <Dialog open={replyDialogOpen} onOpenChange={setReplyDialogOpen}>
                <DialogTrigger asChild>
                  <button type="button" className="text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1 shrink-0">
                    <User className="size-3" /> Registrar resposta
                  </button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-md">
                  <DialogHeader>
                    <DialogTitle>Registrar resposta do cliente</DialogTitle>
                  </DialogHeader>
                  <div className="py-2 space-y-3">
                    <p className="text-sm text-muted-foreground">Registre manualmente no histórico do CRM quando a resposta veio por um canal não sincronizado automaticamente.</p>
                    <div className="flex gap-2 flex-wrap">
                      {(["whatsapp", "instagram", "facebook"] as Channel[]).map((c) => {
                        const cm = CHANNEL_META[c];
                        const Icon = cm.icon;
                        return (
                          <button key={c} type="button" onClick={() => setReplyChannel(c)} className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs border", replyChannel === c ? cm.badge + " border-transparent" : "bg-background")}>
                            <Icon className="size-3.5" /> {cm.label}
                          </button>
                        );
                      })}
                    </div>
                    <Textarea
                      placeholder={`O que o ${lead.name.split(" ")[0]} respondeu no ${CHANNEL_META[replyChannel].label}?`}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      className="min-h-[100px]"
                    />
                  </div>
                  <DialogFooter>
                    <Button variant="ghost" onClick={() => setReplyDialogOpen(false)}>Cancelar</Button>
                    <Button onClick={handleSaveClientReply} disabled={!replyText.trim() || busy === "receive"}>
                      {busy === "receive" ? <Loader2 className="size-4 animate-spin mr-2" /> : null}
                      Salvar no Histórico
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </section>

        {/* COLUNA 3: Contexto / IA */}
        <aside className="hidden xl:flex flex-col gap-4 min-h-0 overflow-y-auto pr-1">
          <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 space-y-3 shadow-xs">
            <div className="flex items-center gap-2 text-primary">
              <Bot className="size-5" />
              <h3 className="font-bold text-sm">Copiloto da Conversa</h3>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              O CRM unifica o histórico por cliente. Responda no canal certo sem perder contexto.
            </p>
            <div className="space-y-2 pt-1">
              <Button variant="outline" size="sm" className="w-full justify-start text-xs h-8 bg-background border-primary/20 hover:bg-primary/10 text-primary" onClick={suggest} disabled={busy === "ai"}>
                <Sparkles className="size-3.5 mr-2" /> Sugerir resposta
              </Button>
              <Button variant="outline" size="sm" className="w-full justify-start text-xs h-8 bg-background" asChild>
                <Link to="/propostas" search={{ leadId: lead.id } as any}>
                  <ExternalLink className="size-3.5 mr-2" /> Gerar Proposta / PIX
                </Link>
              </Button>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-4 shadow-xs space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Canais nesta conversa</h4>
            <div className="space-y-2">
              {(["whatsapp", "instagram", "facebook"] as Channel[]).map((c) => {
                const cm = CHANNEL_META[c];
                const Icon = cm.icon;
                const count = (msgs.data ?? []).filter((m) => m.channel === c).length;
                const configured = c === "whatsapp" ? !!lead.phone : count > 0;
                return (
                  <div key={c} className="flex items-center justify-between rounded-xl border border-border/60 p-2.5">
                    <div className="flex items-center gap-2 text-sm">
                      <Icon className={cn("size-4", cm.badge.split(" ")[1])} />
                      <span>{cm.label}</span>
                    </div>
                    <span className={cn("text-[11px] font-medium", configured ? "text-foreground" : "text-muted-foreground")}>
                      {count > 0 ? `${count} msg` : configured ? "Disponível" : "Aguardando conexão"}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="rounded-xl bg-muted/40 p-3 text-[11px] text-muted-foreground leading-relaxed">
              <ShieldAlert className="inline size-3.5 mr-1" />
              Instagram e Facebook recebem/enviam pela API Meta quando a integração estiver configurada na Central de Integrações. WhatsApp já funciona com o fluxo atual.
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-4 shadow-xs space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Ficha do Cliente</h4>
            <div className="space-y-3 text-sm">
              <div>
                <span className="text-[11px] text-muted-foreground block mb-0.5">Telefone / ID</span>
                <span className="font-medium">{lead.phone || "Não cadastrado"}</span>
              </div>
              <div>
                <span className="text-[11px] text-muted-foreground block mb-0.5">Empresa</span>
                <span className="font-medium">{lead.company || "Não informada"}</span>
              </div>
              <div>
                <span className="text-[11px] text-muted-foreground block mb-0.5">Etapa do Funil</span>
                <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-semibold capitalize">
                  {lead.stage}
                </span>
              </div>
              {lead.value > 0 && (
                <div>
                  <span className="text-[11px] text-muted-foreground block mb-0.5">Valor Estimado</span>
                  <span className="font-medium text-emerald-600 dark:text-emerald-400">
                    {lead.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                  </span>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
