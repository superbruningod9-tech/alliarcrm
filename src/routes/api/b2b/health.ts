import { createFileRoute } from '@tanstack/react-router';
import { timingSafeStringEqual } from '@/middleware/webhookSecurity';

export const Route = createFileRoute('/api/b2b/health')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env['B2B_HEALTH_SECRET'];
        if (secret) {
          const provided = request.headers.get('x-b2b-health-secret') ?? '';
          if (!timingSafeStringEqual(provided, secret)) {
            return Response.json({ error: 'Unauthorized' }, { status: 401 });
          }
        } else {
          // Em produ??o, configure B2B_HEALTH_SECRET. Em dev, permitimos sem segredo mas limitamos resposta.
          if (process.env['NODE_ENV'] === 'production') {
            return Response.json({ status: 'degraded', error: 'Health endpoint not configured' }, { status: 503 });
          }
        }
        try {
          const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
          const sb = supabaseAdmin as any;
          const [queued, processing, failed] = await Promise.all([
            sb.from('b2b_jobs').select('id', { count: 'exact', head: true }).eq('status', 'queued'),
            sb.from('b2b_jobs').select('id', { count: 'exact', head: true }).eq('status', 'processing'),
            sb.from('b2b_jobs').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
          ]);
          return Response.json({
            status: 'ok',
            timestamp: new Date().toISOString(),
            queue: {
              queued: queued.count ?? 0,
              processing: processing.count ?? 0,
              failed: failed.count ?? 0,
            },
            asyncJobs: process.env['B2B_ASYNC_JOBS'] === '1',
          });
        } catch (e) {
          return Response.json(
            { status: 'degraded', error: e instanceof Error ? e.message : 'unknown' },
            { status: 503 }
          );
        }
      },
    },
  },
});
