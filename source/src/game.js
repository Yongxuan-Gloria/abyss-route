// ============================================================================
// CS5800 final project: deliver cargo by submarine through the seabed, guided by A*
// ============================================================================
// The world is cut into 3 m cells (4x4x4 density voxels). The submarine sits in one cell facing one of four
// headings. Turning is free; forward / up / down move one cell, so the search graph is the 6-connected grid.
//
// search state = (cell, detections so far): HIT_MAX detections end the mission, so the levels are 0 .. HIT_MAX - 1.
//   A move into a sonar cell goes one level up; a move that would reach HIT_MAX is not in the graph at all. The
//   planner therefore never offers a route that fails at the next sonar, whatever w is (w = 0 included). Every h
//   below ignores the level, so it is a guess about a looser problem and stays admissible and consistent.
//
// step cost (a -> b in direction d) = fuel(a, d, b) + w * sonar(b)
//   fuel  = 1 base, 0.5 with the current of cell a, 2 against it; +1 when b is kelp
//   sonar = 1 when b is covered by a sonar station (each such entry is also one "hit" in the game)
// h modes: Safe = 0.5 x Manhattan (never above the true cost: every step costs >= 0.5)
//          Bold = 2 x Manhattan (can overestimate: fewer expansions, may miss the best route)
//          None = 0 (Dijkstra)
//          Tight = per-direction Manhattan: each axis priced at the cheapest move this sea has in that direction
//                  (admissible and consistent; proof at hTight below)
// h* (the true lowest cost to the goal from every cell) comes from one reverse Dijkstra from the goal over the states;
// hStar shows the level the submarine is on now.

const HIT_MAX = 3, HLV = HIT_MAX; // detections that end the mission; search levels 0 .. HLV - 1
const GS = 3, GX0 = -42, GY0 = -53, GZ0 = -54, GNX = 40, GNY = 14, GNZ = 36, GN = GNX * GNY * GNZ;
const GDX = [1, -1, 0, 0, 0, 0], GDY = [0, 0, 1, -1, 0, 0], GDZ = [0, 0, 0, 0, 1, -1], GOPP = [1, 0, 3, 2, 5, 4];
const GSTEP = [1, -1, GNX, -GNX, GNX * GNY, -GNX * GNY];
// headings: 0 north (-z), 1 east (+x), 2 south (+z), 3 west (-x); yaw = heading * 90°
const HDIR = [5, 0, 4, 1];
const TERR_NAME = ['open water', 'kelp forest', 'rock', 'shipwreck'];
const DIR_NAME = ['east →', 'west ←', 'rising ↑', 'sinking ↓', 'south ↓', 'north ↑'];
const HMODE_NAME = ['Safe', 'Bold', 'None', 'Tight'], HMODE_K = [0.5, 2, 0, 0], HMODE_DESC = ['0.5 × Manhattan', '2 × Manhattan', 'h = 0 (Dijkstra)', 'Σ |Δ| × min step'];
const HMODE_N = HMODE_NAME.length;

const gPass = new Uint8Array(GN), gEdge = new Uint8Array(GN), gTerr = new Uint8Array(GN), gComp = new Uint8Array(GN);
const gCur = new Int8Array(GN), gSon = new Uint8Array(GN);
const gx = (c) => c % GNX, gy = (c) => ((c / GNX) | 0) % GNY, gz = (c) => (c / (GNX * GNY)) | 0;
const gid = (x, y, z) => x + GNX * (y + GNY * z);
const gin = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < GNX && y < GNY && z < GNZ;
const cwx = (c) => GX0 + (gx(c) + 0.5) * GS, cwy = (c) => GY0 + (gy(c) + 0.5) * GS, cwz = (c) => GZ0 + (gz(c) + 0.5) * GS;
const cellAt = (x, y, z) => { const i = floor((x - GX0) / GS), j = floor((y - GY0) / GS), k = floor((z - GZ0) / GS); return gin(i, j, k) ? gid(i, j, k) : -1; };
// neighbour of c in direction d, or -1 off the grid
function gNb(c, d) {
  const x = gx(c) + GDX[d], y = gy(c) + GDY[d], z = gz(c) + GDZ[d];
  return gin(x, y, z) ? c + GSTEP[d] : -1;
}
// can the submarine go from c one cell in direction d? (water on both sides and an open passage between them)
function gCan(c, d) {
  const b = gNb(c, d);
  if (b < 0 || !gPass[c] || !gPass[b]) return -1;
  const lo = d & 1 ? b : c; // the cell on the negative side holds the edge bit
  return gEdge[lo] >> (d >> 1) & 1 ? b : -1;
}

