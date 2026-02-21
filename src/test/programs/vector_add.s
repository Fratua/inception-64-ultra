# RISC-V Assembly Test: Vector Operations
# Basic RVV (RISC-V Vector) addition
# Note: This requires vector extension support

    .text
    .globl _start

_start:
    # Load array addresses
    la x10, vec_a             # x10 = address of vector A
    la x11, vec_b             # x11 = address of vector B
    la x12, vec_c             # x12 = address of result vector C
    li x13, 8                 # x13 = number of elements

    # Configure vector unit
    # vsetvli sets vector length based on available hardware
    # For 64-bit elements (SEW=64), LMUL=1
    vsetvli x14, x13, e64, m1, ta, ma  # x14 = actual VL

    # Load vectors
    vle64.v v0, (x10)         # v0 = vec_a
    vle64.v v1, (x11)         # v1 = vec_b

    # Vector add
    vadd.vv v2, v0, v1        # v2 = v0 + v1

    # Store result
    vse64.v v2, (x12)         # vec_c = v2

    # Scalar fallback for verification
    # Sum all elements of result
    li x20, 0                 # accumulator
    mv x21, x12               # pointer to result
    mv x22, x13               # count

sum_loop:
    beqz x22, sum_done
    ld x23, 0(x21)
    add x20, x20, x23
    addi x21, x21, 8
    addi x22, x22, -1
    j sum_loop

sum_done:
    # x20 now contains sum of all result elements
    ebreak


    .data
    .align 8
vec_a:
    .dword 1, 2, 3, 4, 5, 6, 7, 8

vec_b:
    .dword 10, 20, 30, 40, 50, 60, 70, 80

vec_c:
    .space 64                 # 8 * 8 bytes for result
