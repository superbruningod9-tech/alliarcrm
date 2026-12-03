/**
 * Persistência e aplicação de limites de uso de IA.
 * Todas as operações usam o cliente Supabase autenticado do contexto do server fn:
 * RLS isola por tenant_id + auth.uid(). Nenhuma preferência do frontend é aceita aqui.
 */

export interface AiLimits {
  monthlyTokenLimit: number;
  allowPaid: boolean;
  persistenceReady: boolean;
}

export const FALLBACK_LIMITS: AiLimits = { monthlyTokenLimit: 0, allowPaid: false, persistenceReady: false };

function isMissingTable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "42P01" || code === "PGRST205" || code === "PGRST204";
}

export function monthStartIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

export async function loadAiLimits(sb: any, tenantId: string, userId: string): Promise<AiLimits> {
  try {
    const { data, error } = await sb
      .from("ai_usage_limits")
      .select("monthly_token_limit, allow_paid")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) return isMissingTable(error) ? FALLBACK_LIMITS : FALLBACK_LIMITS;
    if (!data) return { monthlyTokenLimit: 0, allowPaid: false, persistenceReady: true };
    return {
      monthlyTokenLimit: Math.max(0, Number(data.monthly_token_limit) || 0),
      allowPaid: Boolean(data.allow_paid),
      persistenceReady: true,
    };
  } catch {
    return FALLBACK_LIMITS;
  }
}

export async function loadMonthTokenUsage(sb: any, tenantId: string, userId: string): Promise<number> {
  try {
    const { data, error } = await sb
      .from("ai_usage_logs")
      .select("total_tokens")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .eq("status", "success")
      .gte("created_at", monthStartIso());
    if (error) return 0;
    return (data ?? []).reduce((sum: number, row: { total_tokens?: number }) => sum + (Number(row.total_tokens) || 0), 0);
  } catch {
    return 0;
  }
}

export interface StartUsageInput {
  tenantId: string;
  userId: string;
  requestId: string;
  provider: string;
  model: string;
  feature: string;
  isPaid: boolean;
}

export async function startAiUsage(sb: any, input: StartUsageInput): Promise<{ duplicate: boolean; recorded: boolean; error: string | null }> {
  try {
    const { error } = await sb.from("ai_usage_logs").insert({
      tenant_id: input.tenantId,
      user_id: input.userId,
      request_id: input.requestId,
      provider: input.provider,
      model: input.model,
      feature: input.feature,
      is_paid: input.isPaid,
      status: "pending",
      total_tokens: 0,
    });
    if (error) {
      if ((error as { code?: string }).code === "23505") return { duplicate: true, recorded: false, error: null };
      return { duplicate: false, recorded: false, error: isMissingTable(error) ? "Tabela de contabilização não disponível." : error.message };
    }
    return { duplicate: false, recorded: true, error: null };
  } catch (e) {
    return { duplicate: false, recorded: false, error: e instanceof Error ? e.message : "Falha ao registrar uso." };
  }
}

export interface FinishUsageInput {
  requestId: string;
  userId: string;
  status: "success" | "error";
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number;
  estimatedCostUsd: number | null;
  tokenEstimate: boolean;
  errorMessage?: string | null;
}

export async function finishAiUsage(sb: any, input: FinishUsageInput): Promise<void> {
  try {
    await sb
      .from("ai_usage_logs")
      .update({
        status: input.status,
        input_tokens: input.inputTokens,
        output_tokens: input.outputTokens,
        total_tokens: input.totalTokens,
        estimated_cost_usd: input.estimatedCostUsd,
        token_estimate: input.tokenEstimate,
        error_message: input.errorMessage ?? null,
      })
      .eq("request_id", input.requestId)
      .eq("user_id", input.userId);
  } catch {
    //Não lança: a chamada ao provedor já terminou e não deve ser repetida.
  }
}

/**
 * ETAPA 7: Relatórios Automatizados de Uso da IA
 * 
 * Gera relatórios semanais consolidados a partir dos dados coletados
 * nas stages 3-6 (tracking, persistência, dashboard views).
 * 
 * @param sb - Cliente Supabase autenticado
 * @param tenantId - ID do tenant/Organization
 * @param userId - ID do usuário
 * @returns Relatório formatado em texto markdown para email ou armazenamento
 */
