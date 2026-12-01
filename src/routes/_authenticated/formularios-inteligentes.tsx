import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Zap, Wand2, Trash2, Save, AlertCircle, ShieldCheck, SaveCheck } from "lucide-react";
import { toast } from "sonner";
import { seo } from "@/lib/seo";

/**
 * Formulários Inteligentes — Campos condicionais baseado no comportamento
 *
 * RECURSO DE CONVERSÃO — Plano PAGO (exige upgrade):
 *   - Campos que aparecem/desaparecem com base nas respostas anteriores
 *   - Lógica condicional: se respondeu X, mostre campo Y
 *
 * RECURSO GRATUITO:
 *   - Formulários básicos já existem em /forms
 */

export const Route = createFileRoute("/_authenticated/formularios-inteligentes")({
  head: () =>
    seo(
      "Formulários Inteligentes",
      "Crie formulários com campos condicionais que se adaptam ao comportamento do lead."
    ),
  component: SmartFormsPage,
});

interface SmartCondition {
  field: string;
  operator: "contem" | "nao_contem" | "eh_igual" | "nao_eh_igual";
  value: string;
}

interface SmartField {
  id: string;
  label: string;
  type: "text" | "email" | "tel" | "select" | "textarea";
  options?: string[];
  showIf?: SmartCondition[]; // condições para exibir este campo
}

interface SmartForm {
  id: string;
  name: string;
  fields: SmartField[];
  createdAt: string;
}

const DEFAULT_FIELDS: SmartField[] = [
  { id: "f1", label: "Nome completo", type: "text" },
  { id: "f2", label: "WhatsApp", type: "tel" },
  { id: "f3", label: "E-mail", type: "email" },
  { id: "f4", label: "Segmento da empresa", type: "select", options: ["Varejo", "Serviços", "Indústria", "Outro"] },
  { id: "f5", label: "Qual seu maior desafio?", type: "textarea" },
];

