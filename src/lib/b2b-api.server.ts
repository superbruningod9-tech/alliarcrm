import { z } from 'zod';
import { checkWebhookRateLimit, getClientIp } from '@/middleware/webhookSecurity';
import { logSecurityAudit } from '@/lib/security/audit.server';
import { b2bRequestContext, enrichB2B, enrichInput, jobsInput, listB2BJobs, metricB2B, tenantInput } from './b2b.server';
import { authenticateB2BApiKey } from './b2b-api-keys.server';

function safeErrorMessage(e: unknown, status: number): string {
  if (status >= 500) return 'Falha interna no servi?o B2B';
  if (e instanceof z.ZodError) return 'Payload inv?lido';
  if (e instanceof Error) return e.message.slice(0, 200);
  return 'Erro na requisi??o';
}

export async function handleB2BApi(request: Request, action: 'enrich' | 'jobs' | 'metrics') {
  const ip = getClientIp(request);
  const apiKey = request.headers.get('x-b2b-api-key')?.slice(0, 24) || 'anon';
  if (!(await checkWebhookRateLimit(`b2b:${action}:${ip}:${apiKey}`, 60, 60_000))) {
    void logSecurityAudit({ route: `/api/public/b2b/${action}`, action: `b2b_${action}`, outcome: "denied", reason: "rate_limit", ip });
    return Response.json({ error: 'Too many requests' }, { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } });
  }

  try {
    let context;
    try {
      context = await b2bRequestContext(request);
    } catch {
      context = await authenticateB2BApiKey(request);
      if (!context) { void logSecurityAudit({ route: `/api/public/b2b/${action}`, action: `b2b_${action}`, outcome: 'denied', reason: 'unauthorized', ip }); throw Error('Unauthorized'); }
    }
    const url = new URL(request.url);
    if (action === 'enrich') {
      if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405 });
      const length = Number(request.headers.get('content-length') ?? 0);
      if (Number.isFinite(length) && length > 10_000) return Response.json({ error: 'Lote muito grande' }, { status: 413 });
      const raw = await request.text();
      if (raw.length > 10_000) return Response.json({ error: 'Lote muito grande' }, { status: 413 });
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return Response.json({ error: 'JSON inv?lido' }, { status: 400 }); }
      const input = enrichInput.parse(body);
      return Response.json(await enrichB2B(context, input), { headers: { 'Cache-Control': 'no-store' } });
    }
    const tenantId = url.searchParams.get('tenantId');
    if (action === 'metrics') {
      const input = tenantInput.parse({ tenantId });
      return Response.json(await metricB2B(context, input.tenantId), { headers: { 'Cache-Control': 'no-store' } });
    }
    const input = jobsInput.parse({ tenantId, page: Number(url.searchParams.get('page') ?? 1), size: Number(url.searchParams.get('size') ?? 10) });
    return Response.json(await listB2BJobs(context, input), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    const rawMessage = e instanceof Error ? e.message : 'Falha B2B';
    const status = rawMessage === 'Unauthorized' ? 401
      : e instanceof z.ZodError ? 400
      : rawMessage.startsWith('Somente') ? 403
      : rawMessage.startsWith('Conecte') ? 409
      : 500;
    if (status >= 500) console.error('[b2b-api]', e);
    return Response.json({ error: safeErrorMessage(e, status) }, { status, headers: { 'Cache-Control': 'no-store' } });
  }
}
