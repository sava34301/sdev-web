// Functions that call themselves very often: 100,000 calls inside each other have room on
// every engine, and more than fits is an error like any other, which `rescue` can catch.
// It used to end the program without a word under `sdev run`, and with a crash natively.
//
// Shared by test-wasm-runtime.mjs (reference and self-hosted compilers) and
// test-native.mjs (through native-cases.mjs). `out` is one entry per printed line.

const DEEP = 'too many calls inside each other: a function probably calls itself without end';
const down = `to down with n
  if n is 0
    return 0
  end
  return down(n - 1) + 1
end
`;
const forever = `to forever with n
  return forever(n + 1) + 1
end
`;

export const DEEP_CALL_CASES = [
  { name: 'calls-100000-deep', src: `${down}say down(1400)\nsay down(100000)`, out: ['1400', '100000'] },
  {
    name: 'calls-deep-in-turns',
    src: `to even with n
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
say even(60000)
say even(60001)`,
    out: ['1', '0'],
  },
  {
    name: 'calls-without-end',
    src: `${forever}attempt
  say forever(1)
rescue e
  say e
end
say "after"`,
    out: [DEEP, 'after'],
  },
  {
    name: 'calls-without-end-often',
    src: `${forever}${down}set i to 0
set caught to 0
while i < 6
  attempt
    say forever(1)
  rescue e
    set caught to caught + 1
  end
  set i to i + 1
end
say caught
say down(50000)`,
    out: ['6', '50000'],
  },
  {
    name: 'calls-without-end-of-function-values',
    src: `to call_it with f n
  return call f(n)
end
to go with n
  return call_it(make with x
    return go(x + 1) + 1
  end, n)
end
attempt
  say go(0)
rescue e
  say e
end`,
    out: [DEEP],
  },
  {
    // natively only 512 of them were kept, on ARM 64
    name: 'attempts-700-deep',
    src: `to deep with n
  if n is 0
    throw "bottom"
  end
  attempt
    return deep(n - 1)
  rescue e
    throw e + "."
  end
end
attempt
  say deep(700)
rescue e
  say length(e)
end`,
    out: ['706'],
  },
  {
    name: 'attempts-without-end',
    src: `to deep with n
  attempt
    return deep(n + 1) + 1
  rescue e
    throw e
  end
end
attempt
  say deep(0)
rescue e
  say e
end
say "after"`,
    out: [DEEP, 'after'],
  },
];
