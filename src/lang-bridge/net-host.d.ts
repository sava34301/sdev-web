/** The request inside a path a program reads ("sdev:net:…"), or null. */
export function netRequest(path: Uint8Array): Uint8Array | null;
/** The request with the bytes of the program's memory that it names. */
export function withMemory(request: Uint8Array, mem: WebAssembly.Memory): Uint8Array;
export interface Net { ask(request: Uint8Array): Uint8Array; close(): void }
export function createNet(): Net;