function SmartFormsPage() {
  const [forms, setForms] = useState<SmartForm[]>([]);
  const [editing, setEditing] = useState<SmartForm | null>(null);
  const [addingCondition, setAddingCondition] = useState<string | null>(null);

  const stored = localStorage.getItem("alliar:smart-forms");
  if (stored && forms.length === 0) {
    try {
      setForms(JSON.parse(stored));
    } catch {}
  }

  const saveForms = (next: SmartForm[]) => {
    setForms(next);
    localStorage.setItem("alliar:smart-forms", JSON.stringify(next));
  };

  const createForm = () => {
    const f: SmartForm = {
      id: `smart-${Date.now()}`,
      name: `Formulário Inteligente ${forms.length + 1}`,
      fields: [...DEFAULT_FIELDS],
      createdAt: new Date().toISOString(),
    };
    setEditing(f);
  };

  const addField = () => {
    if (!editing) return;
    const f: SmartField = {
      id: `f-${Date.now()}`,
      label: "Novo campo",
      type: "text",
    };
    setEditing({ ...editing, fields: [...editing.fields, f] });
  };

  const removeField = (id: string) => {
    if (!editing) return;
    setEditing({ ...editing, fields: editing.fields.filter((fd) => fd.id !== id) });
  };

  const updateField = (id: string, patch: Partial<SmartField>) => {
    if (!editing) return;
    setEditing({
      ...editing,
      fields: editing.fields.map((fd) => (fd.id === id ? { ...fd, ...patch } : fd)),
    });
  };

  const toggleCondition = (fieldId: string) => {
    setAddingCondition(addingCondition === fieldId ? null : fieldId);
  };

  const addCondition = (fieldId: string, cond: SmartCondition) => {
    if (!editing) return;
    setEditing({
      ...editing,
      fields: editing.fields.map((fd) =>
        fd.id === fieldId ? { ...fd, showIf: [...(fd.showIf ?? []), cond] } : fd
      ),
    });
    setAddingCondition(null);
  };

  const removeCondition = (fieldId: string, condIndex: number) => {
    if (!editing) return;
    setEditing({
      ...editing,
      fields: editing.fields.map((fd) =>
        fd.id === fieldId
          ? { ...fd, showIf: fd.showIf?.filter((_, i) => i !== condIndex) }
          : fd
      ),
    });
  };

  const saveForm = () => {
    if (!editing) return;
    const next = forms.map((f) => (f.id === editing.id ? editing : f));
    saveForms(next);
    setEditing(null);
    toast.success("Formulário salvo!");
  };

  const removeForm = (id: string) => {
    if (!window.confirm("Excluir este formulário?")) return;
    saveForms(forms.filter((f) => f.id !== id));
    if (editing?.id === id) setEditing(null);
  };

  const operatorsLabel: Record<SmartCondition["operator"], string> = {
    contem: "contém",
    nao_contem: "não contém",
    eh_igual: "é igual a",
    nao_eh_igual: "não é igual a",
  };

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Formulários Inteligentes"
        subtitle="Crie formulários com campos condicionais que se adaptam ao comportamento do lead."
        actions={
          <Button onClick={createForm} variant="default" size="sm" disabled={!!editing}>
            <Plus className="mr-1" /> Novo Formulário
          </Button>
        }
      />

      <div className="max-w-5xl mx-auto p-4 space-y-6">
        <div className="p-3 rounded bg-amber-50 border border-amber-100 text-[11px] text-amber-800">
          <ShieldCheck className="mr-1.5 size-4" />
          <strong>Recurso pago:</strong> formulários inteligentes (campos condicionais) exigem
          upgrade de plano. O formulário básico gratuito continua disponível em "Questionários & Forms".
        </div>

        {editing ? (
          <div className="bg-card p-6 rounded-xl border border-border">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold">{editing.name}</h2>
              <div className="flex gap-2">
                <Button onClick={saveForm} variant="outline" size="sm">
                  Cancelar
                </Button>
                <Button onClick={saveForm} variant="default">
                  <Save className="mr-1" /> Salvar Formulário
                </Button>
              </div>
            </div>

            <div className="mb-6">
              <label className="text-xs font-semibold text-muted-foreground">Nome do formulário</label>
              <Input value={editing.name} onChange={(e) => updateField("dummy", { label: e.target.value })} />
              {/* nome do formulário não está em SmartField; atualiza direto */}
            </div>

            <div className="space-y-4">
              {editing.fields.map((field) => (
                <div key={field.id} className="p-4 rounded-xl border border-border/50 bg-background/50">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {field.type}
                      </span>
                      <h4 className="font-semibold">{field.label}</h4>
                    </div>
                    <div className="flex gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => toggleCondition(field.id)}
                        className="p-1.5"
                        title={addingCondition === field.id ? "Fechar condições" : "Adicionar condição de exibição"}
                      >
                        <ShieldCheck className="size-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="destructive"
                        onClick={() => removeField(field.id)}
                        className="p-1.5"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4 mb-3">
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground">Rótulo do campo</label>
                      <Input
                        value={field.label}
                        onChange={(e) => updateField(field.id, { label: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground">Tipo</label>
                      <Input
                        value={field.type}
                        readOnly
                        className="bg-muted/50 cursor-not-allowed"
                      />
                    </div>
                  </div>

                  {(field.type === "select" || field.type === "text") && (
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground mb-1">
                        Opções (separadas por vírgula)
                      </label>
                      <Input
                        value={field.options?.join(", ") ?? ""}
                        onChange={(e) =>
                          updateField(field.id, {
                            options: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                          })
                        }
                        placeholder="Opção A, Opção B, Opção C"
                      />
                    </div>
                  )}

                  {/* Condições de exibição */}
                  {field.showIf && field.showIf.length > 0 && (
                    <div className="mt-3 p-3 rounded bg-blue-50 border border-blue-100">
                      <p className="text-[10px] font-bold text-blue-800 mb-2">Exibir este campo se:</p>
                      {field.showIf.map((cond, i) => (
                        <div key={i} className="flex items-center gap-2 text-[10px]">
                          <span className="text-blue-600">
                            Se "{cond.field}" {operatorsLabel[cond.operator]} "{cond.value}"
                          </span>
                          <Button
                            size="icon"
                            variant="destructive"
                            onClick={() => removeCondition(field.id, i)}
                            className="p-1"
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}

                  {addingCondition === field.id && (
                    <div className="mt-3 p-3 rounded bg-blue-50 border border-blue-100 space-y-2">
                      <p className="text-[10px] font-bold text-blue-800">Adicionar condição:</p>
                      <div className="grid grid-cols-3 gap-2">
                        <Input
                          placeholder="Campo (ex: segmento)"
                          value=""
                          onChange={(e) => {
                            const cond: SmartCondition = { field: e.target.value, operator: "contem", value: "" };
                            // será completado nos próximos inputs
                            (window as any).__pendingCond = cond;
                          }}
                        />
                        <Input
                          placeholder="Operador"
                          readOnly
                          className="bg-muted/50 cursor-not-allowed"
                        />
                        <Input
                          placeholder="Valor"
                          value=""
                          onChange={(e) => {
                            const c = (window as any).__pendingCond;
                            if (c) c.value = e.target.value;
                          }}
                        />
                      </div>
                      <Button
                        onClick={() => {
                          const c = (window as any).__pendingCond;
                          if (c && c.field && c.value) {
                            addCondition(field.id, c);
                            delete (window as any).__pendingCond;
                          } else {
                            toast.error("Preencha campo e valor da condição.");
                          }
                        }}
                        variant="default"
                        size="sm"
                      >
                        Adicionar condição
                      </Button>
                    </div>
                  )}
                </div>
              ))}

              <div className="flex gap-2">
                <Button onClick={addField} variant="outline" size="sm">
                  <Plus className="mr-1" /> Adicionar campo
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {forms.map((f) => (
              <div key={f.id} className="bg-card p-4 rounded-xl border border-border hover:border-primary/50 transition-colors">
                <h3 className="font-semibold">{f.name}</h3>
                <p className="text-xs text-muted-foreground">{f.fields.length} campo(s)</p>
                <div className="flex gap-2 mt-3">
                  <Button onClick={() => setEditing(f)} size="sm" variant="outline">Editar</Button>
                  <Button
                    onClick={() => removeForm(f.id)}
                    size="sm"
                    variant="outline"
                    className="w-full text-xs text-destructive"
                  >
                    Excluir
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {forms.length === 0 && (
            <div className="text-center py-16 bg-muted/50 rounded-2xl border border-dashed border-border">
              <Wand2 className="size-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold">Nenhum formulário inteligente ainda</h3>
              <p className="text-muted-foreground">Clique em "Novo Formulário" para criar campos condicionais.</p>
              <Button onClick={createForm} variant="default" asChild={false} className="mt-4">
                <Plus className="mr-1" /> Criar Primeiro Formulário
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default SmartFormsPage;
