import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ExternalLink,
  GraduationCap,
  Heart,
  HeartHandshake,
  HeartPulse,
  Home,
  Laptop,
  ShieldCheck,
  Stethoscope,
  Users,
} from 'lucide-react';
import { SEO } from '@/components/SEO';
import { SiteNav } from '@/components/site/SiteNav';
import { SiteFooter } from '@/components/site/SiteFooter';
import { useSitePreferences } from '@/contexts/SitePreferencesContext';
import { useReveal } from '@/hooks/useReveal';
import type { SiteTranslationKey } from '@/lib/site-i18n';

type CauseCategory = 'education' | 'relief' | 'families';
type CauseFilter = 'all' | CauseCategory;
type GuideAmount = 10 | 25 | 50 | 100;

interface CharityEntry {
  id: 'unicef' | 'redcross' | 'sos' | 'teach' | 'khan' | 'msf';
  category: CauseCategory;
  donateUrl: string;
  siteUrl: string;
  domain: string;
  icon: typeof Heart;
}

const CHARITIES: readonly CharityEntry[] = [
  {
    id: 'unicef',
    category: 'families',
    donateUrl: 'https://dari.unicef.bg/',
    siteUrl: 'https://www.unicef.org/bulgaria/',
    domain: 'dari.unicef.bg',
    icon: Users,
  },
  {
    id: 'redcross',
    category: 'relief',
    donateUrl: 'https://www.redcross.bg/',
    siteUrl: 'https://www.redcross.bg/',
    domain: 'redcross.bg',
    icon: HeartPulse,
  },
  {
    id: 'sos',
    category: 'families',
    donateUrl: 'https://sosbg.org/',
    siteUrl: 'https://sosbg.org/',
    domain: 'sosbg.org',
    icon: Home,
  },
  {
    id: 'teach',
    category: 'education',
    donateUrl: 'https://zaednovchas.bg/',
    siteUrl: 'https://zaednovchas.bg/',
    domain: 'zaednovchas.bg',
    icon: GraduationCap,
  },
  {
    id: 'khan',
    category: 'education',
    donateUrl: 'https://donate.khanacademy.org/',
    siteUrl: 'https://www.khanacademy.org/',
    domain: 'donate.khanacademy.org',
    icon: BookOpen,
  },
  {
    id: 'msf',
    category: 'relief',
    donateUrl: 'https://give.doctorswithoutborders.org/',
    siteUrl: 'https://www.doctorswithoutborders.org/',
    domain: 'give.doctorswithoutborders.org',
    icon: Stethoscope,
  },
] as const;

const GUIDE_AMOUNTS: readonly GuideAmount[] = [10, 25, 50, 100] as const;

const FILTER_OPTIONS: readonly { id: CauseFilter; labelKey: SiteTranslationKey }[] = [
  { id: 'all', labelKey: 'donate.filter.all' },
  { id: 'education', labelKey: 'donate.filter.education' },
  { id: 'relief', labelKey: 'donate.filter.relief' },
  { id: 'families', labelKey: 'donate.filter.families' },
] as const;

const CAUSE_PILLARS: readonly { id: CauseCategory; labelKey: SiteTranslationKey }[] = [
  { id: 'education', labelKey: 'donate.filter.education' },
  { id: 'relief', labelKey: 'donate.filter.relief' },
  { id: 'families', labelKey: 'donate.filter.families' },
] as const;

