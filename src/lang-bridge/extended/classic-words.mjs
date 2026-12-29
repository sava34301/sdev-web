// The compiler's messages show code the way v2 writes it. A classic program gets them in
// v1's spelling, and the message catalogue finds its rows through the way back.

/** what a message says for v2, and for a classic program */
const PAIRS = [
  ['`set seen: shared of list of text to shared([])`', '`forge seen: shared of list of text be shared([])`'],
  ['`set name to value`', '`forge name be value`'],
  ['`set … to`', '`forge … be`'],
  ['`set` or `to` in layer', '`forge` or `conjure` in layer'],
  ['`to`, `default to` or `type`', '`conjure`, `default conjure` or `type`'],
  ['expected `to` or `type`', 'expected `conjure` or `type`'],
  ['an operation (`to name …`)', 'an operation (`conjure name(…)`)'],
  ['with `set` and', 'with `forge` and'],
  ['`return`', '`yield`'],
  ['`throw`', '`hurl`'],
  ['after the `end` of the block', 'after the `;;` of the block'],
  ['expected end, got', 'expected ;;, got'],
  ['an else arm', 'an otherwise arm'],
];
const change = (text, from, to) => PAIRS.reduce((t, p) => t.split(p[from]).join(p[to]), text);

export const toClassicWords = (text) => change(text, 0, 1);
export const fromClassicWords = (text) => change(text, 1, 0);
/** v1's spelling of the keywords a translated message names */
export const CLASSIC_NAMES = { set: 'forge', to: 'conjure', return: 'yield', end: ';;', else: 'otherwise' };
/** a translated message with those words: `forge x conjure 1` is `forge x be 1`, and `throw` is `hurl` */
export const settleClassic = (text) => text.replace(/(forge [^`]*?)conjure\b/g, '$1be').replace(/forge(`? … `?)conjure\b/g, 'forge$1be').replace(/`throw`/g, '`hurl`');
