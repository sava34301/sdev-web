# Strided N-D Tensor Library Reference

SDEV provides a 33-function strided N-dimensional tensor engine with **zero-copy views**, **NumPy right-aligned broadcasting**, **batched matrix multiplication**, and **exact 8-lane pairwise IEEE-754 reductions** across all five runtimes:

1. **SDEV v2 Seed VM (WebAssembly)** — `use "lang/stdlib/v2/tensor.sdev"` (accelerated via `_lanes` / `BITS 11`)
2. **Zero-Dependency Windows x86-64 PE32+ (`.exe`) & Linux Native** — `sdev native --target windows` (`fn_lanes` 8-lane vector engine)
3. **Browser TypeScript Runtime** — contiguous `Float64Array`-backed host built-ins (`src/lang/builtins/tensor.ts`)
4. **`!#ai` AI Dialect** — native `tensor_*` built-ins
5. **Standalone Python Interpreter** — `public/sdev-interpreter.py`

Every runtime computes the exact same 8-lane pairwise floating-point reductions (`((s0 + s4) + (s2 + s6)) + ((s1 + s5) + (s3 + s7))`), gated by `scripts/test-tensor-parity.ts`.

---

## 1. Quick Start & Zero-Copy Views

```sdev
#!sdev v2
use "lang/stdlib/v2/tensor.sdev"

set a to tensor_create([1, 2, 3, 4, 5, 6], [2, 3])
say tensor_format(a)

# Zero-copy transpose shares the underlying buffer
set tr to tensor_transpose(a)
say "contiguous=" + str(tensor_is_contiguous(tr)) + " " + tensor_format(tr)

# Broadcasting [2, 3] + [3] and 2D matrix multiplication
set bias to tensor_create([10, 20, 30], [3])
say tensor_format(tensor_add(a, bias))

set w to tensor_create([1, 0, 0, 1, 1, 1], [3, 2])
say tensor_format(tensor_matmul(a, w))
```

In classic SDEV (`forge`/`be`) or `!#ai`, all `tensor_*` functions are available directly as built-ins without an import:

```sdev
forge x be tensor_from_nested([[1.5, -2.0], [0.0, 4.25]], [2, 2])
speak(tensor_format(tensor_relu(x)))
speak(tensor_sum(tensor_full([1000], 0.1)))
```

---

## 2. API Reference (33 Functions)

### Constructors

| Function | Signature | Description |
| :--- | :--- | :--- |
| `tensor_create` | `tensor_create(data, shape)` | Creates a contiguous row-major tensor from a flat numeric list matching `prod(shape)`. |
| `tensor_from_nested` | `tensor_from_nested(nested, shape)` | Creates a contiguous tensor from a nested list matching `shape`. |
| `tensor_zeros` | `tensor_zeros(shape)` | Creates a tensor of `0.0` with dimensions `shape`. |
| `tensor_ones` | `tensor_ones(shape)` | Creates a tensor of `1.0` with dimensions `shape`. |
| `tensor_full` | `tensor_full(shape, value)` | Creates a tensor filled with `value`. |
| `tensor_arange` | `tensor_arange(start, stop, step)` | Creates a 1-D tensor `[start, start + step, ...)` before `stop`. |
| `tensor_eye` | `tensor_eye(n)` | Creates an `[n, n]` 2-D identity matrix. |

### Metadata & Element Indexing

