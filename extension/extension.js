/*
 * sdev VS Code extension — main entry point
 * --------------------------------------------------------------
 * Plain CommonJS, zero dependencies, zero build step.
 * Provides three commands:
 *   sdev.run            — run the active .sdev file
 *   sdev.runSelection   — run only the selected text
 *   sdev.openPlayground — open the online playground
 *
 * The "bundled" runner spawns Node.js against ./interpreter/sdev-cli.mjs —
 * the very same sdev CLI (built from the same language code as the web IDE:
 * dialects, extensions, the code understander, sdev:ai, v1 and v2), so a
 * file behaves identically in VS Code, the terminal and the website.
 *
 * Updates: once a day the extension reads <site>/releases.json and, when a
 * newer version exists, downloads and installs it (setting sdev.autoUpdate).
 */
const vscode = require('vscode');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

let outputChannel;
const SITE = 'https://web.sdev.codes';

/** The CLI finds its seed VM and native runtime next to itself; never nag about updates from inside VS Code. */
function cliEnv(ext) {
  return { ...process.env, SDEV_NO_UPDATE_CHECK: '1', SDEV_RUNTIME_S: path.join(ext, 'interpreter', 'runtime.s') };
}

function getOutput() {
  if (!outputChannel) outputChannel = vscode.window.createOutputChannel('sdev');
  return outputChannel;
}

function getConfig() {
  return vscode.workspace.getConfiguration('sdev');
}

/**
 * Build the [command, args, env] tuple for the current runner setting.
 * Returns null on misconfiguration (with a user-facing error already shown).
 */
function buildRunner(context, sourceFile) {
  const cfg = getConfig();
  const runner = cfg.get('runner', 'bundled');
  const ext = context.extensionPath;

  if (runner === 'python') {
    const py = cfg.get('pythonPath', 'python3');
    const interpreter = path.join(ext, 'interpreter', 'sdev-interpreter.py');
    if (!fs.existsSync(interpreter)) {
      vscode.window.showErrorMessage(`Bundled Python interpreter missing: ${interpreter}`);
      return null;
    }
    return { cmd: py, args: [interpreter, sourceFile] };
  }

  const node = cfg.get('nodePath', 'node');
  const cli = path.join(ext, 'interpreter', 'sdev-cli.mjs');
  if (!fs.existsSync(cli)) {
    vscode.window.showErrorMessage('Bundled sdev CLI (sdev-cli.mjs) is missing from the extension package.');
    return null;
  }
  return { cmd: node, args: [cli, 'run', sourceFile], env: cliEnv(ext) };
}

async function runSource(context, source, label) {
  const out = getOutput();
  out.show(true);
  out.appendLine(`──── sdev: ${label} ────`);

  // Write source to a temp file the runner can ingest.
  const tmpFile = path.join(os.tmpdir(), `sdev-${Date.now()}-${process.pid}.sdev`);
  fs.writeFileSync(tmpFile, source, 'utf8');

  const runner = buildRunner(context, tmpFile);
  if (!runner) return;

  const start = Date.now();
  const child = spawn(runner.cmd, runner.args, { shell: false, env: runner.env || process.env });

  child.stdout.on('data', (chunk) => out.append(chunk.toString()));
  child.stderr.on('data', (chunk) => out.append(chunk.toString()));
  child.on('error', (err) => {
    out.appendLine(`\n✗ Failed to start runner '${runner.cmd}': ${err.message}`);
    out.appendLine(`  Configure 'sdev.nodePath' or 'sdev.pythonPath' in Settings.`);
    cleanup();
  });
  child.on('close', (code) => {
    const ms = Date.now() - start;
    out.appendLine(`\n${code === 0 ? '✓' : '✗'} Exit ${code} · ${ms}ms`);
    cleanup();
  });

  function cleanup() {
    try { fs.unlinkSync(tmpFile); } catch (_) { /* ignore */ }
  }
}

