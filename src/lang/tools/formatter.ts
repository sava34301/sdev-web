// Lightweight sdev formatter — reindents based on `::` opens and `;;` closes (`{` and `}` in `!#ai` files),
// trims trailing whitespace, normalises blank lines.

export function formatSdev(code: string, indentSize = 2): string {
  // v2 blocks end with `end`, not `;;`: the author's indentation is kept there
  if (/^\s*#!sdev[ \t]+v2\b/.test(code)) {
    return code.split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n');
  }
  const lines = code.split('\n');
  const ai = /^\s*(?:\/\/[^\n]*\n\s*)*!#ai\b/.test(code);
  const indentUnit = ' '.repeat(indentSize);
  let depth = 0;
  const out: string[] = [];

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, ''); // rtrim
    const trimmed = line.trim();

    // Count balance of this line (ignoring contents of strings/comments)
    let opens = 0, closes = 0;
    let inStr: string | null = null;
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i], nx = trimmed[i + 1];
      if (inStr) {
        if (ch === '\\') { i++; continue; }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === '"' || ch === "'") { inStr = ch; continue; }
      if (ch === '/' && nx === '/') break;
      if (ai && ch === '{') opens++;
      else if (ai && ch === '}') closes++;
      else if (ch === ':' && nx === ':') { opens++; i++; }
      else if (ch === ';' && nx === ';') { closes++; i++; }
    }

    // If the line *starts* with closer(s), dedent first
    const startCloses = trimmed.startsWith(';;') || (ai && trimmed.startsWith('}')) ? 1 : 0;
    const localDepth = Math.max(0, depth - startCloses);

    if (trimmed === '') {
      out.push('');
    } else {
      out.push(indentUnit.repeat(localDepth) + trimmed);
    }

    depth = Math.max(0, depth + opens - closes);
  }

  // Collapse 3+ blank lines into 2
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}
