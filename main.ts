// Rubik's Cube solver — fresh two-phase (Kociemba) implementation.
// Reads /input/<id>/cube.txt (54-letter Kociemba facelet string), writes
// /output/<id>/solution.txt. Deterministic: every search budget is counted
// in nodes, never in wall-clock time. No clock, no environment, no network.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U,R,F,D,L,B

// ---- move definitions (face turns U,R,F,D,L,B; cp/co/ep/eo per turn) ----
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
// Phase-2 moves (face*3+power): U,U2,U',D,D2,D',R2,L2,F2,B2
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2FACE = P2MOVES.map((m) => (m / 3) | 0);

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---- facelet tables (Kociemba order U,R,F,D,L,B) ----
const fidx = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fidx('U', 9), fidx('R', 1), fidx('F', 3)], [fidx('U', 7), fidx('F', 1), fidx('L', 3)],
  [fidx('U', 1), fidx('L', 1), fidx('B', 3)], [fidx('U', 3), fidx('B', 1), fidx('R', 3)],
  [fidx('D', 3), fidx('F', 9), fidx('R', 7)], [fidx('D', 1), fidx('L', 9), fidx('F', 7)],
  [fidx('D', 7), fidx('B', 9), fidx('L', 7)], [fidx('D', 9), fidx('R', 9), fidx('B', 7)],
];
const EDGE_FACELET = [
  [fidx('U', 6), fidx('R', 2)], [fidx('U', 8), fidx('F', 2)], [fidx('U', 4), fidx('L', 2)], [fidx('U', 2), fidx('B', 2)],
  [fidx('D', 6), fidx('R', 8)], [fidx('D', 2), fidx('F', 8)], [fidx('D', 4), fidx('L', 8)], [fidx('D', 8), fidx('B', 8)],
  [fidx('F', 6), fidx('R', 4)], [fidx('F', 4), fidx('L', 6)], [fidx('B', 6), fidx('L', 4)], [fidx('B', 4), fidx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// ---- coordinate helpers ----
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) { BINOM[n] = []; for (let k = 0; k <= 4; k++) BINOM[n][k] = k === 0 ? 1 : k > n ? 0 : BINOM[n - 1][k - 1] + BINOM[n - 1][k]; }

function permToIndex(p) {
  let idx = 0;
  for (let i = 0; i < p.length - 1; i++) {
    let s = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) s++;
    idx += s * FACT[p.length - 1 - i];
  }
  return idx;
}
function indexToPerm(idx, n, out) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0; idx -= q * f;
    out[i] = avail.splice(q, 1)[0];
  }
  return out;
}
function coToTwist(co) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; }
function twistToCo(t, co) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function eoToFlip(eo) { let fl = 0; for (let i = 0; i < 11; i++) fl = fl * 2 + eo[i]; return fl; }
function flipToEo(fl, eo) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = fl % 2; sum += eo[i]; fl = (fl / 2) | 0; }
  eo[11] = sum % 2;
  return eo;
}
function epToSlice(ep) {
  let idx = 0; let k = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { idx += BINOM[i][++k]; }
  return idx;
}
function sliceToPositions(sl) {
  const pos = [];
  let rem = sl;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (BINOM[p + 1][k] <= rem) p++;
    pos.push(p); rem -= BINOM[p][k];
  }
  return pos.sort((a, b) => a - b);
}

// apply one 18-move to cubie arrays (in place, via scratch copies)
function applyMoveArr(cp, co, ep, eo, m) {
  const B = BASIC[(m / 3) | 0];
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    const ocp = cp.slice(); const oco = co.slice(); const oep = ep.slice(); const oeo = eo.slice();
    for (let to = 0; to < 8; to++) { cp[to] = ocp[B.cp[to]]; co[to] = (oco[B.cp[to]] + B.co[to]) % 3; }
    for (let to = 0; to < 12; to++) { ep[to] = oep[B.ep[to]]; eo[to] = (oeo[B.ep[to]] + B.eo[to]) % 2; }
  }
}

// ---- move tables (built once at startup) ----
const TW_N = 2187, FL_N = 2048, SL_N = 495, CP_N = 40320, SP_N = 24;
let twistMove, flipMove, sliceMove, cpMove, epMove10, spMove10;
let prTwSl, prFlSl, prCpSp, prEpSp;

