/**
 * `sdev.lock` — pins every `use "@user/lib"` library (and the file's dialect)
 * to an exact version and SHA-256 content hash, so a program still runs the
 * same way months later even if a library's author publishes new versions.
 *
 * Pure module: hashing uses Web Crypto, available in browsers and Node 18+.
 */
import type { LibraryBundle } from './library-cache';
import type { DialectSpec } from './spec';

export const LOCK_FILE = 'sdev.lock';

export interface LockedLibrary {
  /** `@user/slug` — the address without a version */
  address: string;
  version: string;
  /** `sha256-<hex>` of the library's modules */
  hash: string;
}

export interface LockedDialect {
  slug: string;
  version: string | null;
  hash: string;
}

export interface LockFile {
  format: 'sdev-lock';
  version: 1;
  libraries: LockedLibrary[];
  dialect?: LockedDialect | null;
}

/** JSON with object keys sorted at every level, so equal content always hashes the same. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export async function sha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return 'sha256-' + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Hash of a library version's content (module paths + sources). */
export function hashLibrary(bundle: Pick<LibraryBundle, 'modules'>): Promise<string> {
  return sha256(stableJson(bundle.modules));
}

/** Hash of a dialect definition. */
export function hashDialect(spec: DialectSpec): Promise<string> {
  return sha256(stableJson(spec));
}

/** `@user/slug@1.2.0` → `@user/slug` */
export function bareAddress(address: string): string {
  const m = /^(@[^/@\s]+\/[^@\s]+)(?:@.+)?$/.exec(address.trim());
  return m ? m[1] : address.trim();
}

export function parseLock(text: string): LockFile {
  const parsed = JSON.parse(text) as Partial<LockFile>;
  if (parsed.format !== 'sdev-lock' || parsed.version !== 1 || !Array.isArray(parsed.libraries)) {
    throw new Error('not an sdev.lock file (expected {"format":"sdev-lock","version":1,...})');
  }
  return { format: 'sdev-lock', version: 1, libraries: parsed.libraries, dialect: parsed.dialect ?? null };
}

export function formatLock(lock: LockFile): string {
  const libraries = [...lock.libraries].sort((a, b) => a.address.localeCompare(b.address));
  return JSON.stringify({ format: lock.format, version: lock.version, libraries, dialect: lock.dialect ?? null }, null, 2) + '\n';
}

/** Versions to use for references that don't name one: `@user/slug` → `1.2.0`. */
export function lockPins(lock: LockFile): Record<string, string> {
  return Object.fromEntries(lock.libraries.map((l) => [l.address, l.version]));
}

export async function buildLock(bundles: LibraryBundle[], dialect: DialectSpec | null): Promise<LockFile> {
  const libraries: LockedLibrary[] = [];
  const seen = new Set<string>();
  for (const b of bundles) {
    const address = bareAddress(b.address);
    if (seen.has(address)) continue;
    seen.add(address);
    libraries.push({ address, version: b.version, hash: await hashLibrary(b) });
  }
  return {
    format: 'sdev-lock',
    version: 1,
    libraries,
    dialect: dialect ? { slug: dialect.meta.slug, version: dialect.meta.version ?? null, hash: await hashDialect(dialect) } : null,
  };
}

export interface LockProblem {
  kind: 'changed' | 'missing-from-lock' | 'version' | 'dialect';
  message: string;
}

/** Compare what a run actually resolved against the lock. */
export async function checkLock(lock: LockFile, bundles: LibraryBundle[], dialect: DialectSpec | null): Promise<LockProblem[]> {
  const problems: LockProblem[] = [];
  const byAddress = new Map(lock.libraries.map((l) => [l.address, l]));
  for (const b of bundles) {
    const address = bareAddress(b.address);
    const locked = byAddress.get(address);
    if (!locked) {
      problems.push({ kind: 'missing-from-lock', message: `${address} is used but not in sdev.lock — run \`sdev lock\`` });
      continue;
    }
    if (locked.version !== b.version) {
      problems.push({ kind: 'version', message: `${address}: sdev.lock pins ${locked.version}, but ${b.version} was used` });
      continue;
    }
    const hash = await hashLibrary(b);
    if (hash !== locked.hash) {
      problems.push({ kind: 'changed', message: `${address}@${b.version} changed since it was locked (content hash differs)` });
    }
  }
  if (lock.dialect && !dialect) {
    problems.push({ kind: 'dialect', message: `sdev.lock expects dialect ${lock.dialect.slug}, but no dialect is active` });
  } else if (lock.dialect && dialect) {
    if (lock.dialect.slug !== dialect.meta.slug) {
      problems.push({ kind: 'dialect', message: `sdev.lock expects dialect ${lock.dialect.slug}, but ${dialect.meta.slug} is active` });
    } else if ((await hashDialect(dialect)) !== lock.dialect.hash) {
      problems.push({ kind: 'dialect', message: `dialect ${dialect.meta.slug} changed since it was locked` });
    }
  }
  return problems;
}
