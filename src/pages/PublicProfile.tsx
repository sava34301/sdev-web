import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Calendar, Copy, Download, ExternalLink, Globe, Library, Loader2, Package, Puzzle, Share2, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SdevCode } from '@/components/home/SdevCode';
import { ProgramCard, type ShowcaseProgram } from '@/components/community/ProgramCard';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useDialects } from '@/hooks/useDialects';
import { recordDialectInstall } from '@/lib/dialect-install';
import type { DialectSpec } from '@/lang/dialect/spec';
import { hydrateExtension, installExtension } from '@/lang/dialect/extensions';
import { initialsFrom } from '@/lib/avatar';

interface CreatorProfile {
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  website: string | null;
  created_at: string;
}

interface CreatorLibrary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  latest_version: string;
  download_count: number;
  updated_at: string;
}

interface CreatorDialect {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  latest_version: string;
  install_count: number;
  languages: string[];
  spec: DialectSpec;
}

interface CreatorExtension {
  id: string;
  name: string;
  kind: string;
  symbol: string | null;
  precedence: number | null;
  about: string | null;
  source: string;
}

interface CreatorGist {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  content: string;
  view_count: number;
  created_at: string;
}

export default function PublicProfile() {
  const { handle: rawParam } = useParams<{ handle: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { installLocal } = useDialects();

  const cleanHandle = (rawParam ?? '').replace(/^@/, '').trim().toLowerCase();
  const [loading, setLoading] = useState(true);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [joinedAt, setJoinedAt] = useState<string | null>(null);
  const [profile, setProfile] = useState<CreatorProfile | null>(null);
  const [libraries, setLibraries] = useState<CreatorLibrary[]>([]);
  const [dialects, setDialects] = useState<CreatorDialect[]>([]);
  const [extensions, setExtensions] = useState<CreatorExtension[]>([]);
  const [gists, setGists] = useState<CreatorGist[]>([]);

  useEffect(() => {
    if (!cleanHandle) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data: uRow } = await supabase
        .from('usernames')
        .select('user_id, created_at')
        .eq('username', cleanHandle)
        .maybeSingle();

      if (!uRow) {
        if (!cancelled) {
          setOwnerId(null);
          setLoading(false);
        }
        return;
      }

      const uid = uRow.user_id;
      const [profRes, libRes, diaRes, extRes, gistRes] = await Promise.all([
        supabase.from('profiles').select('display_name, avatar_url, bio, website, created_at').eq('user_id', uid).maybeSingle(),
        supabase.from('libraries').select('id, name, slug, description, latest_version, download_count, updated_at').eq('user_id', uid).eq('visibility', 'public').order('download_count', { ascending: false }),
        supabase.from('dialects').select('id, name, slug, description, latest_version, install_count, languages, spec').eq('user_id', uid).eq('visibility', 'public').order('install_count', { ascending: false }),
        supabase.from('sdev_extensions').select('id, name, kind, symbol, precedence, about, source').eq('user_id', uid).eq('visibility', 'public').order('created_at', { ascending: false }),
        supabase.from('gists').select('id, slug, title, description, content, view_count, created_at').eq('user_id', uid).order('created_at', { ascending: false }),
      ]);

      if (cancelled) return;
      setOwnerId(uid);
      setJoinedAt(profRes.data?.created_at ?? uRow.created_at);
      setProfile((profRes.data as CreatorProfile | null) ?? null);
      setLibraries((libRes.data as CreatorLibrary[]) ?? []);
      setDialects((diaRes.data as unknown as CreatorDialect[]) ?? []);
      setExtensions((extRes.data as CreatorExtension[]) ?? []);
      setGists((gistRes.data as CreatorGist[]) ?? []);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [cleanHandle]);

  const isOwnProfile = Boolean(user && ownerId && user.id === ownerId);
  const totalViews = gists.reduce((acc, g) => acc + (g.view_count ?? 0), 0);
  const totalInstalls =
    libraries.reduce((acc, l) => acc + (l.download_count ?? 0), 0) +
    dialects.reduce((acc, d) => acc + (d.install_count ?? 0), 0);

  const installCreatorDialect = (d: CreatorDialect) => {
    if (!d.spec?.meta?.slug) return toast.error('This dialect has no installable spec yet.');
    installLocal(d.spec);
    void recordDialectInstall(d.id).then((count) => {
      if (count === null) return;
      setDialects((current) => current.map((item) => item.id === d.id ? { ...item, install_count: count } : item));
    });
    toast.success(`Installed ${d.name} — activate it in the IDE or My sdev.`);
  };

  const installCreatorExtension = (e: CreatorExtension) => {
    const hydrated = hydrateExtension({
      id: e.id,
      name: e.name,
      kind: e.kind as 'function' | 'operator',
      symbol: e.symbol,
      precedence: e.precedence,
      about: e.about,
      source: e.source,
      visibility: 'public',
    });
    installExtension(hydrated);
    toast.success(`Installed extension "${e.name}" into your IDE.`);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <SiteNav />
        <div className="wrap py-32 flex items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading @{cleanHandle}…
        </div>
      </div>
    );
  }

  if (!ownerId) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col" data-testid="profile-not-found">
        <SEO title={`@${cleanHandle} — not found on sdev`} description="This sdev handle has not been claimed yet." path={`/u/${cleanHandle}`} />
        <SiteNav />
        <main className="wrap flex-1 py-24 text-center">
          <p className="label">Unclaimed Namespace</p>
          <h1 className="mt-4 font-display text-5xl font-extrabold">@{cleanHandle || 'unknown'} is unclaimed.</h1>
          <p className="mt-3 max-w-md mx-auto text-muted-foreground">
            Nobody has registered <code className="font-mono text-foreground">@{cleanHandle}</code> yet. Claim it on your account to publish libraries and dialects under this handle.
          </p>
          <div className="mt-8 flex justify-center gap-3">
            <Link to={user ? '/account' : '/auth?tab=signup'} className="btn-ink">
              Claim @{cleanHandle}
            </Link>
            <Link to="/explore" className="btn-line">Explore community</Link>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  const showcasePrograms: ShowcaseProgram[] = gists.map((g) => ({
    id: g.id,
    title: g.title,
    author: `@${cleanHandle}`,
    code: g.content,
    href: `/g/${g.slug}`,
    views: g.view_count,
  }));

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col" data-testid="public-profile-page">
      <SEO
        title={`${profile?.display_name ? `${profile.display_name} (@${cleanHandle})` : `@${cleanHandle}`} — sdev Creator Profile`}
        description={profile?.bio || `Explore sdev libraries, personal dialects, extensions, and runnable programs published by @${cleanHandle}.`}
        path={`/u/${cleanHandle}`}
      />
      <SiteNav />

      <section className="wrap pt-12 sm:pt-16">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-foreground/15 pb-4 font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
          <Link to="/explore" className="inline-flex items-center gap-1.5 hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> Community
          </Link>
          <span>Creator Namespace · @{cleanHandle}</span>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-8 flex flex-col sm:flex-row items-start gap-6">
            {profile?.avatar_url ? (
              <img
                src={profile.avatar_url}
                alt={profile.display_name || `@${cleanHandle}`}
                className="h-24 w-24 shrink-0 rounded-3xl object-cover border border-border"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
              />
            ) : (
              <div className="grid h-24 w-24 shrink-0 place-items-center rounded-3xl border border-border bg-[hsl(var(--ink))] font-display text-3xl font-extrabold text-[hsl(var(--lime))]">
                {initialsFrom(profile?.display_name || cleanHandle)}
              </div>
            )}

            <div className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
                  {profile?.display_name || `@${cleanHandle}`}
                </h1>
                <span className="rounded-full bg-[hsl(var(--lime))] px-3 py-0.5 font-mono text-xs font-semibold text-[hsl(var(--ink))]">
                  @{cleanHandle}
                </span>
              </div>

              {profile?.bio && (
                <p className="max-w-2xl text-base leading-relaxed text-foreground/85">{profile.bio}</p>
              )}

              <div className="flex flex-wrap items-center gap-4 font-mono text-xs text-muted-foreground">
                {joinedAt && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" /> Joined {new Date(joinedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
                  </span>
                )}
                {profile?.website && (
                  <a
                    href={profile.website.startsWith('http') ? profile.website : `https://${profile.website}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-primary hover:underline"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    {profile.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 flex flex-wrap gap-2 lg:justify-end">
            <button
              onClick={() => {
                navigator.clipboard.writeText(`${window.location.origin}/u/${cleanHandle}`);
                toast.success('Profile URL copied');
              }}
              className="btn-line !h-10"
            >
              <Share2 className="h-4 w-4" /> Share profile
            </button>
            {isOwnProfile && (
              <Link to="/account" className="btn-ink !h-10">
                <UserCheck className="h-4 w-4" /> Edit account
              </Link>
            )}
          </div>
        </div>

        {/* Creator Metrics Band */}
        <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Shared programs', String(gists.length), `${totalViews} total views`],
            ['Libraries', String(libraries.length), `use "@${cleanHandle}/…"`],
            ['Dialects', String(dialects.length), `${totalInstalls} package installs`],
            ['Extensions', String(extensions.length), 'operators & macros'],
          ].map(([k, v, sub]) => (
            <div key={k} className="rounded-2xl border border-border bg-card p-4">
              <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{k}</div>
              <div className="mt-1 font-display text-3xl font-extrabold tabular-nums">{v}</div>
              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">{sub}</div>
            </div>
          ))}
        </div>
      </section>

      <main className="wrap flex-1 py-12 pb-24">
        <Tabs defaultValue={gists.length > 0 ? 'programs' : libraries.length > 0 ? 'libraries' : 'programs'}>
          <TabsList className="flex-wrap h-auto gap-1">
            <TabsTrigger value="programs">Programs ({gists.length})</TabsTrigger>
            <TabsTrigger value="libraries"><Library className="h-3.5 w-3.5 mr-1.5" />Libraries ({libraries.length})</TabsTrigger>
            <TabsTrigger value="dialects"><Puzzle className="h-3.5 w-3.5 mr-1.5" />Dialects ({dialects.length})</TabsTrigger>
            <TabsTrigger value="extensions"><Package className="h-3.5 w-3.5 mr-1.5" />Extensions ({extensions.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="programs" className="mt-6">
            {showcasePrograms.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
                <p className="font-display text-2xl font-bold">No public programs shared yet.</p>
              </div>
            ) : (
              <div className="columns-1 gap-5 md:columns-2 xl:columns-3">
                {showcasePrograms.map((p, i) => (
                  <ProgramCard key={p.id} p={p} index={i} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="libraries" className="mt-6">
            {libraries.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
                <p className="font-display text-2xl font-bold">No public libraries published yet.</p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {libraries.map((lib) => {
                  const importLine = `use "@${cleanHandle}/${lib.slug}@${lib.latest_version}"`;
                  return (
                    <article key={lib.id} className="rounded-2xl border border-border bg-card p-6 flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="font-display text-xl font-bold">{lib.name}</h3>
                            <p className="font-mono text-xs text-primary">@{cleanHandle}/{lib.slug}@{lib.latest_version}</p>
                          </div>
                          <span className="rounded-full border border-border px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {lib.download_count} installs
                          </span>
                        </div>
                        {lib.description && <p className="mt-3 text-sm text-muted-foreground">{lib.description}</p>}
                      </div>
                      <div className="mt-5 space-y-3">
                        <div className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs">
                          <span className="truncate">{importLine}</span>
                          <button
                            onClick={() => navigator.clipboard.writeText(importLine).then(() => toast.success('Import statement copied'))}
                            className="ml-2 text-muted-foreground hover:text-foreground"
                            aria-label="Copy import line"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => navigate('/libraries')}
                            className="btn-line !h-8 !px-3.5 !text-xs"
                          >
                            Open in Libraries <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="dialects" className="mt-6">
            {dialects.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
                <p className="font-display text-2xl font-bold">No public dialects published yet.</p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {dialects.map((d) => (
                  <article key={d.id} className="rounded-2xl border border-border bg-card p-6 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-display text-xl font-bold">{d.name}</h3>
                          <p className="font-mono text-xs text-primary">#!dialect @{cleanHandle}/{d.slug}</p>
                        </div>
                        <span className="rounded-full border border-border px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          v{d.latest_version} · {d.install_count} installs
                        </span>
                      </div>
                      {d.description && <p className="mt-3 text-sm text-muted-foreground">{d.description}</p>}
                    </div>
                    <div className="mt-5 flex items-center gap-2 pt-3 border-t border-border">
                      <button onClick={() => installCreatorDialect(d)} className="btn-ink !h-8 !px-3.5 !text-xs">
                        <Download className="h-3.5 w-3.5" /> Install dialect
                      </button>
                      <button
                        onClick={() => navigator.clipboard.writeText(`@${cleanHandle}/${d.slug}`).then(() => toast.success('Dialect address copied'))}
                        className="btn-line !h-8 !px-3 !text-xs"
                      >
                        <Copy className="h-3.5 w-3.5" /> @{cleanHandle}/{d.slug}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="extensions" className="mt-6">
            {extensions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-foreground/25 bg-card/50 p-10 text-center">
                <p className="font-display text-2xl font-bold">No public extensions published yet.</p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {extensions.map((ext) => (
                  <article key={ext.id} className="rounded-2xl border border-border bg-card p-6 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-display text-xl font-bold">{ext.name}</h3>
                          <p className="font-mono text-xs text-muted-foreground">
                            {ext.kind} {ext.symbol ? `· symbol "${ext.symbol}"` : ''}
                          </p>
                        </div>
                        <button onClick={() => installCreatorExtension(ext)} className="btn-ink !h-8 !px-3.5 !text-xs">
                          <Download className="h-3.5 w-3.5" /> Install
                        </button>
                      </div>
                      {ext.about && <p className="mt-2 text-sm text-muted-foreground">{ext.about}</p>}
                      {ext.source && (
                        <div className="ink mt-4 overflow-hidden rounded-xl border border-border">
                          <SdevCode code={ext.source.trim().slice(0, 400)} className="p-3.5 text-[12px]" />
                        </div>
                      )}
                    </div>
                    <div className="mt-4 pt-3 border-t border-border flex justify-end">
                      <Link to="/extensions" className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground hover:text-foreground">
                        Open Extensions Workbench <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </main>

      <SiteFooter />
    </div>
  );
}
