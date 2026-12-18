// SDEV bare-metal runtime — hand-written AArch64 assembly.
//
// Linked under every program built by codegen-aarch64.mjs. Provides:
//   _start            boot: park secondary cores, set up the stack, the
//                     exception vectors and a zeroed .bss, then sdev_main
//   sdev_say_int      print a signed 64-bit integer and a newline
//   sdev_say_str      print an sdev text ([u64 len][bytes]) and a newline
//   sdev_print_int / sdev_print_str   the same without the newline
//   sdev_putc         write one byte to the serial port
//   sdev_halt         stop the machine with an exit code
//   sdev_irq          IRQ entry: acknowledge at the GIC, call on_interrupt(id)
//   sdev_irq_enable / sdev_irq_disable / sdev_irq_trigger   GICv2 control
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

    // Firmware and hypervisor-capable boards (Raspberry Pi, QEMU with
    // virtualization=on) start us in EL2: drop to EL1 so interrupts, the
    // timer and the vectors below work the same everywhere.
    mrs x0, CurrentEL
    lsr x0, x0, #2
    cmp x0, #2
    b.ne .Lat_el1
    mov x0, #(1 << 31)                 // HCR_EL2.RW: EL1 runs AArch64
    msr hcr_el2, x0
    mrs x0, cnthctl_el2
    orr x0, x0, #3                     // EL1 may use the physical counter + timer
    msr cnthctl_el2, x0
    msr cntvoff_el2, xzr
    mov x0, #0x3c5                     // EL1h with D, A, I, F masked
    msr spsr_el2, x0
    adr x0, .Lat_el1
    msr elr_el2, x0
    eret
.Lat_el1:
    ldr x0, =__stack_top
    mov sp, x0

    // Exception vectors for whichever level we run in (EL1, or EL3 on the
    // rare board that starts there).
    adr x0, sdev_vectors
    mrs x1, CurrentEL
    lsr x1, x1, #2
    cmp x1, #3
    b.eq .Lel3
    msr vbar_el1, x0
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

// x0 = pointer to [u64 len][bytes]; prints it and a newline.
    .globl sdev_say_str
