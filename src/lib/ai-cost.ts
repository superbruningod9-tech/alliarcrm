import type { AIProviderId, AITokenUsage } from "./ai/types";

/** Provedores/modelos que podem gerar cobrança para o usuário. */
export function isPaidProvider(provider: AIProviderId): boolean {
  return provider === "anthropic" || provider === "openai";
}

/** Preços aproximados em USD por 1M tokens (input/output), quando publicly conhecidos. */
const PRICES: Record<string, { input: number; output: number }> = {
  "openai/gpt-4o-mini": { input: 0.15, output: 0.6 },
  "anthropic/claude-3-5-sonnet-latest": { input: 3, output: 15 },
  "groq/openai/gpt-oss-20b": { input: 0.075, output: 0.3 },
  "groq/openai/gpt-oss-120b": { input: 0.15, output: 0.6 },
};

export function estimateCostUsd(
  provider: AIProviderId,
  model: string,
  inputTokens: number | null,
  outputTokens: number | null,
): number | null {
  const price = PRICES[model] ?? PRICES[provider];
  if (!price) return null;
  const input = inputTokens ?? 0;
  const output = outputTokens ?? 0;
  return Math.round(((input * price.input + output * price.output) / 1_000_000) * 1_000_000) / 1_000_000;
}

/** Estimativa grosseira apenas quando o provedor não informa tokens. */
export function estimateTokensFromText(text: string): number {
  return Math.ceil(text.length / 4);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Normaliza os formatos de uso de cada provedor para um único contrato. */
export function normalizeTokenUsage(raw: Record<string, unknown> | undefined, fallbackText?: string): AITokenUsage {
  const data = (raw ?? {}) as Record<string, unknown>;
  const nested = (data["usage"] ?? {}) as Record<string, unknown>;
  const meta = (data["usageMetadata"] ?? {}) as Record<string, unknown>;
  const input = num(data["prompt_tokens"]) ?? num(data["input_tokens"]) ?? num(nested["prompt_tokens"]) ?? num(nested["input_tokens"]) ?? num(meta["promptTokenCount"]);
  const output = num(data["completion_tokens"]) ?? num(data["output_tokens"]) ?? num(nested["completion_tokens"]) ?? num(nested["output_tokens"]) ?? num(meta["candidatesTokenCount"]);
  const estimated = input === null || output === null;
  return {
    input: input ?? (fallbackText ? estimateTokensFromText(fallbackText) : null),
    output: output ?? (fallbackText ? estimateTokensFromText(fallbackText) : null),
    estimated,
  };
}
