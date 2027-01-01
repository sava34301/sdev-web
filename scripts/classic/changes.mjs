// Where a program of scripts/extended/ behaves differently in v1's spelling, because v1's own
// rules differ: the output lines (from 1) that change, or a type that has to be written.
export const CHANGES = {
  // a condition is shown the way it was written
  'failures.sdev': { want: { 32: 'half requires left_over(n, 2) equals 0', 33: 'wrong_half ensures result * 2 equals n', 34: 'line 141: half(4) equals 3 — got 2 and 3' } },
  // whole numbers past 2^53 are decimals, so the largest one below 2^63 ends in 4784
  'exact.sdev': {
    source: [['be 9223372036854775807', 'be 9223372036854774784'], ['exact(top + 1)', 'exact(top + 1024)'], ['clamped(top + 1)', 'clamped(top + 1024)'], ['wrapped(top + 1)', 'wrapped(top + 1024)'], ['exact(sum([top, 1, (-1)]', 'exact(sum([top, 1024, (-1024)]'], ['clamped(sum([top, 1, (-1)]', 'clamped(sum([top, 1024, (-1024)]']],
    want: { 6: '-9223372036854774789', 7: '-9223372036854774789', 14: '9223372036854774783', 15: '-5809476064875094016', 17: '9223372036854775000' },
  },
  // an error put into f"…" starts with its kind
  'gaps.sdev': { want: { 6: '2.5: RuntimeError: line 57: this is still to do: the tax' } },
  // v1 fills in f"{x}", but leaves "[{x}]" as it is
  'layers.sdev': { want: { 1: '[{tag}] n=1', 2: '[{tag}] n=2', 4: '[{tag}] n=3! at 100', 6: '[{tag}] fetching', 7: '[{tag}] get a', 9: '[{tag}] fetching', 10: '[{tag}] get b' } },
  // texts in a list have quotes inside f"…"
  'models.sdev': { want: { 10: 'violated: ["ask_"]', 13: 'violated: ["first", "back"]', 15: 'violated: ["up", "down"]' } },
  // chr(200) is È, not a byte
  'picture.sdev': { want: { 24: '357536', 26: '111594', 27: '885170' } },
  // a list keeps values of any kind, so that is what the entries hold
  'together.sdev': { want: { 8: '[{n}]!' }, source: [['Entry of text and (list of (Entry of text and number))', 'Entry of text and (list of (Entry of anything and anything))']] },
  // which `first` can fail is only known for a value that has a type
  'traits.sdev': { source: [['speak(["q"][5..-1].first()?)', 'forge nobody: list of text be []\n  speak(nobody.first()?)']] },
};
