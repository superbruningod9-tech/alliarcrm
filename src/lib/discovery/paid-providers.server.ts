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


export interface SerperAccountInfo {
  ok: boolean;
  credits?: number;
  used?: number;
  plan?: string;
  raw?: unknown;
  error?: string;
}

function pickNumber(obj: any, keys: string[]): number | undefined {
  for (const k of keys) {
    const v = obj?.[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return undefined;
}

/** Consulta saldo/créditos da conta Serper. Parsing defensivo: formato pode variar. */
export async function getSerperAccount(apiKey: string): Promise<SerperAccountInfo> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch("https://google.serper.dev/account", {
      method: "GET",
      headers: { "X-API-KEY": apiKey },
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, error: "Chave Serper inválida ou sem acesso (401/403)." };
    }
    if (!response.ok) return { ok: false, error: `Serper account HTTP ${response.status}` };
    const json: any = await response.json().catch(() => null);
    const credits = pickNumber(json, ["credits", "credit", "remainingCredits", "remaining_credits", "balance"]);
    const used = pickNumber(json, ["used", "creditsUsed", "credits_used"]);
    const plan = typeof json?.plan === "string" ? json.plan : typeof json?.rateLimit === "string" ? json.rateLimit : undefined;
    const out: SerperAccountInfo = { ok: true, raw: json };
    if (credits !== undefined) out.credits = credits;
    if (used !== undefined) out.used = used;
    if (plan !== undefined) out.plan = plan;
    return out;
  } catch (e) {
    return { ok: false, error: redact(e instanceof Error ? e.message : String(e), apiKey) };
  } finally {
    clearTimeout(timer);
  }
}

/** Busca real via Serper Maps (Google Maps). Retorna negócios locais com telefone/site/avaliação. */
export async function searchSerperMaps(query: string, apiKey: string, city?: string, opts?: { lat?: number; lng?: number; zoom?: number; limit?: number }): Promise<RawRecord[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const body: Record<string, unknown> = {
      q: query,
      gl: "br",
      hl: "pt-br",
      num: Math.min(20, Math.max(1, opts?.limit ?? 20)),
    };
    if (opts?.lat != null && opts?.lng != null) {
      body["ll"] = `@${opts.lat},${opts.lng},${opts.zoom ?? 13}z`;
    }

    const response = await fetch("https://google.serper.dev/maps", {
      method: "POST",
      headers: { "X-API-KEY": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Serper Maps HTTP ${response.status}`);
    const json = await response.json();
    const places =
      json && typeof json === "object" && Array.isArray(json.places) ? json.places : [];

    const out: RawRecord[] = [];
    for (const item of places) {
      if (!item || typeof item !== "object") continue;
      const p = item;
      const title = typeof p.title === "string" ? p.title.trim() : "";
      if (!title) continue;

      const websiteRaw = typeof p.website === "string" ? p.website : undefined;
      let website: string | undefined;
      if (websiteRaw) {
        try {
          const u = new URL(/^https?:\/\//i.test(websiteRaw) ? websiteRaw : `https://${websiteRaw}`);
          if (u.protocol === "http:" || u.protocol === "https:") website = u.origin;
        } catch {}
      }

      const rec: RawRecord = { source: "serper", name: title };
      const sourceId = typeof p.placeId === "string" ? p.placeId : typeof p.cid === "string" ? p.cid : undefined;
      if (sourceId) rec.sourceId = sourceId;
      rec.category = typeof p.type === "string" ? p.type : typeof p.category === "string" ? p.category : query;
      if (typeof p.address === "string") rec.address = p.address;
      if (city) rec.city = city;
      if (typeof p.latitude === "number") rec.lat = p.latitude;
      if (typeof p.longitude === "number") rec.lng = p.longitude;
      if (typeof p.rating === "number") rec.rating = p.rating;
      const rc = typeof p.ratingCount === "number" ? p.ratingCount : typeof p.reviews === "number" ? p.reviews : undefined;
      if (typeof rc === "number") rec.reviewsCount = rc;
      if (website) rec.website = website;
      const phone = typeof p.phoneNumber === "string" ? p.phoneNumber : typeof p.phone === "string" ? p.phone : undefined;
      if (phone) rec.phones = [phone];
      const openingHours = typeof p.openingHours === "string" ? p.openingHours : undefined;
      if (openingHours) rec.openingHours = openingHours;
      out.push(rec);
    }
    return out;
  } catch (e) {
    console.warn("[Serper Maps] falha:", redact(e instanceof Error ? e.message : String(e), apiKey));
    return [];
  } finally {
    clearTimeout(timer);
  }
}
