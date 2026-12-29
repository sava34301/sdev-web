// Decimals: comparisons with NaN and the infinities, and how `say` prints every
// size of decimal. What a program must print is worked out here with
// JavaScript's own numbers, not copied from a run.
//
// Negative decimals are written as `0.0 - 1.5` here (`-1.5` is in
// whole-number-cases.mjs).
//
// Shared by test-wasm-runtime.mjs (both compilers on the seed VM) and
// test-native.mjs (through native-cases.mjs). `out` is one entry per line.

// The VM works out `<=` as "not >" and `>=` as "not <", so with NaN both say yes.
const SIX = [
  ['<', (a, b) => a < b], ['>', (a, b) => a > b], ['<=', (a, b) => !(a > b)],
  ['>=', (a, b) => !(a < b)], ['is', (a, b) => a === b], ['is not', (a, b) => a !== b],
];
const VALUES = { nan: NaN, inf: Infinity, low: -Infinity, one: 1.5, two: 2.5, none: 0 };
const START = `set none to 0.0
set nan to none / none
set inf to 1.0 / none
set low to 0.0 - inf
set one to 1.5
set two to 2.5
`;
const PAIRS = [['nan', 'nan'], ['nan', 'one'], ['one', 'nan'], ['nan', 'inf'], ['low', 'nan'], ['nan', 'none'],
  ['inf', 'inf'], ['low', 'low'], ['inf', 'low'], ['low', 'inf'], ['inf', 'one'], ['one', 'inf'], ['low', 'one'], ['one', 'low'],
  ['one', 'two'], ['two', 'one'], ['one', 'one']];
const each = (use) => PAIRS.flatMap(([a, b]) => SIX.map(([op, is]) => use(a, b, op, is(VALUES[a], VALUES[b]))));

/** x, next(x), next(next(x)) … while `on` */
const chain = (x, next, on) => {
  const out = [];
  for (; on(x); x = next(x)) out.push(String(x));
  return out;
};

const WRITTEN = [
  // with an exponent, and with more digits than a decimal holds
  '1.5e3', '2e3', '1.5E-3', '2.5e+2', '1e21', '1e-7', '6.02214076e23', '7E0', '0e5', '1.7976931348623157e308', '2.2250738585072014e-308', '5e-324',
  '3.14159265358979323846264338327950288', '9007199254740993.0', '123456789012345678901234567890.5e-10',
  '0.0', '1.0', '3.0', '0.5', '0.1', '1.25', '100.0', '123456.789', '0.30000000000000004', '0.1234567', '2.718281828459045',
  '0.000001', '0.00000123456789', '0.000000999999999999', '0.0000001', '0.00000025',
  '9007199254740992.0', '18446744073709551616.0', '100000000000000000000.0', '123456789012345680000.0',
  '1000000000000000000000.0', '1234567890123456800000.0',
  '99999999999999991611392.0', '100000000000000000000000.0',
];

// Texts for `num`. The answer is JavaScript's, of the part it understands.
const NUMBER = /^[ \t\n\r]*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i;
export const numOf = (text) => Number(NUMBER.exec(text)?.[0] ?? 0);
const TEXTS = ['0.3', '-0.75', '2.5e3', '1e-7', '', '-', '+', '.', '-.', 'abc', '-abc', 'e5', '.e5', '0', '0.0', '.5', '5.', '+7', ' 7', ' \t-7.25 ', '1.5.5',
  '1e', '1e+', '1e-', '1ex', '1e5.5', '1E3', '1e0005', '12abc', '3.5 kg', '1,5', '0e999999999999', '1e999999999999', '-1e999999999999', '1e-999999999999',
  // where doubles end, at both ends, and the texts half way
  '5e-324', '2.4703282292062327e-324', '2.4703282292062328e-324', '-2.48e-324', '2.2250738585072011e-308', '2.2250738585072014e-308',
  '1.7976931348623157e308', '1.7976931348623158e308', '1.7976931348623159e308', '179769313486231580793e289',
  '9007199254740993', '9007199254740992.99999', '9007199254740993.00000000000000000000001', '9007199254740995', '8.5e22', '1e23',
  `0.${'0'.repeat(400)}1e401`, `1${'0'.repeat(400)}e-400`, `${'0'.repeat(900)}12.5`, '9'.repeat(309), `${'9'.repeat(1000)}e-1000`, `${'9'.repeat(770)}e-1093`];

