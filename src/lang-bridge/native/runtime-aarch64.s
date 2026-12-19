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
//   sdev_alloc        zeroed bump allocation for text and lists (never freed)
//   sdev_lock_acquire / try / release   spin locks that yield while waiting
//   sdev_mmu_on       identity map: RAM cached, everything else device
//   sdev_task_spawn / join / done, sdev_tasks_preempt   tasks: round-robin,
//                     switched by `svc #0` (task_yield) or the timer interrupt
//
// The serial port is a PL011 UART at __uart_base (set by the linker script).
// If __semihost is non-zero, sdev_halt asks the debugger/emulator to exit via
// Arm semihosting (QEMU: -semihosting); otherwise the core sleeps forever.

    .equ SDEV_MAX_TASKS, 8             // a power of two: the scheduler masks with it
    .equ SDEV_TASK_STACK, 16384
    .equ SDEV_FRAME, 800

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
    mov x0, #0x33ff                    // CPTR_EL2: RES1 bits only, so EL1 may use FP/SIMD
    msr cptr_el2, x0
    mov x0, #0x3c5                     // EL1h with D, A, I, F masked
    msr spsr_el2, x0
    adr x0, .Lat_el1
    msr elr_el2, x0
    eret
.Lat_el1:
    ldr x0, =__stack_top
    mov sp, x0
    // FP/SIMD on: linked C code may use it (exception frames save it).
    mov x0, #(3 << 20)                 // CPACR_EL1.FPEN: no traps
    msr cpacr_el1, x0
    isb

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
    ldr x0, =__mmu
    cbz x0, .Lmmu_done
    bl sdev_mmu_on
.Lmmu_done:
    ldr x0, =sdev_task_state
    mov x1, #1
    str x1, [x0]                       // the main program is task 0, ready
    bl sdev_main
    mov x0, #0
    bl sdev_halt
.Lpark:
    wfe
    b .Lpark

    .text
    .p2align 2

// Identity-map the address space in 1 GiB blocks: the blocks holding
// [__ram_start, __ram_end) as normal write-back cached memory, every other
// block as device memory. Then turn on the MMU and both caches. Atomics need
// this: exclusive loads/stores are only dependable on normal memory.
sdev_mmu_on:
    ldr x0, =sdev_page_table
    ldr x1, =__ram_start
    lsr x1, x1, #30                    // first RAM block
    ldr x2, =__ram_end
    sub x2, x2, #1
    lsr x2, x2, #30                    // last RAM block
    mov x3, #0                         // block index
    ldr x5, =0x0000000000000705        // normal: AttrIndx 1, inner shareable, AF
    ldr x6, =0x0060000000000401        // device: AttrIndx 0, AF, never execute
1:  lsl x4, x3, #30
    cmp x3, x1
    b.lo 2f
    cmp x3, x2
    b.hi 2f
    orr x4, x4, x5
    b 3f
