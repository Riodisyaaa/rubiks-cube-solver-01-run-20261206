# Rubik's Cube Solver — make.fun bounty rubiks-cube-solver-01-run-20261206

[![Bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Riodisyaaa/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Riodisyaaa/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A fresh two-phase (Kociemba) Rubik's Cube solver in a single `main.ts`
(Node 22, TypeScript erasable syntax, no dependencies, no network).

## How it works

- **Cubie model** — corners (`cp`/`co`) and edges (`ep`/`eo`) with the 18
  half-turn-metric moves, parsed from the 54-letter Kociemba facelet string.
- **Coordinates** — twist (3^7), flip (2^11), slice combination (C(12,4)),
  corner permutation (8!), U/D edge permutation (8!) and slice permutation (4!).
- **Pruning tables** — exact BFS distances, built at startup:
  phase 1 `(twist, slice)` and `(flip, slice)`; phase 2 `(corner perm, slice perm)`
  and `(edge perm, slice perm)`. The phase-1 tables are rooted at the solved
  slice coordinate (494), which is what the solved cube actually has.
- **Search** — iterative deepening over total length: find a 20-move solution
  first (then 21, then 22 as fallback), then spend the leftover budget trying
  to shorten it one move at a time. Phase-1 depths are tried most-likely-first
  (near `L - 9`) with phase-2 depth kept at 8–12.
- **Determinism** — every budget is counted in search nodes, never in
  wall-clock time. Two runs on the same set write byte-identical outputs.

## Practice-set results

| instance | par | moves |
|----------|-----|-------|
| i001 | 16 | 21 |
| i002 | 14 | 20 |
| i003 | 15 | 21 |
| i004 | 14 | 21 |
| i005 | 16 | 19 |
| i006 | 14 | 21 |
| i007 | 16 | 22 |
| i008 | 15 | 19 |
| i009 | 15 | 20 |
| i010 | 15 | 21 |

Mean 20.5 moves. Practice score 632,291 vs the house baseline's
(two-phase 1.0.0, 22 moves on every practice cube) 585,405. Whole-set
wall time ≈ 14 s (limit 60 s).

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

It reads `/input/<id>/cube.txt` (or `$MAKEFUN_INPUT_DIR`) and writes
`/output/<id>/solution.txt` for all ten instances.

## Bounty

https://make.fun/bounty/rubiks-cube-solver-01-run-20261206
