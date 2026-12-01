import { extractPhonesFromText } from "./phone";
import { isValidCnpj, validEmail } from "./merge";
import type { RawRecord, SiteDiagnosis } from "./types";

export const KEY_PATHS = [
  "/",
  "/contato",
  "/contatos",
  "/fale-conosco",
  "/sobre",
  "/quem-somos",
  "/empresa",
  "/servicos",
  "/produtos",
  "/equipe",
  "/politica-de-privacidade",
  "/termos",
];

export interface PageExtract {
  emails: string[];
  commercialEmails: string[];
  supportEmails: string[];
  whatsapp: string[];
  phones: string[];
  socials: NonNullable<RawRecord["socials"]>;
  cnpjs: string[];
  hasAnalytics: boolean;
  hasWhatsappLink: boolean;
  hasContactForm: boolean;
  technologies: string[];
  servicesAndSpecialties: string[];
  pageTitle?: string;
  metaDescription?: string;
}

const MARKETING_TECH_SIGNATURES: [string, RegExp][] = [
  ["Google Tag Manager", /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]+/i],
  ["Google Analytics (GA4)", /googletagmanager\.com\/gtag\/js|gtag\(['"]config['"],\s*['"]G-[A-Z0-9]+/i],
  ["Meta Pixel", /connect\.facebook\.net\/.*fbevents\.js|fbq\(['"]init['"]/i],
  ["RD Station", /d335luupugsy2\.cloudfront\.net|rdstation/i],
  ["Hotjar", /static\.hotjar\.com\/c\/hotjar-/i],
  ["Microsoft Clarity", /clarity\.ms\/tag/i],
  ["HubSpot", /js\.hs-scripts\.com/i],
  ["ActiveCampaign", /trackcmp\.net/i],
  ["WordPress", /wp-content|wp-includes/i],
  ["Shopify", /cdn\.shopify\.com/i],
  ["Wix", /static\.parastorage\.com|wix-warmup-data/i],
  ["TikTok Pixel", /analytics\.tiktok\.com\/i18n\/pixel/i],
  ["LinkedIn Insight", /snap\.licdn\.com\/li\.lms-analytics/i],
];

export function extractFromHtml(html: string): PageExtract {
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ");

  // 1. Título e Meta Description
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1]!.trim().replace(/\s+/g, " ") : undefined;

  const descMatch =
    html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*name=["']description["']/i);
  const metaDescription = descMatch ? descMatch[1]!.trim() : undefined;

  // 2. Extração e separação de E-mails
  const allEmails = new Set<string>();
  for (const m of text.matchAll(/mailto:([^"'?\s>]+)/gi)) {
    const e = decodeURIComponent(m[1]!).toLowerCase();
    if (validEmail(e)) allEmails.add(e);
  }
  for (const m of text.replace(/<[^>]+>/g, " ").matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) {
    const e = m[0].toLowerCase();
    if (validEmail(e)) allEmails.add(e);
  }

  const commercialEmails: string[] = [];
  const supportEmails: string[] = [];
  for (const e of allEmails) {
    if (/comercial|vendas|contato|orcamento|negocios|diretoria/i.test(e)) {
      commercialEmails.push(e);
    } else if (/suporte|sac|atendimento|ajuda/i.test(e)) {
      supportEmails.push(e);
    } else {
      commercialEmails.push(e);
    }
  }

  // 3. Links de WhatsApp
  const wa = new Set<string>();
  for (const m of html.matchAll(/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?[^"']*?phone=|whatsapp:\/\/send\?phone=)\+?(\d{10,13})/gi)) {
    wa.add(m[1]!);
  }
  const hasWhatsappLink = wa.size > 0 || /chat\.whatsapp\.com\/|wa\.me\/|api\.whatsapp\.com/i.test(html);

  // 3b. Telefones (texto + links tel:)
  const telPhones = new Set<string>(extractPhonesFromText(text.replace(/<[^>]+>/g, " ")));
  for (const m of html.matchAll(/href=["']tel:([^"']+)["']/gi)) {
    for (const p of extractPhonesFromText(decodeURIComponent(m[1]!))) {
      telPhones.add(p);
    }
  }

  // 4. Redes Sociais
  const socials: PageExtract["socials"] = {};
  const sp: [keyof PageExtract["socials"], RegExp][] = [
    ["instagram", /https?:\/\/(?:www\.)?instagram\.com\/(?!p\/|reel|explore|accounts)[A-Za-z0-9._]+/i],
    ["facebook", /https?:\/\/(?:www\.|m\.)?facebook\.com\/(?!sharer|plugins|tr\?|dialog)[A-Za-z0-9._\-/]+/i],
    ["linkedin", /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|in)\/[A-Za-z0-9._\-%]+/i],
    ["youtube", /https?:\/\/(?:www\.)?youtube\.com\/(?:@|c\/|channel\/|user\/)[A-Za-z0-9._\-]+/i],
    ["tiktok", /https?:\/\/(?:www\.)?tiktok\.com\/@[A-Za-z0-9._]+/i],
  ];
  for (const [k, re] of sp) {
    const m = html.match(re);
    if (m) socials[k] = m[0];
  }

  // 5. CNPJs válidos no texto
  const cnpjs = new Set<string>();
  for (const m of text.matchAll(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g)) {
    if (isValidCnpj(m[0])) cnpjs.add(m[0].replace(/\D/g, ""));
  }

  // 6. Formulário de contato
  const hasContactForm = /<form[\s\S]*?<\/form>/i.test(html) && /submit|button|mensagem|contato|enviar|nome|email|telefone/i.test(html);

  // 7. Tecnologias de marketing e ferramentas de análise
  const technologies: string[] = [];
  for (const [techName, regex] of MARKETING_TECH_SIGNATURES) {
    if (regex.test(html)) technologies.push(techName);
  }
  const hasAnalytics = technologies.some((t) => /Google|Meta|Hotjar|Clarity|Analytics|Pixel|Tag/i.test(t));

  // 8. Serviços e Especialidades (títulos e destaques)
  const servicesAndSpecialties: string[] = [];
  const headingMatches = html.matchAll(/<(?:h2|h3)[^>]*>([^<]{4,60})<\/(?:h2|h3)>/gi);
  for (const hm of headingMatches) {
    const item = hm[1]!.trim().replace(/\s+/g, " ");
    if (!/menu|navega|contato|sobre|todos os direitos|politica|termos/i.test(item)) {
      servicesAndSpecialties.push(item);
      if (servicesAndSpecialties.length >= 8) break;
    }
  }

  return {
    emails: [...allEmails],
    commercialEmails,
    supportEmails,
    whatsapp: [...wa],
    phones: [...telPhones],
    socials,
    cnpjs: [...cnpjs],
    hasAnalytics,
    hasWhatsappLink,
    hasContactForm,
    technologies,
    servicesAndSpecialties,
    pageTitle,
    metaDescription,
  };
}

/** SSRF guard: bloqueia hosts internos/privados. */
export function isSafePublicUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || (!h.includes(".") && !h.includes(":"))) return null;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return null;
  if (h.includes(":") || h.startsWith("[")) return null;
  if (u.port && !["80", "443"].includes(u.port)) return null;
  return u;
}

async function fetchText(url: string, ms = 7000): Promise<{ status: number; html: string; finalUrl: string; responseTimeMs: number } | null> {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), ms);
  const start = Date.now();
  try {
    const r = await fetch(url, {
      signal: ctl.signal,
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; AlliarBot/1.0; +https://alliar.com.br)", Accept: "text/html,application/xhtml+xml" },
    });
    const responseTimeMs = Date.now() - start;
    const safe = isSafePublicUrl(r.url);
    if (!safe) return null;
    const html = (await r.text()).slice(0, 500_000);
    return { status: r.status, html, finalUrl: r.url, responseTimeMs };
  } catch {
    return null;
  } finally {
    clearTimeout(to);
  }
}

/** Visita home e páginas-chave e devolve um RawRecord parcial com diagnóstico profundo. */
export async function crawlSite(
  website: string,
  maxPages = 4
): Promise<{ record: Partial<RawRecord>; diagnosis: SiteDiagnosis }> {
  const base = isSafePublicUrl(website);
  if (!base) return { record: {}, diagnosis: { hasSite: false, error: "url_invalida" } };

  const home = await fetchText(base.origin + "/");
  const triedHttp = !home && base.protocol === "https:" ? await fetchText(`http://${base.host}/`) : null;
  const first = home ?? triedHttp;

  if (!first || first.status >= 500 || (first.status === 404 && !first.html)) {
    return {
      record: {},
      diagnosis: {
        hasSite: true,
        reachable: false,
        https: base.protocol === "https:",
        status: first?.status,
        responseTimeMs: first?.responseTimeMs,
        error: "site_inacessivel",
      },
    };
  }

  const finalUrl = new URL(first.finalUrl);
  const acc: PageExtract = {
    emails: [],
    commercialEmails: [],
    supportEmails: [],
    whatsapp: [],
    phones: [],
    socials: {},
    cnpjs: [],
    hasAnalytics: false,
    hasWhatsappLink: false,
    hasContactForm: false,
    technologies: [],
    servicesAndSpecialties: [],
    pageTitle: undefined,
    metaDescription: undefined,
  };

  const merge = (p: PageExtract) => {
    acc.emails.push(...p.emails);
    acc.commercialEmails.push(...p.commercialEmails);
    acc.supportEmails.push(...p.supportEmails);
    acc.whatsapp.push(...p.whatsapp);
    acc.phones.push(...p.phones);
    acc.cnpjs.push(...p.cnpjs);
    Object.assign(acc.socials, { ...p.socials, ...acc.socials });
    acc.hasAnalytics ||= p.hasAnalytics;
    acc.hasWhatsappLink ||= p.hasWhatsappLink;
    acc.hasContactForm ||= p.hasContactForm;
    for (const tech of p.technologies) {
      if (!acc.technologies.includes(tech)) acc.technologies.push(tech);
    }
    for (const s of p.servicesAndSpecialties) {
      if (!acc.servicesAndSpecialties.includes(s)) acc.servicesAndSpecialties.push(s);
    }
    if (!acc.pageTitle && p.pageTitle) acc.pageTitle = p.pageTitle;
    if (!acc.metaDescription && p.metaDescription) acc.metaDescription = p.metaDescription;
  };

  merge(extractFromHtml(first.html));

  // Descobre links internos prioritários (contato, sobre, institucional, rodapé) na home
  const discoveredPaths: string[] = [];
  for (const m of first.html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    const href = m[1]!.trim();
    if (/^(mailto:|tel:|javascript:|whatsapp:)/i.test(href)) continue;
    try {
      const resolved = new URL(href, finalUrl.origin);
      if (resolved.origin !== finalUrl.origin) continue;
      const p = resolved.pathname;
      if (
        p &&
        p !== "/" &&
        /contato|fale-conosco|sobre|quem-somos|empresa|institucional|atendimento|localizacao|unidades/i.test(p)
      ) {
        if (!discoveredPaths.includes(p)) discoveredPaths.push(p);
      }
    } catch {}
  }

  const pathsToCrawl = Array.from(new Set([...discoveredPaths, ...KEY_PATHS.slice(1)])).slice(0, maxPages + 2);
  for (const path of pathsToCrawl) {
    const pg = await fetchText(finalUrl.origin + path, 5000);
    if (pg && pg.status < 400) merge(extractFromHtml(pg.html));
  }

  const uniq = (a: string[]) => [...new Set(a)];

  const diagnosis: SiteDiagnosis = {
    hasSite: true,
    reachable: true,
    https: finalUrl.protocol === "https:",
    redirectedTo: finalUrl.host !== base.host ? finalUrl.host : undefined,
    hasAnalytics: acc.hasAnalytics,
    hasWhatsappLink: acc.hasWhatsappLink,
    hasContactForm: acc.hasContactForm,
    technologies: acc.technologies,
    servicesAndSpecialties: acc.servicesAndSpecialties.slice(0, 10),
    pageTitle: acc.pageTitle,
    metaDescription: acc.metaDescription,
    responseTimeMs: first.responseTimeMs,
    status: first.status,
  };

  return {
    record: {
      source: "site",
      website: finalUrl.origin,
      emails: uniq(acc.emails),
      whatsapp: uniq(acc.whatsapp),
      phones: uniq(acc.phones),
      socials: acc.socials,
      cnpj: acc.cnpjs[0],
    },
    diagnosis,
  };
}

/* ==========================================================================
 * Deep Crawl — pesquisa e exploração profunda de sites públicos
 * - Classificação de site oficial (descarta redes sociais/wa.me/shorteners).
 * - Sitemap XML + links internos reais.
 * - Limites: maxPages, maxDepth, timeoutMs, maxBytes, concorrência.
 * - Deduplicação de URLs e cache implícito por execução.
 * ========================================================================== */

export interface DeepCrawlOptions {
  maxPages?: number;
  includeSitemap?: boolean;
  maxDepth?: number;
  timeoutMs?: number;
  maxBytes?: number;
  concurrency?: number;
}

export interface DeepCrawlResult {
  record: Partial<RawRecord>;
  diagnosis: SiteDiagnosis;
  pagesVisited: number;
  urlsVisited: string[];
  internalLinksFound: number;
  sitemapFound: boolean;
}

const SOCIAL_HOST_RE = /(wa\.me|whatsapp|instagram|facebook|fb\.com|tiktok|twitter|x\.com|linkedin|youtube|pinterest|snapchat|telegram|discord|threads|reddit|medium|quora|bing|google\.com\/maps|google\.maps)/i;
const SHORTENER_HOST_RE = /(bit\.ly|tinyurl|t\.co|goo\.gl|cutt\.ly|shrt\.co|rb\.gy|is\.g\.d|cl\.ck|short\.url|tiny\.cc|spoo\.me|bl\.ink|v\.gd|cutt\.us|shorte\.st|ez\.ly|po\.st|adpay)/i;

/** Classifica se a URL aponta para um site institucional plausível (não é rede social/wa.me/shortener). */
export function isOfficialSiteCandidate(rawWebsite: string): boolean {
  const u = isSafePublicUrl(rawWebsite);
  if (!u) return false;
  const host = u.hostname.toLowerCase();
  if (SOCIAL_HOST_RE.test(host)) return false;
  if (SHORTENER_HOST_RE.test(host)) return false;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
  return true;
}

function pathDepth(p: string): number {
  return p.split("/").filter(Boolean).length;
}

/** Extrai caminhos internos (same-origin, não-mailto/tel/whatsapp/social) a partir do HTML. */
function extractInternalPaths(html: string, base: URL, maxLinks = 30): string[] {
  const out = new Set<string>();
  const re = /href\s*=\s*["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  let scanned = 0;
  while ((m = re.exec(html)) && scanned < maxLinks) {
    scanned++;
    const href = m[1]!;
    if (/^(mailto|tel|sms|javascript|data|irc):/i.test(href)) continue;
    try {
      const u = new URL(href, base);
      if (u.origin !== base.origin) continue;
      if (!/^https?:$/.test(u.protocol)) continue;
      const p = u.pathname;
      if (!p || p === "/") continue;
      if (/\.(png|jpe?g|gif|webp|svg|ico|css|js|mjs|json|xml|pdf|zip|txt|csv|webp)$/i.test(p)) continue;
      if (pathDepth(u.pathname) > 5) continue;
      if (SOCIAL_HOST_RE.test(u.host)) continue;
      const clean = (p.split("#")[0]?.split("?")[0] ?? "").replace(/\/+$/, "") || "/";
      if (!clean.startsWith("/")) continue;
      if (!out.has(clean)) out.add(clean);
    } catch {}
  }
  return [...out];
}

async function fetchSitemapUrls(base: URL, timeoutMs: number): Promise<string[]> {
  const urls = new Set<string>();
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), timeoutMs);
    const r = await fetch(base.origin + "/sitemap.xml", {
      signal: ctl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; AlliarBot/1.0; +https://alliar.com.br)", Accept: "application/xml,text/xml" },
    });
    clearTimeout(to);
    if (!r.ok) return [];
    const xml = await r.text();
    const locRe = /<loc>([^<]+)<\/loc>/gi;
    let m: RegExpExecArray | null;
    while ((m = locRe.exec(xml))) {
      try {
        const u = new URL(m[1]!, base);
        if (u.origin === base.origin) urls.add(u.origin + u.pathname);
      } catch {}
    }
  } catch {}
  return [...urls];
}

async function mapLimit<T>(items: T[], limit: number, fn: (item: T, index: number) => Promise<void>): Promise<void> {
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      await fn(items[i]!, i);
    }
  });
  await Promise.all(workers);
}

