/*
 * SDEV native runtime for Linux AArch64 (ARM64) — freestanding C, no libc.
 *
 * The same runtime as the hand-written x86-64 `runtime.s`, function for
 * function: the same heap layouts, the same text formatting and the same
 * `sdev:` virtual paths, so a native program prints exactly what it prints on
 * x86-64 and on the seed VM.
 *
 *   string = [i64 byte-length][bytes...]
 *   list   = [i64 element-count][i64 elements...]
 *   tome   = [i64 count][i64 magic][i64 cap][pairs*] , pairs = (key, value)*
 *   float  = the raw IEEE-754 bits in a 64-bit word
 *
 * Calling convention (see `arm64.mjs`): generated code keeps its own value
 * stack in x28 and its frame pointer in x29, both callee-saved here, and calls
 * these helpers with the AAPCS64 argument registers x0..x5; every value,
 * floats included, travels as a 64-bit word.
 *
 * Build the checked-in assembly with:  node scripts/build-runtime-arm64.mjs
 * (aarch64-linux-gnu-gcc -O2 -ffreestanding -nostdlib -S). Users need only
 * `as` and `ld`, as on x86-64.
 */

typedef long i64;
typedef unsigned long u64;
typedef unsigned char u8;

#define MAGIC_TOME 0x53444556544F4D45L

/* ------------------------------------------------------------------ */
/* syscalls (Linux AArch64 numbers)                                    */
/* ------------------------------------------------------------------ */

#define SYS_getcwd 17
#define SYS_dup3 24
#define SYS_unlinkat 35
#define SYS_faccessat 48
#define SYS_openat 56
#define SYS_close 57
#define SYS_pipe2 59
#define SYS_getdents64 61
#define SYS_lseek 62
#define SYS_read 63
#define SYS_write 64
#define SYS_exit 93
#define SYS_nanosleep 101
#define SYS_clock_gettime 113
#define SYS_kill 129
#define SYS_getpid 172
#define SYS_clone 220
#define SYS_execve 221
#define SYS_mmap 222
#define SYS_wait4 260
#define AT_FDCWD (-100)

static inline i64 sys6(i64 n, i64 a, i64 b, i64 c, i64 d, i64 e, i64 f) {
  register i64 x8 __asm__("x8") = n;
  register i64 x0 __asm__("x0") = a;
  register i64 x1 __asm__("x1") = b;
  register i64 x2 __asm__("x2") = c;
  register i64 x3 __asm__("x3") = d;
  register i64 x4 __asm__("x4") = e;
  register i64 x5 __asm__("x5") = f;
  __asm__ volatile("svc #0" : "+r"(x0) : "r"(x8), "r"(x1), "r"(x2), "r"(x3), "r"(x4), "r"(x5) : "memory");
  return x0;
}
#define sys3(n, a, b, c) sys6((n), (i64)(a), (i64)(b), (i64)(c), 0, 0, 0)
#define sys4(n, a, b, c, d) sys6((n), (i64)(a), (i64)(b), (i64)(c), (i64)(d), 0, 0)

/* gcc may still emit calls to these for struct copies */
void *memcpy(void *d, const void *s, u64 n) {
  u8 *dd = d;
  const u8 *ss = s;
  while (n--) *dd++ = *ss++;
  return d;
}
void *memset(void *d, int c, u64 n) {
  u8 *dd = d;
  while (n--) *dd++ = (u8)c;
  return d;
}

/* ------------------------------------------------------------------ */
/* state                                                               */
/* ------------------------------------------------------------------ */

u64 sdev_heap_ptr, sdev_heap_end;
i64 sdev_argc;
char **sdev_argv;
char **sdev_envp;
i64 sdev_hdepth;
u64 sdev_hstack[32768 * 3];
u64 sdev_stack_low; /* functions look whether the value stack (x28) is above it */
unsigned int sdev_rng;
i64 sdev_exit_code;

static const struct { i64 n; char s[8]; } EMPTY = { 0, "" };
#define EMPTY_STR ((i64 *)&EMPTY)

static i64 *nz(i64 *s) { return s ? s : EMPTY_STR; }
i64 *sdev_as_text(i64 *v); /* what a text function is handed may be a number, see below */
static u8 *bytes(i64 *s) { return (u8 *)(s + 1); }

static void sdev_die(void);

/* ------------------------------------------------------------------ */
/* memory                                                              */
/* ------------------------------------------------------------------ */

static u64 sdev_heap_low = ~0UL, sdev_heap_high = 0; /* the lowest place it ever got, the highest end */

void *sdev_alloc(i64 size) {
  if (size == 0) size = 8;
  size = (size + 7) & ~7L;
  if (sdev_heap_ptr + size > sdev_heap_end) {
    i64 slab = 268435456; /* 256 MiB, MAP_NORESERVE */
    if (size > slab) slab = size;
    i64 p = sys6(SYS_mmap, 0, slab, 3, 0x4022, -1, 0);
    if (p < 0 && p > -4096) sdev_die();
    if ((u64)p < sdev_heap_low) sdev_heap_low = (u64)p;
    if ((u64)p + slab > sdev_heap_high) sdev_heap_high = (u64)p + slab;
    sdev_heap_ptr = (u64)p;
    sdev_heap_end = (u64)p + slab;
  }
  u64 r = sdev_heap_ptr;
  sdev_heap_ptr += size;
  return (void *)r;
}

/* ------------------------------------------------------------------ */
/* output                                                              */
/* ------------------------------------------------------------------ */

static void write_all(int fd, const u8 *p, i64 n) {
  while (n > 0) {
    i64 w = sys3(SYS_write, fd, p, n);
    if (w <= 0) return;
    p += w;
    n -= w;
  }
}

void sdev_say_str(i64 *s) {
  s = sdev_as_text(s);
  write_all(1, bytes(s), s[0]);
  write_all(1, (const u8 *)"\n", 1);
}

void sdev_say_err(i64 *s) {
  s = sdev_as_text(s);
  write_all(2, bytes(s), s[0]);
  write_all(2, (const u8 *)"\n", 1);
}

/* decimal digits of v into the end of buf; returns the first byte */
static char *decimal(i64 v, char *end) {
  u64 u = v < 0 ? (u64)0 - (u64)v : (u64)v;
  char *p = end;
  do {
    *--p = (char)('0' + u % 10);
    u /= 10;
  } while (u);
  if (v < 0) *--p = '-';
  return p;
}

void sdev_say_int(i64 v) {
  char buf[32];
  buf[31] = '\n';
  char *p = decimal(v, buf + 31);
  write_all(1, (u8 *)p, buf + 32 - p);
}

/* ------------------------------------------------------------------ */
/* strings                                                             */
/* ------------------------------------------------------------------ */

i64 *sdev_empty(void) {
  i64 *r = sdev_alloc(8);
  r[0] = 0;
  return r;
}

static i64 *make_str(const u8 *p, i64 n) {
  i64 *r = sdev_alloc(8 + n);
  r[0] = n;
  for (i64 i = 0; i < n; i++) bytes(r)[i] = p[i];
  return r;
}

i64 *sdev_concat(i64 *a, i64 *b) {
  a = sdev_as_text(a);
  b = sdev_as_text(b);
  i64 *r = sdev_alloc(8 + a[0] + b[0]);
  r[0] = a[0] + b[0];
  for (i64 i = 0; i < a[0]; i++) bytes(r)[i] = bytes(a)[i];
  for (i64 i = 0; i < b[0]; i++) bytes(r)[a[0] + i] = bytes(b)[i];
  return r;
}

i64 *sdev_chr(i64 code) {
  i64 *r = sdev_alloc(9);
  r[0] = 1;
  bytes(r)[0] = (u8)code;
  return r;
}

i64 *sdev_str_int(i64 v) {
  char buf[32];
  char *p = decimal(v, buf + 32);
  return make_str((u8 *)p, buf + 32 - p);
}

i64 sdev_str_eq(i64 *a, i64 *b) {
  a = nz(a);
  b = nz(b);
  if (a[0] != b[0]) return 0;
  for (i64 i = 0; i < a[0]; i++)
    if (bytes(a)[i] != bytes(b)[i]) return 0;
  return 1;
}

/* `is` where one side is a text and the other may be a number: a value that
   cannot be the place of a text is none. A text lies in the program itself or
   in memory from sdev_alloc; 0 reads as the empty text. */
