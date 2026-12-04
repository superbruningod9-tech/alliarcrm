import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Zap, Eye, Code2, Layers, Palette, Monitor, Trash2, Save, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { seo } from "@/lib/seo";

/**
 * Criador de Landing Pages de Captura
 *
 * RECURSO DE CONVERSAO - Plano Gratuito incluso:
 *   - Criar paginas de captura simples
 *   - Modelos tematicos pre-definidos
 *   - Campos personalizados (nome, whatsapp, email, etc.)
 *   - Botao de CTA e link de compartilhamento
 *
 * RECURSOS EXCLUSIVOS PLANO PAGO (sao avisados na UI):
 *   - Teste A/B de Landing Pages
 *   - Multiplos Dominios (dominio proprio)
 */

export const Route = createFileRoute("/_authenticated/landing-pages")({
  head: () =>
    seo(
      "Criador de Landing Pages",
      "Crie paginas de captura para levar ofertas ao seu publico e capturar contatos."
    ),
  component: LandingPagesPage,
});

interface LandingPageBlock {
  id: string;
  type: "hero" | "form" | "benefits" | "testimonial" | "cta" | "text";
  title?: string;
  subtitle?: string;
  buttonText?: string;
  buttonUrl?: string;
  fields?: string[];
  items?: string[];
  background?: string;
  textColor?: string;
  order: number;
}

interface LandingPage {
  id: string;
  name: string;
  slug: string;
  template: string;
  blocks: LandingPageBlock[];
  published: boolean;
  publicUrl?: string;
  createdAt: string;
  views: number;
  leads: number;
}

const TEMPLATES: { id: string; name: string; description: string; blocks: LandingPageBlock[] }[] = [
  {
    id: "captura-simples",
    name: "Captura Simples",
    description: "Pagina direta com formulario de contato.",
    blocks: [
      {
        id: "b1",
        type: "hero",
        title: "Quer aumentar suas vendas?",
        subtitle: "Preencha o formulario que nossa equipe entra em contato.",
        buttonText: "Falar pelo WhatsApp",
        buttonUrl: "https://wa.me/5511999999999",
        order: 1,
      },
      {
        id: "b2",
        type: "form",
        title: "Dados para contato",
        fields: ["nome", "whatsapp", "email"],
        order: 2,
      },
    ],
  },
  {
    id: "oferta-especial",
    name: "Oferta Especial",
    description: "Pagina para promover uma oferta com benefícios listados.",
    blocks: [
      {
        id: "b1",
        type: "hero",
        title: "Oferta por tempo limitado",
        subtitle: "Aproveite condicoes especiais para o seu negocio.",
        buttonText: "Quero Minhas Vagas",
        buttonUrl: "#formulario",
        order: 1,
      },
      {
        id: "b2",
        type: "benefits",
        title: "O que voce recebe:",
        items: ["Atendimento rapido pelo WhatsApp", "Proposta personalizada", "Suporte dedicado"],
        order: 2,
      },
      {
        id: "b3",
        type: "form",
        title: "Garanta sua oferta",
        fields: ["nome", "whatsapp", "email"],
        order: 3,
      },
    ],
  },
  {
    id: "webinar-evento",
    name: "Webinar / Evento",
    description: "Pagina de inscricao para webinars e eventos online.",
    blocks: [
      {
        id: "b1",
        type: "hero",
        title: "Inscreva-se no nosso webinar",
        subtitle: "Aprenda a conquistar mais clientes pelo WhatsApp.",
        buttonText: "Inscrever-se agora",
        buttonUrl: "#formulario",
        order: 1,
      },
      {
        id: "b2",
        type: "form",
        title: "Seus dados",
        fields: ["nome", "email", "whatsapp", "empresa"],
        order: 2,
      },
    ],
  },
];

const DEFAULT_BLOCKS: LandingPageBlock[] = [
  {
    id: "hero-1",
    type: "hero",
    title: "Sua Oferta Aqui",
    subtitle: "Descreva o que voce oferece de forma clara e direta.",
    buttonText: "Quero Saber Mais",
    buttonUrl: "#form",
    order: 1,
  },
  {
    id: "form-1",
    type: "form",
    title: "Fale conosco",
    fields: ["nome", "whatsapp", "email"],
    order: 2,
  },
];

