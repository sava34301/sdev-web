;; ============================================================================
;; SDEV bootstrap seed — Stage 0 stack VM
;;
;; Hand-written WebAssembly Text. Zero TypeScript, zero JavaScript, zero
;; other high-level languages in this file. This is the ONLY non-SDEV file
;; in the language toolchain.
;;
;; Executes a compact bytecode that a bootstrap-only compiler emits from
;; SDEV v2 source. Once the stage-2 compiler (written in SDEV, see
;; lang/compiler/*.sdev) is complete, the bootstrap compiler is discarded
;; and SDEV compiles SDEV all the way down.
;;
;; Values are 64-bit cells. An integer is a signed 64-bit
;; number; a string handle, list, tome, float box or closure is an address,
;; stored sign-extended in a cell. Memory is little-endian, so the low 32
;; bits of a cell — all an address needs — are an i32.load of the cell.
;;
;; Memory layout (linear memory, 768 pages = 48 MiB to begin with):
;;   0x00000..0x0FFFF  string pool as the host puts it there (utf-8 blobs, length-
;;                     prefixed u32; 64 KiB)
;;   0x10000..0x107FF  global variable slots (256 slots × 8 bytes)
;;   0x13000..         the text of an error (DEEP_TEXT)
;;   0x1C000..0xFFFFF  bytecode program (u8 stream, up to 912 KiB; CALL's
;;                     u16 target reaches 64 KiB, so compilers call functions
;;                     beyond it with PUSH_I32 + CALLV)
;;   0x100000..0x10FFFF  the string pool again, copied when `run` starts. Handles
;;                     point here: down at 0 a text would have the place 4 or 17,
;;                     and nothing at run time tells that from the number.
;;   0x110000..0x18FFFF  handlers of open attempts
;;   0x190000..0x98FFFF  operand stack (64-bit cells; sp grows up)
;;   0x990000..0x198FFFF call stack (frames of ret_ip, saved_fp, then 64-bit locals)
;;   0x1990000..       bump-pointer heap (lists, dynamic strings; grows on demand).
;;
;; Heap objects: a list is [len u32 | cells…] with 8-byte cells from offset 4;
;; a tome's entries are 16-byte (key, value) pairs; a closure's captures are
;; 8-byte cells from offset 12; strings are [len u32 | utf-8 bytes].
;;   The heap is a bump allocator with no reclamation, so self-hosting the
;;   full codegen (which churns string temporaries) needs the wide arena.
;;
;; Opcodes (single byte, may be followed by inline operands):
;;   0x01 PUSH_I32 <i32 LE>         push signed 32-bit constant (sign-extended)
;;   0x06 PUSH_I64 <i64 LE>         push signed 64-bit constant
;;   0x02 PUSH_STR <u16 idx LE>     push interned string handle (pool offset)
;;   0x03 LOAD    <u8 slot>         push global variable value
;;   0x04 STORE   <u8 slot>         pop into global variable
;;   0x05 POP                       drop top of stack
;;   0x10 ADD  0x11 SUB  0x12 MUL  0x13 DIV  0x14 MOD
;;   0x20 EQ   0x21 NE   0x22 LT   0x23 GT   0x24 LE   0x25 GE
;;   0x30 NOT
;;   0x40 JMP  <i16 off LE>         unconditional relative jump
;;   0x41 JZ   <i16 off LE>         pop; jump if zero
;;   0x50 SAY_I32                   pop int; host prints it (host_say_i64)
;;   0x51 SAY_STR                   pop string handle; host prints pool[handle]
;;   0x60 CALL <u16 target> <u8 n_args>   allocate frame, copy args, jump
;;   0x61 RET                             pop retval, restore ip+fp, push retval
;;   0x62 ENTER <u8 n_locals>             reserve additional local slots
;;   0x63 LOAD_LOC <u8 slot>              push local (0..n_args-1 = args)
;;   0x64 STORE_LOC <u8 slot>             pop into local
;;   ; --- Milestone 4: heap, lists, string manipulation ---
;;   0x70 ALLOC                     pop size, bump HP by (size+3 & ~3), push old HP
;;   0x80 NEWLIST <u16 n>           pop n items (right→left in memory), push arr addr
;;   0x81 LGET                      pop idx, pop arr, push arr[idx]
;;   0x82 LSET                      pop val, pop idx, pop arr, arr[idx]=val
;;   0x83 LEN                       pop addr, push u32 at addr (length header)
;;   0x84 SGET                      pop idx, pop str, push byte at bytes[idx]
;;   0x87 I2S                       pop int, push decimal-string blob
;;   0x88 CHR                       pop byte, push new 1-char string blob
;;   0x89 LNEW                      pop n, alloc zeroed list [n | n cells]
;;   ; --- Milestone 5t: tomes (string-keyed dictionaries) ---
;;   ;; layout: [MAGIC | count | cap | entriesPtr]; entries = cap * (key, val)
;;   ;; The leading magic word lets LGET / LSET / LEN dispatch on the value's
;;   ;; shape at run time, so a tome behaves like a tome even when the
;;   ;; compiler only knows it as an opaque parameter.
;;   0x8A TNEW <u16 cap>            allocate an empty tome with room for cap pairs
;;   0x8B TSET                      pop val, pop key, peek tome; store; leaves tome
;;   0x8C TGET                      pop key, pop tome, push value (0 when absent)
;;   0x8D THAS                      pop key, pop tome, push 1/0
;;   0x8E TKEYS                     pop tome, push list of key handles
;;   0x8F TVALS                     pop tome, push list of values
;;   0x90 STREQ                     pop b, pop a, push 1 if string bytes match else 0
;;   0x91 STRCAT                    pop b, pop a, allocate new pool-shaped blob, push handle

;;   ; --- Milestone 6: floats (boxed f64 on the heap; stack cell holds addr) ---
;;   0xA0 PUSH_F64 <f64 LE>         alloc 8-byte cell, store f64, push addr
;;   0xA1 FADD  0xA2 FSUB  0xA3 FMUL  0xA4 FDIV
;;   0xA5 FLT   0xA6 FGT   0xA7 FEQ   (result is i32 boolean)
;;   0xA8 I2F                       pop int; box as f64 and push
;;   0xA9 F2I                       pop float; push i32 truncation (saturating, NaN → 0)
;;   0xAA FNEG  0xAB FABS  0xAC FSQRT
;;   0xAD SAY_F64                   pop float addr; host prints it
;;   0xAE FMATH <u8 op>             pop f64; call host_fmath(op,x); push new boxed result
;;                                  ops: 0=sin 1=cos 2=tan 3=exp 4=log 5=pow(a,b: pops two)
;;   0xAF F2S <u8 depth>            the decimal on top (0) or below it (1) becomes the text
;;                                  that SAY_F64 prints; with 2 more it is a whole number,
;;                                  with 4 more a whole number or a text (which stays),
;;                                  with 8 more one of these or a decimal (8 alone: no text).
;;                                  With 16 more it becomes a decimal instead: 18 a whole
;;                                  number, 24 a whole number or a decimal
;;   ; --- Milestone 7: file I/O + networking (host-mediated) ---
;;   0xB0 READFILE                  pop path handle; push content handle (0 on error)
;;   0xB1 WRITEFILE                 pop data, pop path; push i32 status (0 ok, -1 err)
;;   0xB2 HTTPGET                   pop url handle; push response body handle (0 err)
;;   ; --- Milestone 5q: float bit inspection (self-hosted codegen needs it) ---
;;   0xB4 FBYTE                     pop idx (0..7), pop float; push IEEE-754 LE byte
;;   ; --- floats, round two ---
;;   0xB9 FLE   0xBA FGE                (result is i32 boolean; false when either is NaN)
;;   0xBB                           F2S 0: bytecode of 5.2 and 5.3 has it
;;   ; --- Milestone 5v: error handling + string→float ---
;;   0xC0 TRY <i16 rel>             push handler record [handler_ip, sp, fp, csp]
;;   0xC1 ENDTRY                    pop the newest handler record
;;   0xC2 THROW                     pop message handle; unwind to handler (or trap)
;;                                  After the trap the host asks the exports `thrown`
;;                                  (the value) and `thrown_kind` (-1 when nothing was
;;                                  thrown) what to report: thrownText in seed-vm.mjs
;;   0xC3 S2F                       pop string handle; push boxed f64 (`num`)
;;   0xC4 CALLV <u8 n_args>        pop callee (code offset OR closure) and call it
;;   ; --- Milestone 5x: closures (lambdas that capture by value) ---
;;   0xC5 CLOSURE <u16 target> <u8 ncaps>
;;                                 pop ncaps captured values (left→right in
;;                                 memory), allocate [MAGIC|target|ncaps|caps…]
;;                                 on the heap, push its address. CALLV copies
;;                                 the captures into locals[n_args…] so the
;;                                 body reads them as ordinary local slots.
;;   ; --- tasks that take turns (see lang/stdlib/v2/extended.sdev) ---
;;   0xC6 TASK                      pop value, pop op; push a result
;;                                  op 0 start: value is a closure; it gets its own stacks
;;                                       and waits for its first turn
;;                                  op 1 pause: let the next task run
;;                                  op 2 finish: this task ends, the next one runs
;;                                  op 3 lock, 4 unlock, 5 wake: nothing to do here,
;;                                       because only one task runs at a time
;;                                  op 6 get / 7 set the value this task keeps for itself
;;                                  op 8 how many cores there are (1)
;;                                  op 9 which system calls there are, 10 a system call:
;;                                       only native programs have them, 0 here
;;   0xC7 CLOSURE_FAR <i32 target> <u8 ncaps>
;;                                 CLOSURE for a body that starts beyond 64 KiB
;;   0xC8 BITS <u8 what>           pop b, pop a, push a result (for crypt.sdev)
;;                                 0 and, 1 or, 2 xor, 3 shift left, 4 shift right
;;                                 filling with zeros, 5 turn left, 6 the high half of
;;                                 the product of two 32-bit numbers, 7 the 32-bit word at byte b
;;                                 of the text a (0 past its end), 8 the list a of 64-bit words
;;                                 becomes a text of b bytes, the low byte first,
;;                                 9 copy bytes into the list a, lowest first, so that they
;;                                 may overlap; b is the list [to, from, how many, source,
;;                                 4 when the source is a list and 1 when it is a text],
;;                                 10 how many bytes of the text a agree; b is the list
;;                                 [place, other place, at most]. 9 and 10 give -1 when a
;;                                 place is outside (for pack.sdev)
;;   0xC9 THROW_AS <u8 kind>        THROW for a value that is not a text
;;                                  kind 1 a whole number, 2 a decimal, 3 a list. The kind only
;;                                  matters when nothing rescues it
;;   0xFF HALT

;;
;; The host provides these imports:
;;   env.host_say_i64(i64)
;;   env.host_say_str(offset:i32, length:i32)
;;   env.host_say_f64(f64)
;;   env.host_fmath(op:i32, a:f64, b:f64) -> f64
;;   env.host_read_file(path_ptr:i32, path_len:i32) -> i32   (blob handle or 0)
;;   env.host_write_file(path_ptr, path_len, data_ptr, data_len) -> i32
;;   env.host_http_get(url_ptr:i32, url_len:i32) -> i32       (blob handle or 0)
;;
;; The VM exports `alloc_str(n) -> ptr` so hosts can materialise a fresh
;; length-prefixed string blob and write bytes into ptr+4 before returning
;; ptr as a handle.
;; ============================================================================

(module
  (import "env" "host_say_i64" (func $say_i64 (param i64)))
  (import "env" "host_say_str" (func $say_str (param i32 i32)))
  (import "env" "host_say_f64" (func $say_f64 (param f64)))
  (import "env" "host_fmath"   (func $fmath (param i32 f64 f64) (result f64)))
  (import "env" "host_read_file"  (func $host_read_file  (param i32 i32) (result i32)))
  (import "env" "host_write_file" (func $host_write_file (param i32 i32 i32 i32) (result i32)))
  (import "env" "host_http_get"   (func $host_http_get   (param i32 i32) (result i32)))
  (memory (export "memory") 768)  ;; grows on demand in $alloc


  ;; ---- constants ---------------------------------------------------------
  ;; Milestone 5n: pool widened from 8 KiB to 64 KiB so the self-hosted
  ;; driver can embed codegen.sdev (~21 KiB) as a `set src to "..."`
  ;; literal without overflowing. u16 PUSH_STR offsets still fit
  ;; (max 0xFFFF), and everything downstream is bumped in lockstep.
  (global $VAR_BASE   i32 (i32.const 0x10000))
  (global $CODE_BASE  i32 (i32.const 0x1C000))
  (global $TEXT_BASE  i32 (i32.const 0x100000))
  ;; The three stacks. Every call looks whether there is room left, and more than fits
  ;; is an error of the program ($too_deep). The rests above the limits are for what one
  ;; function needs without a call: a list written out, its names, its captures.
  (global $STACK_BASE  i32 (i32.const 0x190000))
  (global $STACK_LIMIT i32 (i32.const 0x890000))
  (global $CALL_BASE   i32 (i32.const 0x990000))
  (global $CALL_LIMIT  i32 (i32.const 0x198E000))
  (global $HEAP_BASE   i32 (i32.const 0x1990000))

  ;; ---- call-frame registers ---------------------------------------------
  (global $fp  (mut i32) (i32.const 0x990000))  ;; current frame base
  (global $csp (mut i32) (i32.const 0x990000))  ;; call-stack tip
  (global $hp  (mut i32) (i32.const 0x1990000))  ;; heap bump pointer

  ;; ---- Milestone 5v: error handling -------------------------------------
  ;; A handler stack of 16-byte records [handler_ip | sp | fp | csp] lives
  ;; below the operand stack. TRY pushes a record, ENDTRY pops one, THROW unwinds to
  ;; the newest record — restoring the operand stack, frame pointer and
  ;; call-stack tip so a throw from inside nested calls lands cleanly.
  (global $HANDLER_BASE i32 (i32.const 0x110000))
  (global $hsp (mut i32) (i32.const 0x110000))
  ;; What the program throws when its calls or attempts have no room left (sdev-vm.c and the
  ;; native runtimes say the same).
  (global $DEEP_TEXT i32 (i32.const 0x13000))
  (data (i32.const 0x13000) "\4e\00\00\00too many calls inside each other: a function probably calls itself without end")
  ;; What an uncaught THROW left behind, for the host's error message.
  (global $thrown (mut i64) (i64.const 0))
  (global $thrown_kind (mut i32) (i32.const -1))
  (func (export "thrown") (result i64) (global.get $thrown))
  (func (export "thrown_kind") (result i32) (global.get $thrown_kind))


  ;; ---- program length (set by host before calling run) -------------------
  (global $prog_len (mut i32) (i32.const 0))
  (func (export "set_prog_len") (param $n i32) (global.set $prog_len (local.get $n)))
  (func (export "code_base")  (result i32) (global.get $CODE_BASE))
  ;; Debug probes (host-side diagnostics only; no bytecode semantics).
  (func (export "dbg_hp")  (result i32) (global.get $hp))
  (func (export "dbg_csp") (result i32) (global.get $csp))
  (func (export "sdev_version") (result i32) (i32.const 500))   ;; 500: 64-bit cells

  ;; Milestone 7: exported allocator so hosts can materialise a fresh
  ;; length-prefixed string blob and write bytes into ptr+4.
  (func (export "alloc_str") (param $n i32) (result i32) (local $p i32)
    (local.set $p (call $alloc (i32.add (local.get $n) (i32.const 4))))
    (i32.store (local.get $p) (local.get $n))
    (local.get $p))

  ;; ---- heap: bump-pointer allocator (returns 4-byte aligned addr) --------
  ;; Milestone 6c: the arena grows on demand. There is no reclamation, so a
  ;; long compile (self-hosting codegen.sdev churns tens of MiB of string
  ;; temporaries) would otherwise run off the end of a fixed memory and trap.
  ;; Whenever the bump pointer would pass the current memory limit we ask the
  ;; engine for more pages, in 256-page (16 MiB) steps.
  (func $alloc (param $n i32) (result i32)
    (call $alloc_at (local.get $n) (i32.and (i32.add (global.get $hp) (i32.const 3)) (i32.const -4))))
  ;; Room for decimals. They lie 2 behind a multiple of 4 and nothing else does, so that
  ;; the place of one can be told from a text and mostly from a number: see $is_f.
  (func $alloc_f (param $n i32) (result i32)
    (call $alloc_at (i32.sub (local.get $n) (i32.const 2)) (i32.or (i32.and (i32.add (global.get $hp) (i32.const 1)) (i32.const -4)) (i32.const 2))))
  (func $alloc_at (param $n i32) (param $ret i32) (result i32) (local $need i32)
    ;; round n up to multiple of 4
    (local.set $need
      (i32.add (local.get $ret)
               (i32.and (i32.add (local.get $n) (i32.const 3))
                        (i32.const -4))))
    ;; past 4 GiB the sum starts again at 0 and would hand out used memory
    (if (i32.lt_u (local.get $need) (local.get $ret)) (then (unreachable)))
    (block $done
      (loop $grow
        (br_if $done (i32.le_u (local.get $need)
                               (i32.mul (memory.size) (i32.const 65536))))
        ;; grow failure returns -1; nothing sensible is left to do but trap
        ;; on the next store, which is exactly the old behaviour.
        (br_if $done (i32.eq (memory.grow (i32.const 256)) (i32.const -1)))
        (br $grow)))
    (global.set $hp (local.get $need))
    (local.get $ret))

  ;; ---- helpers -----------------------------------------------------------
  ;; is at + n within `size` bytes? In 64 bits, so that nothing wraps round to a good place
  (func $bytes_in (param $at i32) (param $n i32) (param $size i64) (result i32)
    (i64.le_u (i64.add (i64.extend_i32_u (local.get $at)) (i64.extend_i32_u (local.get $n))) (local.get $size)))

  (func $bytes_move (param $a i32) (param $job i32) (result i32) (local $to i32) (local $from i32) (local $n i32) (local $src i32)
    (if (i32.lt_u (i32.load (local.get $job)) (i32.const 5)) (then (return (i32.const -1))))
    (local.set $to (i32.load offset=4 (local.get $job)))
    (local.set $from (i32.load offset=12 (local.get $job)))
    (local.set $n (i32.load offset=20 (local.get $job)))
    (local.set $src (i32.load offset=28 (local.get $job)))
    (if (i32.eqz (i32.and
          (call $bytes_in (local.get $to) (local.get $n) (i64.shl (i64.extend_i32_u (i32.load (local.get $a))) (i64.const 3)))
          (call $bytes_in (local.get $from) (local.get $n) (i64.mul (i64.extend_i32_u (i32.load (local.get $src)))
            (select (i64.const 8) (i64.const 1) (i32.ge_u (i32.load offset=36 (local.get $job)) (i32.const 4)))))))
      (then (return (i32.const -1))))
    (local.set $to (i32.add (i32.add (local.get $a) (i32.const 4)) (local.get $to)))
    (local.set $from (i32.add (i32.add (local.get $src) (i32.const 4)) (local.get $from)))
    ;; four at a time, unless they reach into each other
    (if (i32.ge_u (i32.sub (local.get $to) (local.get $from)) (i32.const 4))
      (then
        (block $few
          (loop $next
            (br_if $few (i32.lt_u (local.get $n) (i32.const 4)))
            (i32.store (local.get $to) (i32.load (local.get $from)))
            (local.set $to (i32.add (local.get $to) (i32.const 4)))
            (local.set $from (i32.add (local.get $from) (i32.const 4)))
            (local.set $n (i32.sub (local.get $n) (i32.const 4)))
            (br $next)))))
    (block $done
      (loop $next
        (br_if $done (i32.eqz (local.get $n)))
        (i32.store8 (local.get $to) (i32.load8_u (local.get $from)))
        (local.set $to (i32.add (local.get $to) (i32.const 1)))
        (local.set $from (i32.add (local.get $from) (i32.const 1)))
        (local.set $n (i32.sub (local.get $n) (i32.const 1)))
        (br $next)))
    (i32.const 0))

  (func $bytes_same (param $t i32) (param $job i32) (result i32) (local $i i32) (local $j i32) (local $most i32) (local $n i32)
    (if (i32.lt_u (i32.load (local.get $job)) (i32.const 3)) (then (return (i32.const -1))))
    (local.set $i (i32.load offset=4 (local.get $job)))
    (local.set $j (i32.load offset=12 (local.get $job)))
    (local.set $most (i32.load offset=20 (local.get $job)))
    (if (i32.eqz (i32.and
          (call $bytes_in (local.get $i) (local.get $most) (i64.extend_i32_u (i32.load (local.get $t))))
          (call $bytes_in (local.get $j) (local.get $most) (i64.extend_i32_u (i32.load (local.get $t))))))
      (then (return (i32.const -1))))
    (local.set $i (i32.add (i32.add (local.get $t) (i32.const 4)) (local.get $i)))
    (local.set $j (i32.add (i32.add (local.get $t) (i32.const 4)) (local.get $j)))
    (block $few
      (loop $next
        (br_if $few (i32.lt_u (i32.sub (local.get $most) (local.get $n)) (i32.const 4)))
        (br_if $few (i32.ne (i32.load (i32.add (local.get $i) (local.get $n))) (i32.load (i32.add (local.get $j) (local.get $n)))))
        (local.set $n (i32.add (local.get $n) (i32.const 4)))
        (br $next)))
    (block $done
      (loop $next
        (br_if $done (i32.ge_u (local.get $n) (local.get $most)))
        (br_if $done (i32.ne (i32.load8_u (i32.add (local.get $i) (local.get $n))) (i32.load8_u (i32.add (local.get $j) (local.get $n)))))
        (local.set $n (i32.add (local.get $n) (i32.const 1)))
        (br $next)))
    (local.get $n))

  ;; BITS 11: calculates with whole lists; runtime.s (sdev_lanes) says what `what` and the job
  ;; mean, and in which order decimals are added. A decimal in a list is the place of its box;
  ;; 0 (a cell nobody filled) reads as 0.0. Gives -1 when a place lies outside of its list.
  (func $lane_f (param $cell i32) (result f64)
    (local.set $cell (i32.load (local.get $cell)))
    (if (i32.eqz (local.get $cell)) (then (return (f64.const 0))))
    (f64.load (local.get $cell)))
  (func $lane_at (param $job i32) (param $n i32) (result i32) (local $list i32)
    (local.set $list (i32.load (local.get $job)))
    (if (i32.eqz (local.get $list)) (then (return (i32.const 0))))
    (if (i64.gt_u (i64.add (i64.extend_i32_u (local.get $list)) (i64.const 4)) (i64.extend_i32_u (global.get $hp))) (then (return (i32.const 0))))
    (if (i32.eqz (call $bytes_in (i32.load offset=8 (local.get $job)) (local.get $n) (i64.extend_i32_u (i32.load (local.get $list)))))
      (then (return (i32.const 0))))
    (i32.add (i32.add (local.get $list) (i32.const 4)) (i32.shl (i32.load offset=8 (local.get $job)) (i32.const 3))))
  (func $lane_two (param $op i32) (param $x f64) (param $y f64) (result f64)
    (if (i32.or (i32.eq (local.get $op) (i32.const 1)) (i32.eq (local.get $op) (i32.const 7))) (then (return (f64.add (local.get $x) (local.get $y)))))
    (if (i32.or (i32.eq (local.get $op) (i32.const 3)) (i32.eq (local.get $op) (i32.const 8))) (then (return (f64.mul (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $op) (i32.const 2)) (then (return (f64.sub (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $op) (i32.const 4)) (then (return (f64.div (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $op) (i32.const 5)) (then (return (select (local.get $x) (local.get $y) (f64.lt (local.get $x) (local.get $y))))))
    (select (local.get $x) (local.get $y) (f64.gt (local.get $x) (local.get $y))))
  (func $lane_int (param $op i32) (param $x i64) (param $y i64) (result i64)
    (if (i32.or (i32.eq (local.get $op) (i32.const 1)) (i32.eq (local.get $op) (i32.const 7))) (then (return (i64.add (local.get $x) (local.get $y)))))
    (if (i32.or (i32.eq (local.get $op) (i32.const 3)) (i32.eq (local.get $op) (i32.const 8))) (then (return (i64.mul (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $op) (i32.const 2)) (then (return (i64.sub (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $op) (i32.const 4)) (then (return (call $quot (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $op) (i32.const 5)) (then (return (select (local.get $x) (local.get $y) (i64.lt_s (local.get $x) (local.get $y))))))
    (select (local.get $x) (local.get $y) (i64.gt_s (local.get $x) (local.get $y))))
  ;; one item of the sum (16) or of the sum of products (17)
  (func $lane_x (param $op i32) (param $a i32) (param $b i32) (result f64)
    (if (i32.eq (local.get $op) (i32.const 17)) (then (return (f64.mul (call $lane_f (local.get $a)) (call $lane_f (local.get $b))))))
    (call $lane_f (local.get $a)))
  (func $lanes (param $what i32) (param $job i32) (result i32)
    (local $op i32) (local $n i32) (local $d i32) (local $a i32) (local $b i32) (local $k i32) (local $one i32) (local $end i32)
    (local $x i64) (local $y i64) (local $r i64) (local $kv i64) (local $box i32) (local $join i32) (local $eights i32) (local $fk f64) (local $fr f64) (local $fy f64)
    (local $s0 f64) (local $s1 f64) (local $s2 f64) (local $s3 f64) (local $s4 f64) (local $s5 f64) (local $s6 f64) (local $s7 f64)
    (local.set $op (i32.and (local.get $what) (i32.const 31)))
    (local.set $one (i32.ge_u (local.get $op) (i32.const 16)))
    (if (i64.gt_u (i64.add (i64.extend_i32_u (local.get $job)) (i64.const 68)) (i64.extend_i32_u (global.get $hp))) (then (return (i32.const -1))))
    (if (i32.lt_u (i32.load (local.get $job)) (i32.const 8)) (then (return (i32.const -1))))
    (local.set $n (i32.load offset=4 (local.get $job)))
    (if (i32.or (i32.or (i32.lt_s (local.get $n) (i32.const 0)) (i32.eqz (local.get $op)))
                (i32.or (i32.gt_u (local.get $op) (i32.const 19)) (i32.and (i32.gt_u (local.get $op) (i32.const 10)) (i32.lt_u (local.get $op) (i32.const 16)))))
      (then (return (i32.const -1))))
    (local.set $d (call $lane_at (i32.add (local.get $job) (i32.const 12)) (select (i32.const 1) (local.get $n) (local.get $one))))
    (if (i32.eqz (local.get $d)) (then (return (i32.const -1))))
    (if (i32.ne (local.get $op) (i32.const 10))
      (then
        (local.set $a (call $lane_at (i32.add (local.get $job) (i32.const 28)) (local.get $n)))
        (if (i32.eqz (local.get $a)) (then (return (i32.const -1))))))
    (if (i32.or (i32.le_u (local.get $op) (i32.const 6)) (i32.or (i32.eq (local.get $op) (i32.const 9)) (i32.eq (local.get $op) (i32.const 17))))
      (then
        (local.set $b (call $lane_at (i32.add (local.get $job) (i32.const 44)) (local.get $n)))
        (if (i32.eqz (local.get $b)) (then (return (i32.const -1))))))
    (if (i32.and (i32.ge_u (local.get $op) (i32.const 7)) (i32.le_u (local.get $op) (i32.const 10)))
      (then
        (local.set $k (i32.load offset=60 (local.get $job)))
        (if (i32.eqz (local.get $k)) (then (return (i32.const -1))))
        (if (i64.gt_u (i64.add (i64.extend_i32_u (local.get $k)) (i64.const 12)) (i64.extend_i32_u (global.get $hp))) (then (return (i32.const -1))))
        (if (i32.eqz (i32.load (local.get $k))) (then (return (i32.const -1))))
        (local.set $k (i32.add (local.get $k) (i32.const 4)))))
    (if (i32.and (i32.ge_u (local.get $op) (i32.const 18)) (i32.eqz (local.get $n))) (then (return (i32.const -1))))
    (local.set $end (i32.add (local.get $d) (i32.shl (local.get $n) (i32.const 3))))
    (if (i32.and (local.get $what) (i32.const 32))
      (then
        (if (local.get $k) (then (local.set $kv (i64.load (local.get $k)))))
        (if (i32.eqz (local.get $one))
          (then
            (block $done
              (loop $next
                (br_if $done (i32.ge_u (local.get $d) (local.get $end)))
                (if (local.get $a) (then (local.set $x (i64.load (local.get $a))) (local.set $a (i32.add (local.get $a) (i32.const 8)))))
                (local.set $y (local.get $kv))
                (if (local.get $b) (then (local.set $y (i64.load (local.get $b))) (local.set $b (i32.add (local.get $b) (i32.const 8)))))
                (i64.store (local.get $d)
                  (if (result i64) (i32.le_u (local.get $op) (i32.const 8))
                    (then (call $lane_int (local.get $op) (local.get $x) (local.get $y)))
                    (else (if (result i64) (i32.eq (local.get $op) (i32.const 9))
                      (then (i64.add (local.get $x) (i64.mul (local.get $y) (local.get $kv))))
                      (else (local.get $kv))))))
                (local.set $d (i32.add (local.get $d) (i32.const 8)))
                (br $next)))
            (return (i32.const 0))))
        (if (i32.ge_u (local.get $op) (i32.const 18)) (then (local.set $r (i64.load (local.get $a)))))
        (local.set $end (i32.add (local.get $a) (i32.shl (local.get $n) (i32.const 3))))
        (block $done
          (loop $next
            (br_if $done (i32.ge_u (local.get $a) (local.get $end)))
            (local.set $x (i64.load (local.get $a)))
            (local.set $a (i32.add (local.get $a) (i32.const 8)))
            (if (local.get $b) (then (local.set $x (i64.mul (local.get $x) (i64.load (local.get $b)))) (local.set $b (i32.add (local.get $b) (i32.const 8)))))
            (local.set $r (if (result i64) (i32.le_u (local.get $op) (i32.const 17))
              (then (i64.add (local.get $r) (local.get $x)))
              (else (call $lane_int (i32.sub (local.get $op) (i32.const 13)) (local.get $x) (local.get $r)))))
            (br $next)))
        (i64.store (local.get $d) (local.get $r))
        (return (i32.const 0))))
    (if (local.get $k) (then (local.set $fk (call $lane_f (local.get $k)))))
    (if (i32.eqz (local.get $one))
      (then
        (local.set $box (call $alloc_f (i32.shl (local.get $n) (i32.const 3))))
        (block $done
          (loop $next
            (br_if $done (i32.ge_u (local.get $d) (local.get $end)))
            (local.set $fr (local.get $fk))
            (if (local.get $a) (then (local.set $fr (call $lane_f (local.get $a))) (local.set $a (i32.add (local.get $a) (i32.const 8)))))
            (local.set $fy (local.get $fk))
            (if (local.get $b) (then (local.set $fy (call $lane_f (local.get $b))) (local.set $b (i32.add (local.get $b) (i32.const 8)))))
            (f64.store (local.get $box)
              (if (result f64) (i32.le_u (local.get $op) (i32.const 8))
                (then (call $lane_two (local.get $op) (local.get $fr) (local.get $fy)))
                (else (if (result f64) (i32.eq (local.get $op) (i32.const 9))
                  (then (f64.add (local.get $fr) (f64.mul (local.get $fy) (local.get $fk))))
                  (else (local.get $fk))))))
            (i64.store (local.get $d) (i64.extend_i32_s (local.get $box)))
            (local.set $box (i32.add (local.get $box) (i32.const 8)))
            (local.set $d (i32.add (local.get $d) (i32.const 8)))
            (br $next)))
        (return (i32.const 0))))
    ;; one number out of many
    (local.set $end (i32.add (local.get $a) (i32.shl (local.get $n) (i32.const 3))))
    (local.set $eights (i32.add (local.get $a) (i32.shl (i32.and (local.get $n) (i32.const -8)) (i32.const 3))))
    (local.set $join (i32.const 1))
    (if (i32.ge_u (local.get $op) (i32.const 18))
      (then
        (local.set $join (i32.sub (local.get $op) (i32.const 13)))
        (if (i32.lt_u (local.get $a) (local.get $eights))
          (then
            (local.set $s0 (call $lane_f (i32.add (local.get $a) (i32.const 0))))
            (local.set $s1 (call $lane_f (i32.add (local.get $a) (i32.const 8))))
            (local.set $s2 (call $lane_f (i32.add (local.get $a) (i32.const 16))))
            (local.set $s3 (call $lane_f (i32.add (local.get $a) (i32.const 24))))
            (local.set $s4 (call $lane_f (i32.add (local.get $a) (i32.const 32))))
            (local.set $s5 (call $lane_f (i32.add (local.get $a) (i32.const 40))))
            (local.set $s6 (call $lane_f (i32.add (local.get $a) (i32.const 48))))
            (local.set $s7 (call $lane_f (i32.add (local.get $a) (i32.const 56))))
            (local.set $a (i32.add (local.get $a) (i32.const 64)))
            (block $done
              (loop $next
                (br_if $done (i32.ge_u (local.get $a) (local.get $eights)))
            (local.set $s0 (call $lane_two (local.get $join) (call $lane_f (i32.add (local.get $a) (i32.const 0))) (local.get $s0)))
            (local.set $s1 (call $lane_two (local.get $join) (call $lane_f (i32.add (local.get $a) (i32.const 8))) (local.get $s1)))
            (local.set $s2 (call $lane_two (local.get $join) (call $lane_f (i32.add (local.get $a) (i32.const 16))) (local.get $s2)))
            (local.set $s3 (call $lane_two (local.get $join) (call $lane_f (i32.add (local.get $a) (i32.const 24))) (local.get $s3)))
            (local.set $s4 (call $lane_two (local.get $join) (call $lane_f (i32.add (local.get $a) (i32.const 32))) (local.get $s4)))
            (local.set $s5 (call $lane_two (local.get $join) (call $lane_f (i32.add (local.get $a) (i32.const 40))) (local.get $s5)))
            (local.set $s6 (call $lane_two (local.get $join) (call $lane_f (i32.add (local.get $a) (i32.const 48))) (local.get $s6)))
            (local.set $s7 (call $lane_two (local.get $join) (call $lane_f (i32.add (local.get $a) (i32.const 56))) (local.get $s7)))
                (local.set $a (i32.add (local.get $a) (i32.const 64)))
                (br $next))))))
      (else
        (block $done
          (loop $next
            (br_if $done (i32.ge_u (local.get $a) (local.get $eights)))
            (local.set $s0 (f64.add (local.get $s0) (call $lane_x (local.get $op) (i32.add (local.get $a) (i32.const 0)) (i32.add (local.get $b) (i32.const 0)))))
            (local.set $s1 (f64.add (local.get $s1) (call $lane_x (local.get $op) (i32.add (local.get $a) (i32.const 8)) (i32.add (local.get $b) (i32.const 8)))))
            (local.set $s2 (f64.add (local.get $s2) (call $lane_x (local.get $op) (i32.add (local.get $a) (i32.const 16)) (i32.add (local.get $b) (i32.const 16)))))
            (local.set $s3 (f64.add (local.get $s3) (call $lane_x (local.get $op) (i32.add (local.get $a) (i32.const 24)) (i32.add (local.get $b) (i32.const 24)))))
            (local.set $s4 (f64.add (local.get $s4) (call $lane_x (local.get $op) (i32.add (local.get $a) (i32.const 32)) (i32.add (local.get $b) (i32.const 32)))))
            (local.set $s5 (f64.add (local.get $s5) (call $lane_x (local.get $op) (i32.add (local.get $a) (i32.const 40)) (i32.add (local.get $b) (i32.const 40)))))
            (local.set $s6 (f64.add (local.get $s6) (call $lane_x (local.get $op) (i32.add (local.get $a) (i32.const 48)) (i32.add (local.get $b) (i32.const 48)))))
            (local.set $s7 (f64.add (local.get $s7) (call $lane_x (local.get $op) (i32.add (local.get $a) (i32.const 56)) (i32.add (local.get $b) (i32.const 56)))))
            (local.set $a (i32.add (local.get $a) (i32.const 64)))
            (local.set $b (i32.add (local.get $b) (i32.const 64)))
            (br $next)))))
    (local.set $fr (call $lane_two (local.get $join)
      (call $lane_two (local.get $join) (call $lane_two (local.get $join) (local.get $s0) (local.get $s4)) (call $lane_two (local.get $join) (local.get $s2) (local.get $s6)))
      (call $lane_two (local.get $join) (call $lane_two (local.get $join) (local.get $s1) (local.get $s5)) (call $lane_two (local.get $join) (local.get $s3) (local.get $s7)))))
    (if (i32.and (i32.ge_u (local.get $op) (i32.const 18)) (i32.lt_u (local.get $n) (i32.const 8)))
      (then
        (local.set $fr (call $lane_f (local.get $a)))
        (local.set $a (i32.add (local.get $a) (i32.const 8)))))
    (block $done
      (loop $next
        (br_if $done (i32.ge_u (local.get $a) (local.get $end)))
        (local.set $fr (if (result f64) (i32.ge_u (local.get $op) (i32.const 18))
          (then (call $lane_two (local.get $join) (call $lane_f (local.get $a)) (local.get $fr)))
          (else (f64.add (local.get $fr) (call $lane_x (local.get $op) (local.get $a) (local.get $b))))))
        (local.set $a (i32.add (local.get $a) (i32.const 8)))
        (local.set $b (i32.add (local.get $b) (i32.const 8)))
        (br $next)))
    (local.set $box (call $box_f (local.get $fr)))
    (i64.store (local.get $d) (i64.extend_i32_s (local.get $box)))
    (i32.const 0))

  ;; BITS 12: paints into a picture; sdev_paint in runtime.s says what `what` and the job mean.
  ;; Gives -1 when something lies outside of its list.
  (func $paint_part (param $a i32) (param $b i32) (result i32)
    (local.set $a (i32.add (i32.mul (local.get $a) (local.get $b)) (i32.const 128)))
    (i32.shr_u (i32.add (local.get $a) (i32.shr_u (local.get $a) (i32.const 8))) (i32.const 8)))
  (func $paint_mix (param $at i32) (param $s i32) (param $a i32) (local $d i32) (local $o i32) (local $rb i32) (local $g i32)
    (if (i32.eqz (local.get $a)) (then (return)))
    (if (i32.eq (local.get $a) (i32.const 255)) (then (i32.store (local.get $at) (i32.or (local.get $s) (i32.const 0xFF000000))) (return)))
    (local.set $d (i32.load (local.get $at)))
    (local.set $o (i32.sub (i32.const 255) (local.get $a)))
    (local.set $rb (i32.add (i32.add (i32.mul (i32.and (local.get $s) (i32.const 0xFF00FF)) (local.get $a))
                                     (i32.mul (i32.and (local.get $d) (i32.const 0xFF00FF)) (local.get $o))) (i32.const 0x800080)))
    (local.set $rb (i32.and (i32.shr_u (i32.add (local.get $rb) (i32.and (i32.shr_u (local.get $rb) (i32.const 8)) (i32.const 0xFF00FF))) (i32.const 8)) (i32.const 0xFF00FF)))
    (local.set $g (i32.add (i32.add (i32.mul (i32.and (i32.shr_u (local.get $s) (i32.const 8)) (i32.const 255)) (local.get $a))
                                    (i32.mul (i32.and (i32.shr_u (local.get $d) (i32.const 8)) (i32.const 255)) (local.get $o))) (i32.const 128)))
    (local.set $g (i32.and (i32.add (local.get $g) (i32.shr_u (local.get $g) (i32.const 8))) (i32.const 0xFF00)))
    (i32.store (local.get $at) (i32.or (i32.or (local.get $rb) (local.get $g)) (i32.const 0xFF000000))))
  ;; do h rows of w, `row` apart, lie within `most`? w and h are above 0
  (func $paint_rows (param $place i32) (param $row i32) (param $w i32) (param $h i32) (param $most i64) (result i32)
    (if (i32.or (i32.lt_s (local.get $place) (i32.const 0)) (i32.lt_s (local.get $row) (i32.const 0))) (then (return (i32.const 0))))
    (i64.le_s (i64.add (i64.add (i64.extend_i32_u (local.get $place)) (i64.extend_i32_u (local.get $w)))
                       (i64.mul (i64.extend_i32_u (i32.sub (local.get $h) (i32.const 1))) (i64.extend_i32_u (local.get $row)))) (local.get $most)))
  (func $paint (param $what i32) (param $job i32) (result i32)
    (local $to i32) (local $from i32) (local $w i32) (local $h i32) (local $colour i32) (local $strength i32) (local $row i32) (local $fromrow i32)
    (local $x i32) (local $a i32) (local $c i32) (local $sum i32) (local $d i32) (local $s i32)
    (if (i64.gt_u (i64.add (i64.extend_i32_u (local.get $job)) (i64.const 84)) (i64.extend_i32_u (global.get $hp))) (then (return (i32.const -1))))
    (if (i32.or (i32.lt_u (i32.load (local.get $job)) (i32.const 10)) (i32.gt_u (i32.sub (local.get $what) (i32.const 1)) (i32.const 5))) (then (return (i32.const -1))))
    (local.set $to (i32.load offset=4 (local.get $job)))
    (local.set $row (i32.load offset=20 (local.get $job)))
    (local.set $w (i32.load offset=28 (local.get $job)))
    (local.set $h (i32.load offset=36 (local.get $job)))
    (local.set $colour (i32.load offset=44 (local.get $job)))
    (local.set $strength (i32.and (i32.load offset=52 (local.get $job)) (i32.const 255)))
    (local.set $from (i32.load offset=60 (local.get $job)))
    (local.set $fromrow (i32.load offset=76 (local.get $job)))
    (if (i32.or (i32.le_s (local.get $w) (i32.const 0)) (i32.le_s (local.get $h) (i32.const 0))) (then (return (i32.const 0))))
    (if (i32.eqz (local.get $to)) (then (return (i32.const -1))))
    (if (i64.gt_u (i64.add (i64.extend_i32_u (local.get $to)) (i64.const 4)) (i64.extend_i32_u (global.get $hp))) (then (return (i32.const -1))))
    (if (i32.eqz (call $paint_rows (i32.load offset=12 (local.get $job)) (local.get $row) (local.get $w) (local.get $h)
          (i64.shl (i64.extend_i32_u (i32.load (local.get $to))) (select (i64.const 3) (i64.const 1) (i32.eq (local.get $what) (i32.const 6))))))
      (then (return (i32.const -1))))
    (if (i32.ne (local.get $what) (i32.const 1))
      (then
        (if (i32.eqz (local.get $from)) (then (return (i32.const -1))))
        (if (i64.gt_u (i64.add (i64.extend_i32_u (local.get $from)) (i64.const 4)) (i64.extend_i32_u (global.get $hp))) (then (return (i32.const -1))))
        (if (i32.eqz (call $paint_rows (i32.load offset=68 (local.get $job)) (local.get $fromrow) (local.get $w) (local.get $h)
              (if (result i64) (i32.eq (local.get $what) (i32.const 2))
                (then (i64.extend_i32_u (i32.sub (i32.sub (global.get $hp) (local.get $from)) (i32.const 4))))
                (else (i64.shl (i64.extend_i32_u (i32.load (local.get $from))) (i64.extend_i32_u (i32.lt_u (local.get $what) (i32.const 5))))))))
          (then (return (i32.const -1))))))
    ;; from here on: places in memory, and rows in bytes
    (local.set $a (select (i32.const 0) (i32.const 2) (i32.eq (local.get $what) (i32.const 6))))
    (local.set $to (i32.add (i32.add (local.get $to) (i32.const 4)) (i32.shl (i32.load offset=12 (local.get $job)) (local.get $a))))
    (local.set $row (i32.shl (local.get $row) (local.get $a)))
    (local.set $a (select (i32.const 0) (select (i32.const 2) (i32.const 3) (i32.lt_u (local.get $what) (i32.const 5))) (i32.eq (local.get $what) (i32.const 2))))
    (local.set $from (i32.add (i32.add (local.get $from) (i32.const 4)) (i32.shl (i32.load offset=68 (local.get $job)) (local.get $a))))
    (local.set $fromrow (i32.shl (local.get $fromrow) (local.get $a)))
    (loop $down
      (local.set $x (i32.const 0))
      (local.set $sum (i32.const 0))
      (local.set $d (local.get $to))
      (local.set $s (local.get $from))
      (if (i32.eq (local.get $what) (i32.const 1))
        (then
          (if (i32.eq (local.get $strength) (i32.const 255))
            (then
              (local.set $c (i32.or (local.get $colour) (i32.const 0xFF000000)))
              (loop $right
                (i32.store (local.get $d) (local.get $c))
                (local.set $d (i32.add (local.get $d) (i32.const 4)))
                (br_if $right (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $w)))))
            (else
              (loop $right
                (call $paint_mix (local.get $d) (local.get $colour) (local.get $strength))
                (local.set $d (i32.add (local.get $d) (i32.const 4)))
                (br_if $right (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $w)))))))
        (else (if (i32.eq (local.get $what) (i32.const 2))
          (then
            (loop $right
              (if (local.tee $a (i32.load8_u (local.get $s)))
                (then (call $paint_mix (local.get $d) (local.get $colour) (call $paint_part (local.get $a) (local.get $strength)))))
              (local.set $s (i32.add (local.get $s) (i32.const 1)))
              (local.set $d (i32.add (local.get $d) (i32.const 4)))
              (br_if $right (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $w)))))
          (else (if (i32.le_u (local.get $what) (i32.const 4))
            (then
              (loop $right
                (local.set $c (i32.load (local.get $s)))
                (if (i32.eq (local.get $what) (i32.const 4))
                  (then (i32.store (local.get $d) (local.get $c)))
                  (else (call $paint_mix (local.get $d) (local.get $c) (call $paint_part (i32.shr_u (local.get $c) (i32.const 24)) (local.get $strength)))))
                (local.set $s (i32.add (local.get $s) (i32.const 4)))
                (local.set $d (i32.add (local.get $d) (i32.const 4)))
                (br_if $right (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $w)))))
            (else
              (loop $right
                (local.set $sum (i32.add (local.get $sum) (i32.load (local.get $s))))
                (i64.store (local.get $s) (i64.const 0))
                (local.set $a (i32.shr_u (select (i32.sub (i32.const 0) (local.get $sum)) (local.get $sum) (i32.lt_s (local.get $sum) (i32.const 0))) (i32.const 9)))
                (if (i32.gt_u (local.get $a) (i32.const 255)) (then (local.set $a (i32.const 255))))
                (if (i32.eq (local.get $what) (i32.const 6))
                  (then
                    (i32.store8 (local.get $d) (local.get $a))
                    (local.set $d (i32.add (local.get $d) (i32.const 1))))
                  (else
                    (call $paint_mix (local.get $d) (local.get $colour) (call $paint_part (local.get $a) (local.get $strength)))
                    (local.set $d (i32.add (local.get $d) (i32.const 4)))))
                (local.set $s (i32.add (local.get $s) (i32.const 8)))
                (br_if $right (i32.lt_u (local.tee $x (i32.add (local.get $x) (i32.const 1))) (local.get $w))))))))))
      (local.set $to (i32.add (local.get $to) (local.get $row)))
      (local.set $from (i32.add (local.get $from) (local.get $fromrow)))
      (br_if $down (local.tee $h (i32.sub (local.get $h) (i32.const 1)))))
    (i32.const 0))

  ;; what BITS (0xC8) does with a and b
  ;; Lists of words hold 64 bits in every item, as in native programs: _bytes turns such a
  ;; list into a text where it lies, because both begin with their length.
  (func $bits (param $what i32) (param $x i64) (param $y i64) (result i64) (local $a i32) (local $b i32)
    (if (i32.eq (local.get $what) (i32.const 0)) (then (return (i64.and (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $what) (i32.const 1)) (then (return (i64.or (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $what) (i32.const 2)) (then (return (i64.xor (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $what) (i32.const 3)) (then (return (i64.shl (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $what) (i32.const 4)) (then (return (i64.shr_u (local.get $x) (local.get $y)))))
    (if (i32.eq (local.get $what) (i32.const 13)) (then (return (call $plus (local.get $x) (local.get $y)))))
    (if (i32.gt_u (local.get $what) (i32.const 13)) (then (return (call $either (local.get $what) (local.get $x) (local.get $y)))))
    (local.set $a (i32.wrap_i64 (local.get $x)))
    (local.set $b (i32.wrap_i64 (local.get $y)))
    (if (i32.eq (local.get $what) (i32.const 5)) (then (return (i64.extend_i32_u (i32.rotl (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 6)) (then (return (i64.shr_u
      (i64.mul (i64.extend_i32_u (local.get $a)) (i64.extend_i32_u (local.get $b))) (i64.const 32)))))
    (if (i32.eq (local.get $what) (i32.const 7))
      (then
        ;; compared in 64 bits, so that no place wraps round to a good one
        (if (i64.gt_u (i64.add (i64.extend_i32_u (local.get $b)) (i64.const 4)) (i64.extend_i32_u (i32.load (local.get $a))))
          (then (return (i64.const 0))))
        (return (i64.load32_u offset=4 (i32.add (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 9)) (then (return (i64.extend_i32_s (call $bytes_move (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 10)) (then (return (i64.extend_i32_s (call $bytes_same (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 11)) (then (return (i64.extend_i32_s (call $lanes (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 12)) (then (return (i64.extend_i32_s (call $paint (local.get $a) (local.get $b))))))
    ;; 8: never more than the list holds
    (if (i64.gt_u (local.get $y) (i64.shl (i64.extend_i32_u (i32.load (local.get $a))) (i64.const 3)))
      (then (local.set $b (i32.shl (i32.load (local.get $a)) (i32.const 3)))))
    (i32.store (local.get $a) (local.get $b))
    (local.get $x))

  (func $read_u8 (param $ip i32) (result i32)
    (i32.load8_u (i32.add (global.get $CODE_BASE) (local.get $ip))))

  (func $read_i32 (param $ip i32) (result i32)
    (i32.load (i32.add (global.get $CODE_BASE) (local.get $ip))))

  (func $read_i16 (param $ip i32) (result i32)
    ;; sign-extend a little-endian 16-bit value
    (i32.shr_s
      (i32.shl (i32.load16_u (i32.add (global.get $CODE_BASE) (local.get $ip)))
               (i32.const 16))
      (i32.const 16)))

  (func $read_f64 (param $ip i32) (result f64)
    (f64.load (i32.add (global.get $CODE_BASE) (local.get $ip))))

  ;; Box an f64 onto the heap; returns the pointer.
  (func $box_f (param $x f64) (result i32) (local $p i32)
    (local.set $p (call $alloc_f (i32.const 8)))
    (f64.store (local.get $p) (local.get $x))
    (local.get $p))

  ;; ---- Milestone 5t: tomes (string-keyed dictionaries) -------------------
  ;; Keys are string blobs [len|bytes] or numbers; $tnew says how a tome lies in memory.

  ;; The length of the text at $p, or -1 when there can be none: compilers
  ;; compare values that may be numbers too. 0 (a missing item) reads as empty.
  (func $textlen (param $p i32) (result i32) (local $n i32) (local $end i32)
    (if (i32.eqz (local.get $p)) (then (return (i32.const 0))))
    (if (i32.ge_u (local.get $p) (global.get $HEAP_BASE))
      (then
        ;; what $alloc gives lies at a multiple of 4
        (if (i32.and (local.get $p) (i32.const 3)) (then (return (i32.const -1))))
        (local.set $end (global.get $hp)))
      (else
        ;; the program's own texts end where the stacks begin
        (if (i32.lt_u (local.get $p) (global.get $TEXT_BASE)) (then (return (i32.const -1))))
        (local.set $end (global.get $HANDLER_BASE))))
    ;; $end is at least 4
    (if (i32.gt_u (local.get $p) (i32.sub (local.get $end) (i32.const 4))) (then (return (i32.const -1))))
    (local.set $n (i32.load (local.get $p)))
    (if (i32.gt_u (local.get $n)
                  (i32.sub (i32.sub (local.get $end) (local.get $p)) (i32.const 4)))
      (then (return (i32.const -1))))
    (local.get $n))

  ;; The place a cell holds, or 1, where nothing ever lies, when it is a number that no place
  ;; can be: places are 32 bits wide and extended with their sign.
  (func $place (param $v i64) (result i32)
    (select (i32.wrap_i64 (local.get $v)) (i32.const 1)
            (i64.eq (i64.extend_i32_s (i32.wrap_i64 (local.get $v))) (local.get $v))))

  ;; A whole number as a string blob: its digits, with a minus before them.
  (func $i2s (param $a i64) (result i32)
    (local $neg i32) (local $n i32) (local $tmp i64) (local $dst i32) (local $addr i32)
    (if (i64.lt_s (local.get $a) (i64.const 0))
      (then
        (local.set $a (i64.sub (i64.const 0) (local.get $a)))
        (local.set $neg (i32.const 1))))
    ;; $n = digit count (>=1 even for zero)
    (local.set $tmp (local.get $a))
    (loop $count
      (local.set $n (i32.add (local.get $n) (i32.const 1)))
      (local.set $tmp (i64.div_u (local.get $tmp) (i64.const 10)))
      (br_if $count (i64.ne (local.get $tmp) (i64.const 0))))
    (local.set $n (i32.add (local.get $n) (local.get $neg)))
    (local.set $dst (call $alloc (i32.add (i32.const 4) (local.get $n))))
    (i32.store (local.get $dst) (local.get $n))
    ;; write digits backward from end
    (local.set $addr (i32.add (local.get $dst) (i32.add (i32.const 4) (local.get $n))))
    (loop $digit
      (local.set $addr (i32.sub (local.get $addr) (i32.const 1)))
      (i64.store8 (local.get $addr)
        (i64.add (i64.const 48) (i64.rem_u (local.get $a) (i64.const 10))))
      (local.set $a (i64.div_u (local.get $a) (i64.const 10)))
      (br_if $digit (i64.ne (local.get $a) (i64.const 0))))
    (if (local.get $neg)
      (then (i32.store8 offset=4 (local.get $dst) (i32.const 45))))
    (local.get $dst))

  ;; What an instruction takes for a text may be a number: `upper(v)` with 7 in v.
  ;; Then it is the text that number is written as.
  (func $astext (param $v i64) (result i32)
    (if (result i32) (i32.lt_s (call $textlen (call $place (local.get $v))) (i32.const 0))
      (then (call $i2s (local.get $v)))
      (else (i32.wrap_i64 (local.get $v)))))

  ;; BITS 13: `a + b` where both may be a text or a number. They are joined when one is
  ;; a text, with 0 as "0", and added otherwise.
  (func $is_text (param $v i64) (result i32)
    (i32.and (i64.ne (local.get $v) (i64.const 0)) (i32.ge_s (call $textlen (call $place (local.get $v))) (i32.const 0))))
  ;; Whether $p is the place of a decimal: see $alloc_f. A whole number can be one too,
  ;; by chance, so this is asked only where a decimal can be.
  (func $is_f (param $v i64) (result i32) (local $p i32)
    (local.set $p (call $place (local.get $v)))
    (i32.and (i32.and (i32.eq (i32.and (local.get $p) (i32.const 3)) (i32.const 2)) (i32.ge_u (local.get $p) (global.get $HEAP_BASE)))
             (i32.le_u (local.get $p) (i32.sub (global.get $hp) (i32.const 8)))))
  (func $as_f (param $v i64) (result f64)
    (if (result f64) (call $is_f (local.get $v))
      (then (f64.load (i32.wrap_i64 (local.get $v))))
      (else (f64.convert_i64_s (local.get $v)))))
  ;; a / b and a % b of whole numbers: 0 when b is 0, and no trap for the lowest number by -1
  (func $quot (param $a i64) (param $b i64) (result i64)
    (if (i64.eqz (local.get $b)) (then (return (i64.const 0))))
    (if (i64.eq (local.get $b) (i64.const -1)) (then (return (i64.sub (i64.const 0) (local.get $a)))))
    (i64.div_s (local.get $a) (local.get $b)))
  (func $left (param $a i64) (param $b i64) (result i64)
    (if (i64.le_u (i64.add (local.get $b) (i64.const 1)) (i64.const 1)) (then (return (i64.const 0))))
    (i64.rem_s (local.get $a) (local.get $b)))
  (func $box_v (param $x f64) (result i64) (i64.extend_i32_s (call $box_f (local.get $x))))
  ;; What is left of $x after taking $y away as often as possible, exactly; with the sign of $x.
  (func $fmod (param $x f64) (param $y f64) (result f64)
    (local $a i64) (local $b i64) (local $ea i32) (local $eb i32) (local $sign i64) (local $d i64)
    (local.set $a (i64.reinterpret_f64 (local.get $x)))
    (local.set $sign (i64.and (local.get $a) (i64.const 0x8000000000000000)))
    (local.set $a (i64.and (local.get $a) (i64.const 0x7FFFFFFFFFFFFFFF)))
    (local.set $b (i64.and (i64.reinterpret_f64 (local.get $y)) (i64.const 0x7FFFFFFFFFFFFFFF)))
    ;; by 0, of Infinity, or no numbers at all
    (if (i32.or (i32.or (i64.eqz (local.get $b)) (i64.ge_u (local.get $a) (i64.const 0x7FF0000000000000)))
                (i64.gt_u (local.get $b) (i64.const 0x7FF0000000000000)))
      (then (return (f64.div (f64.const 0) (f64.const 0)))))
    (if (i64.lt_u (local.get $a) (local.get $b)) (then (return (local.get $x))))
    ;; as whole numbers times a power of 2
    (local.set $ea (i32.wrap_i64 (i64.shr_u (local.get $a) (i64.const 52))))
    (local.set $eb (i32.wrap_i64 (i64.shr_u (local.get $b) (i64.const 52))))
    (local.set $a (i64.and (local.get $a) (i64.const 0xFFFFFFFFFFFFF)))
    (local.set $b (i64.and (local.get $b) (i64.const 0xFFFFFFFFFFFFF)))
    (if (local.get $ea) (then (local.set $a (i64.or (local.get $a) (i64.const 0x10000000000000)))) (else (local.set $ea (i32.const 1))))
    (if (local.get $eb) (then (local.set $b (i64.or (local.get $b) (i64.const 0x10000000000000)))) (else (local.set $eb (i32.const 1))))
    ;; both with 53 bits, also the smallest decimals
    (loop $wide
      (if (i64.lt_u (local.get $a) (i64.const 0x10000000000000))
        (then (local.set $a (i64.shl (local.get $a) (i64.const 1))) (local.set $ea (i32.sub (local.get $ea) (i32.const 1))) (br $wide))))
    (loop $wide
      (if (i64.lt_u (local.get $b) (i64.const 0x10000000000000))
        (then (local.set $b (i64.shl (local.get $b) (i64.const 1))) (local.set $eb (i32.sub (local.get $eb) (i32.const 1))) (br $wide))))
    (block $done
      (loop $next
        (local.set $d (i64.sub (local.get $a) (local.get $b)))
        (if (i64.ge_s (local.get $d) (i64.const 0)) (then (local.set $a (local.get $d))))
        (br_if $done (i32.or (i32.le_s (local.get $ea) (local.get $eb)) (i64.eqz (local.get $a))))
        (local.set $a (i64.shl (local.get $a) (i64.const 1)))
        (local.set $ea (i32.sub (local.get $ea) (i32.const 1)))
        (br $next)))
    (if (i64.eqz (local.get $a)) (then (return (f64.reinterpret_i64 (local.get $sign)))))
    (loop $wide
      (if (i64.lt_u (local.get $a) (i64.const 0x10000000000000))
        (then (local.set $a (i64.shl (local.get $a) (i64.const 1))) (local.set $ea (i32.sub (local.get $ea) (i32.const 1))) (br $wide))))
    (if (i32.gt_s (local.get $ea) (i32.const 0))
      (then (local.set $a (i64.add (i64.and (local.get $a) (i64.const 0xFFFFFFFFFFFFF)) (i64.shl (i64.extend_i32_u (local.get $ea)) (i64.const 52)))))
      (else (local.set $a (i64.shr_u (local.get $a) (i64.extend_i32_u (i32.sub (i32.const 1) (local.get $ea)))))))
    (f64.reinterpret_i64 (i64.or (local.get $a) (local.get $sign))))

  ;; BITS 25: the sum of the list $list, whose items may be decimals or whole numbers.
  ;; A whole number up to the first decimal.
  (func $total (param $list i32) (result i64) (local $n i32) (local $sum i64) (local $dec i32) (local $all f64) (local $v i64)
    (local.set $n (i32.load (local.get $list)))
    (local.set $list (i32.add (local.get $list) (i32.const 4)))
    (block $done
      (loop $next
        (br_if $done (i32.eqz (local.get $n)))
        (local.set $v (i64.load (local.get $list)))
        (if (i32.eqz (local.get $dec))
          (then
            (if (i32.eqz (call $is_f (local.get $v)))
              (then (local.set $sum (i64.add (local.get $sum) (local.get $v))))
              (else
                (local.set $dec (i32.const 1))
                (local.set $all (f64.convert_i64_s (local.get $sum)))))))
        (if (local.get $dec) (then (local.set $all (f64.add (local.get $all) (call $as_f (local.get $v))))))
        (local.set $list (i32.add (local.get $list) (i32.const 8)))
        (local.set $n (i32.sub (local.get $n) (i32.const 1)))
        (br $next)))
    (if (result i64) (local.get $dec) (then (call $box_v (local.get $all))) (else (local.get $sum))))

  ;; BITS 14 to 27: + - * / < > is, where each side may be a decimal, a whole number or,
  ;; for `+` and `is`, a text; then % min max, abs of $a, the sum of the list $a, <= and >=.
  (func $either (param $what i32) (param $a i64) (param $b i64) (result i64) (local $x f64) (local $y f64)
    (if (i32.or (call $is_f (local.get $a)) (call $is_f (local.get $b)))
      (then
        (if (i32.eq (local.get $what) (i32.const 14))
          (then
            (if (call $is_text (local.get $a)) (then (return (call $plus (local.get $a) (i64.extend_i32_s (call $f2s (f64.load (i32.wrap_i64 (local.get $b)))))))))
            (if (call $is_text (local.get $b)) (then (return (call $plus (i64.extend_i32_s (call $f2s (f64.load (i32.wrap_i64 (local.get $a))))) (local.get $b)))))))
        (if (i32.eq (local.get $what) (i32.const 20))
          (then (if (i32.or (call $is_text (local.get $a)) (call $is_text (local.get $b))) (then (return (i64.const 0))))))
        (local.set $x (call $as_f (local.get $a)))
        (local.set $y (call $as_f (local.get $b)))
        (if (i32.eq (local.get $what) (i32.const 14)) (then (return (call $box_v (f64.add (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 15)) (then (return (call $box_v (f64.sub (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 16)) (then (return (call $box_v (f64.mul (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 17)) (then (return (call $box_v (f64.div (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 18)) (then (return (i64.extend_i32_u (f64.lt (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 19)) (then (return (i64.extend_i32_u (f64.gt (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 26)) (then (return (i64.extend_i32_u (f64.le (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 27)) (then (return (i64.extend_i32_u (f64.ge (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 21)) (then (return (call $box_v (call $fmod (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 22)) (then (return (call $box_v (f64.min (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 23)) (then (return (call $box_v (f64.max (local.get $x) (local.get $y))))))
        (if (i32.eq (local.get $what) (i32.const 24)) (then (return (call $box_v (f64.abs (local.get $x))))))
        (return (i64.extend_i32_u (f64.eq (local.get $x) (local.get $y))))))
    (if (i32.eq (local.get $what) (i32.const 14)) (then (return (call $plus (local.get $a) (local.get $b)))))
    (if (i32.eq (local.get $what) (i32.const 15)) (then (return (i64.sub (local.get $a) (local.get $b)))))
    (if (i32.eq (local.get $what) (i32.const 16)) (then (return (i64.mul (local.get $a) (local.get $b)))))
    (if (i32.eq (local.get $what) (i32.const 17)) (then (return (call $quot (local.get $a) (local.get $b)))))
    (if (i32.eq (local.get $what) (i32.const 18)) (then (return (i64.extend_i32_u (i64.lt_s (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 19)) (then (return (i64.extend_i32_u (i64.gt_s (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 26)) (then (return (i64.extend_i32_u (i64.le_s (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 27)) (then (return (i64.extend_i32_u (i64.ge_s (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 21)) (then (return (call $left (local.get $a) (local.get $b)))))
    (if (i32.eq (local.get $what) (i32.const 22)) (then (return (select (local.get $a) (local.get $b) (i64.lt_s (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 23)) (then (return (select (local.get $a) (local.get $b) (i64.gt_s (local.get $a) (local.get $b))))))
    (if (i32.eq (local.get $what) (i32.const 24))
      (then (return (select (i64.sub (i64.const 0) (local.get $a)) (local.get $a) (i64.lt_s (local.get $a) (i64.const 0))))))
    (if (i32.eq (local.get $what) (i32.const 25)) (then (return (call $total (i32.wrap_i64 (local.get $a))))))
    (i64.extend_i32_u (call $same_text (local.get $a) (local.get $b))))
  (func $plus (param $x i64) (param $y i64) (result i64)
    (local $a i32) (local $b i32) (local $n i32) (local $dst i32)
    (if (i32.eqz (i32.or (call $is_text (local.get $x)) (call $is_text (local.get $y))))
      (then (return (i64.add (local.get $x) (local.get $y)))))
    (local.set $a (if (result i32) (call $is_text (local.get $x)) (then (i32.wrap_i64 (local.get $x))) (else (call $i2s (local.get $x)))))
    (local.set $b (if (result i32) (call $is_text (local.get $y)) (then (i32.wrap_i64 (local.get $y))) (else (call $i2s (local.get $y)))))
    (local.set $n (i32.add (i32.load (local.get $a)) (i32.load (local.get $b))))
    (local.set $dst (call $alloc (i32.add (local.get $n) (i32.const 4))))
    (i32.store (local.get $dst) (local.get $n))
    (memory.copy (i32.add (local.get $dst) (i32.const 4)) (i32.add (local.get $a) (i32.const 4)) (i32.load (local.get $a)))
    (memory.copy (i32.add (i32.add (local.get $dst) (i32.const 4)) (i32.load (local.get $a)))
                 (i32.add (local.get $b) (i32.const 4)) (i32.load (local.get $b)))
    (i64.extend_i32_s (local.get $dst)))

  ;; Two cells as `is` compares them: the same number or place, or texts with the same bytes.
  (func $same_text (param $a i64) (param $b i64) (result i32) (local $p i32)
    (if (i64.eq (local.get $a) (local.get $b)) (then (return (i32.const 1))))
    (local.set $p (call $place (local.get $a)))
    (if (i32.lt_s (call $textlen (local.get $p)) (i32.const 0)) (then (return (i32.const 0))))
    (call $streq (local.get $p) (call $place (local.get $b))))

  ;; Byte-wise string blob equality.
  (func $streq (param $a i32) (param $b i32) (result i32) (local $n i32)
    (if (i32.eq (local.get $a) (local.get $b)) (then (return (i32.const 1))))
    (local.set $n (call $textlen (local.get $a)))
    (if (i32.or (i32.lt_s (local.get $n) (i32.const 0))
                (i32.ne (local.get $n) (call $textlen (local.get $b))))
      (then (return (i32.const 0))))
    (local.set $a (i32.add (local.get $a) (i32.const 4)))
    (local.set $b (i32.add (local.get $b) (i32.const 4)))
    (block $done (loop $cmp
      (br_if $done (i32.eqz (local.get $n)))
      (if (i32.ne (i32.load8_u (local.get $a)) (i32.load8_u (local.get $b)))
        (then (return (i32.const 0))))
      (local.set $a (i32.add (local.get $a) (i32.const 1)))
      (local.set $b (i32.add (local.get $b) (i32.const 1)))
      (local.set $n (i32.sub (local.get $n) (i32.const 1)))
      (br $cmp)))
    (i32.const 1))

  ;; Sentinel stored in word 0 of every tome. No list can legitimately have
  ;; this length (it would need 8 GiB), so the check is unambiguous.
  (global $TOME_MAGIC i32 (i32.const 0x7FED10E5))

  ;; Milestone 5x: closure objects. [MAGIC | code target | ncaps | caps…].
  ;; The magic word lets CALLV tell a closure handle apart from the plain
  ;; code offset that `ref NAME` produces.
  (global $CLOS_MAGIC i32 (i32.const 0x7FC105E5))

  (func $is_closure (param $p i32) (result i32)
    (if (i32.lt_u (local.get $p) (global.get $HEAP_BASE)) (then (return (i32.const 0))))
    (if (i32.ge_u (local.get $p) (global.get $hp)) (then (return (i32.const 0))))
    (i32.eq (i32.load (local.get $p)) (global.get $CLOS_MAGIC)))

  (func $is_tome (param $p i32) (result i32)
    (if (i32.lt_u (local.get $p) (global.get $HEAP_BASE)) (then (return (i32.const 0))))
    (if (i32.gt_u (local.get $p) (i32.sub (global.get $hp) (i32.const 24))) (then (return (i32.const 0))))
    (i32.eq (i32.load (local.get $p)) (global.get $TOME_MAGIC)))

  ;; FNV-1a 32-bit hash over a [u32 len | bytes] string blob.
  (func $strhash (param $v i64) (result i32)
    (local $s i32) (local $n i32) (local $i i32) (local $h i32)
    (local.set $s (call $place (local.get $v)))
    (local.set $n (call $textlen (local.get $s)))
    ;; a number as a key
    (if (i32.lt_s (local.get $n) (i32.const 0))
      (then (return (i32.mul (i32.wrap_i64 (i64.xor (local.get $v) (i64.shr_u (local.get $v) (i64.const 32)))) (i32.const 16777619)))))
    (local.set $h (i32.const -2128831035)) ;; 0x811c9dc5
    (local.set $i (i32.const 0))
    (block $done (loop $lp
      (br_if $done (i32.ge_s (local.get $i) (local.get $n)))
      (local.set $h
        (i32.mul
          (i32.xor (local.get $h)
                   (i32.load8_u (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i)))))
          (i32.const 16777619))) ;; 0x01000193
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $lp)))
    (local.get $h))

  ;; Compact O(1) hash tome header (24 bytes):
  ;;   [0: MAGIC | 4: count | 8: cap | 12: entriesPtr | 16: bucketsPtr | 20: bmask]
  ;; `entriesPtr` keeps dense (keyPtr, val) pairs in exact insertion order 0..count-1,
  ;; while `bucketsPtr` holds power-of-2 open-addressed indices (`entry_idx + 1`, 0 = empty)
  ;; at <= 50% load factor.
  (func $tnew (param $cap i32) (result i32)
    (local $t i32) (local $bcap i32) (local $bp i32) (local $i i32)
    (if (i32.lt_s (local.get $cap) (i32.const 4))
      (then (local.set $cap (i32.const 4))))
    (local.set $bcap (i32.const 8))
    (block $bd (loop $bl
      (br_if $bd (i32.ge_s (local.get $bcap) (i32.mul (local.get $cap) (i32.const 2))))
      (local.set $bcap (i32.shl (local.get $bcap) (i32.const 1)))
      (br $bl)))
    (local.set $t (call $alloc (i32.const 24)))
    (local.set $bp (call $alloc (i32.mul (local.get $bcap) (i32.const 4))))
    (local.set $i (i32.const 0))
    (block $zd (loop $zl
      (br_if $zd (i32.ge_s (local.get $i) (local.get $bcap)))
      (i32.store (i32.add (local.get $bp) (i32.mul (local.get $i) (i32.const 4))) (i32.const 0))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $zl)))
    (i32.store           (local.get $t) (global.get $TOME_MAGIC))
    (i32.store offset=4  (local.get $t) (i32.const 0))
    (i32.store offset=8  (local.get $t) (local.get $cap))
    ;; entries: cap × 16-byte pairs (key cell, value cell)
    (i32.store offset=12 (local.get $t)
      (call $alloc (i32.mul (local.get $cap) (i32.const 16))))
    (i32.store offset=16 (local.get $t) (local.get $bp))
    (i32.store offset=20 (local.get $t) (i32.sub (local.get $bcap) (i32.const 1)))
    (local.get $t))

  ;; O(1) hash lookup: index of key in tome, or -1.
  (func $tfind (param $t i32) (param $k i64) (result i32)
    (local $e i32) (local $bp i32) (local $bmask i32) (local $slot i32) (local $b i32) (local $idx i32)
    ;; Anything else has no bucket table, and the search below would never end.
    (if (i32.eqz (call $is_tome (local.get $t))) (then (return (i32.const -1))))
    (local.set $e     (i32.load offset=12 (local.get $t)))
    (local.set $bp    (i32.load offset=16 (local.get $t)))
    (local.set $bmask (i32.load offset=20 (local.get $t)))
    (local.set $slot  (i32.and (call $strhash (local.get $k)) (local.get $bmask)))
    (block $done (loop $probe
      (local.set $b (i32.load (i32.add (local.get $bp) (i32.mul (local.get $slot) (i32.const 4)))))
      (br_if $done (i32.eqz (local.get $b)))
      (local.set $idx (i32.sub (local.get $b) (i32.const 1)))
      (if (call $same_text
            (i64.load (i32.add (local.get $e) (i32.mul (local.get $idx) (i32.const 16))))
            (local.get $k))
        (then (return (local.get $idx))))
      (local.set $slot (i32.and (i32.add (local.get $slot) (i32.const 1)) (local.get $bmask)))
      (br $probe)))
    (i32.const -1))

  (func $tset (param $t i32) (param $k i64) (param $v i64)
    (local $n i32) (local $cap i32) (local $e i32) (local $bp i32) (local $bmask i32)
    (local $slot i32) (local $b i32) (local $idx i32)
    (local $ne i32) (local $nb i32) (local $nbcap i32) (local $nbmask i32) (local $j i32) (local $s i32)
    (if (i32.eqz (call $is_tome (local.get $t))) (then (return)))
    (local.set $e     (i32.load offset=12 (local.get $t)))
    (local.set $bp    (i32.load offset=16 (local.get $t)))
    (local.set $bmask (i32.load offset=20 (local.get $t)))
    (local.set $slot  (i32.and (call $strhash (local.get $k)) (local.get $bmask)))
    (block $insert (loop $probe
      (local.set $b (i32.load (i32.add (local.get $bp) (i32.mul (local.get $slot) (i32.const 4)))))
      (br_if $insert (i32.eqz (local.get $b)))
      (local.set $idx (i32.sub (local.get $b) (i32.const 1)))
      (if (call $same_text
            (i64.load (i32.add (local.get $e) (i32.mul (local.get $idx) (i32.const 16))))
            (local.get $k))
        (then
          (i64.store offset=8
            (i32.add (local.get $e) (i32.mul (local.get $idx) (i32.const 16)))
            (local.get $v))
          (return)))
      (local.set $slot (i32.and (i32.add (local.get $slot) (i32.const 1)) (local.get $bmask)))
      (br $probe)))
    (local.set $n   (i32.load offset=4 (local.get $t)))
    (local.set $cap (i32.load offset=8 (local.get $t)))
    (if (i32.lt_s (local.get $n) (local.get $cap))
      (then
        (i64.store          (i32.add (local.get $e) (i32.mul (local.get $n) (i32.const 16))) (local.get $k))
        (i64.store offset=8 (i32.add (local.get $e) (i32.mul (local.get $n) (i32.const 16))) (local.get $v))
        (i32.store (i32.add (local.get $bp) (i32.mul (local.get $slot) (i32.const 4)))
                   (i32.add (local.get $n) (i32.const 1)))
        (i32.store offset=4 (local.get $t) (i32.add (local.get $n) (i32.const 1)))
        (return)))
    ;; grow: double capacity + double hash buckets, copy pairs in insertion order, and re-index
    (local.set $ne     (call $alloc (i32.mul (local.get $cap) (i32.const 32))))
    (local.set $nbcap  (i32.shl (i32.add (local.get $bmask) (i32.const 1)) (i32.const 1)))
    (local.set $nbmask (i32.sub (local.get $nbcap) (i32.const 1)))
    (local.set $nb     (call $alloc (i32.mul (local.get $nbcap) (i32.const 4))))
    (local.set $j (i32.const 0))
    (block $zd (loop $zl
      (br_if $zd (i32.ge_s (local.get $j) (local.get $nbcap)))
      (i32.store (i32.add (local.get $nb) (i32.mul (local.get $j) (i32.const 4))) (i32.const 0))
      (local.set $j (i32.add (local.get $j) (i32.const 1)))
      (br $zl)))
    (local.set $j (i32.const 0))
    (memory.copy (local.get $ne) (local.get $e) (i32.mul (local.get $n) (i32.const 16)))
    (i64.store          (i32.add (local.get $ne) (i32.mul (local.get $n) (i32.const 16))) (local.get $k))
    (i64.store offset=8 (i32.add (local.get $ne) (i32.mul (local.get $n) (i32.const 16))) (local.get $v))
    (local.set $n (i32.add (local.get $n) (i32.const 1)))
    (local.set $j (i32.const 0))
    (block $rd (loop $rl
      (br_if $rd (i32.ge_s (local.get $j) (local.get $n)))
      (local.set $s (i32.and (call $strhash (i64.load (i32.add (local.get $ne) (i32.mul (local.get $j) (i32.const 16)))))
                             (local.get $nbmask)))
      (block $fd (loop $fl
        (br_if $fd (i32.eqz (i32.load (i32.add (local.get $nb) (i32.mul (local.get $s) (i32.const 4))))))
        (local.set $s (i32.and (i32.add (local.get $s) (i32.const 1)) (local.get $nbmask)))
        (br $fl)))
      (i32.store (i32.add (local.get $nb) (i32.mul (local.get $s) (i32.const 4)))
                 (i32.add (local.get $j) (i32.const 1)))
      (local.set $j (i32.add (local.get $j) (i32.const 1)))
      (br $rl)))
    (i32.store offset=4  (local.get $t) (local.get $n))
    (i32.store offset=8  (local.get $t) (i32.mul (local.get $cap) (i32.const 2)))
    (i32.store offset=12 (local.get $t) (local.get $ne))
    (i32.store offset=16 (local.get $t) (local.get $nb))
    (i32.store offset=20 (local.get $t) (local.get $nbmask)))

  ;; Materialise the keys or values of a tome as a list.
  ;; which=0 → keys, which=8 → values (each entry is a 16-byte key/value pair).
  (func $tcollect (param $t i32) (param $which i32) (result i32)
    (local $i i32) (local $n i32) (local $e i32) (local $out i32)
    (local.set $n (i32.load offset=4 (local.get $t)))
    (local.set $e (i32.load offset=12 (local.get $t)))
    (local.set $out (call $alloc (i32.add (i32.const 4) (i32.mul (local.get $n) (i32.const 8)))))
    (i32.store (local.get $out) (local.get $n))
    (local.set $i (i32.const 0))
    (block $done (loop $cp
      (br_if $done (i32.ge_s (local.get $i) (local.get $n)))
      (i64.store
        (i32.add (local.get $out) (i32.add (i32.const 4) (i32.mul (local.get $i) (i32.const 8))))
        (i64.load (i32.add (local.get $e)
                    (i32.add (local.get $which) (i32.mul (local.get $i) (i32.const 16))))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $cp)))
    (local.get $out))


  ;; ---- Milestone 5u: string + numeric library helpers --------------------
  ;; All string results are freshly allocated [len|bytes] blobs on the heap,
  ;; the same shape the pool uses, so they are interchangeable with literals.

  ;; substring, with clamping: bytes [start, start+len) of s.
  (func $substr (param $s i32) (param $start i32) (param $len i32) (result i32)
    (local $n i32) (local $dst i32) (local $i i32)
    (local.set $n (i32.load (local.get $s)))
    (if (i32.lt_s (local.get $start) (i32.const 0)) (then (local.set $start (i32.const 0))))
    (if (i32.gt_s (local.get $start) (local.get $n)) (then (local.set $start (local.get $n))))
    (if (i32.lt_s (local.get $len) (i32.const 0)) (then (local.set $len (i32.const 0))))
    (if (i32.gt_s (i32.add (local.get $start) (local.get $len)) (local.get $n))
      (then (local.set $len (i32.sub (local.get $n) (local.get $start)))))
    ;; all of it: texts never change, so the same one will do
    (if (i32.eq (local.get $len) (local.get $n)) (then (return (local.get $s))))
    (local.set $dst (call $alloc (i32.add (local.get $len) (i32.const 4))))
    (i32.store (local.get $dst) (local.get $len))
    (local.set $i (i32.const 0))
    (block $done (loop $cp
      (br_if $done (i32.ge_s (local.get $i) (local.get $len)))
      (i32.store8
        (i32.add (local.get $dst) (i32.add (i32.const 4) (local.get $i)))
        (i32.load8_u (i32.add (local.get $s)
          (i32.add (i32.const 4) (i32.add (local.get $start) (local.get $i))))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $cp)))
    (local.get $dst))

  ;; byte index of `needle` inside `hay`, or -1. Empty needle → 0.
  (func $find (param $hay i32) (param $needle i32) (result i32)
    (local $hn i32) (local $nn i32) (local $i i32) (local $j i32)
    (local.set $hn (i32.load (local.get $hay)))
    (local.set $nn (i32.load (local.get $needle)))
    (if (i32.eqz (local.get $nn)) (then (return (i32.const 0))))
    (local.set $i (i32.const 0))
    (block $outer (loop $scan
      (br_if $outer (i32.gt_s (i32.add (local.get $i) (local.get $nn)) (local.get $hn)))
      (local.set $j (i32.const 0))
      (block $mismatch
        (block $matched (loop $cmp
          (br_if $matched (i32.ge_s (local.get $j) (local.get $nn)))
          (br_if $mismatch (i32.ne
            (i32.load8_u (i32.add (local.get $hay)
              (i32.add (i32.const 4) (i32.add (local.get $i) (local.get $j)))))
            (i32.load8_u (i32.add (local.get $needle)
              (i32.add (i32.const 4) (local.get $j))))))
          (local.set $j (i32.add (local.get $j) (i32.const 1)))
          (br $cmp)))
        (return (local.get $i)))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $scan)))
    (i32.const -1))

  ;; UTF-8 case fold (ASCII + 2-byte Latin-1, Greek, Cyrillic). up=1 → upper, up=0 → lower.
  (func $case_fold (param $s i32) (param $up i32) (result i32)
    (local $n i32) (local $dst i32) (local $i i32) (local $c i32) (local $c2 i32) (local $cp i32)
    (local.set $n (i32.load (local.get $s)))
    (local.set $dst (call $alloc (i32.add (local.get $n) (i32.const 4))))
    (i32.store (local.get $dst) (local.get $n))
    (local.set $i (i32.const 0))
    (block $done (loop $cp_loop
      (br_if $done (i32.ge_s (local.get $i) (local.get $n)))
      (local.set $c (i32.load8_u
        (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i)))))
      ;; 2-byte UTF-8 sequence (lead 0xC2..0xDF, trail 0x80..0xBF)
      (if (i32.and
            (i32.and (i32.ge_u (local.get $c) (i32.const 0xC2))
                     (i32.le_u (local.get $c) (i32.const 0xDF)))
            (i32.lt_s (i32.add (local.get $i) (i32.const 1)) (local.get $n)))
        (then
          (local.set $c2 (i32.load8_u
            (i32.add (local.get $s) (i32.add (i32.const 5) (local.get $i)))))
          (if (i32.eq (i32.and (local.get $c2) (i32.const 0xC0)) (i32.const 0x80))
            (then
              (local.set $cp (i32.or
                (i32.shl (i32.and (local.get $c) (i32.const 0x1F)) (i32.const 6))
                (i32.and (local.get $c2) (i32.const 0x3F))))
              (if (local.get $up)
                (then
                  ;; Latin-1 a-grave..o-diaeresis (0xE0..0xF6), o-stroke..thorn (0xF8..0xFE)
                  (if (i32.or (i32.and (i32.ge_u (local.get $cp) (i32.const 0xE0)) (i32.le_u (local.get $cp) (i32.const 0xF6)))
                              (i32.and (i32.ge_u (local.get $cp) (i32.const 0xF8)) (i32.le_u (local.get $cp) (i32.const 0xFE))))
                    (then (local.set $cp (i32.sub (local.get $cp) (i32.const 32)))))
                  ;; Greek alpha..rho (0x3B1..0x3C1), sigma..upsih (0x3C3..0x3CB), final sigma (0x3C2 -> 0x3A3), tonos vowels
                  (if (i32.or (i32.and (i32.ge_u (local.get $cp) (i32.const 0x3B1)) (i32.le_u (local.get $cp) (i32.const 0x3C1)))
                              (i32.and (i32.ge_u (local.get $cp) (i32.const 0x3C3)) (i32.le_u (local.get $cp) (i32.const 0x3CB))))
                    (then (local.set $cp (i32.sub (local.get $cp) (i32.const 32)))))
                  (if (i32.eq (local.get $cp) (i32.const 0x3C2)) (then (local.set $cp (i32.const 0x3A3))))
                  (if (i32.eq (local.get $cp) (i32.const 0x3AC)) (then (local.set $cp (i32.const 0x386))))
                  (if (i32.and (i32.ge_u (local.get $cp) (i32.const 0x3AD)) (i32.le_u (local.get $cp) (i32.const 0x3AF)))
                    (then (local.set $cp (i32.sub (local.get $cp) (i32.const 37)))))
                  (if (i32.eq (local.get $cp) (i32.const 0x3CC)) (then (local.set $cp (i32.const 0x38C))))
                  (if (i32.and (i32.ge_u (local.get $cp) (i32.const 0x3CD)) (i32.le_u (local.get $cp) (i32.const 0x3CE)))
                    (then (local.set $cp (i32.sub (local.get $cp) (i32.const 63)))))
                  ;; Cyrillic а..я (0x430..0x44F -> -32), ѐ..џ (0x450..0x45F -> -80)
                  (if (i32.and (i32.ge_u (local.get $cp) (i32.const 0x430)) (i32.le_u (local.get $cp) (i32.const 0x44F)))
                    (then (local.set $cp (i32.sub (local.get $cp) (i32.const 32)))))
                  (if (i32.and (i32.ge_u (local.get $cp) (i32.const 0x450)) (i32.le_u (local.get $cp) (i32.const 0x45F)))
                    (then (local.set $cp (i32.sub (local.get $cp) (i32.const 80))))))
                (else
                  ;; Latin-1 A-grave..O-diaeresis (0xC0..0xD6), O-stroke..Thorn (0xD8..0xDE)
                  (if (i32.or (i32.and (i32.ge_u (local.get $cp) (i32.const 0xC0)) (i32.le_u (local.get $cp) (i32.const 0xD6)))
                              (i32.and (i32.ge_u (local.get $cp) (i32.const 0xD8)) (i32.le_u (local.get $cp) (i32.const 0xDE))))
                    (then (local.set $cp (i32.add (local.get $cp) (i32.const 32)))))
                  ;; Greek Alpha..Rho (0x391..0x3A1), Sigma..Upsih (0x3A3..0x3AB), Tonos vowels
                  (if (i32.or (i32.and (i32.ge_u (local.get $cp) (i32.const 0x391)) (i32.le_u (local.get $cp) (i32.const 0x3A1)))
                              (i32.and (i32.ge_u (local.get $cp) (i32.const 0x3A3)) (i32.le_u (local.get $cp) (i32.const 0x3AB))))
                    (then (local.set $cp (i32.add (local.get $cp) (i32.const 32)))))
                  (if (i32.eq (local.get $cp) (i32.const 0x386)) (then (local.set $cp (i32.const 0x3AC))))
                  (if (i32.and (i32.ge_u (local.get $cp) (i32.const 0x388)) (i32.le_u (local.get $cp) (i32.const 0x38A)))
                    (then (local.set $cp (i32.add (local.get $cp) (i32.const 37)))))
                  (if (i32.eq (local.get $cp) (i32.const 0x38C)) (then (local.set $cp (i32.const 0x3CC))))
                  (if (i32.and (i32.ge_u (local.get $cp) (i32.const 0x38E)) (i32.le_u (local.get $cp) (i32.const 0x38F)))
                    (then (local.set $cp (i32.add (local.get $cp) (i32.const 63)))))
                  ;; Cyrillic А..Я (0x410..0x42F -> +32), Ѐ..Џ (0x400..0x40F -> +80)
                  (if (i32.and (i32.ge_u (local.get $cp) (i32.const 0x410)) (i32.le_u (local.get $cp) (i32.const 0x42F)))
                    (then (local.set $cp (i32.add (local.get $cp) (i32.const 32)))))
                  (if (i32.and (i32.ge_u (local.get $cp) (i32.const 0x400)) (i32.le_u (local.get $cp) (i32.const 0x40F)))
                    (then (local.set $cp (i32.add (local.get $cp) (i32.const 80)))))))
              (i32.store8 (i32.add (local.get $dst) (i32.add (i32.const 4) (local.get $i)))
                          (i32.or (i32.const 0xC0) (i32.shr_u (local.get $cp) (i32.const 6))))
              (i32.store8 (i32.add (local.get $dst) (i32.add (i32.const 5) (local.get $i)))
                          (i32.or (i32.const 0x80) (i32.and (local.get $cp) (i32.const 0x3F))))
              (local.set $i (i32.add (local.get $i) (i32.const 2)))
              (br $cp_loop)))))
      ;; ASCII fast path
      (if (local.get $up)
        (then (if (i32.and (i32.ge_u (local.get $c) (i32.const 97))
                           (i32.le_u (local.get $c) (i32.const 122)))
                (then (local.set $c (i32.sub (local.get $c) (i32.const 32))))))
        (else (if (i32.and (i32.ge_u (local.get $c) (i32.const 65))
                           (i32.le_u (local.get $c) (i32.const 90)))
                (then (local.set $c (i32.add (local.get $c) (i32.const 32)))))))
      (i32.store8 (i32.add (local.get $dst) (i32.add (i32.const 4) (local.get $i)))
                  (local.get $c))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $cp_loop)))
    (local.get $dst))

  (func $is_space (param $c i32) (result i32)
    (i32.or (i32.eq (local.get $c) (i32.const 32))
      (i32.or (i32.eq (local.get $c) (i32.const 9))
        (i32.or (i32.eq (local.get $c) (i32.const 10))
                (i32.eq (local.get $c) (i32.const 13))))))

  (func $trim (param $s i32) (result i32)
    (local $n i32) (local $a i32) (local $b i32)
    (local.set $n (i32.load (local.get $s)))
    (local.set $a (i32.const 0))
    (local.set $b (local.get $n))
    (block $d1 (loop $l1
      (br_if $d1 (i32.ge_s (local.get $a) (local.get $b)))
      (br_if $d1 (i32.eqz (call $is_space (i32.load8_u
        (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $a)))))))
      (local.set $a (i32.add (local.get $a) (i32.const 1)))
      (br $l1)))
    (block $d2 (loop $l2
      (br_if $d2 (i32.ge_s (local.get $a) (local.get $b)))
      (br_if $d2 (i32.eqz (call $is_space (i32.load8_u
        (i32.add (local.get $s) (i32.add (i32.const 3) (local.get $b)))))))
      (local.set $b (i32.sub (local.get $b) (i32.const 1)))
      (br $l2)))
    (call $substr (local.get $s) (local.get $a) (i32.sub (local.get $b) (local.get $a))))

  ;; split s by sep → list of blobs. Empty sep splits into single bytes.
  (func $split (param $s i32) (param $sep i32) (result i32)
    (local $n i32) (local $sn i32) (local $count i32) (local $i i32)
    (local $start i32) (local $hit i32) (local $out i32) (local $rest i32)
    (local.set $n  (i32.load (local.get $s)))
    (local.set $sn (i32.load (local.get $sep)))
    (if (i32.eqz (local.get $sn))
      (then
        (local.set $out (call $alloc (i32.add (i32.const 4) (i32.mul (local.get $n) (i32.const 8)))))
        (i32.store (local.get $out) (local.get $n))
        (local.set $i (i32.const 0))
        (block $d (loop $l
          (br_if $d (i32.ge_s (local.get $i) (local.get $n)))
          (i64.store (i32.add (local.get $out) (i32.add (i32.const 4) (i32.mul (local.get $i) (i32.const 8)))) (i64.extend_i32_s (call $substr (local.get $s) (local.get $i) (i32.const 1))))
          (local.set $i (i32.add (local.get $i) (i32.const 1)))
          (br $l)))
        (return (local.get $out))))
    ;; pass 1: count pieces
    (local.set $count (i32.const 1))
    (local.set $i (i32.const 0))
    (block $dc (loop $lc
      (br_if $dc (i32.gt_s (i32.add (local.get $i) (local.get $sn)) (local.get $n)))
      (local.set $rest (call $substr (local.get $s) (local.get $i) (local.get $sn)))
      (if (call $streq (local.get $rest) (local.get $sep))
        (then
          (local.set $count (i32.add (local.get $count) (i32.const 1)))
          (local.set $i (i32.add (local.get $i) (local.get $sn))))
        (else (local.set $i (i32.add (local.get $i) (i32.const 1)))))
      (br $lc)))
    ;; pass 2: materialise
    (local.set $out (call $alloc (i32.add (i32.const 4) (i32.mul (local.get $count) (i32.const 8)))))
    (i32.store (local.get $out) (local.get $count))
    (local.set $hit (i32.const 0))
    (local.set $start (i32.const 0))
    (local.set $i (i32.const 0))
    (block $dp (loop $lp
      (if (i32.gt_s (i32.add (local.get $i) (local.get $sn)) (local.get $n))
        (then
          (i64.store (i32.add (local.get $out) (i32.add (i32.const 4) (i32.mul (local.get $hit) (i32.const 8)))) (i64.extend_i32_s (call $substr (local.get $s) (local.get $start) (i32.sub (local.get $n) (local.get $start)))))
          (br $dp)))
      (local.set $rest (call $substr (local.get $s) (local.get $i) (local.get $sn)))
      (if (call $streq (local.get $rest) (local.get $sep))
        (then
          (i64.store (i32.add (local.get $out) (i32.add (i32.const 4) (i32.mul (local.get $hit) (i32.const 8)))) (i64.extend_i32_s (call $substr (local.get $s) (local.get $start) (i32.sub (local.get $i) (local.get $start)))))
          (local.set $hit (i32.add (local.get $hit) (i32.const 1)))
          (local.set $i (i32.add (local.get $i) (local.get $sn)))
          (local.set $start (local.get $i)))
        (else (local.set $i (i32.add (local.get $i) (i32.const 1)))))
      (br $lp)))
    (local.get $out))

  ;; join a list of string blobs with sep.
  (func $join (param $list i32) (param $sep i32) (result i32)
    (local $n i32) (local $i i32) (local $total i32) (local $dst i32)
    (local $p i32) (local $src i32) (local $len i32) (local $k i32)
    (local.set $n (call $textlen (local.get $list)))   ;; -1: a number, no list
    (local.set $total (i32.const 0))
    (local.set $i (i32.const 0))
    (block $d (loop $l
      (br_if $d (i32.ge_s (local.get $i) (local.get $n)))
      ;; an item may be a number, which is joined as its digits
      (local.set $total (i32.add (local.get $total) (i32.load (call $astext (i64.load (i32.add (local.get $list)
        (i32.add (i32.const 4) (i32.mul (local.get $i) (i32.const 8)))))))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l)))
    (if (i32.gt_s (local.get $n) (i32.const 0))
      (then (local.set $total (i32.add (local.get $total)
        (i32.mul (i32.sub (local.get $n) (i32.const 1)) (i32.load (local.get $sep)))))))
    (local.set $dst (call $alloc (i32.add (local.get $total) (i32.const 4))))
    (i32.store (local.get $dst) (local.get $total))
    (local.set $p (i32.add (local.get $dst) (i32.const 4)))
    (local.set $i (i32.const 0))
    (block $d2 (loop $l2
      (br_if $d2 (i32.ge_s (local.get $i) (local.get $n)))
      (if (i32.gt_s (local.get $i) (i32.const 0))
        (then
          (local.set $src (i32.add (local.get $sep) (i32.const 4)))
          (local.set $len (i32.load (local.get $sep)))
          (local.set $k (i32.const 0))
          (block $ds (loop $ls
            (br_if $ds (i32.ge_s (local.get $k) (local.get $len)))
            (i32.store8 (local.get $p) (i32.load8_u (i32.add (local.get $src) (local.get $k))))
            (local.set $p (i32.add (local.get $p) (i32.const 1)))
            (local.set $k (i32.add (local.get $k) (i32.const 1)))
            (br $ls)))))
      (local.set $src (call $astext (i64.load (i32.add (local.get $list)
        (i32.add (i32.const 4) (i32.mul (local.get $i) (i32.const 8)))))))
      (local.set $len (i32.load (local.get $src)))
      (local.set $src (i32.add (local.get $src) (i32.const 4)))
      (local.set $k (i32.const 0))
      (block $de (loop $le
        (br_if $de (i32.ge_s (local.get $k) (local.get $len)))
        (i32.store8 (local.get $p) (i32.load8_u (i32.add (local.get $src) (local.get $k))))
        (local.set $p (i32.add (local.get $p) (i32.const 1)))
        (local.set $k (i32.add (local.get $k) (i32.const 1)))
        (br $le)))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l2)))
    (local.get $dst))

  ;; replace every occurrence of `old` in s with `new`. Empty old → s.
  (func $replace (param $s i32) (param $old i32) (param $new i32) (result i32)
    (if (i32.eqz (i32.load (local.get $old))) (then (return (local.get $s))))
    (call $join (call $split (local.get $s) (local.get $old)) (local.get $new)))

  ;; decimal string → int (leading '-' allowed, non-digits stop the scan).
  (func $s2i (param $s i32) (result i64)
    (local $n i32) (local $i i32) (local $c i32) (local $sign i64) (local $acc i64)
    (local.set $n (i32.load (local.get $s)))
    (local.set $i (i32.const 0))
    (local.set $sign (i64.const 1))
    (local.set $acc (i64.const 0))
    (block $d (loop $l
      (br_if $d (i32.ge_s (local.get $i) (local.get $n)))
      (br_if $d (i32.eqz (call $is_space (i32.load8_u
        (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i)))))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l)))
    (if (i32.and (i32.lt_s (local.get $i) (local.get $n))
          (i32.eq (i32.load8_u (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i))))
                  (i32.const 45)))
      (then
        (local.set $sign (i64.const -1))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))))
    (block $d2 (loop $l2
      (br_if $d2 (i32.ge_s (local.get $i) (local.get $n)))
      (local.set $c (i32.load8_u (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i)))))
      (br_if $d2 (i32.or (i32.lt_u (local.get $c) (i32.const 48))
                         (i32.gt_u (local.get $c) (i32.const 57))))
      (local.set $acc (i64.add (i64.mul (local.get $acc) (i64.const 10))
                               (i64.extend_i32_u (i32.sub (local.get $c) (i32.const 48)))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l2)))
    (i64.mul (local.get $acc) (local.get $sign)))

  ;; range(n) → list [0, 1, … n-1]
  (func $range (param $n i32) (result i32)
    (local $out i32) (local $i i32)
    (if (i32.lt_s (local.get $n) (i32.const 0)) (then (local.set $n (i32.const 0))))
    (local.set $out (call $alloc (i32.add (i32.const 4) (i32.mul (local.get $n) (i32.const 8)))))
    (i32.store (local.get $out) (local.get $n))
    (local.set $i (i32.const 0))
    (block $d (loop $l
      (br_if $d (i32.ge_s (local.get $i) (local.get $n)))
      (i64.store (i32.add (local.get $out) (i32.add (i32.const 4) (i32.mul (local.get $i) (i32.const 8))))
                 (i64.extend_i32_s (local.get $i)))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l)))
    (local.get $out))

  (func $sum (param $list i32) (result i64)
    (local $n i32) (local $i i32) (local $acc i64)
    (local.set $n (i32.load (local.get $list)))
    (local.set $i (i32.const 0))
    (block $d (loop $l
      (br_if $d (i32.ge_s (local.get $i) (local.get $n)))
      (local.set $acc (i64.add (local.get $acc)
        (i64.load (i32.add (local.get $list)
          (i32.add (i32.const 4) (i32.mul (local.get $i) (i32.const 8)))))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l)))
    (local.get $acc))

  ;; Deterministic xorshift32 PRNG — no host import, so every runtime agrees.
  (global $rng (mut i32) (i32.const 0x2545F491))
  (func $rand_next (result i32)
    (global.set $rng (i32.xor (global.get $rng) (i32.shl (global.get $rng) (i32.const 13))))
    (global.set $rng (i32.xor (global.get $rng) (i32.shr_u (global.get $rng) (i32.const 17))))
    (global.set $rng (i32.xor (global.get $rng) (i32.shl (global.get $rng) (i32.const 5))))
    (i32.and (global.get $rng) (i32.const 0x7fffffff)))

  ;; the words from $at up to $end times $by, plus $t: the new end
  ;; ---- Milestone 5v: string → float (`num`) ------------------------------
  ;; The decimal nearest to [+-]?digits[.digits][e[+-]digits], half way to the
  ;; even one. Anything else stops the scan and what was read so far wins (so
  ;; num("abc") is 0.0, matching int("abc") = 0). `vm_s2f` in native/sdev-vm.c is
  ;; this function again and has the explanations. The words lie where $f2s has its
  ;; own: up to 200 of them, the lowest of the digits at 118.
  (func $s2f_times (param $at i32) (param $end i32) (param $by i64) (param $t i64) (result i32)
    (block $done (loop $next
      (br_if $done (i32.ge_u (local.get $at) (local.get $end)))
      (local.set $t (i64.add (local.get $t) (i64.mul (i64.load32_u (local.get $at)) (local.get $by))))
      (i64.store32 (local.get $at) (local.get $t))
      (local.set $t (i64.shr_u (local.get $t) (i64.const 32)))
      (local.set $at (i32.add (local.get $at) (i32.const 4)))
      (br $next)))
    (if (i64.eqz (local.get $t)) (then (return (local.get $end))))
    (i64.store32 (local.get $end) (local.get $t))
    (i32.add (local.get $end) (i32.const 4)))

  ;; the words from $at up to $end divided by $by: what is left over
  (func $s2f_parts (param $at i32) (param $end i32) (param $by i64) (result i64) (local $t i64)
    (loop $next
      (local.set $end (i32.sub (local.get $end) (i32.const 4)))
      (local.set $t (i64.or (i64.shl (local.get $t) (i64.const 32)) (i64.load32_u (local.get $end))))
      (i64.store32 (local.get $end) (i64.div_u (local.get $t) (local.get $by)))
      (local.set $t (i64.rem_u (local.get $t) (local.get $by)))
      (br_if $next (i32.gt_u (local.get $end) (local.get $at))))
    (local.get $t))

  (func $s2f (param $s i32) (result f64)
    (local $stop i32) (local $c i32) (local $base i32) (local $end i32) (local $low i32) (local $count i32)
    (local $k i32) (local $after i32) (local $more i32) (local $e i32) (local $minus i32) (local $i i32)
    (local $sign i64) (local $bits i64) (local $top i64) (local $rest i64)
    (if (i32.eqz (global.get $f2s_room)) (then (global.set $f2s_room (call $alloc (i32.const 800)))))
    (local.set $base (i32.add (global.get $f2s_room) (i32.const 472)))
    (local.set $end (local.get $base))
    (local.set $stop (i32.add (i32.add (local.get $s) (i32.const 4)) (i32.load (local.get $s))))
    (local.set $s (i32.add (local.get $s) (i32.const 4)))
    (block $d0 (loop $l0
      (br_if $d0 (i32.ge_u (local.get $s) (local.get $stop)))
      (br_if $d0 (i32.eqz (call $is_space (local.tee $c (i32.load8_u (local.get $s))))))
      (local.set $s (i32.add (local.get $s) (i32.const 1)))
      (br $l0)))
    (if (i32.lt_u (local.get $s) (local.get $stop))
      (then
        (local.set $minus (i32.eq (local.get $c) (i32.const 45)))
        (local.set $sign (i64.shl (i64.extend_i32_u (local.get $minus)) (i64.const 63)))
        (if (i32.or (local.get $minus) (i32.eq (local.get $c) (i32.const 43)))
          (then (local.set $s (i32.add (local.get $s) (i32.const 1)))))))

    (block $digits (loop $next
      (br_if $digits (i32.ge_u (local.get $s) (local.get $stop)))
      (local.set $c (i32.sub (i32.load8_u (local.get $s)) (i32.const 48)))
      (block $read
        (if (i32.and (i32.eq (local.get $c) (i32.const -2)) (i32.eqz (local.get $after)))
          (then (local.set $after (i32.const 1)) (br $read)))
        (br_if $digits (i32.gt_u (local.get $c) (i32.const 9)))
        (if (i32.ge_s (local.get $count) (i32.const 770))
          (then
            (local.set $more (i32.or (local.get $more) (local.get $c)))
            (local.set $k (i32.sub (i32.add (local.get $k) (i32.const 1)) (local.get $after)))
            (br $read)))
        (local.set $k (i32.sub (local.get $k) (local.get $after)))
        (br_if $read (i32.eqz (i32.or (local.get $count) (local.get $c))))
        (local.set $count (i32.add (local.get $count) (i32.const 1)))
        (local.set $end (call $s2f_times (local.get $base) (local.get $end) (i64.const 10) (i64.extend_i32_u (local.get $c)))))
      (local.set $s (i32.add (local.get $s) (i32.const 1)))
      (br $next)))

    (if (i32.gt_s (i32.sub (local.get $stop) (local.get $s)) (i32.const 1))
      (then (if (i32.eq (i32.or (i32.load8_u (local.get $s)) (i32.const 32)) (i32.const 101))
        (then
          (local.set $s (i32.add (local.get $s) (i32.const 1)))
          (local.set $c (i32.load8_u (local.get $s)))
          (local.set $minus (i32.eq (local.get $c) (i32.const 45)))
          (if (i32.or (local.get $minus) (i32.eq (local.get $c) (i32.const 43)))
            (then (local.set $s (i32.add (local.get $s) (i32.const 1)))))
          (block $done (loop $next
            (br_if $done (i32.ge_u (local.get $s) (local.get $stop)))
            (local.set $c (i32.sub (i32.load8_u (local.get $s)) (i32.const 48)))
            (br_if $done (i32.gt_u (local.get $c) (i32.const 9)))
            (if (i32.lt_s (local.get $e) (i32.const 100000000))
              (then (local.set $e (i32.add (i32.mul (local.get $e) (i32.const 10)) (local.get $c)))))
            (local.set $s (i32.add (local.get $s) (i32.const 1)))
            (br $next)))
          (if (local.get $minus) (then (local.set $e (i32.sub (i32.const 0) (local.get $e)))))
          (local.set $k (i32.add (local.get $k) (local.get $e)))))))

    (local.set $e (i32.add (local.get $count) (local.get $k)))
    (block $known
      (br_if $known (i32.or (i32.eqz (local.get $count)) (i32.le_s (local.get $e) (i32.const -324))))
      (local.set $bits (i64.const 0x7FF0000000000000))
      (br_if $known (i32.gt_s (local.get $e) (i32.const 309)))
      (local.set $low (i32.sub (local.get $base) (i32.const 12)))
      (if (i32.lt_s (local.get $k) (i32.const 0))
        (then (local.set $low (i32.sub (local.get $low)
          (i32.shl (i32.shr_u (i32.mul (i32.sub (i32.const 0) (local.get $k)) (i32.const 27)) (i32.const 8)) (i32.const 2))))))
      (local.set $i (local.get $base))
      (loop $clear
        (local.set $i (i32.sub (local.get $i) (i32.const 4)))
        (i32.store (local.get $i) (i32.const 0))
        (br_if $clear (i32.gt_u (local.get $i) (local.get $low))))
      ;; times or divided by up to 10^9 at once
      (block $done (loop $next
        (br_if $done (i32.eqz (local.get $k)))
        (local.set $minus (i32.lt_s (local.get $k) (i32.const 0)))
        (local.set $rest (i64.const 1))
        (loop $ten
          (local.set $rest (i64.mul (local.get $rest) (i64.const 10)))
          (local.set $k (i32.add (local.get $k) (select (i32.const 1) (i32.const -1) (local.get $minus))))
          (br_if $ten (i32.and (i32.ne (local.get $k) (i32.const 0)) (i64.lt_u (local.get $rest) (i64.const 1000000000)))))
        (if (local.get $minus)
          (then
            (local.set $more (i32.or (local.get $more)
              (i32.wrap_i64 (call $s2f_parts (local.get $low) (local.get $end) (local.get $rest)))))
            (if (i32.eqz (i32.load (i32.sub (local.get $end) (i32.const 4))))
              (then (local.set $end (i32.sub (local.get $end) (i32.const 4))))))
          (else (local.set $end (call $s2f_times (local.get $low) (local.get $end) (local.get $rest) (i64.const 0)))))
        (br $next)))
      ;; the top 64 bits, and whether anything is below them
      (local.set $i (i32.sub (local.get $end) (i32.const 12)))
      (local.set $c (i32.clz (i32.load offset=8 (local.get $i))))
      (local.set $rest (i64.shl (i64.load32_u (local.get $i)) (i64.extend_i32_u (local.get $c))))
      (local.set $top (i64.or (i64.shl (i64.load offset=4 (local.get $i)) (i64.extend_i32_u (local.get $c)))
                              (i64.shr_u (local.get $rest) (i64.const 32))))
      (local.set $more (i32.or (local.get $more) (i32.wrap_i64 (local.get $rest))))
      (block $done (loop $next
        (br_if $done (i32.le_u (local.get $i) (local.get $low)))
        (local.set $i (i32.sub (local.get $i) (i32.const 4)))
        (local.set $more (i32.or (local.get $more) (i32.load (local.get $i))))
        (br $next)))
      (local.set $e (i32.sub (i32.add (i32.shl (i32.sub (local.get $end) (local.get $base)) (i32.const 3)) (i32.const 1021)) (local.get $c)))
      (br_if $known (i32.gt_s (local.get $e) (i32.const 2045)))
      ;; $c: how many bits are too many
      (local.set $c (i32.const 11))
      (if (i32.lt_s (local.get $e) (i32.const 0))
        (then
          (local.set $c (i32.sub (local.get $c) (local.get $e)))
          (local.set $e (i32.const 0))))
      (local.set $bits (i64.const 0))
      (br_if $known (i32.gt_u (local.get $c) (i32.const 64)))
      (if (i32.lt_u (local.get $c) (i32.const 64))
        (then
          (local.set $bits (i64.shr_u (local.get $top) (i64.extend_i32_u (local.get $c))))
          (local.set $top (i64.shl (local.get $top) (i64.extend_i32_u (i32.sub (i32.const 64) (local.get $c)))))))
      (local.set $bits (i64.add (local.get $bits) (i64.shl (i64.extend_i32_u (local.get $e)) (i64.const 52))))
      (br_if $known (i64.lt_u (local.get $top) (i64.const 0x8000000000000000)))
      (if (i64.eq (local.get $top) (i64.const 0x8000000000000000))
        (then (br_if $known (i32.eqz (i32.or (local.get $more)
          (i32.and (i32.wrap_i64 (local.get $bits)) (i32.const 1)))))))
      (local.set $bits (i64.add (local.get $bits) (i64.const 1))))
    (f64.reinterpret_i64 (i64.or (local.get $bits) (local.get $sign))))

  ;; ---- decimal → text (F2S) ----------------------------------------------
  ;; What `say` prints: the shortest digits that read back as the same f64, set
  ;; out as JavaScript does. `sdev_str_float` in native/runtime-arm64.c is the
  ;; same with 64-bit words and has the explanations; `float_text` in
  ;; native/sdev-vm.c is that function again. Whole numbers of $n words lie
  ;; side by side in a place that is asked for once: r, m, p, s, zero.
  (global $f2s_room (mut i32) (i32.const 0))

  ;; a *= 10
  (func $f2s_ten (param $a i32) (param $n i32) (local $t i64)
    (loop $next
      (local.set $t (i64.add (i64.shr_u (local.get $t) (i64.const 32))
                             (i64.mul (i64.load32_u (local.get $a)) (i64.const 10))))
      (i64.store32 (local.get $a) (local.get $t))
      (local.set $a (i32.add (local.get $a) (i32.const 4)))
      (br_if $next (local.tee $n (i32.sub (local.get $n) (i32.const 1))))))

  ;; the sign of a + b - c
  (func $f2s_weigh (param $a i32) (param $b i32) (param $c i32) (param $n i32) (result i32) (local $t i64) (local $rest i64)
    (loop $next
      (local.set $t (i64.sub (i64.add (i64.add (i64.shr_s (local.get $t) (i64.const 32))
                                               (i64.load32_u (local.get $a))) (i64.load32_u (local.get $b)))
                             (i64.load32_u (local.get $c))))
      (local.set $rest (i64.or (local.get $rest) (i64.and (local.get $t) (i64.const 0xFFFFFFFF))))
      (local.set $a (i32.add (local.get $a) (i32.const 4)))
      (local.set $b (i32.add (local.get $b) (i32.const 4)))
      (local.set $c (i32.add (local.get $c) (i32.const 4)))
      (br_if $next (local.tee $n (i32.sub (local.get $n) (i32.const 1)))))
    (if (i64.lt_s (local.get $t) (i64.const 0)) (then (return (i32.const -1))))
    (i64.ne (i64.or (i64.shr_s (local.get $t) (i64.const 32)) (local.get $rest)) (i64.const 0)))

  ;; r -= s
  (func $f2s_less (param $r i32) (param $s i32) (param $n i32) (local $t i64)
    (loop $next
      (local.set $t (i64.sub (i64.add (i64.shr_s (local.get $t) (i64.const 32)) (i64.load32_u (local.get $r)))
                             (i64.load32_u (local.get $s))))
      (i64.store32 (local.get $r) (local.get $t))
      (local.set $r (i32.add (local.get $r) (i32.const 4)))
      (local.set $s (i32.add (local.get $s) (i32.const 4)))
      (br_if $next (local.tee $n (i32.sub (local.get $n) (i32.const 1))))))

  (func $f2s_bit (param $a i32) (param $k i32)
    (i32.store (i32.add (local.get $a) (i32.shl (i32.shr_u (local.get $k) (i32.const 5)) (i32.const 2)))
               (i32.shl (i32.const 1) (local.get $k))))

  (func $f2s_put (param $o i32) (param $c i32) (result i32)
    (i32.store8 (local.get $o) (local.get $c))
    (i32.add (local.get $o) (i32.const 1)))

  ;; a text of the bytes up to $o
  (func $f2s_done (param $o i32) (result i32) (local $dst i32) (local $n i32)
    (local.set $n (i32.sub (local.get $o) (global.get $f2s_room)))
    (local.set $dst (call $alloc (i32.add (local.get $n) (i32.const 4))))
    (i32.store (local.get $dst) (local.get $n))
    (loop $next
      (local.set $n (i32.sub (local.get $n) (i32.const 1)))
      (i32.store8 offset=4 (i32.add (local.get $dst) (local.get $n))
        (i32.load8_u (i32.add (global.get $f2s_room) (local.get $n))))
      (br_if $next (local.get $n)))
    (local.get $dst))

  (func $f2s (param $x f64) (result i32)
    (local $f i64) (local $e i32) (local $wide i32) (local $up i32) (local $down i32) (local $n i32) (local $size i32)
    (local $r i32) (local $m i32) (local $p i32) (local $s i32) (local $zero i32) (local $reach i32) (local $point i32)
    (local $o i32) (local $digit i32) (local $end i32) (local $d i32) (local $low i32) (local $high i32) (local $i i32)
    (if (i32.eqz (global.get $f2s_room)) (then (global.set $f2s_room (call $alloc (i32.const 800)))))
    (local.set $o (global.get $f2s_room))
    (if (f64.eq (local.get $x) (f64.const 0))
      (then (return (call $f2s_done (call $f2s_put (local.get $o) (i32.const 48))))))
    (if (f64.ne (local.get $x) (local.get $x))
      (then
        (i32.store (local.get $o) (i32.const 0x4E614E))          ;; NaN
        (return (call $f2s_done (i32.add (local.get $o) (i32.const 3))))))
    (if (f64.lt (local.get $x) (f64.const 0))
      (then (local.set $o (call $f2s_put (local.get $o) (i32.const 45)))))
    (if (f64.eq (f64.abs (local.get $x)) (f64.const inf))
      (then
        (i64.store (local.get $o) (i64.const 0x7974696E69666E49)) ;; Infinity
        (return (call $f2s_done (i32.add (local.get $o) (i32.const 8))))))

    (local.set $f (i64.and (i64.reinterpret_f64 (local.get $x)) (i64.const 0xFFFFFFFFFFFFF)))
    (local.set $e (i32.and (i32.wrap_i64 (i64.shr_u (i64.reinterpret_f64 (local.get $x)) (i64.const 52))) (i32.const 0x7FF)))
    ;; a power of two has its smaller neighbour at half the distance
    (local.set $wide (i32.and (i64.eqz (local.get $f)) (i32.gt_u (local.get $e) (i32.const 1))))
    (if (local.get $e)
      (then (local.set $f (i64.or (local.get $f) (i64.const 0x10000000000000))))
      (else (local.set $e (i32.const 1))))
    (local.set $e (i32.sub (local.get $e) (i32.const 1075)))
    (if (i32.gt_s (local.get $e) (i32.const 0))
      (then (local.set $up (local.get $e)))
      (else (local.set $down (i32.sub (i32.const 0) (local.get $e)))))
    (local.set $n (i32.shr_u (i32.add (i32.add (local.get $up) (local.get $down)) (i32.const 128)) (i32.const 5)))
    (local.set $size (i32.shl (local.get $n) (i32.const 2)))
    (local.set $digit (i32.add (global.get $f2s_room) (i32.const 32)))
    (local.set $r (i32.add (global.get $f2s_room) (i32.const 56)))
    (local.set $m (i32.add (local.get $r) (local.get $size)))
    (local.set $p (i32.add (local.get $m) (local.get $size)))
    (local.set $s (i32.add (local.get $p) (local.get $size)))
    (local.set $zero (i32.add (local.get $s) (local.get $size)))
    (local.set $i (i32.mul (local.get $size) (i32.const 5)))
    (loop $clear
      (local.set $i (i32.sub (local.get $i) (i32.const 4)))
      (i32.store (i32.add (local.get $r) (local.get $i)) (i32.const 0))
      (br_if $clear (local.get $i)))
    (call $f2s_bit (local.get $m) (local.get $up))
    (call $f2s_bit (local.get $p) (i32.add (local.get $up) (local.get $wide)))
    (call $f2s_bit (local.get $s) (i32.add (i32.add (local.get $down) (local.get $wide)) (i32.const 1)))
    ;; r = f * 2^(up + wide + 1), its two halves one after the other
    (local.set $d (i32.add (i32.add (local.get $up) (local.get $wide)) (i32.const 1)))
    (local.set $i (i32.add (local.get $r) (i32.shl (i32.shr_u (local.get $d) (i32.const 5)) (i32.const 2))))
    (local.set $d (i32.and (local.get $d) (i32.const 31)))
    (i64.store (local.get $i)
      (i64.shl (i64.and (local.get $f) (i64.const 0xFFFFFFFF)) (i64.extend_i32_u (local.get $d))))
    (i64.store offset=4 (local.get $i) (i64.or (i64.load offset=4 (local.get $i))
      (i64.shl (i64.shr_u (local.get $f) (i64.const 32)) (i64.extend_i32_u (local.get $d)))))
    ;; what $f2s_weigh gives at least when a + b reaches c
    (local.set $reach (i32.and (i32.wrap_i64 (local.get $f)) (i32.const 1)))

    ;; x = 0.digits * 10^point
    (block $small
      (loop $bigger
        (br_if $small (i32.lt_s (call $f2s_weigh (local.get $r) (local.get $p) (local.get $s) (local.get $n)) (local.get $reach)))
        (call $f2s_ten (local.get $s) (local.get $n))
        (local.set $point (i32.add (local.get $point) (i32.const 1)))
        (br $bigger)))
    (block $found
      (loop $smaller
        (call $f2s_ten (local.get $r) (i32.mul (local.get $n) (i32.const 3)))
        (br_if $found (i32.ge_s (call $f2s_weigh (local.get $r) (local.get $p) (local.get $s) (local.get $n)) (local.get $reach)))
        (local.set $point (i32.sub (local.get $point) (i32.const 1)))
        (br $smaller)))

    (local.set $end (local.get $digit))
    (block $all
      (loop $more
        (local.set $d (i32.const 48))
        (block $rest
          (loop $divide
            (br_if $rest (i32.lt_s (call $f2s_weigh (local.get $r) (local.get $zero) (local.get $s) (local.get $n)) (i32.const 0)))
            (call $f2s_less (local.get $r) (local.get $s) (local.get $n))
            (local.set $d (i32.add (local.get $d) (i32.const 1)))
            (br $divide)))
        ;; low: the digits so far will do; high: they will with the last one raised
        (local.set $low (i32.ge_s (call $f2s_weigh (local.get $m) (local.get $zero) (local.get $r) (local.get $n)) (local.get $reach)))
        (local.set $high (i32.ge_s (call $f2s_weigh (local.get $r) (local.get $p) (local.get $s) (local.get $n)) (local.get $reach)))
        (if (local.get $high)
          (then
            (local.set $i (i32.const 1))
            (if (local.get $low)
              (then (local.set $i (call $f2s_weigh (local.get $r) (local.get $r) (local.get $s) (local.get $n)))))
            (if (i32.or (i32.gt_s (local.get $i) (i32.const 0))
                        (i32.and (i32.eqz (local.get $i)) (local.get $d)))
              (then (local.set $d (i32.add (local.get $d) (i32.const 1)))))))
        (local.set $end (call $f2s_put (local.get $end) (local.get $d)))
        (br_if $all (i32.or (local.get $low) (local.get $high)))
        (call $f2s_ten (local.get $r) (i32.mul (local.get $n) (i32.const 3)))
        (br $more)))

    (if (i32.or (i32.gt_s (local.get $point) (i32.const 21)) (i32.lt_s (local.get $point) (i32.const -5)))
      (then
        (local.set $o (call $f2s_put (local.get $o) (i32.load8_u (local.get $digit))))
        (local.set $digit (i32.add (local.get $digit) (i32.const 1)))
        (if (i32.lt_u (local.get $digit) (local.get $end))
          (then (local.set $o (call $f2s_put (local.get $o) (i32.const 46)))))
        (local.set $o (call $f2s_copy (local.get $o) (local.get $digit) (local.get $end)))
        (local.set $o (call $f2s_put (local.get $o) (i32.const 101)))
        (local.set $point (i32.sub (local.get $point) (i32.const 1)))
        (local.set $o (call $f2s_put (local.get $o)
          (select (i32.const 45) (i32.const 43) (i32.lt_s (local.get $point) (i32.const 0)))))
        (if (i32.lt_s (local.get $point) (i32.const 0))
          (then (local.set $point (i32.sub (i32.const 0) (local.get $point)))))
        (if (i32.ge_u (local.get $point) (i32.const 100))
          (then (local.set $o (call $f2s_put (local.get $o) (i32.add (i32.const 48) (i32.div_u (local.get $point) (i32.const 100)))))))
        (if (i32.ge_u (local.get $point) (i32.const 10))
          (then (local.set $o (call $f2s_put (local.get $o)
            (i32.add (i32.const 48) (i32.rem_u (i32.div_u (local.get $point) (i32.const 10)) (i32.const 10)))))))
        (return (call $f2s_done (call $f2s_put (local.get $o)
          (i32.add (i32.const 48) (i32.rem_u (local.get $point) (i32.const 10))))))))
    (if (i32.le_s (local.get $point) (i32.const 0))
      (then
        (local.set $o (call $f2s_put (call $f2s_put (local.get $o) (i32.const 48)) (i32.const 46)))
        (block $go (loop $zeros
          (br_if $go (i32.eqz (local.get $point)))
          (local.set $o (call $f2s_put (local.get $o) (i32.const 48)))
          (local.set $point (i32.add (local.get $point) (i32.const 1)))
          (br $zeros)))
        (return (call $f2s_done (call $f2s_copy (local.get $o) (local.get $digit) (local.get $end))))))
    (block $go (loop $whole
      (br_if $go (i32.eqz (local.get $point)))
      (local.set $d (i32.const 48))
      (if (i32.lt_u (local.get $digit) (local.get $end))
        (then
          (local.set $d (i32.load8_u (local.get $digit)))
          (local.set $digit (i32.add (local.get $digit) (i32.const 1)))))
      (local.set $o (call $f2s_put (local.get $o) (local.get $d)))
      (local.set $point (i32.sub (local.get $point) (i32.const 1)))
      (br $whole)))
    (if (i32.lt_u (local.get $digit) (local.get $end))
      (then (local.set $o (call $f2s_put (local.get $o) (i32.const 46)))))
    (call $f2s_done (call $f2s_copy (local.get $o) (local.get $digit) (local.get $end))))

  (func $f2s_copy (param $o i32) (param $from i32) (param $end i32) (result i32)
    (block $done (loop $next
      (br_if $done (i32.ge_u (local.get $from) (local.get $end)))
      (local.set $o (call $f2s_put (local.get $o) (i32.load8_u (local.get $from))))
      (local.set $from (i32.add (local.get $from) (i32.const 1)))
      (br $next)))
    (local.get $o))

  ;; ---- main interpreter loop --------------------------------------------


  ;; ---- tasks -------------------------------------------------------------
  ;; Every task is a 48-byte record in a ring:
  ;;   +0 next  +4 previous  +8 ip  +12 sp  +16 fp  +20 csp  +24 hsp
  ;;   +28 saved stacks  +32 room in them  +40 the task's own value
  ;; The three stacks live at fixed addresses, so the records of handlers and
  ;; frames hold absolute addresses. A switch copies the used part of each
  ;; stack out and the other task's back in at the same addresses.
  (global $task (mut i32) (i32.const 0))
  (global $task_ip (mut i32) (i32.const 0))
  (global $task_sp (mut i32) (i32.const 0))
  (func $words (param $to i32) (param $from i32) (param $n i32) (result i32)
    (block $done
      (loop $more
        (br_if $done (i32.le_s (local.get $n) (i32.const 0)))
        (i32.store (local.get $to) (i32.load (local.get $from)))
        (local.set $to   (i32.add (local.get $to)   (i32.const 4)))
        (local.set $from (i32.add (local.get $from) (i32.const 4)))
        (local.set $n    (i32.sub (local.get $n)    (i32.const 4)))
        (br $more)))
    (local.get $to))
  ;; the running task; the program itself becomes the first one
  (func $task_now (result i32)
    (if (i32.eqz (global.get $task))
      (then
        (global.set $task (call $alloc (i32.const 48)))
        (i32.store (global.get $task) (global.get $task))
        (i32.store offset=4 (global.get $task) (global.get $task))
        (i32.store offset=28 (global.get $task) (i32.const 0))
        (i32.store offset=32 (global.get $task) (i32.const 0))
        (i64.store offset=40 (global.get $task) (i64.const 0))))
    (global.get $task))
  (func $task_start (param $f i32) (local $t i32) (local $now i32) (local $buf i32) (local $n i32)
    (local.set $now (call $task_now))
    (if (call $is_closure (local.get $f))
      (then (local.set $n (i32.mul (i32.load offset=8 (local.get $f)) (i32.const 8)))))
    (local.set $t (call $alloc (i32.const 48)))
    (local.set $buf (call $alloc (i32.add (local.get $n) (i32.const 256))))
    ;; one frame, as CALLV would have built it: [return address | saved fp | captures]
    (i32.store (local.get $buf) (i32.const 0))
    (i32.store offset=4 (local.get $buf) (global.get $CALL_BASE))
    (drop (call $words (i32.add (local.get $buf) (i32.const 8)) (i32.add (local.get $f) (i32.const 12)) (local.get $n)))
    (i32.store offset=8 (local.get $t) (local.get $f))
    (if (call $is_closure (local.get $f))
      (then (i32.store offset=8 (local.get $t) (i32.load offset=4 (local.get $f)))))
    (i32.store offset=12 (local.get $t) (global.get $STACK_BASE))
    (i32.store offset=16 (local.get $t) (global.get $CALL_BASE))
    (i32.store offset=20 (local.get $t) (i32.add (global.get $CALL_BASE) (i32.add (local.get $n) (i32.const 8))))
    (i32.store offset=24 (local.get $t) (global.get $HANDLER_BASE))
    (i32.store offset=28 (local.get $t) (local.get $buf))
    (i32.store offset=32 (local.get $t) (i32.add (local.get $n) (i32.const 256)))
    (i64.store offset=40 (local.get $t) (i64.const 0))
    ;; last in the ring, just before the running task
    (local.set $n (i32.load offset=4 (local.get $now)))
    (i32.store (local.get $n) (local.get $t))
    (i32.store offset=4 (local.get $t) (local.get $n))
    (i32.store (local.get $t) (local.get $now))
    (i32.store offset=4 (local.get $now) (local.get $t)))
  (func $task_save (param $ip i32) (param $sp i32) (local $t i32) (local $s i32) (local $c i32) (local $h i32) (local $at i32)
    (local.set $t (global.get $task))
    (local.set $s (i32.sub (local.get $sp) (global.get $STACK_BASE)))
    (local.set $c (i32.sub (global.get $csp) (global.get $CALL_BASE)))
    (local.set $h (i32.sub (global.get $hsp) (global.get $HANDLER_BASE)))
    (local.set $at (i32.add (local.get $s) (i32.add (local.get $c) (local.get $h))))
    (if (i32.gt_u (local.get $at) (i32.load offset=32 (local.get $t)))
      (then
        (local.set $at (i32.mul (local.get $at) (i32.const 2)))
        (i32.store offset=32 (local.get $t) (local.get $at))
        (i32.store offset=28 (local.get $t) (call $alloc (local.get $at)))))
    (local.set $at (i32.load offset=28 (local.get $t)))
    (local.set $at (call $words (local.get $at) (global.get $STACK_BASE) (local.get $s)))
    (local.set $at (call $words (local.get $at) (global.get $CALL_BASE) (local.get $c)))
    (drop (call $words (local.get $at) (global.get $HANDLER_BASE) (local.get $h)))
    (i32.store offset=8  (local.get $t) (local.get $ip))
    (i32.store offset=12 (local.get $t) (local.get $sp))
    (i32.store offset=16 (local.get $t) (global.get $fp))
    (i32.store offset=20 (local.get $t) (global.get $csp))
    (i32.store offset=24 (local.get $t) (global.get $hsp)))
  (func $task_load (param $t i32) (local $s i32) (local $c i32) (local $at i32)
    (global.set $task (local.get $t))
    (global.set $task_ip (i32.load offset=8 (local.get $t)))
    (global.set $task_sp (i32.load offset=12 (local.get $t)))
    (global.set $fp (i32.load offset=16 (local.get $t)))
    (global.set $csp (i32.load offset=20 (local.get $t)))
    (global.set $hsp (i32.load offset=24 (local.get $t)))
    (local.set $at (i32.load offset=28 (local.get $t)))
    (local.set $s (i32.sub (global.get $task_sp) (global.get $STACK_BASE)))
    (local.set $c (i32.sub (global.get $csp) (global.get $CALL_BASE)))
    (drop (call $words (global.get $STACK_BASE) (local.get $at) (local.get $s)))
    (local.set $at (i32.add (local.get $at) (local.get $s)))
    (drop (call $words (global.get $CALL_BASE) (local.get $at) (local.get $c)))
    (local.set $at (i32.add (local.get $at) (local.get $c)))
    (drop (call $words (global.get $HANDLER_BASE) (local.get $at) (i32.sub (global.get $hsp) (global.get $HANDLER_BASE)))))

  ;; A value is thrown: back to the newest handler, or a trap when there is none, so that
  ;; no host can take it for a normal end. $task_ip and $task_sp say where it goes on.
  (func $unwind (param $value i64) (param $kind i32)
    (if (i32.le_u (global.get $hsp) (global.get $HANDLER_BASE))
      (then
        (global.set $thrown (local.get $value))
        (global.set $thrown_kind (local.get $kind))
        (unreachable)))
    (global.set $hsp (i32.sub (global.get $hsp) (i32.const 16)))
    (global.set $task_ip (i32.load (global.get $hsp)))
    (global.set $task_sp (i32.load offset=4 (global.get $hsp)))
    (global.set $fp  (i32.load offset=8 (global.get $hsp)))
    (global.set $csp (i32.load offset=12 (global.get $hsp)))
    (i64.store (global.get $task_sp) (local.get $value))
    (global.set $task_sp (i32.add (global.get $task_sp) (i32.const 8))))
  (func $too_deep (local $n i32) (local $t i32)
    (local.set $n (i32.add (i32.load (global.get $DEEP_TEXT)) (i32.const 4)))
    (local.set $t (call $alloc (local.get $n)))
    (drop (call $words (local.get $t) (global.get $DEEP_TEXT) (local.get $n)))
    (call $unwind (i64.extend_i32_s (local.get $t)) (i32.const 0)))

  (func (export "run") (result i32)
    (local $ip i32)         ;; instruction pointer (relative to CODE_BASE)
    (local $sp i32)         ;; stack pointer (absolute address)
    (local $op i32)
    (local $a  i32)
    (local $b  i32)
    (local $addr i32)
    (local $n  i32)
    (local $dst i32)
    (local $tmp i32)
    (local $fa f64)
    (local $fb f64)
    (local $la i64)         ;; 64-bit operands
    (local $lb i64)

    (local.set $ip (i32.const 0))
    (local.set $sp (global.get $STACK_BASE))
    (global.set $hsp (global.get $HANDLER_BASE))
    (drop (call $words (global.get $TEXT_BASE) (i32.const 0) (i32.const 0x10000)))

    (block $exit
      (loop $dispatch
        ;; halt if past program end
        (br_if $exit (i32.ge_s (local.get $ip) (global.get $prog_len)))

        (local.set $op (call $read_u8 (local.get $ip)))
        (local.set $ip (i32.add (local.get $ip) (i32.const 1)))

        ;; --- HALT (0xFF) ---
        (if (i32.eq (local.get $op) (i32.const 0xFF))
          (then (br $exit)))

        ;; --- PUSH_I32 (0x01) ---
        (if (i32.eq (local.get $op) (i32.const 0x01))
          (then
            (i64.store (local.get $sp) (i64.extend_i32_s (call $read_i32 (local.get $ip))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 4)))
            (br $dispatch)))

        ;; --- PUSH_I64 (0x06) <i64 LE> --- an integer past the i32 range
        (if (i32.eq (local.get $op) (i32.const 0x06))
          (then
            (i64.store (local.get $sp) (i64.load (i32.add (global.get $CODE_BASE) (local.get $ip))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 8)))
            (br $dispatch)))

        ;; --- PUSH_STR (0x02) — push a 16-bit string-pool offset as handle ---
        (if (i32.eq (local.get $op) (i32.const 0x02))
          (then
            (i64.store (local.get $sp) (i64.extend_i32_s
              (i32.add (global.get $TEXT_BASE)
                       (i32.load16_u (i32.add (global.get $CODE_BASE) (local.get $ip))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 2)))
            (br $dispatch)))

        ;; --- LOAD (0x03) <u8 slot> ---
        (if (i32.eq (local.get $op) (i32.const 0x03))
          (then
            (local.set $addr (i32.add (global.get $VAR_BASE)
              (i32.mul (call $read_u8 (local.get $ip)) (i32.const 8))))
            (i64.store (local.get $sp) (i64.load (local.get $addr)))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 1)))
            (br $dispatch)))

        ;; --- STORE (0x04) <u8 slot> ---
        (if (i32.eq (local.get $op) (i32.const 0x04))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $addr (i32.add (global.get $VAR_BASE)
              (i32.mul (call $read_u8 (local.get $ip)) (i32.const 8))))
            (i64.store (local.get $addr) (i64.load (local.get $sp)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 1)))
            (br $dispatch)))

        ;; --- ADD..MOD (0x10..0x14) ---
        (if (i32.and (i32.ge_u (local.get $op) (i32.const 0x10))
                     (i32.le_u (local.get $op) (i32.const 0x14)))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $lb (i64.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))
            (if (i32.eq (local.get $op) (i32.const 0x10)) (then (i64.store (local.get $sp) (i64.add (local.get $la) (local.get $lb)))))
            (if (i32.eq (local.get $op) (i32.const 0x11)) (then (i64.store (local.get $sp) (i64.sub (local.get $la) (local.get $lb)))))
            (if (i32.eq (local.get $op) (i32.const 0x12)) (then (i64.store (local.get $sp) (i64.mul (local.get $la) (local.get $lb)))))
            (if (i32.eq (local.get $op) (i32.const 0x13)) (then (i64.store (local.get $sp) (call $quot (local.get $la) (local.get $lb)))))
            (if (i32.eq (local.get $op) (i32.const 0x14)) (then (i64.store (local.get $sp) (call $left (local.get $la) (local.get $lb)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- BITS (0xC8) <u8 what> --- pop b, pop a, push a result
        (if (i32.eq (local.get $op) (i32.const 0xC8))
          (then
            (local.set $n (call $read_u8 (local.get $ip)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 1)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 16)))
            (i64.store (local.get $sp) (call $bits (local.get $n) (i64.load (local.get $sp)) (i64.load offset=8 (local.get $sp))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- EQ..GE (0x20..0x25) ---
        (if (i32.and (i32.ge_u (local.get $op) (i32.const 0x20))
                     (i32.le_u (local.get $op) (i32.const 0x25)))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $lb (i64.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))
            (if (i32.eq (local.get $op) (i32.const 0x20)) (then (i64.store (local.get $sp) (i64.extend_i32_u (i64.eq (local.get $la) (local.get $lb))))))
            (if (i32.eq (local.get $op) (i32.const 0x21)) (then (i64.store (local.get $sp) (i64.extend_i32_u (i64.ne (local.get $la) (local.get $lb))))))
            (if (i32.eq (local.get $op) (i32.const 0x22)) (then (i64.store (local.get $sp) (i64.extend_i32_u (i64.lt_s (local.get $la) (local.get $lb))))))
            (if (i32.eq (local.get $op) (i32.const 0x23)) (then (i64.store (local.get $sp) (i64.extend_i32_u (i64.gt_s (local.get $la) (local.get $lb))))))
            (if (i32.eq (local.get $op) (i32.const 0x24)) (then (i64.store (local.get $sp) (i64.extend_i32_u (i64.le_s (local.get $la) (local.get $lb))))))
            (if (i32.eq (local.get $op) (i32.const 0x25)) (then (i64.store (local.get $sp) (i64.extend_i32_u (i64.ge_s (local.get $la) (local.get $lb))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- NOT (0x30) ---
        (if (i32.eq (local.get $op) (i32.const 0x30))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_u (i64.eqz (i64.load (local.get $sp)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- JMP (0x40) <i16 off> ---
        (if (i32.eq (local.get $op) (i32.const 0x40))
          (then
            (local.set $ip (i32.add (local.get $ip) (i32.const 2)))
            (local.set $ip (i32.add (local.get $ip) (call $read_i16 (i32.sub (local.get $ip) (i32.const 2)))))
            (br $dispatch)))

        ;; --- JZ (0x41) <i16 off> ---
        (if (i32.eq (local.get $op) (i32.const 0x41))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 2)))
            (if (i64.eqz (i64.load (local.get $sp)))
              (then (local.set $ip (i32.add (local.get $ip)
                                            (call $read_i16 (i32.sub (local.get $ip) (i32.const 2)))))))
            (br $dispatch)))

        ;; --- SAY_I32 (0x50) ---
        (if (i32.eq (local.get $op) (i32.const 0x50))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (call $say_i64 (i64.load (local.get $sp)))
            (br $dispatch)))

        ;; --- SAY_STR (0x51) ---
        (if (i32.eq (local.get $op) (i32.const 0x51))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $addr (call $astext (i64.load (local.get $sp))))
            ;; pool layout at $addr: u32 length, then utf-8 bytes
            (call $say_str
              (i32.add (local.get $addr) (i32.const 4))
              (i32.load (local.get $addr)))
            (br $dispatch)))

        ;; --- CALL (0x60) <u16 target> <u8 n_args> ---
        ;; Frame layout at $csp: ret_ip @+0, saved_fp @+4, locals @+8...
        ;; Args are on operand stack in order; copy into locals[0..n_args-1].
        (if (i32.eq (local.get $op) (i32.const 0x60))
          (then
            ;; read operands
            (local.set $a (i32.load16_u (i32.add (global.get $CODE_BASE) (local.get $ip)))) ;; target
            (local.set $b (call $read_u8 (i32.add (local.get $ip) (i32.const 2))))          ;; n_args
            (local.set $ip (i32.add (local.get $ip) (i32.const 3)))
            (if (i32.or (i32.gt_u (global.get $csp) (global.get $CALL_LIMIT)) (i32.gt_u (local.get $sp) (global.get $STACK_LIMIT)))
              (then
                (call $too_deep)
                (local.set $ip (global.get $task_ip))
                (local.set $sp (global.get $task_sp))
                (br $dispatch)))
            ;; allocate frame at csp
            (i32.store (global.get $csp) (local.get $ip))                                   ;; ret_ip
            (i32.store (i32.add (global.get $csp) (i32.const 4)) (global.get $fp))          ;; saved_fp
            (global.set $fp (global.get $csp))
            (global.set $csp (i32.add (global.get $csp) (i32.const 8)))
            ;; copy n_args from operand stack into locals (in order)
            (local.set $addr (i32.sub (local.get $sp) (i32.mul (local.get $b) (i32.const 8))))
            (block $done
              (loop $copy
                (br_if $done (i32.eqz (local.get $b)))
                (i64.store (global.get $csp) (i64.load (local.get $addr)))
                (global.set $csp (i32.add (global.get $csp) (i32.const 8)))
                (local.set $addr (i32.add (local.get $addr) (i32.const 8)))
                (local.set $b    (i32.sub (local.get $b)    (i32.const 1)))
                (br $copy)
              )
            )
            ;; pop original args from operand stack
            (local.set $sp (i32.sub (local.get $sp)
                                    (i32.mul (call $read_u8 (i32.sub (local.get $ip) (i32.const 1)))
                                             (i32.const 8))))
            ;; jump to target (absolute code offset)
            (local.set $ip (local.get $a))
            (br $dispatch)))

        ;; --- RET (0x61) ---
        (if (i32.eq (local.get $op) (i32.const 0x61))
          (then
            ;; pop return value
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))
            ;; restore ip and fp from current frame
            (local.set $ip (i32.load (global.get $fp)))
            (local.set $addr (i32.load (i32.add (global.get $fp) (i32.const 4))))
            (global.set $csp (global.get $fp))
            (global.set $fp (local.get $addr))
            ;; push return value
            (i64.store (local.get $sp) (local.get $la))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- ENTER (0x62) <u8 n_locals> --- reserve extra locals beyond args
        (if (i32.eq (local.get $op) (i32.const 0x62))
          (then
            (global.set $csp
              (i32.add (global.get $csp)
                       (i32.mul (call $read_u8 (local.get $ip)) (i32.const 8))))
            (local.set $ip (i32.add (local.get $ip) (i32.const 1)))
            (br $dispatch)))

        ;; --- LOAD_LOC (0x63) <u8 slot> ---
        (if (i32.eq (local.get $op) (i32.const 0x63))
          (then
            (i64.store (local.get $sp) (i64.load
                (i32.add (global.get $fp)
                         (i32.add (i32.const 8)
                                  (i32.mul (call $read_u8 (local.get $ip)) (i32.const 8))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 1)))
            (br $dispatch)))

        ;; --- STORE_LOC (0x64) <u8 slot> ---
        (if (i32.eq (local.get $op) (i32.const 0x64))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store
              (i32.add (global.get $fp)
                       (i32.add (i32.const 8)
                                (i32.mul (call $read_u8 (local.get $ip)) (i32.const 8))))
              (i64.load (local.get $sp)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 1)))
            (br $dispatch)))


        ;; --- POP (0x05) ---
        (if (i32.eq (local.get $op) (i32.const 0x05))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- ALLOC (0x70) --- pop size, push heap addr
        (if (i32.eq (local.get $op) (i32.const 0x70))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $alloc (local.get $a))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- NEWLIST (0x80) <u16 n> --- pop n items, alloc [len|items...]
        (if (i32.eq (local.get $op) (i32.const 0x80))
          (then
            (local.set $n (i32.load16_u (i32.add (global.get $CODE_BASE) (local.get $ip))))
            (local.set $ip (i32.add (local.get $ip) (i32.const 2)))
            (local.set $addr (call $alloc (i32.add (i32.const 4) (i32.mul (local.get $n) (i32.const 8)))))
            (i32.store (local.get $addr) (local.get $n))
            ;; items are on the stack; bottom-of-batch first
            (local.set $dst (i32.add (local.get $addr) (i32.const 4)))
            (local.set $b (i32.sub (local.get $sp) (i32.mul (local.get $n) (i32.const 8))))
            (block $done_nl
              (loop $copy_nl
                (br_if $done_nl (i32.eqz (local.get $n)))
                (i64.store (local.get $dst) (i64.load (local.get $b)))
                (local.set $dst (i32.add (local.get $dst) (i32.const 8)))
                (local.set $b   (i32.add (local.get $b)   (i32.const 8)))
                (local.set $n   (i32.sub (local.get $n)   (i32.const 1)))
                (br $copy_nl)))
            ;; drop the n items and push the list address
            (local.set $sp (i32.sub (local.get $sp)
                                    (i32.mul (i32.load16_u (i32.sub
                                              (i32.add (global.get $CODE_BASE) (local.get $ip))
                                              (i32.const 2))) (i32.const 8))))
            (i64.store (local.get $sp) (i64.extend_i32_s (local.get $addr)))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- LGET (0x81) --- pop idx, pop arr, push arr[idx]
        (if (i32.eq (local.get $op) (i32.const 0x81))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))               ;; idx
            (local.set $b (i32.wrap_i64 (local.get $la)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))                ;; arr addr
            ;; Milestone 5t: a tome indexed with LGET behaves as a key read.
            (if (call $is_tome (local.get $a))
              (then
                (local.set $tmp (call $tfind (local.get $a) (local.get $la)))
                (i64.store (local.get $sp) (select
                    (i64.load offset=8
                      (i32.add (i32.load offset=12 (local.get $a))
                               (i32.mul (local.get $tmp) (i32.const 16))))
                    (i64.const 0)
                    (i32.ge_s (local.get $tmp) (i32.const 0))))
                (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
                (br $dispatch)))
            ;; Bounds-safe list read: require valid heap list addr and 0 <= idx < len.
            (if (i32.and
                  (i32.and (i32.ge_u (local.get $a) (global.get $HEAP_BASE))
                           (i32.le_u (i32.add (local.get $a) (i32.const 4)) (global.get $hp)))
                  (i64.lt_u (local.get $la) (i64.load32_u (local.get $a))))
              (then
                (i64.store (local.get $sp)
                  (i64.load (i32.add (local.get $a)
                    (i32.add (i32.const 4) (i32.mul (local.get $b) (i32.const 8)))))))
              (else
                (i64.store (local.get $sp) (i64.const 0))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- LSET (0x82) --- pop val, pop idx, pop arr, arr[idx]=val
        (if (i32.eq (local.get $op) (i32.const 0x82))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))              ;; val
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $lb (i64.load (local.get $sp)))              ;; idx
            (local.set $b (i32.wrap_i64 (local.get $lb)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))               ;; arr
            ;; Milestone 5t: LSET on a tome is a key write.
            (if (call $is_tome (local.get $a))
              (then
                (call $tset (local.get $a) (local.get $lb) (local.get $la))
                (br $dispatch)))
            ;; Bounds-safe list write: never corrupt non-heap or out-of-range memory.
            (if (i32.and
                  (i32.and (i32.ge_u (local.get $a) (global.get $HEAP_BASE))
                           (i32.le_u (i32.add (local.get $a) (i32.const 4)) (global.get $hp)))
                  (i64.lt_u (local.get $lb) (i64.load32_u (local.get $a))))
              (then
                (i64.store (i32.add (local.get $a)
                  (i32.add (i32.const 4) (i32.mul (local.get $b) (i32.const 8))))
                  (local.get $la))))
            (br $dispatch)))

        ;; --- LEN (0x83) --- pop addr, push u32 at addr
        (if (i32.eq (local.get $op) (i32.const 0x83))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (call $place (i64.load (local.get $sp))))
            ;; Milestone 5t: a tome reports its entry count, not its magic,
            ;; and a number has no length.
            (i64.store (local.get $sp)
              (i64.extend_i32_s (if (result i32) (call $is_tome (local.get $a))
                (then (i32.load offset=4 (local.get $a)))
                (else
                  (local.set $n (call $textlen (local.get $a)))
                  (select (local.get $n) (i32.const 0) (i32.gt_s (local.get $n) (i32.const 0)))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- STREQ (0x90) --- pop b, pop a, push 1 if string bytes match else 0
        (if (i32.eq (local.get $op) (i32.const 0x90))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $lb (i64.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $same_text (local.get $la) (local.get $lb))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- STRCAT (0x91) --- pop b, pop a, alloc [len|bytes], push handle
        (if (i32.eq (local.get $op) (i32.const 0x91))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (call $astext (i64.load (local.get $sp))))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (call $astext (i64.load (local.get $sp))))
            (local.set $n (i32.add (i32.load (local.get $a)) (i32.load (local.get $b))))
            (local.set $dst (call $alloc (i32.add (local.get $n) (i32.const 4))))
            (i32.store (local.get $dst) (local.get $n))
            ;; copy A bytes
            (local.set $addr (i32.add (local.get $dst) (i32.const 4)))
            (local.set $n (i32.load (local.get $a)))
            (local.set $a (i32.add (local.get $a) (i32.const 4)))
            (block $da (loop $ca
              (br_if $da (i32.eqz (local.get $n)))
              (i32.store8 (local.get $addr) (i32.load8_u (local.get $a)))
              (local.set $addr (i32.add (local.get $addr) (i32.const 1)))
              (local.set $a    (i32.add (local.get $a)    (i32.const 1)))
              (local.set $n    (i32.sub (local.get $n)    (i32.const 1)))
              (br $ca)))
            ;; copy B bytes
            (local.set $n (i32.load (local.get $b)))
            (local.set $b (i32.add (local.get $b) (i32.const 4)))
            (block $db (loop $cb
              (br_if $db (i32.eqz (local.get $n)))
              (i32.store8 (local.get $addr) (i32.load8_u (local.get $b)))
              (local.set $addr (i32.add (local.get $addr) (i32.const 1)))
              (local.set $b    (i32.add (local.get $b)    (i32.const 1)))
              (local.set $n    (i32.sub (local.get $n)    (i32.const 1)))
              (br $cb)))
            (i64.store (local.get $sp) (i64.extend_i32_s (local.get $dst)))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- SGET (0x84) --- pop idx, pop str, push byte at bytes[idx]
        (if (i32.eq (local.get $op) (i32.const 0x84))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (local.set $la (i64.load offset=8 (local.get $sp)))
            (local.set $a (call $astext (i64.load (local.get $sp))))
            (if (i64.lt_u (local.get $la) (i64.load32_u (local.get $a)))
              (then
                (i64.store (local.get $sp)
                  (i64.load8_u (i32.add (local.get $a)
                    (i32.add (i32.const 4) (local.get $b))))))
              (else
                (i64.store (local.get $sp) (i64.const 0))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- CHR (0x88) --- pop n, alloc 1-char string [1|byte], push addr
        (if (i32.eq (local.get $op) (i32.const 0x88))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (local.set $dst (call $alloc (i32.const 5)))
            (i32.store (local.get $dst) (i32.const 1))
            (i32.store8 (i32.add (local.get $dst) (i32.const 4)) (local.get $a))
            (i64.store (local.get $sp) (i64.extend_i32_s (local.get $dst)))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- LNEW (0x89) --- pop n, alloc zeroed list [n | n*8 zero bytes]
        (if (i32.eq (local.get $op) (i32.const 0x89))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $n (i32.load (local.get $sp)))
            (local.set $dst (call $alloc
              (i32.add (i32.const 4) (i32.mul (local.get $n) (i32.const 8)))))
            (i32.store (local.get $dst) (local.get $n))
            ;; zero the cells (heap is not pre-zeroed after first bump reuse
            ;; would matter, but WebAssembly linear memory IS zero-initialized
            ;; on first touch; the bump allocator never revisits, so writes
            ;; here are only needed if the program has already used those
            ;; bytes as a longer temp allocation. Zero defensively for safety.)
            (local.set $addr (i32.add (local.get $dst) (i32.const 4)))
            (block $dz (loop $lz
              (br_if $dz (i32.eqz (local.get $n)))
              (i64.store (local.get $addr) (i64.const 0))
              (local.set $addr (i32.add (local.get $addr) (i32.const 8)))
              (local.set $n    (i32.sub (local.get $n)    (i32.const 1)))
              (br $lz)))
            (i64.store (local.get $sp) (i64.extend_i32_s (local.get $dst)))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- TNEW (0x8A) <u16 cap> --- push a fresh empty tome
        (if (i32.eq (local.get $op) (i32.const 0x8A))
          (then
            (local.set $n (i32.load16_u (i32.add (global.get $CODE_BASE) (local.get $ip))))
            (local.set $ip (i32.add (local.get $ip) (i32.const 2)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $tnew (local.get $n))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- TSET (0x8B) --- pop val, pop key; tome stays on the stack
        (if (i32.eq (local.get $op) (i32.const 0x8B))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))         ;; value
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $lb (i64.load (local.get $sp)))         ;; key
            (local.set $a (i32.load (i32.sub (local.get $sp) (i32.const 8))))
            (call $tset (local.get $a) (local.get $lb) (local.get $la))
            (br $dispatch)))

        ;; --- TGET (0x8C) --- pop key, pop tome, push value (0 if absent)
        (if (i32.eq (local.get $op) (i32.const 0x8C))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $lb (i64.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (local.set $tmp (call $tfind (local.get $a) (local.get $lb)))
            (i64.store (local.get $sp) (select
                (i64.load offset=8
                  (i32.add (i32.load offset=12 (local.get $a))
                           (i32.mul (local.get $tmp) (i32.const 16))))
                (i64.const 0)
                (i32.ge_s (local.get $tmp) (i32.const 0))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- THAS (0x8D) --- pop key, pop tome, push 1/0
        (if (i32.eq (local.get $op) (i32.const 0x8D))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $lb (i64.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (i32.ge_s (call $tfind (local.get $a) (local.get $lb)) (i32.const 0))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- TKEYS (0x8E) / TVALS (0x8F) --- pop tome, push a list
        (if (i32.eq (local.get $op) (i32.const 0x8E))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $tcollect (i32.load (local.get $sp)) (i32.const 0))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))
        (if (i32.eq (local.get $op) (i32.const 0x8F))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $tcollect (i32.load (local.get $sp)) (i32.const 8))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))


        ;; --- I2S (0x87) --- pop int, push decimal-string blob [len|utf-8]
        (if (i32.eq (local.get $op) (i32.const 0x87))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $i2s (i64.load (local.get $sp)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))


        ;; ============================================================
        ;; --- Milestone 6: floats ------------------------------------
        ;; ============================================================

        ;; --- PUSH_F64 (0xA0) <f64 LE> --- box literal, push addr
        (if (i32.eq (local.get $op) (i32.const 0xA0))
          (then
            (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (call $read_f64 (local.get $ip)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 8)))
            (br $dispatch)))

        ;; --- FADD..FDIV (0xA1..0xA4) ---
        (if (i32.and (i32.ge_u (local.get $op) (i32.const 0xA1))
                     (i32.le_u (local.get $op) (i32.const 0xA4)))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $fb (f64.load (i32.load (local.get $sp))))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $fa (f64.load (i32.load (local.get $sp))))
            (if (i32.eq (local.get $op) (i32.const 0xA1))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.add (local.get $fa) (local.get $fb)))))))
            (if (i32.eq (local.get $op) (i32.const 0xA2))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.sub (local.get $fa) (local.get $fb)))))))
            (if (i32.eq (local.get $op) (i32.const 0xA3))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.mul (local.get $fa) (local.get $fb)))))))
            (if (i32.eq (local.get $op) (i32.const 0xA4))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.div (local.get $fa) (local.get $fb)))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- FLT/FGT/FEQ (0xA5..0xA7), FLE/FGE (0xB9, 0xBA) --- i32 boolean
        (if (i32.or (i32.and (i32.ge_u (local.get $op) (i32.const 0xA5))
                             (i32.le_u (local.get $op) (i32.const 0xA7)))
                    (i32.and (i32.ge_u (local.get $op) (i32.const 0xB9))
                             (i32.le_u (local.get $op) (i32.const 0xBA))))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $fb (f64.load (i32.load (local.get $sp))))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $fa (f64.load (i32.load (local.get $sp))))
            (if (i32.eq (local.get $op) (i32.const 0xA5))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (f64.lt (local.get $fa) (local.get $fb))))))
            (if (i32.eq (local.get $op) (i32.const 0xA6))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (f64.gt (local.get $fa) (local.get $fb))))))
            (if (i32.eq (local.get $op) (i32.const 0xA7))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (f64.eq (local.get $fa) (local.get $fb))))))
            (if (i32.eq (local.get $op) (i32.const 0xB9))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (f64.le (local.get $fa) (local.get $fb))))))
            (if (i32.eq (local.get $op) (i32.const 0xBA))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (f64.ge (local.get $fa) (local.get $fb))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- I2F (0xA8) --- pop int, push boxed float
        (if (i32.eq (local.get $op) (i32.const 0xA8))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.convert_i64_s (i64.load (local.get $sp))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- F2I (0xA9) --- pop float addr, push i64 truncation (saturating, NaN → 0)
        (if (i32.eq (local.get $op) (i32.const 0xA9))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.trunc_sat_f64_s (f64.load (i32.load (local.get $sp)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- FNEG/FABS/FSQRT (0xAA..0xAC) ---
        (if (i32.and (i32.ge_u (local.get $op) (i32.const 0xAA))
                     (i32.le_u (local.get $op) (i32.const 0xAC)))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $fa (f64.load (i32.load (local.get $sp))))
            (if (i32.eq (local.get $op) (i32.const 0xAA))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.neg (local.get $fa)))))))
            (if (i32.eq (local.get $op) (i32.const 0xAB))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.abs (local.get $fa)))))))
            (if (i32.eq (local.get $op) (i32.const 0xAC))
              (then (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.sqrt (local.get $fa)))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- 0xBB --- pop float addr, push its text: F2S 0, as 5.2 and 5.3 wrote it
        (if (i32.eq (local.get $op) (i32.const 0xBB))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $f2s (f64.load (i32.load (local.get $sp))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- SAY_F64 (0xAD) ---
        (if (i32.eq (local.get $op) (i32.const 0xAD))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (call $say_f64 (f64.load (i32.load (local.get $sp))))
            (br $dispatch)))

        ;; --- F2S (0xAF) <u8 depth> --- a decimal becomes its text where it stands
        ;; (depth 1: below the top); with 2 more it is a whole number, with 4 more
        ;; a whole number or a text, with 8 more it may be a decimal besides (or, without
        ;; the 4, a decimal or a whole number). With 16 more it becomes a decimal, no text
        (if (i32.eq (local.get $op) (i32.const 0xAF))
          (then
            (local.set $a (call $read_u8 (local.get $ip)))
            (local.set $addr (i32.sub (local.get $sp) (i32.add (i32.const 8)
              (i32.mul (i32.and (local.get $a) (i32.const 1)) (i32.const 8)))))
            (local.set $ip (i32.add (local.get $ip) (i32.const 1)))
            (if (i32.and (local.get $a) (i32.const 16))
              (then
                (local.set $la (i64.load (local.get $addr)))
                (if (i32.or (i32.and (local.get $a) (i32.const 2)) (i32.eqz (call $is_f (local.get $la))))
                  (then (i64.store (local.get $addr) (call $box_v (f64.convert_i64_s (local.get $la))))))
                (br $dispatch)))
            (if (i32.and (local.get $a) (i32.const 8))
              (then
                (local.set $la (i64.load (local.get $addr)))
                (if (call $is_f (local.get $la))
                  (then
                    (i64.store (local.get $addr) (i64.extend_i32_s (call $f2s (f64.load (i32.wrap_i64 (local.get $la))))))
                    (br $dispatch)))
                (if (i32.eqz (i32.and (local.get $a) (i32.const 4)))
                  (then
                    (i64.store (local.get $addr) (i64.extend_i32_s (call $i2s (local.get $la))))
                    (br $dispatch)))))
            (if (i32.and (local.get $a) (i32.const 4))
              (then
                (local.set $la (i64.load (local.get $addr)))
                (i64.store (local.get $addr) (i64.extend_i32_s (if (result i32) (i64.ne (local.get $la) (i64.const 0))
                  (then (call $astext (local.get $la)))
                  (else (call $i2s (i64.const 0))))))
                (br $dispatch)))
            (i64.store (local.get $addr) (i64.extend_i32_s (call $f2s (if (result f64) (i32.and (local.get $a) (i32.const 2))
              (then (f64.convert_i64_s (i64.load (local.get $addr))))
              (else (f64.load (i32.load (local.get $addr))))))))
            (br $dispatch)))

        ;; --- FMATH (0xAE) <u8 op> --- transcendentals via host
        ;; op: 0 sin, 1 cos, 2 tan, 3 exp, 4 log (all unary; b unused=0)
        ;;     5 pow (binary; pops two)
        (if (i32.eq (local.get $op) (i32.const 0xAE))
          (then
            (local.set $a (call $read_u8 (local.get $ip)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 1)))
            (if (i32.eq (local.get $a) (i32.const 5))
              (then
                (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
                (local.set $fb (f64.load (i32.load (local.get $sp))))
                (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
                (local.set $fa (f64.load (i32.load (local.get $sp))))
                (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (call $fmath (local.get $a) (local.get $fa) (local.get $fb)))))
                (local.set $sp (i32.add (local.get $sp) (i32.const 8))))
              (else
                (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
                (local.set $fa (f64.load (i32.load (local.get $sp))))
                (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (call $fmath (local.get $a) (local.get $fa) (f64.const 0)))))
                (local.set $sp (i32.add (local.get $sp) (i32.const 8)))))
            (br $dispatch)))

        ;; --- READFILE (0xB0) --- pop path handle, push content handle
        (if (i32.eq (local.get $op) (i32.const 0xB0))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (call $astext (i64.load (local.get $sp))))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $host_read_file
                (i32.add (local.get $a) (i32.const 4))
                (i32.load (local.get $a)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- WRITEFILE (0xB1) --- pop data, pop path, push status
        (if (i32.eq (local.get $op) (i32.const 0xB1))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (call $astext (i64.load (local.get $sp))))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (call $astext (i64.load (local.get $sp))))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $host_write_file
                (i32.add (local.get $a) (i32.const 4)) (i32.load (local.get $a))
                (i32.add (local.get $b) (i32.const 4)) (i32.load (local.get $b)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- HTTPGET (0xB2) --- pop URL handle, push body handle
        (if (i32.eq (local.get $op) (i32.const 0xB2))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (call $astext (i64.load (local.get $sp))))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $host_http_get
                (i32.add (local.get $a) (i32.const 4))
                (i32.load (local.get $a)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- FBYTE (0xB4) --- pop idx, pop float addr, push IEEE-754 LE byte
        ;; Lets the self-hosted codegen materialise PUSH_F64 operands without
        ;; needing bitwise integer ops in the source language.
        (if (i32.eq (local.get $op) (i32.const 0xB4))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (i32.and
                (i32.wrap_i64
                  (i64.shr_u
                    (i64.reinterpret_f64 (f64.load (local.get $a)))
                    (i64.extend_i32_u (i32.mul (local.get $b) (i32.const 8)))))
                (i32.const 0xff))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; ================= Milestone 5u: string + numeric library ==========

        ;; --- UPPER (0x92) / LOWER (0x93) / TRIM (0x94) --- pop str, push str
        (if (i32.eq (local.get $op) (i32.const 0x92))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $case_fold (call $astext (i64.load (local.get $sp))) (i32.const 1))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))
        (if (i32.eq (local.get $op) (i32.const 0x93))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $case_fold (call $astext (i64.load (local.get $sp))) (i32.const 0))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))
        (if (i32.eq (local.get $op) (i32.const 0x94))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $trim (call $astext (i64.load (local.get $sp))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- SUBSTR (0x95) --- pop len, pop start, pop str, push str
        (if (i32.eq (local.get $op) (i32.const 0x95))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $n (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (call $astext (i64.load (local.get $sp))))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $substr (local.get $a) (local.get $b) (local.get $n))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- FIND (0x96) --- pop needle, pop hay, push index or -1
        (if (i32.eq (local.get $op) (i32.const 0x96))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (call $astext (i64.load (local.get $sp))))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (call $astext (i64.load (local.get $sp))))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $find (local.get $a) (local.get $b))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- SPLIT (0x97) --- pop sep, pop str, push list of strings
        (if (i32.eq (local.get $op) (i32.const 0x97))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (call $astext (i64.load (local.get $sp))))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (call $astext (i64.load (local.get $sp))))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $split (local.get $a) (local.get $b))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- JOIN (0x98) --- pop sep, pop list, push string
        (if (i32.eq (local.get $op) (i32.const 0x98))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (call $astext (i64.load (local.get $sp))))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $join (local.get $a) (local.get $b))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- REPLACE (0x99) --- pop new, pop old, pop str, push string
        (if (i32.eq (local.get $op) (i32.const 0x99))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $n (call $astext (i64.load (local.get $sp))))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (call $astext (i64.load (local.get $sp))))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (call $astext (i64.load (local.get $sp))))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $replace (local.get $a) (local.get $b) (local.get $n))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- S2I (0x9A) --- pop string, push int
        (if (i32.eq (local.get $op) (i32.const 0x9A))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (call $s2i (call $astext (i64.load (local.get $sp)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- IABS (0x9B) --- pop int, push |int| (the lowest number stays)
        (if (i32.eq (local.get $op) (i32.const 0x9B))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))
            (i64.store (local.get $sp) (select (i64.sub (i64.const 0) (local.get $la)) (local.get $la)
                      (i64.lt_s (local.get $la) (i64.const 0))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- IMIN (0x9C) / IMAX (0x9D) --- pop b, pop a, push chosen int
        (if (i32.eq (local.get $op) (i32.const 0x9C))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $lb (i64.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))
            (i64.store (local.get $sp) (select (local.get $la) (local.get $lb) (i64.lt_s (local.get $la) (local.get $lb))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))
        (if (i32.eq (local.get $op) (i32.const 0x9D))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $lb (i64.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))
            (i64.store (local.get $sp) (select (local.get $la) (local.get $lb) (i64.gt_s (local.get $la) (local.get $lb))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- RANGE (0x9E) --- pop n, push [0 … n-1]
        (if (i32.eq (local.get $op) (i32.const 0x9E))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $range (i32.load (local.get $sp)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- SUM (0x9F) --- pop list, push total
        (if (i32.eq (local.get $op) (i32.const 0x9F))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (call $sum (i32.load (local.get $sp))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- FCEIL (0xB5) / FFLOOR (0xB6) / FROUND (0xB7) --- float in/out
        (if (i32.eq (local.get $op) (i32.const 0xB5))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.ceil (f64.load (i32.load (local.get $sp)))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))
        (if (i32.eq (local.get $op) (i32.const 0xB6))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.floor (f64.load (i32.load (local.get $sp)))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))
        (if (i32.eq (local.get $op) (i32.const 0xB7))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (f64.nearest (f64.load (i32.load (local.get $sp)))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- RANDINT (0xB8) --- pop n, push a pseudo-random int in [0, n)
        (if (i32.eq (local.get $op) (i32.const 0xB8))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))
            (if (i64.le_s (local.get $la) (i64.const 0))
              (then (i64.store (local.get $sp) (i64.const 0)))
              (else (i64.store (local.get $sp) (i64.rem_s (i64.extend_i32_s (call $rand_next)) (local.get $la)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- Milestone 5v: error handling -----------------------------------
        ;; --- TRY (0xC0) <i16 rel> --- push a handler record
        (if (i32.eq (local.get $op) (i32.const 0xC0))
          (then
            (local.set $a (call $read_i16 (local.get $ip)))
            (local.set $ip (i32.add (local.get $ip) (i32.const 2)))
            (if (i32.ge_u (global.get $hsp) (global.get $STACK_BASE))
              (then
                (call $too_deep)
                (local.set $ip (global.get $task_ip))
                (local.set $sp (global.get $task_sp))
                (br $dispatch)))
            (i32.store (global.get $hsp) (i32.add (local.get $ip) (local.get $a)))
            (i32.store (i32.add (global.get $hsp) (i32.const 4))  (local.get $sp))
            (i32.store (i32.add (global.get $hsp) (i32.const 8))  (global.get $fp))
            (i32.store (i32.add (global.get $hsp) (i32.const 12)) (global.get $csp))
            (global.set $hsp (i32.add (global.get $hsp) (i32.const 16)))
            (br $dispatch)))

        ;; --- ENDTRY (0xC1) --- pop the newest handler record
        (if (i32.eq (local.get $op) (i32.const 0xC1))
          (then
            (if (i32.gt_u (global.get $hsp) (global.get $HANDLER_BASE))
              (then (global.set $hsp (i32.sub (global.get $hsp) (i32.const 16)))))
            (br $dispatch)))

        ;; --- THROW (0xC2), THROW_AS (0xC9) <u8 kind> --- pop a value, unwind to the handler
        (if (i32.or (i32.eq (local.get $op) (i32.const 0xC2)) (i32.eq (local.get $op) (i32.const 0xC9)))
          (then
            (local.set $a (i32.const 0))
            (if (i32.eq (local.get $op) (i32.const 0xC9))
              (then
                (local.set $a (call $read_u8 (local.get $ip)))
                (local.set $ip (i32.add (local.get $ip) (i32.const 1)))))
            (call $unwind (i64.load (i32.sub (local.get $sp) (i32.const 8))) (local.get $a))
            (local.set $ip (global.get $task_ip))
            (local.set $sp (global.get $task_sp))
            (br $dispatch)))

        ;; --- S2F (0xC3) --- pop string handle, push a float box (`num`)
        (if (i32.eq (local.get $op) (i32.const 0xC3))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (call $s2f (call $astext (i64.load (local.get $sp)))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- CALLV (0xC4) <u8 n_args> --- indirect call.
        ;; Identical to CALL except the target comes off the operand stack
        ;; (pushed by `ref NAME`) instead of a u16 immediate.
        (if (i32.eq (local.get $op) (i32.const 0xC4))
          (then
            (local.set $n (call $read_u8 (local.get $ip)))                                   ;; n_args
            (local.set $ip (i32.add (local.get $ip) (i32.const 1)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))                                        ;; target
            (if (i32.or (i32.gt_u (global.get $csp) (global.get $CALL_LIMIT)) (i32.gt_u (local.get $sp) (global.get $STACK_LIMIT)))
              (then
                (call $too_deep)
                (local.set $ip (global.get $task_ip))
                (local.set $sp (global.get $task_sp))
                (br $dispatch)))
            (local.set $b (local.get $n))
            (i32.store (global.get $csp) (local.get $ip))                                    ;; ret_ip
            (i32.store (i32.add (global.get $csp) (i32.const 4)) (global.get $fp))           ;; saved_fp
            (global.set $fp (global.get $csp))
            (global.set $csp (i32.add (global.get $csp) (i32.const 8)))
            (local.set $addr (i32.sub (local.get $sp) (i32.mul (local.get $b) (i32.const 8))))
            (block $vdone
              (loop $vcopy
                (br_if $vdone (i32.eqz (local.get $b)))
                (i64.store (global.get $csp) (i64.load (local.get $addr)))
                (global.set $csp (i32.add (global.get $csp) (i32.const 8)))
                (local.set $addr (i32.add (local.get $addr) (i32.const 8)))
                (local.set $b    (i32.sub (local.get $b)    (i32.const 1)))
                (br $vcopy)
              )
            )
            (local.set $sp (i32.sub (local.get $sp) (i32.mul (local.get $n) (i32.const 8))))
            ;; Milestone 5x: when the callee is a closure handle, append its
            ;; captured values as extra locals right after the arguments and
            ;; jump to the closure's code target instead.
            (if (call $is_closure (local.get $a))
              (then
                (local.set $tmp (i32.load (i32.add (local.get $a) (i32.const 8))))   ;; ncaps
                (local.set $addr (i32.add (local.get $a) (i32.const 12)))
                (block $cdone
                  (loop $ccopy
                    (br_if $cdone (i32.eqz (local.get $tmp)))
                    (i64.store (global.get $csp) (i64.load (local.get $addr)))
                    (global.set $csp (i32.add (global.get $csp) (i32.const 8)))
                    (local.set $addr (i32.add (local.get $addr) (i32.const 8)))
                    (local.set $tmp  (i32.sub (local.get $tmp)  (i32.const 1)))
                    (br $ccopy)
                  )
                )
                (local.set $a (i32.load (i32.add (local.get $a) (i32.const 4))))))
            (local.set $ip (local.get $a))
            (br $dispatch)))

        ;; --- CLOSURE (0xC5) <u16 target> <u8 ncaps> --- build a closure.
        ;; Pops ncaps values (pushed left→right) and copies them into a heap
        ;; object [MAGIC | target | ncaps | caps…]; pushes the object address.
        ;; CLOSURE_FAR (0xC7) <i32 target> <u8 ncaps> is the same for a body past 64 KiB.
        (if (i32.or (i32.eq (local.get $op) (i32.const 0xC5)) (i32.eq (local.get $op) (i32.const 0xC7)))
          (then
            (local.set $a (i32.load16_u (i32.add (global.get $CODE_BASE) (local.get $ip))))  ;; target
            (if (i32.eq (local.get $op) (i32.const 0xC7))
              (then
                (local.set $a (i32.load (i32.add (global.get $CODE_BASE) (local.get $ip))))
                (local.set $ip (i32.add (local.get $ip) (i32.const 2)))))
            (local.set $n (call $read_u8 (i32.add (local.get $ip) (i32.const 2))))           ;; ncaps
            (local.set $ip (i32.add (local.get $ip) (i32.const 3)))
            (local.set $tmp (call $alloc (i32.add (i32.const 12) (i32.mul (local.get $n) (i32.const 8)))))
            (i32.store (local.get $tmp) (global.get $CLOS_MAGIC))
            (i32.store (i32.add (local.get $tmp) (i32.const 4)) (local.get $a))
            (i32.store (i32.add (local.get $tmp) (i32.const 8)) (local.get $n))
            (local.set $addr (i32.sub (local.get $sp) (i32.mul (local.get $n) (i32.const 8))))
            (local.set $sp (local.get $addr))
            (local.set $b (i32.add (local.get $tmp) (i32.const 12)))
            (block $kdone
              (loop $kcopy
                (br_if $kdone (i32.eqz (local.get $n)))
                (i64.store (local.get $b) (i64.load (local.get $addr)))
                (local.set $b    (i32.add (local.get $b)    (i32.const 8)))
                (local.set $addr (i32.add (local.get $addr) (i32.const 8)))
                (local.set $n    (i32.sub (local.get $n)    (i32.const 1)))
                (br $kcopy)
              )
            )
            (i64.store (local.get $sp) (i64.extend_i32_s (local.get $tmp)))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- TASK (0xC6) --- pop value, pop op, push a result
        (if (i32.eq (local.get $op) (i32.const 0xC6))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 16)))
            (local.set $n (i32.load (local.get $sp)))
            (local.set $a (i32.load offset=8 (local.get $sp)))
            (local.set $lb (i64.load offset=8 (local.get $sp)))
            (local.set $la (i64.const 0))
            (local.set $tmp (call $task_now))
            (if (i32.eq (local.get $n) (i32.const 0))
              (then (call $task_start (local.get $a)) (local.set $la (i64.const 1))))
            (if (i32.eq (local.get $n) (i32.const 6)) (then (local.set $la (i64.load offset=40 (local.get $tmp)))))
            (if (i32.eq (local.get $n) (i32.const 7)) (then (i64.store offset=40 (local.get $tmp) (local.get $lb))))
            (if (i32.eq (local.get $n) (i32.const 8)) (then (local.set $la (i64.const 1))))
            (i64.store (local.get $sp) (local.get $la))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (local.set $addr (i32.load (local.get $tmp)))                 ;; whose turn is next
            (if (i32.and (i32.ne (local.get $addr) (local.get $tmp))
                         (i32.or (i32.eq (local.get $n) (i32.const 1)) (i32.eq (local.get $n) (i32.const 2))))
              (then
                (if (i32.eq (local.get $n) (i32.const 1))
                  (then (call $task_save (local.get $ip) (local.get $sp)))
                  (else
                    (local.set $b (i32.load offset=4 (local.get $tmp)))
                    (i32.store (local.get $b) (local.get $addr))
                    (i32.store offset=4 (local.get $addr) (local.get $b))))
                (call $task_load (local.get $addr))
                (local.set $ip (global.get $task_ip))
                (local.set $sp (global.get $task_sp))))
            (br $dispatch)))

        ;; unknown opcode → halt


        (br $exit)

      )
    )
    (local.get $sp)
  )
)