/** Deep crawl: home + sitemap + links internos, com limites e concorrência. */
export async function crawlSiteDeep(website: string, options: DeepCrawlOptions = {}): Promise<DeepCrawlResult> {
  const {
    maxPages = 4,
    includeSitemap = true,
    maxDepth = 3,
    timeoutMs = 7000,
    maxBytes = 500_000,
    concurrency = 3,
  } = options;

  const base = isSafePublicUrl(website);
  if (!base) {
    return { record: {}, diagnosis: { hasSite: false, error: "url_invalida" }, pagesVisited: 0, urlsVisited: [], internalLinksFound: 0, sitemapFound: false };
  }

  if (!isOfficialSiteCandidate(website)) {
    return { record: {}, diagnosis: { hasSite: false, reachable: false, https: base.protocol === "https:", error: "site_invalido" }, pagesVisited: 0, urlsVisited: [], internalLinksFound: 0, sitemapFound: false };
  }

  const home = await fetchText(base.origin + "/", timeoutMs);
  const triedHttp = !home && base.protocol === "https:" ? await fetchText(`http://${base.host}/`, timeoutMs) : null;
  const first = home ?? triedHttp;

  if (!first || first.status >= 500 || (first.status === 404 && !first.html)) {
    return {
      record: {},
      diagnosis: { hasSite: true, reachable: false, https: base.protocol === "https:", status: first?.status, responseTimeMs: first?.responseTimeMs, error: "site_inacessivel" },
      pagesVisited: first ? 1 : 0,
      urlsVisited: first ? [first.finalUrl] : [],
      internalLinksFound: 0,
      sitemapFound: false,
    };
  }

  const finalUrl = new URL(first.finalUrl);
  const origin = finalUrl.origin;

  const candidatePaths = new Set<string>();
  for (const p of KEY_PATHS.slice(1, 12)) candidatePaths.add(p);
  let sitemapFound = false;
  if (includeSitemap) {
    const smUrls = await fetchSitemapUrls(finalUrl, timeoutMs);
    sitemapFound = smUrls.length > 0;
    for (const u of smUrls) candidatePaths.add(u);
  }
  const internal = extractInternalPaths(first.html, finalUrl, 40);
  for (const p of internal) candidatePaths.add(p);

  const depthOf = (u: string) => {
    try { return pathDepth(new URL(u).pathname); } catch { return 99; }
  };

  const candidates = [...candidatePaths]
    .map((p) => (p.startsWith("http") ? p : origin + p))
    .filter((u) => depthOf(u) <= Math.max(1, maxDepth))
    .filter((u) => u !== first.finalUrl)
    .filter((u) => !SOCIAL_HOST_RE.test(u))
    .slice(0, 60);

  const acc: PageExtract = {
    emails: [], commercialEmails: [], supportEmails: [], whatsapp: [], phones: [], socials: {},
    cnpjs: [], hasAnalytics: false, hasWhatsappLink: false, hasContactForm: false, technologies: [], servicesAndSpecialties: [], pageTitle: undefined, metaDescription: undefined,
  };
  const merge = (p: PageExtract) => {
    acc.emails.push(...p.emails);
    acc.commercialEmails.push(...p.commercialEmails);
    acc.supportEmails.push(...p.supportEmails);
    acc.whatsapp.push(...p.whatsapp);
    acc.phones.push(...p.phones);
    acc.cnpjs.push(...p.cnpjs);
    Object.assign(acc.socials, { ...p.socials, ...acc.socials });
    acc.hasAnalytics ||= p.hasAnalytics;
    acc.hasWhatsappLink ||= p.hasWhatsappLink;
    acc.hasContactForm ||= p.hasContactForm;
    for (const tech of p.technologies) { if (!acc.technologies.includes(tech)) acc.technologies.push(tech); }
    for (const s of p.servicesAndSpecialties) { if (!acc.servicesAndSpecialties.includes(s)) acc.servicesAndSpecialties.push(s); }
    if (!acc.pageTitle && p.pageTitle) acc.pageTitle = p.pageTitle;
    if (!acc.metaDescription && p.metaDescription) acc.metaDescription = p.metaDescription;
  };

  merge(extractFromHtml(first.html.slice(0, maxBytes)));

  const urlsVisited: string[] = [first.finalUrl];
  const pagesToVisit = [...new Set(candidates)].slice(0, Math.max(0, maxPages - 1));
  await mapLimit(pagesToVisit, Math.max(1, concurrency), async (u) => {
    const pg = await fetchText(u, timeoutMs);
    if (pg && pg.status < 400) {
      merge(extractFromHtml(pg.html.slice(0, maxBytes)));
      urlsVisited.push(pg.finalUrl);
    }
  });

  const diagnosis: SiteDiagnosis = {
    hasSite: true,
    reachable: true,
    https: finalUrl.protocol === "https:",
    redirectedTo: finalUrl.host !== base.host ? finalUrl.host : undefined,
    hasAnalytics: acc.hasAnalytics,
    hasWhatsappLink: acc.hasWhatsappLink,
    hasContactForm: acc.hasContactForm,
    technologies: acc.technologies,
    servicesAndSpecialties: acc.servicesAndSpecialties.slice(0, 10),
    pageTitle: acc.pageTitle,
    metaDescription: acc.metaDescription,
    responseTimeMs: first.responseTimeMs,
    status: first.status,
    pagesVisited: urlsVisited.length,
    urlsVisited,
    internalLinksFound: internal.length,
    sitemapFound,
    visitedPaths: [...new Set(urlsVisited.map((u) => { try { return new URL(u).pathname; } catch { return u; } }))],
  };

  const uniq = (a: string[]) => [...new Set(a)];
  return {
    record: {
      source: "site",
      website: finalUrl.origin,
      emails: uniq(acc.emails),
      whatsapp: uniq(acc.whatsapp),
      phones: uniq(acc.phones),
      socials: acc.socials,
      cnpj: acc.cnpjs[0],
    },
    diagnosis,
    pagesVisited: urlsVisited.length,
    urlsVisited,
    internalLinksFound: internal.length,
    sitemapFound,
  };
}
