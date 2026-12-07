import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Zap,
  Mail,
  Smartphone,
  Wifi,
  Bell,
  ShieldAlert,
  Clock,
  RefreshCw,
  AlertCircle,
  Save,
} from "lucide-react";
import { useNotifications } from "@/lib/notifications";
import { cn } from "@/lib/utils";

type Channel = "email" | "whatsapp" | "web_push" | "in_app";

const CHANNEL_CONFIG: Record<Channel, { label: string; icon: any; color: string }> = {
  email: { label: "E-mail", icon: Mail, color: "text-blue-600" },
  whatsapp: { label: "WhatsApp", icon: Smartphone, color: "text-emerald-600" },
  web_push: { label: "Web Push", icon: Wifi, color: "text-indigo-600" },
  in_app: { label: "Notificações no App", icon: Bell, color: "text-rose-600" },
};

const TYPE_LABELS = {
  conversation: "Novas conversas",
  system: "Alertas do sistema",
  lead: "Novos leads",
  payment: "Pagamentos",
  webhook: "Webhooks externos",
  extension: "Integrações",
  reminder: "Lembretes",
  alert: "Alertas críticos",
} as const;

interface NotificationTypeOption {
  id: string;
  label: string;
}

const ALL_NOTIFICATION_TYPES: NotificationTypeOption[] = [
  { id: "conversation", label: TYPE_LABELS["conversation"] },
  { id: "system", label: TYPE_LABELS["system"] },
  { id: "lead", label: TYPE_LABELS["lead"] },
  { id: "payment", label: TYPE_LABELS["payment"] },
  { id: "webhook", label: TYPE_LABELS["webhook"] },
  { id: "extension", label: TYPE_LABELS["extension"] },
  { id: "reminder", label: TYPE_LABELS["reminder"] },
  { id: "alert", label: TYPE_LABELS["alert"] },
];

export function NotificationSettingsPanel() {
  return <NotificationSettingsPage embedded />;
}

export const Route = createFileRoute("/_authenticated/notificacoes-config")({
  component: () => <NotificationSettingsPage />,
});

