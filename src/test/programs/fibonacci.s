# RISC-V Assembly Test: Fibonacci Sequence
# Computes fib(n) iteratively
# Expected result: fib(10) = 55 in x3

    .text
    .globl _start

_start:
    # Initialize
    li x1, 1                  # a = 1 (fib(1))
    li x2, 1                  # b = 1 (fib(2))
    li x4, 10                 # n = 10 (compute fib(10))
    li x5, 2                  # i = 2 (start counter)

fib_loop:
    bge x5, x4, fib_done      # if i >= n, done

    add x3, x1, x2            # c = a + b
    mv x1, x2                 # a = b
    mv x2, x3                 # b = c
    addi x5, x5, 1            # i++
    j fib_loop

fib_done:
    # x3 now contains fib(10) = 55
    ebreak


    .data
    .align 4
result:
    .dword 0                  # Storage for result
