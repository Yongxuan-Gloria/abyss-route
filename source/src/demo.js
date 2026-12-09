// ============================================================================
// demo mode (autopilot along the A* route) and the frame-rate guard
// ============================================================================
// Demo: the submarine takes A*'s next step on its own, sea after sea; now and then the view glances at a creature
// nearby, never so far that the route ahead leaves the screen; optionally the h modes take turns, each with a caption
// and the comparison table. Any key (or a click) gives the controls back. Nothing here changes the rules: the
// autopilot presses the same Space the pilot does.
// Guard: when the frame rate stays low although the dynamic resolution (main.js frame) is already at its floor, the
// page reloads one quality level lower and says so.

// ---------------------------------------------------------------- tuning
const DEMO_GAP = 0.05;               // s between the end of one move and the next
const DEMO_LINEAR = 0.65;            // share of linear motion in a demo move (0: the pilot's ease in / out, 1: even speed)
const DEMO_NEXT = 4;                 // s at the drop-off before the next sea
const DEMO_GLANCE = [6, 12];         // s between two glances at a creature (random in this range)
const DEMO_HOLD = 2.6;               // s spent looking at it
const DEMO_YAW = 0.5, DEMO_PIT = 0.28; // rad: the farthest the view turns aside / up or down (the beacons stay in view)
const DEMO_LOOK = 1.4;               // how fast the view turns there and back (1/s)
const DEMO_SEE = [3, 22];            // m: creatures nearer or farther than this are not looked at
const DEMO_TOUR = 24;                // s per h mode when the tour is on (Safe, Bold, None, Tight in turn)
const PERF_FPS = 28;                 // frames per second below which the frame rate counts as low...
const PERF_HARD = 18;                // ...or this, which counts even before the resolution has gone all the way down
const PERF_SECS = 8;                 // ...for this long, in play (not behind the menu, tab visible)
const PERF_GRACE = 12;               // s after the dive before the guard starts watching (shaders warm up)

