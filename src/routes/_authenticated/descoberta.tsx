import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, useMemo, useEffect, useRef } from "react";
import { toast } from "sonner";
import {
  Radar,
  MapPin,
  ListPlus,
  Loader2,
  MessageCircle,
  Phone,
  Mail,
  Globe,
  Download,
  Sparkles,
  Building2,
  UserCheck,
  ShieldCheck,
  Zap,
  Info,
  Compass,
  Layers,
  CheckCircle2,
  Search,
  ArrowUpDown,
  Target,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  Check,
  AlertCircle,
  FileText,
  Share2,
  Activity,
  RefreshCw,
  History,
  AlertTriangle,
  Clock,
  CheckSquare,
} from "lucide-react";
import { seo } from "@/lib/seo";
import { useApp } from "@/lib/store";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { AreaMap, type AreaShape, type DrawMode } from "@/components/alliar/AreaMap";
import {
  discoverArea,
  discoverMultiArea,
  discoverBulk,
  discoverByNeighborhoods,
  listNeighborhoodsFn,
  saveDiscoveredLeads,
  enrichDiscoveredLeadsBatch,
  updateDiscoveredSearch,
  refreshSingleBusiness,
  suggestLookalikeSearch,
  listB2BSavedSearches,
  saveB2BSavedSearch,
  deleteB2BSavedSearch,
  updateB2BSavedSearch,
  importDiscoveredToCrm,
} from "@/lib/discovery.functions";
import { expandNiches } from "@/lib/discovery/synonyms";
import { EXPANSION_SEQUENCE } from "@/lib/discovery/geo-expansion";
import {
  suggestB2BSearchTerms,
  interpretB2BSearchIntent,
  suggestB2BRegions,
  diagnoseB2BSearch,
} from "@/lib/b2b-ai.functions";
import { searchCnae, findCnaeByCode } from "@/lib/discovery/cnae-catalog";
import { cn } from "@/lib/utils";
import {
  parseSmartCsv,
  parseSmartFile,
  applyMapping,
  validateImportedRow,
  CANONICAL_LABELS,
  type CanonicalField,
} from "@/lib/discovery/smart-import";
import { exportLeadsCsv } from "@/lib/discovery/export-leads";
import { buildComparison } from "@/lib/discovery/lead-comparison";
import { buildHeatGrid } from "@/lib/discovery/heat-map";
import { saveSearch, listSavedSearches, deleteSavedSearch } from "@/lib/discovery/saved-searches";
import {
  getAnnotation,
  setAnnotation,
  addTag,
  removeTag,
  SUGGESTED_TAGS,
} from "@/lib/discovery/tags";
import { sortLeads, type SortMode } from "@/lib/discovery/scoring";
import type { Cell } from "@/lib/discovery/quadtree";
import type { MasterLead, UpdateReport, LeadUpdateStatus } from "@/lib/discovery/types";

export const Route = createFileRoute("/_authenticated/descoberta")({
  head: () =>
    seo(
      "Motor de Descoberta · Alliar CRM",
      "Encontre empresas reais por mapa, nicho ou lista, com enriquecimento e envio direto ao funil.",
    ),
  component: DiscoveryPage,
});

