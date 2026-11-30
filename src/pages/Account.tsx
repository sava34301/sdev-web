import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { formatDistanceToNow } from 'date-fns';
import {
  LogOut, Save, Trash2, Star, Clock, FileCode, Share2, Copy, Loader2, Shield,
  ArrowUpRight, Sun, Moon, Globe, Check, Eye, Download, Upload, Plus, Edit3,
  Play, KeyRound, Mail, Package, Library, Puzzle, Search, ExternalLink, Sparkles, AlertTriangle, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SdevCode } from '@/components/home/SdevCode';
import { openInIde, runSdevAsync, editionLabel, type RunResult } from '@/components/home/engine';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSitePreferences } from '@/contexts/SitePreferencesContext';
import { SITE_LANGUAGES } from '@/lib/site-i18n';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useCloudFiles } from '@/hooks/useCloudFiles';
import { useUsername } from '@/hooks/useUsername';
import { useDialects, readLocalDialects, writeLocalDialects } from '@/hooks/useDialects';
import type { DialectSpec } from '@/lang/dialect/spec';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { AdminInviteCodes } from '@/components/AdminInviteCodes';
import { AVATAR_PALETTES, buildAvatarDataUri, initialsFrom, passwordStrength, validateHandleFormat } from '@/lib/avatar';
import { downloadText } from '@/lib/download';

interface Profile {
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  website: string | null;
}

interface RunRow {
  id: string;
  file_name: string | null;
  code_snippet: string;
  output: string | null;
  status: string;
  duration_ms: number | null;
  created_at: string;
}

interface Gist {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  content: string;
  view_count: number;
  created_at: string;
}

interface StarRow {
  id: string;
  gist_id: string;
  gists: Gist | null;
}

interface MyLibraryRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  latest_version: string;
  download_count: number;
  visibility: string;
  updated_at: string;
}

interface MyDialectRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  latest_version: string;
  install_count: number;
  share_code: string;
  visibility: string;
}

interface MyExtensionRow {
  id: string;
  name: string;
  kind: string;
  symbol: string | null;
  about: string | null;
  visibility: string;
}

interface CoreRequestRow {
  id: string;
  title: string;
  status: string;
  rationale: string | null;
  created_at: string;
}

const NEW_FILE_TEMPLATES: Record<string, { label: string; ext: string; code: string }> = {
  v2: {
    label: 'Prism v2 (#!sdev v2)',
    ext: 'main.sdev',
    code: `#!sdev v2\nto greet with who\n  return "Hello, " + who + "!"\nend\n\nsay greet("sdev cloud")`,
  },
  nosyntax: {
    label: 'No-Syntax (Understander)',
    ext: 'notes.sdev',
    code: `// Write naturally — understander.sdev handles the rest\nscore = 10\nincrease score by 32\nsay "Result: [score]"`,
  },
  ai: {
    label: 'sdev:ai (!#ai)',
    ext: 'compact.sdev',
    code: `!#ai\nf double(n) {\n  r n * 2\n}\np("21 * 2 = " + double(21))`,
  },
  v1: {
    label: 'Classic v1',
    ext: 'classic.sdev',
    code: `forge items be [1, 2, 3, 4]\nspeak(items |> each(x -> x * 10))`,
  },
};

