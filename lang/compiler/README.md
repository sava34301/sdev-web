# `lang/compiler/`

Self-hosted SDEV v2 compiler (`lexer.sdev`, `parser.sdev`, `codegen.sdev`, `driver.sdev`) and self-hosted SDEV v1 compiler toolchain (`v1_lexer.sdev`, `v1_parser.sdev`, `v1_codegen.sdev`, `v1_driver.sdev`, `v1_ir.sdev`, and the 100% pure-v1 fixed-point compiler `v1_self.sdev`).

<!-- FOLDER_INVENTORY_START -->
## Folder Contents

### Files

| File | Purpose |
| :--- | :--- |
| `codegen.sdev` | SDEV self-hosted codegen (Milestone 5g). |
| `driver.sdev` | The self-hosted SDEV compiler driver — written in SDEV. |
| `lexer.sdev` | SDEV lexer, written in SDEV. |
| `parser.sdev` | SDEV expression parser, written in SDEV. |
| `shapes.sdev` | `shape` layouts desugared to peek/poke address arithmetic — a line-for-line mirror of `src/lang-bridge/shapes.mjs`, run by `driver.sdev` between two `prelink_source` passes. |
| `README.md` | Folder documentation and complete inventory of files and subfolders in this directory. |
| `v1_codegen.sdev` | SDEV v1 Self-Hosted Bytecode Codegen — authored in pure SDEV. |
| `v1_driver.sdev` | SDEV v1 Self-Hosted Compiler Driver — authored in SDEV v2. |
| `v1_ir.sdev` | SDEV v1 High-Level Stack IR Compiler, Disassembler & VM — authored in pure SDEV. |
| `v1_lexer.sdev` | SDEV v1 Lexer — authored in pure SDEV. |
| `v1_parser.sdev` | SDEV v1 Recursive-Descent Parser — authored in pure SDEV. |
| `v1_self.sdev` | SDEV v1 Self-Hosted Compiler — authored 100% in SDEV v1 syntax. |

<!-- FOLDER_INVENTORY_END -->

## Notes

- **Floats in the v1 compilers.** `v1_self.sdev` (v1 syntax) and `v1_codegen.sdev` (v2 syntax) are line-for-line ports and must stay that way: the fixed point in `scripts/test-self-v1-compiler.sdev` compiles `v1_self.sdev` with both. Floats are seed VM f64 boxes, told apart only by static kind (2 = float, 7 = list of floats): mixed int/float operands get an `I2F`, a variable that is ever assigned a float is a float throughout its scope, and `str()` of a float calls `__v1_fstr`, which prints exactly like JavaScript's `Number#toString`. The runtime helpers live in the `cg_rt_src` prelude, which must be identical in both files.
- **Kinds in the v2 compiler (floats, text parameters and globals).** `codegen.sdev` and the reference compiler (`src/lang-bridge/oracle/compile.mjs`) must emit identical bytes, so their kind rules match: 2 = float, 6 = list literal of floats (indexing it or `for each` over it gives floats); a parameter is text (1) or a float (2) when every call in a first-pass round passed that kind (`fn_param_types`; a plain kind from a function calling itself or handing on its own parameter does not count, nor do calls inside closures, so a helper called with numbers and text keeps the plain kind), a function returns a float when a return is a float and none is text, and inside functions a main-program variable is read as the kind all its main-program assignments agree on — text, float, tome, text list or float list — while one assigned both numbers and text stays plain (`glob_kinds`; a tome retyped to text values inside a function stays retyped for the code emitted after it, in both compilers). The driver's first pass repeats until those kinds settle. `-x`, `<=`, `>=` and `is not` on floats use `FNEG`, `FLE`, `FGE` and `FEQ`+`NOT`; `str(x)` and `text + x` / `x + text` use `F2S` (the self-hosted compiler learns the right operand's kind by parsing it once with emission off, the reference compiler by emitting it and taking the bytes back). Literal digits reach `float_literal` as text and are converted exactly (big integers past 15 digits).
- **Float limits.** Decimal literals are converted exactly while their digits fit in 2^53 (about 15–16 significant digits); longer ones can be one ulp off. Int `/` and `%` keep integer semantics on the seed VM.
- **Integer literals.** The seed VM's integers are 64-bit. Both compilers read an integer literal exactly (decimal or `0x`/`0b`/`0o`) and wrap it to 64 bits; one that fits in 32 bits is `PUSH_I32` (4 bytes), any other `PUSH_I64` (`0x06`, 8 little-endian bytes) — `emit_int` in `codegen.sdev`, `case 'num'` in the reference compiler — so the two emit the same bytes. `npm run test:int64` checks it.