// ---------------------------------------------------------------- grid from the density field (load time)
function buildGrid(D) {
  const vi = (x, y, z) => x + NX * (y + NY * z);
  const bx = (GX0 - OX) / VS, by = (GY0 - OY) / VS, bz = (GZ0 - OZ) / VS;
  const rock = (x, y, z) => D[vi(x, y, z)] > -0.05;
  for (let cz = 0; cz < GNZ; cz++) for (let cy = 0; cy < GNY; cy++) for (let cx = 0; cx < GNX; cx++) {
    const x0 = bx + cx * 4, y0 = by + cy * 4, z0 = bz + cz * 4; let ok = 1;
    // the 3x3x3 voxel core around the cell centre (2.25 m) must be water
    for (let k = 1; k < 4 && ok; k++) for (let j = 1; j < 4 && ok; j++) for (let i = 1; i < 4; i++) if (rock(x0 + i, y0 + j, z0 + k)) { ok = 0; break; }
    const c = gid(cx, cy, cz); gPass[c] = ok; gTerr[c] = ok ? 0 : 2;
  }
  // passages: the 3x3 voxel slab on the shared face must be water too
  for (let cz = 0; cz < GNZ; cz++) for (let cy = 0; cy < GNY; cy++) for (let cx = 0; cx < GNX; cx++) {
    const c = gid(cx, cy, cz); if (!gPass[c]) continue;
    const x0 = bx + cx * 4, y0 = by + cy * 4, z0 = bz + cz * 4; let e = 0;
    if (cx < GNX - 1 && gPass[c + 1]) { let ok = 1; for (let k = 1; k < 4; k++) for (let j = 1; j < 4; j++) if (rock(x0 + 4, y0 + j, z0 + k)) ok = 0; e |= ok; }
    if (cy < GNY - 1 && gPass[c + GNX]) { let ok = 1; for (let k = 1; k < 4; k++) for (let i = 1; i < 4; i++) if (rock(x0 + i, y0 + 4, z0 + k)) ok = 0; e |= ok << 1; }
    if (cz < GNZ - 1 && gPass[c + GNX * GNY]) { let ok = 1; for (let j = 1; j < 4; j++) for (let i = 1; i < 4; i++) if (rock(x0 + i, y0 + j, z0 + 4)) ok = 0; e |= ok << 2; }
    gEdge[c] = e;
  }
  // the sunken ship (a mesh, not part of the density field): its hull blocks the cells it fills
  const Lh = 17, B = 5.6, Dp = 7.6, SX = 59.5, SY = -23, SZ = 6;
  for (let c = 0; c < GN; c++) {
    const lx = cwz(c) - SZ, dx = abs(cwx(c) - SX), dy = cwy(c) - SY;
    if (abs(lx) > Lh + 1.5) continue;
    const hb = B * pow(max(1 - pow(min(abs(lx / Lh), 1), lx < 0 ? 3.6 : 2.6), 0), 0.5) + 1.2;
    if (dx < hb && dy < 2.5 && dy > -Dp - 1) { gPass[c] = 0; gTerr[c] = 3; }
  }
}
// rock meshes from the world generator (ROCKS: x, y, z, radius) are solid like the terrain: a rock blocks a cell when
// it reaches into the cell's 2.25 m core, and closes a passage when it reaches into the 2.25 m square between two cells
function markRocks() {
  const H = 1.125, d2 = (px, py, pz, cx, cy, cz, hx, hy, hz) => {
    const ex = max(abs(px - cx) - hx, 0), ey = max(abs(py - cy) - hy, 0), ez = max(abs(pz - cz) - hz, 0);
    return ex * ex + ey * ey + ez * ez;
  };
  for (let i = 0; i < ROCKS.length; i += 4) {
    const x = ROCKS[i], y = ROCKS[i + 1], z = ROCKS[i + 2], r = ROCKS[i + 3], r2 = r * r;
    const i0 = max(floor((x - r - GX0) / GS) - 1, 0), i1 = min(floor((x + r - GX0) / GS) + 1, GNX - 1);
    const j0 = max(floor((y - r - GY0) / GS) - 1, 0), j1 = min(floor((y + r - GY0) / GS) + 1, GNY - 1);
    const k0 = max(floor((z - r - GZ0) / GS) - 1, 0), k1 = min(floor((z + r - GZ0) / GS) + 1, GNZ - 1);
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
      const c = gid(ii, j, k); if (!gPass[c]) continue;
      const cx = cwx(c), cy = cwy(c), cz = cwz(c), h = GS / 2;
      if (d2(x, y, z, cx, cy, cz, H, H, H) < r2) { gPass[c] = 0; gTerr[c] = 2; gEdge[c] = 0; continue; }
      if (d2(x, y, z, cx + h, cy, cz, 0, H, H) < r2) gEdge[c] &= ~1;
      if (d2(x, y, z, cx, cy + h, cz, H, 0, H) < r2) gEdge[c] &= ~2;
      if (d2(x, y, z, cx, cy, cz + h, H, H, 0) < r2) gEdge[c] &= ~4;
    }
  }
}
// kelp columns from the world generator (KELPCOLS: x, y, z, height) make their cells kelp
function markKelp() {
  markRocks();
  for (let i = 0; i < KELPCOLS.length; i += 4) {
    const x = KELPCOLS[i], y = KELPCOLS[i + 1], z = KELPCOLS[i + 2], h = KELPCOLS[i + 3];
    for (let yy = y + 0.5; yy < y + h; yy += 1) { const c = cellAt(x, yy, z); if (c >= 0 && gPass[c]) gTerr[c] = 1; }
  }
  // the largest connected body of water is where starts and goals go
  const lab = new Int32Array(GN).fill(-1), q = new Int32Array(GN); let best = -1, bestN = 0, nl = 0;
  for (let s = 0; s < GN; s++) {
    if (!gPass[s] || lab[s] >= 0) continue;
    let h = 0, t = 0; q[t++] = s; lab[s] = nl;
    while (h < t) { const c = q[h++]; for (let d = 0; d < 6; d++) { const b = gCan(c, d); if (b >= 0 && lab[b] < 0) { lab[b] = nl; q[t++] = b; } } }
    if (t > bestN) { bestN = t; best = nl; }
    nl++;
  }
  for (let c = 0; c < GN; c++) gComp[c] = lab[c] === best ? 1 : 0;
}

// ---------------------------------------------------------------- search
// preallocated: binary heap with lazy deletion (a state can be pushed again when its g improves)
const HCAP = GN * HLV * 7, hpK = new Float64Array(HCAP), hpV = new Int32Array(HCAP);
let hpN = 0;
function hpPush(k, v) {
  let i = hpN++;
  while (i > 0) { const p = (i - 1) >> 1; if (hpK[p] <= k) break; hpK[i] = hpK[p]; hpV[i] = hpV[p]; i = p; }
  hpK[i] = k; hpV[i] = v;
}
function hpPop() {
  const top = hpV[0], k = hpK[--hpN], v = hpV[hpN]; let i = 0;
  for (;;) {
    let c = 2 * i + 1; if (c >= hpN) break;
    if (c + 1 < hpN && hpK[c + 1] < hpK[c]) c++;
    if (hpK[c] >= k) break;
    hpK[i] = hpK[c]; hpV[i] = hpV[c]; i = c;
  }
  hpK[i] = k; hpV[i] = v; return top;
}

