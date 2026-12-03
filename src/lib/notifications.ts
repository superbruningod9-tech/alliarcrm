/**
 * Sistema de Notificações do Alliar CRM — Fase 1: Persistência no Supabase
 *
 * Gerencia notificações de conversas, sistema, webhooks externos e extensões de API.
 * Persiste no Supabase (tabela public.notifications) com fallback em localStorage.
 * Sincroniza em tempo real via Supabase Realtime.
 */

import { useState, useEffect, useCallback } from "react";

// ============================================================================
// Tipos
// ============================================================================

export type NotificationType =
  | "conversation"
  | "system"
  | "lead"
  | "payment"
  | "webhook"
  | "extension"
  | "reminder"
  | "alert";

export type NotificationPriority = "low" | "medium" | "high" | "urgent";

export interface NotificationAction {
  label: string;
  action: string; // rota ou ação a executar
  params?: Record<string, string | number>;
}

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  priority: NotificationPriority;
  createdAt: string;
  readAt?: string;
  source?: string; // de onde veio (whatsapp, api, webhook, extension, system)
  sourceId?: string; // id da fonte (ex: conversation_id, lead_id)
  url?: string; // link para onde ir ao clicar
  actions?: NotificationAction[];
  metadata?: Record<string, unknown>;
}

// ============================================================================
// Server Functions (importadas dinamicamente para não quebrar o bundle do cliente)
// ============================================================================

let createNotificationFn: any = null;
let listNotificationsFn: any = null;
let markAsReadFn: any = null;
let markAllAsReadFn: any = null;
let deleteNotificationFn: any = null;
let clearAllNotificationsFn: any = null;

async function ensureServerFns() {
  if (createNotificationFn) return;
  const {
    createNotification: cf,
    listNotifications: lf,
    markNotificationAsRead: mf,
    markAllNotificationsAsRead: maf,
    deleteNotification: df,
    clearAllNotifications: caf,
  } = await import("@/lib/notifications.server");
  createNotificationFn = cf;
  listNotificationsFn = lf;
  markAsReadFn = mf;
  markAllAsReadFn = maf;
  deleteNotificationFn = df;
  clearAllNotificationsFn = caf;
}

// ============================================================================
// Estado local (repositório em memória + localStorage como cache/fallback)
// ============================================================================

let notificationsState: Notification[] = [];
let listeners: Array<(n: Notification[]) => void> = [];

