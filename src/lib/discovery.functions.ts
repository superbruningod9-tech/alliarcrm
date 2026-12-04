import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import {
  bboxFromCircle,
  bboxFromPolygon,
  expandNiches,
  mergeRecords,
  lookupCnpj,
  parseBulkList,
  pointInPolygon,
  isSafePublicUrl,
  type MasterLead,
  type RawRecord,
  type BBox,
  type LatLng,
  type Cell,
  type PhoneInfo,
  type SourceName,
  type FiscalProfile,
  type UpdateReport,
  type LeadUpdateStatus,
  searchGooglePlacesMultiQuadrant,
  discoverWebPresence,
  calculateLeadScores,
  enrichSingleLead,
  enrichLeadsBatch,
  calculateCompleteness,
  buildContactChannels,
  buildFieldProvenance,
  smartMergeLeads,
  refreshSingleLeadData,
  mergeSingleLeadUpdate,
  dedupeLeads,
  identifyEnterpriseNetworks,
  diversifyLeads,
  mergePhones,
} from "./discovery";
import { lookupCnpjBatch } from "./discovery/receita";
import {
  searchAllOSM,
  searchNominatim,
  getAdministrativeBoundary,
  listCityNeighborhoods,
  type AdminBoundary,
} from "./discovery/osm";
import { crawlSite } from "./discovery/crawler";

const latlng = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const areaInput = z.object({
  niches: z.array(z.string().trim().min(1).max(80)).min(1).max(5),
  expand: z.boolean().default(true),
  mode: z.enum(["city", "neighborhood", "radius", "polygon", "bbox"]).optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  neighborhood: z.string().optional(),
  area: z
    .discriminatedUnion("type", [
      z.object({
        type: z.literal("circle"),
        center: latlng,
        radiusKm: z.number().min(0.2).max(100),
      }),
      z.object({ type: z.literal("polygon"), points: z.array(latlng).min(3).max(200) }),
      z.object({
        type: z.literal("bbox"),
        latMin: z.number(),
        lngMin: z.number(),
        latMax: z.number(),
        lngMax: z.number(),
      }),
      z.object({ type: z.literal("city"), city: z.string(), state: z.string().optional() }),
      z.object({
        type: z.literal("neighborhood"),
        city: z.string(),
        neighborhood: z.string(),
        state: z.string().optional(),
      }),
    ])
    .optional(),
  enrich: z.boolean().default(false),
  googlePlacesKey: z.string().optional(),
  /** Autorização explícita do usuário para usar provedores pagos (cobrança por consulta). */
  allowPaid: z.boolean().default(false),
  /** Termos adicionais sugeridos pela IA (sinônimos/especialidades do mesmo segmento). */
  extraTerms: z.array(z.string().trim().min(1).max(120)).max(40).optional(),
  cursor: z
    .object({
      pendingCells: z
        .array(
          z.object({
            id: z.string(),
            depth: z.number(),
            latMin: z.number(),
            latMax: z.number(),
            lngMin: z.number(),
            lngMax: z.number(),
          }),
        )
        .optional(),
      completedCellIds: z.array(z.string()).optional(),
    })
    .optional(),
});

function safeDecryptKey(ciphertext: string): string {
  try {
    const { decryptB2B } = require("./b2b-crypto.server");
    return decryptB2B(ciphertext);
  } catch {
    return ciphertext;
  }
}

/**
 * Resolve a chave Google Places priorizando o fallback informado, depois as
 * variáveis de ambiente e, por fim, a chave persistida na conexão do usuário
 * (b2b_connections.provider = "google_places").
 */
async function resolveGoogleKey(context: any, fallbackKey?: string): Promise<string> {
  const key = (
    fallbackKey ||
    process.env.GOOGLE_PLACES_API_KEY ||
    process.env.VITE_GOOGLE_PLACES_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    ""
  ).trim();
  if (key) return key;
  try {
    const sb = context?.supabase;
    const uid = context?.userId;
    if (sb && uid) {
      const { data: conn } = await sb
        .from("b2b_connections")
        .select("key_ciphertext")
        .eq("user_id", uid)
        .eq("provider", "google_places")
        .maybeSingle();
      if (conn?.key_ciphertext) {
        return safeDecryptKey(conn.key_ciphertext);
      }
    }
  } catch (err) {
    console.warn("[Discovery] Erro ao buscar chave Google no banco:", err);
  }
  return key;
}

/** Chaves de provedores opcionais: apenas no backend, nunca vindas do frontend. */
async function resolveOptionalPaidKey(
  context: any,
  provider: "serper" | "firecrawl",
): Promise<string> {
  try {
    const sb = context?.supabase;
    const uid = context?.userId;
    if (!sb || !uid) return "";
    const { data: conn } = await sb
      .from("b2b_connections")
      .select("key_ciphertext")
      .eq("user_id", uid)
      .eq("provider", provider)
      .maybeSingle();
    return conn?.key_ciphertext ? safeDecryptKey(conn.key_ciphertext) : "";
  } catch (err) {
    console.warn(`[Discovery] Erro ao buscar chave ${provider}:`, err);
    return "";
  }
}

export interface DiscoverAreaStats {
  cells: number;
  cellsPending?: number;
  cellsCompleted?: number;
  truncated: boolean;
  raw: number;
  unique: number;
  duplicatesIgnored: number;
  sources: {
    googlePlaces: number;
    osm: number;
    web: number;
    receita: number;
    serper?: number;
    firecrawl?: number;
    nominatim?: number;
  };
  hasGoogleKey: boolean;
  paidUsed?: boolean;
  serperCredits?: number | null;
  serperCreditWarning?: string | null;
  termsUsed?: string[];
  neighborhoodsSearched?: number;
  estimatedSerperCalls?: number;
}

export interface DiscoverAreaResult {
  leads: MasterLead[];
  terms: string[];
  relatedCategories?: string[];
  cnaes?: string[];
  stats: DiscoverAreaStats;
  cursor?: {
    pendingCells: Cell[];
    completedCellIds: string[];
    hasMore: boolean;
  };
  boundary?: {
    name: string;
    city?: string;
    state?: string;
    neighborhood?: string;
    bbox: BBox;
    center: LatLng;
  };
  error: string | null;
}

const CITIES_COORDS: Record<string, { lat: number; lng: number }> = {
  "Porto Alegre": { lat: -30.0346, lng: -51.2177 },
  "São Paulo": { lat: -23.5505, lng: -46.6333 },
  "Rio de Janeiro": { lat: -22.9068, lng: -43.1729 },
  "Belo Horizonte": { lat: -19.9167, lng: -43.9345 },
  Curitiba: { lat: -25.4284, lng: -49.2733 },
  Brasília: { lat: -15.7939, lng: -47.8828 },
  Salvador: { lat: -12.9777, lng: -38.5016 },
  Fortaleza: { lat: -3.7319, lng: -38.5267 },
  Recife: { lat: -8.0476, lng: -34.877 },
  Goiânia: { lat: -16.6869, lng: -49.2648 },
};

function detectCityFromCoords(coords?: { lat: number; lng: number }): string {
  if (!coords) return "Porto Alegre";
  for (const [name, c] of Object.entries(CITIES_COORDS)) {
    const dLat = Math.abs(c.lat - coords.lat);
    const dLng = Math.abs(c.lng - coords.lng);
    if (dLat < 0.35 && dLng < 0.35) return name;
  }
  return "Porto Alegre";
}

async function fetchGooglePlacesDirect(
  keyword: string,
  city: string,
  apiKey: string,
): Promise<RawRecord[]> {
  try {
    const query = `${keyword} em ${city} Brasil`;
    const url = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(query)}&language=pt-BR&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url);
    if (!res.ok) {
      console.warn(`[GooglePlaces] HTTP ${res.status}`);
      return [];
    }
    const json = await res.json();
    if (json.status !== "OK" || !Array.isArray(json.results)) {
      if (json.error_message) console.warn("[GooglePlaces] API erro:", json.error_message);
      return [];
    }
    return json.results.map((item: any) => ({
      source: "google_maps" as const,
      sourceId: item.place_id,
      name: item.name,
      address: item.formatted_address,
      lat: item.geometry?.location?.lat,
      lng: item.geometry?.location?.lng,
      rating: item.rating,
      reviewsCount: item.user_ratings_total,
      phones: item.formatted_phone_number ? [item.formatted_phone_number] : [],
    }));
  } catch (err) {
    console.warn("[GooglePlaces] Falha de rede:", err instanceof Error ? err.message : err);
    return [];
  }
}

