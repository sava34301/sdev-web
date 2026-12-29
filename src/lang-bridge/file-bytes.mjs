// Files of a program are bytes, but some places that keep them hold only text (the
// browser's storage, open files of the IDE). Bytes that are no UTF-8 text are written there
// as base64 behind a mark, so that they come back as they were.
const MARK = 'sdev:bytes;base64,';

/** a text that `bytesOf` turns into the same bytes again; readable when they are UTF-8 */
export function textOf(bytes) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (!text.startsWith(MARK)) return text;
  } catch { /* no text */ }
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return MARK + btoa(raw);
}

/** the bytes of a file kept as text */
export function bytesOf(text) {
  if (text.startsWith(MARK)) {
    try { return Uint8Array.from(atob(text.slice(MARK.length)), (c) => c.charCodeAt(0)); } catch { /* somebody's own text */ }
  }
  return new TextEncoder().encode(text);
}
