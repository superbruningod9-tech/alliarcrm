import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useApp } from "@/lib/store";
import { seo } from "@/lib/seo";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { aiAssist } from "@/lib/ai.functions";
import { useAiConfig } from "@/hooks/useAiConfig";
import { discoverArea, saveDiscoveredLeads } from "@/lib/discovery.functions";
import type { MasterLead } from "@/lib/discovery/types";
import { Building2, Download, ExternalLink, Loader2, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/mercado")({
  head: () => seo("Inteligência de Mercado · Alliar CRM", "Pesquisa de concorrentes, segmentos e oportunidades com fontes reais e análise por IA."),
  component: MercadoPage,
});

export function MercadoPage() {
  const app = useApp();
  const discover = useServerFn(discoverArea);
  const saveLeads = useServerFn(saveDiscoveredLeads);
  const ai = useServerFn(aiAssist);
  const aiConfig = useAiConfig("competitive");

  const [niche, setNiche] = useState("");
  const [city, setCity] = useState("Porto Alegre");
  const [results, setResults] = useState<MasterLead[]>([]);
  const [searchedAt, setSearchedAt] = useState<string | null>(null);
  const [sourceCounts, setSourceCounts] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [report, setReport] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  const selected = results.filter((l) => selectedKeys.includes(l.key));

  const runSearch = async () => {
    if (!niche.trim() || busy) return;
    setBusy(true);
    setReport(null);
    try {
      const r = await discover({
        data: { niches: [niche.trim()], mode: "city", city: city.trim() || "Porto Alegre", expand: true, enrich: false },
      });
      if (r.error) {
        toast.error(r.error);
        return;
      }
      setResults((r.leads ?? []).slice(0, 50));
      setSearchedAt(new Date().toISOString());
      const s = r.stats?.sources;
      setSourceCounts(s ? `Places: ${s.googlePlaces} · OSM: ${s.osm} · Web: ${s.web} · Receita: ${s.receita}` : "");
      setSelectedKeys([]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha na pesquisa.");
    } finally {
      setBusy(false);
    }
  };

  const analyze = async (compare: boolean) => {
    if (!results.length || aiBusy) return;
    if (!aiConfig.confirmPaidUse()) return;
    setAiBusy(true);
    try {
      const evidence = (compare ? selected : results.slice(0, 12)).map((l) => ({
        name: l.name,
        city: l.city,
        website: l.website ?? null,
        sources: l.sources,
        categories: l.categories,
        confidence: l.confidenceScore ?? l.score ?? null,
        consultedAt: searchedAt,
        verifiedAt: l.lastVerifiedAt ?? null,
      }));
      const prompt = compare
        ? "Compare as empresas selecionadas com base APENAS nas evidências: presença digital, serviços, posicionamento e diferenciais. Não invente dados financeiros."
        : "Analise segmento, concorrentes, oportunidades regionais e presença digital com base APENAS nas evidências coletadas. Não invente dados.";
      const r = await ai({
        data: {
          task: "competitive",
          context: JSON.stringify({ niche, city, evidence }).slice(0, 3500),
          messages: [{ role: "user", content: prompt }],
          provider: aiConfig.provider,
          model: aiConfig.model,
          apiKey: aiConfig.apiKey,
          fallbackProvider: aiConfig.fallbackProvider,
          tenantId: aiConfig.tenantId,
          requestId: aiConfig.newRequestId(),
          feature: "competitive",
          paidAuthorized: aiConfig.isPaid,
        },
      });
      if (r.blocked) {
        toast.error(r.reason ?? "Chamada bloqueada por limite ou autorização.");
        return;
      }
      if (r.error) {
        toast.error(r.error);
        return;
      }
      setReport(r.text);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao analisar resultados.");
    } finally {
      setAiBusy(false);
    }
  };

  const exportReport = () => {
    const lines = [
      `# Inteligência de Mercado — ${niche}`,
      `Cidade: ${city} | Consulta: ${searchedAt ?? "—"} | Fontes: ${sourceCounts || "—"}`,
      "",
      ...results.map((l) =>
        [
          `## ${l.name}`,
          `- Cidade: ${l.city ?? "—"}`,
          `- Categorias: ${(l.categories ?? []).join(", ") || "—"}`,
          `- Site: ${l.website ?? "—"}`,
          `- Fontes: ${(l.sources ?? []).join(", ") || "—"}`,
          `- Confiança: ${l.confidenceScore ?? l.score ?? "—"}`,
          `- Verificado em: ${l.lastVerifiedAt ?? "não verificado"}`,
          "",
        ].join("\n")
      ),
      report ? `## Análise da IA\n${report}` : "",
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `inteligencia-mercado-${niche.trim().replace(/\s+/g, "-").toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const saveSelected = async () => {
    if (!app.tenantId) {
      toast.error("Selecione uma empresa ativa antes de salvar.");
      return;
    }
    if (!selected.length) return;
    try {
      const r = await saveLeads({ data: { tenantId: app.tenantId, leads: selected.map((l) => ({ ...l, key: l.key, name: l.name })) } });
      if (r.error) toast.error(r.error);
      else toast.success(`${r.saved} empresa(s) salva(s) no módulo B2B.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao salvar empresas.");
    }
  };

  const toggleKey = (key: string) =>
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : prev.length >= 3 ? prev : [...prev, key]));

  return (
    <div className="space-y-6">
      <PageHeader title="Inteligência de Mercado" sub="Pesquisa real de concorrentes, segmentos e oportunidades com fontes B2B já integradas." />

      <section className="rounded-xl border bg-card p-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <Input value={niche} onChange={(e) => setNiche(e.target.value)} placeholder="Segmento, nicho ou concorrente (ex.: clínicas de imagem)" className="text-xs" />
          <Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Cidade" className="text-xs sm:max-w-xs" />
          <Button size="sm" onClick={() => void runSearch()} disabled={busy || !niche.trim()} className="gap-1.5 shrink-0">
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
            {busy ? "Pesquisando…" : "Pesquisar"}
          </Button>
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">
          Fontes reais: Google Places, OpenStreetMap, web e Receita Federal (via módulo de descoberta). Nenhum dado é inventado.
        </p>
      </section>

      {searchedAt && (
        <section className="rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground">Resultados ({results.length})</h2>
              <p className="text-[10px] text-muted-foreground">Consulta: {new Date(searchedAt).toLocaleString("pt-BR")} · {sourceCounts}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void analyze(false)} disabled={aiBusy || !results.length} className="gap-1.5">
                {aiBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                Analisar com IA
              </Button>
              <Button variant="outline" size="sm" onClick={() => void analyze(true)} disabled={aiBusy || selected.length < 2} className="gap-1.5">
                Comparar ({selected.length})
              </Button>
              <Button variant="outline" size="sm" onClick={exportReport} disabled={!results.length} className="gap-1.5">
                <Download className="size-3.5" /> Exportar
              </Button>
              <Button variant="outline" size="sm" onClick={() => void saveSelected()} disabled={!selected.length} className="gap-1.5">
                <Building2 className="size-3.5" /> Salvar no B2B
              </Button>
            </div>
          </div>

          {results.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">Nenhuma empresa encontrada para o segmento/cidade informados.</div>
          ) : (
            <div className="divide-y divide-border/60">
              {results.map((l) => (
                <div key={l.key} className="flex items-start gap-3 p-4">
                  <input
                    type="checkbox"
                    checked={selectedKeys.includes(l.key)}
                    onChange={() => toggleKey(l.key)}
                    className="mt-1 size-3.5 accent-[var(--primary)]"
                    aria-label={`Selecionar ${l.name}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-foreground">{l.name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {l.city || "Cidade não informada"} · {(l.categories ?? []).slice(0, 3).join(", ") || "Sem categoria"}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                      {(l.sources ?? []).map((s) => (
                        <span key={s} className="rounded-full bg-muted px-1.5 py-0.5 font-semibold uppercase">{s}</span>
                      ))}
                      <span>Confiança: {l.confidenceScore ?? l.score ?? "—"}</span>
                      {l.lastVerifiedAt && <span>Verificado: {new Date(l.lastVerifiedAt).toLocaleDateString("pt-BR")}</span>}
                    </div>
                  </div>
                  {l.website && (
                    <a href={l.website} target="_blank" rel="noreferrer" className="shrink-0 text-primary hover:underline" title={l.website}>
                      <ExternalLink className="size-3.5" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {report && (
        <section className="rounded-xl border bg-card p-4">
          <h2 className="text-sm font-bold text-foreground">Análise gerada a partir dos resultados reais</h2>
          <div className="mt-3 whitespace-pre-wrap text-xs text-foreground leading-relaxed">{report}</div>
        </section>
      )}

      <p className="text-[10px] text-muted-foreground">
        <Link to="/prospeccao" className="text-primary hover:underline">Abrir Prospecção B2B</Link> para enriquecer e salvar empresas encontradas.
      </p>
    </div>
  );
}
