export function isSelfHostedSite(hostname: string): boolean {
  return ['sdev.codes', 'www.sdev.codes', 'server.sdev.codes'].includes(hostname.toLowerCase());
}

/** Direct GoTrue OAuth is only for the separately self-hosted deployment. */
export function usesSelfHostedGoogle(hostname: string, backendUrl: string): boolean {
  try {
    return isSelfHostedSite(hostname)
      && new URL(backendUrl).origin === 'https://api.sdev.codes';
  } catch { return false; }
}

export function googleConfigurationError(hostname: string, backendUrl: string): string | null {
  if (!isSelfHostedSite(hostname)) return null;
  if (usesSelfHostedGoogle(hostname, backendUrl) || googleCloudBrokerUrl(hostname, backendUrl)) return null;
  return 'Google sign-in could not start because this site has an invalid account-server configuration.';
}

/** An external frontend can still use our Cloud accounts through the hosted broker. */
export function googleCloudBrokerUrl(hostname: string, backendUrl: string): string | null {
  // The Linux test site uses its own accounts, not the shared Cloud broker.
  if (!['sdev.codes', 'www.sdev.codes'].includes(hostname.toLowerCase())) return null;
  try {
    if (new URL(backendUrl).origin === 'https://ygzqjekxzvsrkhuqhqbp.supabase.co') {
      return 'https://web.sdev.codes/~oauth/initiate';
    }
  } catch { /* The configuration check reports invalid URLs. */ }
  return null;
}

export function googleReturnUrl(origin: string, next: string): string {
  // Keep the return public; the auth page navigates only after a session exists.
  const destination = next.startsWith('/') && !next.startsWith('//') && !/[\\\r\n]/.test(next) ? next : '/account';
  return `${origin}/auth?next=${encodeURIComponent(destination)}`;
}