export default function Donate() {
  const { t } = useSitePreferences();
  const [filter, setFilter] = useState<CauseFilter>('all');
  const [guideAmount, setGuideAmount] = useState<GuideAmount>(25);
  const [guideCause, setGuideCause] = useState<CauseCategory>('education');
  useReveal();

  const visibleCharities = useMemo(
    () => (filter === 'all' ? CHARITIES : CHARITIES.filter((c) => c.category === filter)),
    [filter],
  );

  const recommendedCharity = useMemo(
    () => CHARITIES.find((c) => c.category === guideCause) ?? CHARITIES[0],
    [guideCause],
  );

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="donate-page">
      <SEO title={t('donate.seoTitle')} description={t('donate.seoDesc')} path="/donate" />
      <SiteNav />

      <main>
        {/* Hero */}
        <section className="wrap pt-12 pb-16 sm:pt-16">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-foreground/15 pb-4 font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
            <span>{t('donate.topLeft')}</span>
            <span>{t('donate.topRight')}</span>
          </div>

          <div className="grid gap-10 pt-10 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-8">
              <div className="inline-flex items-center gap-2 rounded-full border border-foreground/15 bg-[hsl(var(--lime)/0.3)] px-3.5 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-foreground dark:border-[hsl(var(--lime)/0.35)] dark:bg-[hsl(var(--lime)/0.16)] dark:text-[hsl(var(--lime))]">
                <HeartHandshake className="h-3.5 w-3.5" />
                {t('donate.badge')}
              </div>

              <h1 className="mt-6 font-display text-5xl font-extrabold leading-[0.94] tracking-[-0.04em] sm:text-6xl lg:text-7xl">
                {t('donate.heroTitlePre')}{' '}
                <span className="serif-i font-normal text-primary">{t('donate.heroTitleAccent')}</span>
              </h1>

              <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
                {t('donate.heroLead')}
              </p>

              <div className="mt-8 flex flex-wrap gap-3">
                <a href="#causes" data-testid="donate-browse-causes" className="btn-ink">
                  {t('donate.heroExploreCauses')} <ArrowDown className="h-4 w-4" />
                </a>
                <Link to="/" className="btn-line">
                  {t('donate.heroBackHome')}
                </Link>
              </div>
            </div>

            <dl className="border-t border-foreground/15 lg:col-span-4">
              {[
                ['0%', t('donate.stat.toSdev.k'), t('donate.stat.toSdev.d')],
                ['100%', t('donate.stat.toPeople.k'), t('donate.stat.toPeople.d')],
                ['3', t('donate.stat.pillars.k'), t('donate.stat.pillars.d')],
              ].map(([value, label, detail]) => (
                <div key={label} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 border-b border-foreground/15 py-4">
                  <dt className="text-sm font-medium">
                    {label}
                    <span className="block text-xs font-normal text-muted-foreground">{detail}</span>
                  </dt>
                  <dd className="font-display text-4xl font-bold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Zero-middleman commitment banner */}
        <section className="wrap pb-16">
          <div className="ink rv rounded-3xl border border-border p-7 sm:p-10">
            <div className="grid gap-8 lg:grid-cols-12 lg:items-end border-b border-border pb-8">
              <div className="lg:col-span-7">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[hsl(var(--lime))]">
                  {t('donate.pledge.kicker')}
                </p>
                <h2 className="mt-3 font-display text-3xl font-bold leading-tight sm:text-4xl">
                  {t('donate.pledge.title')}
                </h2>
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground lg:col-span-5">
                {t('donate.pledge.body')}
              </p>
            </div>

            <div className="mt-8 grid gap-6 md:grid-cols-3">
              <div className="rounded-2xl border border-border bg-card/40 p-5">
                <Heart className="h-5 w-5 text-[hsl(var(--lime))]" />
                <h3 className="mt-4 font-display text-xl font-bold">{t('donate.pledge.item1.title')}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t('donate.pledge.item1.desc')}</p>
              </div>
              <div className="rounded-2xl border border-border bg-card/40 p-5">
                <Laptop className="h-5 w-5 text-[hsl(var(--lime))]" />
                <h3 className="mt-4 font-display text-xl font-bold">{t('donate.pledge.item2.title')}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t('donate.pledge.item2.desc')}</p>
              </div>
              <div className="rounded-2xl border border-border bg-card/40 p-5">
                <ShieldCheck className="h-5 w-5 text-[hsl(var(--lime))]" />
                <h3 className="mt-4 font-display text-xl font-bold">{t('donate.pledge.item3.title')}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t('donate.pledge.item3.desc')}</p>
              </div>
            </div>
          </div>
        </section>

        {/* Vetted humanitarian organizations */}
        <section id="causes" className="wrap py-12 sm:py-16">
          <div className="grid gap-6 border-t border-foreground/20 pt-6 md:grid-cols-12">
            <p className="label md:col-span-3">{t('donate.causes.kicker')}</p>
            <h2 className="md:col-span-9 font-display text-4xl font-bold leading-[1.02] sm:text-5xl">
              {t('donate.causes.titlePre')}{' '}
              <span className="serif-i font-normal text-primary">{t('donate.causes.titleAccent')}</span>
            </h2>
          </div>

          {/* Interactive cause filter */}
          <div className="mt-8 flex flex-wrap gap-2" role="group" aria-label={t('donate.causes.kicker')}>
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`donate-filter-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setFilter(opt.id)}
                  className={`rounded-full border px-4 py-2 text-xs font-medium transition-colors ${
                    active
                      ? 'border-foreground bg-foreground text-background'
                      : 'border-border bg-card text-muted-foreground hover:border-foreground/40 hover:text-foreground'
                  }`}
                >
                  {t(opt.labelKey)}
                </button>
              );
            })}
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3" data-testid="donate-charities-grid">
            {visibleCharities.map((org) => {
              const Icon = org.icon;
              return (
                <article
                  key={org.id}
                  data-testid={`donate-card-${org.id}`}
                  className="flex flex-col rounded-2xl border border-border bg-card p-6 transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-foreground/40"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border bg-muted text-primary">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-full border border-border bg-background px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      {t(`donate.org.${org.id}.tag`)}
                    </span>
                  </div>

                  <h3 className="mt-5 font-display text-2xl font-bold leading-snug">
                    {t(`donate.org.${org.id}.name`)}
                  </h3>
                  <p className="mt-1 font-mono text-[11px] text-primary">
                    {t('donate.card.regionLabel')}: {t(`donate.org.${org.id}.region`)}
                  </p>

                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    {t(`donate.org.${org.id}.desc`)}
                  </p>

                  <div className="mt-4 rounded-xl border border-border bg-background/70 p-3 text-xs leading-relaxed text-muted-foreground">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-foreground">
                      {t('donate.card.impactLabel')}:
                    </span>{' '}
                    {t(`donate.org.${org.id}.impact`)}
                  </div>

                  <div className="mt-auto flex flex-wrap items-center gap-2.5 pt-6">
                    <a
                      href={org.donateUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`donate-link-${org.id}`}
                      className="btn-ink !h-10 !px-4 text-xs"
                    >
                      {t('donate.card.donateDirect')}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    {org.siteUrl !== org.donateUrl ? (
                      <a
                        href={org.siteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-line !h-10 !px-4 text-xs"
                      >
                        {t('donate.card.officialSite')}
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    ) : (
                      <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                        {org.domain}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Interactive direct-giving guide */}
        <section className="wrap py-12 sm:py-16">
          <div className="grid gap-6 border-t border-foreground/20 pt-6 md:grid-cols-12">
            <p className="label md:col-span-3">{t('donate.planner.kicker')}</p>
            <div className="md:col-span-9">
              <h2 className="font-display text-4xl font-bold leading-[1.02] sm:text-5xl">
                {t('donate.planner.titlePre')}{' '}
                <span className="serif-i font-normal text-primary">{t('donate.planner.titleAccent')}</span>
              </h2>
              <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                {t('donate.planner.subtitle')}
              </p>
            </div>
          </div>

          <div className="mt-10 grid gap-6 rounded-3xl border border-border bg-card p-6 sm:p-8 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-6">
              <div>
                <p className="label mb-3">{t('donate.planner.amountLabel')}</p>
                <div className="grid grid-cols-4 gap-2">
                  {GUIDE_AMOUNTS.map((amt) => {
                    const active = guideAmount === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        data-testid={`donate-amount-${amt}`}
                        aria-pressed={active}
                        onClick={() => setGuideAmount(amt)}
                        className={`rounded-xl border py-3 font-display text-xl font-bold transition-colors ${
                          active
                            ? 'border-foreground bg-foreground text-background'
                            : 'border-border bg-background text-foreground hover:border-foreground/40'
                        }`}
                      >
                        €{amt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="label mb-3">{t('donate.planner.causeLabel')}</p>
                <div className="flex flex-wrap gap-2">
                  {CAUSE_PILLARS.map((pillar) => {
                    const active = guideCause === pillar.id;
                    return (
                      <button
                        key={pillar.id}
                        type="button"
                        data-testid={`donate-guide-cause-${pillar.id}`}
                        aria-pressed={active}
                        onClick={() => setGuideCause(pillar.id)}
                        className={`rounded-full border px-4 py-2 text-xs font-medium transition-colors ${
                          active
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {t(pillar.labelKey)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <p className="text-xs leading-relaxed text-muted-foreground">
                {t('donate.planner.disclaimer')}
              </p>
            </div>

            <div className="ink flex flex-col justify-between rounded-2xl border border-border p-6 lg:col-span-6">
              <div>
                <div className="flex items-center justify-between gap-2 border-b border-border pb-3 font-mono text-xs">
                  <span className="text-[hsl(var(--lime))]">€{guideAmount} · {t(`donate.filter.${guideCause}`)}</span>
                  <span className="text-muted-foreground">0% sdev fee</span>
                </div>
                <p className="mt-5 font-display text-2xl font-bold leading-snug" data-testid="donate-guide-impact">
                  {t(`donate.planner.impact.${guideCause}.${guideAmount}`)}
                </p>
              </div>

              <div className="mt-8 border-t border-border pt-5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t('donate.planner.recommended')}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-display text-lg font-bold">{t(`donate.org.${recommendedCharity.id}.name`)}</p>
                    <p className="font-mono text-xs text-muted-foreground">{recommendedCharity.domain}</p>
                  </div>
                  <a
                    href={recommendedCharity.donateUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-lime !h-10 !px-4 text-xs"
                  >
                    {t('donate.planner.openOfficial')}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Teaching / volunteering CTA */}
        <section className="wrap pb-24 sm:pb-32">
          <div className="rv relative overflow-hidden rounded-3xl border border-border bg-card px-6 py-12 sm:px-12 sm:py-16">
            <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-8">
                <h2 className="font-display text-3xl font-bold leading-tight sm:text-4xl">
                  {t('donate.volunteer.title')}
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                  {t('donate.volunteer.desc')}
                </p>
              </div>
              <div className="flex flex-wrap gap-3 lg:col-span-4 lg:justify-end">
                <Link to="/ide" className="btn-ink">
                  {t('donate.volunteer.ctaIde')} <ArrowRight className="h-4 w-4" />
                </Link>
                <Link to="/docs" className="btn-line">
                  {t('donate.volunteer.ctaDocs')}
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
