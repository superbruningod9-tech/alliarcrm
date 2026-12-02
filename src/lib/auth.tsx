import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

const Auth = createContext<{ user: User | null; ready: boolean }>({ user: null, ready: false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const router = useRouter();
  const query = useQueryClient();

  useEffect(() => {
    let alive = true;

    // Local storage read only: avoids network-induced auth flicker on refresh/navigation.
    void supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setUser(data.session?.user ?? null);
      setReady(true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive) return;

      if (event === 'SIGNED_OUT') {
        setUser(null);
        setReady(true);
        void query.cancelQueries().then(() => query.clear());
        void router.invalidate();
        return;
      }

      if (
        event === 'SIGNED_IN' ||
        event === 'USER_UPDATED' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'INITIAL_SESSION'
      ) {
        const next = session?.user ?? null;
        setUser((prev) => {
          if (prev?.id === next?.id && prev?.updated_at === next?.updated_at) return prev;
          return next;
        });
        setReady(true);

        if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
          // Scoped refresh: avoid global invalidation storms during tab navigation.
          if (next?.id) void query.invalidateQueries({ queryKey: ['tenants', next.id] });
          void router.invalidate();
        }
      }
    });

    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, [router, query]);

  return <Auth.Provider value={{ user, ready }}>{children}</Auth.Provider>;
}

export const useAuth = () => useContext(Auth);
