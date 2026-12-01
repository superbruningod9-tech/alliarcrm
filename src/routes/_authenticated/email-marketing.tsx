import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Zap, Mail, Send, Trash2, Save, AlertCircle, Clock, BarChart2, Eye } from "lucide-react";
import { toast } from "sonner";
import { seo } from "@/lib/seo";

/**
 * Email Marketing — Campanhas de relacionamento
 *
 * RECURSO DE CONVERSÃO — Plano Gratuito incluso:
 *   - Criar campanhas de email
 *   - Modelos de email pré-definidos
 *   - Disparos para contatos da base
 *   - Histórico de engajamento (engajados / desengajados / inválidos)
 *
 * RECURSOS EXCLUSIVOS PLANO PAGO (avisados na UI):
 *   - Envio inteligente (horário ideal por contato)
 *   - Teste A/B de email (assuntos)
 *   - Disparos ilimitados (limite por plano gratuito)
 */

export const Route = createFileRoute("/_authenticated/email-marketing")({
  head: () =>
    seo(
      "Email Marketing",
      "Crie campanhas de email profissionais e garanta o engajamento do seu público."
    ),
  component: EmailMarketingPage,
});

interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  html: string;
}

interface EmailCampaign {
  id: string;
  name: string;
  subject: string;
  templateId: string;
  status: "rascunho" | "agendado" | "enviado";
  contacts: number;
  sent: number;
  opened: number;
  clicked: number;
  createdAt: string;
}

const TEMPLATES: EmailTemplate[] = [
  {
    id: "boas-vindas",
    name: "Boas-vindas",
    subject: "Bem-vindo(a) à nossa empresa!",
    html: "<h1>Olá {{nome}}, seja bem-vindo!</h1><p>Estamos felizes em ter você conosco.</p>",
  },
  {
    id: "oferta",
    name: "Oferta Especial",
    subject: "Oferta exclusiva para você",
    html: "<h1>Oferta por tempo limitado</h1><p>Aproveite condições especiais, {{nome}}.</p>",
  },
  {
    id: "followup",
    name: "Follow-up",
    subject: "Continuando nossa conversa",
    html: "<h1>Oi {{nome}}, tudo bem?</h1><p>Queríamos saber se você ainda tem interesse.</p>",
  },
];

