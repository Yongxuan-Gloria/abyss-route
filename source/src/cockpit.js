// ============================================================================
// the pilot's HUD: a transparent Canvas 2D layer over the full-screen scene, drawn like a helmet visor
// ============================================================================
// Board units: the short side of the window is 900 units (the long side stretches), so text keeps its size and the
// clusters stay anchored to the window's edges. The crosshair sits at the window's centre, where the camera looks.
// The vignette, scanlines and visor edge are drawn once into `ckStatic`; everything else every frame.
// Clickable parts register a rectangle in ckBtns while they are drawn; the mouse handlers use last frame's list.
const ckCanvas = document.getElementById('u'), ck = ckCanvas.getContext('2d');
const HF = 'system-ui,-apple-system,"SF Pro Display","Segoe UI",Inter,sans-serif', HM = 'ui-monospace,"SF Mono",Menlo,Consolas,monospace';
const C_CY = '#7ff3ff', C_INK = '#e8fbff', C_GOLD = '#ffc35a', C_AMB = '#ffb84d', C_RED = '#ff5a5a', C_MUTE = 'rgba(170,220,228,.72)', C_OK = '#8ff0b0';
let ckW = 0, ckH = 0, ckS = 1, VW = 1600, VH = 900, ckDpr = 1, ckStatic = null, ckT = 0, ckHover = null, ckDrag = null, ckMap = false, ckHelp = false, ckMX = -1, ckMY = -1;
let ckBtns = [];

// ---------------------------------------------------------------- drawing helpers (board coordinates)
function ckTxt(c, s, x, y, size, col, align = 'left', weight = 600, font = HF, sp = 0) {
  c.font = `${weight} ${size}px ${font}`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = col;
  c.letterSpacing = sp ? sp + 'px' : '0px'; c.fillText(s, x, y); c.letterSpacing = '0px';
}
const ckLbl = (c, s, x, y, align = 'left', col = C_CY, size = 11.5) => ckTxt(c, s.toUpperCase(), x, y, size, col, align, 650, HF, 2);
const ckW8 = (c, s, size, weight = 600, font = HF, sp = 0) => { c.font = `${weight} ${size}px ${font}`; c.letterSpacing = sp ? sp + 'px' : '0px'; const w = c.measureText(s).width; c.letterSpacing = '0px'; return w; };
function ckGlow(c, col, b) { c.shadowColor = col; c.shadowBlur = b * ckS; }
function ckNoGlow(c) { c.shadowBlur = 0; }
function ckRR(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
const ckBtn = (id, x, y, w, h, fn) => { ckBtns.push({ id, x, y, w, h, fn }); return ckHover === id; };
// a pill button: on = lit cyan (or red), hover = brighter outline
function ckPill(c, id, s, x, y, w, h, on, fn, red) {
  const hov = ckBtn(id, x, y, w, h, fn);
  ckRR(c, x, y, w, h, h / 2);
  if (on) { const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, red ? '#ff9a8a' : '#9ff6ff'); g.addColorStop(1, red ? '#e0453a' : '#19c3d6'); c.fillStyle = g; ckGlow(c, red ? 'rgba(255,80,80,.7)' : 'rgba(25,195,214,.7)', 14); c.fill(); ckNoGlow(c); }
  else { c.fillStyle = hov ? 'rgba(127,243,255,.16)' : 'rgba(3,24,34,.35)'; c.fill(); c.strokeStyle = hov ? C_CY : 'rgba(127,243,255,.45)'; c.lineWidth = 1.2; c.stroke(); }
  ckTxt(c, s, x + w / 2, y + h / 2 + 0.5, 14, on ? '#03222d' : C_INK, 'center', 700);
}
function ckDiamond(c, x, y, r, on) {
  c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath();
  if (on) { c.fillStyle = 'rgba(255,77,77,.8)'; ckGlow(c, '#ff4d4d', 14); c.fill(); ckNoGlow(c); c.strokeStyle = '#ff8f8f'; }
  else c.strokeStyle = 'rgba(127,243,255,.6)';
  c.lineWidth = 1.6; c.stroke();
}

// ---------------------------------------------------------------- the parts that never change
function ckBuildStatic() {
  const s = document.createElement('canvas'); s.width = ckW; s.height = ckH;
  const c = s.getContext('2d'); c.setTransform(ckS, 0, 0, ckS, 0, 0);
  // visor vignette: the edges of the glass darken
  let g = c.createRadialGradient(VW / 2, VH / 2, min(VW, VH) * 0.42, VW / 2, VH / 2, max(VW, VH) * 0.72);
  g.addColorStop(0, 'rgba(0,8,14,0)'); g.addColorStop(0.7, 'rgba(0,8,14,.22)'); g.addColorStop(1, 'rgba(0,5,9,.7)');
  c.fillStyle = g; c.fillRect(0, 0, VW, VH);
  // faint scanlines
  c.fillStyle = 'rgba(127,243,255,.022)'; for (let y = 0; y < VH; y += 3) c.fillRect(0, y, VW, 1);
  // the visor's edge: two long arcs and side curves
  c.strokeStyle = 'rgba(127,243,255,.28)'; c.lineWidth = 1.5; ckGlow(c, 'rgba(127,243,255,.6)', 6);
  c.beginPath(); c.moveTo(70, 108); c.quadraticCurveTo(VW / 2, 50, VW - 70, 108); c.stroke();
  c.beginPath(); c.moveTo(70, VH - 132); c.quadraticCurveTo(VW / 2, VH - 70, VW - 70, VH - 132); c.stroke();
  c.strokeStyle = 'rgba(127,243,255,.16)';
  c.beginPath(); c.moveTo(70, 108); c.quadraticCurveTo(36, VH / 2, 70, VH - 132); c.stroke();
  c.beginPath(); c.moveTo(VW - 70, 108); c.quadraticCurveTo(VW - 36, VH / 2, VW - 70, VH - 132); c.stroke();
  return s;
}
function ckResize() {
  ckDpr = Math.min(devicePixelRatio || 1, 2);
  const w = Math.round(innerWidth * ckDpr), h = Math.round(innerHeight * ckDpr);
  if (w === ckW && h === ckH) return;
  ckW = ckCanvas.width = w; ckH = ckCanvas.height = h;
  ckS = Math.min(w / 1600, h / 900); VW = w / ckS; VH = h / ckS;
  ckStatic = ckBuildStatic();
}

