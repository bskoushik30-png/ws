import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase, isSupabaseFrontendConfigured } from '@/lib/supabase';
import { apiRequest } from '@/lib/api';

export interface OrganizationMembership {
  id: string;
  organization_id: string;
  organizations: {
    id: string;
    name: string;
    slug: string;
    industry: string;
    established_year: number;
    emergency_stop: boolean;
  };
  roles: {
    id: string;
    name: string;
    permissions: Array<{ permission_key: string }>;
  };
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  memberships: OrganizationMembership[];
  activeOrg: OrganizationMembership | null;
  setActiveOrgId: (orgId: string) => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  isConfigured: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [memberships, setMemberships] = useState<OrganizationMembership[]>([]);
  const [activeOrgId, setActiveOrgIdState] = useState<string | null>(() =>
    localStorage.getItem('hc_organization_id')
  );

  const setActiveOrgId = useCallback((orgId: string) => {
    localStorage.setItem('hc_organization_id', orgId);
    setActiveOrgIdState(orgId);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!supabase) return;
    try {
      const me = await apiRequest<{ organizations: OrganizationMembership[] }>('/auth/me');
      if (me.organizations.length === 0) {
        const boot = await apiRequest<{ organizationId: string }>('/auth/bootstrap', {
          method: 'POST',
          body: JSON.stringify({ businessName: 'Hindustan Saw Mill', address: 'Mysuru, Karnataka' }),
        });
        setActiveOrgId(boot.organizationId);
        const meRetry = await apiRequest<{ organizations: OrganizationMembership[] }>('/auth/me');
        setMemberships(meRetry.organizations);
      } else {
        setMemberships(me.organizations);
        if (!activeOrgId || !me.organizations.some((m) => m.organization_id === activeOrgId)) {
          setActiveOrgId(me.organizations[0].organization_id);
        }
      }
    } catch (err) {
      console.error('[Auth] Failed to load profile:', err);
    }
  }, [activeOrgId, setActiveOrgId]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user) {
        refreshProfile().finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        refreshProfile();
      } else {
        setMemberships([]);
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [refreshProfile]);

  const signOut = async () => {
    if (supabase) await supabase.auth.signOut();
    localStorage.removeItem('hc_organization_id');
    setMemberships([]);
    setActiveOrgIdState(null);
  };

  const activeOrg =
    memberships.find((m) => m.organization_id === activeOrgId) ?? memberships[0] ?? null;

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        memberships,
        activeOrg,
        setActiveOrgId,
        refreshProfile,
        signOut,
        isConfigured: isSupabaseFrontendConfigured,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