| Function | Signature | Description |
| :--- | :--- | :--- |
| `tensor_shape` | `tensor_shape(t)` | Returns a copy of `t`'s dimension list `[d0, d1, ...]`. |
| `tensor_strides` | `tensor_strides(t)` | Returns a copy of `t`'s element strides `[s0, s1, ...]`. |
| `tensor_ndim` | `tensor_ndim(t)` | Number of dimensions (`length(shape)`). |
| `tensor_size` | `tensor_size(t)` | Total element count (`prod(shape)`). |
| `tensor_is_contiguous` | `tensor_is_contiguous(t)` | Returns `1` if `t` is row-major contiguous in memory, else `0`. |
| `tensor_get` | `tensor_get(t, coords)` | Reads scalar element at `[i0, i1, ...]` (supports negative wraparound indices). |
| `tensor_set` | `tensor_set(t, coords, value)` | Mutates element at `[i0, i1, ...]` in place (visible across zero-copy views) and returns `t`. |
| `tensor_to_list` | `tensor_to_list(t)` | Materializes `t` into nested SDEV lists matching `shape`. |
| `tensor_format` | `tensor_format(t)` | Formats `t` as a deterministic nested bracket string (`"[[1, 2], [3, 4]]"`). |

### Strided Views & Reshaping

| Function | Signature | Description |
| :--- | :--- | :--- |
| `tensor_transpose` | `tensor_transpose(t)` | Returns a **zero-copy strided view** with reversed axes and strides. |
| `tensor_slice_axis` | `tensor_slice_axis(t, axis, start, stop)` | Returns a **zero-copy strided view** slicing `[start, stop)` along `axis` (supports negative `axis` and bounds). |
| `tensor_contiguous` | `tensor_contiguous(t)` | Returns `t` unchanged if already contiguous at offset `0`, otherwise materializes a contiguous copy. |
| `tensor_reshape` | `tensor_reshape(t, new_shape)` | Reshapes `t` (supports one `-1` inferred dimension); zero-copy when `t` is contiguous, copies only when strided. |

### Elementwise Math, Broadcasting, Reductions & Linear Algebra

| Function | Signature | Description |
| :--- | :--- | :--- |
| `tensor_add` | `tensor_add(a, b)` | Elementwise `a + b` (`BITS 11` SIMD fast path when equal-shape contiguous; full NumPy right-aligned broadcasting otherwise). |
| `tensor_sub` | `tensor_sub(a, b)` | Elementwise `a - b` with broadcasting + SIMD fast path. |
| `tensor_mul` | `tensor_mul(a, b)` | Elementwise `a * b` with broadcasting + SIMD fast path. |
| `tensor_div` | `tensor_div(a, b)` | Elementwise `a / b` with broadcasting + SIMD fast path. |
| `tensor_add_scalar` | `tensor_add_scalar(t, k)` | Adds scalar `k` to every element (`BITS 11` op `7`). |
| `tensor_scale` | `tensor_scale(t, k)` | Multiplies every element by scalar `k` (`BITS 11` op `8`). |
| `tensor_relu` | `tensor_relu(t)` | Elementwise $\max(0, x)$. |
| `tensor_sum` | `tensor_sum(t)` | Exact 8-lane pairwise sum across all elements (`BITS 11` op `16`). |
| `tensor_mean` | `tensor_mean(t)` | Arithmetic mean `tensor_sum(t) / tensor_size(t)`. |
| `tensor_min` | `tensor_min(t)` | Minimum element (`BITS 11` op `18`). |
| `tensor_max` | `tensor_max(t)` | Maximum element (`BITS 11` op `19`). |
| `tensor_dot` | `tensor_dot(a, b)` | 1-D inner product using exact 8-lane pairwise accumulation (`BITS 11` op `17`). |
| `tensor_matmul` | `tensor_matmul(a, b)` | Matrix multiplication supporting 2-D `[M, K] @ [K, N]`, 1-D `@` 2-D, 2-D `@` 1-D, and batched N-D `[..., M, K] @ [..., K, N]` with batch broadcasting. |

---

## 3. ML Activations & Losses (`lang/stdlib/v2/ml.sdev`)

For neural network layers and training loops in `#!sdev v2`, `use "lang/stdlib/v2/ml.sdev"` builds on `lang/stdlib/v2/tensor.sdev` and adds:

