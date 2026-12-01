import React, { useState, useRef, ChangeEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Image as ImageIcon,
  Palette,
  Sparkles,
  Upload,
  Link as LinkIcon,
  Trash2,
  Check,
  Loader2,
  MoveVertical,
} from "lucide-react";

export type CoverType = "gradient" | "image" | "solid";

export interface CoverConfig {
  type: CoverType;
  value: string; // Gradient class, Image URL, or Hex Color
  positionY: number; // 0 to 100 (%)
}

export interface CoverUploadProps {
  cover: CoverConfig;
  userId?: string;
  onChange: (cover: CoverConfig) => void;
  className?: string;
}

export const SOLID_PALETTE = [
  { id: "dark-slate", label: "Grafite Profissional", hex: "#0f172a" },
  { id: "indigo-night", label: "Azul Noturno", hex: "#1e1b4b" },
  { id: "emerald-deep", label: "Verde Esmeralda", hex: "#064e3b" },
  { id: "burgundy", label: "Bordô Nobre", hex: "#4c0519" },
  { id: "carbon-black", label: "Preto Carbono", hex: "#18181b" },
  { id: "warm-stone", label: "Cinza Titânio", hex: "#292524" },
  { id: "navy-prime", label: "Navy Alliar", hex: "#0c4a6e" },
  { id: "royal-purple", label: "Roxo Imperial", hex: "#3b0764" },
];

export const GRADIENT_PALETTE = [
  { id: "emerald", label: "Esmeralda Prime", style: "from-emerald-600 via-teal-700 to-slate-900" },
  { id: "aurora", label: "Aurora Boreal", style: "from-blue-600 via-indigo-700 to-purple-900" },
  { id: "sunset", label: "Sunset Gold", style: "from-amber-500 via-orange-600 to-rose-900" },
  { id: "carbon", label: "Carbon Dark", style: "from-zinc-800 via-neutral-900 to-black" },
  { id: "oceanic", label: "Oceano Profundo", style: "from-cyan-600 via-blue-700 to-indigo-950" },
  { id: "cyber", label: "Cyber Neon", style: "from-fuchsia-600 via-purple-700 to-slate-950" },
];

