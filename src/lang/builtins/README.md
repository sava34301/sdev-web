# `src/lang/builtins/`

Core SDEV v1 built-in function modules (21 files) covering I/O, types, math, lists, tomes/dicts, strings, text, regex (with ReDoS guard), time, JSON, functional programming, Feature-Oriented Programming, byte buffers, host I/O, SQL, and the Ontological Causal Engine (`oce.ts`).

<!-- FOLDER_INVENTORY_START -->
## Folder Contents

### Files

| File | Purpose |
| :--- | :--- |
| `buffer.ts` | TypeScript module (`buffer.ts`). |
| `core.ts` | TypeScript module (`core.ts`). |
| `dict.ts` | Dict operations. |
| `fop.ts` | TypeScript module (`fop.ts`). |
| `functional.ts` | Functional Programming. |
| `host.ts` | ML host bindings (Milestone 13). |
| `index.ts` | TypeScript module (`index.ts`). |
| `io.ts` | speak - output to console. |
| `json.ts` | TypeScript module (`json.ts`). |
| `list.ts` | List Operations. |
| `math.ts` | Math operations with unique names. |
| `misc.ts` | Missing documented builtins. |
| `oce.ts` | sdev v1 / sdev:ai built-ins: bit logic, byte memory, ring buffers and the. |
| `stats.ts` | R-style statistics & data science: NA/NaN/Inf, vectorized arithmetic, factors, data frames, column expressions, formula models (`lm`), tests, S3/S4/R6 objects, ggplot-style SVG, `knit` and slider apps. Ported line for line to `public/sdev-interpreter.py`. |
| `README.md` | Folder documentation and complete inventory of files and subfolders in this directory. |
| `regex-guard.ts` | Guards against regex patterns that can freeze the browser tab (catastrophic backtracking). |
| `regex.ts` | TypeScript module (`regex.ts`). |
| `sql.ts` | sql_select(records, cols) - project specific columns. |
| `string.ts` | String operations. |
| `text.ts` | Text-tooling primitives. Added so programs that read and rewrite code —. |
| `time.ts` | TypeScript module (`time.ts`). |
| `types.ts` | Type Checking. |
| `utils.ts` | TypeScript module (`utils.ts`). |

<!-- FOLDER_INVENTORY_END -->
