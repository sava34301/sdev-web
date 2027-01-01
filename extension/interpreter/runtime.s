# SDEV native runtime — hand-written x86-64 assembly (Linux SysV).
#
# Provides:
#   _start          — ELF entry, calls sdev_main, then exits(0).
#   sdev_say_int    — prints an int64 in %rdi as decimal + newline.
#   sdev_say_str    — prints a length-prefixed UTF-8 string.
#                     %rdi points at [i64 length][bytes...].
#   sdev_alloc      — bump allocator over one anonymous mmap region.
#   sdev_concat     — joins two length-prefixed strings into a fresh one.
#   sdev_chr        — one-byte string from a code point (0..255).
#   sdev_str_int    — decimal text for an int64, as a heap string.
#
# Heap values (Milestone 6c):
#   string = [i64 byte-length][bytes...]
#   list   = [i64 element-count][i64 elements...]
# Both are just a length word followed by payload, so `length(x)` is a
# single load regardless of which one you hand it.
#
# No libc. All syscalls direct.

    .text

# What a text function is handed may be a number: `upper(v)` with 7 in v. TEXT
# leaves the place of a text in the register alone and turns anything else into
# the text it is written as. It keeps all other registers but %r11.
# A text is in memory from sdev_alloc, or the program itself brings it. Those lie
# between `nl` and sdev_texts_end, which the generators put behind the last one,
# and end there too.
.macro TEXT reg
    cmpq sdev_heap_low(%rip), \reg
    jb .Lown\@
    cmpq sdev_heap_high(%rip), \reg
    jb .Ltext\@
.Lspell\@:
    pushq \reg
    call .Lspell
    popq \reg
    jmp .Ltext\@
.Lown\@:
    leaq nl(%rip), %r11
    cmpq %r11, \reg
    jb .Lspell\@
    leaq sdev_texts_end-8(%rip), %r11
    subq \reg, %r11
    jb .Lspell\@
    cmpq %r11, (\reg)
    ja .Lspell\@
.Ltext\@:
.endm

    .globl _start

_start:
    movq (%rsp), %rax               # argc
    movq %rax, sdev_argc(%rip)
    leaq 8(%rsp), %rcx              # argv
    movq %rcx, sdev_argv(%rip)
    incq %rax                       # skip argv[0..argc-1] + NULL
    leaq (%rcx,%rax,8), %rcx
    movq %rcx, sdev_envp(%rip)
    movq $158, %rax                 # sys_arch_prctl
    movq $0x1002, %rdi              # ARCH_SET_FS
    leaq sdev_first_task(%rip), %rsi
    syscall
    # a stack of its own: what the system gives is too small for deep calls
    movq $9, %rax                   # sys_mmap
    xorq %rdi, %rdi
    movq $134217728, %rsi           # 128 MiB, only taken when used
    movq $3, %rdx
    movq $16418, %r10               # MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE
    movq $-1, %r8
    xorq %r9, %r9
    syscall
    cmpq $-4096, %rax
    ja 1f
    leaq 134217728(%rax), %rsp
    movq %rax, %rdi
    leaq sdev_first_task(%rip), %rbx
    call .Lstack_low
    call sdev_main
    jmp 2f
1:  movq $1, sdev_exit_code(%rip)
2:
    movq $231, %rax         # sys_exit_group
    movq sdev_exit_code(%rip), %rdi
    syscall

# The area at %rdi becomes the stack of the task with the block %rbx. Lowest are its
# handlers (32768 × 24 bytes), then a page nobody may touch. Functions look whether they
# are above %fs:72; the 256 KiB below that are for what the runtime itself needs.
.Lstack_low:
    movq %rdi, 80(%rbx)
    leaq 1052672(%rdi), %rax
    movq %rax, 72(%rbx)
    addq $786432, %rdi
    movq $10, %rax                  # sys_mprotect
    movq $4096, %rsi
    xorq %rdx, %rdx
    syscall
    ret

# ---- sdev_too_deep() ---- calls or attempts have no room left: the program throws
    .globl sdev_too_deep
sdev_too_deep:
    leaq .Ltoo_deep(%rip), %rdi
    jmp sdev_throw

# ---- sdev_say_str(struct { i64 len; char bytes[len]; } *) ----
# %rdi = ptr to length-prefixed string
    .globl sdev_say_str
sdev_say_str:
    TEXT %rdi
    # one writev for the text and its newline, so that lines from two tasks
    # cannot end up inside each other
    subq $40, %rsp
    movq (%rdi), %rdx       # length
    leaq 8(%rdi), %rcx      # bytes
    movq %rcx, (%rsp)
    movq %rdx, 8(%rsp)
    leaq nl(%rip), %rcx
    movq %rcx, 16(%rsp)
    movq $1, 24(%rsp)
    movq $20, %rax          # sys_writev
    movq $1, %rdi           # fd = stdout
    movq %rsp, %rsi
    movq $2, %rdx
    syscall
    addq $40, %rsp
    ret

# ---- sdev_say_int(i64) ----
# %rdi = value; writes decimal + newline to stdout.
    .globl sdev_say_int
sdev_say_int:
    pushq %rbp
    movq %rsp, %rbp
    subq $32, %rsp                  # buffer[24] + slack
    movq %rdi, %rax
    leaq -1(%rbp), %rsi             # end of buffer, we write backwards
    movb $10, (%rsi)                # trailing newline
    decq %rsi

    xorl %r8d, %r8d                 # negative flag
    testq %rax, %rax
    jns .Ldigits
    negq %rax
    movl $1, %r8d

.Ldigits:
    movq $10, %rcx
.Ldigit_loop:
    xorq %rdx, %rdx
    divq %rcx                       # %rdx = digit, %rax = quotient
    addb $'0', %dl
    movb %dl, (%rsi)
    decq %rsi
    testq %rax, %rax
    jnz .Ldigit_loop

    testl %r8d, %r8d
    jz .Lno_sign
    movb $'-', (%rsi)
    decq %rsi

.Lno_sign:
    incq %rsi                       # now points at first byte to write
    leaq -1(%rbp), %rdx
    subq %rsi, %rdx
    incq %rdx                       # length = end - start + 1

    movq $1, %rax                   # sys_write
    movq $1, %rdi
    # %rsi already points at start
    syscall

    movq %rbp, %rsp
    popq %rbp
    ret

# ---- sdev_alloc(i64 size) -> ptr ----
# Bump allocator. Every task has an area of its own, found through %fs, so two
# tasks can allocate at the same time without a lock. The program itself takes
# 256 MiB at a time; a task starts with 1 MiB and doubles it. There is no free —
# native SDEV programs are short-lived.
#
# What %fs points at (one block per task, 16 KiB):
#   0 heap pointer   8 heap end   16 size of the next area   24 random state
#  32 the task's own value   40 thread id, 0 once it has ended   48 next free block
#  56 handler depth   64 address of this block   72 where the stack ends (.Lstack_low)
#  80 its handlers
    .globl sdev_alloc
sdev_alloc:
    pushq %rbp
    movq %rsp, %rbp
    testq %rdi, %rdi
    jnz 1f
    movq $8, %rdi
1:  addq $7, %rdi
    andq $-8, %rdi
    movq %fs:0, %rax
    leaq (%rax,%rdi,1), %rcx
    cmpq %fs:8, %rcx
    jbe .Lalloc_fit
    pushq %rdi
    movq %fs:16, %rsi               # size of the next area
    testq %rsi, %rsi
    jnz 1f
    movq $268435456, %rsi           # the program itself: always 256 MiB
    jmp 2f
1:  cmpq $67108864, %rsi
    jae 2f
    leaq (%rsi,%rsi,1), %rcx
    movq %rcx, %fs:16
2:  cmpq %rsi, %rdi
    cmovaq %rdi, %rsi
    pushq %rsi
    movq $9, %rax                   # sys_mmap
    xorq %rdi, %rdi                 # addr = NULL
    movq $3, %rdx                   # PROT_READ|PROT_WRITE
    movq $16418, %r10               # MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE
    movq $-1, %r8
    xorq %r9, %r9
    syscall
    movq %rax, %r8                  # the lowest area, for sdev_text_is
    movq sdev_heap_low(%rip), %rax
1:  cmpq %rax, %r8
    jae 2f
    lock cmpxchgq %r8, sdev_heap_low(%rip)
    jne 1b
2:  movq %r8, %rdi
    addq (%rsp), %r8                # … and the highest end
    movq sdev_heap_high(%rip), %rax
1:  cmpq %rax, %r8
    jbe 2f
    lock cmpxchgq %r8, sdev_heap_high(%rip)
    jne 1b
2:  movq %rdi, %rax
    popq %rcx
    popq %rdi
    leaq (%rax,%rcx,1), %rdx
    movq %rdx, %fs:8
    leaq (%rax,%rdi,1), %rcx
.Lalloc_fit:
    movq %rcx, %fs:0
    popq %rbp
    ret

# ---- sdev_concat(ptr a, ptr b) -> ptr ----
    .globl sdev_concat
sdev_concat:
    TEXT %rdi
    TEXT %rsi
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    movq %rdi, %r12
    movq %rsi, %r13
    movq (%r12), %rbx
    addq (%r13), %rbx
    leaq 8(%rbx), %rdi
    call sdev_alloc
    movq %rax, %r14
    movq %rbx, (%r14)
    leaq 8(%r14), %rdi
    movq (%r12), %rcx
    leaq 8(%r12), %rsi
    rep movsb
.Lcat_b:
    movq (%r13), %rcx
    leaq 8(%r13), %rsi
    rep movsb
.Lcat_done:
    movq %r14, %rax
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    popq %rbp
    ret

# ---- sdev_chr(i64 code) -> ptr ----
    .globl sdev_chr
sdev_chr:
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    movq %rdi, %rbx
    movq $9, %rdi
    call sdev_alloc
    movq $1, (%rax)
    movb %bl, 8(%rax)
    popq %rbx
    popq %rbp
    ret

# ---- sdev_str_int(i64) -> ptr ----
    .globl sdev_str_int
sdev_str_int:
    pushq %rbp
    movq %rsp, %rbp
    subq $48, %rsp
    pushq %rbx
    pushq %r12
    movq %rdi, %rax
    leaq -8(%rbp), %rsi             # write digits backwards
    xorl %r9d, %r9d
    testq %rax, %rax
    jns .Lsi_digits
    negq %rax
    movl $1, %r9d
.Lsi_digits:
    xorq %r8, %r8                   # digit count
    movq $10, %rcx
.Lsi_loop:
    xorq %rdx, %rdx
    divq %rcx
    addb $'0', %dl
    movb %dl, (%rsi)
    decq %rsi
    incq %r8
    testq %rax, %rax
    jnz .Lsi_loop
    testl %r9d, %r9d
    jz .Lsi_nosign
    movb $'-', (%rsi)
    decq %rsi
    incq %r8
.Lsi_nosign:
    incq %rsi
    movq %rsi, %rbx                 # first byte
    movq %r8, %r12                  # length
    movq %r12, %rdi
    addq $8, %rdi
    call sdev_alloc
    movq %r12, (%rax)
    leaq 8(%rax), %rdi
    movq %rbx, %rsi
    movq %r12, %rcx
.Lsi_copy:
    movb (%rsi), %dl
    movb %dl, (%rdi)
    incq %rsi
    incq %rdi
    decq %rcx
    jnz .Lsi_copy
    popq %r12
    popq %rbx
    movq %rbp, %rsp
    popq %rbp
    ret


# ===========================================================================
# Milestone 6d — string library and tomes.
#
#   tome = [i64 count][i64 cap][cap * (i64 key-ptr, i64 value)]
# `length(t)` therefore still reads the header word, like strings and lists.
# ===========================================================================

# ---- sdev_empty() -> ptr (zero-length string) ----
    .globl sdev_empty
sdev_empty:
    pushq %rbp
    movq %rsp, %rbp
    movq $8, %rdi
    call sdev_alloc
    movq $0, (%rax)
    popq %rbp
    ret

# ---- sdev_as_text(v) -> ptr: the text v is, or the one it is written as ----
    .globl sdev_as_text
sdev_as_text:
    TEXT %rdi
    movq %rdi, %rax
    ret

# Is %rax a text the program itself brings (see TEXT)? The answer is "below or
# equal"; %rcx is lost.
.Lown_text:
    leaq nl(%rip), %rcx
    cmpq %rax, %rcx
    ja 1f
    leaq sdev_texts_end-8(%rip), %rcx
    subq %rax, %rcx
    jb 2f
    cmpq %rcx, (%rax)
1:  ret
2:  testq %rsp, %rsp                # neither below nor equal
    ret

# The rest of TEXT: the value on the stack is no text. 0 is the empty one, and a
# pattern between about 1e-19 and 1e19 a decimal: whole numbers of that size
# (above 4e18) hardly occur.
.Lspell:
    pushq %rax
    movq 16(%rsp), %rax
    pushq %rdx
    pushq %rcx
    testq %rax, %rax
    jz 3f
    pushq %rsi
    pushq %rdi
    pushq %r8
    pushq %r9
    pushq %r10
    pushq %r11
    movq %rax, %rdi
    shlq $1, %rax
    shrq $53, %rax
    subq $960, %rax
    cmpq $128, %rax
    jae 2f
    call sdev_str_float
    jmp 5f
2:  call sdev_str_int
5:  popq %r11
    popq %r10
    popq %r9
    popq %r8
    popq %rdi
    popq %rsi
    jmp 4f
3:  leaq .Lstr_empty(%rip), %rax
4:  movq %rax, 32(%rsp)
    popq %rcx
    popq %rdx
    popq %rax
    ret

# ---- sdev_len(v) -> how long a text, list or tome is; 0 for a number ----
    .globl sdev_len
sdev_len:
    cmpq sdev_heap_low(%rip), %rdi
    jb 1f
    cmpq sdev_heap_high(%rip), %rdi
    jae 2f
    movq (%rdi), %rax
    ret
1:  movq %rdi, %rax
    call .Lown_text
    ja 2f
    movq (%rdi), %rax
    ret
2:  xorl %eax, %eax
    ret

# ---- sdev_ord(s, i) -> the byte at i; nobody checks the place ----
    .globl sdev_ord
sdev_ord:
    TEXT %rdi
    movzbl 8(%rdi,%rsi), %eax
    ret

# ---- sdev_plus(a, b) -> a + b, where both may be a text or a number ----
# Joined when one is a text, with 0 as "0", and added otherwise.
    .globl sdev_plus
sdev_plus:
    movq %rdi, %rax
    call .Lis_text
    jbe 1f
    movq %rsi, %rax
    call .Lis_text
    jbe 1f
    leaq (%rdi,%rsi), %rax
    ret
1:  testq %rdi, %rdi
    jnz 2f
    leaq .Lstr_nought(%rip), %rdi
2:  testq %rsi, %rsi
    jnz sdev_concat
    leaq .Lstr_nought(%rip), %rsi
    jmp sdev_concat

# ---- sdev_either(a, b, what) ----
# + - * / < > is, for what 14 to 20, where each side may be a decimal, a whole number or,
# for `+` and `is`, a text; then 21 %, 22 min, 23 max, 24 abs of a and 25 the sum of the
# list a; 26 <= and 27 >=. As BITS on the virtual machines ($either in seed.wat).
    .globl sdev_either
sdev_either:
    cmpq $25, %rdx
    je sdev_total
    movq %rdi, %rax
    call .Lis_decimal
    jb 1f
    movq %rsi, %rax
    call .Lis_decimal
    jb 1f
    # no decimal
    cmpq $14, %rdx
    je sdev_plus
    cmpq $20, %rdx
    je 9f
    ja .Leither_whole
    movq %rdi, %rax
    cmpq $16, %rdx
    jb 5f
    je 6f
    cmpq $18, %rdx
    jb 7f
    je 8f
    cmpq %rsi, %rdi
    setg %al
    movzbq %al, %rax
    ret
5:  subq %rsi, %rax
    ret
6:  imulq %rsi, %rax
    ret
7:  testq %rsi, %rsi
    jz 4f
    cmpq $-1, %rsi
    je 3f
    cqto
    idivq %rsi
    ret
3:  negq %rax
    ret
4:  xorl %eax, %eax
    ret
8:  cmpq %rsi, %rdi
    setl %al
    movzbq %al, %rax
    ret
