import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ArrowUpRight, Check, ChevronDown, Eye, Globe, Heart, KeyRound, LogOut, Menu, Moon, Package, Sun, UserCircle, X } from 'lucide-react';
import { useAuthContext } from '@/contexts/AuthContext';
import { useSitePreferences } from '@/contexts/SitePreferencesContext';
import { SITE_LANGUAGES, type SiteTranslationKey } from '@/lib/site-i18n';
import { initialsFrom } from '@/lib/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SdevMark } from './SdevMark';
import { openSpotlight } from '@/lib/site-tools';
import { Search } from 'lucide-react';

export const SITE_LINKS: readonly { to: string; labelKey: SiteTranslationKey; testId: string }[] = [
  { to: '/v2', labelKey: 'nav.v2', testId: 'prism v2' },
  { to: '/cortex', labelKey: 'nav.cortex', testId: 'cortex' },
  { to: '/syntax-free', labelKey: 'nav.noSyntax', testId: 'no-syntax' },
  { to: '/docs', labelKey: 'nav.docs', testId: 'docs' },
  { to: '/dialects', labelKey: 'nav.dialects', testId: 'dialects' },
  { to: '/libraries', labelKey: 'nav.libraries', testId: 'libraries' },
  { to: '/extensions', labelKey: 'nav.extensions', testId: 'extensions' },
  { to: '/explore', labelKey: 'nav.community', testId: 'community' },
  { to: '/donate', labelKey: 'nav.donate', testId: 'donate' },
];

