import React, { useState, useRef, useEffect, ChangeEvent } from "react";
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
  Upload,
  Link as LinkIcon,
  Sparkles,
  RotateCw,
  ZoomIn,
  Move,
  Trash2,
  Check,
  Loader2,
  FileText,
  Camera,
} from "lucide-react";
import { convertPdfFirstPageToImage } from "@/lib/pdf-to-image";

export interface AvatarUploadProps {
  /** URL atual do avatar (pode ser vazia) */
  avatarUrl: string;
  /** Nome ou iniciais do usuário para o gerador */
  userName?: string;
  /** ID do usuário autenticado para isolamento de diretório no Storage */
  userId?: string;
  /** Callback chamado com a nova URL após salvar */
  onChange: (url: string) => void;
  /** Classe adicional para o container */
  className?: string;
}

const PRESET_GRADIENTS = [
  { id: "emerald", label: "Esmeralda", from: "#059669", to: "#0f766e" },
  { id: "indigo", label: "Índigo", from: "#4f46e5", to: "#312e81" },
  { id: "sunset", label: "Sunset", from: "#f59e0b", to: "#e11d48" },
  { id: "carbon", label: "Carbon", from: "#27272a", to: "#09090b" },
  { id: "azure", label: "Azul Prime", from: "#0284c7", to: "#1e3a8a" },
  { id: "purple", label: "Violeta", from: "#7c3aed", to: "#4c1d95" },
];

