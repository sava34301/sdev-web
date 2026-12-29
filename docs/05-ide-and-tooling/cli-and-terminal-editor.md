# CLI Toolchain & Terminal Editor (`sdev` / `sdevhost`)

The `sdev` CLI (`cli/index.ts` → `bin/sdev.mjs`) shares the exact same language pipeline as the browser IDE — dialects, extensions, library registry, file signatures, the understanding agent, the v1 interpreter, the self-hosted v2 compiler, and the native x86-64 / Windows PE backends.

---

## 1. Building & Installing

```bash
npm run cli:build      # Bundles cli/index.ts -> bin/sdev.mjs (+ sdev-seed.wasm, runtime.s)
node bin/sdev.mjs help
```

Or run via npm script or symlink on your `PATH`:

```bash
npm run sdev -- --help
ln -s "$PWD/bin/sdev.mjs" /usr/local/bin/sdev
```

---

## 2. Local State & Pipeline

`cli/env.ts` backs browser-style storage onto your local filesystem (default `~/.sdev`, override with `SDEV_HOME`):

- `~/.sdev/store.json` — active dialect, installed dialects, enabled extensions, cached `@user/lib` bundles, default runtime.
- `~/.sdev/session.json` — owner-readable Supabase auth session, auto-refreshed before cloud commands.
- `sdev:file:` keys map to real host filesystem I/O.
- `SDEV_SEED_WASM` overrides the path to `sdev-seed.wasm`.

Every execution passes through `cli/pipeline.ts`:

```text
file -> strip #⟨sdev⟩ signature -> canonicalize active dialect -> understander / local brain
     -> apply enabled extensions -> resolve `use` modules & libraries
     -> v1 interpreter | v2 self-hosted compiler + seed VM | native backend
```

---

## 3. Command Reference

### Project Scaffolding (`sdev.json`)

| Command | Description |
| --- | --- |
| `sdev new <name> [-t <template>]` | Create a new project with canonical starter code and `sdev.json` (`templates: console, web, game, hardware, ml`). |
| `sdev init [-t <template>]` | Initialize `sdev.json` in the current directory. |

When running `sdev run` without a file argument inside a project root, the CLI automatically resolves the entry file from `sdev.json` (or `main.sdev`).

### Running, Checking & Diagnostics

| Command | Description |
| --- | --- |
| `sdev run [file]` | Execute a program (supports `--runtime v1\|v2`, `--dialect`, `--lang`, `--messages en\|bg\|es\|fr\|de` for error messages, `--no-ext`, `--agent`, `--brain`, `--no-agent`, `--explain`). |
| `sdev edit <file>` (alias `ide`) | Open the built-in full-screen terminal editor. |
| `sdev repl` | Start an interactive SDEV session. |
| `sdev check <file>` | Find mistakes without running, shape mistakes included (classic and v2), and list the gaps (`todo`) still to fill. |
| `sdev holes <file> [--json]` | List only the gaps: what type belongs there and what fits. |
| `sdev lint <file> [--target <t>]` | Run the target-aware static linter (`v1 \| v2-wasm \| native-x64 \| arduino-cpp \| web`). |
| `sdev api [query]` | Search the 1149-entry Canonical API Registry (`--module <m>`, `--target <t>`; low-level built-ins: `--module lowlevel`, `--target bare-metal`). |
| `sdev explain <CODE\|name>` | Explain a diagnostic code (`SDEV001`–`SDEV015`) or API signature. |
| `sdev doctor` | Verify SDEV home, runtime assets, seed VM, local toolchain (the ARM64 and RISC-V cross toolchains too), and API registry health. |
| `sdev ast <file>` | Print the parsed AST as JSON. |
| `sdev fmt <file> [-w]` | Format SDEV source (`-w` writes in place). |
| `sdev watch <file>` | Re-run automatically when the file changes on disk. |
| `sdev run server.sdev` | A v2 program's lines appear while it runs, so a server can keep going; Ctrl+C stops it. See [HTTP and WebSockets](../02-language/http-and-websockets.md). |
| `sdev proto <file.proto> [-I <folder>] [-o <file.sdev>]` | Make v2 code from `.proto` files: a record for each message, and a client and server for each service. See [gRPC](../02-language/grpc.md). |
| `sdev run <file> -- <args>` | Pass arguments to the program (read them with `from_args(Options)`). |
| `sdev test <file>` | Run the file's `test "…"` blocks and `# example: expr is expected` lines. `-k <text>`, `--tag`, `--skip-tag` and `--failed` choose tests; `--trials`, `--seed` and `--replay` control random input and, for tests `in any order`, which orders of tasks are tried; `--fresh`, `--list`, `--json`, `--show-output`. See [Records, Tests & Safety](../02-language/records-tests-and-safety.md#tests). Works for v2, v1 and `!#ai` files. |
| `sdev run <book.sdevbook>` | Run a markdown notebook cell by cell: each cell alone, or after the earlier cells when a name is missing (`--book` for a `.md` file, `--json` for results; exit 1 if a cell fails). |
| `sdev lock [file]` | Pin `use`d libraries and the active dialect to `sdev.lock`; `sdev run --frozen` fails on any change. |
| `sdev lsp` | Language server over stdio, for editors other than the sdev IDE (see below). |