const DEMO = { on: false, tour: true, t: 0, gap: 0, glanceAt: 0, look: -1, lookT: 0, end: 0, tourT: 0, cap: '', capT: 0, cmp0: false, ty: 0, ti: 0 };
const demoCap = (s) => { DEMO.cap = s; DEMO.capT = 0; };
function demoStart() {
  if (menu) ui(false);
  DEMO.on = true; DEMO.t = 0; DEMO.gap = 0.6; DEMO.look = -1; DEMO.glanceAt = 2 + rnd() * 4; DEMO.end = 0; DEMO.tourT = 0;
  DEMO.cmp0 = CMP.on; if (DEMO.tour && !CMP.on) cmpToggle();
  ckMap = ckHelp = false; if (RP.on) rpSet(false);
  if (GM.state !== 'play') restart();
  if (DEMO.tour) setHM(0);
  demoCap(DEMO.tour ? demoModeCap() : 'A* autopilot: the submarine follows the planned route');
  keep('abyssalDemo', 1);
}
function demoStop() {
  if (!DEMO.on) return;
  DEMO.on = false; lookYaw = lookPit = 0;
  if (CMP.on !== DEMO.cmp0) cmpToggle();
  keep('abyssalDemo', '');
  say2('Demo over: the controls are yours.', 0);
}
const demoModeCap = () => `h mode ${HMODE_NAME[GM.hm]} · ${HMODE_DESC[GM.hm]} · ${['never overestimates: always the cheapest route', 'overestimates: very few cells expanded, but the route can cost more', 'no guess at all (Dijkstra): the most cells expanded', 'never overestimates and guesses closer than Safe: fewer cells, same route'][GM.hm]}`;
// per frame, from main.js
function demoTick(dt) {
  if (!DEMO.on) return;
  DEMO.t += dt; DEMO.capT += dt;
  // the route: take A*'s next step whenever the last move is done; at the end, the next sea
  if (GM.state !== 'play') {
    if ((DEMO.end += dt) > DEMO_NEXT) { DEMO.end = 0; newSea(GM.seed + 1); if (DEMO.tour) setHM(GM.hm); demoCap(`Sea ${GM.seed}: a new start, goal, currents and sonar · A* plans again`); }
  } else if (!actQ.length && AN.t >= 1 && (DEMO.gap -= dt) <= 0) { DEMO.gap = DEMO_GAP; autoStep(); }
  // the h-mode tour
  if (DEMO.tour && (DEMO.tourT += dt) > DEMO_TOUR) { DEMO.tourT = 0; setHM(GM.hm + 1); demoCap(demoModeCap()); }
  // glances: pick a creature in front, turn the view towards it (within limits), hold, turn back
  if (DEMO.look < 0 && DEMO.t > DEMO.glanceAt) { demoPick(); DEMO.lookT = 0; DEMO.glanceAt = DEMO.t + DEMO_HOLD + rr(DEMO_GLANCE[0], DEMO_GLANCE[1]); }
  let ty = 0, tp = 0;
  if (DEMO.look >= 0) {
    DEMO.lookT += dt;
    const [x, y, z] = demoWhere(DEMO.ty, DEMO.ti), dx = x - F[CX], dy = y - F[CY], dz = z - F[CZ];
    ty = clamp(wrapA(atan2(dx, -dz) - gYaw), -DEMO_YAW, DEMO_YAW); tp = clamp(atan2(dy, hypot(dx, dz)), -DEMO_PIT, DEMO_PIT);
    if (DEMO.lookT > DEMO_HOLD) DEMO.look = -1;
  }
  const k = 1 - exp(-dt * DEMO_LOOK); lookYaw += (ty - lookYaw) * k; lookPit += (tp - lookPit) * k;
}
const wrapA = (a) => a - TAU * Math.round(a / TAU);
// where creature (type, index) is now: 0 jellyfish, 1 fish, 2 manta
const DW3 = [0, 0, 0];
function demoWhere(ty, i) {
  if (ty === 0) { DW3[0] = JP[i * 3]; DW3[1] = JP[i * 3 + 1]; DW3[2] = JP[i * 3 + 2]; }
  else if (ty === 1) { DW3[0] = FP[i * 3]; DW3[1] = FP[i * 3 + 1]; DW3[2] = FP[i * 3 + 2]; }
  else { DW3[0] = MP[i * 3]; DW3[1] = MP[i * 3 + 1]; DW3[2] = MP[i * 3 + 2]; }
  return DW3;
}
// the best creature to look at: in front of the submarine, within reach of a glance, not too close or far;
// jellyfish and mantas first (fewer, and more to see)
function demoPick() {
  let best = -1, bt = 0, bs = -1e9;
  const look = (ty, i, bonus) => {
    const [x, y, z] = demoWhere(ty, i), dx = x - F[CX], dy = y - F[CY], dz = z - F[CZ], d = hypot(dx, dy, dz);
    if (d < DEMO_SEE[0] || d > DEMO_SEE[1]) return;
    const ay = abs(wrapA(atan2(dx, -dz) - gYaw)), ap = abs(atan2(dy, hypot(dx, dz)));
    if (ay > DEMO_YAW * 1.4 || ap > DEMO_PIT * 1.6) return;
    const s = bonus - d * 0.15 - ay * 2;
    if (s > bs) { bs = s; best = i; bt = ty; }
  };
  for (let i = 0; i < JN; i++) look(0, i, 2);
  for (let m = 0; m < MN; m++) if (MSH[m] > 0.5) look(2, m, 3);
  for (let g = 0; g < SCN; g++) if (SC_ON[g] && SC_MOV[g] >= 0) for (let i = SC_I0[g]; i < SC_I1[g]; i += 9) if (FQ[i] && (FP[i * 3] || FP[i * 3 + 2])) look(1, i, 0);
  if (best >= 0) { DEMO.look = best; DEMO.ty = bt; DEMO.ti = best; }
}
// the caption over the visor (cockpit.js calls this)
function demoDraw(c) {
  if (!DEMO.on) return;
  const cx = CMP.on ? max(VW / 2, 680 + 340) : VW / 2, y = 118, a = min(1, DEMO.capT * 2); // beside the comparison table
  const R = GM.planned ? `route cost ${fmt(GM.pCost)} · ${GM.pExp.toLocaleString('en-US')} cells expanded` : 'no route';
  ckRR(c, cx - 330, y - 20, 660, DEMO.cap ? 62 : 36, 10); c.fillStyle = 'rgba(2,14,20,.62)'; c.fill();
  c.save(); c.globalAlpha = 0.75 + 0.25 * sin(ckT * 3); ckTxt(c, '● DEMO', cx - 312, y - 2, 13, '#ff8f8f', 'left', 800, HF, 2); c.restore();
  ckTxt(c, `A* autopilot · ${R}`, cx, y - 2, 13.5, C_INK, 'center', 650);
  ckTxt(c, 'any key: exit', cx + 312, y - 2, 11.5, C_MUTE, 'right', 600);
  if (DEMO.cap) { c.save(); c.globalAlpha = a; ckTxt(c, DEMO.cap, cx, y + 24, 13, C_GOLD, 'center', 650); c.restore(); }
}

