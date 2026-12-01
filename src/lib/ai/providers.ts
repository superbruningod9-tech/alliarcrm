import { createOpenAI } from "@ai-sdk/openai";
import { streamText } from "ai";
import { normalizeTokenUsage } from "../ai-cost";
import type { AIProviderId, AIModelDescriptor, AIRequest, AIResult, AIMessage, AITokenUsage } from "./types";
export type { AIProviderId, AIModelDescriptor, AIMessage, AIResult } from "./types";

/**
 * Registro central de modelos e adaptadores de provedores do Alliar AI.
 *
 * Fonte anterior: src/lib/ai.server.ts (motor único via Lovable AI Gateway) e
 * src/components/alliar/AiCopilot.tsx (cadeia BYOK Gemini/OpenAI/Groq + nativo).
 *
 * Regras do núcleo:
 * - Um único ponto de entrada (runAiCore) para qualquer funcionalidade de IA.
 * - Cada provedor tem seu adaptador que converte o formato universal (AIMessage)
 *   para o formato nativo da API do provedor.
 * - Chaves de provedores gerenciados (server-side) vivem apenas em env vars.
 * - Chaves BYOK (usuário) são repassadas via parâmetro e nunca persistidas.
 * - Fallback apenas para provedor alternativo previamente autorizado/configurado.
 */

export const AI_MODELS: AIModelDescriptor[] = [
  {
    id: "alliar-gateway/gpt-6-astra",
    provider: "lovable-gateway",
    displayName: "Alliar Intelligence Engine (Nativo)",
    capabilities: ["chat", "structured-output", "tool-calling", "streaming", "context", "vision", "audio-input"],
    contextWindow: 128_000,
    maxOutputTokens: 8_192,
    notes: "Motor nativo do Alliar: usa dados reais do CRM com análise determinística.",
  },
  {
    id: "groq/openai/gpt-oss-20b",
    provider: "groq",
    displayName: "Groq · GPT-OSS 20B (gratuito)",
    capabilities: ["chat", "structured-output", "tool-calling", "streaming", "context"],
    contextWindow: 131_072,
    maxOutputTokens: 65_536,
    supportsFunctionCalling: true,
    supportsStreaming: true,
    notes: "Modelo disponível no plano developer da Groq, sem custo. Alternativas Llama exigem acesso Enterprise.",
  },
  {
    id: "groq/llama-3.3-70b-versatile",
    provider: "groq",
    displayName: "Groq · Llama 3.3 70B (Enterprise)",
    capabilities: ["chat", "structured-output", "tool-calling", "streaming", "context"],
    contextWindow: 131_072,
    maxOutputTokens: 32_768,
    supportsFunctionCalling: true,
    supportsStructuredOutputs: false,
    supportsStreaming: true,
    notes: "Llama compatível com a API OpenAI da Groq; disponibilidade depende do plano da conta.",
  },
  {
    id: "groq/llama-3.1-8b-instant",
    provider: "groq",
    displayName: "Groq · Llama 3.1 8B Instant (Enterprise)",
    capabilities: ["chat", "tool-calling", "streaming", "context"],
    contextWindow: 131_072,
    maxOutputTokens: 131_072,
    supportsFunctionCalling: true,
    supportsStreaming: true,
    notes: "Llama rápido e compatível com a API OpenAI da Groq; disponibilidade depende do plano.",
  },
  {
    id: "anthropic/claude-3-5-sonnet-latest",
    provider: "anthropic",
    displayName: "Anthropic · Claude 3.5 Sonnet",
    capabilities: ["chat", "structured-output", "tool-calling", "streaming", "context", "vision", "audio-input"],
    contextWindow: 200_000,
    maxOutputTokens: 4_096,
    supportsFunctionCalling: true,
    supportsStructuredOutputs: true,
    supportsVision: true,
    supportsStreaming: true,
    notes: "Alta qualidade comercial; requer chave da Anthropic.",
  },
  {
    id: "openai/gpt-4o-mini",
    provider: "openai",
    displayName: "OpenAI · GPT-4o mini",
    capabilities: ["chat", "structured-output", "tool-calling", "streaming", "context", "vision", "audio-input"],
    contextWindow: 128_000,
    maxOutputTokens: 4_096,
    supportsFunctionCalling: true,
    supportsStructuredOutputs: true,
    supportsVision: true,
    supportsStreaming: true,
    notes: "Equilíbrio custo/qualidade; requer chave OpenAI.",
  },
  {
    id: "gemini/gemini-1.5-flash",
    provider: "gemini",
    displayName: "Google Gemini · Gemini 1.5 Flash",
    capabilities: ["chat", "structured-output", "streaming", "context", "vision", "audio-input"],
    contextWindow: 1_000_000,
    maxOutputTokens: 4_096,
    supportsStructuredOutputs: true,
    supportsVision: true,
    supportsStreaming: true,
    notes: "Gratuito com limites por minuto no Google AI Studio.",
  },
];