// game state (GM.w: sonar weight, GM.hm: h mode)
const GM = {
  seed: 1, goal: 0, start: 0, pos: 0, head: 0, fuel: 0, fuelMax: 0, hits: 0, steps: 0, spent: 0, state: 'play', msg: '', msgT: 0, msgBad: 0,
  w: 3, hm: 0, showSearch: true, showRadar: true, rv: 1, rvDur: 1, rvHide: false, aimDist: 3, aimCell: -1, aimHit: 0, stations: [],
  // last plan
  path: [], pCost: 0, pFuel: 0, pSonar: 0, pExp: 0, planned: false, lowFuel: false,
};
// search states s = cell + GN x level: g, parent state, generation stamp, 1 open / 2 closed
const qG = new Float64Array(GN * HLV), qPar = new Int32Array(GN * HLV), qStamp = new Uint32Array(GN * HLV), qState = new Uint8Array(GN * HLV);
// the same search seen per cell, for the markers, the replay and the readouts: a cell is open once any of its states
// is, closed (sOrd: at which expansion) once the first of its states is expanded, and sG is the best g of its states
const sG = new Float64Array(GN), sStamp = new Uint32Array(GN), sState = new Uint8Array(GN), sOrd = new Int32Array(GN);
let sGen = 0;
// true lowest cost to the goal per state (hStarK, with w) and per cell at the current level (hStar); fuelStar: the
// least fuel per state (w = 0), which says whether the drop-off can still be reached at all
const hStarK = new Float64Array(GN * HLV), fuelStar = new Float64Array(GN * HLV), hStar = new Float64Array(GN);

const fuelCost = (a, d, b) => (gCur[a] < 0 ? 1 : gCur[a] === d ? 0.5 : gCur[a] === GOPP[d] ? 2 : 1) + (gTerr[b] === 1 ? 1 : 0);
const stepCost = (a, d, b) => fuelCost(a, d, b) + GM.w * gSon[b];
const manh = (a, b) => abs(gx(a) - gx(b)) + abs(gy(a) - gy(b)) + abs(gz(a) - gz(b));
const hOf = (c) => hMode(c, GM.hm);
const hMode = (c, m) => (m === 3 ? hTight(c) : HMODE_K[m] * manh(c, GM.goal));

// ---------------------------------------------------------------- the Tight heuristic
// TIGHT_C[d] = the cheapest single move in direction d anywhere in this sea (fuel + w x sonar, over every legal move;
// tightPrep, after every change of sea or w). With dx, dy, dz the cell steps still needed towards the goal:
//   hTight(n) = |dx| x TIGHT_C[east or west] + |dy| x TIGHT_C[up or down] + |dz| x TIGHT_C[south or north]
// Why it is a fair guess:
//   consistent: take any move n -> n' in direction d, cost c(n, n') >= TIGHT_C[d] (TIGHT_C is a minimum over all
//     moves). Only the term of d's axis changes. Towards the goal it drops by exactly TIGHT_C[d] <= c(n, n'); away
//     from the goal (or past it) it grows, so h(n) - h(n') <= 0 <= c(n, n'). Either way h(n) <= c(n, n') + h(n').
//   admissible: h(goal) = 0, and adding the inequality along the best route n = n0 .. nk = goal gives
//     h(n) <= c(n0, n1) + ... + c(nk-1, nk) = h*(n).
// Why it is tighter than Safe (0.5 x Manhattan): Safe prices every move at 0.5, the price of riding a current. But
// there are no sinking currents at all, so every move down costs at least 1, and horizontal directions no stream
// flows in cost at least 1 too. Tight >= Safe everywhere, so it never expands more cells.
// hAudit (below) checks h <= h* at every cell and h(n) <= c + h(n') on every move after every change.
const TIGHT_C = new Float64Array(6);
function tightPrep() {
  TIGHT_C.fill(Infinity);
  for (let a = 0; a < GN; a++) if (gPass[a]) for (let d = 0; d < 6; d++) { const b = gCan(a, d); if (b >= 0) { const k = stepCost(a, d, b); if (k < TIGHT_C[d]) TIGHT_C[d] = k; } }
  for (let d = 0; d < 6; d++) if (TIGHT_C[d] === Infinity) TIGHT_C[d] = 0; // no move that way at all: no claim
}
function hTight(c) {
  const g = GM.goal, dx = gx(g) - gx(c), dy = gy(g) - gy(c), dz = gz(g) - gz(c);
  return (dx > 0 ? dx * TIGHT_C[0] : -dx * TIGHT_C[1]) + (dy > 0 ? dy * TIGHT_C[2] : -dy * TIGHT_C[3]) + (dz > 0 ? dz * TIGHT_C[4] : -dz * TIGHT_C[5]);
}
// the automatic check: for each h mode, cells where h > h* (not admissible there) and moves where h(n) > c + h(n')
// (not consistent there). Safe and Tight must score 0 / 0: anything else raises the alarm in the cockpit.
const AUD = { cells: 0, moves: 0, over: new Int32Array(HMODE_N), incons: new Int32Array(HMODE_N), worst: new Float64Array(HMODE_N) };
function hAudit() {
  AUD.cells = AUD.moves = 0; AUD.over.fill(0); AUD.incons.fill(0); AUD.worst.fill(0);
  for (let a = 0; a < GN; a++) {
    if (!gPass[a] || hStar[a] === Infinity) continue;
    AUD.cells++;
    for (let m = 0; m < HMODE_N; m++) { const e = hMode(a, m) - hStar[a]; if (e > 1e-9) { AUD.over[m]++; if (e > AUD.worst[m]) AUD.worst[m] = e; } }
    for (let d = 0; d < 6; d++) {
      const b = gCan(a, d); if (b < 0) continue; AUD.moves++;
      const k = stepCost(a, d, b); for (let m = 0; m < HMODE_N; m++) if (hMode(a, m) > k + hMode(b, m) + 1e-9) AUD.incons[m]++;
    }
  }
}

// A record of the search for the step-by-step replay (teach.js). aStar only writes it; nothing in the search reads
// it. Expansion k: cell trC[k] with its g and h; the pushes it made are trNb / trNf (cell, f) from trN0[k] to
// trN0[k + 1]; sOpenAt[c] is the expansion that first put c on the open list (-1: the start).
const trC = new Int32Array(GN * HLV), trG = new Float64Array(GN * HLV), trH = new Float64Array(GN * HLV), trN0 = new Int32Array(GN * HLV + 1);
const trNb = new Int32Array(GN * HLV * 6), trNf = new Float64Array(GN * HLV * 6), sOpenAt = new Int32Array(GN);

