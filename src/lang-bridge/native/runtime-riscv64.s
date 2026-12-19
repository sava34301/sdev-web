# SDEV bare-metal runtime — hand-written RISC-V (RV64IMA) assembly.
#
# Linked under every program built by codegen-riscv64.mjs. Runs in machine
# mode with no firmware (QEMU: -bios none). Provides:
#   _start            boot: park every hart but hart 0, set up the stack, the
#                     trap vector and a zeroed .bss, then sdev_main
#   sdev_say_int      print a signed 64-bit integer and a newline
#   sdev_say_str      print an sdev text ([u64 len][bytes]) and a newline
#   sdev_print_int / sdev_print_str   the same without the newline
#   sdev_putc         write one byte to the serial port
#   sdev_halt         stop the machine with an exit code
#   sdev_alloc        zeroed bump allocation for text and lists (never freed)
#   sdev_lock_acquire / try / release   spin locks that yield while waiting
#   sdev_trap         trap entry: interrupts call on_interrupt(id), `ecall` is
#                     task_yield, anything else prints "sdev: cpu exception"
#                     and stops (70)
#   sdev_irq_enable / sdev_irq_disable / sdev_irq_trigger   interrupt control
#   sdev_timer_start / sdev_timer_stop   the hart's CLINT timer
#   sdev_task_spawn / join / done, sdev_tasks_preempt   tasks: round-robin,
#                     switched by `ecall` (task_yield) or the timer interrupt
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
    .equ SDEV_FRAME, 272               # x1..x31 at 8*n, mepc at 256, mstatus at 264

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

# a0 = bytes → a0 = address of that many zeroed bytes, 8-byte aligned.
# A bump allocator over [__heap_start, __heap_end): nothing is ever freed.
# The bump is atomic (lr.d/sc.d).
    .globl sdev_alloc
sdev_alloc:
    addi a0, a0, 7
    andi a0, a0, -8
    lla a1, sdev_heap_next
    ld t0, .Lc_heap_start
    ld t1, .Lc_heap_end
1:  lr.d.aqrl a2, (a1)
    bnez a2, 2f
    mv a2, t0                          # first allocation
2:  add a3, a2, a0
    bltu t1, a3, 4f
    bltu a3, a2, 4f                    # wrapped around
    sc.d.aqrl a5, a3, (a1)
    bnez a5, 1b
    mv a4, a2                          # zero the block
3:  bgeu a4, a3, 5f
    sd zero, 0(a4)
    addi a4, a4, 8
    j 3b
4:  lla a0, .Loom_msg
    call sdev_say_str
    li a0, 75
    call sdev_halt
5:  mv a0, a2
    ret

# a0 = byte
    .globl sdev_putc
sdev_putc:
    ld t0, .Lc_uart
1:  lbu t1, 5(t0)                      # LSR
    andi t1, t1, 0x20                  # THRE: room in the transmitter
    beqz t1, 1b
    sb a0, 0(t0)                       # THR
    ret

# a0 = pointer to [u64 len][bytes]; prints it and a newline.
    .globl sdev_say_str
sdev_say_str:
    addi sp, sp, -16
    sd ra, 8(sp)
    call sdev_print_str
    li a0, 10
    call sdev_putc
    ld ra, 8(sp)
    addi sp, sp, 16
    li a0, 0
    ret

# a0 = signed 64-bit integer; prints it and a newline.
    .globl sdev_say_int
sdev_say_int:
    addi sp, sp, -16
    sd ra, 8(sp)
    call sdev_print_int
    li a0, 10
    call sdev_putc
    ld ra, 8(sp)
    addi sp, sp, 16
    li a0, 0
    ret

# a0 = pointer to [u64 len][bytes]
    .globl sdev_print_str
sdev_print_str:
    addi sp, sp, -32
    sd ra, 24(sp)
    sd s1, 16(sp)
    sd s2, 8(sp)
    ld s2, 0(a0)
    addi s1, a0, 8
1:  beqz s2, 2f
    lbu a0, 0(s1)
    call sdev_putc
    addi s1, s1, 1
    addi s2, s2, -1
    j 1b
2:  ld ra, 24(sp)
    ld s1, 16(sp)
    ld s2, 8(sp)
    addi sp, sp, 32
    li a0, 0
    ret

# a0 = signed 64-bit integer
    .globl sdev_print_int
sdev_print_int:
    addi sp, sp, -64
    sd ra, 56(sp)
    sd s1, 48(sp)
    sd s2, 40(sp)
    addi s1, sp, 32                    # digits are written backwards from here
    mv s2, a0
    bgez s2, 1f
    li a0, '-'
    call sdev_putc
    neg s2, s2                         # INT64_MIN stays itself; divu treats it as 2^63
