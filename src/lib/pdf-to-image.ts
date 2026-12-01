/**
 * Utilitário para conversão de PDF para imagem no navegador
 * Utilizado para permitir upload de arquivos PDF como imagem de perfil/documento.
 */

export interface PdfConversionResult {
  blob: Blob;
  dataUrl: string;
}

/**
 * Converte a primeira página de um arquivo PDF em imagem PNG
 */
export async function convertPdfFirstPageToImage(file: File): Promise<PdfConversionResult> {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) {
    throw new Error("O arquivo fornecido não é um documento PDF válido.");
  }

  // Limite de segurança de 15MB para processamento no cliente
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("Arquivo PDF muito grande. O tamanho máximo permitido para conversão é 15 MB.");
  }

  try {
    const arrayBuffer = await file.arrayBuffer();

    // Import dinâmico da versão ESM oficial do PDF.js
    // @ts-ignore
    const pdfjsLib = await import(/* @vite-ignore */ "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");

    if (pdfjsLib.GlobalWorkerOptions) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
    }

    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useWorkerFetch: false,
      isEvalSupported: false,
      useSystemFonts: true,
    });

    const pdfDoc = await loadingTask.promise;
    if (pdfDoc.numPages < 1) {
      throw new Error("O PDF selecionado não contém nenhuma página legível.");
    }

    const page = await pdfDoc.getPage(1);
    const scale = 2.0; // Boa resolução para corte de avatar
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Não foi possível inicializar o renderizador de imagem do navegador.");
    }

    // Fundo branco caso o PDF tenha fundo transparente
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
    }).promise;

    const dataUrl = canvas.toDataURL("image/png", 0.95);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png", 0.95));

    if (!blob) {
      throw new Error("Falha ao exportar a página do PDF como imagem.");
    }

    return { blob, dataUrl };
  } catch (err) {
    console.error("Erro na conversão de PDF para imagem:", err);
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Failed to fetch") || msg.includes("import")) {
      throw new Error(
        "A biblioteca de conversão de PDF não pôde ser carregada offline. Por favor, envie o arquivo diretamente como imagem (PNG, JPG ou WebP)."
      );
    }
    throw new Error(`Não foi possível processar o PDF: ${msg}`);
  }
}
