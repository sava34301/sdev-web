# Calculating With Whole Lists in sdev v2

<!-- sdevbook: v2 — code cells on this page are sdev v2 even without a #!sdev v2 line -->

`vector.sdev` adds, multiplies and sums up whole lists in one step. That is shorter than a
loop, and much faster: a processor can work on several numbers at a time (SIMD).

```sdev
use "lang/stdlib/v2/vector.sdev"

set prices to [2.5, 4.0, 1.25]
set counts to [2.0, 1.0, 4.0]

say prices.times(counts)          # [5.0, 4.0, 5.0]
say prices.dot(counts)            # 14
say prices.highest()              # 4
prices.scale(2.0)
say prices                        # [5.0, 8.0, 2.5]
```

It works for `list of decimal` and `list of number`. Both lists need the same number of items.

## What there is

| Gives a new list | Each item |
|---|---|
| `a.plus(b)`, `a.minus(b)` | `a[i] + b[i]`, `a[i] - b[i]` |
| `a.times(b)`, `a.over(b)` | `a[i] * b[i]`, `a[i] / b[i]` (whole numbers: by 0 is 0) |
| `a.lower(b)`, `a.higher(b)` | the lower or the higher of the two |
| `a.plus_each(k)`, `a.times_each(k)` | `a[i] + k`, `a[i] * k` |

| Gives one number | |
|---|---|
| `a.total()` | the sum of all items; 0 for an empty list |
| `a.dot(b)` | the sum of `a[i] * b[i]` |
| `a.lowest()`, `a.highest()` | fail for an empty list |

| Changes the list `a` itself | Each item |
|---|---|
| `a.add(b)` | `a[i] + b[i]` |
| `a.add_times(b, k)` | `a[i] + b[i] * k` |
| `a.scale(k)`, `a.fill(k)` | `a[i] * k`, `k` |

Programs never give memory back, so in a long loop use the ones that change the list itself:

```sdev
use "lang/stdlib/v2/vector.sdev"

# a step at a time towards the lowest point of a bowl
set at_: list of decimal to [4.0, -2.0, 6.0]
set slope: list of decimal to mklist(3)
for i in range(40)
  slope.fill(0.0)
  slope.add_times(at_, 2.0)
  at_.add_times(slope, -0.25)
end
say at_.highest() < 0.001         # 1
```

## How fast

Measured against the same work written as a loop, on a PC with AVX2 that was also doing
other things, so take the numbers as rough:

| | 1,000 items | 200,000 items |
|---|---|---|
| Native, decimals: `dot` | about 45 times faster | about 22 times |
| Native, decimals: `total`, `add_times` | 17 to 23 times | 9 to 20 times |
| Native, whole numbers: `total` | about 14 times | about 11 times |
| `sdev run`: all of these | 39 to 81 times | 17 to 34 times |

- Native x86-64 programs take four decimals at a time where the processor has AVX2, otherwise
  two; ARM64 takes two. The program finds out by itself.
- `sdev run`, the browser and `sdev-vm` do not use such instructions. There the gain comes from
  one loop inside the machine in place of many small steps.
- Natively only `+`, `-` and `total` of whole numbers go several at a time; the rest is a plain
  tight loop.
- Every call costs a little by itself. Natively a loop is therefore faster for very short
  lists (3 times for 2 items, even at about 12, slower from 16 on). Under `sdev run` the
  library was faster at every length measured, from 2 items on.

## The same answer everywhere

With decimals the order of adding changes the last digits: `0.1 + 0.2 + 0.3` is not
`0.3 + 0.2 + 0.1`. `total` and `dot` therefore add in one fixed order on every engine: eight
sums side by side, which are then put together. So a program gives the same digits in the
browser, natively and on ARM64 — but not always the same as a loop from left to right.

Whole numbers wrap at 32 bits under `sdev run` and at 64 natively, as everywhere in sdev; see
[Numbers that do not fit](records-tests-and-safety.md#numbers-that-do-not-fit).
