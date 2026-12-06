# SELFCHECK — Rubik's Cube solver

Rule-by-rule self-check against the bounty brief
("Build the best Rubik's Cube solver, 6 December 2026",
slug `rubiks-cube-solver-01-run-20261206`).
Checked 2026-12-06 on the practice set with the kit's own scorer.

## Brief requirements

| # | Requirement | Result |
|---|-------------|--------|
| 1 | One program, `main.ts` at repo root | ✅ `main.ts` (25,715 bytes) at the build directory root; nothing else is needed to run it |
| 2 | Node 22, JS/TS only, nothing installed | ✅ TypeScript, standard library only (`node:fs`, `node:path`); no imports beyond stdlib; no `package.json`, no dependencies |
| 3 | Reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt` | ✅ Verified end-to-end on the practice set; creates `/output/<id>/` itself; each solution ≤ 1,024 bytes (all are ~40–60 bytes) |
| 4 | Move string in half-turn metric, whitespace-separated | ✅ e.g. `U' L' B R2 B' L D' …`; every move is one of the 18 legal tokens; verified to solve each cube by replaying it |
| 5 | 10 cubes per set, whole set ≤ 60 s wall | ✅ Whole practice set in ~20 s (limit 60 s), including ~2.8 s table build; about a third of the budget, per the kit's own advice |
| 6 | Deterministic (two runs byte-identical) | ✅ Two full runs on the practice set, `diff -r` shows no difference. Budgets are node counts only; the wall clock is never read |
| 7 | Repo ≤ 1 MiB total | ✅ `main.ts` 25,715 bytes; README + LICENSE + dossier bring the repo to ~40 KB — far under 1,048,576 bytes |
| 8 | Score strictly beats the house baseline (two-phase 1.0.0) | ✅ Practice set **636,474** vs baseline **585,405** — beats it by 51,069 (+8.7%) |
| 9 | No network, no secrets | ✅ No network calls, no credentials, no environment reads for variation; `MAKEFUN_INPUT_DIR`/`MAKEFUN_OUTPUT_DIR` only change the directories, never the answers |
| 10 | Fresh code, written from scratch | ✅ All of `main.ts` written fresh for this bounty. The kit's baseline was read to understand the search shape (see dossier) but no code was copied; coordinate choices, table layouts and pruning tables are this entry's own |

## Measured results

- Practice set (kit scorer): **636,474** total; per-cube
  664,399 / 592,000 / 650,000 / 555,556 / 767,313 / 555,556 / 623,140 /
  698,615 / 650,000 / 608,163. All 10 solved.
- Lengths: 21, 20, 20, 21, 19, 21, 22, 19, 20, 21 (total 204, mean
  20.4) vs baseline 22, 22, 22, 22, 20, 22, 22, 22, 22, 21 (total 219,
  mean 21.9). Pars: 16, 14, 15, 14, 16, 14, 16, 15, 15, 15.
- Wall time: ~20 s for the set (two runs measured 19.4 s and ~22 s
  real time; CPU ~20 s). Determinism: two runs byte-identical.

## Unit tests (dev-only, not part of the submission)

`node /tmp/test-solver.mjs` — **ALL UNIT TESTS PASSED**, covering:
move algebra (×4 identity, inverse), facelet round-trip on all 10
practice cubes, scramble-then-inverse returns to solved, coordinate
basics (R/F change slice — the test assertion was corrected, not the
code), pruning tables fully reached with sane max depths (flipSlice 9,
twistSlice 9, twistFlip 9, cornerSlice 14, edgeSlice 12), incremental
phase-1 coordinates match recomputed ones, and i001 first solution
solves (22 moves, ~590k nodes, 0.08 s).

Move tables verified against the kit's own `Cube` class over 200 random
30-move sequences (cubie state and facelets match exactly).

## Known limits (disclosed, not hidden)

- The final set is drawn after the deadline from a new drand round, so
  it can be harder than the practice set. The ~20 s practice time leaves
  ~3× headroom, but a much harder set could still take longer — the node
  budgets are fixed, so the worst case is bounded by the same caps.
- i007 solves in 22 moves on the practice set (the longest). A 3M-node
  per-target cap would find 21 there and 18 on i008 (score 646,294) but
  takes ~30 s — half the wall — so the 2M cap was kept for safety.
- The phase-1 heuristic (max 9) underestimates the true phase-1
  distance (~11–12) by ~3 moves; a stronger heuristic (e.g. a bigger
  combined table) could find shorter solutions but would cost start-up
  time and memory.