export const discoverArea = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => areaInput.parse(input))
  .handler(async ({ data, context }): Promise<DiscoverAreaResult> => {
    const niche = data.expand
      ? expandNiches(data.niches)
      : { label: data.niches.join(", "), synonyms: data.niches, osm: [] as string[] };
    const keywords = Array.from(
      new Set([...data.niches, ...niche.synonyms, ...(data.extraTerms ?? []).slice(0, 16)]),
    );

    // 1. Resolução de Bounding Box e Limites Administrativos Reais (Cidade inteira, Bairro, Raio ou Polígono)
    let city = data.city;
    const state = data.state;
    let neighborhood = data.neighborhood;
    let bbox: BBox;
    let poly: { lat: number; lng: number }[] | null = null;
    let adminBoundary: AdminBoundary | null = null;

    const reqMode = data.mode || (data.area ? data.area.type : "city");

    if (reqMode === "city" || data.area?.type === "city") {
      const cityName = (data.area?.type === "city" ? data.area.city : city) || "Porto Alegre";
      city = cityName;
      adminBoundary = await getAdministrativeBoundary(cityName, state);
      if (adminBoundary) {
        bbox = adminBoundary.bbox;
        poly = adminBoundary.polygon || null;
      } else {
        const center = CITIES_COORDS[cityName] || { lat: -30.0346, lng: -51.2177 };
        bbox = bboxFromCircle(center, 25);
      }
    } else if (reqMode === "neighborhood" || data.area?.type === "neighborhood") {
      const cityName =
        (data.area?.type === "neighborhood" ? data.area.city : city) || "Porto Alegre";
      const neighName =
        (data.area?.type === "neighborhood" ? data.area.neighborhood : neighborhood) || "";
      city = cityName;
      neighborhood = neighName;
      adminBoundary = await getAdministrativeBoundary(cityName, state, neighName);
      if (adminBoundary) {
        bbox = adminBoundary.bbox;
        poly = adminBoundary.polygon || null;
      } else {
        const center = CITIES_COORDS[cityName] || { lat: -30.0346, lng: -51.2177 };
        bbox = bboxFromCircle(center, 5);
      }
    } else if (data.area?.type === "polygon") {
      poly = data.area.points;
      bbox = bboxFromPolygon(data.area.points);
      if (!city) city = detectCityFromCoords(data.area.points[0]);
    } else if (data.area?.type === "circle") {
      bbox = bboxFromCircle(data.area.center, data.area.radiusKm);
      if (!city) city = detectCityFromCoords(data.area.center);
    } else if (data.area?.type === "bbox") {
      bbox = data.area;
      if (!city)
        city = detectCityFromCoords({
          lat: (bbox.latMin + bbox.latMax) / 2,
          lng: (bbox.lngMin + bbox.lngMax) / 2,
        });
    } else {
      const cityName = city || "Porto Alegre";
      adminBoundary = await getAdministrativeBoundary(cityName, state);
      if (adminBoundary) {
        bbox = adminBoundary.bbox;
        poly = adminBoundary.polygon || null;
      } else {
        const center = CITIES_COORDS[cityName] || { lat: -30.0346, lng: -51.2177 };
        bbox = bboxFromCircle(center, 15);
      }
    }

    if (!city) city = "Porto Alegre";

    // 2. Cursor e Continuidade (Células Pendentes e Concluídas)
    const initialQueue = data.cursor?.pendingCells as Cell[] | undefined;
    const completedCellIds = data.cursor?.completedCellIds;

    // 3. Resolução da chave da Google Places API (Environment -> Input -> Banco Supabase)
    let resolvedGoogleKey =
      data.googlePlacesKey?.trim() ||
      process.env.GOOGLE_PLACES_API_KEY ||
      process.env.VITE_GOOGLE_PLACES_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      "";

    if (!resolvedGoogleKey && context?.supabase && context?.userId) {
      try {
        const { data: conn } = await context.supabase
          .from("b2b_connections")
          .select("key_ciphertext")
          .eq("user_id", context.userId)
          .eq("provider", "google_places")
          .maybeSingle();
        if (conn?.key_ciphertext) {
          resolvedGoogleKey = safeDecryptKey(conn.key_ciphertext);
        }
      } catch (err) {
        console.warn("[Discovery] Erro ao buscar chave Google no banco:", err);
      }
    }

    // 4. Busca no Google Places API (New) com FieldMask, paginação e subdivisão Quadtree
    let placesRecords: any[] = [];
    if (resolvedGoogleKey) {
      try {
        placesRecords = await searchGooglePlacesMultiQuadrant(
          bbox,
          keywords,
          city,
          resolvedGoogleKey,
          300,
          initialQueue,
          completedCellIds,
        );
      } catch (err) {
        console.warn(
          "[Discovery] Erro ao buscar no Google Places:",
          err instanceof Error ? err.message : err,
        );
      }
    }

    // 5. Varredura multiquadrante OSM (OpenStreetMap + Nominatim) com particionamento Quadtree
    let osmRecords: any[] = [];
    try {
      osmRecords = await searchAllOSM(
        bbox,
        niche.osm,
        keywords,
        city,
        300,
        initialQueue,
        completedCellIds,
      );
    } catch (e) {
      console.warn("[Discovery] Falha no OSM:", e instanceof Error ? e.message : e);
    }

    // 5b. Nominatim (gratuito) - complemento importante quando Overpass falha ou retorna pouco
    let nominatimRecords: any[] = [];
    try {
      const nomQueries = Array.from(new Set([keywords[0], keywords[1], niche.label].filter(Boolean))).slice(0, 2);
      for (const q of nomQueries) {
        const found = await searchNominatim(String(q), city, bbox, 40);
        nominatimRecords.push(...found);
      }
    } catch (e) {
      console.warn("[Discovery] Falha no Nominatim:", e instanceof Error ? e.message : e);
    }

    // 5.1 Provedores pagos OPCIONAIS — somente com autorização explícita e chave salva no backend
    let serperRecords: any[] = [];
    const firecrawlRecords: any[] = [];
    let serperCredits: number | null = null;
    let serperCreditWarning: string | null = null;
    if (data.allowPaid) {
      const serperKey = await resolveOptionalPaidKey(context, "serper");
      if (serperKey) {
        try {
          const { searchSerperMaps, getSerperAccount } =
            await import("./discovery/paid-providers.server");
          const account = await getSerperAccount(serperKey);
          if (account.ok && typeof account.credits === "number") {
            serperCredits = account.credits;
            if (account.credits <= 0) {
              serperCreditWarning =
                "Sua chave Serper está sem créditos. Recarregue em serper.dev para continuar usando o Google Maps via Serper.";
            } else if (account.credits <= 20) {
              serperCreditWarning = `Créditos Serper baixos: ${account.credits} restantes. Cada busca consome créditos; recarregue em serper.dev para não interromper a prospecção.`;
            }
          } else if (!account.ok) {
            serperCreditWarning = account.error || "Não foi possível verificar saldo Serper.";
          }

          if (!serperCreditWarning || !/sem créditos/i.test(serperCreditWarning)) {
            const q =
              `${keywords.slice(0, 2).join(" ")} em ${city}${neighborhood ? ` ${neighborhood}` : ""}`.slice(
                0,
                200,
              );
            const center =
              (adminBoundary as any)?.center ||
              (bbox
                ? { lat: (bbox.latMin + bbox.latMax) / 2, lng: (bbox.lngMin + bbox.lngMax) / 2 }
                : null);
            const maps = await searchSerperMaps(q, serperKey, city, {
              lat: center?.lat,
              lng: center?.lng,
              limit: 20,
            });
            serperRecords = maps;
          }
        } catch (err) {
          console.warn("[Discovery] Falha no Serper:", err instanceof Error ? err.message : err);
          serperCreditWarning =
            serperCreditWarning || "Falha ao consultar Serper. Verifique a chave e os créditos.";
        }
      }
      const firecrawlKey = await resolveOptionalPaidKey(context, "firecrawl");
      if (firecrawlKey) {
        try {
          const { scrapeWithFirecrawl } = await import("./discovery/paid-providers.server");
          const candidates = [...osmRecords, ...placesRecords, ...serperRecords];
          const urls = [
            ...new Set(
              candidates
                .map((r) => r.website)
                .filter((u): u is string => typeof u === "string" && u.length > 0),
            ),
          ].slice(0, 3);
          for (const url of urls) {
            const scraped = await scrapeWithFirecrawl(url, firecrawlKey);
            if (!scraped) continue;
            const owner = candidates.find((r) => r.website === url);
            firecrawlRecords.push({
              ...scraped.record,
              name: owner?.name ?? new URL(url).hostname,
              city,
              siteDiagnosis: scraped.diagnosis,
            });
          }
        } catch (err) {
          console.warn("[Discovery] Falha no Firecrawl:", err instanceof Error ? err.message : err);
        }
      }
    }

    // 6. Busca Complementar por Categoria Relacionada quando a primeira passagem tiver baixo retorno (< 25 itens)
    if (placesRecords.length + osmRecords.length < 25 && niche.relatedCategories?.length) {
      const fallbackCategories = niche.relatedCategories.slice(0, 2);
      console.log(
        `[Discovery] Baixo retorno inicial (${placesRecords.length + osmRecords.length}). Disparando busca complementar por categorias relacionadas: ${fallbackCategories.join(", ")}`,
      );

      if (resolvedGoogleKey) {
        try {
          const extraPlaces = await searchGooglePlacesMultiQuadrant(
            bbox,
            fallbackCategories,
            city,
            resolvedGoogleKey,
            100,
            initialQueue,
            completedCellIds,
          );
          placesRecords.push(...extraPlaces);
        } catch { /* ignore */ }
      } else {
        try {
          const extraOSM = await searchAllOSM(
            bbox,
            niche.osm,
            fallbackCategories,
            city,
            100,
            initialQueue,
            completedCellIds,
          );
          osmRecords.push(...extraOSM);
        } catch { /* ignore */ }
      }
    }

    // 7. Fallback Gratuito de Presença Web Pública quando não houver chave Google Places (ou falhar)
    let webEnrichedCount = 0;
    if (placesRecords.length === 0 && osmRecords.length > 0) {
      const candidates = osmRecords.filter((r) => !r.phones?.length).slice(0, 10);
      await Promise.all(
        candidates.map(async (rec) => {
          try {
            const web = await discoverWebPresence(rec.name, city, rec.website);
            let updated = false;
            if (web.phones.length) {
              rec.phones = Array.from(new Set([...(rec.phones || []), ...web.phones]));
              updated = true;
            }
            if (web.whatsapp && !rec.whatsapp?.length) {
              rec.whatsapp = [web.whatsapp];
              updated = true;
            }
            if (web.website && !rec.website) {
              rec.website = web.website;
            }
            if (web.socials && Object.keys(web.socials).length) {
              rec.socials = { ...(rec.socials || {}), ...web.socials };
            }
            if (web.emails.length && !rec.emails?.length) {
              rec.emails = web.emails;
            }
            if (updated) webEnrichedCount++;
          } catch { /* ignore */ }
        }),
      );
    }

    // 8. Consulta BrasilAPI / Receita Federal em lote paralelo controlado para todos os CNPJs descobertos
    const fiscalRecords: RawRecord[] = [];
    const cnpjs = Array.from(
      new Set([...osmRecords, ...placesRecords].map((r) => r.cnpj).filter(Boolean)),
    );
    if (cnpjs.length > 0) {
      try {
        const batchFiscal = await lookupCnpjBatch(cnpjs as string[], 100, 3);
        for (const f of batchFiscal) {
          fiscalRecords.push({
            source: "receita",
            name: f.nomeFantasia || f.razaoSocial || f.cnpj,
            cnpj: f.cnpj,
            fiscal: f,
          });
        }
      } catch (err) {
        console.warn("[Discovery] Erro ao consultar lote de CNPJs:", err);
      }
    }

    // 9. Log obrigatório no console do servidor
    console.log(
      `[Discovery] Busca "${keywords.slice(0, 2).join(", ")}" em ${city}${neighborhood ? ` (${neighborhood})` : ""}: OSM=${osmRecords.length}, Nominatim=${nominatimRecords.length}, GooglePlaces=${placesRecords.length}, WebPresenca=${webEnrichedCount}, BrasilAPI=${fiscalRecords.length} (GoogleKeyAtiva: ${Boolean(resolvedGoogleKey)})`,
    );

    // 10. Filtragem por polígono (se desenhado ou limite administrativo) e fusão com deduplicação, identidade de redes e diversidade
    const allRaw = [
      ...osmRecords,
      ...nominatimRecords,
      ...placesRecords,
      ...fiscalRecords,
      ...serperRecords,
      ...firecrawlRecords,
    ].filter(
      (r) =>
        !poly || r.lat == null || r.lng == null || pointInPolygon({ lat: r.lat, lng: r.lng }, poly),
    );

    const merged = mergeRecords(allRaw);
    let leads = merged.map((l) =>
      calculateLeadScores(l, keywords, niche.relatedCategories || [], niche.cnaes || []),
    );

    // Enriquecimento estruturado inicial ou cálculo de completude para todos os leads encontrados
    if (data.enrich && leads.length > 0) {
      try {
        leads = await enrichLeadsBatch(leads, {
          concurrency: 3,
          delayMs: 200,
          googleKey: resolvedGoogleKey,
        });
      } catch (err) {
        console.warn("[Discovery] Erro no enriquecimento em lote durante busca:", err);
      }
    } else {
      leads = leads.map((l) => {
        const completeness = calculateCompleteness(l);
        const contactChannels = buildContactChannels(l);
        const qualityStatus = buildFieldProvenance(l);
        return {
          ...l,
          completeness,
          contactChannels,
          qualityStatus,
        };
      });
    }

    leads = leads.slice(0, 300);

    // 11. Agregação do cursor para continuidade da varredura
    const nextPending = [...(placesRecords.pendingCells || []), ...(osmRecords.pendingCells || [])];
    const pendingMap = new Map<string, Cell>();
    for (const c of nextPending) {
      if (!pendingMap.has(c.id)) pendingMap.set(c.id, c);
    }
    const nextCompleted = Array.from(
      new Set([
        ...(completedCellIds || []),
        ...(placesRecords.completedCellIds || []),
        ...(osmRecords.completedCellIds || []),
      ]),
    );

    const duplicatesIgnored = Math.max(0, allRaw.length - leads.length);

    return {
      leads,
      terms: keywords,
      relatedCategories: niche.relatedCategories || [],
      cnaes: niche.cnaes || [],
      stats: {
        cells: (placesRecords.cellsSearched || 0) + (osmRecords.cellsSearched || 0) || 4,
        cellsPending: pendingMap.size,
        cellsCompleted: nextCompleted.length,
        truncated: Boolean(placesRecords.truncated || osmRecords.truncated),
        raw: allRaw.length,
        unique: leads.length,
        duplicatesIgnored,
        sources: {
          googlePlaces: placesRecords.length,
          osm: osmRecords.length,
          web: webEnrichedCount,
          receita: fiscalRecords.length,
          serper: serperRecords.length,
          firecrawl: firecrawlRecords.length,
          nominatim: nominatimRecords.length,
        },
        hasGoogleKey: Boolean(resolvedGoogleKey),
        paidUsed: Boolean(serperRecords.length || firecrawlRecords.length),
        serperCredits: serperCredits ?? null,
        serperCreditWarning: serperCreditWarning ?? null,
      },
      cursor: {
        pendingCells: Array.from(pendingMap.values()),
        completedCellIds: nextCompleted,
        hasMore: pendingMap.size > 0,
      },
      boundary: adminBoundary
        ? {
            name: adminBoundary.name,
            city: adminBoundary.city,
            state: adminBoundary.state,
            neighborhood: adminBoundary.neighborhood,
            bbox: adminBoundary.bbox,
            center: adminBoundary.center,
          }
        : undefined,
      error:
        leads.length === 0
          ? "Nenhuma empresa encontrada com os filtros informados. Tente um nicho mais amplo ou aumente o raio."
          : null,
    };
  });