// ---------------------------------------------------------------- every frame
const ADV_TXT = { F: 'AHEAD', L: 'TURN LEFT', R: 'TURN RIGHT', B: 'ROUTE IS BEHIND', U: 'RISE', D: 'DIVE', '': '—' };
const CK_DIR8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
// how much of the last search is shown (the reveal animation), and whether it is all shown
const ckRvN = () => (GM.rv >= 1 ? Infinity : GM.pExp * (1 - (1 - GM.rv) * (1 - GM.rv)));
const ckClosed = (cc, n) => GM.showSearch && (RP.on ? rpClosed(cc) : sStamp[cc] === sGen && sState[cc] === 2 && sOrd[cc] <= n);
const ckOpen = (cc) => GM.showSearch && (RP.on ? rpOpen(cc) : GM.rv >= 1 && sStamp[cc] === sGen && sState[cc] === 1);

function drawCockpit(dt) {
  ckResize(); ckT += dt;
  const c = ck, t = ckT;
  if (GM.pos !== ckLyPos) { if (abs(GM.pos - ckLyPos) === GNX) ckLyT = t; ckLyPos = GM.pos; } // a move up or down
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, ckW, ckH); c.drawImage(ckStatic, 0, 0);
  c.setTransform(ckS, 0, 0, ckS, 0, 0);
  ckBtns = [];
  const play = GM.state === 'play', hs = hStar[GM.pos], hc = hOf(GM.pos), over = play && hc > hs + 1e-6;
  // sonar hit: the whole visor flushes red; an overestimating h tints its edges
  if (AN.flash > 0 || over) {
    const a = max(AN.flash * 0.6, over ? 0.22 + 0.06 * sin(t * 3) : 0);
    const g = c.createRadialGradient(VW / 2, VH / 2, min(VW, VH) * 0.35, VW / 2, VH / 2, max(VW, VH) * 0.7);
    g.addColorStop(0, 'rgba(255,20,10,0)'); g.addColorStop(1, `rgba(255,30,20,${a})`); c.fillStyle = g; c.fillRect(0, 0, VW, VH);
  }
  ckCompass(c);
  ckCorners(c);
  if (ckMap) ckBigMap(c, t);
  else {
    if (play) ckCross(c, t);
    ckLeft(c);
    if (RP.on) rpPanel(c); else ckRight(c, hs, hc, over); // teach.js: the replay's green screen
    cmpPanel(c);
    if (GM.showRadar) ckMini(c, t);
    else ckPill(c, 'minion', 'T · show minimap', VW - 190, VH - 82, 160, 30, false, () => { GM.showRadar = true; });
  }
  ckBar(c, t);
  ckMsg(c);
  if (over && !CMP.on) ckOver(c, hs, hc);
  audAlarm(c);
  if (!play) ckEnd(c, t);
  demoDraw(c); perfDraw(c); // demo.js
  if (ckHelp) ckKeys(c);
  c.setTransform(1, 0, 0, 1, 0, 0);
}