export async function gerarRelatorioSemanalIA(
  sb: any,
  tenantId: string,
  userId: string
): Promise<string> {
  // 1. Buscar resumo por task usando view vw_ai_usage_by_task
  const { data: taskData, error: taskError } = await sb
    .from("vw_ai_usage_by_task")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("total_requests", { ascending: false });

  if (taskError) {
    console.error("Erro ao carregar dados de tasks para relatório:", taskError);
    return `❌ Erro ao gerar relatório: ${taskError.message}`;
  }

  // 2. Buscar resumo de tools usando view vw_ai_tool_usage_summary
  const { data: toolData, error: toolError } = await sb
    .from("vw_ai_tool_usage_summary")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("total_uses", { ascending: false });

  if (toolError) {
    console.error("Erro ao carregar dados de tools para relatório:", toolError);
    return `❌ Erro ao gerar relatório: ${toolError.message}`;
  }

  // 3. Buscar ranking de sucesso usando view vw_task_success_ranking
  const { data: rankingData, error: rankingError } = await sb
    .from("vw_task_success_ranking")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("success_rate_pct", { ascending: false });

  if (rankingError) {
    console.error("Erro ao carregar dados de ranking para relatório:", rankingError);
    return `❌ Erro ao gerar relatório: ${rankingError.message}`;
  }

  // 4. Buscar estimativa de custo mensal usando view vw_monthly_cost_estimate
  const { data: costData, error: costError } = await sb
    .from("vw_monthly_cost_estimate")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("month", { ascending: false })
    .limit(3);

  if (costError) {
    console.error("Erro ao carregar dados de custo para relatório:", costError);
    return `❌ Erro ao gerar relatório: ${costError.message}`;
  }

  // 5. Health do sistema (últimos 7 dias) usando view vw_ai_system_health
  const { data: healthData, error: healthError } = await sb
    .from("vw_ai_system_health")
    .select("*")
    .eq("tenant_id", tenantId)
    .single();

  if (healthError) {
    console.error("Erro ao carregar dados de health para relatório:", healthError);
    return `❌ Erro ao gerar relatório: ${healthError.message}`;
  }

  // Montar relatório markdown
  let markdown = `# 📊 Relatório Semanal de Uso da IA - Alliar CRM\n\n`;
  markdown += `**Período:** Últimos 7 dias (${new Date().toLocaleDateString('pt-BR')})\n\n`;

  // Seção de Health do Sistema
  markdown += `## 🏥 Health do Sistema\n\n`;
  if (healthData) {
    markdown += `- **Total de requests:** ${healthData.total_7d}\n`;
    markdown += `- **Requests bem-sucedidos:** ${healthData.success_7d} (${Math.round(
      (healthData.success_7d / healthData.total_7d) * 100)
    }%)\n`;
    markdown += `- **Requests com erro:** ${healthData.error_7d} (${Math.round(
      (healthData.error_7d / healthData.total_7d) * 100)
    }%)\n`;
    markdown += `- **Total de tokens consumidos:** ${healthData.total_tokens_7d}\n`;
    markdown += `- **Tempo médio de resposta:** ${healthData.avg_response_time_7d}ms\n\n`;
  }

  // Seção por Task
  markdown += `## 📋 Uso por Task\n\n`;
  if (taskData && taskData.length > 0) {
    markdown += `| Task | Requests | Success Rate | Tokens | Avg Time (ms) | Performance |\n`;
    markdown += `|------|----------|--------------|--------|---------------|-------------|\n`;
    for (const task of taskData) {
      const performance = task.success_rate_pct >= 0.8
        ? "🟢 Excellent"
        : task.success_rate_pct >= 0.6
          ? "🟡 Good"
          : task.success_rate_pct >= 0.4
            ? "🟠 Fair"
            : "🔴 Needs Improvement";
      markdown += `| ${task.task} | ${task.total_requests} | ${task.success_rate_pct}% | ${task.total_tokens} | ${task.avg_execution_time_ms} | ${performance} |\n`;
    }
  } else {
    markdown += "Nenhum dado de task encontrado" + "\n";
  }
  markdown += "\n";

  // Seção por Tool
  markdown += "## 🛠️ Uso de Tools B2B\n\n";
  if (toolData && toolData.length > 0) {
    markdown += "| Tool | Total Uses | Success Rate | Avg Time (ms) | Tasks |\n";
    markdown += "|------|------------|--------------|---------------|-------|\n";
    for (const tool of toolData) {
      markdown += `| ${tool.tool_name} | ${tool.total_uses} | ${tool.success_rate_pct}% | ${tool.avg_execution_time_ms}ms | ${tool.used_by_tasks || 'N/A'} |\n`;
    }
  } else {
    markdown += "Nenhum dado de tool encontrado" + "\n";
  }
  markdown += "\n";

  // Seção Ranking de Success
  markdown += "## 📈 Ranking de Success por Task\n\n";
  if (rankingData && rankingData.length > 0) {
    markdown += "| Task | Success Rate | Requests | Performance Tier |\n";
    markdown += "|------|--------------|----------|-----------------|\n";
    for (const rank of rankingData) {
      markdown += `| ${rank.task} | ${rank.success_rate_pct}% | ${rank.total_requests} | ${rank.performance_tier} |\n`;
    }
  } else {
    markdown += "Nenhum dado de ranking encontrado" + "\n";
  }
  markdown += "\n";

  // Seção Custo Estimado
  markdown += "## 💰 Estimativa de Custo Mensal\n\n";
  if (costData && costData.length > 0) {
    markdown += "| Mês | Requests | Tokens | Custo Estimado | Erros |\n";
    markdown += "|-----|----------|--------|----------------|-------|\n";
    for (const cost of costData) {
      const formattedCost = cost.estimated_cost_usd !== null ? "$" + cost.estimated_cost_usd : "N/A";
      markdown += `| ${cost.month.toString().split('T')[0]} | ${cost.total_requests} | ${cost.total_tokens} | ${formattedCost} | ${cost.error_count} |\n`;
    }
    // Add total line
    const totalRequests = costData.reduce((sum, c) => sum + c.total_requests, 0);
    const totalTokens = costData.reduce((sum, c) => sum + c.total_tokens, 0);
    const totalErrors = costData.reduce((sum, c) => sum + c.error_count, 0);
    markdown += "| **TOTAL** | **" + totalRequests + "** | **" + totalTokens + "** | **—** | **" + totalErrors + "** |\n";
  } else {
    markdown += "Nenhum dado de custo encontrado" + "\n";
  }
  markdown += "\n";

  // Insights e Recomendações
  markdown += "## 💡 Insights e Recomendações\n\n";

  // Calcular insights baseados nos dados
  let insights = [];

  // Verificar tasks com baixo success rate
  const tasksNeedingImprovement = rankingData?.filter(
    (r) => r.success_rate_pct < 0.6 && r.total_requests >= 3
  ) || [];

  if (tasksNeedingImprovement.length > 0) {
    insights.push(
      "- **" + tasksNeedingImprovement.length + " task(s) precisam de otimization:** " +
        tasksNeedingImprovement
          .map((t) => "• " + t.task + " (" + t.success_rate_pct + "% success rate)")
          .join(", ")
    );
  }

  // Verificar tools com alta taxa de erro
  const toolsWithHighErrorRate = toolData?.filter(
    (t) => t.success_rate_pct < 0.7 && t.total_uses >= 10
  ) || [];

  if (toolsWithHighErrorRate.length > 0) {
    insights.push(
      "- **" + toolsWithHighErrorRate.length + " tool(s) com alta taxa de erro:** " +
        toolsWithHighErrorRate
          .map((t) => "• " + t.tool_name + " (" + t.success_rate_pct + "% success)")
          .join(", ")
    );
  }

  // Verificar custo
  if (costData && costData.length > 0) {
    const totalEstimated = costData.reduce(
      (sum, c) => sum + (Number(c.estimated_cost_usd) || 0),
      0
    );
    insights.push(
      "- **Custo estimado recente:** $" + totalEstimated.toFixed(2) + " nos últimos " + costData.length + " mês(es)"
    );
  }

  // Health geral
  if (healthData) {
    const successRate = Math.round((healthData.success_7d / healthData.total_7d) * 100);
    const smiley = successRate >= 80 ? "✅" : successRate >= 60 ? "⚠️" : "❌";
    insights.push("- **Taxa de sucesso geral (7 dias):** " + successRate + "% " + smiley);
  }

  if (insights.length > 0) {
    markdown += insights.join('\n');
  } else {
    markdown += `- IA operando dentro dos parâmetros esperados. Continue monitorando as métricas semanalmente.`;
  }

  markdown += `\n---\n*Relatório gerado automaticmente em ${new Date().toLocaleDateString('pt-BR')} via Alliar CRM Analytics*`;

// Retornar o relatório formatado
return markdown;
}

