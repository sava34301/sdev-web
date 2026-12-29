// ============================================================================
// sdev-vm — Standalone Zero-Host Native SDEV Virtual Machine & Compiler Host
// ("Path A: Our own Node for SDEV")
//
// Zero Node.js, zero V8, zero WebAssembly runtime.
// Embeds the SDEV v2 Seed VM in native x86-64 machine code alongside the
// baked self-hosted SDEV compiler (lang/compiler/driver.sdev), so `.sdev`
// source files and `.sdevc` bytecode containers execute directly on the OS.
// ============================================================================

#define _GNU_SOURCE
#include <ctype.h>
#include <dirent.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <signal.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <time.h>
#include <sys/wait.h>
#include <unistd.h>

#include "driver-embedded.h"
#include "letters-embedded.h"

#define MEM_INIT_CAPACITY (64U * 1024U * 1024U)
#define MEM_MAX_CAPACITY  (1024U * 1024U * 1024U)
#define VAR_BASE     0x10000U
#define CODE_BASE    0x1C000U
#define TEXT_BASE    0x100000U   // the program's own texts while it runs; see seed.wat
#define HANDLER_BASE 0x110000U   // the three stacks and the rests above their limits: see seed.wat
#define STACK_BASE   0x190000U
#define STACK_LIMIT  0x890000U
#define CALL_BASE    0x990000U
#define CALL_LIMIT   0x198E000U
#define HEAP_BASE    0x1990000U
#define DEEP_TEXT    "too many calls inside each other: a function probably calls itself without end"
#define CODE_MAX     (TEXT_BASE - CODE_BASE)
// Cells (operand stack, globals, locals, list items, tome values, closure
// captures) are 8 bytes: 64-bit integers, with string/list/float addresses in
// the low 32 bits — the same layout as seed.wat.

#define TOME_MAGIC   0x7FED10E5
#define CLOS_MAGIC   0x7FC105E5

typedef struct {
  uint8_t *mem;
  uint32_t mem_cap;
  uint32_t fp;
  uint32_t csp;
  uint32_t hp;
  uint32_t hsp;
  uint32_t prog_len;
  uint32_t pool_len;
  uint32_t rng;
  uint32_t task;   // the running task's record, 0 until a program uses tasks
  int exit_code;

  // For compiler mode (capturing driver output stream):
  int is_compiler_mode;
  const char *stdin_src;
  size_t stdin_len;
  int32_t *dumped;
  size_t dumped_len;
  size_t dumped_cap;
  char *compiler_err;

  // For normal execution mode:
  int prog_argc;
  char **prog_argv;

  // For in-process sub-compiler output capture (e.g. Cortex lowering):
  int capture_io;
  char *cap_out;
  size_t cap_out_len;
  size_t cap_out_cap;
  char *cap_err;
  size_t cap_err_len;
  size_t cap_err_cap;
} Vm;

static inline int32_t load_i32(const uint8_t *mem, uint32_t addr) {
  int32_t v;
  memcpy(&v, mem + addr, 4);
  return v;
}

static inline uint32_t load_u32(const uint8_t *mem, uint32_t addr) {
  uint32_t v;
  memcpy(&v, mem + addr, 4);
  return v;
}

static inline uint16_t load_u16(const uint8_t *mem, uint32_t addr) {
  uint16_t v;
  memcpy(&v, mem + addr, 2);
  return v;
}

static inline int16_t load_i16(const uint8_t *mem, uint32_t addr) {
  int16_t v;
  memcpy(&v, mem + addr, 2);
  return v;
}

static inline double load_f64(const uint8_t *mem, uint32_t addr) {
  double v;
  memcpy(&v, mem + addr, 8);
  return v;
}

static inline void store_i32(uint8_t *mem, uint32_t addr, int32_t v) {
  memcpy(mem + addr, &v, 4);
}

static inline void store_f64(uint8_t *mem, uint32_t addr, double v) {
  memcpy(mem + addr, &v, 8);
}

static inline int64_t load_cell(const uint8_t *mem, uint32_t addr) {
  int64_t v;
  memcpy(&v, mem + addr, 8);
  return v;
}

static inline void store_cell(uint8_t *mem, uint32_t addr, int64_t v) {
  memcpy(mem + addr, &v, 8);
}

// An address kept in a cell: its low 32 bits.
static inline uint32_t load_addr(const uint8_t *mem, uint32_t addr) {
  return (uint32_t)(uint64_t)load_cell(mem, addr);
}

static uint32_t vm_alloc_at(Vm *vm, uint32_t n, uint32_t ret) {
  uint32_t aligned = (n + 3U) & ~3U;
  while (ret + aligned > vm->mem_cap) {
    if (vm->mem_cap >= MEM_MAX_CAPACITY) {
      fprintf(stderr, "sdev-vm: out of VM heap memory (1 GiB)\n");
      exit(1);
    }
    uint32_t new_cap = vm->mem_cap * 2U;
    uint8_t *nm = (uint8_t *)realloc(vm->mem, new_cap);
    if (!nm) {
      fprintf(stderr, "sdev-vm: realloc failed\n");
      exit(1);
    }
    memset(nm + vm->mem_cap, 0, new_cap - vm->mem_cap);
    vm->mem = nm;
    vm->mem_cap = new_cap;
  }
  vm->hp = ret + aligned;
  return ret;
}
static uint32_t vm_alloc(Vm *vm, uint32_t n) { return vm_alloc_at(vm, n, (vm->hp + 3U) & ~3U); }
// Room for decimals. They lie 2 behind a multiple of 4 and nothing else does, so that
// the place of one can be told from a text and mostly from a number: see vm_is_f.
static uint32_t vm_alloc_f(Vm *vm, uint32_t n) { return vm_alloc_at(vm, n - 2U, ((vm->hp + 1U) & ~3U) | 2U); }

static uint32_t vm_alloc_str(Vm *vm, const char *bytes, uint32_t n) {
  uint32_t p = vm_alloc(vm, n + 4U);
  store_i32(vm->mem, p, (int32_t)n);
  if (n > 0 && bytes) memcpy(vm->mem + p + 4U, bytes, n);
  return p;
}

static uint32_t vm_box_f(Vm *vm, double x) {
  uint32_t p = vm_alloc_f(vm, 8U);
  store_f64(vm->mem, p, x);
  return p;
}

// BITS 11: calculates with whole lists; runtime.s (sdev_lanes) says what `what` and the job
// mean, and in which order decimals are added. A decimal in a list is the place of its box;
// 0 (a cell nobody filled) reads as 0.0. Gives -1 when a place lies outside of its list.
static double lane_f(Vm *vm, uint32_t cell) {
  uint32_t p = load_u32(vm->mem, cell);
  return p ? load_f64(vm->mem, p) : 0.0;
}
static uint32_t lane_at(Vm *vm, uint32_t job, uint32_t i, uint32_t n) {
  uint32_t list = load_u32(vm->mem, job + 4U + 8U * i), from = load_u32(vm->mem, job + 12U + 8U * i);
  if (list == 0 || (uint64_t)list + 4U > vm->hp || (uint64_t)from + n > load_u32(vm->mem, list)) return 0;
  return list + 4U + 8U * from;
}
// A product rounded on its own: C compilers may join x * y + z into one step (on ARM they do
// so unasked), and that gives other last digits than the other engines.
static double lane_times(double x, double y) { volatile double p = x * y; return p; }
static double lane_two(int op, double x, double y) {
  switch (op) {
    case 1: case 7: return x + y;
    case 2: return x - y;
    case 3: case 8: return x * y;
    case 4: return x / y;
    case 5: return x < y ? x : y;
    default: return x > y ? x : y;
  }
}
static int64_t vm_quot(int64_t a, int64_t b);
static int64_t lane_int(int op, int64_t x, int64_t y) {
  switch (op) {
    case 1: case 7: return (int64_t)((uint64_t)x + (uint64_t)y);
    case 2: return (int64_t)((uint64_t)x - (uint64_t)y);
    case 3: case 8: return (int64_t)((uint64_t)x * (uint64_t)y);
    case 4: return vm_quot(x, y);
    case 5: return x < y ? x : y;
    default: return x > y ? x : y;
  }
}
static int32_t vm_lanes(Vm *vm, uint32_t what, uint32_t job) {
  int whole = (what & 32U) != 0, op = (int)(what & 31U), one = op >= 16;
  if ((uint64_t)job + 68U > vm->hp || load_u32(vm->mem, job) < 8U) return -1;
  uint32_t n = load_u32(vm->mem, job + 4U);
  uint32_t d = lane_at(vm, job, 1, one ? 1U : n), a = 0, b = 0, k = load_u32(vm->mem, job + 60U);
  if (!d || op < 1 || (op > 10 && op < 16) || op > 19 || (int32_t)n < 0) return -1;
  if (op != 10 && !(a = lane_at(vm, job, 3, n))) return -1;
  if ((op <= 6 || op == 9 || op == 17) && !(b = lane_at(vm, job, 5, n))) return -1;
  if (op >= 7 && op <= 10 && (k == 0 || (uint64_t)k + 12U > vm->hp || load_u32(vm->mem, k) < 1U)) return -1;
  if (op >= 18 && n == 0) return -1;
  if (whole) {
    int64_t kk = op >= 7 && op <= 10 ? load_cell(vm->mem, k + 4U) : 0, r = op >= 18 ? load_cell(vm->mem, a) : 0;
    for (uint32_t i = 0; i < n; i++) {
      int64_t x = op == 10 ? kk : load_cell(vm->mem, a + 8U * i), y = b ? load_cell(vm->mem, b + 8U * i) : kk;
      if (op <= 8) store_cell(vm->mem, d + 8U * i, lane_int(op, x, y));
      else if (op == 9) store_cell(vm->mem, d + 8U * i, lane_int(1, x, lane_int(3, y, kk)));
      else if (op == 10) store_cell(vm->mem, d + 8U * i, kk);
      else r = op == 16 ? lane_int(1, r, x) : op == 17 ? lane_int(1, r, lane_int(3, x, y)) : lane_int(op - 13, x, r);
    }
    if (one) store_cell(vm->mem, d, r);
    return 0;
  }
  double kk = op >= 7 && op <= 10 ? lane_f(vm, k + 4U) : 0.0;
  if (!one) {
    uint32_t box = vm_alloc_f(vm, n * 8U); // vm->mem may move here, places do not
    for (uint32_t i = 0; i < n; i++, box += 8U) {
      double x = op == 10 ? kk : lane_f(vm, a + 8U * i), y = b ? lane_f(vm, b + 8U * i) : kk;
      store_f64(vm->mem, box, op <= 8 ? lane_two(op, x, y) : op == 9 ? x + lane_times(y, kk) : kk);
      store_cell(vm->mem, d + 8U * i, (int32_t)box);
    }
    return 0;
  }
  double s[8] = {0}, r;
  uint32_t i = 0, eights = n & ~7U;
  int join = op <= 17 ? 1 : op - 13;
  if (op >= 18 && eights) for (; i < 8U; i++) s[i] = lane_f(vm, a + 8U * i);
  for (; i < eights; i++) {
    double x = lane_f(vm, a + 8U * i);
    if (op == 17) x = lane_times(x, lane_f(vm, b + 8U * i));
    s[i & 7U] = op <= 17 ? s[i & 7U] + x : lane_two(join, x, s[i & 7U]);
  }
  for (int j = 0; j < 4; j++) s[j] = lane_two(join, s[j], s[j + 4]);
  r = lane_two(join, lane_two(join, s[0], s[2]), lane_two(join, s[1], s[3]));
  if (op >= 18 && !eights) { r = lane_f(vm, a); i = 1; }
  for (; i < n; i++) {
    double x = lane_f(vm, a + 8U * i);
    if (op == 17) x = lane_times(x, lane_f(vm, b + 8U * i));
    r = op <= 17 ? r + x : lane_two(join, x, r);
  }
  uint32_t box = vm_box_f(vm, r);
  store_cell(vm->mem, d, (int32_t)box);
  return 0;
}

// BITS 12: paints into a picture; sdev_paint in runtime.s says what `what` and the job mean.
// A cell of a picture holds two pixels, one of the sums (5 and 6) a single one.
// Gives -1 when something lies outside of its list.
static inline uint32_t paint_mix(uint32_t d, uint32_t s, uint32_t a) {
  if (a == 0) return d;
  if (a == 255U) return s | 0xFF000000U;
  uint32_t o = 255U - a, rb = (s & 0xFF00FFU) * a + (d & 0xFF00FFU) * o + 0x800080U, g = (s >> 8 & 255U) * a + (d >> 8 & 255U) * o + 128U;
  rb = (rb + (rb >> 8 & 0xFF00FFU)) >> 8 & 0xFF00FFU;
  g = (g + (g >> 8)) & 0xFF00U;
  return rb | g | 0xFF000000U;
}
static inline uint32_t paint_part(uint32_t a, uint32_t b) { uint32_t t = a * b + 128U; return (t + (t >> 8)) >> 8; }
static int paint_rows(int64_t place, int64_t row, int64_t w, int64_t h, int64_t most) {
  return place >= 0 && row >= 0 && place + (h - 1) * row + w <= most;
}
static int32_t vm_paint(Vm *vm, uint32_t what, uint32_t job) {
  if ((uint64_t)job + 84U > vm->hp || load_u32(vm->mem, job) < 10U || what < 1U || what > 6U) return -1;
  int32_t j[10];
  for (uint32_t i = 0; i < 10U; i++) j[i] = load_i32(vm->mem, job + 4U + 8U * i);
  uint32_t to = (uint32_t)j[0], from = (uint32_t)j[7], colour = (uint32_t)j[5], strength = (uint32_t)j[6] & 255U;
  int64_t w = j[3], h = j[4];
  if (w <= 0 || h <= 0) return 0;
  if (to == 0 || (uint64_t)to + 4U > vm->hp || !paint_rows(j[1], j[2], w, h, (int64_t)load_u32(vm->mem, to) * (what == 6U ? 8 : 2))) return -1;
  if (what != 1U) {
    if (from == 0 || (uint64_t)from + 4U > vm->hp) return -1;
    int64_t most = what == 2U ? (int64_t)vm->hp - from - 4 : (int64_t)load_u32(vm->mem, from) * (what < 5U ? 2 : 1);
    if (!paint_rows(j[8], j[9], w, h, most)) return -1;
  }
  for (int64_t y = 0; y < h; y++) {
    uint8_t *d = vm->mem + to + 4U + ((int64_t)j[1] + y * j[2]) * (what == 6U ? 1 : 4);
    uint8_t *s = vm->mem + from + 4U + ((int64_t)j[8] + y * j[9]) * (what == 2U ? 1 : what < 5U ? 4 : 8);
    int32_t sum = 0;
    for (int64_t x = 0; x < w; x++) {
      uint32_t a = strength, c = colour, p = 0;
      if (what == 2U) a = paint_part(s[x], strength);
      else if (what == 3U || what == 4U) { memcpy(&c, s + 4 * x, 4); a = paint_part(c >> 24, strength); }
      else if (what >= 5U) {
        int32_t v;
        memcpy(&v, s + 8 * x, 4);
        memset(s + 8 * x, 0, 8);
        sum = (int32_t)((uint32_t)sum + (uint32_t)v);
        a = (sum < 0 ? 0U - (uint32_t)sum : (uint32_t)sum) >> 9;
        if (a > 255U) a = 255U;
        if (what == 6U) { d[x] = (uint8_t)a; continue; }
        a = paint_part(a, strength);
      }
      if (what != 4U) { memcpy(&p, d + 4 * x, 4); c = paint_mix(p, c, a); }
      memcpy(d + 4 * x, &c, 4);
    }
  }
  return 0;
}

// The length of the text at p, or -1 when there can be none: compilers compare
// values that may be numbers too. 0 (a missing item) reads as empty.
static int64_t vm_textlen(Vm *vm, uint32_t p) {
  if (p == 0) return 0;
  if (p < TEXT_BASE || ((p & 3U) && p >= HEAP_BASE)) return -1; // what vm_alloc gives lies at a multiple of 4
  uint32_t end = p >= HEAP_BASE ? vm->hp : HANDLER_BASE; // the program's own texts end where the stacks begin
  if ((uint64_t)p + 4U > end) return -1;
  uint32_t n = load_u32(vm->mem, p);
  return n > end - p - 4U ? -1 : (int64_t)n;
}

// The place a cell holds, or 1, where nothing ever lies, when it is a number that no place
// can be: places are 32 bits wide.
static uint32_t vm_place(int64_t v) { return v == (int64_t)(int32_t)v ? (uint32_t)v : 1U; }

static uint32_t vm_i2s(Vm *vm, int64_t v) {
  char buf[32];
  int len = snprintf(buf, sizeof(buf), "%lld", (long long)v);
  return vm_alloc_str(vm, buf, (uint32_t)len);
}

// What an instruction takes for a text may be a number: `upper(v)` with 7 in v.
// Then it is the text that number is written as.
static uint32_t vm_astext(Vm *vm, int64_t v) {
  return vm_textlen(vm, vm_place(v)) < 0 ? vm_i2s(vm, v) : (uint32_t)v;
}

static int vm_streq(Vm *vm, uint32_t a, uint32_t b) {
  if (a == b) return 1;
  int64_t na = vm_textlen(vm, a);
  if (na < 0 || na != vm_textlen(vm, b)) return 0;
  return memcmp(vm->mem + a + 4U, vm->mem + b + 4U, (size_t)na) == 0 ? 1 : 0;
}

// Two cells as `is` compares them: the same number or place, or texts with the same bytes.
static int vm_same(Vm *vm, int64_t a, int64_t b) {
  if (a == b) return 1;
  uint32_t p = vm_place(a);
  return vm_textlen(vm, p) >= 0 && vm_streq(vm, p, vm_place(b));
}