1:  li t2, 10
2:  remu t3, s2, t2
    divu s2, s2, t2
    addi t3, t3, '0'
    addi s1, s1, -1
    sb t3, 0(s1)
    bnez s2, 2b
3:  addi t0, sp, 32
    bgeu s1, t0, 4f
    lbu a0, 0(s1)
    call sdev_putc
    addi s1, s1, 1
    j 3b
4:  ld ra, 56(sp)
    ld s1, 48(sp)
    ld s2, 40(sp)
    addi sp, sp, 64
    li a0, 0
    ret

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
# Every trap saves the whole register file as a 272-byte frame on the current
# stack: x1, x3..x31, mepc, mstatus. Switching task = saving the frame's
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

# ---- interrupts and the timer --------------------------------------------------

# a0 = interrupt id. Software ids are always enabled; 30 is the timer;
# 32 + n is PLIC source n (priority 1, routed to hart 0's machine mode).
    .globl sdev_irq_enable
sdev_irq_enable:
    li t0, 30
    bne a0, t0, 1f
    li t0, 0x80
    csrs mie, t0                       # MTIE
    j 9f
1:  li t0, 32
    bltu a0, t0, 9f
    addi t1, a0, -32
    ld t2, .Lc_plic
    slli t3, t1, 2
    add t3, t2, t3
    li t4, 1
    sw t4, 0(t3)                       # priority
    li t3, 0x200000
    add t3, t2, t3
    sw zero, 0(t3)                     # context 0 threshold: let everything through
    srli t3, t1, 5
    slli t3, t3, 2
    li t4, 0x2000
    add t3, t3, t4
    add t3, t2, t3                     # context 0 enable word
    andi t5, t1, 31
    li t4, 1
    sll t4, t4, t5
    lw t6, 0(t3)
    or t6, t6, t4
    sw t6, 0(t3)
9:  li a0, 0
    ret

# a0 = interrupt id. (Software interrupts cannot be switched off, as on GICv2.)
    .globl sdev_irq_disable
sdev_irq_disable:
    li t0, 30
    bne a0, t0, 1f
    li t0, 0x80
    csrc mie, t0
    j 9f
1:  li t0, 32
    bltu a0, t0, 9f
    addi t1, a0, -32
    ld t2, .Lc_plic
    srli t3, t1, 5
    slli t3, t3, 2
    li t4, 0x2000
    add t3, t3, t4
    add t3, t2, t3
    andi t5, t1, 31
    li t4, 1
    sll t4, t4, t5
    not t4, t4
    lw t6, 0(t3)
    and t6, t6, t4
    sw t6, 0(t3)
9:  li a0, 0
    ret

# a0 = software interrupt id 0..15, raised on this hart.
    .globl sdev_irq_trigger
sdev_irq_trigger:
    andi t1, a0, 15
    li t2, 1
    sll t2, t2, t1
    lla t3, sdev_soft_pending
    amoor.d.aqrl zero, t2, (t3)
    ld t4, .Lc_clint
    li t5, 1
    sw t5, 0(t4)                       # msip
    li a0, 0
    ret

# a0 = ticks from now. The interrupt stays raised until restarted or stopped.
    .globl sdev_timer_start
sdev_timer_start:
    ld t0, .Lc_clint
    li t1, 0xbff8
    add t1, t0, t1
    ld t2, 0(t1)                       # mtime
    add t2, t2, a0
    li t1, 0x4000
    add t1, t0, t1
    sd t2, 0(t1)                       # mtimecmp (hart 0)
    li a0, 0
    ret

    .globl sdev_timer_stop
sdev_timer_stop:
    ld t0, .Lc_clint
    li t1, 0x4000
    add t1, t0, t1
    li t2, -1
    sd t2, 0(t1)                       # never: also clears a pending tick
    li a0, 0
    ret

# ---- tasks -----------------------------------------------------------------
#
# Up to SDEV_MAX_TASKS tasks (task 0 is the main program), each with its own
# SDEV_TASK_STACK-byte stack. States: 0 free, 1 ready, 2 finished.

# a0 = function address, a1 = argument. Returns the new task id, or -1.
    .globl sdev_task_spawn
sdev_task_spawn:
    lla t0, sdev_task_state
    li t1, 1
1:  slli t2, t1, 3
    add t2, t0, t2
    ld t3, 0(t2)
    beqz t3, 2f
    addi t1, t1, 1
    li t4, SDEV_MAX_TASKS
    bltu t1, t4, 1b
    li a0, -1
    ret
