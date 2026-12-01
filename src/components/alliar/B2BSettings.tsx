import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useApp } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import {
  getB2BStatus,
  saveB2BConnection,
  removeB2BConnection,
  saveOptionalB2BProviderFn,
  removeOptionalB2BProviderFn,
} from "@/lib/b2b.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ProviderId = "apollo" | "serper" | "firecrawl";

const PROVIDERS: Array<{
  id: ProviderId;
  name: string;
  description: string;
  placeholder: string;
  help: string;
  optional?: boolean;
}> = [
  {
    id: "apollo",
    name: "Apollo",
    description: "Enriquecimento B2B por domínio/e-mail (créditos da sua conta Apollo).",
    placeholder: "Sua chave API Apollo",
    help: "Seu plano Apollo precisa permitir acesso à API.",
  },
  {
    id: "serper",
    name: "Serper (Google Maps/Search)",
    description:
      "Aumenta volume de empresas com telefone, site e avaliações via Google Maps. Cada cliente usa sua própria chave.",
    placeholder: "Sua chave Serper (X-API-KEY)",
    help: "Grátis no cadastro com créditos iniciais; depois cobrança por consulta. Quando acabar, a busca Serper falha até recarregar em serper.dev/dashboard.",
    optional: true,
  },
  {
    id: "firecrawl",
    name: "Firecrawl (Scrape de sites)",
    description:
      "Extrai contatos de sites oficiais (e-mail, WhatsApp, redes) com mais confiabilidade.",
    placeholder: "Sua chave Firecrawl",
    help: "Opcional e pago por uso após o plano gratuito. Usado só quando autorizado na busca.",
    optional: true,
  },
];

export function B2BSettings() {
  const { tenantId, isAdmin } = useApp();
  const { user } = useAuth();
  const query = useQueryClient();
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const status = useQuery({
    queryKey: ["b2b-connection", user?.id, tenantId],
    enabled: !!tenantId && isAdmin,
    queryFn: () => getB2BStatus({ data: { tenantId: tenantId ?? "" } }),
  });

  if (!isAdmin || !tenantId) return null;

  const connected = new Set((status.data ?? []).map((c: { provider: string }) => c.provider));

  async function connect(provider: ProviderId) {
    if (!tenantId) return;
    const apiKey = (keys[provider] || "").trim();
    if (apiKey.length < 8) return;
    setBusy(provider);
    try {
      if (provider === "apollo") await saveB2BConnection({ data: { tenantId, apiKey } });
      else await saveOptionalB2BProviderFn({ data: { tenantId, provider, apiKey } });
      setKeys((s) => ({ ...s, [provider]: "" }));
      await query.invalidateQueries({ queryKey: ["b2b-connection"] });
      toast.success(`${PROVIDERS.find((p) => p.id === provider)?.name} conectado.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Conexão falhou");
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(provider: ProviderId) {
    if (!tenantId) return;
    setBusy(provider);
    try {
      if (provider === "apollo") await removeB2BConnection({ data: { tenantId } });
      else await removeOptionalB2BProviderFn({ data: { tenantId, provider } });
      await query.invalidateQueries({ queryKey: ["b2b-connection"] });
      toast.success(`${PROVIDERS.find((p) => p.id === provider)?.name} desconectado.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao desconectar");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-4 border-t pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Suas contas B2B / Prospecção</h2>
        <Button asChild variant="outline">
          <Link to="/admin/dashboard">Painel B2B</Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Cada cliente usa sua própria chave. Chaves são salvas no backend e usadas somente quando
        você autoriza na pesquisa.
      </p>

      <div className="grid gap-4">
        {PROVIDERS.map((p) => {
          const isConnected = connected.has(p.id);
          return (
            <div key={p.id} className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-medium">{p.name}</div>
                  <div className="text-xs text-muted-foreground">{p.description}</div>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] ${isConnected ? "bg-emerald-500/10 text-emerald-600" : "bg-muted text-muted-foreground"}`}
                >
                  {isConnected ? "Conectado" : "Não conectado"}
                </span>
              </div>
              <form
                className="mt-3 flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void connect(p.id);
                }}
              >
                <Input
                  type="password"
                  aria-label={p.placeholder}
                  placeholder={p.placeholder}
                  autoComplete="off"
                  value={keys[p.id] || ""}
                  onChange={(e) => setKeys((s) => ({ ...s, [p.id]: e.target.value }))}
                  minLength={8}
                  maxLength={512}
                  className="max-w-sm"
                />
                <Button disabled={busy === p.id || (keys[p.id] || "").trim().length < 8}>
                  {busy === p.id ? "Aguarde…" : isConnected ? "Substituir chave" : "Conectar"}
                </Button>
                {isConnected && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy === p.id}
                    onClick={() => void disconnect(p.id)}
                  >
                    Desconectar
                  </Button>
                )}
              </form>
              <p className="mt-2 text-xs text-muted-foreground">{p.help}</p>
            </div>
          );
        })}
      </div>

      {status.error && (
        <p role="alert" className="text-destructive">
          Não foi possível consultar suas conexões.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        CSV disponível sem conexão. Provedores pagos só são usados com autorização explícita na
        busca.
      </p>
    </section>
  );
}