export default function Account() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { lang, setLang, t, theme, setTheme } = useSitePreferences();
  const { user, loading: authLoading, refreshIdentity, signOut } = useAuth();
  const { files, saveFile, deleteFile, createGist, refresh: refreshFiles } = useCloudFiles();
  const { dialects: localDialects, refresh: refreshDialects } = useDialects();
  const { isAdmin } = useIsAdmin();
  const { username, claim, available } = useUsername();

  const activeTab = searchParams.get('tab') || 'profile';
  const setActiveTab = (next: string) => {
    const p = new URLSearchParams(searchParams);
    if (next === 'profile') p.delete('tab');
    else p.set('tab', next);
    setSearchParams(p, { replace: true });
  };

  const [profile, setProfile] = useState<Profile>({ display_name: '', avatar_url: '', bio: '', website: '' });
  const [savingProfile, setSavingProfile] = useState(false);

  const [handleDraft, setHandleDraft] = useState('');
  const [handleCheck, setHandleCheck] = useState<'idle' | 'checking' | 'ok' | 'taken' | 'invalid'>('idle');
  const [claiming, setClaiming] = useState(false);

  const [defaultRuntime, setDefaultRuntime] = useState<'v2' | 'v1'>(() => {
    if (typeof localStorage === 'undefined') return 'v2';
    return localStorage.getItem('sdev_runtime') === 'v1' ? 'v1' : 'v2';
  });

  const [history, setHistory] = useState<RunRow[]>([]);
  const [gists, setGists] = useState<Gist[]>([]);
  const [stars, setStars] = useState<StarRow[]>([]);
  const [myLibraries, setMyLibraries] = useState<MyLibraryRow[]>([]);
  const [myDialectRows, setMyDialectRows] = useState<MyDialectRow[]>([]);
  const [myExtensions, setMyExtensions] = useState<MyExtensionRow[]>([]);
  const [coreRequests, setCoreRequests] = useState<CoreRequestRow[]>([]);

  // Filters & inline states
  const [fileQuery, setFileQuery] = useState('');
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFileName, setNewFileName] = useState('main.sdev');
  const [newFileTpl, setNewFileTpl] = useState<keyof typeof NEW_FILE_TEMPLATES>('v2');
  const [creatingFile, setCreatingFile] = useState(false);

  const [gistQuery, setGistQuery] = useState('');
  const [editingGist, setEditingGist] = useState<Gist | null>(null);
  const [newGistOpen, setNewGistOpen] = useState(false);
  const [gistDraftTitle, setGistDraftTitle] = useState('');
  const [gistDraftDesc, setGistDraftDesc] = useState('');
  const [gistDraftCode, setGistDraftCode] = useState(NEW_FILE_TEMPLATES.v2.code);
  const [savingGist, setSavingGist] = useState(false);
  const [inlineRuns, setInlineRuns] = useState<Record<string, RunResult>>({});
  const [runningId, setRunningId] = useState<string | null>(null);

  const [historyFilter, setHistoryFilter] = useState<'all' | 'success' | 'error'>('all');
  const [historyQuery, setHistoryQuery] = useState('');

  // Security states
  const [newEmail, setNewEmail] = useState('');
  const [updatingEmail, setUpdatingEmail] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);
  const [wipeConfirm, setWipeConfirm] = useState('');
  const [wiping, setWiping] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (username) setHandleDraft(username);
  }, [username]);

  // Live @handle availability check when editing handle
  useEffect(() => {
    const trimmed = handleDraft.trim().toLowerCase();
    if (!trimmed || trimmed === username) {
      setHandleCheck('idle');
      return;
    }
    const v = validateHandleFormat(trimmed);
    if (!v.valid) {
      setHandleCheck('invalid');
      return;
    }
    setHandleCheck('checking');
    const timer = setTimeout(async () => {
      try {
        const ok = await available(v.normalized);
        setHandleCheck(ok ? 'ok' : 'taken');
      } catch {
        setHandleCheck('idle');
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [handleDraft, username, available]);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth?next=/account');
  }, [user, authLoading, navigate]);

  const loadAccountData = useCallback(async () => {
    if (!user) return;
    const [profRes, runsRes, gistsRes, starsRes, libsRes, diasRes, extsRes, coreRes] = await Promise.all([
      supabase.from('profiles').select('display_name, avatar_url, bio, website').eq('user_id', user.id).maybeSingle(),
      supabase.from('run_history').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(80),
      supabase.from('gists').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('starred_snippets').select('id, gist_id, gists(*)').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('libraries').select('id, name, slug, description, latest_version, download_count, visibility, updated_at').eq('user_id', user.id).order('updated_at', { ascending: false }),
      supabase.from('dialects').select('id, name, slug, description, latest_version, install_count, share_code, visibility').eq('user_id', user.id).order('updated_at', { ascending: false }),
      supabase.from('sdev_extensions').select('id, name, kind, symbol, about, visibility').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('core_requests').select('id, title, status, rationale, created_at').eq('user_id', user.id).order('created_at', { ascending: false }),
    ]);

    if (profRes.data) setProfile(profRes.data);
    if (runsRes.data) setHistory(runsRes.data as RunRow[]);
    if (gistsRes.data) setGists(gistsRes.data as Gist[]);
    if (starsRes.data) setStars(starsRes.data as unknown as StarRow[]);
    if (libsRes.data) setMyLibraries(libsRes.data as MyLibraryRow[]);
    if (diasRes.data) setMyDialectRows(diasRes.data as MyDialectRow[]);
    if (extsRes.data) setMyExtensions(extsRes.data as MyExtensionRow[]);
    if (coreRes.data) setCoreRequests(coreRes.data as CoreRequestRow[]);
  }, [user]);

  useEffect(() => {
    void loadAccountData();
  }, [loadAccountData]);

  const saveHandle = async () => {
    setClaiming(true);
    try {
      const next = await claim(handleDraft);
      await refreshIdentity();
      toast.success(`You are now @${next}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save that handle');
    } finally {
      setClaiming(false);
    }
  };

  const saveProfile = async () => {
    if (!user) return;
    setSavingProfile(true);
    const payload = {
      user_id: user.id,
      display_name: profile.display_name?.trim() || null,
      avatar_url: profile.avatar_url?.trim() || null,
      bio: profile.bio?.trim() || null,
      website: profile.website?.trim() || null,
    };
    const { error } = await supabase.from('profiles').upsert(payload, { onConflict: 'user_id' });
    setSavingProfile(false);
    if (error) {
      toast.error(error.message);
    } else {
      await refreshIdentity();
      toast.success('Profile saved');
    }
  };

  const handleRuntimeChange = (rt: 'v2' | 'v1') => {
    setDefaultRuntime(rt);
    try {
      localStorage.setItem('sdev_runtime', rt);
    } catch { /* ignore */ }
    toast.success(`Default runtime set to ${rt === 'v2' ? 'Prism v2 (#!sdev v2)' : 'Classic v1'}`);
  };

  const handleCreateCloudFile = async () => {
    const name = newFileName.trim() || 'untitled.sdev';
    const finalName = name.endsWith('.sdev') ? name : `${name}.sdev`;
    setCreatingFile(true);
    try {
      await saveFile(finalName, NEW_FILE_TEMPLATES[newFileTpl].code);
      setNewFileOpen(false);
      toast.success(`Created ${finalName} in cloud workspace`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create file');
    } finally {
      setCreatingFile(false);
    }
  };

  const handleRenameCloudFile = async (id: string, content: string) => {
    const next = renameDraft.trim();
    if (!next) return;
    try {
      await saveFile(next.endsWith('.sdev') ? next : `${next}.sdev`, content, id);
      setRenamingId(null);
      toast.success('File renamed');
    } catch {
      toast.error('Could not rename file');
    }
  };

  const handleDeleteFile = async (id: string, name: string) => {
    if (!confirm(`Delete "${name}" from cloud workspace?`)) return;
    await deleteFile(id);
    toast.success('Deleted');
  };

  const handleShareFileAsGist = async (name: string, content: string) => {
    try {
      const created = await createGist(name, content, `Shared from @${username || 'sdev'} cloud workspace`);
      if (created) {
        setGists((prev) => [created as Gist, ...prev]);
        const url = `${window.location.origin}/g/${created.slug}`;
        await navigator.clipboard.writeText(url);
        toast.success(`Shared! Link copied: ${url}`);
      }
    } catch {
      toast.error('Could not create gist');
    }
  };

  const handleSaveGistModal = async () => {
    if (!user) return;
    setSavingGist(true);
    try {
      if (editingGist) {
        const { data, error } = await supabase
          .from('gists')
          .update({
            title: gistDraftTitle.trim() || 'Untitled.sdev',
            description: gistDraftDesc.trim() || null,
            content: gistDraftCode,
          })
          .eq('id', editingGist.id)
          .eq('user_id', user.id)
          .select()
          .single();
        if (error) throw error;
        setGists((prev) => prev.map((g) => (g.id === editingGist.id ? (data as Gist) : g)));
        setEditingGist(null);
        toast.success('Shared program updated');
      } else {
        const created = await createGist(
          gistDraftTitle.trim() || 'Untitled.sdev',
          gistDraftCode,
          gistDraftDesc.trim() || undefined,
        );
        if (created) {
          setGists((prev) => [created as Gist, ...prev]);
          setNewGistOpen(false);
          toast.success('Shared program created');
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save gist');
    } finally {
      setSavingGist(false);
    }
  };

  const handleDeleteGist = async (id: string) => {
    if (!confirm('Delete this shared program?')) return;
    await supabase.from('gists').delete().eq('id', id);
    setGists((gs) => gs.filter((g) => g.id !== id));
    toast.success('Shared program deleted');
  };

  const handleUnstar = async (starId: string, gistId: string) => {
    if (!user) return;
    await supabase.from('starred_snippets').delete().eq('id', starId).eq('user_id', user.id);
    setStars((prev) => prev.filter((s) => s.id !== starId && s.gist_id !== gistId));
    toast.success('Removed from starred');
  };

  const runSnippetInline = async (key: string, code: string) => {
    setRunningId(key);
    try {
      const res = await runSdevAsync(code);
      setInlineRuns((prev) => ({ ...prev, [key]: res }));
    } finally {
      setRunningId(null);
    }
  };

  const togglePackageVisibility = async (
    table: 'libraries' | 'dialects' | 'sdev_extensions',
    id: string,
    current: string,
  ) => {
    const next = current === 'public' ? 'private' : 'public';
    const { error } = await supabase.from(table).update({ visibility: next }).eq('id', id);
    if (error) return toast.error(error.message);
    if (table === 'libraries') setMyLibraries((xs) => xs.map((x) => (x.id === id ? { ...x, visibility: next } : x)));
    if (table === 'dialects') setMyDialectRows((xs) => xs.map((x) => (x.id === id ? { ...x, visibility: next } : x)));
    if (table === 'sdev_extensions') setMyExtensions((xs) => xs.map((x) => (x.id === id ? { ...x, visibility: next } : x)));
    toast.success(`Visibility set to ${next}`);
  };

  const deletePackageRow = async (table: 'libraries' | 'dialects' | 'sdev_extensions', id: string, label: string) => {
    if (!confirm(`Delete "${label}" permanently?`)) return;
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) return toast.error(error.message);
    if (table === 'libraries') setMyLibraries((xs) => xs.filter((x) => x.id !== id));
    if (table === 'dialects') setMyDialectRows((xs) => xs.filter((x) => x.id !== id));
    if (table === 'sdev_extensions') setMyExtensions((xs) => xs.filter((x) => x.id !== id));
    toast.success('Deleted');
  };

  const deleteRunEntry = async (id: string) => {
    await supabase.from('run_history').delete().eq('id', id);
    setHistory((prev) => prev.filter((r) => r.id !== id));
  };

  const clearRunHistory = async () => {
    if (!user || !confirm('Clear your entire recorded run history?')) return;
    await supabase.from('run_history').delete().eq('user_id', user.id);
    setHistory([]);
    toast.success('Run history cleared');
  };

  const exportFullBackup = () => {
    if (!user) return;
    const bundle = {
      schema: 'sdev-account-backup@1',
      exportedAt: new Date().toISOString(),
      account: {
        email: user.email,
        username,
        profile,
        defaultRuntime,
        theme,
        lang,
      },
      cloudFiles: files,
      localDialects,
      gists,
      libraries: myLibraries,
      extensions: myExtensions,
    };
    downloadText(JSON.stringify(bundle, null, 2), `sdev-backup-${username || 'account'}.json`, 'application/json');
    toast.success('Account backup downloaded');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    try {
      const raw = JSON.parse(await file.text()) as {
        cloudFiles?: { name: string; content: string }[];
        localDialects?: DialectSpec[];
      };
      let importedFiles = 0;
      for (const cf of raw.cloudFiles ?? []) {
        if (cf?.name && typeof cf.content === 'string') {
          await saveFile(cf.name, cf.content);
          importedFiles++;
        }
      }
      let importedDialects = 0;
      if (Array.isArray(raw.localDialects) && raw.localDialects.length > 0) {
        const current = readLocalDialects();
        const merged = [...current];
        for (const spec of raw.localDialects) {
          if (spec?.meta?.slug && !merged.some((d) => d.meta.slug === spec.meta.slug)) {
            merged.push(spec);
            importedDialects++;
          }
        }
        writeLocalDialects(merged);
        await refreshDialects();
      }
      await refreshFiles();
      toast.success(`Restored ${importedFiles} cloud files and ${importedDialects} dialects`);
    } catch {
      toast.error('Invalid backup file — expected an sdev JSON backup.');
    }
  };

  const handleEmailUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) return;
    setUpdatingEmail(true);
    const { error } = await supabase.auth.updateUser({ email: newEmail.trim() });
    setUpdatingEmail(false);
    if (error) return toast.error(error.message);
    setNewEmail('');
    toast.success('Confirmation sent to your new email address.');
  };

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) return toast.error('Password must be at least 6 characters.');
    if (newPassword !== confirmPassword) return toast.error('Passwords do not match.');
    setUpdatingPw(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setUpdatingPw(false);
    if (error) return toast.error(error.message);
    setNewPassword('');
    setConfirmPassword('');
    toast.success('Password updated!');
  };

  const handleWipeWorkspace = async () => {
    if (!user || wipeConfirm !== 'CLEAR') return;
    setWiping(true);
    await Promise.all([
      supabase.from('code_files').delete().eq('user_id', user.id),
      supabase.from('folders').delete().eq('user_id', user.id),
      supabase.from('run_history').delete().eq('user_id', user.id),
    ]);
    await refreshFiles();
    setHistory([]);
    setWipeConfirm('');
    setWiping(false);
    toast.success('Cloud workspace files and run history cleared');
  };

  const copyGistLink = (slug: string) => {
    const url = `${window.location.origin}/g/${slug}`;
    navigator.clipboard.writeText(url);
    toast.success('Link copied');
  };

  const handleSignOut = async (scope: 'local' | 'global' = 'local') => {
    await signOut(scope);
    toast.success(scope === 'global' ? 'Signed out across all devices' : 'Signed out');
    navigate('/');
  };

  // Profile completeness score
  const completeness = useMemo(() => {
    const steps = [
      Boolean(username),
      Boolean(profile.display_name?.trim()),
      Boolean(profile.bio?.trim()),
      Boolean(profile.avatar_url?.trim()),
      files.length > 0 || gists.length > 0 || myLibraries.length > 0 || myDialectRows.length > 0,
    ];
    return Math.round((steps.filter(Boolean).length / steps.length) * 100);
  }, [username, profile, files.length, gists.length, myLibraries.length, myDialectRows.length]);

  const filteredFiles = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    return files.filter((f) => !q || f.name.toLowerCase().includes(q) || f.content.toLowerCase().includes(q));
  }, [files, fileQuery]);

  const filteredGists = useMemo(() => {
    const q = gistQuery.trim().toLowerCase();
    return gists.filter((g) => !q || g.title.toLowerCase().includes(q) || (g.description ?? '').toLowerCase().includes(q));
  }, [gists, gistQuery]);

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return history.filter((h) => {
      if (historyFilter !== 'all' && h.status !== historyFilter) return false;
      if (!q) return true;
      return (h.file_name ?? '').toLowerCase().includes(q) || h.code_snippet.toLowerCase().includes(q);
    });
  }, [history, historyFilter, historyQuery]);

  const runStats = useMemo(() => {
    if (history.length === 0) return { passRate: 100, avgMs: 0 };
    const okCount = history.filter((h) => h.status === 'success').length;
    const totalMs = history.reduce((acc, h) => acc + (h.duration_ms ?? 0), 0);
    return {
      passRate: Math.round((okCount / history.length) * 100),
      avgMs: Math.round(totalMs / history.length),
    };
  }, [history]);

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="animate-spin h-6 w-6 text-muted-foreground" />
      </div>
    );
  }
  if (!user) return null;

  const activeLanguageLabel = SITE_LANGUAGES.find((item) => item.code === lang)?.nativeName ?? 'English';
  const totalPackages = myLibraries.length + myDialectRows.length + myExtensions.length;
  const totalViews = gists.reduce((acc, g) => acc + (g.view_count ?? 0), 0);
  const pwStrength = passwordStrength(newPassword);

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="account-page">
      <SEO title={t('account.seoTitle')} description={t('account.seoDesc')} path="/account" />
      <SiteNav />

      <section className="wrap pt-12 sm:pt-16">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-foreground/15 pb-4 font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <span>{t('account.kicker')}</span>
            {isAdmin && <span className="rounded bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">Admin</span>}
          </span>
          <span>{user.email} · completeness {completeness}%</span>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            {profile.avatar_url ? (
              <img
                src={profile.avatar_url}
                alt={profile.display_name || 'avatar'}
                className="h-20 w-20 rounded-2xl object-cover border border-border"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
              />
            ) : (
              <div className="grid h-20 w-20 place-items-center rounded-2xl border border-border bg-[hsl(var(--ink))] font-display text-2xl font-extrabold text-[hsl(var(--lime))]">
                {initialsFrom(profile.display_name || username || user.email || 'SD')}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
                {profile.display_name || (username ? `@${username}` : t('account.yourAccount'))}
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5 font-mono text-xs text-muted-foreground">
                {username ? (
                  <Link
                    to={`/u/${username}`}
                    className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--lime))] px-2.5 py-0.5 font-semibold text-[hsl(var(--ink))] hover:opacity-90"
                  >
                    @{username} <ArrowUpRight className="h-3 w-3" />
                  </Link>
                ) : (
                  <span className="rounded-full border border-dashed border-foreground/30 px-2.5 py-0.5 text-[11px]">No @handle claimed yet</span>
                )}
                <span>{t('account.statsLine', { files: files.length, gists: gists.length, stars: stars.length })}</span>
                {profile.website && (
                  <a
                    href={profile.website.startsWith('http') ? profile.website : `https://${profile.website}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-foreground"
                  >
                    {profile.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {username && (
              <Link to={`/u/${username}`} className="btn-line !h-10">
                <Eye className="h-4 w-4" /> Public profile
              </Link>
            )}
            <button onClick={exportFullBackup} className="btn-line !h-10" title="Download portable JSON backup">
              <Download className="h-4 w-4" /> Export backup
            </button>
            <Link to="/ide" className="btn-ink !h-10">
              {t('account.openIde')} <ArrowUpRight className="h-4 w-4" />
            </Link>
            <button onClick={() => handleSignOut('local')} className="btn-line !h-10">
              <LogOut className="h-4 w-4" /> {t('account.signOut')}
            </button>
          </div>
        </div>

        {/* Account Metrics Strip */}
        <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            ['Cloud files', String(files.length), 'synced with IDE', 'files'],
            ['Packages', String(totalPackages), `${myLibraries.length} lib · ${myDialectRows.length} dialect · ${myExtensions.length} ext`, 'packages'],
            ['Shared gists', String(gists.length), `${totalViews} views`, 'gists'],
            ['Starred', String(stars.length), 'saved community code', 'stars'],
            ['Recorded runs', String(history.length), `${runStats.passRate}% pass · ${runStats.avgMs} ms avg`, 'history'],
          ].map(([k, v, sub, targetTab]) => (
            <button
              key={k}
              type="button"
              onClick={() => setActiveTab(targetTab)}
              className="rounded-2xl border border-border bg-card p-4 text-left transition-colors hover:border-foreground/40"
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{k}</div>
              <div className="mt-1 font-display text-2xl sm:text-3xl font-extrabold tabular-nums">{v}</div>
              <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{sub}</div>
            </button>
          ))}
        </div>
      </section>

      <main className="wrap py-10 pb-24">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="flex-wrap h-auto gap-1">
            <TabsTrigger value="profile">{t('account.tab.profile')}</TabsTrigger>
            <TabsTrigger value="files"><FileCode className="h-3.5 w-3.5 mr-1.5" />{t('account.tab.files')} ({files.length})</TabsTrigger>
            <TabsTrigger value="packages"><Package className="h-3.5 w-3.5 mr-1.5" />Packages ({totalPackages})</TabsTrigger>
            <TabsTrigger value="gists"><Share2 className="h-3.5 w-3.5 mr-1.5" />{t('account.tab.gists')} ({gists.length})</TabsTrigger>
            <TabsTrigger value="stars"><Star className="h-3.5 w-3.5 mr-1.5" />{t('account.tab.stars')} ({stars.length})</TabsTrigger>
            <TabsTrigger value="history"><Clock className="h-3.5 w-3.5 mr-1.5" />{t('account.tab.history')}</TabsTrigger>
            <TabsTrigger value="security"><KeyRound className="h-3.5 w-3.5 mr-1.5" />Security &amp; Data</TabsTrigger>
            {isAdmin && <TabsTrigger value="admin"><Shield className="h-3.5 w-3.5 mr-1.5" />{t('account.tab.admin')}</TabsTrigger>}
          </TabsList>

          {isAdmin && (
            <TabsContent value="admin" className="mt-6">
              <AdminInviteCodes />
            </TabsContent>
          )}

          {/* TAB 1: PROFILE, HANDLE, AVATAR STUDIO & PREFERENCES */}
          <TabsContent value="profile" className="mt-6 grid gap-8 lg:grid-cols-2">
            <div className="space-y-8 self-start">
              {/* @handle Namespace Card */}
              <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <p className="label">{t('account.handle.kicker')}</p>
                  {handleCheck === 'checking' && <span className="font-mono text-[10px] text-muted-foreground">checking…</span>}
                  {handleCheck === 'ok' && <span className="font-mono text-[10px] text-primary">✓ @{handleDraft} is available</span>}
                  {handleCheck === 'taken' && <span className="font-mono text-[10px] text-destructive">✕ @{handleDraft} is taken</span>}
                  {handleCheck === 'invalid' && <span className="font-mono text-[10px] text-destructive">2–32 a-z, 0-9, dashes</span>}
                </div>
                <h2 className="font-display text-2xl font-bold">{t('account.handle.title')}</h2>
                <p className="text-sm text-muted-foreground">
                  {t('account.handle.descPrefix')}{' '}
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">@{username || 'you'}/package</code>.
                </p>
                <div className="flex gap-2">
                  <Input
                    value={handleDraft}
                    onChange={(e) => setHandleDraft(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                    placeholder="your-handle"
                    className="font-mono bg-background"
                    aria-label="Handle"
                  />
                  <button
                    onClick={saveHandle}
                    disabled={claiming || !handleDraft.trim() || handleCheck === 'taken' || handleCheck === 'invalid'}
                    className="btn-ink shrink-0 disabled:opacity-50"
                  >
                    {claiming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {username ? t('account.handle.update') : t('account.handle.claim')}
                  </button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{t('account.handle.hint')}</span>
                  {username && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(`use "@${username}/my-lib@1.0.0"`);
                        toast.success('Namespace import snippet copied');
                      }}
                      className="inline-flex items-center gap-1 font-mono text-[11px] text-primary hover:underline"
                    >
                      <Copy className="h-3 w-3" /> Copy import template
                    </button>
                  )}
                </div>
              </div>

              {/* Site & Compiler Preferences */}
              <section data-testid="account-preferences-panel" className="rounded-2xl border border-border bg-card p-6 space-y-5">
                <div>
                  <p className="label">{t('account.prefs.kicker')}</p>
                  <h2 className="mt-1 font-display text-2xl font-bold">{t('account.prefs.title')}</h2>
                  <p className="mt-1.5 text-sm text-muted-foreground">{t('account.prefs.desc')}</p>
                </div>

                <div>
                  <p className="label mb-2.5">{t('account.prefs.themeLabel')}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      data-testid="account-theme-light"
                      aria-pressed={theme === 'light'}
                      onClick={() => setTheme('light')}
                      className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                        theme === 'light'
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-background hover:border-foreground/40'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#d6d1c6] bg-[#f7f6f2] text-[#13161b]">
                          <Sun className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-foreground">{t('account.prefs.themeLightTitle')}</div>
                          <div className="text-xs text-muted-foreground">{t('account.prefs.themeLightDesc')}</div>
                        </div>
                      </div>
                      {theme === 'light' && <Check className="h-4 w-4 shrink-0 text-primary" />}
                    </button>

                    <button
                      type="button"
                      data-testid="account-theme-dark"
                      aria-pressed={theme === 'dark'}
                      onClick={() => setTheme('dark')}
                      className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                        theme === 'dark'
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-background hover:border-foreground/40'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#2b3330] bg-[#0e1110] text-[#c8ff2e]">
                          <Moon className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-foreground">{t('account.prefs.themeDarkTitle')}</div>
                          <div className="text-xs text-muted-foreground">{t('account.prefs.themeDarkDesc')}</div>
                        </div>
                      </div>
                      {theme === 'dark' && <Check className="h-4 w-4 shrink-0 text-primary" />}
                    </button>
                  </div>
                </div>

                <div>
                  <p className="label mb-2.5 flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5" /> {t('account.prefs.langLabel')}
                  </p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {SITE_LANGUAGES.map((item) => {
                      const active = lang === item.code;
                      return (
                        <button
                          key={item.code}
                          type="button"
                          data-testid={`account-lang-${item.code}`}
                          aria-pressed={active}
                          onClick={() => setLang(item.code)}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                            active
                              ? 'border-foreground bg-foreground text-background font-medium'
                              : 'border-border bg-background text-foreground hover:border-foreground/40'
                          }`}
                        >
                          <span className="truncate">{item.nativeName}</span>
                          <span className={`font-mono text-[10px] ${active ? 'opacity-80' : 'text-muted-foreground'}`}>
                            {item.shortLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="label mb-2.5">Default Compiler Runtime</p>
                  <div className="grid grid-cols-2 gap-2">
                    {([
                      ['v2', 'Prism v2 (#!sdev v2)', 'Self-hosted WASM Seed VM'],
                      ['v1', 'Classic v1', 'Tree-walk interpreter + DSLs'],
                    ] as const).map(([rt, title, sub]) => {
                      const active = defaultRuntime === rt;
                      return (
                        <button
                          key={rt}
                          type="button"
                          onClick={() => handleRuntimeChange(rt)}
                          className={`rounded-xl border p-3 text-left transition-colors ${
                            active ? 'border-foreground bg-foreground text-background' : 'border-border bg-background hover:border-foreground/40'
                          }`}
                        >
                          <div className="font-mono text-xs font-semibold">{title}</div>
                          <div className={`mt-0.5 text-[11px] ${active ? 'text-background/80' : 'text-muted-foreground'}`}>{sub}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <p className="font-mono text-[11px] text-muted-foreground">
                  {t('account.prefs.savedNote', {
                    theme: theme === 'dark' ? t('nav.dark') : t('nav.light'),
                    lang: activeLanguageLabel,
                  })}
                </p>
              </section>
            </div>

            {/* Right: Public Profile Card & Built-in Avatar Studio */}
            <div className="rounded-2xl border border-border bg-card p-6 space-y-5 self-start">
              <div className="flex items-center justify-between">
                <div>
                  <p className="label">{t('account.profile.kicker')}</p>
                  <h2 className="mt-1 font-display text-2xl font-bold">{t('account.profile.title')}</h2>
                </div>
                {username && (
                  <Link to={`/u/${username}`} className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline">
                    /u/{username} <ExternalLink className="h-3 w-3" />
                  </Link>
                )}
              </div>

              {/* Paper & Ink Avatar Studio */}
              <div className="rounded-xl border border-border bg-background p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                    Paper &amp; Ink Monogram Studio
                  </span>
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {AVATAR_PALETTES.map((pal) => {
                    const uri = buildAvatarDataUri(profile.display_name || username || user.email || 'SD', pal.id);
                    return (
                      <button
                        key={pal.id}
                        type="button"
                        title={`Generate ${pal.label} avatar`}
                        onClick={() => setProfile({ ...profile, avatar_url: uri })}
                        className="group relative h-11 w-11 overflow-hidden rounded-xl border border-border transition-transform hover:scale-105"
                      >
                        <img src={uri} alt={pal.label} className="h-full w-full object-cover" />
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Click any swatch to generate a zero-dependency SVG monogram, or paste an image URL below.
                </p>
              </div>

              <div>
                <Label>{t('account.profile.displayName')}</Label>
                <Input
                  className="mt-1 bg-background"
                  value={profile.display_name ?? ''}
                  onChange={(e) => setProfile({ ...profile, display_name: e.target.value })}
                  placeholder="Ada Lovelace"
                />
              </div>
              <div>
                <Label>{t('account.profile.avatarUrl')}</Label>
                <Input
                  className="mt-1 bg-background font-mono text-xs"
                  value={profile.avatar_url ?? ''}
                  onChange={(e) => setProfile({ ...profile, avatar_url: e.target.value })}
                  placeholder="https://... or generated data:image/svg+xml"
                />
              </div>
              <div>
                <Label>{t('account.profile.website')}</Label>
                <Input
                  className="mt-1 bg-background"
                  value={profile.website ?? ''}
                  onChange={(e) => setProfile({ ...profile, website: e.target.value })}
                  placeholder="https://example.com"
                />
              </div>
              <div>
                <Label>{t('account.profile.bio')}</Label>
                <Textarea
                  className="mt-1 bg-background"
                  value={profile.bio ?? ''}
                  onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
                  placeholder="What are you building in sdev?"
                  rows={3}
                />
              </div>
              <button onClick={saveProfile} disabled={savingProfile} className="btn-ink disabled:opacity-50">
                {savingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {t('account.profile.save')}
              </button>
            </div>
          </TabsContent>

          {/* TAB 2: CLOUD WORKSPACE FILES */}
          <TabsContent value="files" className="mt-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={fileQuery}
                  onChange={(e) => setFileQuery(e.target.value)}
                  placeholder="Filter cloud files by name or code…"
                  className="pl-10 bg-card rounded-full"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setNewFileOpen(true)} className="btn-ink !h-9 !px-4 !text-xs">
                  <Plus className="h-3.5 w-3.5" /> New cloud file
                </button>
              </div>
            </div>

            {filteredFiles.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
                <p className="font-display text-2xl font-bold">
                  {files.length === 0 ? 'No cloud files yet.' : 'No files match your search.'}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Create a file right here or save any workspace file from the IDE.
                </p>
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {filteredFiles.map((f) => {
                  const isPreview = previewFileId === f.id;
                  const isRenaming = renamingId === f.id;
                  return (
                    <div key={f.id} className="rounded-2xl border border-border bg-card p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          {isRenaming ? (
                            <div className="flex items-center gap-1.5">
                              <Input
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                className="h-8 font-mono text-xs bg-background"
                              />
                              <button
                                onClick={() => handleRenameCloudFile(f.id, f.content)}
                                className="btn-ink !h-8 !px-3 !text-xs"
                              >
                                Save
                              </button>
                              <button
                                onClick={() => setRenamingId(null)}
                                className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:text-foreground"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="font-mono text-sm font-semibold truncate">{f.name}</div>
                          )}
                          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                            {f.content.split('\n').length} lines · updated {formatDistanceToNow(new Date(f.updated_at), { addSuffix: true })}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => setPreviewFileId(isPreview ? null : f.id)}
                            title="Preview source"
                            className="btn-line !h-8 !px-2.5 !text-xs"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => { setRenamingId(f.id); setRenameDraft(f.name); }}
                            title="Rename"
                            className="btn-line !h-8 !px-2.5 !text-xs"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => downloadText(f.content, f.name)}
                            title="Download .sdev"
                            className="btn-line !h-8 !px-2.5 !text-xs"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleShareFileAsGist(f.name, f.content)}
                            title="Share as public gist"
                            className="btn-line !h-8 !px-2.5 !text-xs"
                          >
                            <Share2 className="h-3.5 w-3.5" />
                          </button>
                          <button onClick={() => navigate(`/ide?cloud=${f.id}`)} className="btn-ink !h-8 !px-3.5 !text-xs">
                            Open
                          </button>
                          <button
                            onClick={() => handleDeleteFile(f.id, f.name)}
                            aria-label={`Delete ${f.name}`}
                            className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {isPreview && (
                        <div className="ink overflow-hidden rounded-xl border border-border">
                          <SdevCode code={f.content.slice(0, 800)} numbered className="p-3.5 text-[12px] max-h-56 overflow-auto" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* TAB 3: PUBLISHED PACKAGES (LIBRARIES, DIALECTS, EXTENSIONS, CORE PROPOSALS) */}
          <TabsContent value="packages" className="mt-6 space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5">
              <div>
                <h2 className="font-display text-xl font-bold">Your Published Ecosystem</h2>
                <p className="text-sm text-muted-foreground">
                  Manage libraries, dialects, and syntax extensions published under{' '}
                  <code className="font-mono text-xs text-foreground">@{username || 'your-handle'}</code>.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link to="/libraries" className="btn-line !h-9 !px-3.5 !text-xs"><Library className="h-3.5 w-3.5" /> Publish library</Link>
                <Link to="/dialects" className="btn-line !h-9 !px-3.5 !text-xs"><Puzzle className="h-3.5 w-3.5" /> Dialect Studio</Link>
                <Link to="/extensions" className="btn-ink !h-9 !px-3.5 !text-xs"><Plus className="h-3.5 w-3.5" /> New extension</Link>
              </div>
            </div>

            {/* Libraries */}
            <div className="space-y-3">
              <p className="label">Libraries ({myLibraries.length})</p>
              {myLibraries.length === 0 ? (
                <p className="text-sm text-muted-foreground">No libraries published yet.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {myLibraries.map((lib) => (
                    <div key={lib.id} className="rounded-2xl border border-border bg-card p-5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="font-display text-lg font-bold truncate">{lib.name}</div>
                        <div className="font-mono text-xs text-primary truncate">
                          @{username || 'you'}/{lib.slug}@{lib.latest_version}
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                          {lib.download_count} installs · {lib.visibility}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => togglePackageVisibility('libraries', lib.id, lib.visibility)}
                          className="btn-line !h-8 !px-3 !text-xs"
                        >
                          {lib.visibility === 'public' ? 'Make private' : 'Make public'}
                        </button>
                        <button
                          onClick={() => deletePackageRow('libraries', lib.id, lib.name)}
                          className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Cloud Dialects */}
            <div className="space-y-3">
              <p className="label">Cloud Dialects ({myDialectRows.length})</p>
              {myDialectRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No dialects saved to your account yet.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {myDialectRows.map((d) => (
                    <div key={d.id} className="rounded-2xl border border-border bg-card p-5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="font-display text-lg font-bold truncate">{d.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          @{username || 'you'}/{d.slug} · v{d.latest_version} · {d.install_count} installs · {d.visibility}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => navigator.clipboard.writeText(d.share_code).then(() => toast.success('Share code copied'))}
                          className="btn-line !h-8 !px-3 !text-xs"
                          title="Copy share code"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => togglePackageVisibility('dialects', d.id, d.visibility)}
                          className="btn-line !h-8 !px-3 !text-xs"
                        >
                          {d.visibility === 'public' ? 'Private' : 'Publish'}
                        </button>
                        <button
                          onClick={() => deletePackageRow('dialects', d.id, d.name)}
                          className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Extensions & Core Proposals */}
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-3">
                <p className="label">Extensions ({myExtensions.length})</p>
                {myExtensions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No extensions saved yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {myExtensions.map((ext) => (
                      <div key={ext.id} className="rounded-2xl border border-border bg-card p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-display font-bold truncate">{ext.name}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {ext.kind} {ext.symbol ? `(${ext.symbol})` : ''} · {ext.visibility}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => togglePackageVisibility('sdev_extensions', ext.id, ext.visibility)}
                            className="btn-line !h-8 !px-3 !text-xs"
                          >
                            {ext.visibility === 'public' ? 'Private' : 'Publish'}
                          </button>
                          <button
                            onClick={() => deletePackageRow('sdev_extensions', ext.id, ext.name)}
                            className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <p className="label">Core Language Proposals ({coreRequests.length})</p>
                {coreRequests.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No core promotion proposals submitted yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {coreRequests.map((req) => (
                      <div key={req.id} className="rounded-2xl border border-border bg-card p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-display font-bold truncate">{req.title}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            Submitted {formatDistanceToNow(new Date(req.created_at), { addSuffix: true })}
                          </div>
                        </div>
                        <span className="rounded-full border border-border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider">
                          {req.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </TabsContent>

          {/* TAB 4: SHARED GISTS */}
          <TabsContent value="gists" className="mt-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={gistQuery}
                  onChange={(e) => setGistQuery(e.target.value)}
                  placeholder="Search shared programs…"
                  className="pl-10 bg-card rounded-full"
                />
              </div>
              <button
                onClick={() => {
                  setEditingGist(null);
                  setGistDraftTitle('demo.sdev');
                  setGistDraftDesc('');
                  setGistDraftCode(NEW_FILE_TEMPLATES.v2.code);
                  setNewGistOpen(true);
                }}
                className="btn-ink !h-9 !px-4 !text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> New shared program
              </button>
            </div>

            {filteredGists.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
                <p className="font-display text-2xl font-bold">No shared programs yet.</p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredGists.map((g) => {
                  const runRes = inlineRuns[`gist-${g.id}`];
                  return (
                    <div key={g.id} className="rounded-2xl border border-border bg-card p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-display text-lg font-bold truncate">{g.title}</div>
                          <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                            {g.view_count} views · /g/{g.slug}
                          </div>
                          {g.description && <p className="mt-1 text-xs text-muted-foreground">{g.description}</p>}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => runSnippetInline(`gist-${g.id}`, g.content)}
                            disabled={runningId === `gist-${g.id}`}
                            className="btn-line !h-8 !px-2.5 !text-xs"
                            title="Run inline"
                          >
                            {runningId === `gist-${g.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            onClick={() => {
                              setEditingGist(g);
                              setGistDraftTitle(g.title);
                              setGistDraftDesc(g.description ?? '');
                              setGistDraftCode(g.content);
                              setNewGistOpen(true);
                            }}
                            className="btn-line !h-8 !px-2.5 !text-xs"
                            title="Edit shared program"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => copyGistLink(g.slug)}
                            aria-label="Copy gist link"
                            className="btn-line !h-8 !px-2.5 !text-xs"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button onClick={() => navigate(`/g/${g.slug}`)} className="btn-ink !h-8 !px-3.5 !text-xs">
                            View
                          </button>
                          <button
                            onClick={() => handleDeleteGist(g.id)}
                            aria-label="Delete gist"
                            className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      {runRes && (
                        <div className="ink rounded-xl border border-border p-3 font-mono text-xs leading-5">
                          <div className="mb-1 text-[10px] text-[hsl(var(--lime))]">{editionLabel(runRes.edition)} · {runRes.ms.toFixed(1)} ms</div>
                          {runRes.lines.map((l, idx) => <p key={idx}>› {l}</p>)}
                          {runRes.error && <p className="text-[#ff8a7a]">{runRes.error}</p>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* TAB 5: STARRED */}
          <TabsContent value="stars" className="mt-6">
            {stars.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
                <p className="font-display text-2xl font-bold">No starred programs yet.</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Browse <Link to="/explore" className="text-primary underline">Community Explore</Link> to star programs you love.
                </p>
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {stars.map((s) =>
                  s.gists ? (
                    <div key={s.id} className="rounded-2xl border border-border bg-card p-5 space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="font-display text-lg font-bold truncate">{s.gists.title}</div>
                          <div className="mt-0.5 font-mono text-xs text-muted-foreground">/g/{s.gists.slug}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {s.gists.content && (
                            <button
                              onClick={() => openInIde(s.gists!.content, s.gists!.title, navigate)}
                              className="btn-line !h-8 !px-3 !text-xs"
                            >
                              IDE
                            </button>
                          )}
                          <button onClick={() => navigate(`/g/${s.gists!.slug}`)} className="btn-ink !h-8 !px-3.5 !text-xs">
                            View
                          </button>
                          <button
                            onClick={() => handleUnstar(s.id, s.gist_id)}
                            title="Unstar"
                            className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : null,
                )}
              </div>
            )}
          </TabsContent>

          {/* TAB 6: RUN TELEMETRY & HISTORY */}
          <TabsContent value="history" className="mt-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(['all', 'success', 'error'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setHistoryFilter(f)}
                    className={`rounded-full border px-3.5 py-1 font-mono text-xs uppercase tracking-wider transition-colors ${
                      historyFilter === f
                        ? 'border-foreground bg-foreground text-background font-semibold'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {f}
                  </button>
                ))}
                <Input
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Search filename or code…"
                  className="h-8 w-52 bg-card rounded-full text-xs"
                />
              </div>
              {history.length > 0 && (
                <button onClick={clearRunHistory} className="btn-line !h-8 !px-3.5 !text-xs text-destructive">
                  <Trash2 className="h-3.5 w-3.5" /> Clear history
                </button>
              )}
            </div>

            {filteredHistory.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
                <p className="font-display text-2xl font-bold">No matching runs.</p>
              </div>
            ) : (
              filteredHistory.map((h) => (
                <div key={h.id} className="rounded-2xl border border-border bg-card p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold">{h.file_name || 'untitled.sdev'}</span>
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                          h.status === 'success' ? 'bg-[hsl(var(--lime))] text-[hsl(var(--ink))]' : 'bg-destructive/15 text-destructive'
                        }`}
                      >
                        {h.status}
                      </span>
                      <span className="text-muted-foreground">
                        {h.duration_ms ?? 0} ms · {formatDistanceToNow(new Date(h.created_at), { addSuffix: true })}
                      </span>
                      <button
                        onClick={() => openInIde(h.code_snippet, (h.file_name || 'run').replace(/\.sdev$/, ''), navigate)}
                        className="btn-line !h-7 !px-2.5 !text-[11px]"
                      >
                        Open in IDE
                      </button>
                      <button
                        onClick={() => deleteRunEntry(h.id)}
                        className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground hover:text-destructive"
                        aria-label="Delete run entry"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="ink overflow-hidden rounded-xl border border-border">
                    <SdevCode code={h.code_snippet.slice(0, 420)} className="p-3 text-[12px]" />
                  </div>
                  {h.output && (
                    <pre className="rounded-xl border border-border bg-muted/40 p-3 font-mono text-xs text-foreground/85 overflow-x-auto max-h-36">
                      {h.output.slice(0, 600)}
                    </pre>
                  )}
                </div>
              ))
            )}
          </TabsContent>

          {/* TAB 7: SECURITY, SESSIONS & DATA PORTABILITY */}
          <TabsContent value="security" className="mt-6 grid gap-6 lg:grid-cols-2">
            {/* Credentials */}
            <div className="space-y-6 self-start">
              <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
                <p className="label">Authentication &amp; Identities</p>
                <h2 className="font-display text-2xl font-bold">Connected sign-in methods</h2>
                <div className="space-y-2 font-mono text-xs">
                  <div className="flex items-center justify-between rounded-xl border border-border bg-background px-3.5 py-2.5">
                    <span className="text-muted-foreground">Account UUID</span>
                    <button
                      onClick={() => navigator.clipboard.writeText(user.id).then(() => toast.success('User ID copied'))}
                      className="inline-flex items-center gap-1.5 text-foreground hover:text-primary"
                    >
                      {user.id.slice(0, 8)}…{user.id.slice(-4)} <Copy className="h-3 w-3" />
                    </button>
                  </div>
                  {(user.identities ?? []).map((id) => (
                    <div key={id.id} className="flex items-center justify-between rounded-xl border border-border bg-background px-3.5 py-2.5">
                      <span className="capitalize font-semibold">{id.provider}</span>
                      <span className="text-muted-foreground">
                        {id.last_sign_in_at ? `last used ${formatDistanceToNow(new Date(id.last_sign_in_at), { addSuffix: true })}` : 'connected'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <form onSubmit={handleEmailUpdate} className="rounded-2xl border border-border bg-card p-6 space-y-4">
                <p className="label">Email Address</p>
                <h3 className="font-display text-xl font-bold">Change account email</h3>
                <div>
                  <Label>Current: {user.email}</Label>
                  <Input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="new-email@example.com"
                    className="mt-1 bg-background"
                  />
                </div>
                <button type="submit" disabled={updatingEmail || !newEmail.trim()} className="btn-line disabled:opacity-50">
                  {updatingEmail ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Update email
                </button>
              </form>

              <form onSubmit={handlePasswordUpdate} className="rounded-2xl border border-border bg-card p-6 space-y-4">
                <p className="label">Password</p>
                <h3 className="font-display text-xl font-bold">Set or rotate password</h3>
                <p className="text-xs text-muted-foreground">
                  Signed up with Google or GitHub? Setting a password here lets you sign in directly with email + password too.
                </p>
                <div>
                  <Label>New password</Label>
                  <Input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="mt-1 bg-background"
                  />
                  {newPassword.length > 0 && (
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">Strength: {pwStrength.label}</p>
                  )}
                </div>
                <div>
                  <Label>Confirm password</Label>
                  <Input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="mt-1 bg-background"
                  />
                </div>
                <button type="submit" disabled={updatingPw || !newPassword} className="btn-ink disabled:opacity-50">
                  {updatingPw ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Update password
                </button>
              </form>
            </div>

            {/* Data Portability & Sessions */}
            <div className="space-y-6 self-start">
              <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
                <p className="label">Data Portability</p>
                <h2 className="font-display text-2xl font-bold">Backup &amp; restore</h2>
                <p className="text-sm text-muted-foreground">
                  Your code is always yours. Export all cloud files, personal dialects, shared programs, and profile settings as a single JSON archive, or restore them onto any account.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={exportFullBackup} className="btn-ink !h-10">
                    <Download className="h-4 w-4" /> Download JSON archive
                  </button>
                  <button
                    type="button"
                    onClick={() => importInputRef.current?.click()}
                    className="btn-line !h-10"
                  >
                    <Upload className="h-4 w-4" /> Import backup JSON
                  </button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportBackup}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
                <p className="label">Active Sessions</p>
                <h3 className="font-display text-xl font-bold">Global session revoke</h3>
                <p className="text-sm text-muted-foreground">
                  Invalidate refresh tokens across every browser, CLI session, and desktop IDE instance signed into your account.
                </p>
                <button type="button" onClick={() => handleSignOut('global')} className="btn-line !h-10">
                  <LogOut className="h-4 w-4" /> Sign out of all devices
                </button>
              </div>

              <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 space-y-4">
                <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-destructive">
                  <AlertTriangle className="h-4 w-4" /> Workspace Reset
                </div>
                <h3 className="font-display text-xl font-bold">Clear cloud workspace &amp; runs</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Deletes all cloud-synced IDE files, folders, and recorded run history while keeping your <code className="font-mono">@{username || 'handle'}</code> and published packages intact. Type <code className="font-mono font-bold text-foreground">CLEAR</code> to confirm.
                </p>
                <div className="flex gap-2">
                  <Input
                    value={wipeConfirm}
                    onChange={(e) => setWipeConfirm(e.target.value)}
                    placeholder="Type CLEAR"
                    className="font-mono text-xs bg-background max-w-[160px]"
                  />
                  <button
                    type="button"
                    disabled={wiping || wipeConfirm !== 'CLEAR'}
                    onClick={handleWipeWorkspace}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full bg-destructive px-4 text-xs font-semibold text-destructive-foreground disabled:opacity-40"
                  >
                    {wiping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Wipe workspace
                  </button>
                </div>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </main>

      {/* New Cloud File Dialog */}
      <Dialog open={newFileOpen} onOpenChange={setNewFileOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create cloud file</DialogTitle>
            <DialogDescription>Choose a starter edition and save directly into your synced IDE workspace.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Starter edition</Label>
              <Select
                value={newFileTpl}
                onValueChange={(v) => {
                  const key = v as keyof typeof NEW_FILE_TEMPLATES;
                  setNewFileTpl(key);
                  setNewFileName(NEW_FILE_TEMPLATES[key].ext);
                }}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(NEW_FILE_TEMPLATES).map(([k, item]) => (
                    <SelectItem key={k} value={k}>{item.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>File name</Label>
              <Input value={newFileName} onChange={(e) => setNewFileName(e.target.value)} className="mt-1 font-mono" />
            </div>
          </div>
          <DialogFooter>
            <button type="button" onClick={() => setNewFileOpen(false)} className="btn-line !h-9 !px-4 !text-xs">Cancel</button>
            <button type="button" onClick={handleCreateCloudFile} disabled={creatingFile} className="btn-ink !h-9 !px-4 !text-xs">
              {creatingFile && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Create &amp; sync
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Shared Gist Dialog */}
      <Dialog open={newGistOpen} onOpenChange={setNewGistOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingGist ? 'Edit shared program' : 'Share new program'}</DialogTitle>
            <DialogDescription>
              {editingGist ? `Updating /g/${editingGist.slug} in place.` : 'Publish a runnable sdev program link.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Title</Label>
              <Input value={gistDraftTitle} onChange={(e) => setGistDraftTitle(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label>Description (optional)</Label>
              <Input value={gistDraftDesc} onChange={(e) => setGistDraftDesc(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label>sdev Source</Label>
              <Textarea
                value={gistDraftCode}
                onChange={(e) => setGistDraftCode(e.target.value)}
                rows={9}
                className="mt-1 font-mono text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <button type="button" onClick={() => setNewGistOpen(false)} className="btn-line !h-9 !px-4 !text-xs">Cancel</button>
            <button type="button" onClick={handleSaveGistModal} disabled={savingGist} className="btn-ink !h-9 !px-4 !text-xs">
              {savingGist && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {editingGist ? 'Save changes' : 'Publish link'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SiteFooter />
    </div>
  );
}
