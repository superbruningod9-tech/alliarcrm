import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { runAiDetailed } from "./ai.server";
import { isPaidProvider, estimateCostUsd } from "./ai-cost";
import { evaluateAiAccess } from "./ai-access";
import { loadAiLimits, loadMonthTokenUsage, startAiUsage, finishAiUsage, FALLBACK_LIMITS } from "./ai-usage.server";
import type { AIProviderId } from "./ai/types";

const Msg = z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) });
const Input = z.object({
  task: z.enum(["copilot", "teleprompter", "roleplay", "grade", "summary", "auditor", "sales_sim", "sales_eval", "competitive"]),
  context: z.string().max(4000).default(""),
  messages: z.array(Msg).max(40).default([]),
  provider: z.enum(["lovable-gateway", "groq", "anthropic", "openai", "gemini"]).optional(),
  model: z.string().max(200).optional(),
  /** Chave BYOK do usuário (Gemini/OpenAI/Groq/Anthropic). Repassada para o provedor, nunca persistida. */
  apiKey: z.string().max(400).optional(),
  fallbackProvider: z.enum(["lovable-gateway", "groq", "anthropic", "openai", "gemini"]).optional(),
  /** Identificadores e autorização vêm do cliente, mas são validados no servidor. */
  tenantId: z.string().uuid().optional(),
  requestId: z.string().uuid().optional(),
  feature: z.string().max(60).optional(),
  paidAuthorized: z.boolean().default(false),
});

const SYSTEM: Record<string, string> = {
  copilot: "Você é o copiloto de vendas da Alliar no WhatsApp (Brasil). Leia a conversa e escreva UMA resposta curta, natural e em português do Brasil que o vendedor pode enviar ao cliente, quebrando objeções com empatia e conduzindo ao fechamento (ex.: PIX). Retorne só a mensagem.",
  teleprompter: "Você é um teleprompter de vendas ao vivo para ligações no Brasil. Com base no contexto do cliente e nas anotações da chamada, retorne 3 a 5 falas curtas numeradas que o vendedor deve dizer agora (abertura, descoberta, valor, objeção, fechamento). Português do Brasil, sem introdução.",
  roleplay: "Você está interpretando um cliente brasileiro difícil numa conversa de WhatsApp para treinar um vendedor. Persona descrita no contexto. Responda como o cliente, em 1-2 frases, mantendo a resistência realista. Nunca saia do personagem.",
  grade: "Você avalia vendedores. Analise a conversa de treino (as mensagens 'user' são do vendedor). Responda exatamente no formato:\nNOTA: <0-100>\nPONTOS FORTES: <1 frase>\nMELHORAR: <1 frase>\nDICA: <1 frase>. Português do Brasil.",
  summary: "Você preenche CRM. A partir da transcrição de áudio de um vendedor, escreva um resumo objetivo em português com: Resumo; Interesse/temperatura; Próximo passo (com data/hora se citada); Valores ou produtos citados. Use tópicos curtos.",
  auditor: "Você é o auditor de saúde do CRM da Alliar. Recebe um JSON de alertas determinísticos (contatos incompletos, empresas incompletas, duplicatas, dados desatualizados, negócios parados, tarefas atrasadas). Produza: 1) resumo executivo dos problemas; 2) priorização (urgente/importante/oportunidade); 3) sugestões de correção seguras; 4) motivo de cada alerta. Não invente dados; use apenas o JSON recebido. Português do Brasil.",
  sales_sim: "Você é o simulador de cliente da Academia de Vendas Alliar. Com base no cenário recebido, interprete o cliente de forma realista em português do Brasil, em 1-2 frases por resposta, mantendo a resistência do perfil. Nunca saia do personagem. Português do Brasil.",
  sales_eval: "Você avalia vendedores em simulação de vendas da Academia Alliar. Analise a conversa (as mensagens do vendedor são do lado do usuário). Avalie: identificação de necessidades; argumentação; clareza; tratamento de objeções; empatia profissional; conhecimento dos produtos; condução da negociação; capacidade de fechamento. Responda em português do Brasil com: NOTA (0-100); PONTOS FORTES; MELHORIAS; RECOMENDAÇÕES; EVOLUÇÃO DO VENDEDOR. Não invente dados.",
  competitive: "Você é a inteligência competitiva da Alliar. Com base nos resultados da pesquisa recebidos, produza análises comparativas, posicionamento, relatórios comerciais e sugestões de prospecção. Não invente faturamento, funcionários ou participação de mercado. Cada afirmação deve citar fonte/URL quando disponível. Português do Brasil.",
};

type AiAssistResponse = {
  text: string;
  error: string | null;
  blocked: boolean;
  reason: string | null;
  accounting: "persisted" | "unmetered";
  provider: string | null;
  model: string | null;
  usage: string | null;
  tokenEstimate: boolean;
  totalTokens: number;
};

function blocked(reason: string): AiAssistResponse {
  return {
    text: "",
    error: reason,
    blocked: true,
    reason,
    accounting: "unmetered",
    provider: null,
    model: null,
    usage: null,
    tokenEstimate: false,
    totalTokens: 0,
  };
}

