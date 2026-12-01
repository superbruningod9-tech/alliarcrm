import { isSafePublicUrl, extractFromHtml } from "./crawler";
import type { RawRecord, SiteDiagnosis } from "./types";

/**
 * Adaptadores de provedores pagos OPCIONAIS.
 * Nenhum é chamado sem chave salva no backend e sem autorização explícita do usuário
 * (`allowPaid` na pesquisa). O B2B funciona integralmente sem eles.
 */

const TIMEOUT_MS = 12000;

function redact(message: string, key: string): string {
  return message.split(key).join("[redacted]").slice(0, 400);
}

/** Busca real via Serper (Google Search API). Resultados são públicos e identificados pela fonte. */
export async function searchSerper(
  query: string,
  apiKey: string,
  city?: string,
  limit = 10,
): Promise<RawRecord[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch("https://google.serper.dev/search", {
      method: "POST",
      headers: { "X-API-KEY": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        q: query,
        gl: "br",
        hl: "pt-br",
        num: Math.min(20, Math.max(1, limit)),
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Serper HTTP ${response.status}`);
    const json: unknown = await response.json();
    const organic =
      json && typeof json === "object" && Array.isArray((json as { organic?: unknown }).organic)
        ? (json as { organic: unknown[] }).organic
        : [];
    const out: RawRecord[] = [];
    for (const item of organic) {
      if (!item || typeof item !== "object") continue;
      const row = item as { title?: unknown; link?: unknown };
      if (typeof row.title !== "string" || typeof row.link !== "string") continue;
      let website: string | undefined;
      try {
        const u = new URL(row.link);
        if (u.protocol === "http:" || u.protocol === "https:") website = u.origin;
      } catch {
        continue;
      }
      if (!website) continue;
      const rec: RawRecord = {
        source: "serper",
        sourceId: row.link,
        name: row.title.trim(),
        category: query,
      };
      if (website) rec.website = website;
      if (city) rec.city = city;
      out.push(rec);
    }
    return out;
  } catch (e) {
    console.warn(
      "[Serper] falha na busca:",
      redact(e instanceof Error ? e.message : String(e), apiKey),
    );
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** Scrape real via Firecrawl. Revalida a URL (SSRF) antes de enviar ao provedor. */
export async function scrapeWithFirecrawl(
  url: string,
  apiKey: string,
): Promise<{ record: Partial<RawRecord>; diagnosis: SiteDiagnosis } | null> {
  if (!isSafePublicUrl(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch("https://api.firecrawl.dev/v1/scrape", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url, formats: ["html", "links"], onlyMainContent: false }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Firecrawl HTTP ${response.status}`);
    const json: unknown = await response.json();
    const data =
      json && typeof json === "object" ? ((json as { data?: unknown }).data ?? json) : null;
    const html =
      data && typeof data === "object" && typeof (data as { html?: unknown }).html === "string"
        ? (data as { html: string }).html
        : "";
    if (!html) return null;
    const extracted = extractFromHtml(html.slice(0, 500_000));
    const finalUrl = new URL(url);
    const record: Partial<RawRecord> = {
      source: "firecrawl",
      website: finalUrl.origin,
      emails: extracted.emails,
      whatsapp: extracted.whatsapp,
      phones: extracted.phones,
      socials: extracted.socials,
    };
    if (extracted.cnpjs[0]) record.cnpj = extracted.cnpjs[0];
    const diagnosis: SiteDiagnosis = {
      hasSite: true,
      reachable: true,
      https: finalUrl.protocol === "https:",
      hasAnalytics: extracted.hasAnalytics,
      hasWhatsappLink: extracted.hasWhatsappLink,
      hasContactForm: extracted.hasContactForm,
      technologies: extracted.technologies,
      servicesAndSpecialties: extracted.servicesAndSpecialties.slice(0, 10),
    };
    if (extracted.pageTitle) diagnosis.pageTitle = extracted.pageTitle;
    if (extracted.metaDescription) diagnosis.metaDescription = extracted.metaDescription;
    return { record, diagnosis };
  } catch (e) {
    console.warn(
      "[Firecrawl] falha no scrape:",
      redact(e instanceof Error ? e.message : String(e), apiKey),
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}
