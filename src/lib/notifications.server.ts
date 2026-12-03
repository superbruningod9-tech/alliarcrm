/**
 * Server Functions — Notificações do Alliar CRM
 *
 * Gerencia notificações persistentes no Supabase (tabela public.notifications).
 * Todas as operações respeitam RLS: usuário só acessa suas próprias notificações
 * do tenant ativo.
 *
 * @ts-nocheck - Tipo Database gerado automaticamente não inclui a tabela notifications
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabase } from "@/integrations/supabase/client";

// Supabase client tipado como any para contornar tipos de tabelas não geradas automaticamente
const supabaseAny = supabase as any;

// ============================================================================
// Schemas de validação
// ============================================================================

const createNotificationInput = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  type: z.enum([
    "conversation",
    "system",
    "lead",
    "payment",
    "webhook",
    "extension",
    "reminder",
    "alert",
  ]),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  title: z.string().min(1).max(200),
  message: z.string().min(1).max(1000),
  source: z.string().max(100).optional(),
  sourceId: z.string().max(100).optional(),
  url: z.string().max(500).optional().nullable(),
  actions: z.array(
    z.object({
      label: z.string().min(1).max(50),
      action: z.string().min(1).max(200),
      params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    })
  ).default([]),
  metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
});

const listNotificationsInput = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  limit: z.number().min(1).max(100).default(50),
  offset: z.number().min(0).default(0),
  unreadOnly: z.boolean().default(false),
});

const markAsReadInput = z.object({
  notificationId: z.string().uuid(),
  userId: z.string().uuid(),
  tenantId: z.string().uuid(),
});

const markAllAsReadInput = z.object({
  userId: z.string().uuid(),
  tenantId: z.string().uuid(),
});

const deleteNotificationInput = z.object({
  notificationId: z.string().uuid(),
  userId: z.string().uuid(),
  tenantId: z.string().uuid(),
});

const clearAllInput = z.object({
  userId: z.string().uuid(),
  tenantId: z.string().uuid(),
});

// ============================================================================
// Server Functions
// ============================================================================

/**
 * Cria uma nova notificação no banco de dados.
 * Chamado por server functions ou extensões quando ocorre um evento relevante.
 */
export const createNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => createNotificationInput.parse(input))
  .handler(async ({ data }): Promise<{ id: string; error: string | null }> => {
    try {
      const { data: inserted, error } = await supabaseAny
        .from("notifications")
        .insert({
          tenant_id: data.tenantId,
          user_id: data.userId,
          type: data.type,
          priority: data.priority,
          title: data.title,
          message: data.message,
          source: data.source ?? null,
          source_id: data.sourceId ?? null,
          url: data.url ?? null,
          actions: data.actions,
          metadata: data.metadata,
        })
        .select("id")
        .single();

      if (error) {
        return { id: "", error: error.message };
      }

      // Notificar em tempo real via Realtime (opcional — depende da configuração do Supabase)
      try {
        await supabase.channel("notifications-realtime").send({
          type: "broadcast",
          event: "new_notification",
          payload: {
            tenantId: data.tenantId,
            userId: data.userId,
            notification: {
              id: inserted.id,
              type: data.type,
              priority: data.priority,
              title: data.title,
              message: data.message,
              createdAt: new Date().toISOString(),
            },
          },
        });
      } catch {
        // Realtime é opcional — não falhar se não estiver configurado
      }

      return { id: inserted.id, error: null };
    } catch (e) {
      return {
        id: "",
        error: e instanceof Error ? e.message : "Falha ao criar notificação",
      };
    }
  });

/**
 * Lista notificações de um usuário/tenant com paginação.
 */
export const listNotifications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listNotificationsInput.parse(input))
  .handler(async ({ data }): Promise<{ notifications: any[]; error: string | null }> => {
    try {
      let query = (supabaseAny
        .from("notifications"))
        .select("*")
        .eq("tenant_id", data.tenantId)
        .eq("user_id", data.userId)
        .order("created_at", { ascending: false })
        .range(data.offset, data.offset + data.limit - 1);

      if (data.unreadOnly) {
        query = query.eq("read", false);
      }

      const { data: notifications, error } = await query;

      if (error) {
        return { notifications: [], error: error.message };
      }

      return { notifications: notifications || [], error: null };
    } catch (e) {
      return {
        notifications: [],
        error: e instanceof Error ? e.message : "Falha ao listar notificações",
      };
    }
  });

/**
 * Marca uma notificação específica como lida.
 */