const CITIES: Record<string, { lat: number; lng: number }> = {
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

type Tab = "map" | "bulk";

export function DiscoveryPage() {
  const app = useApp();
  const [tab, setTab] = useState<Tab>("map");
  const [state, setState] = useState("RS");
  const [city, setCity] = useState("Porto Alegre");
  const [multiCityMode, setMultiCityMode] = useState(false);
  const [multiCities, setMultiCities] = useState<string[]>([]);
  const [multiCityInput, setMultiCityInput] = useState("");
  const [cnaeQuery, setCnaeQuery] = useState("");
  const [selectedCnaes, setSelectedCnaes] = useState<string[]>([]);
  const [compareMode, setCompareMode] = useState(false);
  const [compareKeys, setCompareKeys] = useState<Set<string>>(new Set());
  const [showHeatMap, setShowHeatMap] = useState(false);
  const [importPreview, setImportPreview] = useState<any>(null);
  const [importMapping, setImportMapping] = useState<Record<string, string>>({});
  const [radiusKm, setRadiusKm] = useState(15);
  const [mode, setMode] = useState<DrawMode>("circle");
  const [shape, setShape] = useState<AreaShape>({
    type: "circle",
    center: CITIES["Porto Alegre"]!,
    radiusKm: 15,
  });
  const [niche, setNiche] = useState("");
  const [expand, setExpand] = useState(true);
  const [bulk, setBulk] = useState("");
  const [busy, setBusy] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const [enrichingBatch, setEnrichingBatch] = useState(false);
  const [enrichProgress, setEnrichProgress] = useState("");
  const [enrichStats, setEnrichStats] = useState<{
    cnpjs: number;
    whatsapps: number;
    sites: number;
  } | null>(null);
  const [updatingSearch, setUpdatingSearch] = useState(false);
  const [refreshingLeadKey, setRefreshingLeadKey] = useState<string | null>(null);
  const [updateReport, setUpdateReport] = useState<UpdateReport | null>(null);
  const [lastUpdatedDate, setLastUpdatedDate] = useState<string | null>(null);
  const [updateFilter, setUpdateFilter] = useState<
    "todas" | "novas" | "atualizadas" | "desatualizadas" | "incompletas" | "conflitos"
  >("todas");
  const [expandedLeadKey, setExpandedLeadKey] = useState<string | null>(null);
  const [leads, setLeads] = useState<MasterLead[]>([]);
  const [pending, setPending] = useState<string[]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const [enterpriseFilter, setEnterpriseFilter] = useState<
    "todas" | "redes" | "independentes" | "matrizes" | "filiais" | "grandes" | "pmes"
  >("todas");
  const [contactFilter, setContactFilter] = useState<
    | "todos"
    | "com_whatsapp"
    | "prontos_contato"
    | "com_email"
    | "com_site"
    | "com_cnpj"
    | "com_telefone"
    | "analisadas"
    | "melhor_qualidade"
    | "sem_site"
    | "sem_whatsapp"
    | "bem_avaliados"
    | "sem_https"
    | "site_fora_ar"
    | "recem_abertas"
    | "prontos_acao"
  >("todos");
  const [sortMode, setSortMode] = useState<SortMode>("recomendada");
  const [relatedCategories, setRelatedCategories] = useState<string[]>([]);
  const [cnaes, setCnaes] = useState<string[]>([]);
  const [cursor, setCursor] = useState<{
    pendingCells: Cell[];
    completedCellIds: string[];
    hasMore: boolean;
  } | null>(null);
  const [searchStats, setSearchStats] = useState<{
    cells?: number;
    cellsPending?: number;
    cellsCompleted?: number;
    raw?: number;
    unique?: number;
    duplicatesIgnored?: number;
    sources?: {
      googlePlaces: number;
      osm: number;
      web: number;
      receita: number;
      serper?: number;
      firecrawl?: number;
    };
    hasGoogleKey?: boolean;
    paidUsed?: boolean;
    serperCredits?: number | null;
    serperCreditWarning?: string | null;
  } | null>(null);

  // Evolução B2B: expansão progressiva + assistência de IA
  const suggestTermsFn = useServerFn(suggestB2BSearchTerms);
  const suggestLookalikeFn = useServerFn(suggestLookalikeSearch);
  const listB2BSavedSearchesRef = useServerFn(listB2BSavedSearches);
  const saveB2BSavedSearchRef = useServerFn(saveB2BSavedSearch);
  const deleteB2BSavedSearchRef = useServerFn(deleteB2BSavedSearch);
  const importDiscoveredToCrmRef = useServerFn(importDiscoveredToCrm);
  const interpretIntentFn = useServerFn(interpretB2BSearchIntent);
  const suggestRegionsFn = useServerFn(suggestB2BRegions);
  const diagnoseSearchFn = useServerFn(diagnoseB2BSearch);
  const listNeighborhoodsRef = useServerFn(listNeighborhoodsFn);
  const discoverByNeighborhoodsRef = useServerFn(discoverByNeighborhoods);
  const [progressive, setProgressive] = useState(false);
  const progressiveCancelRef = useRef(false);
  const [campaignBusy, setCampaignBusy] = useState(false);
  const [campaignProgress, setCampaignProgress] = useState<{ done: number; total: number; term: string } | null>(null);
  const [campaignMaxTerms, setCampaignMaxTerms] = useState(6);
  const [crmImportReport, setCrmImportReport] = useState<any>(null);
  const [progressLog, setProgressLog] = useState<
    {
      radiusKm: number;
      newLeads: number;
      duplicates: number;
      raw: number;
      cells: number;
      hasMore: boolean;
    }[]
  >([]);
  const [aiBusy, setAiBusy] = useState<"" | "terms" | "intent">("");
  const [aiTerms, setAiTerms] = useState<string[]>([]);
  const [lookalikeBusy, setLookalikeBusy] = useState(false);
  const [lookalike, setLookalike] = useState<{ niches: string[]; cities: string[]; terms: string[]; basedOn: number } | null>(null);
  const [savedSearches, setSavedSearches] = useState<any[]>([]);
  const [savedSearchesSource, setSavedSearchesSource] = useState<"db"|"local">("local");
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!app.tenantId) { setSavedSearches([]); return; }
      try {
        const r = await listB2BSavedSearchesRef({ data: { tenantId: app.tenantId } });
        if (!alive) return;
        if (!(r as any).error && Array.isArray((r as any).searches)) {
          setSavedSearchesSource("db");
          setSavedSearches(((r as any).searches).map((s: any) => ({
            id: s.id, name: s.name, tenantId: s.tenant_id, createdBy: s.user_id, createdAt: s.created_at, updatedAt: s.updated_at,
            params: s.params || {}, shared: !!s.shared, lastRunAt: s.last_run_at, lastResultCount: s.last_result_count,
          })));
          return;
        }
      } catch {}
      if (!alive) return;
      setSavedSearchesSource("local");
      setSavedSearches(listSavedSearches(app.tenantId));
    })();
    return () => { alive = false; };
  }, [app.tenantId]);
  const [customTerm, setCustomTerm] = useState("");
  const [intentText, setIntentText] = useState("");
  const [intentPreview, setIntentPreview] = useState<{
    niches: string[];
    terms: string[];
    city: string | null;
    state: string | null;
    radiusKm: number | null;
    contactPriority: string[];
    qualityMin: number | null;
    notes: string;
  } | null>(null);
  const [mapProvider, setMapProvider] = useState<"osm" | "carto">("osm");
  const [selectedMapLeadKey, setSelectedMapLeadKey] = useState<string | null>(null);
  const [allowPaid, setAllowPaid] = useState(false);
  const [aiRegions, setAiRegions] = useState<string[]>([]);
  const [aiRegionsBusy, setAiRegionsBusy] = useState(false);
  const [diagnosisText, setDiagnosisText] = useState("");
  const [diagnosisBusy, setDiagnosisBusy] = useState(false);
  const [osmNeighborhoods, setOsmNeighborhoods] = useState<
    Array<{ name: string; lat: number; lng: number }>
  >([]);
  const [osmNeighborhoodsBusy, setOsmNeighborhoodsBusy] = useState(false);
  const [selectedNeighborhoods, setSelectedNeighborhoods] = useState<Set<string>>(new Set());
  const [neighborhoodSearchBusy, setNeighborhoodSearchBusy] = useState(false);
  const neighborhoodCancelRef = useRef(false);
  const [neighborhoodProgress, setNeighborhoodProgress] = useState<{
    done: number;
    total: number;
    currentBatch: string[];
    leadsSoFar: number;
    serperCalls: number;
  } | null>(null);
  const [paidTermsPerBairro, setPaidTermsPerBairro] = useState(2);
  const [perNeighborhoodStats, setPerNeighborhoodStats] = useState<
    Array<{
      neighborhood: string;
      count: number;
      raw: number;
      error: string | null;
      serperCalls?: number;
    }>
  >([]);

  const storageKey = `alliar:discovery:${app.tenantId || "default"}:${(app as any).currentUserId || "anon"}`;
  const hydratedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (hydratedKeyRef.current === storageKey) return;
    hydratedKeyRef.current = storageKey;
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.tab === "map" || saved.tab === "bulk") setTab(saved.tab);
      if (typeof saved.city === "string" && CITIES[saved.city]) setCity(saved.city);
      if (typeof saved.radiusKm === "number") setRadiusKm(saved.radiusKm);
      if (saved.mode === "pan" || saved.mode === "circle" || saved.mode === "polygon")
        setMode(saved.mode);
      if (saved.shape !== undefined) setShape(saved.shape);
      if (typeof saved.niche === "string") setNiche(saved.niche);
      if (typeof saved.expand === "boolean") setExpand(saved.expand);
      if (typeof saved.bulk === "string") setBulk(saved.bulk);
      if (Array.isArray(saved.leads)) setLeads(saved.leads);
      if (Array.isArray(saved.sel)) setSel(new Set(saved.sel));
      if (typeof saved.enterpriseFilter === "string") setEnterpriseFilter(saved.enterpriseFilter);
      if (typeof saved.updateFilter === "string") setUpdateFilter(saved.updateFilter);
      if (typeof saved.sortMode === "string") setSortMode(saved.sortMode);
      if (saved.cursor !== undefined) setCursor(saved.cursor);
      if (saved.searchStats !== undefined) setSearchStats(saved.searchStats);
      if (saved.lastUpdatedDate !== undefined) setLastUpdatedDate(saved.lastUpdatedDate);
      if (saved.note !== undefined) setNote(saved.note);
    } catch {}
  }, [storageKey]);

  useEffect(() => {
    if (typeof window === "undefined" || hydratedKeyRef.current !== storageKey) return;
    try {
      const payload = {
        tab,
        city,
        radiusKm,
        mode,
        shape,
        niche,
        expand,
        bulk,
        leads,
        sel: Array.from(sel),
        enterpriseFilter,
        updateFilter,
        sortMode,
        cursor,
        searchStats,
        lastUpdatedDate,
        note,
      };
      window.sessionStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {}
  }, [
    storageKey,
    tab,
    city,
    radiusKm,
    mode,
    shape,
    niche,
    expand,
    bulk,
    leads,
    sel,
    enterpriseFilter,
    updateFilter,
    sortMode,
    cursor,
    searchStats,
    lastUpdatedDate,
    note,
  ]);

  const nicheProfile = niche.trim() ? expandNiches([niche]) : null;
  const terms = nicheProfile ? nicheProfile.synonyms : [];
  const quickRelated = nicheProfile?.relatedCategories || relatedCategories;

  const filterCounts = useMemo(() => {
    return {
      todas: leads.length,
      redes: leads.filter((l) => l.isNetwork || l.companyType === "filial").length,
      independentes: leads.filter((l) => l.companyType === "independente").length,
      matrizes: leads.filter((l) => l.companyType === "matriz").length,
      filiais: leads.filter((l) => l.companyType === "filial").length,
      grandes: leads.filter((l) => l.sizeCategory === "grande").length,
      pmes: leads.filter((l) => l.sizeCategory === "pme").length,
    };
  }, [leads]);

  const updateCounts = useMemo(() => {
    return {
      todas: leads.length,
      novas: leads.filter((l) => l.updateStatus === "nova").length,
      atualizadas: leads.filter((l) => l.updateStatus === "atualizada").length,
      desatualizadas: leads.filter((l) => {
        if (l.updateStatus === "desatualizada") return true;
        if (!l.lastVerifiedAt && !l.lastDiscoveredAt) return false;
        const dt = new Date(l.lastVerifiedAt || l.lastDiscoveredAt || "").getTime();
        return Date.now() - dt > 30 * 24 * 60 * 60 * 1000;
      }).length,
      incompletas: leads.filter((l) => (l.completeness?.overallScore ?? 100) < 60).length,
      conflitos: leads.filter((l) => l.conflicts && Object.keys(l.conflicts).length > 0).length,
    };
  }, [leads]);

  const funnelDupKeys = useMemo(() => {
    const normDomain = (u?: string | null) => {
      if (!u) return "";
      try { return new URL(u.startsWith("http") ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; }
    };
    const phones = new Set<string>();
    const cnpjs = new Set<string>();
    const emails = new Set<string>();
    const domains = new Set<string>();
    for (const l of app.leads ?? []) {
      const p = String((l as any).phone || "").replace(/\D/g, "").slice(-8);
      if (p.length >= 8) phones.add(p);
      const c = String((l as any).cnpj || "").replace(/\D/g, "");
      if (c) cnpjs.add(c);
      const e = String((l as any).email || "").trim().toLowerCase();
      if (e) emails.add(e);
      const d = normDomain((l as any).website || (l as any).site);
      if (d) domains.add(d);
    }
    return { phones, cnpjs, emails, domains };
  }, [app.leads]);

  const isInFunnel = (l: MasterLead) => {
    const cnpj = String(l.cnpj || "").replace(/\D/g, "");
    if (cnpj && funnelDupKeys.cnpjs.has(cnpj)) return true;
    const phone = String((l.phones.find((p) => p.whatsappLikely) ?? l.phones[0])?.e164 || "").replace(/\D/g, "").slice(-8);
    if (phone.length >= 8 && funnelDupKeys.phones.has(phone)) return true;
    const email = String(l.emails[0]?.value || "").trim().toLowerCase();
    if (email && funnelDupKeys.emails.has(email)) return true;
    const d = (() => { try { return new URL((l.website||"").startsWith("http")?l.website:`https://${l.website}`).hostname.replace(/^www\./,"").toLowerCase(); } catch { return ""; } })();
    if (d && funnelDupKeys.domains.has(d)) return true;
    return false;
  };

  const displayedLeads = useMemo(() => {
    let filtered = leads;
    if (enterpriseFilter === "redes")
      filtered = leads.filter((l) => l.isNetwork || l.companyType === "filial");
    else if (enterpriseFilter === "independentes")
      filtered = leads.filter((l) => l.companyType === "independente");
    else if (enterpriseFilter === "matrizes")
      filtered = leads.filter((l) => l.companyType === "matriz");
    else if (enterpriseFilter === "filiais")
      filtered = leads.filter((l) => l.companyType === "filial");
    else if (enterpriseFilter === "grandes")
      filtered = leads.filter((l) => l.sizeCategory === "grande");
    else if (enterpriseFilter === "pmes") filtered = leads.filter((l) => l.sizeCategory === "pme");

    if (updateFilter === "novas") {
      filtered = filtered.filter((l) => l.updateStatus === "nova");
    } else if (updateFilter === "atualizadas") {
      filtered = filtered.filter((l) => l.updateStatus === "atualizada");
    } else if (updateFilter === "desatualizadas") {
      filtered = filtered.filter((l) => {
        if (l.updateStatus === "desatualizada") return true;
        const dt = new Date(l.lastVerifiedAt || l.lastDiscoveredAt || "").getTime();
        return Date.now() - dt > 30 * 24 * 60 * 60 * 1000;
      });
    } else if (updateFilter === "incompletas") {
      filtered = filtered.filter((l) => (l.completeness?.overallScore ?? 100) < 60);
    } else if (updateFilter === "conflitos") {
      filtered = filtered.filter((l) => l.conflicts && Object.keys(l.conflicts).length > 0);
    }

    if (contactFilter === "com_whatsapp")
      filtered = filtered.filter((l) => (l.phones ?? []).some((p) => p.whatsappLikely));
    else if (contactFilter === "prontos_contato")
      filtered = filtered.filter((l) => (l.phones ?? []).length > 0 || (l.emails ?? []).length > 0);
    else if (contactFilter === "com_email")
      filtered = filtered.filter((l) => (l.emails ?? []).length > 0 || !!l.fiscal?.email);
    else if (contactFilter === "com_site") filtered = filtered.filter((l) => !!l.website);
    else if (contactFilter === "com_cnpj")
      filtered = filtered.filter((l) => !!l.cnpj || !!l.fiscal?.cnpj);
    else if (contactFilter === "com_telefone")
      filtered = filtered.filter((l) => (l.phones ?? []).length > 0);
    else if (contactFilter === "analisadas")
      filtered = filtered.filter((l) => Boolean(l.siteDiagnosis?.hasSite));
    else if (contactFilter === "sem_site")
      filtered = filtered.filter((l) => !l.website);
    else if (contactFilter === "sem_whatsapp")
      filtered = filtered.filter((l) => !(l.phones ?? []).some((p) => p.whatsappLikely) && (l.phones ?? []).length > 0);
    else if (contactFilter === "bem_avaliados")
      filtered = filtered.filter((l) => (l.rating ?? 0) >= 4.2 && (l.reviewsCount ?? 0) >= 5);
    else if (contactFilter === "sem_https")
      filtered = filtered.filter((l) => Boolean(l.website) && l.siteDiagnosis?.https === false);
    else if (contactFilter === "site_fora_ar")
      filtered = filtered.filter((l) => l.siteDiagnosis?.accessible === false);
    else if (contactFilter === "recem_abertas")
      filtered = filtered.filter((l) => {
        const d = l.fiscal?.abertura || (l.fiscal as any)?.dataAbertura;
        if (!d) return false;
        const dt = new Date(d).getTime();
        return Number.isFinite(dt) && (Date.now() - dt) < 365 * 24 * 60 * 60 * 1000;
      });
    else if (contactFilter === "prontos_acao")
      filtered = filtered.filter((l) => ((l.phones ?? []).length > 0 || (l.emails ?? []).length > 0) && !isInFunnel(l) && (l.score ?? 0) >= 45);
    else if (contactFilter === "melhor_qualidade")
      filtered = [...filtered].sort(
        (a, b) => (b.completeness?.overallScore ?? 0) - (a.completeness?.overallScore ?? 0),
      );

    if (contactFilter === "melhor_qualidade") return filtered;
    return sortLeads(filtered, sortMode);
  }, [leads, enterpriseFilter, updateFilter, sortMode, contactFilter]);

  async function runArea(isContinue = false) {
    if (!niche.trim()) {
      toast.error("Informe um nicho ou segmento");
      return;
    }
    const area = shape ?? { type: "circle" as const, center: CITIES[city]!, radiusKm };

    if (isContinue) {
      setContinuing(true);
    } else {
      setBusy(true);
      setNote(null);
    }

    try {
      const r = await discoverArea({
        data: {
          niches: [
            ...new Set([
              ...niche
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              ...selectedCnaes.map((c) => findCnaeByCode(c)?.description ?? c),
            ]),
          ]
            .filter(Boolean)
            .slice(0, 5),
          extraTerms: aiTerms.slice(0, 40),
          expand,
          area: area as never,
          enrich: false,
          city,
          allowPaid,
          cursor:
            isContinue && cursor
              ? {
                  pendingCells: cursor.pendingCells,
                  completedCellIds: cursor.completedCellIds,
                }
              : undefined,
        },
      });

      if (r.error && !isContinue) {
        toast.error(r.error);
        setNote(r.error);
      }

      if (isContinue) {
        setLeads((prev) => {
          const combined = [...prev, ...r.leads];
          const seen = new Set<string>();
          const out: MasterLead[] = [];
          for (const l of combined) {
            if (!seen.has(l.key)) {
              seen.add(l.key);
              out.push(l);
            }
          }
          return out;
        });
        toast.success(`Mais ${r.leads.length} empresa(s) carregadas da varredura contínua!`);
      } else {
        setLeads(r.leads);
        setSel(new Set());
      }

      setSearchStats(r.stats);
      setCursor(r.cursor || null);
      if (r.relatedCategories) setRelatedCategories(r.relatedCategories);
      if (r.cnaes) setCnaes(r.cnaes);

      if (!r.error) {
        setNote(
          `${isContinue ? "Varredura contínua atualizada: " : ""}${isContinue ? leads.length + r.leads.length : r.leads.length} empresa(s) consolidadas em ${city}.`,
        );
      }
    } catch (err) {
      console.error(err);
      toast.error("Falha na busca. Tente novamente.");
    } finally {
      setBusy(false);
      setContinuing(false);
    }
  }

  /** Campanha por termos: roda buscas separadas por termo para maximizar volume, com dedupe. */
  async function runTermCampaign() {
    if (!niche.trim()) { toast.error("Informe um nicho ou segmento"); return; }
    const base = Array.from(new Set([
      ...niche.split(",").map((s) => s.trim()).filter(Boolean),
      ...selectedCnaes.map((c) => findCnaeByCode(c)?.description ?? c),
      ...aiTerms,
    ])).filter(Boolean).slice(0, Math.max(2, Math.min(12, campaignMaxTerms)));
    if (base.length < 2) { toast.info("Adicione mais termos (ou use Sugest?es IA) para rodar campanha."); return; }
    const center = shape?.type==="circle"?shape.center:(CITIES[city]??Object.values(CITIES)[0]);
    const area = shape ?? { type: "circle" as const, center, radiusKm };
    setCampaignBusy(true);
    setCampaignProgress({ done: 0, total: base.length, term: base[0] });
    const seen = new Set(leads.map((l) => l.key));
    let addedTotal = 0;
    try {
      for (let i = 0; i < base.length; i++) {
        const term = base[i];
        setCampaignProgress({ done: i, total: base.length, term });
        try {
          const r = await discoverArea({
            data: {
              niches: [term],
              extraTerms: base.filter((t) => t !== term).slice(0, 20),
              expand,
              area: area as never,
              enrich: false,
              city,
              allowPaid,
            },
          });
          const fresh: MasterLead[] = [];
          for (const l of ((r.leads ?? []) as MasterLead[])) {
            if (seen.has(l.key)) continue;
            seen.add(l.key);
            fresh.push(l);
          }
          if (fresh.length) {
            addedTotal += fresh.length;
            setLeads((prev) => [...prev, ...fresh]);
          }
        } catch (e) {
          console.error("campanha termo", term, e);
        }
      }
      setCampaignProgress({ done: base.length, total: base.length, term: "" });
      toast.success(`Campanha conclu?da: +${addedTotal} lead(s) novo(s) em ${base.length} termos.`);
    } finally {
      setCampaignBusy(false);
      setTimeout(() => setCampaignProgress(null), 1500);
    }
  }

  /** Expans?o geogr?fica progressiva: la?os de raio com deduplica??o e limites configurados. */
  async function runProgressiveExpansion() {
    if (!niche.trim()) {
      toast.error("Informe um nicho ou segmento");
      return;
    }
    const center = shape?.type === "circle" ? shape.center : CITIES[city]!;
    const baseNiches = Array.from(
      new Set([
        ...niche
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        ...selectedCnaes.map((c) => findCnaeByCode(c)?.description ?? c),
      ]),
    )
      .filter(Boolean)
      .slice(0, 5);
    const extraTerms = Array.from(new Set([...(aiTerms.length ? aiTerms : terms), ...baseNiches]))
      .filter(Boolean)
      .slice(0, 40);
    const startRadius = shape?.type === "circle" ? shape.radiusKm : radiusKm;
    const radii = EXPANSION_SEQUENCE.filter((r) => r > Math.min(startRadius, 50));
    if (!radii.length) {
      toast.info("A área atual já cobre a expansão máxima configurada (50 km).");
      return;
    }

    progressiveCancelRef.current = false;
    setProgressive(true);
    setProgressLog([]);
    const seen = new Set(leads.map((l) => l.key));
    let nextCursor = cursor;
    let emptyPasses = 0;

    try {
      for (const radiusKmStep of radii) {
        if (progressiveCancelRef.current) break;
        setProgressLog((p) => [
          ...p,
          { radiusKm: radiusKmStep, newLeads: 0, duplicates: 0, raw: 0, cells: 0, hasMore: false },
        ]);
        const r = await discoverArea({
          data: {
            niches: baseNiches,
            extraTerms,
            expand,
            area: { type: "circle" as const, center, radiusKm: radiusKmStep } as never,
            enrich: false,
            city,
            allowPaid,
            cursor: nextCursor
              ? {
                  pendingCells: nextCursor.pendingCells,
                  completedCellIds: nextCursor.completedCellIds,
                }
              : undefined,
          },
        });

        let added = 0;
        let duplicates = 0;
        const fresh: MasterLead[] = [];
        for (const l of (r.leads ?? []) as MasterLead[]) {
          if (seen.has(l.key)) {
            duplicates++;
            continue;
          }
          seen.add(l.key);
          fresh.push(l);
          added++;
        }
        if (fresh.length) setLeads((prev) => [...prev, ...fresh]);
        nextCursor = r.cursor || null;
        setCursor(nextCursor);
        setSearchStats(r.stats);
        emptyPasses = added === 0 ? emptyPasses + 1 : 0;
        setProgressLog((p) => {
          const copy = [...p];
          const last = copy[copy.length - 1];
          if (last)
            copy[copy.length - 1] = {
              ...last,
              newLeads: added,
              duplicates,
              raw: r.stats?.raw ?? 0,
              cells: r.stats?.cells ?? 0,
              hasMore: Boolean(r.cursor?.hasMore),
            };
          return copy;
        });
        if (emptyPasses >= 2) break;
      }
      toast.success(
        `Expansão progressiva concluída. ${seen.size - leads.length} empresa(s) nova(s) adicionada(s).`,
      );
    } catch (err) {
      console.error(err);
      toast.error("Falha na expansão progressiva da pesquisa.");
    } finally {
      setProgressive(false);
      progressiveCancelRef.current = false;
    }
  }

  async function runAiTermSuggestions() {
    if (!niche.trim()) {
      toast.error("Informe um nicho antes de pedir sugestões");
      return;
    }
    setAiBusy("terms");
    try {
      const res = await suggestTermsFn({ data: { niche: niche.trim(), city, terms } });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setAiTerms(res.terms.filter((t) => !terms.includes(t)));
      toast.success(`${res.terms.length} termo(s) sugeridos pela IA. Revise antes de usar.`);
    } catch {
      toast.error("Não foi possível sugerir termos agora.");
    } finally {
      setAiBusy("");
    }
  }

  async function runLookalike() {
    if (!app.tenantId) { toast.error("Selecione uma empresa"); return; }
    setLookalikeBusy(true);
    try {
      const r = await suggestLookalikeFn({ data: { tenantId: app.tenantId } });
      if ((r as any).error) { toast.error((r as any).error); return; }
      const s = (r as any).suggestions;
      setLookalike(s);
      if (s?.terms?.length) {
        setAiTerms((prev) => [...new Set([...prev, ...s.terms])].slice(0, 40));
      }
      toast.success(s?.basedOn ? `Sugest?es geradas com base em ${s.basedOn} cliente(s) ganho(s).` : "Sem clientes ganhos suficientes para lookalike.");
    } catch {
      toast.error("N?o foi poss?vel gerar lookalike agora.");
    } finally {
      setLookalikeBusy(false);
    }
  }

  async function runIntentInterpretation() {
    if (intentText.trim().length < 5) {
      toast.error("Descreva o que você procura para a IA interpretar");
      return;
    }
    setAiBusy("intent");
    try {
      const res = await interpretIntentFn({ data: { text: intentText.trim(), city } });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setIntentPreview({
        niches: res.niches,
        terms: res.terms,
        city: res.city,
        state: res.state,
        radiusKm: res.radiusKm,
        contactPriority: res.contactPriority,
        qualityMin: res.qualityMin,
        notes: res.notes,
      });
    } catch {
      toast.error("Não foi possível interpretar a solicitação agora.");
    } finally {
      setAiBusy("");
    }
  }

  async function runRegionSuggestions() {
    setAiRegionsBusy(true);
    try {
      const res = await suggestRegionsFn({ data: { city, niche: niche.trim() || undefined } });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setAiRegions(res.regions);
      toast.success(
        `${res.regions.length} região(ões) sugeridas. Confirme antes de usar na pesquisa.`,
      );
    } catch {
      toast.error("Não foi possível sugerir regiões agora.");
    } finally {
      setAiRegionsBusy(false);
    }
  }

  async function loadOsmNeighborhoods() {
    setOsmNeighborhoodsBusy(true);
    try {
      const res = await listNeighborhoodsRef({ data: { city, state } as any });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      const items = (res.neighborhoods || []) as Array<{ name: string; lat: number; lng: number }>;
      setOsmNeighborhoods(items);
      setSelectedNeighborhoods(new Set(items.slice(0, 12).map((n) => n.name)));
      toast.success(
        `${items.length} bairro(s) reais carregados do OpenStreetMap. Selecione e busque.`,
      );
    } catch {
      toast.error("Não foi possível carregar bairros do OSM.");
    } finally {
      setOsmNeighborhoodsBusy(false);
    }
  }

  async function runNeighborhoodSearch() {
    if (!niche.trim()) {
      toast.error("Informe um nicho ou segmento");
      return;
    }
    const neighborhoods = Array.from(selectedNeighborhoods);
    if (neighborhoods.length === 0) {
      toast.error("Selecione ao menos um bairro.");
      return;
    }

    const nichesArr = [
      ...new Set([
        ...niche
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        ...selectedCnaes.map((c) => findCnaeByCode(c)?.description ?? c),
      ]),
    ]
      .filter(Boolean)
      .slice(0, 5);
    const baseTerms = Array.from(new Set([...nichesArr, ...aiTerms])).filter(Boolean);
    const paidTermsPerNeighborhood = Math.max(
      1,
      Math.min(3, allowPaid ? baseTerms.length || 1 : 0),
    );
    const estimatedCalls = allowPaid ? neighborhoods.length * paidTermsPerNeighborhood : 0;

    if (allowPaid) {
      const ok = window.confirm(
        `Busca em ${neighborhoods.length} bairro(s) ? at? ${paidTermsPerNeighborhood} termo(s) com provedores pagos. Estimativa Serper Maps: ~${estimatedCalls} cr?dito(s) (1 por consulta). Continuar?`,
      );
      if (!ok) return;
    }

    neighborhoodCancelRef.current = false;
    setNeighborhoodSearchBusy(true);
    setNeighborhoodProgress({
      done: 0,
      total: neighborhoods.length,
      currentBatch: [],
      leadsSoFar: 0,
      serperCalls: 0,
    });
    setPerNeighborhoodStats([]);
    setNote(null);

    const BATCH_SIZE = 4;
    const batches: string[][] = [];
    for (let i = 0; i < neighborhoods.length; i += BATCH_SIZE)
      batches.push(neighborhoods.slice(i, i + BATCH_SIZE));

    const seenKeys = new Set(leads.map((l) => l.key));
    let accLeads: MasterLead[] = [...leads];
    let accPerNeighborhood: Array<{
      neighborhood: string;
      count: number;
      raw: number;
      error: string | null;
      serperCalls?: number;
    }> = [];
    let totalSerperCalls = 0;
    let lastStats: { serperCreditWarning?: string | null } | null = null;
    let stoppedByCredits = false;

    try {
      for (let bi = 0; bi < batches.length; bi++) {
        if (neighborhoodCancelRef.current) break;
        const batch = batches[bi]!;
        setNeighborhoodProgress((p) => ({
          ...(p || {
            done: 0,
            total: neighborhoods.length,
            leadsSoFar: accLeads.length,
            serperCalls: totalSerperCalls,
          }),
          done: bi * BATCH_SIZE,
          total: neighborhoods.length,
          currentBatch: batch,
          leadsSoFar: accLeads.length,
          serperCalls: totalSerperCalls,
        }));

        const r = await discoverByNeighborhoodsRef({
          data: {
            city,
            state,
            niches: nichesArr,
            neighborhoods: batch,
            expand,
            extraTerms: aiTerms.slice(0, 40),
            allowPaid: allowPaid && !stoppedByCredits,
            enrich: false,
            maxPaidQueriesPerNeighborhood: paidTermsPerNeighborhood || 1,
            maxTermsPerNeighborhood: Math.max(2, Math.min(6, baseTerms.length || 4)),
          },
        });

        const batchLeads = ((r.leads || []) as MasterLead[]).filter((l) => {
          if (!l?.key || seenKeys.has(l.key)) return false;
          seenKeys.add(l.key);
          return true;
        });
        accLeads = [...accLeads, ...batchLeads];
        accPerNeighborhood = [...accPerNeighborhood, ...((r.perNeighborhood || []) as Array<{ neighborhood: string; count: number; raw: number; error: string | null; serperCalls?: number }>)];
        const rStats = r.stats as { serperCalls?: number; serperCredits?: number | null; serperCreditWarning?: string | null; raw?: number; duplicatesIgnored?: number; sources?: Record<string, number> } | undefined;
        const rPerN = (r.perNeighborhood || []) as Array<{ serperCalls?: number }>;
        totalSerperCalls += Number(rStats?.serperCalls) || rPerN.reduce((s, n) => s + (Number(n.serperCalls) || 0), 0);
        lastStats = (r.stats as { serperCreditWarning?: string | null } | null) ?? null;

        if (typeof rStats?.serperCredits === "number" && rStats.serperCredits <= 0)
          stoppedByCredits = true;
        if (String(rStats?.serperCreditWarning || "").toLowerCase().includes("sem cr"))
          stoppedByCredits = true;

        setLeads(accLeads);
        setPerNeighborhoodStats([...accPerNeighborhood].sort((a, b) => b.count - a.count));
        setSearchStats((prev) => {
          const pSrc = (prev?.sources || {}) as Record<string, number>;
          const sSrc = (r.stats?.sources || {}) as Record<string, number>;
          return {
            ...(prev || {}),
            ...(r.stats || {}),
            cells: accPerNeighborhood.length,
            cellsCompleted: accPerNeighborhood.length,
            raw: (Number(prev?.raw) || 0) + (Number(r.stats?.raw) || 0),
            unique: accLeads.length,
            duplicatesIgnored: (Number(prev?.duplicatesIgnored) || 0) + (Number(r.stats?.duplicatesIgnored) || 0),
            sources: {
              googlePlaces: (Number(pSrc.googlePlaces) || 0) + (Number(sSrc.googlePlaces) || 0),
              osm: (Number(pSrc.osm) || 0) + (Number(sSrc.osm) || 0),
              web: (Number(pSrc.web) || 0) + (Number(sSrc.web) || 0),
              receita: (Number(pSrc.receita) || 0) + (Number(sSrc.receita) || 0),
              serper: (Number(pSrc.serper) || 0) + (Number(sSrc.serper) || 0),
              firecrawl: (Number(pSrc.firecrawl) || 0) + (Number(sSrc.firecrawl) || 0),
            },
            serperCreditWarning: (r.stats as { serperCreditWarning?: string | null } | undefined)?.serperCreditWarning || prev?.serperCreditWarning || null,
          } as unknown as typeof searchStats;
        });
        if (r.relatedCategories) setRelatedCategories(r.relatedCategories);
        if (r.cnaes) setCnaes(r.cnaes);
        setNeighborhoodProgress({
          done: Math.min((bi + 1) * BATCH_SIZE, neighborhoods.length),
          total: neighborhoods.length,
          currentBatch: [],
          leadsSoFar: accLeads.length,
          serperCalls: totalSerperCalls,
        });

        if (stoppedByCredits) {
          toast.warning(
            "Cr?ditos Serper esgotados. Busca continuou sem novas chamadas pagas.",
          );
          break;
        }
      }

      const withContact = accLeads.filter(
        (l) => (l.phones?.length || 0) > 0 || (l.emails?.length || 0) > 0 || !!l.website,
      ).length;
      const msg = neighborhoodCancelRef.current
        ? `Busca cancelada: ${accLeads.length} leads acumulados (${withContact} com contato).`
        : `Busca por bairros conclu?da: ${accLeads.length} leads (${withContact} com contato) em ${accPerNeighborhood.length} bairro(s).`;
      toast.success(msg);
      if (lastStats?.serperCreditWarning) setNote(String(lastStats.serperCreditWarning));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha na busca por bairros");
    } finally {
      setNeighborhoodSearchBusy(false);
      setNeighborhoodProgress((p) => (p ? { ...p, currentBatch: [] } : p));
    }
  }

  async function runDiagnosis() {
    const area =
      shape?.type === "circle"
        ? shape
        : { type: "circle" as const, center: CITIES[city]!, radiusKm };
    setDiagnosisBusy(true);
    try {
      const res = await diagnoseSearchFn({
        data: {
          city,
          niche: niche.trim() || "não informado",
          leadCount: leads.length,
          radiusKm: area.radiusKm,
          terms: aiTerms.length ? aiTerms : terms,
          stats: {
            raw: searchStats?.raw,
            duplicates: searchStats?.duplicatesIgnored,
            cells: searchStats?.cells,
            pending: searchStats?.cellsPending,
            osm: searchStats?.sources?.osm,
            google: searchStats?.sources?.googlePlaces,
            receita: searchStats?.sources?.receita,
          },
        },
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setDiagnosisText(res.text);
    } catch {
      toast.error("Não foi possível analisar a pesquisa agora.");
    } finally {
      setDiagnosisBusy(false);
    }
  }

  function applyIntentPreview() {
    if (!intentPreview) return;
    if (intentPreview.niches.length) setNiche(intentPreview.niches.join(", "));
    if (intentPreview.city && CITIES[intentPreview.city]) {
      setCity(intentPreview.city);
      setShape({
        type: "circle",
        center: CITIES[intentPreview.city]!,
        radiusKm: intentPreview.radiusKm ?? radiusKm,
      });
    } else if (intentPreview.radiusKm) {
      const currentCenter = shape?.type === "circle" ? shape.center : CITIES[city]!;
      setShape({ type: "circle", center: currentCenter, radiusKm: intentPreview.radiusKm });
      setRadiusKm(intentPreview.radiusKm);
    }
    if (intentPreview.state) setState(intentPreview.state);
    if (intentPreview.terms.length) setAiTerms(intentPreview.terms);
    setIntentPreview(null);
    toast.success("Filtros interpretados aplicados. Revise antes de pesquisar.");
  }

  const mapLeads = useMemo(
    () => displayedLeads.filter((l) => l.lat != null && l.lng != null),
    [displayedLeads],
  );
  const selectedMapIndex = mapLeads.findIndex((l) => l.key === selectedMapLeadKey);
  const selectedMapLead = selectedMapIndex >= 0 ? mapLeads[selectedMapIndex]! : null;

  async function runMultiCity() {
    if (!multiCities.length) {
      toast.error("Adicione ao menos uma cidade");
      return;
    }
    if (!niche.trim()) {
      toast.error("Informe um nicho ou segmento");
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const r = await discoverMultiArea({
        data: {
          cities: multiCities,
          state,
          niches: niche
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          expand,
          enrich: false,
        },
      });
      setLeads(r.leads);
      setSel(new Set());
      const summary = r.perCity.map((c) => `${c.city}: ${c.count}`).join(" · ");
      setNote(`${r.totalUnique} empresa(s) consolidadas. ${summary}`);
      toast.success(`${r.totalUnique} empresa(s) em ${multiCities.length} cidade(s).`);
    } catch (err) {
      console.error(err);
      toast.error("Falha na pesquisa multi-cidade.");
    } finally {
      setBusy(false);
    }
  }
  async function runBulk() {
    if (!bulk.trim()) {
      toast.error("Cole ao menos uma linha");
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      const r = await discoverBulk({ data: { text: bulk, city } });
      setLeads(r.leads);
      setPending(r.pendingNames);
      setSel(new Set());
      setNote(`${r.leads.length} empresa(s) localizadas.`);
    } catch {
      toast.error("Falha ao processar a lista.");
    } finally {
      setBusy(false);
    }
  }

  const chosen = leads.filter((l) => sel.has(l.key));

  const crmCnpjs = useMemo(
    () =>
      new Set(
        app.leads.map((l) => (l.cnpj ?? "").replace(/\D/g, "")).filter((c) => c.length === 14),
      ),
    [app.leads],
  );

  /** Enriquecimento estruturado em lote de empresas (todas as encontradas ou selecionadas) */
  async function runBatchEnrich(onlySelected = true) {
    const targets = onlySelected ? chosen : leads;
    if (!targets.length) {
      toast.info(
        onlySelected ? "Selecione empresas para enriquecer" : "Nenhuma empresa para enriquecer",
      );
      return;
    }

    setEnrichingBatch(true);
    setEnrichProgress(
      `Iniciando enriquecimento estruturado em lote para ${targets.length} empresa(s)...`,
    );

    try {
      const res = await enrichDiscoveredLeadsBatch({
        data: {
          leads: targets as any,
          forceRefresh: false,
        },
      });

      if (res.error) {
        toast.error("Falha ao executar o enriquecimento em lote.");
        return;
      }

      if (res.leads && res.leads.length > 0) {
        const enrichedMap = new Map<string, MasterLead>();
        for (const el of res.leads as MasterLead[]) {
          enrichedMap.set(el.key, el);
        }

        setLeads((prev) =>
          prev.map((lead) => {
            const enriched = enrichedMap.get(lead.key);
            return enriched ? enriched : lead;
          }),
        );

        setEnrichStats({
          cnpjs: res.cnpjsDiscovered,
          whatsapps: res.whatsappsDiscovered,
          sites: res.sitesCrawled,
        });

        toast.success(
          `Enriquecimento concluído! ${res.cnpjsDiscovered} CNPJ(s) verificados, ${res.whatsappsDiscovered} WhatsApp(s) e ${res.sitesCrawled} sites analisados.`,
        );
      }
    } catch (err) {
      console.error("[runBatchEnrich] Erro:", err);
      toast.error("Falha ao executar o enriquecimento em lote.");
    } finally {
      setEnrichingBatch(false);
      setEnrichProgress("");
    }
  }

  /** Atualização Inteligente da Pesquisa (Completa ou Somente Dados) */
  async function handleUpdateSearch(updateMode: "data_only" | "full_discovery") {
    if (!leads.length) {
      toast.info("Execute uma pesquisa antes de atualizar");
      return;
    }
    setUpdatingSearch(true);
    toast.info(
      updateMode === "full_discovery"
        ? "Reexecutando varredura das fontes e buscando novas empresas e filiais..."
        : "Atualizando dados cadastrais e contatos das empresas existentes...",
    );

    const area = shape ?? { type: "circle" as const, center: CITIES[city]!, radiusKm };

    try {
      const res = await updateDiscoveredSearch({
        data: {
          mode: updateMode,
          existingLeads: leads as any,
          searchParams:
            updateMode === "full_discovery"
              ? {
                  niches: niche
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                  expand,
                  area: area as never,
                  city,
                  enrich: false,
                }
              : undefined,
        },
      });

      if (res.error) {
        toast.error(res.error || "Falha ao atualizar a pesquisa.");
        return;
      }

      if (res.leads) {
        setLeads(res.leads);
        setUpdateReport(res.report);
        const timeStr = new Date().toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        });
        setLastUpdatedDate(timeStr);

        if (updateMode === "full_discovery") {
          toast.success(
            `Atualização concluída! +${res.report.newLeadsCount} nova(s) empresa(s), ${res.report.updatedLeadsCount} atualizada(s), ${res.report.duplicatesAvoided} duplicadas evitadas.`,
          );
        } else {
          toast.success(
            `Dados atualizados! ${res.report.updatedLeadsCount} empresa(s) com dados complementados.`,
          );
        }
      }
    } catch (err) {
      console.error("[handleUpdateSearch] Erro:", err);
      toast.error("Falha ao atualizar a pesquisa.");
    } finally {
      setUpdatingSearch(false);
    }
  }

  /** Atualização sob demanda de uma única empresa: enriquece novamente com fontes e complementa dados faltantes */
  async function handleRefreshSingle(lead: MasterLead) {
    setRefreshingLeadKey(lead.key);
    try {
      toast.info(`Atualizando dados cadastrais e de contato de ${lead.name}...`);
      const res = await refreshSingleBusiness({
        data: { lead: lead as any, forceRefresh: true },
      });

      if (res.error) {
        toast.error(`Não foi possível atualizar ${lead.name}. Tente novamente em instantes.`);
        return;
      }

      if (res.lead) {
        setLeads((prev) => prev.map((l) => (l.key === lead.key ? res.lead : l)));
        if (res.updated) {
          toast.success(`Dados de ${lead.name} atualizados e complementados com sucesso!`);
        } else {
          toast.info(`Dados de ${lead.name} já estavam com as informações mais recentes.`);
        }
      }
    } catch (err) {
      console.error(err);
      toast.error(`Não foi possível atualizar ${lead.name}.`);
    } finally {
      setRefreshingLeadKey(null);
    }
  }

  async function save() {
    if (!app.tenantId || !chosen.length) return;
    setBusy(true);
    try {
      const r = await saveDiscoveredLeads({
        data: { tenantId: app.tenantId, leads: chosen as never },
      });
      if (r.error) toast.error(r.error);
      else {
        const parts = [`${r.saved} salvos`];
        if ((r as any).alreadyInFunnel) parts.push(`${(r as any).alreadyInFunnel} já no funil`);
        if ((r as any).alreadyInDiscovery) parts.push(`${(r as any).alreadyInDiscovery} já na descoberta`);
        toast.success(parts.join(" · "));
      }
    } catch {
      toast.error("Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  async function toPipeline() {
    let ok = 0;
    let skipped = 0;
    let suppressed = 0;
    const normDomain = (u) => {
      if (!u) return "";
      try { return new URL(u.startsWith("http") ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; }
    };
    const isLostStage = (s: unknown) => /perd|desqualif|lost|disqual/i.test(String(s || ""));
    const lostCnpjs = new Set<string>(); const lostPhones = new Set<string>(); const lostEmails = new Set<string>(); const lostDomains = new Set<string>();
    const existingPhones = new Set<string>(); const existingCnpjs = new Set<string>(); const existingEmails = new Set<string>(); const existingDomains = new Set<string>();
    for (const l of (app.leads ?? [])) {
      const c = String((l as any).cnpj || "").replace(/\D/g, "");
      const p = String((l as any).phone || "").replace(/\D/g, "").slice(-8);
      const e = String((l as any).email || "").trim().toLowerCase();
      const d = normDomain((l as any).website || (l as any).site);
      const lost = isLostStage((l as any).stage);
      if (c) (lost ? lostCnpjs : existingCnpjs).add(c);
      if (p.length >= 8) (lost ? lostPhones : existingPhones).add(p);
      if (e) (lost ? lostEmails : existingEmails).add(e);
      if (d) (lost ? lostDomains : existingDomains).add(d);
    }

    for (const l of chosen) {
      const cleanCnpj = (l.cnpj || "").replace(/\D/g, "");
      const phone = l.phones.find((p) => p.whatsappLikely) ?? l.phones[0];
      const cleanPhone = (phone?.e164 || "").replace(/\D/g, "").slice(-8);
      const email = (l.emails[0]?.value || "").trim().toLowerCase();
      const domain = normDomain(l.website);

      const isSuppressed =
        (cleanCnpj && lostCnpjs.has(cleanCnpj)) ||
        (cleanPhone.length >= 8 && lostPhones.has(cleanPhone)) ||
        (email && lostEmails.has(email)) ||
        (domain && lostDomains.has(domain));
      if (isSuppressed) { suppressed++; continue; }

      const isDup =
        (cleanCnpj && existingCnpjs.has(cleanCnpj)) ||
        (cleanPhone.length >= 8 && existingPhones.has(cleanPhone)) ||
        (email && existingEmails.has(email)) ||
        (domain && existingDomains.has(domain));
      if (isDup) { skipped++; continue; }

      try {
        await app.addLead(
          {
            name: l.name,
            company: l.name,
            phone: phone?.e164 ?? "",
            email: l.emails[0]?.value ?? "",
            value: 2500,
          },
          l.fiscal
            ? {
                cnpj: l.cnpj ?? "",
                razao_social: l.fiscal.razaoSocial ?? l.name,
                cnae: l.fiscal.cnaePrincipal
                  ? `${l.fiscal.cnaePrincipal.code} ${l.fiscal.cnaePrincipal.description}`
                  : "",
                endereco: l.address ?? "",
                socios: l.fiscal.socios ?? [],
              }
            : undefined,
        );
        if (cleanCnpj) existingCnpjs.add(cleanCnpj);
        if (cleanPhone.length >= 8) existingPhones.add(cleanPhone);
        if (email) existingEmails.add(email);
        if (domain) existingDomains.add(domain);
        ok++;
      } catch {}
    }
    const parts: string[] = [];
    if (ok) parts.push(`${ok} enviado(s)`);
    if (skipped) parts.push(`${skipped} j? no funil`);
    if (suppressed) parts.push(`${suppressed} suprimido(s)/perdido(s)`);
    if (ok) toast.success(parts.join(" ? "));
    else toast.info(parts.length ? parts.join(" ? ") : "Nenhum lead para enviar.");
  }

  async function importToCrmServer() {
    if (!app.tenantId || !chosen.length) return;
    setBusy(true);
    setCrmImportReport(null);
    try {
      const r = await importDiscoveredToCrmRef({ data: { tenantId: app.tenantId, leads: chosen as any } });
      if ((r as any).error) { toast.error((r as any).error); return; }
      const rep = (r as any).report;
      setCrmImportReport(rep);
      const parts = [`${rep.created} criado(s)`, `${rep.ignored} ignorado(s)`];
      if (rep.suppressed) parts.push(`${rep.suppressed} suprimido(s)`);
      if (rep.errors) parts.push(`${rep.errors} erro(s)`);
      toast[rep.created ? "success" : "info"](parts.join(" ? "));
    } catch (e: any) {
      toast.error(e?.message || "Falha na importa??o server-side.");
    } finally {
      setBusy(false);
    }
  }

  function csv() {
    const esc = (v: unknown) =>
      `"${String(v ?? "")
        .replace(/"/g, '""')
        .replace(/^([=+\-@])/, "'$1")}"`;
    const rows = [
      ["Nome", "Telefones", "E-mails", "Site", "CNPJ", "Porte", "Capital Social", "Score"],
      ...leads.map((l) => [
        l.name,
        l.phones.map((p) => p.e164).join(" | "),
        l.emails.map((e) => e.value).join(" | "),
        l.website || "",
        l.cnpj || "",
        l.fiscal?.porte || "",
        l.fiscal?.capitalSocial ? String(l.fiscal.capitalSocial) : "",
        l.score,
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob(["\ufeff" + rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" }),
    );
    Object.assign(document.createElement("a"), {
      href: url,
      download: "leads-descoberta.csv",
    }).click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Motor de Descoberta B2B"
        sub="Busca síncrona real por cidade e nicho (OpenStreetMap, Nominatim, Receita Federal e Google Places)."
      />

      <div className="rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground">
          <strong className="text-foreground">Dica para mais resultados:</strong> o modo gratuito usa OpenStreetMap e Receita Federal. Para buscar milhares de empresas do Google Maps com telefone, site e avaliações, adicione sua chave gratuita do Google Places (US$ 200/mês grátis).
        </span>
        <a
          href="/integracoes"
          className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90 shrink-0"
        >
          Configurar chaves em Integrações →
        </a>
      </div>

      {/* Mapa sempre visível para o vendedor, independentemente da aba ativa */}
      <div className="rounded-xl border bg-card p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-primary" /> Mapa de prospecção · {mapLeads.length}{" "}
            empresa(s) com coordenadas
          </p>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <div className="flex gap-1">
              {([
                ["pan", "Mover"],
                ["circle", "Raio"],
                ["polygon", "Polígono"],
              ] as const).map(([m, l]) => (
                <Button
                  key={m}
                  size="sm"
                  variant={mode === m ? "default" : "outline"}
                  className="h-7 px-2 text-[11px]"
                  onClick={() => setMode(m)}
                >
                  {l}
                </Button>
              ))}
            </div>
            <Button
              size="sm"
              variant={mapProvider === "carto" ? "default" : "outline"}
              className="h-7 px-2 text-[11px]"
              onClick={() => setMapProvider((p) => (p === "carto" ? "osm" : "carto"))}
              title="Camada visual opcional do CARTO. Se falhar, o mapa volta automaticamente ao OpenStreetMap."
            >
              {mapProvider === "carto" ? "CARTO (voltar OSM)" : "CARTO opcional"}
            </Button>
          </div>
        </div>
        <AreaMap
          center={shape?.type === "circle" ? shape.center : CITIES[city]!}
          mode={mode}
          shape={shape ?? { type: "circle", center: CITIES[city]!, radiusKm }}
          onShape={(nextShape) => {
            setShape(nextShape);
            if (nextShape?.type === "circle") setRadiusKm(Math.round(nextShape.radiusKm * 10) / 10);
          }}
          markers={mapLeads.map((l) => ({ lat: l.lat!, lng: l.lng!, label: l.name }))}
          onMarkerClick={(i) => setSelectedMapLeadKey(mapLeads[i]?.key ?? null)}
          selectedMarker={selectedMapIndex >= 0 ? selectedMapIndex : null}
          emptyMessage="Nenhuma empresa com coordenadas nesta área. Amplie o raio, escolha outro nicho ou use a pesquisa progressiva para encontrar mais empresas."
          tileProvider={mapProvider}
          onTileError={() => {
            if (mapProvider === "carto") {
              setMapProvider("osm");
              toast.info(
                "Camada visual CARTO indisponível. Voltamos automaticamente ao OpenStreetMap.",
              );
            }
          }}
          height={320}
        />
        {selectedMapLead && (
          <div className="rounded-lg border bg-muted/30 p-2.5 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold">{selectedMapLead.name}</p>
              <Badge variant="secondary">
                Qualidade {Math.round(selectedMapLead.completeness?.overallScore ?? 0)}/100
              </Badge>
            </div>
            <p className="text-muted-foreground">
              {[selectedMapLead.address, selectedMapLead.city, selectedMapLead.state]
                .filter(Boolean)
                .join(" · ") || "Endereço não informado"}
            </p>
            <div className="flex flex-wrap gap-3">
              <span className="flex items-center gap-1">
                <Phone className="h-3 w-3" />{" "}
                {selectedMapLead.phones?.[0]?.national || "Sem telefone"}
              </span>
              <span className="flex items-center gap-1">
                <Mail className="h-3 w-3" /> {selectedMapLead.emails?.[0]?.value || "Sem e-mail"}
              </span>
              {selectedMapLead.website && (
                <a
                  className="flex items-center gap-1 text-primary hover:underline"
                  href={selectedMapLead.website}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Globe className="h-3 w-3" /> Site oficial
                </a>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Fonte: {(selectedMapLead.sources ?? []).join(", ") || "não informada"} · Descoberto em{" "}
              {selectedMapLead.lastDiscoveredAt
                ? new Date(selectedMapLead.lastDiscoveredAt).toLocaleDateString("pt-BR")
                : "data não registrada"}
            </p>
          </div>
        )}
      </div>

      <div className="flex gap-2 flex-wrap">
        {(
          [
            ["map", "Por área no mapa", MapPin],
            ["bulk", "Lista em lote", ListPlus],
          ] as const
        ).map(([k, label, Icon]) => (
          <Button
            key={k}
            variant={tab === k ? "default" : "outline"}
            size="sm"
            onClick={() => setTab(k)}
          >
            <Icon className="mr-1.5 h-4 w-4" />
            {label}
          </Button>
        ))}
        <Button
          size="sm"
          variant={showHeatMap ? "default" : "outline"}
          onClick={() => setShowHeatMap((v) => !v)}
        >
          <Activity className="mr-1.5 h-4 w-4" />
          Mapa de calor
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void runProgressiveExpansion()}
          disabled={progressive || busy}
        >
          {progressive ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <Compass className="mr-1.5 h-4 w-4" />
          )}
          Pesquisa progressiva (até 50 km)
        </Button>
        {progressive && (
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              progressiveCancelRef.current = true;
            }}
          >
            Parar expansão
          </Button>
        )}
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void runTermCampaign()}
            disabled={campaignBusy || progressive || busy}
            title="Roda buscas separadas por termo/sinônimo para aumentar volume (com dedupe)"
          >
            {campaignBusy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
            {campaignBusy && campaignProgress ? `Campanha ${campaignProgress.done}/${campaignProgress.total}` : "Campanha por termos"}
          </Button>
          <select
            className="h-8 rounded border bg-background px-1 text-[11px]"
            value={campaignMaxTerms}
            onChange={(e) => setCampaignMaxTerms(Number(e.target.value))}
            title="Limite de termos na campanha (controla custo/tempo)"
          >
            {[4,6,8,10,12].map((n) => <option key={n} value={n}>{n} termos</option>)}
          </select>
        </div>
        <label
          className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-[11px] cursor-pointer"
          title="Serper e Firecrawl podem gerar cobrança por consulta. Só são usados se você tiver chave salva no backend e marcar esta opção."
        >
          <input
            type="checkbox"
            checked={allowPaid}
            onChange={(e) => {
              if (
                e.target.checked &&
                !window.confirm(
                  "Atenção: Serper/Firecrawl são provedores pagos e podem gerar cobrança por consulta. Deseja permitir seu uso nesta pesquisa?",
                )
              )
                return;
              setAllowPaid(e.target.checked);
            }}
          />
          Permitir provedores pagos (cobrança)
        </label>
      </div>

      {/* Assistente de IA: interpreta intenção e sugere termos do mesmo segmento */}
      <div className="rounded-xl border bg-card p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-primary" /> Copiloto de pesquisa B2B
          </p>
          <span className="text-[10px] text-muted-foreground">
            Usa a IA já integrada ao CRM · sem API paga adicional
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            className="min-w-[260px] flex-1 text-xs"
            placeholder='Ex: "clínicas de estética e dermatologia de médio porte perto do centro, com telefone e site"'
            value={intentText}
            onChange={(e) => setIntentText(e.target.value)}
            maxLength={1000}
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={aiBusy !== ""}
            onClick={() => void runIntentInterpretation()}
          >
            {aiBusy === "intent" ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            )}
            Interpretar com IA
          </Button>
        </div>
        {intentPreview && (
          <div className="rounded-lg border bg-muted/30 p-2.5 text-xs space-y-2">
            <p className="font-semibold">
              Prévia dos filtros interpretados — revise antes de pesquisar
            </p>
            <div className="flex flex-wrap gap-1">
              {intentPreview.niches.length ? (
                intentPreview.niches.map((n) => (
                  <Badge key={n} variant="secondary">
                    {n}
                  </Badge>
                ))
              ) : (
                <span className="text-muted-foreground">Segmento: não identificado</span>
              )}
              {intentPreview.city && (
                <Badge variant="outline">
                  Cidade: {intentPreview.city}
                  {intentPreview.state ? ` - ${intentPreview.state}` : ""}
                </Badge>
              )}
              {intentPreview.radiusKm && (
                <Badge variant="outline">Raio: {intentPreview.radiusKm} km</Badge>
              )}
              {intentPreview.qualityMin !== null && (
                <Badge variant="outline">Qualidade mín.: {intentPreview.qualityMin}</Badge>
              )}
              {intentPreview.contactPriority.map((c) => (
                <Badge key={c} variant="outline">
                  Contato: {c}
                </Badge>
              ))}
            </div>
            {intentPreview.terms.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                Termos: {intentPreview.terms.join(", ")}
              </p>
            )}
            {intentPreview.notes && (
              <p className="text-[11px] text-muted-foreground">{intentPreview.notes}</p>
            )}
            <div className="flex gap-2">
              <Button size="sm" onClick={applyIntentPreview}>
                Aplicar filtros
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setIntentPreview(null)}>
                Descartar
              </Button>
            </div>
          </div>
        )}
        {/* Bairros × Termos — prospecção máxima */}
        <div className="border-t border-border/40 pt-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-primary" /> Bairros × Termos (prospectar no
              máximo)
            </p>
            <span className="text-[10px] text-muted-foreground">
              {selectedNeighborhoods.size} bairro(s) selecionado(s)
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={osmNeighborhoodsBusy}
              onClick={() => void loadOsmNeighborhoods()}
            >
              {osmNeighborhoodsBusy ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Globe className="mr-1.5 h-3.5 w-3.5 text-primary" />
              )}
              Carregar bairros reais (OSM)
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={aiRegionsBusy}
              onClick={() => void runRegionSuggestions()}
            >
              {aiRegionsBusy ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" />
              )}
              Sugerir bairros com IA
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={diagnosisBusy}
              onClick={() => void runDiagnosis()}
            >
              {diagnosisBusy ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Activity className="mr-1.5 h-3.5 w-3.5 text-primary" />
              )}
              Analisar resultado com IA
            </Button>
          </div>

          {(osmNeighborhoods.length > 0 || selectedNeighborhoods.size > 0) && (
            <div className="rounded-lg border bg-muted/20 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[11px] font-semibold">
                  Bairros selecionados para busca ({selectedNeighborhoods.size})
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[10px]"
                  onClick={() =>
                    setSelectedNeighborhoods(new Set(osmNeighborhoods.map((n) => n.name)))
                  }
                >
                  Selecionar todos
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[10px]"
                  onClick={() => setSelectedNeighborhoods(new Set())}
                >
                  Limpar
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[10px]"
                  onClick={() =>
                    setSelectedNeighborhoods(
                      new Set(osmNeighborhoods.slice(0, 15).map((n) => n.name)),
                    )
                  }
                >
                  Top 15
                </Button>
              </div>
              <div className="max-h-44 overflow-auto rounded border bg-background p-2">
                <div className="flex flex-wrap gap-1.5">
                  {osmNeighborhoods.map((n) => {
                    const active = selectedNeighborhoods.has(n.name);
                    return (
                      <button
                        key={n.name}
                        type="button"
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background hover:bg-muted",
                        )}
                        onClick={() => {
                          setSelectedNeighborhoods((prev) => {
                            const next = new Set(prev);
                            if (next.has(n.name)) next.delete(n.name);
                            else next.add(n.name);
                            return next;
                          });
                        }}
                      >
                        {n.name}
                      </button>
                    );
                  })}
                </div>
              </div>
              {(() => {
                const activeTerms = Array.from(new Set([...niche.split(",").map((s) => s.trim()).filter(Boolean), ...selectedCnaes.map((c) => findCnaeByCode(c)?.description ?? c), ...aiTerms])).filter(Boolean);
                const estPaid = allowPaid ? selectedNeighborhoods.size * Math.max(1, Math.min(paidTermsPerBairro, activeTerms.length || 1)) : 0;
                return (
                  <div className="flex flex-wrap items-center gap-2 rounded-md border bg-background p-2 text-[11px]">
                    <span className="text-muted-foreground">
                      <b className="text-foreground">{activeTerms.length}</b> termo(s) × <b className="text-foreground">{selectedNeighborhoods.size}</b> bairro(s)
                      {allowPaid ? <> • estimativa <b className="text-foreground">~{estPaid}</b> crédito(s) Serper</> : <> • modo grátis</>}
                    </span>
                    {allowPaid && (
                      <label className="flex items-center gap-1 text-muted-foreground">
                        Termos pagos/bairro
                        <select
                          className="h-7 rounded border bg-background px-1 text-[11px]"
                          value={paidTermsPerBairro}
                          onChange={(e) => setPaidTermsPerBairro(Number(e.target.value))}
                          disabled={neighborhoodSearchBusy}
                        >
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n} value={n}>{n}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {activeTerms.length > 0 && (
                      <span className="text-muted-foreground truncate max-w-full" title={activeTerms.join(", ")}>
                        Termos: {activeTerms.slice(0, 6).join(", ")}{activeTerms.length > 6 ? ` +${activeTerms.length - 6}` : ""}
                      </span>
                    )}
                  </div>
                );
              })()}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  disabled={neighborhoodSearchBusy || selectedNeighborhoods.size === 0}
                  onClick={() => void runNeighborhoodSearch()}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {neighborhoodSearchBusy ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Buscar {selectedNeighborhoods.size} bairro(s) × termos
                </Button>
                {neighborhoodSearchBusy && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      neighborhoodCancelRef.current = true;
                      toast.info("Cancelando após o lote atual...");
                    }}
                  >
                    Cancelar
                  </Button>
                )}
                <span className="text-[10px] text-muted-foreground">
                  {allowPaid
                    ? `Serper Maps: ~${Math.max(
                        1,
                        Math.min(
                          3,
                          Array.from(
                            new Set([
                              ...niche
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean),
                              ...aiTerms,
                            ]),
                          ).filter(Boolean).length || 1,
                        ),
                      )} termo(s) × bairro. Confirma antes de consumir créditos.`
                    : "Modo grátis: OSM/Google Places. Ative provedor pago para mais telefone."}
                </span>
              </div>
              {neighborhoodProgress && (
                <div className="rounded-md border bg-background p-2 text-[11px] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      Progresso: {Math.min(neighborhoodProgress.done, neighborhoodProgress.total)}/
                      {neighborhoodProgress.total} bairro(s)
                    </span>
                    <span className="text-muted-foreground">
                      {neighborhoodProgress.leadsSoFar} leads • {neighborhoodProgress.serperCalls}{" "}
                      chamadas Serper
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded bg-muted overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{
                        width: `${Math.max(2, Math.min(100, (neighborhoodProgress.done / Math.max(1, neighborhoodProgress.total)) * 100))}%`,
                      }}
                    />
                  </div>
                  {neighborhoodProgress.currentBatch.length > 0 && (
                    <p className="text-muted-foreground truncate">
                      Lote atual: {neighborhoodProgress.currentBatch.join(", ")}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {aiRegions.length > 0 && (
            <div className="rounded-lg border bg-muted/30 p-2.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">
                  Bairros/regiões sugeridos pela IA — confirme antes de usar
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-6 px-2 text-[10px]"
                  onClick={() => {
                    setSelectedNeighborhoods((prev) => {
                      const next = new Set(prev);
                      aiRegions.forEach((r) => next.add(r));
                      return next;
                    });
                    setOsmNeighborhoods((prev) => {
                      const names = new Set(prev.map((p) => p.name.toLowerCase()));
                      const adds = aiRegions
                        .filter((r) => !names.has(r.toLowerCase()))
                        .map((name) => ({ name, lat: 0, lng: 0 }));
                      return [...prev, ...adds];
                    });
                    toast.success(`${aiRegions.length} bairro(s) adicionados à seleção.`);
                  }}
                >
                  Adicionar à seleção
                </Button>
              </div>
              <div className="flex flex-wrap gap-1">
                {aiRegions.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary font-medium"
                    onClick={() => setAiRegions((p) => p.filter((x) => x !== r))}
                    title="Remover sugestão"
                  >
                    {r} <span className="hover:text-destructive">×</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {perNeighborhoodStats.length > 0 && (
            <div className="rounded-lg border bg-card p-2.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">Resultado por bairro</p>
                <span className="text-[10px] text-muted-foreground">
                  {perNeighborhoodStats.reduce((a, b) => a + b.count, 0)} leads •{" "}
                  {perNeighborhoodStats.reduce((a, b) => a + (b.serperCalls || 0), 0)} Serper
                </span>
              </div>
              <div className="max-h-40 overflow-auto space-y-1">
                {perNeighborhoodStats.map((s) => (
                  <div
                    key={s.neighborhood}
                    className="flex items-center justify-between gap-2 rounded border px-2 py-1"
                  >
                    <span className="truncate">{s.neighborhood}</span>
                    <span
                      className={cn(
                        "text-[11px]",
                        s.error ? "text-red-600" : "text-muted-foreground",
                      )}
                    >
                      {s.error
                        ? `erro: ${s.error}`
                        : `${s.count} leads (${s.raw} brutos${s.serperCalls ? `, ${s.serperCalls} Serper` : ""})`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {diagnosisText && (
            <div className="rounded-lg border bg-muted/30 p-2.5 text-xs space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-primary" /> Análise da IA sobre esta pesquisa
              </p>
              <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">
                {diagnosisText}
              </p>
            </div>
          )}
        </div>

        {progressLog.length > 0 && (
          <div className="rounded-xl border bg-card p-3 text-xs space-y-2">
            <p className="font-semibold flex items-center gap-1.5">
              <Compass className="h-3.5 w-3.5 text-primary" /> Progresso da expansão geográfica
            </p>
            {progressLog.map((p, i) => (
              <div key={i} className="flex flex-wrap gap-x-4 gap-y-1 rounded-md border px-2 py-1.5">
                <span className="font-medium">{p.radiusKm} km</span>
                <span>
                  Novas: <b className="text-emerald-600">{p.newLeads}</b>
                </span>
                <span>Duplicadas: {p.duplicates}</span>
                <span>Brutas: {p.raw}</span>
                <span>Células: {p.cells}</span>
                <span>Pendentes: {p.hasMore ? "sim" : "não"}</span>
              </div>
            ))}
          </div>
        )}

        {searchStats && (
          <div className="rounded-xl border bg-card p-2.5 text-[11px] text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
            <span>
              Fontes gratuitas: OSM {searchStats.sources?.osm ?? 0} · Receita{" "}
              {searchStats.sources?.receita ?? 0} · Site {searchStats.sources?.web ?? 0}
            </span>
            {searchStats.hasGoogleKey && (
              <span>Google Places: {searchStats.sources?.googlePlaces ?? 0}</span>
            )}
            {searchStats.paidUsed && (
              <span className="text-amber-600">
                Pagas: Serper {searchStats.sources?.serper ?? 0} · Firecrawl{" "}
                {searchStats.sources?.firecrawl ?? 0}
              </span>
            )}
            {typeof searchStats.serperCredits === "number" && (
              <span>Créditos Serper: {searchStats.serperCredits}</span>
            )}
            <span>Duplicadas ignoradas: {searchStats.duplicatesIgnored ?? 0}</span>
          </div>
        )}

        {searchStats?.serperCreditWarning && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            <strong>Aviso Serper:</strong> {searchStats.serperCreditWarning}{" "}
            <a
              href="https://serper.dev/dashboard"
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              Abrir painel Serper
            </a>
          </div>
        )}

        {showHeatMap && leads.length > 0 && (
          <div className="rounded-xl border bg-card p-3 text-xs space-y-2">
            <p className="font-semibold">
              Densidade empresarial ({leads.filter((l) => l.lat != null).length} com coordenadas)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {buildHeatGrid(
                leads
                  .filter((l) => l.lat != null && l.lng != null)
                  .map((l) => ({ lat: l.lat!, lng: l.lng!, weight: 1 })),
              )
                .cells.sort((a, b) => b.count - a.count)
                .slice(0, 8)
                .map((c, i) => (
                  <div key={i} className="rounded-lg border p-2">
                    <div className="text-[10px] text-muted-foreground">Região {i + 1}</div>
                    <div className="font-bold">{c.count} empresas</div>
                    <div className="h-1.5 rounded-full bg-muted mt-1 overflow-hidden">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${Math.round(c.intensity * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Intensidade relativa à região mais densa. Use os filtros para refinar por
              nicho/categoria.
            </p>
          </div>
        )}

        {tab === "map" ? (
          <div>
            <div className="space-y-3.5 bg-card p-4 rounded-xl border">
              <label className="block text-xs font-semibold text-foreground">
                Cidade / Município
                <select
                  className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
                  value={city}
                  onChange={(e) => {
                    const nextCity = e.target.value;
                    setCity(nextCity);
                    setShape({ type: "circle", center: CITIES[nextCity]!, radiusKm });
                  }}
                >
                  {Object.keys(CITIES).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>

              <div className="space-y-1.5 pt-1">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={multiCityMode}
                    onChange={(e) => setMultiCityMode(e.target.checked)}
                  />
                  <span>Pesquisa multi-cidade</span>
                </label>
                {multiCityMode && (
                  <div className="space-y-1.5">
                    <div className="flex gap-1.5">
                      <Input
                        className="text-xs"
                        placeholder="Adicionar cidade (ex: Curitiba)"
                        value={multiCityInput}
                        onChange={(e) => setMultiCityInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && multiCityInput.trim()) {
                            e.preventDefault();
                            if (!multiCities.includes(multiCityInput.trim()))
                              setMultiCities((p) => [...p, multiCityInput.trim()]);
                            setMultiCityInput("");
                          }
                        }}
                      />
                      <Button
                        size="sm"
                        type="button"
                        onClick={() => {
                          if (
                            multiCityInput.trim() &&
                            !multiCities.includes(multiCityInput.trim())
                          ) {
                            setMultiCities((p) => [...p, multiCityInput.trim()]);
                            setMultiCityInput("");
                          }
                        }}
                      >
                        +
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {multiCities.map((c) => (
                        <span
                          key={c}
                          className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary font-medium flex items-center gap-1"
                        >
                          {c}
                          <button
                            type="button"
                            onClick={() => setMultiCities((p) => p.filter((x) => x !== c))}
                            className="hover:text-destructive"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                    <Button
                      className="w-full h-9 font-bold text-xs"
                      onClick={runMultiCity}
                      disabled={busy || !multiCities.length}
                    >
                      {busy ? (
                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Radar className="mr-2 h-3.5 w-3.5" />
                      )}
                      Buscar em {multiCities.length} cidade(s)
                    </Button>
                  </div>
                )}
              </div>

              <label className="block text-xs font-semibold text-foreground">
                Raio de busca (ao redor do centro)
                <select
                  className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
                  value={shape?.type === "circle" ? Math.round(shape.radiusKm * 10) / 10 : radiusKm}
                  onChange={(e) => {
                    const nextRadius = Number(e.target.value);
                    setRadiusKm(nextRadius);
                    const currentCenter = shape?.type === "circle" ? shape.center : CITIES[city]!;
                    setShape({ type: "circle", center: currentCenter, radiusKm: nextRadius });
                  }}
                >
                  <option value={5}>5 km (Bairros Centrais)</option>
                  <option value={15}>15 km (Grande parte da cidade)</option>
                  <option value={30}>30 km (Região Metropolitana)</option>
                  <option value={50}>50 km (Macrorregião)</option>
                  {shape?.type === "circle" &&
                    ![5, 15, 30, 50].includes(Math.round(shape.radiusKm * 10) / 10) && (
                      <option value={Math.round(shape.radiusKm * 10) / 10}>
                        {Math.round(shape.radiusKm * 10) / 10} km (Personalizado no mapa)
                      </option>
                    )}
                </select>
              </label>

              <div className="flex gap-1.5">
                {(
                  [
                    ["pan", "Mover"],
                    ["circle", "Raio"],
                    ["polygon", "Polígono"],
                  ] as const
                ).map(([m, l]) => (
                  <Button
                    key={m}
                    size="sm"
                    variant={mode === m ? "default" : "outline"}
                    onClick={() => setMode(m)}
                  >
                    {l}
                  </Button>
                ))}
              </div>

              <label className="block text-xs font-semibold text-foreground">
                Nicho ou segmento de mercado
                <Input
                  className="mt-1"
                  value={niche}
                  maxLength={200}
                  onChange={(e) => setNiche(e.target.value)}
                  placeholder="Ex: pet shop, clínica, restaurante, oficina..."
                />
              </label>

              <div className="space-y-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={aiBusy !== ""}
                  onClick={() => void runAiTermSuggestions()}
                >
                  {aiBusy === "terms" ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" />
                  )}
                  Sugerir termos com IA
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={lookalikeBusy}
                  onClick={() => void runLookalike()}
                  title="Sugere nichos e cidades com base nos seus clientes ganhos"
                >
                  {lookalikeBusy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Target className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />}
                  Lookalike (clientes ganhos)
                </Button>
                {lookalike && lookalike.basedOn > 0 && (
                  <div className="rounded-lg border bg-emerald-500/5 p-2 text-[11px] space-y-1">
                    <p className="font-semibold text-emerald-700">Baseado em {lookalike.basedOn} cliente(s) ganho(s)</p>
                    {lookalike.niches.length > 0 && <p><span className="text-muted-foreground">Nichos:</span> {lookalike.niches.slice(0,5).join(", ")}</p>}
                    {lookalike.cities.length > 0 && <p><span className="text-muted-foreground">Cidades:</span> {lookalike.cities.slice(0,5).join(", ")}</p>}
                    {(lookalike as any).reasons?.length > 0 && <p className="text-muted-foreground">{(lookalike as any).reasons.join(" · ")}</p>}
                  </div>
                )}
                {aiTerms.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border bg-muted/30 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold">
                        {aiTerms.length} termos similares sugeridos (usados na busca)
                      </p>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => setAiTerms([])}
                      >
                        Limpar
                      </Button>
                    </div>
                    <div className="flex max-h-40 flex-wrap gap-1 overflow-y-auto">
                      {aiTerms.map((t) => (
                        <button
                          key={t}
                          type="button"
                          className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary font-medium flex items-center gap-1"
                          title="Remover termo sugerido"
                          onClick={() => setAiTerms((p) => p.filter((x) => x !== t))}
                        >
                          {t} <span className="hover:text-destructive">×</span>
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-1.5">
                      <Input
                        className="h-7 text-[11px]"
                        placeholder="Adicionar termo manualmente"
                        value={customTerm}
                        onChange={(e) => setCustomTerm(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && customTerm.trim()) {
                            e.preventDefault();
                            setAiTerms((p) => [...new Set([...p, customTerm.trim()])].slice(0, 40));
                            setCustomTerm("");
                          }
                        }}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[10px]"
                        onClick={() => {
                          if (!customTerm.trim()) return;
                          setAiTerms((p) => [...new Set([...p, customTerm.trim()])].slice(0, 40));
                          setCustomTerm("");
                        }}
                      >
                        Adicionar
                      </Button>
                    </div>
                  </div>
                )}
                <p className="text-[10px] text-muted-foreground">
                  A IA gera até 30 variações do mesmo segmento. Remova as irrelevantes e adicione
                  termos próprios; todos entram automaticamente na próxima busca.
                </p>
              </div>

              <label className="block text-xs font-semibold text-foreground">
                CNAE / Atividade econômica
                <Input
                  className="mt-1"
                  value={cnaeQuery}
                  onChange={(e) => setCnaeQuery(e.target.value)}
                  placeholder="Código ou descrição (ex: 8640-2/02, laboratório)"
                />
                {cnaeQuery && (
                  <div className="mt-1 max-h-32 overflow-y-auto rounded-md border bg-background text-xs">
                    {searchCnae(cnaeQuery).map((c) => (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => {
                          if (!selectedCnaes.includes(c.code))
                            setSelectedCnaes((p) => [...p, c.code]);
                          setCnaeQuery("");
                        }}
                        className="block w-full px-2 py-1 text-left hover:bg-muted"
                      >
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {c.code}
                        </span>{" "}
                        {c.description}
                      </button>
                    ))}
                  </div>
                )}
                {selectedCnaes.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {selectedCnaes.map((code) => (
                      <span
                        key={code}
                        className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary font-medium flex items-center gap-1"
                      >
                        {code}
                        <button
                          type="button"
                          onClick={() => setSelectedCnaes((p) => p.filter((x) => x !== code))}
                          className="hover:text-destructive"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </label>

              {expand && terms.length > 1 && (
                <div className="flex flex-wrap gap-1">
                  {terms.slice(0, 6).map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary font-medium"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}

              {quickRelated && quickRelated.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                    <Layers className="h-3 w-3 text-primary" />
                    <span>Categorias e vertentes relacionadas:</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {quickRelated.slice(0, 4).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setNiche(cat)}
                        className="rounded-md bg-secondary/80 hover:bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground font-medium transition cursor-pointer"
                        title="Explorar esta categoria relacionada separada"
                      >
                        + {cat}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <Button
                className="w-full h-10 font-bold"
                onClick={() => runArea(false)}
                disabled={busy || continuing}
              >
                {busy ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Radar className="mr-2 h-4 w-4" />
                )}
                {busy ? "Buscando estabelecimentos..." : "Descobrir leads reais"}
              </Button>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Consulta gratuita e direta a dados reais do OpenStreetMap e Receita Federal.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <textarea
              className="min-h-40 w-full rounded-xl border bg-background p-3 text-sm"
              maxLength={60000}
              value={bulk}
              onChange={(e) => setBulk(e.target.value)}
              placeholder={
                "Cole CNPJs, sites ou nomes de empresas (um por linha):\n11.222.333/0001-81\nwww.empresa.com.br\nPadaria Porto Alegre"
              }
            />
            <div className="space-y-2">
              <Input
                type="file"
                accept=".csv,.xlsx,.xls,text/csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const preview = await parseSmartFile(file);
                    setImportPreview(preview);
                    setImportMapping(preview.mapping);
                    toast.success(`${preview.totalRows} linhas detectadas. Revise o mapeamento.`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Falha ao ler CSV");
                    setImportPreview(null);
                  }
                  e.target.value = "";
                }}
              />
              {importPreview && (
                <div className="rounded-xl border bg-card p-3 text-xs space-y-2">
                  <p className="font-semibold">
                    Mapeamento de colunas ({importPreview.totalRows} linhas)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {importPreview.headers.map((h: string) => (
                      <label key={h} className="flex items-center gap-1.5">
                        <span className="truncate text-muted-foreground" title={h}>
                          {h}
                        </span>
                        <select
                          className="ml-auto rounded border bg-background px-1 py-0.5 text-xs"
                          value={importMapping[h]}
                          onChange={(e) => setImportMapping((p) => ({ ...p, [h]: e.target.value }))}
                        >
                          {Object.keys(CANONICAL_LABELS).map((f) => (
                            <option key={f} value={f}>
                              {CANONICAL_LABELS[f as CanonicalField]}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        const rows = applyMapping(importPreview, importMapping as any);
                        const valid = rows.filter((r) => validateImportedRow(r).ok);
                        setLeads(
                          valid.map((r, i) => ({
                            key: `import_${i}`,
                            name: r.name || r.company,
                            categories: r.category ? [r.category] : [],
                            category: r.category || "Comércio/Serviço",
                            phones: r.phone
                              ? [
                                  {
                                    e164: r.phone,
                                    national: r.phone,
                                    ddd: "",
                                    type: "unknown" as const,
                                    whatsappLikely: false,
                                    sources: ["manual" as const],
                                    confirmed: false,
                                  },
                                ]
                              : [],
                            emails: r.email
                              ? [{ value: r.email, sources: ["manual" as const] }]
                              : [],
                            website: r.website,
                            address: r.address,
                            city: r.city,
                            state: r.state,
                            cep: r.cep,
                            cnpj: r.cnpj,
                            socials: {},
                            sources: ["manual" as const],
                            fieldSources: {},
                            triggers: [],
                            score: 50,
                            reviews: [],
                          })) as any,
                        );
                        setImportPreview(null);
                        toast.success(`${valid.length} registro(s) importado(s).`);
                      }}
                    >
                      Importar
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setImportPreview(null)}>
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <Button onClick={runBulk} disabled={busy}>
              {busy ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="mr-2 h-4 w-4" />
              )}
              Processar lista de forma síncrona
            </Button>
            {pending.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Itens não localizados ({pending.length}): {pending.slice(0, 5).join(", ")}
              </p>
            )}
          </div>
        )}

        {note && (
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm text-foreground font-medium">
            {note}
          </div>
        )}

        {searchStats && (
          <div className="space-y-2.5 p-3.5 rounded-xl border bg-card/60 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                <span>Varredura: {leads.length} empresas consolidadas</span>
                {searchStats.duplicatesIgnored != null && searchStats.duplicatesIgnored > 0 && (
                  <span className="text-muted-foreground font-normal">
                    ({searchStats.duplicatesIgnored} duplicações mescladas)
                  </span>
                )}
              </div>
              {searchStats.cellsPending != null && (
                <div className="flex items-center gap-2">
                  <span className="bg-primary/10 text-primary px-2.5 py-0.5 rounded-full font-medium">
                    {searchStats.cellsCompleted || searchStats.cells} regiões varridas
                  </span>
                  {searchStats.cellsPending > 0 ? (
                    <span className="bg-amber-500/10 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 rounded-full font-medium">
                      {searchStats.cellsPending} quadrantes na fila
                    </span>
                  ) : (
                    <span className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 rounded-full font-medium">
                      100% da área concluída
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span className="font-semibold text-muted-foreground mr-1">Fontes consultadas:</span>
              {searchStats.sources && searchStats.sources.googlePlaces > 0 && (
                <Badge
                  variant="outline"
                  className="gap-1.5 border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300 font-medium"
                >
                  <Sparkles className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                  Google Places: {searchStats.sources.googlePlaces}
                </Badge>
              )}
              {searchStats.sources && searchStats.sources.osm > 0 && (
                <Badge
                  variant="outline"
                  className="gap-1.5 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-medium"
                >
                  <MapPin className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  Mapa / OSM: {searchStats.sources.osm}
                </Badge>
              )}
              {searchStats.sources && searchStats.sources.web > 0 && (
                <Badge
                  variant="outline"
                  className="gap-1.5 border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300 font-medium"
                >
                  <Globe className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                  Presença Web: {searchStats.sources.web}
                </Badge>
              )}
              {searchStats.sources && searchStats.sources.receita > 0 && (
                <Badge
                  variant="outline"
                  className="gap-1.5 border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-medium"
                >
                  <Building2 className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                  Receita Federal: {searchStats.sources.receita}
                </Badge>
              )}
            </div>
          </div>
        )}

        {searchStats && !searchStats.hasGoogleKey && (
          <div className="flex items-center justify-between rounded-xl border border-muted bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 text-primary shrink-0" />
              <span>
                <strong>Modo Gratuito Ativo:</strong> Exibindo dados públicos do OpenStreetMap e
                Web. Para turbinar com avaliações e telefones diretos do Google Maps, conecte sua
                chave.
              </span>
            </div>
            <Link
              to="/integracoes"
              className="font-semibold text-primary underline ml-2 shrink-0 hover:opacity-80"
            >
              Configurar Google Places
            </Link>
          </div>
        )}

        {enrichStats && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-800 dark:text-emerald-200 font-semibold">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>
                <strong>Enriquecimento em lote concluído com sucesso:</strong> {enrichStats.cnpjs}{" "}
                CNPJ(s) verificados, {enrichStats.whatsapps} WhatsApp(s) e {enrichStats.sites} sites
                analisados.
              </span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs text-emerald-800 dark:text-emerald-200"
              onClick={() => setEnrichStats(null)}
            >
              Fechar
            </Button>
          </div>
        )}

        {enrichProgress && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 font-semibold animate-pulse">
            <Loader2 className="h-4 w-4 animate-spin" />
            {enrichProgress}
          </div>
        )}

        {leads.length > 0 && (
          <div className="space-y-3.5">
            {/* Relatório de Atualização da Pesquisa */}
            {updateReport && (
              <div className="rounded-2xl border border-blue-500/30 bg-blue-500/5 p-4 text-xs text-foreground space-y-3 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-500/20 pb-2.5">
                  <div className="flex items-center gap-2 font-bold text-sm text-blue-900 dark:text-blue-300">
                    <RefreshCw className="h-4 w-4 text-blue-600 animate-spin-reverse" />
                    <span>
                      Relatório da Atualização (
                      {updateReport.mode === "full_discovery"
                        ? "Redescoberta Completa"
                        : "Atualização Rápida de Dados"}
                      )
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Clock className="h-3 w-3" />{" "}
                      {new Date(updateReport.timestamp).toLocaleTimeString("pt-BR")}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => setUpdateReport(null)}
                    >
                      Fechar
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center text-xs">
                  <div className="p-2.5 rounded-xl bg-background border shadow-2xs">
                    <span className="block text-muted-foreground text-[11px] font-medium">
                      Novas Empresas
                    </span>
                    <span className="text-lg font-extrabold text-emerald-600">
                      +{updateReport.newLeadsCount}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-background border shadow-2xs">
                    <span className="block text-muted-foreground text-[11px] font-medium">
                      Empresas Atualizadas
                    </span>
                    <span className="text-lg font-extrabold text-blue-600">
                      {updateReport.updatedLeadsCount}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-background border shadow-2xs">
                    <span className="block text-muted-foreground text-[11px] font-medium">
                      Novas Filiais Identificadas
                    </span>
                    <span className="text-lg font-extrabold text-purple-600">
                      {updateReport.newBranchesCount}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-background border shadow-2xs">
                    <span className="block text-muted-foreground text-[11px] font-medium">
                      Duplicações Evitadas
                    </span>
                    <span className="text-lg font-extrabold text-amber-600">
                      {updateReport.duplicatesAvoided}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-muted-foreground">
                  <span>
                    Novos contatos adicionados:{" "}
                    <strong className="text-foreground">{updateReport.newContactsCount}</strong>
                  </span>
                  <span>
                    Campos complementados:{" "}
                    <strong className="text-foreground">
                      {updateReport.complementedFieldsCount}
                    </strong>
                  </span>
                  <span>
                    Empresas inalteradas:{" "}
                    <strong className="text-foreground">{updateReport.unchangedLeadsCount}</strong>
                  </span>
                  {updateReport.conflictsCount > 0 && (
                    <span className="text-amber-700 dark:text-amber-300 font-bold flex items-center gap-1 bg-amber-500/10 px-2 py-0.5 rounded-md">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />{" "}
                      {updateReport.conflictsCount} divergência(s) detectada(s)
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Barra de Ações em Lote e Atualização Inteligente */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span><strong className="text-foreground">{displayedLeads.length}</strong> exibidos</span>
              <span>• <strong className="text-emerald-600">{displayedLeads.filter((l) => !isInFunnel(l)).length}</strong> novos no funil</span>
              <span>• <strong className="text-slate-600">{displayedLeads.filter((l) => isInFunnel(l)).length}</strong> já no CRM</span>
              <span>• <strong className="text-green-600">{displayedLeads.filter((l) => (l.phones ?? []).some((p) => p.whatsappLikely)).length}</strong> c/ WhatsApp</span>
              <span>• <strong className="text-sky-600">{displayedLeads.filter((l) => (l.emails ?? []).length > 0).length}</strong> c/ e-mail</span>
              <span>• <strong className="text-amber-600">{displayedLeads.filter((l) => (l.score ?? 0) >= 60).length}</strong> score 60+</span>
              {sel.size > 0 && <span>• <strong className="text-primary">{sel.size}</strong> selecionados</span>}
            </div>
            {crmImportReport && (
              <div className="rounded-xl border bg-muted/20 p-3 text-xs space-y-1">
                <div className="font-semibold">Relatório de importação</div>
                <div className="flex flex-wrap gap-3 text-muted-foreground">
                  <span>Criados: <strong className="text-emerald-600">{crmImportReport.created}</strong></span>
                  <span>Ignorados: <strong>{crmImportReport.ignored}</strong></span>
                  <span>Suprimidos: <strong className="text-amber-600">{crmImportReport.suppressed}</strong></span>
                  <span>Erros: <strong className="text-destructive">{crmImportReport.errors}</strong></span>
                </div>
                {crmImportReport.created > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-muted-foreground">Cadência pós-descoberta:</span>
                    <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => {
                      const first = (crmImportReport.results || []).find((r: any) => r.status === "criado");
                      if (!first) return;
                      const lead = chosen.find((l) => l.key === first.key) || chosen[0];
                      const phone = (lead?.phones?.find((p:any)=>p.whatsappLikely) || lead?.phones?.[0])?.e164;
                      if (phone) window.open(`https://wa.me/${String(phone).replace(/\D/g,"")}?text=${encodeURIComponent(`Olá ${lead?.name || ""}, tudo bem? Vi sua empresa e queria entender se faz sentido conversarmos.`)}`, "_blank");
                      else toast.info("Lead criado sem WhatsApp/telefone. Configure canal ou use e-mail.");
                    }}>Abrir WhatsApp (1º criado)</Button>
                    <span className="text-muted-foreground">Sem envio automático; só abre canal quando disponível.</span>
                  </div>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setSel(
                    sel.size === displayedLeads.length
                      ? new Set()
                      : new Set(displayedLeads.map((l) => l.key)),
                  )
                }
              >
                {sel.size === displayedLeads.length ? "Desmarcar todos" : "Selecionar todos"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSel(new Set(displayedLeads.filter((l) => !isInFunnel(l)).map((l) => l.key)))}
                title="Seleciona apenas leads que ainda não estão no funil"
              >
                Só novos
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSel(new Set(displayedLeads.filter((l) => (l.phones ?? []).length > 0 || (l.emails ?? []).length > 0).map((l) => l.key)))}
                title="Seleciona leads com telefone ou e-mail"
              >
                Prontos p/ contato
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSel(new Set(displayedLeads.filter((l) => ((l.phones ?? []).length > 0 || (l.emails ?? []).length > 0) && !isInFunnel(l) && (l.score ?? 0) >= 45).map((l) => l.key)))}
                title="Seleciona leads acionáveis, novos no funil e com score mínimo"
              >
                Prontos p/ ação
              </Button>

              {/* BOTÃO ATUALIZAR PESQUISA (COMPLETO) */}
              <Button
                size="sm"
                variant="default"
                disabled={updatingSearch || busy}
                onClick={() => handleUpdateSearch("full_discovery")}
                className="gap-1.5 font-bold shadow-xs bg-blue-600 hover:bg-blue-700 text-white"
                title="Reexecuta a varredura geográfica incorporando novas empresas e filiais, sem duplicar as existentes"
              >
                {updatingSearch ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Atualizar pesquisa
              </Button>

              {/* BOTÃO ATUALIZAR DADOS (RÁPIDO) */}
              <Button
                size="sm"
                variant="outline"
                disabled={updatingSearch || busy}
                onClick={() => handleUpdateSearch("data_only")}
                className="gap-1.5 font-semibold border-blue-500/30 text-blue-700 dark:text-blue-300 hover:bg-blue-500/10"
                title="Atualiza e complementa os dados cadastrais das empresas já encontradas nesta pesquisa"
              >
                <Zap className="h-3.5 w-3.5 text-blue-600" />
                Atualizar apenas dados
              </Button>

              {lastUpdatedDate && (
                <span className="text-[11px] text-muted-foreground flex items-center gap-1 px-1">
                  <Clock className="h-3 w-3 text-muted-foreground" />
                  Atualizado às {lastUpdatedDate}
                </span>
              )}

              {cursor?.hasMore && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={continuing || busy}
                  onClick={() => runArea(true)}
                  className="gap-2 border-primary/40 bg-primary/10 text-primary font-bold hover:bg-primary/20"
                >
                  {continuing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Compass className="h-4 w-4 text-primary" />
                  )}
                  Continuar varredura ({cursor.pendingCells.length} quadrantes pendentes)
                </Button>
              )}

              <Button
                size="sm"
                variant="default"
                disabled={enrichingBatch}
                onClick={() => runBatchEnrich(false)}
                className="gap-1.5 font-bold shadow-xs bg-amber-600 hover:bg-amber-700 text-white"
              >
                {enrichingBatch ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Zap className="h-3.5 w-3.5 text-white" />
                )}
                Enriquecer todas ({leads.length})
              </Button>

              {chosen.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={enrichingBatch}
                  onClick={() => runBatchEnrich(true)}
                  className="gap-1.5 font-semibold"
                >
                  <Zap className="h-3.5 w-3.5 text-amber-500" />
                  Enriquecer selecionadas ({chosen.length})
                </Button>
              )}

              <Button
                size="sm"
                disabled={!chosen.length || busy}
                onClick={toPipeline}
                className="font-semibold"
              >
                Enviar {chosen.length} ao funil
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!chosen.length || busy}
                onClick={() => void importToCrmServer()}
                title="Importa no servidor com relatório criado/ignorado/suprimido/erro"
              >
                Importar c/ relatório
              </Button>

              <Button size="sm" variant="outline" disabled={!chosen.length || busy} onClick={save}>
                Salvar ficha completa
              </Button>

              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  const name = prompt("Nome da pesquisa:");
                  if (!name || !app.tenantId) return;
                  const params = {
                    niches: niche.split(",").map((x) => x.trim()).filter(Boolean),
                    cities: multiCities.length ? multiCities : [city],
                    state, radiusKm, expand, contactFilter, cnaes: selectedCnaes,
                  };
                  try {
                    const r = await saveB2BSavedSearchRef({ data: { tenantId: app.tenantId, name, params, shared: false, lastRunAt: new Date().toISOString(), lastResultCount: leads.length, lastNewCount: displayedLeads.filter((l)=>!isInFunnel(l)).length } as any });
                    if (!(r as any).error && (r as any).search) {
                      const s: any = (r as any).search;
                      setSavedSearchesSource("db");
                      setSavedSearches((prev) => [{ id: s.id, name: s.name, tenantId: s.tenant_id, createdBy: s.user_id, createdAt: s.created_at, updatedAt: s.updated_at, params: s.params || {}, shared: !!s.shared, lastRunAt: s.last_run_at, lastResultCount: s.last_result_count }, ...prev]);
                      toast.success(`Pesquisa "${name}" salva.`);
                      return;
                    }
                  } catch {}
                  const s = saveSearch({ name, tenantId: app.tenantId, createdBy: (app as any).currentUserId || "anon", params, shared: false, lastRunAt: new Date().toISOString(), lastResultCount: leads.length } as any);
                  setSavedSearchesSource("local");
                  setSavedSearches(listSavedSearches(app.tenantId));
                  toast.success(`Pesquisa "${s.name}" salva (local).`);
                }}
              >
                Salvar pesquisa
              </Button>
              <Button size="sm" variant="outline" onClick={() => exportLeadsCsv(leads as any)}>
                <Download className="mr-1.5 h-4 w-4" />
                CSV completo
              </Button>
            </div>

            {savedSearches.length > 0 && (
              <div className="rounded-xl border bg-muted/20 p-3 space-y-2">
                <p className="text-xs font-semibold">Pesquisas salvas</p>
                <div className="flex flex-wrap gap-2">
                  {savedSearches.slice(0, 8).map((s) => (
                    <div key={s.id} className="flex items-center gap-1 rounded-lg border bg-background px-2 py-1 text-[11px]">
                      <button
                        type="button"
                        className="font-medium hover:underline text-left"
                        title={`Rodar novamente: ${s.name}`}
                        onClick={() => {
                          const p = s.params || ({} as any);
                          if (p.niches?.length) setNiche(p.niches.join(", "));
                          if (p.cities?.length) { setCity(p.cities[0]); setMultiCities(p.cities.slice(1)); }
                          if (p.state) setState(p.state);
                          if (typeof p.radiusKm === "number") setRadiusKm(p.radiusKm);
                          if (typeof p.expand === "boolean") setExpand(p.expand);
                          if (p.cnaes) setSelectedCnaes(p.cnaes);
                          toast.success(`Pesquisa "${s.name}" carregada. Clique em Buscar.`);
                        }}
                      >
                        {s.name}
                      </button>
                      {s.lastRunAt && <span className="text-muted-foreground">? {new Date(s.lastRunAt).toLocaleDateString("pt-BR")}</span>}
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-destructive ml-1"
                        onClick={async () => {
                          if (savedSearchesSource === "db" && app.tenantId) {
                            try { await deleteB2BSavedSearchRef({ data: { tenantId: app.tenantId, id: s.id } }); } catch {}
                            setSavedSearches((prev) => prev.filter((x: any) => x.id !== s.id));
                          } else {
                            deleteSavedSearch(s.id);
                            setSavedSearches(listSavedSearches(app.tenantId || "default"));
                          }
                        }}
                        title="Excluir"
                      >?</button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {compareMode && compareKeys.size >= 2 && (
              <div className="rounded-xl border bg-card p-3 text-xs space-y-2 overflow-x-auto">
                <div className="flex items-center justify-between">
                  <p className="font-semibold">Comparação ({compareKeys.size} empresas)</p>
                  <Button size="sm" variant="ghost" onClick={() => setCompareKeys(new Set())}>
                    Limpar
                  </Button>
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b">
                      <th className="py-1 text-left">Campo</th>
                      {leads
                        .filter((l) => compareKeys.has(l.key))
                        .map((l) => (
                          <th key={l.key} className="py-1 text-left">
                            {l.name}
                          </th>
                        ))}
                    </tr>
                  </thead>
                  <tbody>
                    {buildComparison(leads.filter((l) => compareKeys.has(l.key))).map((row) => (
                      <tr key={row.field} className="border-b">
                        <td className="py-1 font-medium">{row.field}</td>
                        {row.values.map((v, i) => (
                          <td
                            key={i}
                            className={`py-1 ${row.highlight ? "text-primary font-semibold" : ""}`}
                          >
                            {v ?? "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Barra de Filtros Empresariais, Situação de Atualização e Ordenação */}
            <div className="flex flex-col gap-2.5 p-3 rounded-xl border bg-card/60 shadow-2xs">
              {/* Linha 1: Filtros de Situação e Atualização */}
              <div className="flex flex-wrap items-center gap-1.5 border-b pb-2">
                <span className="text-xs font-semibold text-muted-foreground mr-1">
                  Situação / Atualização:
                </span>
                <button
                  type="button"
                  onClick={() => setUpdateFilter("todas")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                    updateFilter === "todas"
                      ? "bg-secondary text-secondary-foreground shadow-xs font-bold"
                      : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  Todas ({updateCounts.todas})
                </button>
                <button
                  type="button"
                  onClick={() => setUpdateFilter("novas")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                    updateFilter === "novas"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  Novas nesta atualização ({updateCounts.novas})
                </button>
                <button
                  type="button"
                  onClick={() => setUpdateFilter("atualizadas")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                    updateFilter === "atualizadas"
                      ? "bg-blue-600 text-white shadow-xs"
                      : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  Atualizadas ({updateCounts.atualizadas})
                </button>
                <button
                  type="button"
                  onClick={() => setUpdateFilter("desatualizadas")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                    updateFilter === "desatualizadas"
                      ? "bg-amber-600 text-white shadow-xs"
                      : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  Dados desatualizados ({updateCounts.desatualizadas})
                </button>
                <button
                  type="button"
                  onClick={() => setUpdateFilter("incompletas")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                    updateFilter === "incompletas"
                      ? "bg-purple-600 text-white shadow-xs"
                      : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  Incompletas ({updateCounts.incompletas})
                </button>
                {updateCounts.conflitos > 0 && (
                  <button
                    type="button"
                    onClick={() => setUpdateFilter("conflitos")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      updateFilter === "conflitos"
                        ? "bg-red-600 text-white shadow-xs"
                        : "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300"
                    }`}
                  >
                    Divergências ({updateCounts.conflitos})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-xs font-semibold text-muted-foreground mr-1">
                  Contato/dados:
                </span>
                {(
                  [
                    "todos",
                    "prontos_contato",
                    "com_whatsapp",
                    "com_email",
                    "com_site",
                    "com_cnpj",
                    "com_telefone",
                    "analisadas",
                    "melhor_qualidade",
                    "sem_site",
                    "sem_whatsapp",
                    "bem_avaliados",
                    "sem_https",
                    "site_fora_ar",
                    "recem_abertas",
                    "prontos_acao",
                  ] as const
                ).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setContactFilter(f)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      contactFilter === f
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {f === "todos"
                      ? "Todos"
                      : f === "prontos_contato"
                        ? "Prontos p/ contato"
                        : f === "com_whatsapp"
                          ? "Com WhatsApp"
                          : f === "com_email"
                          ? "Com e-mail"
                          : f === "com_site"
                            ? "Com site"
                            : f === "com_cnpj"
                              ? "Com CNPJ"
                              : f === "com_telefone"
                                ? "Com telefone"
                                : f === "analisadas"
                                  ? "Analisadas"
                                  : f === "melhor_qualidade"
                                    ? "Melhor qualidade"
                                    : f === "sem_site"
                                      ? "Sem site (oportunidade)"
                                      : f === "sem_whatsapp"
                                        ? "Sem WhatsApp"
                                        : f === "bem_avaliados"
                                          ? "Bem avaliados (4.2+)"
                                          : f === "sem_https"
                                            ? "Sem HTTPS"
                                            : f === "site_fora_ar"
                                              ? "Site fora do ar"
                                              : f === "recem_abertas"
                                                ? "Recém-abertas (<1 ano)"
                                                : f === "prontos_acao"
                                                  ? "Prontos p/ ação"
                                                  : f}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground mr-1">
                    Porte e estrutura:
                  </span>
                  <button
                    type="button"
                    onClick={() => setEnterpriseFilter("todas")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      enterpriseFilter === "todas"
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    Todas ({filterCounts.todas})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnterpriseFilter("redes")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      enterpriseFilter === "redes"
                        ? "bg-blue-600 text-white shadow-xs"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    Redes e franquias ({filterCounts.redes})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnterpriseFilter("independentes")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      enterpriseFilter === "independentes"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    Empresas independentes ({filterCounts.independentes})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnterpriseFilter("matrizes")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      enterpriseFilter === "matrizes"
                        ? "bg-purple-600 text-white shadow-xs"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    Matrizes ({filterCounts.matrizes})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnterpriseFilter("filiais")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      enterpriseFilter === "filiais"
                        ? "bg-amber-600 text-white shadow-xs"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    Filiais ({filterCounts.filiais})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnterpriseFilter("grandes")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      enterpriseFilter === "grandes"
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    Grandes ({filterCounts.grandes})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnterpriseFilter("pmes")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      enterpriseFilter === "pmes"
                        ? "bg-teal-600 text-white shadow-xs"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    PMEs ({filterCounts.pmes})
                  </button>
                </div>

                {/* Seletor de Ordenação */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-xs font-semibold text-muted-foreground">Ordenar:</span>
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    aria-label="Critério de ordenação de resultados"
                    className="rounded-lg border bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer"
                  >
                    <option value="recomendada">
                      Recomendada (Relevância + Potencial + Diversidade)
                    </option>
                    <option value="relevancia">Mais relevantes para o nicho</option>
                    <option value="potencial">Maior potencial comercial Alliar</option>
                    <option value="porte">Maiores empresas</option>
                    <option value="redes">Redes e franquias</option>
                    <option value="independentes">Empresas independentes</option>
                    <option value="completude">Mais informações disponíveis</option>
                    <option value="recentes">Mais recentes descobertas</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
              {displayedLeads.map((l) => {
                const mainPhone = l.phones.find((p) => p.whatsappLikely) ?? l.phones[0];
                const phoneDigits = (mainPhone?.e164 || "").replace(/\D/g, "");
                const isSelected = sel.has(l.key);
                const alreadyInCrm = isInFunnel(l);
                const multiSource = (l.sources ?? []).length > 1;
                const needsEnrichment = (l.completeness?.overallScore ?? 100) < 60;

                return (
                  <div
                    key={l.key}
                    className={`rounded-2xl border bg-card p-4 shadow-sm transition hover:shadow-md flex flex-col justify-between ${
                      isSelected ? "ring-2 ring-primary border-primary" : ""
                    }`}
                  >
                    <div>
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 rounded border-gray-300 text-primary"
                          checked={isSelected}
                          onChange={() =>
                            setSel((s) => {
                              const n = new Set(s);
                              n.has(l.key) ? n.delete(l.key) : n.add(l.key);
                              return n;
                            })
                          }
                        />
                        {compareMode && (
                          <input
                            type="checkbox"
                            className="mt-1 h-4 w-4 rounded border-gray-300 text-amber-500"
                            checked={compareKeys.has(l.key)}
                            onChange={() =>
                              setCompareKeys((s) => {
                                const n = new Set(s);
                                if (n.has(l.key)) n.delete(l.key);
                                else if (n.size < 3) n.add(l.key);
                                else toast.info("Máximo de 3 empresas para comparação.");
                                return n;
                              })
                            }
                            title="Selecionar para comparação"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <h3 className="truncate font-bold text-sm text-foreground">
                                {l.displayName || l.name}
                              </h3>
                              {l.brandName && l.unitName && (
                                <p className="text-[11px] text-muted-foreground truncate font-medium mt-0.5">
                                  Marca:{" "}
                                  <span className="text-foreground font-semibold">
                                    {l.brandName}
                                  </span>{" "}
                                  · {l.unitName}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {l.updateStatus === "nova" && (
                                <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
                                  <Sparkles className="h-2.5 w-2.5" /> Nova
                                </span>
                              )}
                              {l.updateStatus === "atualizada" && (
                                <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-300 dark:border-blue-800 flex items-center gap-1">
                                  <Check className="h-2.5 w-2.5" /> Atualizada
                                </span>
                              )}
                              {l.updateStatus === "conflito" && (
                                <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300 border border-red-300 dark:border-red-800 flex items-center gap-1">
                                  <AlertTriangle className="h-2.5 w-2.5" /> Divergência
                                </span>
                              )}
                              {l.updateStatus === "desatualizada" && (
                                <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800 flex items-center gap-1">
                                  <Clock className="h-2.5 w-2.5" /> Desatualizada
                                </span>
                              )}
                              {multiSource && (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800 flex items-center gap-1"
                                  title={`Encontrada novamente por outra fonte: ${(l.sources ?? []).join(", ")}`}
                                >
                                  <Layers className="h-2.5 w-2.5" /> 2+ fontes
                                </span>
                              )}
                              {alreadyInCrm && (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600 flex items-center gap-1"
                                  title="J? existe no funil (CNPJ/telefone/e-mail/dom?nio)"
                                >
                                  <UserCheck className="h-2.5 w-2.5" /> Já no CRM
                                </span>
                              )}
                              {needsEnrichment && (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[10px] font-extrabold bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border border-orange-300 dark:border-orange-800 flex items-center gap-1"
                                  title="Ficha incompleta: selecione e use o enriquecimento"
                                >
                                  <AlertCircle className="h-2.5 w-2.5" /> Enriquecer
                                </span>
                              )}
                              {l.completeness && (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold border flex items-center gap-1 ${
                                    l.completeness.overallScore >= 80
                                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800"
                                      : l.completeness.overallScore >= 50
                                        ? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border-blue-300 dark:border-blue-800"
                                        : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border-amber-300 dark:border-amber-800"
                                  }`}
                                  title={`Completude da ficha: ${l.completeness.overallScore}% (${l.completeness.status})`}
                                >
                                  <ShieldCheck className="h-3 w-3" />
                                  Ficha {l.completeness.overallScore}%
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="truncate text-xs text-muted-foreground mt-1">
                            {l.category ?? l.categories[0] ?? "Comércio/Serviço"}
                            {l.neighborhood ? ` · Bairro ${l.neighborhood}` : ""}
                            {l.city ? ` · ${l.city}` : ""}
                            {l.address && !l.neighborhood ? ` · ${l.address}` : ""}
                          </p>
                        </div>
                      </label>

                      {/* Pontuações Separadas: Relevância de Nicho e Potencial Comercial Alliar */}
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pt-2 border-t">
                        <span
                          className="rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/25 px-2 py-0.5 text-[11px] font-bold flex items-center gap-1"
                          title="Aderência real ao segmento pesquisado (sem penalizar pequenas empresas)"
                        >
                          <Target className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                          Relevância: {l.relevanceScore ?? 80}%
                        </span>
                        <span
                          className="rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 px-2 py-0.5 text-[11px] font-bold flex items-center gap-1"
                          title="Oportunidade para serviços da Alliar (Sites, Tráfego, Google Maps, WhatsApp)"
                        >
                          <TrendingUp className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                          Potencial Alliar: {l.commercialScore ?? 75}%
                        </span>
                      </div>

                      {/* Transparência e Motivos Objetivos de Cada Score */}
                      <div className="mt-2.5 space-y-1.5 text-xs">
                        {/* Motivos da Relevância */}
                        {l.relevanceReasons && l.relevanceReasons.length > 0 && (
                          <div className="rounded-lg bg-blue-50/50 dark:bg-blue-950/20 p-2 border border-blue-100 dark:border-blue-900/30">
                            <div className="font-semibold text-blue-900 dark:text-blue-300 flex items-center gap-1 text-[11px]">
                              <Target className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                              <span>Por que é relevante:</span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-blue-800 dark:text-blue-200 leading-tight">
                              {l.relevanceReasons[0]}
                            </p>
                          </div>
                        )}

                        {/* Oportunidades Concretas Alliar */}
                        {l.serviceOpportunities && l.serviceOpportunities.length > 0 && (
                          <div className="rounded-lg bg-amber-50/50 dark:bg-amber-950/20 p-2 border border-amber-100 dark:border-amber-900/30">
                            <div className="font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1 text-[11px]">
                              <TrendingUp className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                              <span>Oportunidades Alliar detectadas:</span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {l.serviceOpportunities.slice(0, 2).map((opp, idx) => (
                                <span
                                  key={idx}
                                  className="rounded bg-amber-100/80 dark:bg-amber-900/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-200"
                                >
                                  ✓ {opp}
                                </span>
                              ))}
                            </div>
                            {l.commercialReasons && l.commercialReasons.length > 0 && (
                              <p className="mt-1 text-[10.5px] text-amber-800/80 dark:text-amber-300/80 leading-tight">
                                {l.commercialReasons[0]}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Evidências / Proveniência */}
                      {l.fieldSources && Object.keys(l.fieldSources).length > 0 && (
                        <div className="mt-2 rounded-lg border bg-muted/20 p-2 text-[10.5px]">
                          <div className="font-semibold text-muted-foreground mb-1">Evidências por campo</div>
                          <div className="space-y-0.5">
                            {Object.entries(l.fieldSources).slice(0, 6).map(([field, meta]: any) => (
                              <div key={field} className="flex items-center justify-between gap-2">
                                <span className="text-muted-foreground truncate">{field}</span>
                                <span className="truncate text-foreground/80">{String(meta?.source || meta?.sources?.[0] || "—")}{meta?.confidence ? ` · ${meta.confidence}` : ""}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Informações de contato e canais segregados */}
                      <div className="mt-3 space-y-1.5 text-xs border-t pt-2.5">
                        {/* WhatsApp Direto */}
                        {(l.contactChannels?.whatsapp ||
                          (mainPhone && phoneDigits.length >= 10)) && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-foreground font-medium truncate">
                              <MessageCircle className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              WhatsApp:{" "}
                              {l.contactChannels?.whatsapp ||
                                mainPhone?.national ||
                                mainPhone?.e164}
                            </span>
                            <a
                              href={`https://wa.me/${(l.contactChannels?.whatsapp || phoneDigits).replace(/\D/g, "").replace(/^(?!55)/, "55")}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full hover:bg-emerald-200 transition shrink-0"
                            >
                              Chat
                            </a>
                          </div>
                        )}

                        {/* Celular / Fixo */}
                        {l.contactChannels?.landline && (
                          <div className="flex items-center gap-1.5 text-foreground font-medium truncate">
                            <Phone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span>Fixo: {l.contactChannels.landline}</span>
                          </div>
                        )}
                        {!l.contactChannels && mainPhone && !mainPhone.whatsappLikely && (
                          <div className="flex items-center gap-1.5 text-foreground font-medium truncate">
                            <Phone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span>Fixo: {mainPhone.national || mainPhone.e164}</span>
                          </div>
                        )}

                        {/* Tags comerciais */}
                        <div className="flex flex-wrap items-center gap-1 pt-1">
                          {getAnnotation(app.tenantId || "default", l.key)?.tags?.map((t) => (
                            <span
                              key={t}
                              className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary font-medium flex items-center gap-0.5"
                            >
                              {t}
                              <button
                                type="button"
                                onClick={() => removeTag(app.tenantId || "default", l.key, t)}
                                className="hover:text-destructive"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                          <select
                            className="rounded border bg-background px-1 py-0.5 text-[10px]"
                            value=""
                            onChange={(e) => {
                              if (e.target.value)
                                addTag(app.tenantId || "default", l.key, e.target.value);
                            }}
                          >
                            <option value="">+ tag</option>
                            {SUGGESTED_TAGS.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>
                        {l.contactChannels?.commercialEmail && (
                          <div className="flex items-center gap-1.5 truncate">
                            <Mail className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                            <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                              Comercial:
                            </span>
                            <a
                              href={`mailto:${l.contactChannels.commercialEmail}`}
                              className="truncate hover:underline text-foreground"
                            >
                              {l.contactChannels.commercialEmail}
                            </a>
                          </div>
                        )}
                        {l.contactChannels?.supportEmail &&
                          l.contactChannels.supportEmail !== l.contactChannels.commercialEmail && (
                            <div className="flex items-center gap-1.5 truncate">
                              <Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              <span className="text-[11px] font-medium text-muted-foreground">
                                Atendimento:
                              </span>
                              <a
                                href={`mailto:${l.contactChannels.supportEmail}`}
                                className="truncate hover:underline text-muted-foreground"
                              >
                                {l.contactChannels.supportEmail}
                              </a>
                            </div>
                          )}
                        {!l.contactChannels && l.emails[0] && (
                          <div className="flex items-center gap-1.5 truncate">
                            <Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <a
                              href={`mailto:${l.emails[0].value}`}
                              className="truncate hover:underline text-muted-foreground"
                            >
                              {l.emails[0].value}
                            </a>
                          </div>
                        )}

                        {/* Site ou Aviso de Empresa Sem Site */}
                        {l.website ? (
                          <div className="flex items-center gap-1.5 truncate">
                            <Globe className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                            <a
                              href={l.website}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="truncate text-blue-600 underline"
                            >
                              {l.website.replace(/^https?:\/\//, "")}
                            </a>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-muted-foreground text-[11px]">
                            <Globe className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
                            <span className="italic">
                              Sem site (enriquecido via fontes públicas)
                            </span>
                          </div>
                        )}

                        {/* CNPJ e Situação */}
                        {l.cnpj && (
                          <div className="flex items-center gap-1.5 text-muted-foreground text-[11px]">
                            <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span className="truncate">CNPJ {l.cnpj}</span>
                            {l.fiscal?.situacao && (
                              <span
                                className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                                  /ativa/i.test(l.fiscal.situacao)
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                    : "bg-red-100 text-red-800"
                                }`}
                              >
                                {l.fiscal.situacao}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Badges de Identidade Empresarial e Qualificação Real */}
                    <div className="mt-2.5 flex flex-wrap gap-1.5 pt-2 border-t">
                      {l.isNetwork ? (
                        <span className="rounded-md bg-blue-50 dark:bg-blue-950/40 px-1.5 py-0.5 text-[10.5px] font-bold text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                          Rede ({l.networkUnitsCount || 1} un. na busca)
                        </span>
                      ) : l.companyType === "independente" ? (
                        <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          Independente
                        </span>
                      ) : null}

                      {l.companyType === "matriz" && (
                        <span className="rounded-md bg-purple-50 dark:bg-purple-950/40 px-1.5 py-0.5 text-[10.5px] font-bold text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                          Matriz {l.cnpjBranch ? `(${l.cnpjBranch})` : ""}
                        </span>
                      )}

                      {l.companyType === "filial" && (
                        <span className="rounded-md bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10.5px] font-bold text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          Filial {l.cnpjBranch ? `(${l.cnpjBranch})` : ""}
                        </span>
                      )}

                      {l.sizeCategory && (
                        <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {l.sizeCategory === "grande" ? "Grande Empresa" : "PME"}
                        </span>
                      )}

                      {l.fiscal?.porte && (
                        <span className="rounded-md bg-blue-50 dark:bg-blue-950/30 px-1.5 py-0.5 text-[10.5px] font-bold text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                          {l.fiscal.porte}
                        </span>
                      )}

                      {l.fiscal?.capitalSocial != null && l.fiscal.capitalSocial > 0 && (
                        <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/30 px-1.5 py-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          Cap.{" "}
                          {new Intl.NumberFormat("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                          }).format(l.fiscal.capitalSocial)}
                        </span>
                      )}

                      {l.fiscal?.socios?.[0] && (
                        <span className="rounded-md bg-purple-50 dark:bg-purple-950/30 px-1.5 py-0.5 text-[10.5px] font-medium text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 flex items-center gap-1">
                          <UserCheck className="h-3 w-3" />
                          {l.fiscal.socios[0].nome.split(" ")[0]}
                        </span>
                      )}

                      {l.siteDiagnosis?.hasAnalytics && (
                        <span className="rounded-md bg-indigo-50 dark:bg-indigo-950/30 px-1.5 py-0.5 text-[10.5px] font-medium text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          Meta/GTM
                        </span>
                      )}

                      {l.siteDiagnosis?.hasWhatsappLink && (
                        <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/30 px-1.5 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          Widget WhatsApp
                        </span>
                      )}
                    </div>

                    {/* Botões de Atualização Inteligente */}
                    <div className="flex items-center gap-2 mb-4">
                      <button
                        type="button"
                        disabled={updatingSearch}
                        onClick={() => handleUpdateSearch("data_only")}
                        className={`px-3 py-1 rounded text-sm font-medium flex items-center gap-1 transition-colors ${updatingSearch ? "bg-gray-400 cursor-not-allowed" : "bg-emerald-600 hover:bg-emerald-700 text-white"} `}
                      >
                        Atualizar Dados
                      </button>
                      <button
                        type="button"
                        disabled={updatingSearch}
                        onClick={() => handleUpdateSearch("full_discovery")}
                        className={`px-3 py-1 rounded text-sm font-medium flex items-center gap-1 transition-colors ${updatingSearch ? "bg-gray-400 cursor-not-allowed" : "bg-primary-600 hover:bg-primary-700 text-white"} `}
                      >
                        Atualizar Pesquisa
                      </button>
                    </div>

                    <div className="mt-2.5 pt-2 border-t flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setExpandedLeadKey(expandedLeadKey === l.key ? null : l.key)}
                        className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        {expandedLeadKey === l.key ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            Ocultar ficha completa
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" />
                            Ver ficha completa e proveniência
                          </>
                        )}
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!!refreshingLeadKey}
                          onClick={() => handleRefreshSingle(l)}
                          className={`px-3 py-1 rounded text-sm font-medium flex items-center gap-1 transition-colors ${refreshingLeadKey === l.key ? "bg-gray-400 cursor-not-allowed" : "bg-blue-600 hover:bg-blue-700 text-white"}`}
                        >
                          {refreshingLeadKey === l.key ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3 w-3" />
                          )}
                          Atualizar dados e Reenriquecer
                        </button>
                      </div>
                    </div>

                    {/* Painel Expansível de Detalhes, Completude e Procedência */}
                    {expandedLeadKey === l.key && (
                      <div className="mt-3 p-3 rounded-xl bg-muted/40 border space-y-2.5 text-xs text-foreground">
                        {/* Carimbos de Atualização */}
                        <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-muted-foreground border-b pb-2">
                          {l.lastDiscoveredAt && (
                            <span>
                              Descoberta:{" "}
                              <strong className="text-foreground">
                                {new Date(l.lastDiscoveredAt).toLocaleTimeString("pt-BR")}
                              </strong>
                            </span>
                          )}
                          {l.lastVerifiedAt && (
                            <span>
                              Última verificação:{" "}
                              <strong className="text-foreground">
                                {new Date(l.lastVerifiedAt).toLocaleTimeString("pt-BR")}
                              </strong>
                            </span>
                          )}
                          {l.lastEnrichedAt && (
                            <span>
                              Enriquecimento:{" "}
                              <strong className="text-foreground">
                                {new Date(l.lastEnrichedAt).toLocaleTimeString("pt-BR")}
                              </strong>
                            </span>
                          )}
                        </div>

                        {/* Alerta de Divergências / Conflitos */}
                        {l.conflicts && Object.values(l.conflicts).length > 0 && (
                          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200 space-y-1.5">
                            <div className="font-bold flex items-center gap-1.5 text-amber-900 dark:text-amber-300">
                              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                              <span>Divergência detectada com dados existentes:</span>
                            </div>
                            <div className="space-y-1 text-[11px]">
                              {Object.values(l.conflicts).map((c, i) => (
                                <div
                                  key={i}
                                  className="rounded bg-background/80 p-1.5 border border-amber-300 dark:border-amber-800 text-[10.5px]"
                                >
                                  <div className="font-semibold text-foreground">
                                    Campo: {c.field}
                                  </div>
                                  <div className="text-muted-foreground">
                                    Valor mantido:{" "}
                                    <strong className="text-foreground">
                                      {String(c.currentValue)}
                                    </strong>
                                  </div>
                                  <div className="text-muted-foreground">
                                    Valor novo descartado ({c.incomingSource}):{" "}
                                    <s>{String(c.incomingValue)}</s>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* 1. Completude em 4 seções */}
                        {l.completeness && (
                          <div className="space-y-1.5 border-b pb-2.5">
                            <div className="font-bold flex items-center justify-between text-xs">
                              <span className="flex items-center gap-1">
                                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                                Relatório de Completude:
                              </span>
                              <span className="font-extrabold text-primary">
                                {l.completeness.overallScore}%
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                              <div className="p-1 rounded bg-background border">
                                <span className="text-muted-foreground block font-medium">
                                  Identificação:
                                </span>
                                <span className="font-bold capitalize">
                                  {
                                    (l.completeness.sections ?? l.completeness).identification
                                      .status
                                  }{" "}
                                  (
                                  {(l.completeness.sections ?? l.completeness).identification.score}
                                  %)
                                </span>
                              </div>
                              <div className="p-1 rounded bg-background border">
                                <span className="text-muted-foreground block font-medium">
                                  Cadastro Fiscal:
                                </span>
                                <span className="font-bold capitalize">
                                  {(l.completeness.sections ?? l.completeness).fiscal.status} (
                                  {(l.completeness.sections ?? l.completeness).fiscal.score}%)
                                </span>
                              </div>
                              <div className="p-1 rounded bg-background border">
                                <span className="text-muted-foreground block font-medium">
                                  Contatos:
                                </span>
                                <span className="font-bold capitalize">
                                  {(l.completeness.sections ?? l.completeness).contact.status} (
                                  {(l.completeness.sections ?? l.completeness).contact.score}%)
                                </span>
                              </div>
                              <div className="p-1 rounded bg-background border">
                                <span className="text-muted-foreground block font-medium">
                                  Presença Digital:
                                </span>
                                <span className="font-bold capitalize">
                                  {(l.completeness.sections ?? l.completeness).digital.status} (
                                  {(l.completeness.sections ?? l.completeness).digital.score}%)
                                </span>
                              </div>
                            </div>
                            {l.completeness.missingFields.length > 0 && (
                              <div className="text-[10px] text-amber-700 dark:text-amber-300 pt-0.5 leading-tight">
                                <strong>Campos não obtidos em fontes públicas:</strong>{" "}
                                {l.completeness.missingFields.join(", ")}
                              </div>
                            )}
                          </div>
                        )}

                        {/* 2. Dados Fiscais da Receita Federal */}
                        {l.fiscal && (
                          <div className="space-y-1 border-b pb-2 text-[11px]">
                            <div className="font-semibold text-foreground flex items-center gap-1">
                              <Building2 className="h-3.5 w-3.5 text-primary" />
                              <span>Receita Federal / BrasilAPI:</span>
                            </div>
                            {l.fiscal.razaoSocial && (
                              <div>
                                <span className="text-muted-foreground">Razão Social:</span>{" "}
                                {l.fiscal.razaoSocial}
                              </div>
                            )}
                            {l.fiscal.abertura && (
                              <div>
                                <span className="text-muted-foreground">Fundação:</span>{" "}
                                {l.fiscal.abertura}{" "}
                                {l.fiscal.idadeAnos != null
                                  ? `(${l.fiscal.idadeAnos} anos de mercado)`
                                  : ""}
                              </div>
                            )}
                            {l.fiscal.cnaePrincipal && (
                              <div>
                                <span className="text-muted-foreground">CNAE:</span>{" "}
                                {l.fiscal.cnaePrincipal.code} - {l.fiscal.cnaePrincipal.description}
                              </div>
                            )}
                            {l.fiscal.enderecoCadastral && (
                              <div>
                                <span className="text-muted-foreground">Endereço Cadastral:</span>{" "}
                                {l.fiscal.enderecoCadastral.logradouro},{" "}
                                {l.fiscal.enderecoCadastral.bairro} -{" "}
                                {l.fiscal.enderecoCadastral.municipio}/
                                {l.fiscal.enderecoCadastral.uf}
                              </div>
                            )}
                            {l.fiscal.socios && l.fiscal.socios.length > 0 && (
                              <div>
                                <span className="text-muted-foreground">Sócios (QSA):</span>{" "}
                                {l.fiscal.socios
                                  .map((s) => `${s.nome} (${s.qualificacao || "Sócio"})`)
                                  .join("; ")}
                              </div>
                            )}
                          </div>
                        )}

                        {/* 3. Diagnóstico do Website e Tecnologias */}
                        {l.siteDiagnosis && (
                          <div className="space-y-1 text-[11px] border-b pb-2">
                            <div className="font-semibold text-foreground flex items-center gap-1">
                              <Activity className="h-3.5 w-3.5 text-blue-600" />
                              <span>Diagnóstico do Site:</span>
                            </div>
                            {l.siteDiagnosis.technologies &&
                              l.siteDiagnosis.technologies.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {l.siteDiagnosis.technologies.map((t) => (
                                    <span
                                      key={t}
                                      className="rounded bg-indigo-100 dark:bg-indigo-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 dark:text-indigo-200"
                                    >
                                      {t}
                                    </span>
                                  ))}
                                </div>
                              )}
                            {l.siteDiagnosis.hasContactForm && (
                              <div className="text-emerald-700 dark:text-emerald-300">
                                ✓ Formulário de contato identificado no site
                              </div>
                            )}
                            {l.siteDiagnosis.servicesAndSpecialties &&
                              l.siteDiagnosis.servicesAndSpecialties.length > 0 && (
                                <div>
                                  <span className="text-muted-foreground">
                                    Serviços/Especialidades:
                                  </span>{" "}
                                  {l.siteDiagnosis.servicesAndSpecialties.slice(0, 5).join(", ")}
                                </div>
                              )}
                          </div>
                        )}

                        {/* 4. Qualidade e Procedência dos Campos */}
                        {l.qualityStatus && (
                          <div className="space-y-1 text-[10px] text-muted-foreground">
                            <div className="font-semibold text-foreground">
                              Procedência & Qualidade dos Dados:
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {Object.entries(l.qualityStatus).map(([field, meta]) => (
                                <span
                                  key={field}
                                  className="rounded px-1.5 py-0.5 bg-background border"
                                >
                                  <strong>{field}:</strong> {meta.status} ({meta.source})
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