const bulkInput = z.object({ text: z.string().max(60_000), city: z.string().optional() });
export const multiCityInput = z.object({
  cities: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
  state: z.string().optional(),
  niches: z.array(z.string().trim().min(1).max(80)).min(1).max(5),
  expand: z.boolean().default(true),
  enrich: z.boolean().default(false),
  googlePlacesKey: z.string().optional(),
});

export const discoverMultiArea = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => multiCityInput.parse(input))
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      leads: MasterLead[];
      perCity: { city: string; count: number; error: string | null }[];
      totalRaw: number;
      totalUnique: number;
      duplicatesIgnored: number;
    }> => {
      const perCity: { city: string; count: number; error: string | null }[] = [];
      const allLeads: MasterLead[] = [];
      const seen = new Set<string>();

      // Concorrência controlada (máx 3 cidades em paralelo)
      const concurrency = 3;
      const queue = [...data.cities];
      async function worker() {
        while (queue.length) {
          const city = queue.shift();
          if (!city) break;
          try {
            const r = await discoverArea({
              data: {
                niches: data.niches,
                expand: data.expand,
                mode: "city",
                city,
                state: data.state,
                area: { type: "city", city, state: data.state },
                enrich: data.enrich,
                googlePlacesKey: data.googlePlacesKey,
              },
            });
            const cityLeads = (r.leads ?? []) as MasterLead[];
            let added = 0;
            for (const l of cityLeads) {
              if (!seen.has(l.key)) {
                seen.add(l.key);
                allLeads.push(l);
                added++;
              }
            }
            perCity.push({ city, count: added, error: r.error ?? null });
          } catch (e) {
            perCity.push({ city, count: 0, error: e instanceof Error ? e.message : "falha" });
          }
        }
      }
      await Promise.allSettled(
        Array.from({ length: Math.min(concurrency, data.cities.length) }, () => worker()),
      );

      return {
        leads: allLeads,
        perCity,
        totalRaw: allLeads.length + perCity.reduce((a, c) => a + (c.count === 0 ? 0 : 0), 0),
        totalUnique: allLeads.length,
        duplicatesIgnored: perCity.reduce((a, c) => a + c.count, 0) - allLeads.length,
      };
    },
  );
export const discoverBulk = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ text: z.string().max(60_000), city: z.string().optional() }).parse(input),
  )
  .handler(
    async ({
      data,
    }): Promise<{ leads: MasterLead[]; pendingNames: string[]; error: string | null }> => {
      const entries = parseBulkList(data.text, 60);
      const recs: RawRecord[] = [];
      const pendingNames: string[] = [];

      await Promise.all(
        entries.map(async (e) => {
          if (e.kind === "cnpj") {
            const f = await lookupCnpj(e.raw);
            if (f)
              recs.push({
                source: "receita",
                name: f.nomeFantasia || f.razaoSocial || e.raw,
                cnpj: f.cnpj,
                fiscal: f,
              });
          } else if (e.kind === "domain") {
            const { record, diagnosis } = await crawlSite(e.raw);
            recs.push({
              ...(record as RawRecord),
              source: "site",
              name: e.raw
                .replace(/^https?:\/\//, "")
                .replace(/^www\./, "")
                .split("/")[0]!,
              website: record.website ?? e.raw,
              siteDiagnosis: diagnosis,
            });
            if (record.cnpj) {
              const f = await lookupCnpj(record.cnpj);
              if (f)
                recs.push({
                  source: "receita",
                  name: f.nomeFantasia || f.razaoSocial || e.raw,
                  cnpj: f.cnpj,
                  fiscal: f,
                  website: record.website,
                });
            }
          } else {
            // Busca síncrona direta do nome em vez de aguardar worker offline
            try {
              const nom = await searchNominatim(e.raw, data.city, undefined, 3);
              if (nom.length > 0) recs.push(...nom);
              else pendingNames.push(e.raw);
            } catch {
              pendingNames.push(e.raw);
            }
          }
        }),
      );

      return {
        leads: mergeRecords(recs).sort((a, b) => b.score - a.score),
        pendingNames,
        error: null,
      };
    },
  );

/** Enriquecimento estruturado para um único lead (com crawler multi-rotas, CNPJ independente, proveniência e completude) */
const enrichSingleInput = z.object({
  key: z.string(),
  lead: z.any().optional(),
  name: z.string().optional(),
  brandName: z.string().optional(),
  category: z.string().optional(),
  displayName: z.string().optional(),
  website: z.string().optional(),
  cnpj: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  address: z.string().optional(),
  cep: z.string().optional(),
  forceRefresh: z.boolean().optional(),
});

export const enrichLeadSingle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => enrichSingleInput.parse(input))
  .handler(async ({ context, data }) => {
    const resolvedGoogleKey = await resolveGoogleKey(context);

    const leadMock: MasterLead = {
      key: data.key,
      name: data.name || data.brandName || data.displayName || "Empresa",
      brandName: data.brandName,
      displayName: data.displayName,
      category: data.category,
      website: data.website,
      cnpj: data.cnpj,
      city: data.city,
      state: data.state,
      address: data.address,
      cep: data.cep,
      sources: ["site"],
      fieldSources: {},
      phones: [],
      emails: [],
      socials: {},
      reviews: [],
      categories: [],
      score: 50,
      triggers: [],
    };

    const baseLead: MasterLead = { ...leadMock, ...(data.lead ?? {}) };

    const enriched = await enrichSingleLead(baseLead, {
      forceRefresh: data.forceRefresh ?? true,
      googleKey: resolvedGoogleKey,
    });

    const mergeResult = mergeSingleLeadUpdate(baseLead, enriched, {
      now: new Date().toISOString(),
    });
    const updated = mergeResult.fieldsComplemented > 0 || mergeResult.newContactsCount > 0;

    return {
      lead: enriched,
      updated,
      fieldsComplemented: mergeResult.fieldsComplemented,
      newContactsCount: mergeResult.newContactsCount,
      conflicts: mergeResult.hasConflict ? 1 : 0,
      fiscal: enriched.fiscal,
      siteDiagnosis: enriched.siteDiagnosis,
      phones: enriched.phones.map((p) => p.e164 || p.raw),
      whatsapp:
        enriched.phones.find((p) => p.whatsappLikely)?.e164 ||
        enriched.contactChannels?.whatsapp ||
        null,
      email: enriched.emails[0]?.value || enriched.contactChannels?.commercialEmail || null,
      socials: enriched.socials || {},
      qsa: enriched.fiscal?.socios?.[0]
        ? `${enriched.fiscal.socios[0].nome} (${enriched.fiscal.socios[0].qualificacao || "Sócio"})`
        : null,
      completeness: enriched.completeness,
      contactChannels: enriched.contactChannels,
      qualityStatus: enriched.qualityStatus,
      error: null,
    };
  });

