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
| `README.md` | Folder documentation and complete inventory of files and subfolders in this directory. |
| `v1_codegen.sdev` | SDEV v1 Self-Hosted Bytecode Codegen — authored in pure SDEV. |
| `v1_driver.sdev` | SDEV v1 Self-Hosted Compiler Driver — authored in SDEV v2. |
| `v1_ir.sdev` | SDEV v1 High-Level Stack IR Compiler, Disassembler & VM — authored in pure SDEV. |
| `v1_lexer.sdev` | SDEV v1 Lexer — authored in pure SDEV. |
| `v1_parser.sdev` | SDEV v1 Recursive-Descent Parser — authored in pure SDEV. |
| `v1_self.sdev` | SDEV v1 Self-Hosted Compiler — authored 100% in SDEV v1 syntax. |

<!-- FOLDER_INVENTORY_END -->

## Notes

- **Function bodies over 32 KiB.** The v2 compilers (`driver.sdev` and the reference `src/lang-bridge/oracle/compile.mjs`) put function bodies behind one leading `JMP` to main, and `JMP` offsets are i16. When the bodies are longer than that, both emit them a second time with trampoline `JMP`s between functions. Programs that fit are byte-identical to before. After changing `driver.sdev`, rebake with `node scripts/build-driver.mjs`.
- **Floats in the v1 compilers.** `v1_self.sdev` (v1 syntax) and `v1_codegen.sdev` (v2 syntax) are line-for-line ports and must stay that way: the fixed point in `scripts/test-self-v1-compiler.sdev` compiles `v1_self.sdev` with both. Floats are seed VM f64 boxes, told apart only by static kind (2 = float, 7 = list of floats): mixed int/float operands get an `I2F`, a variable that is ever assigned a float is a float throughout its scope, and `str()` of a float calls `__v1_fstr`, which prints exactly like JavaScript's `Number#toString`. The runtime helpers live in the `cg_rt_src` prelude, which must be identical in both files.
- **Float limits.** Decimal literals are converted exactly while their digits fit in 2^53 (about 15–16 significant digits); longer ones can be one ulp off. Int `/` and `%` keep integer semantics on the seed VM.