// BITS 13: a + b, where both may be a text or a number: joined when one is a text.
static int vm_is_text(Vm *vm, int64_t v) { return v && vm_textlen(vm, vm_place(v)) >= 0; }
static int64_t vm_plus(Vm *vm, int64_t x, int64_t y) {
  int tx = vm_is_text(vm, x), ty = vm_is_text(vm, y);
  if (!tx && !ty) return (int64_t)((uint64_t)x + (uint64_t)y);
  uint32_t a = tx ? (uint32_t)x : vm_i2s(vm, x), b = ty ? (uint32_t)y : vm_i2s(vm, y);
  uint32_t na = load_u32(vm->mem, a), nb = load_u32(vm->mem, b);
  uint32_t r = vm_alloc_str(vm, NULL, na + nb);
  memcpy(vm->mem + r + 4U, vm->mem + a + 4U, na);
  memcpy(vm->mem + r + 4U + na, vm->mem + b + 4U, nb);
  return (int32_t)r;
}
// Whether v is the place of a decimal: see vm_alloc_f. A whole number can be one too, by
// chance, so this is asked only where a decimal can be.
static int vm_is_f(Vm *vm, int64_t v) {
  uint32_t p = vm_place(v);
  return (p & 3U) == 2U && p >= HEAP_BASE && p <= vm->hp - 8U;
}
static int64_t vm_box_v(Vm *vm, double x) { return (int32_t)vm_box_f(vm, x); }
// Whole numbers: 0 when b is 0, and no trap for the lowest one by -1.
static int64_t vm_quot(int64_t a, int64_t b) { return b == 0 ? 0 : b == -1 ? (int64_t)(0U - (uint64_t)a) : a / b; }
static int64_t vm_left(int64_t a, int64_t b) { return b == 0 || b == -1 ? 0 : a % b; }
static int float_text(double x, char *out);
static uint32_t vm_f2s(Vm *vm, double x) {
  char tmp[40];
  int k = float_text(x, tmp);
  return vm_alloc_str(vm, tmp, (uint32_t)k);
}
// BITS 14 to 27: + - * / < > is, where each side may be a decimal, a whole number or, for
// `+` and `is`, a text; then % min max, abs of a, the sum of the list a, <= and >=.
static int64_t vm_either(Vm *vm, int what, int64_t a, int64_t b) {
  int fa = vm_is_f(vm, a), fb = vm_is_f(vm, b);
  if (fa || fb) {
    int text = vm_is_text(vm, a) || vm_is_text(vm, b);
    if (what == 20 && text) return 0;
    double x = fa ? load_f64(vm->mem, (uint32_t)a) : (double)a, y = fb ? load_f64(vm->mem, (uint32_t)b) : (double)b;
    if (what == 14 && text) return fa ? vm_plus(vm, (int32_t)vm_f2s(vm, x), b) : vm_plus(vm, a, (int32_t)vm_f2s(vm, y));
    switch (what) {
      case 14: return vm_box_v(vm, x + y);
      case 15: return vm_box_v(vm, x - y);
      case 16: return vm_box_v(vm, x * y);
      case 17: return vm_box_v(vm, x / y);
      case 18: return x < y;
      case 19: return x > y;
      case 21: return vm_box_v(vm, fmod(x, y));
      case 22: return vm_box_v(vm, x != x || y != y ? NAN : x < y || (x == y && signbit(x)) ? x : y);
      case 23: return vm_box_v(vm, x != x || y != y ? NAN : x > y || (x == y && signbit(y)) ? x : y);
      case 24: return vm_box_v(vm, fabs(x));
      case 26: return x <= y;
      case 27: return x >= y;
    }
    return x == y;
  }
  switch (what) {
    case 14: return vm_plus(vm, a, b);
    case 15: return (int64_t)((uint64_t)a - (uint64_t)b);
    case 16: return (int64_t)((uint64_t)a * (uint64_t)b);
    case 17: return vm_quot(a, b);
    case 18: return a < b;
    case 19: return a > b;
    case 21: return vm_left(a, b);
    case 22: return a < b ? a : b;
    case 23: return a > b ? a : b;
    case 24: return a < 0 ? (int64_t)(0U - (uint64_t)a) : a;
    case 26: return a <= b;
    case 27: return a >= b;
    case 25: { // a whole number up to the first decimal
      uint32_t at = (uint32_t)a + 4U, n = load_u32(vm->mem, (uint32_t)a), i = 0;
      uint64_t sum = 0;
      for (; i < n && !vm_is_f(vm, load_cell(vm->mem, at + 8U * i)); i++) sum += (uint64_t)load_cell(vm->mem, at + 8U * i);
      if (i == n) return (int64_t)sum;
      double all = (double)(int64_t)sum;
      for (; i < n; i++) {
        int64_t v = load_cell(vm->mem, at + 8U * i);
        all += vm_is_f(vm, v) ? load_f64(vm->mem, (uint32_t)v) : (double)v;
      }
      return vm_box_v(vm, all);
    }
  }
  return vm_same(vm, a, b);
}

static int vm_is_tome(Vm *vm, uint32_t p) {
  if (p < HEAP_BASE || p > vm->hp - 24U) return 0;
  return load_i32(vm->mem, p) == TOME_MAGIC;
}

static uint32_t vm_strhash(Vm *vm, int64_t v) {
  uint32_t s = vm_place(v);
  int64_t n = vm_textlen(vm, s);
  if (n < 0) return (uint32_t)((uint64_t)v ^ (uint64_t)v >> 32) * 16777619U;   // a number as a key
  uint32_t h = 2166136261U;
  const uint8_t *bytes = vm->mem + s + 4U;
  for (int64_t i = 0; i < n; i++) {
    h = (h ^ bytes[i]) * 16777619U;
  }
  return h;
}

static int vm_is_closure(Vm *vm, uint32_t p) {
  if (p < HEAP_BASE || p >= vm->hp) return 0;
  return load_i32(vm->mem, p) == CLOS_MAGIC;
}

static uint32_t vm_tnew(Vm *vm, int32_t cap) {
  if (cap < 4) cap = 4;
  uint32_t bcap = 8U;
  while (bcap < (uint32_t)cap * 2U) bcap <<= 1;
  uint32_t t = vm_alloc(vm, 24U);
  uint32_t bp = vm_alloc(vm, bcap * 4U);
  memset(vm->mem + bp, 0, bcap * 4U);
  store_i32(vm->mem, t, TOME_MAGIC);
  store_i32(vm->mem, t + 4U, 0);
  store_i32(vm->mem, t + 8U, cap);
  store_i32(vm->mem, t + 12U, (int32_t)vm_alloc(vm, (uint32_t)cap * 16U));
  store_i32(vm->mem, t + 16U, (int32_t)bp);
  store_i32(vm->mem, t + 20U, (int32_t)(bcap - 1U));
  return t;
}

static int32_t vm_tfind(Vm *vm, uint32_t t, int64_t k) {
  /* Anything else has no bucket table, and the search below would never end. */
  if (!vm_is_tome(vm, t)) return -1;
  uint32_t e = load_u32(vm->mem, t + 12U);
  uint32_t bp = load_u32(vm->mem, t + 16U);
  uint32_t bmask = load_u32(vm->mem, t + 20U);
  uint32_t slot = vm_strhash(vm, k) & bmask;
  for (;;) {
    int32_t b = load_i32(vm->mem, bp + slot * 4U);
    if (b == 0) return -1;
    int32_t idx = b - 1;
    if (vm_same(vm, load_cell(vm->mem, e + (uint32_t)idx * 16U), k)) return idx;
    slot = (slot + 1U) & bmask;
  }
}

static void vm_tset(Vm *vm, uint32_t t, int64_t k, int64_t v) {
  if (!vm_is_tome(vm, t)) return;
  uint32_t e = load_u32(vm->mem, t + 12U);
  uint32_t bp = load_u32(vm->mem, t + 16U);
  uint32_t bmask = load_u32(vm->mem, t + 20U);
  uint32_t slot = vm_strhash(vm, k) & bmask;
  for (;;) {
    int32_t b = load_i32(vm->mem, bp + slot * 4U);
    if (b == 0) break;
    int32_t idx = b - 1;
    if (vm_same(vm, load_cell(vm->mem, e + (uint32_t)idx * 16U), k)) {
      store_cell(vm->mem, e + (uint32_t)idx * 16U + 8U, v);
      return;
    }
    slot = (slot + 1U) & bmask;
  }
  int32_t n = load_i32(vm->mem, t + 4U);
  int32_t cap = load_i32(vm->mem, t + 8U);
  if (n < cap) {
    store_cell(vm->mem, e + (uint32_t)n * 16U, k);
    store_cell(vm->mem, e + (uint32_t)n * 16U + 8U, v);
    store_i32(vm->mem, bp + slot * 4U, n + 1);
    store_i32(vm->mem, t + 4U, n + 1);
    return;
  }
  uint32_t ne = vm_alloc(vm, (uint32_t)cap * 32U);
  uint32_t nbcap = (bmask + 1U) << 1;
  uint32_t nbmask = nbcap - 1U;
  uint32_t nb = vm_alloc(vm, nbcap * 4U);
  memset(vm->mem + nb, 0, nbcap * 4U);
  memcpy(vm->mem + ne, vm->mem + e, (size_t)n * 16U);
  store_cell(vm->mem, ne + (uint32_t)n * 16U, k);
  store_cell(vm->mem, ne + (uint32_t)n * 16U + 8U, v);
  int32_t new_n = n + 1;
  for (int32_t j = 0; j < new_n; j++) {
    uint32_t s = vm_strhash(vm, load_cell(vm->mem, ne + (uint32_t)j * 16U)) & nbmask;
    while (load_i32(vm->mem, nb + s * 4U) != 0) s = (s + 1U) & nbmask;
    store_i32(vm->mem, nb + s * 4U, j + 1);
  }
  store_i32(vm->mem, t + 4U, new_n);
  store_i32(vm->mem, t + 8U, cap * 2);
  store_i32(vm->mem, t + 12U, (int32_t)ne);
  store_i32(vm->mem, t + 16U, (int32_t)nb);
  store_i32(vm->mem, t + 20U, (int32_t)nbmask);
}

static uint32_t vm_tcollect(Vm *vm, uint32_t t, uint32_t off) {
  int32_t n = load_i32(vm->mem, t + 4U);
  uint32_t e = load_u32(vm->mem, t + 12U);
  uint32_t out = vm_alloc(vm, 4U + (uint32_t)n * 8U);
  store_i32(vm->mem, out, n);
  for (int32_t i = 0; i < n; i++) {
    store_cell(vm->mem, out + 4U + (uint32_t)i * 8U, load_cell(vm->mem, e + (uint32_t)i * 16U + off));
  }
  return out;
}

static uint32_t vm_substr(Vm *vm, uint32_t s, int32_t start, int32_t len) {
  int32_t n = load_i32(vm->mem, s);
  if (start < 0) start = 0;
  if (start > n) start = n;
  if (len < 0) len = 0;
  if (start + len > n) len = n - start;
  if (len == n) return s; // all of it: texts never change, so the same one will do
  uint32_t dst = vm_alloc(vm, (uint32_t)len + 4U);
  store_i32(vm->mem, dst, len);
  if (len > 0) memcpy(vm->mem + dst + 4U, vm->mem + s + 4U + start, (size_t)len);
  return dst;
}

static int32_t vm_find(Vm *vm, uint32_t hay, uint32_t needle) {
  int32_t hn = load_i32(vm->mem, hay);
  int32_t nn = load_i32(vm->mem, needle);
  if (nn == 0) return 0;
  for (int32_t i = 0; i + nn <= hn; i++) {
    if (memcmp(vm->mem + hay + 4U + i, vm->mem + needle + 4U, (size_t)nn) == 0) return i;
  }
  return -1;
}

static uint32_t vm_case_fold(Vm *vm, uint32_t s, int up) {
  int32_t n = load_i32(vm->mem, s);
  uint32_t dst = vm_alloc(vm, (uint32_t)n + 4U);
  store_i32(vm->mem, dst, n);
  for (int32_t i = 0; i < n; ) {
    uint8_t c = vm->mem[s + 4U + i];
    if (c >= 0xC2 && c <= 0xDF && i + 1 < n) {
      uint8_t c2 = vm->mem[s + 5U + i];
      if ((c2 & 0xC0) == 0x80) {
        uint32_t cp = (((uint32_t)(c & 0x1F)) << 6) | (uint32_t)(c2 & 0x3F);
        if (up) {
          if ((cp >= 0xE0 && cp <= 0xF6) || (cp >= 0xF8 && cp <= 0xFE)) cp -= 32;
          else if ((cp >= 0x3B1 && cp <= 0x3C1) || (cp >= 0x3C3 && cp <= 0x3CB)) cp -= 32;
          else if (cp == 0x3C2) cp = 0x3A3;
          else if (cp == 0x3AC) cp = 0x386;
          else if (cp >= 0x3AD && cp <= 0x3AF) cp -= 37;
          else if (cp == 0x3CC) cp = 0x38C;
          else if (cp >= 0x3CD && cp <= 0x3CE) cp -= 63;
          else if (cp >= 0x430 && cp <= 0x44F) cp -= 32;
          else if (cp >= 0x450 && cp <= 0x45F) cp -= 80;
        } else {
          if ((cp >= 0xC0 && cp <= 0xD6) || (cp >= 0xD8 && cp <= 0xDE)) cp += 32;
          else if ((cp >= 0x391 && cp <= 0x3A1) || (cp >= 0x3A3 && cp <= 0x3AB)) cp += 32;
          else if (cp == 0x386) cp = 0x3AC;
          else if (cp >= 0x388 && cp <= 0x38A) cp += 37;
          else if (cp == 0x38C) cp = 0x3CC;
          else if (cp >= 0x38E && cp <= 0x38F) cp += 63;
          else if (cp >= 0x410 && cp <= 0x42F) cp += 32;
          else if (cp >= 0x400 && cp <= 0x40F) cp += 80;
        }
        vm->mem[dst + 4U + i]     = (uint8_t)(0xC0 | (cp >> 6));
        vm->mem[dst + 5U + i]     = (uint8_t)(0x80 | (cp & 0x3F));
        i += 2;
        continue;
      }
    }
    if (up && c >= 'a' && c <= 'z') c -= 32;
    else if (!up && c >= 'A' && c <= 'Z') c += 32;
    vm->mem[dst + 4U + i] = c;
    i++;
  }
  return dst;
}

static int is_space_byte(uint8_t c) {
  return c == 32 || c == 9 || c == 10 || c == 13;
}

static uint32_t vm_trim(Vm *vm, uint32_t s) {
  int32_t n = load_i32(vm->mem, s);
  int32_t a = 0, b = n;
  while (a < b && is_space_byte(vm->mem[s + 4U + a])) a++;
  while (a < b && is_space_byte(vm->mem[s + 3U + b])) b--;
  return vm_substr(vm, s, a, b - a);
}

static uint32_t vm_split(Vm *vm, uint32_t s, uint32_t sep) {
  int32_t n = load_i32(vm->mem, s);
  int32_t sn = load_i32(vm->mem, sep);
  if (sn == 0) {
    uint32_t out = vm_alloc(vm, 4U + (uint32_t)n * 8U);
    store_i32(vm->mem, out, n);
    for (int32_t i = 0; i < n; i++) {
      store_cell(vm->mem, out + 4U + (uint32_t)i * 8U, (int64_t)vm_substr(vm, s, i, 1));
    }
    return out;
  }
  int32_t count = 1;
  for (int32_t i = 0; i + sn <= n;) {
    if (memcmp(vm->mem + s + 4U + i, vm->mem + sep + 4U, (size_t)sn) == 0) {
      count++;
      i += sn;
    } else {
      i++;
    }
  }
  uint32_t out = vm_alloc(vm, 4U + (uint32_t)count * 8U);
  store_i32(vm->mem, out, count);
  int32_t hit = 0, start = 0, i = 0;
  while (1) {
    if (i + sn > n) {
      store_cell(vm->mem, out + 4U + (uint32_t)hit * 8U, (int64_t)vm_substr(vm, s, start, n - start));
      break;
    }
    if (memcmp(vm->mem + s + 4U + i, vm->mem + sep + 4U, (size_t)sn) == 0) {
      store_cell(vm->mem, out + 4U + (uint32_t)hit * 8U, (int64_t)vm_substr(vm, s, start, i - start));
      hit++;
      i += sn;
      start = i;
    } else {
      i++;
    }
  }
  return out;
}

static uint32_t vm_join(Vm *vm, uint32_t list, uint32_t sep) {
  int64_t n = vm_textlen(vm, list); // -1: a number, no list
  int32_t sep_len = load_i32(vm->mem, sep);
  int32_t total = 0;
  for (int32_t i = 0; i < n; i++) {
    uint32_t item = vm_astext(vm, load_cell(vm->mem, list + 4U + (uint32_t)i * 8U));
    total += load_i32(vm->mem, item);
  }
  if (n > 0) total += (int32_t)(n - 1) * sep_len;
  uint32_t dst = vm_alloc(vm, (uint32_t)total + 4U);
  store_i32(vm->mem, dst, total);
  uint32_t p = dst + 4U;
  for (int32_t i = 0; i < n; i++) {
    if (i > 0 && sep_len > 0) {
      memcpy(vm->mem + p, vm->mem + sep + 4U, (size_t)sep_len);
      p += (uint32_t)sep_len;
    }
    uint32_t item = vm_astext(vm, load_cell(vm->mem, list + 4U + (uint32_t)i * 8U));
    int32_t ilen = load_i32(vm->mem, item);
    if (ilen > 0) {
      memcpy(vm->mem + p, vm->mem + item + 4U, (size_t)ilen);
      p += (uint32_t)ilen;
    }
  }
  return dst;
}

