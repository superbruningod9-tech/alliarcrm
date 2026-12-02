import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { supabase } from '@/integrations/supabase/client';
import { AppProvider } from '@/lib/store';
import { Shell } from '@/components/alliar/Shell';

export const Route = createFileRoute('/_authenticated')({
  ssr: false,
  beforeLoad: async () => {
    // Local session read only. Network/transient errors must not bounce a valid session to /auth.
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw redirect({ to: '/auth' });
  },
  component: () => (
    <AppProvider>
      <Shell>
        <Outlet />
      </Shell>
    </AppProvider>
  ),
});
