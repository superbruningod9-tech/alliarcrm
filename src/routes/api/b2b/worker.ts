import { createFileRoute } from '@tanstack/react-router';
import { timingSafeEqual } from 'node:crypto';

function safeEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Worker de jobs B2B: chamar por cron autenticado com o header
 * `x-b2b-worker-secret` (env B2B_WORKER_SECRET). Só age quando B2B_ASYNC_JOBS=1.
 */
export const Route = createFileRoute('/api/b2b/worker')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env['B2B_WORKER_SECRET'];
        if (!secret) {
          return Response.json(
            { error: 'Worker não configurado (defina B2B_WORKER_SECRET).' },
            { status: 503 }
          );
        }
        const provided = request.headers.get('x-b2b-worker-secret') ?? '';
        if (!safeEqual(provided, secret)) {
          return Response.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const url = new URL(request.url);
        const requested = Number(url.searchParams.get('limit') ?? 5);
        const limit = Math.min(Math.max(Number.isFinite(requested) ? requested : 5, 1), 25);

        try {
          const { runB2BWorker } = await import('@/lib/b2b.server');
          return Response.json(await runB2BWorker(limit));
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Falha no worker B2B';
          return Response.json({ error: message }, { status: 500 });
        }
      },
    },
  },
});