static uint32_t vm_replace(Vm *vm, uint32_t s, uint32_t old_s, uint32_t new_s) {
  if (load_i32(vm->mem, old_s) == 0) return s;
  return vm_join(vm, vm_split(vm, s, old_s), new_s);
}

static int64_t vm_s2i(Vm *vm, uint32_t s) {
  int32_t n = load_i32(vm->mem, s);
  int32_t i = 0;
  int sign = 1;
  uint64_t acc = 0;
  while (i < n && is_space_byte(vm->mem[s + 4U + i])) i++;
  if (i < n && vm->mem[s + 4U + i] == '-') {
    sign = -1;
    i++;
  }
  while (i < n) {
    uint8_t c = vm->mem[s + 4U + i];
    if (c < '0' || c > '9') break;
    acc = acc * 10U + (uint64_t)(c - '0');
    i++;
  }
  return (int64_t)(sign < 0 ? 0U - acc : acc);
}

// `num`: the decimal nearest to a text like " -12.5e3", half way to the even one, for any
// number of digits. Whatever follows the number is left alone, and without one it is 0.
// $s2f in seed.wat is the same, and sdev_num in the native runtimes: change them together.
//
// The digits are one whole number in words of 32 bits, times 10^k. Below its lowest word at
// w[118] zeros are taken in, enough for 65 bits to be left after dividing by 10^-k; then the
// top 64 bits are rounded. Where a decimal or the middle between two ends, at most 768 digits
// lie, so digits after 770 only count as "a little more".
static double vm_s2f(Vm *vm, uint32_t s) {
  const uint8_t *p = vm->mem + s + 4U, *stop = p + load_u32(vm->mem, s);
  uint32_t w[200];
  int end = 118, count = 0, k = 0, after = 0, more = 0;
  uint64_t bits = 0, sign = 0;
  while (p < stop && is_space_byte(*p)) p++;
  if (p < stop && (*p == '-' || *p == '+')) sign = (uint64_t)(*p++ == '-') << 63;
  for (; p < stop; p++) {
    uint32_t c = (uint32_t)*p - '0';
    if (*p == '.' && !after) { after = 1; continue; }
    if (c > 9U) break;
    if (count >= 770) { more |= c != 0; k += 1 - after; continue; }
    k -= after;
    if (!count && !c) continue;
    count++;
    uint64_t t = (uint64_t)c << 32;
    for (int i = 118; i < end; i++) { t = (t >> 32) + (uint64_t)w[i] * 10U; w[i] = (uint32_t)t; }
    if (t >> 32) w[end++] = (uint32_t)(t >> 32);
  }
  if (stop - p > 1 && (*p | 32) == 'e') {
    int minus = *++p == '-', e = 0;
    if (minus || *p == '+') p++;
    for (; p < stop && (uint32_t)*p - '0' <= 9U; p++) if (e < 100000000) e = e * 10 + (*p - '0');
    k += minus ? -e : e;
  }
  if (count && count + k > 309) bits = 0x7FFULL << 52;
  else if (count && count + k > -324) {
    int low = 115 - (k < 0 ? (-k * 27) >> 8 : 0);
    memset(w + low, 0, (size_t)(118 - low) * 4U);
    while (k) {
      uint32_t step = 1;
      uint64_t t = 0;
      int down = k < 0;
      for (; k && step < 1000000000U; k += down ? 1 : -1) step *= 10U;
      if (down) {
        for (int i = end - 1; i >= low; i--) {
          t = t << 32 | w[i];
          w[i] = (uint32_t)(t / step);
          t %= step;
        }
        more |= t != 0;
        if (!w[end - 1]) end--;
      } else {
        for (int i = low; i < end; i++) { t = (t >> 32) + (uint64_t)w[i] * step; w[i] = (uint32_t)t; }
        if (t >> 32) w[end++] = (uint32_t)(t >> 32);
      }
    }
    // the top 64 bits, and whether anything is below them
    int z = 0, drop = 11;
    while (!(w[end - 1] << z >> 31)) z++;
    uint64_t rest = (uint64_t)w[end - 3] << z;
    uint64_t top = ((uint64_t)w[end - 1] << 32 | w[end - 2]) << z | rest >> 32;
    more |= (uint32_t)rest != 0;
    for (int i = low; i < end - 3; i++) more |= w[i] != 0;
    int e = 32 * (end - 118) + 1021 - z;
    if (e < 0) { drop -= e; e = 0; }
    if (e > 2045) bits = 0x7FFULL << 52;
    else if (drop <= 64) {
      if (drop < 64) { bits = top >> drop; top <<= 64 - drop; }
      bits += (uint64_t)e << 52;
      if (top > 1ULL << 63 || (top == 1ULL << 63 && (more || (bits & 1U)))) bits++;
    }
  }
  bits |= sign;
  double x;
  memcpy(&x, &bits, 8);
  return x;
}

static int32_t vm_rand_next(Vm *vm) {
  uint32_t x = vm->rng;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  vm->rng = x;
  return (int32_t)(x & 0x7fffffffU);
}

// Forward declaration for recursive compile calls (`sdev:compile:self:...`)
static int compile_with_driver(
  const uint8_t *drv_bc, uint32_t drv_bc_len,
  const uint8_t *drv_pool, uint32_t drv_pool_len,
  const char *src_text, size_t src_len,
  uint8_t **out_bc, uint32_t *out_bc_len,
  uint8_t **out_pool, uint32_t *out_pool_len,
  char **out_err
);

static char *read_disk_file(const char *path, size_t *out_len);
static void vm_init(Vm *vm, const uint8_t *bc, uint32_t bc_len, const uint8_t *pool, uint32_t pool_len);
static void vm_run(Vm *vm);
static void vm_destroy(Vm *vm);

static void vm_append_buf(char **buf, size_t *len, size_t *cap, const char *data, size_t n) {
  if (*len + n + 1 > *cap) {
    size_t next = *cap ? *cap * 2 : 4096;
    while (next < *len + n + 1) next *= 2;
    *buf = (char *)realloc(*buf, next);
    *cap = next;
  }
  if (n > 0) memcpy(*buf + *len, data, n);
  *len += n;
  (*buf)[*len] = '\0';
}

static int find_repo_asset(const char *rel_path, char *out_buf, size_t out_cap) {
  if (access(rel_path, R_OK) == 0) {
    snprintf(out_buf, out_cap, "%s", rel_path);
    return 1;
  }
  char exe_path[4096];
  ssize_t n = readlink("/proc/self/exe", exe_path, sizeof(exe_path) - 1);
  if (n > 0) {
    exe_path[n] = '\0';
    char *slash1 = strrchr(exe_path, '/');
    if (slash1) {
      *slash1 = '\0';
      char *slash2 = strrchr(exe_path, '/');
      if (slash2) {
        *slash2 = '\0';
        int w = snprintf(out_buf, out_cap, "%s/%s", exe_path, rel_path);
        if (w > 0 && (size_t)w < out_cap && access(out_buf, R_OK) == 0) return 1;
      }
    }
  }
  snprintf(out_buf, out_cap, "%s", rel_path);
  return 0;
}

// Cached stage2 / v1 / cortex drivers (lazily compiled on demand)
static uint8_t *g_stage2_bc = NULL, *g_stage2_pool = NULL;
static uint32_t g_stage2_bc_len = 0, g_stage2_pool_len = 0;

static uint8_t *g_v1_bc = NULL, *g_v1_pool = NULL;
static uint32_t g_v1_bc_len = 0, g_v1_pool_len = 0;

static uint8_t *g_v1self_bc = NULL, *g_v1self_pool = NULL;
static uint32_t g_v1self_bc_len = 0, g_v1self_pool_len = 0;

static uint8_t *g_v1self2_bc = NULL, *g_v1self2_pool = NULL;
static uint32_t g_v1self2_bc_len = 0, g_v1self2_pool_len = 0;

static uint8_t *g_cortex_bc = NULL, *g_cortex_pool = NULL;
static uint32_t g_cortex_bc_len = 0, g_cortex_pool_len = 0;

static int ensure_stage2_driver(char **err) {
  if (g_stage2_bc) return 1;
  size_t slen = 0;
  char *src = read_disk_file("lang/compiler/driver.sdev", &slen);
  if (!src) { if (err) *err = strdup("cannot read lang/compiler/driver.sdev"); return 0; }
  int ok = compile_with_driver(
    BAKED_DRIVER_BC, BAKED_DRIVER_BC_LEN,
    BAKED_DRIVER_POOL, BAKED_DRIVER_POOL_LEN,
    src, slen, &g_stage2_bc, &g_stage2_bc_len, &g_stage2_pool, &g_stage2_pool_len, err
  );
  free(src);
  return ok;
}

static int ensure_v1_driver(char **err) {
  if (g_v1_bc) return 1;
  size_t slen = 0;
  char *src = read_disk_file("lang/compiler/v1_driver.sdev", &slen);
  if (!src) { if (err) *err = strdup("cannot read lang/compiler/v1_driver.sdev"); return 0; }
  int ok = compile_with_driver(
    BAKED_DRIVER_BC, BAKED_DRIVER_BC_LEN,
    BAKED_DRIVER_POOL, BAKED_DRIVER_POOL_LEN,
    src, slen, &g_v1_bc, &g_v1_bc_len, &g_v1_pool, &g_v1_pool_len, err
  );
  free(src);
  return ok;
}

static int ensure_v1_self_driver(char **err) {
  if (g_v1self_bc) return 1;
  if (!ensure_v1_driver(err)) return 0;
  size_t slen = 0;
  char *src = read_disk_file("lang/compiler/v1_self.sdev", &slen);
  if (!src) { if (err) *err = strdup("cannot read lang/compiler/v1_self.sdev"); return 0; }
  int ok = compile_with_driver(
    g_v1_bc, g_v1_bc_len,
    g_v1_pool, g_v1_pool_len,
    src, slen, &g_v1self_bc, &g_v1self_bc_len, &g_v1self_pool, &g_v1self_pool_len, err
  );
  free(src);
  return ok;
}

static int ensure_v1_self_stage2_driver(char **err) {
  if (g_v1self2_bc) return 1;
  if (!ensure_v1_self_driver(err)) return 0;
  char path[4096];
  find_repo_asset("lang/compiler/v1_self.sdev", path, sizeof(path));
  size_t slen = 0;
  char *src = read_disk_file(path, &slen);
  if (!src) { if (err) *err = strdup("cannot read lang/compiler/v1_self.sdev"); return 0; }
  int ok = compile_with_driver(
    g_v1self_bc, g_v1self_bc_len,
    g_v1self_pool, g_v1self_pool_len,
    src, slen, &g_v1self2_bc, &g_v1self2_bc_len, &g_v1self2_pool, &g_v1self2_pool_len, err
  );
  free(src);
  return ok;
}

static int ensure_cortex_compiler(char **err) {
  if (g_cortex_bc) return 1;
  char seed_path[4096];
  find_repo_asset("lang/cortex/compiler/cortexc.v2.sdev", seed_path, sizeof(seed_path));
  size_t slen = 0;
  char *src = read_disk_file(seed_path, &slen);
  if (!src) {
    if (err) *err = strdup("cannot read lang/cortex/compiler/cortexc.v2.sdev");
    return 0;
  }
  int ok = compile_with_driver(
    BAKED_DRIVER_BC, BAKED_DRIVER_BC_LEN,
    BAKED_DRIVER_POOL, BAKED_DRIVER_POOL_LEN,
    src, slen, &g_cortex_bc, &g_cortex_bc_len, &g_cortex_pool, &g_cortex_pool_len, err
  );
  free(src);
  return ok;
}

static int has_cortex_shebang(const char *src, size_t slen) {
  size_t off = 0;
  if (slen >= 3 && (unsigned char)src[0] == 0xEF && (unsigned char)src[1] == 0xBB && (unsigned char)src[2] == 0xBF) {
    off = 3;
  }
  while (off < slen && (src[off] == ' ' || src[off] == '\t')) off++;
  if (slen - off < 13) return 0;
  if (strncmp(src + off, "#!sdev cortex", 13) != 0) return 0;
  if (slen - off == 13) return 1;
  char next = src[off + 13];
  return next == '\n' || next == '\r' || next == ' ' || next == '\t';
}

static void find_cortex_project_root(const char *script_path, char *out_root, size_t out_cap) {
  char abs_buf[4096];
  const char *resolved = realpath(script_path, abs_buf);
  char dir[4096];
  snprintf(dir, sizeof(dir), "%s", resolved ? resolved : script_path);
  char *slash = strrchr(dir, '/');
  if (slash) {
    if (slash == dir) slash[1] = '\0';
    else *slash = '\0';
  } else {
    snprintf(dir, sizeof(dir), ".");
  }
  char fallback[4096];
  snprintf(fallback, sizeof(fallback), "%s", dir);
  for (;;) {
    char cand[4200];
    snprintf(cand, sizeof(cand), "%s/cortex.json", strcmp(dir, "/") == 0 ? "" : dir);
    if (access(cand, R_OK) == 0) {
      snprintf(out_root, out_cap, "%s", dir);
      return;
    }
    if (strcmp(dir, "/") == 0 || strcmp(dir, ".") == 0) break;
    char *up = strrchr(dir, '/');
    if (!up) break;
    if (up == dir) dir[1] = '\0';
    else *up = '\0';
  }
  snprintf(out_root, out_cap, "%s", fallback);
}

static int lower_cortex_file(const char *script_path, char **out_v2, size_t *out_v2_len, char **out_err) {
  if (!ensure_cortex_compiler(out_err)) return 0;
  Vm vm;
  vm_init(&vm, g_cortex_bc, g_cortex_bc_len, g_cortex_pool, g_cortex_pool_len);
  vm.capture_io = 1;
  char *cargv[2];
  cargv[0] = (char *)"lower";
  cargv[1] = (char *)script_path;
  vm.prog_argc = 2;
  vm.prog_argv = cargv;
  vm_run(&vm);
  if (vm.exit_code != 0 || vm.cap_out_len == 0) {
    if (out_err) {
      if (vm.cap_err && vm.cap_err_len > 0) {
        while (vm.cap_err_len > 0 && (vm.cap_err[vm.cap_err_len - 1] == '\n' || vm.cap_err[vm.cap_err_len - 1] == '\r')) {
          vm.cap_err[--vm.cap_err_len] = '\0';
        }
        *out_err = strdup(vm.cap_err);
      } else {
        *out_err = strdup("Cortex compilation failed");
      }
    }
    vm_destroy(&vm);
    return 0;
  }
  if (vm.cap_err && vm.cap_err_len > 0) {
    fwrite(vm.cap_err, 1, vm.cap_err_len, stderr);
  }
  *out_v2 = vm.cap_out;
  *out_v2_len = vm.cap_out_len;
  vm.cap_out = NULL;
  vm.cap_out_len = 0;
  vm.cap_out_cap = 0;
  vm_destroy(&vm);
  return 1;
}

static int compile_cortex_file(
  const char *script_path,
  uint8_t **out_bc, uint32_t *out_bc_len,
  uint8_t **out_pool, uint32_t *out_pool_len,
  char **out_err
) {
  char *v2_src = NULL;
  size_t v2_len = 0;
  if (!lower_cortex_file(script_path, &v2_src, &v2_len, out_err)) return 0;
  int ok = compile_with_driver(
    BAKED_DRIVER_BC, BAKED_DRIVER_BC_LEN,
    BAKED_DRIVER_POOL, BAKED_DRIVER_POOL_LEN,
    v2_src, v2_len, out_bc, out_bc_len, out_pool, out_pool_len, out_err
  );
  free(v2_src);
  return ok;
}

static char *read_disk_file(const char *path, size_t *out_len) {
  FILE *f = fopen(path, "rb");
  if (!f) {
    if (out_len) *out_len = 0;
    return NULL;
  }
  // Files of the system (/proc/…) say that they are empty, so this reads until the end.
  size_t cap = 65536, len = 0, n;
  if (!fseek(f, 0, SEEK_END)) {
    long size = ftell(f);
    if (size > 0) cap = (size_t)size + 1;
    fseek(f, 0, SEEK_SET);
  }
  char *buf = (char *)malloc(cap + 1);
  while (buf && (n = fread(buf + len, 1, cap - len, f)) > 0) {
    len += n;
    if (len == cap) { cap *= 2; buf = (char *)realloc(buf, cap + 1); }
  }
  fclose(f);
  if (!buf) return NULL;
  buf[len] = '\0';
  if (out_len) *out_len = len;
  return buf;
}

static char *bytes_to_hex(const uint8_t *b, uint32_t len) {
  static const char *H = "0123456789abcdef";
  char *out = (char *)malloc((size_t)len * 2 + 1);
  for (uint32_t i = 0; i < len; i++) {
    out[i * 2]     = H[(b[i] >> 4) & 0xf];
    out[i * 2 + 1] = H[b[i] & 0xf];
  }
  out[len * 2] = '\0';
  return out;
}

// ---- the network ("sdev:net:…") ----
// The same letters and answers as src/lang-bridge/net-host.mjs, without secure
// connections. `net_wanted` are the connections the program found not ready.
static struct pollfd net_wanted[1024];
static int net_nwanted = 0;

static void net_want(int fd, short events) {
  for (int i = 0; i < net_nwanted; i++) {
    if (net_wanted[i].fd == fd && net_wanted[i].events == events) return;
  }
  if (net_nwanted < 1024) {
    net_wanted[net_nwanted].fd = fd;
    net_wanted[net_nwanted].events = events;
    net_wanted[net_nwanted++].revents = 0;
  }
}

static void net_unwant(int fd, short events) {
  for (int i = 0; i < net_nwanted; i++) {
    if (net_wanted[i].fd == fd && (!events || net_wanted[i].events == events)) net_wanted[i--] = net_wanted[--net_nwanted];
  }
}