// heading tape across the top
function ckCompass(c) {
  const hd = (((gYaw + lookYaw) * 180 / PI) % 360 + 360) % 360, cx = VW / 2, y = 78, k = 5.2, span = 78;
  c.save(); c.strokeStyle = C_CY; c.lineWidth = 1.3; ckGlow(c, 'rgba(127,243,255,.7)', 5);
  for (let d = Math.ceil(hd - span); d <= hd + span; d++) {
    if (d % 5) continue;
    const x = cx + (d - hd) * k, dd = ((d % 360) + 360) % 360, a = 1 - abs(d - hd) / span;
    c.globalAlpha = a * (dd % 15 ? 0.45 : 0.9);
    c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - (dd % 15 ? 6 : 12)); c.stroke();
    if (dd % 30 === 0) { const card = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[dd]; c.globalAlpha = a; ckTxt(c, card || String(dd), x, y - 24, card ? 17 : 12, card ? C_INK : C_CY, 'center', card ? 800 : 600); }
  }
  c.restore();
  c.fillStyle = C_CY; c.beginPath(); c.moveTo(cx, y + 6); c.lineTo(cx - 7, y + 17); c.lineTo(cx + 7, y + 17); c.closePath(); c.fill();
  ckLbl(c, `Heading · ${CK_DIR8[Math.round(hd / 45) % 8]} · ${Math.round(hd)}°`, cx, 22, 'center');
}
// mission (top left) and depth (top right)
function ckCorners(c) {
  ckLbl(c, `Sea ${GM.seed} · drop-off`, 44, 40);
  ckTxt(c, goalName().replace(/^the /, '').replace(/^./, (m) => m.toUpperCase()), 44, 64, 19, C_INK, 'left', 700);
  ckTxt(c, `${manh(GM.pos, GM.goal)} cells away`, 44, 88, 13, C_MUTE, 'left', 500);
  ckLbl(c, 'Depth', VW - 44, 40, 'right');
  ckTxt(c, `${(-gY).toFixed(0)} m`, VW - 44, 66, 26, C_INK, 'right', 750);
  ckTxt(c, `layer ${gy(GM.pos) + 1} of ${GNY}`, VW - 44, 90, 13, C_MUTE, 'right', 500);
}
// crosshair at the centre and the advised next step
function ckCross(c, t) {
  const cx = VW / 2, cy = VH / 2, col = GM.aimHit ? 'rgba(255,150,120,.9)' : 'rgba(127,243,255,.9)';
  c.strokeStyle = col; c.lineWidth = 1.5; ckGlow(c, col, 6);
  c.beginPath(); c.arc(cx, cy, 20, 0, TAU); c.stroke();
  c.beginPath(); for (const [a, b, e, f] of [[-44, 0, -28, 0], [28, 0, 44, 0], [0, -44, 0, -28], [0, 28, 0, 44]]) { c.moveTo(cx + a, cy + b); c.lineTo(cx + e, cy + f); } c.stroke();
  c.fillStyle = col; c.beginPath(); c.arc(cx, cy, 2, 0, TAU); c.fill(); ckNoGlow(c);
  ckTxt(c, `AIM ${GM.aimDist}`, cx + 30, cy + 30, 11, col, 'left', 650, HF);
  const adv = advice(); if (GM.state !== 'play' || !adv) return;
  const p = 0.6 + 0.4 * sin(t * 6), R = 150;
  const pos = { F: [cx, cy - R, -PI / 2], L: [cx - R * 1.4, cy, PI], R: [cx + R * 1.4, cy, 0], B: [cx, cy + R, PI / 2], U: [cx, cy - R, -PI / 2], D: [cx, cy + R, PI / 2] }[adv];
  c.save(); c.translate(pos[0], pos[1]); c.rotate(pos[2]); ckGlow(c, '#ffb732', 18); c.fillStyle = `rgba(255,196,70,${adv === 'F' ? p * 0.6 : p})`;
  const sc = adv === 'F' ? 0.6 : 1; c.scale(sc, sc);
  c.beginPath(); c.moveTo(22, 0); c.lineTo(-10, -20); c.lineTo(-4, 0); c.lineTo(-10, 20); c.closePath(); c.fill(); c.restore();
  const tx = { F: [cx, cy - R - 26], L: [pos[0], pos[1] + 38], R: [pos[0], pos[1] + 38], B: [cx, cy + R + 30], U: [cx, cy - R - 30], D: [cx, cy + R + 30] }[adv];
  if (adv !== 'F') ckTxt(c, ADV_TXT[adv], tx[0], tx[1], 13, `rgba(255,210,120,${p})`, 'center', 750, HF, 2);
}
// left: fuel arc and sonar alerts
function ckLeft(c) {
  const R = VH * 0.4, cx = 92 + R, cy = VH * 0.46, a0 = PI * 0.86, a1 = PI * 1.14, f = GM.fuelMax ? GM.fuel / GM.fuelMax : 0, low = f < 0.2;
  c.lineCap = 'round'; c.lineWidth = 7;
  c.strokeStyle = 'rgba(127,243,255,.16)'; c.beginPath(); c.arc(cx, cy, R, a0, a1); c.stroke();
  c.strokeStyle = low ? C_RED : C_CY; ckGlow(c, low ? C_RED : C_CY, 14); c.beginPath(); c.arc(cx, cy, R, a1 - (a1 - a0) * f, a1); c.stroke(); ckNoGlow(c); c.lineCap = 'butt';
  for (let i = 0; i <= 10; i++) { const a = a0 + (a1 - a0) * i / 10; c.strokeStyle = 'rgba(127,243,255,.35)'; c.lineWidth = 1; c.beginPath(); c.moveTo(cx + cos(a) * (R + 9), cy + sin(a) * (R + 9)); c.lineTo(cx + cos(a) * (R + (i % 5 ? 13 : 18)), cy + sin(a) * (R + (i % 5 ? 13 : 18))); c.stroke(); }
  const x = cx - R + 46;
  ckLbl(c, 'Fuel', x, cy - 74);
  ckGlow(c, 'rgba(0,0,0,.6)', 8); ckTxt(c, fmt(GM.fuel), x - 3, cy - 36, 58, low ? '#ff8f8f' : C_INK, 'left', 800); ckNoGlow(c);
  ckTxt(c, `/ ${GM.fuelMax}`, x + ckW8(c, fmt(GM.fuel), 58, 800) + 4, cy - 26, 20, C_MUTE, 'left', 650);
  ckLbl(c, 'Sonar alerts', x, cy + 26);
  for (let i = 0; i < 3; i++) ckDiamond(c, x + 10 + i * 30, cy + 56, 10, GM.hits > i);
  ckTxt(c, `${GM.hits} / 3`, x + 104, cy + 57, 18, GM.hits ? '#ff8f8f' : C_INK, 'left', 750);
}
// right: route progress arc, and g / h / f of the cell under the crosshair
function ckRight(c, hs, hc, over) {
  const R = VH * 0.4, cx = VW - 92 - R, cy = VH * 0.46, a0 = -PI * 0.14, a1 = PI * 0.14;
  const s0 = hStar[GM.start], prog = s0 > 0 && s0 < Infinity && hs < Infinity ? clamp(1 - hs / s0, 0, 1) : 0, col = over ? C_RED : C_GOLD;
  c.lineCap = 'round'; c.lineWidth = 7;
  c.strokeStyle = 'rgba(255,195,90,.16)'; c.beginPath(); c.arc(cx, cy, R, a0, a1); c.stroke();
  c.strokeStyle = col; ckGlow(c, col, 14); c.beginPath(); c.arc(cx, cy, R, a1 - (a1 - a0) * max(prog, 0.002), a1); c.stroke(); ckNoGlow(c); c.lineCap = 'butt';
  ckTxt(c, 'route progress', cx + cos(a0) * R + 8, cy + sin(a0) * R - 18, 10.5, C_MUTE, 'right', 600, HF, 1);
  const x = cx + R - 46, a = GM.aimCell;
  ckLbl(c, 'A* priority · crosshair cell', x, cy - 118, 'right');
  ckTxt(c, 'f = g + h', x, cy - 90, 22, C_INK, 'right', 750);
  // why a value is missing, said in words: rock, outside the grid, or a cell this search never reached
  let g = '—', h = '—', f = '—', hsa = '—', ovA = false, where = 'crosshair is outside the map', why = '';
  if (a >= 0) {
    where = gPass[a] ? `${TERR_NAME[gTerr[a]]} · ${manh(GM.pos, a)} cells` : `${TERR_NAME[gTerr[a]]} · blocked`;
    if (!gPass[a]) why = 'aim at open water to read f, g, h';
    else {
      const seen = sStamp[a] === sGen && sG[a] < Infinity, ha = hOf(a); h = fmt(ha); ovA = ha > hStar[a] + 1e-6;
      hsa = hStar[a] < Infinity ? fmt(hStar[a]) : '∞';
      if (seen) { g = fmt(sG[a]); f = fmt(sG[a] + ha); } else why = 'A* never reached this cell: no g, so no f';
    }
  } else why = 'move the crosshair (wheel) onto the map';
  ckGlow(c, ovA ? 'rgba(255,80,80,.7)' : 'rgba(255,195,90,.6)', 22); ckTxt(c, f, x, cy - 38, 66, ovA ? '#ff8f8f' : C_GOLD, 'right', 800); ckNoGlow(c);
  const cols = [['g spent', g, C_INK], ['h guess', h, ovA ? '#ff6b6b' : C_INK], ['h* true', hsa, '#9ff6ff']];
  cols.forEach(([l, v, cc], i) => { const xx = x - (2 - i) * 82; ckLbl(c, l, xx, cy + 14, 'right', C_MUTE, 10.5); ckTxt(c, v, xx, cy + 42, 28, cc, 'right', 750); });
  ckTxt(c, why || where, x, cy + 76, 12.5, why ? C_AMB : C_MUTE, 'right', why ? 650 : 550);
  ckTxt(c, `here  ·  h ${fmt(hc)}  ·  h* ${fmt(hs)}`, x, cy + 100, 12.5, over ? '#ff8f8f' : C_MUTE, 'right', 650);
}
// bottom: the A* route computer and the controls
function ckBar(c, t) {
  const W = 960, x0 = VW / 2 - W / 2, y = VH - 112, h = 62;
  const g = c.createLinearGradient(x0, 0, x0 + W, 0); g.addColorStop(0, 'rgba(2,26,36,0)'); g.addColorStop(0.15, 'rgba(2,26,36,.62)'); g.addColorStop(0.85, 'rgba(2,26,36,.62)'); g.addColorStop(1, 'rgba(2,26,36,0)');
  c.fillStyle = g; c.fillRect(x0, y, W, h);
  c.fillStyle = 'rgba(127,243,255,.45)'; c.fillRect(x0 + 40, y, W - 80, 1); c.fillRect(x0 + 40, y + h, W - 80, 1);
  let x = x0 + 56; const my = y + h / 2;
  const sep = () => { c.fillStyle = 'rgba(127,243,255,.35)'; c.fillRect(x - 14, y + 12, 1, h - 24); };
  // route cost
  ckLbl(c, 'A* route computer', x, my - 15);
  if (GM.state === 'win') ckTxt(c, 'Delivered', x, my + 9, 20, C_OK, 'left', 750);
  else if (!GM.planned) ckTxt(c, 'No route found', x, my + 9, 20, C_RED, 'left', 750);
  else {
    const sub = GM.pCost > hs0() + 1e-6, s = `Route cost ${fmt(GM.pCost)}`; ckTxt(c, s, x, my + 9, 20, C_INK, 'left', 750);
    const xw = x + ckW8(c, s, 20, 750) + 8;
    if (GM.rv < 1) ckTxt(c, 'planning…', xw, my + 10, 13, C_MUTE, 'left', 600);
    else ckTxt(c, sub ? `+${fmt(GM.pCost - hs0())} vs best ${fmt(hs0())}` : '✓ optimal', xw, my + 10, 13, sub ? C_AMB : C_OK, 'left', 700);
  }
  x += 262; sep();
  ckLbl(c, 'Expanded', x, my - 15);
  ckTxt(c, (RP.on ? rpK() : GM.rv < 1 ? Math.floor(GM.pExp * (1 - (1 - GM.rv) * (1 - GM.rv))) : GM.pExp).toLocaleString('en-US'), x, my + 9, 20, C_INK, 'left', 750, HF);
  x += 112; sep();
  ckLbl(c, 'h mode', x, my - 15);
  HMODE_NAME.forEach((n, i) => ckPill(c, 'hm' + i, n, x + i * 61, my - 2, 57, 26, GM.hm === i, () => setHM(i), i === 1));
  x += 252; sep();
  ckLbl(c, 'Sonar w', x, my - 15);
  ckPill(c, 'wm', '−', x, my - 2, 30, 26, false, () => setW(GM.w - 1));
  ckTxt(c, String(GM.w), x + 47, my + 11, 20, C_INK, 'center', 800);
  ckPill(c, 'wp', '+', x + 64, my - 2, 30, 26, false, () => setW(GM.w + 1));
  x += 130; sep();
  { // the step button: Space
    const ok = GM.state === 'play' && !!advice(), bx = x, by = y + 12, bw = 104, bh = h - 24, hov = ckBtn('step', bx, by, bw, bh, autoStep);
    ckRR(c, bx, by, bw, bh, 9); const gg = c.createLinearGradient(0, by, 0, by + bh);
    gg.addColorStop(0, ok ? (hov ? '#ffe3a0' : '#ffd27a') : '#6b6250'); gg.addColorStop(1, ok ? '#e0952a' : '#4a4232'); c.fillStyle = gg;
    if (ok) ckGlow(c, 'rgba(255,183,50,.7)', 10 + 6 * sin(t * 3)); c.fill(); ckNoGlow(c);
    ckTxt(c, 'STEP ▸', bx + bw / 2, by + bh / 2 - 6, 15, '#2b1c07', 'center', 800, HF, 1); ckTxt(c, 'Space', bx + bw / 2, by + bh / 2 + 11, 10, 'rgba(43,28,7,.75)', 'center', 650);
  }
  // hint chips
  const chips = [['G', 'search', GM.showSearch, () => { GM.showSearch = !GM.showSearch; gDirty |= 1; }], ['M', 'map', ckMap, () => { ckMap = !ckMap; }], ['T', 'minimap', GM.showRadar, () => { GM.showRadar = !GM.showRadar; }],
    ['F', 'replay', RP.on, rpToggle], ['B', 'compare', CMP.on, cmpToggle],
    ['R', 'restart', false, restart], ['N', 'new sea', false, () => newSea(GM.seed + 1)], ['V', 'sound', !muted, mute], ['H', 'keys', ckHelp, () => { ckHelp = !ckHelp; }], ['Esc', 'menu', false, () => ui(true)]];
  let tw = 0; const ws = chips.map(([k, l]) => { const w = ckW8(c, k, 11, 800) + ckW8(c, l, 12, 550) + 26; tw += w + 10; return w; });
  let cxp = VW / 2 - tw / 2; const cyp = VH - 34;
  chips.forEach(([k, l, on, fn], i) => {
    const w = ws[i], hov = ckBtn('chip' + i, cxp, cyp - 12, w, 24, fn);
    ckRR(c, cxp, cyp - 11, w, 22, 6); c.fillStyle = hov ? 'rgba(127,243,255,.16)' : 'rgba(3,24,34,.35)'; c.fill();
    c.strokeStyle = on ? 'rgba(127,243,255,.7)' : 'rgba(127,243,255,.25)'; c.lineWidth = 1; c.stroke();
    ckTxt(c, k, cxp + 8, cyp, 11, on ? C_CY : C_INK, 'left', 800); ckTxt(c, l, cxp + 14 + ckW8(c, k, 11, 800), cyp, 12, on ? C_INK : C_MUTE, 'left', 550);
    cxp += w + 10;
  });
}
const hs0 = () => hStar[GM.pos];
// comms line above the bar
function ckMsg(c) {
  if (!GM.msg) return;
  const bad = GM.msgBad && GM.msgT < 1.2 ? 0.55 + 0.45 * sin(GM.msgT * 18) : 1, a = max(0.4, 1 - GM.msgT / 9);
  c.save(); c.globalAlpha = a * bad; ckGlow(c, 'rgba(0,0,0,.8)', 8);
  ckTxt(c, '› ' + GM.msg, VW / 2, VH - 140, 15, GM.msgBad ? '#ff9a85' : C_INK, 'center', 600); c.restore();
}
// big warning while h is above the true remaining cost
function ckOver(c, hs, hc) {
  const cx = VW / 2, y = 150;
  c.save(); c.strokeStyle = C_RED; ckGlow(c, 'rgba(255,60,60,.8)', 10); c.lineWidth = 2.5;
  c.beginPath(); c.moveTo(cx - 330, y - 8); c.quadraticCurveTo(cx, y - 70, cx + 330, y - 8); c.stroke();
  c.lineWidth = 1; c.globalAlpha = 0.5; c.beginPath(); c.moveTo(cx - 290, y + 2); c.quadraticCurveTo(cx, y - 52, cx + 290, y + 2); c.stroke(); c.restore();
  c.save(); ckGlow(c, 'rgba(255,60,60,.85)', 24); ckTxt(c, '⚠ OVERESTIMATE', cx, y + 22, 44, '#ff6464', 'center', 850, HF, 4); c.restore();
  const s1 = `${HMODE_NAME[GM.hm]} guesses `, s2 = `h = ${fmt(hc)}`, s3 = '  >  true remaining cost ', s4 = `h* = ${fmt(hs)}`;
  const w1 = ckW8(c, s1, 18, 600), w2 = ckW8(c, s2, 24, 800), w3 = ckW8(c, s3, 18, 600), w4 = ckW8(c, s4, 24, 800);
  let x = cx - (w1 + w2 + w3 + w4) / 2; const yy = y + 66;
  ckTxt(c, s1, x, yy, 18, C_INK, 'left', 600); x += w1; ckTxt(c, s2, x, yy, 24, '#ff8f8f', 'left', 800); x += w2;
  ckTxt(c, s3, x, yy, 18, C_INK, 'left', 600); x += w3; ckTxt(c, s4, x, yy, 24, C_GOLD, 'left', 800);
  ckTxt(c, 'It says the goal is farther than it really is, so A* no longer guarantees the cheapest route.', cx, yy + 28, 13.5, '#ffb3b3', 'center', 500);
}
// the end of a run. A delivery earns up to three stars: delivered; never detected; and a route that costs no more
// than 5% over the cheapest one from the start (priced with the w the mission started with, so changing w on the way
// does not move the target)
const ckStars = () => {
  const cost = GM.fuelMax - GM.fuel + GM.bestW * GM.hits;
  return { cost, n: 1 + (GM.hits === 0 ? 1 : 0) + (cost <= GM.best * 1.05 + 1e-6 ? 1 : 0) };
};
function ckEnd(c, t) {
  const win = GM.state === 'win', cx = VW / 2, cy = VH / 2, H = win ? 270 : 192, top = cy - H / 2;
  // the panel opens with a short pop; the stars light one after another
  const e = win ? clamp((F[TIME] - GM.winT) / 0.45, 0, 1) : 1, k = 0.85 + 0.15 * (1 - (1 - e) ** 3);
  c.save(); c.translate(cx, cy); c.scale(k, k); c.translate(-cx, -cy); c.globalAlpha = e;
  ckRR(c, cx - 260, top, 520, H, 16); c.fillStyle = 'rgba(2,14,20,.92)'; c.fill();
  c.strokeStyle = win ? C_GOLD : C_RED; c.lineWidth = 1.5; ckGlow(c, win ? C_GOLD : C_RED, 18); c.stroke(); ckNoGlow(c);
  if (!win) {
    ckTxt(c, 'MISSION FAILED', cx, cy - 50, 34, '#ff7a5c', 'center', 850, HF, 3);
    ckTxt(c, GM.why, cx, cy - 4, 17, C_INK, 'center', 600);
    ckTxt(c, 'R  restart   ·   N  new sea', cx, cy + 62, 15, C_OK, 'center', 700);
    c.restore(); return;
  }
  const S = ckStars(), since = F[TIME] - GM.winT;
  ckLbl(c, 'Mission complete', cx, top + 30, 'center', C_GOLD, 12);
  ckGlow(c, 'rgba(255,200,90,.8)', 16); ckTxt(c, 'CARGO DELIVERED', cx, top + 66, 36, '#ffd27a', 'center', 850, HF, 3); ckNoGlow(c);
  for (let i = 0; i < 3; i++) {
    const lit = i < S.n, on = clamp((since - 0.5 - i * 0.35) / 0.25, 0, 1), x = cx + (i - 1) * 64, y = top + 122;
    const sc = lit ? 1 + 0.35 * sin(on * PI) : 1;
    c.save(); c.translate(x, y); c.scale(sc, sc);
    if (lit && on > 0) { ckGlow(c, 'rgba(255,200,80,.95)', 18 * on); ckTxt(c, '★', 0, 0, 52, `rgba(255,210,110,${0.25 + 0.75 * on})`, 'center', 800); ckNoGlow(c); }
    else ckTxt(c, '★', 0, 0, 52, 'rgba(127,243,255,.16)', 'center', 800);
    c.restore();
  }
  const rows = [['Delivered', true], ['Never detected', GM.hits === 0], ['Within 5% of the best route', S.cost <= GM.best * 1.05 + 1e-6]];
  const lab = rows.map(([l, ok]) => `${ok ? '✓' : '·'}  ${l}`), ws = lab.map((l) => ckW8(c, l, 12.5, 650)), gap = 26;
  let rx = cx - (ws.reduce((u, v) => u + v, 0) + gap * 2) / 2;
  lab.forEach((l, i) => { ckTxt(c, l, rx, top + 170, 12.5, rows[i][1] ? C_OK : C_MUTE, 'left', 650); rx += ws[i] + gap; });
  ckTxt(c, `${GM.steps} moves · cost ${fmt(S.cost)} (best ${fmt(GM.best)}, w = ${GM.bestW}) · detected ${GM.hits} · fuel left ${fmt(GM.fuel)} / ${GM.fuelMax}`, cx, top + 204, 13.5, C_INK, 'center', 550);
  ckTxt(c, 'R  restart   ·   N  new sea', cx, top + 240, 15, C_OK, 'center', 700);
  c.restore();
}
// key list (H)
function ckKeys(c) {
  const rows = [['← →  /  A D', 'turn 90°'], ['↑  /  W', 'forward one cell'], ['E  /  Q', 'rise / dive'], ['Space', "take A*'s next step"], ['1  2  3  4', 'h mode: Safe / Bold / None / Tight'], ['[  ]', 'sonar weight w'],
    ['F', 'replay the search step by step'], ['K', 'replay: play / pause'], [',  .', 'replay: one step back / forward'], ['L', 'replay speed 1× / 4× / 16×'], ['<  >', 'replay: to the start / to the end'],
    ['B', 'compare the h modes (table + routes)'], ['Y', 'h / h* heat map on the maps'], ['Z', 'demo: A* autopilot (any key exits)'], ['J', 'companion fish: lead along the route / swim beside'], ['Shift 1-7', 'ray-traced effects on / off (P: frame time)'],
    ['G', 'show the search'], ['M', 'tactical map'], ['T', 'minimap'], ['R  /  N', 'restart / new sea'], ['drag', 'look around'], ['wheel', 'crosshair distance'], ['C', 'look straight ahead'], ['V', 'sound'], ['Esc', 'menu']];
  const w = 520, h = 64 + rows.length * 26, x = VW / 2 - w / 2, y = VH / 2 - h / 2;
  ckRR(c, x, y, w, h, 14); c.fillStyle = 'rgba(2,14,20,.86)'; c.fill(); c.strokeStyle = 'rgba(127,243,255,.5)'; c.lineWidth = 1; c.stroke();
  ckLbl(c, 'Controls · H to close', x + 24, y + 28);
  rows.forEach(([k, v], i) => { ckTxt(c, k, x + 150, y + 60 + i * 26, 14, C_CY, 'right', 750, HF); ckTxt(c, v, x + 170, y + 60 + i * 26, 14, C_INK, 'left', 500); });
  ckBtn('keysclose', x, y, w, h, () => { ckHelp = false; });
}