function NotificationSettingsPage({ embedded = false }: { embedded?: boolean }) {
  const {
    preferences,
    updatePreferences,
    isLoading,
    error,
  } = useNotifications();

  const [localPrefs, setLocalPrefs] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (preferences) {
      setLocalPrefs({
        emailEnabled: preferences.emailEnabled,
        whatsappEnabled: preferences.whatsappEnabled,
        webPushEnabled: preferences.webPushEnabled,
        inAppEnabled: preferences.inAppEnabled,
        emailTypes: [...(preferences.emailTypes ?? [])],
        whatsappTypes: [...(preferences.whatsappTypes ?? [])],
        webPushTypes: [...(preferences.webPushTypes ?? [])],
        inAppTypes: [...(preferences.inAppTypes ?? [])],
        emailMinPriority: preferences.emailMinPriority,
        whatsappMinPriority: preferences.whatsappMinPriority,
        webPushMinPriority: preferences.webPushMinPriority,
        inAppMinPriority: preferences.inAppMinPriority,
        dndEnabled: preferences.dndEnabled,
        dndStartTime: preferences.dndStartTime,
        dndEndTime: preferences.dndEndTime,
        dailyDigestEnabled: preferences.dailyDigestEnabled,
        dailyDigestTime: preferences.dailyDigestTime,
      });
    }
  }, [preferences]);

  const handleSave = async () => {
    if (!localPrefs) return;
    setSaving(true);
    try {
      const success = await updatePreferences({
        emailEnabled: localPrefs.emailEnabled,
        whatsappEnabled: localPrefs.whatsappEnabled,
        webPushEnabled: localPrefs.webPushEnabled,
        inAppEnabled: localPrefs.inAppEnabled,
        emailTypes: localPrefs.emailTypes,
        whatsappTypes: localPrefs.whatsappTypes,
        webPushTypes: localPrefs.webPushTypes,
        inAppTypes: localPrefs.inAppTypes,
        emailMinPriority: localPrefs.emailMinPriority,
        whatsappMinPriority: localPrefs.whatsappMinPriority,
        webPushMinPriority: localPrefs.webPushMinPriority,
        inAppMinPriority: localPrefs.inAppMinPriority,
        dndEnabled: localPrefs.dndEnabled,
        dndStartTime: localPrefs.dndStartTime,
        dndEndTime: localPrefs.dndEndTime,
        dailyDigestEnabled: localPrefs.dailyDigestEnabled,
        dailyDigestTime: localPrefs.dailyDigestTime,
      });
      if (success) {
        // eslint-disable-next-line no-console
        console.log("[Notifications] Preferências salvas com sucesso");
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("[Notifications] Erro ao salvar preferências:", e);
    } finally {
      setSaving(false);
    }
  };

  const toggleChannel = (channel: Channel) => {
    if (!localPrefs) return;
    setLocalPrefs((prev: any) => ({
      ...prev,
      [channel + "Enabled"]: !prev[channel + "Enabled"],
    }));
  };

  const toggleType = (channel: Channel, typeId: string) => {
    if (!localPrefs) return;
    const key = channel + "Types" as keyof typeof localPrefs;
    const current = localPrefs[key] as string[];
    const idx = current.indexOf(typeId);
    setLocalPrefs((prev: any) => {
      const types = [...(prev[key] as string[])];
      if (idx >= 0) types.splice(idx, 1);
      else types.push(typeId);
      return { ...prev, [key]: types };
    });
  };

  const isTypeEnabled = (channel: Channel, typeId: string) => {
    if (!localPrefs) return false;
    const key = channel + "Types" as keyof typeof localPrefs;
    return (localPrefs[key] as string[]).includes(typeId);
  };

  const priorityLabel = (p: string) => {
    const labels: Record<string, string> = {
      low: "Baixa",
      medium: "Média",
      high: "Alta",
      urgent: "Urgente",
    };
    return labels[p] || p;
  };

  if (!localPrefs) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <RefreshCw className="size-12 text-muted-foreground animate-spin" />
          <p className="text-muted-foreground">Carregando preferências...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Preferências de Notificação"
        sub="Escolha como e quando deseja ser notificado sobre conversas, leads, pagamentos e mais."
      >
        {saving ? (
          <Button variant="outline" size="sm" disabled>
            <RefreshCw className="mr-1 size-3.5" /> Salvando...
          </Button>
        ) : (
          <Button variant="default" size="sm" onClick={handleSave}>
            <Save className="mr-1 size-3.5" /> Salvar alterações
          </Button>
        )}
      </PageHeader>

      {error && (
        <div className="max-w-3xl mx-auto p-4">
          <div className="rounded-lg border border-red-200 bg-red-50 p-4">
            <AlertCircle className="mr-2 size-4 text-red-600" />
            <span className="text-sm text-red-800">{error}</span>
          </div>
        </div>
      )}

      <div className="max-w-3xl mx-auto p-6 space-y-6">

        {/* Canais de notificação */}
        <div className="bg-card p-6 rounded-xl border border-border">
          <h3 className="font-bold mb-6 flex items-center gap-2">
            <Bell className="size-4 text-rose-600" /> Canais de notificação
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {Object.entries(CHANNEL_CONFIG).map(([key, config]) => {
              const channel = key as Channel;
              const enabled = localPrefs[channel + "Enabled" as keyof typeof localPrefs] as boolean;
              return (
                <div
                  key={channel}
                  className={cn(
                    "p-4 rounded-xl border flex flex-col gap-3 cursor-pointer hover:border-primary/50 transition-colors",
                    enabled ? "border-blue-500 bg-blue-5" : "border-border"
                  )
                }>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={`p-2 rounded ${config.color}`}>
                        <config.icon className="size-4" />
                      </div>
                      <span className="font-semibold">{config.label}</span>
                    </div>
                    <Switch checked={enabled} onCheckedChange={(v) => toggleChannel(channel)} />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Receber notificações de {config.label.toLowerCase()}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Configuração por canal */}
        {Object.entries(CHANNEL_CONFIG).map(([channelKey, config]) => {
          const channel = channelKey as Channel;
          const enabled = localPrefs[channel + "Enabled" as keyof typeof localPrefs] as boolean;
          return (
            <div
              key={channel}
              className="bg-card p-6 rounded-xl border border-border"
            >
              <div className="flex items-center justify-between mb-4">
                <h4 className="font-bold">{config.label}</h4>
                <span className={cn(
                  "px-1.5 py-0.5 rounded text-[10px] font-bold",
                  enabled ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground"
                )}>
                  {enabled ? "Ativo" : "Desativado"}
                </span>
              </div>

              {!enabled && (
                <div className="p-3 rounded bg-muted/50 text-[11px] text-muted-foreground">
                  Ative o canal {config.label} para configurar quais notificações enviar por ele.
                </div>
              )}

              {enabled && (
                <>
                  <div className="mb-4">
                    <p className="text-xs font-semibold text-muted-foreground mb-2">
                      Tipos de notificação
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {ALL_NOTIFICATION_TYPES.map((t) => {
                        const isEnabled = isTypeEnabled(channel, t.id);
                        return (
                          <label key={t.id} className="flex items-center gap-2 cursor-pointer p-2 rounded border hover:border-primary/50 transition-colors">
                            <input
                              type="checkbox"
                              checked={isEnabled}
                              onChange={() => toggleType(channel, t.id)}
                              className="rounded border-border text-primary focus:ring-primary"
                            />
                            <span className="text-xs text-muted-foreground">{t.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mb-4">
                    <p className="text-xs font-semibold text-muted-foreground mb-2">
                      Prioridade mínima
                    </p>
                    <div className="flex gap-2">
                      {["low", "medium", "high", "urgent"].map((p) => {
                        const currentMin = localPrefs[channel + "MinPriority" as keyof typeof localPrefs] as string;
                        const isSelected = currentMin === p;
                        return (
                          <button
                            key={p}
                            onClick={() =>
                              setLocalPrefs((prev: any) => ({
                                ...prev,
                                [channel + "MinPriority" as keyof typeof localPrefs]: p,
                              }))
                            }
                            className={cn(
                              "px-2.5 py-1 rounded text-[10px] font-medium transition-colors",
                              isSelected
                                ? "bg-primary text-white"
                                : "bg-muted/50 text-muted-foreground hover:bg-muted"
                            )}
                          >
                            {priorityLabel(p)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          );
        })}

        {/* Do Not Disturb */}
        <div className="bg-card p-6 rounded-xl border border-border">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold">Não perturbar</h3>
            <Switch
              checked={localPrefs.dndEnabled}
              onCheckedChange={(v) => setLocalPrefs((prev: any) => ({ ...prev, dndEnabled: v }))}
            />
          </div>
          <p className="text-xs text-muted-foreground mb-4">
            Não enviar notificações durante o período selecionado.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Início</label>
              <Input
                type="time"
                value={localPrefs.dndStartTime}
                onChange={(e) =>
                  setLocalPrefs((prev: any) => ({ ...prev, dndStartTime: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Término</label>
              <Input
                type="time"
                value={localPrefs.dndEndTime}
                onChange={(e) =>
                  setLocalPrefs((prev: any) => ({ ...prev, dndEndTime: e.target.value }))
                }
              />
            </div>
          </div>
        </div>

        {/* Resumo diário */}
        <div className="bg-card p-6 rounded-xl border border-border">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold">Resumo diário</h3>
            <Switch
              checked={localPrefs.dailyDigestEnabled}
              onCheckedChange={(v) =>
                setLocalPrefs((prev: any) => ({ ...prev, dailyDigestEnabled: v }))
              }
            />
          </div>
          <p className="text-xs text-muted-foreground mb-4">
            Receba um resumo diário de todas as notificações não lidas.
          </p>
          <div className="flex gap-2">
            <label className="text-xs font-semibold text-muted-foreground">Horário</label>
            <Input
              type="time"
              value={localPrefs.dailyDigestTime}
              onChange={(e) =>
                setLocalPrefs((prev: any) => ({ ...prev, dailyDigestTime: e.target.value }))
              }
            />
          </div>
        </div>

        {/* Aviso sobre canais externos */}
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <AlertCircle className="mr-2 size-4 text-amber-600" />
          <div className="text-[11px] text-amber-800">
            <p className="font-semibold mb-1">Configuração de envio externo</p>
            <p>
              O envio de notificações por e-mail e WhatsApp depende da configuração de provedores
              externos (SMTP, WhatsApp Business API). Enquanto não configurados, as notificações
              ficarão registradas como "pendentes" no log de entrega.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default NotificationSettingsPage;
