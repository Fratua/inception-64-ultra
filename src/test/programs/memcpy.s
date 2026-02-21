# RISC-V Assembly Test: Memory Operations
# Tests load/store with various sizes
# Copies data between memory locations

    .text
    .globl _start

_start:
    # Load data addresses
    la x10, src_data          # x10 = address of source
    la x11, dst_data          # x11 = address of destination
    li x12, 8                 # x12 = number of bytes to copy

    # Test 64-bit load/store
    ld x13, 0(x10)            # Load doubleword from source
    sd x13, 0(x11)            # Store doubleword to destination

    # Test 32-bit load/store
    lw x14, 0(x10)            # Load word from source
    sw x14, 8(x11)            # Store word to destination

    # Test 16-bit load/store
    lh x15, 0(x10)            # Load halfword (signed)
    sh x15, 12(x11)           # Store halfword

    # Test 8-bit load/store
    lb x16, 0(x10)            # Load byte (signed)
    sb x16, 14(x11)           # Store byte

    # Test unsigned loads
    lbu x17, 0(x10)           # Load byte unsigned
    lhu x18, 0(x10)           # Load halfword unsigned
    lwu x19, 0(x10)           # Load word unsigned

    # Byte copy loop
    mv x20, x10               # src pointer
    addi x21, x11, 16         # dst pointer (after previous stores)
    li x22, 8                 # count

copy_loop:
    beqz x22, copy_done
    lb x23, 0(x20)            # Load byte
    sb x23, 0(x21)            # Store byte
    addi x20, x20, 1          # src++
    addi x21, x21, 1          # dst++
    addi x22, x22, -1         # count--
    j copy_loop

copy_done:
    # Verify copy by reading back
    la x24, dst_data
    ld x25, 0(x24)            # Should equal src_data

    ebreak


    .data
    .align 8
src_data:
    .dword 0x123456789ABCDEF0
    .dword 0xFEDCBA9876543210

dst_data:
    .space 32                 # 32 bytes of zero-initialized space
