/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Server functions da Central de Integrações.
 *
 * Toda leitura/escrita passa por aqui: o cliente nunca acessa as tabelas
 * `integration_settings` / `integration_webhook_events` diretamente (RLS sem policy).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  clearTenantIntegrationSecret,
  countRecentEvents,
  getProviderEventSummaries,
  getTenantIntegration,
  getWebhookEvent,
  isEncryptionReady,
  listWebhookEvents,
  redactSecrets,
  saveTenantIntegration,
  type IntegrationProvider,
} from "./store.server";

const tenantInput = z.object({ tenantId: z.string().uuid() });
const GATEWAYS = ["kiwify", "hotmart", "asaas", "stripe", "mercadopago"] as const;

type Ctx = { supabase: any; userId: string };

async function assertMember(ctx: Ctx, tenantId: string) {
  const { data, error } = await ctx.supabase.rpc("is_member", { t: tenantId });
  if (error || !data) throw new Error("Sem acesso a esta empresa");
}

async function assertAdmin(ctx: Ctx, tenantId: string) {
  const { data, error } = await ctx.supabase.rpc("is_tenant_admin", { t: tenantId });
  if (error || !data) throw new Error("Somente administradores podem alterar integrações");
}

export const getIntegrationsOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => tenantInput.parse(input))
  .handler(async ({ data, context }) => {
    await assertMember(context as Ctx, data.tenantId);

    const [gateways, meta, payments, events, providerSummaries, drive] = await Promise.all([
      Promise.all(
        GATEWAYS.map(async (provider) => {
          const integration = await getTenantIntegration(data.tenantId, provider).catch(() => null);
          const config = (integration?.config ?? {}) as Record<string, any>;
          return {
            id: provider,
            configured: Boolean(integration?.secret),
            secretHint: integration?.secretHint ?? null,
            lastTestedAt:
              typeof config["lastTestedAt"] === "string" ? config["lastTestedAt"] : null,
            lastTestOk: typeof config["lastTestOk"] === "boolean" ? config["lastTestOk"] : null,
            config: {},
          };
        }),
      ),
      getTenantIntegration(data.tenantId, "meta_ads").catch(() => null),
      getTenantIntegration(data.tenantId, "payments").catch(() => null),
      countRecentEvents(data.tenantId, 24).catch(() => ({ total: 0, errors: 0, lastAt: null })),
      getProviderEventSummaries(data.tenantId, 24 * 7).catch(() => []),
      (async () => {
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const db = supabaseAdmin as any;
          const [personal, company] = await Promise.all([
            db
              .from("app_user_connections")
              .select("account_email")
              .eq("owner_kind", "user")
              .eq("owner_id", (context as Ctx).userId)
              .eq("connector_id", "google_drive")
              .maybeSingle(),
            db
              .from("app_user_connections")
              .select("account_email")
              .eq("owner_kind", "tenant")
              .eq("owner_id", data.tenantId)
              .eq("connector_id", "google_drive")
              .maybeSingle(),
          ]);
          return {
            personal: personal.data?.account_email
              ? { email: personal.data.account_email as string }
              : personal.data
                ? { email: null }
                : null,
            operational: company.data?.account_email
              ? { email: company.data.account_email as string }
              : company.data
                ? { email: null }
                : null,
            configured: Boolean(
              process.env["GOOGLE_DRIVE_APP_USER_CONNECTOR_CLIENT_API_KEY"] &&
              process.env["LOVABLE_API_KEY"] &&
              process.env["APP_USER_CONNECTION_KEY_SECRET"],
            ),
          };
        } catch {
          return { personal: null, operational: null, configured: false };
        }
      })(),
    ]);
    const metaConfig = (meta?.config ?? {}) as Record<string, any>;
    const paymentConfig = (payments?.config ?? {}) as Record<string, any>;

    return {
      gateways,
      meta: {
        appSecretConfigured: Boolean(process.env["META_APP_SECRET"]),
        verifyTokenConfigured: Boolean(process.env["META_VERIFY_TOKEN"]),
        pageAccessTokenConfigured: Boolean(process.env["META_PAGE_ACCESS_TOKEN"]),
        pageIds: Array.isArray(metaConfig["pageIds"]) ? (metaConfig["pageIds"] as string[]) : [],
        configured: Boolean(process.env["META_APP_SECRET"] && process.env["META_VERIFY_TOKEN"]),
        lastTestedAt:
          typeof metaConfig["lastTestedAt"] === "string" ? metaConfig["lastTestedAt"] : null,
        lastTestOk: typeof metaConfig["lastTestOk"] === "boolean" ? metaConfig["lastTestOk"] : null,
      },
      payments: {
        autoMoveToGanho: paymentConfig["autoMoveToGanho"] !== false,
        autoOpenPortalProject: paymentConfig["autoOpenPortalProject"] !== false,
        autoSendPortalMagicLink: paymentConfig["autoSendPortalMagicLink"] !== false,
      },
      whatsapp: {
        configuredFromEnv: Boolean(
          process.env["WHATSAPP_API_KEY"] && process.env["LOVABLE_API_KEY"],
        ),
      },
      googleAds: {
        implemented: false,
        requires: [
          "Developer token aprovado no Google Ads",
          "Conta MCC vinculada",
          "OAuth com escopo adwords",
        ],
      },
      drive: {
        personal: drive.personal,
        operational: drive.operational,
        configured: drive.configured,
      },
      encryptionReady: isEncryptionReady(),
      events24h: events,
      providerSummaries,
    };
  });

export const saveGatewaySecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    tenantInput
      .extend({
        provider: z.enum(GATEWAYS),
        secret: z.string().trim().min(8).max(500),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context as Ctx, data.tenantId);
    await saveTenantIntegration({
      tenantId: data.tenantId,
      provider: data.provider as IntegrationProvider,
      secret: data.secret,
      updatedBy: (context as Ctx).userId,
    });
    return { ok: true, hint: data.secret.slice(-4) };
  });