9:  cmpq %rsi, %rdi
    jne sdev_text_is
    movl $1, %eax
    ret
    # one is a decimal: with a text `+` joins, and they are not the same
1:  cmpq $14, %rdx
    je 2f
    cmpq $20, %rdx
    jne 5f
2:  movq %rdi, %rax
    testq %rax, %rax
    jz 3f
    call .Lis_text
    jbe 4f
3:  movq %rsi, %rax
    testq %rax, %rax
    jz 5f
    call .Lis_text
    ja 5f
    xchgq %rdi, %rsi
    cmpq $20, %rdx
    je 6f
    pushq %rdi                      # the text; the other one goes before it
    movq %rsi, %rdi
    call sdev_str_float
    movq %rax, %rdi
    popq %rsi
    jmp sdev_concat
4:  cmpq $20, %rdx
    je 6f
    pushq %rdi
    movq %rsi, %rdi
    call sdev_str_float
    movq %rax, %rsi
    popq %rdi
    jmp sdev_concat
6:  xorl %eax, %eax
    ret
5:  call sdev_to_dec
    movq %rax, %r8
    movq %rsi, %rdi
    call sdev_to_dec
    movq %rax, %xmm1
    movq %r8, %xmm0
    cmpq $20, %rdx
    ja .Leither_decimals
    cmpq $15, %rdx
    jb 1f
    je 2f
    cmpq $17, %rdx
    jb 3f
    je 4f
    cmpq $19, %rdx
    jb 5f
    je 6f
    ucomisd %xmm1, %xmm0
    sete %al
    setnp %cl
    andb %cl, %al
    movzbq %al, %rax
    ret
1:  addsd %xmm1, %xmm0
    jmp 7f
2:  subsd %xmm1, %xmm0
    jmp 7f
3:  mulsd %xmm1, %xmm0
    jmp 7f
4:  divsd %xmm1, %xmm0
7:  movq %xmm0, %rax
    ret
5:  ucomisd %xmm0, %xmm1
    seta %al
    movzbq %al, %rax
    ret
6:  ucomisd %xmm1, %xmm0
    seta %al
    movzbq %al, %rax
    ret

# 21 to 24 of whole numbers
.Leither_whole:
    cmpq $26, %rdx                  # <=, >=
    jae 5f
    movq %rdi, %rax
    cmpq $22, %rdx
    jb 1f
    je 2f
    cmpq $24, %rdx
    je 3f
    cmpq %rsi, %rdi                 # max
    cmovlq %rsi, %rax
    ret
2:  cmpq %rsi, %rdi
    cmovgq %rsi, %rax
    ret
3:  negq %rax
    cmovsq %rdi, %rax
    ret
1:  leaq 1(%rsi), %rcx              # by 0 or -1 nothing is left over
    cmpq $1, %rcx
    jbe 4f
    cqto
    idivq %rsi
    movq %rdx, %rax
    ret
4:  xorl %eax, %eax
    ret
5:  xorl %eax, %eax
    cmpq $26, %rdx
    jne 7f
    cmpq %rsi, %rdi
    setle %al
    ret
7:  cmpq %rsi, %rdi
    setge %al
    ret

# ---- sdev_decimals(a, b, what) -> 21 a % b, 22 the smaller, 23 the larger of two decimals ----
    .globl sdev_decimals
sdev_decimals:
    movq %rdi, %xmm0
    movq %rsi, %xmm1
.Leither_decimals:                  # of %xmm0 and %xmm1; 24 how far %xmm0 is from 0
    cmpq $26, %rdx
    jae 7f
    cmpq $22, %rdx
    jb 4f
    cmpq $24, %rdx
    je 5f
    ucomisd %xmm1, %xmm0
    jp 1f                           # one is no number: neither is the answer
    je 2f
    cmpq $23, %rdx
    je 3f
    minsd %xmm1, %xmm0
    jmp 6f
3:  maxsd %xmm1, %xmm0
    jmp 6f
1:  addsd %xmm1, %xmm0
    jmp 6f
2:  cmpq $23, %rdx                  # 0 and -0 are the same but for the sign
    je 3f
    orpd %xmm1, %xmm0
    jmp 6f
3:  andpd %xmm1, %xmm0
6:  movq %xmm0, %rax
    ret
4:  subq $16, %rsp
    movsd %xmm1, (%rsp)
    movsd %xmm0, 8(%rsp)
    fldl (%rsp)
    fldl 8(%rsp)
1:  fprem                           # exact, but does it bit by bit when there are many
    fnstsw %ax
    testb $4, %ah
    jnz 1b
    fstp %st(1)
    fstpl (%rsp)
    movq (%rsp), %rax
    addq $16, %rsp
    ret
5:  movq %xmm0, %rax
    btrq $63, %rax
    ret
7:  jne 8f                          # <= and >=: neither when one is no number
    xorl %eax, %eax
    ucomisd %xmm0, %xmm1
    setae %al
    ret
8:  xorl %eax, %eax
    ucomisd %xmm1, %xmm0
    setae %al
    ret

# ---- sdev_total(list) -> the sum of decimals and whole numbers ----
# A whole number up to the first decimal.
sdev_total:
    movq (%rdi), %r8
    leaq 8(%rdi), %r9
    xorl %esi, %esi
1:  testq %r8, %r8
    jz 2f
    movq (%r9), %rax
    call .Lis_decimal
    jb 3f
    addq %rax, %rsi
    addq $8, %r9
    decq %r8
    jmp 1b
2:  movq %rsi, %rax
    ret
3:  cvtsi2sdq %rsi, %xmm1
4:  movq (%r9), %rdi
    call sdev_to_dec
    movq %rax, %xmm0
    addsd %xmm0, %xmm1
    addq $8, %r9
    decq %r8
    jnz 4b
    movq %xmm1, %rax
    ret

# ---- sdev_sum_dec(list) -> the sum of a list of decimals ----
    .globl sdev_sum_dec
sdev_sum_dec:
    movq (%rdi), %rcx
    xorpd %xmm0, %xmm0
1:  testq %rcx, %rcx
    jz 2f
    addsd 8(%rdi), %xmm0
    addq $8, %rdi
    decq %rcx
    jmp 1b
2:  movq %xmm0, %rax
    ret

# ---- sdev_to_dec(v) -> v, a decimal or a whole number, as a decimal ----
# Keeps all registers but %rax, %rcx and %xmm0.
    .globl sdev_to_dec
sdev_to_dec:
    movq %rdi, %rax
    call .Lis_decimal
    jb 1f
    cvtsi2sdq %rdi, %xmm0
    movq %xmm0, %rax
1:  ret

# ---- sdev_spell(v, may) -> ptr: the text v is written as ----
# v is a decimal, a whole number or, when `may` is odd, a text, which stays.
    .globl sdev_spell
sdev_spell:
    movq %rdi, %rax
    call .Lis_decimal
    jb sdev_str_float
    testq $1, %rsi
    jz sdev_str_int
    testq %rdi, %rdi
    jz sdev_str_int
    call .Lis_text
    ja sdev_str_int
    ret

# Is %rax a decimal? "Below"; %rcx is lost. A decimal other than 0 looks like a whole number
# above 4.5e15 or below -4.5e15, which hardly occur; this is asked only where decimals can be.
.Lis_decimal:
    movq %rax, %rcx
    shlq $1, %rcx
    shrq $53, %rcx                  # the exponent
    decq %rcx
    cmpq $2046, %rcx                # not 0 and not the highest one
    jb 2f
    je 3f
    movabsq $0x8000000000000000, %rcx   # -0
    cmpq %rcx, %rax
    je 1f
    clc
    ret
3:  # the highest one: Infinity, or no number at all; below 0 also small whole numbers
    testq %rax, %rax
    jns 1f
    movabsq $0xFFF0000000000000, %rcx
    cmpq %rcx, %rax
    je 1f
    movabsq $0xFFF8000000000000, %rcx
    cmpq %rcx, %rax
    je 1f
    clc
    ret
1:  stc
2:  ret

# Is %rax the place of a text? "Below or equal"; %rcx is lost.
.Lis_text:
    cmpq sdev_heap_low(%rip), %rax
    jb .Lown_text
    movq sdev_heap_high(%rip), %rcx
    decq %rcx
    cmpq %rcx, %rax
    ret

# ---- sdev_text_is(a, b) -> 0/1 ----
# `is` where one side is a text and the other may be a number: a value that
# cannot be the place of a text is none. A text lies in the program itself or
# in memory from sdev_alloc; 0 reads as the empty text.
    .globl sdev_text_is
sdev_text_is:
    movq sdev_heap_low(%rip), %rdx
    movq sdev_heap_high(%rip), %rax
    leaq __executable_start(%rip), %r8
    leaq _end-7(%rip), %r9
    .irp side, rdi, rsi
    cmpq %rdx, %\side
    jae 1f
    cmpq %r9, %\side
    jae 3f
    cmpq %r8, %\side
    jae 2f
    testq %\side, %\side
    jnz 3f
1:  cmpq %rax, %\side
    jae 3f
2:
    .endr
    jmp sdev_str_eq
3:  xorq %rax, %rax                # no two texts: equal when they are the same number
    cmpq %rsi, %rdi
    sete %al
    ret

# ---- sdev_paint(what, job) -> 0 ----
# Paints into a picture (lang/stdlib/v2/picture.sdev, the only user, checks the places). A
# picture is a list used for pixels of 4 bytes, 0xAARRGGBB as a number with the lowest byte
# first: one in each cell on a virtual machine, two natively. job is a list:
#   [0 to, 1 its first pixel, 2 pixels from one row to the next, 3 how wide, 4 how many rows,
#    5 a colour, 6 its strength 0 to 255, 7 from, 8 the first place there, 9 its row]
# what: 1 the colour | 2 the colour through a mask, a text or list of bytes, 255 is all of it
#   | 3 another picture, as much of each pixel as its AA says | 4 another picture just as it is
#   | 5 the colour through sums: one cell for each pixel; the sum of a row's cells so far,
#   without its sign and divided by 512, is the strength there; the cells become 0
#   | 6 the same, but writes the strengths as bytes; places and rows of `to` then count bytes.
# Mixing: a * b / 255 is t = a * b + 128, (t + (t >> 8)) >> 8, for each colour of the sum
# new * a + old * (255 - a). The same numbers everywhere (seed.wat, sdev-vm.c, runtime-arm64.s).
    .macro paint_mix                # %eax how much 0-255, %edx the colour, at (%r8,%rcx,4)
    testl %eax, %eax
    jz 8f
    cmpl $255, %eax
    je 7f
    movl (%r8,%rcx,4), %r15d
    movl $255, %r14d
    subl %eax, %r14d
    movl %edx, %esi
    andl $0xFF00FF, %esi
    imull %eax, %esi
    movl %r15d, %edi
    andl $0xFF00FF, %edi
    imull %r14d, %edi
    leal 0x800080(%rsi,%rdi), %esi
    movl %esi, %edi
    shrl $8, %edi
    andl $0xFF00FF, %edi
    addl %edi, %esi
    shrl $8, %esi
    andl $0xFF00FF, %esi
    movzbl %dh, %edi
    imull %eax, %edi
    shrl $8, %r15d
    andl $255, %r15d
    imull %r14d, %r15d
    leal 128(%rdi,%r15), %edi
    movl %edi, %r15d
    shrl $8, %r15d
    addl %r15d, %edi
    andl $0xFF00, %edi
    leal (%rsi,%rdi), %esi
    orl $0xFF000000, %esi
    movl %esi, (%r8,%rcx,4)
    jmp 8f
7:  movl %edx, %esi
    orl $0xFF000000, %esi
    movl %esi, (%r8,%rcx,4)
8:
    .endm
    .macro paint_part               # %eax = %eax * %ebp / 255
    imull %ebp, %eax
    addl $128, %eax
    movl %eax, %esi
    shrl $8, %esi
    addl %esi, %eax
    shrl $8, %eax
    .endm
    .macro paint_next               # the next pixel, the next row
    incq %rcx
    cmpq %r10, %rcx
    jl 2b
    addq %r9, %r8
    addq %r13, %r12
    decq %r11
    jnz 1b
    jmp .Lpaint_ok
    .endm
    .globl sdev_paint
sdev_paint:
    movq 32(%rsi), %r10             # how wide
    movq 40(%rsi), %r11             # how many rows
    testq %r10, %r10
    jle .Lpaint_none
    testq %r11, %r11
    jle .Lpaint_none
    pushq %rbx
    pushq %rbp
    pushq %r12
    pushq %r13
    pushq %r14
    pushq %r15
    movq 16(%rsi), %rax
    movq 24(%rsi), %r9
    movq 8(%rsi), %r8
    cmpq $6, %rdi
    je 1f
    shlq $2, %rax
    shlq $2, %r9
1:  leaq 8(%r8,%rax), %r8           # to
    movl 48(%rsi), %edx             # the colour
    movl 56(%rsi), %ebp
    andl $255, %ebp                 # its strength
    movq 64(%rsi), %r12
    movq 72(%rsi), %rax
    movq 80(%rsi), %r13
    movl $2, %ecx
    cmpq $2, %rdi
    jne 1f
    xorl %ecx, %ecx
1:  cmpq $5, %rdi
    jl 1f
    movl $3, %ecx
1:  shlq %cl, %rax
    shlq %cl, %r13
    leaq 8(%r12,%rax), %r12         # from
    cmpq $2, %rdi
    je .Lpaint_mask
    cmpq $3, %rdi
    je .Lpaint_over
    cmpq $4, %rdi
    je .Lpaint_copy
    cmpq $5, %rdi
    je .Lpaint_sums
    cmpq $6, %rdi
    je .Lpaint_bytes
    cmpl $255, %ebp
    jne 1f
    orl $0xFF000000, %edx
    movd %edx, %xmm0
    pshufd $0, %xmm0, %xmm0
    movq %r10, %rbx
    andq $-4, %rbx
5:  xorq %rcx, %rcx
3:  cmpq %rbx, %rcx
    jge 4f
    movups %xmm0, (%r8,%rcx,4)
    addq $4, %rcx
    jmp 3b
4:  cmpq %r10, %rcx
    jge 6f
    movl %edx, (%r8,%rcx,4)
    incq %rcx
    jmp 4b
6:  addq %r9, %r8
    decq %r11
    jnz 5b
    jmp .Lpaint_ok
1:  xorq %rcx, %rcx
2:  movl %ebp, %eax
    paint_mix
    paint_next
.Lpaint_mask:
1:  xorq %rcx, %rcx
2:  movzbl (%r12,%rcx), %eax
    testl %eax, %eax
    jz 8f
    paint_part
    paint_mix
    paint_next
.Lpaint_over:
1:  xorq %rcx, %rcx
2:  movl (%r12,%rcx,4), %edx
    movl %edx, %eax
    shrl $24, %eax
    paint_part
    paint_mix
    paint_next
.Lpaint_copy:
1:  xorq %rcx, %rcx
2:  movl (%r12,%rcx,4), %edx
    movl %edx, (%r8,%rcx,4)
    paint_next
    .macro paint_sum
    addl (%r12,%rcx,8), %ebx
    movq $0, (%r12,%rcx,8)
    movl %ebx, %eax
    negl %eax
    cmovsl %ebx, %eax
    shrl $9, %eax
    cmpl $255, %eax
    jbe 3f
    movl $255, %eax
3:
    .endm
.Lpaint_sums:
1:  xorq %rcx, %rcx
    xorl %ebx, %ebx
2:  paint_sum
    paint_part
    paint_mix
    paint_next
.Lpaint_bytes:
1:  xorq %rcx, %rcx
    xorl %ebx, %ebx
2:  paint_sum
    movb %al, (%r8,%rcx)
    paint_next
.Lpaint_ok:
    popq %r15
    popq %r14
    popq %r13
    popq %r12
    popq %rbp
    popq %rbx
.Lpaint_none:
    xorq %rax, %rax
    ret