/** Enriquecimento em lote estruturado para todas as empresas encontradas */
const enrichBatchInput = z.object({
  leads: z.array(z.any()).min(1).max(300),
  forceRefresh: z.boolean().default(false),
  googlePlacesKey: z.string().optional(),
});

export const enrichDiscoveredLeadsBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => enrichBatchInput.parse(input))
  .handler(async ({ context, data }) => {
    const resolvedGoogleKey = await resolveGoogleKey(context, data.googlePlacesKey);

    let cnpjsDiscovered = 0;
    let whatsappsDiscovered = 0;
    let sitesCrawled = 0;

    const enrichedLeads = await enrichLeadsBatch(data.leads as MasterLead[], {
      concurrency: 3,
      delayMs: 200,
      forceRefresh: data.forceRefresh,
      googleKey: resolvedGoogleKey,
      onProgress: (p) => {
        cnpjsDiscovered = p.cnpjsDiscovered;
        whatsappsDiscovered = p.whatsappsDiscovered;
        sitesCrawled = p.sitesCrawled;
      },
    });

    return {
      leads: enrichedLeads,
      total: enrichedLeads.length,
      cnpjsDiscovered,
      whatsappsDiscovered,
      sitesCrawled,
      error: null,
    };
  });

/** Atualização inteligente da pesquisa: modo dados rápidos ou redescoberta completa */
const updateSearchInput = z.object({
  mode: z.enum(["data_only", "full_discovery"]),
  existingLeads: z.array(z.any()).min(1).max(500),
  searchParams: areaInput.optional(),
});

export const updateDiscoveredSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => updateSearchInput.parse(input))
  .handler(
    async ({
      context,
      data,
    }): Promise<{ leads: MasterLead[]; report: UpdateReport; error: string | null }> => {
      const existing = data.existingLeads as MasterLead[];
      const now = new Date().toISOString();

      if (data.mode === "data_only") {
        let complementedFieldsCount = 0;
        let newContactsCount = 0;
        let updatedLeadsCount = 0;
        let unchangedLeadsCount = 0;
        let conflictsCount = 0;
        const updatedNames: string[] = [];
        const conflictNames: string[] = [];

        // Reenriquece as empresas existentes em lote controlado
        const resolvedGoogleKey = await resolveGoogleKey(context);
        const freshlyEnriched = await enrichLeadsBatch(existing, {
          concurrency: 3,
          delayMs: 200,
          forceRefresh: true,
          googleKey: resolvedGoogleKey,
        });

        const mergedLeads = existing.map((ex, idx) => {
          const fresh = freshlyEnriched[idx] || freshlyEnriched.find((f) => f.key === ex.key);
          if (!fresh) {
            unchangedLeadsCount++;
            return ex;
          }

          const {
            updatedLead,
            fieldsComplemented,
            newContactsCount: newContacts,
            hasConflict,
          } = mergeSingleLeadUpdate(ex, fresh, { now });

          complementedFieldsCount += fieldsComplemented;
          newContactsCount += newContacts;

          if (hasConflict) {
            conflictsCount++;
            conflictNames.push(updatedLead.name);
          }

          if (fieldsComplemented > 0 || newContacts > 0) {
            updatedLeadsCount++;
            updatedNames.push(updatedLead.name);
          } else {
            unchangedLeadsCount++;
          }

          return updatedLead;
        });

        const report: UpdateReport = {
          totalSearched: existing.length,
          newLeadsCount: 0,
          updatedLeadsCount,
          unchangedLeadsCount,
          newBranchesCount: 0,
          newContactsCount,
          complementedFieldsCount,
          duplicatesAvoided: existing.length,
          conflictsCount,
          failedQueriesCount: 0,
          mode: "data_only",
          timestamp: now,
          details: {
            newLeadNames: [],
            updatedLeadNames: updatedNames.slice(0, 10),
            conflictLeadNames: conflictNames.slice(0, 10),
          },
        };

        return { leads: mergedLeads, report, error: null };
      }

      // Modo full_discovery: Reexecuta a varredura geográfica e mescla com idempotência
      if (!data.searchParams) {
        return {
          leads: existing,
          report: {
            totalSearched: 0,
            newLeadsCount: 0,
            updatedLeadsCount: 0,
            unchangedLeadsCount: existing.length,
            newBranchesCount: 0,
            newContactsCount: 0,
            complementedFieldsCount: 0,
            duplicatesAvoided: 0,
            conflictsCount: 0,
            failedQueriesCount: 1,
            mode: "full_discovery",
            timestamp: now,
          },
          error: "Parâmetros de busca são obrigatórios para atualização completa.",
        };
      }

      try {
        const r = await discoverArea({
          data: data.searchParams,
        });

        const incoming = r.leads || [];
        const { mergedLeads, report } = smartMergeLeads(existing, incoming, {
          preserveManual: true,
          now,
        });

        return { leads: mergedLeads, report, error: null };
      } catch (err) {
        console.error("[updateDiscoveredSearch] Erro ao reexecutar busca:", err);
        return {
          leads: existing,
          report: {
            totalSearched: 0,
            newLeadsCount: 0,
            updatedLeadsCount: 0,
            unchangedLeadsCount: existing.length,
            newBranchesCount: 0,
            newContactsCount: 0,
            complementedFieldsCount: 0,
            duplicatesAvoided: 0,
            conflictsCount: 0,
            failedQueriesCount: 1,
            mode: "full_discovery",
            timestamp: now,
          },
          error: "Falha ao executar nova varredura das fontes.",
        };
      }
    },
  );

/** Atualização sob demanda de uma única empresa */
const refreshSingleInput = z.object({
  lead: z.any(),
  forceRefresh: z.boolean().default(true),
});

export const refreshSingleBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => refreshSingleInput.parse(input))
  .handler(
    async ({
      context,
      data,
    }): Promise<{
      lead: MasterLead;
      updated: boolean;
      report: Partial<UpdateReport>;
      error: string | null;
    }> => {
      try {
        const resolvedGoogleKey = await resolveGoogleKey(context);
        const res = await refreshSingleLeadData(data.lead as MasterLead, {
          forceRefresh: data.forceRefresh,
          googleKey: resolvedGoogleKey,
        });
        return { lead: res.lead, updated: res.updated, report: res.report, error: null };
      } catch (err) {
        console.error("[refreshSingleBusiness] Erro:", err);
        return {
          lead: data.lead,
          updated: false,
          report: {},
          error: "Falha ao atualizar dados desta empresa.",
        };
      }
    },
  );

/** Recupera os detalhes completos e persistidos de uma empresa no Supabase */
const getSavedBusinessInput = z.object({
  tenantId: z.string().uuid(),
  businessId: z.string().uuid().optional(),
  mergeKey: z.string().optional(),
});

