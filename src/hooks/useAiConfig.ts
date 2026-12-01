import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useApp } from "@/lib/store";
import { loadUserApiKeys, type UserApiKeys } from "@/lib/api-keys";
import { loadAiSettings, resolveAiModel, type AiSettings, type AiTaskSpecialty } from "@/lib/ai-settings";
import { AI_MODELS } from "@/lib/ai/providers";
import { isPaidProvider } from "@/lib/ai-cost";
import { getAiLimitsFn } from "@/lib/ai-persistence.functions";
import type { AIProviderId } from "@/lib/ai/types";

/**
 * Configuração pronta para chamadas aiAssist, respeitando preferências de modelo
 * por especialidade, chaves BYOK e limites vindos do SERVIDOR (nunca do localStorage).
 */
export interface AiRequestConfig {
  provider: AIProviderId;
  model: string;
  apiKey: string | undefined;
  fallbackProvider: AIProviderId | undefined;
  isPaid: boolean;
  tenantId: string | undefined;
  confirmPaidUse: () => boolean;
  newRequestId: () => string;
  limits: {
    monthlyTokenLimit: number;
    allowPaid: boolean;
    usedThisMonth: number;
    persistenceReady: boolean;
  };
}

function keyForProvider(keys: UserApiKeys, provider: AIProviderId): string | undefined {
  switch (provider) {
    case "gemini": return keys.geminiKey;
    case "openai": return keys.openaiKey;
    case "groq": return keys.groqKey;
    case "anthropic": return keys.anthropicKey;
    case "lovable-gateway": return undefined;
  }
}

export function useAiConfig(task: AiTaskSpecialty): AiRequestConfig {
  const { user } = useAuth();
  const app = useApp();
  const [keys, setKeys] = useState<UserApiKeys>({});
  const [settings, setSettings] = useState<AiSettings>(() => loadAiSettings());
  const [limits, setLimits] = useState<AiRequestConfig["limits"]>({
    monthlyTokenLimit: 0,
    allowPaid: false,
    usedThisMonth: 0,
    persistenceReady: false,
  });

  useEffect(() => { setSettings(loadAiSettings()); }, []);
  useEffect(() => {
    if (user?.id) void loadUserApiKeys(user.id, app.tenantId ?? "").then(setKeys);
  }, [user?.id, app.tenantId]);
  useEffect(() => {
    if (!app.tenantId) return;
    void getAiLimitsFn({ data: { tenantId: app.tenantId } })
      .then((r) => setLimits({
        monthlyTokenLimit: r.monthlyTokenLimit,
        allowPaid: r.allowPaid,
        usedThisMonth: r.usedThisMonth,
        persistenceReady: r.persistenceReady,
      }))
      .catch(() => setLimits((prev) => ({ ...prev, persistenceReady: false })));
  }, [app.tenantId]);

  const resolved = resolveAiModel(settings, task);
  const configuredByok = (["gemini", "groq", "openai", "anthropic"] as AIProviderId[]).filter((p) => keyForProvider(keys, p));
  let provider: AIProviderId = resolved.provider;
  if (provider !== "lovable-gateway" && !keyForProvider(keys, provider)) provider = configuredByok[0] ?? "lovable-gateway";
  if (provider === "lovable-gateway" && configuredByok.length > 0) provider = configuredByok[0] ?? "lovable-gateway";
  const model = provider === resolved.provider ? resolved.model : (AI_MODELS.find((m) => m.provider === provider)?.id ?? settings.model);
  const isPaid = isPaidProvider(provider);

  const confirmPaidUse = (): boolean => {
    if (!isPaid) return true;
    if (!settings.allowPaidServices) return false;
    if (limits.persistenceReady && !limits.allowPaid) return false;
    if (limits.persistenceReady && limits.monthlyTokenLimit > 0 && limits.usedThisMonth >= limits.monthlyTokenLimit) return false;
    if (!settings.requirePaidConfirmation) return true;
    return window.confirm(
      `Autorizar uso pago?\n\nProvedor: ${provider}\nModelo: ${model}\n\nO consumo (tokens e custo estimado quando disponível) será registrado no servidor. Deseja continuar?`,
    );
  };

  return {
    provider,
    model,
    apiKey: keyForProvider(keys, provider),
    fallbackProvider: settings.fallbackProvider ?? undefined,
    isPaid,
    tenantId: app.tenantId ?? undefined,
    confirmPaidUse,
    newRequestId: () => crypto.randomUUID(),
    limits,
  };
}
