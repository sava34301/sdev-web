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
#   sdev_lock_acquire / try / release   spin locks on 32-bit words
#   sdev_trap         any trap prints "sdev: cpu exception" and stops (70)
#
# The serial port is a 16550 UART at __uart_base (set by the linker script).
# If __semihost is non-zero, sdev_halt writes the exit code to the SiFive
# test device at __test_base (QEMU `virt`: the emulator exits with that
# code); otherwise the hart sleeps forever.
#
# Every address the linker script decides is read from the constant table at
# the end, so boards may put RAM and devices anywhere in the 64-bit space.

    .option norvc
    .section .text.boot, "ax"
    .globl _start
_start:
    csrr t0, mhartid
    bnez t0, .Lpark                    # only hart 0 runs the program
    ld sp, .Lc_stack_top
    lla t0, sdev_trap
    csrw mtvec, t0                     # direct mode: every trap goes there
    csrw mie, zero

    # Zero .bss so every global starts at 0, as on the hosted runtimes.
    ld t0, .Lc_bss_start
    ld t1, .Lc_bss_end
.Lzero:
    bgeu t0, t1, .Lzeroed
    sd zero, 0(t0)
    addi t0, t0, 8
    j .Lzero
.Lzeroed:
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

# Any trap (illegal instruction, access fault, misaligned access, …) prints
# "sdev: cpu exception" and stops with code 70.
    .p2align 2
    .globl sdev_trap
sdev_trap:
    ld sp, .Lc_stack_top               # whatever went wrong, print from a good stack
    lla a0, .Lfault_msg
    call sdev_say_str
    li a0, 70
    call sdev_halt

# a0 = lock address. Spins until it is ours (one hart, no tasks: a lock held
# by the program itself is never released).
    .globl sdev_lock_acquire
sdev_lock_acquire:
    li t1, 1
1:  lr.w.aq t0, (a0)
    bnez t0, 1b
    sc.w t2, t1, (a0)
    bnez t2, 1b                        # lost the reservation: try again
    li a0, 0
    ret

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
    .globl sdev_timer_hz
sdev_timer_hz:  .quad __timer_freq

.Lfault_msg:
    .quad 19
    .ascii "sdev: cpu exception"
    .p2align 3
.Loom_msg:
    .quad 19
    .ascii "sdev: out of memory"

    .bss
    .p2align 3
sdev_heap_next:
    .quad 0