# ---- sdev_lanes(what, job) -> 0 ----
# Calculates with whole lists (lang/stdlib/v2/vector.sdev, the only user, checks the places).
# job is a list: [n | to, its first place | a, its first place | b, its first place | k, a
# list of one number]. what: 1 a + b, 2 a - b, 3 a * b, 4 a / b, 5 the lower, 6 the higher,
# 7 a + k, 8 a * k, 9 a + b * k, 10 k everywhere; into one place: 16 the sum of a, 17 of
# a * b, 18 the lowest, 19 the highest. 32 more: whole numbers.
#
# Sums of decimals depend on the order. Everywhere (seed.wat, sdev-vm.c, runtime-arm64.s)
# it is this one: eight sums s0 … s7, where item i goes to s(i % 8); then ti = si + s(i+4),
# (t0 + t2) + (t1 + t3); then the items left over, one after the other. The lowest and the
# highest go the same way, starting from the first eight; x is lower than y only if x < y.
# With AVX2 four decimals go at a time, otherwise two.
    .globl sdev_lanes
sdev_lanes:
    movq 8(%rsi), %rcx              # n
    movq 16(%rsi), %rdx
    movq 24(%rsi), %rax
    leaq 8(%rdx,%rax,8), %rdx       # to
    movq 32(%rsi), %r8
    movq 40(%rsi), %rax
    leaq 8(%r8,%rax,8), %r8         # a
    movq 48(%rsi), %r9
    movq 56(%rsi), %rax
    leaq 8(%r9,%rax,8), %r9         # b
    movq 64(%rsi), %rax
    testq %rax, %rax
    jz 1f
    movq 8(%rax), %rsi              # k
    movq %rsi, %xmm4
    unpcklpd %xmm4, %xmm4
1:  movl sdev_wide(%rip), %eax
    testl %eax, %eax
    jz .Llanes_ask
.Llanes_go:
    leaq .Llanes_two(%rip), %r10
    cmpl $2, %eax
    jne 1f
    leaq .Llanes_four(%rip), %r10
1:  andq $63, %rdi
    movslq (%r10,%rdi,4), %rax
    addq %r10, %rax
    xorq %r11, %r11
    jmp *%rax
.Llanes_ask:                        # has this processor AVX2, and does the system save it?
    pushq %rbx
    pushq %rcx
    pushq %rdx
    xorl %eax, %eax
    cpuid
    movl $1, %r10d
    cmpl $7, %eax
    jb 1f
    movl $1, %eax
    xorl %ecx, %ecx
    cpuid
    andl $0x18000000, %ecx
    cmpl $0x18000000, %ecx
    jne 1f
    xorl %ecx, %ecx
    xgetbv
    andl $6, %eax
    cmpl $6, %eax
    jne 1f
    movl $7, %eax
    xorl %ecx, %ecx
    cpuid
    testl $32, %ebx
    jz 1f
    movl $2, %r10d
1:  movl %r10d, sdev_wide(%rip)
    popq %rdx
    popq %rcx
    popq %rbx
    movl %r10d, %eax
    jmp .Llanes_go
.Llanes_wide_ok:
    vzeroupper
.Llanes_ok:
    xorq %rax, %rax
.Llanes_none:
    ret

# d = a op b; what is left over goes through the low half of a register
    .macro lanes_pair name, op
.Ltwo_\name:
    movq %rcx, %rax
    andq $-4, %rax
1:  cmpq %rax, %r11
    jge 2f
    movupd (%r8,%r11,8), %xmm0
    movupd 16(%r8,%r11,8), %xmm1
    movupd (%r9,%r11,8), %xmm2
    movupd 16(%r9,%r11,8), %xmm3
    \op %xmm2, %xmm0
    \op %xmm3, %xmm1
    movupd %xmm0, (%rdx,%r11,8)
    movupd %xmm1, 16(%rdx,%r11,8)
    addq $4, %r11
    jmp 1b
2:  cmpq %rcx, %r11
    jge .Llanes_ok
    movsd (%r8,%r11,8), %xmm0
    movsd (%r9,%r11,8), %xmm2
    \op %xmm2, %xmm0
    movsd %xmm0, (%rdx,%r11,8)
    incq %r11
    jmp 2b
.Lfour_\name:
    movq %rcx, %rax
    andq $-8, %rax
1:  cmpq %rax, %r11
    jge 2f
    vmovupd (%r8,%r11,8), %ymm0
    vmovupd 32(%r8,%r11,8), %ymm1
    v\op (%r9,%r11,8), %ymm0, %ymm0
    v\op 32(%r9,%r11,8), %ymm1, %ymm1
    vmovupd %ymm0, (%rdx,%r11,8)
    vmovupd %ymm1, 32(%rdx,%r11,8)
    addq $8, %r11
    jmp 1b
2:  cmpq %rcx, %r11
    jge .Llanes_wide_ok
    vmovsd (%r8,%r11,8), %xmm0
    vmovsd (%r9,%r11,8), %xmm2
    v\op %xmm2, %xmm0, %xmm0
    vmovsd %xmm0, (%rdx,%r11,8)
    incq %r11
    jmp 2b
    .endm

# d = a op k
    .macro lanes_each name, op
.Ltwo_\name:
    movq %rcx, %rax
    andq $-4, %rax
1:  cmpq %rax, %r11
    jge 2f
    movupd (%r8,%r11,8), %xmm0
    movupd 16(%r8,%r11,8), %xmm1
    \op %xmm4, %xmm0
    \op %xmm4, %xmm1
    movupd %xmm0, (%rdx,%r11,8)
    movupd %xmm1, 16(%rdx,%r11,8)
    addq $4, %r11
    jmp 1b
2:  cmpq %rcx, %r11
    jge .Llanes_ok
    movsd (%r8,%r11,8), %xmm0
    \op %xmm4, %xmm0
    movsd %xmm0, (%rdx,%r11,8)
    incq %r11
    jmp 2b
.Lfour_\name:
    vbroadcastsd %xmm4, %ymm4
    movq %rcx, %rax
    andq $-8, %rax
1:  cmpq %rax, %r11
    jge 2f
    v\op (%r8,%r11,8), %ymm4, %ymm0
    v\op 32(%r8,%r11,8), %ymm4, %ymm1
    vmovupd %ymm0, (%rdx,%r11,8)
    vmovupd %ymm1, 32(%rdx,%r11,8)
    addq $8, %r11
    jmp 1b
2:  cmpq %rcx, %r11
    jge .Llanes_wide_ok
    vmovsd (%r8,%r11,8), %xmm0
    v\op %xmm0, %xmm4, %xmm0
    vmovsd %xmm0, (%rdx,%r11,8)
    incq %r11
    jmp 2b
    .endm

# the four pairs of sums become one; then what is left over
    .macro lanes_finish op, one
    \op %xmm2, %xmm0
    \op %xmm3, %xmm1
    \op %xmm1, %xmm0
    movapd %xmm0, %xmm1
    unpckhpd %xmm1, %xmm1
    \one %xmm1, %xmm0
    .endm
    .macro lanes_finish_wide op, one
    v\op %ymm1, %ymm0, %ymm0
    vextractf128 $1, %ymm0, %xmm1
    v\op %xmm1, %xmm0, %xmm0
    vunpckhpd %xmm0, %xmm0, %xmm1
    v\one %xmm1, %xmm0, %xmm0
    vzeroupper
    .endm

    lanes_pair plus, addpd
    lanes_pair minus, subpd
    lanes_pair times, mulpd
    lanes_pair over, divpd
    lanes_pair lower, minpd
    lanes_pair higher, maxpd
    lanes_pair iplus, paddq
    lanes_pair iminus, psubq
    lanes_each plus_k, addpd
    lanes_each times_k, mulpd
    lanes_each iplus_k, paddq

.Ltwo_plus_times:                   # d = a + b * k
.Lfour_plus_times:
    cmpl $2, sdev_wide(%rip)
    je 3f
    movq %rcx, %rax
    andq $-4, %rax
1:  cmpq %rax, %r11
    jge 2f
    movupd (%r9,%r11,8), %xmm0
    movupd 16(%r9,%r11,8), %xmm1
    movupd (%r8,%r11,8), %xmm2
    movupd 16(%r8,%r11,8), %xmm3
    mulpd %xmm4, %xmm0
    mulpd %xmm4, %xmm1
    addpd %xmm2, %xmm0
    addpd %xmm3, %xmm1
    movupd %xmm0, (%rdx,%r11,8)
    movupd %xmm1, 16(%rdx,%r11,8)
    addq $4, %r11
    jmp 1b
2:  cmpq %rcx, %r11
    jge .Llanes_ok
    movsd (%r9,%r11,8), %xmm0
    mulsd %xmm4, %xmm0
    addsd (%r8,%r11,8), %xmm0
    movsd %xmm0, (%rdx,%r11,8)
    incq %r11
    jmp 2b
3:  vbroadcastsd %xmm4, %ymm4
    movq %rcx, %rax
    andq $-8, %rax
4:  cmpq %rax, %r11
    jge 5f
    vmulpd (%r9,%r11,8), %ymm4, %ymm0
    vmulpd 32(%r9,%r11,8), %ymm4, %ymm1
    vaddpd (%r8,%r11,8), %ymm0, %ymm0
    vaddpd 32(%r8,%r11,8), %ymm1, %ymm1
    vmovupd %ymm0, (%rdx,%r11,8)
    vmovupd %ymm1, 32(%rdx,%r11,8)
    addq $8, %r11
    jmp 4b
5:  vzeroupper
    jmp 2b

.Llanes_fill:                       # d = k
    movq %rcx, %rax
    andq $-2, %rax
1:  cmpq %rax, %r11
    jge 2f
    movupd %xmm4, (%rdx,%r11,8)
    addq $2, %r11
    jmp 1b
2:  cmpq %rcx, %r11
    jge .Llanes_ok
    movsd %xmm4, (%rdx,%r11,8)
    jmp .Llanes_ok

    .macro lanes_sum name, op, one, dot
.Ltwo_\name:
    xorpd %xmm0, %xmm0
    xorpd %xmm1, %xmm1
    xorpd %xmm2, %xmm2
    xorpd %xmm3, %xmm3
    movq %rcx, %rax
    andq $-8, %rax
1:  cmpq %rax, %r11
    jge 2f
    .irp part, 0, 1, 2, 3
    movupd 16*\part(%r8,%r11,8), %xmm5
    .if \dot
    movupd 16*\part(%r9,%r11,8), %xmm6
    mulpd %xmm6, %xmm5
    .endif
    \op %xmm5, %xmm\part
    .endr
    addq $8, %r11
    jmp 1b
2:  lanes_finish \op, \one
3:  cmpq %rcx, %r11
    jge 4f
    movsd (%r8,%r11,8), %xmm5
    .if \dot
    mulsd (%r9,%r11,8), %xmm5
    .endif
    \one %xmm5, %xmm0
    incq %r11
    jmp 3b
4:  movsd %xmm0, (%rdx)
    jmp .Llanes_ok
.Lfour_\name:
    vxorpd %ymm0, %ymm0, %ymm0
    vxorpd %ymm1, %ymm1, %ymm1
    movq %rcx, %rax
    andq $-8, %rax
1:  cmpq %rax, %r11
    jge 2f
    .irp part, 0, 1
    .if \dot
    vmovupd 32*\part(%r8,%r11,8), %ymm5
    vmulpd 32*\part(%r9,%r11,8), %ymm5, %ymm5
    v\op %ymm5, %ymm\part, %ymm\part
    .else
    v\op 32*\part(%r8,%r11,8), %ymm\part, %ymm\part
    .endif
    .endr
    addq $8, %r11
    jmp 1b
2:  lanes_finish_wide \op, \one
    jmp 3b
    .endm
    lanes_sum sum, addpd, addsd, 0
    lanes_sum dot, addpd, addsd, 1
    lanes_sum isum, paddq, paddq, 0

    .macro lanes_most name, op, one     # the lowest or the highest; there is at least one
.Llanes_\name:
    movsd (%r8), %xmm0
    movl $1, %r11d
    movq %rcx, %rax
    andq $-8, %rax
    jz 3f
    movupd (%r8), %xmm0
    movupd 16(%r8), %xmm1
    movupd 32(%r8), %xmm2
    movupd 48(%r8), %xmm3
    movl $8, %r11d
1:  cmpq %rax, %r11
    jge 2f
    .irp part, 0, 1, 2, 3
    movupd 16*\part(%r8,%r11,8), %xmm5
    \op %xmm\part, %xmm5
    movapd %xmm5, %xmm\part
    .endr
    addq $8, %r11
    jmp 1b
2:  lanes_finish \op, \one
3:  cmpq %rcx, %r11
    jge 4f
    movsd (%r8,%r11,8), %xmm5
    \one %xmm0, %xmm5
    movapd %xmm5, %xmm0
    incq %r11
    jmp 3b
4:  movsd %xmm0, (%rdx)
    jmp .Llanes_ok
    .endm
    lanes_most lowest, minpd, minsd
    lanes_most highest, maxpd, maxsd

# whole numbers, where the processor has nothing for several at once
    .macro lanes_whole name, second, how:vararg
.Llanes_\name:
1:  cmpq %rcx, %r11
    jge .Llanes_ok
    movq (%r8,%r11,8), %rax
    movq \second, %r10
    \how
    movq %rax, (%rdx,%r11,8)
    incq %r11
    jmp 1b
    .endm
    .macro lanes_pick jump
    cmpq %r10, %rax
    \jump %r10, %rax
    .endm
    lanes_whole itimes, "(%r9,%r11,8)", imulq %r10, %rax
    lanes_whole itimes_k, %rsi, imulq %r10, %rax
    lanes_whole ilower, "(%r9,%r11,8)", lanes_pick cmovgq
    lanes_whole ihigher, "(%r9,%r11,8)", lanes_pick cmovlq
.Llanes_iplus_times:
1:  cmpq %rcx, %r11
    jge .Llanes_ok
    movq (%r9,%r11,8), %rax
    imulq %rsi, %rax
    addq (%r8,%r11,8), %rax
    movq %rax, (%rdx,%r11,8)
    incq %r11
    jmp 1b
.Llanes_iover:                      # by 0 it is 0, as everywhere
    movq %rdx, %rsi
1:  cmpq %rcx, %r11
    jge .Llanes_ok
    movq (%r8,%r11,8), %rax
    movq (%r9,%r11,8), %r10
    leaq 1(%r10), %rdi
    cmpq $1, %rdi
    jbe 2f
    cqto
    idivq %r10
    jmp 3f
2:  negq %rax                       # by -1; the processor would stop at the lowest number
    testq %r10, %r10
    cmovzq %r10, %rax
3:  movq %rax, (%rsi,%r11,8)
    incq %r11
    jmp 1b
.Llanes_idot:
    xorq %rsi, %rsi
1:  cmpq %rcx, %r11
    jge 2f
    movq (%r8,%r11,8), %rax
    imulq (%r9,%r11,8), %rax
    addq %rax, %rsi
    incq %r11
    jmp 1b
2:  movq %rsi, (%rdx)
    jmp .Llanes_ok
    .macro lanes_imost name, jump
.Llanes_\name:
    movq (%r8), %rax
1:  incq %r11
    cmpq %rcx, %r11
    jge 2f
    movq (%r8,%r11,8), %r10
    cmpq %r10, %rax
    \jump %r10, %rax
    jmp 1b
2:  movq %rax, (%rdx)
    jmp .Llanes_ok
    .endm
    lanes_imost ilowest, cmovgq
    lanes_imost ihighest, cmovlq

    .section .rodata
    .align 4
    .irp many, two, four
.Llanes_\many:
    .irp to, .Llanes_none, .L\many\()_plus, .L\many\()_minus, .L\many\()_times, .L\many\()_over, .L\many\()_lower, .L\many\()_higher, .L\many\()_plus_k, .L\many\()_times_k, .L\many\()_plus_times, .Llanes_fill, .Llanes_none, .Llanes_none, .Llanes_none, .Llanes_none, .Llanes_none, .L\many\()_sum, .L\many\()_dot, .Llanes_lowest, .Llanes_highest
    .long \to - .Llanes_\many
    .endr
    .rept 12
    .long .Llanes_none - .Llanes_\many
    .endr
    .irp to, .Llanes_none, .L\many\()_iplus, .L\many\()_iminus, .Llanes_itimes, .Llanes_iover, .Llanes_ilower, .Llanes_ihigher, .L\many\()_iplus_k, .Llanes_itimes_k, .Llanes_iplus_times, .Llanes_fill, .Llanes_none, .Llanes_none, .Llanes_none, .Llanes_none, .Llanes_none, .L\many\()_isum, .Llanes_idot, .Llanes_ilowest, .Llanes_ihighest
    .long \to - .Llanes_\many
    .endr
    .rept 12
    .long .Llanes_none - .Llanes_\many
    .endr
    .endr
    .text

