// Rubik's Cube solver — two-phase search, written from scratch.
//
// Bounty: make.fun "Build the best Rubik's Cube solver, 6 December 2026"
// (rubiks-cube-solver-01-run-20261206). One Node 22 program, stdlib only:
// reads /input/<id>/cube.txt (54-letter Kociemba facelet string) and writes
// /output/<id>/solution.txt (space-separated moves, half-turn metric).
// Deterministic by construction: every search budget is a node count, never
// the wall clock; no randomness, no network, no environment reads.
//
// Method: Herbert Kociemba's two-phase algorithm, implemented here from the
// published algorithm description (phase 1 reaches the subgroup of oriented
// pieces with the E-slice edges in place; phase 2 finishes inside it), with
// pruning tables computed at start-up by breadth-first search and an
// iterative-deepening / node-capped depth-first search that first finds a
// solution and then keeps looking for shorter ones.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// Cube model: cubie representation (corners + edges), Kociemba numbering.
// Corners: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB.
// Edges:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB, 8 FR, 9 FL, 10 BL, 11 BR.
// A move is face * 3 + power: face 0..5 = U R F D L B, power 0 = quarter turn
// clockwise as seen looking at the face, 1 = half turn, 2 = counter-quarter.
// ---------------------------------------------------------------------------

export const FACES = 'URFDLB';
export const MOVE_NAMES: string[] = [];
for (let f = 0; f < 6; f++) {
  for (const s of ['', '2', "'"]) MOVE_NAMES.push(FACES[f] + s);
}

// The six quarter turns, as cubie permutations. Applying a move M to a cube C
// means: C.cp[to] = old C.cp[M.cp[to]], C.co[to] = (old C.co[M.cp[to]] +
// M.co[to]) % 3, and the same pattern for edges with % 2. These tables are the
// geometry of the cube itself: a U turn cycles the four U corners
// URF->UFL->ULB->UBR and the four U edges, an R turn cycles URF->DFR->DRB->UBR
// (twisting the corners it moves), and so on for the other faces.
const BASIC_CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U twists nothing
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D twists nothing
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const BASIC_EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U flips nothing
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R flips nothing
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F flips UF, DF, FR, FL
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D flips nothing
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L flips nothing
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B flips UB, DB, BL, BR
];