sdev_say_str:
    stp x29, x30, [sp, #-16]!
    mov x29, sp
    bl sdev_print_str
    mov x0, #10
    bl sdev_putc
    ldp x29, x30, [sp], #16
    mov x0, #0
    ret

// x0 = signed 64-bit integer; prints it and a newline.
    .globl sdev_say_int
sdev_say_int:
    stp x29, x30, [sp, #-16]!
    mov x29, sp
    bl sdev_print_int
    mov x0, #10
    bl sdev_putc
    ldp x29, x30, [sp], #16
    mov x0, #0
    ret

// x0 = pointer to [u64 len][bytes]
    .globl sdev_print_str
sdev_print_str:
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
    ldp x19, x20, [sp, #16]
    ldp x29, x30, [sp], #32
    mov x0, #0
    ret

// x0 = signed 64-bit integer
    .globl sdev_print_int
sdev_print_int:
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

// ---- interrupts (GICv2) ---------------------------------------------------
//
// sdev_irq is entered from the vector table with IRQs masked. It saves every
// general register, asks the GIC which interrupt fired, calls the program's
// `to on_interrupt with id` (a weak symbol: programs without one just
// acknowledge), signals end-of-interrupt and returns to the interrupted code.

    .weak sdev_fn_on_interrupt
    .globl sdev_irq
sdev_irq:
    sub sp, sp, #272
    stp x0, x1, [sp, #0]
    stp x2, x3, [sp, #16]
    stp x4, x5, [sp, #32]
    stp x6, x7, [sp, #48]
    stp x8, x9, [sp, #64]
    stp x10, x11, [sp, #80]
    stp x12, x13, [sp, #96]
    stp x14, x15, [sp, #112]
    stp x16, x17, [sp, #128]
    stp x18, x19, [sp, #144]
    stp x20, x21, [sp, #160]
    stp x22, x23, [sp, #176]
    stp x24, x25, [sp, #192]
    stp x26, x27, [sp, #208]
    stp x28, x29, [sp, #224]
    mrs x0, elr_el1
    mrs x1, spsr_el1
    stp x30, x0, [sp, #240]
    str x1, [sp, #256]

    movz x19, #:abs_g1:__gicc_base
    movk x19, #:abs_g0_nc:__gicc_base
    ldr w20, [x19, #0x0c]              // GICC_IAR: acknowledge
    and x0, x20, #0x3ff
    cmp x0, #1020
    b.hs .Lirq_out                     // 1020..1023: spurious, nothing to do
    ldr x1, =sdev_fn_on_interrupt
    cbz x1, .Lirq_eoi
    str x0, [sp, #-16]!                // our convention: argument on the stack
    blr x1
    add sp, sp, #16
.Lirq_eoi:
    str w20, [x19, #0x10]              // GICC_EOIR
.Lirq_out:
    ldr x1, [sp, #256]
    ldp x30, x0, [sp, #240]
    msr elr_el1, x0
    msr spsr_el1, x1
    ldp x28, x29, [sp, #224]
    ldp x26, x27, [sp, #208]
    ldp x24, x25, [sp, #192]
    ldp x22, x23, [sp, #176]
    ldp x20, x21, [sp, #160]
    ldp x18, x19, [sp, #144]
    ldp x16, x17, [sp, #128]
    ldp x14, x15, [sp, #112]
    ldp x12, x13, [sp, #96]
    ldp x10, x11, [sp, #80]
    ldp x8, x9, [sp, #64]
    ldp x6, x7, [sp, #48]
    ldp x4, x5, [sp, #32]
    ldp x2, x3, [sp, #16]
    ldp x0, x1, [sp, #0]
    add sp, sp, #272
    eret

// Turn the GIC distributor and this core's CPU interface on, once.
sdev_gic_init:
    ldr x1, =sdev_gic_ready
    ldr x2, [x1]
    cbnz x2, 1f
    mov x2, #1
    str x2, [x1]
    movz x1, #:abs_g1:__gicd_base
    movk x1, #:abs_g0_nc:__gicd_base
    mov w2, #1
    str w2, [x1]                       // GICD_CTLR: forward interrupts
    movz x1, #:abs_g1:__gicc_base
    movk x1, #:abs_g0_nc:__gicc_base
    mov w2, #0xff
    str w2, [x1, #0x04]                // GICC_PMR: let every priority through
    mov w2, #1
    str w2, [x1]                       // GICC_CTLR: signal interrupts to the core
1:  ret

// x0 = interrupt id. Enable it, priority 0xa0, routed to core 0.
    .globl sdev_irq_enable
sdev_irq_enable:
    mov x9, x30
    mov x8, x0
    bl sdev_gic_init
    movz x1, #:abs_g1:__gicd_base
    movk x1, #:abs_g0_nc:__gicd_base
    add x2, x1, #0x400
    mov w3, #0xa0
    strb w3, [x2, x8]                  // GICD_IPRIORITYR
    cmp x8, #32
    b.lo 1f                            // SGIs/PPIs are always routed to their own core
    add x2, x1, #0x800
    mov w3, #1
    strb w3, [x2, x8]                  // GICD_ITARGETSR: core 0
1:  lsr x2, x8, #5
    add x2, x1, x2, lsl #2
    and x3, x8, #31
    mov w4, #1
    lsl w4, w4, w3
    str w4, [x2, #0x100]               // GICD_ISENABLER
    mov x0, #0
    ret x9

// x0 = interrupt id.
    .globl sdev_irq_disable
sdev_irq_disable:
    movz x1, #:abs_g1:__gicd_base
    movk x1, #:abs_g0_nc:__gicd_base
    lsr x2, x0, #5
    add x2, x1, x2, lsl #2
    and x3, x0, #31
    mov w4, #1
    lsl w4, w4, w3
    str w4, [x2, #0x180]               // GICD_ICENABLER
    mov x0, #0
    ret

// x0 = software interrupt id 0..15, sent to this core.
    .globl sdev_irq_trigger
sdev_irq_trigger:
    mov x9, x30
    mov x8, x0
    bl sdev_gic_init
    movz x1, #:abs_g1:__gicd_base
    movk x1, #:abs_g0_nc:__gicd_base
    and x2, x8, #15
    orr x2, x2, #(1 << 16)             // CPU target list: core 0
    str w2, [x1, #0xf00]               // GICD_SGIR
    dsb sy
    mov x0, #0
    ret x9

    .ltorg

    .bss
    .p2align 3
sdev_gic_ready:
    .quad 0

    .section .rodata
    .p2align 3
.Lfault_msg:
    .quad 19
    .ascii "sdev: cpu exception"

    .text
    .p2align 11
    .globl sdev_vectors
sdev_vectors:
    // Four groups (current EL with SP0, current EL with SPx, lower EL
    // AArch64, lower EL AArch32) of four entries: sync, IRQ, FIQ, SError.
    .rept 4
    .p2align 7
    b sdev_fault
    .p2align 7
    b sdev_irq
    .p2align 7
    b sdev_fault
    .p2align 7
    b sdev_fault
    .endr