# ---- sdev_str_eq(a, b) -> 0/1 ----
    .globl sdev_str_eq
sdev_str_eq:
    testq %rdi, %rdi
    jnz .Lseq_rdi_ok
    leaq .Lstr_empty(%rip), %rdi
.Lseq_rdi_ok:
    testq %rsi, %rsi
    jnz .Lseq_rsi_ok
    leaq .Lstr_empty(%rip), %rsi
.Lseq_rsi_ok:
    movq (%rdi), %rcx
    cmpq (%rsi), %rcx
    jne 2f
    leaq 8(%rdi), %r8
    leaq 8(%rsi), %r9
1:  testq %rcx, %rcx
    jz 3f
    movb (%r8), %al
    cmpb (%r9), %al
    jne 2f
    incq %r8
    incq %r9
    decq %rcx
    jmp 1b
2:  xorq %rax, %rax
    ret
3:  movq $1, %rax
    ret

# ---- sdev_index_of(hay, needle) -> index or -1 ----
    .globl sdev_index_of
sdev_index_of:
    TEXT %rdi
    TEXT %rsi
    pushq %rbx
    movq (%rdi), %r10
    movq (%rsi), %r11
    leaq 8(%rdi), %r8
    leaq 8(%rsi), %r9
    xorq %rax, %rax
1:  movq %rax, %rcx
    addq %r11, %rcx
    cmpq %r10, %rcx
    jg 4f
    xorq %rdx, %rdx
2:  cmpq %r11, %rdx
    jge 3f
    movq %rax, %rcx
    addq %rdx, %rcx
    movb (%r8,%rcx,1), %bl
    cmpb (%r9,%rdx,1), %bl
    jne 5f
    incq %rdx
    jmp 2b
3:  popq %rbx
    ret
5:  incq %rax
    jmp 1b
4:  movq $-1, %rax
    popq %rbx
    ret

# ---- sdev_contains(hay, needle) -> 0/1 ----
    .globl sdev_contains
sdev_contains:
    pushq %rbp
    movq %rsp, %rbp
    call sdev_index_of
    xorq %rcx, %rcx
    testq %rax, %rax
    setns %cl
    movq %rcx, %rax
    popq %rbp
    ret

# ---- sdev_substr(s, start, len) -> ptr ----
    .globl sdev_substr
sdev_substr:
    TEXT %rdi
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    movq %rdi, %r12
    movq %rsi, %r13
    movq %rdx, %r14
    movq (%r12), %rbx
    testq %r13, %r13
    jns 1f
    xorq %r13, %r13
1:  cmpq %rbx, %r13
    jle 2f
    movq %rbx, %r13
2:  testq %r14, %r14
    jns 3f
    xorq %r14, %r14
3:  movq %rbx, %rax
    subq %r13, %rax
    cmpq %rax, %r14
    jle 4f
    movq %rax, %r14
4:  movq %r12, %rax                 # all of it: texts never change, so the same one will do
    cmpq %rbx, %r14
    je 6f
    leaq 8(%r14), %rdi
    call sdev_alloc
    movq %r14, (%rax)
    leaq 8(%rax), %rdi
    leaq 8(%r12), %rsi
    addq %r13, %rsi
    movq %r14, %rcx
    rep movsb
6:
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    popq %rbp
    ret

# ---- sdev_upper(s) / sdev_lower(s) ----
    .globl sdev_upper
sdev_upper:
    TEXT %rdi
    pushq %rbp
    movq %rsp, %rbp
    pushq %r12
    movq %rdi, %r12
    movq (%r12), %rdi
    addq $8, %rdi
    call sdev_alloc
    movq (%r12), %rcx
    movq %rcx, (%rax)
    pushq %rax
    leaq 8(%rax), %rdi
    leaq 8(%r12), %rsi
    testq %rcx, %rcx
    jz 2f
1:  movb (%rsi), %dl
    cmpb $'a', %dl
    jb 3f
    cmpb $'z', %dl
    ja 3f
    subb $32, %dl
3:  movb %dl, (%rdi)
    incq %rsi
    incq %rdi
    decq %rcx
    jnz 1b
2:  popq %rax
    popq %r12
    popq %rbp
    ret

    .globl sdev_lower
sdev_lower:
    TEXT %rdi
    pushq %rbp
    movq %rsp, %rbp
    pushq %r12
    movq %rdi, %r12
    movq (%r12), %rdi
    addq $8, %rdi
    call sdev_alloc
    movq (%r12), %rcx
    movq %rcx, (%rax)
    pushq %rax
    leaq 8(%rax), %rdi
    leaq 8(%r12), %rsi
    testq %rcx, %rcx
    jz 2f
1:  movb (%rsi), %dl
    cmpb $'A', %dl
    jb 3f
    cmpb $'Z', %dl
    ja 3f
    addb $32, %dl
3:  movb %dl, (%rdi)
    incq %rsi
    incq %rdi
    decq %rcx
    jnz 1b
2:  popq %rax
    popq %r12
    popq %rbp
    ret

# ---- sdev_trim(s) -> ptr ----
    .globl sdev_trim
sdev_trim:
    TEXT %rdi
    pushq %rbp
    movq %rsp, %rbp
    pushq %r12
    pushq %r13
    movq %rdi, %r12
    movq (%r12), %r13
    xorq %rax, %rax
1:  cmpq %r13, %rax
    jge 2f
    movzbq 8(%r12,%rax,1), %rcx
    cmpq $32, %rcx
    ja 2f
    incq %rax
    jmp 1b
2:  movq %r13, %rdx
3:  cmpq %rax, %rdx
    jle 4f
    movzbq 7(%r12,%rdx,1), %rcx
    cmpq $32, %rcx
    ja 4f
    decq %rdx
    jmp 3b
4:  subq %rax, %rdx
    movq %rax, %rsi
    movq %r12, %rdi
    call sdev_substr
    popq %r13
    popq %r12
    popq %rbp
    ret

# ---- sdev_replace(s, from, to) -> ptr ----
    .globl sdev_replace
sdev_replace:
    TEXT %rdi
    TEXT %rsi
    movq %rdi, %rax
    cmpq $0, (%rsi)
    je 1f
    pushq %rbp
    movq %rsp, %rbp
    pushq %rdx
    call sdev_split
    popq %rsi
    popq %rbp
    movq %rax, %rdi
    jmp sdev_join
1:  ret

# ---- sdev_split(s, sep) -> list of strings ---- (an empty sep: byte by byte)
    .globl sdev_split
sdev_split:
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    pushq %r15
    TEXT %rdi
    TEXT %rsi
    movq %rdi, %r12
    movq %rsi, %r13
    movq (%r12), %rdi
    addq $2, %rdi
    shlq $3, %rdi
    call sdev_alloc
    movq %rax, %r15
    xorq %rbx, %rbx                 # where the piece begins
    xorq %r14, %r14                 # pieces so far
    cmpq $0, (%r13)
    je 8f
1:  movq %rbx, %rcx
2:  movq (%r12), %rdx
    subq (%r13), %rdx
    cmpq %rdx, %rcx
    jg 7f
    leaq 8(%r12,%rcx), %rsi
    leaq 8(%r13), %rdi
    xorq %r9, %r9
3:  movzbl (%rsi,%r9), %eax
    cmpb (%rdi,%r9), %al
    jne 4f
    incq %r9
    cmpq (%r13), %r9
    jl 3b
    movq %rcx, %rdx
    subq %rbx, %rdx
    pushq %rcx
    movq %r12, %rdi
    movq %rbx, %rsi
    call sdev_substr
    popq %rcx
    movq %rax, 8(%r15,%r14,8)
    incq %r14
    movq %rcx, %rbx
    addq (%r13), %rbx
    jmp 1b
4:  incq %rcx
    jmp 2b
7:  movq (%r12), %rdx
    subq %rbx, %rdx
    movq %r12, %rdi
    movq %rbx, %rsi
    call sdev_substr
    movq %rax, 8(%r15,%r14,8)
    incq %r14
    jmp 9f
8:  cmpq (%r12), %rbx
    jge 9f
    movq %r12, %rdi
    movq %rbx, %rsi
    movq $1, %rdx
    call sdev_substr
    movq %rax, 8(%r15,%rbx,8)
    incq %rbx
    movq %rbx, %r14
    jmp 8b
9:  movq %r14, (%r15)
    movq %r15, %rax
    popq %r15
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    popq %rbp
    ret

# (%rdi list) -> %rdi: the list for sdev_join. When an item is no text it is
# another list, which has the text of that item. A number is an empty list.
.Las_texts:
    cmpq sdev_heap_low(%rip), %rdi
    jb 5f
    cmpq sdev_heap_high(%rip), %rdi
    jae 5f
    movq (%rdi), %rdx
1:  decq %rdx
    js 4f
    movq 8(%rdi,%rdx,8), %rax
    cmpq sdev_heap_low(%rip), %rax
    jb 2f
    cmpq sdev_heap_high(%rip), %rax
    jb 1b
    jmp 3f
2:  testq %rax, %rax                # 0 is the empty text
    jz 1b
    call .Lown_text
    jbe 1b
3:  pushq %rsi
    pushq %rdi
    movq (%rdi), %rdi
    leaq 8(,%rdi,8), %rdi
    call sdev_alloc
    popq %rsi
    movq %rax, %rdi
    movq (%rsi), %rcx
    movq %rcx, (%rdi)
3:  movq (%rsi,%rcx,8), %rax
    TEXT %rax
    movq %rax, (%rdi,%rcx,8)
    decq %rcx
    jnz 3b
    popq %rsi
4:  ret
5:  leaq .Lstr_empty(%rip), %rdi
    ret

# ---- sdev_join(list, sep) -> str ---- (the size first, then one copy)
    .globl sdev_join
sdev_join:
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    TEXT %rsi
    call .Las_texts
    movq %rdi, %r12
    movq %rsi, %r13
    xorq %r14, %r14                 # length of the result
    xorq %rbx, %rbx
1:  cmpq (%r12), %rbx
    jge 3f
    testq %rbx, %rbx
    jz 2f
    addq (%r13), %r14
2:  movq 8(%r12,%rbx,8), %rsi
    incq %rbx
    testq %rsi, %rsi
    jz 1b
    addq (%rsi), %r14
    jmp 1b
3:  leaq 8(%r14), %rdi
    call sdev_alloc
    movq %r14, (%rax)
    leaq 8(%rax), %rdi
    xorq %rbx, %rbx
4:  cmpq (%r12), %rbx
    jge 6f
    testq %rbx, %rbx
    jz 5f
    movq (%r13), %rcx
    leaq 8(%r13), %rsi
    rep movsb
5:  movq 8(%r12,%rbx,8), %rsi
    incq %rbx
    testq %rsi, %rsi
    jz 4b
    movq (%rsi), %rcx
    addq $8, %rsi
    rep movsb
    jmp 4b
6:  popq %r14
    popq %r13
    popq %r12
    popq %rbx
    popq %rbp
    ret

# ---- sdev_tnew() -> tome (32-byte header [count][magic][cap][pairs_ptr], grows 2x) ----
    .globl sdev_tnew
sdev_tnew:
    pushq %rbp
    movq %rsp, %rbp
    movq $160, %rdi
    call sdev_alloc
    movq $0, (%rax)
    movabsq $0x53444556544F4D45, %rcx
    movq %rcx, 8(%rax)
    movq $8, 16(%rax)
    leaq 32(%rax), %rcx
    movq %rcx, 24(%rax)
    popq %rbp
    ret

# ---- sdev_lget / sdev_lset (polymorphic list + tome index access) ----
    .globl sdev_lget
sdev_lget:
    movabsq $0x53444556544F4D45, %rcx
    cmpq %rcx, 8(%rdi)
    je sdev_tget
    movq 8(%rdi,%rsi,8), %rax
    ret

    .globl sdev_lset
sdev_lset:
    movabsq $0x53444556544F4D45, %rcx
    cmpq %rcx, 8(%rdi)
    je sdev_tset
    movq %rdx, 8(%rdi,%rsi,8)
    ret

# ---- sdev_tfind(t, k) -> pair index or -1 ----
    .globl sdev_tfind
sdev_tfind:
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    pushq %r12
    pushq %r13
    movq %rdi, %r12
    movq %rsi, %r13
    xorq %rbx, %rbx
1:  cmpq (%r12), %rbx
    jge 2f
    movq 24(%r12), %rcx
    movq %rbx, %rax
    shlq $4, %rax
    movq (%rcx,%rax,1), %rdi
    movq %r13, %rsi
    call sdev_str_eq
    testq %rax, %rax
    jnz 3f
    incq %rbx
    jmp 1b
2:  movq $-1, %rax
    jmp 4f
3:  movq %rbx, %rax
4:  popq %r13
    popq %r12
    popq %rbx
    popq %rbp
    ret

# ---- sdev_tset(t, k, v) -> t ----
    .globl sdev_tset
sdev_tset:
    TEXT %rsi
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    movq %rdi, %r12
    movq %rsi, %r13
    movq %rdx, %r14
    call sdev_tfind
    testq %rax, %rax
    jns 1f
    movq (%r12), %rax
    cmpq 16(%r12), %rax
    jl .Ltset_put
    movq 16(%r12), %rbx
    shlq $1, %rbx
    movq %rbx, %rdi
    shlq $4, %rdi
    call sdev_alloc
    movq 24(%r12), %rsi
    movq %rax, %rdi
    movq (%r12), %rcx
    shlq $1, %rcx
    rep movsq
    movq %rbx, 16(%r12)
    movq %rax, 24(%r12)
.Ltset_put:
    movq (%r12), %rax
    leaq 1(%rax), %rdx
    movq %rdx, (%r12)
    shlq $4, %rax
    movq 24(%r12), %rcx
    movq %r13, (%rcx,%rax,1)
    movq %r14, 8(%rcx,%rax,1)
    jmp 2f
1:  shlq $4, %rax
    movq 24(%r12), %rcx
    movq %r14, 8(%rcx,%rax,1)
2:  movq %r12, %rax
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    popq %rbp
    ret

# ---- sdev_tget(t, k) -> value (0 when absent) ----
    .globl sdev_tget
sdev_tget:
    TEXT %rsi
    pushq %rbp
    movq %rsp, %rbp
    pushq %r12
    movq %rdi, %r12
    call sdev_tfind
    testq %rax, %rax
    js 1f
    shlq $4, %rax
    movq 24(%r12), %rcx
    movq 8(%rcx,%rax,1), %rax
    jmp 2f
1:  xorq %rax, %rax
2:  popq %r12
    popq %rbp
    ret

# ---- sdev_thas(t, k) -> 0/1 ----
    .globl sdev_thas
sdev_thas:
    TEXT %rsi
    pushq %rbp
    movq %rsp, %rbp
    call sdev_tfind
    xorq %rcx, %rcx
    testq %rax, %rax
    setns %cl
    movq %rcx, %rax
    popq %rbp
    ret

# ---- sdev_tkeys(t) / sdev_tvals(t) -> list ----
    .globl sdev_tkeys
sdev_tkeys:
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    pushq %r12
    pushq %r13
    movq %rdi, %r12
    movq (%r12), %r13
    leaq 8(,%r13,8), %rdi
    call sdev_alloc
    movq %r13, (%rax)
    movq 24(%r12), %rsi
    xorq %rbx, %rbx
1:  cmpq %r13, %rbx
    jge 2f
    movq %rbx, %rcx
    shlq $4, %rcx
    movq (%rsi,%rcx,1), %rdx
    movq %rdx, 8(%rax,%rbx,8)
    incq %rbx
    jmp 1b
2:  popq %r13
    popq %r12
    popq %rbx
    popq %rbp
    ret

    .globl sdev_tvals
sdev_tvals:
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    pushq %r12
    pushq %r13
    movq %rdi, %r12
    movq (%r12), %r13
    leaq 8(,%r13,8), %rdi
    call sdev_alloc
    movq %r13, (%rax)
    movq 24(%r12), %rsi
    xorq %rbx, %rbx
