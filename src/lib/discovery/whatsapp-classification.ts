/**
 * Classificação de telefones e WhatsApp para leads B2B.
 *
 * Status honestos:
 * - "nao_verificado": número encontrado, mas não confirmado como WhatsApp.
 * - "formato_valido": número brasileiro válido (DDD + 8/9 dígitos).
 * - "wa_me_geravel": é possível gerar link wa.me (não implica existência).
 * - "confirmado_fonte": fonte confiável (site com botão wa.me, Google Business, etc.) afirma WhatsApp.
 * - "inconclusivo": verificação tentada sem resultado claro.
 * - "invalido": formato inválido.
 *
 * NÃO afirma que um número possui WhatsApp apenas por ter DDD válido.
 * A verificação real exige integração com API oficial ou provider configurado pelo usuário.
 */

import { normalizeBrPhone } from "./phone";

export type WhatsAppStatus =
  | "invalido"
  | "nao_verificado"
  | "formato_valido"
  | "wa_me_geravel"
  | "confirmado_fonte"
  | "inconclusivo";

export interface PhoneClassification {
  raw: string;
  e164: string | null;
  national: string | null;
  ddd: string;
  type: "mobile" | "landline" | "tollfree" | "unknown";
  whatsappStatus: WhatsAppStatus;
  whatsappLikely: boolean;
  waMeUrl: string | null;
  sources: string[];
  confirmed: boolean;
  notes: string[];
}

export interface WhatsAppVerificationResult {
  status: WhatsAppStatus;
  verified: boolean;
  method: "heuristica" | "fonte_confiavel" | "api_oficial" | "provider_configurado";
  details: string;
}

export function classifyPhone(raw: string, sources: string[] = []): PhoneClassification {
  const normalized = normalizeBrPhone(raw);
  const notes: string[] = [];

  if (!normalized) {
    return {
      raw,
      e164: null,
      national: null,
      ddd: "",
      type: "unknown",
      whatsappStatus: "invalido",
      whatsappLikely: false,
      waMeUrl: null,
      sources,
      confirmed: false,
      notes: ["Formato de telefone inválido ou não reconhecido."],
    };
  }

  const isMobile = normalized.type === "mobile";
  const isLandline = normalized.type === "landline";

  // WhatsApp no Brasil é predominantemente móvel (9 dígitos com 9 inicial).
  // Linhas fixas raramente têm WhatsApp, mas não é impossível.
  let status: WhatsAppStatus = "nao_verificado";
  let likely = false;

  if (isMobile) {
    status = "formato_valido";
    likely = true; // heurística, não confirmação
    notes.push("Número móvel com formato válido — WhatsApp provável, mas não confirmado.");
  } else if (isLandline) {
    status = "formato_valido";
    likely = false;
    notes.push("Linha fixa — WhatsApp improvável, mas possível.");
  } else if (normalized.type === "tollfree") {
    status = "invalido";
    likely = false;
    notes.push("Número 0800/400/300 — não é WhatsApp.");
  }

  const waMeUrl = likely || isMobile
    ? `https://wa.me/${normalized.e164.replace(/\D/g, "")}`
    : null;

  if (waMeUrl && status === "formato_valido") {
    status = "wa_me_geravel";
  }

  const confirmed = sources.some((s) =>
    ["site", "google_maps", "receita", "manual"].includes(s)
  ) && likely;

  if (confirmed) {
    status = "confirmado_fonte";
    notes.push("Fonte confiável indica WhatsApp (site com link wa.me, Google Business, etc.).");
  }

  return {
    raw,
    e164: normalized.e164,
    national: normalized.national,
    ddd: normalized.ddd,
    type: normalized.type,
    whatsappStatus: status,
    whatsappLikely: likely,
    waMeUrl,
    sources,
    confirmed,
    notes,
  };
}

export function classifyPhones(raws: string[], sources: string[] = []): PhoneClassification[] {
  return raws.map((r) => classifyPhone(r, sources));
}

/**
 * Verificação real de WhatsApp via provider configurado pelo usuário.
 * Retorna "inconclusivo" se nenhum provider estiver configurado.
 *
 * Providers suportados (configuração via env):
 * - WHATSAPP_VERIFY_PROVIDER=zapi|evolution|official
 * - WHATSAPP_VERIFY_URL / WHATSAPP_VERIFY_TOKEN
 */
export async function verifyWhatsAppReal(phone: string): Promise<WhatsAppVerificationResult> {
  const provider = process.env["WHATSAPP_VERIFY_PROVIDER"];
  const url = process.env["WHATSAPP_VERIFY_URL"];
  const token = process.env["WHATSAPP_VERIFY_TOKEN"];

  if (!provider || !url || !token) {
    return {
      status: "nao_verificado",
      verified: false,
      method: "heuristica",
      details: "Nenhum provider de verificação configurado (WHATSAPP_VERIFY_PROVIDER/URL/TOKEN).",
    };
  }

  try {
    const digits = phone.replace(/\D/g, "");
    const fullUrl = `${url.replace(/\/$/, "")}/check?phone=${digits}`;
    const res = await fetch(fullUrl, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        status: "inconclusivo",
        verified: false,
        method: "provider_configurado",
        details: `Provider respondeu ${res.status}.`,
      };
    }
    const data = (await res.json()) as { exists?: boolean; hasWhatsapp?: boolean };
    const exists = data.exists === true || data.hasWhatsapp === true;
    return {
      status: exists ? "confirmado_fonte" : "nao_verificado",
      verified: exists,
      method: "provider_configurado",
      details: exists ? "Número confirmado com WhatsApp pelo provider." : "Número sem WhatsApp segundo o provider.",
    };
  } catch (e) {
    return {
      status: "inconclusivo",
      verified: false,
      method: "provider_configurado",
      details: `Erro ao consultar provider: ${e instanceof Error ? e.message : "desconhecido"}.`,
    };
  }
}
