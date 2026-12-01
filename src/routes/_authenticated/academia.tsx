import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { seo } from "@/lib/seo";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { aiAssist } from "@/lib/ai.functions";
import { useAiConfig } from "@/hooks/useAiConfig";
import { listTrainingFn, saveTrainingFn } from "@/lib/ai-persistence.functions";
import { SALES_SCENARIOS, type SalesScenario } from "@/lib/sales-sim";
import { Loader2, Send, Sparkles, Trophy } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/academia")({
  head: () => seo("Academia de Vendas · Alliar CRM", "Simulador de conversas com clientes e avaliação de desempenho de vendas."),
  component: AcademiaPage,
});

interface SimMessage {
  id: string;
  from: "seller" | "customer";
  content: string;
}

const DIFF_LABEL: Record<string, string> = { facil: "Fácil", medio: "Médio", dificil: "Difícil" };

export function AcademiaPage() {
  const ai = useServerFn(aiAssist);
  const aiConfig = useAiConfig("sales_sim");
  const saveTraining = useServerFn(saveTrainingFn);
  const listTraining = useServerFn(listTrainingFn);

  const [sessions, setSessions] = useState<Awaited<ReturnType<typeof listTrainingFn>>["sessions"]>([]);
  const [savedEval, setSavedEval] = useState<string | null>(null);

  const [scenario, setScenario] = useState<SalesScenario | null>(null);
  const [messages, setMessages] = useState<SimMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [evalReport, setEvalReport] = useState<string | null>(null);
  const [evalBusy, setEvalBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aiConfig.tenantId) return;
    void listTraining({ data: { tenantId: aiConfig.tenantId } })
      .then((r) => setSessions(r.sessions))
      .catch(() => setSessions([]));
  }, [aiConfig.tenantId]);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  const startScenario = (s: SalesScenario) => {
    setScenario(s);
    setMessages([]);
    setEvalReport(null);
    setSavedEval(null);
    setInput("");
  };

  const send = async () => {
    if (!scenario || !input.trim() || busy) return;
    if (!aiConfig.confirmPaidUse()) return;
    const text = input.trim();
    setInput("");

    const userMsg: SimMessage = { id: `u-${Date.now()}`, from: "seller", content: text };
    const history = messages
      .filter((m) => m.id !== userMsg.id)
      .map((m) => ({ role: (m.from === "seller" ? "user" : "assistant") as "user" | "assistant", content: m.content }));

    setMessages((prev) => [...prev, userMsg]);
    setBusy(true);

    try {
      const r = await ai({
        data: {
          task: "sales_sim",
          context: JSON.stringify({
            scenario: { name: scenario.name, persona: scenario.persona, difficulty: scenario.difficulty },
            product: "solução comercial Alliar",
            price: "sob consulta",
          }).slice(0, 3500),
          messages: [...history, { role: "user", content: text }],
          provider: aiConfig.provider,
          model: aiConfig.model,
          apiKey: aiConfig.apiKey,
          fallbackProvider: aiConfig.fallbackProvider,
          tenantId: aiConfig.tenantId,
          requestId: aiConfig.newRequestId(),
          feature: "sales_sim",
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
      setMessages((prev) => [...prev, { id: `c-${Date.now()}`, from: "customer", content: r.text }]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao iniciar a simulação.");
    } finally {
      setBusy(false);
    }
  };

  const runEval = async () => {
    if (!scenario) return;
    if (!aiConfig.confirmPaidUse()) return;
    setEvalBusy(true);
    try {
      const convo = messages
        .filter((m) => m.from === "seller")
        .map((m) => m.content)
        .join("\n");
      const r = await ai({
        data: {
          task: "sales_eval",
          context: `Cenário: ${scenario.name} (${scenario.difficulty}). ${scenario.persona}`,
          messages: [{ role: "user", content: `Conversa do vendedor na simulação:\n${convo || "(sem conversa registrada)"}` }],
          provider: aiConfig.provider,
          model: aiConfig.model,
          apiKey: aiConfig.apiKey,
          fallbackProvider: aiConfig.fallbackProvider,
          tenantId: aiConfig.tenantId,
          requestId: aiConfig.newRequestId(),
          feature: "sales_eval",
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
      setEvalReport(r.text);
      if (aiConfig.tenantId && savedEval !== r.text) {
        const section = (name: string) => {
          const match = r.text.match(new RegExp(`${name}\\s*:?\\s*([\\s\\S]*?)(?:\\n\\s*(?:NOTA|PONTOS FORTES|MELHORIAS|RECOMENDAÇ|EVOLUÇÃO)|$)`, "i"));
          return match?.[1]?.trim().slice(0, 2000) ?? null;
        };
        try {
          const saved = await saveTraining({
            data: {
              tenantId: aiConfig.tenantId,
              scenarioId: scenario.id,
              difficulty: scenario.difficulty,
              sellerMessages: messages.filter((m) => m.from === "seller").map((m) => m.content),
              evaluation: r.text.slice(0, 8000),
              score: Number(r.text.match(/NOTA\s*:?\s*(\d{1,3})/i)?.[1] ?? 0) || null,
              strengths: section("PONTOS FORTES"),
              improvements: section("MELHORIAS"),
              recommendations: section("RECOMENDAÇÕES"),
            },
          });
          if (saved.ok) {
            setSavedEval(r.text);
            const refreshed = await listTraining({ data: { tenantId: aiConfig.tenantId } });
            setSessions(refreshed.sessions);
          }
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Não foi possível salvar o treino.");
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao avaliar a simulação.");
    } finally {
      setEvalBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Academia de Vendas"
        sub="Simulador de conversas com clientes e avaliação contínua do vendedor."
      />

      {!scenario ? (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SALES_SCENARIOS.map((s) => (
            <button
              key={s.id}
              onClick={() => startScenario(s)}
              className="rounded-xl border bg-card p-4 text-left transition-all hover:border-primary/40 hover:shadow-md"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-foreground">{s.name}</p>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[9px] font-bold uppercase text-muted-foreground">{DIFF_LABEL[s.difficulty]}</span>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground leading-relaxed">{s.description}</p>
            </button>
          ))}
        </section>
      ) : (
        <section className="rounded-2xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">{scenario.name}</p>
              <p className="text-[11px] text-muted-foreground">Dificuldade: {DIFF_LABEL[scenario.difficulty]}</p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => void runEval()} disabled={evalBusy || messages.filter((m) => m.from === "seller").length === 0}>
                {evalBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Trophy className="size-3.5" />}
                Avaliar conversa
              </Button>
              <Button size="sm" variant="ghost" onClick={() => startScenario(scenario)}>
                Nova simulação
              </Button>
            </div>
          </div>

          <div ref={scrollRef} className="flex max-h-[420px] min-h-[280px] flex-col gap-3 overflow-y-auto p-4">
            {messages.length === 0 && (
              <div className="m-auto text-center text-xs text-muted-foreground">
                <Sparkles className="mx-auto size-6 text-primary" />
                <p className="mt-2">Inicie a conversa como vendedor. O cliente está pronto.</p>
              </div>
            )}
            {messages.map((m) =>
              m.from === "seller" ? (
                <div key={m.id} className="ml-auto max-w-[85% rounded-2xl bg-primary px-3.5 py-2.5 text-xs text-primary-foreground">
                  {m.content}
                </div>
              ) : (
                <div key={m.id} className="mr-auto max-w-[85% rounded-2xl bg-muted px-3.5 py-2.5 text-xs text-foreground">
                  {m.content}
                </div>
              )
            )}
            {busy && (
              <div className="mr-auto rounded-2xl bg-muted px-3.5 py-2.5 text-xs text-muted-foreground">Cliente está respondendo…</div>
            )}
          </div>

          <div className="flex items-center gap-2 border-t p-3">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void send();
              }}
              placeholder="Fale com o cliente…"
              className="text-xs h-9 rounded-xl"
              disabled={busy}
            />
            <Button size="sm" onClick={() => void send()} disabled={busy || !input.trim()} className="h-9 px-3 rounded-xl gap-1 shrink-0">
              <Send className="size-3.5" />
            </Button>
          </div>
        </section>
      )}

      {evalReport && (
        <section className="rounded-xl border bg-card p-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
            <Sparkles className="size-4 text-primary" /> Avaliação da simulação
          </h2>
          <div className="mt-3 whitespace-pre-wrap text-xs text-foreground leading-relaxed">{evalReport}</div>
        </section>
      )}

      <section className="rounded-xl border bg-card p-4">
        <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Trophy className="size-4 text-primary" /> Histórico e evolução
        </h2>
        <p className="mt-1 text-[10px] text-muted-foreground">Treinamentos salvos no servidor, isolados por organização e usuário.</p>
        {sessions.length === 0 ? (
          <p className="mt-4 text-xs text-muted-foreground">Nenhum treino salvo ainda. Avalie uma conversa para registrar sua evolução.</p>
        ) : (
          <>
            <div className="mt-4 flex h-16 items-end gap-1.5 overflow-x-auto rounded-lg bg-muted/30 p-2">
              {sessions.slice(0, 12).reverse().map((s) => (
                <div key={s.id} className="flex min-w-3 flex-1 flex-col items-center gap-1" title={`${s.scenario_id}: ${s.score ?? "—"}`}>
                  <div className="w-full rounded-sm bg-primary/70" style={{ height: `${Math.max(4, (s.score ?? 0) * 0.55)}px` }} />
                  <span className="text-[8px] text-muted-foreground">{s.score ?? "—"}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 divide-y divide-border/60">
              {sessions.map((s) => (
                <div key={s.id} className="py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">{s.scenario_id}</p>
                    <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                      <span>{DIFF_LABEL[s.difficulty] ?? s.difficulty}</span>
                      <span>{new Date(s.created_at).toLocaleString("pt-BR")}</span>
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 font-bold text-primary">{s.score ?? "—"}</span>
                    </div>
                  </div>
                  {s.improvements && <p className="mt-1 text-[10px] text-muted-foreground">Melhorias: {s.improvements.slice(0, 180)}</p>}
                  {s.recommendations && <p className="mt-1 text-[10px] text-primary">Recomendações: {s.recommendations.slice(0, 180)}</p>}
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