export const AvatarUpload: React.FC<AvatarUploadProps> = ({
  avatarUrl,
  userName = "Vendedor Alliar",
  userId,
  onChange,
  className = "",
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"file" | "url" | "generator">("file");

  // Estados de processamento
  const [uploading, setUploading] = useState(false);
  const [convertingPdf, setConvertingPdf] = useState(false);

  // Imagem em edição no modal
  const [rawImageSrc, setRawImageSrc] = useState<string>("");
  const [urlInput, setUrlInput] = useState<string>("");

  // Controles de ajuste/crop
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [panX, setPanX] = useState<number>(0);
  const [panY, setPanY] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Gerador de avatar
  const [selectedGradient, setSelectedGradient] = useState(PRESET_GRADIENTS[0]);
  const [generatorInitials, setGeneratorInitials] = useState("");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const clean = (userName || "U").trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    const initials =
      parts.length > 1
        ? `${parts[0]?.[0] || ""}${parts[parts.length - 1]?.[0] || ""}`.toUpperCase()
        : clean.slice(0, 2).toUpperCase() || "AL";
    setGeneratorInitials(initials);
  }, [userName]);

  // Reset de controles ao abrir nova imagem
  const resetCropControls = () => {
    setZoom(1);
    setRotation(0);
    setPanX(0);
    setPanY(0);
  };

  // Processa seleção de arquivo (imagens PNG, JPG, WebP ou PDF)
  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const fileName = file.name.toLowerCase();
    const isPdf = file.type === "application/pdf" || fileName.endsWith(".pdf");
    const isImage =
      file.type.startsWith("image/") ||
      fileName.endsWith(".png") ||
      fileName.endsWith(".jpg") ||
      fileName.endsWith(".jpeg") ||
      fileName.endsWith(".webp");

    if (!isPdf && !isImage) {
      toast.error("Formato inválido. Selecione uma imagem (PNG, JPG, WebP) ou um arquivo PDF.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error("Arquivo muito grande. O limite máximo é 10 MB.");
      return;
    }

    if (isPdf) {
      setConvertingPdf(true);
      toast.info("Processando primeira página do PDF para foto de perfil...");
      try {
        const { dataUrl } = await convertPdfFirstPageToImage(file);
        setRawImageSrc(dataUrl);
        resetCropControls();
        toast.success("Primeira página do PDF convertida com sucesso!");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Falha ao converter PDF.");
      } finally {
        setConvertingPdf(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
      return;
    }

    // Leitura direta da imagem
    const reader = new FileReader();
    reader.onload = () => {
      setRawImageSrc(reader.result as string);
      resetCropControls();
      toast.success("Imagem carregada para visualização e ajuste.");
    };
    reader.onerror = () => {
      toast.error("Erro ao ler o arquivo de imagem.");
    };
    reader.readAsDataURL(file);

    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Carrega imagem por URL
  const handleApplyUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      toast.error("Por favor, informe uma URL válida.");
      return;
    }
    if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://") && !trimmed.startsWith("data:image/")) {
      toast.error("A URL deve iniciar com https:// ou http://.");
      return;
    }

    // Valida carregamento da imagem
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      setRawImageSrc(trimmed);
      resetCropControls();
      toast.success("Imagem da URL carregada para ajuste.");
    };
    img.onerror = () => {
      toast.error("Não foi possível carregar a imagem desta URL. Verifique se o link é público e direto.");
    };
    img.src = trimmed;
  };

  // Gera avatar SVG/Canvas com iniciais e gradiente estilizado
  const handleGenerateInitialsAvatar = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 400;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Gradiente
    const grad = ctx.createLinearGradient(0, 0, 400, 400);
    grad.addColorStop(0, selectedGradient.from);
    grad.addColorStop(1, selectedGradient.to);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 400, 400);

    // Borda interna sutil
    ctx.lineWidth = 12;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
    ctx.strokeRect(6, 6, 388, 388);

    // Texto de iniciais
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 150px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(generatorInitials || "AL", 200, 200);

    const generatedDataUrl = canvas.toDataURL("image/png");
    setRawImageSrc(generatedDataUrl);
    resetCropControls();
    toast.success("Avatar gerado com sucesso! Clique em 'Salvar' para aplicar.");
  };

  // Gera avatar cartoon/business via Dicebear
  const handleGeneratePersonaAvatar = (style: string) => {
    const seed = encodeURIComponent(userName || "vendedor");
    const dicebearUrl = `https://api.dicebear.com/7.x/${style}/svg?seed=${seed}&backgroundColor=0f172a,1e293b,059669`;
    setRawImageSrc(dicebearUrl);
    resetCropControls();
    toast.success("Avatar executivo gerado! Clique em 'Salvar' para aplicar.");
  };

  // Exporta a imagem recortada usando Canvas
  const exportCroppedImage = async (): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      if (!rawImageSrc) {
        reject(new Error("Nenhuma imagem para recortar."));
        return;
      }

      // Se for SVG direto do dicebear e não precisa de canvas
      if (rawImageSrc.includes("dicebear.com") || rawImageSrc.startsWith("data:image/svg")) {
        fetch(rawImageSrc)
          .then((r) => r.blob())
          .then(resolve)
          .catch(() => {
            // Se falhar o fetch, converte data url
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => {
              const c = document.createElement("canvas");
              c.width = 400;
              c.height = 400;
              const cx = c.getContext("2d");
              cx?.drawImage(img, 0, 0, 400, 400);
              c.toBlob((b) => (b ? resolve(b) : reject(new Error("Falha ao exportar blob"))), "image/png");
            };
            img.src = rawImageSrc;
          });
        return;
      }

      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const size = 400;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas indisponível"));
          return;
        }

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, size, size);

        ctx.save();
        // Centraliza para transformações
        ctx.translate(size / 2, size / 2);
        ctx.rotate((rotation * Math.PI) / 180);

        // Aplica pan e zoom
        const scale = zoom * Math.max(size / img.width, size / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;

        ctx.drawImage(img, -drawW / 2 + panX, -drawH / 2 + panY, drawW, drawH);
        ctx.restore();

        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error("Erro ao gerar imagem recortada"));
          },
          "image/webp",
          0.92
        );
      };
      img.onerror = () => reject(new Error("Não foi possível carregar a imagem para recorte."));
      img.src = rawImageSrc;
    });
  };

  // Salva a imagem no Supabase Storage ou fallback em DataUrl
  const handleSaveCroppedAvatar = async () => {
    if (!rawImageSrc) {
      toast.error("Nenhuma foto selecionada para salvar.");
      return;
    }

    setUploading(true);
    try {
      const croppedBlob = await exportCroppedImage();
      const fileName = userId
        ? `${userId}/avatar_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.webp`
        : `avatar_${crypto.randomUUID()}.webp`;

      let finalUrl = "";

      // 1. Tenta upload no bucket 'avatars' do Supabase
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(fileName, croppedBlob, {
          cacheControl: "3600",
          upsert: false,
          contentType: "image/webp",
        });

      if (!uploadError && uploadData) {
        const { data: publicData } = supabase.storage.from("avatars").getPublicUrl(fileName);
        finalUrl = publicData?.publicUrl || "";
      }

      // 2. Se o storage falhar (ex: bucket não criado ou sem permissão pública), usa WebP DataURL persistente
      if (!finalUrl) {
        finalUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(croppedBlob);
        });
      }

      onChange(finalUrl);
      toast.success("Foto de perfil atualizada e salva com sucesso!");
      setModalOpen(false);
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Erro ao salvar a foto de perfil.");
    } finally {
      setUploading(false);
    }
  };

  // Remover foto de perfil
  const handleRemoveAvatar = () => {
    onChange("");
    setRawImageSrc("");
    toast.success("Foto de perfil removida. O perfil exibirá suas iniciais.");
    setModalOpen(false);
  };

  // Eventos de arrastar para reposicionar
  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX - panX, y: e.clientY - panY };
  };
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPanX(e.clientX - dragStartRef.current.x);
    setPanY(e.clientY - dragStartRef.current.y);
  };
  const handleMouseUp = () => setIsDragging(false);

  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`}>
      {/* Botão de abrir modal */}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setRawImageSrc(avatarUrl || "");
          setUrlInput(avatarUrl.startsWith("http") ? avatarUrl : "");
          setModalOpen(true);
        }}
        className="gap-1.5 rounded-xl text-xs font-semibold"
      >
        <Camera className="size-3.5 text-primary" />
        {avatarUrl ? "Alterar Foto" : "Adicionar Foto de Perfil"}
      </Button>

      {avatarUrl && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleRemoveAvatar}
          className="gap-1.5 rounded-xl text-xs text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
          Remover
        </Button>
      )}

      {/* Modal Completo de Gestão de Foto de Perfil */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Camera className="size-5 text-primary" /> Foto de Perfil Profissional
            </DialogTitle>
          </DialogHeader>

          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full">
            <TabsList className="grid grid-cols-3 w-full rounded-xl">
              <TabsTrigger value="file" className="text-xs gap-1 rounded-lg">
                <Upload className="size-3.5" /> Upload / PDF
              </TabsTrigger>
              <TabsTrigger value="url" className="text-xs gap-1 rounded-lg">
                <LinkIcon className="size-3.5" /> Link (URL)
              </TabsTrigger>
              <TabsTrigger value="generator" className="text-xs gap-1 rounded-lg">
                <Sparkles className="size-3.5 text-amber-500" /> Gerador
              </TabsTrigger>
            </TabsList>

            {/* ABA 1: UPLOAD DE ARQUIVO OU PDF */}
            <TabsContent value="file" className="space-y-3 pt-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp,application/pdf,.pdf"
                disabled={uploading || convertingPdf}
                onChange={handleFileSelect}
                className="hidden"
                id="avatar-file-upload-input"
              />
              <label
                htmlFor="avatar-file-upload-input"
                className="flex flex-col items-center justify-center border-2 border-dashed rounded-xl p-5 cursor-pointer hover:bg-muted/50 transition-colors text-center space-y-2 border-border"
              >
                {convertingPdf ? (
                  <div className="flex flex-col items-center gap-2">
                    <Loader2 className="size-8 text-primary animate-spin" />
                    <p className="text-xs font-semibold text-foreground">Convertendo página do PDF...</p>
                    <span className="text-[11px] text-muted-foreground">Aguarde alguns segundos</span>
                  </div>
                ) : (
                  <>
                    <div className="size-10 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                      <Upload className="size-5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-foreground">Clique para selecionar imagem ou PDF</p>
                      <p className="text-[11px] text-muted-foreground">
                        Formatos: PNG, JPG, JPEG, WebP ou documento PDF (máx. 10 MB)
                      </p>
                    </div>
                  </>
                )}
              </label>

              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground bg-muted/40 p-2.5 rounded-lg border">
                <FileText className="size-3.5 text-primary shrink-0" />
                <span>
                  <strong>Dica de PDF:</strong> Se selecionar um documento ou currículo PDF, extrairemos automaticamente a primeira página como imagem de alta qualidade.
                </span>
              </div>
            </TabsContent>

            {/* ABA 2: INSERÇÃO DIRETA POR URL */}
            <TabsContent value="url" className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">
                  URL Direta da Imagem (HTTPS)
                </label>
                <div className="flex gap-2">
                  <Input
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://exemplo.com/sua-foto.jpg"
                    className="text-xs rounded-xl"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleApplyUrl}
                    className="rounded-xl text-xs shrink-0"
                  >
                    Carregar
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* ABA 3: GERADOR DE AVATAR */}
            <TabsContent value="generator" className="space-y-3 pt-2">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-muted-foreground">
                  Estilo de Gradiente para Iniciais
                </label>
                <div className="flex flex-wrap gap-2">
                  {PRESET_GRADIENTS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGradient(g)}
                      className={`h-8 px-3 rounded-lg text-xs font-semibold text-white transition-transform ${
                        selectedGradient.id === g.id
                          ? "ring-2 ring-primary scale-105"
                          : "opacity-80 hover:opacity-100"
                      }`}
                      style={{ background: `linear-gradient(135deg, ${g.from}, ${g.to})` }}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>

                <div className="flex gap-2 pt-1">
                  <Input
                    value={generatorInitials}
                    onChange={(e) => setGeneratorInitials(e.target.value.toUpperCase().slice(0, 3))}
                    maxLength={3}
                    placeholder="Iniciais (ex: AL)"
                    className="w-24 text-center text-sm font-bold rounded-xl"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleGenerateInitialsAvatar}
                    className="flex-1 rounded-xl text-xs gap-1.5"
                  >
                    <Sparkles className="size-3.5" /> Gerar Avatar com Iniciais
                  </Button>
                </div>

                <div className="pt-2 border-t">
                  <label className="text-[11px] font-semibold text-muted-foreground block mb-1.5">
                    Ou escolha uma Persona Executiva:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleGeneratePersonaAvatar("initials")}
                      className="text-xs rounded-lg"
                    >
                      Iniciais Minimalistas
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleGeneratePersonaAvatar("personas")}
                      className="text-xs rounded-lg"
                    >
                      Ilustração Comercial
                    </Button>
                  </div>
                </div>
              </div>
            </TabsContent>
          </Tabs>

          {/* ÁREA DE PRÉ-VISUALIZAÇÃO E AJUSTE (CROP & PAN) */}
          {rawImageSrc && (
            <div className="space-y-3 pt-2 border-t">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Move className="size-3.5" /> Enquadramento & Ajuste
                </span>
                <span className="text-[10px] text-muted-foreground">Arraste para reposicionar</span>
              </div>

              {/* Viewport de corte circular */}
              <div className="flex justify-center py-2 bg-muted/30 rounded-xl border">
                <div
                  className="relative size-44 rounded-full overflow-hidden border-4 border-primary/40 shadow-inner bg-slate-900 cursor-grab active:cursor-grabbing select-none"
                  onMouseDown={handleMouseDown}
                  onMouseMove={handleMouseMove}
                  onMouseUp={handleMouseUp}
                  onMouseLeave={handleMouseUp}
                >
                  <img
                    src={rawImageSrc}
                    alt="Preview"
                    draggable={false}
                    className="size-full object-cover pointer-events-none transition-transform"
                    style={{
                      transform: `scale(${zoom}) rotate(${rotation}deg) translate(${panX / zoom}px, ${panY / zoom}px)`,
                      transformOrigin: "center center",
                    }}
                  />
                  {/* Linha guia circular */}
                  <div className="absolute inset-0 rounded-full border border-white/20 pointer-events-none" />
                </div>
              </div>

              {/* Controles de Zoom e Rotação */}
              <div className="space-y-2 px-1">
                <div className="flex items-center gap-3">
                  <ZoomIn className="size-4 text-muted-foreground shrink-0" />
                  <Slider
                    value={[zoom]}
                    min={1}
                    max={3}
                    step={0.05}
                    onValueChange={(vals) => setZoom(vals[0] ?? 1)}
                    className="flex-1"
                  />
                  <span className="text-xs font-mono text-muted-foreground w-10 text-right">
                    {Math.round(zoom * 100)}%
                  </span>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRotation((r) => (r + 90) % 360)}
                    className="gap-1 text-xs rounded-lg h-7 px-2.5"
                  >
                    <RotateCw className="size-3" /> Girar 90°
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetCropControls}
                    className="text-xs text-muted-foreground h-7 px-2.5"
                  >
                    Centralizar
                  </Button>
                </div>
              </div>
            </div>
          )}

          <canvas ref={canvasRef} className="hidden" />

          <DialogFooter className="flex flex-row justify-between gap-2 pt-2 border-t">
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
              disabled={!rawImageSrc || uploading || convertingPdf}
              onClick={handleSaveCroppedAvatar}
              className="rounded-xl text-xs gap-1.5 px-4 font-semibold shadow-sm"
            >
              {uploading ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" /> Salvando...
                </>
              ) : (
                <>
                  <Check className="size-3.5" /> Aplicar Foto
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
