# RISC-V Assembly Test: Basic ALU Operations
# Tests arithmetic and logical operations
# Expected results: x1=42, x2=84, x3=42, x4=21, x5=-42, x6=0xFF00FF00

    .text
    .globl _start

_start:
    # Basic immediate arithmetic
    addi x1, x0, 42          # x1 = 42

    # Register arithmetic
    add x2, x1, x1           # x2 = 84
    sub x3, x2, x1           # x3 = 42

    # Shift operations
    srai x4, x1, 1           # x4 = 21 (arithmetic right shift)
    slli x5, x1, 26          # x5 = 42 << 26
    srli x5, x5, 26          # x5 = (42 << 26) >> 26 = 42

    # Logical operations
    lui x6, 0xFF00F          # x6 = 0xFF00F000
    ori x6, x6, 0xF00        # x6 = 0xFF00FF00

    # Comparison
    slti x7, x1, 50          # x7 = 1 (42 < 50)
    slti x8, x1, 40          # x8 = 0 (42 >= 40)

    # Bitwise
    xori x9, x1, 0xFF        # x9 = 42 ^ 255
    andi x10, x1, 0x0F       # x10 = 42 & 15 = 10

    # Done
    ebreak
