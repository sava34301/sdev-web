import { SOURCES } from '@/pages/Docs';
import { STARTER_FILES } from '@/ide/starterFiles';
import { EXTRA_EXAMPLES } from '@/data/featured';
import type { SearchEntry } from '@/lib/spotlight-search';
export const SEARCH_ENTRIES: SearchEntry[] = [
  ...[
    ['/', 'Home', 'Try sdev and discover language features'], ['/ide', 'Open IDE', 'Write, run and share a program'],
    ['/docs', 'Documentation', 'Learn sdev and explore the reference'], ['/v2', 'Prism v2', 'Self-hosted compiler and WebAssembly'], ['/cortex', 'Cortex', 'Typed and effect-checked programs'],
    ['/syntax-free', 'No-Syntax', 'Write what you mean in your own style'], ['/dialects', 'Dialect Studio', 'Create your own keywords and syntax'],
    ['/libraries', 'Libraries', 'Reusable packages and modules'], ['/extensions', 'Extensions', 'Expand your language'], ['/explore', 'Explore community', 'Shared programs, dialects and examples'],
    ['/my', 'My sdev', 'Your personal programs and dialects'], ['/account', 'Account settings', 'Manage your profile'], ['/auth', 'Sign in', 'Access your account'],
    ['/docs/records', 'Records, choices and match', 'New language features: types, tests and safety'], ['/docs/http', 'HTTP and WebSockets', 'Network libraries'],
    ['/docs/crypto', 'Crypto and JWT', 'Cryptography and authentication libraries'], ['/docs/compression', 'Compression and archives', 'Pack, ZIP, TAR and Brotli'], ['/docs/windows', 'Windows and pictures', 'Draw and build interfaces'],
  ].map(([href,title,description]) => ({ id: `page:${href}:${title}`, href, title, description, scope: 'Pages & Actions' as const })),
  ...SOURCES.map(s => ({ id: `doc:${s.id}`, title:s.title, description:`${s.track === 'learn' ? 'Learn' : s.track === 'systems' ? 'Systems' : 'Learn & Systems'} · ${s.relPath}`, keywords:s.category, scope:'Docs' as const, href:`/docs/${s.id}` })),
  ...STARTER_FILES.map(f => ({ id:`example:${f.id}`, title:f.name, description:'Starter program · open in IDE', keywords:f.content.slice(0,350), code:f.content, scope:'Examples & Community' as const })),
  ...EXTRA_EXAMPLES.map(f => ({ id:`featured:${f.name}`, title:f.name, description:'Official example · open in IDE', code:f.code, scope:'Examples & Community' as const })),
  {id:'theme', title:'Toggle appearance', description:'Switch light / dark theme', keywords:'theme mode', action:'theme', scope:'Pages & Actions'},
  {id:'install', title:'Copy CLI install command', description:'npm i -g sdev-lang', action:'install', scope:'Pages & Actions'},
  {id:'assistant', title:'Ask sdev assistant', description:'Learn, explain or debug with AI', action:'assistant', scope:'Pages & Actions'},
];
