// Mistakes in classic programs with records, tasks or tests: [name, program, message]
const P = 'record P :: x: number ;;\n';
export const ERRORS = [
  ["a value of another type in a record", P + "forge p be P(\"a\")", "line 2: P.x should be number, but this is text"],
  ["a field that is not there", P + "speak(P(1).y)", "line 2: P has no field called y"],
  ["a missing field", P + "speak(P())", "line 2: P is missing x"],
  ["a value of another type put into a field", P + "forge p be P(1)\np.x be \"a\"", "line 3: P.x should be number, but this is text"],
  ["a new field in a record", P + "forge p be P(1)\np.z be 1", "line 3: P has no field called z"],
  ["a name that is not there", P + "speak(nobody)", "line 2: there is nothing called nobody here"],
  ["a function that is not there", P + "speak(nofunc(1))", "line 2: unknown function nofunc"],
  ["one of v1's functions that is not here", P + "speak(matmul([[1]], [[2]]))", "line 2: matmul() is one of v1's functions that programs with records, tasks or tests do not have yet"],
  ["a declared name with another value", P + "forge n: number be \"a\"", "line 2: n should be number, but this is text"],
  ["a function that returns another type", P + "conjure f(n: number) returns text ::\n  yield n\n;;", "line 3: what f returns should be text, but this is number"],
  ["a function that can end without a value", P + "conjure f(n: number) returns text ::\n  ponder n > 1 :: yield \"a\" ;;\n;;", "line 3: f returns text, but it can get past this block and end without a value — add a `yield` after the `;;` of the block, or `hurl` when there is no answer"],
  ["a failure nobody looks at", P + "record Bad :: ;;\nconjure f() returns text fails Bad ::\n  fail Bad()\n;;\nspeak(f())", "line 6: this can fail with Bad — add ? after the call to stop here, or ?? to give a value instead"],
  ["a match that leaves something out", P + "choice C ::\n  A\n  B\n;;\nconjure g(c: C) ::\n  yield match c ::\n    A -> 1\n  ;;\n;;", "line 7: this match does not cover B — add what is missing or an otherwise arm"],
  ["v1's feature", P + "feature F :: ;;", "line 2: `feature` is not there in programs with records, tasks or tests"],
  ["a block that is never closed", P + "ponder yep ::\n  speak(1)", "line 5: expected ;;, got the end of the file"],
  ["a test that is never closed", P + "test \"a\" ::\n  insist yep\n", "line 6: expected ;;, got the end of the file"],
  ["a value that must be handed on", P + "once record T :: id: number ;;\nconjure f() ::\n  forge t be T(1)\n  speak(\"x\")\n;;\nf()", "line 5: t still holds a T here — hand it on with `move t` before leaving"],
  ["an essence that is not there", P + "speak(new P2())", "line 2: there is nothing called P2 here"],
  ["defer outside a function", P + "defer speak(1)", "line 2: defer only works inside a function"],
  ["too many values", P + "conjure f(n) :: yield n ;;\nspeak(f(1, 2))", "line 3: f: expected 1 args, got 2"],
  ["a value given by a name that is not there", P + "conjure f(n) :: yield n ;;\nspeak(f(m be 2))", "line 3: f has no parameter called m"],
  ["a value given twice", P + "conjure f(n) :: yield n ;;\nspeak(f(1, n be 2))", "line 3: f: n is given twice"],
  ["an order that is not there", P + "speak(P(1) < P(2))", "line 2: P cannot be used this way until it derives order — add `deriving order` to P"],
  ["enfold", P + "enfold x alias y :: ;;", "line 2: `enfold` as a statement is not there in programs with records, tasks or tests"],
  ["summon", P + "summon \"x\"", "line 2: `summon` is not there in programs with records, tasks or tests — write use \"file.sdev\" on a line of its own"],
  ["a fixed name set again", P + "fixed a be 1\na be 2", "line 3: Cannot reassign fixed variable 'a'"],
  ["a match in the middle of something", P + "speak(match 1 ::\n  1 -> 2\n;;)", "line 2: a match gives a value only right after `forge … be` or `yield` — put it there first"],
  ["a task that changes a name outside", P + "conjure f() ::\n  forge n be 0\n  together ::\n    start :: n be 1 ;;\n  ;;\n  yield n\n;;\nf()", "line 5: n belongs to the code outside this task, which has a copy of its own, so this change would be lost — keep it in shared(…), or let the task return it"],
  ["a channel in a list", P + "forge ch be channel of number\nspeak([x iterate x through ch])", "line 3: go through a channel with `iterate` — a list is made from another list"],
  ["an attempt on its own", P + "attempt :: speak(1) ;;", "line 2: `attempt` needs a `rescue` or an `ensure` after it"],
  ["a pattern without a kind that is there", P + "conjure f(x) ::\n  yield match x ::\n    Nope a -> a\n    otherwise -> 1\n  ;;\n;;\nspeak(f(1))", "line 4: there is no case called Nope"],
  ["a type with no value", P + "forge n: number", "line 2: a name with a type needs a value: `be …`"],
  ["text that is never closed", P + "speak(\"a)", "line 2: this text is never closed"],
  ["a trait's method nobody wrote", P + "trait Say ::\n  conjure say_it(self) returns text\n;;\nimplement Say for P :: ;;", "line 5: P is missing Say.say_it"],
  ["needs that are not said", P + "service Clock :: conjure at() returns number ;;\nconjure f() returns number :: yield Clock.at() ;;", "line 3: f uses Clock but does not say so — add `needs Clock` to it"],
  ["a use of a value that failed to say so", P + "record Bad :: ;;\nconjure f() returns number :: fail Bad() ;;", "line 3: f can fail with Bad but does not say so — add `fails Bad` to it, handle it with attempt, or give a value with ??"],
  ["an inner function with more to say", P + "conjure f() ::\n  conjure g() fails P :: yield 1 ;;\n  yield g()\n;;", "line 3: g is inside another function: put it at the top level of the file to use `of`, `needs`, `fails`, `requires` or `ensures`"],
];

// programs that are compiled
export const CLASSIC = [
  P,
  'choice C ::\n  A\n  B\n;;',
  'forge x be f() ?? 1\nspeak(x)',
  'test "adds" ::\n  insist 1 + 1 equals 2\n;;',
  'together ::\n  start :: speak(1) ;;\n;;',
  'conjure f(n: number) returns text :: yield "" + n ;;',
  'use "lang/stdlib/v2/zip.sdev"\nspeak(1)',
];

// programs that v1's interpreter keeps
export const PLAIN = [
  'speak("record P :: x: number ;;")',
  '// record P :: x: number ;;\nspeak(1)',
  'forge record be 1\nspeak(record + 1)',
  'forge test be { a: 1 }\nspeak(test.a)',
  'conjure check(x) :: yield x ;;\ncheck(1)',
  '#!sdev v2\nrecord P\n  x is number\nend',
  'discern 3 ::\n  omen 1 :: speak("a") ;;\n  otherwise :: speak("b") ;;\n;;',
  'conjure f(...xs) :: yield xs ;;\nspeak(f(1))',
];
