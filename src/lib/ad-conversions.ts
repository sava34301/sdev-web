import { permitsOrdinaryAds, updateGoogleAdConsent } from './ad-consent';

/** Google Ads account "Sdev: Simple Developer Language" tag and conversion labels (read from the account). */
export const GOOGLE_ADS_ID = 'AW-18631546182';
export const SIGNUP_SEND_TO = 'AW-18631546182/Di3PCIf7iMsdEMaqm7RF';
export const FIRST_RUN_SEND_TO = 'AW-18631546182/zxtlCIr7iMsdEMaqm7RF';

/** An account counts as a new sign-up only when it was created within this window. */
export const NEW_ACCOUNT_WINDOW_MS = 24 * 60 * 60 * 1000;
const SIGNUP_KEY = 'sdev_ads_signup_reported';
const FIRST_RUN_KEY = 'sdev_ads_first_run_reported';

export function isNewAccount(createdAt: string | undefined | null, now: number = Date.now()): boolean {
  if (!createdAt) return false;
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return false;
  return now - created >= -60_000 && now - created <= NEW_ACCOUNT_WINDOW_MS;
}

function reportedIds(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function markReported(key: string, id: string) {
  try {
    localStorage.setItem(key, JSON.stringify([...reportedIds(key), id].slice(-20)));
  } catch {
    /* storage unavailable: Google still de-duplicates by transaction id */
  }
}

/** Hosted site only: the offline desktop app (file:) never loads ad tags. */
function trackingAvailable(): boolean {
  return typeof window !== 'undefined' && window.location.protocol !== 'file:';
}

export async function loadGoogleAds(): Promise<boolean> {
  if (!trackingAvailable()) return false;
  if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true) return false;
  const allowed = await permitsOrdinaryAds();
  if (!allowed) return false;
  window.dataLayer = window.dataLayer || [];
  window.gtag =
    window.gtag ||
    function () {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer.push(arguments);
    };
  updateGoogleAdConsent('granted');
  if (document.querySelector('script[data-google-ads]')) return true;
  window.gtag('set', 'developer_id.dZjgwMW', true);
  window.gtag('js', new Date());
  window.gtag('config', GOOGLE_ADS_ID);
  const script = document.createElement('script');
  script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GOOGLE_ADS_ID);
  script.async = true;
  script.dataset['googleAds'] = '';
  document.head.appendChild(script);
  return true;
}

async function sendConversion(sendTo: string, transactionId: string): Promise<boolean> {
  const loaded = await loadGoogleAds();
  if (!loaded || !(await permitsOrdinaryAds())) return false;
  window.gtag?.('event', 'conversion', { send_to: sendTo, transaction_id: transactionId });
  return true;
}

/** Report a completed free account, once per account, only for accounts created in the last 24 hours. */
export async function reportSignup(user: { id: string; created_at?: string | null }): Promise<boolean> {
  if (!isNewAccount(user.created_at)) return false;
  if (reportedIds(SIGNUP_KEY).includes(user.id)) return false;
  const sent = await sendConversion(SIGNUP_SEND_TO, `signup-${user.id}`);
  if (sent) markReported(SIGNUP_KEY, user.id);
  return sent;
}

/** Report the first program that runs without errors in this browser (report-only result). */
export async function reportFirstProgramRun(): Promise<boolean> {
  if (reportedIds(FIRST_RUN_KEY).length > 0) return false;
  let id = 'anon';
  try {
    id = crypto.randomUUID();
  } catch {
    id = String(Date.now());
  }
  const sent = await sendConversion(FIRST_RUN_SEND_TO, `first-run-${id}`);
  if (sent) markReported(FIRST_RUN_KEY, id);
  return sent;
}
