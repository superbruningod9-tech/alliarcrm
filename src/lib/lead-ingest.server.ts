/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const db = supabaseAdmin as any;
import { isValidCnpj, normDomain, normName, onlyDigits } from "@/lib/discovery/merge";
import { mergePhones, normalizeBrPhone } from "@/lib/discovery/phone";

export const LEAD_INGEST_SCOPES = ["leads:ingest"] as const;
const KEY_PREFIX = "alk_";

const ingestLeadSchema = z
  .object({
    name: z.string().trim().min(1).max(300),
    phone: z.string().trim().max(60).optional(),
    phoneNumber: z.string().trim().max(60).optional(),
    whatsapp: z.string().trim().max(60).optional(),
    email: z.string().trim().max(320).optional(),
    email2: z.string().trim().max(320).optional(),
    emails: z.array(z.string().trim().max(320)).max(10).optional(),
    website: z.string().trim().max(500).optional(),
    city: z.string().trim().max(120).optional(),
    state: z.string().trim().max(60).optional(),
    neighborhood: z.string().trim().max(120).optional(),
    bairro: z.string().trim().max(120).optional(),
    address: z.string().trim().max(500).optional(),
    cnpj: z.string().trim().max(32).optional(),
    category: z.string().trim().max(120).optional(),
    niche: z.string().trim().max(120).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    rating: z.number().min(0).max(5).optional(),
    reviewsCount: z.number().int().min(0).max(1_000_000).optional(),
    notes: z.string().trim().max(2000).optional(),
    source: z.string().trim().max(60).optional(),
    externalId: z.string().trim().max(200).optional(),
  })
  .passthrough();

