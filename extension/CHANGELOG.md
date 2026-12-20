# Changelog

## 5.2.0 — Low-level sdev in every version

- **One language, three ways to write it**: classic, v2, `!#ai` and personal dialects all have shapes,
  `peek`/`poke`, interrupts and the timer, tasks, atomics and locks, arenas and pools, C interop and exact
  floats. Hosted runtimes simulate memory; native builds make them real instructions.
- **Highlighting** for shapes (`shape Uart ::`, `shape Uart`, `s Uart {`), `Shape at addr` views,
  `u8`…`i64` field types and every low-level built-in.
- **Build Native Executable** now builds bare-metal ARM64 and RISC-V ELFs as well as x86-64
  (`sdev.native.target`, or **Build Native Executable for…**), for classic and `!#ai` files too; C files
  from `sdev.native.link` are linked in. The bundled CLI carries the bare-metal runtimes itself.
- **New snippets**: `shape`, `shape-v2`, `view`, `on_interrupt`, `task`, `arena`, `c_call`.

## 5.1.0 — Unified CLI integration, Personal SDEV & structured docs

- **Unified release pipeline (`release.json`)**: version synced across Web IDE, CLI (`bin/sdev.mjs`), Electron desktop shell, and VS Code extension via `node scripts/release.mjs`.
- **CLI-powered toolchain**: bundles `bin/sdev.mjs` alongside v1 JS/Python interpreters and WASM Seed VM, supporting Personal SDEV dialects (`!#dialect`), extensions (`!#ext`), file signatures (`sign`), `!#ai`, v2 Prism, and native builds.
- **Documentation links**: updated references to the structured `docs/` hub (`docs/05-ide-and-tooling/desktop-vscode-and-mcp.md`).

## 1.2.0 — v2 track, native builds, hardware & ML

- **sdev v2 support**: highlighting for `say`, `set … to`, `to … with … end`, `if / else if / else`,
  `while`, `for each … in`, `break`, `continue`, `return`, `match`, `true` / `false` / `nothing`,
  `is` / `not` / `and` / `or` / `more` / `less`
- **New command `sdev: Run File with v2`** (`Ctrl+Alt+Enter`) — compiles with the self-hosted sdev
  compiler and executes the bytecode on the bundled seed VM (WASM), with host file I/O and HTTP
- **New command `sdev: Build Native Executable (x86-64)`** — emits GNU assembly and links a static
  binary through the bundled native backend (`as` / `ld` configurable)
- **`sdev.dialect` setting** — point the default Run command at the v1 interpreter or the v2 toolchain
- **Embedded JavaScript** — `js { … }` blocks are highlighted as real JavaScript
- **Hardware** — `board "uno" { … }` sketch highlighting plus a `board` snippet
- **New builtins highlighted**: lists, tomes (`keys`, `values`, `has`), string primitives
  (`ord`, `chr`, `str`, `concat`, `length`), floats, `read_file` / `write_file` / `http_get`,
  the ML/LLM stdlib and the FFI / CUDA / WebGPU acceleration layers
- **18 new snippets** covering v2 syntax, tomes, file & HTTP I/O, JS interop, hardware sketches,
  tensors, training loops and self-evolution
- Bundled interpreters refreshed to the current v1 JS/Python runtimes
- `sdev: Open Documentation` command

## 1.0.0 — Initial release

- Syntax highlighting for `.sdev` / `.sdv`
- 16 snippets covering every language construct
- Run File / Run Selection commands with Ctrl+Enter keybindings
- Bundled JavaScript interpreter (no external install required)
- Optional Python runner
- Auto-closing `:: ;;` blocks, smart indentation, folding
- Bracket matching for `( )`, `[ ]`, and the `:: ;;` block markers
