/**
 * Test Suite for Native Windows PE/COFF (.exe) Generator
 *
 * Verifies:
 * - PE32+ (AMD64) magic and signature
 * - COFF machine AMD64 (0x8664) and sections (.text, .rdata)
 * - Import directory resolution (KERNEL32.dll: GetStdHandle, WriteFile, ExitProcess)
 * - Native execution of generated .exe on Windows host
 */
import { linkPe, buildPeExecutable } from '../src/lang-bridge/native/pe.mjs';
import { spawnSync } from 'node:child_process';
import { unlinkSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`  ✓ ${name}`);
    passed++;
  } else {
    console.error(`  ✗ ${name} ${detail}`);
    failed++;
  }
}

console.log('=== SDEV Native Windows PE/COFF (.exe) Test Suite ===\n');

// 1. Binary structure verification
const buf = buildPeExecutable({
  messages: ['Hello from SDEV native PE!\n', 'Second line of native output.\n'],
  exitCode: 0,
});

check('DOS header magic is MZ (0x5A4D)', buf.readUInt16LE(0) === 0x5A4D);
const peOff = buf.readUInt32LE(0x3C);
check('PE header offset is 0x80', peOff === 0x80);
check('PE signature is PE\\0\\0', buf.toString('ascii', peOff, peOff + 4) === 'PE\0\0');
check('COFF machine is AMD64 (0x8664)', buf.readUInt16LE(peOff + 4) === 0x8664);
check('Number of sections is 2', buf.readUInt16LE(peOff + 6) === 2);
check('Optional header magic is PE32+ (0x020B)', buf.readUInt16LE(peOff + 24) === 0x020B);
check('Subsystem is Windows CUI (Console)', buf.readUInt16LE(peOff + 24 + 68) === 3);

// 2. Build and run native .exe on Windows
const targetExe = join(tmpdir(), `test-sdev-native-${process.pid}.exe`);
try {
  linkPe(['Hello from SDEV native Windows!\n', 'Zero dependencies!\n'], targetExe, 0);
  check('Generated target executable on disk', existsSync(targetExe));

  if (process.platform === 'win32') {
    const res = spawnSync(targetExe, [], { encoding: 'utf8' });
    check('Native .exe exits with code 0', res.status === 0, `status=${res.status}, stderr=${res.stderr}`);
    const out = res.stdout ?? '';
    check('Native .exe produces correct output on Windows console',
      out.includes('Hello from SDEV native Windows!') && out.includes('Zero dependencies!'),
      `got output: ${out}`);
  } else {
    console.log('  [skip] Native PE execution skipped on non-Windows host');
  }
} finally {
  if (existsSync(targetExe)) {
    try { unlinkSync(targetExe); } catch { /* ignore */ }
  }
}

