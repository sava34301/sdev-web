import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  getStoredSiteLang,
  isSiteLang,
  persistSiteLang,
  SITE_LANG_STORAGE_KEY,
  translateSite,
  type SiteLang,
  type SiteTranslationKey,
} from '@/lib/site-i18n';

export const SITE_THEME_STORAGE_KEY = 'sdev_site_theme';

export type SiteTheme = 'light' | 'dark';

export interface SitePreferencesContextValue {
  lang: SiteLang;
  setLang: (next: SiteLang) => void;
  t: (key: SiteTranslationKey | string, vars?: Record<string, string | number>) => string;
  theme: SiteTheme;
  setTheme: (next: SiteTheme) => void;
  toggleTheme: () => void;
}

function isSiteTheme(value: unknown): value is SiteTheme {
  return value === 'light' || value === 'dark';
}

function getStoredSiteTheme(): SiteTheme {
  if (typeof localStorage === 'undefined') return 'light';
  try {
    const raw = localStorage.getItem(SITE_THEME_STORAGE_KEY);
    return isSiteTheme(raw) ? raw : 'light';
  } catch {
    return 'light';
  }
}

function persistSiteTheme(theme: SiteTheme): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SITE_THEME_STORAGE_KEY, theme);
  } catch {
    /* ignore storage quota or privacy-mode errors */
  }
}

function applyThemeToDom(theme: SiteTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? '#0e1110' : '#f7f6f2');
  }
}

function applyLangToDom(lang: SiteLang): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
}

const DEFAULT_VALUE: SitePreferencesContextValue = {
  lang: 'en',
  setLang: () => {},
  t: (key, vars) => translateSite('en', key, vars),
  theme: 'light',
  setTheme: () => {},
  toggleTheme: () => {},
};

const SitePreferencesContext = createContext<SitePreferencesContextValue | null>(null);

export function SitePreferencesProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<SiteLang>(() => {
    const initial = getStoredSiteLang();
    applyLangToDom(initial);
    return initial;
  });

  const [theme, setThemeState] = useState<SiteTheme>(() => {
    const initial = getStoredSiteTheme();
    applyThemeToDom(initial);
    return initial;
  });

  useEffect(() => {
    applyLangToDom(lang);
    persistSiteLang(lang);
  }, [lang]);

  useEffect(() => {
    applyThemeToDom(theme);
    persistSiteTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === SITE_LANG_STORAGE_KEY && isSiteLang(e.newValue)) {
        setLangState(e.newValue);
      } else if (e.key === SITE_THEME_STORAGE_KEY && isSiteTheme(e.newValue)) {
        setThemeState(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setLang = useCallback((next: SiteLang) => {
    setLangState(next);
  }, []);

  const setTheme = useCallback((next: SiteTheme) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const t = useCallback(
    (key: SiteTranslationKey | string, vars?: Record<string, string | number>) =>
      translateSite(lang, key, vars),
    [lang],
  );

  const value = useMemo<SitePreferencesContextValue>(
    () => ({ lang, setLang, t, theme, setTheme, toggleTheme }),
    [lang, setLang, t, theme, setTheme, toggleTheme],
  );

  return <SitePreferencesContext.Provider value={value}>{children}</SitePreferencesContext.Provider>;
}

export function useSitePreferences(): SitePreferencesContextValue {
  return useContext(SitePreferencesContext) ?? DEFAULT_VALUE;
}
