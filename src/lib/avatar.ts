/**
 * Deterministic Paper & Ink SVG Avatar Studio + Account Portability Helpers.
 * Zero external requests, works offline, stores cleanly as a compact data:image/svg+xml URI.
 */

export interface AvatarPalette {
  id: string;
  label: string;
  bg: string;
  fg: string;
  accent: string;
}

export const AVATAR_PALETTES: readonly AvatarPalette[] = [
  { id: 'ink-lime', label: 'Ink & Lime', bg: '#111513', fg: '#c8ff2e', accent: '#3ddc97' },
  { id: 'emerald-paper', label: 'Emerald & Paper', bg: '#0a7150', fg: '#f7f6f2', accent: '#c8ff2e' },
  { id: 'paper-ink', label: 'Warm Paper', bg: '#f0ede4', fg: '#13161b', accent: '#0a7150' },
  { id: 'forest-gold', label: 'Forest & Ochre', bg: '#16261f', fg: '#e9c46a', accent: '#3ddc97' },
  { id: 'charcoal-mint', label: 'Charcoal & Mint', bg: '#1d2220', fg: '#3ddc97', accent: '#f7f6f2' },
  { id: 'sand-espresso', label: 'Sand & Espresso', bg: '#e5dfd1', fg: '#1f1d1a', accent: '#0a7150' },
] as const;

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function initialsFrom(label: string): string {
  const cleaned = label.replace(/^@/, '').trim();
  if (!cleaned) return 'SD';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function buildAvatarDataUri(seed: string, paletteId?: string): string {
  const h = hashSeed(seed || 'sdev');
  const palette =
    (paletteId ? AVATAR_PALETTES.find((p) => p.id === paletteId) : undefined) ??
    AVATAR_PALETTES[h % AVATAR_PALETTES.length];
  const text = initialsFrom(seed || 'SD');
  const cx = 76 + (h % 28);
  const cy = 22 + ((h >> 4) % 24);
  const r = 18 + ((h >> 8) % 14);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">
<rect width="120" height="120" rx="24" fill="${palette.bg}"/>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="${palette.accent}" fill-opacity="0.22"/>
<path d="M0 92 H120" stroke="${palette.fg}" stroke-opacity="0.14" stroke-width="1.5"/>
<text x="60" y="71" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="40" font-weight="800" letter-spacing="-1.5" fill="${palette.fg}">${text.replace(/[<>&"']/g, '')}</text>
</svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function validateHandleFormat(raw: string): { valid: boolean; normalized: string; reason?: string } {
  const normalized = raw.trim().toLowerCase().replace(/^@/, '');
  if (!normalized) return { valid: false, normalized, reason: 'Enter a handle (2–32 characters).' };
  if (normalized.length < 2 || normalized.length > 32) {
    return { valid: false, normalized, reason: 'Handle must be between 2 and 32 characters.' };
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/.test(normalized)) {
    return { valid: false, normalized, reason: 'Use lowercase letters, digits, and interior dashes only.' };
  }
  return { valid: true, normalized };
}

export function passwordStrength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!pw) return { score: 0, label: 'Enter password' };
  if (pw.length < 6) return { score: 0, label: 'Too short (min 6)' };
  let s = 1;
  if (pw.length >= 10) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) s++;
  const score = Math.min(4, s) as 0 | 1 | 2 | 3 | 4;
  const labels = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];
  return { score, label: labels[score] };
}