// ---------------------------------------------------------------- maps
// one cell of the submarine's layer, drawn top-down at (sx, sy) with size S
function ckCell(c, cc, sx, sy, S, n) {
  heatCell(c, cc, sx, sy, S); // teach.js: h / h* heat map (Y)
  if (cc === rpCur()) { c.strokeStyle = '#ffffff'; c.lineWidth = max(1.5, S * 0.14); c.strokeRect(sx - S * 0.45, sy - S * 0.45, S * 0.9, S * 0.9); }
  if (!gPass[cc]) { c.fillStyle = gTerr[cc] === 3 ? 'rgba(150,110,70,.55)' : 'rgba(70,92,100,.62)'; c.fillRect(sx - S / 2, sy - S / 2, S, S); return; }
  if (gTerr[cc] === 1) { c.fillStyle = 'rgba(110,230,120,.55)'; for (let k = 0; k < 3; k++) c.fillRect(sx - S * 0.3 + k * S * 0.25, sy - S * 0.15 + (k & 1) * S * 0.3, S * 0.1, S * 0.1); }
  if (ckClosed(cc, n)) { c.fillStyle = 'rgba(95,230,255,.42)'; c.fillRect(sx - S * 0.4, sy - S * 0.4, S * 0.8, S * 0.8); }
  else if (ckOpen(cc)) { c.strokeStyle = 'rgba(255,184,77,.9)'; c.lineWidth = max(1, S * 0.09); c.strokeRect(sx - S * 0.36, sy - S * 0.36, S * 0.72, S * 0.72); }
  // sonar last, over the search marks, so a covered cell always shows
  if (gSon[cc]) { c.fillStyle = 'rgba(255,60,50,.26)'; c.fillRect(sx - S / 2, sy - S / 2, S, S); c.strokeStyle = 'rgba(255,90,80,.35)'; c.lineWidth = 1; c.strokeRect(sx - S / 2 + 0.5, sy - S / 2 + 0.5, S - 1, S - 1); }
}
// A station covers a ball of radius r (cells; game.js newSea). The maps mark its reach with one dashed circle only;
// what it covers on the layer shown is the red cells. Its slice on layer y has radius sqrt(r² - dy²), or 0 when the
// layer is above or below the ball: the minimap's sonar sweep grows to that radius and fades out before it.
const ckSonR = (s, y) => { const dy = y - gy(s.c); return dy * dy <= s.r * s.r ? sqrt(s.r * s.r - dy * dy) : 0; };
// how many layers a station is below (▼) or above (▲): shown only for a moment after a move up or down, then faded
const CK_LAYER_SHOW = 2.5, CK_LAYER_FADE = 0.6; // seconds
let ckLyPos = -1, ckLyT = -1e9;
// the station's whole reach as a faint dashed circle, plus the layer label while it is showing
function ckSonReach(c, s, sx, sy, R, y) {
  c.save(); c.setLineDash([4, 4]); c.strokeStyle = 'rgba(255,110,95,.6)'; c.lineWidth = 1.5; c.beginPath(); c.arc(sx, sy, R, 0, TAU); c.stroke(); c.restore();
  const dy = gy(s.c) - y, a = clamp((CK_LAYER_SHOW + CK_LAYER_FADE - (ckT - ckLyT)) / CK_LAYER_FADE, 0, 1);
  if (dy && a > 0) { ckGlow(c, `rgba(0,0,0,${0.9 * a})`, 4); ckTxt(c, `${dy < 0 ? '▼' : '▲'}${abs(dy)}`, sx + 7, sy - 8, 14, `rgba(255,176,165,${a})`, 'left', 800); ckNoGlow(c); }
}
// the minimap (bottom right): heading up, the submarine's layer, ±9 x ±7 cells
function ckMini(c, t) {
  const w = 290, h = 230, X = VW - 30 - w, Y = VH - 54 - h, S = 16, n = ckRvN();
  ckLbl(c, `Tactical map · layer ${gy(GM.pos) + 1}`, X, Y - 14); ckTxt(c, 'M ⤢', X + w, Y - 14, 12, C_CY, 'right', 700);
  ckBtn('mini', X, Y - 26, w, h + 26, () => { ckMap = true; });
  ckRR(c, X, Y, w, h, 10); c.fillStyle = 'rgba(2,20,30,.6)'; c.fill(); c.strokeStyle = ckHover === 'mini' ? C_CY : 'rgba(127,243,255,.5)'; c.lineWidth = 1.2; ckGlow(c, 'rgba(127,243,255,.4)', 10); c.stroke(); ckNoGlow(c);
  c.save(); ckRR(c, X, Y, w, h, 10); c.clip();
  const hd = GM.head, fx = [0, 1, 0, -1][hd], fz = [-1, 0, 1, 0][hd], rx = -fz, rz = fx;
  const px = gx(GM.pos), py = gy(GM.pos), pz = gz(GM.pos), ox = (gX - cwx(GM.pos)) / GS, oz = (gZ - cwz(GM.pos)) / GS;
  const ya = ((gYaw - hd * PI / 2 + PI) % TAU + TAU) % TAU - PI;
  c.translate(X + w / 2, Y + h / 2 + 20); c.rotate(-ya);
  const P = (dx, dz) => [(dx * rx + dz * rz) * S, -(dx * fx + dz * fz) * S];
  for (let dz = -11; dz <= 11; dz++) for (let dx = -11; dx <= 11; dx++) {
    const x = px + dx, z = pz + dz; if (!gin(x, py, z)) continue;
    const [sx, sy] = P(dx - ox, dz - oz); ckCell(c, gid(x, py, z), sx, sy, S, n);
  }
  for (const s of GM.stations) { const [sx, sy] = P(gx(s.c) - px - ox, gz(s.c) - pz - oz), rl = ckSonR(s, py);
    ckSonReach(c, s, sx, sy, s.r * S, py);
    if (rl > 0) { const ph = (t / 3.4 + (s.c % 7) / 7) % 1;
      c.strokeStyle = `rgba(255,80,60,${0.6 * (1 - ph)})`; c.lineWidth = 1.4; c.beginPath(); c.arc(sx, sy, rl * S * (0.3 + 0.7 * ph), 0, TAU); c.stroke(); }
    c.fillStyle = '#ff4a35'; c.beginPath(); c.arc(sx, sy, 3.5, 0, TAU); c.fill(); }
  cmpRoutes(c, (cc) => P(gx(cc) - px - ox, gz(cc) - pz - oz), 2); // teach.js: every h mode's route (B)
  if (GM.state === 'play' && GM.rv >= 1 && !CMP.on && !(RP.on && rpK() < rpN())) { c.strokeStyle = C_GOLD; c.lineWidth = 2.2; ckGlow(c, C_GOLD, 8); c.beginPath();
    GM.path.forEach((cc, i) => { const [sx, sy] = P(gx(cc) - px - ox, gz(cc) - pz - oz); i ? c.lineTo(sx, sy) : c.moveTo(sx, sy); }); c.stroke(); ckNoGlow(c); }
  { let [sx, sy] = P(gx(GM.goal) - px - ox, gz(GM.goal) - pz - oz); const l = hypot(sx, sy), lim = 112, pu = 0.6 + 0.4 * sin(t * 4);
    if (l > lim) { sx *= lim / l; sy *= lim / l; c.save(); c.translate(sx, sy); c.rotate(atan2(sy, sx)); ckGlow(c, C_GOLD, 10); c.fillStyle = `rgba(255,243,208,${pu})`; c.beginPath(); c.arc(-4, 0, 4, 0, TAU); c.fill(); c.strokeStyle = `rgba(255,243,208,${pu})`; c.lineWidth = 2; c.beginPath(); c.moveTo(3, -5); c.lineTo(9, 0); c.lineTo(3, 5); c.stroke(); ckNoGlow(c); c.restore(); }
    else { ckGlow(c, C_GOLD, 14); c.fillStyle = '#fff3d0'; c.beginPath(); c.arc(sx, sy, 5, 0, TAU); c.fill(); ckNoGlow(c); } }
  c.restore();
  c.fillStyle = '#ffd24a'; const sx = X + w / 2, sy = Y + h / 2 + 20; c.beginPath(); c.moveTo(sx, sy - 9); c.lineTo(sx - 7, sy + 7); c.lineTo(sx + 7, sy + 7); c.closePath(); c.fill();
  if (RP.on) { const k = rpK(), n = rpN(); c.fillStyle = 'rgba(125,255,176,.25)'; c.fillRect(X + 10, Y + h - 12, w - 20, 4); c.fillStyle = '#7dffb0'; c.fillRect(X + 10, Y + h - 12, (w - 20) * (n ? k / n : 0), 4);
    ckTxt(c, `replay ${k} / ${n}`, X + w - 12, Y + h - 22, 11, '#7dffb0', 'right', 700); }
  if (CMP.on) for (let m = 0; m < HMODE_N; m++) { c.fillStyle = CMP_COL[m]; c.fillRect(X + 12 + m * 68, Y + 12, 14, 4); ckTxt(c, HMODE_NAME[m], X + 30 + m * 68, Y + 14, 11, C_INK, 'left', 650); }
  if (HEAT.on) ckTxt(c, `h / h* · ${HMODE_NAME[GM.hm]}`, X + 12, Y + (CMP.on ? 32 : 14), 11, C_INK, 'left', 650);
}
// the tactical map (M): the whole operating area top-down, north up. The submarine's layer in full, the search on
// other layers as a faint shadow, the whole route.
function ckBigMap(c, t) {
  c.fillStyle = 'rgba(1,10,16,.66)'; c.fillRect(0, 0, VW, VH);
  const lw = 230, pw0 = VW - 2 * 110 - lw - 30, ph0 = VH - 150 - 190, S = min(pw0 / GNX, ph0 / GNZ), pw = S * GNX, ph = S * GNZ;
  const X = (VW - pw - lw - 30) / 2, Y = 150 + (ph0 - ph) / 2, n = ckRvN(), py = gy(GM.pos);
  ckLbl(c, `Tactical map · top-down · layer ${py + 1} of ${GNY} · north up`, X, Y - 18);
  ckRR(c, X - 6, Y - 6, pw + 12, ph + 12, 12); c.fillStyle = 'rgba(2,22,32,.72)'; c.fill(); c.strokeStyle = 'rgba(127,243,255,.6)'; c.lineWidth = 1.2; ckGlow(c, 'rgba(127,243,255,.4)', 16); c.stroke(); ckNoGlow(c);
  c.strokeStyle = 'rgba(127,243,255,.06)'; c.lineWidth = 1;
  for (let i = 1; i < GNX; i++) { c.beginPath(); c.moveTo(X + i * S, Y); c.lineTo(X + i * S, Y + ph); c.stroke(); }
  for (let j = 1; j < GNZ; j++) { c.beginPath(); c.moveTo(X, Y + j * S); c.lineTo(X + pw, Y + j * S); c.stroke(); }
  for (let z = 0; z < GNZ; z++) for (let x = 0; x < GNX; x++) {
    const sx = X + (x + 0.5) * S, sy = Y + (z + 0.5) * S;
    let any = false; for (let y = 0; y < GNY && !any; y++) if (y !== py && ckClosed(gid(x, y, z), n)) any = true;
    if (any) { c.fillStyle = 'rgba(95,230,255,.1)'; c.fillRect(sx - S * 0.4, sy - S * 0.4, S * 0.8, S * 0.8); }
    ckCell(c, gid(x, py, z), sx, sy, S, n);
  }
  c.save(); c.beginPath(); c.rect(X - 6, Y - 6, pw + 12, ph + 12); c.clip();
  for (const s of GM.stations) { const sx = X + (gx(s.c) + 0.5) * S, sy = Y + (gz(s.c) + 0.5) * S;
    ckSonReach(c, s, sx, sy, s.r * S, py);
    c.fillStyle = '#ff4a35'; c.beginPath(); c.arc(sx, sy, S * 0.3, 0, TAU); c.fill(); }
  c.restore();
  cmpRoutes(c, (cc) => [X + (gx(cc) + 0.5) * S, Y + (gz(cc) + 0.5) * S], max(2.5, S * 0.2)); // teach.js (B)
  if (GM.state === 'play' && GM.rv >= 1 && GM.path.length > 1 && !CMP.on && !(RP.on && rpK() < rpN())) {
    c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = C_GOLD; c.lineWidth = max(2.5, S * 0.22); ckGlow(c, C_GOLD, 12); c.beginPath();
    GM.path.forEach((cc, i) => { const sx = X + (gx(cc) + 0.5) * S, sy = Y + (gz(cc) + 0.5) * S; i ? c.lineTo(sx, sy) : c.moveTo(sx, sy); }); c.stroke(); ckNoGlow(c);
    GM.path.forEach((cc, i) => { if (i === 0 || gy(cc) === gy(GM.path[i - 1])) return; const sx = X + (gx(cc) + 0.5) * S, sy = Y + (gz(cc) + 0.5) * S; ckTxt(c, gy(cc) > gy(GM.path[i - 1]) ? '▲' : '▼', sx + S * 0.6, sy - S * 0.5, max(9, S * 0.5), C_GOLD, 'center', 800); });
  }
  { const sx = X + (gx(GM.goal) + 0.5) * S, sy = Y + (gz(GM.goal) + 0.5) * S, g = c.createRadialGradient(sx, sy, 0, sx, sy, S * 2.5);
    g.addColorStop(0, `rgba(255,215,130,${0.7 + 0.3 * sin(t * 4)})`); g.addColorStop(1, 'rgba(255,215,130,0)'); c.fillStyle = g; c.beginPath(); c.arc(sx, sy, S * 2.5, 0, TAU); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(sx, sy, S * 0.35, 0, TAU); c.fill(); }
  { const sx = X + (gx(GM.pos) + 0.5) * S, sy = Y + (gz(GM.pos) + 0.5) * S; c.save(); c.translate(sx, sy); c.rotate(gYaw); c.fillStyle = '#ffd24a'; ckGlow(c, '#ffd24a', 10);
    const r = max(7, S * 0.7); c.beginPath(); c.moveTo(0, -r); c.lineTo(-r * 0.7, r * 0.7); c.lineTo(r * 0.7, r * 0.7); c.closePath(); c.fill(); c.restore(); ckNoGlow(c); }
  // legend
  const lx = X + pw + 40; let ly = Y + 8;
  const item = (draw, s) => { draw(lx + 10, ly); ckTxt(c, s, lx + 30, ly, 14, C_INK, 'left', 550); ly += 28; };
  item((x, y) => { c.fillStyle = 'rgba(95,230,255,.5)'; c.fillRect(x - 7, y - 7, 14, 14); }, `Expanded · ${GM.pExp.toLocaleString('en-US')}`);
  item((x, y) => { c.fillStyle = 'rgba(95,230,255,.14)'; c.fillRect(x - 7, y - 7, 14, 14); }, 'Expanded on other layers');
  item((x, y) => { c.strokeStyle = C_AMB; c.lineWidth = 2; c.strokeRect(x - 6, y - 6, 12, 12); }, 'Frontier (open list)');
  item((x, y) => { c.fillStyle = C_GOLD; c.fillRect(x - 9, y - 2, 18, 4); }, GM.planned ? `A* route · cost ${fmt(GM.pCost)}` : 'A* route');
  item((x, y) => { ckTxt(c, '▲▼', x, y, 13, C_GOLD, 'center', 800); }, 'Route climbs / dives here');
  item((x, y) => { c.fillStyle = 'rgba(255,60,50,.45)'; c.fillRect(x - 7, y - 7, 14, 14); c.strokeStyle = 'rgba(255,90,80,.7)'; c.lineWidth = 1; c.strokeRect(x - 6.5, y - 6.5, 13, 13); }, 'Covered by sonar on this layer (+w per cell)');
  item((x, y) => { c.save(); c.setLineDash([3, 3]); c.strokeStyle = 'rgba(255,110,95,.8)'; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 7, 0, TAU); c.stroke(); c.restore(); }, "Sonar station's reach (all layers)");
  item((x, y) => { ckTxt(c, '▼n', x, y, 13, '#ffb0a5', 'center', 800); }, 'Station n layers below / above (▲n), after E / Q');
  item((x, y) => { c.fillStyle = 'rgba(110,230,120,.8)'; c.fillRect(x - 6, y - 2, 3, 3); c.fillRect(x, y + 2, 3, 3); c.fillRect(x + 4, y - 4, 3, 3); }, 'Kelp (+1 fuel)');
  item((x, y) => { c.fillStyle = 'rgba(70,92,100,.9)'; c.fillRect(x - 7, y - 7, 14, 14); }, 'Rock / wreck');
  item((x, y) => { c.fillStyle = '#ffd24a'; c.beginPath(); c.moveTo(x, y - 8); c.lineTo(x - 6, y + 6); c.lineTo(x + 6, y + 6); c.closePath(); c.fill(); }, 'Submarine');
  item((x, y) => { c.fillStyle = '#fff'; ckGlow(c, C_GOLD, 10); c.beginPath(); c.arc(x, y, 6, 0, TAU); c.fill(); ckNoGlow(c); }, 'Drop-off');
  ly += 14; ckLbl(c, `h mode · ${HMODE_NAME[GM.hm]}`, lx, ly); ly += 22; ckTxt(c, HMODE_DESC[GM.hm], lx, ly, 13, C_MUTE, 'left', 550);
  if (CMP.on) { ly += 28; ckLbl(c, 'Routes by h mode (B)', lx, ly); ly = cmpLegend(c, lx, ly + 22); }
  if (HEAT.on) { ly += 12; ly = heatLegend(c, lx, ly, 200); }
  if (RP.on) { ly += 12; ckTxt(c, `Replay · step ${rpK()} / ${rpN()} · white: expanding`, lx, ly, 12.5, '#7dffb0', 'left', 650); ly += 10; }
  ly += 34; ckPill(c, 'mapclose', 'M · back to cockpit', lx, ly, 180, 28, false, () => { ckMap = false; });
}

