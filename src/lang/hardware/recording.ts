/**
 * `.sdevrec` — recorded serial sessions from a real board.
 *
 * A recording is plain text, one line per serial line the board printed, with
 * the time it arrived in milliseconds since the recording started:
 *
 *   # sdevrec 1
 *   # board uno · 9600 baud · 2026-12-17T10:00:00.000Z
 *   0	temp 21.5
 *   1003	temp 21.7
 *
 * It replays into the simulator's serial input at the same times
 * (`replayRecording`), and its numbers become a list for OCE modelling
 * (`recordingValues`, also the `rec_values` builtin).
 */

export interface RecordedLine {
  /** milliseconds since the recording started */
  ms: number;
  text: string;
}

export interface Recording {
  board: string | null;
  baud: number | null;
  startedAt: string | null;
  lines: RecordedLine[];
}

export const RECORDING_EXTENSION = '.sdevrec';

export function formatRecording(rec: Recording): string {
  const meta = [rec.board && `board ${rec.board}`, rec.baud && `${rec.baud} baud`, rec.startedAt].filter(Boolean).join(' · ');
  const head = ['# sdevrec 1', ...(meta ? [`# ${meta}`] : [])];
  const body = rec.lines.map((l) => `${Math.max(0, Math.round(l.ms))}\t${l.text.replace(/[\r\n]+/g, ' ')}`);
  return [...head, ...body].join('\n') + '\n';
}

export function parseRecording(text: string): Recording {
  const rec: Recording = { board: null, baud: null, startedAt: null, lines: [] };
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    if (raw.startsWith('#')) {
      const board = /\bboard\s+([\w-]+)/.exec(raw);
      if (board) rec.board = board[1];
      const baud = /(\d+)\s*baud/.exec(raw);
      if (baud) rec.baud = Number(baud[1]);
      const at = /\d{4}-\d\d-\d\dT[\d:.]+Z/.exec(raw);
      if (at) rec.startedAt = at[0];
      continue;
    }
    const m = /^(\d+(?:\.\d+)?)\t(.*)$/.exec(raw);
    if (m) rec.lines.push({ ms: Number(m[1]), text: m[2] });
  }
  rec.lines.sort((a, b) => a.ms - b.ms);
  return rec;
}

/** Collect lines as they arrive from a board; `now` is injectable for tests. */
export function createRecorder(opts: { board?: string | null; baud?: number | null; now?: () => number } = {}) {
  const now = opts.now ?? (() => Date.now());
  const t0 = now();
  const startedAt = new Date(t0).toISOString();
  const lines: RecordedLine[] = [];
  let partial = '';
  return {
    /** Feed raw serial text (any chunking); complete lines are stamped when their newline arrives. */
    push(chunk: string) {
      partial += chunk.replace(/\r/g, '');
      let nl: number;
      while ((nl = partial.indexOf('\n')) >= 0) {
        lines.push({ ms: now() - t0, text: partial.slice(0, nl) });
        partial = partial.slice(nl + 1);
      }
    },
    get count() { return lines.length; },
    finish(): Recording {
      if (partial) { lines.push({ ms: now() - t0, text: partial }); partial = ''; }
      return { board: opts.board ?? null, baud: opts.baud ?? null, startedAt, lines: [...lines] };
    },
  };
}

/** The first number on each line, in order: the readings, ready for OCE functions. */
export function recordingValues(rec: Recording): number[] {
  const out: number[] = [];
  for (const l of rec.lines) {
    const m = /-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/.exec(l.text);
    if (m) out.push(Number(m[0]));
  }
  return out;
}

/** The arrival time of each line, in milliseconds. */
export function recordingTimes(rec: Recording): number[] {
  return rec.lines.map((l) => l.ms);
}

/** The sdev line that turns a recording into a list, for the editor. */
export function recordingAsSdev(rec: Recording, name = 'readings'): string {
  return `forge ${name} be [${recordingValues(rec).join(', ')}]`;
}
