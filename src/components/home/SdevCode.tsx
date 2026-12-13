import { Fragment } from 'react';

const KW = new Set([
  // Classic v1
  'forge', 'be', 'conjure', 'yield', 'ponder', 'otherwise', 'cycle', 'iterate', 'through', 'within',
  'speak', 'yeet', 'skip', 'essence', 'extend', 'attempt', 'rescue', 'also', 'either', 'isnt',
  'equals', 'differs', 'yep', 'nope', 'void', 'summon', 'new', 'self', 'async', 'await', 'ask',
  // Prism v2 & static type system
  'say', 'set', 'to', 'with', 'if', 'else', 'end', 'for', 'each', 'in', 'while', 'return',
  'kind', 'extends', 'super', 'make', 'capture', 'ref', 'call', 'throw',
  'shape', 'component', 'signal', 'effect', 'computed', 'option',
  'use', 'true', 'false', 'and', 'or', 'not', 'break', 'continue',
  'when', 'is', 'add', 'as',
  // sdev:ai (!#ai) & hardware blocks
  'v', 'k', 'f', 'r', 'p', 'w', 'c', 'brk', 'next', 'try', 'catch', 'finally',
  'board', 'pin', 'wait', 'output', 'input', 'loop', 'setup',
  // sdev Cortex
  'fn', 'let', 'var', 'const', 'schema', 'enum', 'match', 'effects', 'import',
  'todo', 'model', 'prompt', 'tool', 'agent', 'dataset', 'eval', 'test', 'net', 'train',
  'using', 'system', 'user', 'assistant', 'retries', 'temperature', 'example',
  'tools', 'budget', 'stop', 'over', 'expect', 'weight', 'require', 'approve', 'human',
  'on', 'from_json', 'schema_json', 'none', 'int', 'num', 'bool', 'text', 'list', 'map',
  'json', 'tensor', 'Result', 'Ok', 'Err', 'Error',
]);
const RE = /("""[\s\S]*?"""|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|(?:\/\/|#!(?:sdev|dialect)|!#(?:ai|agent)).*$|#.*$|\|>|::|;;|->|=>|\.\.|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?|[\p{L}_][\p{L}\p{N}_]*|[+\-*/<>=!%&|^~?@]+)/u;
const SPLIT = new RegExp(RE.source, 'gu');

const cls = (t: string, next: string) => {
  if (t.startsWith('#!') || t.startsWith('!#')) return 'text-[#c8ff2e] font-semibold';
  if (t.startsWith('"') || t.startsWith("'")) return 'text-[#e9c46a]';
  if (t.startsWith('//') || t.startsWith('#')) return 'text-[#7d8783] italic';
  if (/^\d/.test(t)) return 'text-[#8fd3ff]';
  if (/^(\|>|::|;;|->|=>|\.\.|[+\-*/<>=!%&|^~?@]+)$/.test(t)) return 'text-[#c8ff2e]';
  if (KW.has(t)) return 'text-[#3ddc97] font-medium';
  if (next.startsWith('(')) return 'text-[#f4f1ea]';
  if (/^[\p{L}_]/u.test(t)) return 'text-[#cfd6d2]';
  return 'text-[#cfd6d2]';
};

export function SdevCode({ code, numbered = false, className = '', extraKeywords }: { code: string; numbered?: boolean; className?: string; extraKeywords?: Set<string> }) {
  return (
    <pre className={`font-mono text-[13px] leading-6 whitespace-pre overflow-x-auto ${className}`}>
      {code.split('\n').map((line, i) => {
        const parts = line.split(SPLIT);
        return (
          <div key={i} className="flex">
            {numbered && <span className="w-7 shrink-0 select-none pr-3 text-right text-[#5d6662]">{i + 1}</span>}
            <span>
              {parts.map((p, j) => p && (
                <Fragment key={j}>
                  {j % 2 === 1
                    ? <span className={extraKeywords?.has(p) ? 'text-[#3ddc97] font-medium' : cls(p, parts[j + 1] ?? '')}>{p}</span>
                    : <span className="text-[#cfd6d2]">{p}</span>}
                </Fragment>
              ))}
              {'\u200b'}
            </span>
          </div>
        );
      })}
    </pre>
  );
}