#### Using sdev in other editors (`sdev lsp`)

`sdev lsp` speaks the Language Server Protocol over stdio. It gives the same
diagnostics as the IDE's Problems panel (it runs the same `lintEditorFile`), the
IDE hover text (including a function's `# example:` lines), the outline,
go-to-definition across open files, and formatting (the same as `sdev fmt`).

Neovim (0.9+):

```lua
vim.filetype.add({ extension = { sdev = 'sdev' } })
vim.api.nvim_create_autocmd('FileType', {
  pattern = 'sdev',
  callback = function()
    vim.lsp.start({ name = 'sdev', cmd = { 'sdev', 'lsp' }, root_dir = vim.fn.getcwd() })
  end,
})
```

Helix (`languages.toml`):

```toml
[language-server.sdev]
command = "sdev"
args = ["lsp"]

[[language]]
name = "sdev"
scope = "source.sdev"
file-types = ["sdev"]
language-servers = ["sdev"]
```

### Building & Native Compilation

| Command | Description |
| --- | --- |
| `sdev compile <file> [-o out]` | Compile source to an `SDEVC4` bytecode container (`.sdevc`). |
| `sdev run-bc <file.sdevc>` | Execute a compiled `.sdevc` container on the Seed VM. |
| `sdev disasm <file>` | Disassemble bytecode into human-readable instructions. |
| `sdev native <file> [-o out]` | Compile to a standalone native Linux binary for this machine, or another with `--target x64` / `--target arm64` (AArch64; uses the `aarch64-linux-gnu-` binutils on x86-64 hosts). `--emit-asm` writes the `.s` for that target; Windows `.exe` output is `scripts/sdev-native.mjs --target windows`. |
| `sdev native <file> --target aarch64-none` | Bare-metal ARM64 ELF for QEMU `virt` or a board (`--linker-script <file.ld>`, `--bin <flat.bin>`, `--no-semihost`). The runtimes ship inside the CLI; the cross toolchain is LLVM (`llvm-mc`, `ld.lld`) or the architecture's binutils. See the [bare-metal guide](../06-compiler-and-internals/bare-metal-guide.md). |
| `sdev native <file> --target riscv64-none` | Bare-metal RISC-V (RV64, machine mode) ELF, same options. |
| `sdev native <file> --link <file.c\|.o\|.a>` | Link C code for `c_fn` / `c_call` / `c_export` on bare metal (repeatable; `--cc` picks the C compiler). |
| `sdev native <file> --emit-v2` | `sdev native` builds classic and `!#ai` files by translating them to v2; this writes the translation as `<file>.v2.sdev`. |

### Files, Dialects, Extensions & Libraries

| Area | Subcommands |
| --- | --- |
| **Files & Signatures** | `info <file>`, `sign show\|stamp\|verify\|strip <file>` |
| **Dialects** | `dialect list\|preset\|new\|use\|show\|validate\|docs\|canon\|surface\|xlate\|words\|install\|publish\|pull\|sync\|export\|import\|remove` |
| **Extensions** | `ext list\|enable\|disable\|add\|publish\|pull\|remove\|sync\|prelude` |
| **Libraries** | `lib list\|add <@user/slug[@ver]>\|remove\|pins\|export\|import` |

### Cloud, Understanding Agent & Settings

| Area | Subcommands |
| --- | --- |
| **Auth** | `auth login\|code\|signup\|reset\|token\|status\|whoami\|refresh\|logout` (OTP `auth code` supports Google-created accounts) |
| **Cloud** | `cloud list\|pull\|push\|rm\|share\|shared` |
| **Agent** | `agent status\|explain <file>\|understand <file> [-o out]\|promote <name> [--rename]\|forget` |
| **Settings** | `runtime [v1\|v2]`, `languages`, `translate <file> --to <Language> [-o out]`, `home`, `version`, `update [--force]` |

---

## 4. Terminal Editor (`sdev edit`)

Implemented in `cli/editor.ts` with syntax highlighting, line numbers, and a status bar displaying the active runtime and dialect:

- `Ctrl+S` — Save
- `Ctrl+R` — Save and run through the full pipeline
- `Ctrl+F` — Find
- `Ctrl+G` — Go to line
- `Ctrl+K` — Cut line
- `Ctrl+L` — Format
- `Ctrl+Q` — Quit (prompts once when unsaved changes exist)

---

## 5. Self-Hosted Host Runner (`bin/sdevhost.mjs`) & Zero-Host VM (`bin/sdev-vm`)

- `node bin/sdevhost.mjs <file.sdev>` (`npm run sdev:host`) compiles programs with the self-hosted v2 compiler, runs pre-flight reference diagnostics (catching unknown functions, wrong argument counts, and `list +` without `list.sdev`), executes on `sdev-seed.wasm`, and answers `sdev:` host calls (`sdev:args`, `sdev:exec:`, `sdev:ls:`, etc.).
- `./bin/sdev-vm` provides the same execution and `sdev:` protocol with zero Node.js or WebAssembly runtime (see [Zero-Host Architecture](../06-compiler-and-internals/zero-host-native-and-pe.md)).
