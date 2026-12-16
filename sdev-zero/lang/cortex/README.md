# `lang/cortex/`

**sdev Cortex**, the version of sdev written by AI models for building AI: its self-hosted compiler and its test material. The language is specified in [`docs/02-language/cortex-spec.md`](../../docs/02-language/cortex-spec.md); the TypeScript reference compiler is in [`src/lang/cortex/`](../../src/lang/cortex/).

| Path | What it is |
| :--- | :--- |
| `compiler/*.sdev` | The Cortex compiler written in Cortex (cortex-spec.md §16.2): lexer, parser, checker, lowering, `fmt`, `sig`, grammar and the `cortexc` command line. `prelude.sdev` and `gbnf.sdev` are generated from the reference (`scripts/cortex/gen-tables.ts`). |
| `compiler/cortexc.v2.sdev` | The seed: `cortexc.sdev` lowered to sdev v2, so the compiler runs with no TypeScript — on Node (`bin/sdevhost.mjs`) or with no JavaScript at all (`bin/sdev-vm`). It is a byte-identical fixed point; rebuild it with `npm run cortex:seed`. |
| `grammar.gbnf` | The Cortex grammar for constrained decoding (generated: `npm run cortex -- grammar > lang/cortex/grammar.gbnf`). |
| `examples/*.sdev` + `*.out` | Phase 1 programs and the exact output each must print on the seed VM. `examples/` is a project root (`cortex.json`), so `import util.mathx` reads `examples/util/mathx.sdev`. |
| `examples/*.v2.sdev` | Hand-written v2 twins that must print the same as their Cortex versions. |
| `bad/*.sdev` | One file per error code; the `// expect: Cxxxx` line names the code it must produce. |

```powershell
npm run test:cortex
npm run test:cortex-self
node bin/sdevhost.mjs lang/cortex/compiler/cortexc.v2.sdev run lang/cortex/examples/hello.sdev
npm run cortex -- run lang/cortex/examples/results.sdev
npm run cortex -- check --json lang/cortex/bad/unknown-name.sdev
```
