/**
 * Canonical sdev v2 surface catalog.
 *
 * Every word a dialect may rename lives here exactly once. The Dialect Studio
 * renders this list; the canonicalizer maps dialect words back onto these
 * canonical words before the untouched self-hosted compiler sees the source.
 */

export type CatalogGroup =
  | 'core'
  | 'control'
  | 'functions'
  | 'errors'
  | 'objects'
  | 'modules'
  | 'literals'
  | 'operators'
  | 'builtins'
  | 'hardware';

export interface CatalogEntry {
  /** canonical sdev v2 spelling — never changes */
  word: string;
  group: CatalogGroup;
  about: string;
  /** builtins are callable names, keywords are reserved words */
  kind: 'keyword' | 'builtin';
}

export const CATALOG: CatalogEntry[] = [
  // ---- core ---------------------------------------------------------
  { word: 'say', group: 'core', kind: 'keyword', about: 'print a value' },
  { word: 'ask', group: 'core', kind: 'keyword', about: 'read a line of input' },
  { word: 'set', group: 'core', kind: 'keyword', about: 'declare or reassign a variable' },
  { word: 'to', group: 'core', kind: 'keyword', about: 'target of a set / start of a function' },

  // ---- control flow -------------------------------------------------
  { word: 'if', group: 'control', kind: 'keyword', about: 'conditional block' },
  { word: 'else', group: 'control', kind: 'keyword', about: 'alternative branch' },
  { word: 'end', group: 'control', kind: 'keyword', about: 'close a block' },
  { word: 'for', group: 'control', kind: 'keyword', about: 'start of a loop' },
  { word: 'each', group: 'control', kind: 'keyword', about: 'loop over every item' },
  { word: 'in', group: 'control', kind: 'keyword', about: 'the sequence a loop walks' },
  { word: 'while', group: 'control', kind: 'keyword', about: 'loop while a condition holds' },
  { word: 'break', group: 'control', kind: 'keyword', about: 'leave the loop' },
  { word: 'continue', group: 'control', kind: 'keyword', about: 'skip to the next iteration' },
  { word: 'match', group: 'control', kind: 'keyword', about: 'structural match' },

  // ---- functions ----------------------------------------------------
  { word: 'with', group: 'functions', kind: 'keyword', about: 'parameter / argument list' },
  { word: 'return', group: 'functions', kind: 'keyword', about: 'return a value' },
  { word: 'make', group: 'functions', kind: 'keyword', about: 'lambda literal' },
  { word: 'capture', group: 'functions', kind: 'keyword', about: 'closure capture list' },
  { word: 'ref', group: 'functions', kind: 'keyword', about: 'take a function as a value' },
  { word: 'call', group: 'functions', kind: 'keyword', about: 'call a function value' },

  // ---- errors -------------------------------------------------------
  { word: 'attempt', group: 'errors', kind: 'keyword', about: 'guarded block' },
  { word: 'rescue', group: 'errors', kind: 'keyword', about: 'handle a raised error' },
  { word: 'throw', group: 'errors', kind: 'keyword', about: 'raise an error' },

  // ---- objects ------------------------------------------------------
  { word: 'kind', group: 'objects', kind: 'keyword', about: 'define a kind (class)' },
  { word: 'has', group: 'objects', kind: 'keyword', about: 'declare a field' },
  { word: 'does', group: 'objects', kind: 'keyword', about: 'declare a method' },
  { word: 'new', group: 'objects', kind: 'keyword', about: 'instantiate a kind' },
  { word: 'self', group: 'objects', kind: 'keyword', about: 'the receiver inside a method' },
  { word: 'extends', group: 'objects', kind: 'keyword', about: 'inherit from another kind' },
  { word: 'super', group: 'objects', kind: 'keyword', about: 'parent-kind dispatch' },

  // ---- modules ------------------------------------------------------
  { word: 'use', group: 'modules', kind: 'keyword', about: 'import a module or library' },

  // ---- literals -----------------------------------------------------
  { word: 'true', group: 'literals', kind: 'keyword', about: 'boolean true' },
  { word: 'false', group: 'literals', kind: 'keyword', about: 'boolean false' },
  { word: 'nothing', group: 'literals', kind: 'keyword', about: 'the empty value' },

  // ---- word operators -----------------------------------------------
  { word: 'is', group: 'operators', kind: 'keyword', about: 'equality comparison' },
  { word: 'not', group: 'operators', kind: 'keyword', about: 'logical negation' },
  { word: 'and', group: 'operators', kind: 'keyword', about: 'logical and' },
  { word: 'or', group: 'operators', kind: 'keyword', about: 'logical or' },
  { word: 'more', group: 'operators', kind: 'keyword', about: '"or more" — greater or equal' },
  { word: 'less', group: 'operators', kind: 'keyword', about: '"or less" — less or equal' },

  // ---- builtins -----------------------------------------------------
  ...([
    ['range', 'numbers from 0 up to n'],
    ['len', 'length of a list, tome or text'],
    ['sum', 'add every number in a list'],
    ['str', 'value as text'],
    ['text', 'value as text'],
    ['num', 'text as a number'],
    ['ord', 'character to byte value'],
    ['chr', 'byte value to character'],
    ['upper', 'uppercase text'],
    ['lower', 'lowercase text'],
    ['trim', 'strip surrounding spaces'],
    ['split', 'split text into a list'],
    ['join', 'join a list into text'],
    ['find', 'position of a needle'],
    ['replace', 'replace every occurrence'],
    ['abs', 'absolute value'],
    ['min', 'smaller of two numbers'],
    ['max', 'larger of two numbers'],
    ['floor', 'round down'],
    ['ceil', 'round up'],
    ['sqrt', 'square root'],
    ['pow', 'raise to a power'],
    ['random', 'deterministic pseudo-random number'],
    ['keys', 'keys of a tome'],
    ['values', 'values of a tome'],
    ['read_file', 'read a file as text'],
    ['write_file', 'write text to a file'],
    ['append_file', 'append text to a file'],
    ['file_exists', 'does a path exist'],
    ['input', 'read a line from stdin'],
    ['args', 'command line arguments'],
    ['env', 'environment variable'],
    ['exit', 'stop with a status code'],
    ['now_ms', 'milliseconds since the epoch'],
    ['sleep_ms', 'pause execution'],
    ['say_err', 'print to standard error'],
  ] as const).map(([word, about]): CatalogEntry => ({ word, about, group: 'builtins', kind: 'builtin' })),

  // ---- hardware & memory (the same in every version: v2, classic, !#ai) ----
  { word: 'shape', group: 'hardware', kind: 'keyword', about: 'a memory layout: fields of u8 … u64, i8 … i64, arrays, nested shapes' },
  { word: 'at', group: 'hardware', kind: 'keyword', about: 'a view of a shape at an address / a field at an offset' },
  ...([
    ['size_of', 'bytes a shape takes'],
    ['peek8', 'read a byte'], ['peek16', 'read 16 bits'], ['peek32', 'read 32 bits'], ['peek64', 'read 64 bits'],
    ['poke8', 'write a byte'], ['poke16', 'write 16 bits'], ['poke32', 'write 32 bits'], ['poke64', 'write 64 bits'],
    ['barrier', 'order memory accesses'], ['asm', 'inline machine instructions'],
    ['ram_take', 'zeroed memory from the heap'],
    ['bit_and', 'bitwise and'], ['bit_or', 'bitwise or'], ['bit_xor', 'bitwise exclusive or'], ['bit_not', 'flip every bit'],
    ['bit_shl', 'shift bits left'], ['bit_shr', 'shift bits right'],
    ['sysreg_read', 'read a system register'], ['sysreg_write', 'write a system register'],
    ['link_addr', 'address of a linker or runtime symbol'],
    ['on_interrupt', 'the function that handles interrupts'],
    ['interrupts_on', 'let interrupts in'], ['interrupts_off', 'keep interrupts out'],
    ['wait_for_interrupt', 'sleep until an interrupt'],
    ['irq_enable', 'unmask an interrupt'], ['irq_disable', 'mask an interrupt'], ['irq_trigger', 'raise a software interrupt'],
    ['timer_irq', 'the timer interrupt id'], ['timer_freq', 'timer ticks per second'], ['timer_now', 'the time in ticks'],
    ['timer_start', 'interrupt after some ticks'], ['timer_stop', 'stop the timer'],
    ['task_spawn', 'start a task'], ['task_yield', 'let other tasks run'], ['task_join', 'wait for a task and take its result'],
    ['task_done', 'has a task finished'], ['task_id', 'the running task'], ['tasks_preempt', 'switch tasks on a timer'],
    ['atomic_load', 'read a word atomically'], ['atomic_store', 'write a word atomically'], ['atomic_add', 'add to a word atomically'],
    ['atomic_swap', 'swap a word atomically'], ['atomic_cas', 'compare and swap a word'],
    ['lock_try', 'take a lock if it is free'], ['lock_acquire', 'take a lock'], ['lock_release', 'give a lock back'],
    ['arena_new', 'a bump arena'], ['arena_at', 'an arena over memory you have'], ['arena_alloc', 'bytes from an arena'],
    ['arena_alloc_aligned', 'aligned bytes from an arena'], ['arena_mark', 'remember how full an arena is'],
    ['arena_rewind', 'give back everything since a mark'], ['arena_reset', 'empty an arena'],
    ['arena_used', 'bytes an arena has handed out'], ['arena_left', 'bytes an arena has left'],
    ['pool_new', 'a pool of same-sized blocks'], ['pool_at', 'a pool over memory you have'], ['pool_alloc', 'a block from a pool'],
    ['pool_free', 'give a block back'], ['pool_owns', 'is a block from this pool'], ['pool_used', 'blocks in use'],
    ['pool_left', 'blocks free'], ['pool_block_size', 'bytes per block'],
    ['bytes_copy', 'copy bytes'], ['bytes_fill', 'fill bytes'], ['bytes_equal', 'compare bytes'],
    ['c_fn', 'a C function by name'], ['c_call', 'call a C function'], ['c_export', 'let C call a function'],
    ['c_mock', 'a stand-in for a C function on hosted runtimes'], ['c_string', 'text as a C string'], ['c_text', 'a C string as text'],
    ['i2f', 'whole number to float'], ['f2i', 'float to whole number'], ['fneg', 'negate a float'], ['fabs', 'float absolute value'],
    ['fsqrt', 'float square root'], ['fsin', 'sine'], ['fcos', 'cosine'], ['ftan', 'tangent'], ['fexp', 'e to a power'], ['flog', 'natural logarithm'],
    ['fpow', 'float power'], ['fceil', 'float round up'], ['ffloor', 'float round down'], ['fround', 'float round to nearest'],
  ] as const).map(([word, about]): CatalogEntry => ({ word, about, group: 'hardware', kind: 'builtin' })),
];

export const CATALOG_WORDS: string[] = CATALOG.map((e) => e.word);

export const CATALOG_BY_WORD: Record<string, CatalogEntry> = Object.fromEntries(
  CATALOG.map((e) => [e.word, e]),
);

export const GROUP_LABELS: Record<CatalogGroup, string> = {
  core: 'Core',
  control: 'Control flow',
  functions: 'Functions',
  errors: 'Errors',
  objects: 'Kinds & objects',
  modules: 'Modules',
  literals: 'Literals',
  operators: 'Word operators',
  builtins: 'Builtins',
  hardware: 'Hardware & memory',
};
