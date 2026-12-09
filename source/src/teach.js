// ============================================================================
// A* teaching tools: the search replayed step by step, the h modes side by side, the h / h* heat map
// ============================================================================
// Nothing here changes the search, the costs or the rules. The replay reads the record aStar keeps (game.js trC,
// trNb, sOpenAt ..); the comparison runs the same aStar once per h mode and then re-plans with the pilot's own mode,
// so the route, the markers and the search marks are exactly what they were.

// ---------------------------------------------------------------- tuning
const RP_RATE = 5;                 // expansions per second at 1x
const RP_SPEEDS = [1, 4, 16];      // the speeds L cycles through
const RP_TRAIL = 24;               // the last this many expanded cells keep a fading frame (the search's leading edge)
const CMP_REPS = 3;                // timing: best of this many runs per mode (B, a new sea, a change of w); 1 after a move
const CMP_COL = ['#7ff3ff', '#ff6b6b', '#c79bff', '#8ff0b0']; // route colours on the maps: Safe, Bold, None, Tight
const HEAT_ALPHA = 0.6;            // opacity of the h / h* heat map on the tactical maps

// ---------------------------------------------------------------- step-by-step replay
// RP.k: expansions done (a float while playing). At k, the closed cells are those expanded before k, the open ones
// were put on the list before k and not yet expanded, and the newest is trC[k - 1] with the pushes it made.
const RP = { on: false, k: 0, play: false, sp: 0, gen: -1, last: -1 };
const rpK = () => RP.k | 0;
const rpN = () => GM.pExp;
const rpClosed = (c) => sStamp[c] === sGen && sState[c] === 2 && sOrd[c] < rpK();
const rpOpen = (c) => sStamp[c] === sGen && sOpenAt[c] < rpK() && !(sState[c] === 2 && sOrd[c] < rpK());
const rpCur = () => (RP.on && rpK() > 0 ? trC[rpK() - 1] : -1);
function rpSet(on) {
  RP.on = on; RP.gen = sGen;
  if (on) { RP.k = 0; RP.play = true; GM.rv = 1; GM.showSearch = true; say2('Search replay: K play / pause · , . step · L speed · > end · F close', 0); }
  gDirty |= 1;
}
const rpToggle = () => rpSet(!RP.on);
function rpPlay() { if (!RP.on) { rpSet(true); return; } if (rpK() >= rpN()) RP.k = 0; RP.play = !RP.play; }
function rpStepBy(n) { if (!RP.on) rpSet(true); RP.play = false; RP.k = clamp(rpK() + n, 0, rpN()); gDirty |= 1; }
function rpTo(k) { if (!RP.on) rpSet(true); RP.play = false; RP.k = clamp(k, 0, rpN()); gDirty |= 1; }
function rpSpeed() { if (!RP.on) rpSet(true); RP.sp = (RP.sp + 1) % RP_SPEEDS.length; }
// per frame (main.js): advance, and start over when the search itself was re-run (a move, a new w or h mode)
function rpTick(dt) {
  if (!RP.on) return;
  if (RP.gen !== sGen) { RP.gen = sGen; RP.k = 0; RP.play = true; }
  if (RP.play) { RP.k = min(rpN(), RP.k + dt * RP_RATE * RP_SPEEDS[RP.sp]); if (RP.k >= rpN()) RP.play = false; }
  if (rpK() !== RP.last) { RP.last = rpK(); gDirty |= 1; }
}
// the replay's part of the marker list (game.js gBuild): closed cyan specks with a fading frame on the newest,
// open amber specks, the cell being expanded in a bright white frame, the cells it just pushed in amber frames
function rpBuild() {
  const k = rpK();
  for (let c = 0; c < GN; c++) {
    if (sStamp[c] !== sGen || c === GM.pos) continue;
    if (rpClosed(c)) {
      const e = 1 - (k - 1 - sOrd[c]) / RP_TRAIL;
      if (e > 0) giPut(cwx(c), cwy(c), cwz(c), 0.8, 0.25 * e, 0.75 * e, 0.8 * e, 3);
      giPut(cwx(c), cwy(c), cwz(c), 0.1, 0.05, 0.28, 0.34, 0);
    } else if (rpOpen(c)) giPut(cwx(c), cwy(c), cwz(c), 0.14, 0.7, 0.42, 0.06, 0);
  }
  if (k < 1) return;
  const c = trC[k - 1];
  giPut(cwx(c), cwy(c), cwz(c), 1.0, 1.5, 1.7, 1.7, 3); giPut(cwx(c), cwy(c), cwz(c), 0.35, 1.2, 1.4, 1.4, 0);
  for (let j = trN0[k - 1]; j < trN0[k]; j++) { const b = trNb[j]; giPut(cwx(b), cwy(b), cwz(b), 0.72, 1.3, 0.8, 0.15, 3); }
}

