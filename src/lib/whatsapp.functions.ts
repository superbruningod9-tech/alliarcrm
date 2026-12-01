import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { toE164 } from "./whatsapp";

export type InboxChannel = "whatsapp" | "instagram" | "facebook";

const CHANNEL_LABEL: Record<InboxChannel, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Facebook",
};

function metaToken(channel: InboxChannel) {
  if (channel === "instagram") return process.env["INSTAGRAM_ACCESS_TOKEN"] || process.env["META_PAGE_ACCESS_TOKEN"] || "";
  if (channel === "facebook") return process.env["FACEBOOK_PAGE_ACCESS_TOKEN"] || process.env["META_PAGE_ACCESS_TOKEN"] || "";
  return "";
}

async function insertInboxMessage(supabaseAdmin: any, row: Record<string, unknown>) {
  const attempt = await insertInboxMessage(supabaseAdmin,row);
  if (!attempt.error) return attempt;
  const msg = String(attempt.error.message || "");
  if (msg.includes("channel") || msg.includes("external_contact_id") || msg.includes("sender_name") || msg.includes("metadata")) {
    const { channel: _c, external_contact_id: _e, sender_name: _s, metadata: _m, ...legacy } = row as any;
    return supabaseAdmin.from("whatsapp_messages").insert(legacy);
  }
  return attempt;
}

export const waStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    if (!process.env["WHATSAPP_API_KEY"]) {
      return {
        connected: false,
        number: null as string | null,
        quality: null as string | null,
        error: null as string | null,
        mode: "direct" as const,
      };
    }
    try {
      const { waGateway } = await import("./whatsapp.server");
      const p = await waGateway(
        "/phone_number?fields=display_phone_number,verified_name,quality_rating,platform_type"
      );
      return {
        connected: true,
        number: `${p.display_phone_number ?? ""}${p.verified_name ? ` · ${p.verified_name}` : ""}`,
        quality: p.quality_rating ?? null,
        error: null,
        mode: "meta_api" as const,
      };
    } catch (e) {
      return {
        connected: false,
        number: null,
        quality: null,
        error: e instanceof Error ? e.message : "Erro",
        mode: "direct" as const,
      };
    }
  });

export const waTemplates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    try {
      const { waGateway } = await import("./whatsapp.server");
      const r = await waGateway(
        "/message_templates?fields=name,status,language,components&limit=50"
      );
      return {
        templates: (r.data ?? []).map(
          (t: {
            name: string;
            status: string;
            language: string;
            components: { type: string; text?: string }[];
          }) => ({
            name: t.name,
            status: t.status,
            language: t.language,
            body: t.components?.find((c) => c.type === "BODY")?.text ?? "",
          })
        ) as { name: string; status: string; language: string; body: string }[],
        error: null as string | null,
      };
    } catch (e) {
      return {
        templates: [],
        error: e instanceof Error ? e.message : "Erro",
      };
    }
  });

const SendInput = z.object({
  tenantId: z.string().uuid(),
  leadId: z.string().uuid(),
  text: z.string().trim().max(4000).optional(),
  channel: z.enum(["whatsapp", "instagram", "facebook"]).default("whatsapp"),
  template: z
    .object({
      name: z.string().max(512),
      language: z.string().max(20),
      params: z.array(z.string().max(500)).max(10),
    })
    .optional(),
});