export const getSavedBusinessDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => getSavedBusinessInput.parse(input))
  .handler(
    async ({ context, data }): Promise<{ lead: MasterLead | null; error: string | null }> => {
      const sb = context.supabase as any;
      const { data: ok } = await sb.rpc("is_member", { t: data.tenantId });
      if (!ok) return { lead: null, error: "Sem acesso a este tenant." };

      let query = sb.from("crm_businesses").select("*").eq("tenant_id", data.tenantId);
      if (data.businessId) {
        query = query.eq("id", data.businessId);
      } else if (data.mergeKey) {
        query = query.eq("merge_key", data.mergeKey);
      } else {
        return { lead: null, error: "businessId ou mergeKey deve ser fornecido." };
      }

      const { data: b, error: bErr } = await query.maybeSingle();
      if (bErr || !b)
        return { lead: null, error: bErr?.message || "Empresa não encontrada no banco." };

      const [contactsRes, profileRes, reviewsRes] = await Promise.all([
        sb.from("lead_contacts").select("*").eq("business_id", b.id),
        sb.from("lead_company_profiles").select("*").eq("business_id", b.id).maybeSingle(),
        sb
          .from("lead_reviews")
          .select("*")
          .eq("business_id", b.id)
          .order("reviewed_at", { ascending: false })
          .limit(20),
      ]);

      const contacts = contactsRes.data || [];
      const prof = profileRes.data || null;
      const reviews = reviewsRes.data || [];

      const phones: PhoneInfo[] = contacts
        .filter((c: any) => c.kind === "phone")
        .map((c: any) => ({
          raw: c.value,
          e164: c.value,
          type: (c.label as any) || (c.whatsapp ? "mobile" : "landline"),
          sources: (c.sources as SourceName[]) || ["crm"],
          confirmed: Boolean(c.confirmed),
          whatsappLikely: Boolean(c.whatsapp),
        }));

      const emails = contacts
        .filter((c: any) => c.kind === "email")
        .map((c: any) => ({
          value: c.value,
          sources: (c.sources as SourceName[]) || ["crm"],
        }));

      const socials: Record<string, string> = {};
      for (const c of contacts.filter((item: any) => item.kind === "social")) {
        if (c.label && c.value) socials[c.label] = c.value;
      }

      const siteDiag = prof?.site_diagnosis || {};

      const fiscal: FiscalProfile | undefined = prof
        ? {
            cnpj: prof.cnpj,
            razaoSocial: prof.razao_social,
            nomeFantasia: prof.nome_fantasia,
            situacao: prof.situacao,
            situacaoData: siteDiag.situacaoData,
            abertura: prof.abertura,
            idadeAnos: siteDiag.idadeAnos,
            porte: prof.porte,
            capitalSocial: prof.capital_social ? Number(prof.capital_social) : undefined,
            cnaePrincipal: prof.cnae_principal,
            cnaesSecundarios: prof.cnaes_secundarios || [],
            socios: prof.socios || [],
            enderecoCadastral: siteDiag.enderecoCadastral,
            isMatriz: siteDiag.isMatriz,
            tipoUnidade: siteDiag.tipoUnidade,
          }
        : undefined;

      const lead: MasterLead = {
        key: b.merge_key,
        name: b.name,
        category: b.category,
        categories: b.categories || [],
        address: b.address,
        neighborhood: b.neighborhood,
        city: b.city,
        state: b.state,
        cep: b.cep,
        lat: b.lat,
        lng: b.lng,
        website: b.website,
        rating: b.rating ? Number(b.rating) : undefined,
        reviewsCount: b.reviews_count,
        claimed: b.claimed,
        photosCount: b.photos_count,
        openingHours: b.opening_hours,
        sources: b.sources || [],
        fieldSources: b.field_sources || {},
        triggers: b.triggers || [],
        score: b.score || 0,
        phones,
        emails,
        socials,
        cnpj:
          prof?.cnpj || (b.merge_key.replace(/\D/g, "").length === 14 ? b.merge_key : undefined),
        fiscal,
        siteDiagnosis: siteDiag,
        reviews: reviews.map((r: any) => ({
          rating: r.rating,
          text: r.text,
          date: r.reviewed_at,
        })),
        completeness:
          siteDiag.completeness ||
          calculateCompleteness({
            key: b.merge_key,
            name: b.name,
            category: b.category,
            categories: b.categories,
            address: b.address,
            city: b.city,
            state: b.state,
            cep: b.cep,
            website: b.website,
            sources: b.sources,
            fieldSources: b.field_sources,
            triggers: b.triggers,
            score: b.score,
            phones,
            emails,
            socials,
            cnpj: prof?.cnpj,
            fiscal,
            siteDiagnosis: siteDiag,
          }),
        contactChannels:
          siteDiag.contactChannels ||
          buildContactChannels({
            key: b.merge_key,
            name: b.name,
            website: b.website,
            sources: b.sources,
            fieldSources: b.field_sources,
            triggers: b.triggers,
            score: b.score,
            phones,
            emails,
            socials,
            cnpj: prof?.cnpj,
            fiscal,
          }),
        qualityStatus:
          b.field_sources?.qualityStatus ||
          buildFieldProvenance({
            key: b.merge_key,
            name: b.name,
            website: b.website,
            sources: b.sources,
            fieldSources: b.field_sources,
            triggers: b.triggers,
            score: b.score,
            phones,
            emails,
            socials,
            cnpj: prof?.cnpj,
            fiscal,
          }),
        updateStatus: b.field_sources?.updateStatus || "inalterada",
        lastDiscoveredAt: b.field_sources?.lastDiscoveredAt || b.created_at,
        lastEnrichedAt: b.field_sources?.lastEnrichedAt,
        lastVerifiedAt: b.field_sources?.lastVerifiedAt || b.updated_at,
        manualOverrides: b.field_sources?.manualOverrides || {},
        conflicts: b.field_sources?.conflicts || {},
      };

      return { lead, error: null };
    },
  );

/** Salva leads descobertos no tenant (tabelas criadas por docs/sql/2026-motor-descoberta.sql). */
const saveInput = z.object({
  tenantId: z.string().uuid(),
  leads: z
    .array(z.object({ key: z.string().max(300), name: z.string().max(300) }).passthrough())
    .min(1)
    .max(200),
});
export const saveDiscoveredLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => saveInput.parse(input))
  .handler(async ({ context, data }): Promise<{ saved: number; alreadyInFunnel: number; alreadyInDiscovery: number; error: string | null }> => {
    const sb = context.supabase as any;
    const { data: ok } = await sb.rpc("is_member", { t: data.tenantId });
    if (!ok) return { saved: 0, alreadyInFunnel: 0, alreadyInDiscovery: 0, error: "Sem acesso a esta empresa." };

    // Pre-check: duplicates against main funnel (leads) and discovery (crm_businesses)
    const normPhone = (v: unknown) => String(v || "").replace(/\D/g, "").slice(-8);
    const normCnpj = (v: unknown) => String(v || "").replace(/\D/g, "");
    const normEmail = (v: unknown) => String(v || "").trim().toLowerCase();
    const normDomain = (v: unknown) => { try { const u=String(v||""); if(!u) return ""; return new URL(u.startsWith("http")?u:`https://${u}`).hostname.replace(/^www\./,"").toLowerCase(); } catch { return ""; } };

    const [{ data: funnelLeads }, { data: existingBiz }] = await Promise.all([
      sb.from("leads").select("cnpj,phone,email,company,website").eq("tenant_id", data.tenantId).limit(2000),
      sb.from("crm_businesses").select("merge_key,cnpj,website").eq("tenant_id", data.tenantId).limit(3000),
    ]);
    const fCnpjs = new Set<string>(); const fPhones = new Set<string>(); const fEmails = new Set<string>(); const fDomains = new Set<string>();
    for (const l of (funnelLeads ?? []) as any[]) {
      const c = normCnpj(l.cnpj); if (c) fCnpjs.add(c);
      const p = normPhone(l.phone); if (p.length >= 8) fPhones.add(p);
      const e = normEmail(l.email); if (e) fEmails.add(e);
      const d = normDomain(l.website); if (d) fDomains.add(d);
    }
    const bizKeys = new Set<string>();
    for (const b of (existingBiz ?? []) as any[]) { if (b.merge_key) bizKeys.add(String(b.merge_key)); }

    let saved = 0;
    let alreadyInFunnel = 0;
    let alreadyInDiscovery = 0;
    for (const raw of data.leads as unknown as MasterLead[]) {
      const rawCnpj = normCnpj((raw as any).cnpj || (raw as any).fiscal?.cnpj);
      const rawPhone = normPhone((raw as any).phones?.find((p:any)=>p.whatsappLikely)?.e164 || (raw as any).phones?.[0]?.e164);
      const rawEmail = normEmail((raw as any).emails?.[0]?.value);
      const rawDomain = normDomain((raw as any).website);
      const inFunnel = (rawCnpj && fCnpjs.has(rawCnpj)) || (rawPhone.length>=8 && fPhones.has(rawPhone)) || (rawEmail && fEmails.has(rawEmail)) || (rawDomain && fDomains.has(rawDomain));
      if (inFunnel) alreadyInFunnel++;
      if (bizKeys.has(String((raw as any).key))) alreadyInDiscovery++;
      const fieldSourcesPayload = {
        ...(raw.fieldSources ?? {}),
        qualityStatus: raw.qualityStatus ?? null,
        updateStatus: raw.updateStatus ?? null,
        lastDiscoveredAt: raw.lastDiscoveredAt ?? null,
        lastEnrichedAt: raw.lastEnrichedAt ?? null,
        lastVerifiedAt: raw.lastVerifiedAt ?? null,
        manualOverrides: raw.manualOverrides ?? null,
        conflicts: raw.conflicts ?? null,
      };

      const row = {
        tenant_id: data.tenantId,
        user_id: context.userId,
        merge_key: String(raw.key).slice(0, 300),
        name: String(raw.name).slice(0, 300),
        category: raw.category ?? null,
        categories: raw.categories ?? [],
        address: raw.address ?? null,
        neighborhood: raw.neighborhood ?? null,
        city: raw.city ?? null,
        state: raw.state ?? null,
        cep: raw.cep ?? null,
        lat: raw.lat ?? null,
        lng: raw.lng ?? null,
        website: raw.website ?? null,
        rating: raw.rating ?? null,
        reviews_count: raw.reviewsCount ?? null,
        claimed: raw.claimed ?? null,
        photos_count: raw.photosCount ?? null,
        opening_hours: raw.openingHours ?? null,
        sources: raw.sources ?? [],
        field_sources: fieldSourcesPayload,
        triggers: raw.triggers ?? [],
        score: Math.round(raw.score ?? 0),
        updated_at: new Date().toISOString(),
      };
      const { data: b, error } = await sb
        .from("crm_businesses")
        .upsert(row, { onConflict: "tenant_id,merge_key" })
        .select("id")
        .single();
      if (error || !b)
        return {
          saved,
          alreadyInFunnel,
          alreadyInDiscovery,
          error: error?.message?.includes("does not exist")
            ? "Tabelas do motor ainda n?o existem. Aplique docs/sql/2026-motor-descoberta.sql no Supabase."
            : "N?o foi poss?vel salvar.",
        };

      const rawContacts = [
        ...(raw.phones ?? []).map((p) => ({
          kind: "phone",
          value: p.e164 || p.raw,
          label: p.type || (p.whatsappLikely ? "mobile" : "landline"),
          whatsapp: Boolean(p.whatsappLikely),
          sources: p.sources || ["manual"],
          confirmed: Boolean(p.confirmed),
        })),
        ...(raw.contactChannels?.whatsapp
          ? [
              {
                kind: "phone",
                value: raw.contactChannels.whatsapp,
                label: "whatsapp",
                whatsapp: true,
                sources: ["whatsapp_link"],
                confirmed: true,
              },
            ]
          : []),
        ...(raw.emails ?? []).map((e) => ({
          kind: "email",
          value: e.value,
          label: raw.contactChannels?.supportEmail === e.value ? "atendimento" : "comercial",
          whatsapp: false,
          sources: e.sources || ["crawler"],
          confirmed: (e.sources?.length ?? 0) > 1,
        })),
        ...Object.entries(raw.socials ?? {}).map(([k, v]) => ({
          kind: "social",
          value: String(v).slice(0, 500),
          label: k,
          whatsapp: false,
          sources: ["site"],
          confirmed: false,
        })),
      ].map((c) => ({ ...c, tenant_id: data.tenantId, business_id: b.id }));

      if (rawContacts.length) {
        const contactMap = new Map<string, (typeof rawContacts)[0]>();
        for (const c of rawContacts) {
          const cKey = `${c.kind}:${c.value}`;
          if (!contactMap.has(cKey)) contactMap.set(cKey, c);
        }
        await sb
          .from("lead_contacts")
          .upsert(Array.from(contactMap.values()), { onConflict: "business_id,kind,value" });
      }

      if (raw.fiscal || raw.siteDiagnosis || raw.completeness || raw.contactChannels) {
        const f = raw.fiscal;
        const siteDiagnosisPayload = {
          ...(raw.siteDiagnosis ?? {}),
          completeness: raw.completeness ?? null,
          contactChannels: raw.contactChannels ?? null,
          qualityStatus: raw.qualityStatus ?? null,
          enderecoCadastral: f?.enderecoCadastral ?? null,
          idadeAnos: f?.idadeAnos ?? null,
          isMatriz: f?.isMatriz ?? null,
          tipoUnidade: f?.tipoUnidade ?? null,
          situacaoData: f?.situacaoData ?? null,
        };

        await sb.from("lead_company_profiles").upsert(
          {
            business_id: b.id,
            tenant_id: data.tenantId,
            cnpj: raw.cnpj ?? f?.cnpj ?? null,
            razao_social: f?.razaoSocial ?? null,
            nome_fantasia: f?.nomeFantasia ?? null,
            situacao: f?.situacao ?? null,
            abertura: f?.abertura ? f.abertura.split("T")[0] : null,
            porte: f?.porte ?? null,
            capital_social: f?.capitalSocial ?? null,
            cnae_principal: f?.cnaePrincipal ?? null,
            cnaes_secundarios: f?.cnaesSecundarios ?? [],
            socios: f?.socios ?? [],
            site_diagnosis: siteDiagnosisPayload,
          },
          { onConflict: "business_id" },
        );
      }
      if (raw.reviews?.length) {
        await sb.from("lead_reviews").delete().eq("business_id", b.id);
        await sb.from("lead_reviews").insert(
          raw.reviews.slice(0, 30).map((r) => ({
            tenant_id: data.tenantId,
            business_id: b.id,
            rating: r.rating,
            text: String(r.text).slice(0, 2000),
            reviewed_at: r.date ?? null,
          })),
        );
      }
      saved++;
    }
    return { saved, alreadyInFunnel, alreadyInDiscovery, error: null };
  });

