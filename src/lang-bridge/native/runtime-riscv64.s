# SDEV bare-metal runtime — hand-written RISC-V (RV64IMAFD) assembly.
#
# Linked under every program built by codegen-riscv64.mjs. Runs in machine
# mode with no firmware (QEMU: -bios none). Only what SDEV cannot say lives
# here; the rest of the runtime (serial output, printing, the heap, interrupt
# control, the timer, tasks and locks) is SDEV in runtime-common.sdev and
# runtime-riscv64.sdev, compiled with every program. Provides:
#   _start            boot: park every hart but hart 0, set up the stack, the
#                     trap vector and a zeroed .bss, then sdev_main
#   sdev_halt         stop the machine with an exit code
#   sdev_trap         trap entry: interrupts call on_interrupt(id), `ecall` is
#                     task_yield, anything else prints "sdev: cpu exception"
#                     and stops (70)
#   sdev_task_entry   first code a new task runs: fn(arg), then finish
#   the task switch and the weak memcpy/memset/memmove/memcmp for linked C
#   the tables (task state/sp/result/stacks, heap pointer, timer slice, soft
#                     interrupt mask, sdev_fscratch/sdev_fmath for
#                     runtime-float.sdev), made global for link_addr
#
# Interrupt ids are the ARM64 target's, so programs and the hosted simulation
# (lang/stdlib/v2/irq.sdev) need no change:
#   0..15   software interrupts (irq_trigger), always enabled; one CLINT
#           software interrupt plus a pending mask, delivered lowest id first
#   30      the machine timer (CLINT mtimecmp), timer_irq()
#   32 + n  PLIC source n (QEMU virt: the UART is source 10, id 42)
#
# The serial port is a 16550 UART at __uart_base (set by the linker script).
# If __semihost is non-zero, sdev_halt writes the exit code to the SiFive
# test device at __test_base (QEMU `virt`: the emulator exits with that
# code); otherwise the hart sleeps forever.
#
# Every address the linker script decides is read from the constant table at
# the end, so boards may put RAM and devices anywhere in the 64-bit space.

    .equ SDEV_MAX_TASKS, 8             # a power of two: the scheduler masks with it
    .equ SDEV_TASK_STACK, 16384
    .equ SDEV_FRAME, 544               # x1..x31 at 8*n, mepc 256, mstatus 264,
                                       # f0..f31 at 272 + 8*n, fcsr 528
    # The SDEV half of the runtime reads these with link_addr.
    .globl SDEV_MAX_TASKS, SDEV_TASK_STACK, SDEV_FRAME

    .option norvc
    .section .text.boot, "ax"
    .globl _start
_start:
    csrr t0, mhartid
    bnez t0, .Lpark                    # only hart 0 runs the program
    ld sp, .Lc_stack_top
    lla t0, sdev_trap
    csrw mtvec, t0                     # direct mode: every trap goes there
    li t0, 0x808                       # MSIE + MEIE: software and PLIC interrupts
    csrw mie, t0                       # (the timer's MTIE comes with irq_enable(30))
    li t0, 0x2000                      # mstatus.FS = Initial: the F/D unit on
    csrs mstatus, t0
    csrw fcsr, zero                    # round to nearest, no flags

    # Zero .bss so every global starts at 0, as on the hosted runtimes.
    ld t0, .Lc_bss_start
    ld t1, .Lc_bss_end
.Lzero:
    bgeu t0, t1, .Lzeroed
    sd zero, 0(t0)
    addi t0, t0, 8
    j .Lzero
.Lzeroed:
    ld t0, .Lc_clint
    li t1, 0x4000
    add t0, t0, t1
    li t1, -1
    sd t1, 0(t0)                       # mtimecmp: no timer tick until timer_start
    lla t0, sdev_task_state
    li t1, 1
    sd t1, 0(t0)                       # the main program is task 0, ready
    call sdev_main
    li a0, 0
    call sdev_halt
.Lpark:
    wfi
    j .Lpark

    .text
    .p2align 2

# a0 = exit code. Never returns.
    .globl sdev_halt
sdev_halt:
    ld t0, .Lc_semihost
    beqz t0, .Lhalt_sleep
    ld t0, .Lc_test
    li t1, 0x5555                      # FINISHER_PASS: exit code 0
    beqz a0, 1f
    slli t1, a0, 16
    li t2, 0x3333                      # FINISHER_FAIL with the code above it
    or t1, t1, t2
1:  sw t1, 0(t0)
.Lhalt_sleep:
    wfi
    j .Lhalt_sleep