// ---------------------------------------------------------------- the h modes side by side
// One aStar per mode from where the submarine is now: cost, cells expanded, moves, the gap to h* (the true best),
// and the time it took. Re-run when the sea, w or the submarine's cell changes while the panel is open.
const CMP = { on: false, key: '', w: -1, seed: -1, hs: 0, res: [], path: [], len: new Int32Array(HMODE_N) };
for (let m = 0; m < HMODE_N; m++) { CMP.res.push({ found: false, cost: 0, exp: 0, steps: 0, ms: 0 }); CMP.path.push(new Int32Array(GN)); }
function cmpRun(reps) {
  const hm0 = GM.hm, keep = RP.gen === sGen;
  for (let m = 0; m < HMODE_N; m++) {
    GM.hm = m; let best = Infinity;
    for (let r = 0; r < reps; r++) { const t0 = performance.now(); aStar(GM.pos); best = min(best, performance.now() - t0); }
    const R = CMP.res[m]; R.found = GM.planned; R.cost = GM.pCost; R.exp = GM.pExp; R.steps = max(0, GM.path.length - 1); R.ms = best;
    CMP.len[m] = GM.path.length; CMP.path[m].set(GM.path);
  }
  GM.hm = hm0; aStar(GM.pos); // the pilot's own plan back (same search, same marks)
  if (keep) RP.gen = sGen;
  CMP.hs = hStar[GM.pos];
}
function cmpTick() {
  if (!CMP.on || GM.state !== 'play') return;
  const key = `${GM.seed} ${GM.goal} ${GM.w} ${GM.pos}`;
  if (key === CMP.key) return;
  const big = GM.w !== CMP.w || GM.seed !== CMP.seed;
  CMP.key = key; CMP.w = GM.w; CMP.seed = GM.seed;
  cmpRun(big ? CMP_REPS : 1);
}
function cmpToggle() { CMP.on = !CMP.on; CMP.key = ''; if (CMP.on) say2('Comparing the h modes from here. Change w ([ ]) to see them shift.', 0); }

// ---------------------------------------------------------------- h / h* heat map
const HEAT = { on: false };
// colour of a cell by r = h / h*: dark blue (h tells A* nothing) .. green (h = h*, perfect); red: over (not admissible)
function heatCol(r) {
  if (r > 1 + 1e-9) { const k = min(1, (r - 1) * 2); return `rgba(${255},${90 - 60 * k | 0},${70 - 50 * k | 0},${HEAT_ALPHA})`; }
  const k = clamp(r, 0, 1); return `rgba(${20 + 60 * k | 0},${40 + 190 * k | 0},${120 + 40 * (1 - k) | 0},${HEAT_ALPHA})`;
}
function heatCell(c, cc, sx, sy, S) {
  if (!HEAT.on || !gPass[cc] || hStar[cc] === Infinity) return;
  const hs = hStar[cc], r = hs > 0 ? hOf(cc) / hs : 1;
  c.fillStyle = heatCol(r); c.fillRect(sx - S / 2, sy - S / 2, S, S);
}

