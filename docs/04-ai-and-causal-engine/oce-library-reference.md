# OCE — Ontological Causal Engine in SDEV

## Why use OCE? (Real-World Scenarios First)

Most machine learning libraries require megabytes of neural-network weights, training datasets, and GPU setup just to learn a simple rule. **OCE** (`lang/stdlib/v2/oce.sdev`) is a lightweight, built-in causal learner written **100% in sdev** that watches live observations and discovers the underlying rule automatically — with **no weights, no gradients, and no external libraries**.

Instead of writing physics or curve-fitting formulas by hand, you feed observations to OCE and let it derive the law in real time. Click **Run** on either example below right inside this page.

---

### Scenario 1: Virtual Arduino Temperature Sensor (Automatic Trend Discovery)

Suppose a student runs a virtual Arduino board with a temperature sensor in the sdev Hardware Simulator. Instead of hand-coding linear regression or curve-fitting math to predict the next reading, they pass the sensor stream directly to `oce_sequence_rule`:

```sdev
// Virtual Arduino temperature sensor + OCE trend discovery
forge readings be [20, 23, 26, 29, 32, 35]
forge rule be oce_sequence_rule(readings)
forge nextTemp be oce_sequence_next(readings, rule)

speak("Virtual Arduino readings (°C): " + str(readings))
speak("OCE discovered rule: " + str(rule))
speak("Predicted next reading: " + str(nextTemp) + " °C")
```

Without any pre-training or formulas, OCE identifies the constant heating trend (`+3 °C` per tick) and predicts `38 °C` using a few bytes of memory. The full runnable example is in `examples/oce/arduino-temp-oce.sdev`.

---

### Scenario 2: 2D Canvas Ball Game (Discovering Gravity Without Writing `g = 9.8`)

Normally, building a falling-ball game on a 2D Canvas requires writing velocity and gravity equations yourself. With OCE, you let the engine observe a few frames of the ball falling, discover the laws of gravity and kinematics automatically (`if supported == 0 then vel_z += -10` and `pos_z += vel_z`), and visualize the trajectory right on the Canvas:

```sdev
// 2D Canvas + OCE: learn gravity from observations instead of coding g = 9.8
forge m be oce_create()
forge names be ["supported", "pos_z", "vel_z", "density", "x", "vx", "mass", "near"]
oce_medium(m, 3, 12)
forge ground be oce_entity(m)
forge ball be oce_entity(m)
forge w be [[0, 0, 0, 12, 0, 0, 0, 0], [1, 0, 0, 50, 0, 0, 10, 0], [1, 180, 0, 50, 0, 0, 10, 0]]

oce_observe(m, w)
w[2][0] be 0
oce_intervene(m, ball, 0, 0)

canvas(360, 220)
clear("#0e100f")
forge t be 0
cycle t < 6 ::
  forge v be w[2][2]
  w[2][2] be v - 10
  w[2][1] be w[2][1] + v
  oce_observe(m, w)
  fill("#c8ff2e")
  circle(48 + t * 52, 200 - w[2][1], 9)
  t be t + 1
;;
speak(oce_describe(m, names))
speak("Model size: " + str(floor_div(oce_mdl_bits(m), 8)) + " bytes")
```

The discovered model takes only **60 bytes** and runs identically across the browser IDE, WebAssembly Seed VM, standalone Windows PE32+ (`.exe`), native Linux x86-64, and Python. See `examples/oce/canvas-ball-oce.sdev` and `examples/oce/gravity.sdev`.

---

### Scenario 3: OCE 2.0 — Causal Attribution (`oce_why`), Pearl Treatment Effect (`oce_counterfactual_delta`) & Noisy Sensor Tolerance (`oce_set_tolerance`)

Real-world hardware sensors exhibit bounded measurement jitter (`±1`), and engineers need more than black-box predictions: they need to ask **why** a property is predicted to change (`oce_why`) and compute the **Individual Treatment Effect** ($Y_{t+k}(\text{do}(e.p = v)) - Y_{t+k}(\text{factual})$) of a proposed action (`oce_counterfactual_delta`):

