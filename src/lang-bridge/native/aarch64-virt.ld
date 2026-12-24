/* Default memory map for sdev bare-metal AArch64 programs: QEMU `virt` board.
 *
 *   RAM     0x40000000  (QEMU loads the ELF here with -kernel)
 *   PL011   0x09000000  serial port used by `say`
 *   GICv2   0x08000000  distributor, 0x08010000 CPU interface (interrupts)
 *
 * Copy this file and pass it with `--linker-script` to target another board:
 * keep the symbols below (__stack_top, __bss_start, __bss_end, __uart_base,
 * __gicd_base, __gicc_base, __semihost, __mmu, __ram_start, __ram_end) and
 * change the addresses. */

ENTRY(_start)

PROVIDE(__uart_base = 0x09000000);
PROVIDE(__gicd_base = 0x08000000);
PROVIDE(__gicc_base = 0x08010000);
PROVIDE(__semihost = 1);
PROVIDE(__mmu = 1);           /* 0: leave the MMU and caches off */

MEMORY
{
  RAM (rwx) : ORIGIN = 0x40000000, LENGTH = 128M
}

/* The runtime maps the 1 GiB blocks that hold RAM as cached memory and the
 * rest as device memory, so keep RAM and devices in different blocks. */
PROVIDE(__ram_start = ORIGIN(RAM));
PROVIDE(__ram_end = ORIGIN(RAM) + LENGTH(RAM));

SECTIONS
{
  .text : {
    KEEP(*(.text.boot))
    *(.text .text.*)
  } > RAM

  .rodata : ALIGN(8) { *(.rodata .rodata.*) } > RAM
  .data   : ALIGN(8) { *(.data .data.*) } > RAM

  .bss (NOLOAD) : ALIGN(16) {
    __bss_start = .;
    *(.bss .bss.* COMMON)
    . = ALIGN(16);
    __bss_end = .;
  } > RAM

  . = ALIGN(16);
  . = . + 64K;
  __stack_top = .;

  /* Text and lists are allocated from here to the end of RAM. */
  __heap_start = ALIGN(16);
  __heap_end = __ram_end;

  /DISCARD/ : { *(.comment) *(.note*) }
}
