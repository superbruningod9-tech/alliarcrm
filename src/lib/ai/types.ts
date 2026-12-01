/**
 * Tipos centrais do núcleo multi-provedor Alliar AI.
 *
 * Fonte: etapa 2 da auditoria/implementação "Alliar AI Intelligence".
 * Fonte anterior: src/lib/ai.server.ts (motor único via Lovable Gateway) e
 * src/components/alliar/AiCopilot.tsx (cadeia BYOK Gemini/OpenAI/Groq + nativo).
 */

export type AIProviderId =
  | "lovable-gateway"
  | "groq"
  | "anthropic"
  | "openai"
  | "gemini";

export type AIMessageRole = "system" | "user" | "assistant";

export interface AIMessage {
  role: AIMessageRole;
  content: string;
}

export type AICapability =
  | "chat"
  | "structured-output"
  | "tool-calling"
  | "vision"
  | "streaming"
  | "context"
  | "audio-input";

export interface AIModelDescriptor {
  /** Identificador do modelo, ex.: "groq/llama-3.3-70b-versatile". */
  id: string;
  /** Provedor que originou o modelo. */
  provider: AIProviderId;
  /** Nome legível exibido na UI. */
  displayName: string;
  capabilities: AICapability[];
  /** Janela de contexto em tokens. */
  contextWindow: number;
  /** Tokens maximos de saída suportados. */
  maxOutputTokens?: number | undefined;
  supportsFunctionCalling?: boolean | undefined;
  supportsStructuredOutputs?: boolean | undefined;
  supportsVision?: boolean | undefined;
  supportsStreaming?: boolean | undefined;
  notes?: string | undefined;
}

export interface AIRequest {
  task: string;
  system?: string | undefined;
  messages: AIMessage[];
  provider?: AIProviderId | undefined;
  model?: string | undefined;
  temperature?: number | undefined;
  maxTokens?: number | undefined;
}

export interface AITokenUsage {
  input: number | null;
  output: number | null;
  estimated: boolean;
}

export interface AIResult {
  text: string;
  model?: string | undefined;
  provider?: AIProviderId | undefined;
  usage?: Record<string, unknown> | undefined;
  tokenUsage?: AITokenUsage | undefined;
  error?: string | undefined;
}
