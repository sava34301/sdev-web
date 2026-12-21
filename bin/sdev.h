/* sdev.h — the C side of SDEV's bare-metal FFI (sdev native --target
 * aarch64-none / riscv64-none, C files passed with --link).
 *
 * From SDEV:
 *   use "lang/stdlib/v2/ffi.sdev"
 *   set n to c_call(c_fn("my_c_function"), [1, 2])   # long my_c_function(long, long)
 *   set p to c_string("text")    # a NUL-terminated copy for C (char *)
 *   say c_text(p)                # a C string read back as text
 *   set cb to c_export(ref f)    # f as a C function pointer, and as symbol f
 *
 * Every argument and result is a 64-bit integer or a pointer (long, int,
 * char, pointers…); floating-point arguments are not supported. A function
 * exported with c_export(ref f) takes and returns long.
 *
 * C code may use the stack, globals and these runtime services. memcpy,
 * memmove, memset and memcmp are provided (a linked C library's own win).
 * C may use floating point (and SIMD on aarch64): interrupts and task
 * switches save those registers. The riscv64 target is RV64IMAFD and C is
 * built for the lp64 ABI: hardware FP instructions, with doubles passed in
 * integer registers; a few operations may still want the compiler's runtime
 * helpers (link libgcc or compiler-rt with --link).
 */
#ifndef SDEV_H
#define SDEV_H

#include <stddef.h>

void sdev_putc(int c);                  /* one byte to the serial port */
void sdev_print_int(long v);            /* a signed number, no newline */
void sdev_say_int(long v);              /* a signed number and a newline */
void *sdev_alloc(size_t bytes);         /* zeroed heap memory, never freed */
void sdev_halt(int code) __attribute__((noreturn));   /* stop the machine */

/* Provided by the runtime (freestanding C has no <string.h>). */
void *memcpy(void *dst, const void *src, size_t n);
void *memmove(void *dst, const void *src, size_t n);
void *memset(void *dst, int c, size_t n);
int memcmp(const void *a, const void *b, size_t n);

#endif