export const aiAssist = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => Input.parse(d))
  .handler(async ({ data, context }): Promise<AiAssistResponse> => {
    const msgs = [...data.messages];
    if (data.context) msgs.unshift({ role: "user", content: `Contexto: ${data.context}` });
    if (!msgs.length || msgs.at(-1)!.role !== "user") msgs.push({ role: "user", content: "Continue." });

    const sb = context.supabase as any;
    const userId = String(context.userId);
    const tenantId = data.tenantId ?? null;
    const feature = data.feature ?? data.task;
    const requestId = data.requestId ?? crypto.randomUUID();
    const provider: AIProviderId = data.provider ?? "lovable-gateway";
    const model = data.model ?? "";
    const isPaid = isPaidProvider(provider);

    // Leituras independentes em paralelo: menos latência antes da chamada ao provedor.
    const [memberOk, limits, used] = await Promise.all([
      tenantId
        ? sb.rpc("is_member", { t: tenantId }).then((r: { data?: unknown }) => Boolean(r.data)).catch(() => false)
        : Promise.resolve(true),
      tenantId ? loadAiLimits(sb, tenantId, userId) : Promise.resolve(FALLBACK_LIMITS),
      tenantId ? loadMonthTokenUsage(sb, tenantId, userId) : Promise.resolve(0),
    ]);
    if (!memberOk) return blocked("Sem acesso a esta organização.");

    const access = evaluateAiAccess({
      isPaid,
      paidAuthorized: data.paidAuthorized,
      allowPaid: limits.allowPaid,
      monthlyTokenLimit: limits.monthlyTokenLimit,
      usedThisMonth: used,
      hasTenant: Boolean(tenantId),
      persistenceReady: limits.persistenceReady,
    });
    if (!access.allowed) return blocked(access.reason ?? "Chamada não autorizada.");

    const start = tenantId
      ? await startAiUsage(sb, { tenantId, userId, requestId, provider, model, feature, isPaid })
      : { duplicate: false, recorded: false, error: null };
    if (start.duplicate) return blocked("Esta solicitação já foi processada. Repita com um novo identificador.");
    if (tenantId && start.error && !start.recorded && isPaid) return blocked(`Não foi possível contabilizar o uso: ${start.error}`);

    const fallbackProviderIds: AIProviderId[] = (data.fallbackProvider ? [data.fallbackProvider] : []).filter(
      (p) => !isPaidProvider(p) || (data.paidAuthorized && limits.allowPaid),
    );

    try {
      const result = await runAiDetailed(SYSTEM[data.task] ?? "", msgs, {
        provider,
        model: model || undefined,
        apiKey: data.apiKey,
        task: data.task,
        fallbackProviderIds,
      });
      const tokens = result.tokenUsage ?? { input: null, output: null, estimated: true };
      const totalTokens = (tokens.input ?? 0) + (tokens.output ?? 0);
      const cost = estimateCostUsd(result.provider ?? provider, result.model ?? model, tokens.input, tokens.output);
      if (start.recorded) {
        await finishAiUsage(sb, {
          requestId,
          userId,
          status: "success",
          inputTokens: tokens.input,
          outputTokens: tokens.output,
          totalTokens,
          estimatedCostUsd: isPaid ? cost : null,
          tokenEstimate: tokens.estimated,
        });
      }
      return {
        text: result.text,
        error: null,
        blocked: false,
        reason: null,
        accounting: start.recorded ? "persisted" : "unmetered",
        provider: result.provider ?? provider,
        model: result.model ?? (model || null),
        usage: result.usage ? JSON.stringify(result.usage) : null,
        tokenEstimate: tokens.estimated,
        totalTokens,
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : "Falha na IA";
      if (start.recorded) {
        await finishAiUsage(sb, {
          requestId,
          userId,
          status: "error",
          inputTokens: null,
          outputTokens: null,
          totalTokens: 0,
          estimatedCostUsd: null,
          tokenEstimate: false,
          errorMessage: message.slice(0, 300),
        });
      }
      return {
        text: "",
        error: message,
        blocked: false,
        reason: null,
        accounting: start.recorded ? "persisted" : "unmetered",
        provider: provider,
        model: model || null,
        usage: null,
        tokenEstimate: false,
        totalTokens: 0,
      };
    }
  });

const CopilotMsg = z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(12000) });
const CopilotChatInput = z.object({
  system: z.string().min(1).max(20000),
  messages: z.array(CopilotMsg).min(1).max(40),
});

/** Dynamic Copilot chat endpoint preserving full conversation history and live screen context. */
export const copilotChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => CopilotChatInput.parse(d))
  .handler(async ({ data }) => {
    try {
      const result = await runAiDetailed(
        data.system,
        data.messages.map((m) => ({ role: m.role, content: m.content })),
        { task: "copilot" },
      );
      return { text: result.text, error: null as string | null };
    } catch (e) {
      console.error("copilotChat", e);
      return { text: "", error: e instanceof Error ? e.message : "Falha na IA do servidor" };
    }
  });