// A* from `from` (with GM.hits detections already) to GM.goal. Fills GM.path / pCost / pFuel / pSonar / pExp and
// the per-cell search marks (sState: 1 open, 2 closed, valid where sStamp === sGen).
function aStar(from) {
  sGen++; hpN = 0; let exp = 0, nn = 0, found = -1;
  const goal = GM.goal, s0 = from + GN * min(GM.hits, HLV - 1);
  qG[s0] = 0; qPar[s0] = -1; qStamp[s0] = sGen; qState[s0] = 1;
  sG[from] = 0; sStamp[from] = sGen; sState[from] = 1; sOpenAt[from] = -1; trN0[0] = 0;
  hpPush(hOf(from), s0);
  while (hpN) {
    const s = hpPop();
    if (qState[s] === 2) continue; // stale entry
    const c = s % GN, k = (s / GN) | 0;
    if (dominated(c, k, qG[s])) { qState[s] = 2; continue; } // reached since with fewer detections, as cheaply
    qState[s] = 2;
    if (sState[c] !== 2) { sState[c] = 2; sOrd[c] = exp; }
    exp++;
    trC[exp - 1] = c; trG[exp - 1] = qG[s]; trH[exp - 1] = hOf(c); trN0[exp - 1] = trN0[exp] = nn; // (record)
    if (c === goal) { found = s; break; }
    const gc = qG[s];
    for (let d = 0; d < 6; d++) {
      const b = gCan(c, d); if (b < 0) continue;
      const kb = k + gSon[b]; if (kb >= HLV) continue; // the detection that ends the mission: not a move A* plans
      const t = b + GN * kb, ng = gc + stepCost(c, d, b);
      if (qStamp[t] !== sGen) { qStamp[t] = sGen; qState[t] = 0; qG[t] = Infinity; }
      if (sStamp[b] !== sGen) { sStamp[b] = sGen; sState[b] = 0; sG[b] = Infinity; sOpenAt[b] = exp - 1; }
      if (qState[t] === 2) continue; // closed: not reopened (an overestimating h can therefore miss the best route)
      if (ng < qG[t] - 1e-9 && !dominated(b, kb, ng)) {
        qG[t] = ng; qPar[t] = s; qState[t] = 1;
        if (ng < sG[b]) sG[b] = ng;
        if (sState[b] === 0) sState[b] = 1;
        const h = hOf(b);
        hpPush(ng + h + h * 1e-6, t); // ties: prefer the state nearer the goal
        trNb[nn] = b; trNf[nn++] = ng + h; trN0[exp] = nn; // (record)
      }
    }
  }
  GM.pExp = exp; GM.planned = found >= 0; GM.path = [];
  GM.pCost = GM.pFuel = GM.pSonar = 0;
  if (found < 0) return;
  for (let s = found; s >= 0; s = qPar[s]) GM.path.push(s % GN);
  GM.path.reverse();
  for (let i = 1; i < GM.path.length; i++) {
    const a = GM.path[i - 1], b = GM.path[i], d = dirOf(a, b);
    GM.pFuel += fuelCost(a, d, b); GM.pSonar += gSon[b];
  }
  GM.pCost = qG[found];
}
// (c, k) with cost g is never needed when the same cell is already reached with fewer detections for no more cost:
// every route on from (c, k) is open to (c, j < k) too, at the same cost, so dropping (c, k) loses nothing
function dominated(c, k, g) {
  for (let j = 0; j < k; j++) { const s = c + GN * j; if (qStamp[s] === sGen && qG[s] <= g + 1e-9) return true; }
  return false;
}
const dirOf = (a, b) => { const s = b - a; for (let d = 0; d < 6; d++) if (GSTEP[d] === s) return d; return -1; };

// The pilot's plan: A* with the chosen h and w. If that route needs more fuel than is left while a cheaper one would
// still get there, plan the least-fuel route instead (w = 0 with Safe, which is admissible for fuel alone), so the
// advice never leads into running dry when a way through exists.
function plan() {
  aStar(GM.pos);
  const was = GM.lowFuel; GM.lowFuel = false;
  if (!GM.planned || GM.pFuel <= GM.fuel + 1e-9 || fuelStar[GM.pos + GN * min(GM.hits, HLV - 1)] > GM.fuel + 1e-9) return;
  const w0 = GM.w, hm0 = GM.hm; GM.w = 0; GM.hm = 0; aStar(GM.pos); GM.w = w0; GM.hm = hm0;
  GM.pCost = GM.pFuel + GM.w * GM.pSonar; GM.lowFuel = true;
  if (!was) say2(`Low fuel: the best route needs more than ${fmt(GM.fuel)}. Following the least-fuel route instead.`, 1);
}

// lowest cost from every state to the goal, into out: Dijkstra from the goal states over reversed moves, with sonar
// weight wt. A move a -> b raises the level by gSon[b], so the state before (b, kb) is (a, kb - gSon[b]). free:
// detections never end the mission (one level), the plain lowest cost.
const tcDone = new Uint8Array(GN * HLV);
function costsTo(out, wt, free) {
  out.fill(Infinity); tcDone.fill(0); hpN = 0;
  for (let k = 0; k < (free ? 1 : HLV); k++) { out[GM.goal + GN * k] = 0; hpPush(0, GM.goal + GN * k); }
  while (hpN) {
    const t = hpPop(); if (tcDone[t]) continue; tcDone[t] = 1;
    const b = t % GN, kb = (t / GN) | 0, ka = free ? 0 : kb - gSon[b];
    if (ka < 0) continue; // a sonar cell at level 0 cannot be entered from anywhere
    for (let d = 0; d < 6; d++) {
      const a = gCan(b, d); if (a < 0) continue; // a is next to b; the move a -> b goes in direction GOPP[d]
      const s = a + GN * ka, nd = out[t] + fuelCost(a, GOPP[d], b) + wt * gSon[b];
      if (nd < out[s] - 1e-9) { out[s] = nd; hpPush(nd, s); }
    }
  }
}
// h* per state for this sea and w, the least fuel per state, then the per-cell view at the current level
function trueCosts() {
  costsTo(hStarK, GM.w, false); costsTo(fuelStar, 0, false);
  tightPrep(); hStarSync(); // (tightPrep and the audit depend on the sea and w, like h*)
}
// hStar = h* at the level the submarine is on (called again after each detection), then the h audit against it
function hStarSync() { hStar.set(hStarK.subarray(GN * min(GM.hits, HLV - 1), GN * (min(GM.hits, HLV - 1) + 1))); hAudit(); }

