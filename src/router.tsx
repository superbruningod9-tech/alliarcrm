import { QueryClient } from '@tanstack/react-query';
import { createRouter } from '@tanstack/react-router';
import { routeTree } from './routeTree.gen';

function Pending() {
  return (
    <div className="p-6 animate-pulse" aria-busy="true" aria-live="polite">
      <div className="h-6 w-40 rounded-lg bg-muted/60 mb-4" />
      <div className="h-4 w-72 max-w-full rounded-lg bg-muted/40 mb-2" />
      <div className="h-4 w-56 max-w-full rounded-lg bg-muted/40" />
    </div>
  );
}

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 15 * 60_000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadDelay: 30,
    defaultPreloadStaleTime: 30_000,
    defaultPendingMs: 80,
    defaultPendingMinMs: 120,
    defaultPendingComponent: Pending,
  });

  return router;
};