# ---- traps ------------------------------------------------------------------
#
# Every trap saves the whole register file as a 544-byte frame on the current
# stack: x1, x3..x31, mepc, mstatus, f0..f31, fcsr (floats and linked C may
# have FP values live anywhere). Switching task = saving the frame's
# address for this task and restoring another task's frame.

.macro SAVE_FRAME
    addi sp, sp, -SDEV_FRAME
    sd x1, 8(sp)
    .irp n, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31
    sd x\n, (\n * 8)(sp)
    .endr
    csrr t0, mepc
    sd t0, 256(sp)
    csrr t0, mstatus
    sd t0, 264(sp)
    .irp n, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31
    fsd f\n, (272 + \n * 8)(sp)
    .endr
    frcsr t0
    sd t0, 528(sp)
.endm

    .weak sdev_fn_on_interrupt

    .p2align 2
    .globl sdev_trap
sdev_trap:
    SAVE_FRAME
    csrr t0, mcause
    bltz t0, .Lirq                     # top bit: an interrupt
    li t1, 11                          # environment call from machine mode
    bne t0, t1, sdev_fault
    ld t1, 256(sp)
    addi t1, t1, 4                     # resume after the ecall
    sd t1, 256(sp)
    j sdev_switch

.Lirq:
    slli t0, t0, 1
    srli t0, t0, 1
    li t1, 3
    beq t0, t1, .Lirq_soft
    li t1, 7
    beq t0, t1, .Lirq_timer
    li t1, 11
    beq t0, t1, .Lirq_ext
    j sdev_trap_return

    # Software interrupts: the lowest pending id, one per trap. Interrupts
    # stay masked while we run, so the pending mask is ours to change.
.Lirq_soft:
    ld t2, .Lc_clint
    sw zero, 0(t2)                     # msip: acknowledge
    lla t3, sdev_soft_pending
    ld t4, 0(t3)
    beqz t4, sdev_trap_return
    neg t5, t4
    and t5, t4, t5                     # lowest set bit
    li a0, 0
    mv t6, t5
1:  srli t6, t6, 1
    beqz t6, 2f
    addi a0, a0, 1
    j 1b
2:  xor t4, t4, t5
    sd t4, 0(t3)
    beqz t4, 3f
    li t6, 1
    sw t6, 0(t2)                       # more pending: come back for the next
3:  call .Ldeliver
    j sdev_trap_return

    # With preemption on, the timer belongs to the scheduler.
.Lirq_timer:
    ld t1, sdev_slice
    beqz t1, 1f
    mv a0, t1
    call sdev_timer_start              # next time slice
    j sdev_switch
1:  li a0, 30
    call .Ldeliver
    j sdev_trap_return

    # Device interrupts: claim at the PLIC, handle, complete.
.Lirq_ext:
    ld s1, .Lc_plic
    li t1, 0x200004                    # context 0 (hart 0, machine mode): claim
    add s1, s1, t1
    lw s2, 0(s1)
    beqz s2, sdev_trap_return
    addi a0, s2, 32
    call .Ldeliver
    sw s2, 0(s1)                       # complete
    j sdev_trap_return

# a0 = interrupt id: call the program's `to on_interrupt with id` (a weak
# symbol), or switch the interrupt off if there is none — a level interrupt
# nobody handles would fire forever.
.Ldeliver:
    addi sp, sp, -16
    sd ra, 8(sp)
    sd a0, 0(sp)
    ld t0, .Lc_handler
    beqz t0, 1f
    addi sp, sp, -16
    sd a0, 0(sp)                       # our convention: argument on the stack
    jalr t0
    addi sp, sp, 16
    j 2f
1:  call sdev_irq_disable
2:  ld ra, 8(sp)
    addi sp, sp, 16
    ret

# Round-robin: save this task's frame, resume the next ready task.
sdev_switch:
    lla t0, sdev_resv
    sc.w zero, zero, (t0)              # a half-done lr/sc pair must retry
    lla t1, sdev_task_cur
    ld t2, 0(t1)
    lla t3, sdev_task_sp
    slli t4, t2, 3
    add t4, t3, t4
    sd sp, 0(t4)
    lla t5, sdev_task_state
    li t6, 1
1:  add a1, t2, t6
    andi a1, a1, SDEV_MAX_TASKS - 1
    slli a2, a1, 3
    add a3, t5, a2
    ld a4, 0(a3)
    li a5, 1
    beq a4, a5, 2f
    addi t6, t6, 1
    li a5, SDEV_MAX_TASKS
    bleu t6, a5, 1b
    lla a0, .Lstuck_msg                # nothing is ready: every task finished or waits
    call sdev_say_str
    li a0, 71
    call sdev_halt