function buildMoveTables() {
  twistMove = new Uint16Array(TW_N * 18);
  flipMove = new Uint16Array(FL_N * 18);
  sliceMove = new Uint16Array(SL_N * 18);
  cpMove = new Uint16Array(CP_N * 18);
  epMove10 = new Uint16Array(CP_N * 10);
  spMove10 = new Uint16Array(SP_N * 10);
  const co = new Array(8); const nco = new Array(8);
  const eo = new Array(12); const neo = new Array(12);
  const cp = new Array(8); const ncp = new Array(8);
  const ep = new Array(12); const nep = new Array(12);
  for (let t = 0; t < TW_N; t++) {
    twistToCo(t, co);
    for (let m = 0; m < 18; m++) {
      const B = BASIC[(m / 3) | 0]; const times = (m % 3) + 1;
      let cur = co.slice();
      for (let k = 0; k < times; k++) {
        for (let to = 0; to < 8; to++) nco[to] = (cur[B.cp[to]] + B.co[to]) % 3;
        for (let to = 0; to < 8; to++) cur[to] = nco[to];
      }
      twistMove[t * 18 + m] = coToTwist(cur);
    }
  }
  for (let fl = 0; fl < FL_N; fl++) {
    flipToEo(fl, eo);
    for (let m = 0; m < 18; m++) {
      const B = BASIC[(m / 3) | 0]; const times = (m % 3) + 1;
      let cur = eo.slice();
      for (let k = 0; k < times; k++) {
        for (let to = 0; to < 12; to++) neo[to] = (cur[B.ep[to]] + B.eo[to]) % 2;
        for (let to = 0; to < 12; to++) cur[to] = neo[to];
      }
      flipMove[fl * 18 + m] = eoToFlip(cur);
    }
  }
  for (let sl = 0; sl < SL_N; sl++) {
    const pos = sliceToPositions(sl);
    const inSlice = new Array(12).fill(false);
    for (const p of pos) inSlice[p] = true;
    let a = 0, b = 8;
    for (let i = 0; i < 12; i++) ep[i] = inSlice[i] ? b++ : a++;
    for (let m = 0; m < 18; m++) {
      for (let i = 0; i < 12; i++) nep[i] = ep[i];
      applyMoveArr(cp, co, nep, eo, m); // cp/co/eo are scratch here; only nep matters
      sliceMove[sl * 18 + m] = epToSlice(nep);
    }
  }
  for (let c = 0; c < CP_N; c++) {
    indexToPerm(c, 8, cp);
    for (let m = 0; m < 18; m++) {
      const B = BASIC[(m / 3) | 0]; const times = (m % 3) + 1;
      let cur = cp.slice();
      for (let k = 0; k < times; k++) {
        for (let to = 0; to < 8; to++) ncp[to] = cur[B.cp[to]];
        for (let to = 0; to < 8; to++) cur[to] = ncp[to];
      }
      cpMove[c * 18 + m] = permToIndex(cur);
    }
  }
  // phase-2 edge tables: representative with U/D edges 0..7 in order, slice 8..11
  for (let e = 0; e < CP_N; e++) {
    indexToPerm(e, 8, cp); // reuse cp as the 8 U/D edge order
    for (let i = 0; i < 8; i++) ep[i] = cp[i];
    for (let i = 8; i < 12; i++) ep[i] = i;
    for (let j = 0; j < 10; j++) {
      const m = P2MOVES[j];
      for (let i = 0; i < 12; i++) nep[i] = ep[i];
      applyMoveArr(ncp, nco, nep, neo, m);
      const ud = new Array(8);
      for (let i = 0; i < 8; i++) ud[i] = nep[i];
      epMove10[e * 10 + j] = permToIndex(ud);
    }
  }
  for (let s = 0; s < SP_N; s++) {
    indexToPerm(s, 4, cp);
    const pos = [8, 9, 10, 11]; // slice positions in order
    for (let i = 0; i < 8; i++) ep[i] = i;
    for (let i = 0; i < 4; i++) ep[pos[i]] = 8 + cp[i];
    for (let j = 0; j < 10; j++) {
      const m = P2MOVES[j];
      for (let i = 0; i < 12; i++) nep[i] = ep[i];
      applyMoveArr(ncp, nco, nep, neo, m);
      const order = new Array(4);
      for (let i = 0; i < 4; i++) order[i] = nep[pos[i]] - 8;
      spMove10[s * 10 + j] = permToIndex(order);
    }
  }
}

// BFS pruning table over a product coordinate.
function buildPrune(nA, nB, nMoves, moveA, moveB, startA, startB) {
  const size = nA * nB;
  const dist = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let qh = 0, qt = 0;
  dist[startA * nB + startB] = 0;
  queue[qt++] = startA * nB + startB;
  while (qh < qt) {
    const idx = queue[qh++];
    const d = dist[idx];
    const a = (idx / nB) | 0; const b = idx % nB;
    for (let m = 0; m < nMoves; m++) {
      const na = moveA[a * nMoves + m];
      const nb = moveB[b * nMoves + m];
      const ni = na * nB + nb;
      if (dist[ni] < 0) { dist[ni] = d + 1; queue[qt++] = ni; }
    }
  }
  return dist;
}