function LandingPagesPage() {
  const [pages, setPages] = useState<LandingPage[]>([]);
  const [editing, setEditing] = useState<LandingPage | null>(null);
  const [editingBlock, setEditingBlock] = useState<LandingPageBlock | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);

  const stored = localStorage.getItem("alliar:landing-pages");
  if (stored && pages.length === 0) {
    try {
      setPages(JSON.parse(stored));
    } catch {}
  }

  const savePages = (next: LandingPage[]) => {
    setPages(next);
    localStorage.setItem("alliar:landing-pages", JSON.stringify(next));
  };

  const createPage = () => {
    const page: LandingPage = {
      id: `lp-${Date.now()}`,
      name: `Nova Pagina ${pages.length + 1}`,
      slug: `pagina-${Date.now()}`,
      template: "captura-simples",
      blocks: [...DEFAULT_BLOCKS],
      published: false,
      views: 0,
      leads: 0,
      createdAt: new Date().toISOString(),
    };
    setEditing(page);
    setShowTemplates(false);
  };

  const loadTemplate = (templateId: string) => {
    const tpl = TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const page: LandingPage = {
      id: `lp-${Date.now()}`,
      name: `Nova Pagina - ${tpl.name}`,
      slug: `pagina-${Date.now()}`,
      template: templateId,
      blocks: tpl.blocks.map((b) => ({ ...b, id: `${b.id}-${Date.now()}` })),
      published: false,
      views: 0,
      leads: 0,
      createdAt: new Date().toISOString(),
    };
    setEditing(page);
    setShowTemplates(false);
  };

  const addBlock = (type: LandingPageBlock["type"]) => {
    if (!editing) return;
    const block: LandingPageBlock = {
      id: `${type}-${Date.now()}`,
      type,
      order: (editing.blocks.length + 1) * 10,
      ...(type === "form" ? { fields: ["nome", "whatsapp", "email"] } : {}),
      ...(type === "benefits" ? { items: [] } : {}),
      ...(type === "testimonial" ? { items: [] } : {}),
    };
    setEditing({ ...editing, blocks: [...editing.blocks, block] });
  };

  const removeBlock = (id: string) => {
    if (!editing) return;
    setEditing({ ...editing, blocks: editing.blocks.filter((b) => b.id !== id) });
  };

  const updateBlock = (updated: LandingPageBlock) => {
    if (!editing) return;
    setEditing({
      ...editing,
      blocks: editing.blocks.map((b) => (b.id === updated.id ? updated : b)),
    });
    setEditingBlock(null);
  };

  const togglePublish = (page: LandingPage) => {
    const next = pages.map((p) =>
      p.id === page.id
        ? { ...p, published: !p.published, publicUrl: !p.published ? `/lp/${p.slug}` : undefined }
        : p
    );
    savePages(next as LandingPage[]);
    toast.success(page.published ? "Pagina despublicada" : "Pagina publicada!");
  };

  const deletePage = (id: string) => {
    if (!window.confirm("Deseja realmente excluir esta landing page?")) return;
    savePages(pages.filter((p) => p.id !== id));
    if (editing?.id === id) setEditing(null);
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const previewUrl = editing ? `${origin}/lp/${editing.slug}` : "";

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Criador de Landing Pages"
        sub="Crie paginas de captura para levar ofertas ao seu publico e capturar contatos de leads."
      >
        <Button onClick={createPage} variant="default" size="sm" disabled={!!editing}>
          <Plus className="mr-1" /> Nova Landing Page
        </Button>
      </PageHeader>

      {editing ? (
        <div className="max-w-6xl mx-auto p-4 space-y-6">
          <div className="grid grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-6">
              <div className="bg-card p-4 rounded-xl border border-border">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-bold">{editing.name}</h2>
                  <Button onClick={() => setShowTemplates(!showTemplates)} variant="outline" size="sm">
                    {showTemplates ? "Fechar modelos" : "Escolher modelo"}
                  </Button>
                </div>

                {showTemplates && (
                  <div className="space-y-3 mb-6">
                    {TEMPLATES.map((tpl) => (
                      <div
                        key={tpl.id}
                        onClick={() => loadTemplate(tpl.id)}
                        className="p-3 rounded-lg border border-border/50 hover:border-primary cursor-pointer transition-colors"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-semibold">{tpl.name}</span>
                          <Zap className="size-4 text-primary" />
                        </div>
                        <p className="text-xs text-muted-foreground">{tpl.description}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-4">
                  {editing.blocks.map((block) => (
                    <div key={block.id} className="p-3 rounded-lg border border-border/50 bg-background/50 flex items-center gap-3">
                      <div className="flex-shrink-0 p-1.5 rounded bg-primary/10 text-primary">
                        {block.type === "hero" && <Monitor className="size-4" />}
                        {block.type === "form" && <Layers className="size-4" />}
                        {block.type === "benefits" && <Zap className="size-4" />}
                        {block.type === "cta" && <Palette className="size-4" />}
                        {block.type === "testimonial" && <Code2 className="size-4" />}
                        {block.type === "text" && <Code2 className="size-4" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                            {block.type}
                          </span>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setEditingBlock(block)}
                            className="p-1 hover:bg-border"
                            title="Editar bloco"
                          >
                            <Zap className="size-3.5" />
                          </Button>
                        </div>
                        <p className="text-sm text-foreground truncate">
                          {block.title || block.subtitle || "Sem titulo"}
                        </p>
                        {block.fields && (
                          <p className="text-[10px] text-muted-foreground">
                            Campos: {block.fields.join(", ")}
                          </p>
                        )}
                      </div>
                      <Button
                        size="icon"
                        variant="destructive"
                        onClick={() => removeBlock(block.id)}
                        className="p-1"
                        title="Remover bloco"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))}

                  <div className="grid grid-cols-3 gap-2">
                    {["hero", "form", "benefits", "cta", "testimonial", "text"].map((type) => (
                      <Button
                        key={type}
                        onClick={() => addBlock(type as LandingPageBlock["type"])}
                        variant="outline"
                        size="sm"
                        className="text-[10px] px-2 py-1.5"
                      >
                        <Plus className="size-3 mr-1" />
                        {type === "hero" ? "Cabecalho" : type === "form" ? "Formulario" : type === "benefits" ? "Beneficios" : type === "cta" ? "CTA" : type === "testimonial" ? "Depoimento" : "Texto"}
                      </Button>
                    ))}
                  </div>

                  <Button
                    onClick={() => {
                      if (editing) {
                        savePages(pages.map((p) => (p.id === editing.id ? editing : p)));
                        setEditing(null);
                        toast.success("Pagina salva!");
                      }
                    }}
                    variant="default"
                  >
                    <Save className="mr-1" /> Salvar Pagina
                  </Button>
                </div>
              </div>

              {editing && (
                <div className="bg-card p-4 rounded-xl border border-border">
                  <h3 className="font-bold mb-3">Publicar</h3>
                  <div className="flex items-center gap-3 mb-3">
                    <button
                      onClick={() => togglePublish(editing)}
                      className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                        editing.published ? "bg-emerald-50 text-emerald-700 border border-emerald-100" : "bg-muted text-muted-foreground border border-border"
                      }`}
                    >
                      {editing.published ? "Publicada" : "Rascunho"}
                    </button>
                    {editing.publicUrl && (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>URL publica:</span>
                        <code className="break-all">{`${origin}${editing.publicUrl}`}</code>
                      </div>
                    )}
                  </div>
                  {editing.published && previewUrl && (
                    <div className="flex gap-2">
                      <Button onClick={() => window.open(previewUrl, "_blank")} variant="outline" size="sm">
                        <Eye className="mr-1" /> Visualizar
                      </Button>
                      <Button
                        onClick={() => navigator.clipboard.writeText(`${origin}${editing.publicUrl}`)}
                        variant="outline"
                        size="sm"
                      >
                        <Code2 className="mr-1" /> Copiar link
                      </Button>
                    </div>
                  )}
                  <div className="mt-3 p-3 rounded bg-amber-50 border border-amber-100 text-[11px] text-amber-800">
                    <AlertCircle className="mr-1.5 size-4" />
                    <strong>Plano gratuito:</strong> voce pode criar e publicar quantas landing pages quiser.{" "}
                    <br />
                    Recursos pagos (dominio proprio e teste A/B) exigem upgrade — avise o usuario antes de ativar.
                  </div>
                </div>
              )}
            </div>

            {editingBlock && (
              <div className="lg:col-span-4 space-y-4">
                <div className="bg-card p-4 rounded-xl border border-border sticky top-4">
                  <h3 className="font-bold mb-4 flex items-center gap-2">
                    <Zap className="size-4" /> Editar bloco
                  </h3>

                  {editingBlock.type === "hero" && (
                    <div className="space-y-3">
                      <label className="text-xs font-semibold text-muted-foreground">Titulo</label>
                      <Input
                        value={editingBlock.title ?? ""}
                        onChange={(e) => updateBlock({ ...editingBlock, title: e.target.value })}
                      />
                      <label className="text-xs font-semibold text-muted-foreground mt-2">Subtitulo</label>
                      <Input
                        value={editingBlock.subtitle ?? ""}
                        onChange={(e) => updateBlock({ ...editingBlock, subtitle: e.target.value })}
                      />
                      <label className="text-xs font-semibold text-muted-foreground mt-2">Texto do boto</label>
                      <Input
                        value={editingBlock.buttonText ?? ""}
                        onChange={(e) => updateBlock({ ...editingBlock, buttonText: e.target.value })}
                      />
                      <label className="text-xs font-semibold text-muted-foreground mt-2">Link do boto</label>
                      <Input
                        value={editingBlock.buttonUrl ?? ""}
                        placeholder="#"
                        onChange={(e) => updateBlock({ ...editingBlock, buttonUrl: e.target.value })}
                      />
                    </div>
                  )}

                  {editingBlock.type === "form" && (
                    <div className="space-y-3">
                      <label className="text-xs font-semibold text-muted-foreground">Titulo do formulario</label>
                      <Input
                        value={editingBlock.title ?? ""}
                        onChange={(e) => updateBlock({ ...editingBlock, title: e.target.value })}
                      />
                      <label className="text-xs font-semibold text-muted-foreground mt-2">Campos (separados por virgula)</label>
                      <Input
                        value={editingBlock.fields?.join(", ") ?? ""}
                        onChange={(e) =>
                          updateBlock({
                            ...editingBlock,
                            fields: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                          })
                        }
                        placeholder="nome, whatsapp, email, empresa"
                      />
                      <p className="text-[10px] text-muted-foreground">
                        Campos sugeridos: nome, whatsapp, email, empresa, segmento, desafio
                      </p>
                    </div>
                  )}

                  {editingBlock.type === "benefits" && (
                    <div className="space-y-3">
                      <label className="text-xs font-semibold text-muted-foreground">Titulo</label>
                      <Input
                        value={editingBlock.title ?? ""}
                        onChange={(e) => updateBlock({ ...editingBlock, title: e.target.value })}
                      />
                      <label className="text-xs font-semibold text-muted-foreground mt-2">Itens (um por linha)</label>
                      <textarea
                        value={editingBlock.items?.join("\n") ?? ""}
                        onChange={(e) =>
                          updateBlock({
                            ...editingBlock,
                            items: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean),
                          })
                        }
                        className="w-full p-2 text-sm rounded border border-input bg-background"
                        rows={4}
                      />
                    </div>
                  )}

                  {editingBlock.type === "cta" && (
                    <div className="space-y-3">
                      <label className="text-xs font-semibold text-muted-foreground">Titulo</label>
                      <Input
                        value={editingBlock.title ?? ""}
                        onChange={(e) => updateBlock({ ...editingBlock, title: e.target.value })}
                      />
                      <label className="text-xs font-semibold text-muted-foreground mt-2">Subtitulo</label>
                      <Input
                        value={editingBlock.subtitle ?? ""}
                        onChange={(e) => updateBlock({ ...editingBlock, subtitle: e.target.value })}
                      />
                      <label className="text-xs font-semibold text-muted-foreground mt-2">Texto do boto</label>
                      <Input
                        value={editingBlock.buttonText ?? ""}
                        onChange={(e) => updateBlock({ ...editingBlock, buttonText: e.target.value })}
                      />
                    </div>
                  )}

                  <Button onClick={() => setEditingBlock(null)} variant="outline" size="sm" className="w-full">
                    Concluir edicao
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="max-w-4xl mx-auto p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {pages.map((page) => (
              <div key={page.id} className="bg-card p-4 rounded-xl border border-border hover:border-primary/50 transition-colors">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-semibold">{page.name}</h3>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${
                    page.published ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground"
                  }`}>
                    {page.published ? "Publicada" : "Rascunho"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mb-3">{page.template}</p>
                <div className="flex gap-2">
                  <Button onClick={() => setEditing(page)} size="sm" variant="outline">Editar</Button>
                  {page.publicUrl && (
                    <Button
                      onClick={() => navigator.clipboard.writeText(`${origin}${page.publicUrl}`)}
                      size="sm"
                      variant="ghost"
                    >
                      <Code2 className="size-3.5" />
                    </Button>
                  )}
                </div>
                <div className="mt-2 flex gap-1 text-[10px]">
                  <span className="text-muted-foreground">{page.views} visualizacoes</span>
                  <span className="text-muted-foreground">{page.leads} leads</span>
                </div>
                <Button
                  onClick={() => togglePublish(page)}
                  size="sm"
                  variant={page.published ? "destructive" : "default"}
                  className="w-full mt-2 text-xs"
                >
                  {page.published ? "Despublicar" : "Publicar"}
                </Button>
                <Button
                  onClick={() => deletePage(page.id)}
                  size="sm"
                  variant="outline"
                  className="w-full mt-1 text-xs text-destructive"
                >
                  Excluir
                </Button>
              </div>
            ))}
          </div>

          {pages.length === 0 && (
            <div className="text-center py-16 bg-muted/50 rounded-2xl border border-dashed border-border">
              <Zap className="size-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold">Nenhuma landing page ainda</h3>
              <p className="text-muted-foreground">
                Clique em "Nova Landing Page" para criar sua primeira pagina de captura.
              </p>
              <Button onClick={createPage} variant="default" asChild={false}>
                <Plus className="mr-1" /> Criar Primeira Pagina
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default LandingPagesPage;