2:  orr x4, x4, x6
3:  str x4, [x0, x3, lsl #3]
    add x3, x3, #1
    cmp x3, #512
    b.lo 1b

    ldr x1, =0xff00                    // MAIR: attr0 Device-nGnRnE, attr1 normal WB
    msr mair_el1, x1
    ldr x1, =0x100803519               // TCR: T0SZ=25 (39-bit VA, starts at level 1), 4K
    msr tcr_el1, x1                    //   granule, WB inner/outer, inner shareable,
    msr ttbr0_el1, x0                  //   no TTBR1 walks, 36-bit physical
    isb
    tlbi vmalle1
    dsb ish
    isb
    ldr x1, =0x30d01805                // SCTLR: RES1 bits + M (MMU), C, I (caches)
    msr sctlr_el1, x1
    isb
    ret

// x0 = bytes → x0 = address of that many zeroed bytes, 8-byte aligned.
// A bump allocator over [__heap_start, __heap_end): nothing is ever freed.
// The bump is atomic, so tasks may allocate concurrently.
    .globl sdev_alloc
sdev_alloc:
    add x0, x0, #7
    and x0, x0, #~7
    ldr x1, =sdev_heap_next
1:  ldaxr x2, [x1]
    cbnz x2, 2f
    ldr x2, =__heap_start              // first allocation
2:  add x3, x2, x0
    ldr x4, =__heap_end
    cmp x3, x4
    b.hi 4f
    stlxr w5, x3, [x1]
    cbnz w5, 1b
    mov x4, x2                         // zero the block
3:  cmp x4, x3
    b.hs 5f
    str xzr, [x4], #8
    b 3b
4:  clrex
    ldr x0, =.Loom_msg
    bl sdev_say_str
    mov x0, #75
    bl sdev_halt
5:  mov x0, x2
    ret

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

// Every exception saves the whole register file as an 800-byte frame on the
// current stack: x0..x30, ELR, SPSR (bytes 0..263), then q0..q31, FPCR and
// FPSR (bytes 272..799) for C code that uses floating point or SIMD.
// Switching task = saving the frame's
// address for this task and restoring another task's frame.
.macro SAVE_FRAME
    sub sp, sp, #SDEV_FRAME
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
    add x0, sp, #272
    stp q0, q1, [x0, #0]
    stp q2, q3, [x0, #32]
    stp q4, q5, [x0, #64]
    stp q6, q7, [x0, #96]
    stp q8, q9, [x0, #128]
    stp q10, q11, [x0, #160]
    stp q12, q13, [x0, #192]
    stp q14, q15, [x0, #224]
    stp q16, q17, [x0, #256]
    stp q18, q19, [x0, #288]
    stp q20, q21, [x0, #320]
    stp q22, q23, [x0, #352]
    stp q24, q25, [x0, #384]
    stp q26, q27, [x0, #416]
    stp q28, q29, [x0, #448]
    stp q30, q31, [x0, #480]
    mrs x1, fpcr
    mrs x2, fpsr
    str x1, [x0, #512]
    str x2, [x0, #520]
.endm

    .globl sdev_irq
sdev_irq:
    SAVE_FRAME
    movz x19, #:abs_g1:__gicc_base
    movk x19, #:abs_g0_nc:__gicc_base
    ldr w20, [x19, #0x0c]              // GICC_IAR: acknowledge
    and x0, x20, #0x3ff
    cmp x0, #1020
    b.hs sdev_exc_return               // 1020..1023: spurious, nothing to do
    // With preemption on, the timer belongs to the scheduler.
    cmp x0, #30
    b.ne 1f
    ldr x1, =sdev_slice
    ldr x1, [x1]
    cbz x1, 1f
    msr cntp_tval_el0, x1              // next time slice
    str w20, [x19, #0x10]              // GICC_EOIR
    b sdev_switch
1:  ldr x1, =sdev_fn_on_interrupt
    cbz x1, 2f
    str x0, [sp, #-16]!                // our convention: argument on the stack
    blr x1
    add sp, sp, #16
    b 3f
2:  bl sdev_irq_disable                // nobody handles it: switch it off, or a
                                       // level interrupt would fire forever
3:  str w20, [x19, #0x10]              // GICC_EOIR
    b sdev_exc_return

// Synchronous exceptions: `svc #0` is task_yield; anything else is a fault.
    .globl sdev_sync
sdev_sync:
    SAVE_FRAME
    mrs x0, esr_el1
    lsr x1, x0, #26
    cmp x1, #0x15                      // EC: SVC from AArch64
    b.ne sdev_fault
    b sdev_switch

// Round-robin: save this task's frame, resume the next ready task.
sdev_switch:
    clrex                              // a half-done ldxr/stxr pair must retry
    ldr x1, =sdev_task_cur
    ldr x2, [x1]
    ldr x3, =sdev_task_sp
    mov x4, sp
    str x4, [x3, x2, lsl #3]
    ldr x5, =sdev_task_state
    mov x6, #1
3:  add x7, x2, x6
    and x7, x7, #(SDEV_MAX_TASKS - 1)
    ldr x8, [x5, x7, lsl #3]
    cmp x8, #1
    b.eq 4f
    add x6, x6, #1
    cmp x6, #SDEV_MAX_TASKS
    b.ls 3b
    ldr x0, =.Lstuck_msg               // nothing is ready: every task finished or waits
    bl sdev_say_str
    mov x0, #71
    bl sdev_halt
4:  str x7, [x1]
    ldr x4, [x3, x7, lsl #3]
    mov sp, x4

sdev_exc_return:
    add x0, sp, #272
    ldr x1, [x0, #512]
    ldr x2, [x0, #520]
    msr fpcr, x1
    msr fpsr, x2
    ldp q0, q1, [x0, #0]
    ldp q2, q3, [x0, #32]
    ldp q4, q5, [x0, #64]
    ldp q6, q7, [x0, #96]
    ldp q8, q9, [x0, #128]
    ldp q10, q11, [x0, #160]
    ldp q12, q13, [x0, #192]
    ldp q14, q15, [x0, #224]
    ldp q16, q17, [x0, #256]
    ldp q18, q19, [x0, #288]
    ldp q20, q21, [x0, #320]
    ldp q22, q23, [x0, #352]
    ldp q24, q25, [x0, #384]
    ldp q26, q27, [x0, #416]
    ldp q28, q29, [x0, #448]
    ldp q30, q31, [x0, #480]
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
    add sp, sp, #SDEV_FRAME
    eret

// ---- tasks -----------------------------------------------------------------
//
// Up to SDEV_MAX_TASKS tasks (task 0 is the main program), each with its own
// SDEV_TASK_STACK-byte stack. States: 0 free, 1 ready, 2 finished.

// x0 = function address, x1 = argument. Returns the new task id, or -1.
    .globl sdev_task_spawn
sdev_task_spawn:
    ldr x2, =sdev_task_state
    mov x3, #1
1:  ldr x4, [x2, x3, lsl #3]
    cbz x4, 2f
    add x3, x3, #1
    cmp x3, #SDEV_MAX_TASKS
    b.lo 1b
    mov x0, #-1
    ret
2:  ldr x5, =sdev_task_stacks          // top of this task's stack
    add x6, x3, #1
    mov x7, #SDEV_TASK_STACK
    madd x5, x6, x7, x5
    sub x5, x5, #SDEV_FRAME            // a frame that "returns" into sdev_task_entry
    stp x1, x0, [x5, #0]               // x0 = argument, x1 = function
    stp xzr, xzr, [x5, #224]           // x28, x29
    adr x6, sdev_task_entry
    stp xzr, x6, [x5, #240]            // x30, ELR
    mrs x6, daif
    mov x7, #5                         // EL1h, with the spawner's interrupt mask
    orr x6, x6, x7
    str x6, [x5, #256]
    ldr x6, =sdev_task_sp
    str x5, [x6, x3, lsl #3]
    mov x6, #1
    str x6, [x2, x3, lsl #3]           // ready
    mov x0, x3
    ret

sdev_task_entry:
    str x0, [sp, #-16]!
    blr x1
    add sp, sp, #16
    ldr x1, =sdev_task_cur
    ldr x2, [x1]
    ldr x3, =sdev_task_result
    str x0, [x3, x2, lsl #3]
    ldr x3, =sdev_task_state
    mov x4, #2
    str x4, [x3, x2, lsl #3]           // finished: never scheduled again
    svc #0
    b .

// x0 = task id. Waits (yielding) until it finishes; returns its result.
    .globl sdev_task_join
sdev_task_join:
    cmp x0, #SDEV_MAX_TASKS
    b.hs 2f                            // also catches negative ids
    ldr x2, =sdev_task_state
1:  ldr x3, [x2, x0, lsl #3]
    cbz x3, 2f
    cmp x3, #2
    b.eq 3f
    svc #0
    b 1b
2:  mov x0, #-1
    ret
3:  ldr x2, =sdev_task_result
    ldr x0, [x2, x0, lsl #3]
    ret

// x0 = task id. 1 if it has finished, else 0.
    .globl sdev_task_done
sdev_task_done:
    mov x1, x0
    mov x0, #0
    cmp x1, #SDEV_MAX_TASKS
    b.hs 1f
    ldr x2, =sdev_task_state
    ldr x3, [x2, x1, lsl #3]
    cmp x3, #2
    cset x0, eq
1:  ret

// ---- locks ------------------------------------------------------------------
//
// A lock is a 32-bit word: 0 free, 1 held. Acquire uses an exclusive load with
// acquire ordering; release is a store with release ordering, so everything
// done while holding the lock is visible to the next holder.

// x0 = lock address. Waits (yielding to other tasks) until it is ours.
    .globl sdev_lock_acquire
sdev_lock_acquire:
1:  ldaxr w1, [x0]
    cbnz w1, 2f
    mov w2, #1
    stxr w3, w2, [x0]
    cbnz w3, 1b                        // lost the reservation: try again
    mov x0, #0
    ret
2:  clrex
    svc #0                             // held: let the holder run
    b 1b

// x0 = lock address. 1 if we took it, 0 if someone holds it.
    .globl sdev_lock_try
sdev_lock_try:
1:  ldaxr w1, [x0]
    cbnz w1, 2f
    mov w2, #1
    stxr w3, w2, [x0]
    cbnz w3, 1b
    mov x0, #1
    ret
2:  clrex
    mov x0, #0
    ret

// x0 = lock address.
    .globl sdev_lock_release
sdev_lock_release:
    stlr wzr, [x0]
    mov x0, #0
    ret

// x0 = ticks per time slice, or 0 to stop preempting.
    .globl sdev_tasks_preempt
sdev_tasks_preempt:
    stp x29, x30, [sp, #-32]!
    mov x29, sp
    str x19, [sp, #16]
    mov x19, x0
    // Stop the timer before giving the timer interrupt back: a tick that
    // arrived with the slice already 0 would find nobody to re-arm it.
    msr cntp_ctl_el0, xzr
    isb
    ldr x1, =sdev_slice
    str x0, [x1]
    cbz x0, 1f
    mov x0, #30
    bl sdev_irq_enable
    msr cntp_tval_el0, x19
    mov x0, #1
    msr cntp_ctl_el0, x0
    msr daifclr, #2
    b 2f
1:  msr cntp_ctl_el0, xzr
2:  isb
    ldr x19, [sp, #16]
    ldp x29, x30, [sp], #32
    mov x0, #0
    ret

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

// ---- C support -----------------------------------------------------------
//
// Compilers call these even in freestanding C. Weak: a linked C library's
// own versions win.

    .weak memcpy
    .weak memmove
    .weak memset
    .weak memcmp
memcpy:
    mov x3, x0
1:  cbz x2, 2f
    ldrb w4, [x1], #1
    strb w4, [x3], #1
    sub x2, x2, #1
    b 1b
2:  ret

memmove:
    cmp x0, x1
    b.ls memcpy                        // dst below src: copy forwards
    add x3, x0, x2
    add x1, x1, x2
1:  cbz x2, 2f
    ldrb w4, [x1, #-1]!
    strb w4, [x3, #-1]!
    sub x2, x2, #1
    b 1b
2:  ret

memset:
    mov x3, x0
1:  cbz x2, 2f
    strb w1, [x3], #1
    sub x2, x2, #1
    b 1b
2:  ret

memcmp:
1:  cbz x2, 2f
    ldrb w3, [x0], #1
    ldrb w4, [x1], #1
    subs w3, w3, w4
    b.ne 3f
    sub x2, x2, #1
    b 1b
2:  mov w3, #0
3:  mov w0, w3
    ret

    .ltorg

    .bss
    .p2align 12
sdev_page_table:
    .space 4096
    .p2align 3
sdev_gic_ready:
    .quad 0
sdev_slice:
    .quad 0
sdev_heap_next:
    .quad 0
    .globl sdev_task_cur
sdev_task_cur:
    .quad 0
sdev_task_state:
    .space 8 * SDEV_MAX_TASKS
sdev_task_sp:
    .space 8 * SDEV_MAX_TASKS
sdev_task_result:
    .space 8 * SDEV_MAX_TASKS
    .p2align 4
sdev_task_stacks:
    .space SDEV_TASK_STACK * SDEV_MAX_TASKS

    .section .rodata
    .p2align 3
.Lfault_msg:
    .quad 19
    .ascii "sdev: cpu exception"
    .p2align 3
.Loom_msg:
    .quad 19
    .ascii "sdev: out of memory"
    .p2align 3
.Lstuck_msg:
    .quad 36
    .ascii "sdev: no task can run (all finished)"

    .text
    .p2align 11
    .globl sdev_vectors
sdev_vectors:
    // Four groups (current EL with SP0, current EL with SPx, lower EL
    // AArch64, lower EL AArch32) of four entries: sync, IRQ, FIQ, SError.
    .rept 4
    .p2align 7
    b sdev_sync
    .p2align 7
    b sdev_irq
    .p2align 7
    b sdev_fault
    .p2align 7
    b sdev_fault
    .endr