extern const u8 __executable_start[], _end[];
static int can_be_text(i64 *s) {
  u64 v = (u64)s;
  if (v == 0) return 1;
  if (v >= sdev_heap_low) return v < sdev_heap_high;
  return v >= (u64)__executable_start && v < (u64)_end - 7;
}
i64 sdev_text_is(i64 *a, i64 *b) {
  return can_be_text(a) && can_be_text(b) ? sdev_str_eq(a, b) : a == b;
}

static int in_heap(i64 *v) { return (u64)v >= sdev_heap_low && (u64)v < sdev_heap_high; }

/* The text v is, or the one it is written as: `upper(v)` with 7 in v. A text
   that the program itself brings ends before sdev_texts_end, which the
   generators put behind the last one. A pattern between about 1e-19 and 1e19 is
   a decimal: whole numbers of that size (above 4e18) hardly occur. */
extern const u8 sdev_texts_end[];
i64 *sdev_str_float(u64 bits);
i64 *sdev_as_text(i64 *v) {
  if (in_heap(v)) return v;
  if (!v) return EMPTY_STR;
  u64 n = (u64)v, end = (u64)sdev_texts_end - 8;
  if (n >= (u64)__executable_start && n <= end && (u64)v[0] <= end - n) return v;
  return (n >> 52 & 2047) - 960 < 128 ? sdev_str_float(n) : sdev_str_int((i64)n);
}

/* How long a text, list or tome is; 0 for a number. */
i64 sdev_len(i64 *v) {
  if (in_heap(v)) return v[0];
  i64 *s = sdev_as_text(v);
  return s == v ? s[0] : 0;
}

/* The byte at i of a text; nobody checks the place. */
i64 sdev_ord(i64 *s, i64 i) { return bytes(sdev_as_text(s))[i]; }

/* a + b, where both may be a text or a number: joined when one is a text, with 0 as
   "0", and added otherwise. */
i64 *sdev_concat(i64 *a, i64 *b);
i64 *sdev_plus(i64 *a, i64 *b) {
  int text = (a && (in_heap(a) || sdev_as_text(a) == a)) || (b && (in_heap(b) || sdev_as_text(b) == b));
  if (!text) return (i64 *)((i64)a + (i64)b);
  return sdev_concat(a ? a : sdev_str_int(0), b ? b : sdev_str_int(0));
}

/* Is v a decimal? One other than 0 looks like a whole number above 4.5e15 or below -4.5e15,
   which hardly occur; this is asked only where decimals can be. */
static int is_decimal(u64 v) {
  u64 high = v >> 52 & 2047;
  if (high != 2047) return high != 0 || v == 0x8000000000000000UL;
  return !(v >> 63) || v == 0xFFF0000000000000UL || v == 0xFFF8000000000000UL;
}
static int is_text(i64 *v) { return v && (in_heap(v) || sdev_as_text(v) == v); }

/* v, a decimal or a whole number, as a decimal. */
static double as_double(i64 v) { union { i64 i; double d; } u; u.i = v; return is_decimal((u64)v) ? u.d : (double)v; }
static i64 as_bits(double d) { union { i64 i; double d; } u; u.d = d; return u.i; }
i64 sdev_to_dec(i64 v) { return as_bits(as_double(v)); }

/* The text v is written as: a decimal, a whole number or, when `may` is odd, a text, which stays. */
i64 *sdev_spell(i64 v, i64 may) {
  if (is_decimal((u64)v)) return sdev_str_float((u64)v);
  return may & 1 && is_text((i64 *)v) ? (i64 *)v : sdev_str_int(v);
}

/* What is left of x after taking y away as often as possible, exactly ($fmod in seed.wat). */
static double left_over(double x, double y) {
  u64 a = (u64)as_bits(x), b = (u64)as_bits(y) << 1 >> 1, sign = a >> 63 << 63, inf = 2047UL << 52, one = 1UL << 52;
  a ^= sign;
  if (!b || a >= inf || b > inf) return 0.0 / 0.0;
  if (a < b) return x;
  i64 ea = a >> 52, eb = b >> 52;
  a &= one - 1; b &= one - 1;
  if (ea) a |= one; else ea = 1;
  if (eb) b |= one; else eb = 1;
  int n = __builtin_clzl(a) - 11, m = __builtin_clzl(b) - 11;
  a <<= n; ea -= n; b <<= m; eb -= m;
  for (;; a <<= 1, ea--) {
    if (a >= b) a -= b;
    if (!a || ea <= eb) break;
  }
  if (a) {
    n = __builtin_clzl(a) - 11;
    a <<= n; eb -= n;
    a = eb > 0 ? (a & (one - 1)) + ((u64)eb << 52) : a >> (1 - eb);
  }
  union { u64 i; double d; } u; u.i = a | sign; return u.d;
}
/* 21 a % b, 22 the smaller, 23 the larger of two decimals; 24 how far a is from 0 */
static double decimals(double x, double y, i64 what) {
  double r;
  switch (what) {
    case 21: return left_over(x, y);
    case 22: __asm__("fmin %d0, %d1, %d2" : "=w"(r) : "w"(x), "w"(y)); return r;
    case 23: __asm__("fmax %d0, %d1, %d2" : "=w"(r) : "w"(x), "w"(y)); return r;
  }
  return __builtin_fabs(x);
}
i64 sdev_decimals(i64 a, i64 b, i64 what) {
  union { i64 i; double d; } x, y; x.i = a; y.i = b;
  return as_bits(decimals(x.d, y.d, what));
}
/* The sum of decimals and whole numbers: a whole number up to the first decimal. */
static i64 total(i64 *l) {
  i64 n = l[0], i = 1, sum = 0;
  for (; i <= n && !is_decimal((u64)l[i]); i++) sum += l[i];
  if (i > n) return sum;
  double all = (double)sum;
  for (; i <= n; i++) all += as_double(l[i]);
  return as_bits(all);
}
i64 sdev_sum_dec(i64 *l) {
  double all = 0;
  for (i64 i = 1; i <= l[0]; i++) { union { i64 i; double d; } u; u.i = l[i]; all += u.d; }
  return as_bits(all);
}

/* + - * / < > is, for what 14 to 20, where each side may be a decimal, a whole number or,
   for `+` and `is`, a text; then 21 %, 22 min, 23 max, 24 abs of a, 25 the sum of the list a, 26 <= and 27 >=. */
i64 sdev_either(i64 a, i64 b, i64 what) {
  if (what == 25) return total((i64 *)a);
  if (!is_decimal((u64)a) && !is_decimal((u64)b)) {
    switch (what) {
      case 14: return (i64)sdev_plus((i64 *)a, (i64 *)b);
      case 15: return a - b;
      case 16: return a * b;
      case 17: return b == 0 ? 0 : b == -1 ? -a : a / b;
      case 18: return a < b;
      case 19: return a > b;
      case 21: return b == 0 || b == -1 ? 0 : a % b;
      case 22: return a < b ? a : b;
      case 23: return a > b ? a : b;
      case 24: return a < 0 ? -a : a;
      case 26: return a <= b;
      case 27: return a >= b;
    }
    return a == b || sdev_text_is((i64 *)a, (i64 *)b);
  }
  if ((what == 14 || what == 20) && (is_text((i64 *)a) || is_text((i64 *)b)))
    return what == 20 ? 0 : (i64)sdev_concat(sdev_spell(a, 1), sdev_spell(b, 1));
  double x = as_double(a), y = as_double(b);
  switch (what) {
    case 14: return as_bits(x + y);
    case 15: return as_bits(x - y);
    case 16: return as_bits(x * y);
    case 17: return as_bits(x / y);
    case 18: return x < y;
    case 19: return x > y;
    case 21: case 22: case 23: case 24: return as_bits(decimals(x, y, what));
    case 26: return x <= y;
    case 27: return x >= y;
  }
  return x == y;
}

i64 sdev_index_of(i64 *hay, i64 *needle) {
  hay = sdev_as_text(hay);
  needle = sdev_as_text(needle);
  i64 n = hay[0], m = needle[0];
  for (i64 i = 0; i + m <= n; i++) {
    i64 j = 0;
    while (j < m && bytes(hay)[i + j] == bytes(needle)[j]) j++;
    if (j == m) return i;
  }
  return -1;
}

