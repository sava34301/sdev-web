/**
 * Permissions for shared programs.
 *
 * A program someone else shared declares what it reaches outside itself with a
 * header comment, written in the file's own comment syntax:
 *
 *   // needs net, files          (v1, sdev:ai, Cortex)
 *   # needs net                  (v1, v2)
 *
 * Without a header a shared program gets the safe default: nothing outside
 * the program (no files, no network, no devices, no AI calls, no native code).
 *
 * Two checks use this module:
 *   - before a shared program runs, `checkPermissions` reads the source and
 *     refuses it if it calls a host function of a group it did not declare;
 *   - while it runs, the runtimes refuse the same calls (`guardedNames` for the
 *     v1 interpreter, the host imports of the v2 WebAssembly runtime), which
 *     also covers code that arrives through `use`d libraries.
 *
 * Your own files are not checked: these rules apply to programs you run from
 * someone else's share link.
 */

export type Permission = 'files' | 'net' | 'serial' | 'ai' | 'native';

export const PERMISSIONS: readonly Permission[] = ['files', 'net', 'serial', 'ai', 'native'];

export const PERMISSION_LABELS: Record<Permission, string> = {
  files: 'read and write files',
  net: 'use the network',
  serial: 'talk to a connected board',
  ai: 'send the program to an online AI',
  native: 'load native code',
};

/**
 * Host functions by group. Only functions that reach outside the program are
 * listed: the in-memory files of `inscribe`/`decipher` and the simulated
 * kernel's `fsRead`/`fsWrite` stay inside the run and need nothing.
 * The API registry reads this table (ApiEntry.needs).
 */
export const PERMISSION_FUNCTIONS: Record<Permission, readonly string[]> = {
  files: ['read_file', 'write_file', 'append_file', 'file_exists', 'listDir', 'save_html'],
  net: ['invoke', 'http_get', 'fetch', 'http_request', 'crawl', 'crawl_many'],
  serial: [],
  ai: ['teacher_query', 'distill_batch', 'evolve_weights', 'evolve_tick', 'evolve_forever'],
  native: ['ffi_open', 'ffi_sym', 'ffi_call', 'ffi_close'],
};

const BY_NAME = new Map<string, Permission>();
for (const p of PERMISSIONS) for (const n of PERMISSION_FUNCTIONS[p]) BY_NAME.set(n, p);

/** The permission a function needs, or null. `py_<name>` variants count as `<name>`. */
export function permissionOf(name: string): Permission | null {
  if (name.startsWith('_fx_net_') || name.startsWith('_fx_h2_')) return 'net'; // what lang/stdlib/v2/http.sdev is made of
  return BY_NAME.get(name) ?? BY_NAME.get(name.replace(/^py_/, '')) ?? null;
}

export interface NeedsHeader {
  /** Declared permissions (empty without a header). */
  needs: Permission[];
  /** 1-based line of the header, or null. */
  line: number | null;
  /** Words in the header that are not permissions. */
  unknown: string[];
}

const NEEDS_LINE = /^\s*(?:\/\/|#)\s*needs\s*:?\s+(.+?)\s*$/i;

/**
 * Read the `needs` header. It belongs to the top of the file: only blank
 * lines, comments and directives (`#!sdev v2`, `!#ai`, `#!dialect …`) may come
 * before it.
 */
export function readNeeds(source: string): NeedsHeader {
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let i = 0; i < lines.length && i < 40; i++) {
    const raw = lines[i];
    const m = NEEDS_LINE.exec(raw);
    if (m) {
      const words = m[1].split(/[\s,]+/).map((w) => w.toLowerCase()).filter(Boolean);
      const needs = PERMISSIONS.filter((p) => words.includes(p));
      const unknown = words.filter((w) => !(PERMISSIONS as readonly string[]).includes(w));
      return { needs, line: i + 1, unknown };
    }
    const t = raw.trim();
    if (!t || t.startsWith('//') || t.startsWith('#') || t.startsWith('!#')) continue;
    break;
  }
  return { needs: [], line: null, unknown: [] };
}

export interface PermissionUse {
  permission: Permission;
  /** The function or construct that needs it. */
  what: string;
  line: number;
}

/** Remove strings and comments from one line so names inside them don't count. */
function codeOf(line: string): string {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) { quote = null; out += ch; }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; out += ch; continue; }
    if (ch === '#' || (ch === '/' && line[i + 1] === '/')) break;
    out += ch;
  }
  return out;
}

