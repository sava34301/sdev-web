import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

export interface AccountProfile {
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  website: string | null;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
  profile: AccountProfile | null;
  username: string | null;
  refreshIdentity: () => Promise<void>;
  signOut: (scope?: 'local' | 'global') => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useStandaloneAuth(enabled = true): AuthContextValue {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [username, setUsername] = useState<string | null>(null);

  const loadIdentity = useCallback(async (u: User | null) => {
    if (!u) {
      setProfile(null);
      setUsername(null);
      return;
    }
    try {
      const [{ data: prof }, { data: handleRow }] = await Promise.all([
        supabase.from('profiles').select('display_name, avatar_url, bio, website').eq('user_id', u.id).maybeSingle(),
        supabase.from('usernames').select('username').eq('user_id', u.id).maybeSingle(),
      ]);

      if (prof) {
        setProfile(prof);
      } else {
        const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
        const fallbackProfile: AccountProfile = {
          display_name: (typeof meta.display_name === 'string' && meta.display_name) || (typeof meta.full_name === 'string' && meta.full_name) || null,
          avatar_url: typeof meta.avatar_url === 'string' ? meta.avatar_url : null,
          bio: null,
          website: null,
        };
        setProfile(fallbackProfile);
        // Best-effort ensure profile row exists for OAuth / new accounts
        await supabase.from('profiles').upsert(
          { user_id: u.id, ...fallbackProfile },
          { onConflict: 'user_id' },
        );
      }

      if (handleRow?.username) {
        setUsername(handleRow.username);
      } else {
        const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
        const seed =
          (typeof meta.username === 'string' && meta.username) ||
          (u.email ? u.email.split('@')[0] : '');
        if (seed) {
          const { data: claimed } = await supabase.rpc('claim_username', { _user_id: u.id, _seed: seed });
          if (typeof claimed === 'string' && claimed) {
            setUsername(claimed);
          }
        }
      }
    } catch {
      /* offline or unauthenticated edge: degrade gracefully */
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, sess) => {
      setSession(sess);
      const nextUser = sess?.user ?? null;
      if (_event === 'SIGNED_IN' && nextUser) {
        // Counts a new free account (email, magic link or Google) once, only when consent allows.
        void import('@/lib/ad-conversions').then((m) => m.reportSignup(nextUser)).catch(() => {});
      }
      setUser(nextUser);
      void loadIdentity(nextUser);
    });

    supabase.auth.getSession().then(({ data: { session: sess } }) => {
      setSession(sess);
      const nextUser = sess?.user ?? null;
      setUser(nextUser);
      setLoading(false);
      void loadIdentity(nextUser);
    });

    return () => subscription.unsubscribe();
  }, [enabled, loadIdentity]);

  const refreshIdentity = useCallback(async () => {
    await loadIdentity(user);
  }, [loadIdentity, user]);

  const signOut = useCallback(async (scope: 'local' | 'global' = 'local') => {
    await supabase.auth.signOut({ scope });
    setProfile(null);
    setUsername(null);
    try {
      const { clearInviteAccess } = await import('@/lib/inviteCode');
      clearInviteAccess();
    } catch (error) {
      console.error('Failed to clear invite access during sign out:', error);
    }
  }, []);

  return useMemo(
    () => ({ session, user, loading, profile, username, refreshIdentity, signOut }),
    [session, user, loading, profile, username, refreshIdentity, signOut],
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const value = useStandaloneAuth();
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext(): AuthContextValue | null {
  return useContext(AuthContext);
}
