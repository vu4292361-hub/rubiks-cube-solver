# Build the best Rubik's Cube solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/vu4292361-hub/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/vu4292361-hub/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Entry for the make.fun bounty **["Build the best Rubik's Cube solver, 6 December 2026"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)**
($150 / 50 places, 1st $30; entries close 2026-12-08 00:00 UTC /
2026-12-08 08:00 Beijing). Built 2026-12-06, fresh from scratch.

## What it is

One Node 22 program, `main.ts` at the repository root, that solves a set of
10 scrambled 3×3 cubes. It reads `/input/<id>/cube.txt` (a 54-letter
facelet string in Kociemba order, faces U, R, F, D, L, B) and writes
`/output/<id>/solution.txt` — a move string in the half-turn metric
(U, U2, U' each count one move, moves separated by whitespace), at most
1,024 bytes per cube. The whole set runs in about 20 seconds, well inside
the 60-second wall. Standard library only; no dependencies, no network,
no secrets, no wall clock — the search is budgeted by node count, so two
runs produce byte-identical output.

## Algorithm

Herbert Kociemba's two-phase algorithm, implemented from scratch in
TypeScript:

- **Cubie model.** Corners and edges with orientation, moved by 18
  quarter-turn tables built from cube geometry. Facelet strings are
  parsed and serialised in Kociemba order; the move tables were verified
  against the kit's own cube class over 200 random 30-move sequences.
- **Phase 1** drives the cube into the subgroup ⟨U, D, R2, F2, L2, B2⟩,
  tracked by three coordinates — corner twist (2,187), edge flip (2,048)
  and E-slice position (495) — with three BFS pruning tables:
  (flip, slice), (twist, slice) and (twist, flip). The search walks the
  phase-1 depth d1 upward from 0 (iterative deepening) and only attempts
  phase 2 for prefixes of exactly that depth.
- **Phase 2** solves inside the subgroup, tracked by corner permutation
  (40,320), U/D-edge permutation (40,320) and E-slice permutation (24),
  with two BFS pruning tables: (corner, slice) and (edge, slice). Its
  depth d2 is walked upward from its lower bound.
- **Move-order pruning.** Never turn the same face twice in a row, and
  for opposite faces only one order is explored (D after U, never U after
  D, and so on — opposite turns commute). A phase-1 prefix ending in a
  phase-2 move is skipped, since the shorter prefix covers the same
  solutions.
- **Budgets.** A first solution is found at most 22 moves (node cap
  4,000,000, with a 4× retry if that misses), then the target is walked
  down one move at a time — one bounded first-solution search per target
  (2,000,000 nodes each), stopping at the first target not reached. No
  wall clock is ever read, so the output is deterministic.

See `dossier.md` for the full algorithm description and measured results.

## Practice-set results

Scored with the kit's own scorer on the published practice set
(`rubiks-cube-solver-01-run-20261206-kit`, 10 cubes, pars 14–16):

| Cube | Par | Length | Points |
|------|-----|--------|--------|
| i001 | 16  | 21     | 664,399 |
| i002 | 14  | 20     | 592,000 |
| i003 | 15  | 20     | 650,000 |
| i004 | 14  | 21     | 555,556 |
| i005 | 16  | 19     | 767,313 |
| i006 | 14  | 21     | 555,556 |
| i007 | 16  | 22     | 623,140 |
| i008 | 15  | 19     | 698,615 |
| i009 | 15  | 20     | 650,000 |
| i010 | 15  | 21     | 608,163 |

**Total: 636,474** (mean 636.5 per cube). The house baseline
(two-phase 1.0.0) scores **585,405** on the same set, so this entry
beats it by **51,069 points** (+8.7%). All 10 cubes solved; mean
solution length 20.4 moves against a mean par of 15.0.

- Total wall time for the set: ~20 s (limit 60 s), including ~2.8 s
  building the pruning tables.
- Determinism: two runs on the practice set produce byte-identical
  `solution.txt` files.
- Repository size: ~26 KB for `main.ts`; the whole repository is far
  under the 1 MiB limit.

## Usage

```sh
node main.ts
```

It reads `/input/<id>/cube.txt` and writes `/output/<id>/solution.txt`
for each instance id it finds. For local runs, set
`MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` (defaults `/input` and
`/output`).

## Files

| File | Purpose |
|------|---------|
| `main.ts` | The solver (the graded program). |
| `README.md` | This file. |
| `LICENSE` | MIT. |
| `dossier.md` | Algorithm description and measured results. |
| `SELFCHECK.md` | Rule-by-rule self-check (not part of the submission). |
| `SUBMISSION.md` | Submission status and form fields (not part of the submission). |
