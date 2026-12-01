/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { IdCard, Mail, Shield, UserRound } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useApp } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { seo } from "@/lib/seo";
import { brl } from "@/lib/pix";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { BusinessCardDialog, type BusinessCardProfile } from "@/components/alliar/BusinessCard";

export const Route = createFileRoute("/_authenticated/equipe")({
  head: () =>
    seo("Equipe e comissões", "Equipe, comissões e cartões de visita dos vendedores na Alliar."),
  component: Team,
});

function Team() {
  const app = useApp();
  const { user } = useAuth();
  const query = useQueryClient();
  const [cardOpen, setCardOpen] = useState(false);
  const [selected, setSelected] = useState<BusinessCardProfile | null>(null);

  const roles = useQuery({
    queryKey: ["members", app.tenantId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("tenant_members", { t: app.tenantId ?? "" });
      if (error) throw error;
      return (data ?? []) as Array<{
        user_id: string;
        display_name: string | null;
        email: string | null;
        role: string;
      }>;
    },
    enabled: !!app.tenantId,
  });

  const profiles = useQuery({
    queryKey: ["team-profiles", app.tenantId, roles.data?.map((r) => r.user_id).join(",")],
    queryFn: async () => {
      const ids = (roles.data ?? []).map((r) => r.user_id);
      if (!ids.length) return [] as any[];
      const { data, error } = await supabase.from("profiles").select("*").in("id", ids);
      if (error) {
        // fallback se colunas públicas não existirem
        const retry = await supabase
          .from("profiles")
          .select("id,display_name,avatar_url")
          .in("id", ids);
        if (retry.error) throw retry.error;
        return retry.data ?? [];
      }
      return data ?? [];
    },
    enabled: !!roles.data?.length,
  });

  const commissions = useQuery({
    queryKey: ["commissions", app.tenantId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("commissions")
        .select("*")
        .eq("tenant_id", app.tenantId ?? "")
        .limit(1000);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!app.tenantId,
  });

  const profileMap = useMemo(() => {
    const map = new Map<string, any>();
    for (const p of profiles.data ?? []) map.set(p.id, p);
    return map;
  }, [profiles.data]);

  function openCard(member: {
    user_id: string;
    display_name: string | null;
    email: string | null;
    role: string;
  }) {
    const p = profileMap.get(member.user_id) ?? {};
    setSelected({
      id: member.user_id,
      name: p.display_name || member.display_name || member.email || "Membro",
      email: member.email,
      avatarUrl: p.avatar_url || "",
      role: p.role_title || (member.role === "admin" ? "Administrador" : "Vendedor"),
      bio: p.bio || "",
      phone: p.phone || "",
      linkedin: p.linkedin || "",
      instagram: p.instagram || "",
      website: p.website || "",
      coverImage: p.cover_url || "",
      coverGradient: p.cover_gradient || "",
    });
    setCardOpen(true);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <PageHeader title="Equipe & comissões">
        {app.isAdmin && (
          <Button asChild variant="outline">
            <Link to="/configuracoes">Convidar membro</Link>
          </Button>
        )}
      </PageHeader>

      <section className="rounded-2xl border bg-card p-5">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Equipe</h2>
            <p className="text-xs text-muted-foreground">
              Clique em “Ver cartão” para ver o Alliar Business Card do vendedor.
            </p>
          </div>
        </div>
        {roles.error ? (
          <p className="text-sm text-muted-foreground">Não foi possível carregar a equipe.</p>
        ) : (
          <div className="space-y-2">
            {(roles.data ?? []).map((r) => {
              const p = profileMap.get(r.user_id) ?? {};
              const name = p.display_name || r.display_name || r.email || "Membro";
              return (
                <div
                  key={r.user_id}
                  className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/10 p-3 text-sm"
                >
                  <div className="size-10 overflow-hidden rounded-xl border bg-muted">
                    {p.avatar_url ? (
                      <img src={p.avatar_url} alt={name} className="size-full object-cover" />
                    ) : (
                      <div className="flex size-full items-center justify-center text-muted-foreground">
                        <UserRound className="size-5" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        {name}
                        {r.user_id === user?.id ? " (você)" : ""}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                        <Shield className="size-3" />
                        {r.role === "admin" ? "Administrador" : "Vendedor"}
                      </span>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      <Mail className="mr-1 inline size-3" />
                      {r.email}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    onClick={() => openCard(r)}
                  >
                    <IdCard className="mr-1.5 size-3.5" />
                    Ver cartão
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-2xl border bg-card p-5">
        <h2 className="mb-3 font-semibold">Comissões</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Pendente:{" "}
          {brl(
            (commissions.data ?? [])
              .filter((c: any) => c.status === "pending")
              .reduce((s: number, c: any) => s + c.amount, 0),
          )}
        </p>
        {commissions.isPending ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : commissions.error ? (
          <p role="alert" className="text-sm text-muted-foreground">
            Não foi possível carregar as comissões.
          </p>
        ) : !(commissions.data ?? []).length ? (
          <p className="text-sm text-muted-foreground">Nenhuma comissão registrada.</p>
        ) : (
          (commissions.data ?? []).map((c: any) => (
            <div key={c.id} className="flex flex-wrap items-center gap-4 border-b py-3 text-sm">
              <span className="flex-1">
                {app.leads.find((l) => l.id === c.lead_id)?.name ?? "Negócio"}
              </span>
              <span className="text-muted-foreground">
                {(() => {
                  const m = (roles.data ?? []).find((r) => r.user_id === c.user_id);
                  return m ? m.display_name || m.email : "";
                })()}
              </span>
              <span>{c.rate}%</span>
              <span className="font-semibold">{brl(c.amount)}</span>
              <span>{c.status === "paid" ? "Paga" : "Pendente"}</span>
              {app.isAdmin && c.status === "pending" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const { error } = await supabase
                      .from("commissions")
                      .update({ status: "paid" })
                      .eq("tenant_id", app.tenantId ?? "")
                      .eq("id", c.id);
                    if (error) toast.error("Não foi possível registrar o pagamento");
                    else {
                      await query.invalidateQueries({ queryKey: ["commissions"] });
                      toast.success("Comissão marcada como paga");
                    }
                  }}
                >
                  Registrar pagamento
                </Button>
              )}
            </div>
          ))
        )}
      </section>

      <BusinessCardDialog profile={selected} open={cardOpen} onOpenChange={setCardOpen} />
    </div>
  );
}
