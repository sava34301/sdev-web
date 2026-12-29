import {
  BookOpen, Layers, Library, ScrollText, Brain, Code2, Cpu, Wrench, Terminal, Shield, Lock, Globe, MapPin, History, Package,
} from 'lucide-react';

export type DocCategoryId =
  | 'overview'
  | 'language'
  | 'stdlib'
  | 'ai-oce'
  | 'tooling'
  | 'compiler'
  | 'domains'
  | 'operations';

export interface DocCategory {
  id: DocCategoryId;
  label: string;
}

export type DocTrack = 'learn' | 'systems' | 'both';

export interface DocSource {
  id: string;
  title: string;
  relPath: string;
  url: string;
  category: DocCategoryId;
  track: DocTrack;
  badge?: string;
  icon: React.ComponentType<{ className?: string }>;
}

const BASE_URL = import.meta.env.BASE_URL || '/';
const docUrl = (relPath: string) => `${BASE_URL}documentation/${relPath}`;

export const CATEGORIES: DocCategory[] = [
  { id: 'overview',   label: 'Start Here & Books' },
  { id: 'language',   label: 'Language & Personal' },
  { id: 'ai-oce',     label: 'OCE & Local AI' },
  { id: 'domains',    label: 'Hardware & GIS' },
  { id: 'tooling',    label: 'IDE, CLI & MCP' },
  { id: 'stdlib',     label: 'Stdlib & GPU Accel' },
  { id: 'compiler',   label: 'Under the Hood' },
  { id: 'operations', label: 'Ops & History' },
];