export function SiteNav() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const auth = useAuthContext();
  const { lang, setLang, t, theme, toggleTheme } = useSitePreferences();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  const currentLang = SITE_LANGUAGES.find((item) => item.code === lang) ?? SITE_LANGUAGES[0];
  const themeToggleLabel = theme === 'dark' ? t('nav.switchToLight') : t('nav.switchToDark');

  return (
    <header data-testid="site-nav" className="sticky top-0 z-50 border-b border-border bg-background/85 backdrop-blur-md">
      <div className="wrap !max-w-[1600px] flex h-16 items-center gap-3 2xl:gap-6">
        <Link to="/" data-testid="site-nav-logo" className="flex shrink-0 items-center gap-2.5">
          <SdevMark size={28} className="rounded-[7px] ring-1 ring-border dark:ring-foreground/20" />
          <span className="font-display text-[19px] font-bold tracking-tight">sdev</span>
        </Link>

        <button onClick={openSpotlight} aria-label="Search website" className="ml-auto inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-border bg-card/70 px-3 text-xs text-muted-foreground hover:text-foreground min-[1400px]:ml-2"><Search className="h-3.5 w-3.5"/><span className="hidden sm:inline">Search anything</span><kbd className="hidden font-mono text-[10px] sm:inline">⌘ / Ctrl K</kbd></button>
        <nav className="hidden min-[1400px]:flex min-w-0 items-center gap-0.5 2xl:gap-1" aria-label="Main">
          {SITE_LINKS.map((l) => {
            const label = t(l.labelKey);
            const isDonate = l.to === '/donate';
            return (
              <NavLink
                key={l.to}
                to={l.to}
                data-testid={`site-nav-${l.testId}`}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 whitespace-nowrap px-2 2xl:px-2.5 py-1.5 text-[12.5px] 2xl:text-sm rounded-full transition-colors ${
                    isActive
                      ? 'bg-foreground/[0.08] text-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground'
                  }`
                }
              >
                {isDonate && <Heart className="h-3.5 w-3.5 text-primary shrink-0" />}
                <span>{label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="ml-auto hidden min-[1400px]:flex shrink-0 items-center gap-1.5 2xl:gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-testid="site-nav-lang-switcher"
                aria-label={t('nav.language')}
                className="inline-flex h-8 2xl:h-9 items-center gap-1.5 rounded-full border border-border bg-card/70 px-2.5 font-mono text-[11px] font-medium text-foreground transition-colors hover:border-foreground/40"
              >
                <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                <span>{currentLang.shortLabel}</span>
                <ChevronDown className="h-3 w-3 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {SITE_LANGUAGES.map((item) => (
                <DropdownMenuItem
                  key={item.code}
                  data-testid={`site-nav-lang-${item.code}`}
                  onClick={() => setLang(item.code)}
                  className="flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-[11px] opacity-70">{item.shortLabel}</span>
                    <span>{item.nativeName}</span>
                  </span>
                  {lang === item.code && <Check className="h-3.5 w-3.5" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            data-testid="site-nav-theme-toggle"
            onClick={toggleTheme}
            aria-label={themeToggleLabel}
            title={themeToggleLabel}
            className="grid h-8 w-8 2xl:h-9 2xl:w-9 place-items-center rounded-full border border-border bg-card/70 text-foreground transition-colors hover:border-foreground/40"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <NavLink
            to="/my"
            data-testid="site-nav-my"
            className={({ isActive }) =>
              `whitespace-nowrap px-2 2xl:px-2.5 py-1.5 text-[12.5px] 2xl:text-sm rounded-full transition-colors ${
                isActive ? 'bg-foreground/[0.08] text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'
              }`
            }
          >
            {t('nav.mySdev')}
          </NavLink>

          {auth?.user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-testid="site-nav-account"
                  className="inline-flex h-8 2xl:h-9 items-center gap-2 rounded-full border border-border bg-card/70 pl-1.5 pr-2.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/40"
                >
                  {auth.profile?.avatar_url ? (
                    <img
                      src={auth.profile.avatar_url}
                      alt={auth.profile.display_name || 'avatar'}
                      className="h-5 w-5 rounded-full object-cover"
                    />
                  ) : (
                    <span className="grid h-5 w-5 place-items-center rounded-full bg-[hsl(var(--ink))] font-mono text-[9px] font-bold text-[hsl(var(--lime))]">
                      {initialsFrom(auth.profile?.display_name || auth.username || auth.user.email || 'SD')}
                    </span>
                  )}
                  <span className="max-w-[80px] 2xl:max-w-[96px] truncate font-mono text-[11px]">
                    {auth.username ? `@${auth.username}` : (auth.profile?.display_name || t('nav.account'))}
                  </span>
                  <ChevronDown className="h-3 w-3 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="space-y-0.5">
                  <div className="truncate text-xs font-semibold text-foreground">
                    {auth.profile?.display_name || (auth.username ? `@${auth.username}` : auth.user.email)}
                  </div>
                  <div className="truncate font-mono text-[10px] font-normal text-muted-foreground">
                    {auth.user.email}
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild className="cursor-pointer gap-2 text-xs">
                  <Link to="/account">
                    <UserCircle className="h-3.5 w-3.5 text-primary" /> {t('nav.account')}
                  </Link>
                </DropdownMenuItem>
                {auth.username && (
                  <DropdownMenuItem asChild className="cursor-pointer gap-2 text-xs">
                    <Link to={`/u/${auth.username}`}>
                      <Eye className="h-3.5 w-3.5 text-primary" /> Public profile (@{auth.username})
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild className="cursor-pointer gap-2 text-xs">
                  <Link to="/account?tab=packages">
                    <Package className="h-3.5 w-3.5 text-primary" /> My packages
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="cursor-pointer gap-2 text-xs">
                  <Link to="/account?tab=security">
                    <KeyRound className="h-3.5 w-3.5 text-primary" /> Security &amp; backup
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => void auth.signOut('local')}
                  className="cursor-pointer gap-2 text-xs text-destructive focus:text-destructive"
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Link
              to="/auth"
              data-testid="site-nav-account"
              className="whitespace-nowrap px-2 2xl:px-2.5 py-1.5 text-[12.5px] 2xl:text-sm text-muted-foreground hover:text-foreground"
            >
              {t('nav.signIn')}
            </Link>
          )}

          <Link
            to="/ide"
            data-testid="site-nav-open-ide"
            className="btn-ink !h-9 2xl:!h-10 !px-3.5 2xl:!px-4 whitespace-nowrap !text-xs 2xl:!text-sm"
          >
            {t('nav.openIde')} <ArrowUpRight className="h-3.5 w-3.5 2xl:h-4 2xl:w-4" />
          </Link>
        </div>

        <div className="ml-auto flex min-[1400px]:hidden items-center gap-2">
          <button
            type="button"
            data-testid="site-nav-theme-toggle-mobile"
            onClick={toggleTheme}
            aria-label={themeToggleLabel}
            title={themeToggleLabel}
            className="grid h-10 w-10 place-items-center rounded-full border border-border bg-card/70 text-foreground"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            data-testid="site-nav-menu"
            aria-label={t('nav.menu')}
            onClick={() => setOpen((o) => !o)}
            className="grid h-10 w-10 place-items-center rounded-full border border-border"
          >
            {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {open && (
        <div data-testid="site-nav-mobile" className="min-[1400px]:hidden border-t border-border bg-background">
          <div className="wrap py-6 flex flex-col">
            {SITE_LINKS.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                data-testid={`site-nav-mobile-${l.testId}`}
                className="flex items-center justify-between py-3 font-display text-3xl font-bold border-b border-border"
              >
                <span>{t(l.labelKey)}</span>
                {l.to === '/donate' && <Heart className="h-5 w-5 text-primary" />}
              </Link>
            ))}
            <Link to="/my" className="py-3 font-display text-3xl font-bold border-b border-border">
              {t('nav.mySdev')}
            </Link>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('nav.language')}>
                {SITE_LANGUAGES.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => setLang(item.code)}
                    className={`rounded-full border px-3 py-1 font-mono text-xs transition-colors ${
                      lang === item.code
                        ? 'border-foreground bg-foreground text-background font-semibold'
                        : 'border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {item.shortLabel}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex items-center gap-2 rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-foreground"
              >
                {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span>{theme === 'dark' ? t('nav.light') : t('nav.dark')}</span>
              </button>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/ide" className="btn-ink">
                {t('nav.openIde')} <ArrowUpRight className="h-4 w-4" />
              </Link>
              <Link to={auth?.user ? '/account' : '/auth'} className="btn-line">
                {auth?.user ? t('nav.account') : t('nav.signIn')}
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
