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
;; Values are 64-bit cells (Milestone 8). An integer is a signed 64-bit
;; number; a string handle, list, tome, float box or closure is an address,
;; stored sign-extended in a cell. Memory is little-endian, so the low 32
;; bits of a cell — all an address needs — are an i32.load of the cell.
;;
;; Memory layout (linear memory, 512 pages = 32 MiB — widened in Milestone 6c):
;;   0x00000..0x0FFFF  string pool  (utf-8 blobs, length-prefixed u32; 64 KiB)
;;   0x10000..0x107FF  global variable slots (256 slots × 8 bytes)
;;   0x10800..0x10FFF  float-to-text scratch (F2S)
;;   0x13000..0x13FFF  error-handler stack
;;   0x1C000..0xFFFFF  bytecode program (u8 stream, up to 912 KiB; CALL's
;;                     u16 target reaches 64 KiB, so compilers call functions
;;                     beyond it with PUSH_I32 + CALLV)
;;   0x100000..0x13FFFF operand stack (64-bit cells; sp grows up; 256 KiB)
;;   0x140000..0x1FFFFF call stack (frames of ret_ip, saved_fp, then 64-bit
;;                     locals; 768 KiB)
;;   0x200000..        bump-pointer heap (lists, dynamic strings; grows on demand).
;;
;; Heap objects: a list is [len u32 | cells…] with 8-byte cells from offset 4;
;; a tome's entries are 16-byte (key, value) pairs; a closure's captures are
;; 8-byte cells from offset 12; strings are [len u32 | utf-8 bytes].
;;   The heap is a bump allocator with no reclamation, so self-hosting the
;;   full codegen (which churns string temporaries) needs the wide arena.
;;
;; Opcodes (single byte, may be followed by inline operands):
;;   0x01 PUSH_I32 <i32 LE>         push signed 32-bit constant (sign-extended)
;;   0x06 PUSH_I64 <i64 LE>         push signed 64-bit constant (Milestone 8)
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
;;   ; --- Milestone 7: file I/O + networking (host-mediated) ---
;;   0xB0 READFILE                  pop path handle; push content handle (0 on error)
;;   0xB1 WRITEFILE                 pop data, pop path; push i32 status (0 ok, -1 err)
;;   0xB2 HTTPGET                   pop url handle; push response body handle (0 err)
;;   ; --- Milestone 5q: float bit inspection (self-hosted codegen needs it) ---
;;   0xB4 FBYTE                     pop idx (0..7), pop float; push IEEE-754 LE byte
;;   ; --- floats, round two ---
;;   0xB9 FLE   0xBA FGE                (result is i32 boolean; false when either is NaN)
;;   0xBB F2S                       pop float; push its text as JavaScript writes it
;;   ; --- Milestone 5v: error handling + string→float ---
;;   0xC0 TRY <i16 rel>             push handler record [handler_ip, sp, fp, csp]
;;   0xC1 ENDTRY                    pop the newest handler record
;;   0xC2 THROW                     pop message handle; unwind to handler (or halt)
;;   0xC3 S2F                       pop string handle; push boxed f64 (`num`)
;;   0xC4 CALLV <u8 n_args>        pop callee (code offset OR closure) and call it
;;   ; --- Milestone 5x: closures (lambdas that capture by value) ---
;;   0xC5 CLOSURE <u16 target> <u8 ncaps>
;;                                 pop ncaps captured values (left→right in
;;                                 memory), allocate [MAGIC|target|ncaps|caps…]
;;                                 on the heap, push its address. CALLV copies
;;                                 the captures into locals[n_args…] so the
;;                                 body reads them as ordinary local slots.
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
  (memory (export "memory") 512)  ;; grows on demand in $alloc


  ;; ---- constants ---------------------------------------------------------
  ;; Milestone 5n: pool widened from 8 KiB to 64 KiB so the self-hosted
  ;; driver can embed codegen.sdev (~21 KiB) as a `set src to "..."`
  ;; literal without overflowing. u16 PUSH_STR offsets still fit
  ;; (max 0xFFFF), and everything downstream is bumped in lockstep.
  (global $VAR_BASE   i32 (i32.const 0x10000))
  (global $STACK_BASE i32 (i32.const 0x100000))
  (global $CALL_BASE  i32 (i32.const 0x140000))
  (global $CODE_BASE  i32 (i32.const 0x1C000))
  (global $HEAP_BASE  i32 (i32.const 0x200000))

  ;; ---- call-frame registers ---------------------------------------------
  (global $fp  (mut i32) (i32.const 0x140000))  ;; current frame base
  (global $csp (mut i32) (i32.const 0x140000))  ;; call-stack tip
  (global $hp  (mut i32) (i32.const 0x200000))  ;; heap bump pointer

  ;; ---- Milestone 5v: error handling -------------------------------------
  ;; A handler stack of 16-byte records [handler_ip | sp | fp | csp] lives in
  ;; the gap after the float-to-text scratch (0x10800..0x10FFF) and before the
  ;; operand stack. TRY pushes a record, ENDTRY pops one, THROW unwinds to
  ;; the newest record — restoring the operand stack, frame pointer and
  ;; call-stack tip so a throw from inside nested calls lands cleanly.
  (global $HANDLER_BASE i32 (i32.const 0x13000))
  (global $hsp (mut i32) (i32.const 0x13000))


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
  (func $alloc (param $n i32) (result i32) (local $ret i32) (local $need i32)
    (local.set $ret (global.get $hp))
    ;; round n up to multiple of 4
    (local.set $need
      (i32.add (global.get $hp)
               (i32.and (i32.add (local.get $n) (i32.const 3))
                        (i32.const -4))))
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
    (local.set $p (call $alloc (i32.const 8)))
    (f64.store (local.get $p) (local.get $x))
    (local.get $p))

  ;; ---- Milestone 5t: tomes (string-keyed dictionaries) -------------------
  ;; A tome is a 12-byte header [count | cap | entriesPtr]. The entries block
  ;; holds `cap` (keyPtr, value) i32 pairs; keys are string blobs [len|bytes].
  ;; Lookup is a linear scan with byte-wise key comparison — small, obvious
  ;; and enough for the compiler-sized tomes the language uses today.

  ;; Byte-wise string blob equality.
  (func $streq (param $a i32) (param $b i32) (result i32) (local $n i32)
    ;; NB: address 0 is a legal string handle (the pool starts at offset 0),
    ;; so a zero pointer must NOT be treated as "no string".
    (if (i32.eq (local.get $a) (local.get $b)) (then (return (i32.const 1))))
    (local.set $n (i32.load (local.get $a)))
    (if (i32.ne (local.get $n) (i32.load (local.get $b)))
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
    (i32.eq (i32.load (local.get $p)) (global.get $TOME_MAGIC)))

  (func $tnew (param $cap i32) (result i32) (local $t i32)
    (if (i32.lt_s (local.get $cap) (i32.const 4))
      (then (local.set $cap (i32.const 4))))
    (local.set $t (call $alloc (i32.const 16)))
    (i32.store          (local.get $t) (global.get $TOME_MAGIC))
    (i32.store offset=4 (local.get $t) (i32.const 0))
    (i32.store offset=8 (local.get $t) (local.get $cap))
    ;; entries: cap × 16-byte pairs (key handle cell, value cell)
    (i32.store offset=12 (local.get $t)
      (call $alloc (i32.mul (local.get $cap) (i32.const 16))))
    (local.get $t))

  ;; Index of key in tome, or -1.
  (func $tfind (param $t i32) (param $k i32) (result i32)
    (local $i i32) (local $n i32) (local $e i32)
    (local.set $n (i32.load offset=4 (local.get $t)))
    (local.set $e (i32.load offset=12 (local.get $t)))
    (local.set $i (i32.const 0))
    (block $done (loop $scan
      (br_if $done (i32.ge_s (local.get $i) (local.get $n)))
      (if (call $streq
            (i32.load (i32.add (local.get $e) (i32.mul (local.get $i) (i32.const 16))))
            (local.get $k))
        (then (return (local.get $i))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $scan)))
    (i32.const -1))

  (func $tset (param $t i32) (param $k i32) (param $v i64)
    (local $i i32) (local $n i32) (local $cap i32)
    (local $e i32) (local $ne i32)
    (local.set $i (call $tfind (local.get $t) (local.get $k)))
    (if (i32.ge_s (local.get $i) (i32.const 0))
      (then
        (i64.store offset=8
          (i32.add (i32.load offset=12 (local.get $t))
                   (i32.mul (local.get $i) (i32.const 16)))
          (local.get $v))
        (return)))
    (local.set $n   (i32.load offset=4 (local.get $t)))
    (local.set $cap (i32.load offset=8 (local.get $t)))
    (if (i32.ge_s (local.get $n) (local.get $cap))
      (then
        ;; grow: fresh entries block of double the capacity, copy pairs over
        (local.set $e  (i32.load offset=12 (local.get $t)))
        (local.set $ne (call $alloc (i32.mul (local.get $cap) (i32.const 32))))
        (memory.copy (local.get $ne) (local.get $e) (i32.mul (local.get $n) (i32.const 16)))
        (i32.store offset=8  (local.get $t) (i32.mul (local.get $cap) (i32.const 2)))
        (i32.store offset=12 (local.get $t) (local.get $ne))))
    (local.set $e (i32.add (i32.load offset=12 (local.get $t)) (i32.mul (local.get $n) (i32.const 16))))
    (i64.store          (local.get $e) (i64.extend_i32_s (local.get $k)))
    (i64.store offset=8 (local.get $e) (local.get $v))
    (i32.store offset=4 (local.get $t) (i32.add (local.get $n) (i32.const 1))))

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

  ;; ASCII case fold. up=1 → upper, up=0 → lower.
  (func $case_fold (param $s i32) (param $up i32) (result i32)
    (local $n i32) (local $dst i32) (local $i i32) (local $c i32)
    (local.set $n (i32.load (local.get $s)))
    (local.set $dst (call $alloc (i32.add (local.get $n) (i32.const 4))))
    (i32.store (local.get $dst) (local.get $n))
    (local.set $i (i32.const 0))
    (block $done (loop $cp
      (br_if $done (i32.ge_s (local.get $i) (local.get $n)))
      (local.set $c (i32.load8_u
        (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i)))))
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
      (br $cp)))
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
    (local.set $n (i32.load (local.get $list)))
    (local.set $total (i32.const 0))
    (local.set $i (i32.const 0))
    (block $d (loop $l
      (br_if $d (i32.ge_s (local.get $i) (local.get $n)))
      (local.set $total (i32.add (local.get $total)
        (i32.load (i32.load (i32.add (local.get $list)
          (i32.add (i32.const 4) (i32.mul (local.get $i) (i32.const 8))))))))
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
      (local.set $src (i32.load (i32.add (local.get $list)
        (i32.add (i32.const 4) (i32.mul (local.get $i) (i32.const 8))))))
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

  ;; ---- float → text (F2S) -------------------------------------------------
  ;; JavaScript's Number::toString: the shortest digits that read back as the
  ;; same double, the closest such, ties to even (Burger & Dybvig's
  ;; free-format algorithm, exact over bignums). The same algorithm as the
  ;; bare-metal runtime-float.sdev, so every runtime writes floats alike.
  ;;
  ;; Scratch at 0x10800..0x10FFF (between the global slots and the handler
  ;; stack): five bignums r, s, m+, m-, t of 200 bytes each — [limb count]
  ;; then up to 48 32-bit limbs, least significant first — then the digits
  ;; (0x10C00) and the text being built (0x10C40, [length][bytes]).
  (global $FS_R  i32 (i32.const 0x10800))
  (global $FS_S  i32 (i32.const 0x108C8))
  (global $FS_MP i32 (i32.const 0x10990))
  (global $FS_MM i32 (i32.const 0x10A58))
  (global $FS_T  i32 (i32.const 0x10B20))
  (global $FS_DG i32 (i32.const 0x10C00))
  (global $FS_OUT i32 (i32.const 0x10C40))
  (global $fs_k (mut i32) (i32.const 0))

  (func $bn_limb (param $b i32) (param $i i32) (result i64)
    (i64.extend_i32_u (i32.load (i32.add (i32.add (local.get $b) (i32.const 4))
                                         (i32.shl (local.get $i) (i32.const 2))))))
  (func $bn_put (param $b i32) (param $i i32) (param $v i64)
    (i32.store (i32.add (i32.add (local.get $b) (i32.const 4)) (i32.shl (local.get $i) (i32.const 2)))
               (i32.wrap_i64 (local.get $v))))

  ;; b = v
  (func $bn_set (param $b i32) (param $v i64) (local $n i32)
    (local.set $n (i32.const 0))
    (block $d (loop $l
      (br_if $d (i64.eqz (local.get $v)))
      (call $bn_put (local.get $b) (local.get $n) (local.get $v))
      (local.set $v (i64.shr_u (local.get $v) (i64.const 32)))
      (local.set $n (i32.add (local.get $n) (i32.const 1)))
      (br $l)))
    (i32.store (local.get $b) (local.get $n)))

  ;; d = a
  (func $bn_copy (param $d i32) (param $a i32)
    (memory.copy (local.get $d) (local.get $a)
      (i32.add (i32.const 4) (i32.shl (i32.load (local.get $a)) (i32.const 2)))))

  ;; b = b · m, for 0 < m < 2^31
  (func $bn_mul (param $b i32) (param $m i32) (local $i i32) (local $n i32) (local $c i64) (local $p i64)
    (local.set $n (i32.load (local.get $b)))
    (local.set $c (i64.const 0))
    (local.set $i (i32.const 0))
    (block $d (loop $l
      (br_if $d (i32.ge_u (local.get $i) (local.get $n)))
      (local.set $p (i64.add (i64.mul (call $bn_limb (local.get $b) (local.get $i))
                                      (i64.extend_i32_u (local.get $m)))
                             (local.get $c)))
      (call $bn_put (local.get $b) (local.get $i) (local.get $p))
      (local.set $c (i64.shr_u (local.get $p) (i64.const 32)))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l)))
    (if (i64.ne (local.get $c) (i64.const 0))
      (then
        (call $bn_put (local.get $b) (local.get $n) (local.get $c))
        (i32.store (local.get $b) (i32.add (local.get $n) (i32.const 1))))))

  ;; b = b · 10^k
  (func $bn_pow10 (param $b i32) (param $k i32)
    (block $d (loop $l
      (br_if $d (i32.lt_s (local.get $k) (i32.const 9)))
      (call $bn_mul (local.get $b) (i32.const 1000000000))
      (local.set $k (i32.sub (local.get $k) (i32.const 9)))
      (br $l)))
    (block $d2 (loop $l2
      (br_if $d2 (i32.le_s (local.get $k) (i32.const 0)))
      (call $bn_mul (local.get $b) (i32.const 10))
      (local.set $k (i32.sub (local.get $k) (i32.const 1)))
      (br $l2))))

  ;; b = b · 2^sh. Limbs move from the top down, so none is overwritten
  ;; before it has been read.
  (func $bn_shl (param $b i32) (param $sh i32)
    (local $n i32) (local $w i32) (local $bits i64) (local $i i32) (local $hi i64) (local $lo i64) (local $top i32)
    (local.set $n (i32.load (local.get $b)))
    (if (i32.eqz (local.get $n)) (then (return)))
    (local.set $w (i32.shr_u (local.get $sh) (i32.const 5)))
    (local.set $bits (i64.extend_i32_u (i32.and (local.get $sh) (i32.const 31))))
    (local.set $top (i32.add (local.get $n) (local.get $w)))
    ;; the new top limb (bits shifted out of the old top)
    (if (i64.eqz (local.get $bits))
      (then (local.set $hi (i64.const 0)))
      (else (local.set $hi (i64.shr_u (call $bn_limb (local.get $b) (i32.sub (local.get $n) (i32.const 1)))
                                      (i64.sub (i64.const 32) (local.get $bits))))))
    (call $bn_put (local.get $b) (local.get $top) (local.get $hi))
    (local.set $i (i32.sub (local.get $n) (i32.const 1)))
    (block $d (loop $l
      (br_if $d (i32.lt_s (local.get $i) (i32.const 0)))
      (local.set $lo (i64.shl (call $bn_limb (local.get $b) (local.get $i)) (local.get $bits)))
      (if (i32.and (i32.gt_s (local.get $i) (i32.const 0)) (i64.ne (local.get $bits) (i64.const 0)))
        (then (local.set $lo (i64.or (local.get $lo)
                (i64.shr_u (call $bn_limb (local.get $b) (i32.sub (local.get $i) (i32.const 1)))
                           (i64.sub (i64.const 32) (local.get $bits)))))))
      (call $bn_put (local.get $b) (i32.add (local.get $i) (local.get $w)) (local.get $lo))
      (local.set $i (i32.sub (local.get $i) (i32.const 1)))
      (br $l)))
    (local.set $i (i32.const 0))
    (block $d2 (loop $l2
      (br_if $d2 (i32.ge_u (local.get $i) (local.get $w)))
      (call $bn_put (local.get $b) (local.get $i) (i64.const 0))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l2)))
    (if (i64.eqz (local.get $hi))
      (then (i32.store (local.get $b) (local.get $top)))
      (else (i32.store (local.get $b) (i32.add (local.get $top) (i32.const 1))))))

  ;; -1, 0 or 1 as a < b, a = b, a > b
  (func $bn_cmp (param $a i32) (param $b i32) (result i32) (local $na i32) (local $i i32) (local $x i64) (local $y i64)
    (local.set $na (i32.load (local.get $a)))
    (if (i32.ne (local.get $na) (i32.load (local.get $b)))
      (then (return (select (i32.const 1) (i32.const -1)
                            (i32.gt_u (local.get $na) (i32.load (local.get $b)))))))
    (local.set $i (i32.sub (local.get $na) (i32.const 1)))
    (block $d (loop $l
      (br_if $d (i32.lt_s (local.get $i) (i32.const 0)))
      (local.set $x (call $bn_limb (local.get $a) (local.get $i)))
      (local.set $y (call $bn_limb (local.get $b) (local.get $i)))
      (if (i64.ne (local.get $x) (local.get $y))
        (then (return (select (i32.const 1) (i32.const -1) (i64.gt_u (local.get $x) (local.get $y))))))
      (local.set $i (i32.sub (local.get $i) (i32.const 1)))
      (br $l)))
    (i32.const 0))

  ;; a = a - b, for a >= b
  (func $bn_sub (param $a i32) (param $b i32) (local $i i32) (local $n i32) (local $nb i32) (local $br i64) (local $v i64)
    (local.set $n (i32.load (local.get $a)))
    (local.set $nb (i32.load (local.get $b)))
    (local.set $br (i64.const 0))
    (local.set $i (i32.const 0))
    (block $d (loop $l
      (br_if $d (i32.ge_u (local.get $i) (local.get $n)))
      (local.set $v (i64.sub (call $bn_limb (local.get $a) (local.get $i)) (local.get $br)))
      (if (i32.lt_u (local.get $i) (local.get $nb))
        (then (local.set $v (i64.sub (local.get $v) (call $bn_limb (local.get $b) (local.get $i))))))
      (local.set $br (i64.shr_u (local.get $v) (i64.const 63)))
      (call $bn_put (local.get $a) (local.get $i) (local.get $v))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l)))
    (block $d2 (loop $l2
      (br_if $d2 (i32.eqz (local.get $n)))
      (br_if $d2 (i64.ne (call $bn_limb (local.get $a) (i32.sub (local.get $n) (i32.const 1))) (i64.const 0)))
      (local.set $n (i32.sub (local.get $n) (i32.const 1)))
      (br $l2)))
    (i32.store (local.get $a) (local.get $n)))

  ;; d = a + b (d is neither a nor b)
  (func $bn_add (param $d i32) (param $a i32) (param $b i32) (local $i i32) (local $n i32) (local $c i64) (local $v i64)
    (local.set $n (i32.load (local.get $a)))
    (if (i32.gt_u (i32.load (local.get $b)) (local.get $n)) (then (local.set $n (i32.load (local.get $b)))))
    (local.set $c (i64.const 0))
    (local.set $i (i32.const 0))
    (block $dn (loop $l
      (br_if $dn (i32.ge_u (local.get $i) (local.get $n)))
      (local.set $v (local.get $c))
      (if (i32.lt_u (local.get $i) (i32.load (local.get $a)))
        (then (local.set $v (i64.add (local.get $v) (call $bn_limb (local.get $a) (local.get $i))))))
      (if (i32.lt_u (local.get $i) (i32.load (local.get $b)))
        (then (local.set $v (i64.add (local.get $v) (call $bn_limb (local.get $b) (local.get $i))))))
      (call $bn_put (local.get $d) (local.get $i) (local.get $v))
      (local.set $c (i64.shr_u (local.get $v) (i64.const 32)))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l)))
    (if (i64.ne (local.get $c) (i64.const 0))
      (then
        (call $bn_put (local.get $d) (local.get $n) (local.get $c))
        (local.set $n (i32.add (local.get $n) (i32.const 1)))))
    (i32.store (local.get $d) (local.get $n)))

  ;; The digits of a positive, finite, non-zero double (bits `mag`) as bytes
  ;; at $FS_DG; returns how many and leaves k (value = 0.DIGITS · 10^k) in $fs_k.
  (func $fp_digits (param $mag i64) (result i32)
    (local $eb i32) (local $f i64) (local $e i32) (local $even i32) (local $low i32)
    (local $len i32) (local $x i64) (local $k i32) (local $c i32) (local $count i32)
    (local $d i32) (local $lo i32) (local $hi i32) (local $le i32) (local $he i32)
    (local.set $eb (i32.wrap_i64 (i64.and (i64.shr_u (local.get $mag) (i64.const 52)) (i64.const 0x7ff))))
    (local.set $f (i64.and (local.get $mag) (i64.const 0xfffffffffffff)))
    (local.set $e (i32.const -1074))
    (if (i32.gt_s (local.get $eb) (i32.const 0))
      (then
        (local.set $f (i64.add (local.get $f) (i64.const 0x10000000000000)))
        (local.set $e (i32.sub (local.get $eb) (i32.const 1075)))))
    ;; round-trip boundaries count as inside when the mantissa is even
    (local.set $even (i32.sub (i32.const 1) (i32.wrap_i64 (i64.and (local.get $f) (i64.const 1)))))
    ;; the first double of a binade has a nearer neighbour below
    (local.set $low (i32.and (i64.eq (local.get $f) (i64.const 0x10000000000000))
                             (i32.gt_s (local.get $eb) (i32.const 1))))
    ;; value = r / s, its neighbours (r ± m) / s, all doubled to stay whole
    (call $bn_set (global.get $FS_R) (local.get $f))
    (call $bn_set (global.get $FS_MM) (i64.const 1))
    (call $bn_set (global.get $FS_MP) (i64.extend_i32_u (i32.add (i32.const 1) (local.get $low))))
    (if (i32.ge_s (local.get $e) (i32.const 0))
      (then
        (call $bn_shl (global.get $FS_R) (i32.add (i32.add (local.get $e) (i32.const 1)) (local.get $low)))
        (call $bn_set (global.get $FS_S) (i64.extend_i32_u (i32.add (i32.const 2) (i32.shl (local.get $low) (i32.const 1)))))
        (call $bn_shl (global.get $FS_MM) (local.get $e))
        (call $bn_shl (global.get $FS_MP) (local.get $e)))
      (else
        (call $bn_shl (global.get $FS_R) (i32.add (i32.const 1) (local.get $low)))
        (call $bn_set (global.get $FS_S) (i64.const 1))
        (call $bn_shl (global.get $FS_S) (i32.add (i32.sub (i32.const 1) (local.get $e)) (local.get $low)))))
    ;; k: the first power of ten above the value, estimated low by at most one
    (local.set $len (i32.sub (i32.const 64) (i32.wrap_i64 (i64.clz (local.get $f)))))
    (local.set $k (i32.trunc_f64_s (f64.ceil
      (f64.sub (f64.mul (f64.convert_i32_s (i32.sub (i32.add (local.get $e) (local.get $len)) (i32.const 1)))
                        (f64.const 0.30102999566398114))
               (f64.const 0.0000000001)))))
    (if (i32.ge_s (local.get $k) (i32.const 0))
      (then (call $bn_pow10 (global.get $FS_S) (local.get $k)))
      (else
        (call $bn_pow10 (global.get $FS_R) (i32.sub (i32.const 0) (local.get $k)))
        (call $bn_pow10 (global.get $FS_MP) (i32.sub (i32.const 0) (local.get $k)))
        (call $bn_pow10 (global.get $FS_MM) (i32.sub (i32.const 0) (local.get $k)))))
    (call $bn_add (global.get $FS_T) (global.get $FS_R) (global.get $FS_MP))
    (local.set $c (call $bn_cmp (global.get $FS_T) (global.get $FS_S)))
    (if (i32.or (i32.gt_s (local.get $c) (i32.const 0))
                (i32.and (i32.eqz (local.get $c)) (local.get $even)))
      (then
        (local.set $k (i32.add (local.get $k) (i32.const 1)))
        (call $bn_mul (global.get $FS_S) (i32.const 10))))
    (global.set $fs_k (local.get $k))
    (local.set $count (i32.const 0))
    (loop $digit
      (call $bn_mul (global.get $FS_R) (i32.const 10))
      (call $bn_mul (global.get $FS_MP) (i32.const 10))
      (call $bn_mul (global.get $FS_MM) (i32.const 10))
      (local.set $d (i32.const 0))
      (block $dd (loop $ld
        (br_if $dd (i32.lt_s (call $bn_cmp (global.get $FS_R) (global.get $FS_S)) (i32.const 0)))
        (call $bn_sub (global.get $FS_R) (global.get $FS_S))
        (local.set $d (i32.add (local.get $d) (i32.const 1)))
        (br $ld)))
      (local.set $lo (call $bn_cmp (global.get $FS_R) (global.get $FS_MM)))
      (local.set $le (i32.or (i32.lt_s (local.get $lo) (i32.const 0))
                             (i32.and (i32.eqz (local.get $lo)) (local.get $even))))
      (call $bn_add (global.get $FS_T) (global.get $FS_R) (global.get $FS_MP))
      (local.set $hi (call $bn_cmp (global.get $FS_T) (global.get $FS_S)))
      (local.set $he (i32.or (i32.gt_s (local.get $hi) (i32.const 0))
                             (i32.and (i32.eqz (local.get $hi)) (local.get $even))))
      (if (i32.or (local.get $le) (local.get $he))
        (then
          (if (i32.and (local.get $he) (i32.eqz (local.get $le)))
            (then (local.set $d (i32.add (local.get $d) (i32.const 1)))))
          (if (i32.and (local.get $le) (local.get $he))
            (then
              ;; either last digit reads back: take the closer, ties to even
              (call $bn_copy (global.get $FS_T) (global.get $FS_R))
              (call $bn_mul (global.get $FS_T) (i32.const 2))
              (local.set $c (call $bn_cmp (global.get $FS_T) (global.get $FS_S)))
              (if (i32.or (i32.gt_s (local.get $c) (i32.const 0))
                          (i32.and (i32.eqz (local.get $c)) (i32.and (local.get $d) (i32.const 1))))
                (then (local.set $d (i32.add (local.get $d) (i32.const 1)))))))
          (i32.store8 (i32.add (global.get $FS_DG) (local.get $count)) (i32.add (i32.const 48) (local.get $d)))
          (return (i32.add (local.get $count) (i32.const 1)))))
      (i32.store8 (i32.add (global.get $FS_DG) (local.get $count)) (i32.add (i32.const 48) (local.get $d)))
      (local.set $count (i32.add (local.get $count) (i32.const 1)))
      (br $digit))
    (local.get $count))

  ;; append byte c / the decimal digits of v >= 0 / n zeros to the text at $FS_OUT
  (func $fs_put (param $c i32) (local $n i32)
    (local.set $n (i32.load (global.get $FS_OUT)))
    (i32.store8 (i32.add (i32.add (global.get $FS_OUT) (i32.const 4)) (local.get $n)) (local.get $c))
    (i32.store (global.get $FS_OUT) (i32.add (local.get $n) (i32.const 1))))
  (func $fs_put_int (param $v i64)
    (if (i64.ge_u (local.get $v) (i64.const 10))
      (then (call $fs_put_int (i64.div_u (local.get $v) (i64.const 10)))))
    (call $fs_put (i32.add (i32.const 48) (i32.wrap_i64 (i64.rem_u (local.get $v) (i64.const 10))))))
  (func $fs_put_zeros (param $n i32)
    (block $d (loop $l
      (br_if $d (i32.le_s (local.get $n) (i32.const 0)))
      (call $fs_put (i32.const 48))
      (local.set $n (i32.sub (local.get $n) (i32.const 1)))
      (br $l))))
  (func $fs_put_digits (param $from i32) (param $to i32) (param $dot i32)
    (block $d (loop $l
      (br_if $d (i32.ge_s (local.get $from) (local.get $to)))
      (if (i32.eq (local.get $from) (local.get $dot)) (then (call $fs_put (i32.const 46))))
      (call $fs_put (i32.load8_u (i32.add (global.get $FS_DG) (local.get $from))))
      (local.set $from (i32.add (local.get $from) (i32.const 1)))
      (br $l))))

  ;; the text of x, as a fresh string blob [len|bytes]
  (func $f2s (param $x f64) (result i32)
    (local $bits i64) (local $mag i64) (local $v f64) (local $count i32) (local $n i32) (local $p i32) (local $e i32)
    (i32.store (global.get $FS_OUT) (i32.const 0))
    (local.set $bits (i64.reinterpret_f64 (local.get $x)))
    (local.set $mag (i64.and (local.get $bits) (i64.const 0x7fffffffffffffff)))
    (block $done
      (if (f64.ne (local.get $x) (local.get $x))
        (then (call $fs_put (i32.const 78)) (call $fs_put (i32.const 97)) (call $fs_put (i32.const 78))
              (br $done)))
      (if (i64.ne (local.get $mag) (local.get $bits))
        (then (if (i64.ne (local.get $mag) (i64.const 0)) (then (call $fs_put (i32.const 45))))))
      (if (i64.eq (local.get $mag) (i64.const 0x7ff0000000000000))
        (then
          ;; "Infinity"
          (call $fs_put (i32.const 73)) (call $fs_put (i32.const 110)) (call $fs_put (i32.const 102))
          (call $fs_put (i32.const 105)) (call $fs_put (i32.const 110)) (call $fs_put (i32.const 105))
          (call $fs_put (i32.const 116)) (call $fs_put (i32.const 121))
          (br $done)))
      (local.set $v (f64.abs (local.get $x)))
      ;; whole numbers below 2^53 are their integer digits (0 included)
      (if (f64.lt (local.get $v) (f64.const 9007199254740992))
        (then
          (if (f64.eq (f64.trunc (local.get $v)) (local.get $v))
            (then (call $fs_put_int (i64.trunc_f64_u (local.get $v))) (br $done)))))
      (local.set $count (call $fp_digits (local.get $mag)))
      (local.set $n (global.get $fs_k))
      (if (i32.and (i32.le_s (local.get $count) (local.get $n)) (i32.le_s (local.get $n) (i32.const 21)))
        (then
          (call $fs_put_digits (i32.const 0) (local.get $count) (i32.const -1))
          (call $fs_put_zeros (i32.sub (local.get $n) (local.get $count)))
          (br $done)))
      (if (i32.and (i32.gt_s (local.get $n) (i32.const 0)) (i32.le_s (local.get $n) (i32.const 21)))
        (then (call $fs_put_digits (i32.const 0) (local.get $count) (local.get $n)) (br $done)))
      (if (i32.and (i32.gt_s (local.get $n) (i32.const -6)) (i32.le_s (local.get $n) (i32.const 0)))
        (then
          (call $fs_put (i32.const 48)) (call $fs_put (i32.const 46))
          (call $fs_put_zeros (i32.sub (i32.const 0) (local.get $n)))
          (call $fs_put_digits (i32.const 0) (local.get $count) (i32.const -1))
          (br $done)))
      (call $fs_put_digits (i32.const 0) (i32.const 1) (i32.const -1))
      (if (i32.gt_s (local.get $count) (i32.const 1))
        (then (call $fs_put_digits (i32.const 1) (local.get $count) (i32.const 1))))
      (call $fs_put (i32.const 101))
      (local.set $e (i32.sub (local.get $n) (i32.const 1)))
      (if (i32.ge_s (local.get $e) (i32.const 0))
        (then (call $fs_put (i32.const 43)))
        (else (call $fs_put (i32.const 45)) (local.set $e (i32.sub (i32.const 0) (local.get $e)))))
      (call $fs_put_int (i64.extend_i32_u (local.get $e))))
    (local.set $n (i32.load (global.get $FS_OUT)))
    (local.set $p (call $alloc (i32.add (local.get $n) (i32.const 4))))
    (memory.copy (local.get $p) (global.get $FS_OUT) (i32.add (local.get $n) (i32.const 4)))
    (local.get $p))

  ;; ---- Milestone 5v: string → float (`num`) ------------------------------
  ;; Parses [+-]?digits[.digits] — anything else stops the scan and the
  ;; digits seen so far win (so num("abc") is 0.0, matching int("abc") = 0).
  (func $s2f (param $s i32) (result f64)
    (local $n i32) (local $i i32) (local $c i32)
    (local $sign f64) (local $acc f64) (local $scale f64)
    (local.set $n (i32.load (local.get $s)))
    (local.set $i (i32.const 0))
    (local.set $sign (f64.const 1))
    (local.set $acc (f64.const 0))
    (block $d0 (loop $l0
      (br_if $d0 (i32.ge_s (local.get $i) (local.get $n)))
      (br_if $d0 (i32.eqz (call $is_space (i32.load8_u
        (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i)))))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l0)))
    (if (i32.lt_s (local.get $i) (local.get $n))
      (then
        (local.set $c (i32.load8_u (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i)))))
        (if (i32.eq (local.get $c) (i32.const 45))
          (then
            (local.set $sign (f64.const -1))
            (local.set $i (i32.add (local.get $i) (i32.const 1)))))
        (if (i32.eq (local.get $c) (i32.const 43))
          (then (local.set $i (i32.add (local.get $i) (i32.const 1)))))))
    (block $d1 (loop $l1
      (br_if $d1 (i32.ge_s (local.get $i) (local.get $n)))
      (local.set $c (i32.load8_u (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i)))))
      (br_if $d1 (i32.or (i32.lt_u (local.get $c) (i32.const 48))
                         (i32.gt_u (local.get $c) (i32.const 57))))
      (local.set $acc (f64.add (f64.mul (local.get $acc) (f64.const 10))
                               (f64.convert_i32_s (i32.sub (local.get $c) (i32.const 48)))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br $l1)))
    (if (i32.lt_s (local.get $i) (local.get $n))
      (then
        (if (i32.eq (i32.load8_u (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i))))
                    (i32.const 46))
          (then
            (local.set $i (i32.add (local.get $i) (i32.const 1)))
            (local.set $scale (f64.const 0.1))
            (block $d2 (loop $l2
              (br_if $d2 (i32.ge_s (local.get $i) (local.get $n)))
              (local.set $c (i32.load8_u (i32.add (local.get $s) (i32.add (i32.const 4) (local.get $i)))))
              (br_if $d2 (i32.or (i32.lt_u (local.get $c) (i32.const 48))
                                 (i32.gt_u (local.get $c) (i32.const 57))))
              (local.set $acc (f64.add (local.get $acc)
                (f64.mul (local.get $scale)
                         (f64.convert_i32_s (i32.sub (local.get $c) (i32.const 48))))))
              (local.set $scale (f64.mul (local.get $scale) (f64.const 0.1)))
              (local.set $i (i32.add (local.get $i) (i32.const 1)))
              (br $l2)))))))
    (f64.mul (local.get $sign) (local.get $acc)))

  ;; ---- main interpreter loop --------------------------------------------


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
            (i64.store (local.get $sp) (i64.extend_i32_s (i32.load16_u (i32.add (global.get $CODE_BASE) (local.get $ip)))))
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
            (if (i32.eq (local.get $op) (i32.const 0x13)) (then (i64.store (local.get $sp) (i64.div_s (local.get $la) (local.get $lb)))))
            (if (i32.eq (local.get $op) (i32.const 0x14)) (then (i64.store (local.get $sp) (i64.rem_s (local.get $la) (local.get $lb)))))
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
            (local.set $addr (i32.load (local.get $sp)))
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
            (local.set $b (i32.load (local.get $sp)))                ;; idx
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))                ;; arr addr
            ;; Milestone 5t: a tome indexed with LGET behaves as a key read.
            (if (call $is_tome (local.get $a))
              (then
                (local.set $tmp (call $tfind (local.get $a) (local.get $b)))
                (i64.store (local.get $sp) (select
                    (i64.load offset=8
                      (i32.add (i32.load offset=12 (local.get $a))
                               (i32.mul (local.get $tmp) (i32.const 16))))
                    (i64.const 0)
                    (i32.ge_s (local.get $tmp) (i32.const 0))))
                (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
                (br $dispatch)))
            (i64.store (local.get $sp) (i64.load (i32.add (local.get $a)
                (i32.add (i32.const 4) (i32.mul (local.get $b) (i32.const 8))))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- LSET (0x82) --- pop val, pop idx, pop arr, arr[idx]=val
        (if (i32.eq (local.get $op) (i32.const 0x82))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $la (i64.load (local.get $sp)))              ;; val
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))               ;; idx
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))               ;; arr
            ;; Milestone 5t: LSET on a tome is a key write.
            (if (call $is_tome (local.get $a))
              (then
                (call $tset (local.get $a) (local.get $b) (local.get $la))
                (br $dispatch)))
            (i64.store (i32.add (local.get $a)
              (i32.add (i32.const 4) (i32.mul (local.get $b) (i32.const 8))))
              (local.get $la))
            (br $dispatch)))

        ;; --- LEN (0x83) --- pop addr, push u32 at addr
        (if (i32.eq (local.get $op) (i32.const 0x83))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            ;; Milestone 5t: a tome reports its entry count, not its magic.
            (i64.store (local.get $sp) (i64.extend_i32_s (select (i32.load offset=4 (local.get $a))
                      (i32.load (local.get $a))
                      (call $is_tome (local.get $a)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- STREQ (0x90) --- pop b, pop a, push 1 if string bytes match else 0
        (if (i32.eq (local.get $op) (i32.const 0x90))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $streq (local.get $a) (local.get $b))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- STRCAT (0x91) --- pop b, pop a, alloc [len|bytes], push handle
        (if (i32.eq (local.get $op) (i32.const 0x91))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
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
            (i64.store (local.get $sp) (i64.extend_i32_s (i32.load8_u (i32.add (local.get $a)
                (i32.add (i32.const 4) (local.get $b))))))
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
            (local.set $b (i32.load (local.get $sp)))          ;; key
            (local.set $a (i32.load (i32.sub (local.get $sp) (i32.const 8))))
            (call $tset (local.get $a) (local.get $b) (local.get $la))
            (br $dispatch)))

        ;; --- TGET (0x8C) --- pop key, pop tome, push value (0 if absent)
        (if (i32.eq (local.get $op) (i32.const 0x8C))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (local.set $tmp (call $tfind (local.get $a) (local.get $b)))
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
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (i32.ge_s (call $tfind (local.get $a) (local.get $b)) (i32.const 0))))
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
            (local.set $la (i64.load (local.get $sp)))
            ;; $b = negative flag (0 or 1); $la becomes the unsigned magnitude
            (local.set $b (i32.const 0))
            (if (i64.lt_s (local.get $la) (i64.const 0))
              (then
                (local.set $la (i64.sub (i64.const 0) (local.get $la)))
                (local.set $b (i32.const 1))))
            ;; $n = digit count (>=1 even for zero)
            (local.set $n (i32.const 0))
            (local.set $lb (local.get $la))
            (block $dc (loop $lc
              (local.set $n (i32.add (local.get $n) (i32.const 1)))
              (local.set $lb (i64.div_u (local.get $lb) (i64.const 10)))
              (br_if $dc (i64.eqz (local.get $lb)))
              (br $lc)))
            ;; total length = digits + sign
            (local.set $dst (call $alloc
              (i32.add (i32.const 4)
                (i32.add (local.get $n) (local.get $b)))))
            (i32.store (local.get $dst)
              (i32.add (local.get $n) (local.get $b)))
            ;; write digits backward from end
            (local.set $addr (i32.add (local.get $dst)
              (i32.add (i32.const 4)
                (i32.add (local.get $n) (local.get $b)))))
            (local.set $lb (local.get $la))
            (block $dw (loop $lw
              (local.set $addr (i32.sub (local.get $addr) (i32.const 1)))
              (i32.store8 (local.get $addr)
                (i32.add (i32.const 48)
                  (i32.wrap_i64 (i64.rem_u (local.get $lb) (i64.const 10)))))
              (local.set $lb (i64.div_u (local.get $lb) (i64.const 10)))
              (br_if $dw (i64.eqz (local.get $lb)))
              (br $lw)))
            ;; optional minus sign at position 4
            (if (local.get $b)
              (then
                (i32.store8 (i32.add (local.get $dst) (i32.const 4))
                  (i32.const 45))))
            (i64.store (local.get $sp) (i64.extend_i32_s (local.get $dst)))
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

        ;; --- F2S (0xBB) --- pop float addr, push its text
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
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $host_read_file
                (i32.add (local.get $a) (i32.const 4))
                (i32.load (local.get $a)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- WRITEFILE (0xB1) --- pop data, pop path, push status
        (if (i32.eq (local.get $op) (i32.const 0xB1))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $host_write_file
                (i32.add (local.get $a) (i32.const 4)) (i32.load (local.get $a))
                (i32.add (local.get $b) (i32.const 4)) (i32.load (local.get $b)))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- HTTPGET (0xB2) --- pop URL handle, push body handle
        (if (i32.eq (local.get $op) (i32.const 0xB2))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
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
            (i64.store (local.get $sp) (i64.extend_i32_s (call $case_fold (i32.load (local.get $sp)) (i32.const 1))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))
        (if (i32.eq (local.get $op) (i32.const 0x93))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $case_fold (i32.load (local.get $sp)) (i32.const 0))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))
        (if (i32.eq (local.get $op) (i32.const 0x94))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $trim (i32.load (local.get $sp)))))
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
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $substr (local.get $a) (local.get $b) (local.get $n))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- FIND (0x96) --- pop needle, pop hay, push index or -1
        (if (i32.eq (local.get $op) (i32.const 0x96))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $find (local.get $a) (local.get $b))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- SPLIT (0x97) --- pop sep, pop str, push list of strings
        (if (i32.eq (local.get $op) (i32.const 0x97))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $split (local.get $a) (local.get $b))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- JOIN (0x98) --- pop sep, pop list, push string
        (if (i32.eq (local.get $op) (i32.const 0x98))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $join (local.get $a) (local.get $b))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- REPLACE (0x99) --- pop new, pop old, pop str, push string
        (if (i32.eq (local.get $op) (i32.const 0x99))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $n (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $b (i32.load (local.get $sp)))
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $a (i32.load (local.get $sp)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $replace (local.get $a) (local.get $b) (local.get $n))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- S2I (0x9A) --- pop string, push int
        (if (i32.eq (local.get $op) (i32.const 0x9A))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (call $s2i (i32.load (local.get $sp))))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (br $dispatch)))

        ;; --- IABS (0x9B) --- pop int, push |int|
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

        ;; --- THROW (0xC2) --- pop message handle, unwind to the handler
        (if (i32.eq (local.get $op) (i32.const 0xC2))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (local.set $addr (i32.load (local.get $sp)))
            (if (i32.le_u (global.get $hsp) (global.get $HANDLER_BASE))
              (then
                ;; Uncaught: print the message and stop the program.
                (call $say_str
                  (i32.add (local.get $addr) (i32.const 4))
                  (i32.load (local.get $addr)))
                (br $exit)))
            (global.set $hsp (i32.sub (global.get $hsp) (i32.const 16)))
            (local.set $tmp (global.get $hsp))
            (local.set $sp (i32.load (i32.add (local.get $tmp) (i32.const 4))))
            (global.set $fp  (i32.load (i32.add (local.get $tmp) (i32.const 8))))
            (global.set $csp (i32.load (i32.add (local.get $tmp) (i32.const 12))))
            (i64.store (local.get $sp) (i64.extend_i32_s (local.get $addr)))
            (local.set $sp (i32.add (local.get $sp) (i32.const 8)))
            (local.set $ip (i32.load (local.get $tmp)))
            (br $dispatch)))

        ;; --- S2F (0xC3) --- pop string handle, push a float box (`num`)
        (if (i32.eq (local.get $op) (i32.const 0xC3))
          (then
            (local.set $sp (i32.sub (local.get $sp) (i32.const 8)))
            (i64.store (local.get $sp) (i64.extend_i32_s (call $box_f (call $s2f (i32.load (local.get $sp))))))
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
        (if (i32.eq (local.get $op) (i32.const 0xC5))
          (then
            (local.set $a (i32.load16_u (i32.add (global.get $CODE_BASE) (local.get $ip))))  ;; target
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

        ;; unknown opcode → halt


        (br $exit)

      )
    )
    (local.get $sp)
  )
)
