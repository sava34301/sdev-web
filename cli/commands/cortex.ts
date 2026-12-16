import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import {
  compileCortexSelf,
  formatCortexDiagnostic,
  formatCortexSelf,
  grammarCortexSelf,
  holesCortexSelf,
  isCortex,
  runCortexSelfCli,
  signaturesCortexSelf,
  type SelfCortexCompileResult,
  type SelfCortexDiagnostic,
} from '@/lang-bridge/cortex-self';
import { stripSignature } from '@/lang/dialect/signature';
import { emit, flag } from '../args';
import { readSource } from '../pipeline';
import { cmdRun } from './run';

export function isCortexFileSource(raw: string): boolean {
  return isCortex(stripSignature(raw));
}

export function cortexProjectRoot(file: string): string {
  let dir = dirname(resolve(file));
  for (;;) {
    if (existsSync(resolve(dir, 'cortex.json'))) return dir;
    const up = dirname(dir);
    if (up === dir) return dirname(resolve(file));
    dir = up;
  }
}

export function cortexRelName(root: string, file: string): string {
  return relative(root, resolve(file)).replace(/\\/g, '/');
}

export async function compileCortexFile(file: string, rawOverride?: string): Promise<{
  root: string;
  name: string;
  source: string;
  result: SelfCortexCompileResult;
}> {
  const source = stripSignature(rawOverride ?? readSource(file));
  const root = cortexProjectRoot(file);
  const name = cortexRelName(root, file);
  const readFile = (p: string): string | null => {
    try {
      return stripSignature(readFileSync(resolve(root, p), 'utf8'));
    } catch {
      return null;
    }
  };
  const result = await compileCortexSelf({ file: name, source, readFile });
  return { root, name, source, result };
}

function reportDiagnostics(diags: SelfCortexDiagnostic[], asJson: boolean, ok: boolean): void {
  if (asJson) {
    process.stdout.write(JSON.stringify({ format: 1, ok, diagnostics: diags }, null, 2) + '\n');
    return;
  }
  for (const d of diags) {
    process.stderr.write(formatCortexDiagnostic(d) + '\n');
  }
}

export async function cmdCortexCheck(file: string): Promise<void> {
  const asJson = flag('--json');
  const { result } = await compileCortexFile(file);
  if (asJson) {
    reportDiagnostics(result.diagnostics, true, result.ok);
  } else {
    if (result.diagnostics.length > 0) {
      reportDiagnostics(result.diagnostics, false, result.ok);
    }
    if (result.ok) {
      console.log('OK — Cortex type & effect check passed (self-hosted)');
    }
  }
  if (!result.ok) process.exit(1);
}

export async function cmdCortexFmt(file: string): Promise<void> {
  const asJson = flag('--json');
  const checkOnly = flag('--check');
  const writeInPlace = flag('-w', '--write');
  const raw = readSource(file);
  const source = stripSignature(raw);
  const root = cortexProjectRoot(file);
  const name = cortexRelName(root, file);

  const r = await formatCortexSelf(source, name);
  if (!r.ok) {
    reportDiagnostics(r.diagnostics, asJson, false);
    process.exit(1);
  }
  const normalized = source.replace(/\r\n?/g, '\n');
  if (checkOnly) {
    if (r.text !== normalized) {
      process.stderr.write(`${name}: not formatted (run sdev fmt -w ${file})\n`);
      process.exit(1);
    }
    return;
  }
  if (writeInPlace) {
    if (r.text === normalized) {
      console.log(basename(file), 'is already formatted');
      return;
    }
    writeFileSync(resolve(process.cwd(), file), r.text!);
    console.log('formatted', basename(file));
    return;
  }
  process.stdout.write(r.text!);
}

