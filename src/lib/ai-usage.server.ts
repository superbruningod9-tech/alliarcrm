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
