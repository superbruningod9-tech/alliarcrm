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
  Camera,
  CheckCircle2,
  Copy,
  ExternalLink,
  Sparkles,
  Trophy,
  Award,
  Zap,
  TrendingUp,
  Share2,
  QrCode,
  ShieldCheck,
  Building,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useApp } from "@/lib/store";
import { toE164 } from "@/lib/whatsapp";
import { seo } from "@/lib/seo";
import { brl } from "@/lib/pix";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { BusinessCardDialog } from "@/components/alliar/BusinessCard";

export const Route = createFileRoute("/_authenticated/perfil")({
  head: () =>
    seo(
      "Meu Perfil · Alliar CRM",
      "Identidade pública do vendedor, foto de perfil, capa, bio, links sociais e cartão de visitas digital.",
    ),
  component: ProfilePage,
});

interface ProfileExtra {
  role: string;
  bio: string;
  phone: string;
  linkedin: string;
  instagram: string;
  website: string;
  coverGradient: string;
  coverImage: string;
}

const COVER_GRADIENTS = [
  {
    id: "emerald",
    label: "Esmeralda Prime",
    style: "from-emerald-600 via-teal-700 to-slate-900",
    swatch: "#059669",
  },
  {
    id: "aurora",
    label: "Aurora Boreal",
    style: "from-blue-600 via-indigo-700 to-purple-900",
    swatch: "#4f46e5",
  },
  {
    id: "sunset",
    label: "Sunset Gold",
    style: "from-amber-500 via-orange-600 to-rose-900",
    swatch: "#ea580c",
  },
  {
    id: "carbon",
    label: "Carbon Dark",
    style: "from-zinc-800 via-neutral-900 to-black",
    swatch: "#27272a",
  },
  {
    id: "ocean",
    label: "Ocean Blue",
    style: "from-cyan-500 via-blue-700 to-slate-900",
    swatch: "#0891b2",
  },
  {
    id: "ruby",
    label: "Ruby Red",
    style: "from-rose-500 via-red-700 to-slate-900",
    swatch: "#e11d48",
  },
  {
    id: "violet",
    label: "Violet Storm",
    style: "from-violet-500 via-purple-700 to-slate-900",
    swatch: "#7c3aed",
  },
  {
    id: "lime",
    label: "Lime Energy",
    style: "from-lime-500 via-green-700 to-slate-900",
    swatch: "#65a30d",
  },
];

const COVER_IMAGES = [
  {
    id: "office",
    label: "Escritório",
    url: "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1400&q=80",
  },
  {
    id: "city",
    label: "Cidade",
    url: "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1400&q=80",
  },
  {
    id: "meeting",
    label: "Reunião",
    url: "https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=1400&q=80",
  },
  {
    id: "tech",
    label: "Tecnologia",
    url: "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1400&q=80",
  },
  {
    id: "abstract",
    label: "Abstrato",
    url: "https://images.unsplash.com/photo-1557672172-298e090bd0f1?auto=format&fit=crop&w=1400&q=80",
  },
  {
    id: "mountain",
    label: "Montanha",
    url: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1400&q=80",
  },
];