const DEFAULT_MODEL: Record<AIProviderId, string> = {
  "lovable-gateway": "alliar-gateway/gpt-6-astra",
  groq: "groq/openai/gpt-oss-20b",
  anthropic: "anthropic/claude-3-5-sonnet-latest",
  openai: "openai/gpt-4o-mini",
  gemini: "gemini/gemini-1.5-flash",
};

export function getAiModel(provider: AIProviderId, modelId?: string): AIModelDescriptor {
  const id = modelId ?? DEFAULT_MODEL[provider];
  const found = AI_MODELS.find((m) => m.provider === provider && m.id === id);
  if (found) return found;
  const fallback = AI_MODELS.find((m) => m.provider === provider);
  if (fallback) return fallback;
  throw new Error(`Modelo de IA não configurado para o provedor ${provider}.`);
}

/** Chaves gerenciadas (server-side) por provedor. Nunca devem chegar ao frontend. */
export function getServerAiKey(provider: AIProviderId): string | undefined {
  switch (provider) {
    case "lovable-gateway":
      return process.env["LOVABLE_API_KEY"];
    case "groq":
      return process.env["GROQ_API_KEY"];
    case "anthropic":
      return process.env["ANTHROPIC_API_KEY"];
    case "openai":
      return process.env["OPENAI_API_KEY"];
    case "gemini":
      return process.env["GEMINI_API_KEY"];
  }
}

export const AI_MODEL_OPTIONS: { value: string; label: string }[] = AI_MODELS.map((m) => ({
  value: m.id,
  label: m.displayName,
}));

export const AI_PROVIDERS: { id: AIProviderId; label: string }[] = (
  [
    { id: "lovable-gateway", label: "Alliar Intelligence Engine (Nativo)" },
    { id: "groq", label: "Groq · Llama 3.3 70B" },
    { id: "anthropic", label: "Anthropic · Claude 3.5 Sonnet" },
    { id: "openai", label: "OpenAI · GPT-4o mini" },
    { id: "gemini", label: "Google Gemini · Gemini 1.5 Flash" },
  ] as { id: AIProviderId; label: string }[]
).map((p) => ({ ...p }));

const AI_TIMEOUT_MS = 30_000;

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), AI_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ac.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface CompleteInput {
  provider: AIProviderId;
  model: string;
  apiKey?: string | undefined;
  system?: string | undefined;
  messages: AIMessage[];
  temperature?: number | undefined;
  maxTokens?: number | undefined;
  task?: string | undefined;
}

interface CompleteOutput {
  text: string;
  model?: string | undefined;
  usage?: Record<string, unknown> | undefined;
  tokenUsage?: AITokenUsage | undefined;
}

