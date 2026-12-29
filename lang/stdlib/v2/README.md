# `lang/stdlib/v2/`

22 pure-SDEV v2 standard library modules compiled directly by the self-hosted v2 compiler: `bits`, `buffer`, `func`, `graphics`, `json`, `list`, `math`, `matrix`, `mem`, `oce`, `pyparity`, `random`, `regex`, `sql`, `test`, `text`, `time`, `tome`, `turtle`, `types`, `ui`, and `web`.

<!-- FOLDER_INVENTORY_START -->
## Folder Contents

### Files

| File | Purpose |
| :--- | :--- |
| `bits.sdev` | SDEV Standard Library: Bits & Binary Operations (v2) — authored in SDEV. |
| `buffer.sdev` | SDEV Standard Library: Byte Buffers, Hex, Base64 & Hashing |
| `extended.sdev` | Helpers behind records, choices, tests, layers and models; added to a program only when it uses them (not for `use`). |
| `classic.sdev` | v1's values (mixed lists, `7 / 2` is 3.5, UTF-16 text length …) for classic programs with records, tasks or tests; added only to them (not for `use`). |
| `func.sdev` | SDEV Standard Library: Functional Combinators (v2) — authored in SDEV. |
| `graphics.sdev` | SDEV Standard Library: 2D Canvas Graphics Engine (lang/stdlib/v2/graphics.sdev) |
| `grpc.sdev` | SDEV Standard Library: gRPC (v2) — calling functions of a program on another computer; `sdev proto` makes the code that uses it. |
| `crypto.sdev` | SDEV Standard Library: Crypto (v2) — hashes, encryption, signatures, passwords and random numbers nobody can guess; the work behind it is in `crypt.sdev`. |
| `jwt.sdev` | SDEV Standard Library: JSON Web Tokens (v2) — signed notes a program gives out and later believes. |
| `merkle.sdev` | SDEV Standard Library: Merkle trees (v2) — one hash for a whole list, and short proofs that something is in it. |
| `window.sdev` | SDEV Standard Library: windows (v2) — buttons, fields, lists, menus, dialogs and drawings; `pretend_window` for tests. The work behind it is in `interface.sdev` and `screen.sdev`. |
| `picture.sdev` | SDEV Standard Library: pictures (v2) — shapes, letters, colours, PNG files. The work behind it is in `paint.sdev`. |
| `interface.sdev` | What is in a window, where it goes, what the user does with it; added to a program only when it uses it (not for `use`). |
| `screen.sdev` | The X11 protocol and the connection to the helper on Windows; added to a program only when it uses it (not for `use`). |
| `orders.sdev` | Tests `in any order`: tries the orders in which tasks can take turns; added to a program only when it has such a test (not for `use`). |
| `paint.sdev` | Shapes with smooth edges, letters, PNG; added to a program only when it uses it (not for `use`). |
| `vector.sdev` | SDEV Standard Library: calculating with whole lists (v2) — `plus`, `times`, `dot`, `total` … for lists of decimals and numbers, several at a time. |
| `compress.sdev` | SDEV Standard Library: Compression (v2) — gzip, zlib, Deflate, Zstandard, LZ4, Snappy, XZ and checksums; the work behind it is in `pack.sdev`. |
| `brotli.sdev` | SDEV Standard Library: Brotli (v2) — reading what web servers send as `br`; with its dictionary, so apart from `compress.sdev`. |
| `zip.sdev` | SDEV Standard Library: ZIP archives (v2) — reading and writing, safe with archives from strangers. |
| `tar.sdev` | SDEV Standard Library: tar archives (v2) — reading and writing, whole or in pieces, safe with archives from strangers. |
| `http_compress.sdev` | SDEV Standard Library: packed HTTP (v2) — `packing(routes)` for servers, `Http.packed` for asking. |
| `pack.sdev` | The work behind the five files above, and packed gRPC messages; added to a program only when it uses it (not for `use`). |
| `http.sdev` | SDEV Standard Library: HTTP (v2) — web servers with routes, asking other servers, events, HTTP/1.1 and HTTP/2; `Http.pretend` for tests. |
| `http2.sdev` | HTTP/2 with its header compression, for `http.sdev`; added to a program only when it uses it (not for `use`). |
| `hw.sdev` | SDEV Standard Library: Hardware Access (v2) — peek/poke MMIO, barrier, asm; simulated on hosted runtimes, real instructions on bare metal. |
| `json.sdev` | SDEV Standard Library: JSON Serialization & Parsing (v2) — authored in SDEV. |
| `list.sdev` | SDEV Standard Library: Lists & Sequences (v2) — authored in SDEV. |
| `math.sdev` | SDEV Standard Library: Mathematics & Numerics (v2) — authored in SDEV. |
| `matrix.sdev` | SDEV Standard Library: Matrix & Linear Algebra (lang/stdlib/v2/matrix.sdev) |
| `mem.sdev` | SDEV Standard Library: Byte Memory, Packed Fields & Ring Buffers (v2) |
| `oce.sdev` | SDEV Standard Library: Ontological Causal Engine (OCE) — authored in SDEV. |
| `protobuf.sdev` | SDEV Standard Library: Protocol Buffers (v2) — the pieces that code from `sdev proto` reads and writes messages with. |
| `pyparity.sdev` | SDEV Standard Library: Python-Parity Builtins, Itertools & Collections |
| `random.sdev` | SDEV Standard Library: Random & Pseudo-RNG (v2) — authored in SDEV. |
| `README.md` | Folder documentation and complete inventory of files and subfolders in this directory. |
| `regex.sdev` | SDEV Standard Library: Regular Expression & Glob Engine (lang/stdlib/v2/regex.sdev) |
| `services.sdev` | SDEV Standard Library: Services (v2) — Files, Console and Random as services, each with a layer for tests. |
| `sql.sdev` | SDEV Standard Library: Relational SQL Primitives — authored in pure SDEV. |
| `test.sdev` | SDEV Standard Library: Test Runner Harness (v2) — authored in SDEV. |
| `text.sdev` | SDEV Standard Library: Text & Strings (v2) — authored in SDEV. |
| `tls.sdev` | Secure connections (TLS 1.3 and 1.2) for native Linux programs; `https://` and `wss://` addresses bring it along (not for `use`). |
| `time.sdev` | SDEV Standard Library: Time & Calendar (v2) — authored in SDEV. |
| `tome.sdev` | SDEV Standard Library: Tomes & Mappings (v2) — authored in SDEV. |
| `turtle.sdev` | SDEV Standard Library: Turtle Vector Graphics Engine (lang/stdlib/v2/turtle.sdev) |
| `types.sdev` | SDEV Standard Library: Types & Coercions (v2) — authored in SDEV. |
| `ui.sdev` | SDEV Standard Library: Declarative UI & Window Toolkit (lang/stdlib/v2/ui.sdev) |
| `web.sdev` | SDEV Standard Library: Website Building Toolkit (lang/stdlib/v2/web.sdev) |
| `websocket.sdev` | SDEV Standard Library: WebSockets (v2) — both ends, on top of `http.sdev`. |

<!-- FOLDER_INVENTORY_END -->