1:  cmpq %r13, %rbx
    jge 2f
    movq %rbx, %rcx
    shlq $4, %rcx
    movq 8(%rsi,%rcx,1), %rdx
    movq %rdx, 8(%rax,%rbx,8)
    incq %rbx
    jmp 1b
2:  popq %r13
    popq %r12
    popq %rbx
    popq %rbp
    ret


# ===========================================================================
# Milestone 6e — floats.
#
# A float value is simply the raw IEEE-754 bit pattern in a 64-bit word; the
# compiler knows statically which words are floats, so no runtime tag is
# needed. Every helper below takes and returns those bit patterns in general
# registers.
# ===========================================================================

    .section .rodata
    .align 8
.LFhalf:  .double 0.5
.LF2p32:  .double 4294967296.0
    .text

# ---- sdev_str_float(bits) -> string ----
#
# A decimal as `say` prints it everywhere else: the shortest digits that read
# back as the same double, the nearest to it when several do, set out as
# JavaScript does. `sdev_str_float` in runtime-arm64.c is the same in C and
# has the explanations. Whole numbers of n words, side by side:
#   %rbx r   then m, p     %r12 s   then zero     %r13 n
#   %r14 point             %r15 how many digits
#   0(%rsp) the text   32 digits   56 bits   64 reach   72 low   80 numbers
.Lsf_times10:                       # (%rdi a, %rsi count): a *= 10
    xorl %ecx, %ecx
    movl $10, %r8d
1:  movq (%rdi), %rax
    mulq %r8
    addq %rcx, %rax
    adcq $0, %rdx
    movq %rax, (%rdi)
    movq %rdx, %rcx
    addq $8, %rdi
    decq %rsi
    jnz 1b
    ret

.Lsf_grow:                          # r, m and p *= 10
    movq %rbx, %rdi
    leaq (%r13,%r13,2), %rsi
    jmp .Lsf_times10

.Lsf_room:                          # the sign of r + p - s
    movq %r13, %rsi
    shlq $4, %rsi
    addq %rbx, %rsi
    movq %rbx, %rdi
    movq %r12, %rdx
.Lsf_weigh:                         # (%rdi a, %rsi b, %rdx c): sign of a + b - c
    movq %rdx, %r11
    xorl %r8d, %r8d
    xorl %r9d, %r9d                 # carry: -1, 0 or 1
    xorl %r10d, %r10d               # any bit left over
1:  xorl %ecx, %ecx
    movq (%rdi,%r8,8), %rax
    addq (%rsi,%r8,8), %rax
    adcq $0, %rcx
    subq (%r11,%r8,8), %rax
    sbbq $0, %rcx
    movq %r9, %rdx
    sarq $63, %rdx
    addq %r9, %rax
    adcq %rdx, %rcx
    orq %rax, %r10
    movq %rcx, %r9
    incq %r8
    cmpq %r13, %r8
    jb 1b
    movq %r9, %rax
    testq %rax, %rax
    js 2f
    orq %r10, %rax
    setne %al
    movzbl %al, %eax
2:  ret

    .globl sdev_str_float
sdev_str_float:
    pushq %rbp
    movq %rsp, %rbp
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    pushq %r15
    subq $808, %rsp
    movq %rdi, 56(%rsp)
    movabsq $0xFFFFFFFFFFFFF, %rax
    andq %rdi, %rax                 # fraction
    movq %rdi, %rcx
    shrq $52, %rcx
    andl $2047, %ecx                # exponent
    cmpl $2047, %ecx
    je .Lsf_not_finite
    movq %rax, %rdx
    orq %rcx, %rdx
    jz .Lsf_zero
    xorl %r9d, %r9d                 # wide: a power of two
    testq %rax, %rax
    jnz 1f
    cmpl $1, %ecx
    jbe 1f
    incl %r9d
1:  testl %ecx, %ecx
    jz 2f
    btsq $52, %rax
    decl %ecx
2:  movl %eax, %edx
    andl $1, %edx
    movq %rdx, 64(%rsp)
    xorl %r10d, %r10d               # up
    xorl %r11d, %r11d               # down
    subq $1074, %rcx
    js 3f
    movq %rcx, %r10
    jmp 4f
3:  subq %rcx, %r11
4:  leaq 128(%r10,%r11), %r13
    shrq $6, %r13
    movq %rax, %rdx
    leaq 80(%rsp), %rbx
    movq %rbx, %rdi
    leaq (%r13,%r13,4), %rcx
    xorl %eax, %eax
    rep stosq
    leaq (%r13,%r13,2), %rax
    leaq (%rbx,%rax,8), %r12
    leaq 1(%r11,%r9), %rcx
    btsq %rcx, (%r12)
    leaq (%rbx,%r13,8), %rax
    btsq %r10, (%rax)
    leaq (%rax,%r13,8), %rax
    leaq (%r10,%r9), %rcx
    btsq %rcx, (%rax)
    incq %rcx
    movq %rcx, %rsi
    shrq $6, %rsi
    xorl %eax, %eax
    shldq %cl, %rdx, %rax
    shlq %cl, %rdx
    orq %rdx, (%rbx,%rsi,8)
    orq %rax, 8(%rbx,%rsi,8)

    xorl %r14d, %r14d               # x = 0.digits * 10^point
.Lsf_up:
    call .Lsf_room
    cmpq 64(%rsp), %rax
    jl .Lsf_down
    movq %r12, %rdi
    movq %r13, %rsi
    call .Lsf_times10
    incq %r14
    jmp .Lsf_up
.Lsf_down:
    call .Lsf_grow
    call .Lsf_room
    cmpq 64(%rsp), %rax
    jge .Lsf_digits
    decq %r14
    jmp .Lsf_down

.Lsf_digits:
    xorl %r15d, %r15d
.Lsf_digit:
    movb $'0', 32(%rsp,%r15,1)
1:  movq %rbx, %rdi
    leaq (%r12,%r13,8), %rsi
    movq %r12, %rdx
    call .Lsf_weigh
    testq %rax, %rax
    js 3f
    movq %r13, %rdx                 # r -= s
    xorl %ecx, %ecx
2:  movq (%r12,%rcx,8), %rax
    sbbq %rax, (%rbx,%rcx,8)
    leaq 1(%rcx), %rcx
    decq %rdx
    jnz 2b
    incb 32(%rsp,%r15,1)
    jmp 1b
3:  leaq (%rbx,%r13,8), %rdi
    leaq (%r12,%r13,8), %rsi
    movq %rbx, %rdx
    call .Lsf_weigh
    xorl %ecx, %ecx
    cmpq 64(%rsp), %rax
    setge %cl
    movq %rcx, 72(%rsp)             # low: the digits so far will do
    call .Lsf_room
    cmpq 64(%rsp), %rax
    jl 5f
    cmpq $0, 72(%rsp)               # high: with the last one raised they will
    je 4f
    movq %rbx, %rdi
    movq %rbx, %rsi
    movq %r12, %rdx
    call .Lsf_weigh
    testq %rax, %rax
    js 6f
    jnz 4f
    testb $1, 32(%rsp,%r15,1)
    jz 6f
4:  incb 32(%rsp,%r15,1)
    jmp 6f
5:  incq %r15
    cmpq $0, 72(%rsp)
    jne .Lsf_text
    call .Lsf_grow
    jmp .Lsf_digit
6:  incq %r15

.Lsf_text:
    movq %rsp, %rdi
    leaq 32(%rsp), %rsi
    btq $63, 56(%rsp)
    jnc 1f
    movb $'-', (%rdi)
    incq %rdi
1:  movq %r15, %rcx
    cmpq $21, %r14
    jg .Lsf_power
    cmpq $-5, %r14
    jl .Lsf_power
    testq %r14, %r14
    jg 3f
    movw $0x2E30, (%rdi)            # "0."
    addq $2, %rdi
    movq %r14, %rcx
    negq %rcx
    movb $'0', %al
    rep stosb
    movq %r15, %rcx
    rep movsb
    jmp .Lsf_done
3:  cmpq %r14, %rcx
    jg 4f
    rep movsb                       # a whole number
    movq %r14, %rcx
    subq %r15, %rcx
    movb $'0', %al
    rep stosb
    jmp .Lsf_done
4:  movq %r14, %rcx
    rep movsb
    movb $'.', %al
    stosb
    movq %r15, %rcx
    subq %r14, %rcx
    rep movsb
    jmp .Lsf_done
.Lsf_power:
    movsb
    decq %rcx
    jz 5f
    movb $'.', %al
    stosb
    rep movsb
5:  movw $0x2B65, (%rdi)            # "e+"
    decq %r14
    jns 6f
    movb $'-', 1(%rdi)
    negq %r14
6:  addq $2, %rdi
    movl %r14d, %eax
    xorl %edx, %edx
    movl $100, %ecx
    divl %ecx
    testl %eax, %eax
    jz 7f
    addb $'0', %al
    stosb
7:  movl %edx, %eax
    xorl %edx, %edx
    movl $10, %ecx
    divl %ecx
    cmpq $10, %r14
    jb 8f
    addb $'0', %al
    stosb
8:  leal 48(%rdx), %eax
    stosb
    jmp .Lsf_done
.Lsf_zero:
    movb $'0', (%rsp)
    leaq 1(%rsp), %rdi
    jmp .Lsf_done
.Lsf_not_finite:
    movq %rsp, %rdi
    testq %rax, %rax
    jz 1f
    movl $0x4E614E, (%rdi)          # "NaN"
    addq $3, %rdi
    jmp .Lsf_done
1:  btq $63, 56(%rsp)
    jnc 2f
    movb $'-', (%rdi)
    incq %rdi
2:  movabsq $0x7974696E69666E49, %rax   # "Infinity"
    stosq
.Lsf_done:
    movq %rdi, %r12
    subq %rsp, %r12                 # length
    leaq 8(%r12), %rdi
    call sdev_alloc
    movq %r12, (%rax)
    leaq 8(%rax), %rdi
    movq %rsp, %rsi
    movq %r12, %rcx
    rep movsb
    addq $808, %rsp
    popq %r15
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    popq %rbp
    ret

# ---- sdev_say_float(bits) ----
    .globl sdev_say_float
sdev_say_float:
    pushq %rbp
    movq %rsp, %rbp
    call sdev_str_float
    movq %rax, %rdi
    call sdev_say_str
    popq %rbp
    ret

# ---- sdev_fsqrt / sdev_ffloor / sdev_fceil / sdev_fround ----
    .globl sdev_fsqrt
sdev_fsqrt:
    movq %rdi, %xmm0
    sqrtsd %xmm0, %xmm0
    movq %xmm0, %rax
    ret

    .globl sdev_ffloor
sdev_ffloor:
    movq %rdi, %xmm0
    cvttsd2si %xmm0, %rax       # truncation is toward zero
    cvtsi2sdq %rax, %xmm1
    ucomisd %xmm0, %xmm1        # trunc ? x
    jbe 1f
    decq %rax
1:  cvtsi2sdq %rax, %xmm0
    movq %xmm0, %rax
    ret

    .globl sdev_fceil
sdev_fceil:
    movq %rdi, %xmm0
    cvttsd2si %xmm0, %rax
    cvtsi2sdq %rax, %xmm1
    ucomisd %xmm1, %xmm0        # x ? trunc
    jbe 1f
    incq %rax
1:  cvtsi2sdq %rax, %xmm0
    movq %xmm0, %rax
    ret

    # Halves go to the even neighbour (f64.nearest), like the seed VM and the
    # bare-metal targets: adding and taking away 2^52 rounds |x| in the
    # default rounding mode. |x| >= 2^52, infinities and NaN are returned as is.
    .globl sdev_fround
sdev_fround:
    movq %rdi, %rax
    btrq $63, %rax
    movabsq $0x4330000000000000, %rcx
    cmpq %rcx, %rax
    jae 1f
    movq %rax, %xmm0
    movq %rcx, %xmm1
    addsd %xmm1, %xmm0
    subsd %xmm1, %xmm0
    movq %xmm0, %rax
    movq %rdi, %rdx
    shrq $63, %rdx
    shlq $63, %rdx
    orq %rdx, %rax
    ret
1:  movq %rdi, %rax
    ret

# ---- sdev_fsin / sdev_fcos / sdev_flog / sdev_fexp / sdev_fpow ----
    .globl sdev_fsin
sdev_fsin:
    pushq %rdi
    fldl (%rsp)
    fsin
    fstpl (%rsp)
    popq %rax
    ret

    .globl sdev_fcos
sdev_fcos:
    pushq %rdi
    fldl (%rsp)
    fcos
    fstpl (%rsp)
    popq %rax
    ret

    .globl sdev_flog
sdev_flog:
    pushq %rdi
    fldln2
    fldl (%rsp)
    fyl2x                       # ln2 * log2(x) = ln x
    fstpl (%rsp)
    popq %rax
    ret

    .globl sdev_fexp
sdev_fexp:
    pushq %rdi
    fldl (%rsp)
    fldl2e
    fmulp %st, %st(1)           # y = x * log2(e)
    fld %st(0)
    frndint                     # i
    fxch %st(1)
    fsub %st(1), %st            # f = y - i, |f| <= 0.5
    f2xm1
    fld1
    faddp %st, %st(1)           # 2^f
    fscale                      # 2^f * 2^i
    fstp %st(1)
    fstpl (%rsp)
    popq %rax
    ret

    .globl sdev_fpow
sdev_fpow:
    pushq %rsi                  # exponent
    pushq %rdi                  # base
    fldl 8(%rsp)
    fldl (%rsp)
    fyl2x                       # y * log2(x)
    fld %st(0)
    frndint
    fxch %st(1)
    fsub %st(1), %st
    f2xm1
    fld1
    faddp %st, %st(1)
    fscale
    fstp %st(1)
    fstpl (%rsp)
    popq %rax
    addq $8, %rsp
    ret

# ---- sdev_random() -> float in [0, 1) — xorshift32, matching the seed VM ----
    .globl sdev_random
sdev_random:
    movl %fs:24, %eax
    testl %eax, %eax
    jnz 1f
    movl $2463534242, %eax
1:  movl %eax, %ecx
    shll $13, %ecx
    xorl %ecx, %eax
    movl %eax, %ecx
    shrl $17, %ecx
    xorl %ecx, %eax
    movl %eax, %ecx
    shll $5, %ecx
    xorl %ecx, %eax
    movl %eax, %fs:24
    movl %eax, %ecx
    cvtsi2sdq %rcx, %xmm0
    divsd .LF2p32(%rip), %xmm0
    movq %xmm0, %rax
    ret

# ---- sdev_num(str) -> float bits ----
# The decimal nearest to a text like " -12.5e3"; vm_s2f in sdev-vm.c has the explanations.
# Here the words have 64 bits, the lowest of the digits is word 59 of 100, and one step
# multiplies or divides by up to 10^18.
# rsi/rdi the text  rbx the lowest word of the digits  r12 behind the highest  r10 the lowest
# r8 digits  r9 k  r11 a little more  r14 sign  r15 the step
    .globl sdev_num
sdev_num:
    TEXT %rdi
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    pushq %r15
    subq $800, %rsp
    leaq 8(%rdi), %rsi
    movq (%rdi), %rdi
    addq %rsi, %rdi
    leaq 472(%rsp), %rbx
    movq %rbx, %r12
    xorl %r8d, %r8d
    xorl %r9d, %r9d
    xorl %r10d, %r10d               # behind the point
    xorl %r11d, %r11d
    xorl %r14d, %r14d
1:  cmpq %rdi, %rsi
    jae .Lnum_scale
    movzbl (%rsi), %eax
    cmpb $32, %al
    je 2f
    cmpb $13, %al
    je 2f
    cmpb $10, %al
    je 2f
    cmpb $9, %al
    jne 3f
2:  incq %rsi
    jmp 1b
3:  cmpb $'+', %al
    je 4f
    cmpb $'-', %al
    jne .Lnum_digit
    btsq $63, %r14
4:  incq %rsi

.Lnum_digit:
    cmpq %rdi, %rsi
    jae .Lnum_scale
    movzbl (%rsi), %eax
    subl $48, %eax
    cmpl $-2, %eax
    jne 1f
    testl %r10d, %r10d
    jnz .Lnum_scale
    incl %r10d
    jmp 3f
