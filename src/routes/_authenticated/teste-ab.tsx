import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Zap, BarChart2, Trash2, Save, AlertCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { seo } from "@/lib/seo";

/**
 * Teste A/B de Landing Pages
 *
 * RECURSO DE CONVERSÃO — Plano PAGO (exige upgrade):
 *   - Criar diferentes versões de uma landing page (variantes A, B, C...)
 *   - Comparar qual converte mais leads
 *   - Usar a versão ganhadora
 */

interface ABVariant {
  id: string;
  name: string;
  title: string;
  subtitle: string;
  buttonText: string;
  views: number;
  conversions: number;
  conversionRate: number;
}

interface ABTest {
  id: string;
  name: string;
  landingPageId: string;
  variants: ABVariant[];
  winnerVariantId: string | null;
  status: "ativo" | "concluido";
  createdAt: string;
}

function ABTestPage() {
  const [tests, setTests] = useState<ABTest[]>([]);
  const [editing, setEditing] = useState<ABTest | null>(null);
  const [addingVariant, setAddingVariant] = useState<string | null>(null);

  const stored = localStorage.getItem("alliar:ab-tests");
  if (stored && tests.length === 0) {
    try {
      setTests(JSON.parse(stored));
    } catch {}
  }

  const saveTests = (next: ABTest[]) => {
    setTests(next);
    localStorage.setItem("alliar:ab-tests", JSON.stringify(next));
  };

  const createTest = () => {
    const t: ABTest = {
      id: `ab-${Date.now()}`,
      name: `Teste A/B ${tests.length + 1}`,
      landingPageId: "",
      variants: [
        {
          id: `v-${Date.now()}`,
          name: "Versão A",
          title: "Sua Oferta Aqui",
          subtitle: "Versão original da página.",
          buttonText: "Quero Saber Mais",
          views: 0,
          conversions: 0,
          conversionRate: 0,
        },
      ],
      winnerVariantId: null,
      status: "ativo",
      createdAt: new Date().toISOString(),
    };
    setEditing(t);
  };

  const addVariant = (testId: string) => {
    if (!editing) return;
    const letters = ["A", "B", "C", "D", "E"];
    const nextLetter = letters[editing.variants.length] || `V${editing.variants.length + 1}`;
    const v: ABVariant = {
      id: `v-${Date.now()}`,
      name: `Versão ${nextLetter}`,
      title: editing.variants[0].title,
      subtitle: editing.variants[0].subtitle,
      buttonText: editing.variants[0].buttonText,
      views: 0,
      conversions: 0,
      conversionRate: 0,
    };
    setEditing({ ...editing, variants: [...editing.variants, v] });
    setAddingVariant(null);
  };

  const updateVariant = (variantId: string, patch: Partial<ABVariant>) => {
    if (!editing) return;
    setEditing({
      ...editing,
      variants: editing.variants.map((v) => {
        if (v.id === variantId) {
          const merged = { ...v, ...patch };
          merged.conversionRate = merged.views > 0 ? Math.round((merged.conversions / merged.views) * 100) : 0;
          return merged;
        }
        return v;
      }),
    });
  };

  const removeVariant = (variantId: string) => {
    if (!editing) return;
    if (editing.variants.length <= 1) {
      toast.error("É necessário ao menos uma versão.");
      return;
    }
    setEditing({
      ...editing,
      variants: editing.variants.filter((v) => v.id !== variantId),
    });
  };

  const saveTest = () => {
    if (!editing) return;
    const next = tests.map((t) => (t.id === editing.id ? editing : t));
    saveTests(next);
    setEditing(null);
    toast.success("Teste A/B salvo!");
  };

  const removeTest = (id: string) => {
    if (!window.confirm("Excluir este teste A/B?")) return;
    saveTests(tests.filter((t) => t.id !== id));
    if (editing?.id === id) setEditing(null);
  };

  const declareWinner = (variantId: string) => {
    if (!editing) return;
    setEditing({ ...editing, winnerVariantId: variantId, status: "concluido" });
    toast.success("Versão ganhadora definida!");
  };

  const getWinner = (t: ABTest) => {
    if (!t.winnerVariantId) return null;
    return t.variants.find((v) => v.id === t.winnerVariantId);
  };

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Teste A/B de Landing Pages"
        subtitle="Crie diferentes versões de landing pages e use a que converter mais."
        actions={
          <Button onClick={createTest} variant="default" size="sm" disabled={!!editing}>
            <Plus className="mr-1" /> Novo Teste A/B
          </Button>
        }
      />

      <div className="max-w-6xl mx-auto p-4 space-y-6">
        <div className="p-3 rounded bg-amber-50 border border-amber-100 text-[11px] text-amber-800">
          <RefreshCw className="mr-1.5 size-4" />
          <strong>Recurso pago:</strong> teste A/B de landing pages exige upgrade de plano.
        </div>

        {editing ? (
          <div className="bg-card p-6 rounded-xl border border-border">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold">{editing.name}</h2>
              <div className="flex gap-2">
                <Button onClick={() => setEditing(null)} variant="outline" size="sm">
                  Cancelar
                </Button>
                <Button onClick={saveTest} variant="default">
                  <Save className="mr-1" /> Salvar Teste
                </Button>
              </div>
            </div>

            <div className="mb-6">
              <label className="text-xs font-semibold text-muted-foreground">Nome do teste</label>
              <Input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </div>

            <div className="space-y-4">
              {editing.variants.map((variant) => (
                <div key={variant.id} className="p-4 rounded-xl border border-border/50 bg-background/50">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {variant.name}
                      </span>
                      {editing.winnerVariantId === variant.id && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                          Ganhador
                        </span>
                      )}
                    </div>
                    <Button
                      size="icon"
                      variant="destructive"
                      onClick={() => removeVariant(variant.id)}
                      className="p-1.5"
                      disabled={editing.variants.length <= 1}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 gap-4 mb-3">
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground">Título</label>
                      <Input
                        value={variant.title}
                        onChange={(e) => updateVariant(variant.id, { title: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground">Botão</label>
                      <Input
                        value={variant.buttonText}
                        onChange={(e) => updateVariant(variant.id, { buttonText: e.target.value })}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-semibold text-muted-foreground">Subtítulo</label>
                    <textarea
                      value={variant.subtitle}
                      onChange={(e) => updateVariant(variant.id, { subtitle: e.target.value })}
                      className="w-full p-2 text-sm rounded border border-input bg-background"
                      rows={2}
                    />
                  </div>

                  <div className="mt-3 flex gap-2 text-[10px]">
                    <span className="text-muted-foreground">Visualizações: {variant.views}</span>
                    <span className="text-muted-foreground">Conversões: {variant.conversions}</span>
                    <span className="text-muted-foreground">Taxa: {variant.conversionRate}%</span>
                  </div>

                  {editing.status === "ativo" && editing.winnerVariantId === null && (
                    <Button
                      onClick={() => declareWinner(variant.id)}
                      variant="outline"
                      size="sm"
                      className="mt-2"
                    >
                      Definir como ganhador
                    </Button>
                  )}
                </div>
              ))}

              {editing.status === "ativo" && editing.winnerVariantId === null && (
                <div className="flex gap-2">
                  <Button
                    onClick={() => setAddingVariant(editing.id)}
                    variant="outline"
                    size="sm"
                  >
                    <Plus className="mr-1" /> Adicionar versão
                  </Button>
                  {addingVariant === editing.id && (
                    <Button onClick={() => addVariant(editing.id)} variant="default" size="sm">
                      Confirmar nova versão
                    </Button>
                  )}
                </div>
              )}

              {editing.winnerVariantId && (
                <div className="mt-4 p-3 rounded bg-emerald-50 border border-emerald-100">
                  <p className="text-[10px] font-bold text-emerald-800 mb-1">
                    Versão ganhadora:{ " " }
                    <strong>{editing.variants.find((v) => v.id === editing.winnerVariantId)?.name}</strong>
                  </p>
                  <p className="text-[10px] text-emerald-600">
                    Use esta versão em sua landing page publicada para maximizar conversões.
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {tests.map((t) => {
              const winner = getWinner(t);
              return (
                <div key={t.id} className="bg-card p-4 rounded-xl border border-border hover:border-primary/50 transition-colors">
                  <h3 className="font-semibold">{t.name}</h3>
                  <p className="text-xs text-muted-foreground">{t.variants.length} versão(ões)</p>
                  <div className="flex gap-2 mt-3">
                    <Button onClick={() => setEditing(t)} size="sm" variant="outline">Editar</Button>
                    <Button
                      onClick={() => removeTest(t.id)}
                      size="sm"
                      variant="outline"
                      className="w-full text-xs text-destructive"
                    >
                      Excluir
                    </Button>
                  </div>
                  {winner && (
                    <div className="mt-2 p-2 rounded bg-emerald-50 border border-emerald-100 text-[10px]">
                      Ganhador: <strong>{winner.name}</strong> ({winner.conversionRate}%)
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {tests.length === 0 && (
            <div className="text-center py-16 bg-muted/50 rounded-2xl border border-dashed border-border">
              <BarChart2 className="size-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold">Nenhum teste A/B ainda</h3>
              <p className="text-muted-foreground">Clique em "Novo Teste A/B" para criar versões de landing page.</p>
              <Button onClick={createTest} variant="default" asChild={false} className="mt-4">
                <Plus className="mr-1" /> Criar Primeiro Teste
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default ABTestPage;
