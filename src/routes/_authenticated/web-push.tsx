import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Zap, Wifi, Trash2, Save, AlertCircle, Clock, BellPlus } from "lucide-react";
import { toast } from "sonner";
import { seo } from "@/lib/seo";

/**
 * Web Push — Notificações push para navegador
 *
 * RECURSO DE CONVERSÃO — Plano Gratuito incluso:
 *   - Solicitar permissão de notificações do navegador
 *   - Enviar notificações push para inscritos
 *   - Créditos mensais (1 crédito = 1 notificação), renováveis mensalmente
 *
 * RECURSOS EXCLUSIVOS PLANO PAGO (avisados na UI):
 *   - Créditos ilimitados
 *   - Segmentação de push por comportamento
 */

export const Route = createFileRoute("/_authenticated/web-push")({
  head: () =>
    seo(
      "Web Push",
      "Envie notificações push para os navegadores dos seus contatos."
    ),
  component: WebPushPage,
});

interface PushSubscription {
  id: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  subscribedAt: string;
}

interface PushCampaign {
  id: string;
  title: string;
  body: string;
  url: string;
  sent: number;
  createdAt: string;
}

function WebPushPage() {
  const [subscriptions, setSubscriptions] = useState<PushSubscription[]>([]);
  const [campaigns, setCampaigns] = useState<PushCampaign[]>([]);
  const [credits, setCredits] = useState(1000);
  const [editing, setEditing] = useState<PushCampaign | null>(null);
  const [permission, setPermission] = useState<NotificationPermission>("default");

  useEffect(() => {
    if (typeof window === "undefined") return;
    setPermission(Notification.permission);
    const stored = localStorage.getItem("alliar:push-subscriptions");
    if (stored) {
      try {
        setSubscriptions(JSON.parse(stored));
      } catch {}
    }
    const storedCredits = localStorage.getItem("alliar:push-credits");
    if (storedCredits) {
      try {
        setCredits(JSON.parse(storedCredits));
      } catch {}
    }
  }, []);

  const requestPermission = async () => {
    if (!("Notification" in window)) {
      toast.error("Seu navegador não suporta notificações push.");
      return;
    }
    const perm = await Notification.requestPermission();
    setPermission(perm);
    if (perm === "granted") {
      toast.success("Permissão de notificações concedida!");
    } else {
      toast.error("Permissão de notificações negada.");
    }
  };

  const simulateSubscription = () => {
    const sub: PushSubscription = {
      id: `sub-${Date.now()}`,
      endpoint: `https://fcm.googleapis.com/fcm/send/sim-${Date.now()}`,
      keys: { p256dh: "sim-p256dh", auth: "sim-auth" },
      subscribedAt: new Date().toISOString(),
    };
    setSubscriptions([...subscriptions, sub]);
    localStorage.setItem("alliar:push-subscriptions", JSON.stringify([...subscriptions, sub]));
    toast.success("Nova inscrição simulada (modo demonstração).");
  };

  const createCampaign = () => {
    const c: PushCampaign = {
      id: `push-${Date.now()}`,
      title: "",
      body: "",
      url: "",
      sent: 0,
      createdAt: new Date().toISOString(),
    };
    setEditing(c);
  };

  const updateCampaign = (updated: Partial<PushCampaign>) => {
    if (!editing) return;
    setEditing({ ...editing, ...updated });
  };

  const sendPush = (c: PushCampaign) => {
    const needed = subscriptions.length;
    if (credits < needed) {
      toast.error(`Créditos insuficientes. Você tem ${credits}, precisa de ${needed}.`);
      return;
    }
    if (!window.confirm(`Enviar "${c.title}" para ${subscriptions.length} inscrito(s)?`)) return;
    setCredits(credits - needed);
    localStorage.setItem("alliar:push-credits", JSON.stringify(credits - needed));
    const next = campaigns.map((x) =>
      x.id === c.id ? { ...x, sent: subscriptions.length } : x
    );
    setCampaigns(next);
    localStorage.setItem("alliar:push-campaigns", JSON.stringify(next));
    toast.success(`Push enviado para ${subscriptions.length} inscrito(s)! Créditos restantes: ${credits - needed}.`);
  };

  const removeCampaign = (id: string) => {
    if (!window.confirm("Excluir esta campanha?")) return;
    setCampaigns(campaigns.filter((c) => c.id !== id));
    if (editing?.id === id) setEditing(null);
  };

  const storedCampaigns = localStorage.getItem("alliar:push-campaigns");
  if (storedCampaigns && campaigns.length === 0) {
    try {
      setCampaigns(JSON.parse(storedCampaigns));
    } catch {}
  }

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Web Push"
        subtitle="Envie notificações push para os navegadores dos seus contatos."
        actions={
          <Button
            onClick={createCampaign}
            variant="default"
            size="sm"
            disabled={!!editing || permission !== "granted"}
          >
            <Plus className="mr-1" /> Nova Notificação
          </Button>
        }
      />

      <div className="max-w-4xl mx-auto p-4 space-y-6">
        <div className="bg-card p-4 rounded-xl border border-border">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold">Status do Web Push</h3>
            <span className={`text-[11px] px-2 py-0.5 rounded-full ${
              permission === "granted" ? "bg-emerald-100 text-emerald-700" : permission === "denied" ? "bg-red-100 text-red-700" : "bg-muted text-muted-foreground"
            }`}>
              {permission === "granted" ? "Permitido" : permission === "denied" ? "Bloqueado" : "Não permitido"}
            </span>
          </div>
          <div className="flex gap-3 mb-4">
            <Button onClick={requestPermission} variant="outline" size="sm" disabled={permission === "granted"}>
              <BellPlus className="mr-1" /> Solicitar permissão
            </Button>
            <Button onClick={simulateSubscription} variant="outline" size="sm">
              <Clock className="mr-1" /> Simular inscrição
            </Button>
          </div>
          <div className="flex items-center gap-4 text-[11px]">
            <span className="font-semibold">Créditos mensais:</span>
            <span className={`font-bold ${credits < 100 ? "text-red-600" : "text-foreground"}`}>
              {credits}
            </span>
            <span className="text-muted-foreground">(1 crédito = 1 notificação. Renova todo mês.)</span>
          </div>
        </div>

        {editing ? (
          <div className="bg-card p-6 rounded-xl border border-border">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold">Nova Notificação Push</h2>
              <Button
                onClick={() => sendPush(editing!)}
                variant="default"
                disabled={credits < subscriptions.length || subscriptions.length === 0}
              >
                <SendIcon className="mr-1" /> Enviar Push
              </Button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Título</label>
                <Input value={editing.title} onChange={(e) => updateCampaign({ title: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Mensagem</label>
                <textarea
                  value={editing.body}
                  onChange={(e) => updateCampaign({ body: e.target.value })}
                  className="w-full p-2 text-sm rounded border border-input bg-background"
                  rows={3}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Link de destino (opcional)</label>
                <Input
                  value={editing.url}
                  placeholder="https://seusite.com/oferta"
                  onChange={(e) => updateCampaign({ url: e.target.value })}
                />
              </div>
            </div>

            <div className="p-3 rounded bg-amber-50 border border-amber-100 text-[11px] text-amber-800">
              <AlertCircle className="mr-1.5 size-4" />
              Este envio consumirá <strong>{subscriptions.length} crédito(s)</strong>.{" "}
              {credits < subscriptions.length ? "Créditos insuficientes para este envio." : ""}
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {campaigns.map((c) => (
                <div key={c.id} className="bg-card p-4 rounded-xl border border-border">
                  <h3 className="font-semibold">{c.title}</h3>
                  <p className="text-xs text-muted-foreground mb-2">{c.body}</p>
                  <div className="flex gap-1 text-[10px]">
                    <span className="text-muted-foreground">{c.sent} enviados</span>
                  </div>
                  <Button
                    onClick={() => removeCampaign(c.id)}
                    size="sm"
                    variant="outline"
                    className="w-full mt-2 text-xs text-destructive"
                  >
                    Excluir
                  </Button>
                </div>
              ))}
            </div>

            <div className="bg-card p-4 rounded-xl border border-border">
              <h3 className="font-bold mb-3 flex items-center gap-2">
                <Wifi className="size-4" /> Como funciona
              </h3>
              <ul className="text-[11px] text-muted-foreground space-y-2">
                <li>• Solicite permissão ao visitante para enviar notificações.</li>
                <li>• Cada notificação enviada consome 1 crédito mensal.</li>
                <li>• Créditos renova todo mês (não cumulativo).</li>
                <li>• Inscrições reais exigem service worker e VAPID keys (configuração técnica).</li>
              </ul>
            </div>

            <div className="p-3 rounded bg-amber-50 border border-amber-100 text-[11px] text-amber-800">
              <AlertCircle className="mr-1.5 size-4" />
              <strong>Plano gratuito:</strong> 1.000 créditos mensais inclusos.{" "}
              <br />
              Créditos ilimitados e segmentação avançada exigem upgrade — avise o usuário antes de ativar.
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default WebPushPage;

function SendIcon() {
  return null;
}
