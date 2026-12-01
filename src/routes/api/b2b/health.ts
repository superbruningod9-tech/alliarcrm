import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/b2b/health')({
  server: {
    handlers: {
      GET: async () => {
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
            cacheDays: Number(process.env['B2B_ENRICHMENT_CACHE_DAYS'] ?? 30),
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