i64 sdev_contains(i64 *hay, i64 *needle) { return sdev_index_of(hay, needle) >= 0; }

i64 *sdev_substr(i64 *s, i64 start, i64 len) {
  s = sdev_as_text(s);
  i64 n = s[0];
  if (start < 0) start = 0;
  if (start > n) start = n;
  if (len < 0) len = 0;
  if (len > n - start) len = n - start;
  if (len == n) return s; /* all of it: no copy, as in runtime.s */
  return make_str(bytes(s) + start, len);
}

i64 *sdev_upper(i64 *s) {
  s = sdev_as_text(s);
  i64 *r = make_str(bytes(s), s[0]);
  for (i64 i = 0; i < r[0]; i++)
    if (bytes(r)[i] >= 'a' && bytes(r)[i] <= 'z') bytes(r)[i] -= 32;
  return r;
}

i64 *sdev_lower(i64 *s) {
  s = sdev_as_text(s);
  i64 *r = make_str(bytes(s), s[0]);
  for (i64 i = 0; i < r[0]; i++)
    if (bytes(r)[i] >= 'A' && bytes(r)[i] <= 'Z') bytes(r)[i] += 32;
  return r;
}

i64 *sdev_trim(i64 *s) {
  s = sdev_as_text(s);
  i64 a = 0, e = s[0];
  while (a < e && bytes(s)[a] <= 32) a++;
  while (e > a && bytes(s)[e - 1] <= 32) e--;
  return sdev_substr(s, a, e - a);
}

i64 *sdev_split(i64 *s, i64 *sep);
i64 *sdev_join(i64 *list, i64 *sep);

i64 *sdev_replace(i64 *s, i64 *from, i64 *to) {
  s = sdev_as_text(s);
  from = sdev_as_text(from);
  return from[0] == 0 ? s : sdev_join(sdev_split(s, from), to);
}

i64 *sdev_split(i64 *s, i64 *sep) {
  s = sdev_as_text(s);
  sep = sdev_as_text(sep);
  i64 *list = sdev_alloc((s[0] + 2) * 8);
  i64 count = 0, from = 0;
  const char *text = (const char *)(s + 1), *mark = (const char *)(sep + 1);
  if (sep[0] == 0) { /* byte by byte */
    for (; count < s[0]; count++) list[1 + count] = (i64)sdev_substr(s, count, 1);
    list[0] = count;
    return list;
  }
  for (i64 i = 0; i + sep[0] <= s[0];) {
    i64 k = 0;
    while (k < sep[0] && text[i + k] == mark[k]) k++;
    if (k < sep[0]) {
      i++;
      continue;
    }
    list[1 + count++] = (i64)sdev_substr(s, from, i - from);
    from = i += sep[0];
  }
  list[1 + count++] = (i64)sdev_substr(s, from, s[0] - from);
  list[0] = count;
  return list;
}

/* The list, or a copy with texts in place of the items that are none. */
static i64 *as_texts(i64 *list) {
  if (!in_heap(list)) return EMPTY_STR;
  i64 *own = list;
  for (i64 i = 1; i <= list[0]; i++) {
    i64 *item = (i64 *)list[i], *text = sdev_as_text(item);
    if (text == item || !item) continue;
    if (own == list) {
      own = sdev_alloc(8 + 8 * list[0]);
      for (i64 k = 0; k <= list[0]; k++) own[k] = list[k];
    }
    own[i] = (i64)text;
  }
  return own;
}

