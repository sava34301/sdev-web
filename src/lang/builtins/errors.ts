// The named error values `hurl ValueError("...")` builds, shared by the
// interpreter (through pyparity) and the bytecode VM.
import type { SdevFunction } from './utils';
import { displayText } from '../core/format';

export const ERROR_NAMES = [
  'Exception', 'BaseException', 'ValueError', 'TypeError', 'KeyError', 'IndexError',
  'AttributeError', 'RuntimeError', 'StopIteration', 'ZeroDivisionError',
  'AssertionError', 'NotImplementedError', 'OverflowError', 'ImportError',
  'NameError', 'OSError', 'FileNotFoundError', 'PermissionError', 'TimeoutError',
  'RecursionError', 'UnicodeError', 'ArithmeticError', 'LookupError', 'MemoryError',
  'StopAsyncIteration', 'KeyboardInterrupt', 'SystemExit', 'GeneratorExit',
];

export function makeErrorValue(name: string, args: unknown[]): Record<string, unknown> {
  return {
    __error__: true,
    name,
    message: args.length ? displayText(args[0]) : name,
    args: args.slice(),
  };
}

export function createErrorBuiltins(): Map<string, SdevFunction> {
  return new Map(ERROR_NAMES.map((name): [string, SdevFunction] => [
    name,
    { type: 'builtin', call: (args: unknown[]) => makeErrorValue(name, args) },
  ]));
}
