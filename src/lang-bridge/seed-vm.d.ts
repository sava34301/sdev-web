declare module '*/seed-vm.mjs' {
  export function applyFmath(op: number, a: number, b: number): number;
  export function writeBlobToMemory(mem: WebAssembly.Memory, allocStr: (len: number) => number, bytes: Uint8Array): number;
  export function readSliceFromMemory(mem: WebAssembly.Memory, ptr: number, len: number): Uint8Array;
  /** the exports of a seed VM that say what an uncaught `throw` threw */
  export interface ThrownExports {
    memory: WebAssembly.Memory;
    dbg_hp: () => number;
    thrown: () => number;
    thrown_kind: () => number;
  }
  export function thrownText(exports: ThrownExports, poolLength: number): string | null;
}