export const SOURCES: DocSource[] = [
  // 01 — Start Here & Books
  { id: 'hub',       title: 'Documentation Index',               relPath: 'README.md',                                 url: docUrl('README.md'),                                 category: 'overview', track: 'both',    icon: Library },
  { id: 'v2',        title: 'sdev v2 "Prism" Guide',             relPath: '02-language/v2-prism-guide.md',             url: docUrl('02-language/v2-prism-guide.md'),             category: 'overview', track: 'learn',   badge: 'Default', icon: ScrollText },
  { id: 'book-en',   title: 'The sdev Book (EN)',                relPath: '01-overview/the-sdev-book-en.md',           url: docUrl('01-overview/the-sdev-book-en.md'),           category: 'overview', track: 'learn',   icon: BookOpen },
  { id: 'book-bg',   title: 'Книгата за sdev (BG)',              relPath: '01-overview/the-sdev-book-bg.md',           url: docUrl('01-overview/the-sdev-book-bg.md'),           category: 'overview', track: 'learn',   icon: BookOpen },
  { id: 'full',      title: 'Language Overview',                 relPath: '01-overview/language-overview.md',          url: docUrl('01-overview/language-overview.md'),          category: 'overview', track: 'both',    icon: Layers },
  { id: 'ultimate',  title: 'Ultimate Reference (All)',          relPath: '01-overview/ultimate-reference.md',         url: docUrl('01-overview/ultimate-reference.md'),         category: 'overview', track: 'systems', icon: Library },

  // 02 — Language & Personal SDEV
  { id: 'records',        title: 'Records, Tests & Safety (v2)',  relPath: '02-language/records-tests-and-safety.md',          url: docUrl('02-language/records-tests-and-safety.md'),          category: 'language', track: 'learn',   badge: 'New', icon: Shield },
  { id: 'records-v1',       title: 'Records & Tests (v1, !#ai)',    relPath: '02-language/records-in-v1-and-ai.md',          url: docUrl('02-language/records-in-v1-and-ai.md'),          category: 'language', track: 'learn',   badge: 'New', icon: Shield },
  { id: 'http',           title: 'HTTP & WebSockets (v2)',        relPath: '02-language/http-and-websockets.md',               url: docUrl('02-language/http-and-websockets.md'),               category: 'language', track: 'learn',   badge: 'New', icon: Globe },
  { id: 'grpc',           title: 'gRPC (v2)',                     relPath: '02-language/grpc.md',                              url: docUrl('02-language/grpc.md'),                              category: 'language', track: 'systems', badge: 'New', icon: Globe },
  { id: 'crypto',         title: 'Crypto (v2)',                   relPath: '02-language/crypto.md',                            url: docUrl('02-language/crypto.md'),                            category: 'language', track: 'systems', badge: 'New', icon: Lock },
  { id: 'windows',        title: 'Windows and pictures (v2)', relPath: '02-language/windows-and-pictures.md',                       url: docUrl('02-language/windows-and-pictures.md'),                       category: 'language', track: 'systems', badge: 'New', icon: Layers },
  { id: 'whole-lists',    title: 'Calculating with whole lists (v2)', relPath: '02-language/whole-lists.md',                       url: docUrl('02-language/whole-lists.md'),                       category: 'language', track: 'systems', badge: 'SIMD', icon: Package },
  { id: 'compression',    title: 'Compression and archives (v2)', relPath: '02-language/compression.md',                       url: docUrl('02-language/compression.md'),                       category: 'language', track: 'systems', badge: 'New', icon: Package },
  { id: 'cortex',         title: 'sdev Cortex Specification',     relPath: '02-language/cortex-spec.md',                       url: docUrl('02-language/cortex-spec.md'),                       category: 'language', track: 'both',    badge: 'New', icon: Shield },
  { id: 'personal',       title: 'Personal SDEV & @user/lib',    relPath: '02-language/personal-dialects-and-libraries.md',   url: docUrl('02-language/personal-dialects-and-libraries.md'),   category: 'language', track: 'learn',   icon: Code2 },
  { id: 'reference',      title: 'sdev v1 Reference',            relPath: '02-language/v1-reference.md',                      url: docUrl('02-language/v1-reference.md'),                      category: 'language', track: 'both',    icon: Library },
  { id: 'ai-syntax',      title: 'sdev:ai Syntax',               relPath: '02-language/ai-syntax-reference.md',               url: docUrl('02-language/ai-syntax-reference.md'),               category: 'language', track: 'learn',   icon: Brain },
  { id: 'multi-paradigm', title: 'Multi-Paradigm Parity',        relPath: '02-language/multi-paradigm-parity.md',             url: docUrl('02-language/multi-paradigm-parity.md'),             category: 'language', track: 'systems', icon: ScrollText },
  { id: 'fop-fp',         title: 'Feature & Function-Oriented',  relPath: '02-language/feature-and-function-oriented-programming.md', url: docUrl('02-language/feature-and-function-oriented-programming.md'), category: 'language', track: 'systems', icon: Layers },
  { id: 'python',         title: 'Python Parity',                relPath: '02-language/python-parity-reference.md',           url: docUrl('02-language/python-parity-reference.md'),           category: 'language', track: 'both',    icon: Code2 },

  // 03 — Standard Library & Acceleration
  { id: 'v2-stdlib',  title: 'v2 Stdlib & Web Toolkit',          relPath: '03-standard-library/v2-stdlib-and-web-toolkit.md', url: docUrl('03-standard-library/v2-stdlib-and-web-toolkit.md'), category: 'stdlib', track: 'both',    icon: Library },
  { id: 'ml',         title: 'ML & LLM Stdlib',                  relPath: '03-standard-library/ml-and-llm-stdlib.md',         url: docUrl('03-standard-library/ml-and-llm-stdlib.md'),         category: 'stdlib', track: 'systems', icon: Brain },
  { id: 'ffi',        title: 'FFI & Native Acceleration',        relPath: '03-standard-library/ffi-and-native-accel.md',      url: docUrl('03-standard-library/ffi-and-native-accel.md'),      category: 'stdlib', track: 'systems', icon: Cpu },
  { id: 'webgpu',     title: 'WebGPU Acceleration',              relPath: '03-standard-library/webgpu-acceleration.md',       url: docUrl('03-standard-library/webgpu-acceleration.md'),       category: 'stdlib', track: 'systems', icon: Cpu },
  { id: 'cuda',       title: 'CUDA Fast Path',                   relPath: '03-standard-library/cuda-fast-path.md',            url: docUrl('03-standard-library/cuda-fast-path.md'),            category: 'stdlib', track: 'systems', icon: Cpu },
  { id: 'autoevolve', title: 'Autonomous Evolution',             relPath: '03-standard-library/autonomous-evolution.md',      url: docUrl('03-standard-library/autonomous-evolution.md'),      category: 'stdlib', track: 'systems', icon: Brain },

  // 04 — OCE & Local AI
  { id: 'oce',          title: 'OCE — Live Examples & Reference', relPath: '04-ai-and-causal-engine/oce-library-reference.md',               url: docUrl('04-ai-and-causal-engine/oce-library-reference.md'),               category: 'ai-oce', track: 'both',    icon: ScrollText },
  { id: 'understander', title: 'Understanding Agent & Brain',     relPath: '04-ai-and-causal-engine/understanding-agent-and-local-brain.md', url: docUrl('04-ai-and-causal-engine/understanding-agent-and-local-brain.md'), category: 'ai-oce', track: 'learn',   icon: Brain },
  { id: 'oce-guide',    title: 'OCE Internals & Dev Guide',       relPath: '04-ai-and-causal-engine/oce-developer-guide.md',                 url: docUrl('04-ai-and-causal-engine/oce-developer-guide.md'),                 category: 'ai-oce', track: 'systems', icon: Code2 },

  // 05 — IDE, CLI & Tooling
  { id: 'ide',      title: 'IDE & Debugging Tools',              relPath: '05-ide-and-tooling/ide-and-debugging-tools.md',  url: docUrl('05-ide-and-tooling/ide-and-debugging-tools.md'),  category: 'tooling', track: 'learn',   icon: Wrench },
  { id: 'cli',      title: 'CLI & Terminal Editor',              relPath: '05-ide-and-tooling/cli-and-terminal-editor.md',  url: docUrl('05-ide-and-tooling/cli-and-terminal-editor.md'),  category: 'tooling', track: 'systems', icon: Terminal },
  { id: 'registry', title: 'API Registry & Linter',              relPath: '05-ide-and-tooling/api-registry-and-linter.md',  url: docUrl('05-ide-and-tooling/api-registry-and-linter.md'),  category: 'tooling', track: 'systems', icon: Shield },
  { id: 'desktop',  title: 'Desktop, VS Code & MCP',             relPath: '05-ide-and-tooling/desktop-vscode-and-mcp.md',   url: docUrl('05-ide-and-tooling/desktop-vscode-and-mcp.md'),   category: 'tooling', track: 'both',    icon: Wrench },

  // 06 — Under the Hood (Compiler, VM & Target Backends)
  { id: 'internals', title: 'Compiler & VM Internals',           relPath: '06-compiler-and-internals/compiler-and-vm-internals.md', url: docUrl('06-compiler-and-internals/compiler-and-vm-internals.md'), category: 'compiler', track: 'systems', icon: Cpu },
  { id: 'zero-host', title: 'Zero-Host Native & PE',             relPath: '06-compiler-and-internals/zero-host-native-and-pe.md',   url: docUrl('06-compiler-and-internals/zero-host-native-and-pe.md'),   category: 'compiler', track: 'systems', icon: Cpu },
  { id: 'wasi',      title: 'WASI 0.2 Component Model',          relPath: '06-compiler-and-internals/wasi-component-model.md',      url: docUrl('06-compiler-and-internals/wasi-component-model.md'),      category: 'compiler', track: 'systems', icon: Layers },
  { id: 'parity',    title: 'Track Parity Matrix',               relPath: '06-compiler-and-internals/track-parity-matrix.md',       url: docUrl('06-compiler-and-internals/track-parity-matrix.md'),       category: 'compiler', track: 'systems', icon: Library },

  // 07 — Hardware & GIS
  { id: 'hardware', title: 'Hardware & Boards',                  relPath: '07-domains/hardware-and-boards.md', url: docUrl('07-domains/hardware-and-boards.md'), category: 'domains', track: 'learn', icon: Cpu },
  { id: 'leaflet',  title: 'Leaflet & GIS',                      relPath: '07-domains/leaflet-and-gis.md',     url: docUrl('07-domains/leaflet-and-gis.md'),     category: 'domains', track: 'learn', icon: MapPin },

  // 08 & 09 — Operations & Project History
  { id: 'contributing', title: 'Contributing Guide',             relPath: '08-operations/contributing-guide.md',     url: docUrl('08-operations/contributing-guide.md'),     category: 'operations', track: 'systems', icon: ScrollText },
  { id: 'env',          title: 'Environment Variables',          relPath: '08-operations/environment-variables.md',  url: docUrl('08-operations/environment-variables.md'),  category: 'operations', track: 'systems', icon: Wrench },
  { id: 'runbook',          title: 'Operations Runbook',            relPath: '08-operations/operations-runbook.md',          url: docUrl('08-operations/operations-runbook.md'),          category: 'operations', track: 'systems', icon: Shield },
  { id: 'history',          title: 'Complete Project History',      relPath: '09-project/complete-project-history.md',       url: docUrl('09-project/complete-project-history.md'),       category: 'operations', track: 'both',    icon: History },
  { id: 'web-self-hosting', title: 'SDEV Web Self-Hosting Plan',    relPath: '09-project/sdev-web-self-hosting-plan.md',     url: docUrl('09-project/sdev-web-self-hosting-plan.md'),     category: 'operations', track: 'systems', icon: Cpu },
];

