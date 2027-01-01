/** Direct GoTrue OAuth is only for the separately self-hosted deployment. */
export function usesSelfHostedGoogle(hostname: string, backendUrl: string): boolean {
  try {
    return ['sdev.codes', 'www.sdev.codes'].includes(hostname.toLowerCase())
      && new URL(backendUrl).origin === 'https://api.sdev.codes';
  } catch { return false; }
}

export function googleReturnUrl(origin: string, next: string): string {
  // Keep the return public; the auth page navigates only after a session exists.
  const destination = next.startsWith('/') && !next.startsWith('//') && !/[\\\r\n]/.test(next) ? next : '/account';
  return `${origin}/auth?next=${encodeURIComponent(destination)}`;
}