# `bin/`

Compiled command-line executables, the SDEV WebAssembly host runner (`sdevhost.mjs`), the bundled unified CLI (`sdev.mjs`), the WebAssembly Seed VM (`sdev-seed.wasm`, 64-bit integers), and the x86-64 System V assembly runtime (`runtime.s`).

<!-- FOLDER_INVENTORY_START -->
## Folder Contents

### Files

| File | Purpose |
| :--- | :--- |
| `README.md` | Folder documentation and complete inventory of files and subfolders in this directory. |
| `runtime.s` | SDEV native runtime — hand-written x86-64 assembly (Linux SysV). |
| `sdev-seed.wasm` | Compiled WebAssembly binary (`sdev-seed.wasm`). |
| `sdev-vm` | Project file (`sdev-vm`). |
| `sdev.mjs` | JavaScript/Node module (`sdev.mjs`). |
| `sdevhost.mjs` | SDEV host — the irreducible JavaScript kernel. |

<!-- FOLDER_INVENTORY_END -->
