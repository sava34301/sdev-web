export function isSelfHostedSite(hostname: string): boolean {
  return ['sdev.codes', 'www.sdev.codes'].includes(hostname.toLowerCase());
}

/** Direct GoTrue OAuth is only for the separately self-hosted deployment. */
export function usesSelfHostedGoogle(hostname: string, backendUrl: string): boolean {
  try {
    return isSelfHostedSite(hostname)
      && new URL(backendUrl).origin === 'https://api.sdev.codes';
  } catch { return false; }
}

export function googleConfigurationError(hostname: string, backendUrl: string): string | null {
  return isSelfHostedSite(hostname) && !usesSelfHostedGoogle(hostname, backendUrl)
    ? 'Google sign-in is unavailable in this copy of sdev.codes. The site owner must redeploy it with https://api.sdev.codes as its API address and restore the API connection.'
    : null;
}

export function googleReturnUrl(origin: string, next: string): string {
  // Keep the return public; the auth page navigates only after a session exists.
  const destination = next.startsWith('/') && !next.startsWith('//') && !/[\\\r\n]/.test(next) ? next : '/account';
  return `${origin}/auth?next=${encodeURIComponent(destination)}`;
}