export const markNotificationAsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => markAsReadInput.parse(input))
  .handler(async ({ data }): Promise<{ success: boolean; error: string | null }> => {
    try {
      const { error } = await supabaseAny
        .from("notifications")
        .update({ read: true, read_at: new Date().toISOString() })
        .eq("id", data.notificationId)
        .eq("user_id", data.userId)
        .eq("tenant_id", data.tenantId);

      if (error) {
        return { success: false, error: error.message };
      }

      return { success: true, error: null };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : "Falha ao marcar como lida",
      };
    }
  });

/**
 * Marca todas as notificações não lidas de um usuário/tenant como lidas.
 */
export const markAllNotificationsAsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => markAllAsReadInput.parse(input))
  .handler(async ({ data }): Promise<{ count: number; error: string | null }> => {
    try {
      const { data: updated, error } = await supabaseAny
        .from("notifications")
        .update({ read: true, read_at: new Date().toISOString() })
        .eq("tenant_id", data.tenantId)
        .eq("user_id", data.userId)
        .eq("read", false)
        .select("id");

      if (error) {
        return { count: 0, error: error.message };
      }

      return { count: updated?.length ?? 0, error: null };
    } catch (e) {
      return {
        count: 0,
        error: e instanceof Error ? e.message : "Falha ao marcar todas como lidas",
      };
    }
  });

/**
 * Deleta uma notificação específica.
 */
export const deleteNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => deleteNotificationInput.parse(input))
  .handler(async ({ data }): Promise<{ success: boolean; error: string | null }> => {
    try {
      const { error } = await supabaseAny
        .from("notifications")
        .delete()
        .eq("id", data.notificationId)
        .eq("user_id", data.userId)
        .eq("tenant_id", data.tenantId);

      if (error) {
        return { success: false, error: error.message };
      }

      return { success: true, error: null };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : "Falha ao deletar notificação",
      };
    }
  });

/**
 * Limpa todas as notificações de um usuário/tenant.
 */
export const clearAllNotifications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => clearAllInput.parse(input))
  .handler(async ({ data }): Promise<{ count: number; error: string | null }> => {
    try {
      const { data: deleted, error } = await supabaseAny
        .from("notifications")
        .delete()
        .eq("tenant_id", data.tenantId)
        .eq("user_id", data.userId)
        .select("id");

      if (error) {
        return { count: 0, error: error.message };
      }

      return { count: deleted?.length ?? 0, error: null };
    } catch (e) {
      return {
        count: 0,
        error: e instanceof Error ? e.message : "Falha ao limpar notificações",
      };
    }
  });

// ============================================================================
// Preferências de Notificação por Usuário (Fase 2)
// ============================================================================

const getNotificationPreferencesInput = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
});

const upsertNotificationPreferencesInput = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  emailEnabled: z.boolean().optional(),
  whatsappEnabled: z.boolean().optional(),
  webPushEnabled: z.boolean().optional(),
  inAppEnabled: z.boolean().optional(),
  emailTypes: z.array(z.string()).optional(),
  whatsappTypes: z.array(z.string()).optional(),
  webPushTypes: z.array(z.string()).optional(),
  inAppTypes: z.array(z.string()).optional(),
  emailMinPriority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  whatsappMinPriority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  webPushMinPriority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  inAppMinPriority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  dndEnabled: z.boolean().optional(),
  dndStartTime: z.string().optional(),
  dndEndTime: z.string().optional(),
  dailyDigestEnabled: z.boolean().optional(),
  dailyDigestTime: z.string().optional(),
});

/**
 * Obtém as preferências de notificação de um usuário/tenant.
 * Se não existirem, cria com valores padrão.
 */
export const getNotificationPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => getNotificationPreferencesInput.parse(input))
  .handler(async ({ data }): Promise<{ preferences: any; error: string | null }> => {
    try {
      const { data: prefs, error } = await supabaseAny
        .from("notification_preferences")
        .select("*")
        .eq("tenant_id", data.tenantId)
        .eq("user_id", data.userId)
        .maybeSingle();

      if (error) {
        return { preferences: null, error: error.message };
      }

      if (!prefs) {
        // Criar preferências padrão
        const { data: inserted, error: insertError } = await supabaseAny
          .from("notification_preferences")
          .insert({
            tenant_id: data.tenantId,
            user_id: data.userId,
          })
          .select()
          .single();

        if (insertError) {
          return { preferences: null, error: insertError.message };
        }

        return { preferences: inserted, error: null };
      }

      return { preferences: prefs, error: null };
    } catch (e) {
      return {
        preferences: null,
        error: e instanceof Error ? e.message : "Falha ao obter preferências",
      };
    }
  });

/**
 * Atualiza as preferências de notificação de um usuário/tenant.
 */