const neighborhoodsInput = z.object({
  city: z.string().trim().min(1).max(120),
  state: z.string().trim().max(60).optional(),
  niches: z.array(z.string().trim().min(1).max(80)).min(1).max(5),
  neighborhoods: z.array(z.string().trim().min(1).max(120)).min(1).max(30),
  expand: z.boolean().default(true),
  extraTerms: z.array(z.string().trim().min(1).max(120)).max(40).optional(),
  allowPaid: z.boolean().default(false),
  enrich: z.boolean().default(false),
  googlePlacesKey: z.string().optional(),
  /** Máximo de consultas Serper (pagas) por bairro. Cada consulta = ~1 crédito. */
  maxPaidQueriesPerNeighborhood: z.number().int().min(1).max(5).default(2),
  /** Máximo de termos de busca usados por bairro em fontes gratuitas (OSM/Google). */
  maxTermsPerNeighborhood: z.number().int().min(1).max(8).default(4),
});

export const listNeighborhoodsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        city: z.string().trim().min(1).max(120),
        state: z.string().trim().max(60).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const items = await listCityNeighborhoods(data.city, data.state);
      return { neighborhoods: items, error: null as string | null };
    } catch (e) {
      return {
        neighborhoods: [] as Array<{ name: string; lat: number; lng: number }>,
        error: e instanceof Error ? e.message : "Falha ao listar bairros",
      };
    }
  });

