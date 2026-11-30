/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Processamento server-side de leads do Meta Lead Ads.
 *
 * - A assinatura do webhook (`X-Hub-Signature-256`) é validada na rota com `META_APP_SECRET`.
 * - O tenant é resolvido pelo `page_id` cadastrado em `integration_settings` (provider `meta_ads`),
 *   nunca por parâmetro de query manipulável.
 * - O payload do webhook da Meta contém apenas o `leadgen_id`; os campos do lead são lidos
 *   na Graph API com `META_PAGE_ACCESS_TOKEN`. Sem esse token, o evento é registrado como
 *   erro de configuração — jamais inventamos nome/telefone.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const GRAPH_VERSION = "v21.0";

export function verifyMetaSignature(
  rawBody: string,
  header: string | null,
  appSecret: string | null,
): boolean {
  if (!appSecret || !header) return false;
  const expected =
    "sha256=" + createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(header.trim(), "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
}

export async function findTenantByMetaPageId(pageId: string): Promise<string | null> {
  if (!pageId) return null;
  const db = await admin();
  const { data, error } = await db
    .from("integration_settings")
    .select("tenant_id")
    .eq("provider", "meta_ads")
    .contains("config", { pageIds: [pageId] })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data?.tenant_id as string) ?? null;
}

interface MetaLeadFields {
  fullName: string;
  email: string;
  phone: string;
  company: string;
}

async function fetchLeadFields(leadgenId: string): Promise<MetaLeadFields | null> {
  const token = process.env["META_PAGE_ACCESS_TOKEN"];
  if (!token) return null;
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(leadgenId)}?access_token=${encodeURIComponent(token)}`;
  const response = await fetch(url);
  if (!response.ok) return null;
  const payload = (await response.json()) as { field_data?: { name: string; values: string[] }[] };
  const map = new Map<string, string>();
  for (const field of payload.field_data ?? []) {
    map.set(field.name, (field.values?.[0] ?? "").trim());
  }
  return {
    fullName: map.get("full_name") ?? "",
    email: (map.get("email") ?? "").toLowerCase(),
    phone: (map.get("phone_number") ?? map.get("phone") ?? "").replace(/\D/g, ""),
    company: map.get("company_name") ?? "",
  };
}

function safeName(value: string): string {
  return value.replace(/[<>]/g, "").trim().slice(0, 160);
}

/**
 * Processa um `leadgen` já autenticado. Retorna um status curto para log seguro.
 */
export async function processMetaLeadEvent(params: {
  tenantId: string;
  leadgenId: string;
  formId: string;
  adId: string;
  pageId: string;
}): Promise<{ outcome: "processed" | "configured_error" | "failed"; error?: string }> {
  const { tenantId, leadgenId, formId, adId, pageId } = params;
  const fields = await fetchLeadFields(leadgenId);

  if (!fields) {
    return {
      outcome: "configured_error",
      error: process.env["META_PAGE_ACCESS_TOKEN"]
        ? "meta_lead_fetch_failed"
        : "meta_page_token_missing",
    };
  }
  if (!fields.fullName && !fields.phone && !fields.email) {
    return { outcome: "configured_error", error: "meta_lead_fields_empty" };
  }

  const db = await admin();
  const { data: newId, error } = await db.rpc("create_lead", {
    t: tenantId,
    contact_name: safeName(fields.fullName) || "Lead Meta Ads",
    contact_company: safeName(fields.company) || "Meta Ads",
    contact_phone: fields.phone,
    contact_email: fields.email,
    deal_value: 0,
  });
  if (error) return { outcome: "failed", error: "create_lead_failed" };

  if (newId) {
    await db.from("lead_events").insert({
      tenant_id: tenantId,
      lead_id: String(newId),
      kind: "msg",
      text: `Lead capturado via Meta Lead Ads (form ${formId || "—"}, anúncio ${adId || "—"}, página ${pageId}).`,
    });
  }
  return { outcome: "processed" };
}
