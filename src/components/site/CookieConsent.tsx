import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { needsAnswer, onConsentChange, readChoice, saveChoices, type Purpose } from '@/lib/consent';
import { OPEN_COOKIE_SETTINGS_EVENT } from '@/lib/cookie-settings';

const PURPOSES: Purpose[] = ['analytics', 'advertising'];
const POLICY_PATH = '/privacy';

function gpcOn(): boolean {
  return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

function Toggle({ id, label, checked, disabled, onChange }: { id: string; label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-border py-3">
      <label htmlFor={id} className="text-sm text-foreground">{label}</label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full border border-border transition-colors disabled:opacity-50 ${checked ? 'bg-primary' : 'bg-muted'}`}
      >
        <span className={`absolute top-0.5 left-0 h-[18px] w-[18px] rounded-full bg-background shadow transition-transform ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
      </button>
    </div>
  );
}

/** Regional cookie banner (UK, EU/EEA, Switzerland, Canada) plus the Cookie settings panel, and the Google Ads tag loader. */
export function CookieConsent() {
  const location = useLocation();
  const onPolicy = location.pathname === POLICY_PATH;
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(false);
  const [choice, setChoice] = useState<Record<Purpose, boolean>>({ analytics: false, advertising: false });
  const dialogRef = useRef<HTMLDivElement>(null);

  const syncSwitches = useCallback(() => {
    setChoice({
      analytics: readChoice('analytics') === 'granted',
      advertising: readChoice('advertising') === 'granted',
    });
  }, []);

  // Load the ad tag when allowed, now and after any change in this or another tab.
  useEffect(() => {
    const load = () => void import('@/lib/ad-conversions').then((m) => m.loadGoogleAds());
    load();
    return onConsentChange(() => {
      syncSwitches();
      load();
    });
  }, [syncSwitches]);

  useEffect(() => {
    let alive = true;
    void needsAnswer(PURPOSES).then((needed) => {
      if (alive && needed) setOpen(true);
    });
    const openSettings = () => {
      syncSwitches();
      setSettings(true);
      setOpen(true);
    };
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, openSettings);
    return () => {
      alive = false;
      window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, openSettings);
    };
  }, [syncSwitches]);

  const modal = open && !onPolicy;

  // Block the page while the modal is open; on the policy page it is a plain bottom panel.
  useEffect(() => {
    const root = document.getElementById('root');
    if (!modal || !root) return;
    root.setAttribute('inert', '');
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const first = dialogRef.current?.querySelector<HTMLElement>('button, a');
    first?.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.preventDefault();
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a'));
      if (items.length === 0) return;
      const [a, z] = [items[0], items[items.length - 1]];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', trap);
    return () => {
      root.removeAttribute('inert');
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', trap);
    };
  }, [modal, settings]);

  // On the policy page, keep the panel from covering the end of the policy.
  useEffect(() => {
    if (!open || !onPolicy || !dialogRef.current) return;
    const h = dialogRef.current.offsetHeight;
    const prev = document.body.style.paddingBottom;
    document.body.style.paddingBottom = `${h}px`;
    return () => { document.body.style.paddingBottom = prev; };
  }, [open, onPolicy, settings]);

  if (!open) return null;

  const close = () => { setOpen(false); setSettings(false); };
  const all = (c: 'granted' | 'denied') => { saveChoices({ analytics: c, advertising: c }); close(); };
  const save = () => {
    saveChoices({ analytics: choice.analytics ? 'granted' : 'denied', advertising: choice.advertising ? 'granted' : 'denied' });
    close();
  };
  const gpc = gpcOn();

  const panel = (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal={modal ? 'true' : undefined}
      aria-labelledby="cookie-title"
      data-testid="cookie-banner"
      className={modal
        ? 'w-full max-w-lg rounded-2xl border border-border bg-background p-6 text-foreground shadow-2xl'
        : 'fixed inset-x-0 bottom-0 z-[100] border-t border-border bg-background p-5 text-foreground shadow-2xl'}
    >
      <div className={modal ? '' : 'mx-auto max-w-3xl'}>
        <p id="cookie-title" className="font-display text-xl font-bold">{settings ? 'Cookie settings' : 'Your privacy choices'}</p>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          We count visits without identifying you. If you accept, we also measure clicks, and ads measurement lets us see which of our ads bring people to sdev. This helps us improve the site and measure our advertising.{' '}
          <Link to={POLICY_PATH} className="underline underline-offset-2 hover:text-foreground">Privacy policy</Link>
        </p>
        {settings && (
          <div className="mt-4">
            {gpc && <p className="mb-2 text-xs text-muted-foreground">Your browser's privacy signal is on, so measurement and ads stay off.</p>}
            <div className="flex items-center justify-between gap-4 border-t border-border py-3">
              <span className="text-sm">Necessary</span>
              <span className="font-mono text-xs text-muted-foreground">Always on</span>
            </div>
            <Toggle id="consent-analytics" label="Analytics, provided by Lovable" checked={!gpc && choice.analytics} disabled={gpc} onChange={(v) => setChoice((c) => ({ ...c, analytics: v }))} />
            <Toggle id="consent-advertising" label="Advertising measurement, provided by Google" checked={!gpc && choice.advertising} disabled={gpc} onChange={(v) => setChoice((c) => ({ ...c, advertising: v }))} />
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-ink !h-10" onClick={() => all('denied')}>Reject all</button>
          <button type="button" className="btn-ink !h-10" onClick={() => all('granted')}>Accept all</button>
          {settings ? (
            <button type="button" className="btn-line !h-10" onClick={save} disabled={gpc}>Save choices</button>
          ) : (
            <button type="button" className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => { syncSwitches(); setSettings(true); }}>
              Cookie settings
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (!modal) return createPortal(panel, document.body);
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-sm">
      {panel}
    </div>,
    document.body,
  );
}
