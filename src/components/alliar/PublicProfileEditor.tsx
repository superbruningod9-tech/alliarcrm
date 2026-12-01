import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Linkedin, Mail, Save, UserCircle2, Briefcase, Building2, Globe } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getMyPublicProfile, savePublicProfile, type PublicProfile } from "@/lib/profile.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const EMPTY: PublicProfile = {
  userId: "",
  displayName: "",
  avatarUrl: null,
  bio: "",
  jobTitle: "",
  company: "",
  linkedinUrl: null,
  email: null,
  website: null,
  socials: {},
};

export function PublicProfileEditor({
  tenantId,
  currentUserId,
}: {
  tenantId: string;
  currentUserId: string | null;
}) {
  const qc = useQueryClient();
  const getFn = useServerFn(getMyPublicProfile);
  const saveFn = useServerFn(savePublicProfile);
  const q = useQuery({
    queryKey: ["public-profile", currentUserId],
    enabled: !!currentUserId,
    queryFn: () => getFn({ data: {} }),
  });
  const [form, setForm] = useState<PublicProfile>(EMPTY);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (q.data?.profile) setForm({ ...EMPTY, ...q.data.profile, userId: currentUserId ?? "" });
  }, [q.data, currentUserId]);

  const set = (k: keyof PublicProfile, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const uploadAvatar = async (file: File | null) => {
    if (!file || !currentUserId) return;
    const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
    const path = `${currentUserId}/avatar-${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from("avatars")
      .upload(path, file, { upsert: true, contentType: file.type || "image/png" });
    if (error) {
      toast.error("Bucket avatars indisponível ou sem permissão.");
      return;
    }
    const { data } = supabase.storage.from("avatars").getPublicUrl(path);
    setForm((f) => ({ ...f, avatarUrl: data.publicUrl }));
  };

  const save = async () => {
    setBusy(true);
    try {
      await saveFn({
        data: {
          displayName: form.displayName,
          avatarUrl: form.avatarUrl ?? "",
          bio: form.bio,
          jobTitle: form.jobTitle,
          company: form.company,
          linkedinUrl: form.linkedinUrl ?? "",
          email: form.email ?? "",
          website: form.website ?? "",
          socials: form.socials,
        },
      });
      toast.success("Perfil público salvo.");
      void qc.invalidateQueries({ queryKey: ["public-profile", currentUserId] });
      void qc.invalidateQueries({ queryKey: ["public-profiles", tenantId] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao salvar perfil");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="rounded-2xl border border-[#E0D5C3] bg-white p-3 space-y-2"
      data-integration="profile"
    >
      <div className="flex items-center gap-2 text-[11px] font-bold uppercase text-[#554D43]">
        <UserCircle2 className="size-3.5" /> Perfil público
      </div>
      <Input
        value={form.displayName}
        onChange={(e) => set("displayName", e.target.value)}
        placeholder="Nome"
        className="h-8 text-[11px]"
        aria-label="Nome público"
      />
      <label className="block text-[10px] text-muted-foreground">
        Foto{" "}
        <input
          type="file"
          accept="image/*"
          className="mt-1 block w-full text-[10px]"
          onChange={(e) => void uploadAvatar(e.target.files?.[0] ?? null)}
        />
      </label>
      <textarea
        value={form.bio}
        onChange={(e) => set("bio", e.target.value)}
        placeholder="Biografia pública: o que você faz…"
        maxLength={1500}
        rows={3}
        className="w-full rounded-lg border border-[#DED4C5] bg-white p-2 text-[11px]"
        aria-label="Biografia pública"
      />
      <Input
        value={form.jobTitle}
        onChange={(e) => set("jobTitle", e.target.value)}
        placeholder="Função / cargo"
        className="h-8 text-[11px]"
        aria-label="Função pública"
      />
      <Input
        value={form.company}
        onChange={(e) => set("company", e.target.value)}
        placeholder="Empresa onde trabalha"
        className="h-8 text-[11px]"
        aria-label="Empresa pública"
      />
      <Input
        value={form.linkedinUrl ?? ""}
        onChange={(e) => set("linkedinUrl", e.target.value)}
        placeholder="LinkedIn https://…"
        className="h-8 text-[11px]"
        aria-label="LinkedIn"
      />
      <Input
        value={form.email ?? ""}
        onChange={(e) => set("email", e.target.value)}
        placeholder="E-mail público"
        className="h-8 text-[11px]"
        aria-label="E-mail público"
      />
      <Input
        value={form.website ?? ""}
        onChange={(e) => set("website", e.target.value)}
        placeholder="Site https://…"
        className="h-8 text-[11px]"
        aria-label="Site"
      />
      <Button
        size="sm"
        className="w-full h-8 text-[11px]"
        disabled={busy || !currentUserId}
        onClick={() => void save()}
      >
        <Save className="size-3" /> Salvar perfil
      </Button>
      <div className="flex flex-wrap gap-1.5 text-[10px] text-muted-foreground">
        <span>
          <Briefcase className="inline size-3" /> cargo
        </span>
        <span>
          <Building2 className="inline size-3" /> empresa
        </span>
        <span>
          <Linkedin className="inline size-3" /> LinkedIn
        </span>
        <span>
          <Mail className="inline size-3" /> e-mail
        </span>
        <span>
          <Globe className="inline size-3" /> site
        </span>
      </div>
    </section>
  );
}
