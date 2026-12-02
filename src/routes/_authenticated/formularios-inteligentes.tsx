import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Zap, Trash2, Save, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/formularios-inteligentes")({
  head: () =>
    seo(
      "Formularios Inteligentes",
      "Crie formularios com campos condicionais que se adaptam ao comportamento do lead."
    ),
  component: SmartFormsPage,
});

interface SmartField {
  id: string;
  label: string;
  type: "text" | "email" | "tel" | "select" | "textarea";
  options?: string[];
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
];

function SmartFormsPage() {
  const [forms, setForms] = useState<SmartForm[]>([]);
  const [editing, setEditing] = useState<SmartForm | null>(null);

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
      name: `Formulario ${forms.length + 1}`,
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

  const saveForm = () => {
    if (!editing) return;
    const next = forms.map((f) => (f.id === editing.id ? editing : f));
    saveForms(next);
    setEditing(null);
    toast.success("Formulario salvo!");
  };

  const removeForm = (id: string) => {
    if (!window.confirm("Excluir este formulario?")) return;
    saveForms(forms.filter((f) => f.id !== id));
    if (editing?.id === id) setEditing(null);
  };

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Formularios Inteligentes"
        sub="Crie formularios com campos condicionais."
      >
        <Button onClick={createForm} variant="default" size="sm">
          <Plus className="mr-1" /> Novo Formulario
        </Button>
      </PageHeader>

      <div className="max-w-5xl mx-auto p-4 space-y-6">
        <div className="p-3 rounded bg-amber-50 border border-amber-100 text-[11px] text-amber-800">
          <AlertCircle className="mr-1.5 size-4" />
          <strong>Recurso pago:</strong> formularios inteligentes exigem upgrade de plano.
        </div>

        {editing ? (
          <div className="bg-card p-6 rounded-xl border border-border">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold">{editing.name}</h2>
              <div className="flex gap-2">
                <Button onClick={() => setEditing(null)} variant="outline" size="sm">
                  Cancelar
                </Button>
                <Button onClick={saveForm} variant="default">
                  <Save className="mr-1" /> Salvar Formulario
                </Button>
              </div>
            </div>

            <div className="mb-6">
              <label className="text-xs font-semibold text-muted-foreground">Nome do formulario</label>
              <Input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </div>

            <div className="space-y-4">
              {editing.fields.map((field) => (
                <div key={field.id} className="p-4 rounded-xl border border-border/50 bg-background/50">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="font-semibold">{field.label}</h4>
                    <div className="flex gap-1">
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
                      <label className="text-[10px] font-semibold text-muted-foreground">Rotulo</label>
                      <Input
                        value={field.label}
                        onChange={(e) => updateField(field.id, { label: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground">Tipo</label>
                      <Input value={field.type} readOnly className="bg-muted/50 cursor-not-allowed" />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-2 mt-4">
              <Button onClick={addField} variant="outline" size="sm">
                <Plus className="mr-1" /> Adicionar campo
              </Button>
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
            {forms.length === 0 && (
              <div className="col-span-3 text-center py-16 bg-muted/50 rounded-2xl border border-dashed border-border">
                <Zap className="size-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="text-lg font-semibold">Nenhum formulario ainda</h3>
                <p className="text-muted-foreground">Clique em "Novo Formulario" para criar.</p>
                <Button onClick={createForm} variant="default" className="mt-4">
                  <Plus className="mr-1" /> Criar Primeiro
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default SmartFormsPage;
