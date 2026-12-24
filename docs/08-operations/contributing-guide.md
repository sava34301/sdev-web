# Contributing to SDEV

Welcome to the **SDEV** open-source repository! SDEV is an accessible, multi-paradigm programming language featuring dual surface dialects (v1 expressive dialect and v2 Prism beginner-first dialect) and three execution tracks (TypeScript runtime, self-hosted WebAssembly compiler, and native x86-64 Linux/macOS backend).

This guide provides instructions for setting up your development environment, testing language subsystems, adhering to architectural invariants, and submitting pull requests.

---

## 1. Project Invariants & Core Rules

Before modifying code, familiarize yourself with our project architectural guidelines:

1. **Dual-Runtime Parity**:
   - Any new language primitive or builtin added to the JavaScript/TypeScript runtime (`src/lang/builtins.ts`) must also have parity in the Python/self-hosted interpreters where applicable.
2. **Code Understander & AI Agent**:
   - Working code must reach the compiler as written (`asWritten()`). Real sdev keywords and valid syntax are never treated as "non-canonical".
   - The understander executes the self-written engine (`lang/agent/understander.sdev` via `src/lang/agent/sdev-engine.ts`) first and uses its output only when confident of every line and the result parses cleanly. The TypeScript understander remains the fallback.
   - The local browser brain prompt (`src/lang/agent/brain-prompt.ts`) mirrors the Supabase edge function prompt (`supabase/functions/sdev-agent/index.ts`) and must always be kept synchronized.
3. **Hardware & Board Blocks**:
   - `board "<id>"` blocks are isolated by `stripBoardBlocks` and processed by the hardware transpiler (`src/lang/hardware/understand.ts`), never rewritten into sdev code.
4. **Single Source of Versioning**:
   - `release.json` holds the single canonical version for the Web IDE, CLI, VS Code extension, and Electron desktop app.
   - Never bump version numbers by hand in `package.json` or elsewhere. Always use:
     ```bash
     node scripts/release.mjs
     ```
5. **Documentation Generation**:
   - `docs/01-overview/ultimate-reference.md` and `docs/07-domains/hardware-and-boards.md` are generated artifacts. Do not manually edit `ultimate-reference.md`. Update the source markdown files under `docs/` or implementation, then execute:
     ```bash
     node scripts/build-ultimate-docs.mjs
     npm run docs:hardware
     ```
   - `README.md` at the repository root is the human-curated project overview and structured index to `docs/`. Keep it synchronized when adding or renaming guides.

---

## 2. Environment Setup

### Prerequisites
- **Node.js**: `v18.0.0` or higher (Node.js 20+ LTS recommended).
- **npm** or **bun**: standard package manager.
- **Python 3.8+** (Optional): For running python parity checks.
- **WSL / Linux** (Optional): Required for testing the native x86-64 assembly backend (`test:native`).

### Installation
Clone the repository and install dependencies:
```bash
git clone https://github.com/your-org/sdev-web.git
cd sdev-web
npm install
```

### Environment Configuration
Copy the template file to configure your local environment:
```bash
cp .env.example .env
```
Refer to [environment-variables.md](environment-variables.md) for full descriptions of all variables.

---

## 3. Development Workflow

### Web IDE & Frontend
Run the Vite development server with Hot Module Replacement (HMR):
```bash
npm run dev
```
Preview the production build:
```bash
npm run build
npm run preview
```

### Desktop Application (Electron)
Launch the desktop IDE with live reloading:
```bash
npm run desktop:dev
```
Package the Electron application for distribution:
```bash
npm run desktop:package
```

### Command Line Interface (CLI)
Build the standalone CLI bundle:
```bash
npm run cli:build
```
Run the CLI locally:
```bash
npm run sdev -- --help
```

---

## 4. Test Suite Reference

SDEV maintains extensive test coverage across the language parser, compiler, standard library, AI understander, and hardware drivers.

