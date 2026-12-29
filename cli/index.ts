/**
 * sdev — the official command line for the sdev language.
 */
import { desugarShapes } from '@/lang-bridge/shapes.mjs';
import './env';
import { SDEV_HOME } from './env';
import { existsSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { translateSource, detectLanguage, localizeSource, KEYWORD_TABLES, SUPPORTED_LANGUAGES } from '@/lang/tools/translator';
import { formatSdev } from '@/lang/tools/formatter';
import { readSignature, stripSignature, repairSignature } from '@/lang/dialect/signature';
import { warmCortexSelf } from '@/lang-bridge/cortex-self';
import { die, emit, Exit, finish, flag, help, positionals, runOptions, value } from './args';
import { cmdAgent } from './commands/agent';
import { cmdAuth, cmdCloud } from './commands/cloud';
import {
  cmdCortexAst,
  cmdCortexCheck,
  cmdCortexFmt,
  cmdCortexGrammar,
  cmdCortexHoles,
  cmdCortexLower,
  cmdCortexSig,
  cmdCortexSubcommand,
  isCortexFileSource,
} from './commands/cortex';
import { cmdDialect, cmdExt, cmdInfo, cmdLib, cmdSign } from './commands/dialect';
import { cmdBuildWeb, cmdCompile, cmdDisasm, cmdEdit, cmdNative, cmdRepl, cmdRun, cmdRunBc, cmdSelfInterp, cmdTest, cmdLock, cmdTypecheck, cmdWatch, parseFile } from './commands/run';
import { cmdLsp } from './commands/lsp';
import { cmdApi, cmdDoctor, cmdExplain, cmdHoles, cmdInit, cmdLint, cmdNew, cmdProto } from './commands/tools';
import { gapLines, localModules, readSource, runErrorMessage } from './pipeline';
import { checkExtended } from '@/lang/tools/extended-check';
import { runtimePreference, setRuntimePreference } from './store';
import { maybeNotifyUpdate, runUpdate } from './update';
import { VERSION } from './version';

async function main(): Promise<void> {
  const pos = positionals();
  const cmd = pos[0];

  if (!cmd || flag('--help', '-h')) return help();
  if (flag('--version', '-v')) return console.log('sdev v' + VERSION);
  if (cmd !== 'update') void maybeNotifyUpdate();

  const needsCortexWarm =
    ['cortex', 'sig', 'holes', 'lower', 'grammar', 'doctor'].includes(cmd) ||
    value('--runtime') === 'cortex' ||
    Boolean(pos[1] && existsSync(resolve(process.cwd(), pos[1])) && isCortexFileSource(readSource(pos[1])));
  if (needsCortexWarm) {
    await warmCortexSelf();
  }

  switch (cmd) {
    case 'update':
      return runUpdate(flag('--force'));
    case 'new':
      return cmdNew(pos[1]);
    case 'init':
      return cmdInit();
    case 'run':
    case 'exec':
      return cmdRun(pos[1]);
    case 'repl':
      return cmdRepl();
    case 'watch':
      return cmdWatch(pos[1] ?? die('sdev watch <file>'));
    case 'check': {
      const file = pos[1] ?? die('sdev check <file>');
      const raw = readSource(file);
      if (isCortexFileSource(raw) || value('--runtime') === 'cortex') {
        await cmdCortexCheck(file);
        return;
      }
      const source = stripSignature(raw);
      const checked = checkExtended(source, localModules(file, source));
      for (const line of gapLines(file, checked.gaps, value('--messages'))) console.log(line);
      if (checked.mistake) die(runErrorMessage({ dialect: null, code: source }, { success: false, error: checked.mistake.message, errorLine: checked.mistake.line, mistake: true }, value('--messages')));
      if (!checked.extended) {
        const { prepared } = parseFile(file, runOptions());
        // v2 shape blocks (`shape Name` … `end`) are checked by v2's own shape pass
        if (/^[ \t]*shape[ \t]+[A-Za-z_]\w*[ \t]*$/m.test(prepared.code)) desugarShapes(prepared.code);
      }
      const left = checked.gaps?.length ?? 0;
      console.log(left ? `OK — no mistakes, ${left} gap${left === 1 ? '' : 's'} (todo) still to fill` : 'OK — no syntax errors');
      return;
    }
    case 'proto':
      return cmdProto(pos.slice(1));
    case 'sig':
      return cmdCortexSig(pos[1] ?? die('sdev sig <file.sdev>'));
    case 'holes':
      return cmdHoles(pos[1] ?? die('sdev holes [--json] <file.sdev>'));
    case 'lower':
      return cmdCortexLower(pos[1] ?? die('sdev lower <file.sdev>'));
    case 'grammar':
      return cmdCortexGrammar();
    case 'cortex':
      return cmdCortexSubcommand(process.argv.slice(3));
    case 'typecheck':
    case 'tc':
      return cmdTypecheck(process.argv.slice(3));
    case 'interp':
    case 'self-interp':
      return cmdSelfInterp(process.argv.slice(3));
    case 'ast': {
      const file = pos[1] ?? die('sdev ast <file>');
      const raw = readSource(file);
      if (isCortexFileSource(raw) || value('--runtime') === 'cortex') {
        await cmdCortexAst(file);
        return;
      }
      const { ast } = parseFile(file, runOptions());
      emit(JSON.stringify(ast, null, 2));
      return;
    }
    case 'fmt': {
      const file = pos[1] ?? die('sdev fmt <file>');
      const raw = readSource(file);
      if (isCortexFileSource(raw) || value('--runtime') === 'cortex') {
        await cmdCortexFmt(file);
        return;
      }
      const formatted = formatSdev(stripSignature(raw));
      if (flag('--check')) {
        if (formatted.replace(/\r\n?/g, '\n').trimEnd() !== stripSignature(raw).replace(/\r\n?/g, '\n').trimEnd()) {
          process.stderr.write(`${basename(file)}: not formatted (run sdev fmt -w ${file})\n`);
          process.exit(1);
        }
        return;
      }
      if (flag('-w', '--write')) {
        const sig = readSignature(raw);
        const next = sig ? repairSignature(raw.split('\n')[0] + '\n' + formatted) : formatted;
        if (next === raw) { console.log(basename(file), 'is already formatted'); return; }
        writeFileSync(resolve(process.cwd(), file), next);
        console.log('formatted', basename(file));
      } else process.stdout.write(formatted.endsWith('\n') ? formatted : formatted + '\n');
      return;
    }
    case 'compile':
      return cmdCompile(pos[1] ?? die('sdev compile <file>'));
    case 'build-web':
    case 'web':
      return cmdBuildWeb(pos[1] ?? die('sdev build-web <file.sdev> [-o index.html]'));
    case 'run-bc':
      return cmdRunBc(pos[1] ?? die('sdev run-bc <file.sdevc>'));
    case 'disasm':
      return cmdDisasm(pos[1] ?? die('sdev disasm <file>'));
    case 'native':
      return cmdNative(pos[1] ?? die('sdev native <file>'));
    case 'info':
      return cmdInfo(pos[1] ?? die('sdev info <file>'));
    case 'sign':
      return cmdSign(pos[1] ?? 'show', pos[2] ?? die('sdev sign <show|stamp|verify|strip> <file>'));
    case 'agent':
      return cmdAgent(pos[1], pos.slice(2));
    case 'dialect':
      return cmdDialect(pos[1], pos.slice(2));
    case 'ext':
      return cmdExt(pos[1], pos.slice(2));
    case 'lib':
      return cmdLib(pos[1], pos.slice(2));
    case 'edit':
    case 'ide':
      return cmdEdit(pos[1]);
    case 'auth':
    case 'login':
      return cmdAuth(cmd === 'login' ? 'login' : (pos[1] ?? 'whoami'), cmd === 'login' ? pos.slice(1) : pos.slice(2));
    case 'logout':
      return cmdAuth('logout', []);
    case 'whoami':
      return cmdAuth('whoami', []);
    case 'cloud':
      return cmdCloud(pos[1], pos.slice(2));
    case 'runtime': {
      const rt = pos[1];
      if (rt === 'v1' || rt === 'v2') { setRuntimePreference(rt); console.log('default runtime:', rt); }
      else console.log('default runtime:', runtimePreference());
      return;
    }
    case 'languages':
      for (const l of SUPPORTED_LANGUAGES) console.log(' -', l);
      return;
    case 'translate': {
      const file = pos[1] ?? die('sdev translate <file> --to <Language>');
      const to = value('--to') ?? die('--to <Language> is required');
      const src = stripSignature(readSource(file));
      const from = value('--from') ?? detectLanguage(src) ?? 'English';
      const toName = Object.keys(KEYWORD_TABLES).find((l) => l.toLowerCase() === to.toLowerCase())
        ?? (to.toLowerCase() === 'english' ? 'English' : die(`unknown language "${to}" — see \`sdev languages\``));
      // Anything not already in English goes through canonical sdev first.
      const surface = /^\s*#!sdev v2\b/m.test(src.split('\n', 10).join('\n')) ? 'v2' : 'v1';
      const canonical = from === 'English' ? src : translateSource(src, from, { target: surface }).translated;
      if (toName === 'English') { emit(canonical); return; }
      const { translated, untranslated, collisions } = localizeSource(canonical, toName);
      if (collisions.length) {
        process.stderr.write(`warning: ${collisions.join(', ')} ${collisions.length === 1 ? 'is a' : 'are'} ${toName} keyword${collisions.length === 1 ? '' : 's'} — rename ${collisions.length === 1 ? 'it' : 'them'} so the translated file reads back the same\n`);
      }
      if (untranslated.length) {
        process.stderr.write(`note: ${toName} has no word for: ${untranslated.join(', ')} — kept in English\n`);
      }
      emit(translated);
      return;
    }
    case 'home':
      console.log(SDEV_HOME);
      return;
    case 'doctor':
      return cmdDoctor();
    case 'explain':
      return cmdExplain(pos[1] ?? die('sdev explain <CODE|name>'));
    case 'lock':
      return cmdLock(pos[1]);
    case 'test':
      return cmdTest(pos[1] ?? die('sdev test <file.sdev>'));
    case 'lsp':
      return cmdLsp();
    case 'lint':
      return cmdLint(pos[1] ?? die('sdev lint <file.sdev>'));
    case 'api':
      return cmdApi(pos[1]);
    case 'version':
      console.log('sdev v' + VERSION);
      return;
    case 'help':
      return help();
    default: {
      if (existsSync(resolve(process.cwd(), cmd))) return cmdRun(cmd);
      console.error(`unknown command "${cmd}"`);
      help();
      process.exit(1);
    }
  }
}

main().catch((e) => {
  if (!(e instanceof Exit)) console.error('error:', e instanceof Error ? e.message : String(e));
  finish(e instanceof Exit ? e.code : 1);
});