// Compose two moves (apply a, then b) in the convention above.
function composeMove(a: number, b: number): { cp: number[]; co: number[]; ep: number[]; eo: number[] } {
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  const A = MOVES[a];
  const B = MOVES[b];
  for (let to = 0; to < 8; to++) {
    cp[to] = A.cp[B.cp[to]];
    co[to] = (A.co[B.cp[to]] + B.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    ep[to] = A.ep[B.ep[to]];
    eo[to] = (A.eo[B.ep[to]] + B.eo[to]) % 2;
  }
  return { cp, co, ep, eo };
}

// All 18 moves: index face*3+power, built by composing the quarter turn.
export interface MoveTable { cp: number[]; co: number[]; ep: number[]; eo: number[] }
export const MOVES: MoveTable[] = [];
for (let f = 0; f < 6; f++) {
  MOVES.push({ cp: BASIC_CP[f].slice(), co: BASIC_CO[f].slice(), ep: BASIC_EP[f].slice(), eo: BASIC_EO[f].slice() });
  MOVES.push(composeMove(f * 3, f * 3));
  MOVES.push(composeMove(f * 3 + 1, f * 3));
}
// Inverse of each move (quarter <-> counter-quarter, half = itself).
export const INV_MOVE: number[] = MOVES.map((_, m) => {
  const face = (m / 3) | 0;
  const power = m % 3;
  return face * 3 + (power === 1 ? 1 : 2 - power);
});

// A cube: corner/edge permutation + orientation.
export interface Cubie { cp: Uint8Array; co: Uint8Array; ep: Uint8Array; eo: Uint8Array }
export function solvedCubie(): Cubie {
  return {
    cp: Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7]),
    co: new Uint8Array(8),
    ep: Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    eo: new Uint8Array(12),
  };
}
export function cloneCubie(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
export function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Apply move m to cube c, in place.
export function applyMove(c: Cubie, m: number): void {
  const M = MOVES[m];
  const cp = new Uint8Array(8);
  const co = new Uint8Array(8);
  const ep = new Uint8Array(12);
  const eo = new Uint8Array(12);
  for (let to = 0; to < 8; to++) {
    cp[to] = c.cp[M.cp[to]];
    co[to] = (c.co[M.cp[to]] + M.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    ep[to] = c.ep[M.ep[to]];
    eo[to] = (c.eo[M.ep[to]] + M.eo[to]) % 2;
  }
  c.cp.set(cp); c.co.set(co); c.ep.set(ep); c.eo.set(eo);
}
export function applyMoves(c: Cubie, moves: number[]): void {
  for (const m of moves) applyMove(c, m);
}

// ---------------------------------------------------------------------------
// Facelets. Faces in order U, R, F, D, L, B; each face read row by row as seen
// from outside, U up. The solved cube is U*9 R*9 F*9 D*9 L*9 B*9.
// CORNER_FACELET[i] lists the three facelet indices of corner position i,
// starting with its U/D facelet; EDGE_FACELET[i] the two of edge position i,
// starting with its U/D (or F/B for the middle slice) facelet.
// ---------------------------------------------------------------------------
const faceletIndex = (face: string, n: number): number => 9 * FACES.indexOf(face) + (n - 1);
const CORNER_FACELET: number[][] = [
  [faceletIndex('U', 9), faceletIndex('R', 1), faceletIndex('F', 3)],
  [faceletIndex('U', 7), faceletIndex('F', 1), faceletIndex('L', 3)],
  [faceletIndex('U', 1), faceletIndex('L', 1), faceletIndex('B', 3)],
  [faceletIndex('U', 3), faceletIndex('B', 1), faceletIndex('R', 3)],
  [faceletIndex('D', 3), faceletIndex('F', 9), faceletIndex('R', 7)],
  [faceletIndex('D', 1), faceletIndex('L', 9), faceletIndex('F', 7)],
  [faceletIndex('D', 7), faceletIndex('B', 9), faceletIndex('L', 7)],
  [faceletIndex('D', 9), faceletIndex('R', 9), faceletIndex('B', 7)],
];
const EDGE_FACELET: number[][] = [
  [faceletIndex('U', 6), faceletIndex('R', 2)],
  [faceletIndex('U', 8), faceletIndex('F', 2)],
  [faceletIndex('U', 4), faceletIndex('L', 2)],
  [faceletIndex('U', 2), faceletIndex('B', 2)],
  [faceletIndex('D', 6), faceletIndex('R', 8)],
  [faceletIndex('D', 2), faceletIndex('F', 8)],
  [faceletIndex('D', 4), faceletIndex('L', 8)],
  [faceletIndex('D', 8), faceletIndex('B', 8)],
  [faceletIndex('F', 6), faceletIndex('R', 4)],
  [faceletIndex('F', 4), faceletIndex('L', 6)],
  [faceletIndex('B', 6), faceletIndex('L', 4)],
  [faceletIndex('B', 4), faceletIndex('R', 6)],
];
const CORNER_COLORS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLORS = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Parse a 54-letter facelet string into cubies. A corner's twist is the slot
// (0, 1 or 2) its U/D colour sits in among its three facelets; an edge is
// flipped when its U/D-or-F/B colour is not on its first-listed facelet.
export function parseFacelets(s: string): Cubie | null {
  if (s.length !== 54) return null;
  for (const ch of s) if (!FACES.includes(ch)) return null;
  const c = solvedCubie();
  for (let i = 0; i < 8; i++) {
    const [a, b, d] = CORNER_FACELET[i];
    const cols = [s[a], s[b], s[d]].sort().join('');
    const cubie = CORNER_COLORS.findIndex((cc) => cc.split('').sort().join('') === cols);
    if (cubie < 0) return null;
    c.cp[i] = cubie;
    const ud = CORNER_COLORS[cubie][0]; // 'U' or 'D'
    c.co[i] = s[a] === ud ? 0 : s[b] === ud ? 1 : 2;
  }
  for (let i = 0; i < 12; i++) {
    const [a, b] = EDGE_FACELET[i];
    const cols = [s[a], s[b]].sort().join('');
    const edge = EDGE_COLORS.findIndex((ec) => ec.split('').sort().join('') === cols);
    if (edge < 0) return null;
    c.ep[i] = edge;
    const primary = EDGE_COLORS[edge][0]; // 'U', 'D', 'F' or 'B'
    c.eo[i] = s[a] === primary ? 0 : 1;
  }
  return c;
}

// Serialize cubies back to a facelet string (inverse of parseFacelets).
export function toFacelets(c: Cubie): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLORS[c.cp[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLORS[c.ep[i]][n];
    }
  }
  return out.join('');
}

// Parse a solution string ("U R2 F'") into move indices; null on bad token.
export function parseSolution(s: string): number[] | null {
  const out: number[] = [];
  for (const tok of s.trim().split(/\s+/)) {
    if (tok === '') continue;
    const m = MOVE_NAMES.indexOf(tok);
    if (m < 0) return null;
    out.push(m);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Coordinates. Phase 1 tracks corner twist (3^7), edge flip (2^11) and the
// combination of the four E-slice edges among the twelve edge slots (C(12,4)).
// Phase 2, inside the subgroup, tracks the corner permutation (8!), the
// permutation of the eight U/D edges (8!) and the permutation of the four
// E-slice edges inside the slice (4!). All are plain indices; move tables for
// them are built below by simulation, never by hand.
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM: number[][] = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([]);
  for (let k = 0; k <= 4; k++) {
    BINOM[n][k] = k > n ? 0 : k === 0 ? 1 : (BINOM[n - 1][k - 1] ?? 0) + (BINOM[n - 1][k] ?? 0);
  }
}

export function twistOf(c: Cubie): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + c.co[i];
  return t;
}
export function flipOf(c: Cubie): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + c.eo[i];
  return f;
}
// Positions of the E-slice edges (8..11) in the edge permutation, ranked so
// the solved cube is 0: reverse the positions, then take the colex rank.
export function sliceOf(c: Cubie): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  const r0 = 11 - pos[3];
  const r1 = 11 - pos[2];
  const r2 = 11 - pos[1];
  const r3 = 11 - pos[0];
  return BINOM[r0][1] + BINOM[r1][2] + BINOM[r2][3] + BINOM[r3][4];
}
// Lehmer code of a permutation of 0..n-1.
function lehmer(p: ArrayLike<number>, n: number): number {
  let code = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    code += smaller * FACT[n - 1 - i];
  }
  return code;
}
function unlehmer(code: number, n: number, out: number[]): void {
  const rest: number[] = [];
  for (let i = 0; i < n; i++) rest.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (code / f) | 0;
    code %= f;
    out[i] = rest.splice(d, 1)[0];
  }
}
export function cornerPermOf(c: Cubie): number {
  return lehmer(c.cp, 8);
}
export function edgePermUDOf(c: Cubie): number {
  return lehmer(c.ep.subarray(0, 8), 8);
}
export function slicePermOf(c: Cubie): number {
  const seq = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  return lehmer(seq, 4);
}
export function inPhase1Goal(c: Cubie): boolean {
  return twistOf(c) === 0 && flipOf(c) === 0 && sliceOf(c) === 0;
}

