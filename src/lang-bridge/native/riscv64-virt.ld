/* Default memory map for sdev bare-metal RISC-V (RV64) programs: QEMU `virt`
 * board, machine mode, no firmware (qemu-system-riscv64 -M virt -bios none).
 *
 *   RAM          0x80000000  (QEMU loads the ELF here with -kernel)
 *   16550 UART   0x10000000  serial port used by `say`
 *   SiFive test  0x00100000  writing to it ends the emulation (exit codes)
 *   CLINT        0x02000000  timer (mtime/mtimecmp) and software interrupts
 *   PLIC         0x0c000000  device interrupts (the UART is source 10)
 *   timer        10 MHz      rdtime / timer_now() counts per second
 *
 * Copy this file and pass it with `--linker-script` to target another board:
 * keep the symbols below (__stack_top, __bss_start, __bss_end, __heap_start,
 * __heap_end, __uart_base, __test_base, __clint_base, __plic_base,
 * __semihost, __timer_freq) and change the values. */

ENTRY(_start)

PROVIDE(__uart_base = 0x10000000);
PROVIDE(__test_base = 0x00100000);
PROVIDE(__clint_base = 0x02000000);
PROVIDE(__plic_base = 0x0c000000);
PROVIDE(__semihost = 1);      /* 0: sdev_halt sleeps instead of ending the emulation */
PROVIDE(__timer_freq = 10000000);

MEMORY
{
  RAM (rwx) : ORIGIN = 0x80000000, LENGTH = 128M
}

PROVIDE(__ram_start = ORIGIN(RAM));
PROVIDE(__ram_end = ORIGIN(RAM) + LENGTH(RAM));

SECTIONS
{
  .text : {
    KEEP(*(.text.boot))
    *(.text .text.*)
  } > RAM

  .rodata : ALIGN(8) { *(.rodata .rodata.* .srodata .srodata.*) } > RAM
  .data   : ALIGN(8) { *(.data .data.* .sdata .sdata.*) } > RAM

  .bss (NOLOAD) : ALIGN(16) {
    __bss_start = .;
    *(.bss .bss.* .sbss .sbss.* COMMON)
    . = ALIGN(16);
    __bss_end = .;
  } > RAM

  . = ALIGN(16);
  . = . + 64K;
  __stack_top = .;

  /* Text and lists are allocated from here to the end of RAM. */
  __heap_start = ALIGN(16);
  __heap_end = __ram_end;

  /DISCARD/ : { *(.comment) *(.note*) *(.riscv.attributes) }
}