// ---------------------------------------------------------------- mouse
function cockpitInput() {
  const toBoard = (e) => [e.clientX * ckDpr / ckS, e.clientY * ckDpr / ckS];
  const hit = (x, y) => { for (let i = ckBtns.length - 1; i >= 0; i--) { const b = ckBtns[i]; if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b; } return null; };
  ckCanvas.addEventListener('mousedown', (e) => {
    sound(); if (DEMO.on) { demoStop(); return; } // a click ends the demo
    const [x, y] = toBoard(e), b = hit(x, y);
    if (b) { sfx('click'); b.fn(); return; }
    if (!ckMap) { ckDrag = [e.clientX, e.clientY]; ckCanvas.style.cursor = 'grabbing'; }
  });
  addEventListener('mousemove', (e) => {
    if (ckDrag) {
      lookYaw = clamp(lookYaw - (e.clientX - ckDrag[0]) * 0.004, -1.2, 1.2); lookPit = clamp(lookPit + (e.clientY - ckDrag[1]) * 0.004, -0.85, 0.85);
      ckDrag[0] = e.clientX; ckDrag[1] = e.clientY; return;
    }
    const [x, y] = toBoard(e), b = hit(x, y); ckHover = b ? b.id : null;
    ckCanvas.style.cursor = b ? 'pointer' : ckMap ? 'default' : 'grab';
  });
  addEventListener('mouseup', () => { if (ckDrag) { ckDrag = null; ckCanvas.style.cursor = 'grab'; } });
  ckCanvas.addEventListener('dblclick', () => { lookYaw = lookPit = 0; });
  ckCanvas.addEventListener('wheel', (e) => {
    e.preventDefault(); if (ckMap) return;
    const [x, y] = toBoard(e), b = hit(x, y), s = e.deltaY > 0 ? -1 : 1;
    if (b && (b.id === 'wm' || b.id === 'wp')) setW(GM.w + s);
    else GM.aimDist = clamp(GM.aimDist + s, 1, 14);
  }, { passive: false });
}