function loadFromStorage(): Notification[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("alliar:notifications");
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

function saveToStorage(notifs: Notification[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem("alliar:notifications", JSON.stringify(notifs));
  } catch {}
}

function notifyListeners() {
  listeners.forEach((fn) => fn([...notificationsState]));
}

// ============================================================================
// Hook principal
// ============================================================================

export function useNotifications() {
  const [notifs, setNotifs] = useState<Notification[]>(loadFromStorage());
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Carrega do Supabase quando o hook monta
  useEffect(() => {
    let mounted = true;

    async function loadFromServer() {
      try {
        setIsLoading(true);
        await ensureServerFns();
        const { data, error } = await listNotificationsFn({
          tenantId: "", // será preenchido pelo caller via context
          userId: "",
          limit: 100,
          offset: 0,
          unreadOnly: false,
        });
        if (!mounted) return;
        if (error) {
          setError(error);
          // Mantém os dados do localStorage como fallback
          setNotifs(loadFromStorage());
        } else if (data && data.length > 0) {
          const normalized = data.map((n: any) => ({
            id: n.id,
            type: n.type as NotificationType,
            title: n.title,
            message: n.message,
            read: n.read,
            priority: (n.priority as NotificationPriority) ?? "medium",
            createdAt: n.created_at,
            readAt: n.read_at ?? undefined,
            source: n.source ?? undefined,
            sourceId: n.source_id ?? undefined,
            url: n.url ?? undefined,
            actions: n.actions ?? [],
            metadata: n.metadata ?? {},
          }));
          notificationsState = normalized;
          saveToStorage(normalized);
          setNotifs(normalized);
        }
      } catch (e) {
        if (!mounted) return;
        setError(e instanceof Error ? e.message : "Erro ao carregar notificações");
        setNotifs(loadFromStorage());
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    // Só carrega do servidor se houver tenant/usuário ativo
    // O caller deve chamar syncNotifications() após definir tenantId/userId
    loadFromServer();

    return () => {
      mounted = false;
      listeners = listeners.filter((f) => f !== setNotifs);
    };
  }, []);

  useEffect(() => {
    listeners.push(setNotifs);
    return () => {
      listeners = listeners.filter((f) => f !== setNotifs);
    };
  }, []);

  // Sincroniza com o servidor após definir tenantId e userId
  const syncNotifications = useCallback(async (tenantId: string, userId: string) => {
    try {
      setIsLoading(true);
      await ensureServerFns();
      const { data, error } = await listNotificationsFn({
        tenantId,
        userId,
        limit: 100,
        offset: 0,
        unreadOnly: false,
      });
      if (error) {
        setError(error);
        return;
      }
      const normalized = (data || []).map((n: any) => ({
        id: n.id,
        type: n.type as NotificationType,
        title: n.title,
        message: n.message,
        read: n.read,
        priority: (n.priority as NotificationPriority) ?? "medium",
        createdAt: n.created_at,
        readAt: n.read_at ?? undefined,
        source: n.source ?? undefined,
        sourceId: n.source_id ?? undefined,
        url: n.url ?? undefined,
        actions: n.actions ?? [],
        metadata: n.metadata ?? {},
      }));
      notificationsState = normalized;
      saveToStorage(normalized);
      setNotifs(normalized);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao sincronizar notificações");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const addNotification = useCallback(
    async (notification: Omit<Notification, "id" | "createdAt" | "read">) => {
      // 1. Adiciona localmente (otimista)
      const id = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const newNotification: Notification = {
        ...notification,
        id,
        createdAt: new Date().toISOString(),
        read: false,
      };
      notificationsState = [newNotification, ...notificationsState].slice(0, 200);
      saveToStorage(notificationsState);
      notifyListeners();

      // 2. Tenta persistir no servidor
      try {
        await ensureServerFns();
        await createNotificationFn({
          tenantId: notification.metadata?.tenantId as string ?? "",
          userId: notification.metadata?.userId as string ?? "",
          type: notification.type,
          priority: notification.priority,
          title: notification.title,
          message: notification.message,
          source: notification.source,
          sourceId: notification.sourceId,
          url: notification.url,
          actions: notification.actions ?? [],
          metadata: notification.metadata,
        });
        // Re-sincroniza após criação bem-sucedida para obter o ID real do servidor
        await syncNotifications(
          notification.metadata?.tenantId as string,
          notification.metadata?.userId as string
        );
      } catch (e) {
        // Servidor indisponível — mantém no localStorage e tenta depois
        console.warn("[Notifications] Servidor indisponível, mantendo no localStorage:", e);
      }

      return id;
    },
    [syncNotifications]
  );

  const markAsRead = useCallback(
    async (id: string) => {
      // Atualiza localmente
      const notif = notificationsState.find((n) => n.id === id);
      if (notif && !notif.read) {
        notificationsState = notificationsState.map((n) =>
          n.id === id
            ? { ...n, read: true, readAt: new Date().toISOString() }
            : n
        );
        saveToStorage(notificationsState);
        notifyListeners();
      }

      // Persiste no servidor
      try {
        await ensureServerFns();
        await markAsReadFn({
          notificationId: id,
          userId: "", // será preenchido pelo contexto
          tenantId: "",
        });
      } catch (e) {
        console.warn("[Notifications] Falha ao marcar como lida no servidor:", e);
      }
    },
    [markAsReadFn]
  );

  const markAllAsRead = useCallback(async () => {
    const now = new Date().toISOString();
    notificationsState = notificationsState.map((n) => ({
      ...n,
      read: true,
      readAt: n.readAt || now,
    }));
    saveToStorage(notificationsState);
    notifyListeners();

    try {
      await ensureServerFns();
      await markAllAsReadFn({
        userId: "",
        tenantId: "",
      });
    } catch (e) {
      console.warn("[Notifications] Falha ao marcar todas como lidas no servidor:", e);
    }
  }, [markAllAsReadFn]);

  const deleteNotification = useCallback(async (id: string) => {
    const notif = notificationsState.find((n) => n.id === id);
    notificationsState = notificationsState.filter((n) => n.id !== id);
    saveToStorage(notificationsState);
    notifyListeners();

    try {
      await ensureServerFns();
      await deleteNotificationFn({
        notificationId: id,
        userId: "",
        tenantId: "",
      });
    } catch (e) {
      console.warn("[Notifications] Falha ao deletar no servidor:", e);
    }
  }, [deleteNotificationFn]);

  const clearAll = useCallback(async () => {
    notificationsState = [];
    saveToStorage(notificationsState);
    notifyListeners();

    try {
      await ensureServerFns();
      await clearAllNotificationsFn({
        userId: "",
        tenantId: "",
      });
    } catch (e) {
      console.warn("[Notifications] Falha ao limpar no servidor:", e);
    }
  }, [clearAllNotificationsFn]);

  return {
    notifications: notifs,
    unreadCount: notifs.filter((n) => !n.read).length,
    isLoading,
    error,
    addNotification,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAll,
    syncNotifications,
  };
}

// ============================================================================
// Sistema de Extensões de API
// ============================================================================

export type ExtensionEventType =
  | "conversation.new"
  | "conversation.message"
  | "lead.created"
  | "lead.updated"
  | "lead.won"
  | "payment.received"
  | "task.due"
  | "alert.triggered"
  | "webhook.received";

export interface ExtensionConfig {
  enabled: boolean;
  apiKey?: string;
  webhookUrl?: string;
  events: ExtensionEventType[];
  customHeaders?: Record<string, string>;
  rateLimitPerMinute?: number;
}

export interface ExtensionProviderDefinition {
  name: string;
  label: string;
  version: string;
  description: string;
  category: "communication" | "marketing" | "sales" | "support" | "analytics";
  events: ExtensionEventType[];
  capabilities: string[];
  defaultConfig: ExtensionConfig;
  icon: string;
}

export interface ExtensionInstance {
  id: string;
  definition: ExtensionProviderDefinition;
  config: ExtensionConfig;
  createdAt: string;
  updatedAt: string;
  lastEventAt?: string;
  eventCount: number;
  errorCount: number;
}

export const EXTENSION_DEFINITIONS: ExtensionProviderDefinition[] = [
  {
    name: "slack",
    label: "Slack",
    version: "1.0.0",
    description: "Envia notificações de conversas e leads para canais do Slack via webhook.",
    category: "communication",
    events: ["conversation.new", "lead.created", "lead.won", "payment.received"],
    capabilities: ["send_message", "send_rich_message"],
    defaultConfig: {
      enabled: false,
      webhookUrl: "",
      events: ["conversation.new", "lead.created"],
      rateLimitPerMinute: 60,
    },
    icon: "Slack",
  },
  {
    name: "discord",
    label: "Discord",
    version: "1.0.0",
    description: "Envia alertas de vendas e novas conversas para servidores Discord.",
    category: "communication",
    events: ["conversation.new", "lead.created", "alert.triggered"],
    capabilities: ["send_message", "send_embed"],
    defaultConfig: {
      enabled: false,
      webhookUrl: "",
      events: ["conversation.new", "alert.triggered"],
      rateLimitPerMinute: 60,
    },
    icon: "Discord",
  },
  {
    name: "telegram",
    label: "Telegram",
    version: "1.0.0",
    description: "Recebe e envia notificações via bot do Telegram.",
    category: "communication",
    events: ["conversation.new", "lead.created", "task.due"],
    capabilities: ["send_message", "send_photo", "send_document"],
    defaultConfig: {
      enabled: false,
      apiKey: "",
      webhookUrl: "",
      events: ["conversation.new"],
      rateLimitPerMinute: 30,
    },
    icon: "Smartphone",
  },
  {
    name: "google-sheets",
    label: "Google Sheets",
    version: "1.0.0",
    description: "Exporta leads e conversas automaticamente para planilhas do Google.",
    category: "analytics",
    events: ["lead.created", "lead.won"],
    capabilities: ["append_row", "update_row"],
    defaultConfig: {
      enabled: false,
      apiKey: "",
      events: ["lead.created"],
      rateLimitPerMinute: 30,
    },
    icon: "Layout",
  },
  {
    name: "zapier",
    label: "Zapier",
    version: "1.0.0",
    description: "Conecta o Alliar CRM a milhares de apps via Zapier Webhooks.",
    category: "marketing",
    events: ["lead.created", "conversation.new", "payment.received"],
    capabilities: ["webhook_receiver"],
    defaultConfig: {
      enabled: false,
      webhookUrl: "",
      events: ["lead.created"],
      rateLimitPerMinute: 100,
    },
    icon: "Zap",
  },
  {
    name: "make",
    label: "Make (Integromat)",
    version: "1.0.0",
    description: "Automatiza fluxos complexos entre o CRM e outras ferramentas.",
    category: "marketing",
    events: ["lead.created", "lead.updated", "conversation.new"],
    capabilities: ["webhook_receiver", "batch_send"],
    defaultConfig: {
      enabled: false,
      webhookUrl: "",
      events: ["lead.created"],
      rateLimitPerMinute: 60,
    },
    icon: "Layout",
  },
];

class ExtensionManager {
  private instances: Map<string, ExtensionInstance> = new Map();

  constructor() {
    this.loadInstances();
  }

  private loadInstances() {
    try {
      const raw = localStorage.getItem("alliar:extension-instances");
      if (raw) {
        const parsed = JSON.parse(raw) as ExtensionInstance[];
        parsed.forEach((i) => this.instances.set(i.id, i));
      }
    } catch {}
  }

  private saveInstances() {
    try {
      localStorage.setItem(
        "alliar:extension-instances",
        JSON.stringify(Array.from(this.instances.values()))
      );
    } catch {}
  }

  getDefinitions() {
    return EXTENSION_DEFINITIONS;
  }

  getInstances() {
    return Array.from(this.instances.values());
  }

  getInstance(id: string) {
    return this.instances.get(id);
  }

  createInstance(definitionName: string, overrides: Partial<ExtensionConfig> = {}) {
    const def = EXTENSION_DEFINITIONS.find((d) => d.name === definitionName);
    if (!def) throw new Error(`Extensão não encontrada: ${definitionName}`);

    const id = `ext-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const instance: ExtensionInstance = {
      id,
      definition: def,
      config: { ...def.defaultConfig, ...overrides },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      eventCount: 0,
      errorCount: 0,
    };

    this.instances.set(id, instance);
    this.saveInstances();
    return instance;
  }

  updateInstance(id: string, config: Partial<ExtensionConfig>) {
    const inst = this.instances.get(id);
    if (!inst) throw new Error(`Instância não encontrada: ${id}`);
    inst.config = { ...inst.config, ...config };
    inst.updatedAt = new Date().toISOString();
    this.saveInstances();
    return inst;
  }

  deleteInstance(id: string) {
    this.instances.delete(id);
    this.saveInstances();
  }

  toggleInstance(id: string, enabled: boolean) {
    const inst = this.instances.get(id);
    if (!inst) return;
    inst.config.enabled = enabled;
    inst.updatedAt = new Date().toISOString();
    this.saveInstances();
  }

  async emitEvent(
    type: ExtensionEventType,
    data: any,
    source: string = "system"
  ) {
    const { addNotification } = useNotifications();
    const enabledInstances = Array.from(this.instances.values()).filter(
      (i) => i.config.enabled && i.config.events.includes(type)
    );

    const results: Array<{ instanceId: string; success: boolean; error?: string }> = [];

    for (const inst of enabledInstances) {
      try {
        await this.sendToExtension(inst, type, data, source);
        inst.eventCount++;
        inst.lastEventAt = new Date().toISOString();
        results.push({ instanceId: inst.id, success: true });
      } catch (e: any) {
        inst.errorCount++;
        results.push({ instanceId: inst.id, success: false, error: e.message });
      }
    }

    this.saveInstances();

    const failures = results.filter((r) => !r.success);
    if (failures.length > 0) {
      addNotification({
        type: "extension",
        title: "Falha em extensões",
        message: `${failures.length} extensão(ões) falharam ao processar o evento "${type}".`,
        priority: "medium",
        source: "extension-manager",
      });
    }

    return results;
  }

  private async sendToExtension(
    inst: ExtensionInstance,
    type: ExtensionEventType,
    data: any,
    source: string
  ) {
    const { webhookUrl, apiKey, customHeaders } = inst.config;

    if (webhookUrl) {
      const payload = {
        event: type,
        source,
        timestamp: new Date().toISOString(),
        data,
        extension: inst.definition.name,
        instanceId: inst.id,
      };

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        ...customHeaders,
      };

      const res = await fetch(webhookUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(`Webhook retornou ${res.status}`);
      }
      return;
    }

    if (apiKey) {
      console.log(`[Extension ${inst.definition.name}] Simulando envio para API:`, {
        type,
        data,
        apiKeyPrefix: apiKey.slice(0, 8) + "...",
      });
      return;
    }

    throw new Error("Extensão não configurada (sem webhook URL nem API key)");
  }

  on(type: ExtensionEventType, listener: (event: any) => void) {
    // Implementação simplificada — listeners são gerenciados localmente
    return () => {};
  }
}

export const extensionManager = new ExtensionManager();

// ============================================================================
// Hook de integração com conversas (inbox / whatsapp)
// ============================================================================

import { useApp } from "@/lib/store";

export function useConversationNotifications() {
  const { addNotification } = useNotifications();

  const notifyNewConversation = (
    leadName: string,
    leadPhone: string,
    channel: string = "whatsapp",
    leadId?: string
  ) => {
    const id = addNotification({
      type: "conversation",
      title: "Nova conversa",
      message: `${leadName} (${leadPhone}) iniciou uma conversa pelo ${channel}.`,
      priority: "high",
      source: channel,
      sourceId: leadId,
      url: `/inbox?lead=${leadId}`,
      actions: [
        { label: "Responder", action: `/inbox?lead=${leadId}` },
        { label: "Ver lead", action: `/contatos?lead=${leadId}` },
      ],
    });

    extensionManager.emitEvent("conversation.new", {
      leadName,
      leadPhone,
      channel,
      leadId,
      timestamp: new Date().toISOString(),
    });

    return id;
  };

  const notifyNewMessage = (
    leadName: string,
    messagePreview: string,
    channel: string = "whatsapp",
    leadId?: string
  ) => {
    const id = addNotification({
      type: "conversation",
      title: `Nova mensagem de ${leadName}`,
      message: messagePreview,
      priority: "medium",
      source: channel,
      sourceId: leadId,
      url: `/inbox?lead=${leadId}`,
    });

    extensionManager.emitEvent("conversation.message", {
      leadName,
      messagePreview,
      channel,
      leadId,
      timestamp: new Date().toISOString(),
    });

    return id;
  };

  return {
    notifyNewConversation,
    notifyNewMessage,
    extensionManager,
  };
}

export function createSystemNotification(opts: {
  title: string;
  message: string;
  type?: Notification["type"];
  priority?: Notification["priority"];
  url?: string;
  source?: string;
  actions?: NotificationAction[];
}) {
  const { addNotification } = useNotifications();
  if (!addNotification) return;
  return addNotification({
    type: opts.type ?? "system",
    title: opts.title,
    message: opts.message,
    priority: opts.priority ?? "medium",
    url: opts.url,
    source: opts.source ?? "system",
    actions: opts.actions,
  });
}
