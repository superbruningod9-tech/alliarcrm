import { createFileRoute } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { useState } from "react";
import { PageHeader } from "@/components/alliar/Shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Zap, Slack, MessageCircle, Smartphone, Layout, Trash2, Plus, ShieldAlert, CheckCircle2 } from "lucide-react";
import { extensionManager, type ExtensionProviderDefinition } from "@/lib/extensions";
import { useNotifications } from "@/lib/notifications";

export const Route = createFileRoute("/_authenticated/extensoes")({
  component: ExtensionsPage,
});

const DEFINITION_ICONS: Record<string, typeof Zap> = {
  slack: Slack,
  discord: MessageCircle,
  telegram: Smartphone,
  "google-sheets": Layout,
  zapier: Zap,
  make: Layout,
};

function ExtensionsPage() {
  const [instances, setInstances] = useState<ReturnType<typeof extensionManager.getInstances>>([]);
  const [newExtName, setNewExtName] = useState("");
  const [newExtWebhook, setNewExtWebhook] = useState("");

  const { addNotification } = useNotifications();
  const definitions = extensionManager.getDefinitions();

  const handleCreate = () => {
    if (!newExtName) return;
    try {
      extensionManager.createInstance(newExtName, newExtWebhook ? { webhookUrl: newExtWebhook } : {});
      setInstances(extensionManager.getInstances());
      setNewExtName("");
      setNewExtWebhook("");
      addNotification({
        type: "extension",
        title: "Extensão criada",
        message: "Configurada com sucesso.",
        priority: "low",
        source: "extension-manager",
      });
    } catch (e: any) {
      addNotification({
        type: "extension",
        title: "Erro",
        message: e.message,
        priority: "high",
        source: "extension-manager",
      });
    }
  };

  const handleToggle = (id: string, enabled: boolean) => {
    extensionManager.toggleInstance(id, enabled);
    setInstances(extensionManager.getInstances());
  };

  const handleDelete = (id: string) => {
    if (!window.confirm("Excluir esta extensão?")) return;
    extensionManager.deleteInstance(id);
    setInstances(extensionManager.getInstances());
  };

  return (
    <div className="min-h-screen bg-background">
      <PageHeader
        title="Extensões de API"
        sub="Conecte o Alliar CRM a serviços externos via webhooks e APIs."
      >
        <div className="flex items-center gap-2">
          <Input
            placeholder="Nome da extensão"
            value={newExtName}
            onChange={(e) => setNewExtName(e.target.value)}
            className="w-[180px] text-xs"
          />
          <Input
            placeholder="Webhook URL (opcional)"
            value={newExtWebhook}
            onChange={(e) => setNewExtWebhook(e.target.value)}
            className="w-[200px] text-xs"
          />
          <Button onClick={handleCreate} variant="default" size="sm" disabled={!newExtName}>
            <Plus className="mr-1" /> Conectar
          </Button>
        </div>
      </PageHeader>

      <div className="max-w-5xl mx-auto p-6 space-y-6">
        <div className="bg-card p-4 rounded-xl border border-border">
          <h3 className="font-bold mb-3">Extensões disponíveis</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {definitions.map((def) => {
              const inst = instances.find((i) => i.definition.name === def.name);
              const isActive = inst?.config.enabled ?? false;
              const Icon = DEFINITION_ICONS[def.name] ?? Zap;
              return (
                <div
                  key={def.name}
                  className="p-4 rounded-xl border border-border hover:border-primary/50"
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded bg-primary/10 text-primary">
                        <Icon className="size-4" />
                      </div>
                      {inst && (
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isActive}
                            onChange={(e) => handleToggle(inst.id, e.target.checked)}
                            className="rounded border-border text-primary focus:ring-primary"
                          />
                          <span className="text-[10px] text-muted-foreground">
                            {isActive ? "Ativo" : "Inativo"}
                          </span>
                        </label>
                      )}
                    </div>
                    <h4 className="font-semibold text-foreground">{def.label}</h4>
                    <p className="text-[11px] text-muted-foreground mb-3">
                      {def.description}
                    </p>
                    {!inst && (
                      <Button
                        onClick={() => {
                          setNewExtName(def.name);
                          handleCreate();
                        }}
                        variant="default"
                        size="sm"
                      >
                        Conectar
                      </Button>
                    )}
                    {inst && (
                      <div className="flex gap-2">
                        <Button
                          onClick={() => handleToggle(inst.id, !inst.config.enabled)}
                          variant="outline"
                          size="sm"
                        >
                          {inst.config.enabled ? "Desativar" : "Ativar"}
                        </Button>
                        <Button
                          onClick={() => handleDelete(inst.id)}
                          variant="outline"
                          size="sm"
                          className="text-destructive"
                        >
                          <Trash2 className="mr-1 size-3.5" /> Excluir
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {instances.length > 0 && (
          <div className="bg-card p-4 rounded-xl border border-border">
            <h3 className="font-bold mb-3 flex items-center gap-2">
              <CheckCircle2 className="size-4" /> Extensões configuradas
            </h3>
            <div className="space-y-2">
              {instances.map((inst) => (
                <div
                  key={inst.id}
                  className="p-3 rounded border border-border/50 flex items-center justify-between"
                >
                  <div>
                    <div className="font-medium">{inst.definition.label}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {inst.definition.description}
                    </div>
                  </div>
                  <span className={cn(
                    "px-1.5 py-0.5 rounded text-[10px] font-bold",
                    inst.config.enabled ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground"
                  )}>
                    {inst.config.enabled ? "Ativo" : "Inativo"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default ExtensionsPage;