1:  cmpl $9, %eax
    ja .Lnum_power
    cmpl $770, %r8d
    jb 2f
    orl %eax, %r11d
    incq %r9
    subq %r10, %r9
    jmp 3f
2:  subq %r10, %r9
    movl %eax, %ecx
    orl %r8d, %eax
    jz 3f                           # a zero in front
    incl %r8d
    movl $10, %r15d
    movq %rbx, %r13
    call .Lnum_times
3:  incq %rsi
    jmp .Lnum_digit

# the words from r13 up to r12 times r15, plus rcx
.Lnum_times:
    cmpq %r12, %r13
    jae 2f
1:  movq (%r13), %rax
    mulq %r15
    addq %rcx, %rax
    adcq $0, %rdx
    movq %rax, (%r13)
    movq %rdx, %rcx
    addq $8, %r13
    cmpq %r12, %r13
    jb 1b
2:  testq %rcx, %rcx
    jz 3f
    movq %rcx, (%r12)
    addq $8, %r12
3:  ret

.Lnum_power:
    cmpl $53, %eax                  # 'e' - 48
    je 1f
    cmpl $21, %eax                  # 'E' - 48
    jne .Lnum_scale
1:  incq %rsi
    cmpq %rdi, %rsi
    jae .Lnum_scale
    xorl %ecx, %ecx
    xorl %edx, %edx
    movzbl (%rsi), %eax
    cmpb $'+', %al
    je 2f
    cmpb $'-', %al
    jne 3f
    incl %ecx
2:  incq %rsi
3:  cmpq %rdi, %rsi
    jae 4f
    movzbl (%rsi), %eax
    subl $48, %eax
    cmpl $9, %eax
    ja 4f
    incq %rsi
    cmpl $100000000, %edx
    jae 3b
    leal (%rdx,%rdx,4), %edx
    leal (%rax,%rdx,2), %edx
    jmp 3b
4:  testl %ecx, %ecx
    jz 5f
    negq %rdx
5:  addq %rdx, %r9

.Lnum_scale:
    xorl %eax, %eax
    testl %r8d, %r8d
    jz .Lnum_end
    leaq (%r8,%r9), %rdx
    cmpq $-324, %rdx
    jle .Lnum_end
    cmpq $309, %rdx
    jg .Lnum_infinite
    leaq -16(%rbx), %r10
    testq %r9, %r9
    jns 1f
    imulq $-27, %r9, %rax
    shrq $9, %rax
    shlq $3, %rax
    subq %rax, %r10
1:  movq %r10, %rdi
    movq %rbx, %rcx
    subq %r10, %rcx
    shrq $3, %rcx
    xorl %eax, %eax
    rep stosq
    movabsq $1000000000000000000, %rdi
.Lnum_ten:
    movl $1, %r15d
    testq %r9, %r9
    jz .Lnum_round
    js 3f
1:  imulq $10, %r15
    decq %r9
    jz 2f
    cmpq %rdi, %r15
    jb 1b
2:  movq %r10, %r13
    xorl %ecx, %ecx
    call .Lnum_times
    jmp .Lnum_ten
3:  imulq $10, %r15
    incq %r9
    jz 4f
    cmpq %rdi, %r15
    jb 3b
4:  movq %r12, %r13
    xorl %edx, %edx
5:  subq $8, %r13
    movq (%r13), %rax
    divq %r15
    movq %rax, (%r13)
    cmpq %r10, %r13
    ja 5b
    orq %rdx, %r11
    cmpq $0, -8(%r12)
    jne .Lnum_ten
    subq $8, %r12
    jmp .Lnum_ten

.Lnum_round:
    movq -8(%r12), %rsi             # the top 64 bits
    movq -16(%r12), %rdx
    bsrq %rsi, %rcx
    xorl $63, %ecx
    shldq %cl, %rdx, %rsi
    shlq %cl, %rdx
    orq %rdx, %r11
    leaq -16(%r12), %r13
1:  cmpq %r10, %r13
    jbe 2f
    subq $8, %r13
    orq (%r13), %r11
    jmp 1b
2:  subq %rbx, %r12
    leaq 1021(,%r12,8), %rdx        # exponent
    subq %rcx, %rdx
    movl $11, %ecx                  # how many bits are too many
    testq %rdx, %rdx
    jns 3f
    subq %rdx, %rcx
    xorl %edx, %edx
3:  cmpq $2045, %rdx
    jg .Lnum_infinite
    xorl %eax, %eax
    cmpq $64, %rcx
    ja .Lnum_end
    je 4f
    negl %ecx
    shldq %cl, %rsi, %rax
    shlq %cl, %rsi
4:  shlq $52, %rdx
    addq %rdx, %rax
    btcq $63, %rsi
    jnc .Lnum_end                   # less than half
    movl %eax, %edx
    andl $1, %edx
    orq %r11, %rsi
    orq %rdx, %rsi
    jz .Lnum_end                    # half way, and even
    incq %rax
    jmp .Lnum_end
.Lnum_infinite:
    movabsq $0x7FF0000000000000, %rax
.Lnum_end:
    orq %r14, %rax
    addq $800, %rsp
    popq %r15
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    ret

# ---- sdev_int(str) -> the whole number a text starts with, without point or exponent ----
    .globl sdev_int
sdev_int:
    TEXT %rdi
    leaq 8(%rdi), %rsi
    movq (%rdi), %rdi
    addq %rsi, %rdi
    xorl %eax, %eax
    xorl %edx, %edx                 # minus
1:  cmpq %rdi, %rsi
    jae 5f
    movzbl (%rsi), %ecx
    incq %rsi
    cmpb $32, %cl
    je 1b
    cmpb $13, %cl
    je 1b
    cmpb $10, %cl
    je 1b
    cmpb $9, %cl
    je 1b
    cmpb $'-', %cl
    jne 3f
    incl %edx
2:  cmpq %rdi, %rsi
    jae 4f
    movzbl (%rsi), %ecx
    incq %rsi
3:  subl $48, %ecx
    cmpl $9, %ecx
    ja 4f
    leaq (%rax,%rax,4), %rax
    leaq (%rcx,%rax,2), %rax
    jmp 2b
4:  testl %edx, %edx
    jz 5f
    negq %rax
5:  ret

# ---- Milestone 6f: error handling ------------------------------------------
# A handler stack of (handler label, saved %rsp, saved %rbp) triples, pushed
# by `attempt` and popped on normal exit. `throw` unwinds to the innermost
# entry by restoring the saved stack registers and jumping to the handler
# with the message pointer in %rax.

# ---- sdev_try_push(handler, rsp, rbp) ----
    .globl sdev_try_push
sdev_try_push:
    movq %fs:56, %rax
    cmpq $32768, %rax
    jge sdev_too_deep
    movq %fs:80, %rcx
    imulq $24, %rax, %r8
    addq %r8, %rcx
    movq %rdi, (%rcx)
    movq %rsi, 8(%rcx)
    movq %rdx, 16(%rcx)
    incq %rax
    movq %rax, %fs:56
    ret

# ---- sdev_try_pop() ----
    .globl sdev_try_pop
sdev_try_pop:
    movq %fs:56, %rax
    testq %rax, %rax
    jle 1f
    decq %rax
    movq %rax, %fs:56
1:  ret

# ---- sdev_throw(msg) ----
    .globl sdev_throw
sdev_throw:
    movq %fs:56, %rax
    testq %rax, %rax
    jle 2f
    decq %rax
    movq %rax, %fs:56
    movq %fs:80, %rcx
    imulq $24, %rax, %r8
    addq %r8, %rcx
    movq %rdi, %rax             # message lands in %rax for the handler
    movq 8(%rcx), %rsp
    movq 16(%rcx), %rbp
    jmpq *(%rcx)
2:  # uncaught: print "uncaught: <msg>" and exit(1)
    movq %rdi, %rsi
    leaq .Luncaught(%rip), %rdi
    call sdev_concat
    movq %rax, %rdi
    call sdev_say_str
    movq $231, %rax
    movq $1, %rdi
    syscall

# ===========================================================================
# Milestone 6g — host file I/O on the native track.
#
#   sdev_cstr(str)              -> null-terminated copy of a heap string
#   sdev_read_file(path)        -> heap string with the file's bytes ("" on error)
#   sdev_write_file(path, data) -> 1 on success, 0 on error
#   sdev_file_exists(path)      -> 1/0 (access(F_OK))
#   sdev_input()                -> one line from stdin, newline stripped
#
# All paths go through sdev_cstr because Linux syscalls want NUL-terminated
# strings while SDEV strings are length-prefixed.
# ===========================================================================

# ---- sdev_cstr(ptr) -> ptr (NUL-terminated bytes, no length header) ----
    .globl sdev_cstr
sdev_cstr:
    TEXT %rdi
    pushq %rbx
    movq %rdi, %rbx
    movq (%rbx), %rdi
    incq %rdi
    call sdev_alloc
    movq (%rbx), %rcx
    xorq %rdx, %rdx
.Lcstr_loop:
    cmpq %rcx, %rdx
    jge .Lcstr_done
    movzbq 8(%rbx,%rdx,1), %r8
    movb %r8b, (%rax,%rdx,1)
    incq %rdx
    jmp .Lcstr_loop
.Lcstr_done:
    movb $0, (%rax,%rdx,1)
    popq %rbx
    ret

# ---- sdev_read_file(path) -> str ----
    .globl sdev_read_file
sdev_read_file:
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    TEXT %rdi
    movq %rdi, %r12
    # Check for "<stdin>"
    leaq .Lstr_stdin(%rip), %rsi
    call sdev_str_eq
    testq %rax, %rax
    jnz .Lrf_stdin
    # Check for "sdev:args"
    movq %r12, %rdi
    leaq .Lstr_sdev_args(%rip), %rsi
    call sdev_str_eq
    testq %rax, %rax
    jnz .Lrf_sdev_args
    # Check for "sdev:cwd"
    movq %r12, %rdi
    leaq .Lstr_sdev_cwd(%rip), %rsi
    call sdev_str_eq
    testq %rax, %rax
    jnz .Lrf_sdev_cwd
    # Check for "sdev:run:" prefix
    movq %r12, %rdi
    leaq .Lstr_sdev_run(%rip), %rsi
    call sdev_index_of
    testq %rax, %rax
    jz .Lrf_sdev_run
    # Check for "sdev:exec:" prefix
    movq %r12, %rdi
    leaq .Lstr_sdev_exec(%rip), %rsi
    call sdev_index_of
    testq %rax, %rax
    jz .Lrf_sdev_exec
    # Check for "sdev:ls:" prefix
    movq %r12, %rdi
    leaq .Lstr_sdev_ls(%rip), %rsi
    call sdev_index_of
    testq %rax, %rax
    jz .Lrf_sdev_ls
    movq %r12, %rdi
    call sdev_cstr
    movq %rax, %rbx
    jmp .Lrf_open

.Lrf_sdev_args:
    call sdev_args
    movq %rax, %rdi
    leaq .Lstr_nl(%rip), %rsi
    call sdev_join
    jmp .Lrf_ret

.Lrf_sdev_cwd:
    movq $4096, %rdi
    call sdev_alloc
    movq %rax, %rbx
    movq $79, %rax                  # sys_getcwd(buf, 4096)
    movq %rbx, %rdi
    movq $4096, %rsi
    syscall
    testq %rax, %rax
    js .Lrf_fail
    movq %rbx, %rdi
    call sdev_from_cstr
    jmp .Lrf_ret

.Lrf_sdev_run:
    movq %r12, %rdi
    movq $9, %rsi
    movq (%r12), %rdx
    subq $9, %rdx
    call sdev_substr
    movq %rax, %r12                 # spec = "<dir>\n<prog>"
    movq %r12, %rdi
    leaq .Lstr_nl(%rip), %rsi
    call sdev_index_of
    testq %rax, %rax
    js .Lrf_run_no_nl
    movq %rax, %r13                 # nl_idx
    movq %r12, %rdi
    xorq %rsi, %rsi
    movq %r13, %rdx
    call sdev_substr
    movq %rax, %rdi
    call sdev_cstr
    movq %rax, %r14                 # dir_cstr
    movq %r12, %rdi
    leaq 1(%r13), %rsi
    movq (%r12), %rdx
    subq %rsi, %rdx
    call sdev_substr
    movq %rax, %r12                 # prog str
    jmp .Lrf_run_have_parts
.Lrf_run_no_nl:
    leaq .Lstr_empty(%rip), %rdi
    call sdev_cstr
    movq %rax, %r14                 # dir_cstr = ""
.Lrf_run_have_parts:
    movq $39, %rax                  # sys_getpid
    syscall
    movq %rax, %rdi
    call sdev_str_int
    movq %rax, %rsi
    leaq .Lstr_tmp_run_pre(%rip), %rdi
    call sdev_concat
    movq %rax, %rdi
    leaq .Lstr_tmp_run_suf(%rip), %rsi
    call sdev_concat
    movq %rax, %r13                 # tmp_path str
    movq %r13, %rdi
    movq %r12, %rsi
    call sdev_write_file
    testq %rax, %rax
    jz .Lrf_run_err
    movq %r13, %rdi
    call sdev_cstr
    movq %rax, %rbx                 # tmp_cstr
    movq $57, %rax                  # sys_fork
    syscall
    testq %rax, %rax
    js .Lrf_run_err
    jz .Lrf_run_child
    movq %rax, %r12                 # child pid
    subq $16, %rsp
    movl $0, (%rsp)
    movq $61, %rax                  # sys_wait4(pid, &wstatus, 0, NULL)
    movq %r12, %rdi
    movq %rsp, %rsi
    xorq %rdx, %rdx
    xorq %r10, %r10
    syscall
    movl (%rsp), %edi
    shrl $8, %edi
    andl $255, %edi
    addq $16, %rsp
    call sdev_str_int
    jmp .Lrf_ret
.Lrf_run_child:
    subq $64, %rsp
    leaq .Lcstr_bin_sh(%rip), %rax
    movq %rax, (%rsp)
    leaq .Lcstr_dash_c(%rip), %rax
    movq %rax, 8(%rsp)
    leaq .Lcstr_run_sh(%rip), %rax
    movq %rax, 16(%rsp)
    movq sdev_argv(%rip), %rcx
    movq (%rcx), %rax               # argv[0]
    movq %rax, 24(%rsp)
    movq %r14, 32(%rsp)             # dir_cstr ($1)
    movq %rbx, 40(%rsp)             # tmp_cstr ($2)
    movq $0, 48(%rsp)
    movq $59, %rax                  # sys_execve("/bin/sh", argv, envp)
    leaq .Lcstr_bin_sh(%rip), %rdi
    movq %rsp, %rsi
    movq sdev_envp(%rip), %rdx
    syscall
    movq $60, %rax
    movq $127, %rdi
    syscall
.Lrf_run_err:
    movq $1, %rdi
    call sdev_str_int
    jmp .Lrf_ret

.Lrf_sdev_exec:
    movq %r12, %rdi
    movq $10, %rsi
    movq (%r12), %rdx
    subq $10, %rdx
    call sdev_substr
    movq %rax, %rdi
    call sdev_cstr
    movq %rax, %rbx                 # cmd_cstr
    subq $48, %rsp                  # [0..7]=pipefds, [8..15]=wstatus, [16..47]=argv[4]
    leaq (%rsp), %rdi
    movq $22, %rax                  # sys_pipe
    syscall
    testq %rax, %rax
    js .Lrf_exec_fail
    movq $57, %rax                  # sys_fork
    syscall
    testq %rax, %rax
    js .Lrf_exec_fail
    jz .Lrf_exec_child
    # Parent: %rax = child pid
    movq %rax, %r12
    movl 4(%rsp), %edi              # close write_fd
    movq $3, %rax
    syscall
    movq $1048576, %r13             # 1 MiB output buffer
    leaq 8(%r13), %rdi
    call sdev_alloc
    movq %rax, %r14                 # out_str
    xorq %rbx, %rbx                 # bytes read
.Lrf_exec_read:
    cmpq %r13, %rbx
    jge .Lrf_exec_read_done
    movq $0, %rax                   # sys_read(read_fd, ...)
    movl (%rsp), %edi
    leaq 8(%r14,%rbx,1), %rsi
    movq %r13, %rdx
    subq %rbx, %rdx
    syscall
    testq %rax, %rax
    jle .Lrf_exec_read_done
    addq %rax, %rbx
    jmp .Lrf_exec_read