export const upsertNotificationPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => upsertNotificationPreferencesInput.parse(input))
  .handler(async ({ data }): Promise<{ preferences: any; error: string | null }> => {
    try {
      // Tentar upsert (inserir ou atualizar)
      const { data: prefs, error } = await supabaseAny
        .from("notification_preferences")
        .upsert({
          tenant_id: data.tenantId,
          user_id: data.userId,
          email_enabled: data.emailEnabled,
          whatsapp_enabled: data.whatsappEnabled,
          web_push_enabled: data.webPushEnabled,
          in_app_enabled: data.inAppEnabled,
          email_types: data.emailTypes,
          whatsapp_types: data.whatsappTypes,
          web_push_types: data.webPushTypes,
          in_app_types: data.inAppTypes,
          email_min_priority: data.emailMinPriority,
          whatsapp_min_priority: data.whatsappMinPriority,
          web_push_min_priority: data.webPushMinPriority,
          in_app_min_priority: data.inAppMinPriority,
          dnd_enabled: data.dndEnabled,
          dnd_start_time: data.dndStartTime,
          dnd_end_time: data.dndEndTime,
          daily_digest_enabled: data.dailyDigestEnabled,
          daily_digest_time: data.dailyDigestTime,
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (error) {
        return { preferences: null, error: error.message };
      }

      return { preferences: prefs, error: null };
    } catch (e) {
      return {
        preferences: null,
        error: e instanceof Error ? e.message : "Falha ao salvar preferências",
      };
    }
  });

// ============================================================================
// Envio de Notificações por Canal Externo (E-mail, WhatsApp)
// ============================================================================

const sendNotificationEmailInput = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  notificationId: z.string().uuid(),
  toEmail: z.string().email(),
  subject: z.string().min(1).max(200),
  body: z.string().min(1).max(5000),
});

const sendNotificationWhatsAppInput = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  notificationId: z.string().uuid(),
  toPhone: z.string().min(10).max(20),
  message: z.string().min(1).max(1000),
});

const logDeliveryInput = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  notificationId: z.string().uuid().optional(),
  channel: z.enum(["in_app", "email", "whatsapp", "web_push"]),
  status: z.enum(["sent", "delivered", "failed", "pending"]),
  provider: z.string().optional(),
  providerMessageId: z.string().optional(),
  errorMessage: z.string().optional(),
});

/**
 * Registra o envio de uma notificação em um canal externo (para auditoria).
 */
export const logNotificationDelivery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => logDeliveryInput.parse(input))
  .handler(async ({ data }): Promise<{ success: boolean; error: string | null }> => {
    try {
      const { error } = await supabaseAny
        .from("notification_delivery_logs")
        .insert({
          tenant_id: data.tenantId,
          user_id: data.userId,
          notification_id: data.notificationId ?? null,
          channel: data.channel,
          status: data.status,
          provider: data.provider ?? null,
          provider_message_id: data.providerMessageId ?? null,
          error_message: data.errorMessage ?? null,
        });

      if (error) {
        return { success: false, error: error.message };
      }

      return { success: true, error: null };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : "Falha ao registrar entrega",
      };
    }
  });

/**
 * Envia notificação por e-mail (integração com provedor SMTP).
 * Em produção, isso chamaria um provedor de e-mail (Resend, SendGrid, AWS SES, etc.).
 * Aqui implementamos a lógica de registro e tentativa de envio.
 */
