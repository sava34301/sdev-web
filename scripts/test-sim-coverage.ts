/**
 * Simulator coverage: runs every curated hardware example through the
 * in-browser simulator and reports the lines it cannot simulate.
 * Fails only if an example crashes the simulator or a core command
 * (pins, serial, wait) is reported as not simulated — anything else is a
 * coverage report, shown to users as "Not simulated" instead of being dropped.
 *   npm run test:sim-coverage
 */
import { ARDUINO_LIBRARIES } from '../src/lang/hardware/arduino-api';
import { createHardwareSimState, runHardwareLoopCycle } from '../src/lang/hardware/simulator';
import { STARTER_FILES, SNIPPETS } from '../src/ide/starterFiles';
import { readBoards } from '../src/lang/hardware/understand';

const CORE = /^(pinMode|digitalWrite|analogWrite|Serial\.(begin|print|println)|delay)\s*\(/;

const examples: { name: string; source: string }[] = [];
for (const lib of ARDUINO_LIBRARIES) {
  if (lib.example) examples.push({ name: `lib:${lib.name}`, source: `board "uno" ::\n${lib.example}\n;;` });
}
const boardRe = /^\s*board\s+"/m;
for (const f of STARTER_FILES) {
  if (typeof f.content === 'string' && boardRe.test(f.content)) examples.push({ name: `starter:${f.name}`, source: f.content });
}
for (const [name, text] of Object.entries(SNIPPETS)) {
  if (boardRe.test(text)) examples.push({ name: `snippet:${name}`, source: text });
}

let failed = 0;
let full = 0;
const missing = new Map<string, number>();
for (const ex of examples) {
  try {
    let st = createHardwareSimState(ex.source);
    if (st.error) throw new Error(st.error);
    st = runHardwareLoopCycle(st);
    if (st.error) throw new Error(st.error);
    const core = st.notSimulated.filter((l) => CORE.test(l));
    if (core.length) {
      failed++;
      console.log(`  FAIL ${ex.name}: core commands not simulated: ${core.join(' | ')}`);
    }
    if (st.notSimulated.length === 0) full++;
    for (const l of st.notSimulated) {
      const key = (/^([A-Za-z_][\w.]*)/.exec(l)?.[1] ?? l).replace(/^\w+\./, (m) => m);
      missing.set(key, (missing.get(key) ?? 0) + 1);
    }
  } catch (e) {
    failed++;
    console.log(`  FAIL ${ex.name}: ${(e as Error).message}`);
  }
}

// Regressions: C++ `} else {` must not gain a stray `}` from the hardware reader,
// and for / else-if blocks must close where the author closed them.
const elseSrc = `board "uno" {
  void setup() {
    Serial.begin(9600);
  }
  void loop() {
    for (long a = 0; a < 3; a++) {
      Serial.println(a);
    }
    for (int b = 10; b > 4; b -= 3) {
      Serial.println(b);
    }
    int x = 5;
    if (x > 7) {
      Serial.println("big");
    } else if (x > 3) {
      Serial.println("mid");
    } else {
      Serial.println("small");
    }
    Serial.println("end");
  }
}`;
const read = readBoards(elseSrc).source;
const opens = (read.match(/\{/g) ?? []).length;
const closes = (read.match(/\}/g) ?? []).length;
if (opens !== closes) { failed++; console.log(`  FAIL reader keeps } else { balanced (${opens} vs ${closes})`); }
else console.log('  ok   reader keeps } else { balanced');
{
  const st = runHardwareLoopCycle(createHardwareSimState(elseSrc));
  const got = JSON.stringify(st.serialLog);
  const want = JSON.stringify(['0', '1', '2', '10', '7', 'mid', 'end']);
  if (got !== want) { failed++; console.log(`  FAIL for / else-if simulation: ${got}`); }
  else console.log('  ok   for / else-if simulation');
}

console.log(`\n${examples.length} examples · ${full} fully simulated · ${examples.length - full} with "Not simulated" lines`);
const top = [...missing.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
if (top.length) {
  console.log('Most common lines the simulator skips:');
  for (const [k, n] of top) console.log(`  ${String(n).padStart(3)}  ${k}`);
}
if (failed) {
  console.log(`\n${failed} failure(s)`);
  process.exit(1);
}
console.log('\nsimulator coverage: ok');