| Category | Command | Description |
| :--- | :--- | :--- |
| **Full Suite** | `npm test` | Runs all 22 pure-SDEV core suites (`scripts/test-all.sdev`). |
| **Self-Hosted v1** | `npm run test:self-v1` | Tests 6-layer self-hosted v1 compiler & 3-stage `v1_self.sdev` fixed point. |
| **Web Toolkit** | `npm run test:self-web && npm run test:website && npm run test:web` | Tests self-hosted `lang/web/` HTML/CSS/transpiler, official site, and TS/Python parity. |
| **OCE Parity** | `npm run test:oce && npm run test:oce-parity` | Tests 64 KB Ontological Causal Engine across v2, native, classic, and Python. |
| **v2 Diagnostics** | `npm run test:v2-diagnostics` | Verifies v2 pre-flight error reporting, `list +`, contextual `kind`, and nested closures. |
| **API & Linter** | `npm run test:registry` | Tests 1149 APIs, `SDEV001`–`SDEV015`, Studio Chrono, and cloud sync (93 checks). |
| **TDD Features** | `npm run test:tdd-features` | Tests live scratchpad, micro-benchmarker, and literate notebooks. |
| **AI Understander** | `npm run test:brain-benchmarks` | Benchmarks MicroBrain natural language translations & sanitizer. |
| **Agent Docs** | `npm run test:understander-docs` | Verifies all documented code examples pass through understander. |
| **Docs Cells** | `npm run test:docs-cells` | Runs every ```` ```sdev ```` docs cell as a notebook; fails on a cell that broke (baseline: `scripts/docs-cells-baseline.json`). |
| **Expansion** | `npm run test:expansion` | Tests extended stdlib, data structures, and algorithms. |
| **Parity** | `npm run test:parity` | Verifies dual-dialect (v1 vs v2 Prism) parity across 209 features. |
| **WASM Runtime** | `npm run test:wasm-runtime` | Tests WebAssembly compiler target execution. |
| **Native Backend** | `npm run test:native` | Executes native x86-64 GNU assembler/linker tests in WSL/Linux. |
| **MCP Deployment** | `node --test scripts/test-mcp-deployment.mjs` | Ensures `supabase/functions/mcp/index.ts` uses portable imports only. |
| **Low-Level Parity** | `npm run test:lowlevel-parity` | Runs the low-level suite in v2 (seed VM, x86-64), classic (browser, Python, `sdev native`'s v2 translation), `!#ai` and two personal dialects (one renames every hardware word); output and error messages must match. Also checks every low-level function is on every surface (runtimes, suites, bare-metal cases, dialect catalog, API registry, VS Code grammar). Change `lang/stdlib/v2/hw\|irq\|tasks\|atomic\|alloc\|ffi.sdev`, `src/lang/builtins/lowlevel.ts` and `public/sdev-interpreter.py` together. |
| **64-bit Integers** | `npm run test:int64` | Runs one wraparound program (literals past 2^31, 2^53 and 2^64, `+ - * / %`, compares, `abs`/`min`/`max`, `str`, `f2i`, lists, `sum`, functions) on the seed VM, `bin/sdev-vm`, an x86-64 binary and both bare-metal targets on QEMU, and checks the reference and self-hosted compilers emit the same bytes (with `PUSH_I64`). Missing tools are skipped. Change `seed.wat`, `sdev-vm.c`, both compilers and the native backends together. |
| **Low-Level Docs** | `npm run test:lowlevel-docs` | Runs every example in [Low-level SDEV](../02-language/low-level-sdev.md) and the [bare-metal guide](../06-compiler-and-internals/bare-metal-guide.md) on every runtime its version has (QEMU too, when a cross toolchain is installed), and checks the generated [function reference](../02-language/low-level-reference.md) is current (`npm run docs:lowlevel` rewrites it). |
| **Shapes** | `npm run test:shapes` | The JavaScript and SDEV shape passes (`src/lang-bridge/shapes.mjs`, `lang/compiler/shapes.sdev`) must produce byte-identical text. |
| **Bare Metal** | `npm run test:native-aarch64 && npm run test:native-riscv64` | Boots every case on QEMU `virt` and checks hosted parity; `npm run bench:native -- --check` guards code-generation speed. |
| **Hardware** | `npm run test:board-db` | Validates 30 microcontroller definitions and pin mappings. |
| **Machine Learning** | `npm run test:ml` | Tests matrix manipulation, tensors, M15 checkpoints, and training. |
| **Self-Hosting** | `npm run test:toolchain` | Tests the self-hosted compiler toolchain pipeline. |
| **Security** | `npm run security:scan` | Executes ECC AgentShield security vulnerability scan. |

---

## 5. Coding Standards

- **TypeScript**: Strict type checking is enforced. Do not use `any` unless wrapping dynamic foreign function interfaces (FFI).
- **Test-Driven Development (TDD)**:
  1. Write unit tests under `scripts/` or `src/` replicating the desired feature or bug.
  2. Verify tests fail (**RED**).
  3. Write minimal code to satisfy the test contract (**GREEN**).
  4. Refactor for clarity and performance (**REFACTOR**).
- **UI Components**: UI components in `src/components/` adhere to Tailwind CSS and Radix UI accessible primitives. Preserve reduced-motion and mobile responsive fallbacks.

---

## 6. Submitting a Pull Request

Before pushing your branch, execute the following checklist:

- [ ] Linter passes with no errors: `npm run lint`
- [ ] Production build succeeds: `npm run build`
- [ ] Relevant test suites pass: `npm run test:expansion && npm run test:tdd-features`
- [ ] Understander test suite passes: `npm run test:understander-docs`
- [ ] Docs examples still run: `npm run test:docs-cells` (fix the example or mark it ```` ```sdev norun ````)
- [ ] No hardcoded secrets or personal API keys in commits.
- [ ] Synchronized `brain-prompt.ts` with `supabase/functions/sdev-agent/index.ts` if agent prompts changed.
- [ ] Documentation updated if introducing new keywords, builtins, or environment variables.
