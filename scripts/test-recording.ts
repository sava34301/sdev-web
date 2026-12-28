/**
 * Record and replay sensor data (.sdevrec): the format, the recorder, the
 * simulator's serial input, replay timing, and readings for OCE.
 *   npm run test:recording
 */
import { createRecorder, formatRecording, parseRecording, recordingAsSdev, recordingTimes, recordingValues } from '../src/lang/hardware/recording';
import { createHardwareSimState, replayRecording, runHardwareLoopCycle, type HardwareSimState } from '../src/lang/hardware/simulator';
import { execute } from '../src/lang/runtime/executor';

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}\n       got:      ${a}\n       expected: ${e}`); }
}

// ── recorder: lines are stamped when their newline arrives, whatever the chunking ──
let clock = 5000;
const r = createRecorder({ board: 'uno', baud: 9600, now: () => clock });
r.push('temp 21');
clock = 5010;
r.push('.5\r\ntemp 2');
clock = 6003;
r.push('1.7\n');
clock = 7500;
r.push('temp 22.4\nhalf');
clock = 7600;
const rec = r.finish();
check('recorder stamps complete lines', rec.lines, [{ ms: 10, text: 'temp 21.5' }, { ms: 1003, text: 'temp 21.7' }, { ms: 2500, text: 'temp 22.4' }, { ms: 2600, text: 'half' }]);
check('recorder keeps board and baud', [rec.board, rec.baud], ['uno', 9600]);

// ── format ──
const text = formatRecording(rec);
check('format: header + tab-separated lines', text.split('\n').slice(2, 4), ['10\ttemp 21.5', '1003\ttemp 21.7']);
check('format round-trips', parseRecording(text), rec);
check('parse sorts by time and skips junk', parseRecording('# sdevrec 1\n20\tb\nnot a line\n10\ta\n').lines, [{ ms: 10, text: 'a' }, { ms: 20, text: 'b' }]);
check('values for OCE', recordingValues(parseRecording('0\ttemp 21.5\n5\tno number\n9\t-4 C\n12\t1e3')), [21.5, -4, 1000]);
check('times', recordingTimes(rec), [10, 1003, 2500, 2600]);
check('as an sdev list', recordingAsSdev(parseRecording('0\t1\n1\t2.5')), 'forge readings be [1, 2.5]');

// ── simulator: replay into Serial input with the recorded timing ──
const echo = `board "uno" {
  conjure setup() {
    Serial.begin(9600);
  }
  conjure loop() {
    if (Serial.available() > 0) {
      String line = Serial.readStringUntil('\\n');
      float t = line.toFloat();
      Serial.println("got " + line);
      if (t > 22) {
        digitalWrite(13, HIGH);
      }
    }
    delay(10);
  }
}
`;
const sensor = parseRecording('# sdevrec 1\n0\t21.5\n1000\t21.9\n2500\t22.4\n');
const run = (st: HardwareSimState, cycles: number) => { for (let i = 0; i < cycles; i++) st = runHardwareLoopCycle(st); return st; };
// the event log keeps only recent events, so note each answer's time as the loop runs
let st = replayRecording(createHardwareSimState(echo), sensor);
const txTimes: number[] = [];
for (let i = 0; i < 400; i++) {
  const before = st.serialLog.length;
  st = runHardwareLoopCycle(st);
  if (st.serialLog.length > before) txTimes.push(st.events.filter((e) => /TX/.test(e.description)).pop()!.timestampMs);
}
check('replay: everything simulated', st.notSimulated, []);
check('replay: same output', st.serialLog, ['got 21.5', 'got 21.9', 'got 22.4']);
check('replay: same timing (each line answered when it arrived)', txTimes, recordingTimes(sensor));
check('replay: values drive the program (22.4 > 22 → LED on)', st.pins['13']?.digital, true);
check('replay: queue drained', [st.serialReplay.length, st.serialRxQueue.length], [0, 0]);
const again = run(replayRecording(createHardwareSimState(echo), sensor), 400);
check('replay is deterministic', again.serialLog, st.serialLog);

// nothing arrives before its time
st = run(replayRecording(createHardwareSimState(echo), sensor), 50);
check('replay: a line waits for its time', st.serialLog, ['got 21.5']);

// ── the other Serial input calls ──
const reader = `board "uno" {
  conjure setup() {
    Serial.begin(9600);
  }
  conjure loop() {
    if (Serial.available() > 0) {
      int a = Serial.peek();
      int b = Serial.read();
      int n = Serial.parseInt();
      float f = Serial.parseFloat();
      Serial.println(String(a) + " " + b + " " + n + " " + f);
    }
    delay(10);
  }
}
`;
st = run(replayRecording(createHardwareSimState(reader), parseRecording('0\tx 42 and -3.25')), 3);
// like a real Arduino, parseFloat leaves the newline, which the next loop reads
check('peek, read, parseInt, parseFloat', st.serialLog.map((l) => l.replace(/^String\((\d+)\)/, '$1')), ['120 120 42 -3.25', '10 10 0 0']);
st = run(createHardwareSimState(reader), 2);
check('no input: available() is 0, nothing read', st.serialLog, []);

// ── rec_values / rec_times builtins (Python parity in test:python-parity) ──
const prog = execute('forge rec be "0\\t21.5\\n1003\\t21.75\\n"\nspeak(rec_values(rec))\nspeak(rec_times(rec))', { agent: false });
check('rec_values / rec_times', prog.output, ['[21.5, 21.75]', '[0, 1003]']);
const oce = execute('forge rec be "0\\t10\\n1\\t17\\n2\\t24\\n3\\t31\\n"\nforge seq be rec_values(rec)\nspeak(oce_sequence_next(seq, oce_sequence_rule(seq)))', { agent: false });
check('readings feed OCE modelling', oce.output, ['38']);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
