// Joining numbers to texts without `str`: `"n = " + 7`. Shared by test-wasm-runtime.mjs
// (both compilers on the seed VM) and test-native.mjs (through native-cases.mjs).
// `out` is one entry per line.
//
// `vmOnly` marks a case that native code gets wrong.
//
// The compilers have to know that a value is a number. Where the same name or parameter
// holds texts as well, only `str` is certain.
export const JOIN_CASES = [
  { name: 'join-written', src: `say "n = " + 7
say 7 + " = n"
say "a" + 1 + 2
say 1 + 2 + "a"
say "n = " + -5
say "n = " + (3 * 4) + "!"
say "(" + 0 + ")"
say 1 + "," + 2 + "," + 3
say "big " + 2147483647
say -2147483647 + " low"
say "length " + length("abc")
say "is it? " + (3 > 2)
say 2.5 + " and " + 7
say 7 + " and " + 2.5`, out: ['n = 7', '7 = n', 'a12', '3a', 'n = -5', 'n = 12!', '(0)', '1,2,3', 'big 2147483647', '-2147483647 low', 'length 3', 'is it? 1', '2.5 and 7', '7 and 2.5'] },
  { name: 'join-names', src: `set n to 42
say "n = " + n
say n + " = n"
set n to n + 1
say "n = " + n + "!"
set m to n
say "m = " + m
set who to "Ana"
say who + " is " + n
set line to "sum: " + (n + m)
say line
set line to line + "; " + n
say line`, out: ['n = 42', '42 = n', 'n = 43!', 'm = 43', 'Ana is 43', 'sum: 86', 'sum: 86; 43'] },
  { name: 'join-in-functions', src: `to label with n
  return "no. " + n
end
to twice with a
  return a * 2
end
to count with n
  set total to 0
  set i to 0
  while i < n
    set i to i + 1
    set total to total + i
  end
  return total
end
to report with who n
  set text_ to who + ": "
  return text_ + n + " points"
end
to pick with a b
  if a > b
    return a
  end
  return b
end
set limit to 10
to over
  return "limit " + limit
end
say label(5)
say label(twice(4))
say "twice " + twice(21)
say "count " + count(4)
say report("Ana", 12)
say report("Bo", count(3))
say "most " + pick(3, 9)
say over()`, out: ['no. 5', 'no. 8', 'twice 42', 'count 10', 'Ana: 12 points', 'Bo: 6 points', 'most 9', 'limit 10'] },
  { name: 'join-texts-stay', src: `to hello with who
  return "hello " + who
end
to wrap with a b
  return "" + a + b + a
end
say hello("Ana")
say wrap("-", "x")
set words to ["a", "b"]
set all_ to ""
for w in words
  set all_ to all_ + w
end
say all_ + "."
set s to "x"
to add with t
  return s + t
end
say add("y")
set f to ref hello
say "" + call f("Eve")`, out: ['hello Ana', '-x-', 'ab.', 'xy', 'hello Eve'] },
  { name: 'join-in-loops', src: `for i in range(3)
  say "i " + i
end
for n in [10, 20]
  say n + " in the list"
end
set k to 0
while k < 2
  say "k" + k
  set k to k + 1
end
to lines with n
  set out to ""
  for i in range(n)
    set out to out + i + ";"
  end
  return out
end
say lines(4)`, out: ['i 0', 'i 1', 'i 2', '10 in the list', '20 in the list', 'k0', 'k1', '0;1;2;3;'] },
  { name: 'join-items', src: `set l to [3, 4]
say "item " + l[1]
set l[0] to l[1] * 2
say l[0] + " now"
for x in l
  say "x" + x
end
set ages to { "ana": 30, "bo": 25 }
say "ana is " + ages["ana"]
set ages["cy"] to 7
say "cy is " + ages["cy"]
to age with who
  return who + ":" + ages[who]
end
say age("bo")
set names to ["p", "q"]
say "name " + names[1]
set seen to mklist(3)
set seen[1] to 5
say "seen " + seen[1]`, out: ['item 4', '8 now', 'x8', 'x4', 'ana is 30', 'cy is 7', 'bo:25', 'name q', 'seen 5'] },
  { name: 'join-recursion', src: `to down with n
  if n is 0
    return "end"
  end
  return n + " " + down(n - 1)
end
say down(3)
to fact with n
  if n < 2
    return 1
  end
  return n * fact(n - 1)
end
say "5! = " + fact(5)
to steps with n so_far
  if n is 1
    return so_far
  end
  if n % 2 is 0
    return steps(n / 2, so_far + 1)
  end
  return steps(3 * n + 1, so_far + 1)
end
say "steps " + steps(6, 0)
to even with n
  if n is 0
    return 1
  end
  return odd(n - 1)
end
to odd with n
  if n is 0
    return 0
  end
  return even(n - 1)
end
say "even " + even(4) + odd(4)
to swap with a b n
  while n > 0
    set t to a
    set a to b
    set b to t
    set n to n - 1
  end
  return a + "/" + b
end
say swap(1, 2, 3)
to repeat with word n
  if n is 0
    return ""
  end
  return word + repeat(word, n - 1)
end
say repeat("ab", 3)`, out: ['3 2 1 end', '5! = 120', 'steps 8', 'even 10', '2/1', 'ababab'] },
  { name: 'text-or-parameter', src: `to size with n
  if n > 5
    return "many"
  end
  return n
end
say size(3)
say size(9)
say "it is " + size(3)
say size(4) + 1
set s to size(2)
say s
set l to [size(1), size(7)]
say l[0]
say l[1]
to pick with a b
  if a is b
    return "same"
  end
  if a > b
    return a
  end
  return b
end
say pick(2, 2)
say pick(2, 8) + "!"
set ages to { "ana": 30 }
to age with who
  if has(ages, who)
    return ages[who]
  end
  return "unknown"
end
say age("ana")
say age("bo")
to first_big with n
  for i in range(n)
    if i * i > 10
      return i
    end
  end
  return "none"
end
say first_big(9)
say first_big(2)
to outer with n
  return size(n)
end
say outer(5)
say outer(6)
to either with n
  if n is 1
    return size(9)
  end
  return n
end
say either(1)
say "or " + either(2)`, out: ['3', 'many', 'it is 3', '5', '2', '1', 'many', 'same', '8!', '30', 'unknown', '4', 'none', '5', 'many', 'many', 'or 2'] },
  { name: 'join-as-argument', src: `set n to 12
say concat("n = ", n)
say concat(n, "!")
say upper("x" + n)
say length("n" + n)
say split("1," + n, ",")[1]
say contains("a" + 12, "12")`, out: ['n = 12', '12!', 'X12', '3', '12', '1'] },
  // native code takes the items of a list or tome it is handed for numbers
  { name: 'join-texts-stay-vm', vmOnly: true, src: `to first with xs
  return "first: " + xs[0]
end
say first(["p", "q"])
to name_of with t
  return "name " + t["name"]
end
say name_of({ "name": "Bo" })`, out: ['first: p', 'name Bo'] },
];