.Lrf_exec_read_done:
    movq %rbx, (%r14)
    movl (%rsp), %edi               # close read_fd
    movq $3, %rax
    syscall
    movl $0, 8(%rsp)
    movq $61, %rax                  # sys_wait4(pid, &wstatus, 0, NULL)
    movq %r12, %rdi
    leaq 8(%rsp), %rsi
    xorq %rdx, %rdx
    xorq %r10, %r10
    syscall
    movl 8(%rsp), %edi
    shrl $8, %edi
    andl $255, %edi
    addq $48, %rsp
    call sdev_str_int
    movq %rax, %rdi
    leaq .Lstr_nl(%rip), %rsi
    call sdev_concat
    movq %rax, %rdi
    movq %r14, %rsi
    call sdev_concat
    jmp .Lrf_ret

.Lrf_exec_child:
    movl (%rsp), %edi               # close read_fd
    movq $3, %rax
    syscall
    movl 4(%rsp), %edi              # dup2(write_fd, 1)
    movq $1, %rsi
    movq $33, %rax
    syscall
    movl 4(%rsp), %edi              # dup2(write_fd, 2)
    movq $2, %rsi
    movq $33, %rax
    syscall
    movl 4(%rsp), %edi              # close write_fd
    movq $3, %rax
    syscall
    leaq .Lcstr_bin_sh(%rip), %rax
    movq %rax, 16(%rsp)
    leaq .Lcstr_dash_c(%rip), %rax
    movq %rax, 24(%rsp)
    movq %rbx, 32(%rsp)
    movq $0, 40(%rsp)
    movq $59, %rax                  # sys_execve("/bin/sh", argv, envp)
    leaq .Lcstr_bin_sh(%rip), %rdi
    leaq 16(%rsp), %rsi
    movq sdev_envp(%rip), %rdx
    syscall
    movq $60, %rax                  # sys_exit(127)
    movq $127, %rdi
    syscall

.Lrf_exec_fail:
    addq $48, %rsp
    jmp .Lrf_fail

.Lrf_sdev_ls:
    movq %r12, %rdi
    movq $8, %rsi
    movq (%r12), %rdx
    subq $8, %rdx
    call sdev_substr
    movq %rax, %rdi
    call sdev_cstr
    movq %rax, %rdi
    movq $2, %rax                   # sys_open(dir, O_RDONLY, 0)
    xorq %rsi, %rsi
    xorq %rdx, %rdx
    syscall
    testq %rax, %rax
    js .Lrf_fail
    movq %rax, %r12                 # dir fd
    movq $32768, %rdi
    call sdev_alloc
    movq %rax, %r13                 # dirent buffer
    call sdev_empty
    movq %rax, %r14                 # accumulated result string
.Lrf_ls_read:
    movq $217, %rax                 # sys_getdents64(fd, buf, 32768)
    movq %r12, %rdi
    movq %r13, %rsi
    movq $32768, %rdx
    syscall
    testq %rax, %rax
    jle .Lrf_ls_done
    movq %rax, %rbx                 # nread
    pushq %r15
    xorq %r15, %r15                 # offset in buffer
.Lrf_ls_entry:
    cmpq %rbx, %r15
    jge .Lrf_ls_next_batch
    leaq 19(%r13,%r15,1), %rdi      # d_name
    # Skip "." and ".."
    cmpb $46, (%rdi)
    jne .Lrf_ls_keep
    cmpb $0, 1(%rdi)
    je .Lrf_ls_step
    cmpb $46, 1(%rdi)
    jne .Lrf_ls_keep
    cmpb $0, 2(%rdi)
    je .Lrf_ls_step
.Lrf_ls_keep:
    call sdev_from_cstr
    pushq %rax
    cmpq $0, (%r14)
    je .Lrf_ls_first
    movq %r14, %rdi
    leaq .Lstr_nl(%rip), %rsi
    call sdev_concat
    movq %rax, %r14
.Lrf_ls_first:
    movq %r14, %rdi
    popq %rsi
    call sdev_concat
    movq %rax, %r14
.Lrf_ls_step:
    movzwq 16(%r13,%r15,1), %rax    # d_reclen
    addq %rax, %r15
    jmp .Lrf_ls_entry
.Lrf_ls_next_batch:
    popq %r15
    jmp .Lrf_ls_read
.Lrf_ls_done:
    movq $3, %rax                   # sys_close(dir_fd)
    movq %r12, %rdi
    syscall
    movq %r14, %rax
    jmp .Lrf_ret

.Lrf_stdin:
    # If argv[1] was provided, read that file; otherwise read fd 0 until EOF.
    cmpq $2, sdev_argc(%rip)
    jl .Lrf_stdin_fd0
    movq sdev_argv(%rip), %rax
    movq 8(%rax), %rbx              # argv[1] is already a NUL-terminated C string
    jmp .Lrf_open

.Lrf_stdin_fd0:
    movq $4194304, %r13             # 4 MiB buffer for stdin stream
    leaq 8(%r13), %rdi
    call sdev_alloc
    movq %rax, %rbx
    xorq %r14, %r14
.Lrf_stdin_loop:
    cmpq %r13, %r14
    jge .Lrf_stdin_done
    movq $0, %rax                   # sys_read(0, ...)
    xorq %rdi, %rdi
    leaq 8(%rbx,%r14,1), %rsi
    movq %r13, %rdx
    subq %r14, %rdx
    syscall
    testq %rax, %rax
    jle .Lrf_stdin_done
    addq %rax, %r14
    jmp .Lrf_stdin_loop
.Lrf_stdin_done:
    movq %r14, (%rbx)
    movq %rbx, %rax
    jmp .Lrf_ret

.Lrf_open:
    movq $2, %rax                   # sys_open
    movq %rbx, %rdi
    xorq %rsi, %rsi                 # O_RDONLY
    xorq %rdx, %rdx
    syscall
    testq %rax, %rax
    js .Lrf_fail
    movq %rax, %r12                 # fd
    movq $8, %rax                   # sys_lseek(fd, 0, SEEK_END)
    movq %r12, %rdi
    xorq %rsi, %rsi
    movq $2, %rdx
    syscall
    testq %rax, %rax
    js .Lrf_close_fail
    movq %rax, %r13                 # size
    movq $8, %rax                   # rewind
    movq %r12, %rdi
    xorq %rsi, %rsi
    xorq %rdx, %rdx
    syscall
    leaq 8(%r13), %rdi
    call sdev_alloc
    movq %rax, %rbx
    movq %r13, (%rbx)
    xorq %r14, %r14
.Lrf_loop:
    cmpq %r13, %r14
    jge .Lrf_done
    movq $0, %rax                   # sys_read
    movq %r12, %rdi
    leaq 8(%rbx,%r14,1), %rsi
    movq %r13, %rdx
    subq %r14, %rdx
    syscall
    testq %rax, %rax
    jle .Lrf_done
    addq %rax, %r14
    jmp .Lrf_loop
.Lrf_done:
    movq %r14, (%rbx)
    movq $3, %rax                   # sys_close
    movq %r12, %rdi
    syscall
    movq %rbx, %rax
    jmp .Lrf_ret
.Lrf_close_fail:
    movq $3, %rax
    movq %r12, %rdi
    syscall
.Lrf_fail:
    call sdev_empty
.Lrf_ret:
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    ret

# ---- sdev_write_file(path, data) -> 1/0 ----
    .globl sdev_write_file
sdev_write_file:
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    TEXT %rdi
    TEXT %rsi
    movq %rdi, %r12                 # path
    movq %rsi, %r13                 # data
    # Check for "sdev:err"
    leaq .Lstr_sdev_err(%rip), %rsi
    call sdev_str_eq
    testq %rax, %rax
    jnz .Lwf_sdev_err
    # Check for "sdev:exit:" prefix
    movq %r12, %rdi
    leaq .Lstr_sdev_exit(%rip), %rsi
    call sdev_index_of
    testq %rax, %rax
    jz .Lwf_sdev_exit
    # Check for "sdev:append:" prefix
    movq %r12, %rdi
    leaq .Lstr_sdev_append(%rip), %rsi
    call sdev_index_of
    testq %rax, %rax
    jz .Lwf_sdev_append
    # Check for "sdev:rm:" prefix
    movq %r12, %rdi
    leaq .Lstr_sdev_rm(%rip), %rsi
    call sdev_index_of
    testq %rax, %rax
    jz .Lwf_sdev_rm
    movq %r12, %rdi
    call sdev_cstr                  # %rdi = path
    movq %rax, %rbx
    jmp .Lwf_open

.Lwf_sdev_rm:
    movq %r12, %rdi
    movq $8, %rsi
    movq (%r12), %rdx
    subq $8, %rdx
    call sdev_substr
    movq %rax, %rdi
    call sdev_cstr
    movq %rax, %rdi
    movq $87, %rax                  # sys_unlink(path)
    syscall
    movq $1, %rax
    jmp .Lwf_ret

.Lwf_sdev_append:
    movq %r12, %rdi
    movq $12, %rsi
    movq (%r12), %rdx
    subq $12, %rdx
    call sdev_substr
    movq %rax, %rdi
    movq %r13, %rsi
    call sdev_append_file
    jmp .Lwf_ret

.Lwf_sdev_err:
    movq $1, %rax                   # sys_write(2, data+8, data.len)
    movq $2, %rdi
    leaq 8(%r13), %rsi
    movq (%r13), %rdx
    syscall
    movq $1, %rax
    jmp .Lwf_ret

.Lwf_sdev_exit:
    movq %r12, %rdi
    movq $10, %rsi
    movq (%r12), %rdx
    subq $10, %rdx
    call sdev_substr
    movq %rax, %rdi
    call sdev_int
    movq %rax, sdev_exit_code(%rip)
    movq $1, %rax
    jmp .Lwf_ret

.Lwf_open:
    movq $2, %rax                   # sys_open
    movq %rbx, %rdi
    movq $577, %rsi                 # O_WRONLY|O_CREAT|O_TRUNC
    movq $420, %rdx                 # 0644
    syscall
    testq %rax, %rax
    js .Lwf_fail
    movq %rax, %r12                 # fd
    xorq %r14, %r14
.Lwf_loop:
    cmpq (%r13), %r14
    jge .Lwf_done
    movq $1, %rax                   # sys_write
    movq %r12, %rdi
    leaq 8(%r13,%r14,1), %rsi
    movq (%r13), %rdx
    subq %r14, %rdx
    syscall
    testq %rax, %rax
    jle .Lwf_done
    addq %rax, %r14
    jmp .Lwf_loop
.Lwf_done:
    movq $3, %rax                   # sys_close
    movq %r12, %rdi
    syscall
    movq $1, %rax
    jmp .Lwf_ret
.Lwf_fail:
    xorq %rax, %rax
.Lwf_ret:
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    ret

# ---- sdev_file_exists(path) -> 1/0 ----
    .globl sdev_file_exists
sdev_file_exists:
    pushq %rbx
    call sdev_cstr
    movq %rax, %rdi
    movq $21, %rax                  # sys_access
    xorq %rsi, %rsi                 # F_OK
    syscall
    xorq %rcx, %rcx
    testq %rax, %rax
    sete %cl
    movq %rcx, %rax
    popq %rbx
    ret

# ---- sdev_input() -> str (one line from stdin, newline stripped) ----
    .globl sdev_input
sdev_input:
    pushq %rbx
    pushq %r12
    movq $4096, %rdi
    call sdev_alloc
    movq %rax, %rbx
    xorq %r12, %r12
.Lin_loop:
    cmpq $4088, %r12
    jge .Lin_done
    movq $0, %rax                   # sys_read(stdin, buf+8+n, 1)
    xorq %rdi, %rdi
    leaq 8(%rbx,%r12,1), %rsi
    movq $1, %rdx
    syscall
    cmpq $1, %rax
    jne .Lin_done
    movzbq 8(%rbx,%r12,1), %rcx
    cmpq $10, %rcx
    je .Lin_done
    incq %r12
    jmp .Lin_loop
.Lin_done:
    movq %r12, (%rbx)
    movq %rbx, %rax
    popq %r12
    popq %rbx
    ret


# ================= Milestone 6h: process / OS layer =================

# ---- sdev_from_cstr(char *) -> str ----
    .globl sdev_from_cstr
sdev_from_cstr:
    pushq %rbx
    pushq %r12
    movq %rdi, %rbx
    xorq %r12, %r12
.Lfc_len:
    cmpb $0, (%rbx,%r12,1)
    je .Lfc_have
    incq %r12
    jmp .Lfc_len
.Lfc_have:
    leaq 8(%r12), %rdi
    call sdev_alloc
    movq %r12, (%rax)
    xorq %rcx, %rcx
.Lfc_copy:
    cmpq %r12, %rcx
    jge .Lfc_done
    movzbq (%rbx,%rcx,1), %rdx
    movb %dl, 8(%rax,%rcx,1)
    incq %rcx
    jmp .Lfc_copy
.Lfc_done:
    popq %r12
    popq %rbx
    ret

# ---- sdev_args() -> list of strings (argv[1..]) ----
    .globl sdev_args
sdev_args:
    pushq %rbx
    pushq %r12
    pushq %r13
    movq sdev_argc(%rip), %r13
    decq %r13
    testq %r13, %r13
    jns .Largs_ok
    xorq %r13, %r13
.Largs_ok:
    movq %r13, %rdi
    shlq $3, %rdi
    addq $8, %rdi
    call sdev_alloc
    movq %rax, %rbx
    movq %r13, (%rbx)
    xorq %r12, %r12
.Largs_loop:
    cmpq %r13, %r12
    jge .Largs_done
    movq sdev_argv(%rip), %rcx
    movq 8(%rcx,%r12,8), %rdi       # argv[i+1]
    call sdev_from_cstr
    movq %rax, 8(%rbx,%r12,8)
    incq %r12
    jmp .Largs_loop
.Largs_done:
    movq %rbx, %rax
    popq %r13
    popq %r12
    popq %rbx
    ret

# ---- sdev_env(str name) -> str value ("" when unset) ----
    .globl sdev_env
sdev_env:
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    call sdev_cstr
    movq %rax, %rbx                 # name as C string
    movq sdev_envp(%rip), %r12
.Lenv_next:
    movq (%r12), %r13               # entry
    testq %r13, %r13
    jz .Lenv_miss
    xorq %r14, %r14
.Lenv_cmp:
    movzbq (%rbx,%r14,1), %rax
    testq %rax, %rax
    jz .Lenv_name_end
    movzbq (%r13,%r14,1), %rcx
    cmpq %rcx, %rax
    jne .Lenv_advance
    incq %r14
    jmp .Lenv_cmp
.Lenv_name_end:
    cmpb $61, (%r13,%r14,1)         # '='
    jne .Lenv_advance
    leaq 1(%r13,%r14,1), %rdi
    call sdev_from_cstr
    jmp .Lenv_ret
.Lenv_advance:
    addq $8, %r12
    jmp .Lenv_next
.Lenv_miss:
    call sdev_empty
.Lenv_ret:
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    ret

# ---- sdev_exit(i64 code) — never returns ----
    .globl sdev_exit
sdev_exit:
    movq $231, %rax
    syscall
    hlt

# ---- sdev_now_ms() -> i64 milliseconds since the epoch ----
    .globl sdev_now_ms
sdev_now_ms:
    pushq %rbp
    movq %rsp, %rbp
    subq $32, %rsp
    movq $228, %rax                 # sys_clock_gettime
    xorq %rdi, %rdi                 # CLOCK_REALTIME
    leaq -16(%rbp), %rsi
    syscall
    movq -16(%rbp), %rax            # seconds
    movq $1000, %rcx
    imulq %rcx, %rax
    movq -8(%rbp), %rdx             # nanoseconds
    pushq %rax
    movq %rdx, %rax
    xorq %rdx, %rdx
    movq $1000000, %rcx
    divq %rcx
    movq %rax, %rcx
    popq %rax
    addq %rcx, %rax
    movq %rbp, %rsp
    popq %rbp
    ret

# ---- sdev_sleep_ms(i64 ms) ----
    .globl sdev_sleep_ms