// 3. Large dynamic .text / .rdata section scaling (>50 lines, >2 KB strings)
const bigExe = join(tmpdir(), `test-sdev-native-big-${process.pid}.exe`);
try {
  const manyMsgs = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}: ${'SDEV-WIN64-PE '.repeat(4)}\n`);
  linkPe(manyMsgs, bigExe, 0);
  check('Large dynamic PE32+ executable generated without buffer overflow', existsSync(bigExe));
  if (process.platform === 'win32') {
    const res = spawnSync(bigExe, [], { encoding: 'utf8' });
    check('Large dynamic PE32+ .exe exits 0 and prints all 60 lines',
      res.status === 0 && (res.stdout ?? '').includes('Line 1:') && (res.stdout ?? '').includes('Line 60:'),
      `status=${res.status}`);
  }
} finally {
  if (existsSync(bigExe)) {
    try { unlinkSync(bigExe); } catch { /* ignore */ }
  }
}

// 4. A mistake the checker finds is reported; no .exe is written
const wrongSrc = join(tmpdir(), `test-sdev-native-wrong-${process.pid}.sdev`);
const wrongExe = wrongSrc.replace('.sdev', '.exe');
try {
  writeFileSync(wrongSrc, '#!sdev v2\nto f with n: number returns text\n  if n > 5\n    return "big"\n  end\nend\nsay f(1)\n');
  const res = spawnSync(process.execPath, ['scripts/sdev-native.mjs', wrongSrc, '--target', 'windows', '-o', wrongExe], { encoding: 'utf8' });
  check('A function that can end without its value is refused', res.status === 1 && res.stderr.includes('line 3: f returns text') && !existsSync(wrongExe), `status=${res.status}, stderr=${res.stderr}`);
} finally {
  for (const f of [wrongSrc, wrongExe]) if (existsSync(f)) unlinkSync(f);
}

// 5. True runtime Win64 x86-64 PE32+ execution: recursion, floats, tomes, closures & UTF-8
const vmSrc = join(tmpdir(), `test-sdev-win64-vm-${process.pid}.sdev`);
const vmExe = vmSrc.replace('.sdev', '.exe');
try {
  writeFileSync(vmSrc, [
    '#!sdev v2',
    'to fib with n',
    '  if n <= 1',
    '    return n',
    '  end',
    '  return fib(n - 1) + fib(n - 2)',
    'end',
    'say fib(20)',
    'say fsqrt(144.0) + 2.5',
    'set t to {name: "Prism", ver: 5}',
    'say t.name + "-" + str(t.ver)',
    'say upper("здравей")',
    'say join(split("a::b::c", "::"), "+")',
    '',
  ].join('\n'));
  const bRes = spawnSync(process.execPath, ['scripts/sdev-native.mjs', vmSrc, '--target', 'windows', '-o', vmExe], { encoding: 'utf8' });
  check('Win64 runtime VM PE32+ compiler builds .exe cleanly', bRes.status === 0 && existsSync(vmExe), `stderr=${bRes.stderr}`);
  if (process.platform === 'win32' && existsSync(vmExe)) {
    const rRes = spawnSync(vmExe, [], { encoding: 'utf8' });
    const lines = (rRes.stdout ?? '').replace(/\r\n/g, '\n').trim().split('\n');
    check('Win64 runtime .exe computes recursive fib(20) === 6765', lines[0] === '6765', `got=${JSON.stringify(lines)}`);
    check('Win64 runtime .exe computes SSE2 float fsqrt(144.0)+2.5 === 14.5', lines[1] === '14.5', `got=${JSON.stringify(lines)}`);
    check('Win64 runtime .exe executes Tome field lookups & string concat', lines[2] === 'Prism-5', `got=${JSON.stringify(lines)}`);
    check('Win64 runtime .exe folds 2-byte UTF-8 Cyrillic case natively', lines[3] === 'ЗДРАВЕЙ', `got=${JSON.stringify(lines)}`);
    check('Win64 runtime .exe runs split & join natively', lines[4] === 'a+b+c', `got=${JSON.stringify(lines)}`);
  }
} finally {
  for (const f of [vmSrc, vmExe]) if (existsSync(f)) { try { unlinkSync(f); } catch { /* ignore */ } }
}

// 6. Live runtime CLI arguments, post-compile disk I/O & OS CSPRNG (`BCryptGenRandom`)
const ioSrc = join(tmpdir(), `test-sdev-win64-io-${process.pid}.sdev`);
const ioExe = ioSrc.replace('.sdev', '.exe');
const ioTmp = join(tmpdir(), `test-sdev-win64-data-${process.pid}.txt`);
try {
  writeFileSync(ioSrc, [
    '#!sdev v2',
    'set rawArgs to read_file("sdev:args")',
    'set parts to split(rawArgs, "\\n")',
    'say "argc=" + str(len(parts)) + ":" + join(parts, ",")',
    'set p to parts[0]',
    'set prev to read_file(p)',
    'write_file(p, prev + "|from-exe")',
    'set rng to read_file("sdev:random:16")',
    'say len(rng)',
    'say str(ord(rng, 0)) + "-" + str(ord(rng, 1)) + "-" + str(ord(rng, 2)) + "-" + str(ord(rng, 3))',
    '',
  ].join('\n'));
  const bRes = spawnSync(process.execPath, ['scripts/sdev-native.mjs', ioSrc, '--target', 'windows', '-o', ioExe], { encoding: 'utf8' });
  check('Win64 runtime I/O + CSPRNG .exe compiles without NoRandom error', bRes.status === 0 && existsSync(ioExe), `stderr=${bRes.stderr}`);
  if (process.platform === 'win32' && existsSync(ioExe)) {
    // Create the file AFTER compilation to prove the .exe reads & writes disk at runtime!
    writeFileSync(ioTmp, 'post-compile-seed', 'utf8');
    const r1 = spawnSync(ioExe, [ioTmp, 'alpha', '42'], { encoding: 'utf8' });
    const l1 = (r1.stdout ?? '').replace(/\r\n/g, '\n').trim().split('\n');
    check('Win64 .exe reads live runtime CLI arguments via GetCommandLineA',
      r1.status === 0 && l1[0] === `argc=3:${ioTmp},alpha,42`,
      `status=${r1.status}, out=${r1.stdout}`);
    const diskAfter1 = existsSync(ioTmp) ? readFileSync(ioTmp, 'utf8') : '';
    check('Win64 .exe reads & writes post-compile disk files via CreateFileA',
      diskAfter1 === 'post-compile-seed|from-exe',
      `disk=${diskAfter1}`);
    check('Win64 .exe generates 16 CSPRNG bytes via BCryptGenRandom', l1[1] === '16', `l1=${JSON.stringify(l1)}`);

    const r2 = spawnSync(ioExe, [ioTmp, 'beta'], { encoding: 'utf8' });
    const l2 = (r2.stdout ?? '').replace(/\r\n/g, '\n').trim().split('\n');
    check('Win64 .exe produces fresh runtime CSPRNG bytes across invocations',
      r2.status === 0 && l1[2] !== l2[2] && l2[0] === `argc=2:${ioTmp},beta`,
      `run1=${l1[2]}, run2=${l2[2]}`);
  }
} finally {
  for (const f of [ioSrc, ioExe, ioTmp]) if (existsSync(f)) { try { unlinkSync(f); } catch { /* ignore */ } }
}

// 7. Complete Win64 opcode parity: ucrtbase FMATH & S2F, Extended v2 tasks/channels, stdin, append & rm
const extSrc = join(tmpdir(), `test-sdev-win64-ext-${process.pid}.sdev`);
const extExe = extSrc.replace('.sdev', '.exe');
const extTmp = join(tmpdir(), `test-sdev-win64-app-${process.pid}.txt`);
try {
  writeFileSync(extSrc, [
    '#!sdev v2',
    'record Pair',
    '  left is number',
    '  right is number',
    'end',
    'say fpow(2.0, 10.0)',
    'say fround(fsin(0.0) + fcos(0.0) + flog(fexp(3.0)))',
    'say num("2.5e3") + num("-0.75")',
    'say str(num("0x10")) + "," + str(num("inf")) + "," + str(num("3.5 kg"))',
    'set ch to channel of number limit 2',
    'set acc to 0',
    'together',
    '  start',
    '    ch.send(19)',
    '    ch.send(23)',
    '    ch.close()',
    '  end',
    '  for each x in ch',
    '    set acc += x',
    '  end',
    'end',
    'set p to Pair(acc, 0)',
    'say p.left + p.right',
    'set lineIn to read_file("sdev:stdin")',
    'say "stdin=" + lineIn',
    'set appPath to read_file("sdev:args")',
    'write_file(appPath, "A")',
    'write_file("sdev:append:" + appPath, "+B")',
    'say "app=" + read_file(appPath)',
    'write_file("sdev:rm:" + appPath, "")',
    '',
  ].join('\n'));
  const bRes = spawnSync(process.execPath, ['scripts/sdev-native.mjs', extSrc, '--target', 'windows', '-o', extExe], { encoding: 'utf8' });
  check('Extended v2 + FMATH + S2F + TASK compiles via Win64 runtime engine',
    bRes.status === 0 && existsSync(extExe) && (bRes.stdout ?? '').includes('x86-64 runtime executable'),
    `stdout=${bRes.stdout}, stderr=${bRes.stderr}`);
  if (process.platform === 'win32' && existsSync(extExe)) {
    const rRes = spawnSync(extExe, [extTmp], { encoding: 'utf8', input: 'hello-win64-stdin\r\n' });
    const lines = (rRes.stdout ?? '').replace(/\r\n/g, '\n').trim().split('\n');
    check('Win64 .exe runs ucrtbase.dll FMATH (fpow, fsin, fcos, flog, fexp)',
      rRes.status === 0 && lines[0] === '1024' && lines[1] === '4',
      `status=${rRes.status}, lines=${JSON.stringify(lines)}`);
    check('Win64 .exe runs exact S2F num(text) via ucrtbase.dll strtod',
      lines[2] === '2499.25' && lines[3] === '0.0,0.0,3.5',
      `lines=${JSON.stringify(lines)}`);
    check('Win64 .exe runs Extended v2 records + cooperative TASK coroutines & channels',
      lines[4] === '42',
      `lines=${JSON.stringify(lines)}`);
    check('Win64 .exe reads piped stdin via ReadFile on STD_INPUT_HANDLE',
      lines[5] === 'stdin=hello-win64-stdin',
      `lines=${JSON.stringify(lines)}`);
    check('Win64 .exe executes sdev:append: and sdev:rm: file channels natively',
      lines[6] === 'app=A+B' && !existsSync(extTmp),
      `lines=${JSON.stringify(lines)}, exists=${existsSync(extTmp)}`);
  }
} finally {
  for (const f of [extSrc, extExe, extTmp]) if (existsSync(f)) { try { unlinkSync(f); } catch { /* ignore */ } }
}

// 8. BITS 11 8-lane SIMD/vectorized `vector.sdev` execution in Win64 PE32+ (exact ULP pairwise reduction)
const vecExe = join(tmpdir(), `test-sdev-win64-vec-${process.pid}.exe`);
try {
  const bRes = spawnSync(process.execPath, ['scripts/sdev-native.mjs', 'scripts/extended/vector.sdev', '--target', 'windows', '-o', vecExe], { encoding: 'utf8' });
  check('vector.sdev (BITS 11 8-lane vector ops) compiles via Win64 runtime engine',
    bRes.status === 0 && existsSync(vecExe) && (bRes.stdout ?? '').includes('x86-64 runtime executable'),
    `stdout=${bRes.stdout}, stderr=${bRes.stderr}`);
  if (process.platform === 'win32' && existsSync(vecExe)) {
    const rRes = spawnSync(vecExe, [], { encoding: 'utf8' });
    const lines = (rRes.stdout ?? '').replace(/\r\n/g, '\n').trim().split('\n');
    check('Win64 .exe executes 8-lane vector dot, times, lowest, and exact 1000x0.1 pairwise sum',
      rRes.status === 0 &&
      lines[0] === '[5.0, 4.0, 5.0]' &&
      lines[1] === '14' &&
      lines[2] === '0.3125' &&
      lines[5] === '99.99999999999977' &&
      lines[6] === '495',
      `status=${rRes.status}, lines=${JSON.stringify(lines)}`);
  }
} finally {
  if (existsSync(vecExe)) { try { unlinkSync(vecExe); } catch { /* ignore */ } }
}

// 9. 0xB2 HTTPGET (WININET.dll) + `sdev:net:n` / `sdev:net:w` (GetTickCount64 / Sleep) in Win64 PE32+
{
  const http = await import('node:http');
  const { spawn } = await import('node:child_process');
  const httpSrc = join(tmpdir(), `test-sdev-win64-http-${process.pid}.sdev`);
  const httpExe = join(tmpdir(), `test-sdev-win64-http-${process.pid}.exe`);
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`win64-http-ok:${req.url}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  try {
    writeFileSync(
      httpSrc,
      [
        '#!sdev v2',
        `say http_get("http://127.0.0.1:${addr.port}/ping")`,
        'set t0 to int(read_file("sdev:net:n"))',
        'set _ to read_file("sdev:net:w35 0")',
        'set dt to int(read_file("sdev:net:n")) - t0',
        'say dt >= 20',
      ].join('\n'),
      'utf8',
    );
    const bRes = spawnSync(process.execPath, ['scripts/sdev-native.mjs', httpSrc, '--target', 'windows', '-o', httpExe], { encoding: 'utf8' });
    check('0xB2 HTTPGET + Sleep/GetTickCount64 program compiles via Win64 runtime engine',
      bRes.status === 0 && existsSync(httpExe) && (bRes.stdout ?? '').includes('x86-64 runtime executable'),
      `stdout=${bRes.stdout}, stderr=${bRes.stderr}`);
    if (process.platform === 'win32' && existsSync(httpExe)) {
      const { code, stdout } = await new Promise<{ code: number | null; stdout: string }>((resolve) => {
        const child = spawn(httpExe, [], { stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        child.stdout.on('data', (chunk) => { out += String(chunk); });
        child.on('close', (c) => resolve({ code: c, stdout: out }));
      });
      const lines = stdout.replace(/\r\n/g, '\n').trim().split('\n');
      check('Win64 .exe fetches live HTTP payload at runtime via WININET.dll',
        code === 0 && lines[0] === 'win64-http-ok:/ping',
        `code=${code}, lines=${JSON.stringify(lines)}`);
      check('Win64 .exe executes Sleep & GetTickCount64 monotonic timer channels',
        lines[1] === '1',
        `lines=${JSON.stringify(lines)}`);
    }
  } finally {
    server.close();
    for (const f of [httpSrc, httpExe]) if (existsSync(f)) { try { unlinkSync(f); } catch { /* ignore */ } }
  }
}

console.log(`\nNative PE Suite: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
