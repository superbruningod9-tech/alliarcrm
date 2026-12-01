/**
 * Catálogo central de fontes B2B da Alliar.
 *
 * Regras da fase:
 * - A pesquisa B2B básica funciona 100% com fontes gratuitas (OSM/Nominatim,
 *   Receita Federal via BrasilAPI e crawler próprio de site).
 * - Provedores pagos (Apollo, Serper, Firecrawl, Google Places acima do crédito)
 *   são opcionais, independentes e ativados individualmente pelo usuário.
 * - Chaves ficam exclusivamente no backend (conexões/criptografia + secrets).
 */

export type B2BSourceKind = "free" | "paid";

export interface B2BSourceInfo {
  id: string;
  name: string;
  kind: B2BSourceKind;
  requiresKey: boolean;
  enabledByDefault: boolean;
  description: string;
  limits?: string;
  costNote?: string;
}

export const B2B_SOURCE_CATALOG: readonly B2BSourceInfo[] = [
  {
    id: "osm",
    name: "OpenStreetMap / Nominatim",
    kind: "free",
    requiresKey: false,
    enabledByDefault: true,
    description: "Varredura geográfica com mapas abertos (Nominatim/OSM).",
    limits: "Limite de ~2 requisições/segundo (política do Nominatim).",
  },
  {
    id: "receita",
    name: "Receita Federal (BrasilAPI)",
    kind: "free",
    requiresKey: false,
    enabledByDefault: true,
    description: "Consulta pública de dados fiscais e CNPJ.",
  },
  {
    id: "web",
    name: "Site institucional (crawler próprio SSRF-safe)",
    kind: "free",
    requiresKey: false,
    enabledByDefault: true,
    description:
      "Exploração profunda de site público: home, sitemap, links internos e páginas de contato.",
    limits: "4 páginas / timeout de 7s por site em varreduras padrão.",
  },
  {
    id: "google_places",
    name: "Google Places API",
    kind: "free",
    requiresKey: true,
    enabledByDefault: false,
    description: "Busca de negócios com geocoding e varredura por quadrantes.",
    limits: "US$ 200/mês grátis no Google Cloud.",
    costNote: "Dentro do crédito grátis normalmente não há cobrança.",
  },
  {
    id: "apollo",
    name: "Apollo.io",
    kind: "paid",
    requiresKey: true,
    enabledByDefault: false,
    description: "Enriquecimento de empresas por domínio.",
    costNote: "Plano pago (cobrança por consulta).",
  },
  {
    id: "serper",
    name: "Serper",
    kind: "paid",
    requiresKey: true,
    enabledByDefault: false,
    description: "Busca web alternativa com maior cobertura para varreduras.",
    costNote: "Operação paga (cobrança por pesquisa).",
  },
  {
    id: "firecrawl",
    name: "Firecrawl",
    kind: "paid",
    requiresKey: true,
    enabledByDefault: false,
    description: "Crawler comercial com extração estruturada de conteúdo.",
    costNote: "Plano pago (créditos por uso).",
  },
];

export function getB2BSource(id: string): B2BSourceInfo | null {
  return B2B_SOURCE_CATALOG.find((s) => s.id === id) ?? null;
}

export function getB2BSourcesByKind(kind: B2BSourceKind): B2BSourceInfo[] {
  return B2B_SOURCE_CATALOG.filter((s) => s.kind === kind);
}

/** Fontes que sustentam a pesquisa básica sem necessidade de nenhuma credencial. */
export function getDefaultB2BSources(): B2BSourceInfo[] {
  return B2B_SOURCE_CATALOG.filter((s) => s.enabledByDefault);
}

/** Indicador de disponibilidade considerando chave configurada (backend) e padrão da fonte. */
export function isB2BSourceAvailable(
  source: B2BSourceInfo | null | undefined,
  keyConfigured: boolean,
): boolean {
  if (!source) return false;
  // Fontes opcionais (pagas) exigem chave configurada; as gratuitas padrão exigem apenas disponibilidade.
  if (!source.enabledByDefault) return source.requiresKey && keyConfigured;
  return !source.requiresKey || keyConfigured;
}
