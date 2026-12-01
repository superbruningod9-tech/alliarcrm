import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Zap, Bell, Trash2, Save, AlertCircle, Clock, Target } from "lucide-react";
import { toast } from "sonner";
import { seo } from "@/lib/seo";

/**
 * Pop-ups de Captura de Contato
 *
 * RECURSO DE CONVERSÃO — Plano Gratuito incluso:
 *   - Criar pop-ups personalizados (saída, temporizado, clique)
 *   - Modelos prontos
 *   - Campos de captura (nome, whatsapp, email)
 *
 * RECURSOS EXCLUSIVOS PLANO PAGO (avisados na UI):
 *   - Teste A/B de pop-ups
 *   - Segmentação por comportamento (exit-intent avançado)
 */

export const Route = createFileRoute("/_authenticated/popups")({
  head: () =>
    seo(
      "Pop-ups de Captura",
      "Crie pop-ups personalizados para capturar contatos dos visitantes do seu site."
    ),
  component: PopupsPage,
});

interface PopupTrigger {
  type: "exit" | "timer" | "click" | "scroll";
  value?: number;
}

interface Popup {
  id: string;
  name: string;
  template: string;
  title: string;
  subtitle: string;
  buttonText: string;
  buttonUrl: string;
  fields: string[];
  trigger: PopupTrigger;
  active: boolean;
  impressions: number;
  conversions: number;
  createdAt: string;
}

const POPUP_TEMPLATES: { id: string; name: string; description: string; data: Partial<Popup> }[] = [
  {
    id: "saida",
    name: "Pop-up de Saída",
    description: "Aparece quando o visitante está prestes a sair da página.",
    data: {
      title: "Espera! Não perca esta oferta",
      subtitle: "Deixe seu contato para receber condições especiais.",
      buttonText: "Quero Minhas Vagas",
      buttonUrl: "https://wa.me/5511999999999",
      fields: ["nome", "whatsapp", "email"],
      trigger: { type: "exit" },
    },
  },
  {
    id: "temporizado",
    name: "Pop-up Temporizado",
    description: "Aparece após X segundos na página.",
    data: {
      title: "Tem algo para você",
      subtitle: "Cadastre-se para receber nossas novidades.",
      buttonText: "Cadastre-se",
      buttonUrl: "https://wa.me/5511999999999",
      fields: ["nome", "email"],
      trigger: { type: "timer", value: 10 },
    },
  },
  {
    id: "scroll",
    name: "Pop-up por Scroll",
    description: "Aparece depois que o visitante rolar X% da página.",
    data: {
      title: "Não saia de mãos vazias",
      subtitle: "Inscreva-se para receber nossa proposta.",
      buttonText: "Quero receber",
      buttonUrl: "https://wa.me/5511999999999",
      fields: ["nome", "whatsapp"],
      trigger: { type: "scroll", value: 60 },
    },
  },
];

