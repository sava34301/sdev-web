// Whole numbers and what is near them: `int` and `num` of values that are no texts, a minus
// before a decimal, dividing by 0, and the smallest number written out.
//
// Shared by test-wasm-runtime.mjs (both compilers on the seed VM) and test-native.mjs
// (through native-cases.mjs). `out` is one entry per line.
export const WHOLE_NUMBER_CASES = [
  { name: 'int-of-anything', src: `say int(2.9)
say int(-2.9)
say int(7)
say int("42")
say int("-5")
set x to 2.9
say int(x)
say int(-x)
set n to 7
say int(n)
say int(n + 1)
say int(n is 7)
set t to "15"
say int(t)
say int(ffloor(9.7))
say int(length("abc"))
say int(int(3.7) + 0)
say int with 6.5
to half with a
  return int(a / 2.0)
end
say half(9.0)
to read with s
  return int(s)
end
say read("12")
say int(["3", "4"][1])`, out: ['2', '-2', '7', '42', '-5', '2', '-2', '7', '8', '1', '15', '9', '3', '3', '6', '4', '12', '4'] },
  { name: 'int-after-a-pipe', src: `say "8" |> int
say 6.5 |> int`, out: ['8', '6'] },
  { name: 'items-of-written-lists', src: `say ["3", "4"][1] + "!"
say [1.5, 2.5][1] + 0.25
say [3, 4][1] + 1
say split("a b", " ")[1]
set i to 1
say ["x", "y"][i]
say keys({ "k": 1 })[0]`, out: ['4!', '2.75', '5', 'b', 'y', 'k'] },
  { name: 'num-of-anything', src: `say num("2.5") + 1.0
say num(2.5) + 1.0
say num(5) + 0.5
set n to 7
say num(n) / 2.0
say num(n * 2) / 4.0
say f2i(num("42.9"))`, out: ['3.5', '3.5', '5.5', '3.5', '3.5', '42'] },
  { name: 'minus-before-a-decimal', src: `say -2.5
set x to 1.5
say -x
say 1.0 + -2.5
say -2.5 * 2.0
say -(x + 1.0)
say - -x
say -x < 0.0
say -7
say 3 - -4
to opposite with a
  return -a
end
say opposite(2.5)
set y to -x
say y + 0.25
say [1.5, -2.5][1]
say fabs(-x)`, out: ['-2.5', '-1.5', '-1.5', '-5', '-2.5', '1.5', '1', '-7', '7', '-2.5', '-1.25', '-2.5', '1.5'] },
  { name: 'divide-by-0', src: `set z to 0
say 7 / z
say 7 % z
say 7 / 0
say 7 % 0
say z / z
say (7 / z) + 1
to share with a b
  return a / b
end
to left with a b
  return a % b
end
say share(12, 0) + left(12, 0)
say share(12, 5)
say left(12, 5)
say share(-7, 2)
say left(-7, 3)
say share(12, -1)
say left(12, -1)
say share(12, -5)
say 12 / -1
say 12 % -1
say 12 / -5
say 100 / 7 % 4
if 5 / z > 0
  say "big"
else
  say "nothing"
end
set i to 3
set sum_ to 0
while i > -4
  set sum_ to sum_ + 60 / i + 7 % i
  set i to i - 1
end
say sum_`, out: ['0', '0', '0', '0', '0', '1', '0', '2', '2', '-3', '-1', '-12', '0', '-2', '-12', '0', '-2', '2', 'nothing', '4'] },
  { name: 'smallest-number', src: `say -2147483648
set low to -2147483648
say low
say low + 1
say low / 2
say low < 0
say -2147483647
say [5, -2147483648][1]
to f with a
  return a + 5
end
say f(-2147483648)
say -2147483648 + 2147483647`, out: ['-2147483648', '-2147483648', '-2147483647', '-1073741824', '1', '-2147483647', '-2147483648', '-2147483643', '-1'] },
];