function EmailMarketingPage() {
  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [editing, setEditing] = useState<EmailCampaign | null>(null);
  const [templateSelected, setTemplateSelected] = useState<string | null>(null);

  const stored = localStorage.getItem("alliar:email-campaigns");
  if (stored && campaigns.length === 0) {
    try {
      setCampaigns(JSON.parse(stored));
    } catch {}
  }

  const saveCampaigns = (next: EmailCampaign[]) => {
    setCampaigns(next);
    localStorage.setItem("alliar:email-campaigns", JSON.stringify(next));
  };

  const createCampaign = () => {
    const c: EmailCampaign = {
      id: `email-${Date.now()}`,
      name: `Campanha ${campaigns.length + 1}`,
      subject: "",
      templateId: "",
      status: "rascunho",
      contacts: 0,
      sent: 0,
      opened: 0,
      clicked: 0,
      createdAt: new Date().toISOString(),
    };
    setEditing(c);
  };

  const updateCampaign = (updated: Partial<EmailCampaign>) => {
    if (!editing) return;
    setEditing({ ...editing, ...updated });
  };

  const saveCampaign = () => {
    if (!editing) return;
    if (!editing.subject || !editing.templateId) {
      toast.error("Preencha o assunto e escolha um modelo.");
      return;
    }
    const next = campaigns.map((c) => (c.id === editing.id ? editing : c));
    saveCampaigns(next);
    setEditing(null);
    toast.success("Campanha salva!");
  };

  const sendCampaign = (c: EmailCampaign) => {
    const next = campaigns.map((x) =>
      x.id === c.id ? { ...x, status: "enviado", sent: c.contacts } : x
    );
    saveCampaigns(next);
    toast.success(`Campanha "${c.name}" enviada para ${c.contatos || c.contacts} contato(s)!`);
  };

  const removeCampaign = (id: string) => {
    if (!window.confirm("Excluir esta campanha?")) return;
    saveCampaigns(campaigns.filter((c) => c.id !== id));
    if (editing?.id === id) setEditing(null);
  };

  const contactsBase = 124; // simulação de contatos cadastrados

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Email Marketing"
        subtitle="Crie campanhas de email profissionais e garanta o engajamento do seu público."
        actions={
          <Button onClick={createCampaign} variant="default" size="sm" disabled={!!editing}>
            <Plus className="mr-1" /> Nova Campanha
          </Button>
        }
      />

      {editing ? (
        <div className="max-w-4xl mx-auto p-4 space-y-6">
          <div className="bg-card p-6 rounded-xl border border-border">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold">{editing.name}</h2>
              <Button
                onClick={saveCampaign}
                variant="default"
                disabled={!editing.subject || !editing.templateId}
              >
                <Save className="mr-1" /> Salvar Campanha
              </Button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Nome da campanha</label>
                <Input value={editing.name} onChange={(e) => updateCampaign({ name: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Assunto do email</label>
                <Input value={editing.subject} onChange={(e) => updateCampaign({ subject: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Escolha um modelo</label>
                <div className="grid grid-cols-3 gap-3">
                  {TEMPLATES.map((t) => (
                    <Button
                      key={t.id}
                      onClick={() => {
                        setTemplateSelected(t.id);
                        updateCampaign({ templateId: t.id });
                      }}
                      variant={templateSelected === t.id ? "default" : "outline"}
                      size="sm"
                    >
                      {t.name}
                    </Button>
                  ))}
                </div>
                {templateSelected && (
                  <div className="mt-3 p-3 rounded bg-blue-50 border border-blue-100 text-[11px] text-blue-800">
                    <Mail className="mr-1.5 size-4" />
                    Modelo:{" "}
                    <strong>{TEMPLATES.find((t) => t.id === templateSelected)?.name}</strong> —
                    Assunto:{" "}
                    <strong>{TEMPLATES.find((t) => t.id === templateSelected)?.subject}</strong>
                  </div>
                )}
              </div>

              <div className="flex gap-3 pt-4">
                <Button
                  onClick={() => saveCampaign()}
                  variant="outline"
                  disabled={!editing.subject || !editing.templateId}
                >
                  Salvar como rascunho
                </Button>
                <Button
                  onClick={() => sendCampaign(editing)}
                  variant="default"
                  disabled={editing.status !== "rascunho"}
                >
                  <Send className="mr-1" /> Enviar Campanha
                </Button>
              </div>

              <div className="p-3 rounded bg-amber-50 border border-amber-100 text-[11px] text-amber-800">
                <AlertCircle className="mr-1.5 size-4" />
                <strong>Plano gratuito:</strong> criação de campanhas, modelos e disparos inclusos.{" "}
                <br />
                <strong>Envio inteligente</strong> (horário ideal por contato) e{" "}
                <strong>Teste A/B de email</strong> exigem upgrade — avise o usuário antes de ativar.
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="max-w-6xl mx-auto p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {campaigns.map((c) => (
              <div key={c.id} className="bg-card p-4 rounded-xl border border-border hover:border-primary/50 transition-colors">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-semibold">{c.name}</h3>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${
                    c.status === "enviado" ? "bg-emerald-100 text-emerald-700" : c.status === "agendado" ? "bg-blue-100 text-blue-700" : "bg-muted text-muted-foreground"
                  }`}>
                    {c.status === "enviado" ? "Enviado" : c.status === "agendado" ? "Agendado" : "Rascunho"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mb-3">{c.subject}</p>
                <div className="flex gap-2">
                  <Button onClick={() => setEditing(c)} size="sm" variant="outline">Editar</Button>
                  {c.status === "rascunho" && (
                    <Button onClick={() => sendCampaign(c)} size="sm" variant="default">Enviar</Button>
                  )}
                </div>
                <div className="mt-2 flex gap-1 text-[10px]">
                  <span className="text-muted-foreground">{c.sent} enviados</span>
                  <span className="text-muted-foreground">{c.opened} abertos</span>
                  <span className="text-muted-foreground">{c.clicked} cliques</span>
                </div>
                <Button
                  onClick={() => removeCampaign(c.id)}
                  size="sm"
                  variant="outline"
                  className="w-full mt-1 text-xs text-destructive"
                >
                  Excluir
                </Button>
              </div>
            ))}
          </div>

          <div className="bg-card p-4 rounded-xl border border-border">
            <h3 className="font-bold mb-3 flex items-center gap-2">
              <Mail className="size-4" /> Base de contatos
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Você tem <strong>{contactsBase}</strong> contato(s) cadastrado(s) na base para disparo de email.
            </p>
            <div className="grid grid-cols-3 gap-4 mt-3 text-[11px]">
              <div className="p-3 rounded bg-blue-50 border border-blue-100">
                <div className="text-blue-700 font-bold">{contactsBase}</div>
                <div className="text-blue-500 text-[10px]">Total de contatos</div>
              </div>
              <div className="p-3 rounded bg-emerald-50 border border-emerald-100">
                <div className="text-emerald-700 font-bold">0</div>
                <div className="text-emerald-500 text-[10px]">Engajados</div>
              </div>
              <div className="p-3 rounded bg-amber-50 border border-amber-100">
                <div className="text-amber-700 font-bold">0</div>
                <div className="text-amber-500 text-[10px]">Desengajados</div>
              </div>
            </div>
          </div>

          {campaigns.length === 0 && (
            <div className="text-center py-16 bg-muted/50 rounded-2xl border border-dashed border-border">
              <Mail className="size-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold">Nenhuma campanha ainda</h3>
              <p className="text-muted-foreground">Clique em "Nova Campanha" para criar seu primeiro email de marketing.</p>
              <Button onClick={createCampaign} variant="default" asChild={false} className="mt-4">
                <Plus className="mr-1" /> Criar Primeira Campanha
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default EmailMarketingPage;
