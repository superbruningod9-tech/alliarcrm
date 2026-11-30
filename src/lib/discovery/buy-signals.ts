// Sinais de compra a partir de fontes públicas gratuitas.
// Não inventa sinais. Cada sinal tem fonte, data e confiança.

export type BuySignalType =
  | "contratando" | "nova_filial" | "novo_website" | "expansao"
  | "nova_campanha" | "mudanca_endereco" | "novo_servico";

export interface BuySignal {
  type: BuySignalType;
  source: string;
  url?: string;
  detectedAt: string;
  confidence: "alta" | "media" | "baixa";
  description: string;
}

const JOB_KEYWORDS = ["vaga", "vagas", "trabalhe conosco", "carreira", "oportunidade", "contrata", "we're hiring", "jobs"];
const EXPANSION_KEYWORDS = ["nova unidade", "nova filial", "inauguração", "expansão", "nova loja", "abrimos"];

export async function detectBuySignals(website?: string): Promise<BuySignal[]> {
  const signals: BuySignal[] = [];
  if (!website) return signals;

  const base = website.startsWith("http") ? website : `https://${website}`;
  const urlsToCheck = [base, `${base.replace(/\/$/, "")}/trabalhe-conosco`, `${base.replace(/\/$/, "")}/carreiras`, `${base.replace(/\/$/, "")}/vagas`];

  for (const url of urlsToCheck) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "AlliarCRM-B2B/1.0" } });
      if (!res.ok) continue;
      const html = await res.text();
      const lower = html.toLowerCase();

      for (const kw of JOB_KEYWORDS) {
        if (lower.includes(kw)) {
          signals.push({
            type: "contratando",
            source: "website",
            url,
            detectedAt: new Date().toISOString(),
            confidence: "media",
            description: `Página menciona "${kw}" — empresa pode estar contratando.`,
          });
          break; // um sinal por URL
        }
      }

      for (const kw of EXPANSION_KEYWORDS) {
        if (lower.includes(kw)) {
          signals.push({
            type: "expansao",
            source: "website",
            url,
            detectedAt: new Date().toISOString(),
            confidence: "baixa",
            description: `Página menciona "${kw}" — possível expansão.`,
          });
          break;
        }
      }
    } catch {
      // ignora falhas de rede
    }
  }

  // Deduplica por tipo
  const seen = new Set<string>();
  return signals.filter((s) => {
    if (seen.has(s.type)) return false;
    seen.add(s.type);
    return true;
  });
}
