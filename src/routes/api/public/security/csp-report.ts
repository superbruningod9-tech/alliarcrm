import { createFileRoute } from "@tanstack/react-router";
import { checkWebhookRateLimit, getClientIp, readRawBodyWithLimit } from "@/middleware/webhookSecurity";
import { logSecurityAudit } from "@/lib/security/audit.server";

export const Route = createFileRoute("/api/public/security/csp-report")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ip = getClientIp(request);
        if (!(await checkWebhookRateLimit(`csp-report:${ip}`, 30, 60_000))) {
          return new Response(null, { status: 429 });
        }
        const raw = await readRawBodyWithLimit(request, 16_384);
        if (!raw.ok) return new Response(null, { status: 413 });
        try {
          const body = JSON.parse(raw.text);
          const report = body?.["csp-report"] ?? body;
          void logSecurityAudit({
            route: "/api/public/security/csp-report",
            action: "csp_report",
            outcome: "ok",
            ip,
            meta: {
              violatedDirective: String(report?.["violated-directive"] || report?.violatedDirective || "").slice(0, 200),
              blockedUri: String(report?.["blocked-uri"] || report?.blockedURL || "").slice(0, 300),
              documentUri: String(report?.["document-uri"] || report?.documentURL || "").slice(0, 300),
            },
          });
        } catch {
          // ignore malformed reports
        }
        return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
      },
    },
  },
});