// Representative cubes: a cube with a given coordinate and everything else solved.
function withTwist(t: number): Cubie {
  const c = solvedCubie();
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    c.co[i] = t % 3;
    sum += c.co[i];
    t = (t / 3) | 0;
  }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
function withFlip(f: number): Cubie {
  const c = solvedCubie();
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    c.eo[i] = f % 2;
    sum += c.eo[i];
    f = (f / 2) | 0;
  }
  c.eo[11] = sum % 2;
  return c;
}
function withSlice(s: number): Cubie {
  const c = solvedCubie();
  // Unrank the combination: find r0<r1<r2<r3 with C(r0,1)+C(r1,2)+C(r2,3)+C(r3,4)=s.
  const r: number[] = [0, 0, 0, 0];
  let rest = s;
  for (let k = 4; k >= 1; k--) {
    let v = k - 1;
    while (BINOM[v + 1][k] <= rest) v++;
    r[k - 1] = v;
    rest -= BINOM[v][k];
  }
  const pos = [11 - r[3], 11 - r[2], 11 - r[1], 11 - r[0]];
  const ud = [0, 1, 2, 3, 4, 5, 6, 7];
  let ui = 0;
  for (let i = 0; i < 12; i++) {
    c.ep[i] = pos.includes(i) ? 8 + pos.indexOf(i) : ud[ui++];
  }
  return c;
}
function withCornerPerm(p: number): Cubie {
  const c = solvedCubie();
  const arr: number[] = [];
  unlehmer(p, 8, arr);
  c.cp.set(arr);
  return c;
}
function withEdgePermUD(p: number): Cubie {
  const c = solvedCubie();
  const arr: number[] = [];
  unlehmer(p, 8, arr);
  for (let i = 0; i < 8; i++) c.ep[i] = arr[i];
  return c;
}
function withSlicePerm(p: number): Cubie {
  const c = solvedCubie();
  const arr: number[] = [];
  unlehmer(p, 4, arr);
  for (let i = 0; i < 4; i++) c.ep[8 + i] = 8 + arr[i];
  return c;
}