function runCliOnFile(context, subcmd, file, extraArgs = []) {
  const out = getOutput();
  out.show(true);
  out.appendLine(`──── sdev ${subcmd}: ${path.basename(file)} ────`);
  const node = getConfig().get('nodePath', 'node');
  const ext = context.extensionPath;
  const cli = path.join(ext, 'interpreter', 'sdev-cli.mjs');
  if (!fs.existsSync(cli)) {
    vscode.window.showErrorMessage('Bundled sdev CLI (sdev-cli.mjs) is missing from the extension package.');
    return Promise.resolve(1);
  }
  const args = [cli, subcmd, file, ...extraArgs];
  const start = Date.now();
  return new Promise((resolveCode) => {
    const child = spawn(node, args, {
      shell: false,
      cwd: path.dirname(file),
      env: cliEnv(ext),
    });
    child.stdout.on('data', (c) => out.append(c.toString()));
    child.stderr.on('data', (c) => out.append(c.toString()));
    child.on('error', (err) => {
      out.appendLine(`\n✗ Failed to start '${node}': ${err.message}`);
      resolveCode(1);
    });
    child.on('close', (code) => {
      out.appendLine(`\n${code === 0 ? '✓' : '✗'} Exit ${code} · ${Date.now() - start}ms`);
      resolveCode(code ?? 1);
    });
  });
}
/** Run a file through the bundled v2 toolchain (self-hosted compiler + seed VM). */
async function runV2(context, file) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const first = text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0].trim();
  const extra = first === '#!sdev cortex' ? [] : ['--runtime', 'v2'];
  await runCliOnFile(context, 'run', file, extra);
}

const NATIVE_TARGETS = [
  { label: 'x86-64', description: 'Linux executable' },
  { label: 'aarch64-none', description: 'bare-metal ARM64 ELF (QEMU virt or a board)' },
  { label: 'riscv64-none', description: 'bare-metal RISC-V ELF (RV64, machine mode)' },
];

/** Compile a file natively with the bundled backend: x86-64, or bare-metal ARM64 / RISC-V. */
async function buildNative(context, file, chosenTarget) {
  const cfg = getConfig();
  const out = getOutput();
  out.show(true);
  out.appendLine(`──── sdev native: ${path.basename(file)} ────`);
  const node = cfg.get('nodePath', 'node');
  const cli = path.join(context.extensionPath, 'interpreter', 'sdev-cli.mjs');
  if (!fs.existsSync(cli)) {
    vscode.window.showErrorMessage('Bundled native backend (sdev-cli.mjs) is missing from the extension package.');
    return;
  }
  const outDir = cfg.get('native.outputDir', '') || path.dirname(file);
  const arch = chosenTarget || cfg.get('native.target', 'x86-64');
  const base = path.join(outDir, path.basename(file).replace(/\.(sdev|sdv)$/, ''));
  let target = base;
  let args;
  if (arch === 'x86-64') {
    args = [cli, 'native', file, '-o', target, '--as', cfg.get('native.assembler', 'as'), '--ld', cfg.get('native.linker', 'ld')];
  } else {
    // bare metal finds its own cross toolchain (LLVM or the arch's binutils)
    target = base + '.elf';
    args = [cli, 'native', file, '--target', arch, '-o', target];
    for (const c of cfg.get('native.link', [])) args.push('--link', path.resolve(path.dirname(file), c));
  }
  out.appendLine(`target: ${arch}`);
  const env = cliEnv(context.extensionPath);
  const child = spawn(node, args, { shell: false, env });
  child.stdout.on('data', (c) => out.append(c.toString()));
  child.stderr.on('data', (c) => out.append(c.toString()));
  child.on('error', (err) => out.appendLine(`\n✗ ${err.message}`));
  child.on('close', (code) => {
    out.appendLine(`\n${code === 0 ? `✓ built ${target}` : `✗ Exit ${code}`}`);
    if (code === 0) vscode.window.showInformationMessage(`sdev: built native executable ${target}`);
  });
}

