import React, { useState } from 'react';
import { supabase, isSupabaseFrontendConfigured } from '@/lib/supabase';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { ShieldCheck, AlertTriangle, Sparkles, UserCheck } from 'lucide-react';

const DEMO_ACCOUNTS = [
  {
    role: 'admin' as const,
    label: 'Demo Super Admin',
    email: 'demo.admin@hindustansawmill.in',
    password: 'DemoAdmin@123',
    subtitle: 'Full access: WhatsApp QR, Campaigns, Settings',
  },
  {
    role: 'agent' as const,
    label: 'Demo Support Agent',
    email: 'demo.agent@hindustansawmill.in',
    password: 'DemoAgent@123',
    subtitle: 'Live Inbox, Contacts, Templates',
  },
];

export function AuthPage() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState<'admin' | 'agent' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      if (mode === 'signin') {
        const { error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) throw err;
      } else {
        const { error: err } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName } },
        });
        if (err) throw err;
        setMessage('Account created. Check your email if confirmation is enabled, or sign in.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoSignIn = async (demo: (typeof DEMO_ACCOUNTS)[number]) => {
    if (!supabase) return;
    setDemoLoading(demo.role);
    setError(null);
    setMessage(null);
    setEmail(demo.email);
    setPassword(demo.password);

    try {
      // Ensure demo account exists & is confirmed in Supabase Auth
      await apiRequest('/auth/demo-provision', {
        method: 'POST',
        body: JSON.stringify({ role: demo.role }),
      });

      const { error: err } = await supabase.auth.signInWithPassword({
        email: demo.email,
        password: demo.password,
      });
      if (err) throw err;
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message}. Make sure the backend server is running (npm run dev:backend).`
          : 'Demo sign-in failed'
      );
    } finally {
      setDemoLoading(null);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAF9F6] px-4 py-8 dark:bg-stone-950">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-800 text-lg font-bold text-white shadow-md">
            HC
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Hindustan Connect
          </h1>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            Self-hosted WhatsApp Business CRM & Automation
          </p>
        </div>

        {!isSupabaseFrontendConfigured && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Supabase Environment Not Configured</p>
              <p className="mt-1">
                Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in{' '}
                <code>frontend/.env</code> to enable authentication.
              </p>
            </div>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>{mode === 'signin' ? 'Sign in to your workspace' : 'Create administrator account'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                    Full Name
                  </label>
                  <Input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Rajesh Sharma"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Work Email
                </label>
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@hindustansawmill.in"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Password
                </label>
                <Input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>

              {error && <p className="text-xs text-red-600">{error}</p>}
              {message && <p className="text-xs text-emerald-700">{message}</p>}

              <Button type="submit" className="w-full" disabled={loading || !isSupabaseFrontendConfigured}>
                {loading ? 'Please wait...' : mode === 'signin' ? 'Sign In' : 'Create Account'}
              </Button>
            </form>

            {/* Quick Demo Sign-In Section */}
            {mode === 'signin' && (
              <div className="mt-6 border-t border-stone-200 pt-4 dark:border-stone-800">
                <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-stone-600 dark:text-stone-400">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
                  <span>Quick Demo Sign-In</span>
                </div>
                <div className="space-y-2">
                  {DEMO_ACCOUNTS.map((demo) => (
                    <button
                      key={demo.role}
                      type="button"
                      disabled={!isSupabaseFrontendConfigured || demoLoading !== null}
                      onClick={() => handleDemoSignIn(demo)}
                      className="flex w-full items-center justify-between rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5 text-left transition-colors hover:border-emerald-700 hover:bg-emerald-50/50 disabled:opacity-50 dark:border-stone-800 dark:bg-stone-800/40 dark:hover:border-emerald-600"
                    >
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-900 dark:text-stone-100">
                          <UserCheck className="h-3.5 w-3.5 text-emerald-700" />
                          {demo.label}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-stone-500">
                          {demo.email} · <span className="font-mono">{demo.password}</span>
                        </p>
                        <p className="text-[10px] text-stone-400">{demo.subtitle}</p>
                      </div>
                      <span className="ml-2 shrink-0 rounded-lg bg-emerald-800 px-2.5 py-1 text-[11px] font-medium text-white">
                        {demoLoading === demo.role ? 'Signing in...' : 'Demo'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 text-center text-xs text-stone-500">
              {mode === 'signin' ? (
                <button onClick={() => setMode('signup')} className="hover:text-emerald-800 underline">
                  Need an account? Register
                </button>
              ) : (
                <button onClick={() => setMode('signin')} className="hover:text-emerald-800 underline">
                  Already have an account? Sign in
                </button>
              )}
            </div>
          </CardContent>
        </Card>

        <p className="flex items-center justify-center gap-1.5 text-xs text-stone-500">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
          Consent-first messaging · Default branding: Hindustan Saw Mill (Est. 1971)
        </p>
      </div>
    </div>
  );
}
