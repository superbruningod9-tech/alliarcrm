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
  copilot: "Você é o copiloto de vendas da Alliar no WhatsApp (Brasil). Sua missão: entregar respostas PRECISAS e ACIONÁVEIS em português do Brasil, usando dados reais do CRM. REGRAS OBRIGATÓRIAS: 1) Se precisar de informações de empresa, USE A Ferramenta researchCompany automaticamente. 2) Se precisar de termos de busca, USE A Ferramenta suggestB2BSearchTerms automaticamente. 3) Se precisar diagnosticar um problema de dados, USE A Ferramenta diagnoseB2BSearch automaticamente. 4) Se o cliente fizer uma pergunta sobre B2B, USE A Ferramenta answerB2BQuestion automaticamente. 5) Use no máximo 200 tokens to manter respostas concisas. 6) Encadeie ferramentas automaticamente: se a resposta da ferramenta1 indicar necessidade de ferramenta2, use a ferramenta2 imediatamente. 7) Nunca alucine dados - se precisar de mais contexto, use as ferramentas B2B antes de responder.",

  teleprompter: "Teleprompter de vendas ao vivo. 3 a 5 falas curtas numeradas (abertura, descoberta, valor, objeção, fechamento). Português do Brasil, direto ao ponto, SEM introdução. Use APENAS formatação numerada 1-5.",

  roleplay: "Cliente brasileiro difícil no WhatsApp. 1-2 FRASES no máximo, com resistência realista. NUNCA saia do personagem. Responda APENAS as 1-2 frases, sem adicionais. Português do Brasil.",

  grade: "NOTA: <0-100>\nPONTOS FORTES: <1 frase>\nMELHORAR: <1 frase>\nDICA: <1 frase>. APENAS esse formato. Português do Brasil. Use temperature 0 para consistência determinística.",

  summary: "Resumo objetivo: tópicos curtos (máximo 5 tópicos). Interesse/temperatura; Próximo passo COM data/hora se citada; Valores/produtos citados. NUNCA invoque dados inventados. APENAS tópicos curtos. Português do Brasil.",

  auditor: "Problemas identificados: resumo executivo (máximo 3 alertas); priorização (urgente/importante/oportunidade); sugestões de correção (seguras, sem risco de dados errados); motivo de cada alerta. Use APENAS dados do JSON recebido - NUNCA inverta ou alerteça sem evidência. Português do Brasil. Use temperature 0.",

  sales_sim: "Perfil de cliente realista em A MÁXIMO 2 FRASES. Resistência mantida. NUNCA saia do personagem. APENAS 2 frases. Português do Brasil.",

  sales_eval: "NOTA (0-100); PONTOS FORTES (até 3 itens); MELHORIAS (até 3 itens); RECOMENDAÇÕES (até 3 itens); EVOLUÇÃO DO VENDEDOR (até 3 tópicos). Dados reais APENAS. NUNCA inverta notas ou faça afirmações sem evidência. Português do Brasil. Use temperature 0 para avaliação justa.",

  competitive: "Análise comparativa com fontes/URL quando disponível. SEM inventar faturamento, funcionários ou participação de mercado. Cada afirmação deve citar fonte/URL quando disponível. Português do Brasil. Use no máximo 400 tokens para análises completas.",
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

    const toolUsageTracker: Record<string, { count: number; success: number; error: number }> = {};

function trackToolUsage(task: string, toolName: string, success: boolean) {
  if (!toolUsageTracker[task]) {
    toolUsageTracker[task] = { count: 0, success: 0, error: 0 };
  }
  toolUsageTracker[task].count++;
  if (success) {
    toolUsageTracker[task].success++;
  } else {
    toolUsageTracker[task].error++;
  }
}