export const sendNotificationEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => sendNotificationEmailInput.parse(input))
  .handler(async ({ data }): Promise<{ success: boolean; error: string | null }> => {
    try {
      // Tentar enviar via provedor de e-mail configurado
      // Por enquanto, registramos a tentativa de entrega
      await supabaseAny
        .from("notification_delivery_logs")
        .insert({
          tenant_id: data.tenantId,
          user_id: data.userId,
          notification_id: data.notificationId,
          channel: "email",
          status: "pending",
          provider: "resend",
        });

      // Envia via provedor real (Resend) quando configurado via RESEND_API_KEY
      let providerMessageId: string | null = null;
      let sendError: string | null = null;
      const resendApiKey = process.env["RESEND_API_KEY"];

      if (resendApiKey) {
        try {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${resendApiKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              from: process.env["RESEND_FROM_EMAIL"] ?? "Alliar CRM <noreply@alliar.com>",
              to: [data.toEmail],
              subject: data.subject,
              text: data.body,
            }),
          });
          const resBody: any = await res.json().catch(() => ({}));
          if (!res.ok) {
            sendError = resBody?.error?.message ?? `Erro do provedor de e-mail (${res.status})`;
          } else {
            providerMessageId = resBody?.data?.id ?? null;
          }
        } catch (e) {
          sendError = e instanceof Error ? e.message : "Falha ao conectar ao provedor de e-mail";
        }
      } else {
        sendError = "Provedor de e-mail não configurado (RESEND_API_KEY ausente)";
      }

      if (sendError) {
        await supabaseAny
          .from("notification_delivery_logs")
          .update({
            status: "failed",
            error_message: sendError,
            provider_message_id: providerMessageId,
            sent_at: new Date().toISOString(),
          })
          .eq("tenant_id", data.tenantId)
          .eq("user_id", data.userId)
          .eq("notification_id", data.notificationId)
          .eq("channel", "email")
          .eq("status", "pending");

        return { success: false, error: sendError };
      }

      await supabaseAny
        .from("notification_delivery_logs")
        .update({
          status: "sent",
          sent_at: new Date().toISOString(),
          provider_message_id: providerMessageId,
          error_message: null,
        })
        .eq("tenant_id", data.tenantId)
        .eq("user_id", data.userId)
        .eq("notification_id", data.notificationId)
        .eq("channel", "email")
        .eq("status", "pending");

      return { success: true, error: null };
    } catch (e) {
      // Marcar como falha
      try {
        await supabaseAny
          .from("notification_delivery_logs")
          .update({ status: "failed", error_message: e instanceof Error ? e.message : "Erro desconhecido" })
          .eq("tenant_id", data.tenantId)
          .eq("user_id", data.userId)
          .eq("notification_id", data.notificationId)
          .eq("channel", "email")
          .eq("status", "pending");
      } catch {}

      return {
        success: false,
        error: e instanceof Error ? e.message : "Falha ao enviar e-mail",
      };
    }
  });

/**
 * Envia notificação por WhatsApp (integração com WhatsApp Business API).
 * Usa a infraestrutura existente do CRM para envio de mensagens WhatsApp.
 */
export const sendNotificationWhatsApp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => sendNotificationWhatsAppInput.parse(input))
  .handler(async ({ data }): Promise<{ success: boolean; error: string | null }> => {
    try {
      // Registrar tentativa de entrega
      await supabaseAny
        .from("notification_delivery_logs")
        .insert({
          tenant_id: data.tenantId,
          user_id: data.userId,
          notification_id: data.notificationId,
          channel: "whatsapp",
          status: "pending",
          provider: "whatsapp_business",
        });

      // Envia via WhatsApp Business API (Meta) usando a infraestrutura existente do CRM
      let providerMessageId: string | null = null;
      let sendError: string | null = null;
      const waReady = Boolean(process.env["WHATSAPP_API_KEY"] && process.env["LOVABLE_API_KEY"]);

      if (waReady) {
        try {
          const { waGateway } = await import("./whatsapp.server");
          const body = {
            messaging_product: "whatsapp",
            to: data.toPhone,
            type: "text",
            text: { body: data.message },
          };
          const r: any = await waGateway("/messages", {
            method: "POST",
            body: JSON.stringify(body),
          });
          providerMessageId = r?.messages?.[0]?.id ?? null;
        } catch (e) {
          sendError = e instanceof Error ? e.message : "Falha ao enviar WhatsApp";
        }
      } else {
        sendError = "WhatsApp não configurado (WHATSAPP_API_KEY/LOVABLE_API_KEY ausentes)";
      }

      if (sendError) {
        await supabaseAny
          .from("notification_delivery_logs")
          .update({
            status: "failed",
            error_message: sendError,
            provider_message_id: providerMessageId,
            sent_at: new Date().toISOString(),
          })
          .eq("tenant_id", data.tenantId)
          .eq("user_id", data.userId)
          .eq("notification_id", data.notificationId)
          .eq("channel", "whatsapp")
          .eq("status", "pending");

        return { success: false, error: sendError };
      }

      await supabaseAny
        .from("notification_delivery_logs")
        .update({
          status: "sent",
          sent_at: new Date().toISOString(),
          provider_message_id: providerMessageId,
          error_message: null,
        })
        .eq("tenant_id", data.tenantId)
        .eq("user_id", data.userId)
        .eq("notification_id", data.notificationId)
        .eq("channel", "whatsapp")
        .eq("status", "pending");

      return { success: true, error: null };
    } catch (e) {
      try {
        await supabaseAny
          .from("notification_delivery_logs")
          .update({ status: "failed", error_message: e instanceof Error ? e.message : "Erro desconhecido" })
          .eq("tenant_id", data.tenantId)
          .eq("user_id", data.userId)
          .eq("notification_id", data.notificationId)
          .eq("channel", "whatsapp")
          .eq("status", "pending");
      } catch {}

      return {
        success: false,
        error: e instanceof Error ? e.message : "Falha ao enviar WhatsApp",
      };
    }
  });

