import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Eye, EyeOff, KeyRound, Loader2, Mail, ShieldCheck, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SdevCode } from '@/components/home/SdevCode';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { supabase } from '@/integrations/supabase/client';
import { lovable } from '@/integrations/lovable';
import { createLovableAuth } from '@lovable.dev/cloud-auth-js';
import { googleCloudBrokerUrl, googleConfigurationError, googleReturnUrl, usesSelfHostedGoogle } from '@/lib/google-sign-in';
import { useAuth } from '@/hooks/useAuth';
import { hasInviteAccess, redeemInviteCode, verifyInviteAccess } from '@/lib/inviteCode';
import { isLaunched } from '@/lib/launchGate';
import { buildAvatarDataUri, passwordStrength, validateHandleFormat } from '@/lib/avatar';

const SYNC_SAMPLE = `#!sdev v2
# Publish & import under your @handle
use "@yourname/mathkit@1.0.0"

set answer to clamp(128, 0, 100)
say "Synced everywhere: " + str(answer)`;

type HandleCheckState = 'idle' | 'checking' | 'available' | 'taken' | 'invalid';

export default function Auth() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading: authLoading, refreshIdentity } = useAuth();

  const [tab, setTab] = useState<'signin' | 'signup' | 'magic'>(() => {
    const m = searchParams.get('tab');
    return m === 'signup' || m === 'magic' ? m : 'signin';
  });
  const [recoveryMode, setRecoveryMode] = useState(() => searchParams.get('mode') === 'recovery');
  const [forgotMode, setForgotMode] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [handleStatus, setHandleStatus] = useState<HandleCheckState>('idle');
  const [handleHint, setHandleHint] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [inviteUnlocked, setInviteUnlocked] = useState(() => hasInviteAccess());
  const [magicSent, setMagicSent] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const signupAllowed = isLaunched() || inviteUnlocked;
  const rawNext = searchParams.get('next') || '';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/account';

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!authLoading && user && !recoveryMode) {
      navigate(next);
    }
  }, [user, authLoading, recoveryMode, navigate, next]);

  // Real-time debounced @handle availability check
  useEffect(() => {
    if (!handle.trim()) {
      setHandleStatus('idle');
      setHandleHint('');
      return;
    }
    const v = validateHandleFormat(handle);
    if (!v.valid) {
      setHandleStatus('invalid');
      setHandleHint(v.reason || 'Invalid handle');
      return;
    }
    setHandleStatus('checking');
    const timer = setTimeout(async () => {
      try {
        const { data } = await supabase.from('usernames').select('user_id').eq('username', v.normalized).maybeSingle();
        if (data) {
          setHandleStatus('taken');
          setHandleHint(`@${v.normalized} is already claimed.`);
        } else {
          setHandleStatus('available');
          setHandleHint(`@${v.normalized} is available!`);
        }
      } catch {
        setHandleStatus('idle');
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [handle]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success('Welcome back!');
    navigate(next);
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateHandleFormat(handle);
    if (!check.valid) {
      return toast.error(check.reason || 'Pick a valid username.');
    }
    const wanted = check.normalized;
    setBusy(true);
    if (!isLaunched()) {
      const valid = await verifyInviteAccess();
      if (!valid) {
        setBusy(false);
        return toast.error('Your invite code is no longer valid. Please enter an active invite code.');
      }
    }
    const { data: taken } = await supabase.from('usernames').select('user_id').eq('username', wanted).maybeSingle();
    if (taken) {
      setBusy(false);
      return toast.error(`@${wanted} is taken.`);
    }

    const avatar = buildAvatarDataUri(displayName || wanted, 'ink-lime');
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: `${window.location.origin}${next}`,
        data: { username: wanted, display_name: displayName.trim() || wanted, avatar_url: avatar },
      },
    });
    if (error) {
      setBusy(false);
      return toast.error(error.message);
    }

    if (data.session && data.user) {
      await Promise.all([
        supabase.from('usernames').upsert({ user_id: data.user.id, username: wanted }, { onConflict: 'user_id' }),
        supabase.from('profiles').upsert(
          {
            user_id: data.user.id,
            display_name: displayName.trim() || wanted,
            avatar_url: avatar,
          },
          { onConflict: 'user_id' },
        ),
      ]);
      await refreshIdentity();
      setBusy(false);
      toast.success(`Welcome to sdev, @${wanted}!`);
      navigate(next);
      return;
    }

    setBusy(false);
    toast.success('Account created! Check your email to confirm, or sign in directly.');
    setTab('signin');
  };

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        emailRedirectTo: `${window.location.origin}${next}`,
      },
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    setMagicSent(true);
    toast.success('Sign-in link sent to your inbox!');
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return toast.error('Enter your account email first.');
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth?mode=recovery`,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    setResetSent(true);
    toast.success('Password reset instructions sent!');
  };

  const handleCompleteRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) return toast.error('Choose a password of at least 6 characters.');
    if (password !== confirmPassword) return toast.error('Passwords do not match.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return toast.error(error.message);
    setRecoveryMode(false);
    toast.success('Password updated! Redirecting to your account…');
    navigate('/account');
  };

  const handleGoogleOAuth = async () => {
    setBusy(true);
    try {
      const configurationError = googleConfigurationError(window.location.hostname, import.meta.env.VITE_SUPABASE_URL);
      if (configurationError) throw new Error(configurationError);
      const redirect = googleReturnUrl(window.location.origin, next);
      if (usesSelfHostedGoogle(window.location.hostname, import.meta.env.VITE_SUPABASE_URL)) {
        // This deployment has its own configured GoTrue, not the Cloud broker.
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google', options: { redirectTo: redirect },
        });
        if (error) throw error;
        return;
      }
      const brokerUrl = googleCloudBrokerUrl(window.location.hostname, import.meta.env.VITE_SUPABASE_URL);
      // The external copy shares Cloud accounts, but has no local /~oauth handler.
      // Keep the SDK's state/popup validation and use our hosted handler instead.
      const result = brokerUrl
        ? await createLovableAuth({ oauthBrokerUrl: brokerUrl }).signInWithOAuth('google', { redirect_uri: redirect })
        : await lovable.auth.signInWithOAuth('google', { redirect_uri: redirect });
      if (result.error) throw result.error;
      if (result.redirected) return;
      if (brokerUrl && result.tokens) {
        const { error } = await supabase.auth.setSession(result.tokens);
        if (error) throw error;
      }
      // AuthContext observes the helper's hydrated session and navigates above.
    } catch (error) {
      toast.error(`Google sign-in failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRedeemInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await redeemInviteCode(inviteInput);
    setBusy(false);
    if (res.ok) {
      setInviteUnlocked(true);
      setTab('signup');
      toast.success('Invite code accepted! You can create your account now.');
    } else {
      toast.error('Invalid or expired invite code.');
    }
  };

  const pwInfo = passwordStrength(password);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col" data-testid="auth-page">
      <SEO
        title="Sign in — sdev Account & @handle Namespace"
        description="Sign in or claim your @handle on sdev to sync cloud workspaces, publish libraries and dialects, and share runnable programs."
        path="/auth"
      />
      <SiteNav />

      <main className="wrap flex-1 py-14 sm:py-20">
        <div className="grid gap-12 lg:grid-cols-12 lg:items-start">
          {/* Left Editorial Pitch */}
          <div className="lg:col-span-7 lg:pt-4">
            <p className="label">§ Account &amp; Creator Namespace</p>
            <h1 className="mt-4 font-display text-5xl font-extrabold leading-[0.95] tracking-[-0.04em] sm:text-6xl">
              One <span className="serif-i font-normal text-primary">@handle</span> for everything you build.
            </h1>
            <p className="mt-5 max-w-xl text-muted-foreground leading-relaxed">
              The sdev compiler and IDE always work offline with zero login. Sign in when you want automatic cloud workspace sync, a public creator profile (<code className="font-mono text-xs text-foreground">/u/@{handle || 'yourname'}</code>), and your own namespace for publishing libraries, dialects, and extensions.
            </p>

            <div className="mt-8 grid gap-3 sm:grid-cols-3 max-w-xl">
              {[
                ['Cloud Sync', 'Files, folders, open tabs & run telemetry backed up live.'],
                ['@you/pkg', 'Publish versioned Prism v2 libraries & deterministic dialects.'],
                ['Creator Page', 'Share runnable programs, stars, and packages at /u/@you.'],
              ].map(([title, desc]) => (
                <div key={title} className="rounded-xl border border-border bg-card p-4">
                  <div className="font-mono text-xs font-semibold text-primary">{title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{desc}</p>
                </div>
              ))}
            </div>

            <div className="ink mt-6 max-w-xl overflow-hidden rounded-2xl border border-border">
              <div className="flex items-center justify-between border-b border-border px-4 py-2 font-mono text-[11px] text-muted-foreground">
                <span>@{handle || 'yourname'}/workspace</span>
                <span className="text-[hsl(var(--lime))]">● cloud synced</span>
              </div>
              <SdevCode code={SYNC_SAMPLE.replace('@yourname', `@${handle || 'yourname'}`)} numbered className="p-4 text-[12px]" />
            </div>
          </div>

          {/* Right Auth Card */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-sm">
              {recoveryMode ? (
                <form onSubmit={handleCompleteRecovery} className="space-y-4" data-testid="auth-recovery-form">
                  <div className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 font-mono text-xs text-primary">
                    <KeyRound className="h-3.5 w-3.5" /> Password Recovery
                  </div>
                  <h2 className="font-display text-2xl font-bold">Choose a new password</h2>
                  <p className="text-sm text-muted-foreground">Enter a strong password for your sdev account.</p>

                  <div>
                    <Label htmlFor="pw-new">New password</Label>
                    <Input
                      id="pw-new"
                      type={showPw ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="mt-1 bg-background"
                    />
                  </div>
                  <div>
                    <Label htmlFor="pw-confirm">Confirm new password</Label>
                    <Input
                      id="pw-confirm"
                      type={showPw ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="mt-1 bg-background"
                    />
                  </div>
                  <button type="submit" disabled={busy} className="btn-ink w-full justify-center disabled:opacity-50">
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save new password
                  </button>
                </form>
              ) : forgotMode ? (
                <div className="space-y-4" data-testid="auth-forgot-form">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-2xl font-bold">Reset password</h2>
                    <button
                      type="button"
                      onClick={() => { setForgotMode(false); setResetSent(false); }}
                      className="font-mono text-xs text-muted-foreground hover:text-foreground"
                    >
                      ← Back to sign in
                    </button>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    We will email a secure recovery link to reset your password.
                  </p>
                  {resetSent ? (
                    <div className="rounded-xl border border-primary/30 bg-primary/10 p-4 text-sm">
                      <p className="font-semibold text-foreground">Check your inbox</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        If an account exists for <strong className="text-foreground">{email}</strong>, a recovery link is on its way.
                      </p>
                    </div>
                  ) : (
                    <form onSubmit={handleForgotPassword} className="space-y-4">
                      <div>
                        <Label htmlFor="email-reset">Account email</Label>
                        <Input
                          id="email-reset"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="mt-1 bg-background"
                        />
                      </div>
                      <button type="submit" disabled={busy} className="btn-ink w-full justify-center disabled:opacity-50">
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />} Send recovery link
                      </button>
                    </form>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-2xl font-bold">sdev account</h2>
                      <p className="mt-0.5 text-sm text-muted-foreground">Sign in with Google, password, or a magic link.</p>
                    </div>
                    <ShieldCheck className="h-5 w-5 text-primary shrink-0" />
                  </div>

                  <div className="mt-5">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 w-full rounded-full border-[#747775] bg-white px-3 text-sm font-medium leading-5 text-[#1F1F1F] hover:bg-[#F2F2F2]"
                      onClick={handleGoogleOAuth}
                      disabled={busy}
                    >
                      <svg aria-hidden="true" className="mr-2.5 h-[18px] w-[18px] shrink-0" viewBox="0 0 24 24">
                        <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                        <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
                        <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
                        <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
                      </svg>
                      Continue with Google
                    </Button>
                  </div>

                  <div className="relative my-5">
                    <div className="absolute inset-0 flex items-center"><span className="w-full border-t border-border" /></div>
                    <div className="relative flex justify-center font-mono text-[10px] uppercase tracking-widest">
                      <span className="bg-card px-3 text-muted-foreground">Or email</span>
                    </div>
                  </div>

                  <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
                    <TabsList className={`grid w-full ${signupAllowed ? 'grid-cols-3' : 'grid-cols-2'}`}>
                      <TabsTrigger value="signin">Sign in</TabsTrigger>
                      {signupAllowed && <TabsTrigger value="signup">Create</TabsTrigger>}
                      <TabsTrigger value="magic">Magic link</TabsTrigger>
                    </TabsList>

                    <TabsContent value="signin">
                      <form onSubmit={handleSignIn} className="space-y-4 mt-4">
                        <div>
                          <Label htmlFor="email-in">Email</Label>
                          <Input
                            id="email-in"
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="ada@sdev.codes"
                            className="mt-1 bg-background"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between">
                            <Label htmlFor="pw-in">Password</Label>
                            <button
                              type="button"
                              onClick={() => setForgotMode(true)}
                              className="font-mono text-[11px] text-primary hover:underline"
                            >
                              Forgot password?
                            </button>
                          </div>
                          <div className="relative mt-1">
                            <Input
                              id="pw-in"
                              type={showPw ? 'text' : 'password'}
                              required
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              className="bg-background pr-10"
                            />
                            <button
                              type="button"
                              aria-label={showPw ? 'Hide password' : 'Show password'}
                              onClick={() => setShowPw((s) => !s)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                        </div>
                        <button type="submit" disabled={busy} className="btn-ink w-full justify-center disabled:opacity-50">
                          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Sign in
                        </button>
                      </form>
                    </TabsContent>

                    {signupAllowed && (
                      <TabsContent value="signup">
                        <form onSubmit={handleSignUp} className="space-y-3.5 mt-4">
                          <div>
                            <div className="flex items-center justify-between">
                              <Label htmlFor="handle-up">Claim @handle</Label>
                              {handleStatus === 'checking' && (
                                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                                  <Loader2 className="h-3 w-3 animate-spin" /> checking…
                                </span>
                              )}
                              {handleStatus === 'available' && (
                                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-primary">
                                  <Check className="h-3 w-3" /> {handleHint}
                                </span>
                              )}
                              {(handleStatus === 'taken' || handleStatus === 'invalid') && (
                                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-destructive">
                                  <X className="h-3 w-3" /> {handleHint}
                                </span>
                              )}
                            </div>
                            <Input
                              id="handle-up"
                              required
                              value={handle}
                              onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                              placeholder="yourname"
                              className="mt-1 font-mono bg-background"
                            />
                            <p className="text-[11px] text-muted-foreground mt-1">
                              Public profile at <code className="font-mono">/u/@{handle || 'yourname'}</code> &amp; packages as <code className="font-mono">@{handle || 'yourname'}/lib</code>.
                            </p>
                          </div>
                          <div>
                            <Label htmlFor="name-up">Display name</Label>
                            <Input
                              id="name-up"
                              value={displayName}
                              onChange={(e) => setDisplayName(e.target.value)}
                              placeholder="Ada Lovelace"
                              className="mt-1 bg-background"
                            />
                          </div>
                          <div>
                            <Label htmlFor="email-up">Email</Label>
                            <Input
                              id="email-up"
                              type="email"
                              required
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder="ada@sdev.codes"
                              className="mt-1 bg-background"
                            />
                          </div>
                          <div>
                            <Label htmlFor="pw-up">Password</Label>
                            <div className="relative mt-1">
                              <Input
                                id="pw-up"
                                type={showPw ? 'text' : 'password'}
                                required
                                minLength={6}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="bg-background pr-10"
                              />
                              <button
                                type="button"
                                aria-label={showPw ? 'Hide password' : 'Show password'}
                                onClick={() => setShowPw((s) => !s)}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                              >
                                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </button>
                            </div>
                            {password.length > 0 && (
                              <div className="mt-2 space-y-1">
                                <div className="grid grid-cols-4 gap-1">
                                  {[1, 2, 3, 4].map((bar) => (
                                    <span
                                      key={bar}
                                      className={`h-1 rounded-full transition-colors ${
                                        pwInfo.score >= bar
                                          ? pwInfo.score >= 3
                                            ? 'bg-primary'
                                            : 'bg-amber-500'
                                          : 'bg-muted'
                                      }`}
                                    />
                                  ))}
                                </div>
                                <p className="font-mono text-[10px] text-muted-foreground">Strength: {pwInfo.label}</p>
                              </div>
                            )}
                          </div>
                          <button
                            type="submit"
                            disabled={busy || handleStatus === 'taken' || handleStatus === 'invalid'}
                            className="btn-ink w-full justify-center disabled:opacity-50"
                          >
                            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Create account
                          </button>
                        </form>
                      </TabsContent>
                    )}

                    <TabsContent value="magic">
                      {magicSent ? (
                        <div className="mt-4 rounded-xl border border-primary/30 bg-primary/10 p-4 space-y-2">
                          <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-primary">
                            <Mail className="h-3.5 w-3.5" /> Magic link sent!
                          </div>
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            Click the one-time sign-in link sent to <strong className="text-foreground">{email}</strong> to open your sdev workspace automatically.
                          </p>
                          <button
                            type="button"
                            onClick={() => setMagicSent(false)}
                            className="font-mono text-[11px] text-primary hover:underline"
                          >
                            Use another address
                          </button>
                        </div>
                      ) : (
                        <form onSubmit={handleMagicLink} className="space-y-4 mt-4">
                          <div>
                            <Label htmlFor="email-magic">Email address</Label>
                            <Input
                              id="email-magic"
                              type="email"
                              required
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder="ada@sdev.codes"
                              className="mt-1 bg-background"
                            />
                            <p className="mt-1.5 text-xs text-muted-foreground">
                              No password needed — we will email you a one-click sign-in link.
                            </p>
                          </div>
                          <button type="submit" disabled={busy} className="btn-ink w-full justify-center disabled:opacity-50">
                            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Email magic link
                          </button>
                        </form>
                      )}
                    </TabsContent>
                  </Tabs>

                  {!signupAllowed && (
                    <form onSubmit={handleRedeemInvite} className="mt-5 border-t border-border pt-4 space-y-2">
                      <Label htmlFor="invite-code" className="font-mono text-xs">Have an invite code?</Label>
                      <div className="flex gap-2">
                        <Input
                          id="invite-code"
                          value={inviteInput}
                          onChange={(e) => setInviteInput(e.target.value)}
                          placeholder="SDEV-XXXX"
                          className="font-mono text-xs bg-background"
                        />
                        <button type="submit" disabled={busy || !inviteInput.trim()} className="btn-line !h-10 !px-4 !text-xs shrink-0">
                          Redeem
                        </button>
                      </div>
                    </form>
                  )}

                  <p className="mt-6 text-center text-[11px] text-muted-foreground">
                    By continuing, you agree to our{' '}
                    <Link to="/terms" className="underline hover:text-foreground">Terms</Link> and{' '}
                    <Link to="/privacy" className="underline hover:text-foreground">Privacy Policy</Link>.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
