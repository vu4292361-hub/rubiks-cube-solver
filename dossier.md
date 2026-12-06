# Dossier — Rubik's Cube solver

Entry for the make.fun bounty **"Build the best Rubik's Cube solver,
6 December 2026"** (slug `rubiks-cube-solver-01-run-20261206`, $150 / 50
places, 1st $30; entries close 2026-12-08 00:00 UTC / 2026-12-08 08:00
Beijing). One program, `main.ts` (Node 22, TypeScript, standard library
only, no dependencies, no network, no secrets). Written fresh from
scratch on 2026-12-06.

## The task

Solve 10 scrambled 3×3 cubes in one run, whole set in ≤ 60 s wall, 1 CPU,
512 MB. Each cube is a random face-turn scramble of 16–18 moves with no
cancelling neighbours. The answer for each cube is a move string in the
half-turn metric (U, U2, U' each count one move), ≤ 1,024 bytes.
Scoring per cube: **200 + 800 × min(1, par / moves)²** if solved
(par = scramble length − 2), 0 if unsolved; the set score is
1,000 × the mean, max 1,000,000. A reward needs a score strictly above
the house baseline (two-phase 1.0.0). Two executions on the same set must
produce byte-identical output.

## Algorithm: Kociemba two-phase, from scratch

### Representation

- **Cubie model.** Corners `cp`/`co` (8 each), edges `ep`/`eo` (12 each).
  Corner indices URF=0, UFL=1, ULB=2, UBR=3, DFR=4, DLF=5, DBL=6, DRB=7;
  edge indices UR=0, UF=1, UL=2, UB=3, DR=4, DF=5, DL=6, DB=7, FR=8,
  FL=9, BL=10, BR=11. The 18 moves (6 faces × 3 powers) are basic
  quarter-turn tables written from cube geometry; powers are composed
  from them, inverses are a lookup table.
- **Facelets.** Parsed and serialised in Kociemba order (U, R, F, D, L,
  B). A corner's twist slot is determined by its U/D colour, an edge's
  flip by its U/D-or-F/B colour. Verified: facelet round-trip on all 10
  practice cubes, and scramble-then-inverse returns to solved.
- **Move-table correctness.** The cubie state was checked against the
  kit's own `Cube` class over 200 random 30-move sequences — `cp`, `co`,
  `ep`, `eo` and facelets match exactly.

### Coordinates

Phase 1 (reaching the subgroup ⟨U, D, R2, F2, L2, B2⟩):

| Coordinate | Size | Meaning |
|------------|------|---------|
| twist | 2,187 | corner orientations (3⁷) |
| flip | 2,048 | edge orientations (2¹¹) |
| slice | 495 | which 4 of the 12 edge slots hold E-slice edges (colex rank, reversed so solved = 0) |

Phase 2 (solving inside the subgroup):

| Coordinate | Size | Meaning |
|------------|------|---------|
| cornerPerm | 40,320 | permutation of the 8 corners |
| edgePermUD | 40,320 | permutation of the 8 U/D edges |
| slicePerm | 24 | permutation of the 4 E-slice edges |

Coordinate move tables are built by simulation from representative
cubes (a cube with only that coordinate set), then verified by the
incremental-vs-recomputed check: applying moves to a cube and updating
coordinates through the tables gives the same coordinates as recomputing
them from the cubie state.

### Pruning tables (BFS, built at start-up, ~2.8 s)

| Table | Size | Max depth |
|-------|------|-----------|
| (flip, slice) | 2048 × 495 | 9 |
| (twist, slice) | 2187 × 495 | 9 |
| (twist, flip) | 2187 × 2048 | 9 |
| (cornerPerm, slicePerm) | 40320 × 24 | 14 |
| (edgePermUD, slicePerm) | 40320 × 24 | 12 |

Phase-1 heuristic = max of the three phase-1 tables; phase-2 heuristic
= max of the two phase-2 tables. All tables are fully reached (no
unreached entry). The true phase-1 distance of a random cube is ~11–12,
so the heuristic (max 9) underestimates by ~3 — the search compensates
with iterative deepening and the third (twist, flip) table, which raised
the practice score from ~619k (two tables, 2M cap) to 636k.

### Search shape

The outer loop walks the phase-1 depth **d1 = 0, 1, 2, …** and phase 2
is attempted only for phase-1 prefixes of exactly that depth, with its
own depth d2 walked upward from its lower bound. As shorter solutions
are found the best length shrinks and both loops tighten. (An earlier
shape — one depth-first search trying phase 2 at every subgroup node —
failed to find a solution within 2,000,000 nodes on the first cube; the
iterative-deepening shape finds one in ~590,000 nodes and 0.04 s.)

- **Move-order pruning.** Never turn the same face twice in a row; for
  opposite faces only one order is explored (D after U, never U after D;
  L after R, never R after L; B after F, never F after B), because
  opposite turns commute. A phase-1 prefix ending in a phase-2 move is
  skipped — the shorter prefix covers the same solutions.
- **Budgets are node counts, never the wall clock**, so two runs produce
  identical bytes. First solution: max 22 moves, cap 4,000,000 nodes
  (with a 4× retry if it misses). Improvement: walk the target down one
  move at a time, one bounded first-solution search per target
  (2,000,000 nodes each), stopping at the first target not reached.

### A note on the house baseline

The kit ships make.fun's own two-phase 1.0.0 (a cubejs-style Kociemba
implementation). I read its search structure to understand why my first
search shape was slow — the iterative-deepening-over-d1 shape above is
the standard Kociemba search — but every line of this entry, its
coordinate choices, table layouts and pruning tables are my own
implementation. I did not copy its code.