```sdev
#!sdev v2
use "lang/stdlib/v2/oce.sdev"

set m to oce_create()
set _ to oce_set_tolerance(m, 1)
set names to ["supported", "pos_z", "vel_z", "density", "x", "vx", "mass", "near"]
set _ to oce_medium(m, 3, 12)
set table to oce_entity(m)
set stone to oce_entity(m)
set balloon to oce_entity(m)

# Learn gravity + buoyancy from observations
set w to [[0, 0, 0, 12, 0, 0, 0, 0], [1, 0, 0, 50, 0, 0, 10, 0], [0, 100, 0, 50, 0, 0, 10, 0], [0, 100, 0, 2, 0, 0, 10, 0]]
set _ to oce_observe(m, w)
set w[2] to [0, 100, 0 - 10, 50, 0, 0, 10, 0]
set w[3] to [0, 100, 4, 2, 0, 0, 10, 0]
set _ to oce_observe(m, w)
# Sensor jitter of +1 on vel_z (-19 instead of -20) causes 0 spurious contradictions!
set w[2] to [0, 90, 0 - 19, 50, 0, 0, 10, 0]
set w[3] to [0, 104, 8, 2, 0, 0, 10, 0]
set surprises to oce_observe(m, w)

say "Jitter surprises (tol=1): " + str(surprises)
say "Stone why: " + oce_why(m, stone, 2, names)
say "Balloon why: " + oce_why(m, balloon, 2, names)
say "Table why: " + oce_why(m, table, 2, names)
say "ITE do(table.supported = 0) on pos_z (3 ticks): " + str(oce_counterfactual_delta(m, table, 0, 0, table, 1, 3))
```

---

## Under the Hood: 64 KB Memory Architecture

For systems engineers: the entire OCE engine fits inside **one flat 64 KB byte arena**, laid out deterministically with zero heap churn:

| Address | Size | Contents |
|---|---|---|
| 0x0000–0x3FFF | 16 KB | header, fired-law table, I/O ring buffer |
| 0x4000–0xBFFF | 32 KB | up to 2,730 laws as packed 12-byte nodes |
| 0xC000–0xDFFF | 8 KB | world state: entities × 16 properties (int16) |
| 0xE000–0xF7FF | 6 KB | six 1 KB "imagination" sandboxes |
| 0xF800–0xFFFF | 2 KB | memory of the last 32 surprises |

## Quick start (Prism v2)

```sdev
#!sdev v2
# The OCE library brings list, bits, and mem with it.
use "lang/stdlib/v2/oce.sdev"

set m to oce_create()
set _ to oce_medium(m, 3, 12)          # air density = 12
set stone to oce_entity(m)
set _ to oce_observe(m, rows)          # rows: one list of 8 numbers per entity
set _ to oce_intervene(m, stone, 0, 0) # do(stone.supported = 0)
# ...keep calling oce_observe each tick...
say oce_describe(m, names)
```

A full runnable example is `examples/oce/gravity.sdev`. It runs on the SDEV virtual
machine and as a native Linux program (`node scripts/sdev-native.mjs examples/oce/gravity.sdev -o gravity`),
and both print the same thing:

```
law 2 [confidence 20]: if supported == 0 then vel_z += -10
law 4 [confidence 30]: if always then pos_z += vel_z
model size: 60 bytes
```

### Classic sdev and the AI syntax

In classic files (`forge … be …`), these functions are built in on the website and in the Python version.
On the website, `!#ai` files also have these functions built in. The standalone Python interpreter requires classic syntax:

```sdev
forge m be oce_create()
oce_medium(m, 3, 12)
forge stone be oce_entity(m)
oce_observe(m, rows)
speak(oce_describe(m, names))
```

`examples/oce/gravity-classic.sdev` and `examples/oce/gravity-ai.sdev` are the same demo in those
two styles and print exactly the same lines as the v2 version.

## How it learns

1. **Predict.** Every law whose conditions hold is applied to a copy of the world (the sandbox).
2. **Compare.** Each observed property that differs from the prediction is a surprise.
3. **Repair**, choosing the smallest fix first:
   - **Operator 3 (new law):** nothing explained the change, so fit one. A link to another
     property (`pos_z += vel_z`) is preferred over a constant. If the law would be wrong for some
     entities, a condition is found that separates them (`if supported == 0`).
   - **Operator 1 (exception):** a law fired and was wrong. Instead of deleting it, an
     `unless` branch is added (`unless density < medium.density then vel_z += 4`).
   - **Operator 2 (hidden cause):** nothing visible tells the entities apart, so the engine invents
     a hidden property (`latent_1`) and marks which entities have it — this is how it discovers
     something like magnetism.
4. **Consolidate and prune.** Laws that predict correctly gain confidence (up to 255); laws at 0 are freed.

