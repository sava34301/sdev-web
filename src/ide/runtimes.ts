import type { RunMode } from './types';

/** Every execution engine the IDE can run a file on, in switcher order. */
export const RUNTIMES: { id: RunMode; short: string; label: string; tip: string; selfHosted: boolean }[] = [
  { id: 'interpreter', short: 'v1', label: 'v1 · Tree-Walk Interpreter', tip: 'v1 tree-walk interpreter (full stdlib: Graphics, UI, Web)', selfHosted: false },
  { id: 'vm', short: 'VM', label: 'v1 · Bytecode Stack VM', tip: 'v1 bytecode compiler + stack VM', selfHosted: false },
  { id: 'v2', short: 'v2', label: 'v2 · Self-Hosted Compiler', tip: 'v2 self-hosted compiler (driver.sdev) on the WebAssembly seed VM', selfHosted: true },
  { id: 'cortex', short: 'Cortex', label: 'Cortex · Typed AI Compiler', tip: 'sdev Cortex — static types, Result[T] & capability effects on the WASM seed VM', selfHosted: true },
  { id: 'self-interp', short: 'Self·Int', label: 'Self-Hosted Interpreter', tip: 'interpreter.sdev — the SDEV interpreter written in SDEV, runs v1 and v2 on the seed VM', selfHosted: true },
  { id: 'v1-self', short: 'Self·v1', label: 'v1 · Self-Hosted Compiler', tip: 'v1_self.sdev — the v1 compiler written in v1, compiles to the seed VM (v2 files use the v2 compiler)', selfHosted: true },
];

export function runtimeInfo(mode: RunMode) {
  return RUNTIMES.find((r) => r.id === mode) ?? RUNTIMES[0];
}