// ---------------------------------------------------------------- a new sea: goal, start, currents, sonar
let gR = 1;
const grnd = () => { gR = (gR + 0x6d2b79f5) | 0; let t = gR; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gri = (n) => (grnd() * n) | 0;
// delivery points (world positions): beside the wreck, the stone whale tail, the pillar with a window, the big arch
const GOALS = [[50, -21, 6], [68, -19, 0], [-5, -36, 3], [19, -22, -26], [0, -38, -30]];
function nearestWater(x, y, z) {
  let best = -1, bd = Infinity;
  for (let c = 0; c < GN; c++) if (gComp[c]) { const d = (cwx(c) - x) ** 2 + (cwy(c) - y) ** 2 * 2 + (cwz(c) - z) ** 2; if (d < bd) { bd = d; best = c; } }
  return best;
}
// line of sight between two cell centres (rock and wreck block sonar; kelp does not)
function los(a, b) {
  const ax = gx(a), ay = gy(a), az = gz(a), dx = gx(b) - ax, dy = gy(b) - ay, dz = gz(b) - az;
  const n = (max(abs(dx), abs(dy), abs(dz)) * 2) | 0;
  for (let i = 1; i < n; i++) {
    const t = i / n, x = round(ax + dx * t), y = round(ay + dy * t), z = round(az + dz * t);
    if (!gPass[gid(x, y, z)]) return false;
  }
  return true;
}
function newSea(seed) {
  GM.seed = seed; gR = seed * 7919 + 17; GM.hits = 0;
  GM.goal = nearestWater(...GOALS[seed === 1 ? 0 : gri(GOALS.length)]);
  // start: a water cell in the main body, far from the goal, not too near the surface
  let start = -1;
  for (let t = 0; t < 4000; t++) {
    const c = gri(GN); if (!gComp[c] || gy(c) > GNY - 3) continue;
    if (manh(c, GM.goal) >= 34 - t / 200) { start = c; break; }
  }
  // (no luck: the main-body cell farthest from the goal, preferring cells away from the surface)
  if (start < 0) for (let c = 0, bd = -1; c < GN; c++) {
    if (!gComp[c]) continue;
    const d = manh(c, GM.goal) + (gy(c) > GNY - 3 ? -GN : 0);
    if (d > bd) { bd = d; start = c; }
  }
  GM.start = start;
  // currents: a few horizontal streams (bands crossing the whole area) and one rising column
  gCur.fill(-1);
  const ns = 3 + gri(2);
  for (let s = 0; s < ns; s++) {
    const d = [0, 1, 4, 5][gri(4)], along = d < 2 ? 0 : 2; // band along x or z
    const pc = 4 + gri((along === 0 ? GNZ : GNX) - 8), hw = 1 + gri(2), yc = 1 + gri(GNY - 4), hh = 1 + gri(3);
    for (let c = 0; c < GN; c++) {
      const p = along === 0 ? gz(c) : gx(c);
      if (abs(p - pc) <= hw && abs(gy(c) - yc) <= hh && gPass[c]) gCur[c] = d;
    }
  }
  { const cx = 4 + gri(GNX - 8), cz = 4 + gri(GNZ - 8); for (let c = 0; c < GN; c++) if (gPass[c] && (gx(c) - cx) ** 2 + (gz(c) - cz) ** 2 <= 4) gCur[c] = 2; }
  // sonar: two stations near the plain fuel-only route (so avoiding them is a real choice), one or two elsewhere
  gSon.fill(0); GM.stations = [];
  const w0 = GM.w, hm0 = GM.hm; GM.w = 0; GM.hm = 0; aStar(start); const P = GM.path.slice(); GM.w = w0; GM.hm = hm0;
  const nst = 3 + gri(2);
  for (let k = 0, tries = 0; k < nst && tries < 400; tries++) {
    let base;
    if (k < 2 && P.length > 8) base = P[(P.length * (k ? 0.68 : 0.36) + gri(5) - 2) | 0];
    else base = gri(GN);
    let x = gx(base) + gri(5) - 2, z = gz(base) + gri(5) - 2;
    if (!gin(x, 0, z)) continue;
    // sit on the seabed below
    let y = gy(base); if (!gPass[gid(x, y, z)]) continue;
    while (y > 0 && gPass[gid(x, y - 1, z)]) y--;
    const st = gid(x, y, z), r = 4 + grnd() * 2;
    if (!gComp[st] || manh(st, start) < r + 2 || manh(st, GM.goal) < r + 2) continue;
    if (GM.stations.some((s) => manh(s.c, st) < 7)) continue;
    GM.stations.push({ c: st, r });
    for (let c = 0; c < GN; c++) {
      if (!gPass[c]) continue;
      const dx = gx(c) - x, dy = gy(c) - y, dz = gz(c) - z;
      if (dx * dx + dy * dy + dz * dz <= r * r && los(st, c)) gSon[c] = 1;
    }
    k++;
  }
  gSon[start] = gSon[GM.goal] = 0;
  // fuel: half as much again as the cheapest-fuel route, plus a little; never less than the least fuel that gets
  // there without a third detection, plus the same little
  costsTo(hStarK, 0, true); const f = hStarK[start]; costsTo(fuelStar, 0, false);
  GM.fuelMax = Math.ceil(max(f * 1.5, fuelStar[start]) + 4);
  restart();
}
function restart() {
  GM.pos = GM.start; GM.fuel = GM.fuelMax; GM.hits = 0; GM.steps = 0; GM.spent = 0; GM.state = 'play';
  // face the way the route leaves
  GM.lowFuel = false; trueCosts(); plan();
  GM.best = hStar[GM.start]; GM.bestW = GM.w; // the cheapest cost from the start (the rating at the end compares with it)
  GM.head = 0;
  if (GM.path.length > 1) { const d = dirOf(GM.path[0], GM.path[1]); const h = HDIR.indexOf(d); if (h >= 0) GM.head = h; }
  say2(`New mission: deliver the cargo to ${goalName()}. Fuel ${GM.fuelMax}.`, 0);
  gAnimSnap(); gDirty = 3; reveal(1.8, true);
}
function replan(dur = 0.45, hide = false) { plan(); gDirty |= 1; reveal(dur, hide); }
// the search grows out from the submarine over `dur` seconds (expansion order), then the route appears
function reveal(dur, hide) { GM.rv = 0; GM.rvDur = dur; GM.rvHide = hide; }
const GOAL_NAMES = ['the shipwreck', "the wreck's stern", 'the whale-tail statue', 'the pillar window', 'the great arch'];
const goalName = () => GOAL_NAMES[GOALS.findIndex((p) => nearestWater(...p) === GM.goal)] || 'the drop-off';
function setW(w) { w = clamp(w, 0, 8); if (w === GM.w) return; GM.w = w; trueCosts(); replan(1.6, true); }
function setHM(m) { GM.hm = (m + HMODE_N) % HMODE_N; replan(1.6, true); }
function say2(m, bad) { GM.msg = m; GM.msgT = 0; GM.msgBad = bad; }

// relative advice for the next step of the plan: 'F' forward, 'L' left, 'R' right, 'B' behind, 'U' up, 'D' down, '' none
function advice() {
  if (GM.state !== 'play' || GM.path.length < 2) return '';
  const d = dirOf(GM.path[0], GM.path[1]);
  if (d === 2) return 'U'; if (d === 3) return 'D';
  const h = HDIR.indexOf(d), r = (h - GM.head + 4) % 4;
  return 'FRBL'[r];
}

// ---------------------------------------------------------------- moving the submarine (animated)
// actions: 'L' 'R' turn, 'F' 'U' 'D' move. One at a time; one more can wait in the queue.
const actQ = [];
const AN = { t: 1, dur: 1, kind: 0, x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, yaw0: 0, yaw1: 0, shake: 0, flash: 0, bump: 0 };
let gYaw = 0, gX = 0, gY = 0, gZ = 0; // animated submarine pose
function gAnimSnap() { gX = cwx(GM.pos); gY = cwy(GM.pos); gZ = cwz(GM.pos); gYaw = GM.head * PI / 2; AN.t = AN.dur = 1; AN.kind = 0; actQ.length = 0; }
function act(a) {
  if (GM.state !== 'play') { if (a) say2('Mission over: press R to restart or N for a new sea.', 1); return; }
  if (actQ.length < 2) actQ.push(a);
}
// The advice is read from the state after the actions already started, so it waits until nothing is queued; then
// the whole step (a turn and its move, or two turns) fits in the queue and nothing is dropped.
function autoStep() {
  if (actQ.length) return;
  const a = advice(); if (!a) return;
  if (a === 'F' || a === 'U' || a === 'D') act(a);
  else if (a === 'L' || a === 'R') { act(a); act('F'); }
  else { act('R'); act('R'); }
}
function startAction(a) {
  AN.t = 0; AN.x0 = AN.x1 = gX; AN.y0 = AN.y1 = gY; AN.z0 = AN.z1 = gZ; AN.yaw0 = AN.yaw1 = gYaw;
  if (a === 'L' || a === 'R') {
    GM.head = (GM.head + (a === 'R' ? 1 : 3)) % 4; AN.yaw1 = gYaw + (a === 'R' ? PI / 2 : -PI / 2); AN.dur = 0.32; AN.kind = 1;
    sfx('turn'); return;
  }
  const d = a === 'U' ? 2 : a === 'D' ? 3 : HDIR[GM.head];
  const b = gCan(GM.pos, d);
  if (b < 0) {
    const n = gNb(GM.pos, d);
    say2(n < 0 ? 'Edge of the operating area: cannot go further.' : `${a === 'U' ? 'Above' : a === 'D' ? 'Below' : 'Ahead'} is ${TERR_NAME[gTerr[n] || 2]}: blocked.`, 1);
    AN.dur = 0.35; AN.kind = 2; AN.bump = 1; AN.shake = max(AN.shake, 0.8); sfx('bump'); return;
  }
  const f = fuelCost(GM.pos, d, b);
  if (f > GM.fuel + 1e-9) { say2(`Not enough fuel: this move needs ${f}, only ${fmt(GM.fuel)} left.`, 1); AN.dur = 0.2; AN.kind = 0; checkStranded(); return; }
  const against = gCur[GM.pos] === GOPP[d];
  GM.fuel -= f; GM.spent += stepCost(GM.pos, d, b); GM.steps++; GM.pos = b;
  AN.x1 = cwx(b); AN.y1 = cwy(b); AN.z1 = cwz(b); AN.dur = against ? 0.8 : f < 1 ? 0.45 : 0.6; AN.kind = 3;
  if (against) AN.shake = max(AN.shake, 0.7);
  sfx(against ? 'slog' : 'move');
  if (gSon[b]) {
    GM.hits++; AN.flash = 1; sfx('ping');
    if (GM.hits < HIT_MAX) hStarSync(); // h* from here is now on the next level
    say2(GM.hits >= 3 ? 'Caught by sonar a third time: exposed!' : `Caught by sonar! (${GM.hits}/3)`, 1);
  } else if (gTerr[b] === 1) say2('Through the kelp forest: +1 fuel.', 0);
  else if (against) say2('Against the current: this move costs 2 fuel.', 0);
  else if (f < 1) say2('Riding the current: only 0.5 fuel.', 0);
  if (GM.pos === GM.goal) { GM.state = 'win'; GM.winT = F[TIME]; say2(`Cargo delivered! ${GM.steps} moves, total cost ${fmt(GM.spent)}.`, 0); sfx('win'); }
  else if (GM.hits >= HIT_MAX) { GM.state = 'lose'; GM.why = 'Caught by sonar 3 times'; sfx('lose'); }
  else checkStranded();
  replan();
}
// out of fuel for every possible move, or the drop-off out of reach: even the least-fuel way there that avoids a
// third detection (fuelStar) needs more fuel than is left, or there is no such way at all
function checkStranded() {
  if (GM.state !== 'play') return;
  let ok = false;
  for (let d = 0; d < 6; d++) { const b = gCan(GM.pos, d); if (b >= 0 && fuelCost(GM.pos, d, b) <= GM.fuel + 1e-9) ok = true; }
  if (!ok) { GM.state = 'lose'; GM.why = 'Out of fuel'; say2('Out of fuel: the submarine cannot move.', 1); sfx('lose'); return; }
  const need = fuelStar[GM.pos + GN * min(GM.hits, HLV - 1)];
  if (need === Infinity) { GM.state = 'lose'; GM.why = 'Every way to the drop-off passes sonar a third time'; say2('No way left to the drop-off without a third detection.', 1); sfx('lose'); }
  else if (need > GM.fuel + 1e-9) { GM.state = 'lose'; GM.why = `Not enough fuel to reach the drop-off (${fmt(need)} needed, ${fmt(GM.fuel)} left)`; say2(`The drop-off is out of reach: it needs at least ${fmt(need)} fuel, ${fmt(GM.fuel)} left.`, 1); sfx('lose'); }
}
const fmt = (v) => (v === Infinity ? '∞' : Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : v.toFixed(1));
const ease = (t) => t * t * (3 - 2 * t);
function gUpdate(dt) {
  if (AN.t < 1) {
    AN.t = min(1, AN.t + dt / AN.dur); const e = DEMO.on && AN.kind === 3 ? AN.t * DEMO_LINEAR + ease(AN.t) * (1 - DEMO_LINEAR) : ease(AN.t); // demo.js: steadier
    gX = AN.x0 + (AN.x1 - AN.x0) * e; gY = AN.y0 + (AN.y1 - AN.y0) * e; gZ = AN.z0 + (AN.z1 - AN.z0) * e; gYaw = AN.yaw0 + (AN.yaw1 - AN.yaw0) * e;
    if (AN.kind === 2) { const s = sin(AN.t * PI) * 0.35; const hd = HDIR[GM.head]; gX = AN.x0 + GDX[hd] * s; gZ = AN.z0 + GDZ[hd] * s; }
  } else if (actQ.length) startAction(actQ.shift());
  AN.shake = max(0, AN.shake - dt * 1.6); AN.flash = max(0, AN.flash - dt * 0.9); GM.msgT += dt;
  if (GM.rv < 1) { GM.rv = min(1, GM.rv + dt / GM.rvDur); gDirty |= 1; }
}

// ---------------------------------------------------------------- what the sprite pass draws
// instances: (x, y, z, size), (r, g, b, kind + fraction); kinds 0 glow, 1 pulsing beacon, 2 sonar shell point,
// 3 holographic cell frame (A* search), 4 current speck, 5 drop-off ring point, 6 drop-off spark, 7 delivery burst
const GI_CAP = 40000, GI = new Float32Array(GI_CAP * 8), GI_AIM = 96;
let giN = GI_AIM, gDirty = 3; // bit 0: everything, bit 1: aim cube
function giPut(x, y, z, s, r, g, b, k) {
  if (giN >= GI_CAP) return; const o = giN++ * 8;
  GI[o] = x; GI[o + 1] = y; GI[o + 2] = z; GI[o + 3] = s; GI[o + 4] = r; GI[o + 5] = g; GI[o + 6] = b; GI[o + 7] = k;
}
const FIB = (() => { const a = [], n = 520, ga = PI * (3 - sqrt(5)); for (let i = 0; i < n; i++) { const y = 1 - 2 * (i + 0.5) / n, r = sqrt(1 - y * y), t = ga * i; a.push(cos(t) * r, y, sin(t) * r); } return a; })();
function gBuild() {
  giN = GI_AIM;
  // goal: a teal-gold glow, two gold rings turning opposite ways on the cell's floor and half way up, and sparks
  // spiralling up a column of light high enough to see from across the sea (the shader animates all of it)
  const gl = GM.goal, dX = cwx(gl), dY = cwy(gl), dZ = cwz(gl), floorY = dY - GS / 2 + 0.1;
  giPut(dX, dY, dZ, 1.6, 0.4, 2.2, 1.6, 1.5);
  for (let i = 1; i < 4; i++) giPut(dX, dY + i * 0.9, dZ, 0.5 - i * 0.08, 0.3, 1.4, 1.1, 1.25);
  if (GM.state !== 'win') {
    for (let i = 0; i < 40; i++) giPut(dX, floorY, dZ, 0.16, 1.45, 0, 1, 5 + i / 40);
    for (let i = 0; i < 28; i++) giPut(dX, floorY, dZ, 0.12, 1.0, GS * 0.55, -1.6, 5 + i / 28);
    for (let i = 0; i < 48; i++) giPut(dX, floorY, dZ, 0.15, i * 2.39996, 0.25 + (i % 5) * 0.22, 16, 6 + i / 48);
  }
  // delivered: a burst of light from the drop-off
  if (GM.state === 'win') for (let i = 0; i < FIB.length; i += 9) giPut(dX, dY, dZ, GM.winT, FIB[i], FIB[i + 1], FIB[i + 2], 7);
  // route: gold beacons, bigger at turns, darker further along
  const P = GM.path, rvDone = GM.rv >= 1, rvN = rvDone ? Infinity : GM.pExp * (1 - (1 - GM.rv) * (1 - GM.rv));
  if (GM.state === 'play' && (rvDone || !GM.rvHide) && !(RP.on && rpK() < rpN())) for (let i = 1; i < P.length; i++) {
    const c = P[i], turn = i + 1 < P.length && dirOf(P[i - 1], c) !== dirOf(c, P[i + 1]);
    const f = 0.2 + 1.5 * exp(-(i - 1) / 8);
    giPut(cwx(c), cwy(c), cwz(c), turn ? 0.42 : 0.24, 1.0 * f, 0.66 * f, 0.2 * f, 1 + (i % 16) / 16);
    // a faint trail between beacons
    const n = P[i - 1]; giPut((cwx(c) + cwx(n)) / 2, (cwy(c) + cwy(n)) / 2, (cwz(c) + cwz(n)) / 2, 0.1, 0.45 * f, 0.3 * f, 0.08 * f, 1);
  }
  // sonar: stations, the expanding sweep shells, and the covered cells as faint red specks
  for (const s of GM.stations) {
    const x = cwx(s.c), y = cwy(s.c) - 1.2, z = cwz(s.c);
    giPut(x, y, z, 0.6, 1.6, 0.12, 0.06, 1.5);
    for (let i = 0; i < FIB.length; i += 3) giPut(x, y, z, s.r * GS, FIB[i], FIB[i + 1], FIB[i + 2], 2 + (s.c % 7) / 7);
  }
  for (let c = 0; c < GN; c++) if (gSon[c]) giPut(cwx(c), cwy(c), cwz(c), 0.09, 0.42, 0.04, 0.02, 0);
  // A* search as holographic cell frames, in expansion order: closed cyan (the newest ones bright, the search's
  // leading edge), still-open amber once the search is complete
  if (GM.showSearch && RP.on) rpBuild(); // the step-by-step replay (teach.js) instead
  else if (GM.showSearch) for (let c = 0; c < GN; c++) {
    if (sStamp[c] !== sGen || c === GM.pos) continue;
    if (sState[c] === 2) {
      if (sOrd[c] > rvN) continue;
      // only the leading edge of a running search gets a frame; what it leaves behind is a faint speck
      const edge = rvDone ? 0 : max(0, 1 - (rvN - sOrd[c]) / 60);
      if (edge > 0) giPut(cwx(c), cwy(c), cwz(c), 0.8, 0.25 * edge, 0.75 * edge, 0.8 * edge, 3);
      giPut(cwx(c), cwy(c), cwz(c), 0.1, 0.05, 0.28, 0.34, 0);
    } else if (sState[c] === 1 && rvDone) giPut(cwx(c), cwy(c), cwz(c), 0.12, 0.45, 0.28, 0.05, 0);
  }
}
// the aimed-at cell's edges as dotted lines (first GI_AIM slots)
function gBuildAim() {
  GI.fill(0, 0, GI_AIM * 8);
  const c = GM.aimCell; if (c < 0) return;
  const x0 = GX0 + gx(c) * GS, y0 = GY0 + gy(c) * GS, z0 = GZ0 + gz(c) * GS;
  const col = GM.aimHit ? [1.2, 0.5, 0.3] : [0.5, 1.3, 0.9];
  let n = 0;
  for (let e = 0; e < 12; e++) {
    const ax = e >> 2, a = e & 1, b = (e >> 1) & 1;
    for (let k = 0; k < 8; k++) {
      const t = (k + 0.5) / 8, p = [0, 0, 0];
      p[ax] = t; p[(ax + 1) % 3] = a; p[(ax + 2) % 3] = b;
      const o = n++ * 8; GI[o] = x0 + p[0] * GS; GI[o + 1] = y0 + p[1] * GS; GI[o + 2] = z0 + p[2] * GS; GI[o + 3] = 0.07;
      GI[o + 4] = col[0]; GI[o + 5] = col[1]; GI[o + 6] = col[2]; GI[o + 7] = 0;
    }
  }
}
// crosshair: walk the view ray to GM.aimDist cells, stopping at the first cell the submarine cannot enter
function gAim(cx, cy, cz, fx, fy, fz) {
  let cell = -1, hit = 0;
  for (let t = 0.2; t <= GM.aimDist * GS + 1e-3; t += 0.25) {
    const c = cellAt(cx + fx * t, cy + fy * t, cz + fz * t);
    if (c < 0) break;
    cell = c; if (!gPass[c]) { hit = 1; break; }
  }
  if (cell !== GM.aimCell || hit !== GM.aimHit) { GM.aimCell = cell; GM.aimHit = hit; gDirty |= 2; }
}

// ---------------------------------------------------------------- sound effects (Web Audio, made on the spot)
function sfx(k) {
  if (!AC || muted) return;
  const t = AC.currentTime, o = (type, f0, f1, dur, vol, at = 0, q) => {
    const os = new OscillatorNode(AC, { type, frequency: f0 }), g = new GainNode(AC, { gain: 0 });
    os.connect(g); g.connect(q || OUT);
    os.frequency.setValueAtTime(f0, t + at); os.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
    g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(vol, t + at + 0.01); g.gain.exponentialRampToValueAtTime(1e-4, t + at + dur);
    os.start(t + at); os.stop(t + at + dur + 0.05);
  };
  if (k === 'ping') { o('sine', 1320, 1300, 0.16, 0.5); o('sine', 1320, 1300, 0.16, 0.5, 0.22); o('square', 660, 650, 0.12, 0.05, 0.22); }
  else if (k === 'bump') { o('sine', 90, 40, 0.35, 0.7); o('triangle', 160, 60, 0.2, 0.25); }
  else if (k === 'turn') o('sawtooth', 180, 260, 0.28, 0.035);
  else if (k === 'move') { o('sawtooth', 55, 70, 0.55, 0.06); o('sine', 110, 140, 0.5, 0.08); }
  else if (k === 'slog') { o('sawtooth', 45, 40, 0.8, 0.09); o('sine', 70, 60, 0.8, 0.12); }
  else if (k === 'click') o('square', 2400, 1800, 0.03, 0.04);
  else if (k === 'win') [523, 659, 784, 1046].forEach((f, i) => o('sine', f, f, 0.6, 0.18, i * 0.13));
  else if (k === 'lose') [0, 0.35, 0.7].forEach((a) => o('square', 440, 300, 0.3, 0.07, a));
}