static uint32_t net_say(Vm *vm, char tag, long n) {
  char b[32];
  int k = snprintf(b, sizeof b, "%c%ld", tag, n);
  return vm_alloc_str(vm, b, (uint32_t)k);
}

static uint32_t net_words(Vm *vm, const char *a, const char *b) {
  char t[400];
  int k = snprintf(t, sizeof t, "!%s%s", a, b);
  return vm_alloc_str(vm, t, (uint32_t)(k < (int)sizeof t ? k : (int)sizeof t - 1));
}

static uint32_t net_request(Vm *vm, const char *req, uint32_t len) {
  uint32_t at = 1;
  long num[2] = { 0, 0 };
  int numbers = strchr("clmrsw", req[0]) ? 2 : 1;
  for (int i = 0; i < numbers; i++) {
    long sign = 1;
    if (at < len && req[at] == '-') { sign = -1; at++; }
    while (at < len && req[at] >= '0' && req[at] <= '9') num[i] = num[i] * 10 + (req[at++] - '0');
    num[i] *= sign;
    if (at < len && req[at] == ' ') at++;
  }
  int fd = (int)num[0];
  const char *rest = req + at;
  uint32_t nrest = len - at;
  switch (req[0]) {
    case 'k': signal(SIGPIPE, SIG_IGN); return vm_alloc_str(vm, "h", 1);
    case 'n': {
      static time_t first = 0;
      struct timespec ts;
      clock_gettime(CLOCK_MONOTONIC, &ts);
      if (!first) first = ts.tv_sec;
      char b[32];
      int k = snprintf(b, sizeof b, "%ld", (long)(ts.tv_sec - first) * 1000 + ts.tv_nsec / 1000000);
      return vm_alloc_str(vm, b, (uint32_t)k);
    }
    case 'c':
    case 'l': {
      char host[256], port[16];
      if (req[0] == 'c' && num[1]) return net_words(vm, "sdev-vm cannot make secure connections yet — use `sdev run`", "");
      if (nrest >= sizeof host) return net_words(vm, "there is no computer with such a long name", "");
      memcpy(host, rest, nrest);
      host[nrest] = '\0';
      if (req[0] == 'c' && host[0] == '/') { // a screen: a socket with a name instead of an address
        struct sockaddr_un place;
        if (nrest >= sizeof place.sun_path) return net_words(vm, "this path is too long", "");
        memset(&place, 0, sizeof place);
        place.sun_family = AF_UNIX;
        memcpy(place.sun_path, host, nrest);
        int u = socket(AF_UNIX, SOCK_STREAM, 0);
        if (u < 0) return net_say(vm, '!', errno);
        fcntl(u, F_SETFD, FD_CLOEXEC);
        if (connect(u, (struct sockaddr *)&place, sizeof place)) { int e = errno; close(u); return net_say(vm, '!', e); }
        fcntl(u, F_SETFL, O_NONBLOCK);
        return net_say(vm, '=', u);
      }
      snprintf(port, sizeof port, "%ld", num[0]);
      struct addrinfo hints, *ai = NULL;
      memset(&hints, 0, sizeof hints);
      hints.ai_family = AF_INET;
      hints.ai_socktype = SOCK_STREAM;
      if (getaddrinfo(host, port, &hints, &ai) || !ai) return net_words(vm, "there is no computer called ", host);
      int s = socket(AF_INET, SOCK_STREAM, 0);
      if (s < 0) { freeaddrinfo(ai); return net_say(vm, '!', errno); }
      fcntl(s, F_SETFL, O_NONBLOCK);
      fcntl(s, F_SETFD, FD_CLOEXEC);
      int yes = 1, bad;
      setsockopt(s, IPPROTO_TCP, TCP_NODELAY, &yes, sizeof yes); // whoever is let in gets it from the door
      if (req[0] == 'l') {
        setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof yes);
        bad = bind(s, ai->ai_addr, ai->ai_addrlen);
        if (!bad) bad = listen(s, 128);
      } else {
        bad = connect(s, ai->ai_addr, ai->ai_addrlen);
        if (bad && errno == EINPROGRESS) bad = 0;
      }
      int why = errno;
      freeaddrinfo(ai);
      if (bad) { close(s); return net_say(vm, '!', why); }
      return net_say(vm, '=', s);
    }
    case 'o': {
      struct pollfd p = { fd, POLLOUT, 0 };
      net_unwant(fd, POLLOUT);
      if (poll(&p, 1, 0) == 0) { net_want(fd, POLLOUT); return vm_alloc_str(vm, "", 0); }
      int why = 0;
      socklen_t n = sizeof why;
      getsockopt(fd, SOL_SOCKET, SO_ERROR, &why, &n);
      return why ? net_say(vm, '!', why) : net_say(vm, '=', 0);
    }
    case 'p': {
      struct sockaddr_in sa;
      socklen_t n = sizeof sa;
      if (getsockname(fd, (struct sockaddr *)&sa, &n)) return net_say(vm, '=', 0);
      return net_say(vm, '=', ntohs(sa.sin_port));
    }
    case 'a': {
      net_unwant(fd, POLLIN);
      int s = accept(fd, NULL, NULL);
      if (s >= 0) {
        fcntl(s, F_SETFL, O_NONBLOCK);
        fcntl(s, F_SETFD, FD_CLOEXEC);
        return net_say(vm, '=', s);
      }
      if (errno == EAGAIN || errno == EINTR || errno == ECONNABORTED) { net_want(fd, POLLIN); return vm_alloc_str(vm, "", 0); }
      return net_say(vm, '!', errno);
    }
    case 'r': {
      static char buf[65537];
      size_t most = num[1] > 0 && num[1] < 65536 ? (size_t)num[1] : 65536;
      net_unwant(fd, POLLIN);
      ssize_t n = recv(fd, buf + 1, most, 0);
      if (n > 0) { buf[0] = '+'; return vm_alloc_str(vm, buf, (uint32_t)n + 1); }
      if (n == 0) return vm_alloc_str(vm, ".", 1);
      if (errno == EAGAIN || errno == EINTR) { net_want(fd, POLLIN); return vm_alloc_str(vm, "", 0); }
      return net_say(vm, '!', errno);
    }
    case 's': {
      net_unwant(fd, POLLOUT);
      ssize_t n = send(fd, rest, nrest, 0);
      if (n >= 0) return net_say(vm, '=', (long)n);
      if (errno == EAGAIN || errno == EINTR) { net_want(fd, POLLOUT); return vm_alloc_str(vm, "", 0); }
      return net_say(vm, '!', errno);
    }
    case 'm': { // straight from the program's memory: an address, then how many bytes
      uint64_t from = (uint64_t)num[1], many = strtoull(rest, NULL, 10);
      if (num[1] < 0 || from + many > vm->hp) return net_say(vm, '!', EINVAL);
      net_unwant(fd, POLLOUT);
      ssize_t n = send(fd, vm->mem + from, (size_t)many, 0);
      if (n >= 0) return net_say(vm, '=', (long)n);
      if (errno == EAGAIN || errno == EINTR) { net_want(fd, POLLOUT); return vm_alloc_str(vm, "", 0); }
      return net_say(vm, '!', errno);
    }
    case 'h': shutdown(fd, SHUT_RDWR); return vm_alloc_str(vm, "", 0);
    case 'x': net_unwant(fd, 0); close(fd); return vm_alloc_str(vm, "", 0);
    case 'w': poll(net_wanted, num[1] ? (nfds_t)net_nwanted : 0, (int)num[0]); return vm_alloc_str(vm, "", 0);
    default: return vm_alloc_str(vm, "", 0);
  }
}

static uint32_t host_read_file(Vm *vm, const char *path_raw, uint32_t path_len) {
  if (path_len > 9 && memcmp(path_raw, "sdev:net:", 9) == 0) {
    // the answer may move the memory the request is in
    char *req = (char *)malloc((size_t)path_len - 8);
    memcpy(req, path_raw + 9, path_len - 9);
    req[path_len - 9] = '\0';
    uint32_t res = net_request(vm, req, path_len - 9);
    free(req);
    return res;
  }
  char *path = (char *)malloc((size_t)path_len + 1);
  memcpy(path, path_raw, path_len);
  path[path_len] = '\0';

  // seconds since 1970 began
  if (strcmp(path, "sdev:time") == 0) {
    free(path);
    char buf[32];
    int n = snprintf(buf, sizeof buf, "%lld", (long long)time(NULL));
    return vm_alloc_str(vm, buf, (uint32_t)n);
  }

  // the letters of lang/stdlib/v2/picture.sdev
  if (strncmp(path, "sdev:letters:", 13) == 0) {
    char which = path[13];
    free(path);
    const char *t = which >= '0' && which <= '2' ? LETTERS[which - '0'] : "";
    return vm_alloc_str(vm, t, (uint32_t)strlen(t));
  }

  // random bytes for keys (lang/stdlib/v2/crypt.sdev): all of them or none
  if (strncmp(path, "sdev:random:", 12) == 0) {
    long n = strtol(path + 12, NULL, 10);
    free(path);
    if (n < 1 || n > 65536) return vm_alloc_str(vm, "", 0);
    unsigned char *room = (unsigned char *)malloc((size_t)n);
    size_t have = 0;
    int fd = open("/dev/urandom", O_RDONLY | O_CLOEXEC);
    while (fd >= 0 && have < (size_t)n) {
      ssize_t got = read(fd, room + have, (size_t)n - have);
      if (got < 0 && errno == EINTR) continue;
      if (got <= 0) break;
      have += (size_t)got;
    }
    if (fd >= 0) close(fd);
    uint32_t res = vm_alloc_str(vm, (const char *)room, have == (size_t)n ? (uint32_t)n : 0);
    free(room);
    return res;
  }

  if (vm->is_compiler_mode && strcmp(path, "<stdin>") == 0) {
    free(path);
    return vm_alloc_str(vm, vm->stdin_src, (uint32_t)vm->stdin_len);
  }

  if (strcmp(path, "sdev:cwd") == 0) {
    free(path);
    char buf[4096];
    if (!getcwd(buf, sizeof buf)) buf[0] = '\0';
    return vm_alloc_str(vm, buf, (uint32_t)strlen(buf));
  }

  if (strcmp(path, "sdev:args") == 0) {
    free(path);
    size_t total = 0;
    for (int i = 0; i < vm->prog_argc; i++) {
      total += strlen(vm->prog_argv[i]) + (i > 0 ? 1 : 0);
    }
    char *joined = (char *)malloc(total + 1);
    joined[0] = '\0';
    for (int i = 0; i < vm->prog_argc; i++) {
      if (i > 0) strcat(joined, "\n");
      strcat(joined, vm->prog_argv[i]);
    }
    uint32_t res = vm_alloc_str(vm, joined, (uint32_t)total);
    free(joined);
    return res;
  }

  if (strcmp(path, "sdev:driver:baked") == 0 || strcmp(path, "sdev:driver:fresh") == 0) {
    free(path);
    char *bh = bytes_to_hex(BAKED_DRIVER_BC, BAKED_DRIVER_BC_LEN);
    char *ph = bytes_to_hex(BAKED_DRIVER_POOL, BAKED_DRIVER_POOL_LEN);
    size_t len = strlen(bh) + 1 + strlen(ph);
    char *comb = (char *)malloc(len + 1);
    snprintf(comb, len + 1, "%s %s", bh, ph);
    uint32_t res = vm_alloc_str(vm, comb, (uint32_t)len);
    free(bh);
    free(ph);
    free(comb);
    return res;
  }

  if (strcmp(path, "sdev:driver:v1") == 0 ||
      strcmp(path, "sdev:driver:v1-self") == 0 ||
      strcmp(path, "sdev:driver:v1-self-stage2") == 0 ||
      strcmp(path, "sdev:driver:cortex") == 0) {
    char *err = NULL;
    int ok = 0;
    const uint8_t *dbc = NULL, *dpool = NULL;
    uint32_t dbcl = 0, dpl = 0;
    if (strcmp(path, "sdev:driver:v1") == 0) {
      ok = ensure_v1_driver(&err);
      dbc = g_v1_bc; dbcl = g_v1_bc_len; dpool = g_v1_pool; dpl = g_v1_pool_len;
    } else if (strcmp(path, "sdev:driver:v1-self") == 0) {
      ok = ensure_v1_self_driver(&err);
      dbc = g_v1self_bc; dbcl = g_v1self_bc_len; dpool = g_v1self_pool; dpl = g_v1self_pool_len;
    } else if (strcmp(path, "sdev:driver:cortex") == 0) {
      ok = ensure_cortex_compiler(&err);
      dbc = g_cortex_bc; dbcl = g_cortex_bc_len; dpool = g_cortex_pool; dpl = g_cortex_pool_len;
    } else {
      ok = ensure_v1_self_stage2_driver(&err);
      dbc = g_v1self2_bc; dbcl = g_v1self2_bc_len; dpool = g_v1self2_pool; dpl = g_v1self2_pool_len;
    }
    free(path);
    if (!ok) {
      char buf[512];
      snprintf(buf, sizeof(buf), "error %s", err ? err : "v1 driver build failed");
      free(err);
      return vm_alloc_str(vm, buf, (uint32_t)strlen(buf));
    }
    char *bh = bytes_to_hex(dbc, dbcl);
    char *ph = bytes_to_hex(dpool, dpl);
    size_t len = strlen(bh) + 1 + strlen(ph);
    char *comb = (char *)malloc(len + 1);
    snprintf(comb, len + 1, "%s %s", bh, ph);
    uint32_t res = vm_alloc_str(vm, comb, (uint32_t)len);
    free(bh);
    free(ph);
    free(comb);
    return res;
  }

  if (strncmp(path, "sdev:lower:cortex:", 18) == 0) {
    const char *target_path = path + 18;
    char *v2_src = NULL;
    size_t v2_len = 0;
    char *err = NULL;
    int ok = lower_cortex_file(target_path, &v2_src, &v2_len, &err);
    free(path);
    if (!ok) {
      size_t elen = err ? strlen(err) : 14;
      char *buf = (char *)malloc(elen + 16);
      int n = snprintf(buf, elen + 16, "error %s", err ? err : "lower failed");
      free(err);
      uint32_t res = vm_alloc_str(vm, buf, (uint32_t)n);
      free(buf);
      return res;
    }
    uint32_t res = vm_alloc_str(vm, v2_src, (uint32_t)v2_len);
    free(v2_src);
    return res;
  }

  if (strncmp(path, "sdev:compile:", 13) == 0) {
    const char *rest = path + 13;
    const char *colon = strchr(rest, ':');
    if (colon) {
      size_t mode_len = (size_t)(colon - rest);
      char mode[32];
      if (mode_len >= sizeof(mode)) mode_len = sizeof(mode) - 1;
      memcpy(mode, rest, mode_len);
      mode[mode_len] = '\0';
      const char *target_path = colon + 1;
      size_t slen = 0;
      char *src = read_disk_file(target_path, &slen);
      if (!src) {
        free(path);
        const char *err = "error file not found";
        return vm_alloc_str(vm, err, (uint32_t)strlen(err));
      }
      uint8_t *bc = NULL, *pool = NULL;
      uint32_t bc_len = 0, pool_len = 0;
      char *err = NULL;
      int ok = 0;
      if (strcmp(mode, "cortex") == 0 || (strcmp(mode, "self") == 0 && has_cortex_shebang(src, slen))) {
        ok = compile_cortex_file(target_path, &bc, &bc_len, &pool, &pool_len, &err);
      } else {
        const uint8_t *dbc = BAKED_DRIVER_BC;
        uint32_t dbcl = BAKED_DRIVER_BC_LEN;
        const uint8_t *dpool = BAKED_DRIVER_POOL;
        uint32_t dpl = BAKED_DRIVER_POOL_LEN;
        int drv_ok = 1;
        if (strcmp(mode, "stage2") == 0) {
          drv_ok = ensure_stage2_driver(&err);
          dbc = g_stage2_bc; dbcl = g_stage2_bc_len; dpool = g_stage2_pool; dpl = g_stage2_pool_len;
        } else if (strcmp(mode, "v1") == 0) {
          drv_ok = ensure_v1_driver(&err);
          dbc = g_v1_bc; dbcl = g_v1_bc_len; dpool = g_v1_pool; dpl = g_v1_pool_len;
        } else if (strcmp(mode, "v1-self") == 0) {
          drv_ok = ensure_v1_self_driver(&err);
          dbc = g_v1self_bc; dbcl = g_v1self_bc_len; dpool = g_v1self_pool; dpl = g_v1self_pool_len;
        } else if (strcmp(mode, "v1-self-stage2") == 0) {
          drv_ok = ensure_v1_self_stage2_driver(&err);
          dbc = g_v1self2_bc; dbcl = g_v1self2_bc_len; dpool = g_v1self2_pool; dpl = g_v1self2_pool_len;
        }
        ok = drv_ok ? compile_with_driver(
          dbc, dbcl, dpool, dpl,
          src, slen, &bc, &bc_len, &pool, &pool_len, &err
        ) : 0;
      }
      free(src);
      free(path);
      if (!ok) {
        size_t elen = err ? strlen(err) : 16;
        char *buf = (char *)malloc(elen + 16);
        int n = snprintf(buf, elen + 16, "error %s", err ? err : "compile failed");
        free(err);
        uint32_t res = vm_alloc_str(vm, buf, (uint32_t)n);
        free(buf);
        return res;
      }
      char *bh = bytes_to_hex(bc, bc_len);
      char *ph = bytes_to_hex(pool, pool_len);
      size_t len = strlen(bh) + 1 + strlen(ph);
      char *comb = (char *)malloc(len + 1);
      snprintf(comb, len + 1, "%s %s", bh, ph);
      uint32_t res = vm_alloc_str(vm, comb, (uint32_t)len);
      free(bh);
      free(ph);
      free(comb);
      free(bc);
      free(pool);
      return res;
    }
  }

  if (strncmp(path, "sdev:ls:", 8) == 0) {
    const char *dir_path = path + 8;
    DIR *d = opendir(dir_path);
    if (!d) {
      free(path);
      return vm_alloc_str(vm, "", 0);
    }
    size_t cap = 4096, len = 0;
    char *buf = (char *)malloc(cap);
    buf[0] = '\0';
    struct dirent *de;
    while ((de = readdir(d)) != NULL) {
      if (strcmp(de->d_name, ".") == 0 || strcmp(de->d_name, "..") == 0) continue;
      size_t nl = strlen(de->d_name);
      if (len + nl + 2 > cap) {
        cap *= 2;
        buf = (char *)realloc(buf, cap);
      }
      if (len > 0) buf[len++] = '\n';
      memcpy(buf + len, de->d_name, nl);
      len += nl;
      buf[len] = '\0';
    }
    closedir(d);
    free(path);
    uint32_t res = vm_alloc_str(vm, buf, (uint32_t)len);
    free(buf);
    return res;
  }

  // "sdev:run:<dir>\n<program>": run a v2 program text in <dir> with this
  // same VM, stdio inherited, and answer its exit code.
  if (strncmp(path, "sdev:run:", 9) == 0) {
    const char *spec = path + 9;
    const char *nl = strchr(spec, '\n');
    char dir[4096];
    dir[0] = '\0';
    const char *prog = spec;
    if (nl) {
      size_t dl = (size_t)(nl - spec);
      if (dl >= sizeof dir) dl = sizeof dir - 1;
      memcpy(dir, spec, dl);
      dir[dl] = '\0';
      prog = nl + 1;
    }
    char tmpl[] = "/tmp/sdev-run-XXXXXX.sdev";
    int code = 1;
    int fd = mkstemps(tmpl, 5);
    if (fd >= 0) {
      size_t left = strlen(prog);
      const char *at = prog;
      int ok = 1;
      while (left > 0) {
        ssize_t w = write(fd, at, left);
        if (w <= 0) { ok = 0; break; }
        at += w;
        left -= (size_t)w;
      }
      close(fd);
      if (ok) {
        fflush(stdout);
        fflush(stderr);
        pid_t pid = fork();
        if (pid == 0) {
          if (dir[0] && chdir(dir) != 0) _exit(1);
          execl("/proc/self/exe", "sdev-vm", tmpl, (char *)NULL);
          _exit(127);
        }
        int st = 0;
        if (pid > 0 && waitpid(pid, &st, 0) == pid && WIFEXITED(st)) code = WEXITSTATUS(st);
      }
      unlink(tmpl);
    }
    free(path);
    char buf[16];
    int blen = snprintf(buf, sizeof buf, "%d", code);
    return vm_alloc_str(vm, buf, (uint32_t)blen);
  }

  if (strncmp(path, "sdev:exec:", 10) == 0) {
    const char *cmd = path + 10;
    size_t cmd_len = strlen(cmd);
    char *full_cmd = (char *)malloc(cmd_len + 16);
    snprintf(full_cmd, cmd_len + 16, "(%s) 2>&1", cmd);
    FILE *p = popen(full_cmd, "r");
    free(full_cmd);
    free(path);
    if (!p) {
      const char *fail = "1\n";
      return vm_alloc_str(vm, fail, 2);
    }
    size_t cap = 65536, len = 0;
    char *out = (char *)malloc(cap);
    size_t n;
    while ((n = fread(out + len, 1, cap - len - 1, p)) > 0) {
      len += n;
      if (cap - len < 4096) {
        cap *= 2;
        out = (char *)realloc(out, cap);
      }
    }
    out[len] = '\0';
    int st = pclose(p);
    int code = WIFEXITED(st) ? WEXITSTATUS(st) : 1;
    char prefix[32];
    int plen = snprintf(prefix, sizeof(prefix), "%d\n", code);
    char *final_buf = (char *)malloc((size_t)plen + len + 1);
    memcpy(final_buf, prefix, (size_t)plen);
    memcpy(final_buf + plen, out, len);
    uint32_t res = vm_alloc_str(vm, final_buf, (uint32_t)((size_t)plen + len));
    free(out);
    free(final_buf);
    return res;
  }

  if (strncmp(path, "sdev:", 5) == 0) {
    free(path);
    return vm_alloc_str(vm, "", 0);
  }

  size_t flen = 0;
  char *data = read_disk_file(path, &flen);
  free(path);
  if (!data) return vm_alloc_str(vm, "", 0);
  uint32_t res = vm_alloc_str(vm, data, (uint32_t)flen);
  free(data);
  return res;
}