sdev_sleep_ms:
    pushq %rbp
    movq %rsp, %rbp
    subq $32, %rsp
    movq %rdi, %rax
    testq %rax, %rax
    jle .Lsleep_done
    xorq %rdx, %rdx
    movq $1000, %rcx
    divq %rcx                       # rax = seconds, rdx = remainder ms
    movq %rax, -16(%rbp)
    movq $1000000, %rcx
    imulq %rcx, %rdx
    movq %rdx, -8(%rbp)
    movq $35, %rax                  # sys_nanosleep
    leaq -16(%rbp), %rdi
    xorq %rsi, %rsi
    syscall
.Lsleep_done:
    movq %rbp, %rsp
    popq %rbp
    ret

# ---- sdev_append_file(path, data) -> 1/0 ----
    .globl sdev_append_file
sdev_append_file:
    pushq %rbx
    pushq %r12
    pushq %r13
    pushq %r14
    TEXT %rsi
    movq %rsi, %r13
    call sdev_cstr
    movq %rax, %rbx
    movq $2, %rax                   # sys_open
    movq %rbx, %rdi
    movq $1089, %rsi                # O_WRONLY|O_CREAT|O_APPEND
    movq $420, %rdx
    syscall
    testq %rax, %rax
    js .Laf_fail
    movq %rax, %r12
    xorq %r14, %r14
.Laf_loop:
    cmpq (%r13), %r14
    jge .Laf_done
    movq $1, %rax
    movq %r12, %rdi
    leaq 8(%r13,%r14,1), %rsi
    movq (%r13), %rdx
    subq %r14, %rdx
    syscall
    testq %rax, %rax
    jle .Laf_done
    addq %rax, %r14
    jmp .Laf_loop
.Laf_done:
    movq $3, %rax
    movq %r12, %rdi
    syscall
    movq $1, %rax
    jmp .Laf_ret
.Laf_fail:
    xorq %rax, %rax
.Laf_ret:
    popq %r14
    popq %r13
    popq %r12
    popq %rbx
    ret

# ---- sdev_say_err(str) — write to stderr with newline ----
    .globl sdev_say_err
sdev_say_err:
    TEXT %rdi
    movq (%rdi), %rdx
    leaq 8(%rdi), %rsi
    movq $1, %rax
    movq $2, %rdi
    syscall
    movq $1, %rax
    movq $2, %rdi
    leaq nl(%rip), %rsi
    movq $1, %rdx
    syscall
    ret

# ---- Milestone 6i: sequence + numeric library ----

# ---- sdev_range(int n) -> list [0, 1, ... n-1] ----
    .globl sdev_range
sdev_range:
    pushq %rbx
    pushq %r12
    pushq %r13
    movq %rdi, %r13
    testq %r13, %r13
    jns .Lrange_ok
    xorq %r13, %r13
.Lrange_ok:
    movq %r13, %rdi
    shlq $3, %rdi
    addq $8, %rdi
    call sdev_alloc
    movq %rax, %rbx
    movq %r13, (%rbx)
    xorq %r12, %r12
.Lrange_loop:
    cmpq %r13, %r12
    jge .Lrange_done
    movq %r12, 8(%rbx,%r12,8)
    incq %r12
    jmp .Lrange_loop
.Lrange_done:
    movq %rbx, %rax
    popq %r13
    popq %r12
    popq %rbx
    ret

# ---- sdev_sum(list) -> int ----
    .globl sdev_sum
sdev_sum:
    movq (%rdi), %rcx
    xorq %rax, %rax
    xorq %rdx, %rdx
.Lsum_loop:
    cmpq %rcx, %rdx
    jge .Lsum_done
    addq 8(%rdi,%rdx,8), %rax
    incq %rdx
    jmp .Lsum_loop
.Lsum_done:
    ret

# ---- sdev_ftan(double bits) -> double bits ----
    .globl sdev_ftan
sdev_ftan:
    pushq %rdi
    fldl (%rsp)
    fptan
    fstp %st(0)                 # discard the 1.0 fptan pushes
    fstpl (%rsp)
    popq %rax
    ret

# ---- sdev_fabs / sdev_fneg — sign-bit maths on the raw double word ----
    .globl sdev_fabs
sdev_fabs:
    movq %rdi, %rax
    btrq $63, %rax
    ret

    .globl sdev_fneg
sdev_fneg:
    movq %rdi, %rax
    btcq $63, %rax
    ret

# ---- sdev_i2f(int) -> double bits ----
    .globl sdev_i2f
sdev_i2f:
    cvtsi2sdq %rdi, %xmm0
    movq %xmm0, %rax
    ret

# ---- sdev_f2i(double bits) -> int (truncate toward zero) ----
    .globl sdev_f2i
sdev_f2i:
    movq %rdi, %xmm0
    cvttsd2si %xmm0, %rax
    ret

# ---- sdev_fbyte(double bits, int i) -> the i-th little-endian byte ----
    .globl sdev_fbyte
sdev_fbyte:
    xorq %rax, %rax
    cmpq $0, %rsi
    jl 1f
    cmpq $7, %rsi
    jg 1f
    movq %rsi, %rcx
    shlq $3, %rcx
    shrq %cl, %rdi
    movzbq %dil, %rax
1:  ret




# ---- sdev_task(what, value) — tasks as operating system threads ----
#
#   0 start: value is a closure; it runs on a new thread. Needs the lock.
#            Gives 1, or 0 when the system has no room for another thread.
#   1 pause: gives the lock back, waits until something changed, takes it again
#   2 finish: the calling thread ends and gives the lock back
#   3 lock   4 unlock   5 wake every paused task
#   6 get / 7 set the value this task keeps for itself
#   8 how many cores this program may use
#
# One lock guards everything tasks share (channels, shared values, who is
# waiting). It is only held for the few steps the library needs, never while
# a task does its own work.
    .globl sdev_task
sdev_task:
    cmpq $10, %rdi
    ja .Ltask_nothing
    leaq .Ltask_table(%rip), %rax
    movslq (%rax,%rdi,4), %rcx
    addq %rcx, %rax
    jmpq *%rax

.Ltask_nothing:
    xorq %rax, %rax
    ret
.Ltask_get:
    movq %fs:32, %rax
    ret
.Ltask_set:
    movq %rsi, %fs:32
    xorq %rax, %rax
    ret

.Ltask_lock:
    xorl %eax, %eax
    movl $1, %ecx
    lock cmpxchgl %ecx, sdev_big_lock(%rip)
    je 2f
1:  movl $2, %eax
    xchgl %eax, sdev_big_lock(%rip)
    testl %eax, %eax
    jz 2f
    movq $202, %rax                 # sys_futex
    leaq sdev_big_lock(%rip), %rdi
    movq $128, %rsi                 # FUTEX_WAIT | PRIVATE
    movq $2, %rdx
    xorq %r10, %r10
    syscall
    jmp 1b
2:  xorq %rax, %rax
    ret

.Ltask_unlock:
    xorl %eax, %eax
    xchgl %eax, sdev_big_lock(%rip)
    cmpl $2, %eax
    jne 1f
    movq $202, %rax
    leaq sdev_big_lock(%rip), %rdi
    movq $129, %rsi                 # FUTEX_WAKE | PRIVATE
    movq $1, %rdx
    syscall
1:  xorq %rax, %rax
    ret

.Ltask_pause:
    pushq %rbx
    movl sdev_news(%rip), %ebx      # read under the lock, so no wake-up is missed
    call .Ltask_unlock
    movq $202, %rax
    leaq sdev_news(%rip), %rdi
    movq $128, %rsi
    movl %ebx, %edx
    xorq %r10, %r10
    syscall
    popq %rbx
    jmp .Ltask_lock

.Ltask_wake:
    lock incl sdev_news(%rip)
    movq $202, %rax
    leaq sdev_news(%rip), %rdi
    movq $129, %rsi
    movq $0x7fffffff, %rdx
    syscall
    xorq %rax, %rax
    ret

.Ltask_start:
    pushq %rbx
    pushq %r12
    movq %rsi, %r12                 # the closure
    # a block whose thread has completely ended can be used again, with its
    # stack and with what is left of its memory area
    leaq sdev_free_tasks(%rip), %rcx
1:  movq (%rcx), %rbx
    testq %rbx, %rbx
    jz 2f
    cmpl $0, 40(%rbx)
    je 3f
    leaq 48(%rbx), %rcx
    jmp 1b
3:  movq 48(%rbx), %rax
    movq %rax, (%rcx)
    jmp 4f
2:  movq $9, %rax                   # sys_mmap: 32 MiB of stack, the block on top
    xorq %rdi, %rdi
    movq $33554432, %rsi
    movq $3, %rdx
    movq $16418, %r10               # MAP_PRIVATE|MAP_ANONYMOUS|MAP_NORESERVE
    movq $-1, %r8
    xorq %r9, %r9
    syscall
    cmpq $-4096, %rax
    ja .Ltask_no_room
    leaq 33538048(%rax), %rbx       # 32 MiB − 16 KiB
    movq %rax, %rdi
    call .Lstack_low
    movq $1048576, 16(%rbx)
    movq %rbx, 64(%rbx)
4:  movq $0, 56(%rbx)
    movq $0, 32(%rbx)
    call sdev_random                # its own random numbers, drawn from ours
    movl %fs:24, %eax
    xorl $0x9E3779B9, %eax
    movl %eax, 24(%rbx)
    movq %r12, -16(%rbx)
    movq $56, %rax                  # sys_clone
    movq $0x3D0F00, %rdi            # VM FS FILES SIGHAND THREAD SYSVSEM SETTLS PARENT_SETTID CHILD_CLEARTID
    leaq -16(%rbx), %rsi
    leaq 40(%rbx), %rdx
    leaq 40(%rbx), %r10
    movq %rbx, %r8
    syscall
    testq %rax, %rax
    jz 5f
    js 6f
    movq $1, %rax
    popq %r12
    popq %rbx
    ret
5:  xorl %ebp, %ebp                 # the new thread
    popq %r10
    movq (%r10), %rax
    call *%rax
    movq $60, %rax
    xorq %rdi, %rdi
    syscall
6:  movq sdev_free_tasks(%rip), %rax
    movq %rax, 48(%rbx)
    movq %rbx, sdev_free_tasks(%rip)
.Ltask_no_room:
    xorq %rax, %rax
    popq %r12
    popq %rbx
    ret

.Ltask_finish:
    movq %fs:64, %rax
    movq sdev_free_tasks(%rip), %rcx
    movq %rcx, 48(%rax)
    movq %rax, sdev_free_tasks(%rip)
    call .Ltask_unlock
    movq $60, %rax                  # ends this thread only
    xorq %rdi, %rdi
    syscall

# which system calls there are: 1 Linux x86-64, 2 Linux arm64
.Ltask_system:
    movq $1, %rax
    ret
# a system call: the list holds its number and six arguments
.Ltask_call:
    movq 8(%rsi), %rax
    movq 16(%rsi), %rdi
    movq 32(%rsi), %rdx
    movq 40(%rsi), %r10
    movq 48(%rsi), %r8
    movq 56(%rsi), %r9
    movq 24(%rsi), %rsi
    syscall
    ret
.Ltask_cores:
    subq $136, %rsp
    movq $204, %rax                 # sys_sched_getaffinity
    xorq %rdi, %rdi
    movq $128, %rsi
    movq %rsp, %rdx
    syscall
    xorq %rcx, %rcx
    testq %rax, %rax
    jle 3f
    movq %rax, %rdx
1:  subq $8, %rdx
    js 3f
    movq (%rsp,%rdx,1), %rax
2:  testq %rax, %rax
    jz 1b
    leaq -1(%rax), %rsi
    andq %rsi, %rax
    incq %rcx
    jmp 2b
3:  movq %rcx, %rax
    testq %rax, %rax
    jnz 4f
    incq %rax
4:  addq $136, %rsp
    ret

    .section .rodata
    .align 4
.Ltask_table:
    .long .Ltask_start - .Ltask_table
    .long .Ltask_pause - .Ltask_table
    .long .Ltask_finish - .Ltask_table
    .long .Ltask_lock - .Ltask_table
    .long .Ltask_unlock - .Ltask_table
    .long .Ltask_wake - .Ltask_table
    .long .Ltask_get - .Ltask_table
    .long .Ltask_set - .Ltask_table
    .long .Ltask_cores - .Ltask_table
    .long .Ltask_system - .Ltask_table
    .long .Ltask_call - .Ltask_table

    .data
    .align 8
sdev_heap_low:                      # the lowest place sdev_alloc ever got …
    .quad -1
sdev_heap_high:                     # … and the end of the highest
    .quad 0
    .align 16
sdev_first_task:                    # the program's own block; see sdev_alloc
    .quad 0, 0, 0, 0, 0
    .quad 1
    .quad 0, 0
    .quad sdev_first_task
    .quad 0, 0

    .bss
# 0 nobody asked yet, 1 no AVX2, 2 AVX2 (sdev_lanes)
    .globl sdev_wide
sdev_wide:
    .zero 4
    .align 8
    .align 8
sdev_argc:
    .quad 0
sdev_argv:
    .quad 0
sdev_envp:
    .quad 0
sdev_exit_code:
    .quad 0
sdev_free_tasks:                    # blocks of tasks that have ended
    .quad 0
sdev_big_lock:                      # 0 free, 1 taken, 2 taken and waited for
    .long 0
sdev_news:                          # counts up whenever waiting tasks should look again
    .long 0
    # Scratch for runtime-float.sdev, which codegen-x64.mjs compiles with
    # programs that use sin, exp, pow and the like (the same sizes as the
    # bare-metal runtimes): five bignums and digits, then the math functions' results, fdlibm's work arrays and its constant tables.
    .globl sdev_fscratch
sdev_fscratch:
    .space 2048
    .globl sdev_fmath
sdev_fmath:
    .space 1088

    .section .rodata
nl: .byte 10
.Ltoo_deep:
    .quad 78
    .ascii "too many calls inside each other: a function probably calls itself without end"
    .byte 0
.Luncaught:
    .quad 10
    .ascii "uncaught: "
    .byte 0
.Lstr_stdin:
    .quad 7
    .ascii "<stdin>"
    .byte 0
.Lstr_sdev_args:
    .quad 9
    .ascii "sdev:args"
    .byte 0
.Lstr_sdev_cwd:
    .quad 8
    .ascii "sdev:cwd"
    .byte 0
.Lstr_sdev_run:
    .quad 9
    .ascii "sdev:run:"
    .byte 0
.Lstr_sdev_rm:
    .quad 8
    .ascii "sdev:rm:"
    .byte 0
.Lstr_tmp_run_pre:
    .quad 17
    .ascii "/tmp/sdev-cx-run-"
    .byte 0
.Lstr_tmp_run_suf:
    .quad 5
    .ascii ".sdev"
    .byte 0
.Lcstr_run_sh:
    .ascii "d=$(dirname \"$0\"); if [ -x \"$d/sdev-vm\" ]; then v=\"$d/sdev-vm\"; elif [ -x \"$d/sdev\" ]; then v=\"$d/sdev\"; else v=sdev-vm; fi; case \"$v\" in /*) ;; *) v=\"$PWD/$v\" ;; esac; [ -n \"$1\" ] && cd \"$1\"; \"$v\" \"$2\"; r=$?; rm -f \"$2\"; exit $r"
    .byte 0
.Lstr_sdev_err:
    .quad 8
    .ascii "sdev:err"
    .byte 0
.Lstr_sdev_exit:
    .quad 10
    .ascii "sdev:exit:"
    .byte 0
.Lstr_sdev_append:
    .quad 12
    .ascii "sdev:append:"
    .byte 0
.Lstr_sdev_exec:
    .quad 10
    .ascii "sdev:exec:"
    .byte 0
.Lstr_sdev_ls:
    .quad 8
    .ascii "sdev:ls:"
    .byte 0
.Lcstr_bin_sh:
    .ascii "/bin/sh"
    .byte 0
.Lcstr_dash_c:
    .ascii "-c"
    .byte 0
.Lstr_nl:
    .quad 1
    .byte 10
    .byte 0
.Lstr_nought:
    .quad 1
    .ascii "0"
    .byte 0
.Lstr_empty:
    .quad 0
    .byte 0

