// SDEV bare-metal runtime — hand-written AArch64 assembly.
//
// Linked under every program built by codegen-aarch64.mjs. Provides:
//   _start            boot: park secondary cores, set up the stack, the
//                     exception vectors and a zeroed .bss, then sdev_main
//   sdev_say_int      print a signed 64-bit integer and a newline
//   sdev_say_str      print an sdev text ([u64 len][bytes]) and a newline
//   sdev_putc         write one byte to the serial port
//   sdev_halt         stop the machine with an exit code
//
// The serial port is a PL011 UART at __uart_base (set by the linker script).
// If __semihost is non-zero, sdev_halt asks the debugger/emulator to exit via
// Arm semihosting (QEMU: -semihosting); otherwise the core sleeps forever.

    .section .text.boot, "ax"
    .globl _start
_start:
    mrs x0, mpidr_el1
    and x0, x0, #0xff
    cbnz x0, .Lpark                    // only core 0 runs the program

    ldr x0, =__stack_top
    mov sp, x0

    // Exception vectors for whichever level we were started in.
    adr x0, sdev_vectors
    mrs x1, CurrentEL
    lsr x1, x1, #2
    cmp x1, #2
    b.eq .Lel2
    b.gt .Lel3
    msr vbar_el1, x0
    b .Lvec_done
.Lel2:
    msr vbar_el2, x0
    b .Lvec_done
.Lel3:
    msr vbar_el3, x0
.Lvec_done:
    isb

    // Zero .bss so every global starts at 0, as on the hosted runtimes.
    ldr x0, =__bss_start
    ldr x1, =__bss_end
.Lzero:
    cmp x0, x1
    b.hs .Lzeroed
    str xzr, [x0], #8
    b .Lzero
.Lzeroed:
    bl sdev_main
    mov x0, #0
    bl sdev_halt
.Lpark:
    wfe
    b .Lpark

    .text
    .p2align 2

// x0 = byte
    .globl sdev_putc
sdev_putc:
    movz x1, #:abs_g1:__uart_base
    movk x1, #:abs_g0_nc:__uart_base
.Lputc_wait:
    ldr w2, [x1, #0x18]                // UARTFR
    tbnz w2, #5, .Lputc_wait           // TXFF: transmit FIFO full
    strb w0, [x1]                      // UARTDR
    ret

// x0 = pointer to [u64 len][bytes]
    .globl sdev_say_str
sdev_say_str:
    stp x29, x30, [sp, #-32]!
    mov x29, sp
    stp x19, x20, [sp, #16]
    ldr x20, [x0]
    add x19, x0, #8
.Lstr_loop:
    cbz x20, .Lstr_done
    ldrb w0, [x19], #1
    bl sdev_putc
    sub x20, x20, #1
    b .Lstr_loop
.Lstr_done:
    mov x0, #10
    bl sdev_putc
    ldp x19, x20, [sp, #16]
    ldp x29, x30, [sp], #32
    mov x0, #0
    ret

// x0 = signed 64-bit integer
    .globl sdev_say_int
sdev_say_int:
    stp x29, x30, [sp, #-64]!
    mov x29, sp
    stp x19, x20, [sp, #16]
    add x19, sp, #56                   // digits are written backwards from here
    mov x20, x0
    cmp x20, #0
    b.ge .Lint_abs
    mov x0, #'-'
    bl sdev_putc
    neg x20, x20                       // INT64_MIN stays itself; udiv below treats it as 2^63
.Lint_abs:
    mov x2, #10
.Lint_digit:
    udiv x3, x20, x2
    msub x4, x3, x2, x20
    add x4, x4, #'0'
    strb w4, [x19, #-1]!
    mov x20, x3
    cbnz x20, .Lint_digit
    add x20, sp, #56
.Lint_out:
    cmp x19, x20
    b.hs .Lint_done
    ldrb w0, [x19], #1
    bl sdev_putc
    b .Lint_out
.Lint_done:
    mov x0, #10
    bl sdev_putc
    ldp x19, x20, [sp, #16]
    ldp x29, x30, [sp], #64
    mov x0, #0
    ret

// x0 = exit code. Never returns.
    .globl sdev_halt
sdev_halt:
    ldr x1, =__semihost
    cbz x1, .Lhalt_sleep
    sub sp, sp, #16
    movz x2, #0x0026
    movk x2, #0x2, lsl #16             // ADP_Stopped_ApplicationExit
    stp x2, x0, [sp]
    mov x1, sp
    mov w0, #0x18                      // SYS_EXIT
    hlt #0xf000
.Lhalt_sleep:
    wfe
    b .Lhalt_sleep

// Any CPU exception prints "sdev: cpu exception" and stops with code 70.
    .globl sdev_fault
sdev_fault:
    ldr x0, =.Lfault_msg
    bl sdev_say_str
    mov x0, #70
    bl sdev_halt

    .ltorg

    .section .rodata
    .p2align 3
.Lfault_msg:
    .quad 19
    .ascii "sdev: cpu exception"

    .text
    .p2align 11
    .globl sdev_vectors
sdev_vectors:
    .rept 16
    .p2align 7
    b sdev_fault
    .endr
