import { createFileRoute } from "@tanstack/react-router";
import { checkWebhookRateLimit, getClientIp } from "@/middleware/webhookSecurity";
import { logSecurityAudit } from "@/lib/security/audit.server";
import { ingestLeads, ingestPayloadSchema, resolveTenantApiKey } from "@/lib/lead-ingest.server";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function getBearer(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  return token || null;
}

export const Route = createFileRoute("/api/public/leads/ingest")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const ip = getClientIp(request);
          if (!(await checkWebhookRateLimit(`lead-ingest:${ip}`, 60, 60_000))) {
            void logSecurityAudit({ route: "/api/public/leads/ingest", action: "lead_ingest", outcome: "denied", reason: "rate_limit", ip });
            return json(429, { error: "Muitas requisi??es. Tente novamente em instantes." });
          }
          const contentLength = Number(request.headers.get("content-length") || 0);
          if (contentLength > 250_000) {
            return json(413, { error: "Payload muito grande (máx. 250KB)." });
          }

          const token = getBearer(request);
          if (!token) {
            void logSecurityAudit({ route: "/api/public/leads/ingest", action: "lead_ingest", outcome: "denied", reason: "missing_key", ip }); return json(401, { error: "Missing Bearer API key (alk_...)." });
          }

          const key = await resolveTenantApiKey(token);
          if (!key) {
            return json(401, { error: "API key inválida ou revogada." });
          }
          if (!key.scopes?.includes("leads:ingest")) {
            return json(403, { error: "API key sem permissão para leads:ingest." });
          }

          let raw: unknown;
          try {
            raw = await request.json();
          } catch {
            return json(400, { error: "JSON inválido." });
          }

          const parsed = ingestPayloadSchema.safeParse(raw);
          if (!parsed.success) {
            return json(400, {
              error: "Payload inválido.",
              details: parsed.error.issues.slice(0, 20).map((i) => ({
                path: i.path.join("."),
                message: i.message,
              })),
            });
          }

          const idempotencyKey = request.headers.get("idempotency-key")?.slice(0, 200) || null;
          const result = await ingestLeads({
            tenantId: key.tenant_id,
            userId: key.created_by,
            apiKeyId: key.id,
            payload: parsed.data,
            idempotencyKey,
            source: parsed.data.source || "api_ingest",
          });

          void logSecurityAudit({
            tenantId: key.tenant_id,
            actorKeyId: key.id,
            route: "/api/public/leads/ingest",
            action: "lead_ingest",
            outcome: result.idempotent ? "duplicate" : "ok",
            ip,
            meta: { received: result.received, accepted: result.accepted, merged: result.merged, rejected: result.rejected },
          });
          return json(result.idempotent ? 200 : 201, result);
        } catch (err) {
          console.error("[lead-ingest] erro:", err);
          return json(500, { error: "Falha interna ao ingerir leads." });
        }
      },
    },
  },
});
