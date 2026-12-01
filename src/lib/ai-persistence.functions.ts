import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { loadAiLimits, loadMonthTokenUsage } from "./ai-usage.server";

const tenant = z.object({ tenantId: z.string().uuid() });

async function assertMember(sb: any, tenantId: string, userId: string): Promise<void> {
  const { data } = await sb.rpc("is_member", { t: tenantId });
  if (!data) throw new Error("Sem acesso a esta organização.");
  void userId;
}

export const getAiLimitsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => tenant.parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const userId = String(context.userId);
    await assertMember(sb, data.tenantId, userId);
    const limits = await loadAiLimits(sb, data.tenantId, userId);
    const used = await loadMonthTokenUsage(sb, data.tenantId, userId);
    const { data: rows, error } = await sb
      .from("ai_usage_logs")
      .select("provider, model, feature, is_paid, total_tokens, token_estimate, estimated_cost_usd, status, created_at")
      .eq("tenant_id", data.tenantId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);
    return {
      monthlyTokenLimit: limits.monthlyTokenLimit,
      allowPaid: limits.allowPaid,
      persistenceReady: limits.persistenceReady && !error,
      usedThisMonth: used,
      recent: (rows ?? []) as Array<{
        provider: string;
        model: string;
        feature: string;
        is_paid: boolean;
        total_tokens: number;
        token_estimate: boolean;
        estimated_cost_usd: number | null;
        status: string;
        created_at: string;
      }>,
    };
  });

export const saveAiLimitsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    tenant
      .extend({
        monthlyTokenLimit: z.number().int().min(0).max(10_000_000),
        allowPaid: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const userId = String(context.userId);
    await assertMember(sb, data.tenantId, userId);
    const { error } = await sb.from("ai_usage_limits").upsert({
      tenant_id: data.tenantId,
      user_id: userId,
      monthly_token_limit: data.monthlyTokenLimit,
      allow_paid: data.allowPaid,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.code === "42P01" ? "Contabilização de IA ainda não foi migrada no banco." : error.message);
    return { ok: true };
  });

export const saveTrainingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    tenant
      .extend({
        scenarioId: z.string().max(80),
        difficulty: z.string().max(20),
        sellerMessages: z.array(z.string().max(2000)).max(40).default([]),
        evaluation: z.string().max(8000).default(""),
        score: z.number().int().min(0).max(100).nullable().default(null),
        strengths: z.string().max(4000).nullable().default(null),
        improvements: z.string().max(4000).nullable().default(null),
        recommendations: z.string().max(4000).nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const userId = String(context.userId);
    await assertMember(sb, data.tenantId, userId);
    const { data: inserted, error } = await sb
      .from("ai_training_sessions")
      .insert({
        tenant_id: data.tenantId,
        user_id: userId,
        scenario_id: data.scenarioId,
        difficulty: data.difficulty,
        seller_messages: data.sellerMessages,
        evaluation: data.evaluation,
        score: data.score,
        strengths: data.strengths,
        improvements: data.improvements,
        recommendations: data.recommendations,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.code === "42P01" ? "Histórico de treinos ainda não foi migrado no banco." : error.message);
    return { ok: true, id: String(inserted.id) };
  });

export const listTrainingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => tenant.parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const userId = String(context.userId);
    await assertMember(sb, data.tenantId, userId);
    const { data: rows, error } = await sb
      .from("ai_training_sessions")
      .select("id, scenario_id, difficulty, score, evaluation, strengths, improvements, recommendations, created_at")
      .eq("tenant_id", data.tenantId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error("Não foi possível carregar o histórico de treinos.");
    return {
      sessions: (rows ?? []) as Array<{
        id: string;
        scenario_id: string;
        difficulty: string;
        score: number | null;
        evaluation: string;
        strengths: string | null;
        improvements: string | null;
        recommendations: string | null;
        created_at: string;
      }>,
    };
  });

export const ignoreAlertFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    tenant.extend({ alertId: z.string().max(300), reason: z.string().max(300).nullable().default(null) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const userId = String(context.userId);
    await assertMember(sb, data.tenantId, userId);
    const { error } = await sb.from("ai_ignored_alerts").upsert(
      {
        tenant_id: data.tenantId,
        user_id: userId,
        alert_id: data.alertId,
        reason: data.reason,
        active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "tenant_id,user_id,alert_id" },
    );
    if (error) throw new Error("Não foi possível salvar o alerta ignorado.");
    return { ok: true };
  });

export const reactivateAlertFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => tenant.extend({ alertId: z.string().max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const userId = String(context.userId);
    await assertMember(sb, data.tenantId, userId);
    const { error } = await sb
      .from("ai_ignored_alerts")
      .update({ active: false, updated_at: new Date().toISOString() })
      .eq("tenant_id", data.tenantId)
      .eq("user_id", userId)
      .eq("alert_id", data.alertId);
    if (error) throw new Error("Não foi possível reativar o alerta.");
    return { ok: true };
  });

export const listIgnoredFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => tenant.parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const userId = String(context.userId);
    await assertMember(sb, data.tenantId, userId);
    const { data: rows, error } = await sb
      .from("ai_ignored_alerts")
      .select("alert_id, reason, active, created_at, updated_at")
      .eq("tenant_id", data.tenantId)
      .eq("user_id", userId)
      .eq("active", true)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error("Não foi possível carregar alertas ignorados.");
    return {
      ignored: (rows ?? []) as Array<{ alert_id: string; reason: string | null; active: boolean; created_at: string; updated_at: string }>,
    };
  });
