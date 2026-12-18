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
    adrp x3, sdev_hstack
    add x3, x3, :lo12:sdev_hstack
    mov x4, #24
    madd x3, x2, x4, x3
    mov x9, x0
    ldr x28, [x3, #8]
    ldr x29, [x3, #16]
    ldr x5, [x3]
    br x5
1:  b sdev_uncaught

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
	add	x0, x7, x10
	add	x1, x6, x7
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
	.align	2
	.p2align 4,,11
	.global	sdev_index_of
	.type	sdev_index_of, %function
sdev_index_of:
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
.LFB23:
	.cfi_startproc
	stp	x29, x30, [sp, -64]!
	.cfi_def_cfa_offset 64
	.cfi_offset 29, -64
	.cfi_offset 30, -56
	mov	x29, sp
	stp	x21, x22, [sp, 32]
	.cfi_offset 21, -32
	.cfi_offset 22, -24
	mov	x21, x0
	cbz	x1, .L262
	ldr	x0, [x1]
	stp	x19, x20, [sp, 16]
	.cfi_offset 20, -40
	.cfi_offset 19, -48
	mov	x20, x1
	cbnz	x0, .L273
	ldp	x19, x20, [sp, 16]
	.cfi_restore 20
	.cfi_restore 19
.L262:
	mov	x0, x21
	ldp	x21, x22, [sp, 32]
	ldp	x29, x30, [sp], 64
	.cfi_restore 30
	.cfi_restore 29
	.cfi_restore 21
	.cfi_restore 22
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L273:
	.cfi_def_cfa_offset 64
	.cfi_offset 19, -48
	.cfi_offset 20, -40
	.cfi_offset 21, -32
	.cfi_offset 22, -24
	.cfi_offset 29, -64
	.cfi_offset 30, -56
	mov	x22, x2
	mov	x0, 8
	str	x23, [sp, 48]
	.cfi_offset 23, -16
	bl	sdev_alloc
	cmp	x21, 0
	adrp	x23, .LANCHOR1
	add	x23, x23, :lo12:.LANCHOR1
	mov	x18, x0
	csel	x23, x21, x23, ne
	mov	x19, 0
	str	xzr, [x0]
	b	.L264
	.p2align 2,,3
.L263:
	bl	sdev_substr
	mov	x1, x0
	mov	x0, x18
	bl	sdev_concat
	mov	x1, x22
	bl	sdev_concat
	ldr	x1, [x20]
	mov	x18, x0
	add	x15, x15, x1
	add	x19, x19, x15
.L264:
	ldr	x2, [x23]
	mov	x1, x19
	mov	x0, x21
	sub	x2, x2, x19
	bl	sdev_substr
	mov	x1, x20
	mov	x8, x0
	bl	sdev_index_of
	mov	x15, x0
	mov	x2, x15
	mov	x0, x8
	mov	x1, 0
	tbz	x15, #63, .L263
	ldp	x19, x20, [sp, 16]
	.cfi_restore 20
	.cfi_restore 19
	mov	x1, x8
	ldp	x21, x22, [sp, 32]
	mov	x0, x18
	ldr	x23, [sp, 48]
	.cfi_restore 23
	ldp	x29, x30, [sp], 64
	.cfi_restore 30
	.cfi_restore 29
	.cfi_restore 21
	.cfi_restore 22
	.cfi_def_cfa_offset 0
	b	sdev_concat
	.cfi_endproc
.LFE23:
	.size	sdev_replace, .-sdev_replace
	.align	2
	.p2align 4,,11
	.global	sdev_split
	.type	sdev_split, %function
sdev_split:
.LFB24:
	.cfi_startproc
	stp	x29, x30, [sp, -64]!
	.cfi_def_cfa_offset 64
	.cfi_offset 29, -64
	.cfi_offset 30, -56
	mov	x29, sp
	stp	x19, x20, [sp, 16]
	.cfi_offset 19, -48
	.cfi_offset 20, -40
	mov	x20, x1
	stp	x21, x22, [sp, 32]
	str	x23, [sp, 48]
	.cfi_offset 21, -32
	.cfi_offset 22, -24
	.cfi_offset 23, -16
	cbz	x0, .L280
	mov	x19, x0
	ldr	x0, [x0]
	add	x0, x0, 2
	lsl	x0, x0, 3
.L275:
	bl	sdev_alloc
	mov	x23, x0
	cbz	x20, .L276
	ldr	x0, [x20]
	cbz	x0, .L276
	add	x22, x23, 8
	mov	x18, 0
	mov	x21, 0
	b	.L277
	.p2align 2,,3
.L279:
	mov	x2, x15
	bl	sdev_substr
	str	x0, [x22], 8
	ldr	x0, [x20]
	add	x15, x15, x0
	add	x18, x18, x15
.L277:
	ldr	x2, [x19]
	mov	x1, x18
	mov	x0, x19
	add	x21, x21, 1
	sub	x2, x2, x18
	bl	sdev_substr
	mov	x1, x20
	mov	x8, x0
	bl	sdev_index_of
	mov	x15, x0
	mov	x1, 0
	mov	x0, x8
	tbz	x15, #63, .L279
	str	x8, [x22]
	mov	x0, x23
	ldp	x19, x20, [sp, 16]
	str	x21, [x23]
	ldp	x21, x22, [sp, 32]
	ldr	x23, [sp, 48]
	ldp	x29, x30, [sp], 64
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_restore 23
	.cfi_restore 21
	.cfi_restore 22
	.cfi_restore 19
	.cfi_restore 20
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L276:
	.cfi_restore_state
	mov	x21, 1
	str	x19, [x23, 8]
	ldp	x19, x20, [sp, 16]
	str	x21, [x23]
	ldp	x21, x22, [sp, 32]
	mov	x0, x23
	ldr	x23, [sp, 48]
	ldp	x29, x30, [sp], 64
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_restore 23
	.cfi_restore 21
	.cfi_restore 22
	.cfi_restore 19
	.cfi_restore 20
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L280:
	.cfi_restore_state
	adrp	x19, .LANCHOR1
	mov	x0, 16
	add	x19, x19, :lo12:.LANCHOR1
	b	.L275
	.cfi_endproc
.LFE24:
	.size	sdev_split, .-sdev_split
	.align	2
	.p2align 4,,11
	.global	sdev_join
	.type	sdev_join, %function
sdev_join:
.LFB25:
	.cfi_startproc
	stp	x29, x30, [sp, -16]!
	.cfi_def_cfa_offset 16
	.cfi_offset 29, -16
	.cfi_offset 30, -8
	mov	x15, x0
	mov	x18, x1
	mov	x29, sp
	mov	x0, 8
	bl	sdev_alloc
	str	xzr, [x0]
	mov	x2, x0
	ldr	x0, [x15]
	cmp	x0, 0
	ble	.L288
	mov	x14, 0
	b	.L290
	.p2align 2,,3
.L292:
	bl	sdev_concat
	mov	x2, x0
.L290:
	add	x14, x14, 1
	mov	x0, x2
	ldr	x1, [x15, x14, lsl 3]
	bl	sdev_concat
	mov	x2, x0
	ldr	x3, [x15]
	mov	x1, x18
	cmp	x14, x3
	blt	.L292
.L288:
	mov	x0, x2
	ldp	x29, x30, [sp], 16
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
	.p2align 4,,11
	.global	sdev_str_float
	.type	sdev_str_float, %function
sdev_str_float:
.LFB38:
	.cfi_startproc
	fmov	d1, x0
	stp	x29, x30, [sp, -48]!
	.cfi_def_cfa_offset 48
	.cfi_offset 29, -48
	.cfi_offset 30, -40
	fcmpe	d1, #0.0
	mov	x29, sp
	str	x19, [sp, 16]
	.cfi_offset 19, -32
	bmi	.L353
	mov	w14, 0
.L342:
	fcvtzs	x18, d1
	mov	x0, 145685290680320
	movk	x0, 0x412e, lsl 48
	fmov	d2, x0
	fmov	d0, 5.0e-1
	mov	x0, 16959
	movk	x0, 0xf, lsl 16
	scvtf	d3, x18
	fsub	d1, d1, d3
	fmadd	d0, d1, d2, d0
	fcvtzs	x2, d0
	cmp	x2, x0
	ble	.L344
	add	x18, x18, 1
	mov	x2, 0
.L344:
	add	x13, sp, 40
	mov	x4, 7378697629483820646
	add	x5, sp, 34
	mov	x3, x13
	movk	x4, 0x6667, lsl 0
	.p2align 3,,7
.L345:
	smulh	x0, x2, x4
	sub	x3, x3, #1
	asr	x0, x0, 2
	sub	x0, x0, x2, asr 63
	add	x1, x0, x0, lsl 2
	sub	x1, x2, x1, lsl 1
	mov	x2, x0
	add	w0, w1, 48
	strb	w0, [x3, 6]
	cmp	x3, x5
	bne	.L345
	mov	x0, 6
	subs	x1, x0, 1
	beq	.L351
	.p2align 3,,7
.L359:
	ldrb	w2, [x13, x1]
	cmp	w2, 48
	bne	.L358
	mov	x0, x1
	subs	x1, x0, 1
	bne	.L359
.L351:
	mov	w12, w0
	mov	x19, 2
	mov	x0, 10
.L346:
	bl	sdev_alloc
	mov	x15, x0
	add	w3, w12, 1
	mov	x5, x15
	mov	w0, 46
	mov	x2, 1
	sxtw	x3, w3
	str	x19, [x15]
	strb	w0, [x5, 8]!
	.p2align 3,,7
.L348:
	add	x4, x13, x2
	ldrb	w4, [x4, -1]
	strb	w4, [x5, x2]
	add	x2, x2, 1
	cmp	x3, x2
	bne	.L348
	mov	x0, x18
	bl	sdev_str_int
	mov	x1, x15
	bl	sdev_concat
	mov	x12, x0
	cbnz	w14, .L360
	ldr	x19, [sp, 16]
	ldp	x29, x30, [sp], 48
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_restore 19
	.cfi_def_cfa_offset 0
	ret
	.p2align 2,,3
.L353:
	.cfi_restore_state
	movi	d0, #0
	mov	w14, 1
	fsub	d1, d0, d1
	b	.L342
	.p2align 2,,3
.L360:
	mov	x0, 9
	bl	sdev_alloc
	mov	w3, 45
	strb	w3, [x0, 8]
	mov	x4, 1
	mov	x1, x12
	ldr	x19, [sp, 16]
	str	x4, [x0]
	ldp	x29, x30, [sp], 48
	.cfi_remember_state
	.cfi_restore 30
	.cfi_restore 29
	.cfi_restore 19
	.cfi_def_cfa_offset 0
	b	sdev_concat
	.p2align 2,,3
.L358:
	.cfi_restore_state
	add	w19, w0, 1
	add	w1, w0, 9
	mov	w12, w0
	sxtw	x19, w19
	sxtw	x0, w1
	b	.L346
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
	fmov	d1, 5.0e-1
	fadd	d1, d1, d0
	fcvtzs	d2, d1
	scvtf	d0, d2
	fcmpe	d1, d0
	bmi	.L385
	fmov	x0, d0
	ret
	.p2align 2,,3
.L385:
	fmov	x0, d2
	sub	x0, x0, #1
	scvtf	d0, x0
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
.LFB66:
	.cfi_startproc
	ldr	x5, [x0]
	cbz	x5, .L476
	ldrb	w1, [x0, 8]
	cmp	w1, 45
	beq	.L481
	cmp	x5, 0
	ble	.L476
	mov	w7, 0
	mov	x1, 0
.L469:
	movi	d0, #0
	add	x6, x0, 8
	fmov	d2, 1.0e+1
	b	.L467
	.p2align 2,,3
.L472:
	scvtf	d1, w2
	add	x1, x1, 1
	fmadd	d0, d0, d2, d1
	cmp	x5, x1
	ble	.L468
.L467:
	ldrb	w3, [x6, x1]
	sub	w2, w3, #48
	and	w4, w2, 255
	cmp	w4, 9
	bls	.L472
	cmp	x5, x1
	ble	.L468
	cmp	w3, 46
	beq	.L482
.L468:
	fmov	x0, d0
	cbz	w7, .L463
	movi	d1, #0
	fsub	d0, d1, d0
	fmov	x0, d0
.L463:
	ret
	.p2align 2,,3
.L481:
	mov	w7, 1
	mov	x1, 1
	cmp	x5, x1
	bgt	.L469
.L476:
	mov	x0, 0
	ret
	.p2align 2,,3
.L482:
	add	x2, x1, 1
	cmp	x5, x2
	ble	.L468
	add	x1, x1, 9
	add	x6, x6, x5
	add	x0, x0, x1
	fmov	d1, 1.0e+0
	fmov	d3, 1.0e+1
	b	.L473
	.p2align 2,,3
.L474:
	fdiv	d1, d1, d3
	scvtf	d2, w1
	fmadd	d0, d2, d1, d0
	cmp	x6, x0
	beq	.L468
.L473:
	ldrb	w1, [x0]
	add	x0, x0, 1
	sub	w1, w1, #48
	and	w2, w1, 255
	cmp	w2, 9
	bls	.L474
	b	.L468
	.cfi_endproc
.LFE66:
	.size	sdev_num, .-sdev_num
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
	cmp	x4, 63
	bgt	.L493
	add	x6, x4, x4, lsl 1
	add	x5, x3, 32
	add	x8, x6, 1
	add	x7, x6, 2
	add	x4, x4, 1
	str	x4, [x3, 24]
	str	x0, [x5, x6, lsl 3]
	str	x1, [x5, x8, lsl 3]
	str	x2, [x5, x7, lsl 3]
.L493:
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
	bl	sdev_num
	fmov	d0, x0
	adrp	x0, .LANCHOR0+1584
	fcvtzs	d0, d0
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