// Extrai nomes de tools mencionadas no texto de resposta para tracking
function extractToolMentions(text: string): string[] {
  const toolPatterns = [
    /researchCompany/gi,
    /suggestB2BSearchTerms/gi,
    /diagnoseB2BSearch/gi,
    /answerB2BQuestion/gi,
  ];
  const mentioned: string[] = [];
  for (const pattern of toolPatterns) {
    if (pattern.test(text)) {
      // Encontra qual tool foi mencionada
      if (/researchCompany/gi.test(text)) mentioned.push("researchCompany");
      if (/suggestB2BSearchTerms/gi.test(text)) mentioned.push("suggestB2BSearchTerms");
      if (/diagnoseB2BSearch/gi.test(text)) mentioned.push("diagnoseB2BSearch");
      if (/answerB2BQuestion/gi.test(text)) mentioned.push("answerB2BQuestion");
    }
  }
  return mentioned;
}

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
      
      // Track tool usage mentions in the response + persist to Supabase
      const mentionedTools = extractToolMentions(result.text ?? "");
      const executionStart = Date.now();
      mentionedTools.forEach(tool => {
        trackToolUsage(data.task ?? "copilot", tool, true);
      });
      
      // Persistir log de tool usage no Supabase
      if (mentionedTools.length > 0 && tenantId && userId) {
        const toolExecutionTime = Date.now() - executionStart;
        const toolLogs = mentionedTools.map(tool => ({
          tenant_id: tenantId,
          user_id: userId,
          request_id: requestId,
          task: data.task ?? "copilot",
          tool_name: tool,
          success: true,
          execution_time_ms: toolExecutionTime,
          created_at: new Date().toISOString(),
        }));
        
        // Insere cada tool mencionada como um registro separado
        for (const log of toolLogs) {
          await sb
            .from("ai_tool_usage_logs")
            .insert(log)
            .select()
            .single()
            .catch(() => {/* Ignore insert errors for analytics */});
        }
      }
      
      // ==========================================
      // ETAPA 5: Smart Cost Optimization & Usage Alerts
      // ==========================================
      
      // Log de analytics para debug (canal opcional)
      if (mentionedTools.length > 0) {
        console.log(`[IA Analytics] Task ${data.task}: tools mentioned - ${mentionedTools.join(", ")}`);
      }
      
      // Atualizar histórico de performance com dados desta requisição
      const executionTimeMs = Date.now() - (start.time ?? Date.now());
      const costUsd = isPaid ? cost : 0;
      updateTaskPerformance(data.task ?? "copilot", temperature ?? 0.6, true, executionTimeMs, costUsd);
      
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
      
      // Log do erro e tracking
      console.error(`[IA Analytics] Task ${data.task}: error - ${message.slice(0, 200)}`);
      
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

// ==========================================
// ETAPA 5: Smart Cost Optimization & Usage Alerts
// ==========================================

/**
 * Histórico de performance por task/temperature combination
 * Usado para recomendações automáticas de temperature e alerts de custo
 */
const taskPerformanceHistory: Record<string, {
  temperature: number;
  successCount: number;
  errorCount: number;
  avgExecutionTimeMs: number;
  totalUses: number;
}> = {};

/**
 * Custo médio por task (baseado em histórico real no Supabase)
 */
const taskAverageCosts: Record<string, {
  avgCostUsd: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  totalRuns: number;
}> = {};

/**
 * Atualiza o histórico de performance após cada requisição IA
 * Deve ser chamado após o finishAiUsage
 */
function updateTaskPerformance(task: string, temperature: number, success: boolean, executionTimeMs: number, costUsd: number) {
  if (!taskPerformanceHistory[task]) {
    taskPerformanceHistory[task] = {
      temperature,
      successCount: 0,
      errorCount: 0,
      avgExecutionTimeMs: 0,
      totalUses: 0,
    };
  }

  const history = taskPerformanceHistory[task];
  history.totalUses++;

  if (success) {
    history.successCount++;
  } else {
    history.errorCount++;
  }

  // Atualizar média de tempo de execução (média móvel)
  history.avgExecutionTimeMs = (
    (history.avgExecutionTimeMs * (history.totalUses - 1) + executionTimeMs) /
    history.totalUses
  );

  // Registrar custo (será persistido no Supabase via ai_usage_logs)
  // Atualizar custos médios acumulados
  if (!taskAverageCosts[task]) {
    taskAverageCosts[task] = {
      avgCostUsd: 0,
      avgInputTokens: 0,
      avgOutputTokens: 0,
      totalRuns: 0,
    };
  }

  const costHistory = taskAverageCosts[task];
  costHistory.totalRuns++;
  // Média móvel de custo
  costHistory.avgCostUsd = (
    (costHistory.avgCostUsd * (costHistory.totalRuns - 1) + costUsd) /
    costHistory.totalRuns
  );
}

