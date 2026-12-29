// `return`, `break` and `continue` out of `attempt` must drop the error
// handlers they jump past. Each program leaves that way inside an outer
// `attempt` and then throws: the outer rescue has to catch it. A handler left
// behind would send the throw into a block that has already ended.
//
// Shared by test-wasm-runtime.mjs (reference and self-hosted compilers) and
// test-native.mjs (through native-cases.mjs), so every backend runs the same
// programs. `out` is one entry per printed line.

export const ATTEMPT_EXIT_CASES = [
  {
    name: 'attempt-exit-return',
    src: `to pick
  attempt
    return "picked"
  rescue e
    say "stale " + e
  end
  return "missed"
end
attempt
  say pick()
  throw "after"
rescue e
  say "outer " + e
end
say "done"`,
    out: ['picked', 'outer after', 'done'],
  },
  {
    name: 'attempt-exit-return-nested',
    src: `to pick with n
  attempt
    attempt
      attempt
        return n * 2
      rescue a
        say "stale a " + a
      end
    rescue b
      say "stale b " + b
    end
  rescue c
    say "stale c " + c
  end
  return 0
end
attempt
  say pick(21)
  throw "after"
rescue e
  say "outer " + e
end
say "done"`,
    out: ['42', 'outer after', 'done'],
  },
  {
    // The returned expression still runs under the handler.
    name: 'attempt-exit-return-throws',
    src: `to boom with n
  throw "boom " + str(n)
  return 0
end
to pick
  attempt
    return boom(3)
  rescue e
    return 7
  end
end
attempt
  say pick()
  throw "after"
rescue e
  say "outer " + e
end`,
    out: ['7', 'outer after'],
  },
  {
    // Inside a rescue only the outer attempt is still open.
    name: 'attempt-exit-return-in-rescue',
    src: `to pick
  attempt
    attempt
      throw "in"
    rescue a
      return "got " + a
    end
  rescue b
    say "stale " + b
  end
  return "missed"
end
attempt
  say pick()
  throw "after"
rescue e
  say "outer " + e
end`,
    out: ['got in', 'outer after'],
  },
  {
    name: 'attempt-exit-continue',
    src: `attempt
  set i to 0
  while i < 4
    set i to i + 1
    attempt
      if i is 2
        continue
      end
      say i
    rescue e
      say "stale " + e
    end
  end
  throw "after while"
rescue e
  say "outer " + e
end
attempt
  for each x in [1, 2, 3]
    attempt
      attempt
        if x is 2
          continue
        end
        say x * 10
      rescue a
        say "stale a " + a
      end
    rescue b
      say "stale b " + b
    end
  end
  throw "after each"
rescue e
  say "outer " + e
end`,
    out: ['1', '3', '4', 'outer after while', '10', '30', 'outer after each'],
  },
  {
    name: 'attempt-exit-break',
    src: `attempt
  set i to 0
  while i < 9
    set i to i + 1
    attempt
      if i is 2
        break
      end
      say i
    rescue e
      say "stale " + e
    end
  end
  throw "after while"
rescue e
  say "outer " + e
end
attempt
  for each x in [1, 2, 3]
    attempt
      attempt
        if x is 2
          break
        end
        say x * 10
      rescue a
        say "stale a " + a
      end
    rescue b
      say "stale b " + b
    end
  end
  throw "after each"
rescue e
  say "outer " + e
end`,
    out: ['1', 'outer after while', '10', 'outer after each'],
  },
  {
    // A loop inside an attempt: leaving the loop keeps that attempt open.
    name: 'attempt-exit-loop-inside',
    src: `to scan with xs
  attempt
    for each x in xs
      if x is 1
        continue
      end
      attempt
        if x is 2
          break
        end
        say x
      rescue a
        say "stale " + a
      end
    end
    throw "still caught"
  rescue e
    return e
  end
  return "missed"
end
attempt
  say scan([1, 5, 2, 6])
  throw "after"
rescue e
  say "outer " + e
end`,
    out: ['5', 'still caught', 'outer after'],
  },
  {
    // A closure's own return must not drop handlers of the code around it.
    name: 'attempt-exit-closure',
    src: `attempt
  set f to make with x
    return x + 1
  end
  set g to make with x
    attempt
      return x + 2
    rescue e
      say "stale " + e
    end
    return 0
  end
  say call f(1)
  say call g(1)
  throw "after"
rescue e
  say "outer " + e
end`,
    out: ['2', '3', 'outer after'],
  },
  {
    // More exits than any handler stack holds.
    name: 'attempt-exit-many',
    src: `to one with x
  attempt
    return x
  rescue e
    say "stale " + e
  end
  return 0
end
set total to 0
set i to 0
while i < 6000
  set i to i + 1
  attempt
    set total to total + one(1)
    if i % 2 is 0
      continue
    end
    set total to total + 1
  rescue e
    say "stale " + e
  end
end
say total
attempt
  throw "after"
rescue e
  say "outer " + e
end`,
    out: ['9000', 'outer after'],
  },
];
