import { z } from "zod";
import { b2bRequestContext } from "./b2b.server";
import {
  getScopedSourceIntelligence,
  listScopedB2BSources,
  setScopedB2BSourceScope,
  setScopedB2BSourceState,
} from "./b2b-sources.server";

const tenantSchema = z.object({ tenantId: z.string().uuid() });
const sourceIdSchema = z.enum([
  "osm", "google_maps", "receita", "brasil_api", "open_cnpj", "receitaws",
  "rfb_dados_abertos", "cep_api", "ibge", "site", "nominatim", "geoapify",
  "brave_search", "hunter", "apollo", "manual",
]);

const stateBodySchema = tenantSchema.extend({
  id: sourceIdSchema.optional(),
  sourceId: sourceIdSchema.optional(),
  enabled: z.boolean().optional(),
  authorized: z.boolean().optional(),
  scope: z.enum(["organization", "individual"]).optional(),
});

function errorStatus(message: string, err: unknown): number {
  if (message === "Unauthorized") return 401;
  if (err instanceof z.ZodError) return 400;
  if (message.startsWith("Somente") || message.startsWith("Acesso negado")) return 403;
  return 500;
}

export async function handleB2BSourcesApi(
  request: Request,
  action: "sources" | "source-state" | "source-intelligence"
): Promise<Response> {
  try {
    const context = await b2bRequestContext(request);
    const url = new URL(request.url);

    if (action === "sources") {
      const { tenantId } = tenantSchema.parse({ tenantId: url.searchParams.get("tenantId") });
      return Response.json(await listScopedB2BSources(context, tenantId));
    }

    if (action === "source-intelligence") {
      const { tenantId } = tenantSchema.parse({ tenantId: url.searchParams.get("tenantId") });
      return Response.json(await getScopedSourceIntelligence(context, tenantId));
    }

    const raw = await request.json();
    const parsed = stateBodySchema.parse(raw);

    if (parsed.scope) {
      return Response.json(await setScopedB2BSourceScope(context, parsed.tenantId, parsed.scope));
    }

    const targetSource = parsed.sourceId ?? parsed.id;
    if (!targetSource || parsed.enabled === undefined) {
      return Response.json(
        { error: "Informe sourceId/id e enabled, ou scope." },
        { status: 400 }
      );
    }

    const res = await setScopedB2BSourceState(context, parsed.tenantId, targetSource, {
      enabled: parsed.enabled,
      ...(parsed.authorized !== undefined ? { authorized: parsed.authorized } : {}),
    });
    return Response.json(res, { status: res.ok ? 200 : 400 });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Falha ao processar fontes B2B";
    return Response.json({ error: message }, { status: errorStatus(message, e) });
  }
}
