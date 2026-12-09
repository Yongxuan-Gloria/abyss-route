// Headless check of the search in game.js on small synthetic seas (no browser, no WebGPU): npm test
//   1. random seas: Safe, Tight and None match a plain Dijkstra over (cell, detections); Bold is never cheaper;
//      every route is legal, its cost adds up, and it never reaches a third detection
//   2. a corridor where the straight line crosses three sonar cells
//   3. low fuel: plan() switches to the least-fuel route when the best route needs more than is left
//   4. checkStranded: out of fuel for the drop-off, or no way there without a third detection
//   5. Space (autoStep) never adds to a queue that is not empty
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (f) => readFileSync(path.join(src, f), 'utf8');

const prelude = `
const ROCKS = [], KELPCOLS = []; let AC = null, muted = true, gDirtyX = 0;
const DEMO = { on: false }, DEMO_LINEAR = 0; const RP = { on: false }; const rpK = () => 0, rpN = () => 0, rpBuild = () => {};
`;

const test = `
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
// independent reference: Dijkstra over (cell, detections) from the start, plain arrays, no heap tricks
function refCost(from, k0) {
  const N = GN * HIT_MAX, dist = new Float64Array(N).fill(Infinity), done = new Uint8Array(N);
  dist[from + GN * k0] = 0;
  for (;;) {
    let u = -1, bd = Infinity;
    for (let i = 0; i < N; i++) if (!done[i] && dist[i] < bd) { bd = dist[i]; u = i; }
    if (u < 0) return Infinity;
    const c = u % GN, k = (u / GN) | 0; if (c === GM.goal) return bd; done[u] = 1;
    for (let d = 0; d < 6; d++) { const b = gCan(c, d); if (b < 0) continue; const kb = k + gSon[b]; if (kb >= HIT_MAX) continue;
      const v = b + GN * kb, nd = bd + stepCost(c, d, b); if (nd < dist[v]) dist[v] = nd; }
  }
}
function pathCheck(tag) {
  const P = GM.path; let cost = 0, fuel = 0, hits = GM.hits;
  for (let i = 1; i < P.length; i++) { const d = dirOf(P[i - 1], P[i]); ok(d >= 0 && gCan(P[i - 1], d) === P[i], tag + ' illegal move');
    cost += stepCost(P[i - 1], d, P[i]); fuel += fuelCost(P[i - 1], d, P[i]); hits += gSon[P[i]]; }
  ok(hits < HIT_MAX, tag + ' route reaches a third detection (' + hits + ')');
  ok(Math.abs(cost - GM.pCost) < 1e-6, tag + ' pCost mismatch ' + cost + ' vs ' + GM.pCost);
  ok(P[0] === GM.pos && P[P.length - 1] === GM.goal, tag + ' endpoints');
  return { cost, fuel, hits };
}
let tr = 12345; const trnd = () => ((tr = (tr * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
function randomSea(pBlock, pSon) {
  gPass.fill(0); gEdge.fill(0); gTerr.fill(2); gCur.fill(-1); gSon.fill(0); gComp.fill(0);
  // a small 10 x 3 x 10 box in the corner keeps the reference Dijkstra quick
  for (let z = 0; z < 10; z++) for (let y = 0; y < 3; y++) for (let x = 0; x < 10; x++) { const c = gid(x, y, z); if (trnd() > pBlock) { gPass[c] = 1; gTerr[c] = trnd() < 0.1 ? 1 : 0; } }
  for (let c = 0; c < GN; c++) if (gPass[c]) { let e = 0; const x = gx(c), y = gy(c), z = gz(c);
    if (x < 9 && gPass[c + 1]) e |= 1; if (y < 2 && gPass[c + GNX]) e |= 2; if (z < 9 && gPass[c + GNX * GNY]) e |= 4; gEdge[c] = e;
    if (trnd() < 0.3) gCur[c] = [0, 1, 2, 4, 5][(trnd() * 5) | 0]; if (trnd() < pSon) gSon[c] = 1; }
}
// --- 1. random seas: optimal modes equal the reference, Bold is never cheaper, every route is legal and survivable
let trials = 0, differs = 0;
for (let t = 0; t < 150; t++) {
  randomSea(0.2, 0.25);
  const cells = []; for (let c = 0; c < GN; c++) if (gPass[c]) cells.push(c);
  GM.goal = cells[(trnd() * cells.length) | 0]; GM.start = GM.pos = cells[(trnd() * cells.length) | 0];
  gSon[GM.goal] = gSon[GM.pos] = 0; if (GM.goal === GM.pos) continue;
  GM.w = [0, 1, 3][t % 3]; GM.hits = t % 3; GM.fuel = 1e9; GM.state = 'play';
  trueCosts();
  const ref = refCost(GM.pos, GM.hits);
  ok(Math.abs((hStar[GM.pos] === Infinity ? 1e18 : hStar[GM.pos]) - (ref === Infinity ? 1e18 : ref)) < 1e-6, 'hStar vs reference t=' + t);
  for (let m = 0; m < 4; m++) {
    GM.hm = m; aStar(GM.pos);
    ok(GM.planned === (ref < Infinity), 'found mismatch t=' + t + ' m=' + m);
    if (!GM.planned) continue;
    pathCheck('t=' + t + ' m=' + m);
    if (m !== 1) ok(Math.abs(GM.pCost - ref) < 1e-6, 'not optimal t=' + t + ' m=' + m + ' ' + GM.pCost + ' vs ' + ref);
    else ok(GM.pCost >= ref - 1e-6, 'Bold cheaper than optimal?');
  }
  ok(AUD.over[0] === 0 && AUD.over[3] === 0 && AUD.incons[0] === 0 && AUD.incons[3] === 0, 'audit Safe/Tight t=' + t);
  // does the constraint change anything vs. the free problem?
  const free = new Float64Array(GN * HIT_MAX); costsTo(free, GM.w, true); if (ref < Infinity && Math.abs(free[GM.pos] - ref) > 1e-6) differs++;
  trials++;
}
console.log('random seas:', trials, 'checked; constraint changed the best cost in', differs);

// --- 2. a hand-made case: the straight line crosses 3 sonar cells, the detour is long
function corridor() {
  gPass.fill(0); gEdge.fill(0); gTerr.fill(2); gCur.fill(-1); gSon.fill(0);
  for (let x = 0; x < 12; x++) for (let z = 0; z < 3; z++) { const c = gid(x, 0, z); gPass[c] = 1; gTerr[c] = 0; }
  for (let c = 0; c < GN; c++) if (gPass[c]) { let e = 0; if (gx(c) < 11 && gPass[c + 1]) e |= 1; if (gz(c) < 2 && gPass[c + GNX * GNY]) e |= 4; gEdge[c] = e; }
  for (const x of [3, 6, 9]) gSon[gid(x, 0, 0)] = 1;          // three sonar cells on the straight row z = 0
  for (const x of [3, 6, 9]) gSon[gid(x, 0, 1)] = 1;          // and on row z = 1, so only row z = 2 is clear
  GM.start = GM.pos = gid(0, 0, 0); GM.goal = gid(11, 0, 0);
}
corridor(); GM.w = 0; GM.hm = 0; GM.fuel = 1e9; GM.state = 'play';
for (const h of [0, 1, 2]) {
  GM.hits = h; trueCosts(); aStar(GM.pos); const p = pathCheck('corridor hits=' + h);
  console.log('corridor w=0, already detected ' + h + ': route crosses ' + (p.hits - h) + ' sonar, fuel ' + p.fuel);
}
// free (old) behaviour on the same corridor, for comparison
{ const free = new Float64Array(GN * HIT_MAX); GM.hits = 0; costsTo(free, 0, true); console.log('corridor free problem cost (old planner):', free[GM.pos], '(straight through 3 sonar)'); }

// --- 3. low fuel: with w = 8 the route avoids the single sonar cell by a detour; with too little fuel plan() switches
corridor(); gSon.fill(0); gSon[gid(5, 0, 0)] = 1; GM.w = 8; GM.hm = 0; GM.hits = 0; GM.state = 'play'; GM.fuel = 1e9; trueCosts(); aStar(GM.pos);
const wantFuel = GM.pFuel, least = fuelStar[GM.pos];
console.log('w=8 route fuel', wantFuel, 'least fuel', least);
GM.fuel = (wantFuel + least) / 2; GM.lowFuel = false; plan();
ok(GM.lowFuel && GM.pFuel <= GM.fuel + 1e-9, 'low-fuel fallback'); pathCheck('lowfuel');
console.log('fuel', GM.fuel, '-> fallback route fuel', GM.pFuel, 'lowFuel', GM.lowFuel, 'msg:', GM.msg);
GM.fuel = 1e9; plan(); ok(!GM.lowFuel, 'no fallback with plenty of fuel');

// --- 4. checkStranded: out of reach
GM.fuel = least - 0.5; GM.state = 'play'; checkStranded(); ok(GM.state === 'lose', 'impossible mission not detected'); console.log('stranded:', GM.state, '|', GM.why);
GM.fuel = least; GM.state = 'play'; checkStranded(); ok(GM.state === 'play', 'false alarm at exactly enough fuel');
GM.hits = 2; trueCosts(); for (const x of [0,1,2]) gSon[gid(10, 0, x)] = 1; trueCosts(); GM.fuel = 1e9; GM.state = 'play'; checkStranded();
ok(GM.state === 'lose', 'no route without third detection not detected'); console.log('blocked by sonar:', GM.state, '|', GM.why);

// --- 5. autoStep never drops or duplicates
corridor(); GM.w = 3; GM.hits = 0; GM.state = 'play'; GM.fuel = 1e9; GM.head = 0; trueCosts(); plan();
actQ.length = 0; autoStep(); const n1 = actQ.length; autoStep(); ok(actQ.length === n1, 'autoStep added to a non-empty queue');
console.log('autoStep queue after two presses:', JSON.stringify(actQ));

console.log(fails ? fails + ' FAILURES' : 'ALL OK'); if (fails) process.exitCode = 1;
`;
const code = prelude + read('math.js') + '\n' + read('game.js') + '\n' + test;
vm.runInThisContext(code, { filename: 'bundle.js' });