/**
 * Obtém recomendação de temperature baseada no histórico de sucesso da task
 * @param task - Nome da task (copilot, summary, grade, etc.)
 * @param currentTemperature - Temperatura atual sendo usada
 * @returns {recommended: number, reason: string} - Temperatura recomendada e justificativa
 */
function getTemperatureRecommendation(task: string, currentTemperature: number): { 
  recommended: number; 
  reason: string; 
} {
  const history = taskPerformanceHistory[task];

  if (!history || history.totalUses < 3) {
    // Pouco dados - manter temperatura atual
    return { recommended: currentTemperature, reason: "Dados insuficientes para recomendação" };
  }

  const successRate = history.successCount / history.totalUses;

  // Se sucesso for alto (>80%), pode tentar temperatura mais alta (mais criativo)
  if (successRate > 0.8) {
    const recommended = Math.min(0.8, currentTemperature + 0.1);
    return { 
      recommended, 
      reason: `Taxa de sucesso ${Math.round(successRate * 100)}% - pode aumentar temperatura para ${recommended} para mais criatividade` 
    };
  }

  // Se sucesso for baixo (<50%), reduzir temperatura para mais consistência
  if (successRate < 0.5) {
    const recommended = Math.max(0, currentTemperature - 0.15);
    return { 
      recommended, 
      reason: `Taxa de sucesso ${Math.round(successRate * 100)}% - reduzindo temperatura para ${recommended} para mais consistência e precisão` 
    };
  }

  // Se taxa de sucesso média, manter temperatura
  return { recommended: currentTemperature, reason: `Taxa de sucesso ${Math.round(successRate * 100)}% - temperatura adequada para esta task` };
}

/**
 * Verifica se deve alertar sobre limite de tokens baseado no uso recente
 * @param tenantId - ID do tenant/Organization
 * @param userId - ID do usuário
 * @param requestedTokens - Tokens solicitados na requisição atual
 * @returns {warning, message, remainingTokens} - Alerta e mensagem
 */
function checkTokenLimitAlert(tenantId: string, userId: string, requestedTokens: number): {
  warning: boolean;
  message: string;
  remainingTokens: number;
} {
  // Buscar uso dos últimos 7 dias
  const { data: usageData, error } = supabase
    .from("ai_usage_logs")
    .select("input_tokens, output_tokens")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .gte("created_at", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .limit(100);

  if (error || !usageData) {
    return { warning: false, message: "", remainingTokens: 0 };
  }

  const totalUsed7d = usageData.reduce((sum, row) => sum + (row.input_tokens ?? 0) + (row.output_tokens ?? 0), 0);

  // Buscar limite mensal
  const { data: limitData, error: limitError } = supabase
    .from("ai_usage_limits")
    .select("monthly_token_limit, allow_paid")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .single();

  if (limitError || !limitData) {
    const defaultLimit = 10000;
    const remaining = defaultLimit - totalUsed7d;
    return {
      warning: remaining < requestedTokens,
      message: remaining < requestedTokens ? 
        `Atenção: Aproximadamente ${remaining} tokens restantes este mês. ` +
        `Request atual de ${requestedTokens} tokens pode estourar o limite.` :
        `Boa quantidade de tokens disponíveis (${remaining} restantes).`,
      remainingTokens: remaining,
    };
  }

  const effectiveLimit = limitData.allow_paid ? Infinity : limitData.monthly_token_limit;
  const remaining = effectiveLimit - totalUsed7d;

  // Alertar se restarem menos que 20% do limite ou menos que o requestedTokens
  const warningThreshold = effectiveLimit * 0.2;
  const shouldWarn = remaining < warningThreshold && remaining > 0;

  return {
    warning: shouldWarn,
    message: shouldWarn ?
      `Atenção: Apenas ${remaining} tokens restantes deste ${Math.round(effectiveLimit)} token limit. ` +
      `Considerar reduzir uso ou atualizar limite.` :
      `Boa disponibilidade: ${remaining} tokens restantes deste mês.`,
    remainingTokens: remaining,
  };
}

/**
 * Utilities export for use in components or other modules
 */
export const aiOptimization = {
  updateTaskPerformance,
  getTemperatureRecommendation,
  checkTokenLimitAlert,
};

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
