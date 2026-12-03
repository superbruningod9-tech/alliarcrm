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
  // Mantém apenas as últimas 8 mensagens + system para reduzir contexto e latência
  const trimmedMessages: ModelMessage[] = messages.slice(-8).map((m) => ({
    role: m.role === "assistant" ? ("assistant" as AIMessage["role"]) : m.role === "system" ? ("system" as AIMessage["role"]) : ("user" as AIMessage["role"]),
    content: typeof m.content === "string" ? m.content : "",
  }));

  // Configurações por tasktype: balanceia velocidade vs. qualidade inteligentemente
  const task = opts.task ?? "copilot";
  const temperatureMap: Record<string, number> = {
    copilot: 0.6,
    teleprompter: 0.5,
    roleplay: 0.7,
    grade: 0,          // Determinístico = mais rápido + consistente
    summary: 0.3,      // Baixa temperatura = respostas mais focadas
    auditor: 0,        // Determinístico = sem alucinações
    sales_sim: 0.8,    // Levemente criativo para simulação realista
    sales_eval: 0,     // Determinístico = avaliação justa
    competitive: 0.5,  // Equilibrado para análises
  };
  const maxTokensMap: Record<string, number> = {
    copilot: 512,
    teleprompter: 256,
    roleplay: 128,
    grade: 256,
    summary: 384,
    auditor: 384,
    sales_sim: 256,
    sales_eval: 256,
    competitive: 512,
  };

  const result = await runAiCore({
    task,
    system,
    messages: trimmedMessages,
    provider: opts.provider ?? "lovable-gateway", // Usa gateway nativo por padrão (sem latência de API externa)
    model: opts.model,
    apiKey: opts.apiKey,
    temperature: temperatureMap[task] ?? 0.6,
    maxTokens: maxTokensMap[task] ?? 512,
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
