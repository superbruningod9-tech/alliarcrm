import { Mail, Phone, Linkedin, Instagram, Globe, Building, Copy, QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { toE164 } from "@/lib/whatsapp";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export interface BusinessCardProfile {
  id?: string;
  name: string;
  email?: string | null;
  avatarUrl?: string | null;
  role?: string | null;
  bio?: string | null;
  phone?: string | null;
  linkedin?: string | null;
  instagram?: string | null;
  website?: string | null;
  coverImage?: string | null;
  coverGradient?: string | null;
}

const DEFAULT_GRADIENT = "from-emerald-600 via-teal-700 to-slate-900";

export function BusinessCard({
  profile,
  compact = false,
}: {
  profile: BusinessCardProfile;
  compact?: boolean;
}) {
  const coverImage = profile.coverImage?.trim() || "";
  const gradient = profile.coverGradient?.trim() || DEFAULT_GRADIENT;
  const wa = toE164(profile.phone || "");
  const contactUrl =
    wa && wa.length >= 12
      ? `https://wa.me/${wa}`
      : profile.website || (profile.email ? `mailto:${profile.email}` : "");

  return (
    <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div
        className={cn(
          "relative w-full",
          compact ? "h-24" : "h-36",
          !coverImage && `bg-gradient-to-r ${gradient}`,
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
        {coverImage && <div className="absolute inset-0 bg-black/20" />}
      </div>
      <div className={cn("px-5 pb-5", compact ? "-mt-10" : "-mt-12")}>
        <div
          className={cn(
            "overflow-hidden rounded-2xl border-4 border-card bg-muted shadow",
            compact ? "size-16" : "size-20",
          )}
        >
          {profile.avatarUrl ? (
            <img src={profile.avatarUrl} alt={profile.name} className="size-full object-cover" />
          ) : (
            <div className="flex size-full items-center justify-center text-lg font-bold text-primary">
              {(profile.name || "A").slice(0, 2).toUpperCase()}
            </div>
          )}
        </div>
        <div className="mt-3 space-y-1">
          <h3 className={cn("font-bold text-foreground", compact ? "text-base" : "text-xl")}>
            {profile.name || "Membro Alliar"}
          </h3>
          <p className="text-sm text-muted-foreground">{profile.role || "Equipe Alliar"}</p>
          {profile.bio && <p className="pt-1 text-sm text-muted-foreground">{profile.bio}</p>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
          {profile.email && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1">
              <Mail className="size-3.5" />
              {profile.email}
            </span>
          )}
          {profile.phone && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1">
              <Phone className="size-3.5" />
              {profile.phone}
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1">
            <Building className="size-3.5" />
            Alliar CRM
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {profile.linkedin && (
            <SocialLink
              href={profile.linkedin}
              icon={<Linkedin className="size-3.5" />}
              label="LinkedIn"
            />
          )}
          {profile.instagram && (
            <SocialLink
              href={
                profile.instagram.startsWith("http")
                  ? profile.instagram
                  : `https://instagram.com/${profile.instagram.replace(/^@/, "")}`
              }
              icon={<Instagram className="size-3.5" />}
              label="Instagram"
            />
          )}
          {profile.website && (
            <SocialLink href={profile.website} icon={<Globe className="size-3.5" />} label="Site" />
          )}
          {contactUrl && (
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => {
                void navigator.clipboard.writeText(contactUrl);
                toast.success("Contato copiado!");
              }}
            >
              <Copy className="mr-1.5 size-3.5" />
              Copiar contato
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function SocialLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs hover:bg-muted"
    >
      {icon}
      {label}
    </a>
  );
}

export function BusinessCardDialog({
  profile,
  open,
  onOpenChange,
}: {
  profile: BusinessCardProfile | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const wa = toE164(profile?.phone || "");
  const cardUrl =
    wa && wa.length >= 12
      ? `https://wa.me/${wa}`
      : profile?.website || (profile?.email ? `mailto:${profile.email}` : "https://alliar.com.br");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-2xl p-0 overflow-hidden">
        {profile && (
          <div>
            <BusinessCard profile={profile} />
            <div className="border-t px-5 py-4">
              <DialogHeader className="mb-3">
                <DialogTitle className="text-sm flex items-center gap-2">
                  <QrCode className="size-4 text-primary" />
                  QR do cartão
                </DialogTitle>
              </DialogHeader>
              <div className="flex items-center gap-4">
                <div className="rounded-lg border bg-white p-2">
                  <QRCodeSVG value={cardUrl} size={96} />
                </div>
                <div className="text-xs text-muted-foreground space-y-2">
                  <p>Escaneie para abrir o contato do vendedor.</p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      void navigator.clipboard.writeText(cardUrl);
                      toast.success("Link copiado!");
                    }}
                  >
                    <Copy className="mr-1.5 size-3.5" />
                    Copiar link
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