static int32_t host_write_file(Vm *vm, const char *p_raw, uint32_t p_len, const char *d_raw, uint32_t d_len) {
  if (vm->is_compiler_mode) return -1;
  char *path = (char *)malloc((size_t)p_len + 1);
  memcpy(path, p_raw, p_len);
  path[p_len] = '\0';

  if (strncmp(path, "sdev:exit:", 10) == 0) {
    vm->exit_code = atoi(path + 10);
    free(path);
    return 0;
  }
  if (strcmp(path, "sdev:err") == 0) {
    if (vm->capture_io) {
      vm_append_buf(&vm->cap_err, &vm->cap_err_len, &vm->cap_err_cap, d_raw, d_len);
    } else {
      fwrite(d_raw, 1, d_len, stderr);
    }
    free(path);
    return 0;
  }
  if (strncmp(path, "sdev:rm:", 8) == 0) {
    unlink(path + 8);
    free(path);
    return 0;
  }
  if (strncmp(path, "sdev:append:", 12) == 0) {
    FILE *f = fopen(path + 12, "ab");
    free(path);
    if (!f) return -1;
    fwrite(d_raw, 1, d_len, f);
    fclose(f);
    return 0;
  }
  if (strncmp(path, "sdev:write_hex:", 15) == 0) {
    FILE *f = fopen(path + 15, "wb");
    free(path);
    if (!f) return -1;
    uint32_t nbytes = d_len / 2;
    uint8_t *raw = (uint8_t *)malloc(nbytes + 1);
    for (uint32_t i = 0; i < nbytes; i++) {
      uint8_t hi = (uint8_t)d_raw[i * 2];
      uint8_t lo = (uint8_t)d_raw[i * 2 + 1];
      uint8_t hv = (hi >= 'a') ? (hi - 'a' + 10) : (hi >= 'A') ? (hi - 'A' + 10) : (hi - '0');
      uint8_t lv = (lo >= 'a') ? (lo - 'a' + 10) : (lo >= 'A') ? (lo - 'A' + 10) : (lo - '0');
      raw[i] = (uint8_t)((hv << 4) | (lv & 0xf));
    }
    fwrite(raw, 1, nbytes, f);
    free(raw);
    fclose(f);
    return 0;
  }
  FILE *f = fopen(path, "wb");
  free(path);
  if (!f) return -1;
  fwrite(d_raw, 1, d_len, f);
  fclose(f);
  return 0;
}

static void host_say_i64(Vm *vm, int64_t n) {
  if (vm->is_compiler_mode) {
    if (vm->dumped_len >= vm->dumped_cap) {
      vm->dumped_cap = vm->dumped_cap ? vm->dumped_cap * 2 : 65536;
      vm->dumped = (int32_t *)realloc(vm->dumped, vm->dumped_cap * sizeof(int32_t));
    }
    vm->dumped[vm->dumped_len++] = (int32_t)n;
    return;
  }
  if (vm->capture_io) {
    char tmp[32];
    int k = snprintf(tmp, sizeof(tmp), "%lld\n", (long long)n);
    if (k > 0) vm_append_buf(&vm->cap_out, &vm->cap_out_len, &vm->cap_out_cap, tmp, (size_t)k);
    return;
  }
  printf("%lld\n", (long long)n);
}

static void host_say_str(Vm *vm, uint32_t ptr, uint32_t len) {
  if (vm->is_compiler_mode) {
    char *msg = (char *)malloc((size_t)len + 1);
    memcpy(msg, vm->mem + ptr, len);
    msg[len] = '\0';
    if (vm->compiler_err) free(vm->compiler_err);
    vm->compiler_err = msg;
    return;
  }
  if (vm->capture_io) {
    vm_append_buf(&vm->cap_out, &vm->cap_out_len, &vm->cap_out_cap, (const char *)(vm->mem + ptr), len);
    vm_append_buf(&vm->cap_out, &vm->cap_out_len, &vm->cap_out_cap, "\n", 1);
    return;
  }
  fwrite(vm->mem + ptr, 1, len, stdout);
  fputc('\n', stdout);
}

// A decimal as `say` prints it everywhere: the shortest digits that read back as the
// same double, set out as JavaScript does. $f2s in seed.wat is the same, and
// sdev_str_float in runtime-arm64.c, with 64-bit words and the explanations. Change
// them together. Gives the length; `out` needs 32 bytes and gets a zero at the end.
static void digits_ten(uint32_t *a, int n) {
  uint64_t t = 0;
  for (int i = 0; i < n; i++) {
    t = (t >> 32) + (uint64_t)a[i] * 10U;
    a[i] = (uint32_t)t;
  }
}

// the sign of a + b - c
static int digits_weigh(const uint32_t *a, const uint32_t *b, const uint32_t *c, int n) {
  int64_t t = 0;
  uint32_t rest = 0;
  for (int i = 0; i < n; i++) {
    t = (t >> 32) + a[i] + b[i] - c[i];
    rest |= (uint32_t)t;
  }
  return t < 0 ? -1 : (t >> 32) != 0 || rest != 0;
}

static int float_text(double x, char *out) {
  uint32_t big[37 * 5];
  char digit[24];
  uint64_t bits, f;
  int at = 0, count = 0, point = 0;
  if (x != x) return (int)strlen(strcpy(out, "NaN"));
  if (x == 0.0) return (int)strlen(strcpy(out, "0"));
  if (x < 0.0) out[at++] = '-';
  memcpy(&bits, &x, 8);
  f = bits & 0xFFFFFFFFFFFFFULL;
  int e = (int)(bits >> 52 & 0x7FFU);
  if (e == 0x7FF) return at + (int)strlen(strcpy(out + at, "Infinity"));
  int wide = f == 0 && e > 1;
  if (e) f |= 1ULL << 52; else e = 1;
  e -= 1075;
  int up = e > 0 ? e : 0, down = up - e, n = (up + down + 128) >> 5;
  uint32_t *r = big, *m = r + n, *p = m + n, *s = p + n, *zero = s + n;
  memset(big, 0, sizeof(big));
  int by = up + wide + 1;
  uint64_t low_half = (f & 0xFFFFFFFFU) << (by & 31), high_half = (f >> 32) << (by & 31);
  high_half += low_half >> 32;
  r[by >> 5] = (uint32_t)low_half;
  r[(by >> 5) + 1] = (uint32_t)high_half;
  r[(by >> 5) + 2] = (uint32_t)(high_half >> 32);
  m[up >> 5] = 1U << (up & 31);
  p[(up + wide) >> 5] = 1U << ((up + wide) & 31);
  s[(down + wide + 1) >> 5] = 1U << ((down + wide + 1) & 31);

  int reach = (int)(f & 1U);
  while (digits_weigh(r, p, s, n) >= reach) { digits_ten(s, n); point++; }
  for (;;) {
    digits_ten(r, 3 * n);
    if (digits_weigh(r, p, s, n) >= reach) break;
    point--;
  }
  for (;;) {
    int d = 0;
    while (digits_weigh(r, zero, s, n) >= 0) {
      int64_t t = 0;
      for (int i = 0; i < n; i++) { t = (t >> 32) + r[i] - s[i]; r[i] = (uint32_t)t; }
      d++;
    }
    int low = digits_weigh(m, zero, r, n) >= reach, high = digits_weigh(r, p, s, n) >= reach;
    if (high) {
      int half = low ? digits_weigh(r, r, s, n) : 1;
      if (half > 0 || (half == 0 && (d & 1))) d++;
    }
    digit[count++] = (char)('0' + d);
    if (low || high) break;
    digits_ten(r, 3 * n);
  }

  int i = 0;
  if (point > 21 || point < -5) {
    out[at++] = digit[i++];
    if (count > 1) out[at++] = '.';
    while (i < count) out[at++] = digit[i++];
    return at + sprintf(out + at, "e%+d", point - 1);
  }
  if (point <= 0) {
    out[at++] = '0';
    out[at++] = '.';
    while (point++ < 0) out[at++] = '0';
    while (i < count) out[at++] = digit[i++];
  } else {
    for (; i < count || i < point; i++) {
      if (i == point) out[at++] = '.';
      out[at++] = i < count ? digit[i] : '0';
    }
  }
  out[at] = '\0';
  return at;
}

static void host_say_f64(Vm *vm, double x) {
  if (vm->is_compiler_mode) return;
  char tmp[40];
  int k = float_text(x, tmp);
  tmp[k++] = '\n';
  if (vm->capture_io) vm_append_buf(&vm->cap_out, &vm->cap_out_len, &vm->cap_out_cap, tmp, (size_t)k);
  else fwrite(tmp, 1, (size_t)k, stdout);
}

// What an uncaught `throw` threw, as text for the error message: thrownText in
// seed-vm.mjs, which says how the kinds work. The caller frees it.
static char *thrown_text(Vm *vm, int64_t v, int kind) {
  uint32_t at = vm_place(v);
  char tmp[64];
  int number = kind == 1 || at == 1U;
  if (kind == 2) { float_text(load_f64(vm->mem, at), tmp); return strdup(tmp); }
  if (kind == 3) return strdup("the program threw a list");
  if (!kind && vm_is_f(vm, v)) { float_text(load_f64(vm->mem, at), tmp); return strdup(tmp); }
  if (!number && at >= TEXT_BASE && at < HEAP_BASE) {
    uint32_t p = TEXT_BASE, end = TEXT_BASE + vm->pool_len;
    while (p < at && p < end) p += 4U + load_u32(vm->mem, p);
    number = p != at || at >= end;
  } else if (!number) number = at < HEAP_BASE || at % 4U != 0 || (uint64_t)at + 4U > vm->hp;
  if (!number) {
    uint32_t size = load_u32(vm->mem, at);
    if (size == TOME_MAGIC) return strdup("the program threw a tome");
    if (size == CLOS_MAGIC) return strdup("the program threw a function");
    if (at < HEAP_BASE || (uint64_t)at + 4U + size <= vm->hp) {
      if (size == 0) return strdup("the program threw an empty text");
      if (memchr(vm->mem + at + 4U, 0, size)) return strdup("the program threw a list");
      char *text = (char *)malloc((size_t)size + 1);
      memcpy(text, vm->mem + at + 4U, size);
      text[size] = '\0';
      return text;
    }
  }
  snprintf(tmp, sizeof(tmp), "%lld", (long long)v);
  return strdup(tmp);
}

// The program ended in a `throw` that nothing rescued.
static void host_uncaught(Vm *vm, int64_t value, int kind) {
  char *text = thrown_text(vm, value, kind);
  if (vm->exit_code == 0) vm->exit_code = 1;
  if (vm->is_compiler_mode) {
    // the compiler reports a mistake in the program this way
    free(vm->compiler_err);
    vm->compiler_err = text;
    return;
  }
  if (vm->capture_io) {
    vm_append_buf(&vm->cap_err, &vm->cap_err_len, &vm->cap_err_cap, text, strlen(text));
  } else {
    fflush(stdout);
    // a failing Cortex `main` already throws `error CODE: message`
    fprintf(stderr, "%s%s\n", strncmp(text, "error E_", 8) == 0 ? "" : "error: ", text);
  }
  free(text);
}

static double host_fmath(int op, double a, double b) {
  switch (op) {
    case 0: return sin(a);
    case 1: return cos(a);
    case 2: return tan(a);
    case 3: return exp(a);
    case 4: return log(a);
    case 5: return pow(a, b);
    case 6: return ceil(a);
    case 7: return floor(a);
    case 8: return nearbyint(a);
    case 9: return sqrt(a);
    default: return 0.0;
  }
}

// Tasks take turns. Each one is a 48-byte record in a ring, laid out as in
// seed.wat: next, previous, ip, sp, fp, csp, hsp, saved stacks, room, and at 40 the
// task's own value, a cell.
static uint32_t task_now(Vm *vm) {
  if (!vm->task) {
    uint32_t t = vm_alloc(vm, 48U);
    memset(vm->mem + t, 0, 48U);
    store_i32(vm->mem, t, (int32_t)t);
    store_i32(vm->mem, t + 4U, (int32_t)t);
    vm->task = t;
  }
  return vm->task;
}

static void task_start(Vm *vm, uint32_t f) {
  uint32_t now = task_now(vm);
  int clos = vm_is_closure(vm, f);
  uint32_t n = clos ? load_u32(vm->mem, f + 8U) * 8U : 0U;
  uint32_t t = vm_alloc(vm, 48U);
  uint32_t buf = vm_alloc(vm, n + 256U);
  store_i32(vm->mem, buf, 0);
  store_i32(vm->mem, buf + 4U, (int32_t)CALL_BASE);
  if (n) memcpy(vm->mem + buf + 8U, vm->mem + f + 12U, n);
  uint32_t prev = load_u32(vm->mem, now + 4U);
  const uint32_t rec[9] = { now, prev, clos ? load_u32(vm->mem, f + 4U) : f, STACK_BASE, CALL_BASE,
                             CALL_BASE + 8U + n, HANDLER_BASE, buf, n + 256U };
  for (uint32_t i = 0; i < 9U; i++) store_i32(vm->mem, t + i * 4U, (int32_t)rec[i]);
  store_cell(vm->mem, t + 40U, 0);
  store_i32(vm->mem, prev, (int32_t)t);
  store_i32(vm->mem, now + 4U, (int32_t)t);
}

