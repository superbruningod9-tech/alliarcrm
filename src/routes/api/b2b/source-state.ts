import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/b2b/source-state')({
  server: {
    handlers: {
      POST: async ({ request }) =>
        (await import('@/lib/b2b-sources-api.server')).handleB2BSourcesApi(request, 'source-state'),
    },
  },
});