- Shorthand aliases: `tensor(data, shape)`, `zeros(shape)`, `ones(shape)`, `t_add`, `t_sub`, `t_mul`, `t_scale`, `matmul`, `relu`
- `sigmoid(t)`: numerically evaluated $1 / (1 + e^{-x})$
- `softmax(t)`: max-shifted numerically stable $\exp(x_i - \max x) / \sum_j \exp(x_j - \max x)$
- `mse(pred, target)`: mean squared error
- `cross_entropy(pred, target)`: $-\sum_i y_i \ln(\hat{y}_i + 10^{-9})$

---

## 4. 5-Runtime Reverse-Mode Autograd & Adam Optimizer (`lang/stdlib/v2/autograd.sdev`)

SDEV ships a 22-function reverse-mode automatic differentiation tape with NumPy broadcast gradient un-reduction, 2-D SIMD matrix-multiply backpropagation, and stateful SGD & Adam optimizers across all five runtimes (`use "lang/stdlib/v2/autograd.sdev"` in `#!sdev v2` & Win64 `.exe`, and built-in `ag_*` primitives in Classic v1, `!#ai`, and Python):

```sdev
#!sdev v2
use "lang/stdlib/v2/autograd.sdev"

set _ to ag_reset()
set x to ag_param(tensor_create([2.5], [1]))
set y to ag_mul(ag_add(ag_scale(x, 3.0), ag_const(tensor_create([2.0], [1]))), ag_add(ag_scale(x, 3.0), ag_const(tensor_create([2.0], [1]))))
set _ to ag_backward(y)
say "y=" + tensor_format(ag_value(y)) + " dy/dx=" + tensor_format(ag_grad(x))
```

### Autograd & Optimizer API (22 Functions)

| Function | Signature | Description |
| :--- | :--- | :--- |
| `ag_reset` | `ag_reset()` | Clears the global reverse-mode operation tape for a new forward/backward pass. |
| `ag_param` | `ag_param(tensor)` | Wraps a cloned contiguous tensor as a trainable parameter (`requires_grad = 1`). |
| `ag_const` | `ag_const(tensor)` | Wraps a tensor as a non-trainable constant (`requires_grad = 0`). |
| `ag_value` | `ag_value(node)` | Returns the forward tensor of `node`. |
| `ag_grad` | `ag_grad(node)` | Returns the accumulated gradient tensor of `node`. |
| `ag_zero_grad` | `ag_zero_grad(params)` | Zeros `.grad` for every node in `params`. |
| `ag_add` / `ag_sub` / `ag_mul` | `ag_add(a, b)` | Differentiable elementwise ops with automatic broadcast gradient un-reduction. |
| `ag_scale` | `ag_scale(a, k)` | Differentiable scalar multiply `a * k`. |
| `ag_matmul` | `ag_matmul(a, b)` | Differentiable 2-D matrix multiply (`dA = dOut @ B^T`, `dB = A^T @ dOut`). |
| `ag_relu` / `ag_sigmoid` / `ag_tanh` | `ag_tanh(a)` | Differentiable non-linear activations (`ag_tanh` uses overflow-safe exponential form). |
| `ag_sum` / `ag_mean` | `ag_mean(a)` | Differentiable reductions to `[1]`. |
| `ag_mse` | `ag_mse(pred, target)` | Differentiable mean squared error loss (`[1]`). |
| `ag_softmax_ce` | `ag_softmax_ce(logits, target_ids)` | Numerically stable row-wise `[rows, vocab]` softmax + mean cross-entropy loss. |
| `ag_backward` | `ag_backward(loss_node)` | Seeds `loss_node.grad = 1.0`, runs reverse-mode backprop across the tape, and returns scalar loss. |
| `ag_sgd_step` | `ag_sgd_step(params, lr)` | Updates `p -= lr * p.grad` in place (`BITS 11` op `9` in v2) and zeros gradients. |
| `ag_adam_init` | `ag_adam_init(params)` | Allocates first/second moment buffers (`beta1 = 0.9`, `beta2 = 0.999`, `eps = 1e-8`). |
| `ag_adam_step` | `ag_adam_step(opt, params, lr)` | Bias-corrected Adam parameter update + gradient zeroing; returns step count `t`. |