static void task_save(Vm *vm, uint32_t ip, uint32_t sp) {
  uint32_t t = vm->task;
  uint32_t s = sp - STACK_BASE, c = vm->csp - CALL_BASE, h = vm->hsp - HANDLER_BASE;
  if (s + c + h > load_u32(vm->mem, t + 32U)) {
    uint32_t room = (s + c + h) * 2U;
    uint32_t buf = vm_alloc(vm, room);
    store_i32(vm->mem, t + 28U, (int32_t)buf);
    store_i32(vm->mem, t + 32U, (int32_t)room);
  }
  uint8_t *at = vm->mem + load_u32(vm->mem, t + 28U);
  memcpy(at, vm->mem + STACK_BASE, s);
  memcpy(at + s, vm->mem + CALL_BASE, c);
  memcpy(at + s + c, vm->mem + HANDLER_BASE, h);
  store_i32(vm->mem, t + 8U, (int32_t)ip);
  store_i32(vm->mem, t + 12U, (int32_t)sp);
  store_i32(vm->mem, t + 16U, (int32_t)vm->fp);
  store_i32(vm->mem, t + 20U, (int32_t)vm->csp);
  store_i32(vm->mem, t + 24U, (int32_t)vm->hsp);
}

static void task_load(Vm *vm, uint32_t t, uint32_t *ip, uint32_t *sp) {
  vm->task = t;
  *ip = load_u32(vm->mem, t + 8U);
  *sp = load_u32(vm->mem, t + 12U);
  vm->fp = load_u32(vm->mem, t + 16U);
  vm->csp = load_u32(vm->mem, t + 20U);
  vm->hsp = load_u32(vm->mem, t + 24U);
  uint32_t s = *sp - STACK_BASE, c = vm->csp - CALL_BASE, h = vm->hsp - HANDLER_BASE;
  const uint8_t *at = vm->mem + load_u32(vm->mem, t + 28U);
  memcpy(vm->mem + STACK_BASE, at, s);
  memcpy(vm->mem + CALL_BASE, at + s, c);
  memcpy(vm->mem + HANDLER_BASE, at + s + c, h);
}

// A value is thrown: back to the newest handler. 0 when there is none and the program ends.
static int vm_unwind(Vm *vm, int64_t value, int kind, uint32_t *ip, uint32_t *sp) {
  if (vm->hsp <= HANDLER_BASE) {
    host_uncaught(vm, value, kind);
    return 0;
  }
  vm->hsp -= 16U;
  *ip     = load_u32(vm->mem, vm->hsp);
  *sp     = load_u32(vm->mem, vm->hsp + 4U);
  vm->fp  = load_u32(vm->mem, vm->hsp + 8U);
  vm->csp = load_u32(vm->mem, vm->hsp + 12U);
  store_cell(vm->mem, *sp, value);
  *sp += 8U;
  return 1;
}

static int vm_too_deep(Vm *vm, uint32_t *ip, uint32_t *sp) {
  return vm_unwind(vm, (int32_t)vm_alloc_str(vm, DEEP_TEXT, (uint32_t)strlen(DEEP_TEXT)), 0, ip, sp);
}