const adapters: Record<AIProviderId, (input: CompleteInput) => Promise<CompleteOutput>> = {
  "lovable-gateway": async ({ apiKey, system, messages }) => {
    const key = apiKey ?? process.env["LOVABLE_API_KEY"];
    if (!key) throw new Error("Gateway Alliar de IA não configurado (LOVABLE_API_KEY).");
    let runId: string | undefined;
    const provider = createOpenAI({
      baseURL: "https://ai.gateway.lovable.dev/v1",
      apiKey: key,
      headers: { "Lovable-API-Key": key, "X-Lovable-AIG-SDK": "vercel-ai-sdk" },
      fetch: async (input, init) => {
        const h = new Headers(init?.headers);
        if (runId) h.set("X-Lovable-AIG-Run-ID", runId);
        const r = await fetch(input, { ...init, headers: h });
        runId ??= r.headers.get("X-Lovable-AIG-Run-ID") ?? undefined;
        if (r.status === 402) throw new Error("Créditos de IA esgotados. Adicione créditos no seu workspace.");
        if (r.status === 429) throw new Error("Muitas solicitações à IA. Aguarde alguns segundos.");
        if (r.status === 403) throw new Error("O uso de IA está bloqueado para este workspace.");
        return r;
      },
    });
    const result = streamText({
      model: "openai/gpt-6-astra",
      instructions: system ?? "Você é o copiloto de vendas da Alliar CRM.",
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      maxRetries: 0,
      onError: ({ error }) => console.error("ai stream", error),
      providerOptions: { openai: { forceReasoning: true, reasoningEffort: "low", store: false, include: ["reasoning.encrypted_content"] } },
    });
    const text = (await result.text).trim();
    if (!text) throw new Error("A IA não retornou resposta");
    return { text, model: "openai/gpt-6-astra", tokenUsage: normalizeTokenUsage(undefined, text) };
  },
  groq: async ({ model, apiKey, system, messages, temperature, maxTokens }) => {
    const key = apiKey ?? process.env["GROQ_API_KEY"];
    if (!key) throw new Error("Provedor Groq não configurado (GROQ_API_KEY).");
    const res = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          ...(system ? [{ role: "system", content: system }] : []),
          ...messages
            .filter((m) => m.content)
            .map((m) => ({ role: m.role, content: m.content })),
        ],
        temperature: temperature ?? 0.6,
        max_tokens: maxTokens ?? 1024,
      }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(`Groq: ${data.error?.message || res.statusText}`);
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: Record<string, unknown> };
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("Groq não retornou conteúdo.");
    return { text, model, usage: data.usage, tokenUsage: normalizeTokenUsage(data.usage as Record<string, unknown> | undefined, text) };
  },

  anthropic: async ({ model, apiKey, system, messages, temperature, maxTokens }) => {
    const key = apiKey ?? process.env["ANTHROPIC_API_KEY"];
    if (!key) throw new Error("Provedor Anthropic não configurado (ANTHROPIC_API_KEY).");
    const res = await fetchWithTimeout("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens ?? 1024,
        ...(system ? { system } : {}),
        messages: messages
          .filter((m) => m.content)
          .map((m) => ({
            role: m.role === "assistant" ? "assistant" : "user",
            content: [{ type: "text", text: m.content }],
          })),
        temperature: temperature ?? 0.6,
      }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(`Anthropic: ${data.error?.message || res.statusText}`);
    }
    const data = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: Record<string, unknown> };
    const text = data.content?.map((c) => c.text ?? "").join("\n").trim();
    if (!text) throw new Error("Anthropic não retornou conteúdo.");
    return { text, model, usage: data.usage, tokenUsage: normalizeTokenUsage(data.usage, text) };
  },

  openai: async ({ model, apiKey, system, messages, temperature, maxTokens }) => {
    const key = apiKey ?? process.env["OPENAI_API_KEY"];
    if (!key) throw new Error("Provedor OpenAI não configurado (OPENAI_API_KEY).");
    const res = await fetchWithTimeout("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          ...(system ? [{ role: "system", content: system }] : []),
          ...messages.filter((m) => m.content).map((m) => ({ role: m.role, content: m.content })),
        ],
        temperature: temperature ?? 0.6,
        max_tokens: maxTokens ?? 1024,
      }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(`OpenAI: ${data.error?.message || res.statusText}`);
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: Record<string, unknown> };
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("OpenAI não retornou conteúdo.");
    return { text, model, usage: data.usage, tokenUsage: normalizeTokenUsage(data.usage as Record<string, unknown> | undefined, text) };
  },

  gemini: async ({ model, apiKey, system, messages, temperature, maxTokens }) => {
    const key = apiKey ?? process.env["GEMINI_API_KEY"];
    if (!key) throw new Error("Provedor Google Gemini não configurado (GEMINI_API_KEY).");
    const res = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: messages
            .filter((m) => m.content)
            .map((m) => ({
              role: m.role === "assistant" ? "model" : "user",
              parts: [{ text: m.content }],
            })),
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          generationConfig: { maxOutputTokens: maxTokens ?? 1024, temperature: temperature ?? 0.6 },
        }),
      }
    );
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(`Gemini: ${data.error?.message || res.statusText}`);
    }
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
    if (!text) throw new Error("Gemini não retornou conteúdo.");
    return { text, model, usage: { source: "gemini", ...(data as Record<string, unknown>) }, tokenUsage: normalizeTokenUsage(data as Record<string, unknown>, text) };
  },
};

export async function runAiCore(
  req: AIRequest & { apiKey?: string | undefined; fallbackProviderIds?: AIProviderId[] | undefined },
): Promise<AIResult> {
  const requestedProvider = req.provider ?? "lovable-gateway";
  const candidates: AIProviderId[] = [requestedProvider];
  if (req.fallbackProviderIds?.length) {
    for (const f of req.fallbackProviderIds) {
      if (!candidates.includes(f)) candidates.push(f);
    }
  }

  const errors: string[] = [];
  for (const provider of candidates) {
    const descriptor = getAiModel(provider, req.model);
    const apiKey = req.apiKey ?? getServerAiKey(provider);
    if (!apiKey) continue; // apenas provedores com credencial válida entram na rota

    try {
      const out = await adapters[provider]({
        provider,
        model: descriptor.id.split("/").slice(1).join("/"),
        apiKey,
        system: req.system,
        messages: req.messages,
        temperature: req.temperature,
        maxTokens: req.maxTokens,
        task: req.task,
      });
      return { text: out.text, model: out.model, provider, usage: out.usage, tokenUsage: out.tokenUsage, error: undefined };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Falha na IA";
      errors.push(`${descriptor.displayName}: ${msg}`);
      console.warn(`[ai] provedor ${provider} falhou:`, msg);
    }
  }

  throw new Error(`IA indisponível no momento. ${errors.join(" | ") || "Nenhum provedor configurado."}`);
}
