/**
 * Sino de Notificações do Alliar CRM
 *
 * Componente para o header com badge, dropdown e centro de notificações.
 * Integra com a store de notificações e com extensões de API.
 */

"use client";

import { useState, useEffect } from "react";
import { Bell, BellRing, X, CheckCircle2, Clock, ArrowRight, ShieldAlert, Mail, Smartphone, CreditCard, Zap, Layout } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useNotifications } from "@/lib/notifications";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const TYPE_ICONS: Record<string, typeof Layout> = {
  conversation: Mail,
  system: Bell,
  lead: ShieldAlert,
  payment: CreditCard,
  webhook: Zap,
  extension: Layout,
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
  conversation: "text-blue-600 bg-blue-100",
  system: "text-indigo-600 bg-indigo-100",
  lead: "text-emerald-600 bg-emerald-100",
  payment: "text-purple-600 bg-purple-100",
  webhook: "text-amber-600 bg-amber-100",
  extension: "text-rose-600 bg-rose-100",
  reminder: "text-orange-600 bg-orange-100",
  alert: "text-red-600 bg-red-100",
};

interface NotificationBellProps {
  className?: string;
}

export function NotificationBell({ className }: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const [muted, setMuted] = useState(() =>
    typeof window !== "undefined" ? sessionStorage.getItem("alliar:notifications_muted") === "true" : false
  );

  const {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearAll,
  } = useNotifications();

  const recentNotifications = notifications.slice(0, 8);

  useEffect(() => {
    // Sincroniza mudo
    sessionStorage.setItem("alliar:notifications_muted", muted ? "true" : "false");
  }, [muted]);

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      const now = new Date();
      const diff = now.getTime() - d.getTime();
      const minutes = Math.floor(diff / 60000);
      if (minutes < 1) return "Agora";
      if (minutes < 60) return `${minutes}m`;
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `${hours}h`;
      return `${Math.floor(hours / 24)}d`;
    } catch {
      return "";
    }
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className={cn(
            "relative",
            unreadCount > 0
              ? "bg-blue-600 text-white border-blue-600 hover:bg-blue-700"
              : "text-muted-foreground hover:bg-muted",
            className
          )}
          aria-label="Notificações"
        >
          <BellRing className="size-5" />
          {unreadCount > 0 && (
            <span className="absolute top-0 right-0 flex h-4 w-4 items-center justify-center">
              <span className="inline-flex items-center rounded-full bg-red-500 px-[6px] py-[1px] text-[10px] font-semibold text-white ring-1 ring-white">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            </span>
          )}
          <span className="sr-only">{unreadCount} notificações não lidas</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[360px] p-0">
        <div className="flex items-center justify-between p-4 bg-background border-b border-border">
          <DropdownMenuLabel className="font-semibold">Notificações</DropdownMenuLabel>
          <div className="flex items-center gap-2">
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setMuted(!muted)}
              title={muted ? "Ativar som" : "Silenciar notificações"}
            >
              {muted ? <Bell className="size-4 opacity-50" /> : <Bell className="size-4" />}
            </Button>
            {unreadCount > 0 && (
              <Button
                size="sm"
                onClick={markAllAsRead}
                className="text-xs px-2"
              >
                <CheckCircle2 className="mr-1 size-3.5" /> Marcar tudo como lido
              </Button>
            )}
          </div>
        </div>

        <div className="max-h-[520px] overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="p-6 text-center text-muted-foreground">
              <Bell className="size-12 mx-auto mb-3 opacity-30" />
              <p>Sem notificações por enquanto.</p>
            </div>
          ) : (
            recentNotifications.map((n) => (
              <DropdownMenuItem
                key={n.id}
                className={cn(
                  "group flex gap-3 p-3 cursor-pointer border-b border-border/50 hover:bg-muted/50",
                  n.read ? "" : "bg-blue-50"
                )}
                onClick={() => {
                  markAsRead(n.id);
                  setOpen(false);
                  if (n.url) {
                    // Navega para a URL da notificação
                    try {
                      window.location.href = n.url;
                    } catch {}
                  }
                }}
              >
                <div className={cn("flex-shrink-0 p-1.5 rounded-md text-[10px]", TYPE_COLORS[n.type] || "text-gray-600 bg-gray-100")}>
                  {(() => { const Icon = TYPE_ICONS[n.type] ?? Layout; return <Icon className="size-3.5" />; })()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-xs font-semibold text-foreground group-hover:text-primary">{n.title}</span>
                    <span className="text-[10px] text-muted-foreground">{formatTime(n.createdAt)}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground line-clamp-2">{n.message}</p>
                  {n.actions && n.actions.length > 0 && (
                    <div className="mt-2 flex gap-1">
                      {n.actions.slice(0, 2).map((a) => (
                        <Button
                          key={a.label}
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            markAsRead(n.id);
                            setOpen(false);
                            if (a.action) window.location.href = a.action;
                          }}
                        >
                          {a.label}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
                {!n.read && (
                  <span className="w-1 h-1 rounded-full bg-blue-600" />
                )}
              </DropdownMenuItem>
            ))
          )}
          {notifications.length > 8 && (
            <DropdownMenuItem
              onClick={() => {
                try {
                  window.location.href = "/notificacoes";
                } catch {}
                setOpen(false);
              }}
              className="text-center text-xs text-primary font-medium py-2 border-t border-border/50"
            >
              Ver todas as notificações →
            </DropdownMenuItem>
          )}
        </div>

        <div className="p-3 border-t border-border/50 bg-muted/50">
          <div className="flex gap-2">
            {unreadCount > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={markAllAsRead}
                className="flex-1 text-xs"
              >
                Marcar tudo como lido
              </Button>
            )}
            <Button
              size="sm"
              variant="destructive"
              onClick={clearAll}
              className="flex-1 text-xs"
            >
            Limpar tudo
            </Button>
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default NotificationBell;