export const clearGatewaySecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    tenantInput.extend({ provider: z.enum(GATEWAYS) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context as Ctx, data.tenantId);
    await clearTenantIntegrationSecret(
      data.tenantId,
      data.provider as IntegrationProvider,
      (context as Ctx).userId,
    );
    return { ok: true };
  });

export const savePaymentFlags = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    tenantInput
      .extend({
        autoMoveToGanho: z.boolean(),
        autoOpenPortalProject: z.boolean(),
        autoSendPortalMagicLink: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context as Ctx, data.tenantId);
    await saveTenantIntegration({
      tenantId: data.tenantId,
      provider: "payments",
      config: {
        autoMoveToGanho: data.autoMoveToGanho,
        autoOpenPortalProject: data.autoOpenPortalProject,
        autoSendPortalMagicLink: data.autoSendPortalMagicLink,
      },
      updatedBy: (context as Ctx).userId,
    });
    return { ok: true };
  });

export const saveMetaPageIds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    tenantInput.extend({ pageIds: z.array(z.string().trim().min(3).max(80)).max(20) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context as Ctx, data.tenantId);
    await saveTenantIntegration({
      tenantId: data.tenantId,
      provider: "meta_ads",
      config: { pageIds: data.pageIds },
      updatedBy: (context as Ctx).userId,
    });
    return { ok: true };
  });

export const listIntegrationEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    tenantInput
      .extend({
        provider: z.string().max(40).optional(),
        status: z.enum(["received", "processed", "ignored", "error", "duplicate"]).optional(),
        search: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertMember(context as Ctx, data.tenantId);
    return listWebhookEvents(data);
  });

export const getIntegrationEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    tenantInput.extend({ eventId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertMember(context as Ctx, data.tenantId);
    const event = await getWebhookEvent(data.tenantId, data.eventId);
    if (!event) throw new Error("Evento não encontrado");
    return { ...event, payload: redactSecrets(event.payload) };
  });

const testInput = z.object({
  tenantId: z.string().uuid(),
  provider: z.enum(["kiwify", "hotmart", "asaas", "stripe", "mercadopago", "meta_ads"]),
});

/**
 * Teste seguro de conexão/configuração. Não cria cobranças, não envia mensagens
 * e não aprova transações. Apenas valida configuração local e, quando possível,
 * faz uma leitura read-only no provedor.
 */
export const testIntegrationConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => testInput.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as Ctx, data.tenantId);
    const now = new Date().toISOString();

    if (data.provider === "meta_ads") {
      const integration = await getTenantIntegration(data.tenantId, "meta_ads").catch(() => null);
      const config = (integration?.config ?? {}) as Record<string, any>;
      const pageIds = Array.isArray(config["pageIds"]) ? (config["pageIds"] as string[]) : [];
      const checks = {
        appSecret: Boolean(process.env["META_APP_SECRET"]),
        verifyToken: Boolean(process.env["META_VERIFY_TOKEN"]),
        pageAccessToken: Boolean(process.env["META_PAGE_ACCESS_TOKEN"]),
        pageIds: pageIds.length > 0,
      };
      let ok = checks.appSecret && checks.verifyToken && checks.pageIds;
      let message = ok
        ? "Configuração base da Meta presente. Webhook pronto para validação da Meta."
        : "Configuração incompleta da Meta.";

      if (checks.pageAccessToken && pageIds.length > 0) {
        try {
          const pageId = encodeURIComponent(pageIds[0]!);
          const token = encodeURIComponent(process.env["META_PAGE_ACCESS_TOKEN"]!);
          const res = await fetch(
            `https://graph.facebook.com/v21.0/${pageId}?fields=id,name&access_token=${token}`,
          );
          const body = (await res.json().catch(() => ({}))) as any;
          if (res.ok && body?.id) {
            ok = true;
            message = `Token válido para a página ${body.name ?? body.id}.`;
          } else {
            ok = false;
            message = `Falha ao validar token/página: ${body?.error?.message ?? res.status}`;
          }
        } catch (error) {
          ok = false;
          message = error instanceof Error ? error.message : "Falha ao consultar Graph API";
        }
      } else if (ok) {
        message += " Para ler campos do lead, configure META_PAGE_ACCESS_TOKEN.";
      }

      await saveTenantIntegration({
        tenantId: data.tenantId,
        provider: "meta_ads",
        config: { ...config, lastTestedAt: now, lastTestOk: ok },
        updatedBy: (context as Ctx).userId,
      });
      return { ok, message, checks, testedAt: now };
    }

    // Gateways de pagamento: validação segura local (sem criar cobrança).
    const provider = data.provider as IntegrationProvider;
    const integration = await getTenantIntegration(data.tenantId, provider).catch(() => null);
    const config = (integration?.config ?? {}) as Record<string, any>;
    const checks = {
      encryptionReady: isEncryptionReady(),
      secretConfigured: Boolean(integration?.secret),
    };
    const ok = checks.encryptionReady && checks.secretConfigured;
    const message = !checks.encryptionReady
      ? "INTEGRATION_ENCRYPTION_SECRET ausente ou inválido no servidor."
      : !checks.secretConfigured
        ? "Segredo do gateway não configurado para este tenant."
        : "Configuração local válida. Use o modo teste/sandbox do provedor para enviar um evento real à URL de webhook.";

    await saveTenantIntegration({
      tenantId: data.tenantId,
      provider,
      config: { ...config, lastTestedAt: now, lastTestOk: ok },
      updatedBy: (context as Ctx).userId,
    });
    return { ok, message, checks, testedAt: now };
  });
