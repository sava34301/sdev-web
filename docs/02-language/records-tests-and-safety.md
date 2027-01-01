# Records, Tests & Safety in sdev v2

<!-- sdevbook: v2 — code cells on this page are sdev v2 even without a #!sdev v2 line -->

> Writing v1 or `!#ai`? It is all there too: [how it is spelled](records-in-v1-and-ai.md).

This part of sdev v2 lets a program say more about itself: what its values look
like, what can go wrong, what it needs from the outside world, and how it should
behave. sdev checks what it can before the program runs.

Many of the ideas come from [Blood](https://blood-lang.org/). The spelling is
sdev's own. Everything here becomes ordinary sdev v2 before it is compiled, so it
runs in the browser, in the terminal and as a native program. Ordinary v2
programs are not changed, and your own names win: a function you call `test` or
`match` keeps working.

## Records

A record is a value with named fields.

```sdev
record User deriving show, eq
  name is text
  age is number or 18
  email is maybe text or None
end

set ana to User("Ana")
say ana
set older to User(..ana, age: 30)
say older.age
say ana is older
```

- Fields take values in order or by name: `User("Ana", age: 30)`.
- `or 18` is the value a field gets when it is left out.
- `User(..ana, age: 30)` copies `ana` and changes one field.

The types are `number`, `decimal`, `text`, `truth`, `tome`, `list of …`,
`maybe …`, `function from … to …`, and the name of any record, choice or type.

`deriving` asks for ready-made abilities:

| Word | What you get |
| :--- | :--- |
| `show` | `say` and `f"…"` can print it |
| `eq` | `is` compares every field |
| `order` | `<` and `>` compare field by field |
| `hash` | `hash(value)` |
| `default` | `default_of(User)` |
| `json` | `to_json(value)` and `from_json(User, text)` |
| `cli` | `from_args(User)` reads the program's arguments |

`from_json` checks the text against the record and says exactly where it is
wrong:

```sdev
record Point deriving show, json
  x is number
  y is number or 0
end

say to_json(Point(1, 2))
say from_json(Point, "{\"x\": 7}")?
attempt
  say from_json(Point, "{\"x\": \"seven\"}")?
rescue BadJson why
  say why
end
```

## Choices and match

A choice is one of several cases. `match` looks at which one it is. sdev tells
you when a case is missing.

```sdev
choice Shape deriving show
  Circle with r: number
  Box with w: number, h: number
  Dot
end

to describe with s: Shape returns text
  return match s
    Circle r if r > 100 -> "a huge circle"
    Circle r -> "a circle of " + str(r)
    Box w h -> f"a box of {w} by {h}"
    Dot -> "a dot"
  end
end

say describe(Circle(3))
say describe(Box(2, 5))
say describe(Dot)
```

`match` also reads numbers, ranges and text: `1 | 2 -> …`, `3..5 -> …`,
`"yes" -> …`, `else -> …`.

## Values that may be missing

`maybe number` is either `Some(n)` or `None`.

```sdev
to first_big with xs: list of number returns maybe number
  for x in xs
    if x > 10
      return Some(x)
    end
  end
  return None
end

say first_big([1, 20]) ?? 0
say first_big([1, 2]) otherwise 0
if first_big([5, 50]) is Some x
  say f"found {x}"
end
set Some big to first_big([99]) else throw "nothing big"
say big
```

`??` and `otherwise` mean the same: use this value instead.

## Types with a rule

```sdev
type Month is number where it >= 1 and it <= 12

to season with m: Month returns text
  return match m
    12 | 1 | 2 -> "winter"
    3..5 -> "spring"
    6..8 -> "summer"
    9..11 -> "autumn"
  end
end

say season(7)
say Month.check(13)
```

A number written in the program, such as `season(13)`, is refused before it
runs. A number that is only known later is checked when it arrives.
Because `Month` covers 1 to 12, this `match` needs no `else`.

## Code for any type

`of T` after a name says "this works for any type; call it `T`". sdev works out
what `T` is from the values you give.

```sdev
to biggest of T with xs: list of T returns maybe T where T can order
  if length(xs) is 0
    return None
  end
  set best to xs[0]
  for each x in xs
    if x > best
      set best to x
    end
  end
  return Some(best)
end

say biggest([3, 9, 4])
say biggest(["pear", "zebra", "fig"])
```

`where T can order` is a promise: only types that can be ordered are let in, and
only what is promised may be used inside. Leave it out and sdev stops at
`x > best`, even if nobody calls `biggest`. These abilities are built in:

| `where T can …` | Lets you | Which types can |
| :--- | :--- | :--- |
| `show` | `say`, `str`, `f"…"` | numbers, decimals, text, truth, and types deriving `show` |
| `eq` | `is` | the same, deriving `eq` |
| `order` | `<`, `>` | the same, deriving `order`; not lists |
| `json` | `to_json`, `from_json` | the same, deriving `json` |
| `hash` | `hash` | the same, deriving `hash` |
| `default` | `default_of(T)` | the same, deriving `default` |
| `calculate` | `+ - * / %` | numbers and decimals |

Join several with `and`, and separate types with a comma:
`where A can show and eq, B can order`.

Records and choices take types the same way:

```sdev
record Pair of A and B deriving show
  left is A
  right is B
end

to swap of A and B with p: Pair of A and B returns Pair of B and A
  return Pair(p.right, p.left)
end

choice Tree of T
  Leaf
  Node with left: Tree of T, value: T, right: Tree of T
end

to insert of T with t: Tree of T x: T returns Tree of T where T can order
  return match t
    Leaf -> Node(Leaf, x, Leaf)
    Node l v r if x < v -> Node(insert(l, x), v, r)
    Node l v r -> Node(l, v, insert(r, x))
  end
end

to in_order of T with t: Tree of T returns list of T
  return match t
    Leaf -> []
    Node l v r -> in_order(l) + [v] + in_order(r)
  end
end

say swap(Pair("age", 41))
say in_order(insert(insert(insert(Leaf, 5), 2), 9))
```

When nothing says what the type is, write it: `Stack of text([])`,
`make_empty of number()`, or give the variable a type with
`set names: list of text to []`. A variable with a type keeps it.

A function can take another function. `function from A to B` is its type:

```sdev
to change_all of A and B with xs: list of A f: function from A to B returns list of B
  return [f(x) for x in xs]
end

say change_all([1, 2, 3], n => f"no. {n}")
```

## Traits

A trait names something a type can do. `implement` says how one type does it.

```sdev
trait Speak
  to name_of with self returns text
  to sound with self returns text
  default to greet with self other: text returns text
    return f"{self.name_of()} says {self.sound()} to {other}"
  end
end

record Dog
  name is text
end
record Robot
  id is number
end

implement Speak for Dog
  to name_of with self
    return self.name
  end
  to sound with self
    return "woof"
  end
end

implement Speak for Robot
  to name_of with self
    return f"unit {self.id}"
  end
  to sound with self
    return "beep"
  end
end

say Dog("Rex").greet("Ana")

to chorus of T with xs: list of T returns text where T can Speak
  set out to ""
  for each x in xs
    set out += x.sound() + "! "
  end
  return out
end
say chorus([Dog("Rex"), Dog("Bo")])

set friends: list of any Speak to [Dog("Rex"), Robot(7)]
for each f in friends
  say f.greet("everyone")
end
```

- `default to` gives a ready-made method. A type may write its own instead.
- `T can Speak` means one type at a time. `any Speak` is a value of any type that
  can `Speak`, so one list can hold a dog and a robot.
- `trait Loud can Speak and show` builds on other traits: whoever is `Loud` must
  have those too.
- When two traits share a method name, say which one: `Speak.sound(rex)`.

A trait can also have methods without `self`, which belong to the type, and
types of its own:

```sdev
trait Adds
  type Unit
  to zero returns Self
  to plus with self other: Self returns Self
  to unit with self returns Unit
end

record Metres deriving show
  n is number
end

implement Adds for Metres
  type Unit is text
  to zero
    return Metres(0)
  end
  to plus with self other
    return Metres(self.n + other.n)
  end
  to unit with self
    return "m"
  end
end

to add_up of T with xs: list of T returns T where T can Adds
  set out to T.zero()
  for each x in xs
    set out to out.plus(x)
  end
  return out
end

say add_up([Metres(2), Metres(5)])
say Metres(1).unit()
```

`Self` is the type being implemented, and `T.Unit` names its own type from
outside. A trait like this one, or one that mentions `Self` beyond the first
parameter, cannot be used as `any …`.

One `implement` can cover a whole family of types:

```sdev
trait Describe
  to describe with self returns text
end
implement Describe for number
  to describe with self
    return f"the number {self}"
  end
end
implement Describe for list of T where T can Describe
  to describe with self
    return f"{length(self)} things, first {self[0].describe()}"
  end
end
say [4, 5].describe()
```

`show`, `eq` and `order` can be written by hand instead of derived:

```sdev
record Money
  cents is number
end
implement show for Money
  to show with self
    return f"{self.cents / 100}.{self.cents % 100} EUR"
  end
end
say Money(1250)
```

## Failures you can see

A function says how it can fail. Whoever calls it has to decide what happens.

```sdev
record TooBig deriving show
  size is number
end

to load with n: number returns text fails TooBig
  defer say f"done with {n}"
  if n > 10
    fail TooBig(n)
  end
  return f"loaded {n}"
end

to load_two returns text fails TooBig
  return load(1)? + ", " + load(20)?
end

say load(50) ?? "nothing"
attempt
  say load_two()
rescue TooBig size
  say f"{size} was too big"
end
```

- `?` after a call passes the failure on to your caller.
- `??` gives a value instead.
- `attempt … rescue TooBig size` handles it.
- `defer` runs when the function ends, however it ends. `errdefer` runs only when
  it fails.

`requires` and `ensures` state what must hold before and after:

```sdev
to half with n: number returns number
  requires n % 2 is 0
  ensures result * 2 is n
  return n / 2
end

say half(8)
attempt
  say half(3)
rescue e
  say e
end
```

### Every way through gives a value

A function that says `returns text` must give a text whichever way it goes:

```sdev
to size with n: number returns text
  if n > 5
    return "big"
  end
  return "small"
end

say size(1)
```

Without `return "small"`, `sdev check` points to the `if`: `size returns text, but it can
get past this block and end without a value`.

- A way through is fine when it ends in `return`, `fail` or `throw`, or in a `while true`
  that no `break` leaves.
- An `if` needs an `else` for that, and an `attempt` a `rescue`. A `for each` may have
  nothing to go through, so it needs an `else`, or a `return` after it.
- Calling a function that always fails does not count. Write `throw` or `return` yourself.
- Methods, layers and function values handed over as `function from … to …` follow the same
  rule. A function without `returns` may end where it likes.

## Gaps: `todo`

You do not have to write a program from top to bottom. Put `todo` wherever something is
still missing, with a few words if you like, and go on:

```sdev
#!sdev v2
record Order
  item is text
  count is number
end

to price_of with item: text returns number
  return 3
end

to total with order: Order, rebate: number returns number
  if order.count > 10
    return todo "less for many"
  end
  return order.count * price_of(order.item)
end

say total(Order("tea", 2), 5)
```

This prints `6`: a program with gaps runs, as long as it does not reach one. If it does, it
stops with `line 13: this is still to do: less for many`.

`sdev check` and the editor tell what belongs into each gap, and what you already have that
fits there. What is close by comes first:

```text
shop.sdev:13  still to do: a value of type number belongs here — these fit: order.count, rebate, price_of(item)  (less for many)
OK — no mistakes, 1 gap (todo) still to fill
```

- `todo` stands for any value: `set x: text to todo`, `f(1, todo)`, `n * todo`, `Dot -> todo`,
  `if todo`. sdev works out the type from what is around it.
- On a line of its own it stands for a whole step. Nothing after it runs, so a function that
  `returns` something may end with it.
- For a record or a choice, sdev shows how to make one: `User(name: text, age: number)`.
- `sdev holes file.sdev` lists only the gaps, `--json` for other programs to read.
- A gap is no mistake, so `sdev check` still says OK. A test that reaches one fails.
- A name of your own called `todo` wins over this.

### A type that is missing

`todo` can stand for a type too: of a parameter, a field, a name, of what a function
`returns`, or inside another type (`list of todo`). sdev looks at what the program hands over
there and tells you the type:

```sdev
#!sdev v2
record Item
  name is text
  price is todo
end

to total with items: list of todo, rebate: todo "in percent" returns todo
  set all_ to 0.0
  for i in items
    set all_ to all_ + i.price
  end
  return all_ * (100.0 - rebate) / 100.0
end

say total([Item("tea", 2.5), Item("milk", 1.5)], 10)
```

```text
shop.sdev:4  still to do: the type decimal belongs here (given on line 15)
shop.sdev:7  still to do: the type Item belongs here (given on line 15)
shop.sdev:7  still to do: the type number belongs here (given on line 15)  (in percent)
shop.sdev:7  still to do: the type decimal belongs here (given on line 12)
```

- The program runs as if these types were written there. This one prints `3.6`.
- When nothing is handed over yet, sdev looks at how the value is used: `(used so on line 9)`.
- When different types meet, it names them with their lines. You may want `of T` then, or a
  `choice`. When the type fits here but not somewhere else, it says where.
- Some things cannot be checked without the type, for example whether a `match` covers
  every case. If nothing tells the type either, that is a mistake until you write it.
- Where the type decides what the rest means, it has to be written: after
  `type Age is`, `implement … for` and `where`.

## Numbers that do not fit

A `number` goes from -9223372036854775808 to 9223372036854775807. What goes past the end is
usually wrong without a word: `9223372036854775807 + 1` gives -9223372036854775808. Put `exact(…)` around a calculation that
must be right:

```sdev
to price with count: number, each_: number returns number fails BadNumber
  return exact(count * each_ + 500)?
end

say price(3, 1200)?
attempt
  say price(3000000000000000000, 1200)?
rescue BadNumber why
  say why
end
say exact(9223372036854775807 + 1) ?? 0
```

This prints `4100`, `3000000000000000000 * 1200 does not fit into a number` and `0`. `exact`
fails like any function with `fails BadNumber`, so `?`, `??` and `rescue` work with it. Its two relatives
always give a number:

| Write | When something does not fit |
| :--- | :--- |
| `exact(a * b)?` | it fails with `BadNumber`, also when something is divided by 0 |
| `clamped(a * b)` | it stops at the largest or smallest number: volume, scores, colours |
| `wrapped(a * b)` | it starts again at the other end, on purpose: hashes, checksums |

```sdev
say clamped(9223372036854775807 + 1)
say wrapped(9223372036854775807 + 1)
say exact(int("99999999999999999999")) ?? -1
say exact(int("12 apples")) ?? -1
say exact(sum([9223372036854775807, 1])) ?? -1
```

- Every step written between the parentheses counts: `+ - * / %`, a minus sign, and the
  built-in `int(text)`, `f2i(decimal)`, `abs` and `sum`. `exact(a * b / c)?` fails when `a * b`
  does not fit, even if the end result would.
- What other functions calculate does not count. `exact(price(2, 3))?` would check nothing, so
  sdev refuses it: write `exact` inside `price`.
- `exact(int(text))?` also fails when the text holds anything but a whole number. Plain
  `int` reads `"12 apples"` as 12 and `"apples"` as 0.
- Dividing by 0 gives 0 in `clamped` and `wrapped`.
- They are for whole numbers. sdev has to know that a value is one, so parameters need their
  type: `n: number`.
- `wrapped` changes nothing: plain calculations go round too. It says that you mean it.
- A checked step takes about twice as long as a plain one in a small loop under `sdev run`.

A function or variable of your own called `exact`, `clamped` or `wrapped` wins over these.

## Services and layers

A service is something a program needs from outside. A layer is one way of
providing it. A test can provide a pretend one.

```sdev
service Clock
  to now returns number
end
layer Clock.at for Clock with t: number
  to now
    return t
  end
end

to greeting with name: text returns text needs Clock
  if Clock.now() < 12
    return "Good morning, " + name
  end
  return "Hello, " + name
end

provide Clock.at(9)
  say greeting("Ana")
end
provide Clock.at(15)
  say greeting("Ana")
end
```

- `needs Clock` is checked: a function that uses a service without saying so is
  refused.
- `service Clock default Clock.real` names the layer used when none is provided.
- A layer can wrap another one: `layer Log.loud for Log needs Log`.
- `bundle Quiet is Log.none, Clock.at(0)` groups layers.

`lang/stdlib/v2/services.sdev` has ready-made ones: `Files` (real or
`Files.memory`), `Console` (real or `Console.quiet`) and `Random` (real or
`Random.seeded(7)`). `Http` is in `http.sdev`.

```sdev
use "lang/stdlib/v2/services.sdev"
to save with name: text needs Files, Console
  Files.write("name.txt", name)
  Console.print("saved " + name)
end
provide Files.memory, Console.quiet
  save("Ana")
  say Files.read("name.txt")
  say Console.printed()
end
```

## Tests

Tests live next to the code. Running the program leaves them out; `sdev test`
runs them.

```sdev
to total with xs: list of number returns number
  set t to 0
  for x in xs
    t += x
  end
  return t
end

test "adds numbers"
  assert total([1, 2, 3]) is 6
end

test "never negative for positive input" given t
  set xs to t.list(10, 0, 100)
  assert total(xs) >= 0
end

say total([4, 5])
```

A test with `given t` runs 100 times with different input. When it fails, sdev
looks for the smallest input that still fails and prints a line that runs exactly
that input again. `t` can give you `t.between(low, high)`, `t.pick(n)`,
`t.truth()`, `t.text(most)`, `t.list(most, low, high)`, `t.one_of(list)` and
`t.draw(SomeRecord)`.

After the title you can write `tagged slow`, `skip "why"`, `trials 500` or
`seed 7`.

| Command | What it does |
| :--- | :--- |
| `sdev test file.sdev` | Runs the tests. One that passed and has not changed is not run again. |
| `sdev test file.sdev -k adds` | Only tests with "adds" in the title |
| `--tag slow`, `--skip-tag slow` | Only, or not, the tests with a tag |
| `--failed` | Only those that failed last time |
| `--replay …` | The exact input, or order of tasks, a failing test printed (with `-k`) |
| `--trials 1000`, `--seed 5` | How many inputs or orders, and which inputs |
| `--fresh`, `--list`, `--json`, `--show-output` | Run everything again, list, print JSON, show what tests print |

## Tasks

A task is work that goes on next to other work. `together` holds tasks, `start`
starts one, and the block waits until every task inside has ended:

```sdev
#!sdev v2
to square with n: number returns number
  return n * n
end

together
  set a to start square(3)
  set b to start square(4)
  say a.join() + b.join()          # 25
  start
    say "a whole block can be a task too"
  end
end
```

`start` gives a `task of` its result. `join()` waits for the result, `done()`
tells if it is there, `cancel()` stops the task the next time it waits.
`together limit 4` runs at most four of its tasks at once. No task outlives its
block.

For the same work on every item of a list, use `map_together`. It keeps the order,
and splits the list between up to 16 tasks. `cores()` tells how many processor
cores there are.

```sdev
#!sdev v2
say map_together([1, 2, 3], n => n * n)      # [1, 4, 9]
```

### Channels

Tasks hand values to each other through a channel:

```sdev
#!sdev v2
set lines to channel of text limit 10
together
  start
    lines.send("hello")
    lines.send("world")
    lines.close()
  end
  for each line in lines
    say line
  end
end
```

| Method | What it does |
|---|---|
| `send(v)` | Puts a value in. Waits while the channel is full; fails if it is closed. |
| `receive()` | Takes the oldest value: `Some v`, or `None` once the channel is closed and empty. |
| `try_send(v)`, `try_receive()` | The same without waiting. |
| `close()` | Nothing more will be sent. `for each` over the channel then ends. |
| `waiting()`, `closed()` | How many values are inside; whether it is closed. |

A channel without a `limit` never fills up.

### Several channels at once

`wait for first` waits for whichever channel is ready first, and runs its arm:

```sdev
#!sdev v2
set orders to channel of text
set stop to channel of truth
together
  start
    orders.send("tea")
    wait 30
    orders.send("cake")
    wait 5
    stop.send(true)
  end
  while true
    wait for first
      order from orders -> say "making " + order
      _ from stop -> break
      after 20 -> say "nothing to do"
    end
  end
end
```

This prints `making tea`, `nothing to do` and `making cake`.

| Arm | When it runs |
|---|---|
| `x from ch -> …` | A value came. `x` is that value; write `_` when you do not need it. |
| `x from chs -> …` | The same for a list of channels: a value came from any of them. |
| `send v to ch -> …` | There was room, and `v` was sent. |
| `after 20 -> …` | Nothing else happened for that long, in task time. |
| `closed -> …` | Every channel here is closed and empty. |
| `else -> …` | Nothing is ready right now. With this arm it never waits. |

- **What came first goes first.** When several arms are ready, the value that was sent
  earliest is taken, whatever the order of the arms. So a program gives the same result
  each time, and a channel that always has something does not keep the others out.
- **One arm runs each time.** Put it in a `while` to go on; `break`, `continue` and
  `return` work inside an arm. For several steps, start a new line after `->` and close
  the arm with its own `end`, as in `match`.
- **A closed channel drops out** once it is empty, and the others go on. When all are
  closed and there is no `closed` arm, it fails, since it would wait forever.
- Like `match`, it gives a value right after `set … to` and `return`:

```sdev
#!sdev v2
to first_word with a: channel of text, b: channel of text returns text
  return wait for first
    x from a -> x
    x from b -> x
    closed -> "nobody said anything"
  end
end

set a to channel of text
set b to channel of text
b.send("hello")
say first_word(a, b)               # hello
a.close()
b.close()
say first_word(a, b)               # nobody said anything
```

A value in `send v to ch` is worked out before the waiting starts, each time, and is
copied like any value that goes to another task. `move` does not work there, because
another arm may go first.

### Shared values

`shared(value)` is one value that many tasks may change. `change` does the whole
step at once, so no change is lost:

```sdev
#!sdev v2
set hits to shared(0)
together
  for each i in 1..100
    start hits.change(n => n + 1)
  end
end
say hits.get()                     # 100
```

`set(v)` replaces the value and `wait_for(v => v > 9)` waits until it is right.

### What a task may touch

Two tasks never change the same list at the same time. A task gets its **own copy**
of the lists, records and tomes it uses, and the checker refuses a program that
would lose a change or read something while it changes:

```text
n belongs to the code outside this task, which has a copy of its own, so this change
would be lost — keep it in shared(…), or let the task return it
```

`start work(move xs)` or `ch.send(move xs)` hands a value over without copying it.
A layer that remembers something lets one task in at a time.

### When a task fails

A failure cancels the other tasks of the block and comes out where the block ends,
so `attempt` goes around `together`, or the function says `fails`. If every task
waits for another one, the program stops and says so.

### First, all, within

`race` gives the first result, `all` gives every result, `within` gives up after
a time. They run on the same tasks:

```sdev
#!sdev v2
to slow with n: number returns number
  wait n
  return n
end

say race
  slow(30)
  slow(10)
end
say all
  slow(5)
  slow(7)
end
say (within 10
  slow(50)
end ?? -1)
```

`wait 30` counts in **task time**: a pretend clock that moves on only when every
task is waiting. It does not pause the computer.

### Where tasks really run at the same time

| Where | How tasks run |
|---|---|
| Native program, Linux x86-64 | Each on its own system thread, on all processor cores |
| Native program, Linux arm64 | Taking turns on one core |
| Browser, terminal (`sdev run`), `sdev-vm` | Taking turns on one core |
| Windows `.exe` | `sdev` works the output out while it builds the file |

The rules above are the same everywhere, but the order in which tasks print can
differ on real threads. Join them, or collect results in a list, when order matters.

Good to know: a task that only calculates cannot be cancelled until it waits, sends,
receives or joins. A copied tome copies its values one level deep.

### Tests in any order

Tasks take turns in a different order each time, and a mistake may show up in only one of a
thousand runs. A test that says `in any order` is run in every order that can make a
difference:

```sdev
#!sdev v2
test "two locks" in any order
  set a to channel of number limit 1
  set b to channel of number limit 1
  together
    start
      a.send(1)
      b.send(1)
      say a.receive()
      say b.receive()
    end
    start
      b.send(2)
      a.send(2)
      say b.receive()
      say a.receive()
    end
  end
end
```

`sdev test` finds the order in which both tasks wait for each other:

```text
  FAIL  two locks
          every task is waiting for another one, so none of them can go on
          in this order:
            line 6: the test starts a task
            line 12: the test starts a task
            line 7: task 1 sends
            line 13: task 2 sends
          and now:
            line 5: the test waits for its tasks to end
            line 8: task 1 (started on line 6) waits to send, but the channel is full
            line 14: task 2 (started on line 12) waits to send, but the channel is full
          run it again: sdev test locks.sdev -k "two locks" --replay 4.0.2.1
```

When both tasks take `a` first, the test passes and says how many orders there were. A test
fails when in some order

- every task waits for another one,
- an `assert` does not hold, or something else goes wrong,
- the tasks still go on after 2000 steps, as a loop does that asks again and again instead
  of waiting,
- the value given to `one_by_one` is one that never comes out when the tasks run one after
  another.

The last one finds changes that get lost:

```sdev
test "hits" in any order
  set hits to shared(0)
  together
    start hits.set(hits.get() + 1)
    start hits.set(hits.get() + 1)
  end
  one_by_one(hits.get())
end
```

```text
the result 1 only comes out when tasks get in each other's way — one by one it is 2
```

With `hits.change(n => n + 1)` nothing gets lost, and the test passes. Several `one_by_one` in a test are
looked at together, as one result.

Good to know:

- Orders that cannot differ are left out: two tasks that use different channels need one
  order, not hundreds.
- Small tests are best: two or three tasks with a few steps each. After 5000 runs the test
  stops, passes and says `there are more`. `trials 20000` allows more.
- A test may have 64 tasks, and it cannot use the network or `given`. `wait` takes no time
  here.
- Everything the test uses should be made inside the test. What is left over from the run
  before would make each run different, and the test says so.
- What tasks print does not count: only what they send, share or return can be compared.

## Models

A model is a small machine: a state, the actions that change it, and rules that
must always hold. `explore` tries every order of actions.

```sdev
record Door deriving show, eq
  open is truth
  locked is truth
end

model Faulty with d
  start Door(false, true)
  action unlock if d.locked
    set d.locked to false
  end
  action pull if not d.locked
    set d.open to true
  end
  action lock
    set d.locked to true
  end
  never "open and locked" d.open and d.locked
end

set report to explore(Faulty)
say report.verdict
say report.steps
```

The verdict is `proved` (every state was seen), `violated` (`report.steps` is the
shortest way there) or `bounded` (it ran out of states to try). `check Faulty`
stops the program when a rule breaks, which is handy inside a test.

`always` and `never` look at one state at a time. Two more rules ask whether the
machine can go on:

```sdev
record Post deriving show, eq
  on_the_way is truth
  there is truth
end

model Letter with p
  start Post(false, false)
  action send if not p.on_the_way and not p.there
    set p.on_the_way to true
  end
  action bring if p.on_the_way
    set p.on_the_way to false
    set p.there to true
  end
  maybe action lose if p.on_the_way
    set p.on_the_way to false
  end
  ends when p.there
  eventually "it arrives" p.there
end
say explore(Letter).verdict      # violated
```

`check Letter` tells what can happen:

```text
model Letter does not always get to "it arrives"
  start -> Post(on_the_way: false, there: false)
  and from there round and round:
  send -> Post(on_the_way: true, there: false)
  lose -> Post(on_the_way: false, there: false)
```

| Rule | What it asks |
| :--- | :--- |
| `ends when …` | When no action is possible any more, this must be true. Otherwise the machine is stuck. `ends when false` means it must never stop. |
| `eventually "…" …` | From the start, this happens at some time, whatever the order of the actions. |
| `eventually "…" … whenever …` | Each time the second one is true, the first one happens then or later. |

An action that stays possible is taken at some time. One that is only possible now and then
may miss its moment for ever, and a `maybe action` may never happen at all: write it for
things that go wrong, or that somebody may do. Without the `lose` above the letter arrives.

## Handing values on

By default you do not need any of this. Use it when a value must not be used
after it is given away.

```sdev
once record Connection
  id is number
end
to close with own c: Connection
  say f"closed {c.id}"
  discard(move c)
end
to ping with view c: Connection returns text
  return f"pong {c.id}"
end
to talk returns text
  set c to Connection(1)
  defer close(move c)
  return ping(view c)
end
say talk()
```

- `move c` gives `c` away. Using it afterwards is a mistake sdev finds before
  running.
- `own` takes a value over, `view` only borrows it.
- A trait method that takes `own self` hands the value on by itself:
  `c.close()` needs no `move`.
- A `once record` must be handed on exactly once, on every path.

## Small conveniences

```sdev
set name to "Ada"
set n to 3
say f"{name} has {n * 2} pears"
n += 1
say sum(1..4)
say [i * i for i in 1..5 if i % 2 is 1]
say from x in [1, 5, 9] where x > 2 take x + 1 |> sum
say "hello"[1..3]
say "hello"[..-2]
say if n is 4 or more then "many" else "few"
set double to x => x * 2
say double(21)
for x in []
  say x
else
  say "nothing there"
end
set answer to dbg(n + 1) * 2
```

`1..4` and `"hello"[1..3]` both include the last one. `dbg` prints the line, the
expression and its value, and gives the value back.

## Good to know

- In a program that uses anything from this page, a name that nothing sets is a mistake
  (`there is nothing called totl here`). Plain v2 reads such a name as 0.
- `if x is Some n` gives what is inside the name `n`. `x is Some(n)` compares with a
  value `n` that must already be there.

- `sdev check file.sdev` finds these mistakes without running the program. The
  editor shows them while you type.
- `sdev run file.sdev -- --name Ana` passes arguments to the program, for
  `from_args(Options)`.
- Generic code is printed once for every set of types it is used with, so
  it runs as fast as code written by hand for that type.
- Web servers, asking other servers and WebSockets are in
  [HTTP and WebSockets](http-and-websockets.md).
- Classic v1 and `!#ai` files have all of this too, in their own spelling: see
  [Records, Tests & Tasks in v1 and `!#ai`](records-in-v1-and-ai.md).