export async function cmdCortexLint(file: string): Promise<void> {
  const asJson = flag('--json');
  const { name, source, result } = await compileCortexFile(file);
  const diags: SelfCortexDiagnostic[] = [...result.diagnostics];

  const fmt = await formatCortexSelf(source, name);
  if (fmt.ok && fmt.text !== source.replace(/\r\n?/g, '\n')) {
    diags.push({
      code: 'W0501',
      severity: 'warning',
      message: `file is not in canonical Cortex layout (run 'sdev fmt -w ${file}')`,
      file: name,
      span: { line: 1, col: 1, len: 13 },
    });
  }

  if (asJson) {
    reportDiagnostics(diags, true, result.ok);
    if (!result.ok) process.exit(1);
    return;
  }

  if (diags.length === 0) {
    console.log(`✓ ${basename(file)} — no Cortex diagnostics or layout warnings (self-hosted)`);
    return;
  }

  for (const d of diags) {
    const loc = `${d.file}:${d.span.line}:${d.span.col}`;
    const sev = d.severity.toUpperCase().padEnd(7);
    console.log(`${loc}  ${sev} [${d.code}] ${d.message}`);
    if (d.fix) console.log(`          fix: replace with '${d.fix.text}'`);
  }
  const errors = diags.filter((d) => d.severity === 'error').length;
  const warnings = diags.filter((d) => d.severity === 'warning').length;
  console.log(`\n${diags.length} issue${diags.length === 1 ? '' : 's'} (${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'})`);
  if (errors > 0) process.exit(1);
}

export async function cmdCortexSig(file: string): Promise<void> {
  const asJson = flag('--json');
  const source = stripSignature(readSource(file));
  const root = cortexProjectRoot(file);
  const name = cortexRelName(root, file);
  const r = await signaturesCortexSelf(source, name);
  if (!r.ok) {
    reportDiagnostics(r.diagnostics, asJson, false);
    process.exit(1);
  }
  emit(r.text!);
}

export async function cmdCortexHoles(file: string): Promise<void> {
  const source = stripSignature(readSource(file));
  const root = cortexProjectRoot(file);
  const name = cortexRelName(root, file);
  const readFile = (p: string): string | null => {
    try {
      return stripSignature(readFileSync(resolve(root, p), 'utf8'));
    } catch {
      return null;
    }
  };
  const r = await holesCortexSelf({ file: name, source, readFile });
  process.stdout.write(JSON.stringify(r, null, 2) + '\n');
}

export async function cmdCortexLower(file: string): Promise<void> {
  const asJson = flag('--json');
  const { result } = await compileCortexFile(file);
  if (!result.ok) {
    reportDiagnostics(result.diagnostics, asJson, false);
    process.exit(1);
  }
  emit(result.v2!);
}

export async function cmdCortexGrammar(): Promise<void> {
  const text = await grammarCortexSelf(flag('--json'));
  process.stdout.write(text.endsWith('\n') ? text : text + '\n');
}

export async function cmdCortexAst(file: string): Promise<void> {
  const { name, source, result } = await compileCortexFile(file);
  if (!result.ok) {
    reportDiagnostics(result.diagnostics, flag('--json'), false);
    process.exit(1);
  }
  const sig = await signaturesCortexSelf(source, name);
  emit(JSON.stringify({
    runtime: 'cortex',
    compiler: 'lang/cortex/compiler/cortexc.sdev',
    file: name,
    signatures: sig.text ?? '',
    holes: result.holes,
    loweredV2: result.v2 ?? '',
  }, null, 2));
}

export async function cmdCortexSubcommand(argv: string[]): Promise<void> {
  if (argv[0] === 'run') {
    const target = argv.slice(1).find((a) => !a.startsWith('--'));
    await cmdRun(target);
    return;
  }
  const cwd = process.cwd().replace(/\\/g, '/');
  const r = await runCortexSelfCli(argv, {
    cwd,
    readFallback: (p) => {
      try {
        const disk = isAbsolute(p) ? p : resolve(process.cwd(), p);
        return stripSignature(readFileSync(disk, 'utf8'));
      } catch {
        return null;
      }
    },
    onWrite: (p, content) => {
      try {
        const disk = isAbsolute(p) ? p : resolve(process.cwd(), p);
        writeFileSync(disk, content);
        return true;
      } catch {
        return false;
      }
    },
  });
  if (r.out) process.stdout.write(r.out);
  if (r.err) process.stderr.write(r.err);
  if (r.code !== 0) process.exit(r.code);
}

