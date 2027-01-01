/** Unresolved prose must not reach a compiler or a successful-reading cache. */
export function unfinishedReading(result: unknown): boolean {
  if (!result || typeof result !== 'object' || !('unresolved' in result)) return false;
  return Array.isArray(result.unresolved) && result.unresolved.length > 0;
}