const SOURCE_ALIASES: Record<string, string> = {
  index: 'hub',
  readme: 'hub',
  overview: 'full',
  book: 'book-en',
  v1: 'reference',
  'v2-prism': 'v2',
  'cortex-spec': 'cortex',
  fop: 'fop-fp',
  fp: 'fop-fp',
  functional: 'fop-fp',
  'feature-oriented': 'fop-fp',
  ai: 'ai-syntax',
  dialects: 'personal',
  extensions: 'personal',
  libraries: 'personal',
  'personal-sdev': 'personal',
  stdlib: 'v2-stdlib',
  web: 'v2-stdlib',
  agent: 'understander',
  'local-brain': 'understander',
  debugger: 'ide',
  linter: 'registry',
  vscode: 'desktop',
  mcp: 'desktop',
  'zero-host-native': 'zero-host',
  pe: 'zero-host',
  'wasi-component': 'wasi',
  boards: 'hardware',
  gis: 'leaflet',
  contrib: 'contributing',
  'env-vars': 'env',
  'project-history': 'history',
  'web-migration': 'web-self-hosting',
};

export function resolveSourceId(raw: string | null | undefined): string {
  if (!raw) return 'book-en';
  const key = raw.toLowerCase();
  if (SOURCES.some(s => s.id === key)) return key;
  if (SOURCE_ALIASES[key] && SOURCES.some(s => s.id === SOURCE_ALIASES[key])) {
    return SOURCE_ALIASES[key];
  }
  return 'book-en';
}

export function normalizeRelPath(baseRelPath: string, href: string): string | null {
  const cleanHref = href.split('#')[0].split('?')[0];
  if (!cleanHref || !cleanHref.endsWith('.md')) return null;
  if (cleanHref.startsWith('/documentation/')) {
    return cleanHref.slice('/documentation/'.length);
  }
  const baseParts = baseRelPath.split('/').slice(0, -1);
  for (const seg of cleanHref.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      baseParts.pop();
    } else {
      baseParts.push(seg);
    }
  }
  return baseParts.join('/');
}
