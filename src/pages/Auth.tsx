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

  const handleOAuth = async (provider: 'google' | 'github') => {
    setBusy(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: window.location.origin + next,
      },
    });
    if (error) {
      setBusy(false);
      toast.error(`${provider === 'google' ? 'Google' : 'GitHub'} sign-in failed: ${error.message}`);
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
                      <p className="mt-0.5 text-sm text-muted-foreground">Sign in with OAuth, password, or a magic link.</p>
                    </div>
                    <ShieldCheck className="h-5 w-5 text-primary shrink-0" />
                  </div>

                  <div className="mt-5 grid grid-cols-2 gap-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 rounded-full bg-background text-xs font-medium"
                      onClick={() => handleOAuth('google')}
                      disabled={busy}
                    >
                      <svg className="mr-1.5 h-4 w-4 shrink-0" viewBox="0 0 24 24">
                        <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                        <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                        <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                        <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                      </svg>
                      Google
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 rounded-full bg-background text-xs font-medium"
                      onClick={() => handleOAuth('github')}
                      disabled={busy}
                    >
                      <svg className="mr-1.5 h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.09 3.29 9.4 7.86 10.92.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.38-3.88-1.38-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11.02 11.02 0 0 1 5.78 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.59.24 2.76.12 3.05.74.81 1.18 1.83 1.18 3.09 0 4.41-2.7 5.38-5.27 5.67.42.36.79 1.06.79 2.14v3.17c0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                      </svg>
                      GitHub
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
