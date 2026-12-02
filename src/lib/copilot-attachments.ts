import { convertPdfFirstPageToImage } from "./pdf-to-image";

export type CopilotAttachmentKind = "image" | "video" | "pdf" | "text";

export interface CopilotAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: CopilotAttachmentKind;
  /** Preview image data URL (for images, PDF first page, or video first frame). */
  previewUrl?: string | undefined;
  /** All image data URLs to send to vision-capable models (e.g. image or extracted video frames). */
  imageDataUrls?: string[] | undefined;
  /** Extracted text content (for CSV, TXT, JSON, XLSX). */
  extractedText?: string | undefined;
  /** Extra metadata (e.g. video duration). */
  meta?: string | undefined;
}

const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB
const MAX_TEXT_CHARS = 12_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Falha ao ler arquivo."));
    reader.readAsDataURL(file);
  });
}

async function resizeImageDataUrl(dataUrl: string, maxDim = 1280): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      if (scale >= 1) {
        resolve(dataUrl);
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function extractVideoFrames(file: File): Promise<{ frames: string[]; durationSec: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Não foi possível carregar o vídeo."));
    });

    const durationSec = Number.isFinite(video.duration) ? video.duration : 0;
    const fractions = durationSec > 1 ? [0.15, 0.5, 0.85] : [0];
    const frames: string[] = [];

    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 960 / Math.max(video.videoWidth || 640, video.videoHeight || 480));
    canvas.width = Math.max(1, Math.round((video.videoWidth || 640) * scale));
    canvas.height = Math.max(1, Math.round((video.videoHeight || 480) * scale));
    const ctx = canvas.getContext("2d");

    if (ctx) {
      for (const f of fractions) {
        const targetTime = Math.min(Math.max(0, durationSec * f), Math.max(0, durationSec - 0.1));
        await new Promise<void>((resolve) => {
          const onSeeked = () => {
            video.removeEventListener("seeked", onSeeked);
            resolve();
          };
          video.addEventListener("seeked", onSeeked);
          video.currentTime = targetTime;
        });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push(canvas.toDataURL("image/jpeg", 0.8));
      }
    }

    return { frames, durationSec };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function processCopilotFile(file: File): Promise<CopilotAttachment> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`Arquivo "${file.name}" excede o limite de 20 MB.`);
  }

  const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const lowerName = file.name.toLowerCase();

  // 1. Imagens
  if (file.type.startsWith("image/")) {
    const rawUrl = await readFileAsDataUrl(file);
    const dataUrl = await resizeImageDataUrl(rawUrl);
    return {
      id,
      name: file.name,
      mimeType: file.type || "image/jpeg",
      size: file.size,
      kind: "image",
      previewUrl: dataUrl,
      imageDataUrls: [dataUrl],
    };
  }

  // 2. Vídeos (extrai até 3 frames representativos para análise visual)
  if (file.type.startsWith("video/")) {
    const { frames, durationSec } = await extractVideoFrames(file);
    return {
      id,
      name: file.name,
      mimeType: file.type || "video/mp4",
      size: file.size,
      kind: "video",
      previewUrl: frames[0],
      imageDataUrls: frames,
      meta: durationSec > 0 ? `${Math.round(durationSec)}s · ${frames.length} frame(s)` : `${frames.length} frame(s)`,
    };
  }

  // 3. PDF (converte primeira página em imagem para leitura visual)
  if (file.type === "application/pdf" || lowerName.endsWith(".pdf")) {
    const pdfRes = await convertPdfFirstPageToImage(file);
    return {
      id,
      name: file.name,
      mimeType: "application/pdf",
      size: file.size,
      kind: "pdf",
      previewUrl: pdfRes.dataUrl,
      imageDataUrls: [pdfRes.dataUrl],
      meta: "Página 1 renderizada",
    };
  }

  // 4. Planilhas Excel (.xlsx / .xls)
  if (lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls")) {
    const XLSX = await import("xlsx");
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: "array" });
    const parts: string[] = [];
    for (const sheetName of wb.SheetNames.slice(0, 3)) {
      const sheet = wb.Sheets[sheetName];
      if (!sheet) continue;
      const csv = XLSX.utils.sheet_to_csv(sheet);
      parts.push(`[Aba: ${sheetName}]\n${csv}`);
    }
    const text = parts.join("\n\n").slice(0, MAX_TEXT_CHARS);
    return {
      id,
      name: file.name,
      mimeType: file.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size: file.size,
      kind: "text",
      extractedText: text,
      meta: `${wb.SheetNames.length} aba(s)`,
    };
  }

  // 5. Arquivos de texto (CSV, TXT, JSON, MD, LOG, etc.)
  const rawText = await file.text();
  return {
    id,
    name: file.name,
    mimeType: file.type || "text/plain",
    size: file.size,
    kind: "text",
    extractedText: rawText.slice(0, MAX_TEXT_CHARS),
    meta: `${rawText.length.toLocaleString("pt-BR")} caracteres`,
  };
}

export function buildAttachmentPromptBlock(attachments: CopilotAttachment[]): string {
  if (!attachments.length) return "";
  const blocks = attachments.map((att, idx) => {
    const header = `Anexo ${idx + 1}: "${att.name}" (${att.kind}${att.meta ? ` · ${att.meta}` : ""})`;
    if (att.extractedText) {
      return `${header}\nConteúdo extraído:\n\`\`\`\n${att.extractedText}\n\`\`\``;
    }
    if (att.imageDataUrls?.length) {
      return `${header}\n(${att.imageDataUrls.length} imagem(ns)/frame(s) anexado(s) para análise visual. Se houver contatos, empresas, telefones, CNPJs ou dados comerciais na mídia, extraia-os e ofereça cadastrá-los no CRM usando create_lead/update_lead quando útil.)`;
    }
    return header;
  });
  return `\n\n[ARQUIVOS ANEXADOS PELO USUÁRIO]\n${blocks.join("\n\n")}`;
}

export function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1]!, base64: match[2]! };
}
