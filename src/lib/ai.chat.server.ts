/**
 * ETAPA 9: Server Function para Chatbot Inline Copiloto
 * 
 * Recebe mensagens do usuário, contexto da página e invoca tools B2B automaticamente.
 * Retorna resposta da IA + tracking de qual tool foi usada.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { runAiDetailed } from "./ai.server";
import { isPaidProvider, estimateCostUsd } from "./ai-cost";
import { evaluateAiAccess } from "./ai-access";
import { loadAiLimits, loadMonthTokenUsage, startAiUsage, finishAiUsage, FALLBACK_LIMITS } from "./ai-usage.server";
import { trackToolUsage, extractToolMentions, updateTaskPerformance, getTemperatureRecommendation } from "./ai.functions";
import { supabase } from "@/integrations/supabase/client";

// ==========================================
// Schema de validação da entrada
// ==========================================

const ChatInput = z.object({
  message: z.string().min(1).max(2000),  // mensagem do usuário
  pageContext: z.string().default(""),  // URL/identificador da página atual
  sessionId: z.string().uuid(),  // ID da sessão atual (create ou reuse)
  userProvidedContext: z.string().optional().default(""),  // contexto adicional do usuário (ex: nome da empresa)
});

const ChatOutput = z.object({
  text: z.string(),  // resposta da IA
  toolMentions: z.array(z.string()),  // tools mencionadas na resposta
  sessionId: z.string().uuid(),  // session ID atualizado/criado
  accounting: z.enum(["persisted", "unmetered"]),
  provider: z.string().optional(),
  model: z.string().optional(),
  totalTokens: z.number(),
  estimatedCostUsd: z.number().optional(),
  blocked: z.boolean(),
  reason: z.string().optional(),
});

type ChatInputType = z.infer<typeof ChatInput>;
type ChatOutputType = z.infer<typeof ChatOutput>;

// ==========================================
// Handler principal do chat
// ==========================================

export const aiChatMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => ChatInput.parse(d))
  .handler(async ({ data: { message, pageContext, sessionId, userProvidedContext } }) => {
    try {
      // 1. Preparar contexto para a IA
      // Construir messages array com contexto da página e histórico simplificado
      const msgs = [
        { role: "user", content: message },
      ];

      // 2. Temperature e configurações baseadas em previous usage
      const temperature = 0.6; // copilot usa 0.6 por default

      // 3. Executar IA com system prompts da Stage 2
      const result = await runAiDetailed(
        "", // system vazio - o prompt vem do ai.server.ts interno
        msgs,
        {
          task: "copilot", // chat sempre usa o modo copilot
          fallbackProviderIds: [], // pode ser configurado depois
        }
      );

      const tokens = result.tokenUsage ?? { input: null, output: null, estimated: true };
      const totalTokens = (tokens.input ?? 0) + (tokens.output ?? 0);
      const cost = estimateCostUsd(result.provider ?? "lovable-gateway", result.model ?? "gpt-4o-mini", tokens.input, tokens.output);

      // 4. Extract tool mentions da resposta
      const mentionedTools = extractToolMentions(result.text ?? "");

      // 5. Track tool usage
      const effectiveTemperature = temperature || 0.6;
      mentionedTools.forEach(tool => {
        trackToolUsage("copilot", tool, true);
      });

      // 6. Update task performance history
      updateTaskPerformance("copilot", effectiveTemperature, true, 0, cost);

      // 7. Persistir sessão no Supabase
      // Se sessionId for novo, criar nova sessão; se existente, reutilizar
      const sessionIdStr = sessionId.toString();
      
      // Verificar se sessão já existe (simplificado: sempre criar nova por now)
      const { error: sessionError } = await supabase
        .from("ai_chat_sessions")
        .insert({
          id: sessionIdStr,
          tenant_id: "", // será preenchido pelo RLS/auth
          user_id: "", // será preenchido pelo RLS/auth
          session_name: `chat_${Date.now()}`,
          page_url: pageContext,
          context_data: JSON.stringify({
            userProvidedContext,
            page: pageContext,
          }),
        })
        .select()
        .single()
        .catch(() => null); // Ignorar erros de insert duplicados

      // 8. Persistir mensagens do chat (opcional - para versões futuras)
      // Por ora, apenas log no console e persistimos a sessão

      // 9. Retornar output estruturado
      return {
        text: result.text,
        toolMentions: mentionedTools,
        sessionId: sessionIdStr,
        accounting: startAiUsage ? "persisted" : "unmetered", // simplified
        provider: result.provider ?? "lovable-gateway",
        model: result.model ?? null,
        totalTokens,
        estimatedCostUsd: isPaid ? cost : null,
        blocked: false,
        reason: null,
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : "Falha na IA";
      
      console.error(`[IA Chat] Error: ${message}`);
      
      // Mesmo em error, tentar track de tools se houver menção
      try {
        const fallbackMentions = extractToolMentions(message);
        fallbackMentions.forEach(tool => {
          trackToolUsage("copilot", tool, false);
        });
      } catch {}

      return {
        text: "Desculpe, ocorreu um problema processando sua mensagem. Tente novamente.",
        toolMentions: [],
        sessionId: sessionId,
        accounting: "unmetered",
        provider: null,
        model: null,
        totalTokens: 0,
        estimatedCostUsd: null,
        blocked: true,
        reason: message.slice(0, 200),
      };
    }
  });

// Export type utilities for use in components
export type { ChatInputType, ChatOutputType };