i64 *sdev_join(i64 *list, i64 *sep) {
  list = as_texts(list);
  sep = sdev_as_text(sep);
  i64 n = list[0], total = 0;
  for (i64 i = 0; i < n; i++) total += nz((i64 *)list[1 + i])[0] + (i ? sep[0] : 0);
  i64 *out = sdev_alloc(8 + total);
  out[0] = total;
  char *to = (char *)(out + 1);
  for (i64 i = 0; i < n; i++) {
    for (i64 k = 0; i && k < sep[0]; k++) *to++ = ((char *)(sep + 1))[k];
    i64 *part = nz((i64 *)list[1 + i]);
    for (i64 k = 0; k < part[0]; k++) *to++ = ((char *)(part + 1))[k];
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* tomes                                                               */
/* ------------------------------------------------------------------ */

i64 *sdev_tnew(void) {
  i64 *t = sdev_alloc(160);
  t[0] = 0;
  t[1] = MAGIC_TOME;
  t[2] = 8;
  t[3] = (i64)(t + 4);
  return t;
}

i64 sdev_tfind(i64 *t, i64 *k) {
  i64 *pairs = (i64 *)t[3];
  for (i64 i = 0; i < t[0]; i++)
    if (sdev_str_eq((i64 *)pairs[2 * i], k)) return i;
  return -1;
}

i64 *sdev_tset(i64 *t, i64 *k, i64 v) {
  k = sdev_as_text(k);
  i64 i = sdev_tfind(t, k);
  if (i >= 0) {
    ((i64 *)t[3])[2 * i + 1] = v;
    return t;
  }
  if (t[0] >= t[2]) {
    i64 cap = t[2] * 2;
    i64 *np = sdev_alloc(cap * 16);
    i64 *op = (i64 *)t[3];
    for (i64 j = 0; j < t[0] * 2; j++) np[j] = op[j];
    t[2] = cap;
    t[3] = (i64)np;
  }
  i64 *pairs = (i64 *)t[3];
  pairs[2 * t[0]] = (i64)k;
  pairs[2 * t[0] + 1] = v;
  t[0]++;
  return t;
}

i64 sdev_tget(i64 *t, i64 *k) {
  k = sdev_as_text(k);
  i64 i = sdev_tfind(t, k);
  return i < 0 ? 0 : ((i64 *)t[3])[2 * i + 1];
}

i64 sdev_thas(i64 *t, i64 *k) { return sdev_tfind(t, sdev_as_text(k)) >= 0; }

static i64 *tome_column(i64 *t, int col) {
  i64 *l = sdev_alloc(8 + 8 * t[0]);
  l[0] = t[0];
  for (i64 i = 0; i < t[0]; i++) l[1 + i] = ((i64 *)t[3])[2 * i + col];
  return l;
}
i64 *sdev_tkeys(i64 *t) { return tome_column(t, 0); }
i64 *sdev_tvals(i64 *t) { return tome_column(t, 1); }

i64 sdev_lget(i64 *l, i64 i) {
  if (l[1] == MAGIC_TOME) return sdev_tget(l, (i64 *)i);
  return l[1 + i];
}
i64 *sdev_lset(i64 *l, i64 i, i64 v) {
  if (l[1] == MAGIC_TOME) return sdev_tset(l, (i64 *)i, v);
  l[1 + i] = v;
  return l;
}

/* ------------------------------------------------------------------ */
/* floats — raw bits in, raw bits out                                  */
/* ------------------------------------------------------------------ */

static double F(u64 b) {
  union { u64 u; double d; } x = { .u = b };
  return x.d;
}
static u64 B(double d) {
  union { u64 u; double d; } x = { .d = d };
  return x.u;
}

/* A decimal as `say` prints it everywhere else: the shortest digits that read
   back as the same double, the nearest to it when several do, set out as
   JavaScript does. All the arithmetic is on whole numbers of `n` words. With
   x = r / s: m is the distance (in the same units) to halfway to the next
   smaller double, p to halfway to the next larger one; both halves belong to
   x when its last bit is even. r, m and p lie side by side, so times10 can
   take them in one go. */
static void times10(u64 *a, i64 count) {
  u64 carry = 0;
  for (i64 i = 0; i < count; i++) {
    unsigned __int128 t = (unsigned __int128)a[i] * 10 + carry;
    a[i] = (u64)t;
    carry = (u64)(t >> 64);
  }
}

/* the sign of a + b - c */
static i64 weigh(const u64 *a, const u64 *b, const u64 *c, i64 n) {
  __int128 t = 0;
  u64 rest = 0;
  for (i64 i = 0; i < n; i++) {
    t = (t >> 64) + a[i] + b[i] - c[i];
    rest |= (u64)t;
  }
  return t < 0 ? -1 : (t >> 64) != 0 || rest != 0;
}

i64 *sdev_str_float(u64 bits) {
  u8 out[32], digit[24];
  i64 at = 0;
  i64 e = (i64)(bits >> 52 & 0x7FF);
  u64 f = bits & 0xFFFFFFFFFFFFFUL;
  if (e == 0x7FF && f) return make_str((const u8 *)"NaN", 3);
  if ((bits << 1) == 0) return make_str((const u8 *)"0", 1);
  if (bits >> 63) out[at++] = '-';
  if (e == 0x7FF) {
    for (int i = 0; i < 8; i++) out[at++] = (u8)"Infinity"[i];
    return make_str(out, at);
  }
  /* a power of two has its smaller neighbour at half the distance */
  i64 wide = f == 0 && e > 1;
  if (e) f |= 1UL << 52;
  else e = 1;
  e -= 1075;
  i64 up = e > 0 ? e : 0, down = up - e;
  i64 n = (up + down + 128) >> 6;
  u64 big[18 * 5];
  for (i64 i = 0; i < n * 5; i++) big[i] = 0;
  u64 *r = big, *m = r + n, *p = m + n, *s = p + n, *zero = s + n;
  i64 by = up + 1 + wide;
  r[by >> 6] = f << (by & 63);
  r[(by >> 6) + 1] = f >> 1 >> (~by & 63);
  m[up >> 6] = 1UL << (up & 63);
  p[(up + wide) >> 6] = 1UL << ((up + wide) & 63);
  by = down + 1 + wide;
  s[by >> 6] = 1UL << (by & 63);

  /* `reach`: what weigh gives at least when a + b reaches c */
  i64 reach = (i64)(f & 1);
  i64 point = 0; /* x = 0.digits * 10^point */
  while (weigh(r, p, s, n) >= reach) {
    times10(s, n);
    point++;
  }
  for (;;) {
    times10(r, 3 * n);
    if (weigh(r, p, s, n) >= reach) break;
    point--;
  }
  i64 count = 0;
  for (;;) {
    i64 d = 0;
    while (weigh(r, zero, s, n) >= 0) {
      u64 borrow = 0;
      for (i64 i = 0; i < n; i++) {
        unsigned __int128 t = (unsigned __int128)r[i] - s[i] - borrow;
        r[i] = (u64)t;
        borrow = (u64)(t >> 64) & 1;
      }
      d++;
    }
    int low = weigh(m, zero, r, n) >= reach;
    int high = weigh(r, p, s, n) >= reach;
    if (high) {
      i64 half = low ? weigh(r, r, s, n) : 1;
      if (half > 0 || (half == 0 && (d & 1))) d++;
    }
    digit[count++] = (u8)('0' + d);
    if (low | high) break;
    times10(r, 3 * n);
  }

  i64 i = 0;
  if (point > 21 || point < -5) {
    out[at++] = digit[i++];
    if (count > 1) out[at++] = '.';
    while (i < count) out[at++] = digit[i++];
    out[at++] = 'e';
    i64 ten = point - 1;
    out[at++] = ten < 0 ? '-' : '+';
    if (ten < 0) ten = -ten;
    if (ten >= 100) out[at++] = (u8)('0' + ten / 100);
    if (ten >= 10) out[at++] = (u8)('0' + ten / 10 % 10);
    out[at++] = (u8)('0' + ten % 10);
    return make_str(out, at);
  }
  if (point <= 0) {
    out[at++] = '0';
    out[at++] = '.';
    while (point++ < 0) out[at++] = '0';
    while (i < count) out[at++] = digit[i++];
    return make_str(out, at);
  }
  while (i < count || i < point) {
    if (i == point) out[at++] = '.';
    out[at++] = i < count ? digit[i] : '0';
    i++;
  }
  return make_str(out, at);
}

void sdev_say_float(u64 bits) { sdev_say_str(sdev_str_float(bits)); }



u64 sdev_ffloor(u64 b) {
  double x = F(b);
  i64 t = (i64)x;
  if ((double)t > x) t--;
  return B((double)t);
}

u64 sdev_fceil(u64 b) {
  double x = F(b);
  i64 t = (i64)x;
  if (x > (double)t) t++;
  return B((double)t);
}

/* Halves go to the even neighbour (f64.nearest), like the seed VM, the
   x86-64 runtime and the bare-metal targets. */
u64 sdev_fround(u64 b) {
  double r;
  __asm__("frintn %d0, %d1" : "=w"(r) : "w"(F(b)));
  return B(r);
}

/* --- elementary functions (x87 does these in hardware on x86-64) --- */

static double dsqrt(double x) {
  double r;
  __asm__("fsqrt %d0, %d1" : "=w"(r) : "w"(x));
  return r;
}

static const double LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10;
static const double INV_LN2 = 1.44269504088896338700e+00;

static double scale2(double x, i64 k) {
  /* x * 2^k without overflow in the exponent field for the ranges we use */
  while (k > 1000) { x *= 8.98846567431157953865e+307; k -= 1023; }
  while (k < -1000) { x *= 2.22507385850720138309e-308; k += 1022; }
  return x * F((u64)(k + 1023) << 52);
}

static double dexp(double x) {
  if (x != x) return x;
  if (x > 709.8) return F(0x7FF0000000000000UL);
  if (x < -745.2) return 0.0;
  double kd = x * INV_LN2;
  i64 k = (i64)(kd < 0 ? kd - 0.5 : kd + 0.5);
  double r = (x - (double)k * LN2_HI) - (double)k * LN2_LO;
  /* e^r, |r| <= 0.35: Taylor to 1e-17 */
  double term = 1.0, sum = 1.0;
  for (int n = 1; n < 22; n++) {
    term *= r / n;
    sum += term;
  }
  return scale2(sum, k);
}

static double dlog(double x) {
  if (x != x || x < 0.0) return F(0x7FF8000000000000UL);
  if (x == 0.0) return F(0xFFF0000000000000UL);
  if (x == F(0x7FF0000000000000UL)) return x;
  u64 b = B(x);
  i64 e = (i64)((b >> 52) & 0x7FF);
  if (e == 0) { /* subnormal */
    x *= 18014398509481984.0; /* 2^54 */
    b = B(x);
    e = (i64)((b >> 52) & 0x7FF) - 54;
  }
  e -= 1023;
  double m = F((b & 0x000FFFFFFFFFFFFFUL) | 0x3FF0000000000000UL); /* [1,2) */
  if (m > 1.41421356237309504880) {
    m *= 0.5;
    e++;
  }
  double s = (m - 1.0) / (m + 1.0), s2 = s * s, term = s, sum = 0.0;
  for (int n = 1; n < 60; n += 2) {
    sum += term / n;
    term *= s2;
  }
  return 2.0 * sum + (double)e * LN2_HI + (double)e * LN2_LO;
}

static double dpow(double x, double y) {
  if (y == 0.0) return 1.0;
  if (y == 0.5 && x >= 0.0) return dsqrt(x);
  double ay = y < 0 ? -y : y;
  if (ay <= 64.0 && (double)(i64)ay == ay) {
    /* whole exponents exactly, like the x87 path gives them */
    double r = 1.0, p = x;
    i64 n = (i64)ay;
    while (n) {
      if (n & 1) r *= p;
      p *= p;
      n >>= 1;
    }
    return y < 0 ? 1.0 / r : r;
  }
  return dexp(y * dlog(x));
}

/* sin/cos on [-pi/4, pi/4] after reduction by pi/2 (three-part constant) */
static const double PIO2_1 = 1.57079632673412561417e+00, PIO2_2 = 6.07710050650619224932e-11,
                    PIO2_3 = 2.02226624879595063154e-21, TWO_OVER_PI = 6.36619772367581382433e-01;

static double ksin(double r) {
  double r2 = r * r, term = r, sum = r;
  for (int n = 1; n < 12; n++) {
    term *= -r2 / ((2 * n) * (2 * n + 1));
    sum += term;
  }
  return sum;
}
static double kcos(double r) {
  double r2 = r * r, term = 1.0, sum = 1.0;
  for (int n = 1; n < 12; n++) {
    term *= -r2 / ((2 * n - 1) * (2 * n));
    sum += term;
  }
  return sum;
}
static double reduce(double x, i64 *q) {
  double kd = x * TWO_OVER_PI;
  i64 k = (i64)(kd < 0 ? kd - 0.5 : kd + 0.5);
  *q = k & 3;
  return ((x - (double)k * PIO2_1) - (double)k * PIO2_2) - (double)k * PIO2_3;
}
static double dsin(double x) {
  i64 q;
  double r = reduce(x, &q);
  switch (q) {
    case 0: return ksin(r);
    case 1: return kcos(r);
    case 2: return -ksin(r);
    default: return -kcos(r);
  }
}
static double dcos(double x) {
  i64 q;
  double r = reduce(x, &q);
  switch (q) {
    case 0: return kcos(r);
    case 1: return -ksin(r);
    case 2: return -kcos(r);
    default: return ksin(r);
  }
}

u64 sdev_fsqrt(u64 b) { return B(dsqrt(F(b))); }
u64 sdev_fsin(u64 b) { return B(dsin(F(b))); }
u64 sdev_fcos(u64 b) { return B(dcos(F(b))); }
u64 sdev_ftan(u64 b) { return B(dsin(F(b)) / dcos(F(b))); }
u64 sdev_flog(u64 b) { return B(dlog(F(b))); }
u64 sdev_fexp(u64 b) { return B(dexp(F(b))); }
u64 sdev_fpow(u64 base, u64 ex) { return B(dpow(F(base), F(ex))); }
u64 sdev_fabs(u64 b) { return b & 0x7FFFFFFFFFFFFFFFUL; }
u64 sdev_fneg(u64 b) { return b ^ 0x8000000000000000UL; }
u64 sdev_i2f(i64 v) { return B((double)v); }
i64 sdev_f2i(u64 b) { return (i64)F(b); }

i64 sdev_fbyte(u64 b, i64 i) {
  if (i < 0 || i > 7) return 0;
  return (i64)((b >> (i * 8)) & 0xFF);
}

/* xorshift32, matching the seed VM */
u64 sdev_random(void) {
  unsigned int x = sdev_rng ? sdev_rng : 2463534242u;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  sdev_rng = x;
  return B((double)x / 4294967296.0);
}

/* The decimal nearest to a text like " -12.5e3": vm_s2f in sdev-vm.c, where it is
   explained. (runtime-arm64.s has this and sdev_int by hand.) */
u64 sdev_num(i64 *s) {
  typedef unsigned int u32;
  s = sdev_as_text(s);
  const u8 *p = bytes(s), *stop = p + s[0];
  u32 w[200];
  int end = 118, count = 0, k = 0, after = 0, more = 0;
  u64 bits = 0, sign = 0;
  while (p < stop && (*p == ' ' || *p == '\t' || *p == '\n' || *p == '\r')) p++;
  if (p < stop && (*p == '-' || *p == '+')) sign = (u64)(*p++ == '-') << 63;
  for (; p < stop; p++) {
    u32 c = (u32)*p - '0';
    if (*p == '.' && !after) { after = 1; continue; }
    if (c > 9U) break;
    if (count >= 770) { more |= c != 0; k += 1 - after; continue; }
    k -= after;
    if (!count && !c) continue;
    count++;
    u64 t = (u64)c << 32;
    for (int i = 118; i < end; i++) { t = (t >> 32) + (u64)w[i] * 10U; w[i] = (u32)t; }
    if (t >> 32) w[end++] = (u32)(t >> 32);
  }
  if (stop - p > 1 && (*p | 32) == 'e') {
    int minus = *++p == '-', e = 0;
    if (minus || *p == '+') p++;
    for (; p < stop && (u32)*p - '0' <= 9U; p++) if (e < 100000000) e = e * 10 + (*p - '0');
    k += minus ? -e : e;
  }
  if (count && count + k > 309) bits = 0x7FFULL << 52;
  else if (count && count + k > -324) {
    int low = 115 - (k < 0 ? (-k * 27) >> 8 : 0);
    for (int i = low; i < 118; i++) w[i] = 0;
    while (k) {
      u32 step = 1;
      u64 t = 0;
      int down = k < 0;
      for (; k && step < 1000000000U; k += down ? 1 : -1) step *= 10U;
      if (down) {
        for (int i = end - 1; i >= low; i--) {
          t = t << 32 | w[i];
          w[i] = (u32)(t / step);
          t %= step;
        }
        more |= t != 0;
        if (!w[end - 1]) end--;
      } else {
        for (int i = low; i < end; i++) { t = (t >> 32) + (u64)w[i] * step; w[i] = (u32)t; }
        if (t >> 32) w[end++] = (u32)(t >> 32);
      }
    }
    /* the top 64 bits, and whether anything is below them */
    int z = 0, drop = 11;
    while (!(w[end - 1] << z >> 31)) z++;
    u64 rest = (u64)w[end - 3] << z;
    u64 top = ((u64)w[end - 1] << 32 | w[end - 2]) << z | rest >> 32;
    more |= (u32)rest != 0;
    for (int i = low; i < end - 3; i++) more |= w[i] != 0;
    int e = 32 * (end - 118) + 1021 - z;
    if (e < 0) { drop -= e; e = 0; }
    if (e > 2045) bits = 0x7FFULL << 52;
    else if (drop <= 64) {
      if (drop < 64) { bits = top >> drop; top <<= 64 - drop; }
      bits += (u64)e << 52;
      if (top > 1ULL << 63 || (top == 1ULL << 63 && (more || (bits & 1U)))) bits++;
    }
  }
  return bits | sign;
}

/* The whole number a text starts with, without point or exponent. */
i64 sdev_int(i64 *s) {
  s = sdev_as_text(s);
  const u8 *p = bytes(s), *stop = p + s[0];
  u64 v = 0;
  int minus = 0;
  while (p < stop && (*p == ' ' || *p == '\t' || *p == '\n' || *p == '\r')) p++;
  if (p < stop && *p == '-') { minus = 1; p++; }
  for (; p < stop && *p >= '0' && *p <= '9'; p++) v = v * 10 + (u64)(*p - '0');
  return (i64)(minus ? 0 - v : v);
}

/* ------------------------------------------------------------------ */
/* sequences                                                           */
/* ------------------------------------------------------------------ */

i64 *sdev_range(i64 n) {
  if (n < 0) n = 0;
  i64 *l = sdev_alloc(8 + 8 * n);
  l[0] = n;
  for (i64 i = 0; i < n; i++) l[1 + i] = i;
  return l;
}

i64 sdev_sum(i64 *l) {
  i64 t = 0;
  for (i64 i = 0; i < l[0]; i++) t += l[1 + i];
  return t;
}

/* ------------------------------------------------------------------ */
/* errors: try_push / try_pop here, sdev_throw in assembly below      */
/* ------------------------------------------------------------------ */

/* calls or attempts have no room left: the program throws */
static const struct { i64 n; char s[80]; } TOO_DEEP = { 78, "too many calls inside each other: a function probably calls itself without end" };
__attribute__((noreturn)) void sdev_throw(i64 *msg);
void sdev_too_deep(void) { sdev_throw((i64 *)&TOO_DEEP); }

void sdev_try_push(u64 handler, u64 vsp, u64 fp) {
  if (sdev_hdepth >= 32768) sdev_too_deep();
  sdev_hstack[3 * sdev_hdepth] = handler;
  sdev_hstack[3 * sdev_hdepth + 1] = vsp;
  sdev_hstack[3 * sdev_hdepth + 2] = fp;
  sdev_hdepth++;
}

void sdev_try_pop(void) {
  if (sdev_hdepth > 0) sdev_hdepth--;
}

static const struct { i64 n; char s[16]; } UNCAUGHT = { 10, "uncaught: " };

void sdev_uncaught(i64 *msg) {
  sdev_say_str(sdev_concat((i64 *)&UNCAUGHT, msg));
  sys3(SYS_exit, 1, 0, 0);
}

/* Calculates with whole lists: runtime.s says what `what` and the job mean, and in which
   order decimals are added. (runtime-arm64.s has this by hand, two decimals at a time.) */
typedef union { i64 i; double f; } cell;
/* A product rounded on its own: C compilers may join x * y + z into one step (on ARM they do
   so unasked), and that gives other last digits than the other engines. */
static double lane_times(double x, double y) { volatile double p = x * y; return p; }
static double lane_two(i64 op, double x, double y) {
  switch (op) {
    case 1: case 7: return x + y;
    case 2: return x - y;
    case 3: case 8: return x * y;
    case 4: return x / y;
    case 5: return x < y ? x : y;
    default: return x > y ? x : y;
  }
}
static i64 lane_int(i64 op, i64 x, i64 y) {
  switch (op) {
    case 1: case 7: return x + y;
    case 2: return x - y;
    case 3: case 8: return x * y;
    case 4: return y == 0 ? 0 : x / y;
    case 5: return x < y ? x : y;
    default: return x > y ? x : y;
  }
}
i64 sdev_lanes(i64 what, i64 *job) {
  i64 op = what & 31, n = job[1];
  cell *d = (cell *)job[2] + 1 + job[3], *a = (cell *)job[4] + 1 + job[5], *b = (cell *)job[6] + 1 + job[7], k = { 0 };
  if (job[8]) k = ((cell *)job[8])[1];
  if (what & 32) {
    i64 r = op >= 18 ? a[0].i : 0;
    for (i64 i = 0; i < n; i++) {
      if (op <= 6) d[i].i = lane_int(op, a[i].i, b[i].i);
      else if (op <= 8) d[i].i = lane_int(op, a[i].i, k.i);
      else if (op == 9) d[i].i = a[i].i + b[i].i * k.i;
      else if (op == 10) d[i].i = k.i;
      else r = op == 16 ? r + a[i].i : op == 17 ? r + a[i].i * b[i].i : lane_int(op - 13, a[i].i, r);
    }
    if (op >= 16) d[0].i = r;
    return 0;
  }
  if (op < 16) {
    for (i64 i = 0; i < n; i++) d[i].f = op <= 6 ? lane_two(op, a[i].f, b[i].f) : op <= 8 ? lane_two(op, a[i].f, k.f) : op == 9 ? a[i].f + lane_times(b[i].f, k.f) : k.f;
    return 0;
  }
  double s[8] = { 0 }, r;
  i64 i = 0, eights = n & ~7LL, join = op <= 17 ? 1 : op - 13;
  if (op >= 18 && eights) for (; i < 8; i++) s[i] = a[i].f;
  for (; i < eights; i++) s[i & 7] = op == 16 ? s[i & 7] + a[i].f : op == 17 ? s[i & 7] + lane_times(a[i].f, b[i].f) : lane_two(join, a[i].f, s[i & 7]);
  for (int j = 0; j < 4; j++) s[j] = lane_two(join, s[j], s[j + 4]);
  r = lane_two(join, lane_two(join, s[0], s[2]), lane_two(join, s[1], s[3]));
  if (op >= 18 && !eights) { r = a[0].f; i = 1; }
  for (; i < n; i++) r = op == 16 ? r + a[i].f : op == 17 ? r + lane_times(a[i].f, b[i].f) : lane_two(join, a[i].f, r);
  d[0].f = r;
  return 0;
}

/* Paints into a picture: runtime.s says what `what` and the job mean. (runtime-arm64.s has
   this by hand.) */
typedef unsigned int u32;
static inline u32 paint_mix(u32 d, u32 s, u32 a) {
  if (a == 0) return d;
  if (a == 255U) return s | 0xFF000000U;
  u32 o = 255U - a, rb = (s & 0xFF00FFU) * a + (d & 0xFF00FFU) * o + 0x800080U, g = (s >> 8 & 255U) * a + (d >> 8 & 255U) * o + 128U;
  rb = (rb + (rb >> 8 & 0xFF00FFU)) >> 8 & 0xFF00FFU;
  g = (g + (g >> 8)) & 0xFF00U;
  return rb | g | 0xFF000000U;
}
static inline u32 paint_part(u32 a, u32 b) { u32 t = a * b + 128U; return (t + (t >> 8)) >> 8; }
i64 sdev_paint(i64 what, i64 *job) {
  i64 w = job[4], h = job[5];
  u32 strength = (u32)job[7] & 255U;
  unsigned char *d = (unsigned char *)job[1] + 8 + job[2] * (what == 6 ? 1 : 4), *s = (unsigned char *)job[8] + 8 + job[9] * (what == 2 ? 1 : what >= 5 ? 8 : 4);
  for (; h > 0; h--, d += job[3] * (what == 6 ? 1 : 4), s += job[10] * (what == 2 ? 1 : what >= 5 ? 8 : 4)) {
    int sum = 0;
    for (i64 x = 0; x < w; x++) {
      u32 a = strength, c = (u32)job[6];
      if (what == 2) a = paint_part(s[x], strength);
      else if (what == 3 || what == 4) { c = ((u32 *)s)[x]; a = paint_part(c >> 24, strength); }
      else if (what >= 5) {
        sum += (int)((i64 *)s)[x];
        ((i64 *)s)[x] = 0;
        a = (u32)(sum < 0 ? -sum : sum) >> 9;
        if (a > 255U) a = 255U;
        if (what == 6) { d[x] = (unsigned char)a; continue; }
        a = paint_part(a, strength);
      }
      ((u32 *)d)[x] = what == 4 ? c : paint_mix(((u32 *)d)[x], c, a);
    }
  }
  return 0;
}

static void sdev_die(void) { sys3(SYS_exit, 1, 0, 0); }

/* x86-64 `idivq` traps on a zero divisor; AArch64 `sdiv` gives 0, so the
   generated code calls this first to fail the same way (SIGFPE). */
void sdev_div_zero(void) {
  sys3(SYS_kill, sys3(SYS_getpid, 0, 0, 0), 8, 0);
  sys3(SYS_exit, 136, 0, 0);
}

/* ------------------------------------------------------------------ */
/* files and processes                                                 */
/* ------------------------------------------------------------------ */

char *sdev_cstr(i64 *s) {
  s = sdev_as_text(s);
  char *c = sdev_alloc(s[0] + 1);
  for (i64 i = 0; i < s[0]; i++) c[i] = (char)bytes(s)[i];
  c[s[0]] = 0;
  return c;
}

i64 *sdev_from_cstr(const char *c) {
  i64 n = 0;
  while (c[n]) n++;
  return make_str((const u8 *)c, n);
}

static int starts(i64 *s, const char *pre) {
  i64 n = 0;
  while (pre[n]) n++;
  if (s[0] < n) return 0;
  for (i64 i = 0; i < n; i++)
    if (bytes(s)[i] != (u8)pre[i]) return 0;
  return 1;
}
static int same(i64 *s, const char *lit) {
  i64 n = 0;
  while (lit[n]) n++;
  return s[0] == n && starts(s, lit);
}
static i64 *after(i64 *s, i64 n) { return sdev_substr(s, n, s[0] - n); }

i64 *sdev_args(void) {
  i64 n = sdev_argc - 1;
  if (n < 0) n = 0;
  i64 *l = sdev_alloc(8 + 8 * n);
  l[0] = n;
  for (i64 i = 0; i < n; i++) l[1 + i] = (i64)sdev_from_cstr(sdev_argv[1 + i]);
  return l;
}

static const struct { i64 n; char s[8]; } NL = { 1, "\n" };
#define NL_STR ((i64 *)&NL)

static i64 *read_fd_all(int fd, i64 cap) {
  i64 *r = sdev_alloc(8 + cap);
  i64 got = 0;
  while (got < cap) {
    i64 k = sys3(SYS_read, fd, bytes(r) + got, cap - got);
    if (k <= 0) break;
    got += k;
  }
  r[0] = got;
  return r;
}

static i64 wait_status(i64 pid) {
  int st = 0;
  sys4(SYS_wait4, pid, &st, 0, 0);
  return (st >> 8) & 255;
}

static i64 fork_process(void) { return sys6(SYS_clone, 17 /* SIGCHLD */, 0, 0, 0, 0, 0); }

static const char RUN_SH[] =
    "d=$(dirname \"$0\"); if [ -x \"$d/sdev-vm\" ]; then v=\"$d/sdev-vm\"; elif [ -x \"$d/sdev\" ]; then v=\"$d/sdev\"; "
    "else v=sdev-vm; fi; case \"$v\" in /*) ;; *) v=\"$PWD/$v\" ;; esac; [ -n \"$1\" ] && cd \"$1\"; \"$v\" \"$2\"; "
    "r=$?; rm -f \"$2\"; exit $r";

i64 sdev_write_file(i64 *path, i64 *data);

static i64 *read_regular(const char *cpath) {
  i64 fd = sys4(SYS_openat, AT_FDCWD, cpath, 0, 0);
  if (fd < 0) return sdev_empty();
  i64 size = sys3(SYS_lseek, fd, 0, 2);
  if (size < 0) {
    sys3(SYS_close, fd, 0, 0);
    return sdev_empty();
  }
  sys3(SYS_lseek, fd, 0, 0);
  i64 *r = read_fd_all((int)fd, size);
  sys3(SYS_close, fd, 0, 0);
  return r;
}

i64 *sdev_read_file(i64 *path) {
  path = sdev_as_text(path);
  if (same(path, "<stdin>")) {
    if (sdev_argc >= 2) return read_regular(sdev_argv[1]);
    return read_fd_all(0, 4194304);
  }
  if (same(path, "sdev:args")) return sdev_join(sdev_args(), NL_STR);
  if (same(path, "sdev:cwd")) {
    char *buf = sdev_alloc(4096);
    if (sys3(SYS_getcwd, buf, 4096, 0) < 0) return sdev_empty();
    return sdev_from_cstr(buf);
  }
  if (starts(path, "sdev:run:")) {
    i64 *spec = after(path, 9);
    i64 nl = sdev_index_of(spec, NL_STR);
    char *dir;
    i64 *prog;
    if (nl >= 0) {
      dir = sdev_cstr(sdev_substr(spec, 0, nl));
      prog = sdev_substr(spec, nl + 1, spec[0] - nl - 1);
    } else {
      dir = sdev_cstr(EMPTY_STR);
      prog = spec;
    }
    static const struct { i64 n; char s[24]; } PRE = { 17, "/tmp/sdev-cx-run-" };
    static const struct { i64 n; char s[8]; } SUF = { 5, ".sdev" };
    i64 *tmp = sdev_concat(sdev_concat((i64 *)&PRE, sdev_str_int(sys3(SYS_getpid, 0, 0, 0))), (i64 *)&SUF);
    if (!sdev_write_file(tmp, prog)) return sdev_str_int(1);
    char *ctmp = sdev_cstr(tmp);
    i64 pid = fork_process();
    if (pid < 0) return sdev_str_int(1);
    if (pid == 0) {
      const char *argv[7] = { "/bin/sh", "-c", RUN_SH, sdev_argv[0], dir, ctmp, 0 };
      sys3(SYS_execve, "/bin/sh", argv, sdev_envp);
      sys3(SYS_exit, 127, 0, 0);
    }
    return sdev_str_int(wait_status(pid));
  }
  if (starts(path, "sdev:exec:")) {
    char *cmd = sdev_cstr(after(path, 10));
    int fds[2];
    if (sys3(SYS_pipe2, fds, 0, 0) < 0) return sdev_empty();
    i64 pid = fork_process();
    if (pid < 0) return sdev_empty();
    if (pid == 0) {
      sys3(SYS_close, fds[0], 0, 0);
      sys3(SYS_dup3, fds[1], 1, 0);
      sys3(SYS_dup3, fds[1], 2, 0);
      sys3(SYS_close, fds[1], 0, 0);
      const char *argv[4] = { "/bin/sh", "-c", cmd, 0 };
      sys3(SYS_execve, "/bin/sh", argv, sdev_envp);
      sys3(SYS_exit, 127, 0, 0);
    }
    sys3(SYS_close, fds[1], 0, 0);
    i64 *out = read_fd_all(fds[0], 1048576);
    sys3(SYS_close, fds[0], 0, 0);
    return sdev_concat(sdev_concat(sdev_str_int(wait_status(pid)), NL_STR), out);
  }
  if (starts(path, "sdev:ls:")) {
    i64 fd = sys4(SYS_openat, AT_FDCWD, sdev_cstr(after(path, 8)), 0, 0);
    if (fd < 0) return sdev_empty();
    u8 *buf = sdev_alloc(32768);
    i64 *acc = sdev_empty();
    for (;;) {
      i64 got = sys3(SYS_getdents64, fd, buf, 32768);
      if (got <= 0) break;
      for (i64 off = 0; off < got;) {
        const char *name = (const char *)buf + off + 19;
        u64 reclen = *(unsigned short *)(buf + off + 16);
        int dot = name[0] == '.' && (name[1] == 0 || (name[1] == '.' && name[2] == 0));
        if (!dot) {
          i64 *entry = sdev_from_cstr(name);
          if (acc[0] != 0) acc = sdev_concat(acc, NL_STR);
          acc = sdev_concat(acc, entry);
        }
        off += reclen;
      }
    }
    sys3(SYS_close, fd, 0, 0);
    return acc;
  }
  return read_regular(sdev_cstr(path));
}

static i64 write_to(const char *cpath, i64 flags, i64 *data) {
  i64 fd = sys4(SYS_openat, AT_FDCWD, cpath, flags, 0644);
  if (fd < 0) return 0;
  write_all((int)fd, bytes(data), data[0]);
  sys3(SYS_close, fd, 0, 0);
  return 1;
}

i64 sdev_append_file(i64 *path, i64 *data) { return write_to(sdev_cstr(path), 01 | 0100 | 02000, sdev_as_text(data)); }

i64 sdev_write_file(i64 *path, i64 *data) {
  path = sdev_as_text(path);
  data = sdev_as_text(data);
  if (same(path, "sdev:err")) {
    write_all(2, bytes(data), data[0]);
    return 1;
  }
  if (starts(path, "sdev:exit:")) {
    sdev_exit_code = sdev_int(after(path, 10));
    return 1;
  }
  if (starts(path, "sdev:append:")) return sdev_append_file(after(path, 12), data);
  if (starts(path, "sdev:rm:")) {
    sys3(SYS_unlinkat, AT_FDCWD, sdev_cstr(after(path, 8)), 0);
    return 1;
  }
  return write_to(sdev_cstr(path), 01 | 0100 | 01000, data);
}

i64 sdev_file_exists(i64 *path) { return sys4(SYS_faccessat, AT_FDCWD, sdev_cstr(path), 0, 0) == 0; }

i64 *sdev_input(void) {
  i64 *r = sdev_alloc(4096);
  i64 n = 0;
  while (n < 4088) {
    if (sys3(SYS_read, 0, bytes(r) + n, 1) != 1) break;
    if (bytes(r)[n] == '\n') break;
    n++;
  }
  r[0] = n;
  return r;
}

i64 *sdev_env(i64 *name) {
  char *want = sdev_cstr(name);
  for (char **e = sdev_envp; *e; e++) {
    i64 i = 0;
    while (want[i] && (*e)[i] == want[i]) i++;
    if (!want[i] && (*e)[i] == '=') return sdev_from_cstr(*e + i + 1);
  }
  return sdev_empty();
}

void sdev_exit(i64 code) {
  sys3(SYS_exit, code, 0, 0);
  for (;;) {}
}

i64 sdev_now_ms(void) {
  i64 ts[2] = { 0, 0 };
  sys3(SYS_clock_gettime, 0, ts, 0);
  return ts[0] * 1000 + ts[1] / 1000000;
}

void sdev_sleep_ms(i64 ms) {
  if (ms <= 0) return;
  i64 ts[2] = { ms / 1000, (ms % 1000) * 1000000 };
  sys3(SYS_nanosleep, ts, 0, 0);
}

/* ------------------------------------------------------------------ */
/* entry                                                               */
/* ------------------------------------------------------------------ */

/* called by _start with the initial stack pointer; returns the top of the
   value stack generated code keeps in x28 (64 MiB, faults past its end) */
u64 sdev_init(i64 *sp) {
  sdev_argc = sp[0];
  sdev_argv = (char **)(sp + 1);
  sdev_envp = sdev_argv + sdev_argc + 1;
  i64 size = 67108864;
  i64 p = sys6(SYS_mmap, 0, size, 3, 0x4022, -1, 0);
  if (p < 0 && p > -4096) sdev_die();
  sdev_stack_low = (u64)p + 262144;
  return (u64)p + size;
}

void sdev_finish(void) {
  sys3(SYS_exit, sdev_exit_code, 0, 0);
  for (;;) {}
}

__asm__(
    "    .text\n"
    "    .globl _start\n"
    "_start:\n"
    "    mov x0, sp\n"
    "    bl sdev_init\n"
    "    mov x28, x0\n"
    "    mov x29, #0\n"
    "    bl sdev_main\n"
    "    bl sdev_finish\n"
    "\n"
    /* sdev_throw(msg): unwind to the innermost attempt — restore its value
       stack (x28) and frame (x29), message in x9 (the accumulator) */
    "    .globl sdev_throw\n"
    "sdev_throw:\n"
    "    adrp x1, sdev_hdepth\n"
    "    ldr x2, [x1, :lo12:sdev_hdepth]\n"
    "    cmp x2, #0\n"
    "    b.le 1f\n"
    "    sub x2, x2, #1\n"
    "    str x2, [x1, :lo12:sdev_hdepth]\n"
    "    adrp x3, sdev_hstack\n"
    "    add x3, x3, :lo12:sdev_hstack\n"
    "    mov x4, #24\n"
    "    madd x3, x2, x4, x3\n"
    "    mov x9, x0\n"
    "    ldr x28, [x3, #8]\n"
    "    ldr x29, [x3, #16]\n"
    "    ldr x5, [x3]\n"
    "    br x5\n"
    "1:  b sdev_uncaught\n"
    "\n"
    /* sdev_task(what, value): tasks that take turns. A turn ends only in here,
       so a switch needs no more than the value stack (x28), the frame (x29),
       the return address and the handlers of open attempts. Each task has 32 MiB,
       lowest its saved handlers, then its value stack, with its record on top:
         0 next  8 previous  16 x28  24 x29  32 x30  40 its own value
         48 handler depth  56 next free record  64 its saved handlers
         72 its sdev_stack_low
       0 start (value: a closure)  1 pause  2 finish  3 lock  4 unlock  5 wake
       6 get / 7 set the task's own value  8 cores (1)  9 which system calls
       there are (2)  10 a system call: a list with its number and six
       arguments. As in seed.wat, where 9 and 10 give 0; the
       x86-64 runtime runs tasks on threads instead. */
    "    .comm sdev_task_now,8,8\n"
    "    .comm sdev_task_free,8,8\n"
    "    .comm sdev_task_main,80,8\n"
    "    .comm sdev_task_saved,786432,8\n"
    "    .globl sdev_task\n"
    "sdev_task:\n"
    "    adrp x2, sdev_task_now\n"
    "    ldr x3, [x2, :lo12:sdev_task_now]\n"
    "    cbnz x3, 1f\n"
    "    adrp x3, sdev_task_main\n"
    "    add x3, x3, :lo12:sdev_task_main\n"
    "    str x3, [x3]\n"
    "    str x3, [x3, #8]\n"
    "    adrp x4, sdev_task_saved\n"
    "    add x4, x4, :lo12:sdev_task_saved\n"
    "    str x4, [x3, #64]\n"
    "    adrp x4, sdev_stack_low\n"
    "    ldr x4, [x4, :lo12:sdev_stack_low]\n"
    "    str x4, [x3, #72]\n"
    "    str x3, [x2, :lo12:sdev_task_now]\n"
    "1:  cbz x0, 4f\n"
    "    cmp x0, #1\n"
    "    b.eq 2f\n"
    "    cmp x0, #2\n"
    "    b.eq 3f\n"
    "    mov x4, x0\n"
    "    mov x0, #0\n"
    "    cmp x4, #7\n"
    "    b.lt 5f\n"
    "    b.gt 6f\n"
    "    str x1, [x3, #40]\n"
    "    ret\n"
    "5:  cmp x4, #6\n"
    "    b.ne 7f\n"
    "    ldr x0, [x3, #40]\n"
    "7:  ret\n"
    "6:  mov x0, #1\n"
    "    cmp x4, #8\n"
    "    b.eq 7b\n"
    "    mov x0, #2\n"
    "    cmp x4, #10\n"
    "    b.ne 7b\n"
    "    ldr x8, [x1, #8]\n"
    "    ldr x0, [x1, #16]\n"
    "    ldp x2, x3, [x1, #32]\n"
    "    ldp x4, x5, [x1, #48]\n"
    "    ldr x1, [x1, #24]\n"
    "    svc #0\n"
    "    ret\n"
    "2:  ldr x4, [x3]\n"
    "    cmp x4, x3\n"
    "    b.eq 8f\n"
    "    str x28, [x3, #16]\n"
    "    str x29, [x3, #24]\n"
    "    str x30, [x3, #32]\n"
    "    adrp x5, sdev_hdepth\n"
    "    ldr x6, [x5, :lo12:sdev_hdepth]\n"
    "    str x6, [x3, #48]\n"
    "    adrp x7, sdev_hstack\n"
    "    add x7, x7, :lo12:sdev_hstack\n"
    "    ldr x8, [x3, #64]\n"
    "    add x6, x6, x6, lsl #1\n"
    "1:  cbz x6, 9f\n"
    "    ldr x10, [x7], #8\n"
    "    str x10, [x8], #8\n"
    "    sub x6, x6, #1\n"
    "    b 1b\n"
    "8:  mov x0, #0\n"
    "    ret\n"
    "3:  ldr x4, [x3]\n"
    "    ldr x5, [x3, #8]\n"
    "    str x4, [x5]\n"
    "    str x5, [x4, #8]\n"
    "    adrp x5, sdev_task_free\n"
    "    ldr x6, [x5, :lo12:sdev_task_free]\n"
    "    str x6, [x3, #56]\n"
    "    str x3, [x5, :lo12:sdev_task_free]\n"
    "9:  str x4, [x2, :lo12:sdev_task_now]\n"
    "    ldr x28, [x4, #16]\n"
    "    ldr x29, [x4, #24]\n"
    "    ldr x30, [x4, #32]\n"
    "    ldr x6, [x4, #48]\n"
    "    adrp x5, sdev_hdepth\n"
    "    str x6, [x5, :lo12:sdev_hdepth]\n"
    "    adrp x7, sdev_hstack\n"
    "    add x7, x7, :lo12:sdev_hstack\n"
    "    ldr x8, [x4, #72]\n"
    "    adrp x10, sdev_stack_low\n"
    "    str x8, [x10, :lo12:sdev_stack_low]\n"
    "    ldr x8, [x4, #64]\n"
    "    add x6, x6, x6, lsl #1\n"
    "1:  cbz x6, 8b\n"
    "    ldr x10, [x8], #8\n"
    "    str x10, [x7], #8\n"
    "    sub x6, x6, #1\n"
    "    b 1b\n"
    "4:  mov x10, x1\n"
    "    mov x11, x3\n"
    "    adrp x12, sdev_task_free\n"
    "    ldr x5, [x12, :lo12:sdev_task_free]\n"
    "    cbz x5, 1f\n"
    "    ldr x6, [x5, #56]\n"
    "    str x6, [x12, :lo12:sdev_task_free]\n"
    "    b 2f\n"
    "1:  mov x8, #222\n"
    "    mov x0, #0\n"
    "    mov x1, #0x2000000\n"
    "    mov x2, #3\n"
    "    mov x3, #0x4022\n"
    "    mov x4, #-1\n"
    "    mov x5, #0\n"
    "    svc #0\n"
    "    cmn x0, #4095\n"
    "    b.hs 8b\n"
    "    mov x5, #0x1fff800\n"
    "    add x5, x0, x5\n"
    "    str x0, [x5, #64]\n"
    "    add x6, x0, #0x100, lsl #12\n"
    "    str x6, [x5, #72]\n"
    "2:  str x10, [x5, #-8]\n"
    "    sub x6, x5, #8\n"
    "    str x6, [x5, #16]\n"
    "    str xzr, [x5, #24]\n"
    "    adr x6, 3f\n"
    "    str x6, [x5, #32]\n"
    "    str xzr, [x5, #40]\n"
    "    str xzr, [x5, #48]\n"
    "    ldr x6, [x11, #8]\n"
    "    str x5, [x6]\n"
    "    str x6, [x5, #8]\n"
    "    str x11, [x5]\n"
    "    str x5, [x11, #8]\n"
    "    mov x0, #1\n"
    "    ret\n"
    "3:  ldr x13, [x28], #8\n"
    "    ldr x9, [x13]\n"
    "    blr x9\n"
    "    mov x0, #2\n"
    "    b sdev_task\n"
    /* scratch for runtime-float.sdev, which codegen-x64.mjs compiles with
       programs that use sin, exp, pow and the like (the same sizes as runtime.s) */
    "    .bss\n"
    "    .balign 8\n"
    "    .globl sdev_fscratch\n"
    "sdev_fscratch:\n"
    "    .space 2048\n"
    "    .globl sdev_fmath\n"
    "sdev_fmath:\n"
    "    .space 1088\n"
    "    .text\n");