function PopupsPage() {
  const [popups, setPopups] = useState<Popup[]>([]);
  const [editing, setEditing] = useState<Popup | null>(null);

  const stored = localStorage.getItem("alliar:popups");
  if (stored && popups.length === 0) {
    try {
      setPopups(JSON.parse(stored));
    } catch {}
  }

  const savePopups = (next: Popup[]) => {
    setPopups(next);
    localStorage.setItem("alliar:popups", JSON.stringify(next));
  };

  const createPopup = () => {
    const p: Popup = {
      id: `popup-${Date.now()}`,
      name: `Novo Pop-up ${popups.length + 1}`,
      template: "saida",
      title: "Quer uma oferta especial?",
      subtitle: "Deixe seu contato que entramos em relação.",
      buttonText: "Quero Minhas Vagas",
      buttonUrl: "https://wa.me/5511999999999",
      fields: ["nome", "whatsapp"],
      trigger: { type: "exit" },
      active: false,
      impressions: 0,
      conversions: 0,
      createdAt: new Date().toISOString(),
    };
    setEditing(p);
  };

  const loadTemplate = (id: string) => {
    const tpl = POPUP_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    const p: Popup = {
      id: `popup-${Date.now()}`,
      name: `Novo Pop-up - ${tpl.name}`,
      template: id,
      title: tpl.data.title ?? "",
      subtitle: tpl.data.subtitle ?? "",
      buttonText: tpl.data.buttonText ?? "",
      buttonUrl: tpl.data.buttonUrl ?? "",
      fields: tpl.data.fields ?? ["nome", "whatsapp"],
      trigger: tpl.data.trigger ?? { type: "exit" },
      active: false,
      impressions: 0,
      conversions: 0,
      createdAt: new Date().toISOString(),
    };
    setEditing(p);
  };

  const updatePopup = (updated: Partial<Popup>) => {
    if (!editing) return;
    setEditing({ ...editing, ...updated });
  };

  const removePopup = (id: string) => {
    if (!window.confirm("Excluir este pop-up?")) return;
    savePopups(popups.filter((p) => p.id !== id));
    if (editing?.id === id) setEditing(null);
  };

  const toggleActive = (p: Popup) => {
    const next = popups.map((x) => (x.id === p.id ? { ...x, active: !x.active } : x));
    savePopups(next);
    toast.success(p.active ? "Pop-up desativado" : "Pop-up ativado!");
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Pop-ups de Captura"
        subtitle="Crie pop-ups personalizados para capturar contatos dos visitantes do seu site."
        actions={
          <Button onClick={createPopup} variant="default" size="sm" disabled={!!editing}>
            <Plus className="mr-1" /> Novo Pop-up
          </Button>
        }
      />

      {editing ? (
        <div className="max-w-6xl mx-auto p-4 space-y-6">
          <div className="grid grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-6">
              <div className="bg-card p-4 rounded-xl border border-border">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold">{editing.name}</h2>
                  <Button
                    onClick={() => {
                      if (editing) {
                        savePopups(popups.map((p) => (p.id === editing.id ? editing : p)));
                        setEditing(null);
                        toast.success("Pop-up salvo!");
                      }
                    }}
                    variant="default"
                  >
                    <Save className="mr-1" /> Salvar Pop-up
                  </Button>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Nome interno</label>
                    <Input value={editing.name} onChange={(e) => updatePopup({ name: e.target.value })} />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">Título</label>
                      <Input value={editing.title} onChange={(e) => updatePopup({ title: e.target.value })} />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">Botão</label>
                      <Input value={editing.buttonText} onChange={(e) => updatePopup({ buttonText: e.target.value })} />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Subtítulo / descrição</label>
                    <textarea
                      value={editing.subtitle}
                      onChange={(e) => updatePopup({ subtitle: e.target.value })}
                      className="w-full p-2 text-sm rounded border border-input bg-background"
                      rows={3}
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Link do botão (WhatsApp ou página)</label>
                    <Input value={editing.buttonUrl} placeholder="https://wa.me/5511..." onChange={(e) => updatePopup({ buttonUrl: e.target.value })} />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Campos de captura (separados por vírgula)</label>
                    <Input
                      value={editing.fields.join(", ")}
                      onChange={(e) =>
                        updatePopup({ fields: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })
                      }
                      placeholder="nome, whatsapp, email, empresa"
                    />
                    <p className="text-[10px] text-muted-foreground">Campos sugeridos: nome, whatsapp, email, empresa</p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">Gatilho</label>
                      <Input value={editing.trigger.type} readOnly className="bg-muted/50 cursor-not-allowed" />
                    </div>
                    <div>
                      {editing.trigger.type === "timer" && (
                        <>
                          <label className="text-xs font-semibold text-muted-foreground">Após (segundos)</label>
                          <Input
                            type="number"
                            value={String(editing.trigger.value ?? 10)}
                            onChange={(e) =>
                              updatePopup({ trigger: { type: "timer", value: Number(e.target.value) || 10 } })
                            }
                          />
                        </>
                      )}
                      {editing.trigger.type === "scroll" && (
                        <>
                          <label className="text-xs font-semibold text-muted-foreground">Após rolar (%)</label>
                          <Input
                            type="number"
                            value={String(editing.trigger.value ?? 60)}
                            onChange={(e) =>
                              updatePopup({ trigger: { type: "scroll", value: Number(e.target.value) || 60 } })
                            }
                          />
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex gap-3 pt-4">
                  <Button onClick={() => toggleActive(editing)} variant={editing.active ? "destructive" : "default"}>
                    {editing.active ? "Desativar" : "Ativar Pop-up"}
                  </Button>
                  {editing.active && (
                    <div className="p-3 rounded bg-emerald-50 border border-emerald-100 text-[11px] text-emerald-800">
                      <Clock className="mr-1 size-4" />
                      Pop-up ativo. Cole o código de instalação no seu site (gerado ao salvar).
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-card p-4 rounded-xl border border-border">
                <h3 className="font-bold mb-3">Código de instalação</h3>
                <p className="text-xs text-muted-foreground mb-3">
                  Copie este código e cole no final da tag <code className="font-mono text-[10px]">script</code> do seu site:
                </p>
                <div className="bg-muted p-3 rounded overflow-x-auto text-[10px] font-mono text-foreground break-all">
                  {`<script>
(function(){
  const cfg = ${JSON.stringify({
    id: editing?.id,
    title: editing?.title,
    subtitle: editing?.subtitle,
    buttonText: editing?.buttonText,
    buttonUrl: editing?.buttonUrl,
    fields: editing?.fields,
    trigger: editing?.trigger,
  })};
  console.log("Alliar Popup configurado:", cfg);
})();
</script>`}
                </div>
                <Button
                  onClick={() =>
                    navigator.clipboard.writeText(
                      `<script>(function(){const cfg=${JSON.stringify({
                        id: editing?.id,
                        title: editing?.title,
                        subtitle: editing?.subtitle,
                        buttonText: editing?.buttonText,
                        buttonUrl: editing?.buttonUrl,
                        fields: editing?.fields,
                        trigger: editing?.trigger,
                      })};console.log("Alliar Popup configurado:", cfg);})();</script>`
                    )
                  }
                  variant="outline"
                  size="sm"
                >
                  Copiar código
                </Button>
              </div>
            </div>

            <div className="lg:col-span-4 space-y-4">
              <div className="bg-card p-4 rounded-xl border border-border sticky top-4">
                <h3 className="font-bold mb-3 flex items-center gap-2">
                  <Target className="size-4" /> Escolher modelo
                </h3>
                <div className="space-y-2">
                  {POPUP_TEMPLATES.map((tpl) => (
                    <div
                      key={tpl.id}
                      onClick={() => loadTemplate(tpl.id)}
                      className="p-3 rounded-lg border border-border/50 hover:border-primary cursor-pointer transition-colors"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-semibold text-sm">{tpl.name}</span>
                        <Zap className="size-3.5 text-primary" />
                      </div>
                      <p className="text-[10px] text-muted-foreground">{tpl.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded bg-amber-50 border border-amber-100 text-[11px] text-amber-800">
                <AlertCircle className="mr-1.5 size-4" />
                <strong>Plano gratuito:</strong> pop-ups de saída e temporizado inclusos.{" "}
                <br />
                Recursos pagos (teste A/B, segmentação avançada) exigem upgrade — avise o usuário antes de ativar.
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="max-w-4xl mx-auto p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {popups.map((p) => (
              <div key={p.id} className="bg-card p-4 rounded-xl border border-border hover:border-primary/50 transition-colors">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-semibold">{p.name}</h3>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${
                    p.active ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground"
                  }`}>
                    {p.active ? "Ativo" : "Inativo"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mb-3">
                  {p.trigger.type === "exit" ? "Saída" : p.trigger.type === "timer" ? `Timer (${p.trigger.value}s)` : `Scroll (${p.trigger.value}%)`}
                </p>
                <div className="flex gap-2">
                  <Button onClick={() => setEditing(p)} size="sm" variant="outline">Editar</Button>
                  <Button
                    onClick={() => toggleActive(p)}
                    size="sm"
                    variant={p.active ? "destructive" : "default"}
                  >
                    {p.active ? "Desativar" : "Ativar"}
                  </Button>
                </div>
                <div className="mt-2 flex gap-1 text-[10px]">
                  <span className="text-muted-foreground">{p.impressions} impressões</span>
                  <span className="text-muted-foreground">{p.conversions} conversões</span>
                </div>
                <Button
                  onClick={() => removePopup(p.id)}
                  size="sm"
                  variant="outline"
                  className="w-full mt-1 text-xs text-destructive"
                >
                  Excluir
                </Button>
              </div>
            ))}
          </div>

          {popups.length === 0 && (
            <div className="text-center py-16 bg-muted/50 rounded-2xl border border-dashed border-border">
              <Bell className="size-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold">Nenhum pop-up ainda</h3>
              <p className="text-muted-foreground">Clique em "Novo Pop-up" para criar seu primeiro pop-up de captura.</p>
              <Button onClick={createPopup} variant="default" asChild={false} className="mt-4">
                <Plus className="mr-1" /> Criar Primeiro Pop-up
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default PopupsPage;