// Build a coordinate move table by simulation: table[m * size + v] is the
// coordinate after applying move m to a cube with coordinate v.
function buildCoordMoveTable(
  size: number,
  moves: number[],
  representative: (v: number) => Cubie,
  coord: (c: Cubie) => number,
): Int32Array {
  const table = new Int32Array(moves.length * size);
  for (let v = 0; v < size; v++) {
    for (let mi = 0; mi < moves.length; mi++) {
      const c = representative(v);
      applyMove(c, moves[mi]);
      table[mi * size + v] = coord(c);
    }
  }
  return table;
}

const ALL_MOVES: number[] = MOVE_NAMES.map((_, i) => i);
// Phase 2 moves: quarter turns of U and D, half turns of R, L, F, B.
export const P2_MOVES: number[] = [];
for (const f of [0, 3]) for (let p = 0; p < 3; p++) P2_MOVES.push(f * 3 + p);
for (const f of [1, 2, 4, 5]) P2_MOVES.push(f * 3 + 1);

export interface Tables {
  twistMove: Int32Array; // 18 x 2187
  flipMove: Int32Array; // 18 x 2048
  sliceMove: Int32Array; // 18 x 495
  cornerMove2: Int32Array; // 10 x 40320
  edgeMove2: Int32Array; // 10 x 40320
  slicePermMove2: Int32Array; // 10 x 24
  flipSlice: Uint8Array; // 2048 x 495, phase-1 pruning
  twistSlice: Uint8Array; // 2187 x 495, phase-1 pruning
  twistFlip: Uint8Array; // 2187 x 2048, phase-1 pruning (third leg of dist1)
  cornerSlice: Uint8Array; // 40320 x 24, phase-2 pruning
  edgeSlice: Uint8Array; // 40320 x 24, phase-2 pruning
}

// Breadth-first search on a pair of coordinates: dist[a * sizeB + b] is the
// fewest moves taking (a, b) to (0, 0). 255 means unreached (never happens
// for these coordinates: every pair is reachable).
function buildPairPruning(
  sizeA: number,
  sizeB: number,
  moveA: Int32Array,
  moveB: Int32Array,
  nMoves: number,
): Uint8Array {
  const n = sizeA * sizeB;
  const dist = new Uint8Array(n).fill(255);
  const queue = new Int32Array(n);
  dist[0] = 0;
  let head = 0;
  let tail = 1;
  queue[0] = 0;
  while (head < tail) {
    const s = queue[head++];
    const a = (s / sizeB) | 0;
    const b = s % sizeB;
    const d = dist[s] + 1;
    for (let m = 0; m < nMoves; m++) {
      const ns = moveA[m * sizeA + a] * sizeB + moveB[m * sizeB + b];
      if (dist[ns] === 255) {
        dist[ns] = d;
        queue[tail++] = ns;
      }
    }
  }
  return dist;
}

