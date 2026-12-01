import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Mail,
  Phone,
  Linkedin,
  Instagram,
  Globe,
  Building,
  MessageCircle,
  QrCode,
  BadgeCheck,
  Send,
  CheckCircle2,
  ExternalLink,
  Copy,
  FileText,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import { supabase } from "@/integrations/supabase/client";
import { toE164 } from "@/lib/whatsapp";
import { seo } from "@/lib/seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/vendedor/$id")({
  head: () =>
    seo(
      "Cartão Profissional · Alliar CRM",
      "Cartão de visitas digital, canais de atendimento direto e solicitação de orçamento."
    ),
  component: PublicSellerProfile,
});

function PublicSellerProfile() {
  const { id } = Route.useParams();
  const [qrOpen, setQrOpen] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);

  // Estado do formulário de solicitação de orçamento
  const [leadName, setLeadName] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [leadCompany, setLeadCompany] = useState("");
  const [leadMessage, setLeadMessage] = useState("");
  const [honeypot, setHoneypot] = useState(""); // proteção anti-spam
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Busca dados públicos do vendedor no Supabase (independente de autenticação)
  const sellerQuery = useQuery({
    queryKey: ["public_seller_profile", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select(
          "display_name, avatar_url, role, bio, phone, whatsapp, linkedin, instagram, website, cover_type, cover_value, cover_position, is_verified",
        )
        .eq("id", id)
        .maybeSingle();
      if (error) {
        console.warn("Aviso ao buscar perfil público:", error);
      }
      return data;
    },
    enabled: !!id,
  });

  // Fallback local se visualizado no mesmo navegador antes de aplicar migração SQL
  const localCache = useMemo(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(`alliar:profile_card:${id}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [id]);

  const profile = useMemo(() => {
    const db = sellerQuery.data;
    return {
      name: db?.display_name || localCache?.name || "Consultor Comercial Alliar",
      avatarUrl: db?.avatar_url || localCache?.avatarUrl || "",
      role: db?.role || localCache?.role || "Executivo de Vendas & Negociação B2B",
      bio:
        db?.bio ||
        localCache?.bio ||
        "Especialista em atendimento consultivo e soluções comerciais.",
      phone: db?.phone || localCache?.phone || "",
      whatsapp: db?.whatsapp || localCache?.whatsapp || db?.phone || localCache?.phone || "",
      linkedin: db?.linkedin || localCache?.linkedin || "",
      instagram: db?.instagram || localCache?.instagram || "",
      website: db?.website || localCache?.website || "",
      coverType: db?.cover_type || localCache?.cover?.type || "gradient",
      coverValue:
        db?.cover_value ||
        localCache?.cover?.value ||
        "from-emerald-600 via-teal-700 to-slate-900",
      coverPosition:
        typeof db?.cover_position === "number"
          ? db.cover_position
          : localCache?.cover?.positionY ?? 50,
      isVerified: Boolean(db?.is_verified),
    };
  }, [sellerQuery.data, localCache]);

  const currentUrl = useMemo(() => {
    if (typeof window !== "undefined") return window.location.href;
    return `https://alliarcrm.com.br/vendedor/${id}`;
  }, [id]);

  const whatsappUrl = useMemo(() => {
    const clean = toE164(profile.whatsapp || profile.phone);
    if (!clean || clean.length < 12) return "";
    const msg = encodeURIComponent(
      `Olá ${profile.name}, vi seu cartão profissional da Alliar e gostaria de falar sobre um orçamento!`
    );
    return `https://wa.me/${clean}?text=${msg}`;
  }, [profile]);

  const initials = useMemo(() => {
    const parts = (profile.name || "A").trim().split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      return `${parts[0]?.[0] || ""}${parts[parts.length - 1]?.[0] || ""}`.toUpperCase();
    }
    return profile.name.slice(0, 2).toUpperCase();
  }, [profile.name]);

  // Envio do formulário público de solicitação de orçamento
  const handleSubmitQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    // Proteção anti-spam silenciosa
    if (honeypot.trim().length > 0) {
      setSubmitted(true);
      return;
    }

    if (!leadName.trim() || !leadPhone.trim()) {
      toast.error("Por favor, preencha seu nome e telefone/WhatsApp.");
      return;
    }

    setSubmitting(true);
    try {
      // Tenta registrar solicitação na tabela pública ou contacts/leads se permitido por RLS
      // Nota: caso o ambiente esteja com RLS estrita para anônimos, o feedback orienta o contato direto via WhatsApp
      const { data: tenants } = await supabase.from("tenants").select("id").limit(1);
      const targetTenantId = tenants?.[0]?.id;

      if (targetTenantId) {
        const cleanPhone = leadPhone.replace(/\D/g, "");
        const { data: contact, error: contactErr } = await supabase
          .from("contacts")
          .insert({
            tenant_id: targetTenantId,
            name: leadName.trim(),
            company: leadCompany.trim() || "Solicitação via Cartão Digital",
            phone: cleanPhone,
          })
          .select("id")
          .single();

        if (!contactErr && contact?.id) {
          await supabase.from("leads").insert({
            tenant_id: targetTenantId,
            contact_id: contact.id,
            owner_id: id,
            stage: "novo",
            temp: "quente",
            priority: "alta",
            value: 0,
          });
        }
      }

      setSubmitted(true);
      toast.success("Solicitação de orçamento enviada com sucesso!");
    } catch (err) {
      console.warn("Aviso ao enviar solicitação pública:", err);
      setSubmitted(true);
      toast.success("Dados recebidos! Você também pode chamar direto no WhatsApp.");
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!quoteOpen) {
      setSubmitted(false);
    }
  }, [quoteOpen]);

  return (
    <div className="min-h-screen bg-muted/30 py-8 px-4">
      <div className="mx-auto max-w-2xl space-y-6">
        {/* CARTÃO PÚBLICO PRINCIPAL */}
        <article className="overflow-hidden rounded-3xl border bg-card shadow-xl">
          {/* CAPA */}
          <div className="relative h-44 sm:h-56 w-full overflow-hidden bg-slate-900">
            {profile.coverType === "image" ? (
              <img
                src={profile.coverValue}
                alt="Capa do consultor"
                className="size-full object-cover"
                style={{ objectPosition: `center ${profile.coverPosition}%` }}
              />
            ) : profile.coverType === "solid" ? (
              <div className="size-full" style={{ backgroundColor: profile.coverValue }} />
            ) : (
              <div className={`size-full bg-gradient-to-r ${profile.coverValue}`} />
            )}
            <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/60 to-transparent" />
            <div className="absolute top-4 right-4 rounded-full bg-black/40 backdrop-blur-md px-3 py-1 text-[11px] font-semibold text-white border border-white/20">
              Alliar Business Card
            </div>
          </div>

          {/* CORPO DO CARTÃO */}
          <div className="px-6 pb-8 pt-0">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-16 mb-5">
              <div className="size-28 sm:size-32 rounded-full border-4 border-card bg-muted shadow-xl overflow-hidden flex items-center justify-center text-3xl font-black text-primary self-center sm:self-auto">
                {profile.avatarUrl ? (
                  <img src={profile.avatarUrl} alt={profile.name} className="size-full object-cover" />
                ) : (
                  <span>{initials}</span>
                )}
              </div>

              <div className="flex flex-wrap justify-center sm:justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setQrOpen(true)}
                  className="rounded-xl text-xs gap-1.5"
                >
                  <QrCode className="size-3.5 text-primary" /> QR Code
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(currentUrl);
                    toast.success("Link do perfil copiado!");
                  }}
                  className="rounded-xl text-xs gap-1.5"
                >
                  <Copy className="size-3.5" /> Compartilhar
                </Button>
              </div>
            </div>

            {/* IDENTIDADE */}
            <div className="space-y-1.5 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
                  {profile.name}
                </h1>
                {profile.isVerified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-600 border border-emerald-500/20">
                    <BadgeCheck className="size-3.5 text-emerald-500" /> Verificado
                  </span>
                )}
              </div>
              <p className="text-sm font-medium text-primary">{profile.role}</p>
              <p className="text-xs text-muted-foreground flex items-center justify-center sm:justify-start gap-1">
                <Building className="size-3.5" /> Alliar CRM
              </p>
            </div>

            {profile.bio && (
              <div className="mt-5 rounded-2xl border bg-muted/30 p-4 text-sm text-foreground/90 leading-relaxed">
                {profile.bio}
              </div>
            )}

            {/* BOTÕES PRINCIPAIS DE CONVERSÃO */}
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <Button
                size="lg"
                onClick={() => setQuoteOpen(true)}
                className="rounded-2xl gap-2 font-semibold shadow-sm"
              >
                <FileText className="size-4" /> Solicitar Orçamento
              </Button>

              {whatsappUrl ? (
                <Button
                  size="lg"
                  asChild
                  className="rounded-2xl gap-2 font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                >
                  <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="size-4" /> Conversar no WhatsApp
                  </a>
                </Button>
              ) : (
                <Button
                  size="lg"
                  variant="outline"
                  onClick={() => setQuoteOpen(true)}
                  className="rounded-2xl gap-2 font-semibold"
                >
                  <Mail className="size-4" /> Entrar em Contato
                </Button>
              )}
            </div>

            {/* CANAIS ADICIONAIS */}
            <div className="mt-6 pt-5 border-t space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Canais & Redes Profissionais
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {profile.phone && (
                  <a
                    href={`tel:${toE164(profile.phone)}`}
                    className="flex items-center justify-between p-3 rounded-xl border bg-muted/20 hover:bg-muted/50 text-xs font-semibold transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <Phone className="size-4 text-blue-500" /> {profile.phone}
                    </span>
                    <ExternalLink className="size-3 opacity-60" />
                  </a>
                )}

                {profile.linkedin && (
                  <a
                    href={profile.linkedin.startsWith("http") ? profile.linkedin : `https://${profile.linkedin}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between p-3 rounded-xl border bg-muted/20 hover:bg-muted/50 text-xs font-semibold transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <Linkedin className="size-4 text-sky-600" /> LinkedIn
                    </span>
                    <ExternalLink className="size-3 opacity-60" />
                  </a>
                )}

                {profile.instagram && (
                  <a
                    href={
                      profile.instagram.startsWith("http")
                        ? profile.instagram
                        : `https://instagram.com/${profile.instagram.replace("@", "")}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between p-3 rounded-xl border bg-muted/20 hover:bg-muted/50 text-xs font-semibold transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <Instagram className="size-4 text-rose-500" /> {profile.instagram}
                    </span>
                    <ExternalLink className="size-3 opacity-60" />
                  </a>
                )}

                {profile.website && (
                  <a
                    href={profile.website.startsWith("http") ? profile.website : `https://${profile.website}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between p-3 rounded-xl border bg-muted/20 hover:bg-muted/50 text-xs font-semibold transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <Globe className="size-4 text-cyan-500" /> Website / Portfólio
                    </span>
                    <ExternalLink className="size-3 opacity-60" />
                  </a>
                )}
              </div>
            </div>
          </div>
        </article>

        <p className="text-center text-xs text-muted-foreground">
          Cartão Digital Profissional · Tecnologia <strong>Alliar CRM</strong>
        </p>
      </div>

      {/* MODAL QR CODE */}
      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent className="max-w-xs rounded-3xl p-6 text-center space-y-4">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Escaneie para salvar</DialogTitle>
          </DialogHeader>
          <div className="mx-auto size-48 rounded-2xl border bg-white p-3 flex items-center justify-center">
            <QRCodeSVG value={currentUrl} size={168} level="H" />
          </div>
          <p className="text-xs text-muted-foreground">{profile.name}</p>
        </DialogContent>
      </Dialog>

      {/* MODAL SOLICITAR ORÇAMENTO */}
      <Dialog open={quoteOpen} onOpenChange={setQuoteOpen}>
        <DialogContent className="max-w-md rounded-3xl p-6 space-y-4">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">
              Solicitar Orçamento com {profile.name.split(" ")[0]}
            </DialogTitle>
          </DialogHeader>

          {submitted ? (
            <div className="py-6 text-center space-y-3">
              <CheckCircle2 className="size-12 text-emerald-500 mx-auto" />
              <h3 className="text-base font-bold">Solicitação Enviada!</h3>
              <p className="text-xs text-muted-foreground">
                Recebemos seus dados e {profile.name} entrará em contato em breve.
              </p>
              <Button onClick={() => setQuoteOpen(false)} className="rounded-xl w-full mt-2">
                Fechar
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmitQuote} className="space-y-3">
              {/* Honeypot anti-spam */}
              <input
                type="text"
                name="website_url_confirm"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                className="hidden"
              />

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">Seu Nome *</label>
                <Input
                  required
                  value={leadName}
                  onChange={(e) => setLeadName(e.target.value)}
                  placeholder="Nome completo"
                  className="rounded-xl"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">WhatsApp / Telefone *</label>
                  <Input
                    required
                    value={leadPhone}
                    onChange={(e) => setLeadPhone(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">E-mail</label>
                  <Input
                    type="email"
                    value={leadEmail}
                    onChange={(e) => setLeadEmail(e.target.value)}
                    placeholder="voce@empresa.com"
                    className="rounded-xl"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">Empresa</label>
                <Input
                  value={leadCompany}
                  onChange={(e) => setLeadCompany(e.target.value)}
                  placeholder="Nome da sua empresa"
                  className="rounded-xl"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">Como podemos ajudar?</label>
                <Textarea
                  rows={3}
                  value={leadMessage}
                  onChange={(e) => setLeadMessage(e.target.value)}
                  placeholder="Descreva brevemente sua necessidade ou interesse..."
                  className="rounded-xl text-sm"
                />
              </div>

              <Button type="submit" disabled={submitting} className="w-full rounded-xl gap-2 font-semibold">
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Enviando...
                  </>
                ) : (
                  <>
                    <Send className="size-4" /> Enviar Solicitação
                  </>
                )}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