## Measured results (practice set, kit scorer)

Practice set: 10 cubes, pars 16, 14, 15, 14, 16, 14, 16, 15, 15, 15
(mean 15.0). House baseline on the same set: **585,405** (lengths
22, 22, 22, 22, 20, 22, 22, 22, 22, 21; 2.19 s).

| Cube | Par | Length | Points | Baseline length |
|------|-----|--------|--------|-----------------|
| i001 | 16 | 21 | 664,399 | 22 |
| i002 | 14 | 20 | 592,000 | 22 |
| i003 | 15 | 20 | 650,000 | 22 |
| i004 | 14 | 21 | 555,556 | 22 |
| i005 | 16 | 19 | 767,313 | 20 |
| i006 | 14 | 21 | 555,556 | 22 |
| i007 | 16 | 22 | 623,140 | 22 |
| i008 | 15 | 19 | 698,615 | 22 |
| i009 | 15 | 20 | 650,000 | 22 |
| i010 | 15 | 21 | 608,163 | 21 |

- **Total: 636,474** (mean 636.5 per cube). **Beats the house baseline
  (585,405) by 51,069 points (+8.7%).** All 10 cubes solved.
- Mean solution length 20.4 moves vs baseline 21.9; total 204 vs 219.
- **Wall time for the whole set: ~20 s** (limit 60 s), including ~2.8 s
  building the pruning tables. This is about a third of the budget, as
  the kit's rules advise, leaving room for a harder final set and a
  slower grader machine.
- **Determinism:** two runs on the practice set produce byte-identical
  `solution.txt` files (verified with `diff -r`).
- **Size:** `main.ts` is 25,715 bytes; the whole repository is far under
  the 1 MiB limit. No dependencies to install; the grader runs
  `node /bot/main.ts` directly.

### Tuning notes

- Raising the per-target improvement cap from 2M to 3M nodes finds two
  more moves on the practice set (i007 22→21, i008 19→18, score 646,294)
  but takes ~30 s total — half the wall budget, too close to the limit
  for a final set that "can be harder and slower to answer" (kit rules).
  The 2M cap was kept: 636,474 at ~20 s.
- The (twist, flip) pruning table (4,478,976 entries, ~0.8 s to build)
  was the single biggest improvement after the search-shape fix: it
  found i003 20 and i008 19 where the two-table version stopped at 21
  and 22.

## Files

- `main.ts` — the solver (the graded program).
- `README.md`, `LICENSE` (MIT), `dossier.md` (this file).
- `SELFCHECK.md`, `SUBMISSION.md` — working notes, not part of the
  submission.
