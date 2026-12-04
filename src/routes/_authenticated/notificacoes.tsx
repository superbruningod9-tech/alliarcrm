import { createFileRoute } from "@tanstack/react-router";

/**
 * Centro de Notificações do Alliar CRM
 *
 * Página completa com todas as notificações, filtros, marcação em lote
 * e integração com extensões de API.
 */

import { useState } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import {
  Bell,
  BellRing,
  X,
  CheckCircle2,
  Clock,
  ShieldAlert,
  Mail,
  CreditCard,
  Zap,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { useNotifications } from "@/lib/notifications";
import { cn } from "@/lib/utils";

const TYPE_ICONS: Record<string, typeof Bell> = {
  conversation: Mail,
  system: Bell,
  lead: ShieldAlert,
  payment: CreditCard,
  webhook: Zap,
  extension: Bell,
  reminder: Clock,
  alert: ShieldAlert,
};

const TYPE_LABELS: Record<string, string> = {
  conversation: "Conversa",
  system: "Sistema",
  lead: "Lead",
  payment: "Pagamento",
  webhook: "Webhook",
  extension: "Extensão",
  reminder: "Lembrete",
  alert: "Alerta",
};

const TYPE_COLORS: Record<string, string> = {
  conversation: "bg-blue-50 text-blue-600 border-blue-100",
  system: "bg-indigo-50 text-indigo-600 border-indigo-100",
  lead: "bg-emerald-50 text-emerald-600 border-emerald-100",
  payment: "bg-purple-50 text-purple-600 border-purple-100",
  webhook: "bg-amber-50 text-amber-600 border-amber-100",
  extension: "bg-rose-50 text-rose-600 border-rose-100",
  reminder: "bg-orange-50 text-orange-600 border-orange-100",
  alert: "bg-red-50 text-red-600 border-red-100",
};

export function NotificationsPage() {
  const {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAll,
  } = useNotifications();

  const [filter, setFilter] = useState<"all" | "unread" | "read">("all");

  const filtered = notifications.filter((n) => {
    if (filter === "unread") return !n.read;
    if (filter === "read") return n.read;
    return true;
  });

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      const now = new Date();
      const diff = now.getTime() - d.getTime();
      const minutes = Math.floor(diff / 60000);
      if (minutes < 1) return "Agora";
      if (minutes < 60) return `${minutes} min`;
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `${hours} h`;
      return `${Math.floor(hours / 24)} dias`;
    } catch {
      return "";
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Notificações"
        sub="Acompanhe conversas, alertas do sistema e eventos de integrações."
      >
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <Button
              size="sm"
              variant="default"
              onClick={markAllAsRead}
            >
              <CheckCircle2 className="mr-1 size-3.5" /> Marcar tudo como lido
            </Button>
          )}
          <Button
            size="sm"
            variant="destructive"
            onClick={clearAll}
            disabled={notifications.length === 0}
          >
            <Trash2 className="mr-1 size-3.5" /> Limpar tudo
          </Button>
        </div>
      </PageHeader>

      <div className="max-w-3xl mx-auto p-6 space-y-6">
        {/* Filtros */}
        <div className="flex gap-2">
          {(["all", "unread", "read"] as const).map((f) => (
            <Button
              key={f}
              size="sm"
              variant={filter === f ? "default" : "outline"}
              className="flex-1 text-[11px]"
              onClick={() => setFilter(f)}
            >
              {f === "all" ? "Todas" : f === "unread" ? `Não lidas (${unreadCount})` : "Lidas"}
            </Button>
          ))}
        </div>

        {/* Lista */}
        <ScrollArea className="rounded-xl border border-border bg-card">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              <Bell className="size-16 mx-auto mb-4 opacity-30" />
              <p>Sem notificações {filter === "all" ? "" : filter === "unread" ? "não lidas" : "lidas"}.</p>
            </div>
          ) : (
            <ScrollBar className="h-full w-full">
              {filtered.map((n) => (
                <div
                  key={n.id}
                  className={cn(
                    "group relative p-4 border-b border-border/50 hover:bg-muted/50 transition-colors",
                    n.read ? "bg-transparent" : "bg-blue-50/50 border-l-2 border-l-blue-600"
                  )}
                >
                  <div className="flex gap-3">
                    <div className={cn("flex-shrink-0 p-2 rounded-md text-xs", TYPE_COLORS[n.type] || "bg-gray-100 text-gray-600")}>
                      {(() => { const Icon = TYPE_ICONS[n.type] ?? Bell; return <Icon className="size-4" />; })()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm font-medium text-foreground">{n.title}</span>
                        <span className={cn(
                          "text-[10px] px-1.5 py-0.5 rounded-full",
                          n.read ? "bg-gray-100 text-gray-500" : "bg-blue-100 text-blue-600"
                        )}>
                          {n.read ? "Lido" : "Novo"}
                        </span>
                        <span className="text-[10px] text-muted-foreground ml-2">{formatTime(n.createdAt)}</span>
                      </div>
                      <p className="text-sm text-muted-foreground line-clamp-2">{n.message}</p>
                      <div className="mt-2 flex items-center gap-2 text-[10px]">
                        <span className="text-muted-foreground">{TYPE_LABELS[n.type]}</span>
                        {n.source && (
                          <span className="text-primary/60">• {n.source}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {!n.read && (
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-7 w-7 text-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            markAsRead(n.id);
                          }}
                        >
                          <CheckCircle2 className="size-3.5" />
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteNotification(n.id);
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                  {n.actions && n.actions.length > 0 && (
                    <div className="mt-3 flex gap-2">
                      {n.actions.map((a) => (
                        <Button
                          key={a.label}
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            markAsRead(n.id);
                            if (a.action) window.location.href = a.action;
                          }}
                        >
                          {a.label}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </ScrollBar>
          )}
        </ScrollArea>

        {/* Painel de extensões (informativo) */}
        <div className="rounded-xl border border-border/50 bg-muted/50 p-4">
          <div className="flex items-center gap-2 mb-3">
            <Zap className="size-4 text-amber-600" />
            <span className="text-sm font-semibold text-foreground">Integrações e extensões</span>
          </div>
          <p className="text-xs text-muted-foreground mb-3">
            Use as extensões de API para receber notificações de serviços externos (Zapier, Make, webhooks personalizados, etc.).
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline">
              Configurar webhook
            </Button>
            <Button size="sm" variant="outline">
              Gerenciar extensões
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/notificacoes")({
  component: NotificationsPage,
});