static void vm_run(Vm *vm) {
  uint32_t ip = 0;
  uint32_t sp = STACK_BASE;
  vm->hsp = HANDLER_BASE;

  while (ip < vm->prog_len) {
    uint8_t op = vm->mem[CODE_BASE + ip++];
    if (op == 0xFF) break;

    switch (op) {
      case 0x01: { // PUSH_I32
        int32_t v = load_i32(vm->mem, CODE_BASE + ip);
        ip += 4;
        store_cell(vm->mem, sp, v);
        sp += 8;
        break;
      }
      case 0x06: { // PUSH_I64
        int64_t v = load_cell(vm->mem, CODE_BASE + ip);
        ip += 8;
        store_cell(vm->mem, sp, v);
        sp += 8;
        break;
      }
      case 0x02: { // PUSH_STR
        uint16_t off = load_u16(vm->mem, CODE_BASE + ip);
        ip += 2;
        store_cell(vm->mem, sp, (int32_t)(TEXT_BASE + off));
        sp += 8;
        break;
      }
      case 0x03: { // LOAD
        uint8_t slot = vm->mem[CODE_BASE + ip++];
        store_cell(vm->mem, sp, load_cell(vm->mem, VAR_BASE + (uint32_t)slot * 8U));
        sp += 8;
        break;
      }
      case 0x04: { // STORE
        uint8_t slot = vm->mem[CODE_BASE + ip++];
        sp -= 8;
        store_cell(vm->mem, VAR_BASE + (uint32_t)slot * 8U, load_cell(vm->mem, sp));
        break;
      }
      case 0x05: { // POP
        sp -= 8;
        break;
      }
      case 0x10: case 0x11: case 0x12: case 0x13: case 0x14: {
        // Unsigned arithmetic wraps at 64 bits like WebAssembly's i64 ops
        // (signed overflow would be undefined behaviour in C).
        sp -= 8; int64_t b = load_cell(vm->mem, sp);
        sp -= 8; int64_t a = load_cell(vm->mem, sp);
        int64_t r = 0;
        if (op == 0x10) r = (int64_t)((uint64_t)a + (uint64_t)b);
        else if (op == 0x11) r = (int64_t)((uint64_t)a - (uint64_t)b);
        else if (op == 0x12) r = (int64_t)((uint64_t)a * (uint64_t)b);
        else if (op == 0x13) r = vm_quot(a, b);
        else if (op == 0x14) r = vm_left(a, b);
        store_cell(vm->mem, sp, r);
        sp += 8;
        break;
      }
      case 0x20: case 0x21: case 0x22: case 0x23: case 0x24: case 0x25: {
        sp -= 8; int64_t b = load_cell(vm->mem, sp);
        sp -= 8; int64_t a = load_cell(vm->mem, sp);
        int64_t r = 0;
        if (op == 0x20) r = (a == b);
        else if (op == 0x21) r = (a != b);
        else if (op == 0x22) r = (a < b);
        else if (op == 0x23) r = (a > b);
        else if (op == 0x24) r = (a <= b);
        else if (op == 0x25) r = (a >= b);
        store_cell(vm->mem, sp, r);
        sp += 8;
        break;
      }
      case 0x30: { // NOT
        sp -= 8;
        store_cell(vm->mem, sp, load_cell(vm->mem, sp) == 0 ? 1 : 0);
        sp += 8;
        break;
      }
      case 0x40: { // JMP
        int16_t off = load_i16(vm->mem, CODE_BASE + ip);
        ip = (uint32_t)((int32_t)ip + 2 + off);
        break;
      }
      case 0x41: { // JZ
        sp -= 8;
        int64_t a = load_cell(vm->mem, sp);
        int16_t off = load_i16(vm->mem, CODE_BASE + ip);
        ip += 2;
        if (a == 0) ip = (uint32_t)((int32_t)ip + off);
        break;
      }
      case 0x50: { // SAY_I32
        sp -= 8;
        host_say_i64(vm, load_cell(vm->mem, sp));
        break;
      }
      case 0x51: { // SAY_STR
        sp -= 8;
        uint32_t addr = vm_astext(vm, load_cell(vm->mem, sp));
        host_say_str(vm, addr + 4U, load_u32(vm->mem, addr));
        break;
      }
      case 0x60: { // CALL
        uint16_t target = load_u16(vm->mem, CODE_BASE + ip);
        uint8_t n_args = vm->mem[CODE_BASE + ip + 2U];
        ip += 3;
        if (vm->csp > CALL_LIMIT || sp > STACK_LIMIT) { if (vm_too_deep(vm, &ip, &sp)) break; return; }
        // Frame: ret_ip @+0, saved_fp @+4 (32-bit words), 8-byte locals @+8.
        store_i32(vm->mem, vm->csp, (int32_t)ip);
        store_i32(vm->mem, vm->csp + 4U, (int32_t)vm->fp);
        vm->fp = vm->csp;
        vm->csp += 8U;
        uint32_t addr = sp - (uint32_t)n_args * 8U;
        for (uint8_t i = 0; i < n_args; i++) {
          store_cell(vm->mem, vm->csp, load_cell(vm->mem, addr));
          vm->csp += 8U;
          addr += 8U;
        }
        sp -= (uint32_t)n_args * 8U;
        ip = target;
        break;
      }
      case 0x61: { // RET
        sp -= 8;
        int64_t retval = load_cell(vm->mem, sp);
        ip = load_u32(vm->mem, vm->fp);
        uint32_t saved_fp = load_u32(vm->mem, vm->fp + 4U);
        vm->csp = vm->fp;
        vm->fp = saved_fp;
        store_cell(vm->mem, sp, retval);
        sp += 8;
        break;
      }
      case 0x62: { // ENTER
        uint8_t n_locals = vm->mem[CODE_BASE + ip++];
        memset(vm->mem + vm->csp, 0, (size_t)n_locals * 8U);
        vm->csp += (uint32_t)n_locals * 8U;
        break;
      }
      case 0x63: { // LOAD_LOC
        uint8_t slot = vm->mem[CODE_BASE + ip++];
        store_cell(vm->mem, sp, load_cell(vm->mem, vm->fp + 8U + (uint32_t)slot * 8U));
        sp += 8;
        break;
      }
      case 0x64: { // STORE_LOC
        uint8_t slot = vm->mem[CODE_BASE + ip++];
        sp -= 8;
        store_cell(vm->mem, vm->fp + 8U + (uint32_t)slot * 8U, load_cell(vm->mem, sp));
        break;
      }
      case 0x70: { // ALLOC
        sp -= 8;
        uint32_t sz = load_addr(vm->mem, sp);
        store_cell(vm->mem, sp, (int32_t)vm_alloc(vm, sz));
        sp += 8;
        break;
      }
      case 0x80: { // NEWLIST
        uint16_t n = load_u16(vm->mem, CODE_BASE + ip);
        ip += 2;
        uint32_t addr = vm_alloc(vm, 4U + (uint32_t)n * 8U);
        store_i32(vm->mem, addr, n);
        uint32_t src = sp - (uint32_t)n * 8U;
        memcpy(vm->mem + addr + 4U, vm->mem + src, (size_t)n * 8U);
        sp = src;
        store_cell(vm->mem, sp, (int64_t)addr);
        sp += 8;
        break;
      }
      case 0x81: { // LGET
        sp -= 8; int64_t idx = load_cell(vm->mem, sp);
        sp -= 8; uint32_t arr = load_addr(vm->mem, sp);
        if (vm_is_tome(vm, arr)) {
          int32_t ti = vm_tfind(vm, arr, idx);
          int64_t val = 0;
          if (ti >= 0) {
            uint32_t e = load_u32(vm->mem, arr + 12U);
            val = load_cell(vm->mem, e + (uint32_t)ti * 16U + 8U);
          }
          store_cell(vm->mem, sp, val);
        } else if (arr >= HEAP_BASE && arr + 4U <= vm->hp && (uint64_t)idx < load_u32(vm->mem, arr)) {
          store_cell(vm->mem, sp, load_cell(vm->mem, arr + 4U + (uint32_t)idx * 8U));
        } else {
          store_cell(vm->mem, sp, 0);
        }
        sp += 8;
        break;
      }
      case 0x82: { // LSET
        sp -= 8; int64_t val = load_cell(vm->mem, sp);
        sp -= 8; int64_t idx = load_cell(vm->mem, sp);
        sp -= 8; uint32_t arr = load_addr(vm->mem, sp);
        if (vm_is_tome(vm, arr)) {
          vm_tset(vm, arr, idx, val);
        } else if (arr >= HEAP_BASE && arr + 4U <= vm->hp && (uint64_t)idx < load_u32(vm->mem, arr)) {
          store_cell(vm->mem, arr + 4U + (uint32_t)idx * 8U, val);
        }
        break;
      }
      case 0x83: { // LEN
        sp -= 8; uint32_t a = vm_place(load_cell(vm->mem, sp));
        int64_t n = vm_is_tome(vm, a) ? load_i32(vm->mem, a + 4U) : vm_textlen(vm, a);
        store_cell(vm->mem, sp, n > 0 ? (int32_t)n : 0); // a number has no length
        sp += 8;
        break;
      }
      case 0x84: { // SGET
        sp -= 8; int64_t idx = load_cell(vm->mem, sp);
        sp -= 8; uint32_t s = vm_astext(vm, load_cell(vm->mem, sp));
        if ((uint64_t)idx < load_u32(vm->mem, s)) {
          store_cell(vm->mem, sp, (int32_t)vm->mem[s + 4U + (uint32_t)idx]);
        } else {
          store_cell(vm->mem, sp, 0);
        }
        sp += 8;
        break;
      }
      case 0x87: { // I2S
        sp -= 8; int64_t v = load_cell(vm->mem, sp);
        store_cell(vm->mem, sp, (int32_t)vm_i2s(vm, v));
        sp += 8;
        break;
      }
      case 0x88: { // CHR
        sp -= 8; uint8_t c = (uint8_t)load_cell(vm->mem, sp);
        uint32_t dst = vm_alloc(vm, 5U);
        store_i32(vm->mem, dst, 1);
        vm->mem[dst + 4U] = c;
        store_cell(vm->mem, sp, (int32_t)dst);
        sp += 8;
        break;
      }
      case 0x89: { // LNEW
        sp -= 8; int32_t n = (int32_t)load_cell(vm->mem, sp);
        if (n < 0) n = 0;
        uint32_t dst = vm_alloc(vm, 4U + (uint32_t)n * 8U);
        store_i32(vm->mem, dst, n);
        memset(vm->mem + dst + 4U, 0, (size_t)n * 8U);
        store_cell(vm->mem, sp, (int64_t)dst);
        sp += 8;
        break;
      }
      case 0x8A: { // TNEW
        uint16_t cap = load_u16(vm->mem, CODE_BASE + ip);
        ip += 2;
        store_cell(vm->mem, sp, (int32_t)vm_tnew(vm, cap));
        sp += 8;
        break;
      }
      case 0x8B: { // TSET
        sp -= 8; int64_t val = load_cell(vm->mem, sp);
        sp -= 8; int64_t key = load_cell(vm->mem, sp);
        uint32_t t = load_addr(vm->mem, sp - 8U);
        vm_tset(vm, t, key, val);
        break;
      }
      case 0x8C: { // TGET
        sp -= 8; int64_t key = load_cell(vm->mem, sp);
        sp -= 8; uint32_t t = load_addr(vm->mem, sp);
        int32_t ti = vm_tfind(vm, t, key);
        int64_t val = 0;
        if (ti >= 0) {
          uint32_t e = load_u32(vm->mem, t + 12U);
          val = load_cell(vm->mem, e + (uint32_t)ti * 16U + 8U);
        }
        store_cell(vm->mem, sp, val);
        sp += 8;
        break;
      }
      case 0x8D: { // THAS
        sp -= 8; int64_t key = load_cell(vm->mem, sp);
        sp -= 8; uint32_t t = load_addr(vm->mem, sp);
        store_cell(vm->mem, sp, vm_tfind(vm, t, key) >= 0 ? 1 : 0);
        sp += 8;
        break;
      }
      case 0x8E: { // TKEYS
        sp -= 8; uint32_t t = load_addr(vm->mem, sp);
        store_cell(vm->mem, sp, (int32_t)vm_tcollect(vm, t, 0));
        sp += 8;
        break;
      }
      case 0x8F: { // TVALS
        sp -= 8; uint32_t t = load_addr(vm->mem, sp);
        store_cell(vm->mem, sp, (int64_t)vm_tcollect(vm, t, 8));
        sp += 8;
        break;
      }
      case 0x90: { // STREQ
        sp -= 8; int64_t b = load_cell(vm->mem, sp);
        sp -= 8; int64_t a = load_cell(vm->mem, sp);
        store_cell(vm->mem, sp, vm_same(vm, a, b));
        sp += 8;
        break;
      }
      case 0x91: { // STRCAT
        sp -= 8; uint32_t b = vm_astext(vm, load_cell(vm->mem, sp));
        sp -= 8; uint32_t a = vm_astext(vm, load_cell(vm->mem, sp));
        uint32_t na = load_u32(vm->mem, a);
        uint32_t nb = load_u32(vm->mem, b);
        uint32_t dst = vm_alloc(vm, na + nb + 4U);
        store_i32(vm->mem, dst, (int32_t)(na + nb));
        if (na > 0) memcpy(vm->mem + dst + 4U, vm->mem + a + 4U, na);
        if (nb > 0) memcpy(vm->mem + dst + 4U + na, vm->mem + b + 4U, nb);
        store_cell(vm->mem, sp, (int32_t)dst);
        sp += 8;
        break;
      }
      case 0x92: { // UPPER
        sp -= 8; store_cell(vm->mem, sp, (int32_t)vm_case_fold(vm, vm_astext(vm, load_cell(vm->mem, sp)), 1)); sp += 8; break;
      }
      case 0x93: { // LOWER
        sp -= 8; store_cell(vm->mem, sp, (int32_t)vm_case_fold(vm, vm_astext(vm, load_cell(vm->mem, sp)), 0)); sp += 8; break;
      }
      case 0x94: { // TRIM
        sp -= 8; store_cell(vm->mem, sp, (int32_t)vm_trim(vm, vm_astext(vm, load_cell(vm->mem, sp)))); sp += 8; break;
      }
      case 0x95: { // SUBSTR
        sp -= 8; int32_t len = (int32_t)load_cell(vm->mem, sp);
        sp -= 8; int32_t st = (int32_t)load_cell(vm->mem, sp);
        sp -= 8; uint32_t s = vm_astext(vm, load_cell(vm->mem, sp));
        store_cell(vm->mem, sp, (int32_t)vm_substr(vm, s, st, len));
        sp += 8;
        break;
      }
      case 0x96: { // FIND
        sp -= 8; uint32_t needle = vm_astext(vm, load_cell(vm->mem, sp));
        sp -= 8; uint32_t hay = vm_astext(vm, load_cell(vm->mem, sp));
        store_cell(vm->mem, sp, vm_find(vm, hay, needle));
        sp += 8;
        break;
      }
      case 0x97: { // SPLIT
        sp -= 8; uint32_t sep = vm_astext(vm, load_cell(vm->mem, sp));
        sp -= 8; uint32_t s = vm_astext(vm, load_cell(vm->mem, sp));
        store_cell(vm->mem, sp, (int32_t)vm_split(vm, s, sep));
        sp += 8;
        break;
      }
      case 0x98: { // JOIN
        sp -= 8; uint32_t sep = vm_astext(vm, load_cell(vm->mem, sp));
        sp -= 8; uint32_t list = load_addr(vm->mem, sp);
        store_cell(vm->mem, sp, (int32_t)vm_join(vm, list, sep));
        sp += 8;
        break;
      }
      case 0x99: { // REPLACE
        sp -= 8; uint32_t new_s = vm_astext(vm, load_cell(vm->mem, sp));
        sp -= 8; uint32_t old_s = vm_astext(vm, load_cell(vm->mem, sp));
        sp -= 8; uint32_t s = vm_astext(vm, load_cell(vm->mem, sp));
        store_cell(vm->mem, sp, (int32_t)vm_replace(vm, s, old_s, new_s));
        sp += 8;
        break;
      }
      case 0x9A: { // S2I
        sp -= 8; store_cell(vm->mem, sp, vm_s2i(vm, vm_astext(vm, load_cell(vm->mem, sp)))); sp += 8; break;
      }
      case 0x9B: { // IABS
        sp -= 8; int64_t a = load_cell(vm->mem, sp);
        store_cell(vm->mem, sp, a < 0 ? (int64_t)(0U - (uint64_t)a) : a); sp += 8; break;
      }
      case 0x9C: { // IMIN
        sp -= 8; int64_t b = load_cell(vm->mem, sp);
        sp -= 8; int64_t a = load_cell(vm->mem, sp);
        store_cell(vm->mem, sp, a < b ? a : b); sp += 8; break;
      }
      case 0x9D: { // IMAX
        sp -= 8; int64_t b = load_cell(vm->mem, sp);
        sp -= 8; int64_t a = load_cell(vm->mem, sp);
        store_cell(vm->mem, sp, a > b ? a : b); sp += 8; break;
      }
      case 0x9E: { // RANGE
        sp -= 8; int32_t n = (int32_t)load_cell(vm->mem, sp);
        if (n < 0) n = 0;
        uint32_t out = vm_alloc(vm, 4U + (uint32_t)n * 8U);
        store_i32(vm->mem, out, n);
        for (int32_t i = 0; i < n; i++) store_cell(vm->mem, out + 4U + (uint32_t)i * 8U, i);
        store_cell(vm->mem, sp, (int64_t)out);
        sp += 8;
        break;
      }
      case 0x9F: { // SUM
        sp -= 8; uint32_t list = load_addr(vm->mem, sp);
        int32_t n = load_i32(vm->mem, list);
        uint64_t acc = 0;
        for (int32_t i = 0; i < n; i++) acc += (uint64_t)load_cell(vm->mem, list + 4U + (uint32_t)i * 8U);
        store_cell(vm->mem, sp, (int64_t)acc);
        sp += 8;
        break;
      }
      case 0xA0: { // PUSH_F64
        double f = load_f64(vm->mem, CODE_BASE + ip);
        ip += 8;
        store_cell(vm->mem, sp, (int32_t)vm_box_f(vm, f));
        sp += 8;
        break;
      }
      case 0xA1: case 0xA2: case 0xA3: case 0xA4: {
        sp -= 8; double fb = load_f64(vm->mem, load_addr(vm->mem, sp));
        sp -= 8; double fa = load_f64(vm->mem, load_addr(vm->mem, sp));
        double r = (op == 0xA1) ? fa + fb : (op == 0xA2) ? fa - fb : (op == 0xA3) ? fa * fb : fa / fb;
        store_cell(vm->mem, sp, (int32_t)vm_box_f(vm, r));
        sp += 8;
        break;
      }
      case 0xA5: case 0xA6: case 0xA7: case 0xB9: case 0xBA: {
        sp -= 8; double fb = load_f64(vm->mem, load_addr(vm->mem, sp));
        sp -= 8; double fa = load_f64(vm->mem, load_addr(vm->mem, sp));
        int32_t r = (op == 0xA5) ? (fa < fb) : (op == 0xA6) ? (fa > fb) : (op == 0xA7) ? (fa == fb)
                  : (op == 0xB9) ? (fa <= fb) : (fa >= fb);
        store_cell(vm->mem, sp, r);
        sp += 8;
        break;
      }
      case 0xA8: { // I2F
        sp -= 8; store_cell(vm->mem, sp, (int64_t)vm_box_f(vm, (double)load_cell(vm->mem, sp))); sp += 8; break;
      }
      case 0xA9: { // F2I
        // Saturating, NaN -> 0 (WebAssembly's i64.trunc_sat_f64_s).
        double fa = load_f64(vm->mem, load_addr(vm->mem, sp - 8));
        int64_t r = fa != fa ? 0 : fa >= 9223372036854775808.0 ? INT64_MAX
                  : fa < -9223372036854775808.0 ? INT64_MIN : (int64_t)fa;
        sp -= 8; store_cell(vm->mem, sp, r); sp += 8; break;
      }
      case 0xAA: case 0xAB: case 0xAC: {
        sp -= 8; double fa = load_f64(vm->mem, load_addr(vm->mem, sp));
        double r = (op == 0xAA) ? -fa : (op == 0xAB) ? fabs(fa) : sqrt(fa);
        store_cell(vm->mem, sp, (int32_t)vm_box_f(vm, r));
        sp += 8;
        break;
      }
      case 0xBB: { // F2S 0, as 5.2 and 5.3 wrote it
        store_cell(vm->mem, sp - 8U, (int32_t)vm_f2s(vm, load_f64(vm->mem, load_addr(vm->mem, sp - 8U))));
        break;
      }
      case 0xAD: { // SAY_F64
        sp -= 8; host_say_f64(vm, load_f64(vm->mem, load_addr(vm->mem, sp))); break;
      }
      case 0xAF: { // F2S
        uint8_t depth = vm->mem[CODE_BASE + ip++]; /* what the bits mean: see seed.wat */
        uint32_t at = sp - 8U - 8U * (depth & 1U);
        int64_t v = load_cell(vm->mem, at);
        if (depth & 16U) { // becomes a decimal
          if (depth & 2U || !vm_is_f(vm, v)) v = vm_box_v(vm, (double)v);
        } else if (depth & 8U && (!(depth & 4U) || vm_is_f(vm, v))) {
          v = (int32_t)(vm_is_f(vm, v) ? vm_f2s(vm, load_f64(vm->mem, (uint32_t)v)) : vm_i2s(vm, v));
        } else if (depth & 4U) {
          v = (int32_t)(v ? vm_astext(vm, v) : vm_i2s(vm, 0));
        } else {
          v = (int32_t)vm_f2s(vm, depth & 2U ? (double)v : load_f64(vm->mem, (uint32_t)v));
        }
        store_cell(vm->mem, at, v);
        break;
      }
      case 0xAE: { // FMATH
        uint8_t mop = vm->mem[CODE_BASE + ip++];
        if (mop == 5) {
          sp -= 8; double fb = load_f64(vm->mem, load_addr(vm->mem, sp));
          sp -= 8; double fa = load_f64(vm->mem, load_addr(vm->mem, sp));
          store_cell(vm->mem, sp, (int32_t)vm_box_f(vm, host_fmath(mop, fa, fb)));
          sp += 8;
        } else {
          sp -= 8; double fa = load_f64(vm->mem, load_addr(vm->mem, sp));
          store_cell(vm->mem, sp, (int32_t)vm_box_f(vm, host_fmath(mop, fa, 0.0)));
          sp += 8;
        }
        break;
      }
      case 0xB0: { // READFILE
        sp -= 8; uint32_t a = vm_astext(vm, load_cell(vm->mem, sp));
        uint32_t res = host_read_file(vm, (const char *)(vm->mem + a + 4U), load_u32(vm->mem, a));
        store_cell(vm->mem, sp, (int32_t)res);
        sp += 8;
        break;
      }
      case 0xB1: { // WRITEFILE
        sp -= 8; uint32_t b = vm_astext(vm, load_cell(vm->mem, sp));
        sp -= 8; uint32_t a = vm_astext(vm, load_cell(vm->mem, sp));
        int32_t st = host_write_file(
          vm,
          (const char *)(vm->mem + a + 4U), load_u32(vm->mem, a),
          (const char *)(vm->mem + b + 4U), load_u32(vm->mem, b)
        );
        store_cell(vm->mem, sp, st);
        sp += 8;
        break;
      }
      case 0xB2: { // HTTPGET
        sp -= 8;
        store_cell(vm->mem, sp, (int32_t)vm_alloc_str(vm, "", 0));
        sp += 8;
        break;
      }
      case 0xB4: { // FBYTE
        sp -= 8; int32_t idx = (int32_t)load_cell(vm->mem, sp);
        sp -= 8; uint32_t faddr = load_addr(vm->mem, sp);
        int32_t byte_val = (idx >= 0 && idx < 8) ? (int32_t)vm->mem[faddr + (uint32_t)idx] : 0;
        store_cell(vm->mem, sp, byte_val);
        sp += 8;
        break;
      }
      case 0xB5: case 0xB6: case 0xB7: {
        sp -= 8; double fa = load_f64(vm->mem, load_addr(vm->mem, sp));
        double r = (op == 0xB5) ? ceil(fa) : (op == 0xB6) ? floor(fa) : nearbyint(fa);
        store_cell(vm->mem, sp, (int32_t)vm_box_f(vm, r));
        sp += 8;
        break;
      }
      case 0xB8: { // RANDINT
        sp -= 8; int64_t a = load_cell(vm->mem, sp);
        store_cell(vm->mem, sp, a <= 0 ? 0 : ((int64_t)vm_rand_next(vm) % a));
        sp += 8;
        break;
      }
      case 0xC0: { // TRY
        int16_t rel = load_i16(vm->mem, CODE_BASE + ip);
        ip += 2;
        if (vm->hsp >= STACK_BASE) { if (vm_too_deep(vm, &ip, &sp)) break; return; }
        store_i32(vm->mem, vm->hsp, (int32_t)ip + rel);
        store_i32(vm->mem, vm->hsp + 4U, (int32_t)sp);
        store_i32(vm->mem, vm->hsp + 8U, (int32_t)vm->fp);
        store_i32(vm->mem, vm->hsp + 12U, (int32_t)vm->csp);
        vm->hsp += 16U;
        break;
      }
      case 0xC1: { // ENDTRY
        if (vm->hsp > HANDLER_BASE) vm->hsp -= 16U;
        break;
      }
      case 0xC9:   // THROW_AS: the value is known not to be a text
      case 0xC2: { // THROW
        int kind = op == 0xC9 ? vm->mem[CODE_BASE + ip++] : 0;
        if (!vm_unwind(vm, load_cell(vm->mem, sp - 8U), kind, &ip, &sp)) return;
        break;
      }
      case 0xC3: { // S2F
        sp -= 8; store_cell(vm->mem, sp, (int32_t)vm_box_f(vm, vm_s2f(vm, vm_astext(vm, load_cell(vm->mem, sp))))); sp += 8; break;
      }
      case 0xC4: { // CALLV
        uint8_t n = vm->mem[CODE_BASE + ip++];
        sp -= 8; uint32_t target = load_addr(vm->mem, sp);
        if (vm->csp > CALL_LIMIT || sp > STACK_LIMIT) { if (vm_too_deep(vm, &ip, &sp)) break; return; }
        store_i32(vm->mem, vm->csp, (int32_t)ip);
        store_i32(vm->mem, vm->csp + 4U, (int32_t)vm->fp);
        vm->fp = vm->csp;
        vm->csp += 8U;
        uint32_t addr = sp - (uint32_t)n * 8U;
        for (uint8_t i = 0; i < n; i++) {
          store_cell(vm->mem, vm->csp, load_cell(vm->mem, addr));
          vm->csp += 8U;
          addr += 8U;
        }
        sp -= (uint32_t)n * 8U;
        if (vm_is_closure(vm, target)) {
          int32_t ncaps = load_i32(vm->mem, target + 8U);
          uint32_t caddr = target + 12U;
          for (int32_t i = 0; i < ncaps; i++) {
            store_cell(vm->mem, vm->csp, load_cell(vm->mem, caddr));
            vm->csp += 8U;
            caddr += 8U;
          }
          target = load_u32(vm->mem, target + 4U);
        }
        ip = target;
        break;
      }
      case 0xC7:   // CLOSURE_FAR: the body starts beyond 64 KiB
      case 0xC5: { // CLOSURE
        uint32_t target = load_u16(vm->mem, CODE_BASE + ip);
        if (op == 0xC7) { target = load_u32(vm->mem, CODE_BASE + ip); ip += 2; }
        uint8_t ncaps = vm->mem[CODE_BASE + ip + 2U];
        ip += 3;
        uint32_t obj = vm_alloc(vm, 12U + (uint32_t)ncaps * 8U);
        store_i32(vm->mem, obj, CLOS_MAGIC);
        store_i32(vm->mem, obj + 4U, (int32_t)target);
        store_i32(vm->mem, obj + 8U, ncaps);
        uint32_t addr = sp - (uint32_t)ncaps * 8U;
        sp = addr;
        memcpy(vm->mem + obj + 12U, vm->mem + addr, (size_t)ncaps * 8U);
        store_cell(vm->mem, sp, (int64_t)obj);
        sp += 8;
        break;
      }
      case 0xC8: { // BITS (see seed.wat)
        uint8_t what = vm->mem[CODE_BASE + ip]; ip += 1;
        sp -= 16;
        int64_t x = load_cell(vm->mem, sp), y = load_cell(vm->mem, sp + 8U), r = 0;
        uint32_t a = (uint32_t)x, b = (uint32_t)y;
        switch (what) {
          case 0: r = x & y; break;
          case 1: r = x | y; break;
          case 2: r = x ^ y; break;
          case 3: r = (int64_t)((uint64_t)x << (y & 63)); break;
          case 4: r = (int64_t)((uint64_t)x >> (y & 63)); break;
          case 5: r = (a << (b & 31U)) | (a >> ((32U - (b & 31U)) & 31U)); break;
          case 6: r = (int64_t)(((uint64_t)a * b) >> 32); break;
          case 7: r = (uint64_t)b + 4U <= load_u32(vm->mem, a) ? load_u32(vm->mem, a + 4U + b) : 0U; break;
          case 8: { // the list becomes a text where it lies, no longer than it is
            uint64_t most = (uint64_t)load_u32(vm->mem, a) * 8U;
            store_i32(vm->mem, a, (int32_t)((uint64_t)y > most ? most : (uint64_t)y));
            r = x;
            break;
          }
          case 9: { // copy bytes, lowest first
            r = -1;
            if (load_u32(vm->mem, b) < 5U) break;
            uint32_t to = load_u32(vm->mem, b + 4U), from = load_u32(vm->mem, b + 12U), n = load_u32(vm->mem, b + 20U), src = load_u32(vm->mem, b + 28U);
            uint64_t size = (uint64_t)load_u32(vm->mem, src) * (load_u32(vm->mem, b + 36U) >= 4U ? 8U : 1U);
            if ((uint64_t)to + n > (uint64_t)load_u32(vm->mem, a) * 8U || (uint64_t)from + n > size) break;
            uint8_t *d = vm->mem + a + 4U + to;
            const uint8_t *s = vm->mem + src + 4U + from;
            if (d + n <= s || s + n <= d) memcpy(d, s, n);
            else while (n--) *d++ = *s++;
            r = 0;
            break;
          }
          case 10: { // how many bytes agree
            r = -1;
            if (load_u32(vm->mem, b) < 3U) break;
            uint32_t i = load_u32(vm->mem, b + 4U), j = load_u32(vm->mem, b + 12U), most = load_u32(vm->mem, b + 20U), size = load_u32(vm->mem, a), k = 0;
            if ((uint64_t)i + most > size || (uint64_t)j + most > size) break;
            const uint8_t *p = vm->mem + a + 4U + i, *q = vm->mem + a + 4U + j;
            while (most - k >= 4U && memcmp(p + k, q + k, 4) == 0) k += 4U;
            while (k < most && p[k] == q[k]) k++;
            r = k;
            break;
          }
          case 11: r = vm_lanes(vm, a, b); break;
          case 12: r = vm_paint(vm, a, b); break;
          case 13: r = vm_plus(vm, x, y); break;
          default: r = vm_either(vm, what, x, y); break;
        }
        store_cell(vm->mem, sp, r);
        sp += 8;
        break;
      }
      case 0xC6: { // TASK
        sp -= 16;
        int32_t what = (int32_t)load_cell(vm->mem, sp);
        int64_t v = load_cell(vm->mem, sp + 8U);
        uint32_t me = task_now(vm);
        int64_t r = 0;
        if (what == 0) { task_start(vm, (uint32_t)v); r = 1; }
        else if (what == 6) r = load_cell(vm->mem, me + 40U);
        else if (what == 7) store_cell(vm->mem, me + 40U, v);
        else if (what == 8) r = 1;
        store_cell(vm->mem, sp, r);
        sp += 8;
        uint32_t next = load_u32(vm->mem, me);
        if ((what == 1 || what == 2) && next != me) {
          if (what == 1) task_save(vm, ip, sp);
          else {
            uint32_t prev = load_u32(vm->mem, me + 4U);
            store_i32(vm->mem, prev, (int32_t)next);
            store_i32(vm->mem, next + 4U, (int32_t)prev);
          }
          task_load(vm, next, &ip, &sp);
        }
        break;
      }
      default:
        return;
    }
  }
}