export const CORTEX_DIAGNOSTIC_DOCS: Record<string, { title: string; severity: 'error' | 'warning'; explanation: string; fixHint: string }> = {
  C0101: { title: 'Unknown type', severity: 'error', explanation: 'A type annotation names a type, schema, or enum that does not exist in scope.', fixHint: 'Use a built-in Cortex type (int, num, bool, text, none, list[T], map[T], Result[T]) or define/import the schema or enum.' },
  C0102: { title: 'Unknown name, function, or module member', severity: 'error', explanation: 'An identifier or module member is referenced before definition or import.', fixHint: 'Check spelling (see the compiler fix suggestion) or import the module providing it.' },
  C0103: { title: 'Duplicate binding in block', severity: 'error', explanation: 'A let or var redefines an existing binding in the same block.', fixHint: 'Assign with `=` to a `var`, or choose a distinct binding name.' },
  C0104: { title: 'Duplicate top-level item, field, or enum case', severity: 'error', explanation: 'Every top-level item name in a Cortex module must be unique across all item kinds.', fixHint: 'Rename or merge the duplicate item, schema field, or enum variant.' },
  C0105: { title: 'Item shadows a core builtin', severity: 'error', explanation: 'Top-level items cannot reuse the name of a Cortex core builtin (such as print, len, str).', fixHint: 'Choose a non-builtin identifier for the item.' },
  C0106: { title: 'Unknown field, enum case, or method', severity: 'error', explanation: 'Accessed field, enum variant, or Result method does not exist on the target type.', fixHint: 'Verify the schema/record fields, enum variants, or Result methods (is_ok, is_err, unwrap_or).' },
  C0107: { title: 'Private item accessed across modules', severity: 'error', explanation: 'Items starting with `_` are private to their defining module.', fixHint: 'Remove the leading `_` to make the item public, or call a public wrapper function.' },
  C0201: { title: 'Type mismatch', severity: 'error', explanation: 'An expression type does not match the expected parameter, return, operator, or assignment type.', fixHint: 'Convert explicitly (str, to_int, to_num) or align the signature and expression types.' },
  C0202: { title: 'Wrong number of arguments', severity: 'error', explanation: 'A function or builtin was called with too few or too many arguments.', fixHint: 'Check the function signature with `sdev sig <file>` and pass the exact parameter count.' },
  C0203: { title: 'Non-boolean condition', severity: 'error', explanation: 'Cortex has no implicit truthiness; `if` and `while` conditions must be `bool`.', fixHint: 'Write an explicit comparison such as `len(xs) > 0` or `x != none`.' },
  C0204: { title: 'Type annotation required', severity: 'error', explanation: 'Empty literals (`[]`, `{}`), `none`, or `Err(...)` cannot infer their element/payload type alone.', fixHint: 'Add an explicit type annotation, e.g. `let xs: list[int] = []`.' },
  C0205: { title: 'Missing return on some control-flow path', severity: 'error', explanation: 'Every path through a function returning a non-`none` type must end in `return` or `panic`.', fixHint: 'Add a final `return` statement or handle all `if`/`else` and `match` branches.' },
  C0206: { title: 'Non-exhaustive match', severity: 'error', explanation: 'A `match` on `Result`, `T?`, or an `enum` does not cover every case and has no `_` wildcard arm.', fixHint: 'Add arms for all remaining variants (`Ok`/`Err`, `none`, enum cases) or a `_ => ...` fallback.' },
  C0207: { title: '`?` operator inside short-circuit `&&` or `||`', severity: 'error', explanation: '`?` is forbidden in the right operand of `&&` or `||` because hoisting would alter short-circuit evaluation.', fixHint: 'Bind or match the `Result` in an `if` block before combining booleans.' },
  C0209: { title: 'Non-scalar value in string interpolation', severity: 'error', explanation: 'String interpolation `{x}` accepts `int`, `num`, `bool`, `text`, and `enum` values only.', fixHint: 'Format lists, maps, records, or Results into text before interpolating.' },
  C0210: { title: 'Optional scalar type (Phase 2)', severity: 'error', explanation: 'Optional `int?`, `num?`, `bool?`, and `text?` arrive in Phase 2; Phase 1 supports `T?` on lists, maps, and records.', fixHint: 'Use `Result[T]`, a sentinel record, or an optional record/list in Phase 1.' },
  C0211: { title: 'Invalid `main` signature', severity: 'error', explanation: 'Entry point `fn main` must take zero parameters and return `none` or `Result[none]`.', fixHint: 'Use `fn main() -> none` or `fn main() -> Result[none] effects [...]`.' },
  C0212: { title: 'Assignment to immutable binding', severity: 'error', explanation: '`let` bindings, function parameters, `const` items, and `for` loop variables cannot be reassigned.', fixHint: 'Declare mutable locals with `var`.' },
  C0213: { title: '`?` outside a `Result`-returning function', severity: 'error', explanation: 'The `?` operator propagates `Err` and can only be used inside a function returning `Result[T]`.', fixHint: 'Change the enclosing function return type to `Result[...]` or handle the result with `match`.' },
  C0214: { title: '`break` or `continue` outside a loop', severity: 'error', explanation: '`break` and `continue` are valid only inside `for` or `while` loops.', fixHint: 'Use `return` to exit a function early.' },
  C0215: { title: 'Unreachable `match` arm after `_`', severity: 'error', explanation: 'A wildcard `_` arm matches everything, making any following arms unreachable.', fixHint: 'Place `_ => ...` as the final arm of the `match`.' },
  C0216: { title: 'Mismatched `return` value', severity: 'error', explanation: 'A `none` function returned a value, or a value-returning function used bare `return`.', fixHint: 'Match `return` statements to the function return type.' },
  C0217: { title: 'Builtin or module used as a value', severity: 'error', explanation: 'Core builtins and imported module namespaces cannot be stored in variables as first-class function values.', fixHint: 'Wrap the builtin call in a typed `fn` if you need a function reference.' },
  C0218: { title: 'Missing required record/schema fields', severity: 'error', explanation: 'A record or schema literal omitted one or more non-optional fields.', fixHint: 'Supply all required fields declared on the record or schema.' },
  C0219: { title: '`print` or `panic` used as an expression', severity: 'error', explanation: '`print(...)` and `panic(...)` are statement-only builtins in Cortex.', fixHint: 'Place `print(...)` or `panic(...)` on its own statement line.' },
  C0301: { title: 'Undeclared side effect', severity: 'error', explanation: 'A function uses an effect (`io`, `fs.read`, `fs.write`, `net`, `random`, `proc`, etc.) not covered by its `effects [...]` clause.', fixHint: 'Add the required effect to `effects [...]` on the function signature.' },
  C0303: { title: 'Unknown or malformed effect', severity: 'error', explanation: 'An effect in `effects [...]` is not a valid Cortex capability or has invalid arguments.', fixHint: 'Use valid effects: `io`, `fs.read("dir")`, `fs.write("dir")`, `net("host")`, `random`, `proc`.' },
  C0304: { title: 'Effect folder escapes project root', severity: 'error', explanation: 'Effect folder paths must stay within the project root (no `..`, drive letters, or leading `/`).', fixHint: 'Use a relative project folder like `"src"` or `"."` (or `"*"` for CLI tools).' },
  C0501: { title: 'Identifier case convention violation', severity: 'error', explanation: 'Types, schemas, and enums must start with UpperCase; functions, variables, fields, and constants must start with lower_case or `_`.', fixHint: 'Rename the identifier to match Cortex naming rules.' },
  C0502: { title: 'Chained comparison', severity: 'error', explanation: 'Comparisons do not chain in Cortex (`a < b < c` is rejected).', fixHint: 'Combine comparisons explicitly with `&&`: `a < b && b < c`.' },
  C0503: { title: 'Arbitrary expression inside string interpolation', severity: 'error', explanation: 'Only variable names and field paths (`{name}` or `{rec.field}`) are allowed inside `{...}` in text literals.', fixHint: 'Bind complex expressions to a `let` variable first, then interpolate `{var_name}`.' },
  C0504: { title: 'Unexpected token', severity: 'error', explanation: 'The Cortex parser encountered syntax that does not match the grammar.', fixHint: 'Check braces, parameter types, return `-> type`, or run `sdev grammar`.' },
  C0505: { title: 'Double underscore `__` in identifier', severity: 'error', explanation: 'Names containing `__` are reserved for compiler-generated symbols during v2 lowering.', fixHint: 'Use single underscores (`snake_case`) instead.' },
  C0506: { title: 'Missing `#!sdev cortex` header', severity: 'error', explanation: 'Every Cortex module must start with `#!sdev cortex` on line 1.', fixHint: 'Add `#!sdev cortex` as the very first line of the file.' },
  C0508: { title: 'Unclosed text literal', severity: 'error', explanation: 'A quoted `"..."` or triple-quoted `"""..."""` string literal was not closed.', fixHint: 'Add the matching closing quote.' },
  C0509: { title: 'Unknown escape sequence', severity: 'error', explanation: 'Cortex strings support `\\n`, `\\t`, `\\\\`, `\\"`, `\\{`, and `\\}` escapes only.', fixHint: 'Use a supported escape or escape literal braces as `\\{` and `\\}`.' },
  C0510: { title: 'Statement on same line as `{`', severity: 'error', explanation: 'Block statements in Cortex must start on a new line after `{`.', fixHint: 'Insert a newline after `{`, or run `sdev fmt -w <file>`.' },
  C0601: { title: '`std.*` import missing major version', severity: 'error', explanation: 'Standard library imports must pin a major version, such as `import std.ai@1`.', fixHint: 'Append `@1` to the `std.*` import.' },
  C0603: { title: 'Import cycle', severity: 'error', explanation: 'Two or more Cortex modules import each other in a cycle.', fixHint: 'Extract shared types and functions into a common leaf module.' },
  C0604: { title: 'Module not found or unavailable', severity: 'error', explanation: 'The imported `.sdev` file could not be found under the project root (or belongs to a future Cortex phase).', fixHint: 'Verify the module path relative to `cortex.json` and ensure its first line is `#!sdev cortex`.' },
  C0901: { title: 'Construct from a later Cortex phase', severity: 'error', explanation: 'AI runtime (`prompt`, `agent`, `eval`) and training (`net`, `train`) constructs are parsed by the grammar and land in Phases 2–3.', fixHint: 'Use Phase 1 core constructs (`fn`, `schema`, `enum`, `const`, `Result`, effects, modules).' },
  W0101: { title: '`todo` typed hole present', severity: 'warning', explanation: 'The program contains an unfinished `todo: T` hole that will panic if reached at run time.', fixHint: 'Inspect holes with `sdev holes --json <file>` and replace `todo: T` with an implementation.' },
  W0102: { title: 'Ignored `Result` value', severity: 'warning', explanation: 'A call returning `Result[T]` was used as a statement without `?`, `let _ = ...`, or `match`.', fixHint: 'Propagate errors with `?` or handle the `Result` explicitly.' },
  W0103: { title: 'No-op expression statement', severity: 'warning', explanation: 'A pure expression statement has no effect and its value is discarded.', fixHint: 'Bind the value with `let`, `return` it, or remove the statement.' },
  W0303: { title: 'Unused declared effect', severity: 'warning', explanation: 'A function declares an effect in `effects [...]` that its body never uses.', fixHint: 'Remove the unused effect to keep the function grant minimal.' },
  W0501: { title: 'File not formatted in canonical Cortex layout', severity: 'warning', explanation: 'The file differs from the single canonical Cortex format produced by `sdev fmt`.', fixHint: 'Run `sdev fmt -w <file>`.' },
};
