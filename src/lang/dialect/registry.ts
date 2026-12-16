/**
 * Library registry client.
 *
 * `use "@user/lib@1.2.0"` resolves through here: fetch once, cache locally,
 * and keep working offline. Bundles can be exported to disk for the native
 * CLI and the desktop IDE.
 */
import { supabase } from '@/integrations/supabase/client';
import { parseAddress, formatAddress, type Address } from './address';

const db = supabase;

import { readCache, cachedLibraries, cacheBundle } from './library-cache';
import type { LibraryBundle } from './library-cache';
export { cachedLibraries, cacheBundle, forgetBundle } from './library-cache';
export type { LibraryBundle } from './library-cache';

/** Every `use "@user/lib[@version]"` in a source file. */
export function libraryReferences(source: string): Address[] {
  const refs: Address[] = [];
  const re = /\buse\s+"(@[^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    const address = parseAddress(m[1]);
    if (address) refs.push(address);
  }
  return refs;
}

/** Fetch a published library version, falling back to the offline cache. */
export async function fetchLibrary(address: Address): Promise<LibraryBundle> {
  const key = formatAddress(address);
  const cache = readCache();
  try {
    const { data: owner } = await db.from('usernames').select('user_id').eq('username', address.username).maybeSingle();
    if (!owner) throw new Error(`No user named @${address.username}.`);
    const { data: lib } = await db.from('libraries').select('id, latest_version').eq('user_id', owner.user_id).eq('slug', address.slug).maybeSingle();
    if (!lib) throw new Error(`No library ${key}.`);
    const version = address.version ?? lib.latest_version;
    const { data: ver } = await db.from('library_versions').select('version, modules').eq('library_id', lib.id).eq('version', version).maybeSingle();
    if (!ver) throw new Error(`${key} has no version ${version}.`);
    const bundle: LibraryBundle = { address: key, version: ver.version, modules: (ver.modules as Record<string, string> | null) ?? {}, fetchedAt: Date.now() };
    cacheBundle(bundle);
    return bundle;
  } catch (e) {
    const offline = cache[key] ?? cache[formatAddress({ ...address, version: null })];
    if (offline) return offline;
    throw e instanceof Error ? e : new Error(`Could not resolve ${key}.`);
  }
}

/**
 * Module map for a program: every referenced library's modules keyed both by
 * their address form and by their plain path, so `use` resolves either way.
 */
export interface ResolveLibrariesOptions {
  /** `@user/slug` → version, for references that name no version (from `sdev.lock`) */
  pins?: Record<string, string>;
  /** called with every bundle actually used, e.g. to check it against `sdev.lock` */
  onBundle?: (bundle: LibraryBundle) => void;
}

export async function resolveLibraries(source: string, opts: ResolveLibrariesOptions = {}): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const ref0 of libraryReferences(source)) {
    try {
      const bare = `@${ref0.username}/${ref0.slug}`;
      const ref = !ref0.version && opts.pins?.[bare] ? { ...ref0, version: opts.pins[bare] } : ref0;
      const bundle = await fetchLibrary(ref);
      opts.onBundle?.(bundle);
      for (const [path, code] of Object.entries(bundle.modules)) {
        map[path] = code;
        map[`${bare}/${path}`] = code;
      }
      const entry = bundle.modules['main.sdev'] ?? Object.values(bundle.modules)[0];
      if (entry) {
        map[bare] = entry;
        map[`${bare}@${bundle.version}`] = entry;
      }
    } catch {
      /* leave unresolved — the compiler reports the missing module */
    }
  }
  return map;
}

/** A single downloadable file containing every cached library. */
export function exportOfflineBundle(): string {
  return JSON.stringify({ format: 'sdev-offline-libraries', version: 1, libraries: cachedLibraries() }, null, 2);
}

export function importOfflineBundle(json: string): number {
  const parsed = JSON.parse(json) as { libraries?: LibraryBundle[] };
  const libs = parsed.libraries ?? [];
  for (const bundle of libs) cacheBundle(bundle);
  return libs.length;
}