export const discoverByNeighborhoods = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => neighborhoodsInput.parse(input))
  .handler(
    async ({
      data,
      context,
    }): Promise<
      DiscoverAreaResult & {
        perNeighborhood: Array<{
          neighborhood: string;
          count: number;
          raw: number;
          error: string | null;
          serperCalls?: number;
        }>;
      }
    > => {
      const niche = data.expand
        ? expandNiches(data.niches)
        : {
            label: data.niches.join(", "),
            synonyms: data.niches,
            osm: [] as string[],
            relatedCategories: [] as string[],
            cnaes: [] as string[],
          };
      const keywords = Array.from(
        new Set([...data.niches, ...niche.synonyms, ...(data.extraTerms ?? []).slice(0, 16)]),
      );

      // Bairros × Termos: fan-out de termos para maximizar volume real
      const baseTerms = Array.from(
        new Set(
          [...data.niches, ...(niche.synonyms || []), ...(data.extraTerms || [])]
            .map((t) => String(t).trim())
            .filter(Boolean),
        ),
      );
      const freeTerms = baseTerms.slice(0, Math.max(1, data.maxTermsPerNeighborhood || 4));
      const paidTerms = baseTerms.slice(0, Math.max(1, data.maxPaidQueriesPerNeighborhood || 2));
      const estimatedSerperCalls = data.allowPaid ? paidTerms.length * data.neighborhoods.length : 0;

      // Resolve Google key once
      let resolvedGoogleKey =
        data.googlePlacesKey?.trim() ||
        process.env.GOOGLE_PLACES_API_KEY ||
        process.env.VITE_GOOGLE_PLACES_API_KEY ||
        process.env.GOOGLE_MAPS_API_KEY ||
        "";
      if (!resolvedGoogleKey && context?.supabase && context?.userId) {
        try {
          const { data: conn } = await (context.supabase as any)
            .from("b2b_connections")
            .select("key_ciphertext")
            .eq("user_id", context.userId)
            .eq("provider", "google_places")
            .maybeSingle();
          if (conn?.key_ciphertext) resolvedGoogleKey = safeDecryptKey(conn.key_ciphertext);
        } catch { /* ignore */ }
      }

      let serperKey = "";
      let firecrawlKey = "";
      let serperCredits: number | null = null;
      let serperCreditWarning: string | null = null;
      if (data.allowPaid) {
        serperKey = await resolveOptionalPaidKey(context, "serper");
        firecrawlKey = await resolveOptionalPaidKey(context, "firecrawl");
        if (serperKey) {
          try {
            const { getSerperAccount } = await import("./discovery/paid-providers.server");
            const account = await getSerperAccount(serperKey);
            if (account.ok && typeof account.credits === "number") {
              serperCredits = account.credits;
              if (account.credits <= 0)
                serperCreditWarning =
                  "Sua chave Serper está sem créditos. Recarregue em serper.dev.";
              else if (account.credits < estimatedSerperCalls)
                serperCreditWarning = `Créditos Serper (${account.credits}) podem ser insuficientes para ${estimatedSerperCalls} chamadas estimadas (${data.neighborhoods.length} bairros × ${paidTerms.length} termo(s)).`;
              else if (account.credits <= Math.max(20, estimatedSerperCalls))
                serperCreditWarning = `Créditos Serper: ${account.credits} restantes. Esta busca pode usar até ~${estimatedSerperCalls} chamada(s).`;
            } else if (!account.ok) {
              serperCreditWarning = account.error || "N?o foi poss?vel verificar saldo Serper.";
            }
          } catch { /* ignore */ }
        }
      }

      const allRaw: any[] = [];
      const perNeighborhood: Array<{
        neighborhood: string;
        count: number;
        raw: number;
        error: string | null;
        serperCalls?: number;
      }> = [];
      const concurrency = 3;
      const queue = [...data.neighborhoods];
      let serperCalls = 0;
      let serperStoppedByCredits = false;

      async function worker() {
        while (queue.length) {
          const neighborhood = queue.shift();
          if (!neighborhood) break;
          let localSerperCalls = 0;
          try {
            const boundary = await getAdministrativeBoundary(data.city, data.state, neighborhood);
            const bbox =
              boundary?.bbox ||
              bboxFromCircle(
                boundary?.center || CITIES_COORDS[data.city] || { lat: -30.0346, lng: -51.2177 },
                2.5,
              );
            const center = boundary?.center || {
              lat: (bbox.latMin + bbox.latMax) / 2,
              lng: (bbox.lngMin + bbox.lngMax) / 2,
            };

            const localRaw: any[] = [];
            const pushLocal = (r: any) => {
              r.neighborhood = r.neighborhood || neighborhood;
              if (!r.city) r.city = data.city;
              localRaw.push(r);
            };

            // Fontes gratuitas e pagas em paralelo (cada uma já é limitada internamente)
            const sourceJobs: Promise<void>[] = [];

            // OSM - usa todos os termos gratuitos (searchAllOSM já aceita keywords)
            sourceJobs.push((async () => {
              try {
                const osm = await searchAllOSM(bbox, niche.osm, freeTerms, data.city, 180);
                for (const r of osm) pushLocal(r);
              } catch { /* ignore */ }
            })());

            // Nominatim - complemento textual gratuito (1 consulta por bairro)
            sourceJobs.push((async () => {
              try {
                const q = `${(freeTerms[0] || data.niches[0] || "").trim()} ${neighborhood}`.trim();
                if (q) {
                  const nom = await searchNominatim(q, data.city, bbox, 30);
                  for (const r of nom) pushLocal(r);
                }
              } catch { /* ignore */ }
            })());

            // Google Places - quadrantes com termos
            if (resolvedGoogleKey) {
              sourceJobs.push((async () => {
                try {
                  const places = await searchGooglePlacesMultiQuadrant(
                    bbox,
                    freeTerms,
                    data.city,
                    resolvedGoogleKey,
                    180,
                  );
                  for (const r of places) pushLocal(r);
                } catch { /* ignore */ }
              })());
            }

            // Serper Maps - fan-out por termo (cada chamada = ~1 crédito). Principal alavanca de volume.
            if (
              data.allowPaid &&
              serperKey &&
              !serperStoppedByCredits &&
              !(serperCreditWarning && /sem cr?ditos/i.test(serperCreditWarning))
            ) {
              sourceJobs.push((async () => {
                try {
                  const { searchSerperMaps } = await import("./discovery/paid-providers.server");
                  for (const term of paidTerms) {
                    if (serperStoppedByCredits) break;
                    if (typeof serperCredits === "number" && serperCredits - serperCalls <= 0) {
                      serperStoppedByCredits = true;
                      serperCreditWarning = "Créditos Serper esgotados durante a busca. Recarregue em serper.dev para continuar.";
                      break;
                    }
                    const q = `${term} em ${neighborhood}, ${data.city}${data.state ? `, ${data.state}` : ""}`.slice(0, 200);
                    const maps = await searchSerperMaps(q, serperKey, data.city, {
                      lat: center.lat,
                      lng: center.lng,
                      zoom: 14,
                      limit: 20,
                    });
                    serperCalls++;
                    localSerperCalls++;
                    for (const r of maps) pushLocal(r);
                    // pequena folga para evitar burst
                    if (paidTerms.length > 1) await new Promise((r) => setTimeout(r, 120));
                  }
                } catch { /* ignore */ }
              })());
            }

            await Promise.allSettled(sourceJobs);

            // Firecrawl leve em sites sem contato (limitado para não estourar tempo)
            if (data.allowPaid && firecrawlKey && localRaw.length > 0) {
              try {
                const { scrapeWithFirecrawl } = await import("./discovery/paid-providers.server");
                const urls = [
                  ...new Set(
                    localRaw
                      .map((r) => r.website)
                      .filter((u): u is string => typeof u === "string" && !!u),
                  ),
                ].slice(0, 3);
                for (const url of urls) {
                  const scraped = await scrapeWithFirecrawl(url, firecrawlKey);
                  if (scraped) {
                    const owner = localRaw.find((r) => r.website === url);
                    localRaw.push({
                      ...scraped.record,
                      name: owner?.name ?? new URL(url).hostname,
                      city: data.city,
                      neighborhood,
                      siteDiagnosis: scraped.diagnosis,
                    });
                  }
                }
              } catch { /* ignore */ }
            }

            // filtro leve por bbox/polígono do bairro (mantém registros sem coords)
            const filtered = localRaw.filter((r) => {
              if (r.lat == null || r.lng == null) return true;
              if (boundary?.polygon?.length)
                return pointInPolygon({ lat: r.lat, lng: r.lng }, boundary.polygon);
              return (
                r.lat >= bbox.latMin &&
                r.lat <= bbox.latMax &&
                r.lng >= bbox.lngMin &&
                r.lng <= bbox.lngMax
              );
            });

            allRaw.push(...filtered);
            perNeighborhood.push({
              neighborhood,
              count: filtered.length,
              raw: localRaw.length,
              error: null,
              serperCalls: localSerperCalls,
            });
          } catch (e) {
            perNeighborhood.push({
              neighborhood,
              count: 0,
              raw: 0,
              error: e instanceof Error ? e.message : "falha",
              serperCalls: localSerperCalls,
            });
          }
        }
      }

      await Promise.allSettled(
        Array.from({ length: Math.min(concurrency, queue.length || 1) }, () => worker()),
      );

      // merge + dedupe
      const merged = mergeRecords(allRaw);
      let leads = dedupeLeads(merged);
      leads = identifyEnterpriseNetworks(leads);
      leads = diversifyLeads(leads);
      leads = leads.map((l) => {
        try {
          calculateLeadScores(l, keywords, niche.relatedCategories || [], niche.cnaes || []);
        } catch { /* ignore */ }
        const completeness = calculateCompleteness(l);
        const contactChannels = buildContactChannels(l);
        const qualityStatus = buildFieldProvenance(l);
        return { ...l, completeness, contactChannels, qualityStatus };
      });
      leads.sort((a, b) => (b.relevanceScore ?? b.score ?? 0) - (a.relevanceScore ?? a.score ?? 0));

      // enriquecimento web gratuito para leads sem contato (aumenta contatos reais)
      const noContact = leads.filter(
        (l) => !l.phones?.length && !l.emails?.length && !l.socials?.whatsapp,
      ).slice(0, 25);
      if (noContact.length) {
        await Promise.allSettled(
          noContact.map(async (l) => {
            try {
              const web = await discoverWebPresence(l.name, data.city, l.website);
              if (web.phones?.length) {
                const mergedPhones = mergePhones([
                  ...l.phones.map((p) => ({ raw: p.e164 || p.national, source: p.sources[0] || ("site" as const) })),
                  ...web.phones.map((raw) => ({ raw, source: "site" as const })),
                ]);
                l.phones = mergedPhones as any;
              }
              if (web.whatsapp && !l.socials?.whatsapp) l.socials = { ...(l.socials || {}), whatsapp: web.whatsapp };
              if (web.website && !l.website) l.website = web.website;
              if (web.emails?.length && !l.emails?.length) l.emails = web.emails.map((value) => ({ value, sources: ["site" as const] }));
              if (web.socials && Object.keys(web.socials).length) l.socials = { ...(l.socials || {}), ...web.socials };
            } catch { /* ignore */ }
          }),
        );
      }

      if (data.enrich) {
        try {
          const batch = await enrichLeadsBatch(leads.slice(0, 60), {
            googlePlacesKey: resolvedGoogleKey || undefined,
          });
          const byKey = new Map(batch.leads.map((l) => [l.key, l]));
          leads = leads.map((l) => byKey.get(l.key) || l);
        } catch { /* ignore */ }
      } else {
        leads = leads.map((l) => {
          const completeness = calculateCompleteness(l);
          const contactChannels = buildContactChannels(l);
          const qualityStatus = buildFieldProvenance(l);
          return { ...l, completeness, contactChannels, qualityStatus };
        });
      }

      const withContact = leads.filter(
        (l) => (l.phones?.length || 0) > 0 || (l.emails?.length || 0) > 0 || !!l.website,
      ).length;

      return {
        leads,
        terms: keywords,
        relatedCategories: niche.relatedCategories || [],
        cnaes: niche.cnaes || [],
        stats: {
          cells: data.neighborhoods.length,
          cellsPending: 0,
          cellsCompleted: data.neighborhoods.length,
          truncated: false,
          raw: allRaw.length,
          unique: leads.length,
          duplicatesIgnored: Math.max(0, allRaw.length - leads.length),
          sources: {
            googlePlaces: allRaw.filter((r) => r.source === "google_maps").length,
            osm: allRaw.filter((r) => r.source === "osm").length,
            nominatim: allRaw.filter((r) => r.source === "nominatim").length,
            web: allRaw.filter((r) => r.source === "site").length,
            receita: allRaw.filter((r) => r.source === "receita").length,
            serper: allRaw.filter((r) => r.source === "serper").length,
            firecrawl: allRaw.filter((r) => r.source === "firecrawl").length,
          },
          hasGoogleKey: Boolean(resolvedGoogleKey),
          paidUsed: Boolean(allRaw.some((r) => r.source === "serper" || r.source === "firecrawl")),
          serperCredits,
          serperCreditWarning: serperCreditWarning
            ? `${serperCreditWarning} Chamadas Serper: ${serperCalls}/${estimatedSerperCalls}. Leads com contato: ${withContact}/${leads.length}.`
            : serperCalls > 0
              ? `Chamadas Serper: ${serperCalls}/${estimatedSerperCalls} (${paidTerms.length} termo(s) × ${data.neighborhoods.length} bairro(s)). Leads com contato: ${withContact}/${leads.length}.`
              : `Busca concluída sem Serper. Leads com contato: ${withContact}/${leads.length}.`,
          termsUsed: freeTerms,
          neighborhoodsSearched: data.neighborhoods.length,
          estimatedSerperCalls,
        },
        perNeighborhood: perNeighborhood.sort((a, b) => b.count - a.count),
        error:
          leads.length === 0
            ? "Nenhuma empresa encontrada nos bairros selecionados. Tente adicionar bairros, ampliar termos ou ativar provedor pago."
            : null,
      };
    },
  );


