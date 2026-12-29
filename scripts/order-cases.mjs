// What a program does happens from left to right, also inside one line: the
// arguments of a call, the items of a list or tome, both sides of an operator.
// Every case notes what ran in `seen` or changes a list that its neighbours read.
//
// Shared by test-wasm-runtime.mjs (reference and self-hosted compilers) and
// test-native.mjs (through native-cases.mjs). `out` is one entry per printed line.

const COUNTER = `set n to [0]
to next
  set n[0] to n[0] + 1
  return n[0]
end
`;
// `t` hands back its number or text and says so.
const TRACE = `to t with x
  say x
  return x
end
to words with x
  say x
  return x
end
to list_of with a
  say 100 + a
  return [a, a + 1, a + 2]
end
`;

export const ORDER_CASES = [
  { name: 'order-own-function', src: `${COUNTER}to show with a b
  say a * 10 + b
end
to four with a b c d
  return a * 1000 + b * 100 + c * 10 + d
end
show(next(), next())
say four(next(), next(), next(), next())
say four(next(), 5, 5, 5)
say four(5, 5, 5, next() - 5)`, out: ['12', '3456', '7555', '5553'] },
  // numbers and names between calls, before and after them
  { name: 'order-names-and-calls', src: `${COUNTER}to five with a b c d e
  return a * 10000 + b * 1000 + c * 100 + d * 10 + e
end
to inside with p
  set q to p + 1
  return five(p, next(), q, next(), p) + five(next(), p, next(), q, q)
end
set g to 7
say five(g, next(), 9, next(), g)
say five(next(), next(), g, 9, g)
say five(9, g, next(), next(), next())
say inside(1)`, out: ['71927', '34797', '97567', '120413'] },
  // an argument that reads what the next one changes, and the other way round
  { name: 'order-reads-and-calls', src: `${COUNTER}to pair with a b
  return a * 10 + b
end
to three with a b c
  return a * 100 + b * 10 + c
end
set box to {v: 0}
to grow
  set box.v to box.v + 1
  return box.v
end
say pair(n[0], next())
say pair(next(), n[0])
say three(n[0], next(), n[0])
say three(n[0] + 1, n[0] * 2, next())
say pair(box.v, grow())
say pair(grow(), box["v"])
say pair(length(join(["a", str(n[0])], "")), next())
say pair(-n[0], next())
say three(n[0], [next()][0], {a: n[0]}["a"])`, out: ['1', '22', '233', '464', '1', '22', '25', '-44', '677'] },
  { name: 'order-nested-calls', src: `${TRACE}to add with a b
  say a + b
  return a + b
end
say add(add(t(1), t(2)), add(t(3), t(4)))
say add(t(5), add(t(6), 7))`, out: ['1', '2', '3', '3', '4', '7', '10', '10', '5', '6', '13', '18', '18'] },
  { name: 'order-function-values', src: `${COUNTER}to minus with a b
  return a * 10 - b
end
set f to ref minus
set g to make with a b c
  return a * 100 + b * 10 + c
end
set k to 5
set h to make with a b capture k
  return next() * 100 + a * 10 + b + k * 1000
end
say call f(next(), next())
say call g(next(), 0, next())
say call g(n[0], next(), n[0])
say call h(next(), next())`, out: ['8', '304', '455', '5867'] },
  { name: 'order-methods', src: `${COUNTER}kind Point
  to put with self a b
    set self.a to a
    set self.b to b
    return self.a * 10 + self.b
  end
  to bump with self
    set self.a to self.a + 1
    return self.a
  end
  to four with self a b c
    return self.a * 1000 + a * 100 + b * 10 + c
  end
end
set p to new Point
say p.put(next(), next())
say p.four(p.a, p.bump(), p.a)
say p.four(p.bump(), 0, p.bump())
say p.put(p.bump(), p.a)`, out: ['12', '2122', '4304', '55'] },
  { name: 'order-lists-and-tomes', src: `${COUNTER}to pick with a b
  return a["x"] * 1000 + a["y"] * 100 + b[0] * 10 + b[1]
end
set xs to [next(), n[0], next(), n[0]]
say xs[0] * 1000 + xs[1] * 100 + xs[2] * 10 + xs[3]
set m to {a: next(), b: n[0], c: next()}
say m["a"] * 100 + m["b"] * 10 + m["c"]
say pick({x: next(), y: next()}, [next(), next()])
say [next(), next()][n[0] - 9 - 1]
set t to {}
set t[str(next())] to next()
say join(keys(t), ",") + "=" + t["11"]
set ys to [0, 0, 0]
set ys[next() - 12] to next()
say ys[1] * 100 + ys[2]`, out: ['1122', '334', '5678', '9', '11=12', '1400'] },
  { name: 'order-operators', src: `${TRACE}say t(1) + t(2)
say t(1) - t(2)
say t(3) * t(2)
say t(9) / t(2)
say t(9) % t(5)
say t(1) < t(2)
say t(1) >= t(2)
say t(1) is t(2)
say t(1) is not t(2)
say t(0) and t(2)
say t(1) or t(2)
say t(1) and t(0)
say (t(1) + t(2)) * (t(3) + t(4))
say list_of(t(1))[t(2)]`, out: ['1', '2', '3', '1', '2', '-1', '3', '2', '6', '9', '2', '4', '9', '5', '4', '1', '2', '1', '1', '2', '0', '1', '2', '0', '1', '2', '1',
    '0', '0', '1', '1', '1', '0', '0', '1', '2', '3', '4', '21', '1', '101', '2', '3'] },
  { name: 'order-texts-and-decimals', src: `${TRACE}say words("a") + words("b") + words("c")
say words("a") is words("b")
say words("n=") + 5
to half with x
  say x
  return x / 2.0
end
say half(3.0) - half(1.0)
say half(3.0) < half(1.0)
to over with a b
  return a / b
end
say over(half(3.0), half(2.0))`, out: ['a', 'b', 'c', 'abc', 'a', 'b', '0', 'n=', 'n=5', '3', '1', '1', '3', '1', '0', '3', '2', '1.5'] },
  { name: 'order-built-ins', src: `${TRACE}say substr(words("hello"), t(1), t(3))
say replace(words("a-b"), words("-"), words("+"))
say ord(words("AB"), t(1))
say concat(words("x"), words("y"))
say contains(words("abc"), words("b"))
say find(words("abc"), words("c"))
say join(split(words("a,b"), words(",")), words("-"))
say min(t(4), t(2)) * 10 + max(t(4), t(5))
say has({a: 1}, words("a"))
say fpow(fsqrt(4.0), i2f(t(3)))
say _xor(t(6), t(3)) + _shl(t(1), t(4))`, out: ['hello', '1', '3', 'ell', 'a-b', '-', '+', 'a+b', 'AB', '1', '66', 'x', 'y', 'xy', 'abc', 'b', '1', 'abc', 'c', '2', 'a,b', ',', '-', 'a-b',
    '4', '2', '4', '5', '25', 'a', '1', '3', '8', '6', '3', '1', '4', '21'] },
  { name: 'order-joined-lists', src: `${COUNTER}to list_concat_two with a b
  return [a[0], a[1], b[0], b[1]]
end
set xs to [next(), next()] + [next(), next()]
say xs[0] * 1000 + xs[1] * 100 + xs[2] * 10 + xs[3]`, out: ['1234'] },
  // whoever throws first stops the rest of the line
  { name: 'order-throws', src: `${TRACE}to bad with m
  throw m
end
to two with a b
  say "never"
  return a + b
end
attempt
  two(t(1), bad("second"))
rescue e
  say e
end
attempt
  two(bad("first"), t(2))
rescue e
  say e
end
attempt
  two(bad("first"), bad("second"))
rescue e
  say e
end
say two(t(3), t(4))`, out: ['1', 'second', 'first', 'first', '3', '4', 'never', '7'] },
  // items that are a text or a number are read by functions of their own
  { name: 'order-mixed-tomes', src: `set t to {name: "ada", age: 36}
to change with k v
  set t[k] to v
  return v
end
to both with a b
  return str(a) + "/" + str(b)
end
set k to "age"
say both(t[k], change("age", 37))
say both(change("age", 38), t[k])
say t[k] + change("age", 1)`, out: ['36/37', '38/38', '381'] },
];