2:  lla t4, sdev_task_stacks           # top of this task's stack
    addi t5, t1, 1
    li t6, SDEV_TASK_STACK
    mul t5, t5, t6
    add t4, t4, t5
    addi t4, t4, -SDEV_FRAME           # a frame that "returns" into sdev_task_entry
    sd a1, 80(t4)                      # a0 = argument
    sd a0, 88(t4)                      # a1 = function
    sd zero, 8(t4)                     # ra
    sd zero, 64(t4)                    # s0
    lla t5, sdev_task_entry
    sd t5, 256(t4)                     # mepc
    csrr t5, mstatus
    andi t5, t5, 8                     # the spawner's MIE becomes the task's MPIE
    slli t5, t5, 4
    li t6, 0x1800                      # MPP: machine mode
    or t5, t5, t6
    sd t5, 264(t4)
    lla t5, sdev_task_sp
    slli t6, t1, 3
    add t5, t5, t6
    sd t4, 0(t5)
    li t5, 1
    sd t5, 0(t2)                       # ready
    mv a0, t1
    ret

sdev_task_entry:
    addi sp, sp, -16
    sd a0, 0(sp)
    jalr a1
    addi sp, sp, 16
    lla t1, sdev_task_cur
    ld t2, 0(t1)
    slli t4, t2, 3
    lla t3, sdev_task_result
    add t3, t3, t4
    sd a0, 0(t3)
    lla t3, sdev_task_state
    add t3, t3, t4
    li t5, 2
    sd t5, 0(t3)                       # finished: never scheduled again
    ecall
    j .

# a0 = task id. Waits (yielding) until it finishes; returns its result.
    .globl sdev_task_join
sdev_task_join:
    li t0, SDEV_MAX_TASKS
    bgeu a0, t0, 2f                    # also catches negative ids
    slli t1, a0, 3
    lla t2, sdev_task_state
    add t2, t2, t1
1:  ld t3, 0(t2)
    beqz t3, 2f
    li t4, 2
    beq t3, t4, 3f
    ecall
    j 1b
2:  li a0, -1
    ret
3:  lla t2, sdev_task_result
    add t2, t2, t1
    ld a0, 0(t2)
    ret

# a0 = task id. 1 if it has finished, else 0.
    .globl sdev_task_done
sdev_task_done:
    li t0, SDEV_MAX_TASKS
    bgeu a0, t0, 1f
    slli t1, a0, 3
    lla t2, sdev_task_state
    add t2, t2, t1
    ld t3, 0(t2)
    addi t3, t3, -2
    seqz a0, t3
    ret
1:  li a0, 0
    ret

# a0 = ticks per time slice, or 0 to stop preempting.
    .globl sdev_tasks_preempt
sdev_tasks_preempt:
    addi sp, sp, -16
    sd ra, 8(sp)
    sd s1, 0(sp)
    mv s1, a0
    # Stop the timer before giving the timer interrupt back: a tick that
    # arrived with the slice already 0 would find nobody to re-arm it.
    call sdev_timer_stop
    lla t0, sdev_slice
    sd s1, 0(t0)
    beqz s1, 1f
    li t0, 0x80
    csrs mie, t0                       # MTIE
    mv a0, s1
    call sdev_timer_start
    csrsi mstatus, 8                   # MIE
1:  ld ra, 8(sp)
    ld s1, 0(sp)
    addi sp, sp, 16
    li a0, 0
    ret

# ---- locks ------------------------------------------------------------------
#
# A lock is a 32-bit word: 0 free, 1 held. Acquire is lr.w.aq/sc.w; release
# is a fence and a store, so everything done while holding the lock is
# visible to the next holder.

# a0 = lock address. Waits (yielding to other tasks) until it is ours.
    .globl sdev_lock_acquire
sdev_lock_acquire:
    li t1, 1
1:  lr.w.aq t0, (a0)
    bnez t0, 2f
    sc.w t2, t1, (a0)
    bnez t2, 1b                        # lost the reservation: try again
    li a0, 0
    ret
2:  ecall                              # held: let the holder run
    j 1b

# a0 = lock address. 1 if we took it, 0 if someone holds it.
    .globl sdev_lock_try
sdev_lock_try:
    li t1, 1
1:  lr.w.aq t0, (a0)
    bnez t0, 2f
    sc.w t2, t1, (a0)
    bnez t2, 1b
    li a0, 1
    ret
2:  li a0, 0
    ret

# a0 = lock address.
    .globl sdev_lock_release
sdev_lock_release:
    fence rw, w
    sw zero, 0(a0)
    li a0, 0
    ret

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
.Lc_heap_start: .quad __heap_start
.Lc_heap_end:   .quad __heap_end
.Lc_uart:       .quad __uart_base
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
.Loom_msg:
    .quad 19
    .ascii "sdev: out of memory"
    .p2align 3
.Lstuck_msg:
    .quad 36
    .ascii "sdev: no task can run (all finished)"

    .bss
    .p2align 3
sdev_heap_next:
    .quad 0
sdev_slice:
    .quad 0
sdev_soft_pending:
    .quad 0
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
