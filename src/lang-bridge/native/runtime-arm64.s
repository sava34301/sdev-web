// Generated from runtime-arm64.c by scripts/build-runtime-arm64.mjs — do not edit by hand.
	.arch armv8-a
	.text
#APP
	    .text
    .globl _start
_start:
    mov x0, sp
    bl sdev_init
    mov x28, x0
    mov x29, #0
    bl sdev_main
    bl sdev_finish

    .globl sdev_throw
sdev_throw:
    adrp x1, sdev_hdepth
    ldr x2, [x1, :lo12:sdev_hdepth]
    cmp x2, #0
    b.le 1f
    sub x2, x2, #1
    str x2, [x1, :lo12:sdev_hdepth]
    adrp x3, sdev_handlers
    add x3, x3, :lo12:sdev_handlers
    mov x4, #24
    madd x3, x2, x4, x3
    mov x9, x0
    ldr x28, [x3, #8]
    ldr x29, [x3, #16]
    ldr x5, [x3]
    br x5
1:  b sdev_uncaught

    // made by hand: more than the 64 handlers and no checks the C compiler's file had
    .comm sdev_handlers,786432,8
    .comm sdev_stack_low,8,8
    .globl sdev_too_deep
sdev_too_deep:
    adrp x0, .Ltoo_deep
    add x0, x0, :lo12:.Ltoo_deep
    b sdev_throw

    .comm sdev_task_now,8,8
    .comm sdev_task_free,8,8
    .comm sdev_task_main,80,8
    .comm sdev_task_saved,786432,8
    .globl sdev_task
sdev_task:
    adrp x2, sdev_task_now
    ldr x3, [x2, :lo12:sdev_task_now]
    cbnz x3, 1f
    adrp x3, sdev_task_main
    add x3, x3, :lo12:sdev_task_main
    str x3, [x3]
    str x3, [x3, #8]
    adrp x4, sdev_task_saved
    add x4, x4, :lo12:sdev_task_saved
    str x4, [x3, #64]
    adrp x4, sdev_stack_low
    ldr x4, [x4, :lo12:sdev_stack_low]
    str x4, [x3, #72]
    str x3, [x2, :lo12:sdev_task_now]
1:  cbz x0, 4f
    cmp x0, #1
    b.eq 2f
    cmp x0, #2
    b.eq 3f
    mov x4, x0
    mov x0, #0
    cmp x4, #7
    b.lt 5f
    b.gt 6f
    str x1, [x3, #40]
    ret
5:  cmp x4, #6
    b.ne 7f
    ldr x0, [x3, #40]
7:  ret
6:  mov x0, #1
    cmp x4, #8
    b.eq 7b
    mov x0, #2
    cmp x4, #10
    b.ne 7b
    ldr x8, [x1, #8]
    ldr x0, [x1, #16]
    ldp x2, x3, [x1, #32]
    ldp x4, x5, [x1, #48]
    ldr x1, [x1, #24]
    svc #0
    ret
2:  ldr x4, [x3]
    cmp x4, x3
    b.eq 8f
    str x28, [x3, #16]
    str x29, [x3, #24]
    str x30, [x3, #32]
    adrp x5, sdev_hdepth
    ldr x6, [x5, :lo12:sdev_hdepth]
    str x6, [x3, #48]
    adrp x7, sdev_handlers
    add x7, x7, :lo12:sdev_handlers
    ldr x8, [x3, #64]
    add x6, x6, x6, lsl #1
1:  cbz x6, 9f
    ldr x10, [x7], #8
    str x10, [x8], #8
    sub x6, x6, #1
    b 1b
8:  mov x0, #0
    ret
3:  ldr x4, [x3]
    ldr x5, [x3, #8]
    str x4, [x5]
    str x5, [x4, #8]
    adrp x5, sdev_task_free
    ldr x6, [x5, :lo12:sdev_task_free]
    str x6, [x3, #56]
    str x3, [x5, :lo12:sdev_task_free]
9:  str x4, [x2, :lo12:sdev_task_now]
    ldr x28, [x4, #16]
    ldr x29, [x4, #24]
    ldr x30, [x4, #32]
    ldr x6, [x4, #48]
    adrp x5, sdev_hdepth
    str x6, [x5, :lo12:sdev_hdepth]
    adrp x7, sdev_handlers
    add x7, x7, :lo12:sdev_handlers
    ldr x8, [x4, #72]
    adrp x10, sdev_stack_low
    str x8, [x10, :lo12:sdev_stack_low]
    ldr x8, [x4, #64]
    add x6, x6, x6, lsl #1
1:  cbz x6, 8b
    ldr x10, [x8], #8
    str x10, [x7], #8
    sub x6, x6, #1
    b 1b
4:  mov x10, x1
    mov x11, x3
    adrp x12, sdev_task_free
    ldr x5, [x12, :lo12:sdev_task_free]
    cbz x5, 1f
    ldr x6, [x5, #56]
    str x6, [x12, :lo12:sdev_task_free]
    b 2f
1:  mov x8, #222
    mov x0, #0
    mov x1, #0x2000000
    mov x2, #3
    mov x3, #0x4022
    mov x4, #-1
    mov x5, #0
    svc #0
    cmn x0, #4095
    b.hs 8b
    mov x5, #0x1fff800
    add x5, x0, x5
    str x0, [x5, #64]
    add x6, x0, #0x100, lsl #12
    str x6, [x5, #72]
2:  str x10, [x5, #-8]
    sub x6, x5, #8
    str x6, [x5, #16]
    str xzr, [x5, #24]
    adr x6, 3f
    str x6, [x5, #32]
    str xzr, [x5, #40]
    str xzr, [x5, #48]
    ldr x6, [x11, #8]
    str x5, [x6]
    str x6, [x5, #8]
    str x11, [x5]
    str x5, [x11, #8]
    mov x0, #1
    ret
3:  ldr x13, [x28], #8
    ldr x9, [x13]
    blr x9
    mov x0, #2
    b sdev_task
    .bss
    .balign 8
    .globl sdev_fscratch
sdev_fscratch:
    .space 2048
    .globl sdev_fmath
sdev_fmath:
    .space 1088
    .text

#NO_APP
	.align	2
	.p2align 4,,11
	.type	dexp.part.0, %function
dexp.part.0:
.LFB96:
	.cfi_startproc
	adrp	x0, .LC0
	ldr	d1, [x0, #:lo12:.LC0]
	fmul	d1, d0, d1
	fcmpe	d1, #0.0
	bmi	.L10
	fmov	d2, 5.0e-1
	fadd	d1, d1, d2
	fcvtzs	x1, d1
.L4:
	adrp	x0, .LC1
	scvtf	d1, x1
	fmov	d2, 1.0e+0
	ldr	d5, [x0, #:lo12:.LC1]
	adrp	x0, .LC2
	fmov	d3, d2
	ldr	d4, [x0, #:lo12:.LC2]
	mov	w0, 1
	fmsub	d0, d1, d5, d0
	fmsub	d0, d1, d4, d0
	.p2align 3,,7
.L5:
	scvtf	d1, w0
	add	w0, w0, 1
	fdiv	d1, d0, d1
	fmul	d3, d3, d1
	fadd	d2, d2, d3
	cmp	w0, 22
	bne	.L5
	cmp	x1, 1000
	ble	.L6
	mov	x0, 9214364837600034816
	fmov	d0, x0
	.p2align 3,,7
.L7:
	sub	x1, x1, #1023
	fmul	d2, d2, d0
	cmp	x1, 1000
	bgt	.L7
.L8:
	add	x1, x1, 1023
	fmov	d0, x1
	shl	d0, d0, 52
	fmul	d0, d2, d0
	ret
.L6:
	cmn	x1, #1000
	bge	.L8
	mov	x0, 4503599627370496
	fmov	d0, x0
	.p2align 3,,7
.L9:
	add	x1, x1, 1022
	fmul	d2, d2, d0
	cmn	x1, #1000
	blt	.L9
	add	x1, x1, 1023
	fmov	d0, x1
	shl	d0, d0, 52
	fmul	d0, d2, d0
	ret
	.p2align 2,,3
.L10:
	fmov	d2, 5.0e-1
	fsub	d1, d1, d2
	fcvtzs	x1, d1
	b	.L4
	.cfi_endproc
.LFE96:
	.size	dexp.part.0, .-dexp.part.0
	.align	2
	.p2align 4,,11
	.type	dlog.part.0, %function
dlog.part.0:
.LFB97:
	.cfi_startproc
	fmov	x0, d0
	ubfx	x1, x0, 52, 11
	cbnz	x1, .L18
	mov	x0, 4850376798678024192
	fmov	d1, x0
	fmul	d0, d0, d1
	fmov	x0, d0
	ubfx	x1, x0, 52, 11
	sub	x1, x1, #54
.L18:
	adrp	x2, .LC3
	and	x0, x0, 4503599627370495
	orr	x0, x0, 4607182418800017408
	fmov	d0, x0
	ldr	d1, [x2, #:lo12:.LC3]
	fcmpe	d0, d1
	bgt	.L19
	sub	x1, x1, #1023
.L20:
	fmov	d3, 1.0e+0
	movi	d2, #0
	mov	w0, 1
	fsub	d1, d0, d3
	fadd	d0, d0, d3
	fdiv	d1, d1, d0
	fmul	d3, d1, d1
	.p2align 3,,7
.L21:
	scvtf	d0, w0
	add	w0, w0, 2
	fdiv	d0, d1, d0
	fmul	d1, d1, d3
	fadd	d2, d2, d0
	cmp	w0, 61
	bne	.L21
	adrp	x0, .LC1
	scvtf	d1, x1
	fmov	d4, 2.0e+0
	ldr	d0, [x0, #:lo12:.LC1]
	adrp	x0, .LC2
	ldr	d3, [x0, #:lo12:.LC2]
	fmul	d0, d1, d0
	fmadd	d0, d2, d4, d0
	fmadd	d0, d1, d3, d0
	ret
	.p2align 2,,3
.L19:
	fmov	d1, 5.0e-1
	sub	x1, x1, #1022
	fmul	d0, d0, d1
	b	.L20
	.cfi_endproc
.LFE97:
	.size	dlog.part.0, .-dlog.part.0
	.align	2
	.p2align 4,,11
	.type	dcos, %function
dcos:
.LFB52:
	.cfi_startproc
	adrp	x0, .LC4
	ldr	d1, [x0, #:lo12:.LC4]
	fmul	d1, d0, d1
	fcmpe	d1, #0.0
	bmi	.L35
	fmov	d2, 5.0e-1
	fadd	d1, d1, d2
	fcvtzs	x0, d1
.L26:
	adrp	x1, .LC5
	scvtf	d2, x0
	and	x0, x0, 3
	ldr	d1, [x1, #:lo12:.LC5]
	adrp	x1, .LC6
	ldr	d4, [x1, #:lo12:.LC6]
	adrp	x1, .LC7
	fmsub	d1, d2, d1, d0
	ldr	d3, [x1, #:lo12:.LC7]
	fmsub	d1, d2, d4, d1
	fmsub	d1, d2, d3, d1
	fnmul	d2, d1, d1
	cmp	x0, 1
	beq	.L32
	cmp	x0, 2
	beq	.L33
	cbnz	x0, .L34
	fmov	d0, 1.0e+0
	mov	w2, 1
	mov	w0, w2
	fmov	d3, d0
	.p2align 3,,7
.L30:
	mul	w1, w2, w0
	add	w0, w0, 1
	add	w2, w2, 2
	lsl	w1, w1, 1
	scvtf	d1, w1
	fdiv	d1, d2, d1
	fmul	d3, d3, d1
	fadd	d0, d0, d3
	cmp	w0, 12
	bne	.L30
	ret
	.p2align 2,,3
.L33:
	fmov	d0, 1.0e+0
	mov	w2, 1
	mov	w0, w2
	fmov	d3, d0
	.p2align 3,,7
.L28:
	mul	w1, w2, w0
	add	w0, w0, 1
	add	w2, w2, 2
	lsl	w1, w1, 1
	scvtf	d1, w1
	fdiv	d1, d2, d1
	fmul	d3, d3, d1
	fadd	d0, d0, d3
	cmp	w0, 12
	bne	.L28
	fneg	d0, d0
.L42:
	ret
	.p2align 2,,3
.L35:
	fmov	d2, 5.0e-1
	fsub	d1, d1, d2
	fcvtzs	x0, d1
	b	.L26
	.p2align 2,,3
.L34:
	fmov	d0, d1
	mov	w2, 3
	mov	w0, 1
	.p2align 3,,7
.L29:
	mul	w1, w2, w0
	add	w0, w0, 1
	add	w2, w2, 2
	lsl	w1, w1, 1
	scvtf	d3, w1
	fdiv	d3, d2, d3
	fmul	d1, d1, d3
	fadd	d0, d0, d1
	cmp	w0, 12
	bne	.L29
	ret
	.p2align 2,,3
.L32:
	fmov	d0, d1
	mov	w2, 3
	.p2align 3,,7
.L27:
	mul	w1, w2, w0
	add	w0, w0, 1
	add	w2, w2, 2
	lsl	w1, w1, 1
	scvtf	d3, w1
	fdiv	d3, d2, d3
	fmul	d1, d1, d3
	fadd	d0, d0, d1
	cmp	w0, 12
	bne	.L27
	fneg	d0, d0
	b	.L42
	.cfi_endproc
.LFE52:
	.size	dcos, .-dcos
	.align	2
	.p2align 4,,11
	.type	dsin, %function
dsin:
.LFB51:
	.cfi_startproc
	adrp	x0, .LC4
	ldr	d1, [x0, #:lo12:.LC4]
	fmul	d1, d0, d1
	fcmpe	d1, #0.0
	bmi	.L55
	fmov	d2, 5.0e-1
	fadd	d1, d1, d2
	fcvtzs	x0, d1
.L46:
	adrp	x1, .LC5
	scvtf	d2, x0
	and	x0, x0, 3
	ldr	d1, [x1, #:lo12:.LC5]
	adrp	x1, .LC6
	ldr	d4, [x1, #:lo12:.LC6]
	adrp	x1, .LC7
	fmsub	d1, d2, d1, d0
	ldr	d3, [x1, #:lo12:.LC7]
	fmsub	d1, d2, d4, d1
	fmsub	d1, d2, d3, d1
	fnmul	d2, d1, d1
	cmp	x0, 1
	beq	.L52
	cmp	x0, 2
	beq	.L53
	cbnz	x0, .L54
	fmov	d0, d1
	mov	w2, 3
	mov	w0, 1
	.p2align 3,,7
.L50:
	mul	w1, w2, w0
	add	w0, w0, 1
	add	w2, w2, 2
	lsl	w1, w1, 1
	scvtf	d3, w1
	fdiv	d3, d2, d3
	fmul	d1, d1, d3
	fadd	d0, d0, d1
	cmp	w0, 12
	bne	.L50
	ret
	.p2align 2,,3
.L53:
	fmov	d0, d1
	mov	w2, 3
	mov	w0, 1
	.p2align 3,,7
.L48:
	mul	w1, w2, w0
	add	w0, w0, 1
	add	w2, w2, 2
	lsl	w1, w1, 1
	scvtf	d3, w1
	fdiv	d3, d2, d3
	fmul	d1, d1, d3
	fadd	d0, d0, d1
	cmp	w0, 12
	bne	.L48
	fneg	d0, d0
.L62:
	ret
	.p2align 2,,3
.L55:
	fmov	d2, 5.0e-1
	fsub	d1, d1, d2
	fcvtzs	x0, d1
	b	.L46
	.p2align 2,,3
.L54:
	fmov	d0, 1.0e+0
	mov	w2, 1
	mov	w0, w2
	fmov	d3, d0
	.p2align 3,,7
.L49:
	mul	w1, w2, w0
	add	w0, w0, 1
	add	w2, w2, 2
	lsl	w1, w1, 1
	scvtf	d1, w1
	fdiv	d1, d2, d1
	fmul	d3, d3, d1
	fadd	d0, d0, d3
	cmp	w0, 12
	bne	.L49
	fneg	d0, d0
	b	.L62
	.p2align 2,,3
.L52:
	fmov	d0, 1.0e+0
	mov	w2, w0
	fmov	d3, d0
	.p2align 3,,7
.L47:
	mul	w1, w2, w0
	add	w0, w0, 1
	add	w2, w2, 2
	lsl	w1, w1, 1
	scvtf	d1, w1
	fdiv	d1, d2, d1
	fmul	d3, d3, d1
	fadd	d0, d0, d3
	cmp	w0, 12
	bne	.L47
	ret
	.cfi_endproc
.LFE51:
	.size	dsin, .-dsin
	.align	2
	.p2align 4,,11
	.type	write_to, %function
write_to:
.LFB85:
	.cfi_startproc
	mov	x3, x1
	mov	x6, x2
	mov	x1, x0
	mov	x2, x3
	mov	x8, 56
	mov	x0, -100
	mov	x3, 420
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x7, x0
	mov	x0, 0
	tbnz	x7, #63, .L63
	mov	x1, x6
	sxtw	x6, w7
	ldr	x2, [x1], 8
	cmp	x2, 0
	bgt	.L67
	b	.L66
	.p2align 2,,3
.L71:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L66
.L67:
	mov	x0, x6
	mov	x8, 64
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L71
.L66:
	mov	x0, x7
	mov	x8, 57
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x0, 1
.L63:
	ret
	.cfi_endproc
.LFE85:
	.size	write_to, .-write_to
	.align	2
	.p2align 4,,11
	.global	memcpy
	.type	memcpy, %function
memcpy:
.LFB1:
	.cfi_startproc
	cbz	x2, .L73
	mov	x3, 0
	.p2align 3,,7
.L74:
	ldrb	w4, [x1, x3]
	strb	w4, [x0, x3]
	add	x3, x3, 1
	cmp	x3, x2
	bne	.L74
.L73:
	ret
	.cfi_endproc
.LFE1:
	.size	memcpy, .-memcpy
	.align	2
	.p2align 4,,11
	.global	memset
	.type	memset, %function
memset:
.LFB2:
	.cfi_startproc
	add	x4, x0, x2
	and	w1, w1, 255
	mov	x3, x0
	cbz	x2, .L85
	.p2align 3,,7
.L81:
	strb	w1, [x3], 1
	cmp	x4, x3
	bne	.L81
.L85:
	ret
	.cfi_endproc
.LFE2:
	.size	memset, .-memset
	.align	2
	.p2align 4,,11
	.global	sdev_alloc
	.type	sdev_alloc, %function
sdev_alloc:
.LFB5:
	.cfi_startproc
	cbz	x0, .L90
	add	x0, x0, 7
	and	x1, x0, -8
	mov	x10, x1
.L87:
	adrp	x9, .LANCHOR0
	add	x11, x9, :lo12:.LANCHOR0
	ldr	x7, [x9, #:lo12:.LANCHOR0]
	ldr	x2, [x11, 8]
	add	x0, x7, x10
	cmp	x0, x2
	bls	.L88
	mov	x0, 268435456
	cmp	x1, x0
	csel	x6, x1, x0, ge
	mov	x8, 222
	mov	x1, x6
	mov	x0, 0
	mov	x2, 3
	mov	x3, 16418
	mov	x4, -1
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x7, x0
	cmn	x0, #4095
	bcs	.L91
.L89:
	adrp	x3, sdev_heap_low
	ldr	x4, [x3, #:lo12:sdev_heap_low]
	cmp	x7, x4
	bcs	.Lheap_low_ok
	str	x7, [x3, #:lo12:sdev_heap_low]
.Lheap_low_ok:
	add	x0, x7, x10
	add	x1, x6, x7
	adrp	x3, sdev_heap_high
	ldr	x4, [x3, #:lo12:sdev_heap_high]
	cmp	x1, x4
	bls	.Lheap_high_ok
	str	x1, [x3, #:lo12:sdev_heap_high]
.Lheap_high_ok:
	str	x1, [x11, 8]
.L88:
	str	x0, [x9, #:lo12:.LANCHOR0]
	mov	x0, x7
	ret
	.p2align 2,,3
.L90:
	mov	x10, 8
	mov	x1, x10
	b	.L87
	.p2align 2,,3
.L91:
	mov	x8, 93
	mov	x0, 1
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	b	.L89
	.cfi_endproc
.LFE5:
	.size	sdev_alloc, .-sdev_alloc
	.align	2
	.p2align 4,,11
	.type	tome_column, %function
tome_column:
.LFB31:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x13, x0
	mov	w12, w1
	mov	x29, sp
	ldr	x0, [x0]
	add	x0, x0, 1
	lsl	x0, x0, 3
	bl	sdev_alloc
	ldr	x3, [x13]
	str	x3, [x0]
	cmp	x3, 0
	ble	.L92
	sbfiz	x2, x12, 3, 32
	mov	x1, 0
	.p2align 3,,7
.L94:
	ldr	x3, [x13, 24]
	add	x1, x1, 1
	ldr	x3, [x3, x2]
	str	x3, [x0, x1, lsl 3]
	add	x2, x2, 16
	ldr	x3, [x13]
	cmp	x1, x3
	blt	.L94
.L92:
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE31:
	.size	tome_column, .-tome_column
	.align	2
	.p2align 4,,11
	.type	read_fd_all, %function
read_fd_all:
.LFB80:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x12, x1
	sxtw	x13, w0
	mov	x29, sp
	add	x0, x1, 8
	bl	sdev_alloc
	mov	x6, 0
	mov	x7, x0
	cmp	x12, 0
	bgt	.L101
	b	.L100
	.p2align 2,,3
.L105:
	add	x6, x6, x0
	cmp	x12, x6
	ble	.L100
.L101:
	add	x1, x6, 8
	mov	x0, x13
	add	x1, x7, x1
	sub	x2, x12, x6
	mov	x8, 63
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	cmp	x0, 0
	bgt	.L105
.L100:
	str	x6, [x7]
	mov	x0, x7
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE80:
	.size	read_fd_all, .-read_fd_all
	.align	2
	.p2align 4,,11
	.type	read_regular, %function
read_regular:
.LFB83:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x1, x0
	mov	x8, 56
	mov	x29, sp
	mov	x0, -100
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	tbnz	x0, #63, .L111
	mov	x14, x0
	mov	x8, 62
	mov	x1, 0
	mov	x2, 2
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x6, x0
	mov	x0, x14
	tbnz	x6, #63, .L112
	mov	x2, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x1, x6
	mov	w0, w14
	bl	read_fd_all
	mov	x6, x0
	mov	x8, 57
	mov	x0, x14
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x0, x6
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L112:
	.cfi_restore_state
	mov	x8, 57
	mov	x2, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
.L111:
	mov	x0, 8
	bl	sdev_alloc
	str	xzr, [x0]
	mov	x6, x0
	mov	x0, x6
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE83:
	.size	read_regular, .-read_regular
	.section	.rodata.str1.8,"aMS",@progbits,1
	.align	3
.LC8:
	.string	"\n"
	.text
	.align	2
	.p2align 4,,11
	.global	sdev_say_str
	.type	sdev_say_str, %function
sdev_say_str:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
.LFB7:
	.cfi_startproc
	mov	x1, x0
	cbz	x0, .L114
	ldr	x2, [x1], 8
	cmp	x2, 0
	bgt	.L115
	b	.L114
	.p2align 2,,3
.L123:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L114
.L115:
	mov	x8, 64
	mov	x0, 1
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L123
.L114:
	adrp	x1, .LC8
	mov	x2, 1
	add	x1, x1, :lo12:.LC8
	b	.L117
	.p2align 2,,3
.L124:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L113
.L117:
	mov	x8, 64
	mov	x0, 1
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L124
.L113:
	ret
	.cfi_endproc
.LFE7:
	.size	sdev_say_str, .-sdev_say_str
	.align	2
	.p2align 4,,11
	.global	sdev_say_err
	.type	sdev_say_err, %function
sdev_say_err:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
.LFB8:
	.cfi_startproc
	mov	x1, x0
	cbz	x0, .L126
	ldr	x2, [x1], 8
	cmp	x2, 0
	bgt	.L127
	b	.L126
	.p2align 2,,3
.L135:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L126
.L127:
	mov	x8, 64
	mov	x0, 2
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L135
.L126:
	adrp	x1, .LC8
	mov	x2, 1
	add	x1, x1, :lo12:.LC8
	b	.L129
	.p2align 2,,3
.L136:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L125
.L129:
	mov	x8, 64
	mov	x0, 2
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L136
.L125:
	ret
	.cfi_endproc
.LFE8:
	.size	sdev_say_err, .-sdev_say_err
	.align	2
	.p2align 4,,11
	.global	sdev_say_int
	.type	sdev_say_int, %function
sdev_say_int:
.LFB10:
	.cfi_startproc
	sub	sp, sp, #32
	.cfi_def_cfa_offset 32
	cmp	x0, 0
	mov	x6, -3689348814741910324
	add	x1, sp, 31
	csneg	x4, x0, x0, ge
	mov	w2, 10
	movk	x6, 0xcccd, lsl 0
	strb	w2, [sp, 31]
	.p2align 3,,7
.L139:
	umulh	x3, x4, x6
	mov	x5, x4
	mov	x7, x1
	lsr	x3, x3, 3
	add	x2, x3, x3, lsl 2
	sub	x2, x4, x2, lsl 1
	mov	x4, x3
	add	w2, w2, 48
	strb	w2, [x1, -1]!
	cmp	x5, 9
	bhi	.L139
	tbz	x0, #63, .L140
	mov	w0, 45
	strb	w0, [x1, -1]
	sub	x1, x7, #2
.L140:
	add	x0, sp, 32
	sub	x2, x0, x1
	cmp	x2, 0
	bgt	.L141
	b	.L137
	.p2align 2,,3
.L147:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L137
.L141:
	mov	x8, 64
	mov	x0, 1
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L147
.L137:
	add	sp, sp, 32
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE10:
	.size	sdev_say_int, .-sdev_say_int
	.align	2
	.p2align 4,,11
	.global	sdev_empty
	.type	sdev_empty, %function
sdev_empty:
.LFB11:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x0, 8
	mov	x29, sp
	bl	sdev_alloc
	str	xzr, [x0]
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE11:
	.size	sdev_empty, .-sdev_empty
	.align	2
	.p2align 4,,11
	.global	sdev_concat
	.type	sdev_concat, %function
sdev_concat:
	mov	x16, x30
	bl	text_x0
	bl	text_x1
	mov	x30, x16
.LFB13:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x13, x1
	mov	x29, sp
	cbz	x0, .L151
	mov	x12, x0
	ldr	x0, [x0]
	add	x0, x0, 8
	cbz	x1, .L160
	ldr	x1, [x1]
	add	x0, x0, x1
.L152:
	bl	sdev_alloc
	ldr	x1, [x12]
	ldr	x2, [x13]
	add	x1, x1, x2
	str	x1, [x0]
	ldr	x1, [x12]
	cmp	x1, 0
	ble	.L157
	add	x4, x12, 8
	add	x1, x0, 8
	mov	x2, 0
	.p2align 3,,7
.L154:
	ldrb	w3, [x4, x2]
	strb	w3, [x1, x2]
	add	x2, x2, 1
	ldr	x3, [x12]
	cmp	x3, x2
	bgt	.L154
.L157:
	mov	x1, x13
	mov	x2, 0
	ldr	x3, [x1], 8
	cmp	x3, 0
	ble	.L150
	.p2align 3,,7
.L155:
	ldr	x5, [x12]
	add	x3, x0, x2
	ldrb	w4, [x1, x2]
	add	x2, x2, 1
	add	x3, x3, x5
	strb	w4, [x3, 8]
	ldr	x3, [x13]
	cmp	x3, x2
	bgt	.L155
.L150:
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L151:
	.cfi_restore_state
	cbnz	x1, .L158
	adrp	x12, .LANCHOR1
	add	x12, x12, :lo12:.LANCHOR1
	mov	x0, 8
	mov	x13, x12
	bl	sdev_alloc
	str	xzr, [x0]
	b	.L157
	.p2align 2,,3
.L158:
	ldr	x0, [x13]
	adrp	x12, .LANCHOR1
	add	x12, x12, :lo12:.LANCHOR1
	add	x0, x0, 8
	bl	sdev_alloc
	ldr	x1, [x13]
	str	x1, [x0]
	b	.L157
	.p2align 2,,3
.L160:
	adrp	x13, .LANCHOR1
	add	x13, x13, :lo12:.LANCHOR1
	b	.L152
	.cfi_endproc
.LFE13:
	.size	sdev_concat, .-sdev_concat
	.align	2
	.p2align 4,,11
	.global	sdev_chr
	.type	sdev_chr, %function
sdev_chr:
.LFB14:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x12, x0
	mov	x0, 9
	mov	x29, sp
	bl	sdev_alloc
	strb	w12, [x0, 8]
	mov	x2, 1
	str	x2, [x0]
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE14:
	.size	sdev_chr, .-sdev_chr
	.align	2
	.p2align 4,,11
	.global	sdev_str_int
	.type	sdev_str_int, %function
sdev_str_int:
.LFB15:
	.cfi_startproc
	stp	x29, x30, [sp, -48]!
	.cfi_def_cfa_offset 48
	.cfi_offset 29, -48
	.cfi_offset 30, -40
	cmp	x0, 0
	mov	x5, -3689348814741910324
	add	x12, sp, 48
	csneg	x3, x0, x0, ge
	movk	x5, 0xcccd, lsl 0
	mov	x29, sp
	.p2align 3,,7
.L170:
	umulh	x2, x3, x5
	mov	x4, x3
	mov	x6, x12
	lsr	x2, x2, 3
	add	x1, x2, x2, lsl 2
	sub	x1, x3, x1, lsl 1
	mov	x3, x2
	add	w1, w1, 48
	strb	w1, [x12, -1]!
	cmp	x4, 9
	bhi	.L170
	tbz	x0, #63, .L171
	mov	w0, 45
	strb	w0, [x12, -1]
	sub	x12, x6, #2
.L171:
	add	x0, sp, 48
	sub	x13, x0, x12
	add	x0, x13, 8
	bl	sdev_alloc
	mov	x3, x0
	mov	x1, 0
	str	x13, [x3], 8
	cmp	x13, 0
	ble	.L168
	.p2align 3,,7
.L172:
	ldrb	w2, [x12, x1]
	strb	w2, [x3, x1]
	add	x1, x1, 1
	cmp	x13, x1
	bne	.L172
.L168:
	ldp	x29, x30, [sp], 48
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE15:
	.size	sdev_str_int, .-sdev_str_int
	.align	2
	.p2align 4,,11
	.global	sdev_str_eq
	.type	sdev_str_eq, %function
sdev_str_eq:
.LFB16:
	.cfi_startproc
	mov	x3, x0
	cbz	x0, .L180
	ldr	x2, [x0]
	cmp	x2, 0
	cset	x0, eq
	cbz	x1, .L179
	ldr	x5, [x1]
	mov	x0, 0
	cmp	x5, x2
	bne	.L179
	cmp	x5, 0
	ble	.L185
	add	x5, x5, 8
	mov	x2, 8
	b	.L183
	.p2align 2,,3
.L190:
	cmp	x5, x2
	beq	.L185
.L183:
	ldrb	w4, [x3, x2]
	ldrb	w0, [x1, x2]
	add	x2, x2, 1
	cmp	w4, w0
	beq	.L190
	mov	x0, 0
.L179:
	ret
	.p2align 2,,3
.L180:
	mov	x0, 1
	cbz	x1, .L179
	ldr	x0, [x1]
	cmp	x0, 0
	cset	x0, eq
	ret
	.p2align 2,,3
.L185:
	mov	x0, 1
	ret
	.cfi_endproc
.LFE16:
	.size	sdev_str_eq, .-sdev_str_eq
	.data
	.align	3
	.type	sdev_heap_low, %object
	.size	sdev_heap_low, 8
sdev_heap_low:
	.xword	-1
	.type	sdev_heap_high, %object
	.size	sdev_heap_high, 8
sdev_heap_high:
	.xword	0
	.text
	.align	2
	.p2align 4,,11
	.global	sdev_text_is
	.type	sdev_text_is, %function
sdev_text_is:
	mov	x2, x0
	adrp	x4, sdev_heap_low
	ldr	x4, [x4, #:lo12:sdev_heap_low]
	adrp	x8, sdev_heap_high
	ldr	x8, [x8, #:lo12:sdev_heap_high]
	adrp	x5, __executable_start
	add	x5, x5, :lo12:__executable_start
	adrp	x6, _end
	add	x6, x6, :lo12:_end
	sub	x6, x6, #7
	mov	w7, 2
.Ltext_is_next:
	cbz	x2, .Ltext_is_can
	cmp	x2, x4
	bcs	.Ltext_is_heap
	cmp	x2, x5
	bcc	.Ltext_is_none
	cmp	x2, x6
	bcs	.Ltext_is_none
.Ltext_is_can:
	mov	x2, x1
	subs	w7, w7, #1
	bne	.Ltext_is_next
	b	sdev_str_eq
.Ltext_is_heap:
	cmp	x2, x8
	bcc	.Ltext_is_can
.Ltext_is_none:
	cmp	x0, x1
	cset	x0, eq
	ret
	.size	sdev_text_is, .-sdev_text_is
	.align	2
	.p2align 4,,11
	.global	sdev_as_text
	.type	sdev_as_text, %function
sdev_as_text:
	adrp	x1, sdev_heap_low
	ldr	x1, [x1, #:lo12:sdev_heap_low]
	cmp	x0, x1
	bcc	.Las_text_outside
	adrp	x1, sdev_heap_high
	ldr	x1, [x1, #:lo12:sdev_heap_high]
	cmp	x0, x1
	bcs	.Las_text_number
.Las_text_done:
	ret
.Las_text_outside:
	cbz	x0, .Las_text_empty
	adrp	x1, __executable_start
	add	x1, x1, :lo12:__executable_start
	cmp	x0, x1
	bcc	.Las_text_number
	adrp	x1, sdev_texts_end
	add	x1, x1, :lo12:sdev_texts_end
	sub	x1, x1, #8
	subs	x1, x1, x0
	bcc	.Las_text_number
	ldr	x2, [x0]
	cmp	x2, x1
	bls	.Las_text_done
.Las_text_number:
	ubfx	x1, x0, 52, 11
	sub	x1, x1, #960
	cmp	x1, #128
	bcc	.Las_text_decimal
	b	sdev_str_int
.Las_text_decimal:
	b	sdev_str_float
.Las_text_empty:
	adrp	x0, .LANCHOR1
	add	x0, x0, :lo12:.LANCHOR1
	ret
	.size	sdev_as_text, .-sdev_as_text
	.align	2
	.p2align 4,,11
	.type	text_x0, %function
text_x0:
	adrp	x17, sdev_heap_low
	ldr	x17, [x17, #:lo12:sdev_heap_low]
	cmp	x0, x17
	bcc	.Ltext_x0_own
	adrp	x17, sdev_heap_high
	ldr	x17, [x17, #:lo12:sdev_heap_high]
	cmp	x0, x17
	bcs	.Ltext_x0_spell
	ret
.Ltext_x0_own:
	adrp	x17, __executable_start
	add	x17, x17, :lo12:__executable_start
	cmp	x0, x17
	bcc	.Ltext_x0_spell
	adrp	x17, sdev_texts_end
	add	x17, x17, :lo12:sdev_texts_end
	sub	x17, x17, #8
	subs	x17, x17, x0
	bcc	.Ltext_x0_spell
	ldr	x9, [x0]
	cmp	x9, x17
	bhi	.Ltext_x0_spell
	ret
.Ltext_x0_spell:
	stp	x29, x30, [sp, -160]!
	mov	x29, sp
	stp	x0, x1, [sp, 16]
	stp	x2, x3, [sp, 32]
	stp	x4, x5, [sp, 48]
	stp	x6, x7, [sp, 64]
	stp	x8, x9, [sp, 80]
	stp	x10, x11, [sp, 96]
	stp	x12, x13, [sp, 112]
	stp	x14, x15, [sp, 128]
	str	x16, [sp, 144]
	mov	x0, x0
	bl	sdev_as_text
	str	x0, [sp, 16]
	ldp	x0, x1, [sp, 16]
	ldp	x2, x3, [sp, 32]
	ldp	x4, x5, [sp, 48]
	ldp	x6, x7, [sp, 64]
	ldp	x8, x9, [sp, 80]
	ldp	x10, x11, [sp, 96]
	ldp	x12, x13, [sp, 112]
	ldp	x14, x15, [sp, 128]
	ldr	x16, [sp, 144]
	ldp	x29, x30, [sp], 160
	ret
	.size	text_x0, .-text_x0
	.align	2
	.p2align 4,,11
	.type	text_x1, %function
text_x1:
	adrp	x17, sdev_heap_low
	ldr	x17, [x17, #:lo12:sdev_heap_low]
	cmp	x1, x17
	bcc	.Ltext_x1_own
	adrp	x17, sdev_heap_high
	ldr	x17, [x17, #:lo12:sdev_heap_high]
	cmp	x1, x17
	bcs	.Ltext_x1_spell
	ret
.Ltext_x1_own:
	adrp	x17, __executable_start
	add	x17, x17, :lo12:__executable_start
	cmp	x1, x17
	bcc	.Ltext_x1_spell
	adrp	x17, sdev_texts_end
	add	x17, x17, :lo12:sdev_texts_end
	sub	x17, x17, #8
	subs	x17, x17, x1
	bcc	.Ltext_x1_spell
	ldr	x9, [x1]
	cmp	x9, x17
	bhi	.Ltext_x1_spell
	ret
.Ltext_x1_spell:
	stp	x29, x30, [sp, -160]!
	mov	x29, sp
	stp	x0, x1, [sp, 16]
	stp	x2, x3, [sp, 32]
	stp	x4, x5, [sp, 48]
	stp	x6, x7, [sp, 64]
	stp	x8, x9, [sp, 80]
	stp	x10, x11, [sp, 96]
	stp	x12, x13, [sp, 112]
	stp	x14, x15, [sp, 128]
	str	x16, [sp, 144]
	mov	x0, x1
	bl	sdev_as_text
	str	x0, [sp, 24]
	ldp	x0, x1, [sp, 16]
	ldp	x2, x3, [sp, 32]
	ldp	x4, x5, [sp, 48]
	ldp	x6, x7, [sp, 64]
	ldp	x8, x9, [sp, 80]
	ldp	x10, x11, [sp, 96]
	ldp	x12, x13, [sp, 112]
	ldp	x14, x15, [sp, 128]
	ldr	x16, [sp, 144]
	ldp	x29, x30, [sp], 160
	ret
	.size	text_x1, .-text_x1
	.align	2
	.p2align 4,,11
	.global	sdev_len
	.type	sdev_len, %function
sdev_len:
	adrp	x1, sdev_heap_low
	ldr	x1, [x1, #:lo12:sdev_heap_low]
	cmp	x0, x1
	bcc	.Llen_outside
	adrp	x1, sdev_heap_high
	ldr	x1, [x1, #:lo12:sdev_heap_high]
	cmp	x0, x1
	bcs	.Llen_none
.Llen_read:
	ldr	x0, [x0]
	ret
.Llen_outside:
	stp	x29, x30, [sp, -32]!
	mov	x29, sp
	str	x0, [sp, 16]
	bl	sdev_as_text
	ldr	x1, [sp, 16]
	ldp	x29, x30, [sp], 32
	cmp	x0, x1
	beq	.Llen_read
.Llen_none:
	mov	x0, 0
	ret
	.size	sdev_len, .-sdev_len
	.align	2
	.p2align 4,,11
	.global	sdev_ord
	.type	sdev_ord, %function
sdev_ord:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
	add	x0, x0, x1
	ldrb	w0, [x0, 8]
	ret
	.size	sdev_ord, .-sdev_ord
// sdev_paint by hand: x0 what, x1 job (runtime.s says what they mean).
	.macro	paint_mix		// w11 how much 0-255, w6 the colour, at x2 + 4 * x10
	cbz	w11, 8f
	cmp	w11, 255
	beq	7f
	ldr	w12, [x2, x10, lsl 2]
	mov	w13, 255
	sub	w13, w13, w11
	and	w14, w6, 0xFF00FF
	and	w15, w12, 0xFF00FF
	mul	w14, w14, w11
	madd	w14, w15, w13, w14
	add	w14, w14, w17
	lsr	w15, w14, 8
	and	w15, w15, 0xFF00FF
	add	w14, w14, w15
	lsr	w14, w14, 8
	and	w14, w14, 0xFF00FF
	ubfx	w15, w6, 8, 8
	ubfx	w12, w12, 8, 8
	mul	w15, w15, w11
	madd	w15, w12, w13, w15
	add	w15, w15, 128
	add	w15, w15, w15, lsr 8
	and	w15, w15, 0xFF00
	orr	w14, w14, w15
	orr	w14, w14, 0xFF000000
	str	w14, [x2, x10, lsl 2]
	b	8f
7:	orr	w14, w6, 0xFF000000
	str	w14, [x2, x10, lsl 2]
8:
	.endm
	.macro	paint_part		// w11 = w11 * w7 / 255
	mul	w11, w11, w7
	add	w11, w11, 128
	add	w11, w11, w11, lsr 8
	lsr	w11, w11, 8
	.endm
	.macro	paint_next
	add	x10, x10, 1
	cmp	x10, x4
	blt	2b
	add	x2, x2, x3
	add	x8, x8, x9
	subs	x5, x5, 1
	bne	1b
	b	.Lpaint_none
	.endm
	.align	2
	.p2align 4,,11
	.global	sdev_paint
	.type	sdev_paint, %function
sdev_paint:
	ldp	x4, x5, [x1, 32]
	cmp	x4, 0
	ble	.Lpaint_none
	cmp	x5, 0
	ble	.Lpaint_none
	mov	w17, 0x80
	movk	w17, 0x80, lsl 16
	ldp	x2, x10, [x1, 8]
	ldr	x3, [x1, 24]
	cmp	x0, 6
	beq	1f
	lsl	x10, x10, 2
	lsl	x3, x3, 2
1:	add	x2, x2, x10
	add	x2, x2, 8
	ldr	w6, [x1, 48]
	ldr	w7, [x1, 56]
	and	w7, w7, 255
	ldp	x8, x10, [x1, 64]
	ldr	x9, [x1, 80]
	mov	x11, 2
	cmp	x0, 2
	csel	x11, xzr, x11, eq
	mov	x12, 3
	cmp	x0, 5
	csel	x11, x12, x11, ge
	lsl	x10, x10, x11
	lsl	x9, x9, x11
	add	x8, x8, x10
	add	x8, x8, 8
	cmp	x0, 2
	beq	.Lpaint_mask
	cmp	x0, 3
	beq	.Lpaint_over
	cmp	x0, 4
	beq	.Lpaint_copy
	cmp	x0, 5
	beq	.Lpaint_sums
	cmp	x0, 6
	beq	.Lpaint_bytes
1:	mov	x10, 0
2:	mov	w11, w7
	paint_mix
	paint_next
.Lpaint_mask:
1:	mov	x10, 0
2:	ldrb	w11, [x8, x10]
	cbz	w11, 8f
	paint_part
	paint_mix
	paint_next
.Lpaint_over:
1:	mov	x10, 0
2:	ldr	w6, [x8, x10, lsl 2]
	lsr	w11, w6, 24
	paint_part
	paint_mix
	paint_next
.Lpaint_copy:
1:	mov	x10, 0
2:	ldr	w6, [x8, x10, lsl 2]
	str	w6, [x2, x10, lsl 2]
	paint_next
	.macro	paint_sum
	ldr	x11, [x8, x10, lsl 3]
	str	xzr, [x8, x10, lsl 3]
	add	w16, w16, w11
	cmp	w16, 0
	cneg	w11, w16, lt
	lsr	w11, w11, 9
	mov	w12, 255
	cmp	w11, w12
	csel	w11, w12, w11, hi
	.endm
.Lpaint_sums:
1:	mov	x10, 0
	mov	w16, 0
2:	paint_sum
	paint_part
	paint_mix
	paint_next
.Lpaint_bytes:
1:	mov	x10, 0
	mov	w16, 0
2:	paint_sum
	strb	w11, [x2, x10]
	paint_next
.Lpaint_none:
	mov	x0, 0
	ret
	.size	sdev_paint, .-sdev_paint
// sdev_lanes by hand: x0 what, x1 job. Two decimals at a time, eight in a round, in the order
// runtime.s describes. Whole numbers: + and - two at a time, the rest one by one.
	.align	2
	.p2align 4,,11
	.global	sdev_lanes
	.type	sdev_lanes, %function
sdev_lanes:
	ldr	x2, [x1, 8]
	ldp	x3, x8, [x1, 16]
	add	x3, x3, x8, lsl 3
	add	x3, x3, 8
	ldp	x4, x8, [x1, 32]
	add	x4, x4, x8, lsl 3
	add	x4, x4, 8
	ldp	x5, x8, [x1, 48]
	add	x5, x5, x8, lsl 3
	add	x5, x5, 8
	ldr	x6, [x1, 64]
	cbz	x6, 1f
	ldr	x6, [x6, 8]
	dup	v16.2d, x6
1:	and	x0, x0, 63
	adrp	x7, .Llanes_table
	add	x7, x7, #:lo12:.Llanes_table
	ldrsw	x8, [x7, x0, lsl 2]
	add	x7, x7, x8
	bic	x8, x2, 7
	br	x7
.Llanes_ok:
	mov	x0, 0
.Llanes_none:
	ret

// v0-v3 are a, v4-v7 are b (or k everywhere); \how makes the answer in v0-v3
	.macro	lanes_loop name, b, load_b, how:vararg
.Llanes_\name:
	cbz	x8, 2f
1:	ldp	q0, q1, [x4], 32
	ldp	q2, q3, [x4], 32
	.if	\load_b
	ldp	q4, q5, [x5], 32
	ldp	q6, q7, [x5], 32
	.endif
	.irp	i, 0, 1, 2, 3
	lanes_\name	\i
	.endr
	stp	q0, q1, [x3], 32
	stp	q2, q3, [x3], 32
	subs	x8, x8, 8
	bne	1b
2:	ands	x2, x2, 7
	beq	.Llanes_ok
3:	ldr	d0, [x4], 8
	.if	\load_b
	ldr	d4, [x5], 8
	.endif
	lanes_\name	0
	str	d0, [x3], 8
	subs	x2, x2, 1
	bne	3b
	b	.Llanes_ok
	.endm
	.macro	lanes_b op, i
	.ifc	\i, 0
	\op	v0.2d, v0.2d, v4.2d
	.endif
	.ifc	\i, 1
	\op	v1.2d, v1.2d, v5.2d
	.endif
	.ifc	\i, 2
	\op	v2.2d, v2.2d, v6.2d
	.endif
	.ifc	\i, 3
	\op	v3.2d, v3.2d, v7.2d
	.endif
	.endm
	.macro	lanes_plus i
	lanes_b	fadd, \i
	.endm
	.macro	lanes_minus i
	lanes_b	fsub, \i
	.endm
	.macro	lanes_times i
	lanes_b	fmul, \i
	.endm
	.macro	lanes_over i
	lanes_b	fdiv, \i
	.endm
	.macro	lanes_iplus i
	lanes_b	add, \i
	.endm
	.macro	lanes_iminus i
	lanes_b	sub, \i
	.endm
// a where a < b (or a > b), otherwise b
	.macro	lanes_pick x, y, low
	.if	\low
	fcmgt	v17.2d, \y\().2d, \x\().2d
	.else
	fcmgt	v17.2d, \x\().2d, \y\().2d
	.endif
	bif	\x\().16b, \y\().16b, v17.16b
	.endm
	.macro	lanes_picks i, low
	.ifc	\i, 0
	lanes_pick v0, v4, \low
	.endif
	.ifc	\i, 1
	lanes_pick v1, v5, \low
	.endif
	.ifc	\i, 2
	lanes_pick v2, v6, \low
	.endif
	.ifc	\i, 3
	lanes_pick v3, v7, \low
	.endif
	.endm
	.macro	lanes_lower i
	lanes_picks \i, 1
	.endm
	.macro	lanes_higher i
	lanes_picks \i, 0
	.endm
	.macro	lanes_plus_k i
	fadd	v\i\().2d, v\i\().2d, v16.2d
	.endm
	.macro	lanes_times_k i
	fmul	v\i\().2d, v\i\().2d, v16.2d
	.endm
	.macro	lanes_iplus_k i
	add	v\i\().2d, v\i\().2d, v16.2d
	.endm
	.macro	lanes_scaled i, y
	fmul	\y\().2d, \y\().2d, v16.2d
	fadd	v\i\().2d, v\i\().2d, \y\().2d
	.endm
	.macro	lanes_plus_times i
	.ifc	\i, 0
	lanes_scaled 0, v4
	.endif
	.ifc	\i, 1
	lanes_scaled 1, v5
	.endif
	.ifc	\i, 2
	lanes_scaled 2, v6
	.endif
	.ifc	\i, 3
	lanes_scaled 3, v7
	.endif
	.endm
	.irp	name, plus, minus, times, over, lower, higher, plus_times, iplus, iminus
	lanes_loop \name, b, 1
	.endr
	.irp	name, plus_k, times_k, iplus_k
	lanes_loop \name, k, 0
	.endr

.Llanes_fill:
	cbz	x2, .Llanes_ok
1:	str	d16, [x3], 8
	subs	x2, x2, 1
	bne	1b
	b	.Llanes_ok

	.macro	lanes_sum name, op, one, dot
.Llanes_\name:
	movi	v0.2d, 0
	movi	v1.2d, 0
	movi	v2.2d, 0
	movi	v3.2d, 0
	cbz	x8, 2f
1:	ldp	q18, q19, [x4], 32
	ldp	q20, q21, [x4], 32
	.if	\dot
	ldp	q4, q5, [x5], 32
	ldp	q6, q7, [x5], 32
	fmul	v18.2d, v18.2d, v4.2d
	fmul	v19.2d, v19.2d, v5.2d
	fmul	v20.2d, v20.2d, v6.2d
	fmul	v21.2d, v21.2d, v7.2d
	.endif
	\op	v0.2d, v0.2d, v18.2d
	\op	v1.2d, v1.2d, v19.2d
	\op	v2.2d, v2.2d, v20.2d
	\op	v3.2d, v3.2d, v21.2d
	subs	x8, x8, 8
	bne	1b
2:	\op	v0.2d, v0.2d, v2.2d
	\op	v1.2d, v1.2d, v3.2d
	\op	v0.2d, v0.2d, v1.2d
	dup	d1, v0.d[1]
	\one	d0, d0, d1
	ands	x2, x2, 7
	beq	4f
3:	ldr	d18, [x4], 8
	.if	\dot
	ldr	d4, [x5], 8
	fmul	d18, d18, d4
	.endif
	\one	d0, d0, d18
	subs	x2, x2, 1
	bne	3b
4:	str	d0, [x3]
	b	.Llanes_ok
	.endm
	lanes_sum sum, fadd, fadd, 0
	lanes_sum dot, fadd, fadd, 1
	lanes_sum isum, add, add, 0

	.macro	lanes_most name, low
.Llanes_\name:
	cbz	x8, 5f
	ldp	q0, q1, [x4], 32
	ldp	q2, q3, [x4], 32
	subs	x8, x8, 8
	beq	2f
1:	ldp	q18, q19, [x4], 32
	ldp	q20, q21, [x4], 32
	lanes_pick v18, v0, \low
	lanes_pick v19, v1, \low
	lanes_pick v20, v2, \low
	lanes_pick v21, v3, \low
	mov	v0.16b, v18.16b
	mov	v1.16b, v19.16b
	mov	v2.16b, v20.16b
	mov	v3.16b, v21.16b
	subs	x8, x8, 8
	bne	1b
2:	lanes_pick v0, v2, \low
	lanes_pick v1, v3, \low
	lanes_pick v0, v1, \low
	dup	d1, v0.d[1]
	lanes_pick v0, v1, \low
	and	x2, x2, 7
3:	cbz	x2, 4f
	ldr	d18, [x4], 8
	lanes_pick v18, v0, \low
	mov	v0.16b, v18.16b
	sub	x2, x2, 1
	b	3b
4:	str	d0, [x3]
	b	.Llanes_ok
5:	ldr	d0, [x4], 8
	sub	x2, x2, 1
	b	3b
	.endm
	lanes_most lowest, 1
	lanes_most highest, 0

// whole numbers one by one: x7 is a, x8 is b or k
	.macro	lanes_whole name, load_b, how:vararg
.Llanes_\name:
	mov	x8, x6
	cbz	x2, .Llanes_ok
1:	ldr	x7, [x4], 8
	.if	\load_b
	ldr	x8, [x5], 8
	.endif
	\how
	str	x7, [x3], 8
	subs	x2, x2, 1
	bne	1b
	b	.Llanes_ok
	.endm
	.macro	lanes_cond cond
	cmp	x7, x8
	csel	x7, x7, x8, \cond
	.endm
	lanes_whole itimes, 1, mul x7, x7, x8
	lanes_whole itimes_k, 0, mul x7, x7, x8
	lanes_whole iover, 1, sdiv x7, x7, x8
	lanes_whole ilower, 1, lanes_cond lt
	lanes_whole ihigher, 1, lanes_cond gt
	lanes_whole iplus_times, 1, madd x7, x8, x6, x7
.Llanes_idot:
	mov	x8, 0
	cbz	x2, 2f
1:	ldr	x7, [x4], 8
	ldr	x6, [x5], 8
	madd	x8, x7, x6, x8
	subs	x2, x2, 1
	bne	1b
2:	str	x8, [x3]
	b	.Llanes_ok
	.macro	lanes_imost name, cond
.Llanes_\name:
	ldr	x8, [x4], 8
1:	subs	x2, x2, 1
	beq	2f
	ldr	x7, [x4], 8
	cmp	x7, x8
	csel	x8, x7, x8, \cond
	b	1b
2:	str	x8, [x3]
	b	.Llanes_ok
	.endm
	lanes_imost ilowest, lt
	lanes_imost ihighest, gt
	.size	sdev_lanes, .-sdev_lanes
	.section	.rodata
	.align	2
.Llanes_table:
	.irp	to, none, plus, minus, times, over, lower, higher, plus_k, times_k, plus_times, fill, none, none, none, none, none, sum, dot, lowest, highest, none, none, none, none, none, none, none, none, none, none, none, none, none, iplus, iminus, itimes, iover, ilower, ihigher, iplus_k, itimes_k, iplus_times, fill, none, none, none, none, none, isum, idot, ilowest, ihighest, none, none, none, none, none, none, none, none, none, none, none, none
	.word	.Llanes_\to - .Llanes_table
	.endr
	.text
	.align	2
	.p2align 4,,11
	.type	is_text, %function
// flags: "eq" when x2 is the place of a text; x3 to x5 are lost
is_text:
	cbz	x2, .Lis_text_no
	adrp	x3, sdev_heap_low
	ldr	x3, [x3, #:lo12:sdev_heap_low]
	cmp	x2, x3
	bcc	.Lis_text_own
	adrp	x3, sdev_heap_high
	ldr	x3, [x3, #:lo12:sdev_heap_high]
	cmp	x2, x3
	bcs	.Lis_text_no
.Lis_text_yes:
	cmp	x2, x2
	ret
.Lis_text_own:
	adrp	x3, __executable_start
	add	x3, x3, :lo12:__executable_start
	cmp	x2, x3
	bcc	.Lis_text_no
	adrp	x3, sdev_texts_end
	add	x3, x3, :lo12:sdev_texts_end
	sub	x3, x3, #8
	subs	x3, x3, x2
	bcc	.Lis_text_no
	ldr	x4, [x2]
	cmp	x4, x3
	bls	.Lis_text_yes
.Lis_text_no:
	cmp	x2, #0
	mov	x5, 1
	cmp	x5, 0
	ret
	.size	is_text, .-is_text
	.align	2
	.p2align 4,,11
	.global	sdev_plus
	.type	sdev_plus, %function
sdev_plus:
	stp	x29, x30, [sp, -32]!
	mov	x29, sp
	mov	x2, x0
	bl	is_text
	beq	.Lplus_join
	mov	x2, x1
	bl	is_text
	beq	.Lplus_join
	add	x0, x0, x1
	ldp	x29, x30, [sp], 32
	ret
.Lplus_join:
	stp	x0, x1, [sp, 16]
	cbnz	x0, .Lplus_b
	bl	sdev_str_int
	str	x0, [sp, 16]
.Lplus_b:
	ldr	x0, [sp, 24]
	cbnz	x0, .Lplus_go
	bl	sdev_str_int
	str	x0, [sp, 24]
.Lplus_go:
	ldp	x0, x1, [sp, 16]
	ldp	x29, x30, [sp], 32
	b	sdev_concat
	.size	sdev_plus, .-sdev_plus
	.align	2
	.p2align 4,,11
	.type	is_decimal, %function
// flags: "eq" when x2 is a decimal; x3 to x5 are lost. 0 is none, but -0 is.
is_decimal:
	ubfx	x3, x2, #52, #11
	sub	x3, x3, #1
	cmp	x3, #2046
	bcc	.Lis_decimal_yes
	mov	x3, #0x8000000000000000
	bne	.Lis_decimal_small
	tbz	x2, #63, .Lis_decimal_yes
	mov	x3, #0xFFF0000000000000
	cmp	x2, x3
	beq	.Lis_decimal_yes
	mov	x3, #0xFFF8000000000000
.Lis_decimal_small:
	cmp	x2, x3
	ret
.Lis_decimal_yes:
	cmp	x2, x2
	ret
	.size	is_decimal, .-is_decimal
	.align	2
	.p2align 4,,11
	.global	sdev_to_dec
	.type	sdev_to_dec, %function
sdev_to_dec:
	stp	x29, x30, [sp, -16]!
	mov	x29, sp
	mov	x2, x0
	bl	is_decimal
	beq	.Lto_dec_done
	scvtf	d0, x0
	fmov	x0, d0
.Lto_dec_done:
	ldp	x29, x30, [sp], 16
	ret
	.size	sdev_to_dec, .-sdev_to_dec
	.align	2
	.p2align 4,,11
	.global	sdev_spell
	.type	sdev_spell, %function
sdev_spell:
	stp	x29, x30, [sp, -16]!
	mov	x29, sp
	mov	x2, x0
	bl	is_decimal
	bne	.Lspell_whole
	ldp	x29, x30, [sp], 16
	b	sdev_str_float
.Lspell_whole:
	tbz	x1, #0, .Lspell_number
	bl	is_text
	bne	.Lspell_number
	ldp	x29, x30, [sp], 16
	ret
.Lspell_number:
	ldp	x29, x30, [sp], 16
	b	sdev_str_int
	.size	sdev_spell, .-sdev_spell
	.align	2
	.p2align 4,,11
	.global	sdev_either
	.type	sdev_either, %function
sdev_either:
	cmp	x2, 25
	beq	sdev_total
	stp	x29, x30, [sp, -32]!
	mov	x29, sp
	mov	x6, x2
	mov	x2, x0
	bl	is_decimal
	cset	x7, eq
	mov	x2, x1
	bl	is_decimal
	cset	x8, eq
	orr	x9, x7, x8
	cbnz	x9, .Leither_decimal
	ldp	x29, x30, [sp], 32
	cmp	x6, 14
	beq	sdev_plus
	cmp	x6, 20
	beq	.Leither_same
	bhi	.Leither_whole
	cmp	x6, 16
	bcc	.Leither_minus
	beq	.Leither_times
	cmp	x6, 18
	bcc	.Leither_over
	cmp	x0, x1
	cset	x0, gt
	cset	x1, lt
	cmp	x6, 18
	csel	x0, x1, x0, eq
	ret
.Leither_minus:
	sub	x0, x0, x1
	ret
.Leither_times:
	mul	x0, x0, x1
	ret
.Leither_over:
	sdiv	x0, x0, x1
	ret
.Leither_same:
	cmp	x0, x1
	bne	sdev_text_is
	mov	x0, 1
	ret
.Leither_decimal:
	cmp	x6, 14
	beq	.Leither_texts
	cmp	x6, 20
	bne	.Leither_calc
.Leither_texts:
	mov	x2, x0
	bl	is_text
	beq	.Leither_a
	mov	x2, x1
	bl	is_text
	bne	.Leither_calc
	cmp	x6, 20
	beq	.Leither_none
	str	x1, [sp, 16]
	bl	sdev_str_float
	ldr	x1, [sp, 16]
	ldp	x29, x30, [sp], 32
	b	sdev_concat
.Leither_a:
	cmp	x6, 20
	beq	.Leither_none
	str	x0, [sp, 16]
	mov	x0, x1
	bl	sdev_str_float
	mov	x1, x0
	ldr	x0, [sp, 16]
	ldp	x29, x30, [sp], 32
	b	sdev_concat
.Leither_none:
	mov	x0, 0
	ldp	x29, x30, [sp], 32
	ret
.Leither_calc:
	ldp	x29, x30, [sp], 32
	fmov	d0, x0
	cbnz	x7, .Leither_first
	scvtf	d0, x0
.Leither_first:
	fmov	d1, x1
	cbnz	x8, .Leither_second
	scvtf	d1, x1
.Leither_second:
	cmp	x6, 26
	bcs	.Leither_freach
	cmp	x6, 20
	bhi	.Leither_decimals
	cmp	x6, 15
	bcc	.Leither_fadd
	beq	.Leither_fsub
	cmp	x6, 17
	bcc	.Leither_fmul
	beq	.Leither_fdiv
	fcmp	d0, d1
	cset	x0, eq
	cset	x1, mi
	cset	x2, gt
	cmp	x6, 19
	csel	x0, x1, x0, cc
	csel	x0, x2, x0, eq
	ret
.Leither_freach:
	fcmp	d0, d1
	cset	x0, ge
	cset	x1, ls
	cmp	x6, 26
	csel	x0, x1, x0, eq
	ret
.Leither_fadd:
	fadd	d0, d0, d1
	fmov	x0, d0
	ret
.Leither_fsub:
	fsub	d0, d0, d1
	fmov	x0, d0
	ret
.Leither_fmul:
	fmul	d0, d0, d1
	fmov	x0, d0
	ret
.Leither_fdiv:
	fdiv	d0, d0, d1
	fmov	x0, d0
	ret
.Leither_whole:
	cmp	x6, 26
	bcs	.Leither_reach
	cmp	x6, 22
	bcc	.Leither_left
	beq	.Leither_min
	cmp	x6, 24
	beq	.Leither_abs
	cmp	x0, x1
	csel	x0, x0, x1, gt
	ret
.Leither_min:
	cmp	x0, x1
	csel	x0, x0, x1, lt
	ret
.Leither_abs:
	cmp	x0, 0
	cneg	x0, x0, lt
	ret
.Leither_reach:
	cmp	x0, x1
	cset	x0, ge
	cset	x1, le
	cmp	x6, 26
	csel	x0, x1, x0, eq
	ret
.Leither_left:
	sdiv	x2, x0, x1
	msub	x2, x2, x1, x0
	cmp	x1, 0
	csel	x0, x2, xzr, ne
	ret
	.size	sdev_either, .-sdev_either
	.align	2
	.p2align 4,,11
	.global	sdev_decimals
	.type	sdev_decimals, %function
sdev_decimals:
	fmov	d0, x0
	fmov	d1, x1
	mov	x6, x2
// of d0 and d1, as x6 says
.Leither_decimals:
	cmp	x6, 22
	bcc	.Lfmod
	beq	.Ldecimals_min
	cmp	x6, 24
	beq	.Ldecimals_abs
	fmax	d0, d0, d1
	fmov	x0, d0
	ret
.Ldecimals_min:
	fmin	d0, d0, d1
	fmov	x0, d0
	ret
.Ldecimals_abs:
	fabs	d0, d0
	fmov	x0, d0
	ret
// what is left over, exactly ($fmod in seed.wat)
.Lfmod:
	fmov	x0, d0
	fmov	x1, d1
	and	x5, x0, #0x8000000000000000
	and	x0, x0, #0x7FFFFFFFFFFFFFFF
	and	x1, x1, #0x7FFFFFFFFFFFFFFF
	mov	x2, #0x7FF0000000000000
	cbz	x1, .Lfmod_none
	cmp	x0, x2
	bcs	.Lfmod_none
	cmp	x1, x2
	bhi	.Lfmod_none
	cmp	x0, x1
	bcc	.Lfmod_done
	lsr	x3, x0, 52
	and	x0, x0, #0xFFFFFFFFFFFFF
	cbz	x3, .Lfmod_small_a
	orr	x0, x0, #0x10000000000000
	sub	x3, x3, 1
.Lfmod_small_a:
	add	x3, x3, 1
	clz	x7, x0
	sub	x7, x7, 11
	lsl	x0, x0, x7
	sub	x3, x3, x7
	lsr	x4, x1, 52
	and	x1, x1, #0xFFFFFFFFFFFFF
	cbz	x4, .Lfmod_small_b
	orr	x1, x1, #0x10000000000000
	sub	x4, x4, 1
.Lfmod_small_b:
	add	x4, x4, 1
	clz	x7, x1
	sub	x7, x7, 11
	lsl	x1, x1, x7
	sub	x4, x4, x7
.Lfmod_next:
	subs	x7, x0, x1
	csel	x0, x7, x0, cs
	cbz	x0, .Lfmod_done
	cmp	x3, x4
	ble	.Lfmod_wide
	lsl	x0, x0, 1
	sub	x3, x3, 1
	b	.Lfmod_next
.Lfmod_wide:
	clz	x7, x0
	sub	x7, x7, 11
	lsl	x0, x0, x7
	sub	x4, x4, x7
	cmp	x4, 0
	ble	.Lfmod_tiny
	and	x0, x0, #0xFFFFFFFFFFFFF
	add	x0, x0, x4, lsl 52
.Lfmod_done:
	orr	x0, x0, x5
	ret
.Lfmod_tiny:
	mov	x7, 1
	sub	x7, x7, x4
	lsr	x0, x0, x7
	orr	x0, x0, x5
	ret
.Lfmod_none:
	mov	x0, #0x7FF8000000000000
	ret
	.size	sdev_decimals, .-sdev_decimals
	.align	2
	.p2align 4,,11
	.type	sdev_total, %function
// the sum of decimals and whole numbers: a whole number up to the first decimal
sdev_total:
	stp	x29, x30, [sp, -16]!
	mov	x29, sp
	ldr	x6, [x0], 8
	mov	x7, 0
.Ltotal_whole:
	cbz	x6, .Ltotal_number
	ldr	x2, [x0]
	bl	is_decimal
	beq	.Ltotal_first
	add	x7, x7, x2
	add	x0, x0, 8
	sub	x6, x6, 1
	b	.Ltotal_whole
.Ltotal_number:
	mov	x0, x7
	ldp	x29, x30, [sp], 16
	ret
.Ltotal_first:
	scvtf	d1, x7
.Ltotal_next:
	ldr	x2, [x0], 8
	bl	is_decimal
	fmov	d0, x2
	beq	.Ltotal_add
	scvtf	d0, x2
.Ltotal_add:
	fadd	d1, d1, d0
	subs	x6, x6, 1
	bne	.Ltotal_next
	fmov	x0, d1
	ldp	x29, x30, [sp], 16
	ret
	.size	sdev_total, .-sdev_total
	.align	2
	.p2align 4,,11
	.global	sdev_sum_dec
	.type	sdev_sum_dec, %function
sdev_sum_dec:
	ldr	x1, [x0], 8
	fmov	d0, xzr
.Lsum_dec_next:
	cbz	x1, .Lsum_dec_done
	ldr	d1, [x0], 8
	fadd	d0, d0, d1
	sub	x1, x1, 1
	b	.Lsum_dec_next
.Lsum_dec_done:
	fmov	x0, d0
	ret
	.size	sdev_sum_dec, .-sdev_sum_dec
	.align	2
	.p2align 4,,11
	.type	as_texts, %function
as_texts:
	adrp	x2, sdev_heap_low
	ldr	x2, [x2, #:lo12:sdev_heap_low]
	cmp	x0, x2
	bcc	.Las_texts_none
	adrp	x2, sdev_heap_high
	ldr	x2, [x2, #:lo12:sdev_heap_high]
	cmp	x0, x2
	bcs	.Las_texts_none
	stp	x29, x30, [sp, -80]!
	mov	x29, sp
	stp	x19, x20, [sp, 16]
	stp	x21, x22, [sp, 32]
	str	x1, [sp, 48]
	mov	x19, x0
	mov	x20, x0
	mov	x21, 1
.Las_texts_next:
	ldr	x2, [x19]
	cmp	x21, x2
	bgt	.Las_texts_done
	ldr	x0, [x19, x21, lsl 3]
	cbz	x0, .Las_texts_step
	mov	x22, x0
	bl	sdev_as_text
	cmp	x0, x22
	beq	.Las_texts_step
	mov	x22, x0
	cmp	x19, x20
	bne	.Las_texts_put
	ldr	x0, [x19]
	add	x0, x0, 1
	lsl	x0, x0, 3
	bl	sdev_alloc
	mov	x20, x0
	ldr	x2, [x19]
.Las_texts_copy:
	ldr	x3, [x19, x2, lsl 3]
	str	x3, [x20, x2, lsl 3]
	subs	x2, x2, #1
	bpl	.Las_texts_copy
.Las_texts_put:
	str	x22, [x20, x21, lsl 3]
.Las_texts_step:
	add	x21, x21, 1
	b	.Las_texts_next
.Las_texts_done:
	mov	x0, x20
	ldr	x1, [sp, 48]
	ldp	x21, x22, [sp, 32]
	ldp	x19, x20, [sp, 16]
	ldp	x29, x30, [sp], 80
	ret
.Las_texts_none:
	adrp	x0, .LANCHOR1
	add	x0, x0, :lo12:.LANCHOR1
	ret
	.size	as_texts, .-as_texts
	.align	2
	.p2align 4,,11
	.global	sdev_index_of
	.type	sdev_index_of, %function
sdev_index_of:
	mov	x16, x30
	bl	text_x0
	bl	text_x1
	mov	x30, x16
.LFB17:
	.cfi_startproc
	cbz	x0, .L207
	ldr	x7, [x0]
	cbz	x1, .L208
.L193:
	ldr	x5, [x1]
.L195:
	cmp	x7, x5
	blt	.L204
.L194:
	add	x6, x1, 8
	add	x4, x0, 8
	mov	x0, 0
	.p2align 3,,7
.L197:
	mov	x1, 0
	cmp	x5, 0
	bgt	.L199
	b	.L200
	.p2align 2,,3
.L198:
	add	x1, x1, 1
	cmp	x1, x5
	beq	.L191
.L199:
	ldrb	w3, [x4, x1]
	ldrb	w2, [x6, x1]
	cmp	w3, w2
	beq	.L198
.L200:
	cmp	x5, x1
	beq	.L191
	add	x0, x0, 1
	add	x4, x4, 1
	add	x1, x0, x5
	cmp	x7, x1
	bge	.L197
.L204:
	mov	x0, -1
.L191:
	ret
.L208:
	adrp	x1, .LANCHOR1
	mov	x5, 0
	add	x1, x1, :lo12:.LANCHOR1
	b	.L195
.L207:
	cbz	x1, .L209
	adrp	x0, .LANCHOR1
	mov	x7, 0
	add	x0, x0, :lo12:.LANCHOR1
	b	.L193
.L209:
	adrp	x1, .LANCHOR1
	add	x1, x1, :lo12:.LANCHOR1
	mov	x0, x1
	mov	x5, 0
	mov	x7, 0
	b	.L194
	.cfi_endproc
.LFE17:
	.size	sdev_index_of, .-sdev_index_of
	.align	2
	.p2align 4,,11
	.global	sdev_contains
	.type	sdev_contains, %function
sdev_contains:
.LFB18:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	bl	sdev_index_of
	mvn	x0, x0
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	lsr	x0, x0, 63
	ret
	.cfi_endproc
.LFE18:
	.size	sdev_contains, .-sdev_contains
	.align	2
	.p2align 4,,11
	.global	sdev_substr
	.type	sdev_substr, %function
sdev_substr:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
.LFB19:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	cbz	x0, .L221
	ldr	x12, [x0]
	cmp	x1, 0
	csel	x1, x1, xzr, ge
	mov	x13, x0
	cmp	x1, x12
	csel	x1, x1, x12, le
	cmp	x2, 0
	sub	x12, x12, x1
	csel	x2, x2, xzr, ge
	cmp	x12, x2
	add	x14, x1, 8
	csel	x12, x12, x2, le
	ldr	x3, [x13]
	mov	x0, x13
	cmp	x12, x3
	beq	.L212
	add	x0, x12, 8
	bl	sdev_alloc
	mov	x4, x0
	add	x3, x13, x14
	mov	x1, 0
	str	x12, [x4], 8
	cmp	x12, 0
	ble	.L212
	.p2align 3,,7
.L215:
	ldrb	w2, [x3, x1]
	strb	w2, [x4, x1]
	add	x1, x1, 1
	cmp	x1, x12
	bne	.L215
.L212:
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L221:
	.cfi_restore_state
	mov	x0, 8
	bl	sdev_alloc
	str	xzr, [x0]
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE19:
	.size	sdev_substr, .-sdev_substr
	.align	2
	.p2align 4,,11
	.global	sdev_upper
	.type	sdev_upper, %function
sdev_upper:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
.LFB20:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	cbz	x0, .L223
	ldr	x14, [x0]
	mov	x12, x0
	add	x13, x14, 8
	mov	x0, x13
	bl	sdev_alloc
	str	x14, [x0]
	cmp	x14, 0
	ble	.L222
	mov	x1, 8
	.p2align 3,,7
.L225:
	ldrb	w2, [x12, x1]
	strb	w2, [x0, x1]
	add	x1, x1, 1
	cmp	x1, x13
	bne	.L225
	ldr	x4, [x0]
	cmp	x4, 0
	ble	.L222
	add	x5, x0, 8
	mov	x1, 0
	b	.L228
	.p2align 2,,3
.L227:
	add	x1, x1, 1
	cmp	x4, x1
	ble	.L222
.L228:
	ldrb	w3, [x5, x1]
	sub	w2, w3, #97
	and	w2, w2, 255
	cmp	w2, 25
	bhi	.L227
	sub	w3, w3, #32
	strb	w3, [x5, x1]
	add	x1, x1, 1
	ldr	x4, [x0]
	cmp	x4, x1
	bgt	.L228
.L222:
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L223:
	.cfi_restore_state
	mov	x0, 8
	bl	sdev_alloc
	str	xzr, [x0]
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE20:
	.size	sdev_upper, .-sdev_upper
	.align	2
	.p2align 4,,11
	.global	sdev_lower
	.type	sdev_lower, %function
sdev_lower:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
.LFB21:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	cbz	x0, .L234
	ldr	x14, [x0]
	mov	x12, x0
	add	x13, x14, 8
	mov	x0, x13
	bl	sdev_alloc
	str	x14, [x0]
	cmp	x14, 0
	ble	.L233
	mov	x1, 8
	.p2align 3,,7
.L236:
	ldrb	w2, [x12, x1]
	strb	w2, [x0, x1]
	add	x1, x1, 1
	cmp	x1, x13
	bne	.L236
	ldr	x4, [x0]
	cmp	x4, 0
	ble	.L233
	add	x5, x0, 8
	mov	x1, 0
	b	.L239
	.p2align 2,,3
.L238:
	add	x1, x1, 1
	cmp	x4, x1
	ble	.L233
.L239:
	ldrb	w3, [x5, x1]
	sub	w2, w3, #65
	and	w2, w2, 255
	cmp	w2, 25
	bhi	.L238
	add	w3, w3, 32
	strb	w3, [x5, x1]
	add	x1, x1, 1
	ldr	x4, [x0]
	cmp	x4, x1
	bgt	.L239
.L233:
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L234:
	.cfi_restore_state
	mov	x0, 8
	bl	sdev_alloc
	str	xzr, [x0]
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE21:
	.size	sdev_lower, .-sdev_lower
	.align	2
	.p2align 4,,11
	.global	sdev_trim
	.type	sdev_trim, %function
sdev_trim:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
.LFB22:
	.cfi_startproc
	cbz	x0, .L253
	ldr	x2, [x0]
	cmp	x2, 0
	ble	.L245
	add	x4, x0, 8
	mov	x1, 0
	b	.L246
	.p2align 2,,3
.L250:
	add	x1, x1, 1
	cmp	x2, x1
	beq	.L260
.L246:
	ldrb	w3, [x4, x1]
	cmp	w3, 32
	bls	.L250
	add	x4, x0, 7
	cmp	x2, x1
	bgt	.L249
	b	.L260
	.p2align 2,,3
.L252:
	sub	x2, x2, #1
	cmp	x2, x1
	beq	.L255
.L249:
	ldrb	w3, [x4, x2]
	cmp	w3, 32
	bls	.L252
.L260:
	sub	x2, x2, x1
	b	sdev_substr
	.p2align 2,,3
.L255:
	mov	x2, 0
	b	sdev_substr
	.p2align 2,,3
.L253:
	adrp	x0, .LANCHOR1
	add	x0, x0, :lo12:.LANCHOR1
	mov	x2, 0
.L245:
	mov	x1, 0
	b	sdev_substr
	.cfi_endproc
.LFE22:
	.size	sdev_trim, .-sdev_trim
	.align	2
	.p2align 4,,11
	.global	sdev_replace
	.type	sdev_replace, %function
sdev_replace:
	mov	x16, x30
	bl	text_x0
	bl	text_x1
	mov	x30, x16
	cbz	x1, 1f
	ldr	x3, [x1]
	cbz	x3, 1f
	stp	x29, x30, [sp, -32]!
	mov	x29, sp
	str	x2, [sp, 16]
	bl	sdev_split
	ldr	x1, [sp, 16]
	ldp	x29, x30, [sp], 32
	b	sdev_join
1:	ret
	.size	sdev_replace, .-sdev_replace
	.align	2
	.p2align 4,,11
	.global	sdev_split
	.type	sdev_split, %function
sdev_split:
	mov	x16, x30
	bl	text_x0
	bl	text_x1
	mov	x30, x16
	stp	x29, x30, [sp, -64]!
	mov	x29, sp
	stp	x19, x20, [sp, 16]
	stp	x21, x22, [sp, 32]
	stp	x23, x24, [sp, 48]
	adrp	x2, .LANCHOR1
	add	x2, x2, :lo12:.LANCHOR1
	cmp	x0, 0
	csel	x19, x0, x2, ne
	cmp	x1, 0
	csel	x20, x1, x2, ne
	ldr	x0, [x19]
	add	x0, x0, 2
	lsl	x0, x0, 3
	bl	sdev_alloc
	mov	x23, x0
	mov	x21, 0
	mov	x22, 0
	mov	x24, 0
	ldr	x5, [x20]
	cbz	x5, 5f
1:	ldr	x4, [x19]
	ldr	x5, [x20]
	sub	x4, x4, x5
	cmp	x24, x4
	b.gt	4f
	add	x1, x19, 8
	add	x1, x1, x24
	add	x2, x20, 8
	mov	x3, 0
2:	ldrb	w6, [x1, x3]
	ldrb	w7, [x2, x3]
	cmp	w6, w7
	b.ne	3f
	add	x3, x3, 1
	cmp	x3, x5
	b.lt	2b
	mov	x0, x19
	mov	x1, x22
	sub	x2, x24, x22
	bl	sdev_substr
	add	x21, x21, 1
	str	x0, [x23, x21, lsl 3]
	ldr	x5, [x20]
	add	x24, x24, x5
	mov	x22, x24
	b	1b
3:	add	x24, x24, 1
	b	1b
4:	mov	x0, x19
	mov	x1, x22
	ldr	x2, [x19]
	sub	x2, x2, x22
	bl	sdev_substr
	add	x21, x21, 1
	str	x0, [x23, x21, lsl 3]
	b	6f
5:	ldr	x4, [x19]
	cmp	x21, x4
	b.ge	6f
	mov	x0, x19
	mov	x1, x21
	mov	x2, 1
	bl	sdev_substr
	add	x21, x21, 1
	str	x0, [x23, x21, lsl 3]
	b	5b
6:	str	x21, [x23]
	mov	x0, x23
	ldp	x19, x20, [sp, 16]
	ldp	x21, x22, [sp, 32]
	ldp	x23, x24, [sp, 48]
	ldp	x29, x30, [sp], 64
	ret
	.size	sdev_split, .-sdev_split
	.align	2
	.p2align 4,,11
	.global	sdev_join
	.type	sdev_join, %function
sdev_join:
	mov	x17, x30
	stp	x17, x17, [sp, -16]!
	bl	as_texts
	bl	text_x1
	ldp	x17, x30, [sp], 16
.LFB25:
	.cfi_startproc
	stp	x29, x30, [sp, -80]!
	.cfi_def_cfa_offset 80
	.cfi_offset 29, -80
	.cfi_offset 30, -72
	mov	x29, sp
	stp	x0, x1, [sp, 16]
	stp	x4, x5, [sp, 32]
	stp	x6, x7, [sp, 48]
	ldr	x2, [x0]
	mov	x3, 8
	mov	x4, 0
.Ljoin_size:
	cmp	x4, x2
	bge	.Ljoin_sized
	add	x4, x4, 1
	ldr	x5, [x0, x4, lsl 3]
	cbz	x5, .Ljoin_gap
	ldr	x6, [x5]
	add	x3, x3, x6
.Ljoin_gap:
	cmp	x4, x2
	bge	.Ljoin_sized
	cbz	x1, .Ljoin_size
	ldr	x6, [x1]
	add	x3, x3, x6
	b	.Ljoin_size
.Ljoin_sized:
	str	x3, [sp, 64]
	mov	x0, x3
	bl	sdev_alloc
	ldr	x3, [sp, 64]
	ldp	x14, x15, [sp, 16]
	sub	x3, x3, 8
	str	x3, [x0]
	add	x2, x0, 8
	mov	x4, 0
.Ljoin_copy:
	ldr	x3, [x14]
	cmp	x4, x3
	bge	.Ljoin_done
	add	x4, x4, 1
	ldr	x5, [x14, x4, lsl 3]
	cbz	x5, .Ljoin_part1
	ldr	x6, [x5], 8
	cbz	x6, .Ljoin_part1
.Ljoin_part0:
	ldrb	w7, [x5], 1
	strb	w7, [x2], 1
	subs	x6, x6, 1
	bne	.Ljoin_part0
.Ljoin_part1:
	cmp	x4, x3
	bge	.Ljoin_done
	mov	x5, x15
	cbz	x5, .Ljoin_sep1
	ldr	x6, [x5], 8
	cbz	x6, .Ljoin_sep1
.Ljoin_sep0:
	ldrb	w7, [x5], 1
	strb	w7, [x2], 1
	subs	x6, x6, 1
	bne	.Ljoin_sep0
.Ljoin_sep1:
	b	.Ljoin_copy
.Ljoin_done:
	ldp	x4, x5, [sp, 32]
	ldp	x6, x7, [sp, 48]
	ldp	x29, x30, [sp], 80
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE25:
	.size	sdev_join, .-sdev_join
	.align	2
	.p2align 4,,11
	.global	sdev_tnew
	.type	sdev_tnew, %function
sdev_tnew:
.LFB26:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x0, 160
	mov	x29, sp
	bl	sdev_alloc
	add	x2, x0, 32
	adrp	x1, .LC9
	mov	x3, 8
	stp	x3, x2, [x0, 16]
	ldr	q0, [x1, #:lo12:.LC9]
	str	q0, [x0]
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE26:
	.size	sdev_tnew, .-sdev_tnew
	.align	2
	.p2align 4,,11
	.global	sdev_tfind
	.type	sdev_tfind, %function
sdev_tfind:
.LFB27:
	.cfi_startproc
	ldr	x8, [x0]
	ldr	x7, [x0, 24]
	cmp	x8, 0
	ble	.L302
	mov	x0, 0
	.p2align 3,,7
.L301:
	ldr	x5, [x7]
	cbz	x5, .L297
	ldr	x2, [x5]
	cbz	x1, .L308
	ldr	x6, [x1]
	cmp	x6, x2
	bne	.L299
	cmp	x6, 0
	ble	.L295
	add	x6, x6, 8
	mov	x2, 8
	b	.L300
	.p2align 2,,3
.L310:
	cmp	x6, x2
	beq	.L295
.L300:
	ldrb	w4, [x5, x2]
	ldrb	w3, [x1, x2]
	add	x2, x2, 1
	cmp	w4, w3
	beq	.L310
.L299:
	add	x0, x0, 1
	add	x7, x7, 16
	cmp	x8, x0
	bne	.L301
.L302:
	mov	x0, -1
.L295:
	ret
	.p2align 2,,3
.L297:
	cbz	x1, .L295
	ldr	x2, [x1]
.L308:
	cbz	x2, .L295
	add	x0, x0, 1
	add	x7, x7, 16
	cmp	x8, x0
	bne	.L301
	b	.L302
	.cfi_endproc
.LFE27:
	.size	sdev_tfind, .-sdev_tfind
	.align	2
	.p2align 4,,11
	.global	sdev_tset
	.type	sdev_tset, %function
sdev_tset:
	mov	x16, x30
	bl	text_x1
	mov	x30, x16
.LFB28:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x13, x2
	mov	x12, x0
	mov	x29, sp
	bl	sdev_tfind
	tbz	x0, #63, .L320
	ldr	x3, [x12]
	mov	x14, x1
	ldr	x0, [x12, 16]
	cmp	x3, x0
	bge	.L314
	ldr	x0, [x12, 24]
.L315:
	lsl	x3, x3, 4
	str	x14, [x0, x3]
	ldr	x1, [x12]
	add	x0, x0, x1, lsl 4
	str	x13, [x0, 8]
	ldr	x0, [x12]
	add	x0, x0, 1
	str	x0, [x12]
	mov	x0, x12
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L320:
	.cfi_restore_state
	ldr	x1, [x12, 24]
	add	x0, x1, x0, lsl 4
	str	x13, [x0, 8]
	mov	x0, x12
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L314:
	.cfi_restore_state
	lsl	x15, x0, 1
	lsl	x0, x0, 5
	bl	sdev_alloc
	ldr	x3, [x12]
	ldr	x2, [x12, 24]
	cmp	x3, 0
	ble	.L316
	mov	x4, 0
	.p2align 3,,7
.L317:
	ldr	x3, [x2], 8
	str	x3, [x0, x4, lsl 3]
	add	x4, x4, 1
	ldr	x3, [x12]
	cmp	x4, x3, lsl 1
	blt	.L317
.L316:
	stp	x15, x0, [x12, 16]
	b	.L315
	.cfi_endproc
.LFE28:
	.size	sdev_tset, .-sdev_tset
	.align	2
	.p2align 4,,11
	.global	sdev_tget
	.type	sdev_tget, %function
sdev_tget:
	mov	x16, x30
	bl	text_x1
	mov	x30, x16
.LFB29:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x9, x0
	mov	x29, sp
	bl	sdev_tfind
	tbnz	x0, #63, .L323
	ldr	x1, [x9, 24]
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	add	x0, x1, x0, lsl 4
	ldr	x0, [x0, 8]
	ret
	.p2align 2,,3
.L323:
	.cfi_restore_state
	mov	x0, 0
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE29:
	.size	sdev_tget, .-sdev_tget
	.align	2
	.p2align 4,,11
	.global	sdev_thas
	.type	sdev_thas, %function
sdev_thas:
	mov	x16, x30
	bl	text_x1
	mov	x30, x16
.LFB30:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	bl	sdev_tfind
	mvn	x0, x0
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	lsr	x0, x0, 63
	ret
	.cfi_endproc
.LFE30:
	.size	sdev_thas, .-sdev_thas
	.align	2
	.p2align 4,,11
	.global	sdev_tkeys
	.type	sdev_tkeys, %function
sdev_tkeys:
.LFB32:
	.cfi_startproc
	mov	w1, 0
	b	tome_column
	.cfi_endproc
.LFE32:
	.size	sdev_tkeys, .-sdev_tkeys
	.align	2
	.p2align 4,,11
	.global	sdev_tvals
	.type	sdev_tvals, %function
sdev_tvals:
.LFB33:
	.cfi_startproc
	mov	w1, 1
	b	tome_column
	.cfi_endproc
.LFE33:
	.size	sdev_tvals, .-sdev_tvals
	.align	2
	.p2align 4,,11
	.global	sdev_lget
	.type	sdev_lget, %function
sdev_lget:
.LFB34:
	.cfi_startproc
	ldr	x4, [x0, 8]
	mov	x3, 19781
	movk	x3, 0x544f, lsl 16
	mov	x9, x0
	movk	x3, 0x4556, lsl 32
	movk	x3, 0x5344, lsl 48
	cmp	x4, x3
	beq	.L337
	add	x1, x1, 1
	ldr	x0, [x0, x1, lsl 3]
	ret
	.p2align 2,,3
.L337:
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	bl	sdev_tfind
	mov	x1, x0
	mov	x0, 0
	tbnz	x1, #63, .L329
	ldr	x0, [x9, 24]
	add	x1, x0, x1, lsl 4
	ldr	x0, [x1, 8]
.L329:
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE34:
	.size	sdev_lget, .-sdev_lget
	.align	2
	.p2align 4,,11
	.global	sdev_lset
	.type	sdev_lset, %function
sdev_lset:
.LFB35:
	.cfi_startproc
	ldr	x7, [x0, 8]
	mov	x6, 19781
	movk	x6, 0x544f, lsl 16
	movk	x6, 0x4556, lsl 32
	movk	x6, 0x5344, lsl 48
	cmp	x7, x6
	beq	.L340
	add	x1, x1, 1
	str	x2, [x0, x1, lsl 3]
	ret
	.p2align 2,,3
.L340:
	b	sdev_tset
	.cfi_endproc
.LFE35:
	.size	sdev_lset, .-sdev_lset
	.align	2
	.p2align 5,,15
	.type	times10, %function
times10:
	.cfi_startproc
	mov	x2, 0
	mov	x3, 10
.Lsf_times10_next:
	ldr	x4, [x0]
	mul	x5, x4, x3
	umulh	x6, x4, x3
	adds	x5, x5, x2
	cinc	x2, x6, cs
	str	x5, [x0], 8
	subs	x1, x1, 1
	bne	.Lsf_times10_next
	ret
	.cfi_endproc
	.size	times10, .-times10
	.align	2
	.p2align 5,,15
	.type	weigh, %function
weigh:
	.cfi_startproc
	mov	x4, 0
	mov	x5, 0
.Lsf_weigh_next:
	ldr	x6, [x0], 8
	ldr	x7, [x1], 8
	ldr	x8, [x2], 8
	adds	x6, x6, x7
	cset	x9, cs
	subs	x6, x6, x8
	cset	x10, cc
	sub	x9, x9, x10
	asr	x10, x4, 63
	adds	x6, x6, x4
	adc	x4, x9, x10
	orr	x5, x5, x6
	subs	x3, x3, 1
	bne	.Lsf_weigh_next
	mov	x0, x4
	tbnz	x4, 63, .Lsf_weigh_less
	orr	x5, x5, x4
	cmp	x5, 0
	cset	x0, ne
.Lsf_weigh_less:
	ret
	.cfi_endproc
	.size	weigh, .-weigh
	.align	2
	.p2align 5,,15
	.global	sdev_str_float
	.type	sdev_str_float, %function
sdev_str_float:
.LFB38:
	.cfi_startproc
	stp	x29, x30, [sp, -96]!
	.cfi_def_cfa_offset 96
	.cfi_offset 29, -96
	.cfi_offset 30, -88
	mov	x29, sp
	.cfi_def_cfa_register 29
	stp	x19, x20, [sp, 16]
	stp	x21, x22, [sp, 32]
	stp	x23, x24, [sp, 48]
	stp	x25, x26, [sp, 64]
	str	x27, [sp, 80]
	.cfi_offset 19, -80
	.cfi_offset 20, -72
	.cfi_offset 21, -64
	.cfi_offset 22, -56
	.cfi_offset 23, -48
	.cfi_offset 24, -40
	.cfi_offset 25, -32
	.cfi_offset 26, -24
	.cfi_offset 27, -16
	// sp: out (32), digit (24), big (720)
	// x19 r  x20 s  x21 n  x22 point  x23 count  x24 reach  x25 bits  x26 zero  x27 low
	sub	sp, sp, #784
	mov	x25, x0
	and	x9, x0, 4503599627370495
	ubfx	x10, x0, 52, 11
	cmp	x10, 2047
	beq	.Lsf_not_finite
	orr	x11, x9, x10
	cbz	x11, .Lsf_zero
	// x9 f, x10 e, x11 wide, x12 up, x13 down
	cmp	x9, 0
	ccmp	x10, 1, 4, eq
	cset	x11, gt
	cbz	x10, .Lsf_subnormal
	orr	x9, x9, 4503599627370496
	sub	x10, x10, #1
.Lsf_subnormal:
	and	x24, x9, 1
	mov	x14, 1074
	subs	x10, x10, x14
	csel	x12, x10, xzr, ge
	csneg	x13, xzr, x10, ge
	add	x21, x12, x13
	add	x21, x21, 128
	lsr	x21, x21, 6
	add	x19, sp, 64
	add	x14, x21, x21, lsl 2
	mov	x15, x19
.Lsf_clear:
	str	xzr, [x15], 8
	subs	x14, x14, 1
	bne	.Lsf_clear
	add	x14, x21, x21, lsl 1
	add	x20, x19, x14, lsl 3
	add	x26, x20, x21, lsl 3
	mov	x17, 1
	// r
	add	x14, x12, x11
	add	x14, x14, 1
	lsr	x15, x14, 6
	add	x15, x19, x15, lsl 3
	lsl	x16, x9, x14
	str	x16, [x15]
	mvn	x16, x14
	lsr	x9, x9, 1
	lsr	x9, x9, x16
	str	x9, [x15, 8]
	// m
	add	x0, x19, x21, lsl 3
	lsr	x15, x12, 6
	lsl	x16, x17, x12
	str	x16, [x0, x15, lsl 3]
	// p
	add	x0, x0, x21, lsl 3
	add	x14, x12, x11
	lsr	x15, x14, 6
	lsl	x16, x17, x14
	str	x16, [x0, x15, lsl 3]
	// s
	add	x14, x13, x11
	add	x14, x14, 1
	lsr	x15, x14, 6
	lsl	x16, x17, x14
	str	x16, [x20, x15, lsl 3]
	mov	x22, 0
.Lsf_up:
	mov	x0, x19
	add	x1, x19, x21, lsl 4
	mov	x2, x20
	mov	x3, x21
	bl	weigh
	cmp	x0, x24
	blt	.Lsf_down
	mov	x0, x20
	mov	x1, x21
	bl	times10
	add	x22, x22, 1
	b	.Lsf_up
.Lsf_down:
	mov	x0, x19
	add	x1, x21, x21, lsl 1
	bl	times10
	mov	x0, x19
	add	x1, x19, x21, lsl 4
	mov	x2, x20
	mov	x3, x21
	bl	weigh
	cmp	x0, x24
	bge	.Lsf_digits
	sub	x22, x22, #1
	b	.Lsf_down
.Lsf_digits:
	mov	x23, 0
.Lsf_digit:
	mov	w14, 48
	add	x15, sp, 32
	strb	w14, [x15, x23]
.Lsf_divide:
	mov	x0, x19
	mov	x1, x26
	mov	x2, x20
	mov	x3, x21
	bl	weigh
	tbnz	x0, 63, .Lsf_rest
	mov	x0, x19
	mov	x1, x20
	mov	x2, x21
	cmp	x0, x0
.Lsf_subtract:
	ldr	x4, [x0]
	ldr	x5, [x1], 8
	sbcs	x4, x4, x5
	str	x4, [x0], 8
	sub	x2, x2, #1
	cbnz	x2, .Lsf_subtract
	add	x15, sp, 32
	ldrb	w14, [x15, x23]
	add	w14, w14, 1
	strb	w14, [x15, x23]
	b	.Lsf_divide
.Lsf_rest:
	add	x0, x19, x21, lsl 3
	mov	x1, x26
	mov	x2, x19
	mov	x3, x21
	bl	weigh
	cmp	x0, x24
	cset	x27, ge
	mov	x0, x19
	add	x1, x19, x21, lsl 4
	mov	x2, x20
	mov	x3, x21
	bl	weigh
	cmp	x0, x24
	blt	.Lsf_not_high
	add	x15, sp, 32
	ldrb	w14, [x15, x23]
	cbz	x27, .Lsf_raise
	mov	x0, x19
	mov	x1, x19
	mov	x2, x20
	mov	x3, x21
	bl	weigh
	tbnz	x0, 63, .Lsf_last
	add	x15, sp, 32
	ldrb	w14, [x15, x23]
	cbnz	x0, .Lsf_raise
	tbz	w14, 0, .Lsf_last
.Lsf_raise:
	add	w14, w14, 1
	strb	w14, [x15, x23]
.Lsf_last:
	add	x23, x23, 1
	b	.Lsf_text
.Lsf_not_high:
	add	x23, x23, 1
	cbnz	x27, .Lsf_text
	mov	x0, x19
	add	x1, x21, x21, lsl 1
	bl	times10
	b	.Lsf_digit
.Lsf_text:
	// x0 where the text goes on, x1 the next digit, x2 behind the last one
	mov	x0, sp
	add	x1, sp, 32
	add	x2, x1, x23
	tbz	x25, 63, .Lsf_no_sign
	mov	w14, 45
	strb	w14, [x0], 1
.Lsf_no_sign:
	cmp	x22, 21
	bgt	.Lsf_power
	cmn	x22, #5
	blt	.Lsf_power
	mov	w15, 48
	mov	w16, 46
	cmp	x22, 0
	bgt	.Lsf_whole
	strb	w15, [x0], 1
	strb	w16, [x0], 1
.Lsf_zeros:
	cbz	x22, .Lsf_copy
	strb	w15, [x0], 1
	add	x22, x22, 1
	b	.Lsf_zeros
.Lsf_whole:
	cmp	x1, x2
	bne	.Lsf_whole_digit
	cbz	x22, .Lsf_done
	strb	w15, [x0], 1
	sub	x22, x22, #1
	b	.Lsf_whole
.Lsf_whole_digit:
	cbz	x22, .Lsf_point
	ldrb	w14, [x1], 1
	strb	w14, [x0], 1
	sub	x22, x22, #1
	b	.Lsf_whole
.Lsf_point:
	strb	w16, [x0], 1
.Lsf_copy:
	cmp	x1, x2
	beq	.Lsf_done
	ldrb	w14, [x1], 1
	strb	w14, [x0], 1
	b	.Lsf_copy
.Lsf_power:
	ldrb	w14, [x1], 1
	strb	w14, [x0], 1
	cmp	x1, x2
	beq	.Lsf_exponent
	mov	w14, 46
	strb	w14, [x0], 1
.Lsf_power_copy:
	ldrb	w14, [x1], 1
	strb	w14, [x0], 1
	cmp	x1, x2
	bne	.Lsf_power_copy
.Lsf_exponent:
	mov	w14, 101
	strb	w14, [x0], 1
	subs	x3, x22, #1
	mov	w14, 45
	mov	w15, 43
	csel	w14, w14, w15, lt
	cneg	x3, x3, lt
	strb	w14, [x0], 1
	mov	x15, 10
	udiv	x4, x3, x15
	msub	x5, x4, x15, x3
	cbz	x4, .Lsf_ones
	udiv	x6, x4, x15
	msub	x7, x6, x15, x4
	cbz	x6, .Lsf_tens
	add	w6, w6, 48
	strb	w6, [x0], 1
.Lsf_tens:
	add	w7, w7, 48
	strb	w7, [x0], 1
.Lsf_ones:
	add	w5, w5, 48
	strb	w5, [x0], 1
	b	.Lsf_done
.Lsf_zero:
	mov	x0, sp
	mov	w14, 48
	strb	w14, [x0], 1
	b	.Lsf_done
.Lsf_not_finite:
	mov	x0, sp
	cbz	x9, .Lsf_infinity
	mov	w14, 24910
	movk	w14, 0x4e, lsl 16
	str	w14, [x0], 3
	b	.Lsf_done
.Lsf_infinity:
	tbz	x25, 63, .Lsf_infinity_text
	mov	w14, 45
	strb	w14, [x0], 1
.Lsf_infinity_text:
	mov	x14, 28233
	movk	x14, 0x6966, lsl 16
	movk	x14, 0x696e, lsl 32
	movk	x14, 0x7974, lsl 48
	str	x14, [x0], 8
.Lsf_done:
	mov	x1, sp
	sub	x19, x0, x1
	add	x0, x19, 8
	bl	sdev_alloc
	str	x19, [x0]
	add	x2, x0, 8
	mov	x1, sp
.Lsf_out:
	ldrb	w3, [x1], 1
	strb	w3, [x2], 1
	subs	x19, x19, 1
	bne	.Lsf_out
	mov	sp, x29
	ldp	x19, x20, [sp, 16]
	ldp	x21, x22, [sp, 32]
	ldp	x23, x24, [sp, 48]
	ldp	x25, x26, [sp, 64]
	ldr	x27, [sp, 80]
	ldp	x29, x30, [sp], 96
	.cfi_restore 30
	.cfi_restore 29
	.cfi_restore 27
	.cfi_restore 25
	.cfi_restore 26
	.cfi_restore 23
	.cfi_restore 24
	.cfi_restore 21
	.cfi_restore 22
	.cfi_restore 19
	.cfi_restore 20
	.cfi_def_cfa 31, 0
	ret
	.cfi_endproc
.LFE38:
	.size	sdev_str_float, .-sdev_str_float
	.align	2
	.p2align 4,,11
	.global	sdev_say_float
	.type	sdev_say_float, %function
sdev_say_float:
.LFB39:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	bl	sdev_str_float
	cbz	x0, .L362
	mov	x1, x0
	ldr	x2, [x1], 8
	cmp	x2, 0
	bgt	.L363
	b	.L362
	.p2align 2,,3
.L372:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L362
.L363:
	mov	x8, 64
	mov	x0, 1
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L372
.L362:
	adrp	x1, .LC8
	mov	x2, 1
	add	x1, x1, :lo12:.LC8
	b	.L365
	.p2align 2,,3
.L373:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L361
.L365:
	mov	x8, 64
	mov	x0, 1
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L373
.L361:
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE39:
	.size	sdev_say_float, .-sdev_say_float
	.align	2
	.p2align 4,,11
	.global	sdev_ffloor
	.type	sdev_ffloor, %function
sdev_ffloor:
.LFB40:
	.cfi_startproc
	fmov	d1, x0
	fcvtzs	d2, d1
	scvtf	d0, d2
	fcmpe	d0, d1
	bgt	.L377
	fmov	x0, d0
	ret
	.p2align 2,,3
.L377:
	fmov	x0, d2
	sub	x0, x0, #1
	scvtf	d0, x0
	fmov	x0, d0
	ret
	.cfi_endproc
.LFE40:
	.size	sdev_ffloor, .-sdev_ffloor
	.align	2
	.p2align 4,,11
	.global	sdev_fceil
	.type	sdev_fceil, %function
sdev_fceil:
.LFB41:
	.cfi_startproc
	fmov	d1, x0
	fcvtzs	d2, d1
	scvtf	d0, d2
	fcmpe	d0, d1
	bmi	.L381
	fmov	x0, d0
	ret
	.p2align 2,,3
.L381:
	fmov	x0, d2
	add	x0, x0, 1
	scvtf	d0, x0
	fmov	x0, d0
	ret
	.cfi_endproc
.LFE41:
	.size	sdev_fceil, .-sdev_fceil
	.align	2
	.p2align 4,,11
	.global	sdev_fround
	.type	sdev_fround, %function
sdev_fround:
.LFB42:
	.cfi_startproc
	fmov	d0, x0
	frintn	d0, d0
	fmov	x0, d0
	ret
	.cfi_endproc
.LFE42:
	.size	sdev_fround, .-sdev_fround
	.align	2
	.p2align 4,,11
	.global	sdev_fsqrt
	.type	sdev_fsqrt, %function
sdev_fsqrt:
.LFB53:
	.cfi_startproc
	fmov	d0, x0
#APP
// 444 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	fsqrt d0, d0
// 0 "" 2
#NO_APP
	fmov	x0, d0
	ret
	.cfi_endproc
.LFE53:
	.size	sdev_fsqrt, .-sdev_fsqrt
	.align	2
	.p2align 4,,11
	.global	sdev_fsin
	.type	sdev_fsin, %function
sdev_fsin:
.LFB54:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	fmov	d0, x0
	mov	x29, sp
	bl	dsin
	fmov	x0, d0
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE54:
	.size	sdev_fsin, .-sdev_fsin
	.align	2
	.p2align 4,,11
	.global	sdev_fcos
	.type	sdev_fcos, %function
sdev_fcos:
.LFB55:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	fmov	d0, x0
	mov	x29, sp
	bl	dcos
	fmov	x0, d0
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE55:
	.size	sdev_fcos, .-sdev_fcos
	.align	2
	.p2align 4,,11
	.global	sdev_ftan
	.type	sdev_ftan, %function
sdev_ftan:
.LFB56:
	.cfi_startproc
	fmov	d6, x0
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	fmov	d0, d6
	mov	x29, sp
	bl	dsin
	fmov	d5, d0
	fmov	d0, d6
	bl	dcos
	fdiv	d5, d5, d0
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	fmov	x0, d5
	ret
	.cfi_endproc
.LFE56:
	.size	sdev_ftan, .-sdev_ftan
	.align	2
	.p2align 4,,11
	.global	sdev_flog
	.type	sdev_flog, %function
sdev_flog:
.LFB57:
	.cfi_startproc
	fmov	d0, x0
	fcmp	d0, d0
	bne	.L395
	fcmpe	d0, #0.0
	mov	x0, 9221120237041090560
	bmi	.L400
	fcmp	d0, #0.0
	mov	x0, -4503599627370496
	beq	.L400
	mov	x0, 9218868437227405312
	fmov	d1, x0
	fcmp	d0, d1
	beq	.L400
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	bl	dlog.part.0
	fmov	x0, d0
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L400:
	ret
	.p2align 2,,3
.L395:
	mov	x0, 9221120237041090560
	ret
	.cfi_endproc
.LFE57:
	.size	sdev_flog, .-sdev_flog
	.align	2
	.p2align 4,,11
	.global	sdev_fexp
	.type	sdev_fexp, %function
sdev_fexp:
.LFB58:
	.cfi_startproc
	fmov	d0, x0
	fcmp	d0, d0
	bne	.L409
	adrp	x0, .LC10
	ldr	d1, [x0, #:lo12:.LC10]
	mov	x0, 9218868437227405312
	fcmpe	d0, d1
	bgt	.L409
	adrp	x0, .LC11
	ldr	d1, [x0, #:lo12:.LC11]
	mov	x0, 0
	fcmpe	d0, d1
	bmi	.L409
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	bl	dexp.part.0
	fmov	x0, d0
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L409:
	ret
	.cfi_endproc
.LFE58:
	.size	sdev_fexp, .-sdev_fexp
	.align	2
	.p2align 4,,11
	.global	sdev_fpow
	.type	sdev_fpow, %function
sdev_fpow:
.LFB59:
	.cfi_startproc
	fmov	d5, x1
	fcmp	d5, #0.0
	beq	.L432
	fmov	d2, 5.0e-1
	fmov	d1, x0
	fcmp	d5, d2
	fmov	d0, d1
	beq	.L452
	fcmpe	d5, #0.0
	fneg	d1, d5
	mov	x0, 4634204016564240384
	fmov	d2, x0
	fcsel	d1, d1, d5, mi
	fcmpe	d1, d2
	bls	.L440
.L419:
	fcmp	d0, d0
	bne	.L426
	fcmpe	d0, #0.0
	bmi	.L426
	fcmp	d0, #0.0
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	beq	.L435
	mov	x0, 9218868437227405312
	fmov	d1, x0
	fcmp	d0, d1
	beq	.L430
	bl	dlog.part.0
.L430:
	fmul	d0, d5, d0
	fcmp	d0, d0
	bne	.L451
	adrp	x0, .LC10
	ldr	d1, [x0, #:lo12:.LC10]
	mov	x0, 9218868437227405312
	fcmpe	d0, d1
	bgt	.L412
	adrp	x0, .LC11
	ldr	d1, [x0, #:lo12:.LC11]
	mov	x0, 0
	fcmpe	d0, d1
	bmi	.L412
	bl	dexp.part.0
.L451:
	fmov	x0, d0
.L412:
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L452:
	fcmpe	d1, #0.0
	bge	.L438
.L426:
	mov	x0, 9221120237041090560
	fmov	d1, x0
	fmul	d0, d5, d1
	fmov	x0, d0
	ret
	.p2align 2,,3
.L432:
	mov	x0, 4607182418800017408
	ret
	.p2align 2,,3
.L438:
#APP
// 444 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	fsqrt d1, d1
// 0 "" 2
#NO_APP
	fmov	x0, d1
	ret
	.p2align 2,,3
.L440:
	fcvtzs	x0, d1
	scvtf	d2, x0
	fcmp	d1, d2
	bne	.L419
	fmov	d1, 1.0e+0
	cbz	x0, .L421
	.p2align 3,,7
.L423:
	tbz	x0, 0, .L422
	fmul	d1, d1, d0
.L422:
	fmul	d0, d0, d0
	asr	x0, x0, 1
	cbnz	x0, .L423
.L421:
	fcmpe	d5, #0.0
	bmi	.L424
	fmov	x0, d1
	ret
	.p2align 2,,3
.L435:
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x0, -4503599627370496
	fmov	d0, x0
	b	.L430
	.p2align 2,,3
.L424:
	.cfi_def_cfa_offset 0
	.cfi_restore 29
	.cfi_restore 30
	fmov	d0, 1.0e+0
	fdiv	d0, d0, d1
	fmov	x0, d0
	ret
	.cfi_endproc
.LFE59:
	.size	sdev_fpow, .-sdev_fpow
	.align	2
	.p2align 4,,11
	.global	sdev_fabs
	.type	sdev_fabs, %function
sdev_fabs:
.LFB60:
	.cfi_startproc
	and	x0, x0, 9223372036854775807
	ret
	.cfi_endproc
.LFE60:
	.size	sdev_fabs, .-sdev_fabs
	.align	2
	.p2align 4,,11
	.global	sdev_fneg
	.type	sdev_fneg, %function
sdev_fneg:
.LFB61:
	.cfi_startproc
	mov	x1, -9223372036854775808
	add	x0, x0, x1
	ret
	.cfi_endproc
.LFE61:
	.size	sdev_fneg, .-sdev_fneg
	.align	2
	.p2align 4,,11
	.global	sdev_i2f
	.type	sdev_i2f, %function
sdev_i2f:
.LFB62:
	.cfi_startproc
	scvtf	d0, x0
	fmov	x0, d0
	ret
	.cfi_endproc
.LFE62:
	.size	sdev_i2f, .-sdev_i2f
	.align	2
	.p2align 4,,11
	.global	sdev_f2i
	.type	sdev_f2i, %function
sdev_f2i:
.LFB63:
	.cfi_startproc
	fmov	d0, x0
	fcvtzs	x0, d0
	ret
	.cfi_endproc
.LFE63:
	.size	sdev_f2i, .-sdev_f2i
	.align	2
	.p2align 4,,11
	.global	sdev_fbyte
	.type	sdev_fbyte, %function
sdev_fbyte:
.LFB64:
	.cfi_startproc
	cmp	x1, 8
	lsl	w1, w1, 3
	lsr	x0, x0, x1
	and	x0, x0, 255
	csel	x0, x0, xzr, cc
	ret
	.cfi_endproc
.LFE64:
	.size	sdev_fbyte, .-sdev_fbyte
	.align	2
	.p2align 4,,11
	.global	sdev_random
	.type	sdev_random, %function
sdev_random:
.LFB65:
	.cfi_startproc
	adrp	x2, .LANCHOR0
	add	x2, x2, :lo12:.LANCHOR0
	ldr	w0, [x2, 16]
	cbz	w0, .L462
	eor	w1, w0, w0, lsl 13
	eor	w1, w1, w1, lsr 17
	eor	w1, w1, w1, lsl 5
	str	w1, [x2, 16]
	ucvtf	d0, w1, #32
	fmov	x0, d0
	ret
	.p2align 2,,3
.L462:
	mov	x0, 2977955840
	mov	w1, 19811
	movk	x0, 0x8fa6, lsl 32
	movk	w1, 0x2b1f, lsl 16
	movk	x0, 0x3fc5, lsl 48
	str	w1, [x2, 16]
	ret
	.cfi_endproc
.LFE65:
	.size	sdev_random, .-sdev_random
	.align	2
	.p2align 4,,11
	.global	sdev_num
	.type	sdev_num, %function
sdev_num:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
.LFB66:
	.cfi_startproc
	// x0/x1 the text  x2 the lowest word of the digits  x3 behind the highest  x4 the lowest
	// x5 digits  x6 k  x7 behind the point  x8 a little more  x9 sign  x14 the step
	sub	sp, sp, #800
	.cfi_def_cfa_offset 800
	ldr	x1, [x0], 8
	add	x1, x0, x1
	add	x2, sp, 472
	mov	x3, x2
	mov	x5, 0
	mov	x6, 0
	mov	x7, 0
	mov	x8, 0
	mov	x9, 0
	mov	x10, 10
.Lnum_space:
	cmp	x0, x1
	bcs	.Lnum_scale
	ldrb	w11, [x0]
	cmp	w11, 32
	ccmp	w11, 13, 4, ne
	ccmp	w11, 10, 4, ne
	ccmp	w11, 9, 4, ne
	bne	.Lnum_sign
	add	x0, x0, 1
	b	.Lnum_space
.Lnum_sign:
	cmp	w11, 45
	cset	x9, eq
	lsl	x9, x9, 63
	mov	w12, 43
	ccmp	w11, w12, 4, ne
	cinc	x0, x0, eq
.Lnum_digit:
	cmp	x0, x1
	bcs	.Lnum_scale
	ldrb	w11, [x0]
	cmp	w11, 46
	ccmp	x7, 0, 0, eq
	beq	.Lnum_point
	sub	w11, w11, #48
	cmp	w11, 9
	bhi	.Lnum_power
	cmp	x5, 770
	bcs	.Lnum_beyond
	sub	x6, x6, x7
	orr	w12, w5, w11
	cbz	w12, .Lnum_next
	add	x5, x5, 1
	mov	x12, x2
.Lnum_times:
	cmp	x12, x3
	beq	.Lnum_carry
	ldr	w13, [x12]
	madd	x11, x13, x10, x11
	str	w11, [x12], 4
	lsr	x11, x11, 32
	b	.Lnum_times
.Lnum_carry:
	cbz	x11, .Lnum_next
	str	w11, [x3], 4
.Lnum_next:
	add	x0, x0, 1
	b	.Lnum_digit
.Lnum_point:
	mov	x7, 1
	b	.Lnum_next
.Lnum_beyond:
	orr	w8, w8, w11
	add	x6, x6, 1
	sub	x6, x6, x7
	b	.Lnum_next
.Lnum_power:
	cmp	w11, 53
	mov	w12, 21
	ccmp	w11, w12, 4, ne
	bne	.Lnum_scale
	add	x0, x0, 1
	cmp	x0, x1
	bcs	.Lnum_scale
	ldrb	w11, [x0]
	mov	w12, 43
	cmp	w11, 45
	cset	x14, eq
	ccmp	w11, w12, 4, ne
	cinc	x0, x0, eq
	mov	x13, 0
	mov	w15, 57600
	movk	w15, 0x5f5, lsl 16
.Lnum_power_digit:
	cmp	x0, x1
	bcs	.Lnum_power_end
	ldrb	w11, [x0], 1
	sub	w11, w11, #48
	cmp	w11, 9
	bhi	.Lnum_power_end
	cmp	x13, x15
	bcs	.Lnum_power_digit
	madd	x13, x13, x10, x11
	b	.Lnum_power_digit
.Lnum_power_end:
	cmp	x14, 0
	cneg	x13, x13, ne
	add	x6, x6, x13
.Lnum_scale:
	mov	x0, 0
	cbz	x5, .Lnum_end
	add	x12, x5, x6
	cmn	x12, #324
	ble	.Lnum_end
	mov	x0, 9218868437227405312
	cmp	x12, 309
	bgt	.Lnum_end
	sub	x4, x2, #12
	tbz	x6, 63, .Lnum_low
	mov	x11, -27
	mul	x11, x6, x11
	lsr	x11, x11, 8
	sub	x4, x4, x11, lsl 2
.Lnum_low:
	mov	x12, x4
.Lnum_clear:
	str	wzr, [x12], 4
	cmp	x12, x2
	bne	.Lnum_clear
	mov	w15, 51712
	movk	w15, 0x3b9a, lsl 16
.Lnum_ten:
	cbz	x6, .Lnum_round
	mov	x14, 1
	asr	x13, x6, 63
	orr	x7, x13, 1
.Lnum_step:
	mul	x14, x14, x10
	subs	x6, x6, x7
	ccmp	x14, x15, 2, ne
	bcc	.Lnum_step
	mov	x11, 0
	tbnz	x7, 63, .Lnum_parts
	mov	x12, x4
.Lnum_more_times:
	ldr	w13, [x12]
	madd	x11, x13, x14, x11
	str	w11, [x12], 4
	lsr	x11, x11, 32
	cmp	x12, x3
	bne	.Lnum_more_times
	cbz	x11, .Lnum_ten
	str	w11, [x3], 4
	b	.Lnum_ten
.Lnum_parts:
	mov	x12, x3
.Lnum_part:
	ldr	w13, [x12, -4]!
	orr	x13, x13, x11, lsl 32
	udiv	x17, x13, x14
	str	w17, [x12]
	msub	x11, x17, x14, x13
	cmp	x12, x4
	bne	.Lnum_part
	orr	w8, w8, w11
	ldr	w13, [x3, -4]
	cbnz	w13, .Lnum_ten
	sub	x3, x3, #4
	b	.Lnum_ten
.Lnum_round:
	// x11 the top 64 bits, x14 the exponent, x13 how many bits are too many
	ldur	x11, [x3, -8]
	clz	x13, x11
	ldr	w12, [x3, -12]
	lsl	x12, x12, x13
	lsl	x11, x11, x13
	orr	x11, x11, x12, lsr 32
	orr	w8, w8, w12
	sub	x12, x3, #12
.Lnum_below:
	cmp	x12, x4
	bls	.Lnum_exponent
	ldr	w14, [x12, -4]!
	orr	w8, w8, w14
	b	.Lnum_below
.Lnum_exponent:
	sub	x14, x3, x2
	lsl	x14, x14, 3
	add	x14, x14, 1021
	subs	x14, x14, x13
	mov	x13, 11
	bge	.Lnum_normal
	sub	x13, x13, x14
	mov	x14, 0
.Lnum_normal:
	cmp	x14, 2045
	bgt	.Lnum_end
	mov	x0, 0
	cmp	x13, 64
	bhi	.Lnum_end
	beq	.Lnum_nearest
	lsr	x0, x11, x13
	neg	x13, x13
	lsl	x11, x11, x13
.Lnum_nearest:
	add	x0, x0, x14, lsl 52
	tbz	x11, 63, .Lnum_end
	and	x12, x0, 1
	orr	x12, x12, x8
	orr	x12, x12, x11, lsl 1
	cmp	x12, 0
	cinc	x0, x0, ne
.Lnum_end:
	orr	x0, x0, x9
	add	sp, sp, 800
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE66:
	.size	sdev_num, .-sdev_num
	.align	2
	.p2align 4,,11
	.global	sdev_int
	.type	sdev_int, %function
sdev_int:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
	ldr	x1, [x0], 8
	add	x1, x0, x1
	mov	x2, 0
	mov	x3, 0
	mov	x4, 10
.Lint_space:
	cmp	x0, x1
	bcs	.Lint_end
	ldrb	w5, [x0], 1
	cmp	w5, 32
	ccmp	w5, 13, 4, ne
	ccmp	w5, 10, 4, ne
	ccmp	w5, 9, 4, ne
	beq	.Lint_space
	cmp	w5, 45
	bne	.Lint_digit
	mov	x3, 1
.Lint_next:
	cmp	x0, x1
	bcs	.Lint_end
	ldrb	w5, [x0], 1
.Lint_digit:
	sub	w5, w5, #48
	cmp	w5, 9
	bhi	.Lint_end
	madd	x2, x2, x4, x5
	b	.Lint_next
.Lint_end:
	cmp	x3, 0
	cneg	x0, x2, ne
	ret
	.size	sdev_int, .-sdev_int
	.align	2
	.p2align 4,,11
	.global	sdev_range
	.type	sdev_range, %function
sdev_range:
.LFB67:
	.cfi_startproc
	cmp	x0, 0
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	csel	x12, x0, xzr, ge
	mov	x13, x0
	add	x0, x12, 1
	mov	x29, sp
	lsl	x0, x0, 3
	bl	sdev_alloc
	str	x12, [x0]
	cmp	x13, 0
	ble	.L483
	mov	x1, 0
	.p2align 3,,7
.L485:
	mov	x2, x1
	add	x1, x1, 1
	str	x2, [x0, x1, lsl 3]
	cmp	x1, x12
	blt	.L485
.L483:
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE67:
	.size	sdev_range, .-sdev_range
	.align	2
	.p2align 4,,11
	.global	sdev_sum
	.type	sdev_sum, %function
sdev_sum:
.LFB68:
	.cfi_startproc
	mov	x1, x0
	mov	x0, 0
	ldr	x3, [x1]
	cmp	x3, 0
	ble	.L488
	add	x3, x1, x3, lsl 3
	.p2align 3,,7
.L490:
	ldr	x2, [x1, 8]!
	add	x0, x0, x2
	cmp	x1, x3
	bne	.L490
.L488:
	ret
	.cfi_endproc
.LFE68:
	.size	sdev_sum, .-sdev_sum
	.align	2
	.p2align 4,,11
	.global	sdev_try_push
	.type	sdev_try_push, %function
sdev_try_push:
.LFB69:
	.cfi_startproc
	adrp	x3, .LANCHOR0
	add	x3, x3, :lo12:.LANCHOR0
	ldr	x4, [x3, 24]
	tbnz	x4, 15, sdev_too_deep
	add	x6, x4, x4, lsl 1
	adrp	x5, sdev_handlers
	add	x5, x5, :lo12:sdev_handlers
	add	x8, x6, 1
	add	x7, x6, 2
	add	x4, x4, 1
	str	x4, [x3, 24]
	str	x0, [x5, x6, lsl 3]
	str	x1, [x5, x8, lsl 3]
	str	x2, [x5, x7, lsl 3]
	ret
	.cfi_endproc
.LFE69:
	.size	sdev_try_push, .-sdev_try_push
	.align	2
	.p2align 4,,11
	.global	sdev_try_pop
	.type	sdev_try_pop, %function
sdev_try_pop:
.LFB70:
	.cfi_startproc
	adrp	x0, .LANCHOR0
	add	x0, x0, :lo12:.LANCHOR0
	ldr	x1, [x0, 24]
	cmp	x1, 0
	ble	.L495
	sub	x1, x1, #1
	str	x1, [x0, 24]
.L495:
	ret
	.cfi_endproc
.LFE70:
	.size	sdev_try_pop, .-sdev_try_pop
	.align	2
	.p2align 4,,11
	.global	sdev_uncaught
	.type	sdev_uncaught, %function
sdev_uncaught:
.LFB71:
	.cfi_startproc
	adrp	x2, .LANCHOR1
	add	x2, x2, :lo12:.LANCHOR1
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x1, x0
	add	x0, x2, 16
	mov	x29, sp
	bl	sdev_concat
	cbz	x0, .L498
	mov	x1, x0
	ldr	x2, [x1], 8
	cmp	x2, 0
	bgt	.L499
	b	.L498
	.p2align 2,,3
.L508:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L498
.L499:
	mov	x8, 64
	mov	x0, 1
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L508
.L498:
	adrp	x1, .LC8
	mov	x2, 1
	add	x1, x1, :lo12:.LC8
	b	.L501
	.p2align 2,,3
.L509:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L500
.L501:
	mov	x8, 64
	mov	x0, 1
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L509
.L500:
	mov	x8, 93
	mov	x0, 1
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE71:
	.size	sdev_uncaught, .-sdev_uncaught
	.align	2
	.p2align 4,,11
	.global	sdev_div_zero
	.type	sdev_div_zero, %function
sdev_div_zero:
.LFB73:
	.cfi_startproc
	mov	x8, 172
	mov	x0, 0
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x8, 129
	mov	x1, 8
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x8, 93
	mov	x0, 136
	mov	x1, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	ret
	.cfi_endproc
.LFE73:
	.size	sdev_div_zero, .-sdev_div_zero
	.align	2
	.p2align 4,,11
	.global	sdev_cstr
	.type	sdev_cstr, %function
sdev_cstr:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
.LFB74:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	cbz	x0, .L512
	mov	x12, x0
	ldr	x0, [x0]
	add	x0, x0, 1
	bl	sdev_alloc
	ldr	x2, [x12]
	cmp	x2, 0
	ble	.L513
	add	x3, x12, 8
	mov	x1, 0
	.p2align 3,,7
.L514:
	ldrb	w2, [x3, x1]
	strb	w2, [x0, x1]
	add	x1, x1, 1
	ldr	x2, [x12]
	cmp	x2, x1
	bgt	.L514
.L513:
	add	x2, x0, x2
	strb	wzr, [x2]
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L512:
	.cfi_restore_state
	mov	x0, 1
	bl	sdev_alloc
	mov	x2, x0
	strb	wzr, [x2]
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE74:
	.size	sdev_cstr, .-sdev_cstr
	.align	2
	.p2align 4,,11
	.global	sdev_from_cstr
	.type	sdev_from_cstr, %function
sdev_from_cstr:
.LFB75:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x14, x0
	mov	x29, sp
	ldrb	w0, [x0]
	cbz	w0, .L520
	mov	x12, 0
	.p2align 3,,7
.L521:
	mov	x13, x12
	add	x12, x12, 1
	ldrb	w0, [x14, x12]
	cbnz	w0, .L521
	add	x0, x13, 9
	bl	sdev_alloc
	mov	x4, x0
	mov	x1, 0
	str	x12, [x4], 8
	.p2align 3,,7
.L524:
	ldrb	w3, [x14, x1]
	cmp	x13, x1
	strb	w3, [x4, x1]
	add	x1, x1, 1
	bne	.L524
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L520:
	.cfi_restore_state
	mov	x0, 8
	bl	sdev_alloc
	str	xzr, [x0]
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE75:
	.size	sdev_from_cstr, .-sdev_from_cstr
	.align	2
	.p2align 4,,11
	.global	sdev_args
	.type	sdev_args, %function
sdev_args:
.LFB79:
	.cfi_startproc
	stp	x29, x30, [sp, -32]!
	.cfi_def_cfa_offset 32
	.cfi_offset 29, -32
	.cfi_offset 30, -24
	mov	x29, sp
	stp	x19, x20, [sp, 16]
	.cfi_offset 19, -16
	.cfi_offset 20, -8
	adrp	x20, .LANCHOR0
	add	x20, x20, :lo12:.LANCHOR0
	ldr	x12, [x20, 1568]
	subs	x19, x12, #1
	csel	x19, x19, xzr, pl
	add	x0, x19, 1
	lsl	x0, x0, 3
	bl	sdev_alloc
	str	x19, [x0]
	mov	x18, x0
	cmp	x12, 1
	ble	.L529
	mov	x15, 0
	.p2align 3,,7
.L536:
	ldr	x0, [x20, 1576]
	add	x15, x15, 1
	ldr	x14, [x0, x15, lsl 3]
	ldrb	w0, [x14]
	cbz	w0, .L531
	mov	x12, 0
	.p2align 3,,7
.L532:
	mov	x13, x12
	add	x12, x12, 1
	ldrb	w1, [x14, x12]
	cbnz	w1, .L532
	add	x0, x13, 9
	bl	sdev_alloc
	mov	x4, x0
	mov	x1, 0
	str	x12, [x4], 8
	.p2align 3,,7
.L535:
	ldrb	w3, [x14, x1]
	cmp	x13, x1
	strb	w3, [x4, x1]
	add	x1, x1, 1
	bne	.L535
	str	x0, [x18, x15, lsl 3]
	cmp	x15, x19
	blt	.L536
.L529:
	ldp	x19, x20, [sp, 16]
	mov	x0, x18
	ldp	x29, x30, [sp], 32
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_restore 19
	.cfi_restore 20
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L531:
	.cfi_restore_state
	mov	x0, 8
	bl	sdev_alloc
	str	xzr, [x0]
	str	x0, [x18, x15, lsl 3]
	cmp	x15, x19
	blt	.L536
	b	.L529
	.cfi_endproc
.LFE79:
	.size	sdev_args, .-sdev_args
	.align	2
	.p2align 4,,11
	.global	sdev_append_file
	.type	sdev_append_file, %function
sdev_append_file:
	mov	x16, x30
	bl	text_x0
	bl	text_x1
	mov	x30, x16
.LFB86:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x13, x1
	mov	x29, sp
	bl	sdev_cstr
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	cmp	x13, 0
	adrp	x2, .LANCHOR1
	add	x2, x2, :lo12:.LANCHOR1
	csel	x2, x2, x13, eq
	mov	x1, 1089
	b	write_to
	.cfi_endproc
.LFE86:
	.size	sdev_append_file, .-sdev_append_file
	.section	.rodata.str1.8
	.align	3
.LC12:
	.string	"sdev:err"
	.align	3
.LC13:
	.string	"sdev:exit:"
	.align	3
.LC14:
	.string	"sdev:append:"
	.align	3
.LC15:
	.string	"sdev:rm:"
	.text
	.align	2
	.p2align 4,,11
	.global	sdev_write_file
	.type	sdev_write_file, %function
sdev_write_file:
	mov	x16, x30
	bl	text_x0
	bl	text_x1
	mov	x30, x16
.LFB87:
	.cfi_startproc
	mov	x15, x1
	cbz	x0, .L570
	ldr	x2, [x0]
.L547:
	cmp	x15, 0
	adrp	x1, .LANCHOR1
	add	x1, x1, :lo12:.LANCHOR1
	adrp	x5, .LC12
	csel	x15, x1, x15, eq
	add	x5, x5, :lo12:.LC12
	mov	x4, 0
	.p2align 3,,7
.L549:
	add	x4, x4, 1
	ldrb	w3, [x5, x4]
	cbnz	w3, .L549
	mov	x3, 0
	cmp	x4, x2
	beq	.L551
.L550:
	adrp	x1, .LC13
	add	x1, x1, :lo12:.LC13
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	.p2align 3,,7
.L557:
	mov	x5, x3
	add	x3, x3, 1
	ldrb	w4, [x1, x3]
	cbnz	w4, .L557
	cmp	x2, x3
	blt	.L576
	add	x6, x5, 2
	adrp	x7, .LC13-1
	add	x5, x0, 7
	add	x7, x7, :lo12:.LC13-1
	mov	x3, 1
	b	.L559
	.p2align 2,,3
.L599:
	cmp	x6, x3
	beq	.L598
.L559:
	ldrb	w1, [x5, x3]
	ldrb	w4, [x7, x3]
	add	x3, x3, 1
	cmp	w1, w4
	beq	.L599
.L576:
	adrp	x5, .LC14
	add	x5, x5, :lo12:.LC14
	mov	x3, 0
	.p2align 3,,7
.L562:
	mov	x4, x3
	add	x3, x3, 1
	ldrb	w1, [x5, x3]
	cbnz	w1, .L562
	cmp	x2, x3
	blt	.L578
	adrp	x7, .LC14-1
	add	x1, x4, 2
	add	x5, x0, 7
	add	x7, x7, :lo12:.LC14-1
	mov	x3, 1
	b	.L564
	.p2align 2,,3
.L601:
	cmp	x1, x3
	beq	.L600
.L564:
	ldrb	w6, [x5, x3]
	ldrb	w4, [x7, x3]
	add	x3, x3, 1
	cmp	w6, w4
	beq	.L601
.L578:
	adrp	x5, .LC15
	add	x5, x5, :lo12:.LC15
	mov	x3, 0
	.p2align 3,,7
.L566:
	mov	x4, x3
	add	x3, x3, 1
	ldrb	w1, [x5, x3]
	cbnz	w1, .L566
	cmp	x2, x3
	blt	.L567
	adrp	x7, .LC15-1
	add	x1, x4, 2
	add	x5, x0, 7
	add	x7, x7, :lo12:.LC15-1
	mov	x3, 1
	b	.L568
	.p2align 2,,3
.L603:
	cmp	x1, x3
	beq	.L602
.L568:
	ldrb	w6, [x5, x3]
	ldrb	w4, [x7, x3]
	add	x3, x3, 1
	cmp	w6, w4
	beq	.L603
.L567:
	bl	sdev_cstr
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	mov	x2, x15
	mov	x1, 577
	b	write_to
	.p2align 2,,3
.L551:
	mov	x4, x3
	add	x3, x3, 1
	ldrb	w1, [x5, x3]
	cbnz	w1, .L551
	cmp	x3, x2
	bgt	.L574
	adrp	x7, .LC12-1
	add	x4, x4, 2
	add	x5, x0, 7
	add	x7, x7, :lo12:.LC12-1
	mov	x1, 1
	b	.L552
	.p2align 2,,3
.L605:
	cmp	x1, x4
	beq	.L604
.L552:
	ldrb	w6, [x5, x1]
	ldrb	w3, [x7, x1]
	add	x1, x1, 1
	cmp	w6, w3
	beq	.L605
.L574:
	mov	x3, 0
	b	.L550
	.p2align 2,,3
.L570:
	adrp	x0, .LANCHOR1
	mov	x2, 0
	add	x0, x0, :lo12:.LANCHOR1
	b	.L547
	.p2align 2,,3
.L604:
	mov	x1, x15
	ldr	x2, [x1], 8
	cmp	x2, 0
	bgt	.L556
.L596:
	mov	x0, 1
	ret
	.p2align 2,,3
.L606:
	add	x1, x1, x0
	cmp	x2, 0
	ble	.L596
.L556:
	mov	x8, 64
	mov	x0, 2
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	sub	x2, x2, x0
	cmp	x0, 0
	bgt	.L606
	b	.L596
	.p2align 2,,3
.L598:
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	sub	x2, x2, #10
	mov	x1, 10
	bl	sdev_substr
	bl	sdev_int
	fmov	d0, x0
	adrp	x0, .LANCHOR0+1584
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	str	d0, [x0, #:lo12:.LANCHOR0+1584]
	mov	x0, 1
	ret
	.p2align 2,,3
.L602:
	.cfi_restore_state
	sub	x2, x2, #8
	mov	x1, 8
	bl	sdev_substr
	bl	sdev_cstr
	mov	x1, x0
	mov	x8, 35
	mov	x0, -100
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x0, 1
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L600:
	.cfi_restore_state
	sub	x2, x2, #12
	mov	x1, 12
	bl	sdev_substr
	bl	sdev_cstr
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	mov	x2, x15
	mov	x1, 1089
	b	write_to
	.cfi_endproc
.LFE87:
	.size	sdev_write_file, .-sdev_write_file
	.section	.rodata.str1.8
	.align	3
.LC16:
	.string	"<stdin>"
	.align	3
.LC17:
	.string	"sdev:args"
	.align	3
.LC18:
	.string	"sdev:cwd"
	.align	3
.LC19:
	.string	"sdev:run:"
	.align	3
.LC20:
	.string	"/bin/sh"
	.align	3
.LC21:
	.string	"-c"
	.align	3
.LC22:
	.string	"sdev:exec:"
	.align	3
.LC23:
	.string	"sdev:ls:"
	.text
	.align	2
	.p2align 4,,11
	.global	sdev_read_file
	.type	sdev_read_file, %function
sdev_read_file:
	mov	x16, x30
	bl	text_x0
	mov	x30, x16
.LFB84:
	.cfi_startproc
	cbz	x0, .L660
	ldr	x2, [x0]
.L608:
	adrp	x4, .LC16
	add	x4, x4, :lo12:.LC16
	mov	x1, 0
	.p2align 3,,7
.L609:
	add	x1, x1, 1
	ldrb	w3, [x4, x1]
	cbnz	w3, .L609
	mov	x3, 0
	cmp	x1, x2
	beq	.L719
.L610:
	adrp	x4, .LC17
	add	x4, x4, :lo12:.LC17
	stp	x29, x30, [sp, -128]!
	.cfi_def_cfa_offset 128
	.cfi_offset 29, -128
	.cfi_offset 30, -120
	mov	x29, sp
	.p2align 3,,7
.L614:
	add	x3, x3, 1
	ldrb	w1, [x4, x3]
	cbnz	w1, .L614
	mov	x1, 0
	cmp	x3, x2
	beq	.L616
.L615:
	adrp	x4, .LC18
	add	x4, x4, :lo12:.LC18
	.p2align 3,,7
.L619:
	add	x1, x1, 1
	ldrb	w3, [x4, x1]
	cbnz	w3, .L619
	mov	x3, 0
	cmp	x1, x2
	beq	.L720
.L620:
	adrp	x5, .LC19
	add	x5, x5, :lo12:.LC19
	.p2align 3,,7
.L625:
	mov	x4, x3
	add	x3, x3, 1
	ldrb	w1, [x5, x3]
	cbnz	w1, .L625
	cmp	x3, x2
	bgt	.L671
	adrp	x7, .LC19-1
	add	x4, x4, 2
	add	x6, x0, 7
	add	x7, x7, :lo12:.LC19-1
	mov	x1, 1
	b	.L627
	.p2align 2,,3
.L722:
	cmp	x4, x1
	beq	.L721
.L627:
	ldrb	w5, [x6, x1]
	ldrb	w3, [x7, x1]
	add	x1, x1, 1
	cmp	w5, w3
	beq	.L722
.L671:
	adrp	x5, .LC22
	add	x5, x5, :lo12:.LC22
	mov	x1, 0
	.p2align 3,,7
.L633:
	mov	x4, x1
	add	x1, x1, 1
	ldrb	w3, [x5, x1]
	cbnz	w3, .L633
	cmp	x1, x2
	bgt	.L673
	adrp	x7, .LC22-1
	add	x4, x4, 2
	add	x6, x0, 7
	add	x7, x7, :lo12:.LC22-1
	mov	x1, 1
	b	.L635
	.p2align 2,,3
.L724:
	cmp	x4, x1
	beq	.L723
.L635:
	ldrb	w5, [x6, x1]
	ldrb	w3, [x7, x1]
	add	x1, x1, 1
	cmp	w5, w3
	beq	.L724
.L673:
	adrp	x5, .LC23
	add	x5, x5, :lo12:.LC23
	mov	x1, 0
	.p2align 3,,7
.L640:
	mov	x4, x1
	add	x1, x1, 1
	ldrb	w3, [x5, x1]
	cbnz	w3, .L640
	cmp	x1, x2
	bgt	.L641
	adrp	x7, .LC23-1
	add	x4, x4, 2
	add	x6, x0, 7
	add	x7, x7, :lo12:.LC23-1
	mov	x1, 1
	b	.L642
	.p2align 2,,3
.L726:
	cmp	x4, x1
	beq	.L725
.L642:
	ldrb	w5, [x6, x1]
	ldrb	w3, [x7, x1]
	add	x1, x1, 1
	cmp	w5, w3
	beq	.L726
.L641:
	bl	sdev_cstr
	ldp	x29, x30, [sp], 128
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	b	read_regular
	.p2align 2,,3
.L616:
	.cfi_restore_state
	mov	x5, x1
	add	x1, x1, 1
	ldrb	w3, [x4, x1]
	cbnz	w3, .L616
	cmp	x1, x2
	bgt	.L666
	adrp	x7, .LC17-1
	add	x5, x5, 2
	add	x6, x0, 7
	add	x7, x7, :lo12:.LC17-1
	mov	x1, 1
	b	.L617
	.p2align 2,,3
.L728:
	cmp	x5, x1
	beq	.L727
.L617:
	ldrb	w4, [x6, x1]
	ldrb	w3, [x7, x1]
	add	x1, x1, 1
	cmp	w4, w3
	beq	.L728
.L666:
	mov	x1, 0
	b	.L615
	.p2align 2,,3
.L719:
	.cfi_def_cfa_offset 0
	.cfi_restore 29
	.cfi_restore 30
	mov	x1, 0
	.p2align 3,,7
.L611:
	mov	x5, x1
	add	x1, x1, 1
	ldrb	w3, [x4, x1]
	cbnz	w3, .L611
	cmp	x1, x2
	bgt	.L663
	adrp	x7, .LC16-1
	add	x5, x5, 2
	add	x6, x0, 7
	add	x7, x7, :lo12:.LC16-1
	mov	x1, 1
	b	.L612
	.p2align 2,,3
.L730:
	cmp	x5, x1
	beq	.L729
.L612:
	ldrb	w4, [x6, x1]
	ldrb	w3, [x7, x1]
	add	x1, x1, 1
	cmp	w4, w3
	beq	.L730
.L663:
	mov	x3, 0
	b	.L610
	.p2align 2,,3
.L729:
	adrp	x0, .LANCHOR0
	add	x0, x0, :lo12:.LANCHOR0
	ldr	x1, [x0, 1568]
	cmp	x1, 1
	ble	.L731
	ldr	x0, [x0, 1576]
	ldr	x0, [x0, 8]
	b	read_regular
	.p2align 2,,3
.L660:
	adrp	x0, .LANCHOR1
	mov	x2, 0
	add	x0, x0, :lo12:.LANCHOR1
	b	.L608
	.p2align 2,,3
.L731:
	mov	x1, 4194304
	mov	w0, 0
	b	read_fd_all
	.p2align 2,,3
.L720:
	.cfi_def_cfa_offset 128
	.cfi_offset 29, -128
	.cfi_offset 30, -120
	mov	x1, 0
	.p2align 3,,7
.L621:
	mov	x5, x1
	add	x1, x1, 1
	ldrb	w3, [x4, x1]
	cbnz	w3, .L621
	cmp	x1, x2
	bgt	.L669
	adrp	x7, .LC18-1
	add	x5, x5, 2
	add	x6, x0, 7
	add	x7, x7, :lo12:.LC18-1
	mov	x1, 1
	b	.L622
	.p2align 2,,3
.L733:
	cmp	x5, x1
	beq	.L732
.L622:
	ldrb	w4, [x6, x1]
	ldrb	w3, [x7, x1]
	add	x1, x1, 1
	cmp	w4, w3
	beq	.L733
.L669:
	mov	x3, 0
	b	.L620
.L732:
	mov	x0, 4096
	bl	sdev_alloc
	mov	x8, 17
	mov	x6, x0
	mov	x1, 4096
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	tbnz	x0, #63, .L717
	ldp	x29, x30, [sp], 128
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	mov	x0, x6
	b	sdev_from_cstr
.L727:
	.cfi_restore_state
	bl	sdev_args
	ldp	x29, x30, [sp], 128
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	adrp	x1, .LANCHOR1
	add	x1, x1, :lo12:.LANCHOR1
	add	x1, x1, 328
	b	sdev_join
.L721:
	.cfi_restore_state
	sub	x2, x2, #9
	mov	x1, 9
	adrp	x18, .LANCHOR1
	add	x18, x18, :lo12:.LANCHOR1
	stp	x19, x20, [sp, 16]
	.cfi_offset 20, -104
	.cfi_offset 19, -112
	bl	sdev_substr
	add	x1, x18, 328
	mov	x15, x0
	bl	sdev_index_of
	mov	x19, x0
	tbnz	x0, #63, .L734
	mov	x2, x19
	mov	x1, 0
	mov	x0, x15
	bl	sdev_substr
	bl	sdev_cstr
	mov	x20, x0
	ldr	x2, [x15]
	mov	x0, x15
	add	x1, x19, 1
	sub	x2, x2, x19
	sub	x2, x2, #1
	bl	sdev_substr
	mov	x15, x0
.L629:
	mov	x8, 172
	mov	x0, 0
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	bl	sdev_str_int
	mov	x1, x0
	add	x0, x18, 40
	bl	sdev_concat
	add	x1, x18, 72
	bl	sdev_concat
	mov	x1, x15
	mov	x19, x0
	bl	sdev_write_file
	cbz	x0, .L718
	mov	x0, x19
	bl	sdev_cstr
	mov	x8, 220
	mov	x7, x0
	mov	x1, 0
	mov	x0, 17
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x6, x0
	cmp	x0, 0
	blt	.L718
	add	x14, sp, 72
	bne	.L632
	adrp	x2, .LANCHOR0
	add	x2, x2, :lo12:.LANCHOR0
	add	x18, x18, 96
	adrp	x0, .LC20
	adrp	x1, .LC21
	add	x0, x0, :lo12:.LC20
	ldr	x9, [x2, 1576]
	add	x1, x1, :lo12:.LC21
	stp	x0, x1, [sp, 72]
	mov	x8, 221
	mov	x1, x14
	str	x18, [sp, 88]
	ldr	x2, [x2, 1592]
	ldr	x9, [x9]
	stp	x9, x20, [sp, 96]
	stp	x7, xzr, [sp, 112]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x8, 93
	mov	x0, 127
	mov	x1, 0
	mov	x2, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
.L632:
	mov	x0, x6
	mov	x1, x14
	mov	x8, 260
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
	str	wzr, [sp, 72]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	ldp	x19, x20, [sp, 16]
	.cfi_restore 20
	.cfi_restore 19
	ldrb	w0, [sp, 73]
	ldp	x29, x30, [sp], 128
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	b	sdev_str_int
.L723:
	.cfi_def_cfa_offset 128
	.cfi_offset 29, -128
	.cfi_offset 30, -120
	sub	x2, x2, #10
	mov	x1, 10
	bl	sdev_substr
	bl	sdev_cstr
	mov	x6, x0
	mov	x8, 59
	add	x0, sp, 64
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	tbz	x0, #63, .L709
.L717:
	mov	x0, 8
	bl	sdev_alloc
	mov	x18, x0
	str	xzr, [x0]
.L607:
	mov	x0, x18
	ldp	x29, x30, [sp], 128
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
.L709:
	.cfi_restore_state
	mov	x8, 220
	mov	x0, 17
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x15, x0
	cmp	x0, 0
	blt	.L717
	add	x14, sp, 72
	bne	.L639
	mov	x8, 57
	ldrsw	x0, [sp, 64]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x8, 24
	mov	x1, 1
	ldrsw	x0, [sp, 68]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x1, 2
	ldrsw	x0, [sp, 68]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x8, 57
	mov	x1, 0
	ldrsw	x0, [sp, 68]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	adrp	x2, .LANCHOR0+1592
	adrp	x0, .LC20
	add	x0, x0, :lo12:.LC20
	str	x0, [sp, 72]
	adrp	x7, .LC21
	mov	x1, x14
	add	x7, x7, :lo12:.LC21
	mov	x8, 221
	ldr	x2, [x2, #:lo12:.LANCHOR0+1592]
	stp	x7, x6, [x14, 8]
	str	xzr, [x14, 24]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x8, 93
	mov	x0, 127
	mov	x1, 0
	mov	x2, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
.L639:
	ldrsw	x0, [sp, 68]
	mov	x8, 57
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	ldr	w0, [sp, 64]
	mov	x1, 1048576
	bl	read_fd_all
	mov	x18, x0
	mov	x8, 57
	ldrsw	x0, [sp, 64]
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x8, 260
	mov	x0, x15
	mov	x1, x14
	str	wzr, [sp, 72]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	ldrb	w0, [sp, 73]
	bl	sdev_str_int
	adrp	x1, .LANCHOR1
	add	x1, x1, :lo12:.LANCHOR1
	add	x1, x1, 328
	bl	sdev_concat
	mov	x1, x18
	bl	sdev_concat
	mov	x18, x0
	b	.L607
.L734:
	.cfi_offset 19, -112
	.cfi_offset 20, -104
	mov	x0, 1
	bl	sdev_alloc
	mov	x20, x0
	strb	wzr, [x0]
	b	.L629
.L718:
	ldp	x19, x20, [sp, 16]
	.cfi_restore 20
	.cfi_restore 19
	mov	x0, 1
	ldp	x29, x30, [sp], 128
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	b	sdev_str_int
.L725:
	.cfi_def_cfa_offset 128
	.cfi_offset 29, -128
	.cfi_offset 30, -120
	sub	x2, x2, #8
	mov	x1, 8
	stp	x21, x22, [sp, 32]
	.cfi_offset 22, -88
	.cfi_offset 21, -96
	bl	sdev_substr
	bl	sdev_cstr
	mov	x1, x0
	mov	x8, 56
	mov	x0, -100
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x22, x0
	tbnz	x0, #63, .L735
	mov	x0, 32768
	stp	x19, x20, [sp, 16]
	.cfi_offset 20, -104
	.cfi_offset 19, -112
	bl	sdev_alloc
	mov	x19, x0
	mov	x0, 8
	bl	sdev_alloc
	mov	x18, x0
	mov	x1, x19
	mov	x0, x22
	mov	x8, 61
	mov	x2, 32768
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
	str	xzr, [x18]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x20, x0
	cmp	x0, 0
	ble	.L644
	adrp	x21, .LANCHOR1
	add	x21, x21, :lo12:.LANCHOR1
	add	x21, x21, 328
	str	x23, [sp, 48]
	.cfi_offset 23, -80
	.p2align 3,,7
.L649:
	mov	x15, 0
	b	.L648
	.p2align 2,,3
.L647:
	mov	x0, x18
	mov	x1, x14
	bl	sdev_concat
	mov	x18, x0
.L646:
	add	x15, x15, x23
	cmp	x15, x20
	bge	.L736
.L648:
	add	x1, x15, 19
	add	x2, x19, x15
	add	x3, x19, x1
	mov	x0, x3
	ldrb	w4, [x19, x1]
	ldrh	w23, [x2, 16]
	cmp	w4, 46
	bne	.L645
	ldrb	w1, [x3, 1]
	cbz	w1, .L646
	cmp	w1, 46
	beq	.L737
.L645:
	bl	sdev_from_cstr
	mov	x14, x0
	ldr	x1, [x18]
	cbz	x1, .L647
	mov	x0, x18
	mov	x1, x21
	bl	sdev_concat
	mov	x18, x0
	b	.L647
	.p2align 2,,3
.L736:
	mov	x0, x22
	mov	x1, x19
	mov	x8, 61
	mov	x2, 32768
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x20, x0
	cmp	x0, 0
	bgt	.L649
	ldr	x23, [sp, 48]
	.cfi_restore 23
.L644:
	mov	x0, x22
	mov	x8, 57
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	ldp	x19, x20, [sp, 16]
	.cfi_restore 20
	.cfi_restore 19
	ldp	x21, x22, [sp, 32]
	.cfi_restore 22
	.cfi_restore 21
	b	.L607
	.p2align 2,,3
.L737:
	.cfi_offset 19, -112
	.cfi_offset 20, -104
	.cfi_offset 21, -96
	.cfi_offset 22, -88
	.cfi_offset 23, -80
	ldrb	w1, [x3, 2]
	cbz	w1, .L646
	b	.L645
.L735:
	.cfi_restore 19
	.cfi_restore 20
	.cfi_restore 23
	mov	x0, 8
	bl	sdev_alloc
	ldp	x21, x22, [sp, 32]
	.cfi_restore 22
	.cfi_restore 21
	mov	x18, x0
	str	xzr, [x0]
	b	.L607
	.cfi_endproc
.LFE84:
	.size	sdev_read_file, .-sdev_read_file
	.align	2
	.p2align 4,,11
	.global	sdev_file_exists
	.type	sdev_file_exists, %function
sdev_file_exists:
.LFB88:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	bl	sdev_cstr
	mov	x1, x0
	mov	x8, 48
	mov	x0, -100
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	cmp	x0, 0
	cset	x0, eq
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE88:
	.size	sdev_file_exists, .-sdev_file_exists
	.align	2
	.p2align 4,,11
	.global	sdev_input
	.type	sdev_input, %function
sdev_input:
.LFB89:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x0, 4096
	mov	x29, sp
	bl	sdev_alloc
	mov	x7, x0
	add	x1, x0, 8
	mov	x6, 0
	b	.L742
	.p2align 2,,3
.L748:
	ldrb	w2, [x1]
	add	x1, x1, 1
	cmp	w2, 10
	beq	.L741
	add	x6, x6, 1
	cmp	x6, 4088
	beq	.L741
.L742:
	mov	x8, 63
	mov	x0, 0
	mov	x2, 1
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	cmp	x0, x2
	beq	.L748
.L741:
	str	x6, [x7]
	mov	x0, x7
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.cfi_endproc
.LFE89:
	.size	sdev_input, .-sdev_input
	.align	2
	.p2align 4,,11
	.global	sdev_env
	.type	sdev_env, %function
sdev_env:
.LFB90:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x29, sp
	bl	sdev_cstr
	adrp	x1, .LANCHOR0+1592
	ldr	x6, [x1, #:lo12:.LANCHOR0+1592]
	ldr	x5, [x6]
	cbz	x5, .L750
	ldrb	w7, [x0]
	cbz	w7, .L759
	.p2align 3,,7
.L758:
	mov	w3, w7
	mov	x1, 0
	b	.L757
	.p2align 2,,3
.L753:
	ldrb	w3, [x0, x2]
	cbz	w3, .L752
.L757:
	ldrb	w4, [x5, x1]
	add	x2, x1, 1
	mov	x1, x2
	cmp	w4, w3
	beq	.L753
	ldr	x5, [x6, 8]!
	cbnz	x5, .L758
.L750:
	mov	x0, 8
	bl	sdev_alloc
	str	xzr, [x0]
	ldp	x29, x30, [sp], 16
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L752:
	.cfi_restore_state
	add	x1, x5, x2
	ldrb	w1, [x1]
	cmp	w1, 61
	beq	.L770
.L755:
	ldr	x5, [x6, 8]!
	cbz	x5, .L750
	cbnz	w7, .L758
.L759:
	mov	x1, x5
	mov	x2, 0
	ldrb	w1, [x1]
	cmp	w1, 61
	bne	.L755
.L770:
	ldp	x29, x30, [sp], 16
	.cfi_restore 30
	.cfi_restore 29
	.cfi_def_cfa_offset 0
	add	x2, x2, 1
	add	x0, x5, x2
	b	sdev_from_cstr
	.cfi_endproc
.LFE90:
	.size	sdev_env, .-sdev_env
	.align	2
	.p2align 4,,11
	.global	sdev_exit
	.type	sdev_exit, %function
sdev_exit:
.LFB91:
	.cfi_startproc
	mov	x8, 93
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
.L772:
	b	.L772
	.cfi_endproc
.LFE91:
	.size	sdev_exit, .-sdev_exit
	.align	2
	.p2align 4,,11
	.global	sdev_now_ms
	.type	sdev_now_ms, %function
sdev_now_ms:
.LFB92:
	.cfi_startproc
	sub	sp, sp, #16
	.cfi_def_cfa_offset 16
	mov	x8, 113
	mov	x0, 0
	mov	x1, sp
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
	stp	xzr, xzr, [sp]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	ldp	x3, x0, [sp]
	mov	x2, 13531
	movk	x2, 0xd7b6, lsl 16
	add	sp, sp, 16
	.cfi_def_cfa_offset 0
	movk	x2, 0xde82, lsl 32
	movk	x2, 0x431b, lsl 48
	lsl	x1, x3, 5
	smulh	x2, x0, x2
	sub	x1, x1, x3
	asr	x2, x2, 18
	add	x1, x3, x1, lsl 2
	sub	x0, x2, x0, asr 63
	add	x0, x0, x1, lsl 3
	ret
	.cfi_endproc
.LFE92:
	.size	sdev_now_ms, .-sdev_now_ms
	.align	2
	.p2align 4,,11
	.global	sdev_sleep_ms
	.type	sdev_sleep_ms, %function
sdev_sleep_ms:
.LFB93:
	.cfi_startproc
	cmp	x0, 0
	ble	.L778
	mov	x6, 63439
	mov	x9, x0
	movk	x6, 0xe353, lsl 16
	sub	sp, sp, #16
	.cfi_def_cfa_offset 16
	movk	x6, 0x9ba5, lsl 32
	mov	x10, 16960
	movk	x6, 0x20c4, lsl 48
	movk	x10, 0xf, lsl 16
	mov	x8, 101
	mov	x0, sp
	smulh	x6, x9, x6
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
	asr	x6, x6, 7
	sub	x6, x6, x9, asr 63
	str	x6, [sp]
	lsl	x7, x6, 5
	sub	x7, x7, x6
	add	x6, x6, x7, lsl 2
	sub	x6, x9, x6, lsl 3
	mul	x6, x6, x10
	str	x6, [sp, 8]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	add	sp, sp, 16
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L778:
	ret
	.cfi_endproc
.LFE93:
	.size	sdev_sleep_ms, .-sdev_sleep_ms
	.align	2
	.p2align 4,,11
	.global	sdev_init
	.type	sdev_init, %function
sdev_init:
.LFB94:
	.cfi_startproc
	mov	x6, x0
	adrp	x7, .LANCHOR0
	add	x7, x7, :lo12:.LANCHOR0
	mov	x8, 222
	mov	x0, 0
	mov	x1, 67108864
	ldr	x10, [x6], 8
	mov	x2, 3
	mov	x3, 16418
	mov	x4, -1
	add	x9, x10, 1
	mov	x5, 0
	str	x10, [x7, 1568]
	str	x6, [x7, 1576]
	add	x6, x6, x9, lsl 3
	str	x6, [x7, 1592]
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x6, x0
	cmn	x0, #4095
	bcs	.L783
	add	x1, x6, #0x40, lsl #12
	adrp	x2, sdev_stack_low
	str	x1, [x2, #:lo12:sdev_stack_low]
	mov	x0, 67108864
	add	x0, x6, x0
	ret
	.p2align 2,,3
.L783:
	mov	x8, 93
	mov	x0, 1
	mov	x1, 0
	mov	x2, 0
	mov	x3, 0
	mov	x4, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
	mov	x0, 67108864
	add	x0, x6, x0
	ret
	.cfi_endproc
.LFE94:
	.size	sdev_init, .-sdev_init
	.align	2
	.p2align 4,,11
	.global	sdev_finish
	.type	sdev_finish, %function
sdev_finish:
.LFB95:
	.cfi_startproc
	adrp	x0, .LANCHOR0+1584
	mov	x8, 93
	mov	x1, 0
	mov	x2, 0
	ldr	x0, [x0, #:lo12:.LANCHOR0+1584]
	mov	x3, 0
	mov	x4, 0
	mov	x5, 0
#APP
// 64 "/home/user/sdev-web/src/lang-bridge/native/runtime-arm64.c" 1
	svc #0
// 0 "" 2
#NO_APP
.L785:
	b	.L785
	.cfi_endproc
.LFE95:
	.size	sdev_finish, .-sdev_finish
	.global	sdev_exit_code
	.global	sdev_rng
	.global	sdev_hstack
	.global	sdev_hdepth
	.global	sdev_envp
	.global	sdev_argv
	.global	sdev_argc
	.global	sdev_heap_end
	.global	sdev_heap_ptr
	.section	.rodata.cst8,"aM",@progbits,8
	.align	3
.LC0:
	.word	1697350398
	.word	1073157447
	.align	3
.LC1:
	.word	-18874368
	.word	1072049730
	.align	3
.LC2:
	.word	897137782
	.word	1038760431
	.align	3
.LC3:
	.word	1719614413
	.word	1073127582
	.align	3
.LC4:
	.word	1841940611
	.word	1071931184
	.align	3
.LC5:
	.word	1413480448
	.word	1073291771
	.align	3
.LC6:
	.word	442655537
	.word	1037087841
	.align	3
.LC7:
	.word	771977331
	.word	1000544650
	.section	.rodata.cst16,"aM",@progbits,16
	.align	4
.LC9:
	.xword	0
	.xword	5999996840648330565
	.section	.rodata.cst8
	.align	3
.LC10:
	.word	1717986918
	.word	1082535526
	.align	3
.LC11:
	.word	-1717986918
	.word	-1064875623
	.section	.rodata
	.align	4
	.set	.LANCHOR1,. + 0
	.type	EMPTY, %object
	.size	EMPTY, 16
EMPTY:
	.zero	16
	.type	UNCAUGHT, %object
	.size	UNCAUGHT, 24
UNCAUGHT:
	.xword	10
	.string	"uncaught: "
	.zero	5
	.type	PRE.1, %object
	.size	PRE.1, 32
PRE.1:
	.xword	17
	.string	"/tmp/sdev-cx-run-"
	.zero	6
	.type	SUF.0, %object
	.size	SUF.0, 16
SUF.0:
	.xword	5
	.string	".sdev"
	.zero	2
	.zero	8
	.type	RUN_SH, %object
	.size	RUN_SH, 230
RUN_SH:
	.string	"d=$(dirname \"$0\"); if [ -x \"$d/sdev-vm\" ]; then v=\"$d/sdev-vm\"; elif [ -x \"$d/sdev\" ]; then v=\"$d/sdev\"; else v=sdev-vm; fi; case \"$v\" in /*) ;; *) v=\"$PWD/$v\" ;; esac; [ -n \"$1\" ] && cd \"$1\"; \"$v\" \"$2\"; r=$?; rm -f \"$2\"; exit $r"
	.zero	2
	.align	3
.Ltoo_deep:
	.xword	78
	.string	"too many calls inside each other: a function probably calls itself without end"
	.align	3
	.type	NL, %object
	.size	NL, 16
NL:
	.xword	1
	.string	"\n"
	.zero	6
	.bss
	.align	4
	.set	.LANCHOR0,. + 0
	.type	sdev_heap_ptr, %object
	.size	sdev_heap_ptr, 8
sdev_heap_ptr:
	.zero	8
	.type	sdev_heap_end, %object
	.size	sdev_heap_end, 8
sdev_heap_end:
	.zero	8
	.type	sdev_rng, %object
	.size	sdev_rng, 4
sdev_rng:
	.zero	4
	.zero	4
	.type	sdev_hdepth, %object
	.size	sdev_hdepth, 8
sdev_hdepth:
	.zero	8
	.type	sdev_hstack, %object
	.size	sdev_hstack, 1536
sdev_hstack:
	.zero	1536
	.type	sdev_argc, %object
	.size	sdev_argc, 8
sdev_argc:
	.zero	8
	.type	sdev_argv, %object
	.size	sdev_argv, 8
sdev_argv:
	.zero	8
	.type	sdev_exit_code, %object
	.size	sdev_exit_code, 8
sdev_exit_code:
	.zero	8
	.type	sdev_envp, %object
	.size	sdev_envp, 8
sdev_envp:
	.zero	8
	.section	.note.GNU-stack,"",@progbits