/**
 * Função helper para exportar relatório (para uso em automações/crons)
 * @param report - Relatório markdown gerado por gerarRelatorioSemanalIA
 * @param format - 'markdown' | 'text' | 'json'
 * @returns Objeto com o relatório no formato solicitado
 */
/** Função helper para exportar relatório (para uso em automações/crons)
 * @param report - Relatório markdown gerado por gerarRelatorioSemanalIA
 * @param format - 'markdown' | 'text' | 'json'
 * @returns Objeto com o relatório no formato solicitado
 */
export function formatarRelatorioParaExport(
  report: string,
  format: 'markdown' | 'text' | 'json' = 'markdown'
): string {
  if (format === 'json') {
    try {
      // Extrair linhas de insights e métricas principais para JSON
      const lines = report.split('\n');
      const jsonData: any = {
        generatedAt: new Date().toISOString(),
        format: 'summary',
      };

      // Procurar linhas de métricas chave
      for (const line of lines) {
        if (line.startsWith('- **') && line.endsWith('**')) {
          const match = line.match(/-\*\*(.+?)\*\*:?\s*(.+)/);
          if (match) {
            jsonData[match[1].toLowerCase().replace(/[^a-z0-9]/gi, '_')] = match[2];
          }
        }
      }
      return JSON.stringify(jsonData, null, 2);
    } catch {
      return report;
    }
  }
  return report;
}