export const waSend = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => SendInput.parse(d))
  .handler(async ({ data, context }) => {
    // Membership check via RLS: the caller must be able to see the lead.
    const { data: lead, error } = await context.supabase
      .from("leads")
      .select("id,contact_id,contacts(phone,name)")
      .eq("tenant_id", data.tenantId)
      .eq("id", data.leadId)
      .maybeSingle();

    if (error || !lead) return { ok: false, error: "Negócio não encontrado" };
    const rawPhone = lead.contacts?.phone ?? "";
    const channel = data.channel;
    const phone = channel === "whatsapp" ? toE164(rawPhone) : rawPhone;
    if (channel === "whatsapp" && (!phone || phone.length < 10)) {
      return { ok: false, error: "O contato não tem telefone válido com DDD cadastrado" };
    }
    if (!data.text && !data.template) return { ok: false, error: "Mensagem vazia" };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const messageText = data.template
      ? `[modelo ${data.template.name}] ${data.template.params.join(" · ")}`
      : data.text!;

    const row = {
      tenant_id: data.tenantId,
      lead_id: data.leadId,
      phone: phone || "sem-identificador",
      channel,
      direction: "out",
      kind: data.template ? "template" : "text",
      body: messageText,
      sent_by: context.userId,
    };

    const waUrl =
      channel === "whatsapp"
        ? `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(data.text || "")}`
        : null;

    // WhatsApp: Meta Cloud Gateway if configured
    if (channel === "whatsapp" && process.env["WHATSAPP_API_KEY"] && process.env["LOVABLE_API_KEY"]) {
      try {
        const { waGateway, processPending } = await import("./whatsapp.server");
        const body = data.template
          ? {
              messaging_product: "whatsapp",
              to: phone,
              type: "template",
              template: {
                name: data.template.name,
                language: { code: data.template.language },
                components: data.template.params.length
                  ? [
                      {
                        type: "body",
                        parameters: data.template.params.map((t) => ({
                          type: "text",
                          text: t,
                        })),
                      },
                    ]
                  : [],
              },
            }
          : {
              messaging_product: "whatsapp",
              to: phone,
              type: "text",
              text: { body: data.text },
            };

        const r = await waGateway("/messages", {
          method: "POST",
          body: JSON.stringify(body),
        });

        await insertInboxMessage(supabaseAdmin,{
          ...row,
          wa_id: r.messages?.[0]?.id ?? null,
          status: "accepted",
        });

        await supabaseAdmin.from("lead_events").insert({
          tenant_id: data.tenantId,
          lead_id: data.leadId,
          kind: "whatsapp",
          text: `WhatsApp (API): ${messageText}`,
        });

        await supabaseAdmin
          .from("leads")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", data.leadId);

        await processPending(10);
        return { ok: true, waUrl, mode: "api", error: null };
      } catch (err) {
        console.warn("Meta API gateway failed, falling back to direct CRM sync:", err);
      }
    }

    // Instagram/Facebook: send through Meta Graph API when configured.
    if (channel === "instagram" || channel === "facebook") {
      const token = metaToken(channel);
      if (!token) {
        return {
          ok: false,
          error: `${CHANNEL_LABEL[channel]} não configurado. Conecte a conta na Central de Integrações para enviar mensagens.`,
        };
      }
      const recipientId = (lead.contacts as { external_contact_id?: string | null } | null)?.external_contact_id || phone;
      if (!recipientId) {
        return { ok: false, error: `Contato sem identificador ${CHANNEL_LABEL[channel]}.` };
      }
      try {
        const endpoint = channel === "instagram"
          ? "https://graph.facebook.com/v21.0/me/messages"
          : "https://graph.facebook.com/v21.0/me/messages";
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            messaging_type: "RESPONSE",
            recipient: { id: recipientId },
            message: { text: messageText },
          }),
        });
        const json = await res.json().catch(() => ({} as any));
        if (!res.ok) {
          return { ok: false, error: json?.error?.message || `Falha ao enviar no ${CHANNEL_LABEL[channel]}` };
        }
        await insertInboxMessage(supabaseAdmin,{
          ...row,
          wa_id: json?.message_id ?? null,
          status: "accepted",
          external_contact_id: recipientId,
        });
        await supabaseAdmin.from("lead_events").insert({
          tenant_id: data.tenantId,
          lead_id: data.leadId,
          kind: "whatsapp",
          text: `${CHANNEL_LABEL[channel]}: ${messageText}`,
        });
        await supabaseAdmin.from("leads").update({ updated_at: new Date().toISOString() }).eq("id", data.leadId);
        return { ok: true, waUrl: null, mode: "api", error: null };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : `Falha ao enviar no ${CHANNEL_LABEL[channel]}` };
      }
    }

    // Direct CRM sync: persist directly in Supabase so it appears in the conversation,
    // updates the timeline and customer's last contact date.
    const { error: insErr } = await insertInboxMessage(supabaseAdmin,{
      ...row,
      status: "delivered",
      error: null,
    });
    if (insErr) {
      console.error("Error inserting whatsapp message:", insErr);
    }

    await supabaseAdmin.from("lead_events").insert({
      tenant_id: data.tenantId,
      lead_id: data.leadId,
      kind: "whatsapp",
      text: `WhatsApp: ${messageText}`,
    });

    await supabaseAdmin
      .from("leads")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", data.leadId);

    return { ok: true, waUrl, mode: "direct", error: null };
  });

const ReceiveInput = z.object({
  tenantId: z.string().uuid(),
  leadId: z.string().uuid(),
  text: z.string().trim().min(1).max(4000),
  channel: z.enum(["whatsapp", "instagram", "facebook"]).default("whatsapp"),
});

export const waReceive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => ReceiveInput.parse(d))
  .handler(async ({ data, context }) => {
    const { data: lead, error } = await context.supabase
      .from("leads")
      .select("id,contacts(phone)")
      .eq("tenant_id", data.tenantId)
      .eq("id", data.leadId)
      .maybeSingle();

    if (error || !lead) return { ok: false, error: "Negócio não encontrado" };
    const phone = toE164(lead.contacts?.phone ?? "");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    await insertInboxMessage(supabaseAdmin,{
      tenant_id: data.tenantId,
      lead_id: data.leadId,
      phone: phone || "55",
      channel: data.channel,
      direction: "in",
      kind: "text",
      body: data.text,
      status: "read",
    });

    await supabaseAdmin.from("lead_events").insert({
      tenant_id: data.tenantId,
      lead_id: data.leadId,
      kind: "whatsapp",
      text: `${CHANNEL_LABEL[data.channel]} (cliente): ${data.text}`,
    });

    await supabaseAdmin
      .from("leads")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", data.leadId);

    return { ok: true, error: null };
  });
