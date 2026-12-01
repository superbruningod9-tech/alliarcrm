import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  User,
  Mail,
  Phone,
  Linkedin,
  Instagram,
  Globe,
  Copy,
  Sparkles,
  Trophy,
  Award,
  Zap,
  TrendingUp,
  Share2,
  QrCode,
  ShieldCheck,
  Building,
  Check,
  ExternalLink,
  MessageCircle,
  Eye,
  Edit3,
  BadgeCheck,
  Shield,
} from "lucide-react";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useApp } from "@/lib/store";
import { toE164 } from "@/lib/whatsapp";
import { seo } from "@/lib/seo";
import { brl } from "@/lib/pix";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AvatarUpload } from "@/components/alliar/AvatarUpload";
import {
  CoverUpload,
  type CoverConfig,
  type CoverType,
  GRADIENT_PALETTE,
} from "@/components/alliar/CoverUpload";

export const Route = createFileRoute("/_authenticated/perfil")({
  head: () =>
    seo(
      "Meu Perfil · Alliar CRM",
      "Identidade pública do vendedor, foto de perfil, capa personalizada, bio comercial e cartão de visitas digital."
    ),
  component: ProfilePage,
});

export interface FullProfileData {
  name: string;
  avatarUrl: string;
  role: string;
  bio: string;
  phone: string;
  whatsapp: string;
  linkedin: string;
  instagram: string;
  website: string;
  cover: CoverConfig;
}

const DEFAULT_COVER: CoverConfig = {
  type: "gradient",
  value: GRADIENT_PALETTE[0].style,
  positionY: 50,
};

