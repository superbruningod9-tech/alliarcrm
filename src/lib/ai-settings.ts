import { AI_MODELS, type AIProviderId } from "@/lib/ai/providers";

/**
 * Preferências de IA do usuário (sem credenciais).
 * Etapa 7 da implementação "Alliar AI Intelligence".
 *
 * Armazenadas em localStorage por serem apenas preferências não sensíveis —
 * chaves de API continuam exclusivamente no backend / BYOK cifrado.
 */

export type AiTaskSpecialty = "copilot" | "auditor" | "sales_sim" | "competitive" | "voice";

export interface AiSettings {
  provider: AIProviderId;
  model: string;
  specialty: Record<AiTaskSpecialty, string>;
  fallbackProvider: AIProviderId | null;
  requirePaidConfirmation: boolean;
  allowPaidServices: boolean;
  monthlyTokenLimit: number;
}

const STORAGE_KEY = "alliar:ai_preferences";

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: "lovable-gateway",
  model: "alliar-gateway/gpt-6-astra",
  specialty: {
    copilot: "alliar-gateway/gpt-6-astra",
    auditor: "alliar-gateway/gpt-6-astra",
    sales_sim: "alliar-gateway/gpt-6-astra",
    competitive: "alliar-gateway/gpt-6-astra",
    voice: "alliar-gateway/gpt-6-astra",
  },
  fallbackProvider: null,
  requirePaidConfirmation: true,
  allowPaidServices: false,
  monthlyTokenLimit: 0,
};

export function loadAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AI_SETTINGS, specialty: { ...DEFAULT_AI_SETTINGS.specialty } };
    const parsed = JSON.parse(raw) as Partial<AiSettings>;
    return {
      ...DEFAULT_AI_SETTINGS,
      ...parsed,
      specialty: { ...DEFAULT_AI_SETTINGS.specialty, ...(parsed.specialty ?? {}) },
    };
  } catch {
    return { ...DEFAULT_AI_SETTINGS, specialty: { ...DEFAULT_AI_SETTINGS.specialty } };
  }
}

export function saveAiSettings(settings: AiSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Preferências não críticas: falha silenciosa apenas neste armazenamento.
  }
}

/** Resolve provedor + modelo para uma especialidade, caindo no modelo principal. */
export function resolveAiModel(settings: AiSettings, task: string): { provider: AIProviderId; model: string } {
  const specialtyKey = (["copilot", "auditor", "sales_sim", "competitive", "voice"] as AiTaskSpecialty[]).find((t) => t === task);
  const modelId = (specialtyKey ? settings.specialty[specialtyKey] : undefined) || settings.model;
  const descriptor = AI_MODELS.find((m) => m.id === modelId) ?? AI_MODELS[0]!;
  return { provider: descriptor.provider, model: descriptor.id };
}