export const CoverUpload: React.FC<CoverUploadProps> = ({
  cover,
  userId,
  onChange,
  className = "",
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"image" | "solid" | "gradient">(
    cover.type === "solid" ? "solid" : cover.type === "gradient" ? "gradient" : "image"
  );

  const [uploading, setUploading] = useState(false);
  const [previewCover, setPreviewCover] = useState<CoverConfig>(cover);
  const [urlInput, setUrlInput] = useState<string>(cover.type === "image" ? cover.value : "");
  const [customHex, setCustomHex] = useState<string>(cover.type === "solid" ? cover.value : "#0f172a");

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const openModal = () => {
    setPreviewCover(cover);
    setUrlInput(cover.type === "image" ? cover.value : "");
    setCustomHex(cover.type === "solid" ? cover.value : "#0f172a");
    setActiveTab(cover.type === "solid" ? "solid" : cover.type === "gradient" ? "gradient" : "image");
    setModalOpen(true);
  };

  // Upload de arquivo de imagem de capa
  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    if (!allowed.includes(file.type)) {
      toast.error("Formato não suportado para capa. Utilize PNG, JPG ou WebP.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error("Imagem muito grande. Limite de 10 MB para a capa.");
      return;
    }

    setUploading(true);
    try {
      const fileExt = file.name.split(".").pop() || "webp";
      const fileName = userId
        ? `${userId}/cover_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${fileExt}`
        : `cover_${crypto.randomUUID()}.${fileExt}`;

      let finalUrl = "";

      // 1. Tenta upload no bucket 'covers' ou 'avatars'
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from("covers")
        .upload(fileName, file, { cacheControl: "3600", upsert: false });

      if (!uploadError && uploadData) {
        const { data: publicData } = supabase.storage.from("covers").getPublicUrl(fileName);
        finalUrl = publicData?.publicUrl || "";
      } else {
        // Tenta bucket avatars como alternativa
        const { data: avatarUploadData, error: avatarUploadError } = await supabase.storage
          .from("avatars")
          .upload(fileName, file, { cacheControl: "3600", upsert: false });

        if (!avatarUploadError && avatarUploadData) {
          const { data: publicData } = supabase.storage.from("avatars").getPublicUrl(fileName);
          finalUrl = publicData?.publicUrl || "";
        }
      }

      // 2. Se storage falhar, lê como DataURL
      if (!finalUrl) {
        finalUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(file);
        });
      }

      setPreviewCover({
        type: "image",
        value: finalUrl,
        positionY: 50,
      });
      setUrlInput(finalUrl.startsWith("http") ? finalUrl : "");
      toast.success("Foto de capa carregada para pré-visualização!");
    } catch (err) {
      console.error(err);
      toast.error("Erro ao enviar a imagem de capa.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Carrega imagem por URL
  const handleApplyUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
      toast.error("Informe uma URL válida iniciando com https:// ou http://.");
      return;
    }

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      setPreviewCover({
        type: "image",
        value: trimmed,
        positionY: 50,
      });
      toast.success("Imagem de capa carregada!");
    };
    img.onerror = () => {
      toast.error("Não foi possível carregar esta imagem. Verifique se o link é público.");
    };
    img.src = trimmed;
  };

  // Aplica cor sólida
  const handleSelectSolid = (hex: string) => {
    setCustomHex(hex);
    setPreviewCover({
      type: "solid",
      value: hex,
      positionY: 50,
    });
  };

  // Aplica gradiente
  const handleSelectGradient = (style: string) => {
    setPreviewCover({
      type: "gradient",
      value: style,
      positionY: 50,
    });
  };

  // Salvar capa
  const handleSaveCover = () => {
    onChange(previewCover);
    toast.success("Capa do perfil atualizada com sucesso!");
    setModalOpen(false);
  };

  // Resetar capa
  const handleResetCover = () => {
    const defaultCover: CoverConfig = {
      type: "gradient",
      value: GRADIENT_PALETTE[0].style,
      positionY: 50,
    };
    onChange(defaultCover);
    setPreviewCover(defaultCover);
    toast.success("Capa restaurada para o padrão do Alliar CRM.");
    setModalOpen(false);
  };

  return (
    <div className={className}>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={openModal}
        className="gap-1.5 rounded-xl text-xs font-semibold bg-black/40 hover:bg-black/60 text-white backdrop-blur-md border border-white/20 shadow-sm"
      >
        <ImageIcon className="size-3.5" />
        Editar Capa
      </Button>

      {/* Modal de Configuração da Capa */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <ImageIcon className="size-5 text-primary" /> Personalizar Foto de Capa
            </DialogTitle>
          </DialogHeader>

          {/* Pré-visualização ao vivo da Capa */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground flex items-center justify-between">
              <span>Pré-visualização da Capa</span>
              <span className="text-[11px] capitalize">{previewCover.type}</span>
            </label>
            <div className="relative h-32 w-full rounded-xl overflow-hidden border shadow-sm">
              {previewCover.type === "image" ? (
                <img
                  src={previewCover.value}
                  alt="Capa Preview"
                  className="size-full object-cover transition-all"
                  style={{ objectPosition: `center ${previewCover.positionY}%` }}
                />
              ) : previewCover.type === "solid" ? (
                <div
                  className="size-full transition-all"
                  style={{ backgroundColor: previewCover.value }}
                />
              ) : (
                <div className={`size-full bg-gradient-to-r ${previewCover.value}`} />
              )}
            </div>
          </div>

          {/* Ajuste de Posição Vertical (apenas para imagens) */}
          {previewCover.type === "image" && (
            <div className="space-y-1.5 bg-muted/40 p-3 rounded-xl border">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <MoveVertical className="size-3.5 text-primary" /> Enquadramento Vertical
                </span>
                <span className="font-mono text-[11px]">{previewCover.positionY}%</span>
              </div>
              <Slider
                value={[previewCover.positionY]}
                min={0}
                max={100}
                step={1}
                onValueChange={(vals) =>
                  setPreviewCover((prev) => ({ ...prev, positionY: vals[0] ?? 50 }))
                }
              />
              <div className="flex justify-between text-[10px] text-muted-foreground pt-0.5">
                <span>Topo (0%)</span>
                <span>Centro (50%)</span>
                <span>Base (100%)</span>
              </div>
            </div>
          )}

          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full">
            <TabsList className="grid grid-cols-3 w-full rounded-xl">
              <TabsTrigger value="image" className="text-xs gap-1 rounded-lg">
                <Upload className="size-3.5" /> Imagem / URL
              </TabsTrigger>
              <TabsTrigger value="solid" className="text-xs gap-1 rounded-lg">
                <Palette className="size-3.5 text-blue-500" /> Cor Sólida
              </TabsTrigger>
              <TabsTrigger value="gradient" className="text-xs gap-1 rounded-lg">
                <Sparkles className="size-3.5 text-amber-500" /> Gradiente
              </TabsTrigger>
            </TabsList>

            {/* ABA 1: IMAGEM OU LINK */}
            <TabsContent value="image" className="space-y-3 pt-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                disabled={uploading}
                onChange={handleFileSelect}
                className="hidden"
                id="cover-file-upload-input"
              />
              <label
                htmlFor="cover-file-upload-input"
                className="flex flex-col items-center justify-center border-2 border-dashed rounded-xl p-4 cursor-pointer hover:bg-muted/50 transition-colors text-center space-y-1 border-border"
              >
                {uploading ? (
                  <div className="flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin text-primary" />
                    <span className="text-xs font-semibold">Enviando capa...</span>
                  </div>
                ) : (
                  <>
                    <Upload className="size-5 text-primary" />
                    <p className="text-xs font-bold">Upload de Imagem para a Capa</p>
                    <p className="text-[11px] text-muted-foreground">PNG, JPG ou WebP (máx. 10 MB)</p>
                  </>
                )}
              </label>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-muted-foreground">Ou informe uma URL de imagem</label>
                <div className="flex gap-2">
                  <Input
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://exemplo.com/sua-capa.jpg"
                    className="text-xs rounded-xl"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleApplyUrl}
                    className="rounded-xl text-xs shrink-0"
                  >
                    <LinkIcon className="size-3 mr-1" /> Carregar
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* ABA 2: COR SÓLIDA */}
            <TabsContent value="solid" className="space-y-3 pt-2">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-muted-foreground">Paleta de Tons Corporativos</label>
                <div className="grid grid-cols-4 gap-2">
                  {SOLID_PALETTE.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectSolid(c.hex)}
                      className={`h-10 rounded-xl border flex items-center justify-center transition-all ${
                        previewCover.type === "solid" && previewCover.value === c.hex
                          ? "ring-2 ring-primary scale-105 shadow-md"
                          : "hover:scale-102"
                      }`}
                      style={{ backgroundColor: c.hex }}
                      title={c.label}
                    >
                      {previewCover.type === "solid" && previewCover.value === c.hex && (
                        <Check className="size-4 text-white drop-shadow" />
                      )}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t">
                  <label className="text-xs font-semibold text-muted-foreground whitespace-nowrap">
                    Cor Personalizada (HEX):
                  </label>
                  <div className="flex items-center gap-2 flex-1">
                    <input
                      type="color"
                      value={customHex.startsWith("#") ? customHex : "#0f172a"}
                      onChange={(e) => handleSelectSolid(e.target.value)}
                      className="size-8 rounded-lg cursor-pointer border p-0.5 bg-background"
                    />
                    <Input
                      value={customHex}
                      onChange={(e) => handleSelectSolid(e.target.value)}
                      placeholder="#0f172a"
                      className="text-xs font-mono rounded-xl uppercase"
                      maxLength={7}
                    />
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* ABA 3: GRADIENTES */}
            <TabsContent value="gradient" className="space-y-3 pt-2">
              <div className="grid grid-cols-2 gap-2">
                {GRADIENT_PALETTE.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => handleSelectGradient(g.style)}
                    className={`h-12 rounded-xl p-2 text-left text-xs font-semibold text-white flex items-center justify-between transition-transform bg-gradient-to-r ${g.style} ${
                      previewCover.type === "gradient" && previewCover.value === g.style
                        ? "ring-2 ring-primary scale-102 shadow-md"
                        : "opacity-90 hover:opacity-100"
                    }`}
                  >
                    <span>{g.label}</span>
                    {previewCover.type === "gradient" && previewCover.value === g.style && (
                      <Check className="size-3.5" />
                    )}
                  </button>
                ))}
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter className="flex flex-row justify-between items-center gap-2 pt-3 border-t">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetCover}
              className="rounded-xl text-xs text-muted-foreground hover:text-destructive gap-1"
            >
              <Trash2 className="size-3.5" /> Redefinir Padrão
            </Button>

            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalOpen(false)}
                className="rounded-xl text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSaveCover}
                className="rounded-xl text-xs gap-1 px-4 font-semibold shadow-sm"
              >
                <Check className="size-3.5" /> Salvar Capa
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