## Node format (12 bytes, little-endian)

`node_id u16 · opcode u8 · confidence u8 · source_a u16 · source_b u16 · target_out u16 · delta i16`

All 16 opcodes of the paper are named (`oce_op_name`). Laws are a `CAUSAL_IMPLIES` head pointing to
guard nodes (`PROP_EQ/GT/LT`, also `BIT_AND`, `LOGIC_XOR`) and one `MUTATE_ADD` node. SDEV's one
extension: `MUTATE_ADD` may add a second property (`source_b`), so one node can express kinematics.
`EXCEPTION_UNLESS`, `SPAWN_LATENT` and `EXT_QUERY_PTR` nodes are stored as the paper describes.

## Functions

| Function | What it does |
|---|---|
| `oce_create()` | new 64 KB engine |
| `oce_entity(m)` | add an entity, returns its id (max 32; id 0 is the medium) |
| `oce_medium(m, p, v)` | set a property of the medium (air, world constants) |
| `oce_observe(m, rows)` | one tick: compare, repair, consolidate, predict next; returns surprises |
| `oce_intervene(m, e, p, v)` | outside action do(e.p = v), never learned |
| `oce_imagine(m, e, p, v, ticks)` / `oce_imagined(m, e, p)` | "what if" in a sandbox, reality untouched |
| `oce_counterfactual_delta(m, e, p, v, target_e, target_p, ticks)` | Pearl Individual Treatment Effect $Y_{t+k}(\text{do}(e.p=v)) - Y_{t+k}(\text{factual})$ in Sandbox Slots 1–3 |
| `oce_set_tolerance(m, tol)` / `oce_tolerance(m)` | set or read bounded `int16` sensor-jitter tolerance (stored at header byte `22`, default `0`) |
| `oce_get(m, e, p)` / `oce_predicted(m, e, p)` | current and predicted values |
| `oce_describe(m, names)` | the learned laws in words |
| `oce_why(m, e, p, names)` | human-readable causal explanation for `(e, p)` (including `unless` overrides and inertia) |
| `oce_mdl_bits(m)` | model size in bits (live nodes × 96) |
| `oce_prune(m)` | free laws with confidence 0 |
| `oce_ext_create/store/query/load` | facts kept outside the arena (EXT_QUERY_PTR) |
| `oce_motifs(text, threshold)` / `oce_motif_expand(rules, sym)` | token-free byte-pattern folding |
| `oce_sequence_rule(xs)` / `oce_sequence_next(xs, rule)` | finds const / add / mul / Fibonacci generators |
| `oce_ca_rule(rows)` / `oce_ca_step(row, rule)` | rediscovers cellular automaton rules (e.g. Rule 110) |

## Supporting libraries

- **bits** — `bits_and`, `bits_or`, `bits_xor`, `bits_not_n`, `floor_div`, `floor_mod`, `wrap_u8`, `wrap_u16`, `wrap_i16`
- **mem** — `mem_arena`, `mem_put_u8/u16/i16`, `mem_get_u8/u16/i16`, `mem_copy`, `mem_fill`, `mem_equal`, `mem_clone`, `mem_hex`, `ring_create`, `ring_push`, `ring_get`, `ring_len`, `ring_pop_oldest`

## Limits (honest)

- Integer world only (int16 properties); up to 32 entities and 8 invented hidden properties.
- One condition per law and one level of exceptions.
- It is a working learner for small rule-based worlds, not the paper's claimed nanosecond speeds; those were not measured.
- Numbers follow SDEV v2 in every runtime: division of whole numbers drops the remainder toward zero.
- In the IDE Time-Travel Debugger, clicking **OCE Laws** runs `discoverTraceLaws` over recorded numeric variable trajectories up to the active step, and **What if** supports both initial-value (`started as`) and mid-execution (`became @ step k`) interventions.

Tests: `node bin/sdevhost.mjs scripts/test-oce.sdev` (41 checks: memory layout, learning gravity,
buoyancy, a hidden magnetic property, counterfactuals, `oce_why` causal attribution,
`oce_counterfactual_delta` treatment effects, noisy sensor tolerance, motifs, sequences, Rule 110).
`npm run test:oce-parity` runs the same checks on the SDEV virtual machine, a standalone Windows
PE32+ (`.exe`) native build (or Linux ELF build), the website's classic and `!#ai` runtimes, and
the Python interpreter, requiring byte-for-byte identical output.
