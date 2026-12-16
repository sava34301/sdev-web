import { useCallback, useMemo, useState } from 'react';
import { useDialects } from '@/hooks/useDialects';
import { adaptDialectSource, normalizeDialectRef } from '@/lang/dialect/canonicalize';
import { presetList } from '@/lang/dialect/presets';
import type { DialectSpec } from '@/lang/dialect/spec';

/** Which text a reader sees for someone else's program. */
export type DialectViewMode = 'author' | 'canonical' | 'mine';

export interface DialectView {
  mode: DialectViewMode;
  setMode: (mode: DialectViewMode) => void;
  /** Text to display for the current mode (the author's file when translation is not possible). */
  shown: string;
  /** The reader's active dialect, if any — `mine` is only offered when this is set. */
  myDialect: DialectSpec | null;
  /** Dialect the author wrote in (slug), or null for canonical sdev. */
  sourceDialect: string | null;
  /** Non-fatal notice from the adapter (e.g. origin dialect not installed). */
  warning?: string;
}

/**
 * Read-only, deterministic translation of a shared program into the reader's
 * own dialect or canonical sdev. Zero AI: uses `adaptDialectSource`, so files
 * in an unknown syntax-free style simply stay as the author wrote them.
 * Running and saving always use the author's original text.
 */
export function useDialectView(content: string): DialectView {
  const { dialects, activeSlug } = useDialects();
  const [mode, setModeState] = useState<DialectViewMode>('author');

  const allDialects = useMemo(() => {
    const bySlug = new Map<string, DialectSpec>();
    for (const preset of presetList()) bySlug.set(preset.spec.meta.slug, preset.spec);
    for (const d of dialects) bySlug.set(d.meta.slug, d);
    return [...bySlug.values()];
  }, [dialects]);

  const findDialect = useCallback(
    (ref: string) => {
      const norm = normalizeDialectRef(ref);
      return allDialects.find((d) => d.meta.slug === ref || (norm !== null && d.meta.slug === norm)) ?? null;
    },
    [allDialects],
  );

  const myDialect = useMemo(
    () => (activeSlug ? allDialects.find((d) => d.meta.slug === activeSlug) ?? null : null),
    [allDialects, activeSlug],
  );

  const result = useMemo(() => {
    if (mode === 'author' || !content) return null;
    if (mode === 'mine' && !myDialect) return null;
    try {
      return adaptDialectSource(content, {
        toDialect: mode === 'mine' ? myDialect : null,
        findDialect,
        candidateDialects: allDialects,
      });
    } catch {
      return null;
    }
  }, [mode, content, myDialect, findDialect, allDialects]);

  const setMode = useCallback(
    (next: DialectViewMode) => setModeState(next === 'mine' && !myDialect ? 'author' : next),
    [myDialect],
  );

  return {
    mode: result || mode === 'author' ? mode : 'author',
    setMode,
    shown: result ? result.adapted : content,
    myDialect,
    sourceDialect: result?.sourceDialect ?? null,
    warning: result?.warning,
  };
}
