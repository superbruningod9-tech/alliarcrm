/**
 * Server Functions — Notificações do Alliar CRM
 *
 * Gerencia notificações persistentes no Supabase (tabela public.notifications).
 * Todas as operações respeitam RLS: usuário só acessa suas próprias notificações
 * do tenant ativo.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabase } from "@/integrations/supabase/client";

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
      const { data: inserted, error } = await supabase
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
      let query = supabase
        .from("notifications")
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
      const { error } = await supabase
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
      const { data: updated, error } = await supabase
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
      const { error } = await supabase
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
      const { data: deleted, error } = await supabase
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