2:  sd a1, 0(t1)
    add a3, t3, a2
    ld sp, 0(a3)

sdev_trap_return:
    ld t0, 256(sp)
    csrw mepc, t0
    ld t0, 264(sp)
    csrw mstatus, t0
    ld t0, 528(sp)
    fscsr t0
    .irp n, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31
    fld f\n, (272 + \n * 8)(sp)
    .endr
    ld x1, 8(sp)
    .irp n, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31
    ld x\n, (\n * 8)(sp)
    .endr
    addi sp, sp, SDEV_FRAME
    mret

# Any other trap (illegal instruction, access fault, misaligned access, …)
# prints "sdev: cpu exception" and stops with code 70.
sdev_fault:
    ld sp, .Lc_stack_top               # whatever went wrong, print from a good stack
    lla a0, .Lfault_msg
    call sdev_say_str
    li a0, 70
    call sdev_halt

# ---- tasks -----------------------------------------------------------------
#
# Up to SDEV_MAX_TASKS tasks (task 0 is the main program), each with its own
# SDEV_TASK_STACK-byte stack. States: 0 free, 1 ready, 2 finished. Spawning,
# joining and finishing are runtime-common.sdev; switching is sdev_switch.

# A new task's first frame returns here (runtime-common.sdev __rt_task_spawn
# builds it) with a0 = argument, a1 = function.
    .globl sdev_task_entry
sdev_task_entry:
    addi sp, sp, -16
    sd a0, 0(sp)
    jalr a1
    addi sp, sp, 16
    call sdev_task_finish              # record the result: finished, never scheduled again
    ecall
    j .


# ---- C support -----------------------------------------------------------
#
# Compilers call these even in freestanding C. Weak: a linked C library's
# own versions win.

    .weak memcpy
    .weak memmove
    .weak memset
    .weak memcmp
memcpy:
    mv t0, a0
1:  beqz a2, 2f
    lbu t1, 0(a1)
    sb t1, 0(t0)
    addi a1, a1, 1
    addi t0, t0, 1
    addi a2, a2, -1
    j 1b
2:  ret

memmove:
    bleu a0, a1, memcpy                # dst below src: copy forwards
    add t0, a0, a2
    add a1, a1, a2
1:  beqz a2, 2f
    addi a1, a1, -1
    addi t0, t0, -1
    lbu t1, 0(a1)
    sb t1, 0(t0)
    addi a2, a2, -1
    j 1b
2:  ret

memset:
    mv t0, a0
1:  beqz a2, 2f
    sb a1, 0(t0)
    addi t0, t0, 1
    addi a2, a2, -1
    j 1b
2:  ret

memcmp:
1:  beqz a2, 2f
    lbu t0, 0(a0)
    lbu t1, 0(a1)
    sub t2, t0, t1
    bnez t2, 3f
    addi a0, a0, 1
    addi a1, a1, 1
    addi a2, a2, -1
    j 1b
2:  li t2, 0
3:  mv a0, t2
    ret

    .section .rodata
    .p2align 3
.Lc_stack_top:  .quad __stack_top
.Lc_bss_start:  .quad __bss_start
.Lc_bss_end:    .quad __bss_end
.Lc_test:       .quad __test_base
.Lc_semihost:   .quad __semihost
.Lc_clint:      .quad __clint_base
.Lc_plic:       .quad __plic_base
.Lc_handler:    .quad sdev_fn_on_interrupt
    .globl sdev_timer_hz
sdev_timer_hz:  .quad __timer_freq

.Lfault_msg:
    .quad 19
    .ascii "sdev: cpu exception"
    .p2align 3
.Lstuck_msg:
    .quad 36
    .ascii "sdev: no task can run (all finished)"

    .bss
    .p2align 3
    # Shared with the SDEV half of the runtime (link_addr).
    .globl sdev_heap_next, sdev_slice, sdev_soft_pending
    .globl sdev_task_state, sdev_task_sp, sdev_task_result, sdev_task_stacks
sdev_heap_next:
    .quad 0
sdev_slice:
    .quad 0
sdev_soft_pending:
    .quad 0
    # Scratch for runtime-float.sdev: five bignums and the digits of the
    # float being printed (used with interrupts masked).
    .globl sdev_fscratch
sdev_fscratch:
    .space 2048
    # Scratch for the math functions (results, fdlibm's work arrays, and
    # pointers to their constant tables, built on first use).
    .globl sdev_fmath
sdev_fmath:
    .space 1088
sdev_resv:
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
