# Claude & Antigravity Shared Engineering Context (`CLAUDE.md`)

This repository is co-developed by **Claude** and **Antigravity**. Always read and follow these three canonical documents before editing compiler, VM, stdlib, IDE, or CLI code:

1. **[`AGENTS.md`](./AGENTS.md)** — Mandatory project-wide architectural invariants (dual JS/Python parity, `asWritten()` understander guarantee, deterministic dialects without AI fallback, `release.json` single version source, lazy IDE loading, localized diagnostics catalogue, capability `needs` permissions, lossless `views/`, bare-metal `aarch64-none` parity).
2. **[`docs/09-project/AGENT_COORDINATION.md`](./docs/09-project/AGENT_COORDINATION.md)** — **Live Multi-Agent Handoff & Change Ledger.** Read this first at the start of every session to see what the other agent just built or fixed, which files have uncommitted work in the working tree, what artifacts were rebuilt, and what tasks are next. **Append an entry whenever you land a wave of changes.**
3. **[`docs/09-project/language-audit-and-master-roadmap.md`](./docs/09-project/language-audit-and-master-roadmap.md)** — **Full Technical Audit (70-Language Comparison, Forensic Defect Register & Phase 0–4 Master Engineering Roadmap).** Documents every architectural limit, memory-safety edge case, type-system gap, native/WASI backend status, and the unified Seed VM v3 (`Value64` + GC) / Unified Core IR roadmap.

---

## Critical Coordination Rules for Multi-Agent Work

- **Check `git status` & `AGENT_COORDINATION.md` before editing**: Never `git checkout --` or overwrite uncommitted work authored by the other agent (for example, `src/lang-bridge/extended/*`, `lang/stdlib/v2/extended.sdev`, `src/lang/cortex/mixed.ts`, `src/lang/tools/extended-check.ts`, `src/lang/tools/tests.ts`).
- **Artifact Rebuild Order When Touching Language Internals**:
  1. `src/lang-bridge/seed/seed.wat` changed → run `node scripts/build-seed-wasm.mjs` (writes `public/wasm/sdev-seed.wasm`), keep `src/lang-bridge/native/sdev-vm.c` in lockstep, then run `node scripts/build-cli.mjs` (syncs `bin/sdev-seed.wasm` and `bin/sdev.mjs`).
  2. `lang/compiler/codegen.sdev` or `lang/compiler/driver.sdev` changed → run `node scripts/build-driver.mjs` (updates `src/lang-bridge/driver-artifact.mjs` and `src/lang-bridge/native/driver-embedded.h`) and verify `npm run test:toolchain` + `npm run test:fixed-point`.
  3. `lang/stdlib/v2/extended.sdev` changed → run `node scripts/embed-extended.mjs` (updates `src/lang-bridge/extended/runtime.mjs`).
  4. `lang/agent/blocks.sdev` or `lang/agent/ai-dialect.sdev` changed → run `node scripts/embed-ai-dialect.mjs` (updates `public/sdev-interpreter.py`) and verify `npm run test:python-parity`.
  5. New builtins or `oce`/`bits`/`mem` ops added → update **both** TypeScript (`src/lang/builtins/*`) and Python (`public/sdev-interpreter.py`) in the same change, classify host-reaching builtins in `src/lang/permissions.ts`, and verify `npm run test:python-parity` + `npm run test:permissions`.

---

## Fast Verification Gates

```bash
npm run typecheck                     # TypeScript app + CLI typecheck
node scripts/test-wasm-runtime.mjs    # Seed VM opcodes, bounds safety, UTF-8 case folding, >64 KiB layout
node scripts/test-extended.mjs        # Extended v2 (records, choices, match, failures, layers, ownership, tasks)
npm run test:toolchain                # Self-hosted lexer/parser/codegen byte-identity
npm run test:fixed-point              # Self-hosted shim fixed-point suite
npm run test:permissions              # Shared-program `needs` static + runtime capability guards
npm run test:lsp                      # Stdio LSP diagnostics, formatting, hover, Unicode go-to-definition
npm run test:python-parity            # TS vs Python interpreter dual-runtime parity
npm run test:oce-parity               # OCE byte-identical output across Seed VM, TS, and Python
node scripts/run-ts.mjs scripts/test-native-pe.ts  # Windows PE32+ (.exe) binary structure & execution
```