// ---------------------------------------------------------------- cockpit parts
// the green screen (replaces the f = g + h readout while the replay runs): the cell being expanded, its g, h, f,
// and the cells it put on the open list with their f
function rpPanel(c) {
  const w = 380, h = 330, x = VW - 92 - w, y = VH * 0.46 - 190, k = rpK(), n = rpN(), G = '#7dffb0', GD = 'rgba(125,255,176,.6)';
  ckRR(c, x, y, w, h, 12); c.fillStyle = 'rgba(2,26,14,.78)'; c.fill(); c.strokeStyle = 'rgba(125,255,176,.55)'; c.lineWidth = 1.2; ckGlow(c, 'rgba(125,255,176,.45)', 12); c.stroke(); ckNoGlow(c);
  c.fillStyle = 'rgba(125,255,176,.03)'; for (let yy = y + 4; yy < y + h - 4; yy += 3) c.fillRect(x + 4, yy, w - 8, 1);
  ckLbl(c, `A* replay · ${HMODE_NAME[GM.hm]} · ${RP_SPEEDS[RP.sp]}×  ${RP.play ? '▶' : '❚❚'}`, x + 18, y + 22, 'left', G);
  ckTxt(c, `step ${k.toLocaleString('en-US')} / ${n.toLocaleString('en-US')}`, x + w - 18, y + 22, 12.5, GD, 'right', 650);
  c.fillStyle = 'rgba(125,255,176,.18)'; c.fillRect(x + 18, y + 38, w - 36, 4); c.fillStyle = G; c.fillRect(x + 18, y + 38, (w - 36) * (n ? k / n : 0), 4);
  if (k < 1) {
    ckTxt(c, 'The start cell is the only open cell.', x + 18, y + 74, 15, G, 'left', 600);
    ckTxt(c, 'K play · . step · > end', x + 18, y + 100, 13, GD, 'left', 550);
  } else {
    const cc = trC[k - 1], g = trG[k - 1], hh = trH[k - 1];
    ckTxt(c, `expanding ${TERR_NAME[gTerr[cc]]} cell (${gx(cc)}, ${gy(cc)}, ${gz(cc)})${cc === GM.goal ? ' · the goal: done' : ''}`, x + 18, y + 62, 12.5, GD, 'left', 600);
    [['g', fmt(g)], ['h', fmt(hh)], ['f = g + h', fmt(g + hh)]].forEach(([l, v], i) => {
      const xx = x + 18 + i * 110; ckTxt(c, l, xx, y + 86, 12, GD, 'left', 650); ckGlow(c, 'rgba(125,255,176,.5)', 10); ckTxt(c, v, xx, y + 114, i === 2 ? 30 : 26, G, 'left', 800); ckNoGlow(c);
    });
    const j0 = trN0[k - 1], j1 = trN0[k];
    ckLbl(c, j1 > j0 ? `put on the open list (${j1 - j0})` : 'no neighbour improved', x + 18, y + 148, 'left', GD, 10.5);
    for (let j = j0, r = 0; j < j1; j++, r++) {
      const b = trNb[j], d = dirOf(cc, b), yy = y + 172 + r * 22, nw = sOpenAt[b] === k - 1;
      ckTxt(c, `${DIR_NAME[d]}`, x + 18, yy, 13, G, 'left', 600);
      ckTxt(c, nw ? 'new' : 'better g', x + 128, yy, 11.5, nw ? GD : '#ffd27a', 'left', 650);
      ckTxt(c, `f ${fmt(trNf[j])}`, x + w - 18, yy, 14, G, 'right', 750);
    }
  }
  ckTxt(c, 'K play/pause  ·  , . step  ·  L speed  ·  < > start/end  ·  F close', x + w / 2, y + h - 16, 11, GD, 'center', 550);
}
// the comparison table (top left)
function cmpPanel(c) {
  if (!CMP.on) return;
  const x = 40, y = 100, w = 600, rh = 23, h = 70 + HMODE_N * rh + 52;
  ckRR(c, x, y, w, h, 12); c.fillStyle = 'rgba(2,14,20,.84)'; c.fill(); c.strokeStyle = 'rgba(127,243,255,.45)'; c.lineWidth = 1; c.stroke();
  ckLbl(c, `h modes from here · w = ${GM.w} · B to close`, x + 18, y + 20);
  ckTxt(c, `true best h* = ${fmt(CMP.hs)}`, x + w - 18, y + 20, 13, '#9ff6ff', 'right', 700);
  const cols = [['mode', 18, 'left'], ['route cost', 250, 'right'], ['expanded', 340, 'right'], ['moves', 405, 'right'], ['vs h*', 505, 'right'], ['time', 582, 'right']];
  cols.forEach(([l, cx, al]) => ckLbl(c, l, x + cx, y + 42, al, C_MUTE, 10));
  for (let m = 0; m < HMODE_N; m++) {
    const R = CMP.res[m], yy = y + 64 + m * rh, on = GM.hm === m;
    if (on) { c.fillStyle = 'rgba(127,243,255,.08)'; c.fillRect(x + 8, yy - rh / 2, w - 16, rh); }
    c.fillStyle = CMP_COL[m]; c.fillRect(x + 18, yy - 2, 16, 4);
    ckTxt(c, HMODE_NAME[m], x + 42, yy, 14, C_INK, 'left', 750); ckTxt(c, HMODE_DESC[m], x + 92, yy, 11.5, C_MUTE, 'left', 500);
    if (!R.found) { ckTxt(c, 'no route', x + 250, yy, 14, C_RED, 'right', 700); continue; }
    const gap = R.cost - CMP.hs, opt = gap < 1e-6;
    ckTxt(c, fmt(R.cost), x + 250, yy, 15, C_INK, 'right', 750);
    ckTxt(c, R.exp.toLocaleString('en-US'), x + 340, yy, 15, C_INK, 'right', 650);
    ckTxt(c, String(R.steps), x + 405, yy, 15, C_INK, 'right', 650);
    ckTxt(c, opt ? '✓ optimal' : `+${fmt(gap)} (+${(gap / CMP.hs * 100).toFixed(0)}%)`, x + 505, yy, 13.5, opt ? C_OK : C_AMB, 'right', 700);
    ckTxt(c, R.ms < 0.05 ? '< 0.1 ms' : `${R.ms.toFixed(2)} ms`, x + 582, yy, 13, C_MUTE, 'right', 600); // (the browser's clock has 0.1 ms steps)
  }
  // the automatic admissibility / consistency check (game.js hAudit)
  const ya = y + 64 + HMODE_N * rh + 6, ok = (m) => !AUD.over[m] && !AUD.incons[m];
  ckTxt(c, `check · h ≤ h* at all ${AUD.cells.toLocaleString('en-US')} cells, h(n) ≤ c + h(n') on all ${AUD.moves.toLocaleString('en-US')} moves:`, x + 18, ya, 12, C_MUTE, 'left', 550);
  const parts = [0, 3, 2, 1].map((m) => [HMODE_NAME[m], ok(m) ? '✓' : `✗ ${AUD.over[m].toLocaleString('en-US')} cells over`, ok(m) ? C_OK : m === 1 ? C_AMB : C_RED]);
  let xx = x + 18; for (const [nm, v, col] of parts) { const s = `${nm} ${v}`; ckTxt(c, s, xx, ya + 22, 12.5, col, 'left', 700); xx += ckW8(c, s, 12.5, 700) + 18; }
}
// the alarm: a heuristic that claims to be admissible (Safe, Tight) failed the check
function audAlarm(c) {
  const bad = [0, 3].filter((m) => AUD.over[m] || AUD.incons[m]);
  if (!bad.length) return;
  const cx = VW / 2, y = 120, s = bad.map((m) => `${HMODE_NAME[m]}: h > h* at ${AUD.over[m]} cells, inconsistent on ${AUD.incons[m]} moves`).join(' · ');
  ckRR(c, cx - 380, y - 22, 760, 44, 10); c.fillStyle = 'rgba(60,0,0,.85)'; c.fill(); c.strokeStyle = C_RED; c.lineWidth = 2; ckGlow(c, C_RED, 16); c.stroke(); ckNoGlow(c);
  ckTxt(c, `⚠ ADMISSIBILITY CHECK FAILED · ${s}`, cx, y, 14, '#ffb3b3', 'center', 750);
}
// the routes of all h modes on a map (P maps a cell to screen), and their legend
function cmpRoutes(c, P, lw) {
  if (!CMP.on) return;
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const m of [2, 0, 3, 1]) {
    const n = CMP.len[m]; if (n < 2) continue;
    const o = (m - 1.5) * lw * 0.6; // side by side where they share cells
    c.strokeStyle = CMP_COL[m]; c.lineWidth = lw; c.globalAlpha = 0.9; c.beginPath();
    for (let i = 0; i < n; i++) { const [sx, sy] = P(CMP.path[m][i]); i ? c.lineTo(sx + o, sy + o) : c.moveTo(sx + o, sy + o); }
    c.stroke(); c.globalAlpha = 1;
  }
}
function cmpLegend(c, x, y, size = 12) {
  if (!CMP.on) return y;
  for (let m = 0; m < HMODE_N; m++) { const R = CMP.res[m]; c.fillStyle = CMP_COL[m]; c.fillRect(x, y - 2, 18, 4); ckTxt(c, `${HMODE_NAME[m]} · ${R.found ? fmt(R.cost) : '—'} · ${R.exp.toLocaleString('en-US')} exp`, x + 26, y, size, C_INK, 'left', 600); y += size + 10; }
  return y;
}
function heatLegend(c, x, y, w) {
  if (!HEAT.on) return y;
  ckTxt(c, `h / h* · ${HMODE_NAME[GM.hm]}`, x, y, 12, C_INK, 'left', 650); y += 16;
  for (let i = 0; i < w; i++) { c.fillStyle = heatCol(i / w * 1.25); c.fillRect(x + i, y - 5, 1, 10); }
  ckTxt(c, '0', x, y + 16, 10.5, C_MUTE, 'left', 600); ckTxt(c, '1 = h*', x + w * 0.8, y + 16, 10.5, C_MUTE, 'center', 600); ckTxt(c, '> 1', x + w, y + 16, 10.5, C_MUTE, 'right', 600);
  return y + 34;
}