export const ingestPayloadSchema = z.object({
  leads: z.array(ingestLeadSchema).min(1).max(100),
  source: z.string().trim().max(60).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export type IngestLeadInput = z.infer<typeof ingestLeadSchema>;
export type IngestPayload = z.infer<typeof ingestPayloadSchema>;

export interface IngestResult {
  ok: true;
  received: number;
  accepted: number;
  merged: number;
  rejected: number;
  errors: Array<{ index: number; reason: string }>;
  logId: string | null;
  idempotent: boolean;
}

export interface ApiKeyRecord {
  id: string;
  tenant_id: string;
  created_by: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  revoked_at: string | null;
}

function pepper() {
  return process.env["LEAD_INGEST_KEY_PEPPER"] || process.env["B2B_ENCRYPTION_KEY"] || "";
}

export function hashApiKey(raw: string): string {
  return createHash("sha256").update(`${pepper()}:${raw}`).digest("hex");
}

export function generateApiKey() {
  const secret = randomBytes(32).toString("base64url");
  const raw = `${KEY_PREFIX}${secret}`;
  return {
    raw,
    prefix: raw.slice(0, 12),
    hash: hashApiKey(raw),
  };
}

export function isApiKeyFormat(value: string): boolean {
  return /^alk_[A-Za-z0-9_-]{20,}$/.test(value);
}

export async function resolveTenantApiKey(raw: string): Promise<ApiKeyRecord | null> {
  if (!isApiKeyFormat(raw)) return null;
  const keyHash = hashApiKey(raw);
  const { data, error } = await db
    .from("tenant_api_keys")
    .select("id,tenant_id,created_by,name,key_prefix,scopes,revoked_at")
    .eq("key_hash", keyHash)
    .is("revoked_at", null)
    .maybeSingle();
  if (error || !data) return null;
  // best-effort last_used_at
  void db
    .from("tenant_api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id)
    .then(() => undefined);
  return data as ApiKeyRecord;
}

function cleanEmail(value?: string): string | null {
  if (!value) return null;
  const e = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e)) return null;
  if (/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(e)) return null;
  return e.slice(0, 320);
}

function cleanWebsite(value?: string): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

function buildMergeKey(lead: {
  cnpj?: string | null;
  name: string;
  website?: string | null;
  address?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  lat?: number | null;
  lng?: number | null;
  externalId?: string | null;
}): string {
  const cnpj = onlyDigits(lead.cnpj ?? "");
  if (cnpj && isValidCnpj(cnpj)) return `cnpj:${cnpj}`;
  if (lead.externalId) return `ext:${lead.externalId.slice(0, 180)}`;
  const domain = normDomain(lead.website ?? undefined);
  const coords =
    lead.lat != null && lead.lng != null ? `${lead.lat.toFixed(5)},${lead.lng.toFixed(5)}` : "";
  return [
    normName(lead.name),
    domain || "",
    normName(lead.address || ""),
    normName(lead.neighborhood || ""),
    normName(lead.city || ""),
    coords,
  ]
    .join("|")
    .slice(0, 300);
}

function pickPhone(input: IngestLeadInput): string[] {
  const vals = [input.phone, input.phoneNumber, input.whatsapp].filter(
    (v): v is string => typeof v === "string" && v.trim().length > 0,
  );
  return Array.from(new Set(vals.map((v) => v.trim())));
}

function pickEmails(input: IngestLeadInput): string[] {
  const vals = [input.email, input.email2, ...(input.emails ?? [])].filter(
    (v): v is string => typeof v === "string" && v.trim().length > 0,
  );
  const cleaned = vals.map(cleanEmail).filter((v): v is string => Boolean(v));
  return Array.from(new Set(cleaned)).slice(0, 10);
}

async function findExistingBusinessId(params: {
  tenantId: string;
  mergeKey: string;
  cnpj?: string | null;
  domain?: string | null;
  name: string;
  phones: string[];
}): Promise<string | null> {
  const { tenantId, mergeKey, cnpj, domain, name, phones } = params;

  const byKey = await db
    .from("crm_businesses")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("merge_key", mergeKey)
    .maybeSingle();
  if (byKey.data?.id) return byKey.data.id;

  if (cnpj && isValidCnpj(cnpj)) {
    const { data } = await db
      .from("lead_company_profiles")
      .select("business_id")
      .eq("tenant_id", tenantId)
      .eq("cnpj", onlyDigits(cnpj))
      .limit(1)
      .maybeSingle();
    if (data?.business_id) return data.business_id;
  }

  const e164s = phones
    .map((p) => normalizeBrPhone(p)?.e164 || onlyDigits(p))
    .filter((p) => p.length >= 10);
  if (e164s.length) {
    const { data } = await db
      .from("lead_contacts")
      .select("business_id")
      .eq("tenant_id", tenantId)
      .eq("kind", "phone")
      .in("value", e164s.slice(0, 20))
      .limit(1)
      .maybeSingle();
    if (data?.business_id) return data.business_id;
  }

  if (domain) {
    const { data } = await db
      .from("crm_businesses")
      .select("id,name,website")
      .eq("tenant_id", tenantId)
      .ilike("website", `%${domain}%`)
      .limit(20);
    const target = normName(name);
    const match = (data ?? []).find((b: any) => {
      const d = normDomain(b.website ?? undefined);
      return d === domain && normName(b.name || "").includes(target.slice(0, 12));
    });
    if (match?.id) return match.id;
  }

  return null;
}

async function upsertLead(params: {
  tenantId: string;
  userId: string;
  input: IngestLeadInput;
  source: string;
}): Promise<{ id: string; merged: boolean }> {
  const { tenantId, userId, input, source } = params;
  const name = input.name.trim().slice(0, 300);
  const website = cleanWebsite(input.website);
  const cnpjDigits = onlyDigits(input.cnpj || "");
  const cnpj = isValidCnpj(cnpjDigits) ? cnpjDigits : null;
  const phonesRaw = pickPhone(input);
  const emails = pickEmails(input);
  const neighborhood = (input.neighborhood || input.bairro || "").trim() || null;
  const city = input.city?.trim() || null;
  const state = input.state?.trim() || null;
  const address = input.address?.trim() || null;
  const category = (input.category || input.niche || "").trim() || null;
  const mergeKey = buildMergeKey({
    cnpj,
    name,
    website,
    address,
    neighborhood,
    city,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    externalId: input.externalId ?? null,
  });

  const domain = normDomain(website ?? undefined) ?? null;
  const existingId = await findExistingBusinessId({
    tenantId,
    mergeKey,
    cnpj,
    domain,
    name,
    phones: phonesRaw,
  });

  const now = new Date().toISOString();
  const row = {
    tenant_id: tenantId,
    user_id: userId,
    merge_key: mergeKey,
    name,
    category,
    categories: category ? [category] : [],
    address,
    neighborhood,
    city,
    state,
    cep: null,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    website,
    rating: input.rating ?? null,
    reviews_count: input.reviewsCount ?? null,
    claimed: null,
    photos_count: null,
    opening_hours: null,
    sources: [source],
    field_sources: {
      name: [source],
      ...(website ? { website: [source] } : {}),
      ...(phonesRaw.length ? { phone: [source] } : {}),
      ...(emails.length ? { email: [source] } : {}),
    },
    triggers: [],
    score: 0,
    updated_at: now,
  };

  let businessId = existingId;
  let merged = false;

  if (existingId) {
    const { data: prev } = await db
      .from("crm_businesses")
      .select(
        "sources,categories,field_sources,website,address,neighborhood,city,state,lat,lng,rating,reviews_count,category",
      )
      .eq("id", existingId)
      .maybeSingle();
    merged = true;
    const prevSources = Array.isArray(prev?.sources) ? prev.sources : [];
    const prevCats = Array.isArray(prev?.categories) ? prev.categories : [];
    const prevFs: Record<string, string[]> =
      prev?.field_sources && typeof prev.field_sources === "object" ? (prev.field_sources as Record<string, string[]>) : {};
    const patch: Record<string, unknown> = {
      updated_at: now,
      sources: Array.from(new Set([...prevSources, source])),
      categories: Array.from(new Set([...prevCats, ...(category ? [category] : [])])),
      field_sources: {
        ...prevFs,
        ...(website ? { website: Array.from(new Set([...(prevFs["website"] || []), source])) } : {}),
        ...(phonesRaw.length
          ? { phone: Array.from(new Set([...(prevFs["phone"] || []), source])) }
          : {}),
        ...(emails.length ? { email: Array.from(new Set([...(prevFs["email"] || []), source])) } : {}),
      },
    };
    if (!(prev as any)?.website && website) patch["website"] = website;
    if (!(prev as any)?.address && address) patch["address"] = address;
    if (!(prev as any)?.neighborhood && neighborhood) patch["neighborhood"] = neighborhood;
    if (!(prev as any)?.city && city) patch["city"] = city;
    if (!(prev as any)?.state && state) patch["state"] = state;
    if ((prev as any)?.lat == null && input.lat != null) patch["lat"] = input.lat;
    if ((prev as any)?.lng == null && input.lng != null) patch["lng"] = input.lng;
    if ((prev as any)?.rating == null && input.rating != null) patch["rating"] = input.rating;
    if ((prev as any)?.reviews_count == null && input.reviewsCount != null)
      patch["reviews_count"] = input.reviewsCount;
    if (!(prev as any)?.category && category) patch["category"] = category;

    const { error } = await db.from("crm_businesses").update(patch).eq("id", existingId);
    if (error) throw new Error(error.message);
  } else {
    const { data, error } = await db
      .from("crm_businesses")
      .upsert(row, { onConflict: "tenant_id,merge_key" })
      .select("id")
      .single();
    if (error || !data) throw new Error(error?.message || "Falha ao salvar lead");
    businessId = data.id;
  }

  if (!businessId) throw new Error("Business id ausente");

  const phones = mergePhones(phonesRaw.map((raw) => ({ raw, source: "manual" as const })));
  const contacts: Array<Record<string, unknown>> = [];
  for (const p of phones) {
    contacts.push({
      tenant_id: tenantId,
      business_id: businessId,
      kind: "phone",
      value: p.e164 || p.national,
      label: p.whatsappLikely ? "whatsapp" : p.type || "phone",
      whatsapp: Boolean(p.whatsappLikely),
      sources: [source],
      confirmed: false,
    });
  }
  for (const email of emails) {
    contacts.push({
      tenant_id: tenantId,
      business_id: businessId,
      kind: "email",
      value: email,
      label: "comercial",
      whatsapp: false,
      sources: [source],
      confirmed: false,
    });
  }
  if (website) {
    contacts.push({
      tenant_id: tenantId,
      business_id: businessId,
      kind: "social",
      value: website,
      label: "website",
      whatsapp: false,
      sources: [source],
      confirmed: true,
    });
  }

  if (contacts.length) {
    const dedup = new Map<string, Record<string, unknown>>();
    for (const ct of contacts) dedup.set(`${String(ct["kind"])}:${String(ct["value"])}`, ct);
    await db
      .from("lead_contacts")
      .upsert(Array.from(dedup.values()), { onConflict: "business_id,kind,value" });
  }

  if (cnpj) {
    await db.from("lead_company_profiles").upsert(
      {
        business_id: businessId,
        tenant_id: tenantId,
        cnpj,
        updated_at: now,
      },
      { onConflict: "business_id" },
    );
  }

  return { id: businessId, merged };
}

export async function ingestLeads(params: {
  tenantId: string;
  userId: string;
  apiKeyId: string | null;
  payload: IngestPayload;
  idempotencyKey?: string | null;
  source?: string;
}): Promise<IngestResult> {
  const { tenantId, userId, apiKeyId, payload } = params;
  const idempotencyKey = params.idempotencyKey?.trim() || null;
  const source = (params.source || payload.source || "api_ingest").slice(0, 60);

  if (idempotencyKey && apiKeyId) {
    const { data: existing } = await db
      .from("lead_ingest_log")
      .select("id,received_count,accepted_count,merged_count,rejected_count,errors")
      .eq("tenant_id", tenantId)
      .eq("api_key_id", apiKeyId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (existing) {
      return {
        ok: true,
        received: existing.received_count ?? 0,
        accepted: existing.accepted_count ?? 0,
        merged: existing.merged_count ?? 0,
        rejected: existing.rejected_count ?? 0,
        errors: Array.isArray(existing.errors) ? (existing.errors as any) : [],
        logId: existing.id,
        idempotent: true,
      };
    }
  }

  let accepted = 0;
  let merged = 0;
  const errors: Array<{ index: number; reason: string }> = [];

  for (let i = 0; i < payload.leads.length; i++) {
    const lead = payload.leads[i]!;
    try {
      const r = await upsertLead({ tenantId, userId, input: lead, source });
      accepted++;
      if (r.merged) merged++;
    } catch (e) {
      errors.push({
        index: i,
        reason: e instanceof Error ? e.message.slice(0, 200) : "Erro desconhecido",
      });
    }
  }

  const logRow = {
    tenant_id: tenantId,
    api_key_id: apiKeyId,
    idempotency_key: idempotencyKey,
    source,
    status: errors.length ? (accepted ? "partial" : "failed") : "ok",
    received_count: payload.leads.length,
    accepted_count: accepted,
    merged_count: merged,
    rejected_count: errors.length,
    errors,
    payload_meta: {
      ...(payload.meta ?? {}),
      userId,
    },
  };

  const { data: log } = await db.from("lead_ingest_log").insert(logRow).select("id").maybeSingle();

  return {
    ok: true,
    received: payload.leads.length,
    accepted,
    merged,
    rejected: errors.length,
    errors,
    logId: log?.id ?? null,
    idempotent: false,
  };
}