/** `count` texts of every size and length; many lie half way between two doubles, or right beside that */
export function numberTexts(count, seed = 1) {
  let a = Math.imul(seed, 2654435761) >>> 0 || 1;
  const r = (n) => { a ^= a << 13; a ^= a >>> 17; a ^= a << 5; return (a >>> 0) % n; };
  const digits = (n) => Array.from({ length: n }, () => r(10)).join('');
  const view = new DataView(new ArrayBuffer(8));
  const any = () => { view.setUint32(0, r(2 ** 32)); view.setUint32(4, r(2 ** 32)); return Number.isFinite(view.getFloat64(0)) ? view.getFloat64(0) : any(); };
  // m * 2^e, all digits
  const written = (m, e) => {
    if (e >= 0) return `${m << BigInt(e)}.0`;
    const s = (m * 5n ** BigInt(-e)).toString().padStart(1 - e, '0');
    return `${s.slice(0, e)}.${s.slice(e)}`;
  };
  const out = [];
  while (out.length < count) {
    const sign = ['', '', '-', '+'][r(4)], what = r(7);
    if (what === 0) out.push(String(any()));
    else if (what === 1) out.push(any().toExponential(r(25)));
    else if (what === 2) out.push(`${sign}${digits(1 + r(6))}.${digits(1 + r(6))}`);
    else if (what === 3) out.push(`${sign}${digits(r(40))}.${digits(1 + r(40))}`);
    else if (what === 4) out.push(`${sign}${digits(1 + r(25))}${'eE'[r(2)]}${['', '+', '-'][r(3)]}${r(330)}`);
    else if (what === 5) out.push(sign + digits(1 + r(19)));
    else {
      const e = r(4) ? r(160) - 110 : r(2044) - 1074;
      const half = written(2n * ((1n << 52n) | BigInt(r(2 ** 32)) << 20n | BigInt(r(2 ** 20))) + 1n, e - 1);
      out.push(half, `${half}${'0'.repeat(r(4) ? r(9) : r(900))}1`, half.replace(/[1-9](\.?0*)$/, (last) => `${last[0] - 1}${last.slice(1).replace(/0/g, '9')}${last.includes('.') ? '' : '9'}`));
    }
  }
  return out.slice(0, count);
}

const RANDOM = numberTexts(400);
// written in a program: no sign, a digit in front, and not past the ends
const IN_PROGRAM = numberTexts(900, 7).filter((t) => /^\d+(?:\.\d+)?e[+-]?\d+$/i.test(t) && t.length < 40 && Number.isFinite(Number(t))).slice(0, 120);