function buildPruningTables() {
  // Solved slice coordinate is 494 (slice edges at positions 8..11), not 0:
  // the phase-1 BFS must root at the solved state (0, 494).
  const SL_SOLVED = 494;
  prTwSl = buildPrune(TW_N, SL_N, 18, twistMove, sliceMove, 0, SL_SOLVED);
  prFlSl = buildPrune(FL_N, SL_N, 18, flipMove, sliceMove, 0, SL_SOLVED);
  prCpSp = buildPrune10(CP_N, SP_N, cpMoveP2, spMove10);
  prEpSp = buildPrune10(CP_N, SP_N, epMove10, spMove10);
}

// 10-move pruning BFS where move tables are indexed by phase-2 move slot j.
function buildPrune10(nA, nB, moveA10, moveB10) {
  const size = nA * nB;
  const dist = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let qh = 0, qt = 0;
  dist[0] = 0; queue[qt++] = 0;
  while (qh < qt) {
    const idx = queue[qh++];
    const d = dist[idx];
    const a = (idx / nB) | 0; const b = idx % nB;
    for (let j = 0; j < 10; j++) {
      const na = moveA10[a * 10 + j];
      const nb = moveB10[b * 10 + j];
      const ni = na * nB + nb;
      if (dist[ni] < 0) { dist[ni] = d + 1; queue[qt++] = ni; }
    }
  }
  return dist;
}

// ---- search ----
let nodeCount = 0;
let nodeLimit = 0;
class NodeLimitError extends Error {}

const h1 = (tw, fl, sl) => {
  const a = prTwSl[tw * SL_N + sl];
  const b = prFlSl[fl * SL_N + sl];
  return a > b ? a : b;
};
const h2 = (cp, ep8, sp) => {
  const a = prCpSp[cp * SP_N + sp];
  const b = prEpSp[ep8 * SP_N + sp];
  return a > b ? a : b;
};

// phase-2 DFS; path2 collects move numbers. Returns true when solved.
function dfs2(cp, ep8, sp, depth, maxDepth, lastFace, path2) {
  if (cp === 0 && ep8 === 0 && sp === 0) return true;
  if (++nodeCount > nodeLimit) throw new NodeLimitError();
  const rem = maxDepth - depth;
  if (rem === 0) return false;
  if (h2(cp, ep8, sp) > rem) return false;
  // order candidate moves by resulting heuristic (ascending)
  const cand = [];
  for (let j = 0; j < 10; j++) {
    const face = P2FACE[j];
    if (face === lastFace) continue;
    if (lastFace >= 0 && OPP[face] === lastFace && face < lastFace) continue;
    const ncp = cpMoveP2[cp * 10 + j];
    const nep = epMove10[ep8 * 10 + j];
    const nsp = spMove10[sp * 10 + j];
    cand.push([h2(ncp, nep, nsp), j, ncp, nep, nsp, face]);
  }
  cand.sort((x, y) => x[0] - y[0]);
  for (const [, j, ncp, nep, nsp, face] of cand) {
    path2.push(P2MOVES[j]);
    if (dfs2(ncp, nep, nsp, depth + 1, maxDepth, face, path2)) return true;
    path2.pop();
  }
  return false;
}

// 10-move corner table (phase-2 slots), derived from cpMove.
let cpMoveP2;
function buildCpMoveP2() {
  cpMoveP2 = new Uint16Array(CP_N * 10);
  for (let c = 0; c < CP_N; c++) for (let j = 0; j < 10; j++) cpMoveP2[c * 10 + j] = cpMove[c * 18 + P2MOVES[j]];
}

// apply one 18-move to the edge permutation array only (in place)
function applyEp(ep, m) {
  const B = BASIC[(m / 3) | 0];
  const times = (m % 3) + 1;
  const tmp = new Array(12);
  for (let k = 0; k < times; k++) {
    for (let to = 0; to < 12; to++) tmp[to] = ep[to];
    for (let to = 0; to < 12; to++) ep[to] = tmp[B.ep[to]];
  }
}