static void vm_init(Vm *vm, const uint8_t *bc, uint32_t bc_len, const uint8_t *pool, uint32_t pool_len) {
  if (bc_len > CODE_MAX || pool_len > VAR_BASE) {
    fprintf(stderr, "sdev-vm: program too large (%u bytes of bytecode, max %u; %u bytes of strings, max %u)\n",
            bc_len, (unsigned)CODE_MAX, pool_len, (unsigned)VAR_BASE);
    exit(1);
  }
  memset(vm, 0, sizeof(*vm));
  vm->mem_cap = MEM_INIT_CAPACITY;
  vm->mem = (uint8_t *)calloc(vm->mem_cap, 1);
  vm->fp = CALL_BASE;
  vm->csp = CALL_BASE;
  vm->hp = HEAP_BASE;
  vm->hsp = HANDLER_BASE;
  vm->rng = 0x2545F491U;
  vm->prog_len = bc_len;
  vm->pool_len = pool_len;
  if (pool_len > 0) {
    memcpy(vm->mem, pool, pool_len);
    memcpy(vm->mem + TEXT_BASE, pool, pool_len);
  }
  if (bc_len > 0) memcpy(vm->mem + CODE_BASE, bc, bc_len);
}

static void vm_destroy(Vm *vm) {
  free(vm->mem);
  free(vm->dumped);
  free(vm->compiler_err);
  free(vm->cap_out);
  free(vm->cap_err);
}

static int compile_with_driver(
  const uint8_t *drv_bc, uint32_t drv_bc_len,
  const uint8_t *drv_pool, uint32_t drv_pool_len,
  const char *src_text, size_t src_len,
  uint8_t **out_bc, uint32_t *out_bc_len,
  uint8_t **out_pool, uint32_t *out_pool_len,
  char **out_err
) {
  Vm vm;
  vm_init(&vm, drv_bc, drv_bc_len, drv_pool, drv_pool_len);
  vm.is_compiler_mode = 1;
  vm.stdin_src = src_text;
  vm.stdin_len = src_len;
  vm_run(&vm);

  if (vm.compiler_err) {
    if (out_err) *out_err = strdup(vm.compiler_err);
    vm_destroy(&vm);
    return 0;
  }
  if (vm.dumped_len == 0) {
    if (out_err) *out_err = strdup("self-hosted compiler exited without emitting bytecode");
    vm_destroy(&vm);
    return 0;
  }

  size_t cur = 0;
  int32_t bcl = vm.dumped[cur++];
  if (bcl < 0 || bcl > (int32_t)CODE_MAX || cur + (size_t)bcl > vm.dumped_len) {
    if (out_err) *out_err = strdup("bytecode buffer overflow");
    vm_destroy(&vm);
    return 0;
  }
  uint8_t *bc = (uint8_t *)malloc((size_t)bcl + 1);
  for (int32_t i = 0; i < bcl; i++) bc[i] = (uint8_t)(vm.dumped[cur++] & 0xff);

  int32_t pl = (cur < vm.dumped_len) ? vm.dumped[cur++] : 0;
  if (pl < 0 || pl > 0x10000 || cur + (size_t)pl > vm.dumped_len) {
    free(bc);
    if (out_err) *out_err = strdup("string pool overflow");
    vm_destroy(&vm);
    return 0;
  }
  uint8_t *pool = (uint8_t *)malloc((size_t)pl + 1);
  for (int32_t i = 0; i < pl; i++) pool[i] = (uint8_t)(vm.dumped[cur++] & 0xff);

  *out_bc = bc;
  *out_bc_len = (uint32_t)bcl;
  *out_pool = pool;
  *out_pool_len = (uint32_t)pl;
  vm_destroy(&vm);
  return 1;
}

static void print_usage(void) {
  printf(
    "sdev-vm — Zero-Host Native SDEV Virtual Machine & Self-Hosted Compiler\n\n"
    "USAGE\n"
    "  sdev-vm [--v1|--cortex] <program.sdev> [args...]         Compile and run an SDEV v2, v1, or Cortex program\n"
    "  sdev-vm run [--v1|--cortex] <program.sdev> [args...]     Compile and run an SDEV v2, v1, or Cortex program\n"
    "  sdev-vm compile [--v1|--cortex] <program.sdev> [-o out]  Compile to an SDEVC5 bytecode container\n"
    "  sdev-vm run-bc <program.sdevc> [args...]                 Execute an SDEVC5 bytecode container\n"
    "  sdev-vm native [--v1|--cortex] <program.sdev> [-o out]   Compile to a standalone native ELF via pure SDEV\n"
    "  sdev-vm --version | --help\n"
  );
}

static int is_cli_subcommand(const char *cmd) {
  static const char *SUBS[] = {
    "doctor", "check", "disasm", "lint", "fmt", "translate",
    "v1", "pe", "web", "test", "bootstrap",
    "eval", "dialect", "api", "explain", "new",
    "cortex", "sig", "holes", "lower", "grammar", NULL
  };
  for (int i = 0; SUBS[i]; i++) {
    if (strcmp(cmd, SUBS[i]) == 0) return 1;
  }
  return 0;
}

static int check_v1_fixed_reassignment(const char *src, char *bad_name, size_t bad_cap) {
  char fixed_names[32][64];
  int n_fixed = 0;
  const char *p = src;
  while (*p) {
    while (*p == ' ' || *p == '\t') p++;
    const char *eol = strchr(p, '\n');
    size_t len = eol ? (size_t)(eol - p) : strlen(p);
    if (len > 0 && p[len - 1] == '\r') len--;
    if ((len > 6 && strncmp(p, "fixed ", 6) == 0) || (len > 6 && strncmp(p, "const ", 6) == 0)) {
      const char *ns = p + 6;
      while (*ns == ' ') ns++;
      const char *ne = ns;
      while (*ne && (isalnum((unsigned char)*ne) || *ne == '_')) ne++;
      size_t nlen = (size_t)(ne - ns);
      if (nlen > 0 && nlen < 63 && strncmp(ne, " be ", 4) == 0 && n_fixed < 32) {
        memcpy(fixed_names[n_fixed], ns, nlen);
        fixed_names[n_fixed][nlen] = '\0';
        n_fixed++;
      }
    } else {
      for (int i = 0; i < n_fixed; i++) {
        size_t flen = strlen(fixed_names[i]);
        if (len > flen + 4 && strncmp(p, fixed_names[i], flen) == 0 && strncmp(p + flen, " be ", 4) == 0) {
          snprintf(bad_name, bad_cap, "%.60s", fixed_names[i]);
          return 1;
        }
        if (len > flen + 7 && strncmp(p, "be ", 3) == 0 && strncmp(p + 3, fixed_names[i], flen) == 0 && strncmp(p + 3 + flen, " be ", 4) == 0) {
          snprintf(bad_name, bad_cap, "%.60s", fixed_names[i]);
          return 1;
        }
      }
    }
    if (!eol) break;
    p = eol + 1;
  }
  return 0;
}

static int has_v1_shebang(const char *src, size_t slen) {
  return slen >= 9 && strncmp(src, "#!sdev v1", 9) == 0 &&
         (slen == 9 || src[9] == '\n' || src[9] == '\r');
}

static int compile_source_mode(
  int src_mode, const char *script_path, const char *src, size_t slen,
  uint8_t **bc, uint32_t *bc_len, uint8_t **pool, uint32_t *pool_len
) {
  char *err = NULL;
  if (src_mode == 2) {
    if (!compile_cortex_file(script_path, bc, bc_len, pool, pool_len, &err)) {
      fprintf(stderr, "%s\n", err ? err : "Cortex compile error");
      free(err);
      return 0;
    }
    return 1;
  }
  const uint8_t *dbc = BAKED_DRIVER_BC;
  uint32_t dbcl = BAKED_DRIVER_BC_LEN;
  const uint8_t *dpool = BAKED_DRIVER_POOL;
  uint32_t dpl = BAKED_DRIVER_POOL_LEN;
  if (src_mode == 1) {
    char bad_fixed[64];
    if (check_v1_fixed_reassignment(src, bad_fixed, sizeof(bad_fixed))) {
      fprintf(stderr, "sdev: %s: Cannot reassign fixed constant '%s'\n", script_path, bad_fixed);
      return 0;
    }
    if (!ensure_v1_driver(&err)) {
      fprintf(stderr, "sdev: %s: %s\n", script_path, err ? err : "v1 driver error");
      free(err);
      return 0;
    }
    dbc = g_v1_bc; dbcl = g_v1_bc_len; dpool = g_v1_pool; dpl = g_v1_pool_len;
  }
  if (!compile_with_driver(dbc, dbcl, dpool, dpl, src, slen, bc, bc_len, pool, pool_len, &err)) {
    fprintf(stderr, "sdev: %s: %s\n", script_path, err ? err : "compile error");
    free(err);
    return 0;
  }
  return 1;
}

int main(int argc, char **argv) {
  // Delegate high-level pure-SDEV CLI subcommands to cli/sdev.sdev if available
  if (argc >= 2 && (is_cli_subcommand(argv[1]) ||
      ((strcmp(argv[1], "help") == 0 || strcmp(argv[1], "--help") == 0) && access("cli/sdev.sdev", R_OK) == 0))) {
    const char *cli_script = "cli/sdev.sdev";
    size_t slen = 0;
    char *src = read_disk_file(cli_script, &slen);
    if (src) {
      uint8_t *bc = NULL, *pool = NULL;
      uint32_t bc_len = 0, pool_len = 0;
      char *err = NULL;
      if (!compile_with_driver(
            BAKED_DRIVER_BC, BAKED_DRIVER_BC_LEN,
            BAKED_DRIVER_POOL, BAKED_DRIVER_POOL_LEN,
            src, slen, &bc, &bc_len, &pool, &pool_len, &err)) {
        fprintf(stderr, "sdev: %s: %s\n", cli_script, err ? err : "compile error");
        free(err);
        free(src);
        return 1;
      }
      free(src);
      Vm vm;
      vm_init(&vm, bc, bc_len, pool, pool_len);
      vm.prog_argc = argc - 1;
      vm.prog_argv = argv + 1;
      vm_run(&vm);
      int code = vm.exit_code;
      vm_destroy(&vm);
      free(bc);
      free(pool);
      return code;
    }
  }

  if (argc < 2 || strcmp(argv[1], "--help") == 0 || strcmp(argv[1], "help") == 0) {
    print_usage();
    return argc < 2 ? 2 : 0;
  }
  if (strcmp(argv[1], "--version") == 0 || strcmp(argv[1], "version") == 0) {
    printf("sdev-vm 4.0.0 (zero-host native seed VM + self-hosted compiler)\n");
    return 0;
  }

  // Subcommand: compile [--v1|--cortex] <file.sdev> [-o out.sdevc]
  if (strcmp(argv[1], "compile") == 0) {
    int c_mode = 0;
    const char *src_path = NULL;
    const char *out_path = NULL;
    for (int i = 2; i < argc; i++) {
      if (strcmp(argv[i], "--v1") == 0) c_mode = 1;
      else if (strcmp(argv[i], "--cortex") == 0) c_mode = 2;
      else if (strcmp(argv[i], "-o") == 0 && i + 1 < argc) out_path = argv[++i];
      else if (!src_path) src_path = argv[i];
    }
    if (!src_path) {
      fprintf(stderr, "usage: sdev-vm compile [--v1|--cortex] <file.sdev> [-o out.sdevc]\n");
      return 2;
    }
    char default_out[512];
    if (!out_path) {
      snprintf(default_out, sizeof(default_out), "%s.sdevc", src_path);
      out_path = default_out;
    }
    size_t slen = 0;
    char *src = read_disk_file(src_path, &slen);
    if (!src) {
      fprintf(stderr, "sdev-vm: cannot read %s\n", src_path);
      return 1;
    }
    if (c_mode == 0) {
      if (has_cortex_shebang(src, slen)) c_mode = 2;
      else if (has_v1_shebang(src, slen)) c_mode = 1;
    }
    uint8_t *bc = NULL, *pool = NULL;
    uint32_t bc_len = 0, pool_len = 0;
    if (!compile_source_mode(c_mode, src_path, src, slen, &bc, &bc_len, &pool, &pool_len)) {
      free(src);
      return 1;
    }
    free(src);
    FILE *f = fopen(out_path, "wb");
    if (!f) {
      fprintf(stderr, "sdev-vm: cannot write %s\n", out_path);
      return 1;
    }
    // SDEVC5: bytecode for 64-bit cells (it may hold PUSH_I64). SDEVC4 files
    // still run: their opcodes mean the same on the 64-bit VM.
    fwrite("SDEVC5", 1, 6, f);
    fwrite(&bc_len, 4, 1, f);
    fwrite(&pool_len, 4, 1, f);
    fwrite(bc, 1, bc_len, f);
    fwrite(pool, 1, pool_len, f);
    fclose(f);
    printf("compiled %s -> %s (%u bytes bytecode, %u bytes pool)\n", src_path, out_path, bc_len, pool_len);
    free(bc);
    free(pool);
    return 0;
  }

  // Subcommand: run-bc <file.sdevc> [args...]
  if (strcmp(argv[1], "run-bc") == 0) {
    if (argc < 3) {
      fprintf(stderr, "usage: sdev-vm run-bc <file.sdevc> [args...]\n");
      return 2;
    }
    size_t flen = 0;
    uint8_t *buf = (uint8_t *)read_disk_file(argv[2], &flen);
    if (!buf || flen < 14 || (memcmp(buf, "SDEVC5", 6) != 0 && memcmp(buf, "SDEVC4", 6) != 0)) {
      fprintf(stderr, "sdev-vm: %s is not a valid SDEVC5 (or SDEVC4) container\n", argv[2]);
      free(buf);
      return 1;
    }
    uint32_t bc_len = load_u32(buf, 6);
    uint32_t pool_len = load_u32(buf, 10);
    if (14U + bc_len + pool_len > flen) {
      fprintf(stderr, "sdev-vm: %s truncated container\n", argv[2]);
      free(buf);
      return 1;
    }
    Vm vm;
    vm_init(&vm, buf + 14U, bc_len, buf + 14U + bc_len, pool_len);
    vm.prog_argc = argc - 3;
    vm.prog_argv = argv + 3;
    vm_run(&vm);
    int code = vm.exit_code;
    vm_destroy(&vm);
    free(buf);
    return code;
  }

  // Subcommand: native <file.sdev> [-o out] [--asm-only]
  if (strcmp(argv[1], "native") == 0) {
    if (argc < 3) {
      fprintf(stderr, "usage: sdev-vm native <file.sdev> [-o out] [--asm-only]\n");
      return 2;
    }
    const char *build_script = "lang/native/build.sdev";
    size_t slen = 0;
    char *src = read_disk_file(build_script, &slen);
    if (!src) {
      fprintf(stderr, "sdev-vm: cannot open %s\n", build_script);
      return 1;
    }
    uint8_t *bc = NULL, *pool = NULL;
    uint32_t bc_len = 0, pool_len = 0;
    char *err = NULL;
    if (!compile_with_driver(
          BAKED_DRIVER_BC, BAKED_DRIVER_BC_LEN,
          BAKED_DRIVER_POOL, BAKED_DRIVER_POOL_LEN,
          src, slen, &bc, &bc_len, &pool, &pool_len, &err)) {
      fprintf(stderr, "sdev: %s: %s\n", build_script, err ? err : "compile error");
      free(err);
      free(src);
      return 1;
    }
    free(src);
    Vm vm;
    vm_init(&vm, bc, bc_len, pool, pool_len);
    vm.prog_argc = argc - 2;
    vm.prog_argv = argv + 2;
    vm_run(&vm);
    int code = vm.exit_code;
    vm_destroy(&vm);
    free(bc);
    free(pool);
    return code;
  }

  // Default / `run`: compile and execute [--v1|--cortex] <file.sdev> [args...]
  int arg_idx = (strcmp(argv[1], "run") == 0) ? 2 : 1;
  int src_mode = 0;
  if (arg_idx < argc && strcmp(argv[arg_idx], "--v1") == 0) {
    src_mode = 1;
    arg_idx++;
  } else if (arg_idx < argc && strcmp(argv[arg_idx], "--cortex") == 0) {
    src_mode = 2;
    arg_idx++;
  }
  if (arg_idx >= argc) {
    print_usage();
    return 2;
  }
  const char *script_path = argv[arg_idx];
  size_t slen = 0;
  char *src = read_disk_file(script_path, &slen);
  if (!src) {
    fprintf(stderr, "sdev-vm: cannot open %s\n", script_path);
    return 1;
  }
  if (src_mode == 0) {
    if (has_cortex_shebang(src, slen)) src_mode = 2;
    else if (has_v1_shebang(src, slen)) src_mode = 1;
  }

  char cortex_root[4096];
  cortex_root[0] = '\0';
  if (src_mode == 2) {
    find_cortex_project_root(script_path, cortex_root, sizeof(cortex_root));
  }

  uint8_t *bc = NULL, *pool = NULL;
  uint32_t bc_len = 0, pool_len = 0;
  if (!compile_source_mode(src_mode, script_path, src, slen, &bc, &bc_len, &pool, &pool_len)) {
    free(src);
    return 1;
  }
  free(src);

  if (src_mode == 2 && cortex_root[0]) {
    if (chdir(cortex_root) != 0) {
      // ignore chdir failure if already inside or inaccessible
    }
  }

  Vm vm;
  vm_init(&vm, bc, bc_len, pool, pool_len);
  vm.prog_argc = argc - (arg_idx + 1);
  vm.prog_argv = argv + (arg_idx + 1);
  vm_run(&vm);
  int code = vm.exit_code;
  vm_destroy(&vm);
  free(bc);
  free(pool);
  return code;
}