export const DECIMAL_CASES = [
  {
    name: 'decimal-written-with-exponent',
    src: `${IN_PROGRAM.map((t) => `say ${t}`).join('\n')}
set e3 to 7
say 2 * e3
say 1.5e3 + 1
say 1.5e3 is 1500.0
say 2e0 / 4
set xs to [1e2, "a", 2.5e-1]
say xs[0] + 1
say xs[2]
say 0x1e3
say -1.25e-7`,
    out: [...IN_PROGRAM.map((t) => String(Number(t))), '14', '1501', '1', '0.5', '101', '0.25', '483', '-1.25e-7'],
  },
  {
    // `num`, and `int` beside it, which stops at the point
    name: 'decimal-of-text',
    src: `${TEXTS.map((t) => `say num("${t.replace('\t', '\\t')}")`).join('\n')}
say num("0.3") is 0.3
say num("-0.75") + 0.75
say 1.0 / num("-0")
set t to "-1.5e2"
say num(t)
say int(t)
say int("2.5e3") + int("1e5") + int(" 40")
say num(5)`,
    out: [...TEXTS.map((t) => String(numOf(t))), '1', '0', '-Infinity', '-150', '-1', '43', '5'],
  },
  {
    name: 'decimal-of-random-text',
    src: `for each t in split("${RANDOM.join('|')}", "|")
  say num(t)
end`,
    out: RANDOM.map((t) => String(numOf(t))),
  },
  {
    name: 'decimal-in-text',
    src: `${START}say str(two)
say text(two) + "!"
say "a " + two
say two + " b"
say two + "|" + 1.0 / 3.0 + "|" + 0.0000001
say str(nan) + str(inf) + str(low) + str(none)
say length(str(1000000000000000000000.0))
say concat(two, "x") + concat("x", two)
say upper(inf) + lower(nan) + trim(two)
say substr(1234.5, 1, 4) + replace(1.25, ".", ",") + split(0.125, ".")[1]
say contains(one, 0.5) + find(two, ".")
say two is "2.5"
say "2.5" is not two
to tell with p
  set v to p * 1.0
  return "v " + v + str(v + 0.25)
end
say tell(1.5)
set list to [0.5, 0.25]
say "l " + list[1]
set t to {"name": "Ana", "h": 0.30000000000000004}
set k to "h"
say "t " + t[k]
say "t " + t["h"]`,
    out: ['2.5', '2.5!', 'a 2.5', '2.5 b', '2.5|0.3333333333333333|1e-7', 'NaNInfinity-Infinity0', '5', '2.5xx2.5',
      'INFINITYnan2.5', '234.1,25125', '1', '1', '0', 'v 1.51.75', 'l 0.25', 't 0.30000000000000004', 't 0.30000000000000004'],
  },
  {
    // every size and every number of digits, as a text
    name: 'decimal-in-text-all-sizes',
    src: `set x to 1.0 / 3.0
while x < x * 7.0
  say "" + x
  set x to x * 7.0
end
set x to 2.0 / 3.0
while x > 0.0
  say str(x)
  set x to x / 13.0
end`,
    out: [...chain(1 / 3, (x) => x * 7, (x) => x < x * 7), ...chain(2 / 3, (x) => x / 13, (x) => x > 0)],
  },
  {
    name: 'decimal-compare',
    src: START + each((a, b, op) => `say ${a} ${op} ${b}`).join('\n'),
    out: each((a, b, op, yes) => (yes ? '1' : '0')),
  },
  {
    // in a function, where `fneg(fneg(x))` says that a parameter is a decimal, and as conditions
    name: 'decimal-compare-in-function',
    src: `${START}to six with p q
  set a to fneg(fneg(p))
  set b to fneg(fneg(q))
  set seen to ""
${SIX.map(([op], i) => `  if a ${op} b\n    set seen to seen + "${i}"\n  end`).join('\n')}
  return seen + "."
end
${PAIRS.map(([a, b]) => `say six(${a}, ${b})`).join('\n')}`,
    out: PAIRS.map(([a, b]) => `${SIX.map(([, is], i) => (is(VALUES[a], VALUES[b]) ? i : '')).join('')}.`),
  },
  {
    name: 'decimal-compare-and-or-not',
    src: `${START}say not (nan < one)
say nan < one or one < two
say nan is nan and one < two
set turns to 0
while nan < one
  set turns to turns + 1
  break
end
say turns`,
    out: ['1', '1', '0', '0'],
  },
  {
    name: 'decimal-say-not-finite',
    src: `${START}say nan
say inf
say low
say inf - inf
say low * 0.0
say none * low
say fneg(none)
say one / inf
say one / low`,
    out: ['NaN', 'Infinity', '-Infinity', 'NaN', 'NaN', 'NaN', '0', '0', '0'],
  },
  {
    name: 'decimal-say-written',
    src: WRITTEN.map((x) => `say ${x}\nsay 0.0 - ${x}`).join('\n'),
    out: WRITTEN.flatMap((x) => [String(+x), String(-x)]),
  },
  {
    // the last ones before the layout or the spacing of doubles changes
    name: 'decimal-say-edges',
    src: `say 9007199254740992.0 - 1.0
say 4503599627370496.0 - 0.5
say 1000000000000000000000.0 - 131072.0
say 9007199254740992.0 * 1024.0
say 0.1 + 0.2
say 1.0 - 0.9
say 100000000000000000000000.0 / 3.0`,
    out: [2 ** 53 - 1, 2 ** 52 - 0.5, 1e21 - 131072, 2 ** 63, 0.1 + 0.2, 1 - 0.9, 1e23 / 3].map(String),
  },
  {
    // from the largest double to the smallest: all powers of two, and tens
    // that pick up rounding on the way
    name: 'decimal-say-powers-of-two',
    src: `set x to 1.0
while x < x * 2.0
  say x
  set x to x * 2.0
end
set x to 0.5
while x > 0.0
  say x
  set x to x / 2.0
end`,
    out: [...chain(1, (x) => x * 2, (x) => x < x * 2), ...chain(0.5, (x) => x / 2, (x) => x > 0)],
  },
  {
    name: 'decimal-say-tens',
    src: `set x to 1.0
while x < x * 10.0
  say x
  set x to x * 10.0
end
set x to 0.0 - 1.0
while x < 0.0
  say x
  set x to x / 10.0
end`,
    out: [...chain(1, (x) => x * 10, (x) => x < x * 10), ...chain(-1, (x) => x / 10, (x) => x < 0)],
  },
  {
    // 16 and 17 digits
    name: 'decimal-say-all-digits',
    src: `set x to 1.0 / 3.0
while x < x * 7.0
  say x
  set x to x * 7.0
end
set x to 2.0 / 3.0
while x > 0.0
  say x
  set x to x / 13.0
end`,
    out: [...chain(1 / 3, (x) => x * 7, (x) => x < x * 7), ...chain(2 / 3, (x) => x / 13, (x) => x > 0)],
  },
];