function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand('sdev.run', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'sdev') {
        vscode.window.showWarningMessage('Open an .sdev file to run it.');
        return;
      }
      // Save first so the on-disk file matches what we run (resolves cortex.json & imports).
      if (editor.document.isDirty && !editor.document.isUntitled) await editor.document.save();
      const firstLine = editor.document.getText().replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0].trim();
      if (!editor.document.isUntitled && fs.existsSync(editor.document.fileName)) {
        if (firstLine === '#!sdev cortex' || getConfig().get('runner', 'bundled') !== 'python') {
          const extra = getConfig().get('dialect', 'v1') === 'v2' && firstLine !== '#!sdev cortex' ? ['--runtime', 'v2'] : [];
          await runCliOnFile(context, 'run', editor.document.fileName, extra);
          return;
        }
      }
      await runSource(context, editor.document.getText(), `Run ${path.basename(editor.document.fileName)}`);
    }),

    vscode.commands.registerCommand('sdev.checkFile', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'sdev') {
        vscode.window.showWarningMessage('Open an .sdev file to check it.');
        return;
      }
      if (editor.document.isDirty && !editor.document.isUntitled) await editor.document.save();
      if (editor.document.isUntitled || !fs.existsSync(editor.document.fileName)) {
        vscode.window.showWarningMessage('Save the file first before checking.');
        return;
      }
      await runCliOnFile(context, 'check', editor.document.fileName);
    }),

    vscode.commands.registerCommand('sdev.formatFile', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'sdev') {
        vscode.window.showWarningMessage('Open an .sdev file to format it.');
        return;
      }
      if (editor.document.isDirty && !editor.document.isUntitled) await editor.document.save();
      if (editor.document.isUntitled || !fs.existsSync(editor.document.fileName)) {
        vscode.window.showWarningMessage('Save the file first before formatting.');
        return;
      }
      await runCliOnFile(context, 'fmt', editor.document.fileName, ['-w']);
    }),

    vscode.commands.registerCommand('sdev.runV2', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'sdev') {
        vscode.window.showWarningMessage('Open an .sdev file to run it.');
        return;
      }
      if (editor.document.isDirty) await editor.document.save();
      await runV2(context, editor.document.fileName);
    }),

    vscode.commands.registerCommand('sdev.buildNative', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'sdev') {
        vscode.window.showWarningMessage('Open an .sdev file to build it.');
        return;
      }
      if (editor.document.isDirty) await editor.document.save();
      await buildNative(context, editor.document.fileName);
    }),

    vscode.commands.registerCommand('sdev.buildNativeFor', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'sdev') {
        vscode.window.showWarningMessage('Open an .sdev file to build it.');
        return;
      }
      const pick = await vscode.window.showQuickPick(NATIVE_TARGETS, { placeHolder: 'Build for which machine?' });
      if (!pick) return;
      if (editor.document.isDirty) await editor.document.save();
      await buildNative(context, editor.document.fileName, pick.label);
    }),

    vscode.commands.registerCommand('sdev.runSelection', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const sel = editor.document.getText(editor.selection);
      if (!sel.trim()) {
        vscode.window.showInformationMessage('Nothing selected.');
        return;
      }
      await runSource(context, sel, 'Run Selection');
    }),

    vscode.commands.registerCommand('sdev.openPlayground', () => {
      vscode.env.openExternal(vscode.Uri.parse(SITE));
    }),

    vscode.commands.registerCommand('sdev.openDocs', () => {
      vscode.env.openExternal(vscode.Uri.parse(SITE + '/docs'));
    }),
  );

  context.subscriptions.push(vscode.commands.registerCommand('sdev.checkForUpdates', () => checkForUpdate(context, true)));
  scheduleUpdates(context);

  // Friendly first-run message.
  const seenKey = 'sdev.welcomeShown.v1';
  if (!context.globalState.get(seenKey)) {
    context.globalState.update(seenKey, true);
    vscode.window.showInformationMessage(
      'sdev language support installed. Press Ctrl+Enter (Cmd+Enter on macOS) in any .sdev file to run it.',
      'Open Playground'
    ).then((choice) => {
      if (choice === 'Open Playground') {
        vscode.commands.executeCommand('sdev.openPlayground');
      }
    });
  }
}

// ---- automatic updates ---------------------------------------------------
function newer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

async function checkForUpdate(context, manual) {
  const current = context.extension ? context.extension.packageJSON.version : require('./package.json').version;
  try {
    const res = await fetch(SITE + '/releases.json', { headers: { 'cache-control': 'no-cache' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const rel = await res.json();
    if (!newer(rel.version, current)) {
      if (manual) vscode.window.showInformationMessage(`sdev ${current} is the newest version.`);
      return;
    }
    const install = async () => {
      const bin = await fetch(rel.vscode.url);
      if (!bin.ok) throw new Error('download failed (' + bin.status + ')');
      const file = path.join(os.tmpdir(), `sdev-language-${rel.version}.vsix`);
      fs.writeFileSync(file, Buffer.from(await bin.arrayBuffer()));
      await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(file));
      const choice = await vscode.window.showInformationMessage(`sdev updated to ${rel.version}. Reload to use it.`, 'Reload now');
      if (choice === 'Reload now') vscode.commands.executeCommand('workbench.action.reloadWindow');
    };
    if (getConfig().get('autoUpdate', true) && !manual) return install();
    const choice = await vscode.window.showInformationMessage(`sdev ${rel.version} is available (you have ${current}).`, 'Update');
    if (choice === 'Update') await install();
  } catch (e) {
    if (manual) vscode.window.showWarningMessage('Could not check for sdev updates: ' + (e && e.message ? e.message : e));
  }
}

function scheduleUpdates(context) {
  const key = 'sdev.lastUpdateCheck';
  const last = context.globalState.get(key, 0);
  if (Date.now() - last > 24 * 3600 * 1000) {
    context.globalState.update(key, Date.now());
    setTimeout(() => checkForUpdate(context, false), 5000);
  }
}

function deactivate() {
  if (outputChannel) outputChannel.dispose();
}

module.exports = { activate, deactivate };
