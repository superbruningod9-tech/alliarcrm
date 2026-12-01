/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Mail, Search, Shield, UserRound, MessageSquare, Users, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useApp } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { seo } from "@/lib/seo";
import { brl } from "@/lib/pix";
import { PageHeader } from "@/components/alliar/Shell";
import { TeamChat } from "@/components/alliar/TeamChat";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export const Route = createFileRoute("/_authenticated/equipe")({
  head: () =>
    seo("Equipe e conversas", "Equipe, comissões e chat interno entre vendedores na Alliar."),
  component: TeamPage,
});

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function TeamPage() {
  const app = useApp();
  const { user } = useAuth();
  const query = useQueryClient();
  const [memberSearch, setMemberSearch] = useState("");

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
    queryKey: ["team-profiles", app.tenantId, (roles.data ?? []).map((r) => r.user_id).join(",")],
    queryFn: async () => {
      const ids = (roles.data ?? []).map((r) => r.user_id);
      if (!ids.length) return [] as any[];
      const { data, error } = await supabase
        .from("profiles")
        .select("id,display_name,avatar_url,phone,role_title")
        .in("id", ids);
      if (error) {
        const retry = await supabase
          .from("profiles")
          .select("id,display_name,avatar_url")
          .in("id", ids);
        if (retry.error) throw retry.error;
        return retry.data ?? [];
      }
      return data ?? [];
    },
    enabled: !!(roles.data ?? []).length,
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

  const members = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const list = (roles.data ?? []).map((r) => {
      const p = profileMap.get(r.user_id) ?? {};
      return {
        ...r,
        name: p.display_name || r.display_name || r.email || "Membro",
        avatar_url: p.avatar_url || "",
        phone: p.phone || "",
        role_title: p.role_title || (r.role === "admin" ? "Administrador" : "Vendedor"),
      };
    });
    if (!q) return list;
    return list.filter((m) =>
      `${m.name} ${m.email || ""} ${m.role_title || ""} ${m.phone || ""}`.toLowerCase().includes(q),
    );
  }, [roles.data, profileMap, memberSearch]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title="Equipe, conversas e comissões">
        {app.isAdmin && (
          <Button asChild variant="outline">
            <Link to="/configuracoes">Convidar membro</Link>
          </Button>
        )}
      </PageHeader>

      <Tabs defaultValue="chat" className="space-y-4">
        <TabsList className="grid w-full max-w-xl grid-cols-3">
          <TabsTrigger value="chat" className="gap-1.5">
            <MessageSquare className="size-4" />
            Conversas
          </TabsTrigger>
          <TabsTrigger value="team" className="gap-1.5">
            <Users className="size-4" />
            Equipe
          </TabsTrigger>
          <TabsTrigger value="commissions" className="gap-1.5">
            <Wallet className="size-4" />
            Comissões
          </TabsTrigger>
        </TabsList>

        <TabsContent value="chat" className="space-y-3">
          <div className="rounded-xl border bg-muted/20 p-3 text-sm text-muted-foreground">
            Chat interno entre vendedores: envie mensagens, imagens, áudios, fotos e compartilhe
            contatos de leads para cruzar informações com a equipe.
          </div>
          <TeamChat />
        </TabsContent>

        <TabsContent value="team">
          <section className="rounded-2xl border bg-card p-5">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold">Equipe</h2>
                <p className="text-xs text-muted-foreground">
                  Pesquise vendedores e veja informações de contato da equipe.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                <Input
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Pesquisar vendedor..."
                  className="pl-8 h-9"
                />
              </div>
            </div>
            {roles.error ? (
              <p className="text-sm text-muted-foreground">Não foi possível carregar a equipe.</p>
            ) : (
              <div className="space-y-2">
                {members.map((m) => (
                  <div
                    key={m.user_id}
                    className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/10 p-3 text-sm"
                  >
                    <Avatar className="size-10">
                      <AvatarImage src={m.avatar_url || undefined} alt={m.name} />
                      <AvatarFallback>{initials(m.name)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">
                          {m.name}
                          {m.user_id === user?.id ? " (você)" : ""}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                          <Shield className="size-3" /> {m.role_title}
                        </span>
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        <Mail className="mr-1 inline size-3" />
                        {m.email}
                      </div>
                      {m.phone && (
                        <div className="truncate text-xs text-muted-foreground">Tel: {m.phone}</div>
                      )}
                    </div>
                  </div>
                ))}
                {!members.length && (
                  <p className="text-sm text-muted-foreground">Nenhum vendedor encontrado.</p>
                )}
              </div>
            )}
          </section>
        </TabsContent>

        <TabsContent value="commissions">
          <section className="rounded-2xl border bg-card p-5">
            <h2 className="mb-3 font-semibold">Comissões</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              Pendente:{" "}
              {brl(
                (commissions.data ?? [])
                  .filter((c: any) => c.status === "pending")
                  .reduce((s: number, c: any) => s + Number(c.amount || 0), 0),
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
                  <span className="font-semibold">{brl(Number(c.amount || 0))}</span>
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
        </TabsContent>
      </Tabs>
    </div>
  );
}