export function buildTables(): Tables {
  const twistMove = buildCoordMoveTable(2187, ALL_MOVES, withTwist, twistOf);
  const flipMove = buildCoordMoveTable(2048, ALL_MOVES, withFlip, flipOf);
  const sliceMove = buildCoordMoveTable(495, ALL_MOVES, withSlice, sliceOf);
  const cornerMove2 = buildCoordMoveTable(40320, P2_MOVES, withCornerPerm, cornerPermOf);
  const edgeMove2 = buildCoordMoveTable(40320, P2_MOVES, withEdgePermUD, edgePermUDOf);
  const slicePermMove2 = buildCoordMoveTable(24, P2_MOVES, withSlicePerm, slicePermOf);
  const flipSlice = buildPairPruning(2048, 495, flipMove, sliceMove, 18);
  const twistSlice = buildPairPruning(2187, 495, twistMove, sliceMove, 18);
  const twistFlip = buildPairPruning(2187, 2048, twistMove, flipMove, 18);
  const cornerSlice = buildPairPruning(40320, 24, cornerMove2, slicePermMove2, 10);
  const edgeSlice = buildPairPruning(40320, 24, edgeMove2, slicePermMove2, 10);
  return {
    twistMove, flipMove, sliceMove, cornerMove2, edgeMove2, slicePermMove2,
    flipSlice, twistSlice, twistFlip, cornerSlice, edgeSlice,
  };
}

// ---------------------------------------------------------------------------
// Search. Two-phase search in the standard iterative-deepening shape: the
// outer loop walks the phase-1 depth d1 upward from 0, and phase 2 is only
// attempted for phase-1 prefixes of exactly that depth, with its own depth
// d2 walked upward from its lower bound. As shorter solutions are found the
// best length shrinks and both loops tighten. Every budget is a node count,
// never the wall clock, so two runs produce identical bytes.
//
// Move-order pruning: never turn the same face twice in a row (a pair on one
// face is one move or nothing), and for opposite faces only one order is
// explored — D after U but never U after D, L after R but never R after L,
// B after F but never F after B — because opposite turns commute, so the
// other order reaches the same states and the canonical one covers them.
// A phase-1 prefix ending in a phase-2 move is skipped (that move belongs
// in phase 2, and the shorter prefix covers the same solutions).
// ---------------------------------------------------------------------------

// Search budgets, in nodes. Tuned on the practice set: the first pass finds
// a solution fast, each improvement target gets its own bounded search.
export const FIRST_CAP = 4_000_000;
export const TARGET_CAP = 2_000_000;

const IS_P2: boolean[] = MOVE_NAMES.map((_, m) => P2_MOVES.includes(m));

function moveAllowed(m: number, lastFace: number): boolean {
  const f = (m / 3) | 0;
  if (f === lastFace) return false;
  if (lastFace === 3 && f === 0) return false; // U after D: covered by D after U
  if (lastFace === 4 && f === 1) return false; // R after L: covered by L after R
  if (lastFace === 5 && f === 2) return false; // F after B: covered by B after F
  return true;
}

class Search {
  nodes = 0;
  capHit = false;
  stop = false;
  cap: number;
  constructor(cap: number) {
    this.cap = cap;
  }
  tick(): boolean {
    if (++this.nodes > this.cap) {
      this.capHit = true;
      return false;
    }
    return true;
  }
}

// Phase-2 depth-first search inside the subgroup. cp/ep/sp are the phase-2
// coordinates; path[depth..] is filled with the suffix. Returns the absolute
// depth at which the cube is solved (so the solution is path[0..depth]), or
// -1 when no solution of length at most `togo` more moves exists here.
function dfs2(
  s: Search,
  t: Tables,
  cp: number,
  ep: number,
  sp: number,
  depth: number,
  togo: number,
  lastFace: number,
  path: number[],
): number {
  if (!s.tick()) return -1;
  if (cp === 0 && ep === 0 && sp === 0) return depth;
  if (togo === 0) return -1;
  const h = Math.max(t.cornerSlice[cp * 24 + sp], t.edgeSlice[ep * 24 + sp]);
  if (h > togo) return -1;
  for (let mi = 0; mi < 10; mi++) {
    const m = P2_MOVES[mi];
    if (!moveAllowed(m, lastFace)) continue;
    path[depth] = m;
    const r = dfs2(
      s, t,
      t.cornerMove2[mi * 40320 + cp],
      t.edgeMove2[mi * 40320 + ep],
      t.slicePermMove2[mi * 24 + sp],
      depth + 1, togo - 1, (m / 3) | 0, path,
    );
    if (r >= 0) return r;
    if (s.capHit || s.stop) return -1;
  }
  return -1;
}

