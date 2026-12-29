/** a text that `bytesOf` turns into the same bytes again; readable when they are UTF-8 */
export function textOf(bytes: Uint8Array): string;
/** the bytes of a file kept as text */
export function bytesOf(text: string): Uint8Array;
