export type SearchScope = 'All' | 'Pages & Actions' | 'Docs' | 'Examples & Community' | 'Workspace';
export interface SearchEntry { id: string; title: string; description: string; scope: SearchScope; keywords?: string; href?: string; code?: string; action?: string }
export function rankSearch(entries: readonly SearchEntry[], query: string, scope: SearchScope): SearchEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter(e => scope === 'All' || e.scope === scope).map(e => {
    const title = e.title.toLowerCase();
    const text = `${title} ${e.description} ${e.keywords ?? ''}`.toLowerCase();
    if (!words.every(word => text.includes(word))) return { e, score: -1 };
    return { e, score: words.reduce((score, word) => score + (title === word ? 100 : title.startsWith(word) ? 30 : title.includes(word) ? 15 : 2), 0) };
  }).filter(r => r.score >= 0).sort((a,b) => b.score - a.score).map(r => r.e);
}
export function rememberSearch(previous: readonly string[], query: string): string[] {
  const value = query.trim().slice(0, 120);
  return value ? [value, ...previous.filter(q => q !== value)].slice(0, 8) : [...previous];
}