// phase-1 DFS; at depth maxDepth, if in G1, tries phase 2. Returns solution moves or null.
function dfs1(tw, fl, sl, cp, ep, depth, maxDepth, totalLen, lastFace, path1) {
  if (++nodeCount > nodeLimit) throw new NodeLimitError();
  const rem = maxDepth - depth;
  const hv = h1(tw, fl, sl);
  if (hv > rem) return null;
  if (depth === maxDepth) {
    if (hv !== 0) return null;
    // In G1: compute phase-2 coords from the edge array.
    const ud = new Array(8);
    for (let i = 0; i < 8; i++) ud[i] = ep[i];
    const ep8 = permToIndex(ud);
    const order = [];
    for (let i = 0; i < 12; i++) if (ep[i] >= 8) order.push(ep[i] - 8);
    const sp = permToIndex(order);
    const path2 = [];
    if (dfs2(cp, ep8, sp, 0, totalLen - maxDepth, -1, path2)) return path1.concat(path2);
    return null;
  }
  const cand = [];
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && OPP[face] === lastFace && face < lastFace) continue;
    const ntw = twistMove[tw * 18 + m];
    const nfl = flipMove[fl * 18 + m];
    const nsl = sliceMove[sl * 18 + m];
    cand.push([h1(ntw, nfl, nsl), m, ntw, nfl, nsl, face]);
  }
  cand.sort((x, y) => x[0] - y[0]);
  const savedEp = ep.slice();
  for (const [, m, ntw, nfl, nsl, face] of cand) {
    const ncp = cpMove[cp * 18 + m];
    applyEp(ep, m);
    path1.push(m);
    let res = null;
    try {
      res = dfs1(ntw, nfl, nsl, ncp, ep, depth + 1, maxDepth, totalLen, face, path1);
    } finally {
      path1.pop();
      for (let i = 0; i < 12; i++) ep[i] = savedEp[i];
    }
    if (res) return res;
  }
  return null;
}

const PER_CUBE_NODES = 10000000;
const FIND_ATTEMPT_NODES = 800000;
const IMPROVE_ATTEMPT_NODES = 2000000;

// Phase-1 depths in most-likely-first order for a target total length L
// (successful splits cluster near d1 = L - 9). Phase-2 depth stays 8..12.
function d1Order(L) {
  const out = [];
  for (const d1 of [L - 9, L - 10, L - 8, L - 11, L - 7, L - 12, L - 6]) {
    if (d1 >= 0 && d1 <= 12 && L - d1 >= 8 && L - d1 <= 12 && !out.includes(d1)) out.push(d1);
  }
  return out;
}

function solveCube(cube) {
  const { cp, co, ep, eo } = cube;
  if (cp.every((v, i) => v === i) && co.every((v) => v === 0) && ep.every((v, i) => v === i) && eo.every((v) => v === 0)) return [];
  const tw = coToTwist(co);
  const fl = eoToFlip(eo);
  const sl = epToSlice(ep);
  const cpIdx = permToIndex(cp);
  const epArr = ep.slice();
  const lb = h1(tw, fl, sl);
  let spent = 0;
  const attempt = (L, d1, cap) => {
    nodeCount = 0;
    nodeLimit = Math.min(cap, PER_CUBE_NODES - spent);
    try {
      const res = dfs1(tw, fl, sl, cpIdx, epArr.slice(), 0, d1, L, -1, []);
      spent += nodeCount;
      return res;
    } catch (e) {
      if (!(e instanceof NodeLimitError)) throw e;
      spent += nodeCount;
      return null;
    }
  };
  // Phase A: find a solution, trying 20 moves, then 21, then 22.
  let best = null;
  for (const L of [20, 21, 22]) {
    for (const d1 of d1Order(L)) {
      if (spent >= PER_CUBE_NODES) break;
      const res = attempt(L, d1, FIND_ATTEMPT_NODES);
      if (res) { best = res; break; }
    }
    if (best) break;
  }
  // Fallback: one wide attempt at length 22 with whatever budget is left.
  if (!best && spent < PER_CUBE_NODES) {
    for (const d1 of [11, 12, 10]) {
      if (spent >= PER_CUBE_NODES) break;
      const res = attempt(22, d1, PER_CUBE_NODES - spent);
      if (res) { best = res; break; }
    }
  }
  // Phase B: improve the banked solution with the leftover budget.
  while (best && best.length - 1 >= lb) {
    const L = best.length - 1;
    let improved = null;
    for (const d1 of d1Order(L)) {
      if (spent >= PER_CUBE_NODES) break;
      const res = attempt(L, d1, IMPROVE_ATTEMPT_NODES);
      if (res) { improved = res; break; }
    }
    if (improved) best = improved;
    else break;
  }
  return best;
}

// ---- main ----
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildMoveTables();
buildCpMoveP2();
buildPruningTables();

for (const id of readdirSync(I).sort()) {
  const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(text);
  let moves = [];
  if (cube) {
    const sol = solveCube(cube);
    if (sol) moves = sol;
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
