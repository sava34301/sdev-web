// SDEV bare-metal runtime — hand-written AArch64 assembly.
//
// Linked under every program built by codegen-aarch64.mjs. Only what SDEV
// cannot say lives here; the rest of the runtime (serial output, printing,
// the heap, GIC control, tasks and locks) is SDEV in runtime-common.sdev and
// runtime-aarch64.sdev, compiled with every program. Provides:
//   _start            boot: park secondary cores, drop to EL1, set up the
//                     stack, FP/SIMD, the exception vectors and a zeroed .bss,
//                     then sdev_main
//   sdev_halt         stop the machine with an exit code
//   sdev_irq          IRQ entry: acknowledge at the GIC, call on_interrupt(id)
//   sdev_mmu_on       identity map: RAM cached, everything else device
//   sdev_task_entry   first code a new task runs: fn(arg), then finish
//   the task switch (svc #0 / timer IRQ), the vectors and the weak
//   memcpy/memset/memmove/memcmp for linked C
//   the tables (task state/sp/result/stacks, heap pointer, timer slice,
//                     sdev_fscratch/sdev_fmath for runtime-float.sdev),
//                     made global for link_addr
//
// The serial port is a PL011 UART at __uart_base (set by the linker script).
// If __semihost is non-zero, sdev_halt asks the debugger/emulator to exit via
// Arm semihosting (QEMU: -semihosting); otherwise the core sleeps forever.

    .equ SDEV_MAX_TASKS, 8             // a power of two: the scheduler masks with it
    .equ SDEV_TASK_STACK, 16384
    .equ SDEV_FRAME, 800
    // The SDEV half of the runtime reads these with link_addr.
    .globl SDEV_MAX_TASKS, SDEV_TASK_STACK, SDEV_FRAME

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
// SDEV_TASK_STACK-byte stack. States: 0 free, 1 ready, 2 finished. Spawning,
// joining and finishing are runtime-common.sdev; switching is sdev_switch.

// A new task's first frame returns here (runtime-common.sdev __rt_task_spawn
// builds it) with x0 = argument, x1 = function.
    .globl sdev_task_entry
sdev_task_entry:
    str x0, [sp, #-16]!
    blr x1
    add sp, sp, #16
    bl sdev_task_finish                // record the result: finished, never scheduled again
    svc #0
    b .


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
    // Shared with the SDEV half of the runtime (link_addr).
    .globl sdev_gic_ready, sdev_slice, sdev_heap_next
    .globl sdev_task_state, sdev_task_sp, sdev_task_result, sdev_task_stacks
sdev_gic_ready:
    .quad 0
sdev_slice:
    .quad 0
sdev_heap_next:
    .quad 0
    // Scratch for runtime-float.sdev: five bignums and the digits of the
    // float being printed (used with interrupts masked).
    .globl sdev_fscratch
sdev_fscratch:
    .space 2048
    // Scratch for the math functions (results, fdlibm's work arrays, and
    // pointers to their constant tables, built on first use).
    .globl sdev_fmath
sdev_fmath:
    .space 1088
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
