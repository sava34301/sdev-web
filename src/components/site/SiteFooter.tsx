import { Link } from 'react-router-dom';
import { useSitePreferences } from '@/contexts/SitePreferencesContext';
import type { SiteTranslationKey } from '@/lib/site-i18n';
import { SdevMark } from './SdevMark';
import releaseInfo from '../../../release.json';
import { openCookieSettings } from '@/lib/cookie-settings';

const COLS: { headingKey: SiteTranslationKey; links: [SiteTranslationKey, string][] }[] = [
  {
    headingKey: 'footer.col.build',
    links: [
      ['footer.link.webIde', '/ide'],
      ['footer.link.cli', '/downloads/sdev.mjs'],
      ['footer.link.vscode', '/downloads/sdev-language.vsix'],
      ['footer.link.wasm', '/downloads/sdev-seed.wasm'],
    ],
  },
  {
    headingKey: 'footer.col.learn',
    links: [
      ['footer.link.prismV2', '/v2'],
      ['footer.link.cortex', '/cortex'],
      ['footer.link.noSyntax', '/syntax-free'],
      ['footer.link.docs', '/docs'],
      ['footer.link.bookEn', '/sdev-book-en.pdf'],
      ['footer.link.bookBg', '/sdev-book-bg.pdf'],
      ['footer.link.selfHostGuide', '/docs/self-hosting-design-guide'],
    ],
  },
  {
    headingKey: 'footer.col.ecosystem',
    links: [
      ['footer.link.dialects', '/dialects'],
      ['footer.link.libraries', '/libraries'],
      ['footer.link.extensions', '/extensions'],
      ['footer.link.community', '/explore'],
      ['footer.link.mySdev', '/my'],
      ['footer.link.donate', '/donate'],
    ],
  },
  {
    headingKey: 'footer.col.accountLegal',
    links: [
      ['footer.link.signIn', '/auth'],
      ['footer.link.account', '/account'],
      ['footer.link.privacy', '/privacy'],
      ['footer.link.terms', '/terms'],
    ],
  },
];

export function SiteFooter() {
  const { t } = useSitePreferences();

  return (
    <footer data-testid="site-footer" className="ink border-t border-border">
      <div className="wrap pt-20 pb-10">
        <div className="grid gap-12 md:grid-cols-12">
          <div className="md:col-span-4">
            <Link to="/" className="inline-flex items-center gap-3">
              <SdevMark size={32} />
              <span className="font-display text-2xl font-bold">sdev</span>
            </Link>
            <p className="mt-5 max-w-xs text-sm text-muted-foreground leading-relaxed">
              {t('footer.tagline')}
            </p>
            <p className="mt-8 inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 font-mono text-xs text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--lime))]" />{' '}
              {t('footer.versionNote', { version: releaseInfo.version })}
            </p>
          </div>
          {COLS.map((c) => (
            <div key={c.headingKey} className="md:col-span-2">
              <p className="label mb-4">{t(c.headingKey)}</p>
              <ul className="space-y-2.5">
                {c.links.map(([labelKey, href]) => (
                  <li key={labelKey}>
                    {href.includes('.') ? (
                      <a href={href} className="text-sm text-foreground/80 hover:text-[hsl(var(--lime))] transition-colors">
                        {t(labelKey)}
                      </a>
                    ) : (
                      <Link to={href} className="text-sm text-foreground/80 hover:text-[hsl(var(--lime))] transition-colors">
                        {t(labelKey)}
                      </Link>
                    )}
                  </li>
                ))}
                {c.headingKey === 'footer.col.accountLegal' && (
                  <li>
                    <button type="button" onClick={openCookieSettings} className="text-sm text-foreground/80 hover:text-[hsl(var(--lime))] transition-colors">
                      Cookie settings
                    </button>
                  </li>
                )}
              </ul>
            </div>
          ))}
        </div>
        <p aria-hidden="true" className="mt-20 select-none font-display font-extrabold leading-[0.78] tracking-[-0.06em] text-[26vw] md:text-[19vw] text-foreground/[0.07]">
          sdev
        </p>
        <div className="mt-6 flex flex-col gap-2 border-t border-border pt-6 font-mono text-xs text-muted-foreground sm:flex-row sm:justify-between">
          <span>{t('footer.bottomLeft')}</span>
          <span>{t('footer.bottomRight')}</span>
        </div>
      </div>
    </footer>
  );
}
