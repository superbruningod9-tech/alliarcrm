import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/b2b/source-intelligence')({
  server: {
    handlers: {
      GET: async ({ request }) =>
        (await import('@/lib/b2b-sources-api.server')).handleB2BSourcesApi(request, 'source-intelligence'),
    },
  },
});
