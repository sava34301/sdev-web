// A small GBNF reader and Earley recognizer, used to test that the
// published Cortex grammar accepts what the parser accepts.

type Sym = { nt: string } | { ch: (c: string) => boolean; desc: string };

interface Grammar {
  rules: Map<string, Sym[][]>;
  nullable: Set<string>;
}

export function parseGbnf(src: string): Grammar {
  const rules = new Map<string, Sym[][]>();
  let gen = 0;
  const fresh = (base: string) => `${base}~${++gen}`;

  // Join continuation lines (those that start with whitespace).
  const defs: string[] = [];
  for (const line of src.split('\n')) {
    if (/^\s*#/.test(line) || line.trim() === '') continue;
    if (/^\s/.test(line) && defs.length) defs[defs.length - 1] += ' ' + line.trim();
    else defs.push(line);
  }

  for (const def of defs) {
    const m = /^([A-Za-z0-9_-]+)\s*::=\s*(.*)$/.exec(def);
    if (!m) throw new Error(`bad GBNF line: ${def}`);
    const [, name, body] = m;
    let pos = 0;
    const s = body;
    const space = () => {
      while (pos < s.length && /\s/.test(s[pos])) pos++;
    };
    const add = (n: string, alts: Sym[][]) => rules.set(n, [...(rules.get(n) ?? []), ...alts]);

    const escChar = (c: string): string => ({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[c] ?? c;

    const alternates = (owner: string): Sym[][] => {
      const alts: Sym[][] = [sequence(owner)];
      space();
      while (s[pos] === '|') {
        pos++;
        space();
        alts.push(sequence(owner));
        space();
      }
      return alts;
    };

    const sequence = (owner: string): Sym[] => {
      const seq: Sym[] = [];
      for (;;) {
        space();
        if (pos >= s.length || s[pos] === '|' || s[pos] === ')') return seq;
        let atom: Sym[];
        if (s[pos] === '"') {
          pos++;
          atom = [];
          while (s[pos] !== '"') {
            let c = s[pos++];
            if (c === '\\') c = escChar(s[pos++]);
            const want = c;
            atom.push({ ch: (x) => x === want, desc: JSON.stringify(want) });
          }
          pos++;
        } else if (s[pos] === '[') {
          pos++;
          let neg = false;
          if (s[pos] === '^') {
            neg = true;
            pos++;
          }
          const ranges: [string, string][] = [];
          while (s[pos] !== ']') {
            let a = s[pos++];
            if (a === '\\') a = escChar(s[pos++]);
            let b = a;
            if (s[pos] === '-' && s[pos + 1] !== ']') {
              pos++;
              b = s[pos++];
              if (b === '\\') b = escChar(s[pos++]);
            }
            ranges.push([a, b]);
          }
          pos++;
          const test = (x: string) => ranges.some(([a, b]) => x >= a && x <= b);
          atom = [{ ch: neg ? (x) => !test(x) : test, desc: 'class' }];
        } else if (s[pos] === '(') {
          pos++;
          const g = fresh(owner);
          add(g, alternates(g));
          space();
          if (s[pos] !== ')') throw new Error(`missing ) in rule ${name}`);
          pos++;
          atom = [{ nt: g }];
        } else {
          const id = /^[A-Za-z0-9_-]+/.exec(s.slice(pos));
          if (!id) throw new Error(`bad token in rule ${name} at "${s.slice(pos, pos + 10)}"`);
          pos += id[0].length;
          atom = [{ nt: id[0] }];
        }
        const op = s[pos];
        if (op === '*' || op === '+' || op === '?') {
          pos++;
          const r = fresh(owner);
          if (op === '?') add(r, [[], atom]);
          else if (op === '*') add(r, [[], [{ nt: r }, ...atom]]);
          else add(r, [atom, [{ nt: r }, ...atom]]);
          seq.push({ nt: r });
        } else {
          seq.push(...atom);
        }
      }
    };

    add(name, alternates(name));
  }

  for (const [n, alts] of rules) {
    for (const alt of alts) for (const sym of alt) {
      if ('nt' in sym && !rules.has(sym.nt)) throw new Error(`rule ${n} uses undefined rule ${sym.nt}`);
    }
  }

  // Nullable nonterminals.
  const nullable = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const [n, alts] of rules) {
      if (nullable.has(n)) continue;
      if (alts.some((alt) => alt.every((sym) => 'nt' in sym && nullable.has(sym.nt)))) {
        nullable.add(n);
        changed = true;
      }
    }
  }
  return { rules, nullable };
}

/** Earley recognition. Returns -1 on success, or the offset where input stopped fitting. */
export function recognize(g: Grammar, input: string, root = 'root'): number {
  type Item = { rule: string; alt: number; dot: number; origin: number };
  const sets: Item[][] = [];
  const seen: Set<string>[] = [];
  const add = (i: number, it: Item) => {
    const key = `${it.rule}|${it.alt}|${it.dot}|${it.origin}`;
    if (seen[i].has(key)) return;
    seen[i].add(key);
    sets[i].push(it);
  };
  for (let i = 0; i <= input.length; i++) {
    sets.push([]);
    seen.push(new Set());
  }
  g.rules.get(root)!.forEach((_, alt) => add(0, { rule: root, alt, dot: 0, origin: 0 }));

  for (let i = 0; i <= input.length; i++) {
    const set = sets[i];
    if (set.length === 0) return i - 1;
    for (let k = 0; k < set.length; k++) {
      const it = set[k];
      const alt = g.rules.get(it.rule)![it.alt];
      if (it.dot < alt.length) {
        const sym = alt[it.dot];
        if ('nt' in sym) {
          g.rules.get(sym.nt)!.forEach((_, a) => add(i, { rule: sym.nt, alt: a, dot: 0, origin: i }));
          if (g.nullable.has(sym.nt)) add(i, { ...it, dot: it.dot + 1 });
        } else if (i < input.length && sym.ch(input[i])) {
          add(i + 1, { ...it, dot: it.dot + 1 });
        }
      } else {
        for (const p of sets[it.origin]) {
          const palt = g.rules.get(p.rule)![p.alt];
          const nx = palt[p.dot];
          if (p.dot < palt.length && 'nt' in nx && nx.nt === it.rule) add(i, { ...p, dot: p.dot + 1 });
        }
      }
    }
  }
  const final = sets[input.length].some((it) =>
    it.rule === root && it.origin === 0 && it.dot === g.rules.get(root)![it.alt].length);
  return final ? -1 : input.length;
}
