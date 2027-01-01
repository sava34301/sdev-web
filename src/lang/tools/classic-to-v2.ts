/**
 * Classic (v1) and `!#ai` files on the v2 toolchains.
 * ------------------------------------------------------------
 * The versions of SDEV differ in how they are written, not in what they can
 * do, so `sdev native` compiles classic files too: this runs the SDEV-written
 * transpiler (`lang/legacy/v1_frontend.sdev`, `v1_to_v2_program`) in process
 * and hands the v2 text to the native backends. The transpiler adds `use`
 * lines for the low-level libraries a program calls; those libraries ship
 * here (LOWLEVEL_MODULES) so an installed CLI finds them without the repo.
 *
 * Semantics follow v2 on the native targets: `/` on whole numbers truncates,
 * and constructs v2 has no native form for (essences, try/catch, …) are
 * compile errors from the backend that name the construct.
 */
import { createSdevModuleRunner } from '../runtime/sdev-module';
import TEXT from '../../../lang/stdlib/v2/text.sdev?raw';
import LIST from '../../../lang/stdlib/v2/list.sdev?raw';
import FRONTEND from '../../../lang/legacy/v1_frontend.sdev?raw';
import BITS from '../../../lang/stdlib/v2/bits.sdev?raw';
import HW from '../../../lang/stdlib/v2/hw.sdev?raw';
import IRQ from '../../../lang/stdlib/v2/irq.sdev?raw';
import TASKS from '../../../lang/stdlib/v2/tasks.sdev?raw';
import ATOMIC from '../../../lang/stdlib/v2/atomic.sdev?raw';
import ALLOC from '../../../lang/stdlib/v2/alloc.sdev?raw';
import FFI from '../../../lang/stdlib/v2/ffi.sdev?raw';
import MEM from '../../../lang/stdlib/v2/mem.sdev?raw';
import OCE from '../../../lang/stdlib/v2/oce.sdev?raw';

/** The libraries a translated classic file may `use`, by path. */
export const LOWLEVEL_MODULES: Record<string, string> = {
  'lang/stdlib/v2/bits.sdev': BITS,
  'lang/stdlib/v2/hw.sdev': HW,
  'lang/stdlib/v2/irq.sdev': IRQ,
  'lang/stdlib/v2/tasks.sdev': TASKS,
  'lang/stdlib/v2/atomic.sdev': ATOMIC,
  'lang/stdlib/v2/alloc.sdev': ALLOC,
  'lang/stdlib/v2/ffi.sdev': FFI,
  'lang/stdlib/v2/list.sdev': LIST,
  'lang/stdlib/v2/mem.sdev': MEM,
  'lang/stdlib/v2/oce.sdev': OCE,
};

/**
 * Canonical classic sdev → SDEV v2. A fresh runner per file: the transpiler
 * keeps the names it has seen in a global table.
 */
export function classicToV2(source: string): string {
  const runner = createSdevModuleRunner(TEXT, LIST, FRONTEND);
  return runner.callStr('v1_to_v2_program', source);
}

/**
 * A classic construct native builds cannot compile, named, or null. (v2 has
 * the same limits natively; this names them in classic words.)
 */
export function classicNativeLimit(source: string): string | null {
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^essence\s/.test(t)) return `line ${i + 1}: classes (essence) are not supported by native builds — use functions and lists, or run the file with \`sdev run\``;
  }
  return null;
}
