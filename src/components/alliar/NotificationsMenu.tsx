/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, BellRing, CheckCheck, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { listNotifications, type CrmReferenceKind } from "@/lib/internal-chat";
import { markNotificationRead } from "@/lib/internal-chat.functions";
import { CrmReferenceCard } from "@/components/alliar/CrmReferenceCard";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const CRM_REFERENCE_KINDS = new Set<CrmReferenceKind>([
  "lead",
  "company",
  "contact",
  "opportunity",
  "proposal",
  "task",
]);
function isCrmReferenceKind(v: unknown): v is CrmReferenceKind {
  return typeof v === "string" && CRM_REFERENCE_KINDS.has(v as CrmReferenceKind);
}

type PermissionState = "default" | "granted" | "denied" | "unsupported";

function readPermission(): PermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return (window.Notification.permission as PermissionState) ?? "default";
}

export function NotificationsMenu({
  tenantId,
  currentUserId,
}: {
  tenantId: string;
  currentUserId: string | null;
}) {
  const qc = useQueryClient();
  const markReadFn = useServerFn(markNotificationRead);
  const [open, setOpen] = useState(false);
  const [perm, setPerm] = useState<PermissionState>(() => readPermission());

  const notifQ = useQuery({
    queryKey: ["notifications", tenantId, currentUserId],
    enabled: !!tenantId && !!currentUserId,
    queryFn: () => listNotifications(tenantId!, currentUserId!),
    refetchInterval: 15000,
  });

  const items = notifQ.data ?? [];
  const unread = useMemo(() => items.filter((n: any) => !n.read_at), [items]);

  // Realtime: invalidate + optional browser notification. No duplicate DB rows (`dedupe_key`); no localStorage.
  useEffect(() => {
    if (!tenantId || !currentUserId) return;
    const ch = supabase
      .channel(`notifications-menu-${currentUserId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${currentUserId}`,
        },
        (payload: any) => {
          void qc.invalidateQueries({ queryKey: ["notifications", tenantId, currentUserId] });
          const row = payload?.new ?? {};
          sendBrowserNotification(row.title || "Nova notificação", row.body || "");
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [tenantId, currentUserId, qc]);

  const requestPermission = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPerm("unsupported");
      toast.error("Notificações do navegador não suportadas.");
      return;
    }
    try {
      const p = await window.Notification.requestPermission();
      setPerm(p as PermissionState);
      if (p === "granted") {
        toast.success("Notificações ativadas.");
        sendBrowserNotification(
          "Notificações ativadas",
          "Você receberá avisos de novas mensagens.",
        );
      } else if (p === "denied") toast.error("Permissão de notificação negada no navegador.");
      else toast.message("Permissão de notificação pendente.");
    } catch {
      toast.error("Não foi possível solicitar permissão.");
    }
  };

  const markRead = async (id: string) => {
    try {
      await markReadFn({ data: { notificationId: id } });
      void qc.invalidateQueries({ queryKey: ["notifications", tenantId, currentUserId] });
    } catch {
      /* noop */
    }
  };

  const markAllRead = async () => {
    const targets = unread.map((n: any) => n.id).filter(Boolean);
    if (!targets.length) return;
    await Promise.allSettled(targets.map((id) => markReadFn({ data: { notificationId: id } })));
    void qc.invalidateQueries({ queryKey: ["notifications", tenantId, currentUserId] });
  };

  return (
    <div className="relative">
      <Button
        size="sm"
        variant="outline"
        className="h-9 rounded-xl border-[#E0D5C3] bg-white"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notificações"
        aria-expanded={open}
      >
        {perm === "granted" ? <BellRing className="size-4" /> : <Bell className="size-4" />}
        {unread.length > 0 && (
          <span className="ml-1.5 rounded-full bg-[#C25E38] px-1.5 text-[10px] font-bold text-white">
            {unread.length}
          </span>
        )}
      </Button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[320px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[#E0D5C3] bg-white shadow-lg animate-in fade-in slide-in-from-top-1 duration-150 motion-reduce:animate-none">
          <div className="flex items-center justify-between gap-2 border-b border-[#EAE2D5] px-3 py-2">
            <span className="text-xs font-bold">Notificações</span>
            <button
              className="text-[11px] text-[#C25E38] hover:underline disabled:opacity-50"
              disabled={!unread.length}
              onClick={() => void markAllRead()}
            >
              <CheckCheck className="mr-1 inline size-3" />
              Marcar lidas
            </button>
          </div>
          <div className="border-b border-[#EAE2D5] px-3 py-2">
            {perm === "granted" ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700">
                <ShieldCheck className="size-3.5" /> Notificações do navegador ativadas
              </span>
            ) : perm === "unsupported" ? (
              <span className="text-[11px] text-muted-foreground">
                Notificações do navegador indisponíveis.
              </span>
            ) : (
              <Button
                size="sm"
                variant="outline"
                className="h-8 w-full text-[11px]"
                onClick={() => void requestPermission()}
              >
                {perm === "denied" ? "Permissão negada no navegador" : "Permitir notificações"}
              </Button>
            )}
          </div>
          <div className="max-h-[360px] overflow-y-auto">
            {notifQ.isPending ? (
              <p className="p-4 text-center text-[11px] text-muted-foreground">Carregando…</p>
            ) : !items.length ? (
              <p className="p-4 text-center text-[11px] text-muted-foreground">Sem notificações.</p>
            ) : (
              items.map((n: any) => (
                <div
                  key={n.id}
                  className={cn(
                    "block w-full border-b border-[#F3EDE2] px-3 py-2 text-left text-[11px] hover:bg-[#F7F3EB]",
                    !n.read_at && "bg-[#FFF7ED]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{n.title || "Notificação"}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {n.created_at ? new Date(n.created_at).toLocaleString("pt-BR") : ""}
                    </span>
                  </div>
                  {n.body && (
                    <div className="mt-0.5 line-clamp-2 break-words text-muted-foreground">
                      {n.body}
                    </div>
                  )}
                  {isCrmReferenceKind(n.reference_kind) && n.reference_id && (
                    <CrmReferenceCard
                      kind={n.reference_kind}
                      id={n.reference_id}
                      tenantId={n.tenant_id ?? tenantId}
                    />
                  )}
                  {!n.read_at && (
                    <button
                      type="button"
                      onClick={() => void markRead(n.id)}
                      className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#C25E38] hover:underline"
                    >
                      <span className="size-1.5 rounded-full bg-[#C25E38]" /> Marcar lida
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function sendBrowserNotification(title: string, body: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (window.Notification.permission !== "granted") return;
  try {
    new window.Notification(title, { body, tag: `alliar-${title}`, silent: false });
  } catch {
    /* noop */
  }
}