const CALL = /(?<![\w.$])([A-Za-z_]\w*)\s*\(/g;

/** Everything in the source that reaches outside the program. */
export function scanUses(source: string): PermissionUse[] {
  const uses: PermissionUse[] = [];
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = i + 1;
    const t = raw.trim();
    // !#agent:online sends the file to the website's AI before it runs.
    if (/^!#agent\s*:\s*online\b/i.test(t)) uses.push({ permission: 'ai', what: '!#agent:online', line });
    const code = codeOf(raw);
    // A board block is firmware for a connected device.
    // (read from the raw line: `code` has the text inside quotes removed)
    const board = /^\s*board\s+["']/.test(code) ? /^\s*board\s+["']([^"']+)["']/.exec(raw) : null;
    if (board) uses.push({ permission: 'serial', what: `board "${board[1]}"`, line });
    // `link "file.sdev"` (v1) or `use "file.sdev"` (v2, non-stdlib/non-registry) reads a local file on disk.
    const link = /^\s*link\b/.test(code) ? /^\s*link\b[^"']*["']([^"']+)["']/.exec(raw) : null;
    if (link) uses.push({ permission: 'files', what: `link "${link[1]}"`, line });
    const useMod = /^\s*use\s+["']/.test(code) ? /^\s*use\s+["']([^"']+)["']/.exec(raw) : null;
    if (useMod && !/^(?:@|\.?\/?lang\/(?:stdlib|web|compiler|runtime)\/)/.test(useMod[1])) {
      uses.push({ permission: 'files', what: `use "${useMod[1]}"`, line });
    }
    // the libraries that open connections
    if (useMod && /^(?:\.?\/?lang\/stdlib\/v2\/)(?:http|websocket)\.sdev$/.test(useMod[1])) {
      uses.push({ permission: 'net', what: `use "${useMod[1]}"`, line });
    }
    for (const m of code.matchAll(CALL)) {
      const p = permissionOf(m[1]);
      if (p) uses.push({ permission: p, what: m[1], line });
    }
  });
  return uses;
}

export interface PermissionReport extends NeedsHeader {
  uses: PermissionUse[];
  /** Uses of groups the header does not declare. */
  missing: PermissionUse[];
  ok: boolean;
}

export function checkPermissions(source: string): PermissionReport {
  const header = readNeeds(source);
  const uses = scanUses(source);
  const missing = uses.filter((u) => !header.needs.includes(u.permission));
  return { ...header, uses, missing, ok: missing.length === 0 };
}

/** The header line for these permissions, in the file's own comment syntax (v2 has only `#`). */
export function needsLine(source: string, perms: readonly Permission[]): string {
  const mark = /^\s*#!sdev\s+v2\b/m.test(source.split('\n', 10).join('\n')) ? '#' : '//';
  return `${mark} needs ${perms.join(', ')}`;
}

/** One message for a refused program, e.g. for the CLI or a toast. */
export function refusalMessage(report: PermissionReport, source = ''): string {
  const groups = [...new Set(report.missing.map((u) => u.permission))];
  const where = report.missing.map((u) => `  line ${u.line}: ${u.what} needs "${u.permission}"`).join('\n');
  const header = needsLine(source, [...new Set([...report.needs, ...groups])]);
  return `This shared program was not run: it tries to ${groups.map((g) => PERMISSION_LABELS[g]).join(' and ')} without declaring it.\n${where}\nIts author can add this line at the top: ${header}`;
}

/** Thrown at run time when a shared program calls a host function it did not declare. */
export class PermissionDenied extends Error {
  constructor(readonly fn: string, readonly permission: Permission) {
    super(`${fn}() needs the "${permission}" permission, and this shared program does not declare it (its author can add a "needs ${permission}" header line)`);
    this.name = 'PermissionDenied';
  }
}

/** Names of a runtime's globals that must be replaced by a refusal for these grants. */
export function guardedNames(globals: Iterable<string>, granted: readonly Permission[]): Array<[string, Permission]> {
  const out: Array<[string, Permission]> = [];
  for (const n of globals) {
    const p = permissionOf(n);
    if (p && !granted.includes(p)) out.push([n, p]);
  }
  return out;
}

/** Why a shared program may not run with these grants, or null if it may. */
export function refusalFor(source: string, granted: readonly Permission[]): string | null {
  const report = checkPermissions(source);
  const missing = report.uses.filter((u) => !granted.includes(u.permission));
  return missing.length ? refusalMessage({ ...report, missing, ok: false }, source) : null;
}

/** Replace the host functions a shared program was not granted, in an environment with `define`. */
export function guardEnvironment(
  env: { ownKeys(): Iterable<string>; define(name: string, value: unknown): void },
  granted: readonly Permission[],
): void {
  for (const [name, permission] of guardedNames([...env.ownKeys()], granted)) {
    env.define(name, { type: 'builtin', call: () => { throw new PermissionDenied(name, permission); } });
  }
}
