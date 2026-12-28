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
u64 sdev_hstack[64 * 3];
unsigned int sdev_rng;
i64 sdev_exit_code;

static const struct { i64 n; char s[8]; } EMPTY = { 0, "" };
#define EMPTY_STR ((i64 *)&EMPTY)

static i64 *nz(i64 *s) { return s ? s : EMPTY_STR; }
static u8 *bytes(i64 *s) { return (u8 *)(s + 1); }

static void sdev_die(void);

/* ------------------------------------------------------------------ */
/* memory                                                              */
/* ------------------------------------------------------------------ */

void *sdev_alloc(i64 size) {
  if (size == 0) size = 8;
  size = (size + 7) & ~7L;
  if (sdev_heap_ptr + size > sdev_heap_end) {
    i64 slab = 268435456; /* 256 MiB, MAP_NORESERVE */
    if (size > slab) slab = size;
    i64 p = sys6(SYS_mmap, 0, slab, 3, 0x4022, -1, 0);
    if (p < 0 && p > -4096) sdev_die();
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
  s = nz(s);
  write_all(1, bytes(s), s[0]);
  write_all(1, (const u8 *)"\n", 1);
}

void sdev_say_err(i64 *s) {
  s = nz(s);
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
  a = nz(a);
  b = nz(b);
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

i64 sdev_index_of(i64 *hay, i64 *needle) {
  hay = nz(hay);
  needle = nz(needle);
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
  s = nz(s);
  i64 n = s[0];
  if (start < 0) start = 0;
  if (start > n) start = n;
  if (len < 0) len = 0;
  if (len > n - start) len = n - start;
  return make_str(bytes(s) + start, len);
}

i64 *sdev_upper(i64 *s) {
  s = nz(s);
  i64 *r = make_str(bytes(s), s[0]);
  for (i64 i = 0; i < r[0]; i++)
    if (bytes(r)[i] >= 'a' && bytes(r)[i] <= 'z') bytes(r)[i] -= 32;
  return r;
}

i64 *sdev_lower(i64 *s) {
  s = nz(s);
  i64 *r = make_str(bytes(s), s[0]);
  for (i64 i = 0; i < r[0]; i++)
    if (bytes(r)[i] >= 'A' && bytes(r)[i] <= 'Z') bytes(r)[i] += 32;
  return r;
}

i64 *sdev_trim(i64 *s) {
  s = nz(s);
  i64 a = 0, e = s[0];
  while (a < e && bytes(s)[a] <= 32) a++;
  while (e > a && bytes(s)[e - 1] <= 32) e--;
  return sdev_substr(s, a, e - a);
}

i64 *sdev_replace(i64 *s, i64 *from, i64 *to) {
  if (nz(from)[0] == 0) return s;
  i64 *out = sdev_empty();
  i64 pos = 0;
  for (;;) {
    i64 *rest = sdev_substr(s, pos, nz(s)[0] - pos);
    i64 at = sdev_index_of(rest, from);
    if (at < 0) return sdev_concat(out, rest);
    out = sdev_concat(sdev_concat(out, sdev_substr(rest, 0, at)), to);
    pos += at + from[0];
  }
}

i64 *sdev_split(i64 *s, i64 *sep) {
  s = nz(s);
  i64 *list = sdev_alloc((s[0] + 2) * 8);
  i64 count = 0, pos = 0;
  if (nz(sep)[0] == 0) {
    list[1] = (i64)s;
    list[0] = 1;
    return list;
  }
  for (;;) {
    i64 *rest = sdev_substr(s, pos, s[0] - pos);
    i64 at = sdev_index_of(rest, sep);
    if (at < 0) {
      list[1 + count++] = (i64)rest;
      break;
    }
    list[1 + count++] = (i64)sdev_substr(rest, 0, at);
    pos += at + sep[0];
  }
  list[0] = count;
  return list;
}

i64 *sdev_join(i64 *list, i64 *sep) {
  i64 *out = sdev_empty();
  for (i64 i = 0; i < list[0]; i++) {
    if (i) out = sdev_concat(out, sep);
    out = sdev_concat(out, (i64 *)list[1 + i]);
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
  i64 i = sdev_tfind(t, k);
  return i < 0 ? 0 : ((i64 *)t[3])[2 * i + 1];
}

i64 sdev_thas(i64 *t, i64 *k) { return sdev_tfind(t, k) >= 0; }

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

i64 *sdev_str_float(u64 bits) {
  double x = F(bits);
  int neg = 0;
  if (x < 0.0) {
    neg = 1;
    x = 0.0 - x;
  }
  i64 ip = (i64)x;
  double frac = x - (double)ip;
  i64 f = (i64)(frac * 1000000.0 + 0.5);
  if (f >= 1000000) {
    f = 0;
    ip++;
  }
  char dig[6];
  for (int i = 5; i >= 0; i--) {
    dig[i] = (char)('0' + f % 10);
    f /= 10;
  }
  int keep = 6;
  while (keep > 1 && dig[keep - 1] == '0') keep--;
  i64 *tail = sdev_alloc(9 + keep);
  tail[0] = keep + 1;
  bytes(tail)[0] = '.';
  for (int i = 0; i < keep; i++) bytes(tail)[1 + i] = (u8)dig[i];
  i64 *r = sdev_concat(sdev_str_int(ip), tail);
  if (neg) r = sdev_concat(sdev_chr('-'), r);
  return r;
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

u64 sdev_num(i64 *s) {
  i64 n = s[0], i = 0;
  const u8 *p = bytes(s);
  double v = 0.0;
  int neg = 0;
  if (n == 0) return B(0.0);
  if (p[0] == '-') {
    neg = 1;
    i++;
  }
  while (i < n && p[i] >= '0' && p[i] <= '9') v = v * 10.0 + (double)(p[i++] - '0');
  if (i < n && p[i] == '.') {
    i++;
    double place = 1.0;
    while (i < n && p[i] >= '0' && p[i] <= '9') {
      place /= 10.0;
      v += (double)(p[i++] - '0') * place;
    }
  }
  if (neg) v = 0.0 - v;
  return B(v);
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

void sdev_try_push(u64 handler, u64 vsp, u64 fp) {
  if (sdev_hdepth >= 64) return;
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
  s = nz(s);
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
  path = nz(path);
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

i64 sdev_append_file(i64 *path, i64 *data) { return write_to(sdev_cstr(path), 01 | 0100 | 02000, nz(data)); }

i64 sdev_write_file(i64 *path, i64 *data) {
  path = nz(path);
  data = nz(data);
  if (same(path, "sdev:err")) {
    write_all(2, bytes(data), data[0]);
    return 1;
  }
  if (starts(path, "sdev:exit:")) {
    sdev_exit_code = (i64)F(sdev_num(after(path, 10)));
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
    /* scratch for runtime-float.sdev, which codegen-x64.mjs compiles with
       every program that has floats (the same sizes as runtime.s) */
    "    .bss\n"
    "    .balign 8\n"
    "    .globl sdev_fscratch\n"
    "sdev_fscratch:\n"
    "    .space 2048\n"
    "    .globl sdev_fmath\n"
    "sdev_fmath:\n"
    "    .space 1088\n"
    "    .text\n");
