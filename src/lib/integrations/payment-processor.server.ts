/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Processamento server-side de pagamento aprovado.
 *
 * Diferente do fluxo antigo (que rodava no navegador e usava dados do localStorage),
 * aqui tudo acontece no backend com o cliente administrativo:
 * - associação estrita por e-mail (sem correspondência parcial de nome);
 * - respeito ao tenant em todas as escritas;
 * - nada é marcado como "enviado" antes de existir registro real.
 */
import type { PaymentGateway, NormalizedPaymentEvent } from "./gateway-events.server";

export interface PaymentProcessingResult {
  leadId: string | null;
  contactId: string | null;
  createdLead: boolean;
  ticketProtocol: string | null;
  portalLink: string | null;
  whatsappQueued: boolean;
  movedToWon: boolean;
}

interface PaymentFlags {
  autoMoveToGanho: boolean;
  autoOpenPortalProject: boolean;
  autoSendPortalMagicLink: boolean;
}

const DEFAULT_FLAGS: PaymentFlags = {
  autoMoveToGanho: true,
  autoOpenPortalProject: true,
  autoSendPortalMagicLink: true,
};

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

function portalLinkFor(leadId: string, name: string): string {
  const token = Buffer.from(`${leadId}:${name}:${Date.now()}`)
    .toString("base64")
    .replace(/[+/=]/g, "")
    .slice(0, 16)
    .toLowerCase();
  return `/portal?token=${token}&c=${encodeURIComponent(leadId)}`;
}

export async function processApprovedPayment(params: {
  tenantId: string;
  gateway: PaymentGateway;
  event: NormalizedPaymentEvent;
  portalBaseUrl?: string;
}): Promise<PaymentProcessingResult> {
  const { tenantId, gateway, event } = params;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;

  const { data: settingsRow } = await db
    .from("integration_settings")
    .select("config")
    .eq("tenant_id", tenantId)
    .eq("provider", "payments")
    .maybeSingle();
  const flags: PaymentFlags = {
    ...DEFAULT_FLAGS,
    ...((settingsRow?.config ?? {}) as Partial<PaymentFlags>),
  };

  let contactId: string | null = null;
  let leadId: string | null = null;
  let createdLead = false;

  const email = normalizeEmail(event.customerEmail);
  if (email) {
    const { data: contact } = await db
      .from("contacts")
      .select("id, name")
      .eq("tenant_id", tenantId)
      .ilike("email", email)
      .maybeSingle();
    if (contact?.id) contactId = contact.id as string;
  }

  if (contactId) {
    const { data: lead } = await db
      .from("leads")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("contact_id", contactId)
      .maybeSingle();
    if (lead?.id) leadId = lead.id as string;
  }

  if (!leadId) {
    const { data: newId, error } = await db.rpc("create_lead", {
      t: tenantId,
      contact_name: event.customerName || "Cliente",
      contact_company: event.customerName || "Cliente",
      contact_phone: event.customerPhone || "",
      contact_email: email,
      deal_value: event.amount,
    });
    if (error) throw error;
    if (newId) {
      leadId = String(newId);
      createdLead = true;
    }
  }

  let movedToWon = false;
  if (leadId && flags.autoMoveToGanho) {
    const { error } = await db
      .from("leads")
      .update({ stage: "ganho", value: event.amount, updated_at: new Date().toISOString() })
      .eq("tenant_id", tenantId)
      .eq("id", leadId);
    if (error) throw error;
    movedToWon = true;
  }

  if (leadId) {
    await db.from("lead_events").insert({
      tenant_id: tenantId,
      lead_id: leadId,
      kind: "pix",
      text: `💰 Pagamento de R$ ${event.amount.toFixed(2)} confirmado via ${gateway.toUpperCase()} (${event.paymentMethod}) — evento ${event.externalEventId}.`,
    });
  }

  let ticketProtocol: string | null = null;
  if (leadId && flags.autoOpenPortalProject) {
    ticketProtocol = `ALR-${1040 + Math.floor(Math.random() * 9000)}`;
    await db.from("support_tickets").insert({
      tenant_id: tenantId,
      protocol: ticketProtocol,
      title: `Implantação e Onboarding · ${gateway.toUpperCase()} ${event.externalEventId}`,
      description: `Venda aprovada de R$ ${event.amount.toFixed(2)} via ${event.paymentMethod}.`,
      contact_name: event.customerName || "Cliente",
      contact_id: contactId,
      priority: "alta",
      sla_label: "24 horas",
      sla_hours: 24,
      sla_deadline: new Date(Date.now() + 24 * 3_600_000).toISOString(),
      status: "aberto",
    });
  }

  let portalLink: string | null = null;
  let whatsappSent = false;
  let whatsappError: string | null = null;

  // Envio real: usa o gateway oficial quando configurado. Se não houver
  // configuração ou o provedor falhar, nada é registrado como "enviado".
  if (
    leadId &&
    flags.autoSendPortalMagicLink &&
    event.customerPhone &&
    process.env["WHATSAPP_API_KEY"] &&
    process.env["LOVABLE_API_KEY"]
  ) {
    const base = (params.portalBaseUrl ?? process.env["APP_URL"] ?? "").replace(/\/$/, "");
    const path = portalLinkFor(leadId, event.customerName || "Cliente");
    portalLink = base ? `${base}${path}` : path;
    const phone = onlyDigits(event.customerPhone);
    const body = `Olá, ${event.customerName || "cliente"}! Seu pagamento de R$ ${event.amount.toFixed(2)} foi confirmado. Acompanhe a implantação pelo Portal: ${portalLink}`;
    try {
      const { waGateway } = await import("@/lib/whatsapp.server");
      const response = await waGateway("/messages", {
        method: "POST",
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: phone,
          type: "text",
          text: { body },
        }),
      });
      await db.from("whatsapp_messages").insert({
        tenant_id: tenantId,
        lead_id: leadId,
        phone,
        direction: "out",
        kind: "text",
        body,
        status: "accepted",
        wa_id: response?.messages?.[0]?.id ?? null,
        sent_by: null,
      });
      await db.from("lead_events").insert({
        tenant_id: tenantId,
        lead_id: leadId,
        kind: "whatsapp",
        text: `WhatsApp (API): link do portal enviado após pagamento ${event.externalEventId}.`,
      });
      whatsappSent = true;
    } catch (error) {
      whatsappError = error instanceof Error ? error.message : "unknown";
      console.warn("[payment] WhatsApp send failed", { tenantId, leadId, whatsappError });
    }
  }

  return {
    leadId,
    contactId,
    createdLead,
    ticketProtocol,
    portalLink,
    whatsappQueued: whatsappSent,
    movedToWon,
  };
}