// ---------------------------------------------------------------- frame-rate guard
const PERF = { t: 0, n: 0, low: 0, play: 0, note: '', noteT: 0, going: false };
function perfTick(dtr) {
  if (menu || document.hidden || dtr > 250 || PERF.going) { PERF.t = PERF.n = 0; return; }
  if ((PERF.play += dtr / 1000) < PERF_GRACE) return;
  PERF.t += dtr; PERF.n++;
  if (PERF.t < 1000) return;
  const fps = PERF.n * 1000 / PERF.t; PERF.t = PERF.n = 0;
  const floor = pix <= PIXMIN * 1.05 && det <= DETMIN + 0.01;
  PERF.low = fps < PERF_HARD || (fps < PERF_FPS && floor) ? PERF.low + 1 : 0;
  if (PERF.low >= PERF_SECS && LV < 2) {
    PERF.going = true; const to = ['High', 'Medium', 'Low'][LV + 1];
    PERF.note = `Frame rate low (${fps.toFixed(0)} fps): switching to ${to} detail…`; PERF.noteT = 0;
    keep('abyssal', LV + 1); keep('abyssalPerf', to);
    setTimeout(() => location.reload(), 2500);
  }
}
// after such a reload, the menu says what happened (and a running demo picks up again)
function perfAfterLoad() {
  let was = '', demo = '';
  try { was = localStorage.abyssalPerf || ''; demo = localStorage.abyssalDemo || ''; localStorage.abyssalPerf = ''; } catch {}
  if (was) { const n = $('n'); n.textContent = `Detail lowered to ${was} automatically: the frame rate was low. You can change it below.`; n.hidden = false; PERF.note = `Detail lowered to ${was} (frame rate)`; PERF.noteT = 0; }
  return !!(was && demo);
}
function perfDraw(c) {
  if (!PERF.note || (PERF.noteT += 1 / 60) > 8) return;
  const a = min(1, (8 - PERF.noteT) / 1.5), w = ckW8(c, PERF.note, 13, 650) + 36, x = VW - 44 - w, y = 112;
  c.save(); c.globalAlpha = a; ckRR(c, x, y, w, 30, 8); c.fillStyle = 'rgba(40,24,2,.8)'; c.fill(); c.strokeStyle = C_AMB; c.lineWidth = 1; c.stroke();
  ckTxt(c, PERF.note, x + 18, y + 15, 13, '#ffd27a', 'left', 650); c.restore();
}