function ProfilePage() {
  const { user } = useAuth();
  const app = useApp();
  const queryClient = useQueryClient();

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"" | "avatar" | "cover">("");
  const [qrModal, setQrModal] = useState(false);

  async function uploadProfileImage(file: File, kind: "avatar" | "cover") {
    if (!user) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione um arquivo de imagem.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Imagem muito grande (máx. 5MB).");
      return;
    }
    setUploading(kind);
    try {
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
      const path = `${user.id}/${kind}-${Date.now()}.${ext || "jpg"}`;
      const buckets = ["avatars", "profile-images", "public"];
      let publicUrl = "";
      let lastError = "Bucket de storage não encontrado.";
      for (const bucket of buckets) {
        const { error } = await supabase.storage
          .from(bucket)
          .upload(path, file, { upsert: true, contentType: file.type });
        if (error) {
          lastError = error.message;
          continue;
        }
        const { data } = supabase.storage.from(bucket).getPublicUrl(path);
        publicUrl = data.publicUrl;
        break;
      }
      if (!publicUrl) throw new Error(lastError);
      if (kind === "avatar") setAvatarUrl(publicUrl);
      else setCoverImage(publicUrl);
      toast.success(kind === "avatar" ? "Foto de perfil enviada!" : "Capa enviada!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha no upload da imagem.");
    } finally {
      setUploading("");
    }
  }

  // Busca dados de perfil do Supabase
  const profileQuery = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user?.id ?? "")
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!user?.id,
  });

  // Campos extras persistidos por usuário
  const [name, setName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [role, setRole] = useState("Executivo de Vendas & Negociação B2B");
  const [bio, setBio] = useState(
    "Especialista em atendimento consultivo e fechamento de novos negócios pelo WhatsApp.",
  );
  const [phone, setPhone] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [instagram, setInstagram] = useState("");
  const [website, setWebsite] = useState("");
  const [coverGradient, setCoverGradient] = useState(COVER_GRADIENTS[0]!.style);
  const [coverImage, setCoverImage] = useState("");

  // Carrega do Supabase e do armazenamento local
  useEffect(() => {
    if (profileQuery.data) {
      const p = profileQuery.data as Record<string, unknown>;
      setName(p.display_name || "");
      setAvatarUrl(p.avatar_url || "");
      if (typeof p.role_title === "string" && p.role_title) setRole(p.role_title);
      if (typeof p.bio === "string" && p.bio) setBio(p.bio);
      if (typeof p.phone === "string" && p.phone) setPhone(p.phone);
      if (typeof p.linkedin === "string" && p.linkedin) setLinkedin(p.linkedin);
      if (typeof p.instagram === "string" && p.instagram) setInstagram(p.instagram);
      if (typeof p.website === "string" && p.website) setWebsite(p.website);
      if (typeof p.cover_gradient === "string" && p.cover_gradient)
        setCoverGradient(p.cover_gradient);
      if (typeof p.cover_url === "string") setCoverImage(p.cover_url);
    }
    if (user?.id) {
      try {
        const raw = localStorage.getItem(`alliar:profile_extra:${user.id}`);
        if (raw) {
          const extra: Partial<ProfileExtra> = JSON.parse(raw);
          if (extra.role) setRole(extra.role);
          if (extra.bio) setBio(extra.bio);
          if (extra.phone) setPhone(extra.phone);
          if (extra.linkedin) setLinkedin(extra.linkedin);
          if (extra.instagram) setInstagram(extra.instagram);
          if (extra.website) setWebsite(extra.website);
          if (extra.coverGradient) setCoverGradient(extra.coverGradient);
          if (typeof extra.coverImage === "string") setCoverImage(extra.coverImage);
        }
      } catch {
        // ignora perfil local inválido
      }
    }
  }, [profileQuery.data, user?.id]);

  // Estatísticas de vendas reais deste vendedor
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

  // Salvar perfil
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    try {
      // Salva dados no Supabase (inclui campos públicos do cartão; fallback se migration não aplicada)
      const basePayload = { display_name: name.trim(), avatar_url: avatarUrl.trim() };
      const publicPayload = {
        ...basePayload,
        role_title: role.trim(),
        bio: bio.trim(),
        phone: phone.trim(),
        linkedin: linkedin.trim(),
        instagram: instagram.trim(),
        website: website.trim(),
        cover_url: coverImage.trim(),
        cover_gradient: coverGradient,
      };
      let { error } = await supabase.from("profiles").update(publicPayload).eq("id", user.id);
      if (error) {
        // Fallback: colunas públicas podem não existir ainda
        const retry = await supabase.from("profiles").update(basePayload).eq("id", user.id);
        error = retry.error;
      }
      if (error) throw error;

      // Salva dados complementares de identidade pública
      const extra: ProfileExtra = {
        role: role.trim(),
        bio: bio.trim(),
        phone: phone.trim(),
        linkedin: linkedin.trim(),
        instagram: instagram.trim(),
        website: website.trim(),
        coverGradient,
        coverImage: coverImage.trim(),
      };
      localStorage.setItem(`alliar:profile_extra:${user.id}`, JSON.stringify(extra));

      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      await app.refresh();
      toast.success("Perfil público atualizado com sucesso!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar perfil.");
    } finally {
      setSaving(false);
    }
  };

  // Link público do cartão de visitas
  const digitalCardUrl = useMemo(() => {
    const cleanPhone = toE164(phone);
    if (cleanPhone && cleanPhone.length >= 12) return `https://wa.me/${cleanPhone}`;
    if (typeof window !== "undefined") return window.location.origin;
    return "https://alliar.com.br";
  }, [phone]);

  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-16">
      {/* CAPA & FOTO DE PERFIL ESTILO PRIME */}
      <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        {/* Banner de Capa */}
        <div
          className={cn(
            "relative h-44 sm:h-56 w-full transition-all duration-500 p-4 flex items-start justify-end overflow-hidden",
            !coverImage && `bg-gradient-to-r ${coverGradient}`,
          )}
          style={
            coverImage
              ? {
                  backgroundImage: `url(${coverImage})`,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                }
              : undefined
          }
        >
          {coverImage && <div className="absolute inset-0 bg-black/25" />}
          <div className="relative z-10 flex flex-col items-end gap-2">
            <div className="flex items-center gap-1.5 rounded-full bg-black/35 backdrop-blur-md px-3 py-1.5 text-xs text-white/90 border border-white/10">
              <Sparkles className="size-3.5 text-amber-300" />
              <span>Gradientes</span>
              <div className="flex items-center gap-1 ml-1 flex-wrap max-w-[220px] justify-end">
                {COVER_GRADIENTS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    title={g.label}
                    onClick={() => {
                      setCoverGradient(g.style);
                      setCoverImage("");
                    }}
                    className={cn(
                      "size-4 rounded-full border border-white/40 transition-transform",
                      !coverImage && coverGradient === g.style
                        ? "scale-125 ring-2 ring-white"
                        : "hover:scale-110",
                    )}
                    style={{ background: g.swatch }}
                  />
                ))}
              </div>
            </div>
            <div className="flex items-center gap-1.5 rounded-full bg-black/35 backdrop-blur-md px-3 py-1.5 text-xs text-white/90 border border-white/10">
              <span>Imagens</span>
              <button
                type="button"
                className="ml-1 rounded bg-white/15 px-2 py-0.5 hover:bg-white/25"
                onClick={() =>
                  setCoverImage(`https://picsum.photos/seed/alliar-${Date.now()}/1400/500`)
                }
                title="Gerar imagem aleatória"
              >
                Aleatória
              </button>
              {coverImage && (
                <button
                  type="button"
                  className="rounded bg-white/15 px-2 py-0.5 hover:bg-white/25"
                  onClick={() => setCoverImage("")}
                >
                  Remover
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Galeria de capas */}
        <div className="border-b bg-muted/20 px-4 py-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">
              Capas prontas (clique para aplicar)
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() =>
                setCoverImage(`https://picsum.photos/seed/alliar-${Date.now()}/1400/500`)
              }
            >
              <Sparkles className="mr-1 size-3.5" /> Gerar imagem aleatória
            </Button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {COVER_IMAGES.map((img) => (
              <button
                key={img.id}
                type="button"
                title={img.label}
                onClick={() => setCoverImage(img.url)}
                className={cn(
                  "relative h-14 w-24 shrink-0 overflow-hidden rounded-md border transition",
                  coverImage === img.url ? "ring-2 ring-primary" : "hover:border-primary/50",
                )}
              >
                <img src={img.url} alt={img.label} className="size-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 bg-black/45 px-1 py-0.5 text-[10px] text-white">
                  {img.label}
                </span>
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Input
              value={coverImage}
              onChange={(e) => setCoverImage(e.target.value)}
              placeholder="URL da capa (imagem) - opcional"
              className="h-8 min-w-[220px] flex-1 text-xs"
            />
            <label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-1.5 text-xs hover:bg-muted">
              <Upload className="mr-1.5 size-3.5" />{" "}
              {uploading === "cover" ? "Enviando..." : "Enviar capa"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading !== ""}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadProfileImage(f, "cover");
                  e.currentTarget.value = "";
                }}
              />
            </label>
            {coverImage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setCoverImage("")}
              >
                Usar gradiente
              </Button>
            )}
          </div>
        </div>

        {/* Dados Principais & Avatar */}
        <div className="relative px-6 pb-6 pt-0">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-16 sm:-mt-20 mb-4">
            {/* Avatar Circle */}
            <div className="relative flex items-center justify-center">
              <div className="size-28 sm:size-32 rounded-2xl border-4 border-card bg-muted shadow-lg overflow-hidden flex items-center justify-center text-3xl font-black text-primary select-none">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={name} className="size-full object-cover" />
                ) : (
                  <span>{(name || user?.email || "U").slice(0, 2).toUpperCase()}</span>
                )}
              </div>
              <span
                className="absolute bottom-1 right-1 flex size-5 items-center justify-center rounded-full bg-emerald-500 ring-2 ring-card"
                title="Vendedor Online"
              >
                <span className="size-2 rounded-full bg-white animate-pulse" />
              </span>
            </div>

            {/* Ações Rápidas */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setQrModal(true)}
                className="gap-1.5 text-xs rounded-xl"
              >
                <QrCode className="size-3.5 text-primary" />
                Cartão Digital (QR)
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void navigator.clipboard.writeText(digitalCardUrl);
                  toast.success("Link copiado para a área de transferência!");
                }}
                className="gap-1.5 text-xs rounded-xl"
              >
                <Copy className="size-3.5" />
                Copiar Link
              </Button>
            </div>
          </div>

          {/* Nome, Cargo e Empresa */}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {name || "Seu Nome Comercial"}
              </h1>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary flex items-center gap-1">
                <ShieldCheck className="size-3.5" /> Perfil Verificado
              </span>
            </div>
            <p className="text-sm font-medium text-muted-foreground">{role}</p>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground pt-1">
              <span className="flex items-center gap-1">
                <Mail className="size-3.5" /> {user?.email}
              </span>
              <span>·</span>
              <span className="flex items-center gap-1">
                <Building className="size-3.5" /> Alliar CRM
              </span>
              {phone && (
                <>
                  <span>·</span>
                  <span className="flex items-center gap-1 font-mono">
                    <Phone className="size-3.5 text-emerald-500" /> {phone}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* PAINEL DE CONQUISTAS & MÉTRICAS PESSOAIS DO VENDEDOR */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border bg-card p-5 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Vendas Ganhas</span>
            <Trophy className="size-4 text-amber-500" />
          </div>
          <p className="text-2xl font-bold tracking-tight text-foreground">{myStats.wonCount}</p>
          <p className="text-[11px] text-muted-foreground">negócios fechados no CRM</p>
        </div>

        <div className="rounded-2xl border bg-card p-5 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Receita Gerada</span>
            <TrendingUp className="size-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
            {brl(myStats.totalWon)}
          </p>
          <p className="text-[11px] text-muted-foreground">volume financeiro total</p>
        </div>

        <div className="rounded-2xl border bg-card p-5 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Taxa de Conversão</span>
            <Award className="size-4 text-blue-500" />
          </div>
          <p className="text-2xl font-bold tracking-tight text-foreground">
            {myStats.conversionRate}%
          </p>
          <p className="text-[11px] text-muted-foreground">de conversão pessoal</p>
        </div>

        <div className="rounded-2xl border bg-card p-5 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Pipeline Ativo</span>
            <Zap className="size-4 text-purple-500" />
          </div>
          <p className="text-2xl font-bold tracking-tight text-foreground">{myStats.totalLeads}</p>
          <p className="text-[11px] text-muted-foreground">clientes em carteira</p>
        </div>
      </section>

      {/* FORMULÁRIO DE EDIÇÃO DO PERFIL PÚBLICO */}
      <form onSubmit={handleSaveProfile} className="space-y-6">
        {/* DADOS BÁSICOS */}
        <section className="rounded-2xl border bg-card p-6 shadow-sm space-y-5">
          <div className="border-b pb-4">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <User className="size-4 text-primary" /> Informações de Apresentação
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Esses dados são exibidos aos clientes em propostas comerciais, links mágicos e
              mensagens.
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
                Cargo ou Função *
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

            <div className="space-y-2 sm:col-span-2">
              <label className="text-xs font-semibold text-muted-foreground">
                Foto de Perfil (identidade principal)
              </label>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                <div className="size-20 shrink-0 overflow-hidden rounded-2xl border bg-muted">
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="Avatar" className="size-full object-cover" />
                  ) : (
                    <div className="flex size-full items-center justify-center text-muted-foreground">
                      <User className="size-8" />
                    </div>
                  )}
                </div>
                <div className="flex-1 space-y-2">
                  <Input
                    value={avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    placeholder="https://exemplo.com/sua-foto.jpg"
                    className="rounded-xl"
                  />
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-1.5 text-xs hover:bg-muted">
                      <Upload className="mr-1.5 size-3.5" />{" "}
                      {uploading === "avatar" ? "Enviando..." : "Enviar foto"}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploading !== ""}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void uploadProfileImage(f, "avatar");
                          e.currentTarget.value = "";
                        }}
                      />
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => {
                        setAvatarUrl(
                          `https://api.dicebear.com/7.x/avataaars/svg?seed=${Date.now()}`,
                        );
                        toast.success("Avatar gerado!");
                      }}
                    >
                      <Sparkles className="mr-1.5 size-3.5 text-amber-500" /> Avatar aleatório
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => {
                        setAvatarUrl(
                          `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name || user?.email || "A")}`,
                        );
                      }}
                    >
                      Iniciais
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => {
                        setAvatarUrl(
                          `https://api.dicebear.com/7.x/notionists/svg?seed=${Date.now()}`,
                        );
                      }}
                    >
                      Estilo Notion
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Use URL, upload (Supabase Storage) ou gere um avatar. Essa foto aparece no seu
                    cartão Alliar.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label className="text-xs font-semibold text-muted-foreground">
                Bio / Apresentação Comercial
              </label>
              <Textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Conte brevemente como você ajuda seus clientes..."
                rows={3}
                maxLength={300}
                className="rounded-xl text-sm leading-relaxed"
              />
              <span className="text-[11px] text-muted-foreground">{bio.length}/300 caracteres</span>
            </div>
          </div>
        </section>

        {/* CANAIS E LINKS SOCIAIS */}
        <section className="rounded-2xl border bg-card p-6 shadow-sm space-y-5">
          <div className="border-b pb-4">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Share2 className="size-4 text-primary" /> Canais de Contato & Redes Sociais
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Facilite para que seus leads acessem seu WhatsApp oficial, LinkedIn e redes
              profissionais.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Phone className="size-3.5 text-emerald-500" /> WhatsApp Comercial Direto
              </label>
              <Input
                value={phone}
                onChange={(e) => {
                  let v = e.target.value.replace(/\D/g, "").slice(0, 11);
                  if (v.length > 6) v = `(${v.slice(0, 2)}) ${v.slice(2, 7)}-${v.slice(7)}`;
                  else if (v.length > 2) v = `(${v.slice(0, 2)}) ${v.slice(2)}`;
                  setPhone(v);
                }}
                placeholder="(11) 98765-4321"
                className="rounded-xl font-mono text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Linkedin className="size-3.5 text-blue-500" /> Perfil no LinkedIn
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
                placeholder="@seu.perfil.comercial"
                className="rounded-xl text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                <Globe className="size-3.5 text-cyan-500" /> Site ou Portfólio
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

        {/* BOTÃO DE SALVAR */}
        <div className="flex justify-end gap-3 pt-2">
          <Button type="submit" disabled={saving} size="lg" className="rounded-xl px-8 shadow-sm">
            {saving ? "Salvando perfil..." : "Salvar Alterações do Perfil"}
          </Button>
        </div>
      </form>

      <BusinessCardDialog
        open={qrModal}
        onOpenChange={setQrModal}
        profile={{
          id: user?.id,
          name: name || "Vendedor Alliar",
          email: user?.email,
          avatarUrl,
          role,
          bio,
          phone,
          linkedin,
          instagram,
          website,
          coverImage,
          coverGradient,
        }}
      />
    </div>
  );
}