// ??? Lookalike: sugerir busca com base em clientes ganhos ?????????????????????
export const suggestLookalikeSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ tenantId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const sb = context.supabase as any;
    const { data: ok } = await sb.rpc("is_member", { t: data.tenantId });
    if (!ok) return { error: "Sem acesso a esta empresa.", suggestions: null };

    const { data: wonLeads } = await sb
      .from("leads")
      .select("id,stage,contacts(name,company,cnpj,phone,email)")
      .eq("tenant_id", data.tenantId)
      .eq("stage", "ganho")
      .limit(200);

    const won = (wonLeads ?? []) as any[];
    if (!won.length) return { error: null, suggestions: { niches: [], cities: [], terms: [], basedOn: 0 } };

    const cnpjs = won.map((l) => String(l.contacts?.cnpj || "").replace(/\D/g, "")).filter((c) => c.length === 14);
    const companies = won.map((l) => String(l.contacts?.company || l.contacts?.name || "").trim()).filter(Boolean);

    // Pull enrichment/profile data from discovery tables when available
    let profiles: any[] = [];
    if (cnpjs.length) {
      const { data } = await sb
        .from("lead_company_profiles")
        .select("cnpj,cnae_principal,cnaes_secundarios,razao_social,nome_fantasia,endereco_cadastral")
        .eq("tenant_id", data.tenantId)
        .in("cnpj", cnpjs.slice(0, 100));
      profiles = (data ?? []) as any[];
    }

    const { data: biz } = await sb
      .from("crm_businesses")
      .select("category,categories,city,state,cnpj,name")
      .eq("tenant_id", data.tenantId)
      .in("cnpj", cnpjs.length ? cnpjs.slice(0, 100) : ["__none__"])
      .limit(200);
    const bizRows = (biz ?? []) as any[];

    const nicheCounts = new Map<string, number>();
    const cityCounts = new Map<string, number>();
    const add = (map: Map<string, number>, k: string, w = 1) => { const key = k.trim(); if (!key) return; map.set(key, (map.get(key) ?? 0) + w); };

    for (const p of profiles) {
      const desc = p.cnae_principal?.description || p.cnae_principal?.text || "";
      if (desc) add(nicheCounts, desc, 3);
      for (const s of (p.cnaes_secundarios ?? [])) { const d = s?.description || s?.text; if (d) add(nicheCounts, d, 1); }
    }
    for (const b of bizRows) {
      if (b.category) add(nicheCounts, String(b.category), 2);
      for (const c of (b.categories ?? [])) add(nicheCounts, String(c), 1);
      if (b.city) add(cityCounts, String(b.city), 1);
    }

    // Fallback: mine company names for keywords
    const stop = new Set(["ltda","eireli","me","epp","s/a","sa","comercio","servicos","de","da","do","dos","das","e","-","brasil"]);
    for (const name of companies) {
      for (const tok of name.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/)) {
        if (tok.length >= 4 && !stop.has(tok)) add(nicheCounts, tok, 1);
      }
    }

    const topNiches = [...nicheCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([k])=>k);
    const topCities = [...cityCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([k])=>k);
    const terms = topNiches.slice(0,5);
    const reasons = [
      won.length ? `${won.length} cliente(s) ganho(s) analisados` : null,
      topNiches[0] ? `Nicho recorrente: ${topNiches[0]}` : null,
      topCities[0] ? `Cidade recorrente: ${topCities[0]}` : null,
      profiles.length ? `${profiles.length} perfil(is) com CNAE usados` : null,
    ].filter(Boolean) as string[];

    return {
      error: null,
      suggestions: {
        niches: topNiches,
        cities: topCities,
        terms,
        basedOn: won.length,
        reasons,
      },
    };
  });


// ??? Saved searches (DB-backed, fallback handled in UI) ??????????????????????
const b2bSavedSearchSchema = z.object({
  tenantId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  params: z.record(z.any()).default({}),
  shared: z.boolean().default(false),
  lastRunAt: z.string().optional().nullable(),
  lastResultCount: z.number().int().min(0).optional().nullable(),
  lastNewCount: z.number().int().min(0).optional().nullable(),
});

export const listB2BSavedSearches = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ tenantId: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    const sb = context.supabase as any;
    const { data: ok } = await sb.rpc("is_member", { t: data.tenantId });
    if (!ok) return { error: "Sem acesso a esta empresa.", searches: [] as any[] };
    const { data: rows, error } = await sb
      .from("b2b_saved_searches")
      .select("*")
      .eq("tenant_id", data.tenantId)
      .order("updated_at", { ascending: false })
      .limit(50);
    if (error) return { error: error.message?.includes("does not exist") ? "migration_missing" : "N?o foi poss?vel listar pesquisas salvas.", searches: [] as any[] };
    return { error: null, searches: rows ?? [] };
  });

export const saveB2BSavedSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => b2bSavedSearchSchema.parse(input))
  .handler(async ({ context, data }) => {
    const sb = context.supabase as any;
    const { data: ok } = await sb.rpc("is_member", { t: data.tenantId });
    if (!ok) return { error: "Sem acesso a esta empresa.", search: null as any };
    const row = {
      tenant_id: data.tenantId,
      user_id: context.userId,
      name: data.name,
      params: data.params ?? {},
      shared: !!data.shared,
      last_run_at: data.lastRunAt ?? null,
      last_result_count: data.lastResultCount ?? null,
      last_new_count: data.lastNewCount ?? null,
      updated_at: new Date().toISOString(),
    };
    const { data: s, error } = await sb.from("b2b_saved_searches").insert(row).select("*").single();
    if (error) return { error: error.message?.includes("does not exist") ? "migration_missing" : "N?o foi poss?vel salvar pesquisa.", search: null as any };
    return { error: null, search: s };
  });

export const updateB2BSavedSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ tenantId: z.string().uuid(), id: z.string().uuid(), patch: z.record(z.any()) }).parse(input))
  .handler(async ({ context, data }) => {
    const sb = context.supabase as any;
    const { data: ok } = await sb.rpc("is_member", { t: data.tenantId });
    if (!ok) return { error: "Sem acesso a esta empresa." };
    const patch = { ...data.patch, updated_at: new Date().toISOString() };
    delete (patch as any).tenant_id; delete (patch as any).user_id; delete (patch as any).id;
    const { error } = await sb.from("b2b_saved_searches").update(patch).eq("id", data.id).eq("tenant_id", data.tenantId);
    if (error) return { error: error.message?.includes("does not exist") ? "migration_missing" : "N?o foi poss?vel atualizar pesquisa." };
    return { error: null };
  });

export const deleteB2BSavedSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ tenantId: z.string().uuid(), id: z.string().uuid() }).parse(input))
  .handler(async ({ context, data }) => {
    const sb = context.supabase as any;
    const { data: ok } = await sb.rpc("is_member", { t: data.tenantId });
    if (!ok) return { error: "Sem acesso a esta empresa." };
    const { error } = await sb.from("b2b_saved_searches").delete().eq("id", data.id).eq("tenant_id", data.tenantId);
    if (error) return { error: error.message?.includes("does not exist") ? "migration_missing" : "N?o foi poss?vel excluir pesquisa." };
    return { error: null };
  });


// ??? Import discovered leads to CRM funnel with report ????????????????????????
export const importDiscoveredToCrm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    tenantId: z.string().uuid(),
    leads: z.array(z.object({ key: z.string().max(300), name: z.string().max(300) }).passthrough()).min(1).max(100),
  }).parse(input))
  .handler(async ({ context, data }) => {
    const sb = context.supabase as any;
    const { data: ok } = await sb.rpc("is_member", { t: data.tenantId });
    if (!ok) return { error: "Sem acesso a esta empresa.", report: null as any };

    const normPhone = (v: unknown) => String(v || "").replace(/\D/g, "").slice(-8);
    const normCnpj = (v: unknown) => String(v || "").replace(/\D/g, "");
    const normEmail = (v: unknown) => String(v || "").trim().toLowerCase();
    const normDomain = (v: unknown) => { try { const u=String(v||""); if(!u) return ""; return new URL(u.startsWith("http")?u:`https://${u}`).hostname.replace(/^www\./,"").toLowerCase(); } catch { return ""; } };
    const isLostStage = (s: unknown) => /perd|desqualif|lost|disqual/i.test(String(s || ""));

    const { data: existing } = await sb.from("leads").select("id,cnpj,phone,email,stage,contacts(company,cnpj,phone,email)").eq("tenant_id", data.tenantId).limit(3000);
    const existingCnpjs = new Set<string>(); const existingPhones = new Set<string>(); const existingEmails = new Set<string>();
    const lostCnpjs = new Set<string>(); const lostPhones = new Set<string>(); const lostEmails = new Set<string>();
    for (const l of (existing ?? []) as any[]) {
      const c = normCnpj(l.cnpj || l.contacts?.cnpj);
      const p = normPhone(l.phone || l.contacts?.phone);
      const e = normEmail(l.email || l.contacts?.email);
      const lost = isLostStage(l.stage);
      if (c) (lost ? lostCnpjs : existingCnpjs).add(c);
      if (p.length >= 8) (lost ? lostPhones : existingPhones).add(p);
      if (e) (lost ? lostEmails : existingEmails).add(e);
    }

    const results: Array<{ key: string; name: string; status: "criado"|"ignorado"|"suprimido"|"erro"; reason: string }> = [];
    let created = 0, ignored = 0, suppressed = 0, errors = 0;

    for (const raw of data.leads as any[]) {
      const name = String(raw.name || "").slice(0, 300);
      const key = String(raw.key || name);
      const cnpj = normCnpj(raw.cnpj || raw.fiscal?.cnpj);
      const phoneObj = (raw.phones || []).find((p: any) => p.whatsappLikely) || (raw.phones || [])[0];
      const phone = String(phoneObj?.e164 || "");
      const phoneNorm = normPhone(phone);
      const email = normEmail(raw.emails?.[0]?.value);
      const domain = normDomain(raw.website);

      if ((cnpj && lostCnpjs.has(cnpj)) || (phoneNorm.length>=8 && lostPhones.has(phoneNorm)) || (email && lostEmails.has(email))) {
        suppressed++; results.push({ key, name, status: "suprimido", reason: "Lead em est?gio perdido/desqualificado no CRM" }); continue;
      }
      if ((cnpj && existingCnpjs.has(cnpj)) || (phoneNorm.length>=8 && existingPhones.has(phoneNorm)) || (email && existingEmails.has(email))) {
        ignored++; results.push({ key, name, status: "ignorado", reason: "J? existe no funil (CNPJ/telefone/e-mail)" }); continue;
      }

      try {
        const { data: leadId, error } = await sb.rpc("create_lead", {
          t: data.tenantId,
          contact_name: name,
          contact_company: name,
          contact_phone: phone,
          contact_email: email,
          deal_value: 2500,
        });
        if (error) throw error;
        // best-effort: save to discovery table as well
        try { await saveDiscoveredLeads({ data: { tenantId: data.tenantId, leads: [raw] as any } }); } catch {}
        if (cnpj) existingCnpjs.add(cnpj);
        if (phoneNorm.length>=8) existingPhones.add(phoneNorm);
        if (email) existingEmails.add(email);
        created++; results.push({ key, name, status: "criado", reason: leadId ? `Lead criado (${String(leadId).slice(0,8)})` : "Lead criado" });
      } catch (e: any) {
        errors++; results.push({ key, name, status: "erro", reason: e?.message?.slice(0, 120) || "Falha ao criar lead" });
      }
    }

    return { error: null, report: { created, ignored, suppressed, errors, results } };
  });