function ProfilePage() {
  const { user } = useAuth();
  const app = useApp();
  const queryClient = useQueryClient();

  const [saving, setSaving] = useState(false);
  const [qrModal, setQrModal] = useState(false);
  const [activeViewTab, setActiveViewTab] = useState<"card" | "edit">("card");

  // Dados do formulário
  const [name, setName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [role, setRole] = useState("Executivo de Vendas & Negociação B2B");
  const [bio, setBio] = useState(
    "Especialista em atendimento consultivo e fechamento de novos negócios pelo WhatsApp."
  );
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [instagram, setInstagram] = useState("");
  const [website, setWebsite] = useState("");
  const [cover, setCover] = useState<CoverConfig>(DEFAULT_COVER);

  // 1. SUPABASE COMO FONTE PRINCIPAL DE DADOS DO PERFIL
  const profileQuery = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: async () => {
      if (!user?.id) return null;
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (error) {
        console.warn("Aviso ao consultar perfil no Supabase:", error);
      }
      return data;
    },
    enabled: !!user?.id,
  });

  // 2. CARREGAMENTO E SINCRONIZAÇÃO (Supabase prioritário -> localStorage como cache)
  useEffect(() => {
    const p = profileQuery.data;

    // Se o Supabase retornou dados, ele é a autoridade máxima
    if (p) {
      if (p.display_name) setName(p.display_name);
      if (p.avatar_url) setAvatarUrl(p.avatar_url);
      if (p.role) setRole(p.role);
      if (p.bio) setBio(p.bio);
      if (p.phone) setPhone(p.phone);
      if (p.whatsapp) setWhatsapp(p.whatsapp);
      if (p.linkedin) setLinkedin(p.linkedin);
      if (p.instagram) setInstagram(p.instagram);
      if (p.website) setWebsite(p.website);

      if (p.cover_type && p.cover_value) {
        setCover({
          type: (p.cover_type as CoverType) || "gradient",
          value: p.cover_value,
          positionY: typeof p.cover_position === "number" ? p.cover_position : 50,
        });
      }

      // Atualiza o cache local silenciosamente para modo offline/stale
      if (user?.id) {
        try {
          const cacheData: FullProfileData = {
            name: p.display_name || "",
            avatarUrl: p.avatar_url || "",
            role: p.role || role,
            bio: p.bio || bio,
            phone: p.phone || phone,
            whatsapp: p.whatsapp || whatsapp || phone,
            linkedin: p.linkedin || linkedin,
            instagram: p.instagram || instagram,
            website: p.website || website,
            cover: p.cover_type && p.cover_value
              ? {
                  type: (p.cover_type as CoverType) || "gradient",
                  value: p.cover_value,
                  positionY: typeof p.cover_position === "number" ? p.cover_position : 50,
                }
              : cover,
          };
          localStorage.setItem(`alliar:profile_card:${user.id}`, JSON.stringify(cacheData));
        } catch {}
      }
      return;
    }

    // Se ainda não carregou do Supabase ou offline, usa cache temporário do localStorage
    if (user?.id) {
      try {
        const raw = localStorage.getItem(`alliar:profile_card:${user.id}`);
        if (raw) {
          const saved: Partial<FullProfileData> = JSON.parse(raw);
          if (saved.name) setName(saved.name);
          if (saved.avatarUrl) setAvatarUrl(saved.avatarUrl);
          if (saved.role) setRole(saved.role);
          if (saved.bio) setBio(saved.bio);
          if (saved.phone) setPhone(saved.phone);
          if (saved.whatsapp) setWhatsapp(saved.whatsapp);
          if (saved.linkedin) setLinkedin(saved.linkedin);
          if (saved.instagram) setInstagram(saved.instagram);
          if (saved.website) setWebsite(saved.website);
          if (saved.cover) setCover(saved.cover);
        }
      } catch (err) {
        console.warn("Falha ao ler cache local:", err);
      }
    }
  }, [profileQuery.data, user?.id]);

  // 3. REGRA REAL DE VERIFICAÇÃO DO VENDEDOR (NÃO-FICTÍCIA)
  const isVerified = useMemo(() => {
    // A) Vendedor com confirmação explícita de verificação no banco
    if (profileQuery.data?.is_verified === true) return true;
    // B) E-mail confirmado no Supabase Auth
    if (user?.email_confirmed_at && user.email_confirmed_at.length > 0) return true;
    // C) Usuário com papel de Administrador do sistema
    if (app.isAdmin) return true;
    return false;
  }, [profileQuery.data?.is_verified, user?.email_confirmed_at, app.isAdmin]);

  // 4. ESTATÍSTICAS DE VENDAS REAIS DESTE VENDEDOR NO CRM
  const myStats = useMemo(() => {
    const myLeads = app.leads.filter((l) => l.ownerId === user?.id || l.owner === "Você");
    const wonLeads = myLeads.filter((l) => l.stage === "ganho");
    const totalWon = wonLeads.reduce((s, l) => s + (l.value || 0), 0);
    const conversionRate =
      myLeads.length > 0 ? Math.round((wonLeads.length / myLeads.length) * 100) : 0;
    return {
      totalLeads: myLeads.length,
      wonCount: wonLeads.length,
      totalWon,
      conversionRate,
    };
  }, [app.leads, user?.id]);

  // 5. SALVAR NO SUPABASE COMO FONTE PRINCIPAL (com fallback resiliente)
  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user) {
      toast.error("Usuário não autenticado.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        id: user.id,
        display_name: name.trim(),
        avatar_url: avatarUrl.trim(),
        role: role.trim(),
        bio: bio.trim(),
        phone: phone.trim(),
        whatsapp: (whatsapp || phone).trim(),
        linkedin: linkedin.trim(),
        instagram: instagram.trim(),
        website: website.trim(),
        cover_type: cover.type,
        cover_value: cover.value,
        cover_position: cover.positionY,
        updated_at: new Date().toISOString(),
      };

      // Gravação direta no Supabase (Fonte Principal)
      const { error: fullError } = await supabase
        .from("profiles")
        .upsert(payload)
        .eq("id", user.id);

      if (fullError) {
        console.warn("Aviso ao salvar colunas estendidas no Supabase:", fullError);

        // Fallback para colunas básicas no banco caso as novas colunas ainda não estejam aplicadas no PostgreSQL
        const { error: basicError } = await supabase
          .from("profiles")
          .update({
            display_name: name.trim(),
            avatar_url: avatarUrl.trim(),
          })
          .eq("id", user.id);

        if (basicError) {
          throw new Error(`Erro ao salvar no banco Supabase: ${basicError.message}`);
        }

        toast.info(
          "Dados básicos salvos no Supabase. Para persistir capa e redes na nuvem, aplique a migração SQL no painel."
        );
      }

      // Espelha no cache local para navegação instantânea e offline
      const fullData: FullProfileData = {
        name: name.trim(),
        avatarUrl: avatarUrl.trim(),
        role: role.trim(),
        bio: bio.trim(),
        phone: phone.trim(),
        whatsapp: (whatsapp || phone).trim(),
        linkedin: linkedin.trim(),
        instagram: instagram.trim(),
        website: website.trim(),
        cover,
      };
      localStorage.setItem(`alliar:profile_card:${user.id}`, JSON.stringify(fullData));

      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      await queryClient.invalidateQueries({ queryKey: ["profile-avatar"] });
      await queryClient.invalidateQueries({ queryKey: ["crm"] });
      await app.refresh();
      toast.success("Perfil e Cartão de Visitas sincronizados com sucesso!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar perfil.");
    } finally {
      setSaving(false);
    }
  };

  // Link público do WhatsApp com mensagem de apresentação
  const digitalCardUrl = useMemo(() => {
    const rawNumber = whatsapp || phone;
    const cleanPhone = toE164(rawNumber);
    if (cleanPhone && cleanPhone.length >= 12) {
      const msg = encodeURIComponent(
        `Olá! Aqui é ${name || "da equipe Alliar"}. Como posso te ajudar hoje?`
      );
      return `https://wa.me/${cleanPhone}?text=${msg}`;
    }
    if (typeof window !== "undefined") return window.location.origin;
    return "https://alliar.com.br";
  }, [whatsapp, phone, name]);

  const initials = useMemo(() => {
    const clean = (name || user?.email || "U").trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      return `${parts[0]?.[0] || ""}${parts[parts.length - 1]?.[0] || ""}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }, [name, user?.email]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-20">
      {/* ========================================================= */}
      {/* SEÇÃO PRINCIPAL ESTILO FACEBOOK: CAPA + FOTO SOBREPOSTA   */}
      {/* ========================================================= */}
      <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        {/* BANNER DE CAPA GRANDE */}
        <div className="relative h-48 sm:h-64 md:h-72 w-full overflow-hidden bg-slate-900 select-none">
          {cover.type === "image" ? (
            <img
              src={cover.value}
              alt="Capa do Perfil"
              className="size-full object-cover transition-all duration-300"
              style={{ objectPosition: `center ${cover.positionY}%` }}
            />
          ) : cover.type === "solid" ? (
            <div className="size-full transition-all" style={{ backgroundColor: cover.value }} />
          ) : (
            <div className={`size-full bg-gradient-to-r ${cover.value} transition-all duration-500`} />
          )}

          {/* Gradiente escuro inferior para realce */}
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/60 to-transparent pointer-events-none" />

          {/* Botão de Editar Capa (Canto Superior Direito) com isolamento por usuário */}
          <div className="absolute top-4 right-4 z-10">
            <CoverUpload
              cover={cover}
              userId={user?.id}
              onChange={(newCover) => {
                setCover(newCover);
                // Atualiza cache local imediatamente
                if (user?.id) {
                  try {
                    const raw = localStorage.getItem(`alliar:profile_card:${user.id}`);
                    const obj = raw ? JSON.parse(raw) : {};
                    obj.cover = newCover;
                    localStorage.setItem(`alliar:profile_card:${user.id}`, JSON.stringify(obj));
                  } catch {}
                }
              }}
            />
          </div>
        </div>

        {/* ÁREA INFERIOR: FOTO SOBREPOSTA + NOME + AÇÕES RÁPIDAS */}
        <div className="relative px-6 pb-6 pt-0">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-16 sm:-mt-20 md:-mt-24 mb-4">
            {/* Foto de Perfil com Sobreposição Estilo Facebook */}
            <div className="relative group self-center sm:self-auto">
              <div className="size-32 sm:size-36 md:size-40 rounded-full border-4 border-card bg-muted shadow-xl overflow-hidden flex items-center justify-center text-4xl font-black text-primary select-none ring-1 ring-border/50">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={name} className="size-full object-cover" />
                ) : (
                  <div className="size-full flex items-center justify-center bg-gradient-to-br from-primary/20 via-muted to-primary/5 text-primary font-bold">
                    <span>{initials}</span>
                  </div>
                )}
              </div>

              {/* Botão flutuante de câmera para alterar foto com isolamento por usuário */}
              <div className="absolute bottom-1 right-1 z-10">
                <AvatarUpload
                  avatarUrl={avatarUrl}
                  userName={name}
                  userId={user?.id}
                  onChange={(newUrl) => {
                    setAvatarUrl(newUrl);
                    if (user?.id) {
                      try {
                        const raw = localStorage.getItem(`alliar:profile_card:${user.id}`);
                        const obj = raw ? JSON.parse(raw) : {};
                        obj.avatarUrl = newUrl;
                        localStorage.setItem(`alliar:profile_card:${user.id}`, JSON.stringify(obj));
                      } catch {}
                      void supabase
                        .from("profiles")
                        .upsert({ id: user.id, avatar_url: newUrl, display_name: name.trim() || "Vendedor" })
                        .then(({ error }) => {
                          if (!error) {
                            void queryClient.invalidateQueries({ queryKey: ["profile-avatar", user.id] });
                            void queryClient.invalidateQueries({ queryKey: ["crm"] });
                          }
                        });
                    }
                  }}
                />
              </div>

              {/* Indicador de Status Ativo no CRM */}
              <span
                className="absolute top-2 right-2 flex size-4 items-center justify-center rounded-full bg-emerald-500 ring-2 ring-card shadow"
                title="Vendedor Ativo no CRM"
              >
                <span className="size-1.5 rounded-full bg-white animate-pulse" />
              </span>
            </div>

            {/* Ações Rápidas no Cabeçalho */}
            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-2 pt-2 sm:pt-0">
              <Button
                variant={activeViewTab === "card" ? "default" : "outline"}
                size="sm"
                onClick={() => setActiveViewTab("card")}
                className="gap-1.5 text-xs rounded-xl shadow-xs"
              >
                <Eye className="size-3.5" />
                Ver Cartão
              </Button>

              <Button
                variant={activeViewTab === "edit" ? "default" : "outline"}
                size="sm"
                onClick={() => setActiveViewTab("edit")}
                className="gap-1.5 text-xs rounded-xl shadow-xs"
              >
                <Edit3 className="size-3.5" />
                Editar Dados
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setQrModal(true)}
                className="gap-1.5 text-xs rounded-xl"
              >
                <QrCode className="size-3.5 text-primary" />
                QR Code
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const publicUrl =
                    typeof window !== "undefined" && user?.id
                      ? `${window.location.origin}/vendedor/${user.id}`
                      : digitalCardUrl;
                  void navigator.clipboard.writeText(publicUrl);
                  toast.success("Link público do seu cartão copiado!");
                }}
                className="gap-1.5 text-xs rounded-xl"
              >
                <Copy className="size-3.5" />
                Copiar Link Público
              </Button>

              {user?.id && (
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="gap-1.5 text-xs rounded-xl"
                >
                  <a href={`/vendedor/${user.id}`} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-3.5 text-primary" />
                    Abrir Página Pública
                  </a>
                </Button>
              )}
            </div>
          </div>

          {/* Nome Comercial, Cargo e Selo Real de Verificação */}
          <div className="space-y-1.5 text-center sm:text-left">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
                {name || "Seu Nome Comercial"}
              </h1>

              {/* Selo Condicional Baseado em Regra Real (Supabase Auth / is_verified) */}
              {isVerified ? (
                <span
                  className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 border border-emerald-500/20"
                  title="Identidade comercial e e-mail verificados no sistema"
                >
                  <BadgeCheck className="size-3.5 text-emerald-500" /> Vendedor Verificado
                </span>
              ) : (
                <span
                  className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground inline-flex items-center gap-1 border border-border"
                  title="Perfil comercial Alliar (confirmação institucional pendente)"
                >
                  <Shield className="size-3.5 text-muted-foreground" /> Perfil Comercial
                </span>
              )}
            </div>

            <p className="text-sm sm:text-base font-medium text-muted-foreground">{role}</p>

            {/* Bio Resumida */}
            {bio && (
              <p className="text-xs sm:text-sm text-foreground/80 max-w-2xl leading-relaxed pt-1">
                "{bio}"
              </p>
            )}

            {/* Badges de Contato no Cabeçalho */}
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 text-xs text-muted-foreground pt-2">
              <span className="flex items-center gap-1 font-medium">
                <Building className="size-3.5 text-primary" /> Alliar CRM
              </span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <Mail className="size-3.5" /> {user?.email}
              </span>
              {(whatsapp || phone) && (
                <>
                  <span>•</span>
                  <span className="flex items-center gap-1 font-mono font-medium text-emerald-600 dark:text-emerald-400">
                    <MessageCircle className="size-3.5" /> {whatsapp || phone}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* PAINEL DE CONQUISTAS & MÉTRICAS PESSOAIS DO VENDEDOR      */}
      {/* ========================================================= */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border bg-card p-4 shadow-2xs space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-semibold">Vendas Ganhas</span>
            <Trophy className="size-4 text-amber-500" />
          </div>
          <p className="text-2xl font-bold tracking-tight text-foreground">{myStats.wonCount}</p>
          <p className="text-[11px] text-muted-foreground">negócios fechados no CRM</p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-2xs space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-semibold">Receita Gerada</span>
            <TrendingUp className="size-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
            {brl(myStats.totalWon)}
          </p>
          <p className="text-[11px] text-muted-foreground">volume financeiro total</p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-2xs space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-semibold">Taxa de Conversão</span>
            <Award className="size-4 text-blue-500" />
          </div>
          <p className="text-2xl font-bold tracking-tight text-foreground">
            {myStats.conversionRate}%
          </p>
          <p className="text-[11px] text-muted-foreground">de conversão pessoal</p>
        </div>

        <div className="rounded-2xl border bg-card p-4 shadow-2xs space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-semibold">Pipeline Ativo</span>
            <Zap className="size-4 text-purple-500" />
          </div>
          <p className="text-2xl font-bold tracking-tight text-foreground">{myStats.totalLeads}</p>
          <p className="text-[11px] text-muted-foreground">clientes em carteira</p>
        </div>
      </section>

      {/* ========================================================= */}
      {/* ABAS PRINCIPAIS: CARTÃO DIGITAL vs EDIÇÃO DE INFORMAÇÕES  */}
      {/* ========================================================= */}
      <Tabs
        value={activeViewTab}
        onValueChange={(v) => setActiveViewTab(v as any)}
        className="w-full space-y-4"
      >
        <div className="flex items-center justify-between border-b pb-2">
          <TabsList className="rounded-xl h-10 p-1">
            <TabsTrigger value="card" className="text-xs font-semibold gap-1.5 rounded-lg">
              <Eye className="size-3.5" /> Cartão de Visitas Digital
            </TabsTrigger>
            <TabsTrigger value="edit" className="text-xs font-semibold gap-1.5 rounded-lg">
              <Edit3 className="size-3.5" /> Editar Informações
            </TabsTrigger>
          </TabsList>

          {activeViewTab === "edit" && (
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() => handleSaveProfile()}
              className="rounded-xl text-xs gap-1.5 px-4 font-semibold shadow-xs"
            >
              <Check className="size-3.5" />
              {saving ? "Salvando..." : "Salvar Alterações"}
            </Button>
          )}
        </div>

        {/* ========================================================= */}
        {/* ABA 1: VISUALIZAÇÃO DO CARTÃO DE VISITAS PROFISSIONAL     */}
        {/* ========================================================= */}
        <TabsContent value="card" className="space-y-6 pt-2">
          <div className="mx-auto max-w-2xl">
            <div className="rounded-3xl border bg-card shadow-lg overflow-hidden transition-all">
              {/* Topo do Cartão com Mini-Capa */}
              <div className="relative h-28 w-full overflow-hidden select-none">
                {cover.type === "image" ? (
                  <img
                    src={cover.value}
                    alt="Capa"
                    className="size-full object-cover"
                    style={{ objectPosition: `center ${cover.positionY}%` }}
                  />
                ) : cover.type === "solid" ? (
                  <div className="size-full" style={{ backgroundColor: cover.value }} />
                ) : (
                  <div className={`size-full bg-gradient-to-r ${cover.value}`} />
                )}
                <div className="absolute top-3 right-3 bg-black/40 backdrop-blur-md px-2.5 py-0.5 rounded-full text-[11px] font-semibold text-white/90 border border-white/20">
                  Alliar Business Card
                </div>
              </div>

              {/* Corpo do Cartão */}
              <div className="px-6 pb-6 pt-0 relative">
                {/* Avatar Sobreposto */}
                <div className="flex justify-between items-end -mt-12 mb-3">
                  <div className="size-24 rounded-full border-4 border-card bg-muted shadow-md overflow-hidden flex items-center justify-center text-2xl font-black text-primary">
                    {avatarUrl ? (
                      <img src={avatarUrl} alt={name} className="size-full object-cover" />
                    ) : (
                      <span className="font-bold">{initials}</span>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setQrModal(true)}
                      className="rounded-xl text-xs gap-1 h-8"
                    >
                      <QrCode className="size-3.5 text-primary" /> QR Code
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(digitalCardUrl);
                        toast.success("Link do WhatsApp copiado!");
                      }}
                      className="rounded-xl text-xs gap-1 h-8"
                    >
                      <Share2 className="size-3.5" /> Compartilhar
                    </Button>
                  </div>
                </div>

                {/* Identificação */}
                <div className="space-y-1 mb-4">
                  <h3 className="text-xl font-bold text-foreground">
                    {name || "Vendedor Comercial"}
                  </h3>
                  <p className="text-xs font-semibold text-primary">{role}</p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    <Building className="size-3" /> Alliar CRM • Consultoria Especializada
                  </p>
                </div>

                {/* Bio Comercial */}
                {bio && (
                  <div className="p-3.5 rounded-2xl bg-muted/40 border mb-5 text-xs text-foreground/90 leading-relaxed">
                    {bio}
                  </div>
                )}

                {/* Botões de Ação Direta do Cartão */}
                <div className="space-y-2">
                  <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                    Canais de Contato Direto
                  </p>

                  <div className="grid gap-2 sm:grid-cols-2">
                    {/* WhatsApp */}
                    <a
                      href={digitalCardUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between p-3 rounded-xl border bg-emerald-500/10 hover:bg-emerald-500/15 border-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold text-xs transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <MessageCircle className="size-4 text-emerald-600 dark:text-emerald-400" />
                        <span>Conversar no WhatsApp</span>
                      </span>
                      <ExternalLink className="size-3 opacity-60" />
                    </a>

                    {/* Telefone */}
                    {phone ? (
                      <a
                        href={`tel:${toE164(phone)}`}
                        className="flex items-center justify-between p-3 rounded-xl border bg-muted/40 hover:bg-muted/70 text-foreground font-semibold text-xs transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <Phone className="size-4 text-blue-500" />
                          <span>Ligar: {phone}</span>
                        </span>
                        <ExternalLink className="size-3 opacity-60" />
                      </a>
                    ) : (
                      <div className="flex items-center p-3 rounded-xl border bg-muted/20 text-muted-foreground text-xs">
                        <Phone className="size-4 mr-2 opacity-50" />
                        <span>Telefone não cadastrado</span>
                      </div>
                    )}

                    {/* Email */}
                    <a
                      href={`mailto:${user?.email || ""}`}
                      className="flex items-center justify-between p-3 rounded-xl border bg-muted/40 hover:bg-muted/70 text-foreground font-semibold text-xs transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <Mail className="size-4 text-amber-500" />
                        <span className="truncate max-w-[180px]">{user?.email}</span>
                      </span>
                      <ExternalLink className="size-3 opacity-60" />
                    </a>

                    {/* LinkedIn */}
                    {linkedin ? (
                      <a
                        href={linkedin.startsWith("http") ? linkedin : `https://${linkedin}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between p-3 rounded-xl border bg-muted/40 hover:bg-muted/70 text-foreground font-semibold text-xs transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <Linkedin className="size-4 text-sky-600" />
                          <span>Perfil no LinkedIn</span>
                        </span>
                        <ExternalLink className="size-3 opacity-60" />
                      </a>
                    ) : (
                      <div className="flex items-center p-3 rounded-xl border bg-muted/20 text-muted-foreground text-xs">
                        <Linkedin className="size-4 mr-2 opacity-50" />
                        <span>LinkedIn não informado</span>
                      </div>
                    )}
                  </div>

                  {/* Redes Secundárias (Instagram e Site) */}
                  {(instagram || website) && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {instagram && (
                        <a
                          href={
                            instagram.startsWith("http")
                              ? instagram
                              : `https://instagram.com/${instagram.replace("@", "")}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-muted/30 hover:bg-muted/60 text-[11px] font-medium text-foreground transition-colors"
                        >
                          <Instagram className="size-3 text-rose-500" />
                          <span>{instagram.startsWith("@") ? instagram : `@${instagram}`}</span>
                        </a>
                      )}

                      {website && (
                        <a
                          href={website.startsWith("http") ? website : `https://${website}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-muted/30 hover:bg-muted/60 text-[11px] font-medium text-foreground transition-colors"
                        >
                          <Globe className="size-3 text-cyan-500" />
                          <span>Website / Portfólio</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ========================================================= */}
        {/* ABA 2: FORMULÁRIO DE EDIÇÃO DO PERFIL E CARTÃO            */}
        {/* ========================================================= */}
        <TabsContent value="edit" className="space-y-6 pt-2">
          <form onSubmit={handleSaveProfile} className="space-y-6">
            {/* INFORMAÇÕES PESSOAIS E APRESENTAÇÃO */}
            <section className="rounded-2xl border bg-card p-6 shadow-xs space-y-5">
              <div className="border-b pb-3">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <User className="size-4 text-primary" /> Apresentação & Dados Pessoais
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Estes dados definem como você aparece em propostas, mensagens e no cartão de visitas.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Nome Comercial Completo *
                  </label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Carlos Mendes"
                    required
                    maxLength={100}
                    className="rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Cargo ou Especialidade *
                  </label>
                  <Input
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    placeholder="Ex: Closer Especialista B2B"
                    required
                    maxLength={80}
                    className="rounded-xl"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Bio / Apresentação Comercial para Clientes
                  </label>
                  <Textarea
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Conte brevemente sobre sua experiência e como ajuda clientes no fechamento de negócios..."
                    rows={3}
                    maxLength={300}
                    className="rounded-xl text-sm leading-relaxed"
                  />
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>Aparece no cartão de visitas e na mensagem de apresentação.</span>
                    <span>{bio.length}/300 caracteres</span>
                  </div>
                </div>
              </div>
            </section>

            {/* FOTO E CAPA: GERENCIAMENTO RÁPIDO */}
            <section className="rounded-2xl border bg-card p-6 shadow-xs space-y-4">
              <div className="border-b pb-3">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <Sparkles className="size-4 text-amber-500" /> Identidade Visual (Foto & Capa)
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Ajuste sua imagem de perfil e imagem de fundo com upload seguro isolado por usuário.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 p-4 rounded-xl border bg-muted/20">
                  <label className="text-xs font-bold text-foreground block">Foto de Perfil</label>
                  <p className="text-[11px] text-muted-foreground">
                    Upload de PNG, JPG, WebP ou conversão automática de PDF, além de recorte e ajuste.
                  </p>
                  <AvatarUpload
                    avatarUrl={avatarUrl}
                    userName={name}
                    userId={user?.id}
                    onChange={setAvatarUrl}
                  />
                </div>

                <div className="space-y-2 p-4 rounded-xl border bg-muted/20">
                  <label className="text-xs font-bold text-foreground block">Foto de Capa</label>
                  <p className="text-[11px] text-muted-foreground">
                    Personalize com imagem própria, cor sólida corporativa ou gradiente temático.
                  </p>
                  <CoverUpload cover={cover} userId={user?.id} onChange={setCover} />
                </div>
              </div>
            </section>

            {/* CONTATOS & REDES PROFISSIONAIS */}
            <section className="rounded-2xl border bg-card p-6 shadow-xs space-y-5">
              <div className="border-b pb-3">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <Share2 className="size-4 text-primary" /> Canais de Contato & Redes Sociais
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Facilite o acesso dos seus leads ao seu WhatsApp oficial, LinkedIn e redes.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <MessageCircle className="size-3.5 text-emerald-500" /> WhatsApp Comercial Direto
                  </label>
                  <Input
                    value={whatsapp}
                    onChange={(e) => {
                      let v = e.target.value.replace(/\D/g, "").slice(0, 11);
                      if (v.length > 6) v = `(${v.slice(0, 2)}) ${v.slice(2, 7)}-${v.slice(7)}`;
                      else if (v.length > 2) v = `(${v.slice(0, 2)}) ${v.slice(2)}`;
                      setWhatsapp(v);
                      if (!phone) setPhone(v);
                    }}
                    placeholder="(11) 98765-4321"
                    className="rounded-xl font-mono text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Phone className="size-3.5 text-blue-500" /> Telefone para Ligações
                  </label>
                  <Input
                    value={phone}
                    onChange={(e) => {
                      let v = e.target.value.replace(/\D/g, "").slice(0, 11);
                      if (v.length > 6) v = `(${v.slice(0, 2)}) ${v.slice(2, 7)}-${v.slice(7)}`;
                      else if (v.length > 2) v = `(${v.slice(0, 2)}) ${v.slice(2)}`;
                      setPhone(v);
                    }}
                    placeholder="(11) 3456-7890"
                    className="rounded-xl font-mono text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Linkedin className="size-3.5 text-sky-600" /> Link do LinkedIn
                  </label>
                  <Input
                    value={linkedin}
                    onChange={(e) => setLinkedin(e.target.value)}
                    placeholder="https://linkedin.com/in/seu-perfil"
                    className="rounded-xl text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Instagram className="size-3.5 text-rose-500" /> Perfil no Instagram
                  </label>
                  <Input
                    value={instagram}
                    onChange={(e) => setInstagram(e.target.value)}
                    placeholder="@seu.perfil"
                    className="rounded-xl text-sm"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Globe className="size-3.5 text-cyan-500" /> Website ou Portfólio Pessoal
                  </label>
                  <Input
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://suaempresa.com.br"
                    className="rounded-xl text-sm"
                  />
                </div>
              </div>
            </section>

            {/* BOTÃO FINAL DE SALVAR */}
            <div className="flex justify-end gap-3 pt-2">
              <Button
                type="submit"
                disabled={saving}
                size="lg"
                className="rounded-xl px-8 font-semibold shadow-sm"
              >
                {saving ? "Salvando perfil..." : "Salvar Alterações do Perfil"}
              </Button>
            </div>
          </form>
        </TabsContent>
      </Tabs>

      {/* ========================================================= */}
      {/* MODAL DE CARTÃO DIGITAL COM QR CODE                       */}
      {/* ========================================================= */}
      <Dialog open={qrModal} onOpenChange={setQrModal}>
        <DialogContent className="max-w-sm rounded-3xl p-6 text-center space-y-4">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">Cartão de Visitas Digital</DialogTitle>
          </DialogHeader>

          <div className="mx-auto size-52 rounded-2xl border bg-white p-3 shadow-md flex items-center justify-center">
            <QRCodeSVG value={digitalCardUrl} size={184} level="H" />
          </div>

          <div className="space-y-1">
            <p className="font-bold text-foreground text-base">{name || "Vendedor Alliar"}</p>
            <p className="text-xs text-primary font-medium">{role}</p>
            <p className="text-[11px] text-muted-foreground font-mono pt-1">
              {whatsapp || phone || user?.email}
            </p>
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              className="flex-1 rounded-xl text-xs gap-1"
              onClick={() => {
                void navigator.clipboard.writeText(digitalCardUrl);
                toast.success("Link do cartão copiado para a área de transferência!");
                setQrModal(false);
              }}
            >
              <Copy className="size-3.5" /> Copiar Link
            </Button>
            <Button
              variant="outline"
              className="rounded-xl text-xs"
              onClick={() => setQrModal(false)}
            >
              Fechar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