// Phase-1 depth-first search to exactly `togo` more moves. c is the live
// cubie state (mutated in place, undone on backtrack); twist/flip/slice are
// its phase-1 coordinates, maintained incrementally through the move tables.
// On reaching the subgroup at the target depth, onG1(d1) is called, which
// runs phase 2 from the live state.
function dfs1(
  s: Search,
  t: Tables,
  c: Cubie,
  twist: number,
  flip: number,
  slice: number,
  depth: number,
  togo: number,
  lastFace: number,
  path: number[],
  onG1: (d1: number) => void,
): void {
  if (!s.tick()) return;
  if (togo === 0) {
    if (twist === 0 && flip === 0 && slice === 0) {
      if (depth === 0 || !IS_P2[path[depth - 1]]) onG1(depth);
    }
    return;
  }
  const h = Math.max(
    t.flipSlice[flip * 495 + slice],
    t.twistSlice[twist * 495 + slice],
    t.twistFlip[twist * 2048 + flip],
  );
  if (h > togo) return;
  for (let m = 0; m < 18; m++) {
    if (!moveAllowed(m, lastFace)) continue;
    applyMove(c, m);
    path[depth] = m;
    dfs1(
      s, t, c,
      t.twistMove[m * 2187 + twist],
      t.flipMove[m * 2048 + flip],
      t.sliceMove[m * 495 + slice],
      depth + 1, togo - 1, (m / 3) | 0, path, onG1,
    );
    applyMove(c, INV_MOVE[m]);
    if (s.capHit || s.stop) return;
  }
}

export interface SearchOutcome {
  solution: number[] | null;
  provenOptimal: boolean; // true when the search ran out of tree, not budget
  nodes: number;
}

// Search for the shortest solution of length at most maxLen. With `first`,
// stop at the first solution found; otherwise keep going for shorter ones
// until the node budget runs out or the tree is exhausted (which proves the
// result optimal).
export function search(t: Tables, start: Cubie, maxLen: number, nodeCap: number, first: boolean): SearchOutcome {
  const s = new Search(nodeCap);
  const c = cloneCubie(start);
  const path = new Array<number>(64);
  let best: number[] | null = null;
  let bestLen = maxLen + 1;
  const tryPhase2 = (d1: number): void => {
    const cp = cornerPermOf(c);
    const ep = edgePermUDOf(c);
    const sp = slicePermOf(c);
    const d2min = Math.max(t.cornerSlice[cp * 24 + sp], t.edgeSlice[ep * 24 + sp]);
    const lastFace = d1 === 0 ? -1 : (path[d1 - 1] / 3) | 0;
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      const len = dfs2(s, t, cp, ep, sp, d1, d2, lastFace, path);
      if (len >= 0) {
        best = path.slice(0, len);
        bestLen = len;
        if (first) s.stop = true;
        return;
      }
      if (s.capHit || s.stop) return;
    }
  };
  for (let d1 = 0; d1 < bestLen && !s.capHit && !s.stop; d1++) {
    dfs1(s, t, c, twistOf(start), flipOf(start), sliceOf(start), 0, d1, -1, path, tryPhase2);
  }
  return { solution: best, provenOptimal: !s.capHit && best !== null, nodes: s.nodes };
}

// Solve one cube: a first solution (max 22 moves), then walk the target
// down one move at a time — one bounded first-solution search per target,
// stopping at the first target not reached within its budget (shorter
// targets only get harder). Returns move indices.
export function solveCube(t: Tables, start: Cubie): number[] {
  let r = search(t, start, 22, FIRST_CAP, true);
  if (r.solution === null) {
    r = search(t, start, 22, FIRST_CAP * 4, true);
    if (r.solution === null) throw new Error('no solution found within budget');
  }
  let best = r.solution;
  for (let target = best.length - 1; target >= 1; target--) {
    const attempt = search(t, start, target, TARGET_CAP, true);
    if (attempt.solution !== null) {
      best = attempt.solution;
      target = best.length; // the loop's target-- then tries best.length - 1
    } else {
      break; // budget hit or proven impossible: keep the best found
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Entry point: solve every cube in the input directory.
// ---------------------------------------------------------------------------

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const tables = buildTables();
  for (const id of readdirSync(inputDir).sort()) {
    const facelets = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = parseFacelets(facelets);
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    const moves = solveCube(tables, cube);
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
  }
}

const entryPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (entryPath === fileURLToPath(import.meta.url)) main();
