import type { ModelMessage } from "ai";
import { runAiCore } from "./ai/providers";
import type { AIProviderId, AIMessage, AIResult } from "./ai/types";

export interface AiRunOptions {
  provider?: AIProviderId | undefined;
  model?: string | undefined;
  apiKey?: string | undefined;
  task?: string | undefined;
  /** Fallback permitido apenas quando explicitamente autorizado pelo usuário. */
  fallbackProviderIds?: AIProviderId[] | undefined;
}

/** Chamada completa: devolve texto, provedor, modelo e uso (quando o provedor informa). */
export async function runAiDetailed(system: string, messages: ModelMessage[], opts: AiRunOptions = {}): Promise<AIResult> {
  const msgs: AIMessage[] = messages.map((m) => ({
    role: m.role === "assistant" ? ("assistant" as AIMessage["role"]) : m.role === "system" ? ("system" as AIMessage["role"]) : ("user" as AIMessage["role"]),
    content: typeof m.content === "string" ? m.content : "",
  }));

  const result = await runAiCore({
    task: opts.task ?? "copilot",
    system,
    messages: msgs,
    provider: opts.provider,
    model: opts.model,
    apiKey: opts.apiKey,
    temperature: 0.6,
    maxTokens: 1024,
    fallbackProviderIds: opts.fallbackProviderIds ?? [],
  });

  if (result.error) throw new Error(result.error);
  return result;
}

/** Compatibilidade: retorna somente o texto final. */
export async function runAi(system: string, messages: ModelMessage[], opts: AiRunOptions = {}): Promise<string> {
  const result = await runAiDetailed(system, messages, opts);
  return result.text;
}
