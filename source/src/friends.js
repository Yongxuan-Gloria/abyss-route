// ============================================================================
// friendly creatures (stage 7): the companion fish, sea turtles, clownfish, seahorses, octopuses
// ============================================================================
// Scenery like everything in creatures.js: none of it is in the navigation grid, and none of it changes the route,
// the costs or the rules. They use creatures.js's framework (crSpecies, crPut level of detail, crClear clearance).
// The ones that come near the submarine (the companion, a circling turtle) also keep out of the middle of the view
// and off the line of sight to the next route markers (fdKeep), so the crosshair and the gold beacons stay visible.

// ---------------------------------------------------------------- tuning: keeping the view clear
const FD_KEEP_ANG = 0.2;    // radians: nothing friendly swims closer than this to the middle of the view (crosshair)
const FD_KEEP_MARK = 3;     // how many route markers ahead keep a clear line of sight...
const FD_KEEP_MR = 0.75;    // ...this wide (m, plus the creature's own radius)

// ---------------------------------------------------------------- shared helpers
// fdKeep(x, y, z, r): the push (into FDK) that moves a creature of radius r at x, y, z out of the middle of the view
// and off the lines of sight to the next route markers; 0 when it is clear of them.
const FDK = new Float64Array(3);
function fdKeep(x, y, z, r) {
  FDK[0] = FDK[1] = FDK[2] = 0;
  const dx = x - CRC[0], dy = y - CRC[1], dz = z - CRC[2], zc = dx * CRC[3] + dy * CRC[4] + dz * CRC[5];
  if (zc > 0.2) {
    let lx = dx - CRC[3] * zc, ly = dy - CRC[4] * zc, lz = dz - CRC[5] * zc, ll = sqrt(lx * lx + ly * ly + lz * lz);
    const need = zc * FD_KEEP_ANG + r;
    if (ll < need) {
      if (ll < 1e-3) { lx = CRC[6]; ly = 0; lz = CRC[7]; ll = 1; } // dead centre: aside, to the right
      const k = (need - ll) / ll; FDK[0] += lx * k; FDK[1] += ly * k; FDK[2] += lz * k;
    }
  }
  if (GM.state !== 'play') return;
  const P = GM.path;
  for (let i = 1; i <= FD_KEEP_MARK && i < P.length; i++) {
    const mx = cwx(P[i]) - CRC[0], my = cwy(P[i]) - CRC[1], mz = cwz(P[i]) - CRC[2], ml = sqrt(mx * mx + my * my + mz * mz);
    if (ml < 0.5) continue;
    const ux = mx / ml, uy = my / ml, uz = mz / ml, t = dx * ux + dy * uy + dz * uz;
    if (t < 0.3 || t > ml + 0.5) continue;
    let px = dx - ux * t, py = dy - uy * t, pz = dz - uz * t, pl = sqrt(px * px + py * py + pz * pz);
    const need = FD_KEEP_MR + r;
    if (pl < need) {
      if (pl < 1e-3) { px = 0; py = 1; pz = 0; pl = 1; } // on the line: up, out of it
      const k = (need - pl) / pl; FDK[0] += px * k; FDK[1] += py * k; FDK[2] += pz * k;
    }
  }
}
// fdOut(P, o, need): pushes point o of the array P (x, y, z) out of rock until it has `need` metres of open water
function fdOut(P, o, need) {
  for (let it = 0; it < 4; it++) {
    const c = crClear(P[o], P[o + 1], P[o + 2]); if (c >= need) return true;
    crAway(P[o], P[o + 1], P[o + 2]); const k = need - c + 0.05; P[o] += CRG[0] * k; P[o + 1] += CRG[1] * k; P[o + 2] += CRG[2] * k;
  }
  return crClear(P[o], P[o + 1], P[o + 2]) >= need * 0.5;
}
// the sea floor (or a rock top) under x, z, searching down from y0: its height, or NaN if there is none within 40 m
function fdFloor(x, y0, z) {
  let a = y0, ca = crClear(x, a, z);
  if (ca < 0) return NaN;
  for (let s = 0; s < 80; s++) {
    const b = a - 0.5, cb = crClear(x, b, z);
    if (cb < 0) { let lo = b, hi = a; for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (crClear(x, m, z) < 0) lo = m; else hi = m; } return hi; }
    a = b;
  }
  return NaN;
}
// a critically damped spring towards a target, its pull capped at acc (m/s²): eases in and out, never snaps.
// P position and V velocity (arrays), o offset, w spring rate (1/s)
function fdSpring(P, V, o, tx, ty, tz, w, acc, dt) {
  let ax = (tx - P[o]) * w * w - 2 * w * V[o], ay = (ty - P[o + 1]) * w * w - 2 * w * V[o + 1], az = (tz - P[o + 2]) * w * w - 2 * w * V[o + 2];
  const am = sqrt(ax * ax + ay * ay + az * az); if (am > acc) { const f = acc / am; ax *= f; ay *= f; az *= f; }
  V[o] += ax * dt; V[o + 1] += ay * dt; V[o + 2] += az * dt;
  P[o] += V[o] * dt; P[o + 1] += V[o + 1] * dt; P[o + 2] += V[o + 2] * dt;
}
// turns the unit heading H (at o) towards x, y, z at rate k (0..1 this frame), its climb or dive capped at pitch
function fdTurn(H, o, x, y, z, k, pitch) {
  const l = sqrt(x * x + y * y + z * z); if (l < 1e-6) return;
  let hx = H[o] + (x / l - H[o]) * k, hy = H[o + 1] + (y / l - H[o + 1]) * k, hz = H[o + 2] + (z / l - H[o + 2]) * k;
  let hl = sqrt(hx * hx + hy * hy + hz * hz) || 1; hx /= hl; hy /= hl; hz /= hl;
  if (abs(hy) > pitch) { const f = sqrt((1 - pitch * pitch) / max(1e-6, hx * hx + hz * hz)); hy = sign(hy) * pitch; hx *= f; hz *= f; }
  H[o] = hx; H[o + 1] = hy; H[o + 2] = hz;
}

// ================================================================ the companion fish
// One friendly fish stays with the submarine, 2-4 m from the porthole. While the submarine moves it swims alongside,
// off to one side; when the submarine stops it circles the porthole (round the middle of the view, never across it).
// J makes it lead instead: it swims ahead along the gold route, beside the beacons (which stay as they are), and
// waits there, looking back, until the submarine follows.
// ---------------------------------------------------------------- tuning
const BUD_SIZE = 0.5;       // length scale (the fish mesh is ~1.08 long: ~0.54 m)
const BUD_NEAR = 2.0;       // metres from the porthole it never comes closer than...
const BUD_FAR = 4.0;        // ...and the farthest it is meant to be (it catches up when the submarine darts off)
const BUD_SIDE = [1.5, 2.6, -0.35]; // swimming alongside: metres to the side, ahead, and up (negative: below)
const BUD_SWAP = 14;        // seconds between changes of side while swimming alongside
const BUD_STILL = 1.2;      // seconds the submarine has to be still before the fish starts circling
const BUD_ORBIT = [2.9, 1.35, 0.75, 0.5]; // circling: metres ahead, radius, height share of the circle, rad/s
const BUD_LEAD = 3.4;       // leading: metres ahead along the route...
const BUD_LEADOFF = [0.9, 0.55]; // ...and beside it (to the right) and above it, so the beacons stay in view
const BUD_SPRING = 1.7;     // spring rate towards where it wants to be (1/s)
const BUD_ACC = 9;          // most acceleration (m/s²): the submarine is quick, so it is too
const BUD_CLEAR = 0.6;      // open water kept round it (m): it never goes into rock, the wreck or the fluke
const BUD_JUMP = 15;        // metres: farther than this (the submarine was moved: restart, new sea) it starts again
const BUD_GLOW = 0.5;       // strength of the glow of its lights (photophores along its side), drawn in the dark

const BUD = { on: false, P: new Float64Array(3), V: new Float64Array(3), H: new Float64Array([1, 0, 0]), T: new Float64Array(3),
  tail: 0, swing: 0.2, still: 0, mode: 0, orb: 0, side: 1, swapT: 0, last: new Float64Array(3), init: false };
function budToggle() {
  BUD.on = !BUD.on;
  say2(BUD.on ? 'Companion fish: leading along the route (J to stop)' : 'Companion fish: swimming beside you', 0);
}
// the point `dist` metres along the route ahead of the camera: [camera, route cell 1, cell 2, ...] (into BUD.T)
function budRoute(dist) {
  const P = GM.path; let ax = CRC[0], ay = CRC[1], az = CRC[2], left = dist;
  for (let i = 1; i < P.length; i++) {
    const bx = cwx(P[i]), by = cwy(P[i]), bz = cwz(P[i]), l = hypot(bx - ax, by - ay, bz - az);
    if (l >= left) { const f = left / l; BUD.T[0] = ax + (bx - ax) * f; BUD.T[1] = ay + (by - ay) * f; BUD.T[2] = az + (bz - az) * f; return true; }
    left -= l; ax = bx; ay = by; az = bz;
  }
  BUD.T[0] = ax; BUD.T[1] = ay; BUD.T[2] = az; return P.length > 1;
}
const BUDDY = crSpecies('companion', 1, meshFishL, { vs: 'vsFish', fs: 'fsFish', fsGlow: 'fsBudG', wgslG: S_FISHV + /*wgsl*/`
// its lights: a row of photophores along each side and a few on the belly, breathing slowly; brighter as it swims
@fragment fn fsBudG(i: FO) -> @location(0) vec4f {
  let vd = dot(i.wp - g.cam.xyz, g.fwd.xyz); let vis = crVis(i.cp, vd); let nz = ign(i.cp.xy);
  if (vis <= 0. || nz < i.fd.x || nz >= i.fd.y || i.u < 0. || i.u > .3) { discard; }
  let p = i.op; let t = g.cam.w;
  let row = vec2f((p.x + .3) / .055, 0.); let f = fract(row.x) - .5; let id = floor(row.x);
  let side = ss(.012, .004, length(vec2f(f * .055, p.y + .012))) * step(0., id) * step(id, 11.);
  let bel = ss(.01, .003, length(vec2f((fract((p.x + .25) / .07) - .5) * .07, p.y + .055 - p.x * .04))) * ss(-.27, -.22, p.x) * ss(.3, .25, p.x);
  let e = (side + bel * .7) * (.65 + .35 * sin(t * 1.3 - id * .6)) * (1. + .6 * i.k.y);
  let dist = length(g.cam.xyz - i.wp);
  return vec4f(vec3f(.25, .95, 1.) * e * ${BUD_GLOW} * vis * exp(-.05 * dist), 0.);
}
`,
  put(i, a, o, k) {
    a[o] = BUD.P[0]; a[o + 1] = BUD.P[1]; a[o + 2] = BUD.P[2]; a[o + 3] = BUD_SIZE;
    a[o + 4] = BUD.H[0]; a[o + 5] = BUD.H[1]; a[o + 6] = BUD.H[2]; a[o + 7] = BUD.tail;
    a[o + 8] = 3.37; a[o + 9] = min(1, hypot(BUD.V[0], BUD.V[1], BUD.V[2]) / 4); a[o + 10] = k; a[o + 11] = BUD.swing;
  },
  step(dt, t) {
    const cx = CRC[0], cy = CRC[1], cz = CRC[2], fx = CRC[3], fy = CRC[4], fz = CRC[5], rx = CRC[6], rz = CRC[7], ux = CRC[8], uy = CRC[9], uz = CRC[10];
    if (menu) { BUD.init = false; return; }
    // far behind (a restart, a new sea): it appears beside the porthole again
    if (BUD.init && hypot(BUD.P[0] - cx, BUD.P[1] - cy, BUD.P[2] - cz) > BUD_JUMP) BUD.init = false;
    if (!BUD.init) { // appears beside the porthole
      BUD.P[0] = cx + rx * BUD_SIDE[0] + fx * BUD_SIDE[1]; BUD.P[1] = cy + fy * BUD_SIDE[1]; BUD.P[2] = cz + rz * BUD_SIDE[0] + fz * BUD_SIDE[1];
      BUD.V.fill(0); BUD.last[0] = cx; BUD.last[1] = cy; BUD.last[2] = cz; BUD.init = true; fdOut(BUD.P, 0, BUD_CLEAR);
    }
    // is the submarine still?
    const mv = hypot(cx - BUD.last[0], cy - BUD.last[1], cz - BUD.last[2]); BUD.last[0] = cx; BUD.last[1] = cy; BUD.last[2] = cz;
    BUD.still = mv < 0.02 ? BUD.still + dt : 0;
    if ((BUD.swapT += dt) > BUD_SWAP) { BUD.swapT = 0; BUD.side = -BUD.side; }
    // where it wants to be
    const T = BUD.T; let mode = 0;
    if (BUD.on && GM.state === 'play' && GM.path.length > 1 && budRoute(BUD_LEAD)) {
      mode = 2; T[0] += rx * BUD_LEADOFF[0]; T[1] += BUD_LEADOFF[1]; T[2] += rz * BUD_LEADOFF[0];
    } else if (BUD.still > BUD_STILL) {
      mode = 1; BUD.orb += dt * BUD_ORBIT[3];
      const c = cos(BUD.orb) * BUD_ORBIT[1], s = sin(BUD.orb) * BUD_ORBIT[1] * BUD_ORBIT[2];
      T[0] = cx + fx * BUD_ORBIT[0] + rx * c + ux * s; T[1] = cy + fy * BUD_ORBIT[0] + uy * s; T[2] = cz + fz * BUD_ORBIT[0] + rz * c + uz * s;
    } else {
      // alongside; when the circling stops it carries on from the side it was on
      if (BUD.mode === 1) BUD.side = cos(BUD.orb) >= 0 ? 1 : -1;
      T[0] = cx + rx * BUD_SIDE[0] * BUD.side + fx * BUD_SIDE[1] + ux * BUD_SIDE[2]; T[1] = cy + fy * BUD_SIDE[1] + uy * BUD_SIDE[2]; T[2] = cz + rz * BUD_SIDE[0] * BUD.side + fz * BUD_SIDE[1] + uz * BUD_SIDE[2];
    }
    if (mode === 1 && BUD.mode !== 1) { // start the circle from where it is
      const dx = BUD.P[0] - cx, dy = BUD.P[1] - cy, dz = BUD.P[2] - cz;
      BUD.orb = atan2((dx * ux + dy * uy + dz * uz) / BUD_ORBIT[2], dx * rx + dz * rz);
    }
    BUD.mode = mode;
    // the target: out of the middle of the view and off the beacons' line of sight, out of rock, 2-4 m from the porthole
    fdKeep(T[0], T[1], T[2], BUD_SIZE * 0.5); T[0] += FDK[0]; T[1] += FDK[1]; T[2] += FDK[2];
    fdOut(T, 0, BUD_CLEAR + 0.2);
    { const dx = T[0] - cx, dy = T[1] - cy, dz = T[2] - cz, d = sqrt(dx * dx + dy * dy + dz * dz) || 1, k = clamp(d, BUD_NEAR + 0.3, BUD_FAR) / d; T[0] = cx + dx * k; T[1] = cy + dy * k; T[2] = cz + dz * k; }
    // swim there
    fdSpring(BUD.P, BUD.V, 0, T[0], T[1], T[2], BUD_SPRING, BUD_ACC, dt);
    const P = BUD.P;
    { // never into the submarine
      const dx = P[0] - cx, dy = P[1] - cy, dz = P[2] - cz, d = sqrt(dx * dx + dy * dy + dz * dz);
      if (d < BUD_NEAR && d > 1e-3) { const k = (BUD_NEAR - d) / d; P[0] += dx * k; P[1] += dy * k; P[2] += dz * k; const vn = (BUD.V[0] * dx + BUD.V[1] * dy + BUD.V[2] * dz) / d; if (vn < 0) { BUD.V[0] -= dx / d * vn; BUD.V[1] -= dy / d * vn; BUD.V[2] -= dz / d * vn; } }
    }
    { // never into rock: pushed out along the rock, and its speed into it removed
      const c = crClear(P[0], P[1], P[2]);
      if (c < BUD_CLEAR) { crAway(P[0], P[1], P[2]); const k = BUD_CLEAR - c; P[0] += CRG[0] * k; P[1] += CRG[1] * k; P[2] += CRG[2] * k; const vn = BUD.V[0] * CRG[0] + BUD.V[1] * CRG[1] + BUD.V[2] * CRG[2]; if (vn < 0) { BUD.V[0] -= CRG[0] * vn; BUD.V[1] -= CRG[1] * vn; BUD.V[2] -= CRG[2] * vn; } }
    }
    if (P[1] > -0.8) { P[1] = -0.8; BUD.V[1] = min(BUD.V[1], 0); }
    // heading: the way it swims; slow, it turns to the submarine (leading: looks back now and then), or along its circle
    const sp = hypot(BUD.V[0], BUD.V[1], BUD.V[2]);
    let hx = BUD.V[0], hy = BUD.V[1], hz = BUD.V[2];
    if (sp < 0.35) {
      const look = mode === 2 ? sin(t * 0.4) > 0.3 : mode === 0;
      if (look) { hx = cx - P[0]; hy = (cy - P[1]) * 0.3; hz = cz - P[2]; }
      else { hx = BUD.H[0]; hy = 0; hz = BUD.H[2]; }
      // facing the porthole straight on hides it: turn it a little sideways
      hx += rx * 0.8 * BUD.side; hz += rz * 0.8 * BUD.side;
    }
    fdTurn(BUD.H, 0, hx, hy, hz, min(1, dt * (sp < 0.35 ? 1.5 : 5)), 0.55);
    // the tail: faster and wider the faster it swims (the phase is summed, so the rate changes smoothly)
    BUD.tail = (BUD.tail + dt * FISH_TAIL * (0.45 + min(sp, 5) * 0.32)) % TAU;
    BUD.swing += ((0.16 + min(sp, 5) * 0.035) - BUD.swing) * min(1, dt * 3);
    crPut(BUDDY, 0, P[0], P[1], P[2], BUD_SIZE * 0.6);
  },
});

// ================================================================ sea turtles
// Two or three turtles cruise slow loops through the play area (fitted clear of rock at load, like the fish). Now and
// then, when the submarine is within 15 m, one comes over and circles it 3-5 m away, below the porthole, for a while,
// head turned to look at it, then swims back to its loop. Front flippers fly (up, back and down, feathering, the tip
// lagging); the rear flippers steer.
// ---------------------------------------------------------------- tuning
const TURT_N = [3, 3, 2][LV];  // turtles per quality level (High, Medium, Low)
// their loops: centre x, y, z and radius (m); moved clear of rock at load if they need to be
const TURT_LOOPS = [[-10, -27, -14, 24], [40, -23, 20, 22], [14, -32, 32, 18]];
const TURT_SIZE = [0.85, 1.1]; // shell length range (m)
const TURT_SPEED = 0.55;     // cruising speed (m/s)
const TURT_CLEAR = 1.1;      // open water kept round the shell centre and the flipper tips (m)
const TURT_NOTICE = 15;      // metres: closer than this it may come over to the submarine...
const TURT_CHANCE = 0.35;    // ...with this chance at each look (every TURT_LOOK seconds)...
const TURT_LOOK = 4;
const TURT_VISIT = [18, 30]; // ...and then circles it for this long (s)...
const TURT_COOL = [30, 60];  // ...and afterwards keeps to its loop for at least this long (s)
const TURT_ORBIT = [4, 0.6, -1.4, 0.7]; // circling: radius 4 ± 0.6 m (3.4-4.6), height (m, below the porthole), speed (m/s)
const TURT_SPRING = 0.55;    // spring rate towards where it wants to be (1/s): slow and smooth
const TURT_ACC = 0.9;        // most acceleration (m/s²)
const TURT_VMAX = 1.5;       // top speed (m/s), swimming back to its loop
const TURT_STROKE = [0.32, 0.22]; // front flipper strokes per second: at rest, and more per m/s of speed

const TRT = { P: new Float64Array(9), V: new Float64Array(9), H: new Float64Array(9), L: new Float64Array(12), sz: new Float64Array(3),
  ph: new Float64Array(3), sp: new Float64Array(3), mode: new Uint8Array(3), until: new Float64Array(3), orb: new Float64Array(3),
  look: new Float64Array(3), bank: new Float64Array(3), head: new Float64Array(3), seed: new Float64Array(3), lookT: 0 };
CR_INIT.push(() => {
  rseed(720);
  for (let i = 0; i < TURT_N; i++) {
    let [cx, cy, cz, R] = TURT_LOOPS[i];
    const ph = rnd() * TAU;
    if (!pathClear(cx, cy, cz, R, 0.8, 1.5, 1, ph, 1, 0.6, TURT_CLEAR, 0, TAU, max(64, ceil(TAU * R / 1.2)))) {
      const f = fitLoop(cx, cy, cz, R, 0.8, 1.5, 1, ph, 1, 0.6, TURT_CLEAR);
      CR_FIT.push(['turtle', i, [cx, cy, cz, R], f ? f.map((v) => +v.toFixed(1)) : 'none']);
      if (f) [cx, cy, cz, R] = f;
    }
    TRT.L.set([cx, cy, cz, R], i * 4); TRT.sz[i] = rr(TURT_SIZE[0], TURT_SIZE[1]); TRT.seed[i] = rnd();
    TRT.sp[i] = TURT_SPEED / R * (i % 2 ? -1 : 1); TRT.orb[i] = ph; TRT.ph[i] = rnd() * TAU; TRT.until[i] = rr(5, 20);
    pathAt(cx, cy, cz, R, 0.8, 1.5, 1, ph, TRT.orb[i]); TRT.P.set([PT[0], PT[1], PT[2]], i * 3); TRT.H.set([PT[3], PT[4], PT[5]], i * 3);
  }
});

// ---------------------------------------------------------------- turtle mesh
// Shell length 1 (x from -0.52 to 0.47, head forward to 0.81), y up, z to the side. aux: 0.1 carapace, 0.2 plastron,
// 0.3 skin (neck, head, tail), 0.5 front flippers, 0.7 rear flippers, 0.9 eyes.
// Levels: [shell segments round, carapace rings, plastron rings, neck/head rings, their sides, front flipper span
// segments, flipper sides, rear flipper segments, eye rings (0: painted on), tail]
const TURT_LODS = [
  [56, 14, 5, 40, 18, 16, 12, 6, 4, 1], // < 4 m: serrated rim, neck skin folds, eyes, tail
  [32, 8, 3, 18, 12, 10, 8, 4, 2, 1],   // 4-10 m
  [18, 5, 2, 9, 7, 6, 6, 3, 0, 0],      // 10-25 m
  [10, 3, 1, 5, 5, 3, 4, 2, 0, 0],      // > 25 m: the silhouette
];
// carapace outline: x and z at angle a (0 = forward), radial fraction rho; rear tapered
const turtPlan = (a, rho) => { const c = cos(a), s = sin(a); return [rho * c * (c > 0 ? 0.47 : 0.52), rho * s * 0.4 * (1 - 0.22 * max(0, -c) * max(0, -c))]; };
function meshTurtle(lv) {
  const [NA, NR, NB, NK, KS, FS_, FC, RS, ER, TL] = TURT_LODS[lv], m = new Mesh();
  // quads oriented to face away from a reference point (each part is convex round its own axis)
  const qd = (a, b, c, d, rx, ry, rz) => {
    const P = m.p, ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (ax + P[c * 3]) / 2 - rx, my = (ay + P[c * 3 + 1]) / 2 - ry, mz = (az + P[c * 3 + 2]) / 2 - rz;
    if (nx * mx + ny * my + nz * mz >= 0) m.quad(a, b, c, d); else m.quad(a, d, c, b);
  };
  const td = (a, b, c, rx, ry, rz) => {
    const P = m.p, ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * (ax - rx) + ny * (ay - ry) + nz * (az - rz) >= 0) m.tri(a, b, c); else m.tri(a, c, b);
  };
  // shell: carapace from the apex out to the rim (and the overhanging marginal lip), then the plastron back in
  const rings = [], H = 0.2;
  for (let j = 0; j <= NR + 1; j++) {
    const rho = j <= NR ? j / NR : 1.035, r = [];
    for (let k = 0; k < NA; k++) {
      const a = k / NA * TAU, c = cos(a);
      let [x, z] = turtPlan(a, rho);
      if (j > NR && lv < 2) { const sr = 1 + 0.035 * max(0, -c) * abs(sin(a * 13)); x *= sr; z *= sr; } // serrated rear rim
      const y = j > NR ? -0.022 : H * pow(max(0, 1 - rho * rho), 0.55) * (1 + 0.12 * c) + 0.012 * (1 - rho);
      r.push(m.v(x, y, z, 0.1));
    }
    rings.push(r);
  }
  for (let j = 0; j < rings.length - 1; j++) for (let k = 0; k < NA; k++) { const k2 = (k + 1) % NA; qd(rings[j][k], rings[j + 1][k], rings[j + 1][k2], rings[j][k2], 0, -0.05, 0); }
  // under the lip: the plastron, from just inside the rim to the centre (flat, slightly domed)
  const pr = [];
  for (let j = 0; j <= NB; j++) {
    const rho = 0.97 * (1 - j / NB) + 0.001, r = [];
    for (let k = 0; k < NA; k++) { const a = k / NA * TAU, [x, z] = turtPlan(a, rho); r.push(m.v(x, -0.03 - 0.07 * (1 - rho * rho), z, 0.2)); }
    pr.push(r);
  }
  // the seam between the lip and the plastron
  const lip = rings[rings.length - 1], sb = [];
  for (let k = 0; k < NA; k++) { const P = m.p, o = lip[k] * 3; sb.push(m.v(P[o], P[o + 1], P[o + 2], 0.2)); }
  for (let k = 0; k < NA; k++) { const k2 = (k + 1) % NA; qd(sb[k], pr[0][k], pr[0][k2], sb[k2], 0, 0.3, 0); }
  for (let j = 0; j < NB; j++) for (let k = 0; k < NA; k++) { const k2 = (k + 1) % NA; qd(pr[j][k], pr[j + 1][k], pr[j + 1][k2], pr[j][k2], 0, 0.3, 0); }
  // neck and head: rings round the x axis. [x, half height, half width, centre y]; the head bulges, the beak tapers
  const prof = [[0.30, 0.085, 0.1, -0.01], [0.42, 0.08, 0.088, 0.0], [0.56, 0.068, 0.074, 0.02], [0.6, 0.07, 0.078, 0.026], [0.66, 0.078, 0.084, 0.034],
    [0.72, 0.07, 0.074, 0.034], [0.765, 0.052, 0.052, 0.024], [0.795, 0.03, 0.028, 0.012], [0.81, 0.008, 0.008, 0.006]];
  const pf = (x) => { let i = 0; while (i < prof.length - 2 && prof[i + 1][0] < x) i++; const a = prof[i], b = prof[i + 1], f = clamp((x - a[0]) / (b[0] - a[0]), 0, 1), e = f * f * (3 - 2 * f); return [mix(a[1], b[1], e), mix(a[2], b[2], e), mix(a[3], b[3], e)]; };
  const nr = [];
  for (let j = 0; j <= NK; j++) {
    const x = 0.3 + 0.51 * pow(j / NK, 0.9), [hh, hw, yc] = pf(x), r = [];
    // skin folds: rings of loose skin round the neck (close up they are in the geometry)
    const fold = lv < 1 && x > 0.4 && x < 0.585 ? 1 - 0.09 * (0.5 + 0.5 * cos((x - 0.4) / 0.031 * TAU)) : 1;
    for (let k = 0; k < KS; k++) {
      const a = k / KS * TAU, sy = sin(a), cz = cos(a);
      const jaw = x > 0.7 && sy < 0 ? 1 - 0.25 * ss01((x - 0.7) / 0.1) : 1; // the beak: the lower jaw is slimmer
      r.push(m.v(x, yc + sy * hh * fold * jaw, cz * hw * fold, 0.3));
    }
    nr.push([r, x, yc]);
  }
  for (let j = 0; j < NK; j++) for (let k = 0; k < KS; k++) { const k2 = (k + 1) % KS, [r0, x0, y0] = nr[j], [r1] = nr[j + 1]; qd(r0[k], r1[k], r1[k2], r0[k2], x0, y0, 0); }
  { const [r, x, y] = nr[NK], tip = m.v(0.815, 0.006, 0, 0.3); for (let k = 0; k < KS; k++) td(tip, r[k], r[(k + 1) % KS], x - 0.05, y, 0); }
  // eyes: small domes on the sides of the head
  if (ER) for (const sg of [1, -1]) {
    const cx = 0.705, cy = 0.052, cz = sg * 0.067, rr_ = 0.019, NE = ER * 4, ap = m.v(cx + 0.004, cy, cz + sg * rr_, 0.9); let prev = null;
    for (let j = 1; j <= ER; j++) {
      const th = j / ER * PI * 0.55, cur = [];
      for (let k = 0; k < NE; k++) { const a = k / NE * TAU; cur.push(m.v(cx + cos(a) * sin(th) * rr_, cy + sin(a) * sin(th) * rr_, cz + sg * cos(th) * rr_, 0.9)); }
      for (let k = 0; k < NE; k++) { const k2 = (k + 1) % NE; if (!prev) td(ap, cur[k], cur[k2], cx, cy, cz - sg * 0.01); else qd(prev[k], cur[k], cur[k2], prev[k2], cx, cy, cz - sg * 0.01); }
      prev = cur;
    }
  }
  // a flipper: a flattened blade round its centre line C(s), chord half-length cw(s), thickness th(s); thicker at the
  // leading edge. nS span segments, nC sides
  const blade = (C, cw, th, nS, nC, aux) => {
    const R = [];
    for (let j = 0; j <= nS; j++) {
      const s = j / nS, c = C(s), c2 = C(min(1, s + 0.01)), c1 = C(max(0, s - 0.01));
      let dx = c2[0] - c1[0], dz = c2[2] - c1[2]; const dl = hypot(dx, dz) || 1; dx /= dl; dz /= dl;
      let chx = -dz, chz = dx; if (chx < 0) { chx = -chx; chz = -chz; } // the chord points forward
      const w = cw(s), h = th(s), r = [];
      for (let k = 0; k < nC; k++) { const a = k / nC * TAU, ca = cos(a), sa = sin(a); r.push(m.v(c[0] + chx * w * ca, c[1] + sa * h * (ca > 0 ? 1 : 0.55 + 0.45 * (1 + ca)), c[2] + chz * w * ca, aux)); }
      R.push([r, c]);
    }
    for (let j = 0; j < nS; j++) for (let k = 0; k < nC; k++) { const k2 = (k + 1) % nC, [r0, c0] = R[j], [r1] = R[j + 1]; qd(r0[k], r1[k], r1[k2], r0[k2], c0[0], c0[1], c0[2]); }
    const [r, c] = R[nS], tip = C(1.02), tv = m.v(tip[0], tip[1], tip[2], aux);
    for (let k = 0; k < nC; k++) td(r[k], r[(k + 1) % nC], tv, c[0], c[1], c[2]);
  };
  for (const sg of [1, -1]) {
    // front flippers: long, swept back, widest a third of the way out, a pointed tip
    blade((s) => [0.22 - 0.36 * pow(s, 1.35), -0.025 - 0.03 * s, sg * (0.25 + 0.72 * s)], (s) => (0.06 + 0.09 * sin(PI * pow(min(1, s * 1.5), 0.8)) * pow(1 - s, 0.35)) * (1 - 0.85 * pow(s, 4)) + 0.008,
      (s) => 0.026 * (1 - 0.7 * s) + 0.004, FS_, FC, 0.5);
    // rear flippers: short, rounded paddles
    blade((s) => [-0.34 - 0.2 * s, -0.035 - 0.01 * s, sg * (0.17 + 0.17 * s)], (s) => 0.05 + 0.04 * sin(PI * min(1, s * 1.2)) * (1 - 0.6 * s * s), (s) => 0.018 * (1 - 0.5 * s) + 0.004, RS, max(4, FC >> 1), 0.7);
  }
  // tail
  if (TL) blade((s) => [-0.42 - 0.18 * s, -0.03 - 0.025 * s, 0], (s) => 0.03 * (1 - s) + 0.004, (s) => 0.022 * (1 - s) + 0.003, 3, 6, 0.3);
  return m;
}
const ss01 = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

const TURTLE = crSpecies('turtle', 3, meshTurtle, { vs: 'vsTurtle', fs: 'fsTurtle', wgsl: /*wgsl*/`
// turtle: a = position, shell length; b = heading, flipper phase; c = seed, bank, mesh level, head turn; d = dither
struct TO { @builtin(position) cp: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) op: vec3f,
  @location(3) @interpolate(flat) k: vec4f, @location(4) @interpolate(flat) fd: vec2f, @location(5) u: f32 };
// rotations about the x, y and z axes
fn rx3(v: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(v.x, v.y * c - v.z * s, v.y * s + v.z * c); }
fn ry3(v: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }
fn rz3(v: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(v.x * c - v.y * s, v.x * s + v.y * c, v.z); }
@vertex fn vsTurtle(i: CVI) -> TO {
  var o: TO;
  let sz = i.a.w; let ph = i.b.w; let u = i.n.w; let t = g.cam.w; let sd = i.c.x;
  var p = i.p; var n = i.n.xyz; let sg = select(-1., 1., p.z >= 0.);
  if (u > .42 && u < .6) {
    // front flippers fly: the tip runs an ellipse forward, up, back (and down: the power stroke), the blade feathering
    // as it goes; the stroke runs out along the flipper, so the tip lags and the flipper bends
    let pv = vec3f(.22, -.025, .25 * sg); let s = sat((abs(p.z) - .25) / .72); let q = ph - s * .8;
    let lift = .62 * sin(q) * (.35 + .65 * s) + .08; let sweep = .3 * cos(q); let fea = .38 * cos(q) * s;
    var r = rz3(p - pv, fea); r = ry3(r, sweep * sg); r = rx3(r, -lift * sg); p = pv + r;
    n = rx3(ry3(rz3(n, fea), sweep * sg), -lift * sg);
  } else if (u > .62 && u < .8) {
    // rear flippers: a slow beat in time with the front ones, and steering
    let pv = vec3f(-.34, -.035, .17 * sg); let s = sat((-p.x - .34) / .2);
    let lift = (.14 * sin(ph + 1.2) + .05) * s; let st = .25 * sin(t * .35 + sd * 20.) * s;
    var r = ry3(p - pv, st); r = rx3(r, -lift * sg); p = pv + r; n = rx3(ry3(n, st), -lift * sg);
  } else if (u > .22 && u < .38 && p.x > .25) {
    // neck and head: turned to look (c.w), bobbing with each stroke
    let pv = vec3f(.3, 0., 0.); let w = ss(.3, .6, p.x);
    let yaw = i.c.w * w; let pit = (.07 * sin(ph - .6) + .03 * sin(t * .3 + sd * 9.)) * w;
    var r = rz3(p - pv, pit); r = ry3(r, yaw); p = pv + r; n = ry3(rz3(n, pit), yaw);
  }
  p.y += .012 * sin(ph * 2. - .5); // the whole body rises a little with each power stroke
  let T = normalize(i.b.xyz); let Z0 = normalize(cross(T, vec3f(0., 1., 0.))); let U0 = cross(Z0, T);
  let cb = cos(i.c.y); let sb = sin(i.c.y); let Z = Z0 * cb + U0 * sb; let Up = U0 * cb - Z0 * sb;
  let w = i.a.xyz + (T * p.x + Up * p.y + Z * p.z) * sz;
  o.cp = g.vp * vec4f(w, 1.); o.wp = w; o.n = T * n.x + Up * n.y + Z * n.z; o.op = i.p; o.k = i.c; o.fd = i.d.xy; o.u = u;
  return o;
}
// the scutes of the carapace: 5 down the middle (vertebral), 4 each side (costal), 24 round the rim (marginal).
// Returns (distance to the nearest seam, scute id, distance from the scute's centre (0..1))
fn scute(p: vec3f) -> vec3f {
  let q = vec2f(p.x / select(.52, .47, p.x > 0.), p.z / .4); let rho = length(q); let az = abs(p.z);
  if (rho > .87) {
    let a = atan2(q.y, q.x) / 6.2831853 * 24.; let f = fract(a);
    return vec3f(min(min(f, 1. - f) * .07, (rho - .87) * .45), 50. + floor(a), abs(f - .5) * 2.);
  }
  let vw = .1 + .02 * cos(p.x * 9.); // half-width of the vertebral row, a little waisted
  if (az < vw) {
    let b = (p.x + .43) / .17; let f = fract(b);
    return vec3f(min(min(f, 1. - f) * .17, vw - az), floor(b), abs(f - .5) * 2.);
  }
  let b = (p.x + .4 - (az - vw) * .35) / .2; let f = fract(b);
  return vec3f(min(min(f, 1. - f) * .2, min(az - vw, (.87 - rho) * .45)), 10. + floor(b) + select(0., 5., p.z < 0.), abs(f - .5) * 2.);
}
@fragment fn fsTurtle(i: TO) -> @location(0) vec4f {
  var n = normalize(i.n); let p = i.op; let lv = i.k.z; let sd = i.k.x; let u = i.u;
  let L = g.sun.xyz; let V = normalize(g.cam.xyz - i.wp); let dist = length(g.cam.xyz - i.wp);
  let z = zone(i.wp); let vv = vol(i.wp);
  var alb = vec3f(.25, .26, .17); var spec = .25; var gloss = 16.;
  if (u < .15) {
    // carapace: tortoiseshell. Dark brown, amber rays from the back corner of each scute, dark seams; each scute a
    // little domed and close up its growth rings
    let sc = scute(p); let h = hs(sc.y * 7.13 + sd * 3.1);
    let c0 = vec2f(p.x + .05, abs(p.z) * .8); let ang = atan2(c0.y, c0.x);
    let ray = ss(.35, .85, .5 + .5 * sin(ang * 11. + h * 30. + sin(p.x * 23. + h * 9.) * 1.5)) * ss(.0, .4, sc.z + .2);
    alb = mix(vec3f(.12, .075, .035), vec3f(.48, .3, .09), ray * (.5 + .5 * h));
    alb = mix(alb, vec3f(.2, .16, .07), .3 * hs(sc.y + 2.));
    let seam = ss(.0, .009, sc.x);
    alb *= .35 + .65 * seam;
    alb *= 1. - .18 * ss(1.4, .4, lv) * ss(.3, .5, abs(fract(sc.x * 95.) - .5)) * ss(.004, .02, sc.x); // growth rings
    alb = mix(alb, vec3f(.16, .2, .12), .25 * ss(.6, .9, hs(floor(p.x * 30.) + floor(p.z * 30.) * 7.)) * ss(.15, .05, p.y)); // a little algae low on the shell
    alb *= .8 + .2 * ss(.0, .03, sc.x); // each scute a shallow dome: shaded towards its seams
    spec = .55 + .4 * seam; gloss = 40.;
  } else if (u < .25) {
    // plastron: pale cream plates with darker seams
    let sx = abs(fract((p.x + .5) / .19) - .5); let sz2 = abs(p.z);
    alb = vec3f(.62, .55, .34) * (.75 + .25 * ss(.0, .05, min(sx * .19, sz2)));
  } else if (u > .8) {
    // eye: dark brown, glassy
    alb = vec3f(.03, .02, .015); spec = 3.; gloss = 90.;
  } else {
    // skin: plates and scales, pale edged; dark grey-olive above, pale yellow below; the neck wrinkled
    // dark above, pale below: measured from each part's own middle (flipper centre lines, the neck's axis)
    var mid = select(-.01, .025, p.x > .5);
    if (u > .42 && u < .6) { mid = -.025 - .03 * sat((abs(p.z) - .25) / .72); } else if (u > .62) { mid = -.035 - .01 * sat((-p.x - .34) / .2); }
    let top = ss(-.012, .012, p.y - mid);
    var base = mix(vec3f(.72, .66, .45), vec3f(.2, .21, .13), top);
    var q = vec2f(p.x, p.z) * select(26., 42., u > .42) + vec2f(p.y * 30., 0.);
    if (p.x > .58) { q = vec2f(p.x * 30., atan2(p.y - .03, p.z) * 4.); } // the head: big plates
    let id = floor(q + .5 * floor(q.yx)); let f = abs(fract(q + .5 * floor(q.yx)) - .5);
    let edge = ss(.38, .5, max(f.x, f.y));
    base *= .85 + .3 * hs(id.x * 3.7 + id.y * 11.1);
    alb = mix(base, vec3f(.62, .6, .44), edge * .45 * ss(2.5, 1., lv));
    if (p.x > .38 && p.x < .6) { alb *= 1. - .35 * ss(.6, 1., cos((p.x - .4) / .031 * 6.2831853)) * ss(2., .5, lv); } // neck folds
    if (p.x > .72 && abs(p.y - .018 - (p.x - .72) * .2) < .004) { alb *= .3; } // the mouth line
    if (u > .42 && u < .6) { alb = mix(alb, vec3f(.6, .58, .42), ss(.06, .02, abs(abs(p.z) - .62)) * .2 * top); }
  }
  let E = sunE(i.wp.y, z) * shadow1(i.wp + n * .05);
  let ca = caus(i.wp, dist);
  let H = normalize(V + L);
  var c = alb * (E * (.15 + .85 * sat(dot(n, L))) * (.45 + ca) + amb(i.wp, n, vv.g, z) * ${FR_AMB} + side(i.wp, n, 1., z) * .3 + hlW(n, V));
  c += E * pow(sat(dot(n, H)), gloss) * spec * .6 + vec3f(.25, .5, .6) * pow(1. - sat(dot(n, V)), 3.) * .2 * vv.g;
  c += alb * vec3f(.5, .7, .8) * pow(sat(dot(n, V)), 30.) * spec * .3; // wet sheen in the headlight
  c *= ${FR_LIT};
  let nz = ign(i.cp.xy); if (nz < i.fd.x || nz >= i.fd.y) { discard; }
  return fin(fog(c, i.wp, z));
}
`,
  put(i, a, o, k) {
    const p = i * 3;
    a[o] = TRT.P[p]; a[o + 1] = TRT.P[p + 1]; a[o + 2] = TRT.P[p + 2]; a[o + 3] = TRT.sz[i];
    a[o + 4] = TRT.H[p]; a[o + 5] = TRT.H[p + 1]; a[o + 6] = TRT.H[p + 2]; a[o + 7] = TRT.ph[i];
    a[o + 8] = TRT.seed[i]; a[o + 9] = TRT.bank[i]; a[o + 10] = k; a[o + 11] = TRT.head[i];
  },
  step(dt, t) {
    const cx = CRC[0], cy = CRC[1], cz = CRC[2], T = BUD.T;
    const look = (TRT.lookT += dt) > TURT_LOOK; if (look) TRT.lookT = 0;
    let visiting = -1; for (let i = 0; i < TURT_N; i++) if (TRT.mode[i]) visiting = i;
    for (let i = 0; i < TURT_N; i++) {
      const p = i * 3, l = i * 4, s = TRT.sz[i], P = TRT.P, V = TRT.V;
      const dc = hypot(P[p] - cx, P[p + 1] - cy, P[p + 2] - cz);
      // its loop goes on whatever it does
      TRT.orb[i] += TRT.sp[i] * dt;
      // come over to the submarine? (one at a time, now and then, only close by and during play)
      if (!TRT.mode[i] && look && visiting < 0 && !menu && GM.state === 'play' && t > TRT.until[i] && dc < TURT_NOTICE && rnd() < TURT_CHANCE) {
        TRT.mode[i] = 1; TRT.until[i] = t + rr(TURT_VISIT[0], TURT_VISIT[1]); visiting = i;
        TRT.look[i] = atan2(P[p + 2] - cz, P[p] - cx); // start circling from where it is
      } else if (TRT.mode[i] && (t > TRT.until[i] || menu || GM.state !== 'play')) { TRT.mode[i] = 0; TRT.until[i] = t + rr(TURT_COOL[0], TURT_COOL[1]); }
      if (TRT.mode[i]) {
        // circling the submarine, below the porthole, its radius breathing between 3.4 and 4.6 m
        TRT.look[i] += TURT_ORBIT[3] / TURT_ORBIT[0] * dt * (i % 2 ? -1 : 1);
        const R = TURT_ORBIT[0] + TURT_ORBIT[1] * sin(TRT.look[i] * 2 + i);
        T[0] = cx + cos(TRT.look[i]) * R; T[1] = cy + TURT_ORBIT[2]; T[2] = cz + sin(TRT.look[i]) * R;
        fdKeep(T[0], T[1], T[2], s * 0.8); T[0] += FDK[0]; T[1] += FDK[1]; T[2] += FDK[2];
        fdOut(T, 0, TURT_CLEAR + 0.3);
      } else {
        pathAt(TRT.L[l], TRT.L[l + 1], TRT.L[l + 2], TRT.L[l + 3], 0.8, 1.5, 1, 0, TRT.orb[i]);
        T[0] = PT[0]; T[1] = PT[1]; T[2] = PT[2];
      }
      fdSpring(P, V, p, T[0], T[1], T[2], TURT_SPRING, TURT_ACC, dt);
      { const v = hypot(V[p], V[p + 1], V[p + 2]); if (v > TURT_VMAX) { const f = TURT_VMAX / v; V[p] *= f; V[p + 1] *= f; V[p + 2] *= f; } }
      // never into rock: the shell centre and both front flipper tips
      let cm = 1e9, wx = 0, wy = 0, wz = 0; const H = TRT.H, zx = -H[p + 2], zz = H[p], zl = hypot(zx, zz) || 1;
      for (let b = -1; b <= 1; b++) { const qx = P[p] + zx / zl * s * 0.9 * b, qy = P[p + 1], qz = P[p + 2] + zz / zl * s * 0.9 * b, c = crClear(qx, qy, qz); if (c < cm) { cm = c; wx = qx; wy = qy; wz = qz; } }
      if (cm < TURT_CLEAR) {
        crAway(wx, wy, wz); const k = TURT_CLEAR - cm; P[p] += CRG[0] * k; P[p + 1] += CRG[1] * k; P[p + 2] += CRG[2] * k;
        const vn = V[p] * CRG[0] + V[p + 1] * CRG[1] + V[p + 2] * CRG[2]; if (vn < 0) { V[p] -= CRG[0] * vn; V[p + 1] -= CRG[1] * vn; V[p + 2] -= CRG[2] * vn; }
      }
      // and never into the submarine
      { const dx = P[p] - cx, dy = P[p + 1] - cy, dz = P[p + 2] - cz, d = hypot(dx, dy, dz), need = 2.6; if (d < need && d > 1e-3) { const k = (need - d) / d; P[p] += dx * k; P[p + 1] += dy * k; P[p + 2] += dz * k; } }
      if (P[p + 1] > -1.5) { P[p + 1] = -1.5; V[p + 1] = min(V[p + 1], 0); }
      // heading: the way it swims, turning slowly; banking into the turn
      const sp = hypot(V[p], V[p + 1], V[p + 2]), h0x = H[p], h0z = H[p + 2];
      if (sp > 0.05) fdTurn(H, p, V[p], V[p + 1], V[p + 2], min(1, dt * 0.9), 0.35);
      const turn = (h0x * H[p + 2] - h0z * H[p]) / max(dt, 1e-3);
      TRT.bank[i] += (clamp(-turn * 1.6, -0.4, 0.4) - TRT.bank[i]) * min(1, dt * 1.5);
      // the head turns to look at the submarine while it visits
      let hw = 0;
      if (TRT.mode[i]) { const ax = cx - P[p], az = cz - P[p + 2]; hw = clamp(atan2(H[p] * az - H[p + 2] * ax, H[p] * ax + H[p + 2] * az), -0.6, 0.6); }
      TRT.head[i] += (hw - TRT.head[i]) * min(1, dt * 1.2);
      TRT.ph[i] = (TRT.ph[i] + dt * TAU * (TURT_STROKE[0] + TURT_STROKE[1] * sp)) % TAU;
      crPut(TURTLE, i, P[p], P[p + 1], P[p + 2], s * 1.1);
    }
  },
});

// ================================================================ clownfish and their anemones
// In the coral gardens (world.js GARDENS) a few sea anemones sit on the floor, each with two or three clownfish.
// They potter about over their anemone and swim out a little way now and then. When the submarine comes close they
// dive into the tentacles and hide; while it stays, every few seconds one peeks out towards it, then darts back.
// ---------------------------------------------------------------- tuning
const CLOWN_HOMES = [10, 7, 4][LV];  // anemones with clownfish per quality level (High, Medium, Low)
const CLOWN_PER = [2, 3];      // clownfish per anemone (min, max)
const CLOWN_SIZE = [0.14, 0.19]; // length scale (the fish mesh is ~1.08 long)
const ANEM_SIZE = [0.38, 0.55];  // anemone radius, tentacle tips included (m)
const CLOWN_ROAM = [0.15, 0.55]; // pottering about: metres over the anemone (min, max)...
const CLOWN_OUT = [0.6, 1.2];    // ...and the way out now and then (m)
const CLOWN_SHY = 5;          // metres: the submarine closer than this, they hide...
const CLOWN_SAFE = 7;         // ...and come out again once it is farther than this
const CLOWN_PEEK = [2.5, 5];  // seconds between peeks while it stays close...
const CLOWN_PEEKD = [0.35, 0.6]; // ...how far out towards it a peek goes (m)...
const CLOWN_PEEKT = 1.1;      // ...and how long it looks (s)
const CLOWN_SPRING = 5;       // spring rate (1/s): small fish, quick
const CLOWN_ACC = 4;          // most acceleration (m/s²)
const CLOWN_CLEAR = 0.08;     // open water kept round them (m): they live right down on the reef

const CLMAX = 30, ANMAX = 10;
const ANM = { P: new Float64Array(ANMAX * 3), N: new Float64Array(ANMAX * 3), R: new Float64Array(ANMAX), seed: new Float64Array(ANMAX), hide: new Float64Array(ANMAX), shy: new Uint8Array(ANMAX), n: 0 };
const CLF = { P: new Float64Array(CLMAX * 3), V: new Float64Array(CLMAX * 3), H: new Float64Array(CLMAX * 3), T: new Float64Array(CLMAX * 3),
  home: new Int32Array(CLMAX), next: new Float64Array(CLMAX), peek: new Float64Array(CLMAX), tail: new Float64Array(CLMAX), sz: new Float64Array(CLMAX), seed: new Float64Array(CLMAX), n: 0 };
CR_INIT.push(() => {
  rseed(730);
  // one anemone per garden, the gardens taken in a fixed shuffled order; a flat open spot near the garden's middle
  const order = GARDENS.map((g, i) => [rnd(), i]).sort((a, b) => a[0] - b[0]);
  for (const [, gi] of order) {
    if (ANM.n >= CLOWN_HOMES) break;
    const [gx, gz, gr] = GARDENS[gi];
    for (let tr = 0; tr < 40; tr++) {
      const a = rnd() * TAU, r = sqrt(rnd()) * gr * 0.6, x = gx + cos(a) * r, z = gz + sin(a) * r, y = fdFloor(x, -12, z);
      if (!(y === y) || y < -54) continue;
      crAway(x, y + 0.2, z); if (CRG[1] < 0.65) continue;          // flat enough
      if (crClear(x, y + 1.2, z) < 0.8) continue;                  // open water over it to swim out into
      const k = ANM.n++; ANM.P.set([x, y - 0.03, z], k * 3); ANM.N.set([CRG[0], CRG[1], CRG[2]], k * 3); ANM.R[k] = rr(ANEM_SIZE[0], ANEM_SIZE[1]); ANM.seed[k] = rnd();
      const nf = CLOWN_PER[0] + (rnd() * (CLOWN_PER[1] - CLOWN_PER[0] + 1) | 0) - (LV > 0 && rnd() < 0.5 ? 1 : 0);
      for (let f = 0; f < max(1, nf) && CLF.n < CLMAX; f++) {
        const i = CLF.n++; CLF.home[i] = k; CLF.sz[i] = rr(CLOWN_SIZE[0], CLOWN_SIZE[1]); CLF.seed[i] = 4 + rnd() * 0.999; CLF.next[i] = rnd() * 3; CLF.tail[i] = rnd() * TAU;
        CLF.P.set([x + rr(-0.2, 0.2), y + 0.3, z + rr(-0.2, 0.2)], i * 3); CLF.T.set([x, y + 0.3, z], i * 3); CLF.H.set([1, 0, 0], i * 3);
      }
      break;
    }
  }
});
const CLOWN = crSpecies('clownfish', CLMAX, (lv) => meshFishL(lv, true), { vs: 'vsFish', fs: 'fsFish',
  put(i, a, o, k) {
    const p = i * 3, v = hypot(CLF.V[p], CLF.V[p + 1], CLF.V[p + 2]);
    a[o] = CLF.P[p]; a[o + 1] = CLF.P[p + 1]; a[o + 2] = CLF.P[p + 2]; a[o + 3] = CLF.sz[i];
    a[o + 4] = CLF.H[p]; a[o + 5] = CLF.H[p + 1]; a[o + 6] = CLF.H[p + 2]; a[o + 7] = CLF.tail[i];
    a[o + 8] = CLF.seed[i]; a[o + 9] = min(1, v * 2); a[o + 10] = k; a[o + 11] = 0.16 + min(0.2, v * 0.4);
  },
  step(dt, t) {
    const cx = CRC[0], cy = CRC[1], cz = CRC[2];
    // each anemone: is the submarine close enough to frighten its fish? (and its tentacles close up a little)
    for (let k = 0; k < ANM.n; k++) {
      const d = hypot(ANM.P[k * 3] - cx, ANM.P[k * 3 + 1] - cy, ANM.P[k * 3 + 2] - cz);
      ANM.shy[k] = d < CLOWN_SHY ? 1 : d > CLOWN_SAFE ? 0 : ANM.shy[k];
      ANM.hide[k] += (ANM.shy[k] - ANM.hide[k]) * min(1, dt * 2);
    }
    for (let i = 0; i < CLF.n; i++) {
      const p = i * 3, k = CLF.home[i], ap = k * 3, P = CLF.P, V = CLF.V, T = CLF.T, R = ANM.R[k];
      const ax = ANM.P[ap], ay = ANM.P[ap + 1], az = ANM.P[ap + 2], nx = ANM.N[ap], ny = ANM.N[ap + 1], nz = ANM.N[ap + 2];
      let look = false;
      if (ANM.shy[k]) {
        // hiding down in the tentacles; now and then one peeks out towards the submarine
        if (t > CLF.next[i]) { CLF.peek[i] = t + CLOWN_PEEKT; CLF.next[i] = t + CLOWN_PEEKT + rr(CLOWN_PEEK[0], CLOWN_PEEK[1]); }
        const tx = ax + nx * R * 0.35, ty = ay + ny * R * 0.35, tz = az + nz * R * 0.35;
        if (t < CLF.peek[i]) {
          let dx = cx - tx, dy = cy - ty, dz = cz - tz; const dl = hypot(dx, dy, dz) || 1, e = CLOWN_PEEKD[0] + (CLOWN_PEEKD[1] - CLOWN_PEEKD[0]) * fract(CLF.seed[i] * 7);
          T[p] = tx + dx / dl * e; T[p + 1] = ty + dy / dl * e + 0.1; T[p + 2] = tz + dz / dl * e; look = true;
        } else { const a = CLF.seed[i] * 40 + t * 0.3; T[p] = tx + cos(a) * R * 0.25; T[p + 1] = ty; T[p + 2] = tz + sin(a) * R * 0.25; }
      } else if (t > CLF.next[i]) {
        // pottering about over the anemone; once in a while further out
        const far = rnd() < 0.25, a = rnd() * TAU, r = far ? rr(CLOWN_OUT[0], CLOWN_OUT[1]) : rr(0, R * 0.9), h = far ? rr(0.2, 0.8) : rr(CLOWN_ROAM[0], CLOWN_ROAM[1]);
        T[p] = ax + cos(a) * r + nx * h; T[p + 1] = ay + ny * h; T[p + 2] = az + sin(a) * r + nz * h;
        CLF.next[i] = t + (far ? rr(1.5, 3) : rr(1, 3.5));
      }
      fdSpring(P, V, p, T[p], T[p + 1], T[p + 2], CLOWN_SPRING, CLOWN_ACC, dt);
      // never into the reef
      const c = crClear(P[p], P[p + 1], P[p + 2]);
      if (c < CLOWN_CLEAR) { crAway(P[p], P[p + 1], P[p + 2]); const e = CLOWN_CLEAR - c; P[p] += CRG[0] * e; P[p + 1] += CRG[1] * e; P[p + 2] += CRG[2] * e; const vn = V[p] * CRG[0] + V[p + 1] * CRG[1] + V[p + 2] * CRG[2]; if (vn < 0) { V[p] -= CRG[0] * vn; V[p + 1] -= CRG[1] * vn; V[p + 2] -= CRG[2] * vn; } }
      // heading: the way it swims; slow, it turns about (peeking: it faces the submarine)
      const sp = hypot(V[p], V[p + 1], V[p + 2]);
      if (look) fdTurn(CLF.H, p, cx - P[p], (cy - P[p + 1]) * 0.3, cz - P[p + 2], min(1, dt * 6), 0.5);
      else if (sp > 0.08) fdTurn(CLF.H, p, V[p], V[p + 1], V[p + 2], min(1, dt * 6), 0.5);
      else fdTurn(CLF.H, p, CLF.H[p] + sin(t * 0.7 + CLF.seed[i] * 30) * 0.05, 0, CLF.H[p + 2] + cos(t * 0.7 + CLF.seed[i] * 30) * 0.05, min(1, dt * 2), 0.5);
      CLF.tail[i] = (CLF.tail[i] + dt * (6 + sp * 25)) % TAU;
      crPut(CLOWN, i, P[p], P[p + 1], P[p + 2], CLF.sz[i] * 0.6);
    }
  },
});

// ---------------------------------------------------------------- anemone mesh
// Radius 1 (tentacle tips), y up along the floor's normal, the foot sunk in. aux: 0.1 column, 0.2 oral disc,
// -0.1 .. -1 tentacles (root .. tip). Levels: [column sides, tentacles, their segments, their sides]
const ANEM_LODS = [[20, 64, 6, 5], [14, 32, 4, 4], [10, 14, 2, 3], [8, 0, 0, 0]];
function meshAnemone(lv) {
  const [CS, TN, TK, TS] = ANEM_LODS[lv], m = new Mesh();
  // column, flaring into the disc's rim; the disc dips to the mouth
  const prof = [[0.34, -0.15], [0.33, 0.0], [0.3, 0.08], [0.34, 0.16], [0.37, 0.21], [0.25, 0.2], [0.1, 0.17], [0.0, 0.15]];
  let prev = null;
  for (let j = 0; j < prof.length; j++) {
    const [r, y] = prof[j], cur = [];
    for (let k = 0; k < CS; k++) { const a = k / CS * TAU; cur.push(m.v(cos(a) * r, y, sin(a) * r, j < 4 ? 0.1 : 0.2)); }
    if (prev) for (let k = 0; k < CS; k++) { const k2 = (k + 1) % CS; m.quad(prev[k], prev[k2], cur[k2], cur[k]); }
    prev = cur;
  }
  // tentacles: in rings on the disc, the inner ones more upright; a bubble at each tip
  rseed(740);
  for (let n = 0; n < TN; n++) {
    const f = (n + 0.5) / TN, r = 0.12 + 0.24 * sqrt(f), a = n * 2.39996 + rr(-0.1, 0.1), up = 0.95 - 0.6 * (r - 0.12) / 0.24, L = rr(0.5, 0.68);
    const ox = cos(a), oz = sin(a), pts = [];
    for (let j = 0; j <= TK; j++) { const t = j / TK, e = 1 - up; pts.push([ox * (r + L * t * (e + 0.25 * t)), 0.2 + L * t * (up - 0.15 * t * t), oz * (r + L * t * (e + 0.25 * t))]); }
    let pr = null;
    for (let j = 0; j <= TK; j++) {
      const t = j / TK, [px, py, pz] = pts[j], q = pts[min(TK, j + 1)], o = pts[max(0, j - 1)];
      let tx = q[0] - o[0], ty = q[1] - o[1], tz = q[2] - o[2]; const tl = hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      let sx = -tz, sz = tx; const sl = hypot(sx, sz) || 1; sx /= sl; sz /= sl; const ux = ty * sz, uy = tz * sx - tx * sz, uz = -ty * sx;
      const rad = 0.032 * (1 - 0.3 * t) + 0.022 * ss01((t - 0.7) / 0.25) * (TK > 2 ? 1 : 0.5), cur = [];
      for (let k = 0; k < TS; k++) { const b = k / TS * TAU; cur.push(m.v(px + (sx * cos(b) + ux * sin(b)) * rad, py + uy * sin(b) * rad, pz + (sz * cos(b) + uz * sin(b)) * rad, -(0.1 + 0.9 * t))); }
      if (pr) for (let k = 0; k < TS; k++) { const k2 = (k + 1) % TS; m.quad(pr[k], cur[k], cur[k2], pr[k2]); }
      pr = cur;
    }
    const e = pts[TK], tip = m.v(e[0] * 1.02, e[1] + 0.03, e[2] * 1.02, -1); for (let k = 0; k < TS; k++) m.tri(pr[k], tip, pr[(k + 1) % TS]);
  }
  return m;
}
const S_ANEM = /*wgsl*/`
// anemone: a = position, radius; b = up (the floor's normal), spin; c = seed, hiding (0..1), mesh level; d = dither
struct AO_ { @builtin(position) cp: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) op: vec3f,
  @location(3) @interpolate(flat) k: vec4f, @location(4) @interpolate(flat) fd: vec2f, @location(5) u: f32 };
@vertex fn vsAnem(i: CVI) -> AO_ {
  var o: AO_;
  var l = i.p; let u = i.n.w; let t = g.cam.w; let sd = i.c.x;
  if (u < 0.) {
    // the tentacles sway in the swell (more towards the tips, each its own way), and draw in while the fish hide
    let tt = (-u - .1) / .9; let ph = dot(i.p.xz, vec2f(7.3, 5.1)) + sd * 20.;
    let w = tt * tt;
    l.x += (sin(t * .9 + ph) + .4 * sin(t * 2.3 + ph * 1.7)) * .09 * w + sin(t * .5 + sd * 9.) * .06 * w;
    l.z += (cos(t * .75 + ph * 1.3) + .4 * cos(t * 2.1 + ph * 2.1)) * .09 * w;
    let h = i.c.y * tt; l.x *= 1. - .3 * h; l.z *= 1. - .3 * h; l.y -= .12 * h;
  }
  let Y = normalize(i.b.xyz); let X0 = normalize(cross(Y, vec3f(0., 0., 1.)) + vec3f(1e-5, 0., 0.)); let Z0 = cross(X0, Y);
  let cs = cos(i.b.w); let sn = sin(i.b.w); let X = X0 * cs + Z0 * sn; let Z = Z0 * cs - X0 * sn;
  let w = i.a.xyz + (X * l.x + Y * l.y + Z * l.z) * i.a.w;
  o.cp = g.vp * vec4f(w, 1.); o.wp = w; o.n = X * i.n.x + Y * i.n.y + Z * i.n.z; o.op = i.p; o.k = i.c; o.fd = i.d.xy; o.u = u;
  return o;
}
// colours by seed: [column, tentacle, tip] (magenta, green bubble-tip, rose)
fn anCol(s: f32, part: f32) -> vec3f {
  let v = floor(fract(s * 3.7) * 3.);
  if (v < 1.) { return select(select(vec3f(.85, .45, .95), vec3f(.55, .12, .5), part < 1.5), vec3f(.35, .08, .2), part < .5); }
  if (v < 2.) { return select(select(vec3f(.9, .35, .75), vec3f(.25, .55, .3), part < 1.5), vec3f(.3, .2, .12), part < .5); }
  return select(select(vec3f(1., .75, .6), vec3f(.85, .35, .3), part < 1.5), vec3f(.5, .15, .1), part < .5);
}
`;
const ANEM = crSpecies('anemone', ANMAX, meshAnemone, { vs: 'vsAnem', fs: 'fsAnem', fsGlow: 'fsAnemG', wgsl: S_ANEM + /*wgsl*/`
@fragment fn fsAnem(i: AO_, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let n0 = normalize(i.n); let n = select(-n0, n0, ff);
  let L = g.sun.xyz; let V = normalize(g.cam.xyz - i.wp); let dist = length(g.cam.xyz - i.wp); let z = zone(i.wp);
  var alb = anCol(i.k.x, 0.); var trn = 0.;
  if (i.u < 0.) { let tt = (-i.u - .1) / .9; alb = mix(anCol(i.k.x, 1.), anCol(i.k.x, 2.), ss(.6, .95, tt)); trn = .6; }
  else if (i.u > .15) { alb = mix(anCol(i.k.x, 1.) * .6, vec3f(.9, .8, .6), ss(.05, .0, length(i.op.xz)) * .6); }
  else { alb *= (.75 + .15 * sin(atan2(i.op.z, i.op.x) * 24.)) * (.7 + .3 * ss(-.1, .15, i.op.y)); } // the column: ridged, darker at the foot
  let E = sunE(i.wp.y, z) * shadow1(i.wp + n * .05); let ca = caus(i.wp, dist);
  var c = alb * (E * (.2 + .8 * sat(dot(n, L))) * (.45 + ca) + amb(i.wp, n, .6, z) * ${FR_AMB} + hlW(n, V));
  c += alb * trn * (E * pow(sat(dot(-V, L)), 2.) * .5 + hlW(-n, V) * .3);
  c += E * pow(sat(dot(n, normalize(V + L))), 30.) * .3;
  c *= ${FR_LIT};
  let nz = ign(i.cp.xy); if (nz < i.fd.x || nz >= i.fd.y) { discard; }
  return fin(fog(c, i.wp, z));
}
`, wgslG: S_ANEM + /*wgsl*/`
// the tentacle tips fluoresce faintly in the dark
@fragment fn fsAnemG(i: AO_) -> @location(0) vec4f {
  let vd = dot(i.wp - g.cam.xyz, g.fwd.xyz); let vis = crVis(i.cp, vd); let nz = ign(i.cp.xy);
  if (vis <= 0. || nz < i.fd.x || nz >= i.fd.y || i.u > -.7) { discard; }
  let tt = (-i.u - .1) / .9; let dist = length(g.cam.xyz - i.wp);
  let e = ss(.75, .98, tt) * (.7 + .3 * sin(g.cam.w * .8 + i.k.x * 30.)) * (1. - .6 * i.k.y);
  return vec4f(anCol(i.k.x, 2.) * e * .12 * vis * exp(-.04 * dist), 0.);
}
`,
  put(k, a, o, lv) {
    a[o] = ANM.P[k * 3]; a[o + 1] = ANM.P[k * 3 + 1]; a[o + 2] = ANM.P[k * 3 + 2]; a[o + 3] = ANM.R[k];
    a[o + 4] = ANM.N[k * 3]; a[o + 5] = ANM.N[k * 3 + 1]; a[o + 6] = ANM.N[k * 3 + 2]; a[o + 7] = ANM.seed[k] * 40;
    a[o + 8] = ANM.seed[k]; a[o + 9] = ANM.hide[k]; a[o + 10] = lv; a[o + 11] = 0;
  },
  step() { for (let k = 0; k < ANM.n; k++) crPut(ANEM, k, ANM.P[k * 3], ANM.P[k * 3 + 1] + ANM.R[k] * 0.3, ANM.P[k * 3 + 2], ANM.R[k]); },
});

// ================================================================ seahorses
// On the kelp, a little way up from the holdfast, seahorses hang on with their tails coiled round a stem. They sway
// with the water, turn their heads to watch the submarine, and their dorsal and pectoral fins flutter.
// ---------------------------------------------------------------- tuning
const SEA_N = [14, 10, 6][LV];   // seahorses per quality level (High, Medium, Low)
const SEA_SIZE = [0.9, 1.15];    // scale on the model (~0.3 m tall)
const SEA_GRIP = [0.35, 0.7];    // where the tail grips the stem: metres above the holdfast
const SEA_LOOK = 6;              // metres: closer than this they turn their heads to the submarine
const SEA_FLUTTER = 38;          // dorsal fin flutter (rad/s)
const SEA_EDGE = 0.07;           // the stem is a ribbon ~0.17 m wide: the tail grips its edge, this far from its middle (m)
const SEA_COIL = 0.024;          // radius of the tail's coil round the edge (m)

const SHMAX = 14;
const SH = { P: new Float64Array(SHMAX * 3), Y: new Float64Array(SHMAX * 3), spin: new Float64Array(SHMAX), sz: new Float64Array(SHMAX),
  seed: new Float64Array(SHMAX), look: new Float64Array(SHMAX), n: 0 };
CR_INIT.push(() => {
  rseed(750); const n = KELPSTEM.length / 10, used = new Set();
  for (let tr = 0; tr < 4000 && SH.n < SEA_N; tr++) {
    const c = rnd() * n | 0; if (used.has(c)) continue;
    const o = c * 10, x = KELPSTEM[o], y = KELPSTEM[o + 1], z = KELPSTEM[o + 2], ph = KELPSTEM[o + 4], sr = KELPSTEM[o + 5];
    // only where the submarine can go (the game grid, a little beyond)
    if (x < GX0 - 6 || x > GX0 + GNX * GS + 6 || z < GZ0 - 6 || z > GZ0 + GNZ * GS + 6 || y < GY0) continue;
    // stem 0 as world.js draws it near the holdfast: from stem(0, 0), a ribbon leaning 0.1 rad along its yaw
    const a = ph, bx = x + cos(a) * sr, bz = z + sin(a) * sr, yaw = a + PI / 2, h = rr(SEA_GRIP[0], SEA_GRIP[1]);
    const dx = sin(0.1) * cos(yaw), dy = cos(0.1), dz = sin(0.1) * sin(yaw);
    // the ribbon's width runs along (-sin yaw, 0, cos yaw); the seahorse's sides face along it, its belly out from the
    // face; its tail grips one of the two edges
    const wx = -sin(yaw), wz = cos(yaw), edge = rnd() < 0.5 ? SEA_EDGE : -SEA_EDGE;
    const px = bx + dx * h + wx * edge, py = y + dy * h, pz = bz + dz * h + wz * edge;
    // the model's x axis (its tail's coil width) along the ribbon's width: spin round Y = d
    const X0l = hypot(dy, -dx) || 1; // X0 = cross(Y, (0, 0, 1)) = (dy, -dx, 0), as the vertex shader has it
    const ax = dy / X0l, ay = -dx / X0l, az = 0, zx = ay * dz - az * dy, zy = az * dx - ax * dz, zz = ax * dy - ay * dx; // Z0 = X0 x Y
    let spin = atan2(wx * zx + wz * zz, wx * ax + wz * az); if (rnd() < 0.5) spin += PI; // on either face of the ribbon
    // room for the body (it stands out ~0.15 m from the stem)
    const fx = cos(spin) * zx - sin(spin) * ax, fz = cos(spin) * zz - sin(spin) * az;
    if (crClear(px + fx * 0.15, py + 0.15, pz + fz * 0.15) < 0.1 || crClear(px, py, pz) < 0.05) continue;
    used.add(c); const k = SH.n++;
    SH.P.set([px, py, pz], k * 3); SH.Y.set([dx, dy, dz], k * 3); SH.spin[k] = spin; SH.sz[k] = rr(SEA_SIZE[0], SEA_SIZE[1]); SH.seed[k] = rnd();
  }
});

// ---------------------------------------------------------------- seahorse mesh
// In metres (~0.3 m tall), y up the stem, the stem's ribbon across x, the belly towards +z. The spine runs from the
// tail tip (coiled round the stem at the origin) up the free tail, the belly and chest to the neck; the head sits on
// it at an angle with its tube snout. aux: 0.1 + 0.25 s along the spine (s 0 tail tip .. 1 neck), 0.4 head, 0.5
// pectoral fins, 0.6 dorsal fin, 0.9 eyes.
// Levels: [spine rings, ring sides, head rings, snout rings, eye rings (0: painted), fins (0 none, 1 dorsal, 2 all)]
const SEA_LODS = [[72, 10, 9, 8, 3, 2], [36, 7, 6, 4, 2, 2], [18, 5, 4, 2, 0, 1], [9, 4, 3, 1, 0, 0]];
// the spine: s 0..0.42 coils round the stem's edge (1.1 turns, rising a little, ending on the +z face), then the free tail
// rises out from the stem to the trunk, the belly bulges forward (+z), the chest and the neck curve back
const SEA_SPINE = [[0.015, 0.024], [0.05, 0.055], [0.1, 0.085], [0.15, 0.1], [0.2, 0.1], [0.24, 0.085], [0.262, 0.09]]; // [y, z]
function seaSpine(s) {
  if (s <= 0.42) {
    const q = s / 0.42, th = PI / 2 - (1 - q) * 1.1 * TAU;
    return [SEA_COIL * cos(th), -0.035 + 0.05 * q, SEA_COIL * sin(th)];
  }
  // a Catmull-Rom curve through SEA_SPINE
  const q = (s - 0.42) / 0.58 * (SEA_SPINE.length - 1), i = min(SEA_SPINE.length - 2, floor(q)), f = q - i;
  const a = SEA_SPINE[max(0, i - 1)], b = SEA_SPINE[i], c = SEA_SPINE[i + 1], d = SEA_SPINE[min(SEA_SPINE.length - 1, i + 2)];
  const cr = (k) => 0.5 * (2 * b[k] + (-a[k] + c[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * f * f * f);
  return [0, cr(0), cr(1)];
}
// spine radius: thin tail, deep belly, slim neck; and the plates: each ring of the trunk and tail a raised band
const seaRad = (s) => s < 0.42 ? 0.0045 + 0.004 * s / 0.42 : s < 0.62 ? mix(0.0085, 0.017, ss01((s - 0.42) / 0.2)) : s < 0.86 ? mix(0.017, 0.026, sin(PI * (s - 0.62) / 0.3)) + 0.004 : mix(0.02, 0.013, ss01((s - 0.86) / 0.14));
function meshSeahorse(lv) {
  const [NS, SD, HR, NR, ER, FN] = SEA_LODS[lv], m = new Mesh();
  const qd = (a, b, c, d, r) => { // a quad facing away from r
    const P = m.p, o = a * 3, ux = P[b * 3] - P[o], uy = P[b * 3 + 1] - P[o + 1], uz = P[b * 3 + 2] - P[o + 2], vx = P[c * 3] - P[o], vy = P[c * 3 + 1] - P[o + 1], vz = P[c * 3 + 2] - P[o + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * (P[o] - r[0]) + ny * (P[o + 1] - r[1]) + nz * (P[o + 2] - r[2]) >= 0) m.quad(a, b, c, d); else m.quad(a, d, c, b);
  };
  // spine tube, its frame carried along (rotation-minimising), its section a rounded square (the ridges)
  let ux = 0, uy = 0, uz = 1, prev = null, pc = null;
  for (let j = 0; j <= NS; j++) {
    const s = j / NS, c = seaSpine(s), c2 = seaSpine(min(1, s + 0.002)), c1 = seaSpine(max(0, s - 0.002));
    let tx = c2[0] - c1[0], ty = c2[1] - c1[1], tz = c2[2] - c1[2]; const tl = hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    let sx = uy * tz - uz * ty, sy = uz * tx - ux * tz, sz = ux * ty - uy * tx; const sl = hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    ux = ty * sz - tz * sy; uy = tz * sx - tx * sz; uz = tx * sy - ty * sx;
    const nring = s < 0.42 ? 40 : 30, band = lv < 2 ? 1 + 0.12 * pow(abs(cos(PI * s * nring)), 6) : 1;
    const r = seaRad(s) * band * (j === 0 ? 0.3 : 1), deep = s > 0.62 && s < 0.9 ? 1.25 : 1, cur = [];
    for (let k = 0; k < SD; k++) {
      const a = k / SD * TAU, ca = cos(a), sa = sin(a), sq = 1 + (lv < 2 ? 0.1 * cos(4 * a) : 0);
      cur.push(m.v(c[0] + (sx * ca + ux * sa * deep) * r * sq, c[1] + (sy * ca + uy * sa * deep) * r * sq, c[2] + (sz * ca + uz * sa * deep) * r * sq, 0.1 + 0.25 * s));
    }
    if (prev) for (let k = 0; k < SD; k++) qd(prev[k], cur[k], cur[(k + 1) % SD], prev[(k + 1) % SD], pc);
    prev = cur; pc = c;
  }
  // head: an ellipsoid set forward on the neck, crowned (coronet); the tube snout, flared at the mouth
  const N = seaSpine(1), hc = [0, N[1] + 0.012, N[2] + 0.018], hr = [0.015, 0.02, 0.026];
  { const rings = [];
    for (let j = 0; j <= HR; j++) { const th = j / HR * PI, r = []; for (let k = 0; k < HR * 2; k++) { const a = k / (HR * 2) * TAU;
      const cro = lv < 2 ? 0.25 * ss01((cos(th) - 0.6) / 0.4) * ss01((-sin(a) - 0.2) / 0.8) : 0; // the coronet
      r.push(m.v(hc[0] + sin(th) * cos(a) * hr[0], hc[1] + cos(th) * hr[1] * (1 + cro), hc[2] + sin(th) * sin(a) * hr[2] * (1 - 0.2 * cos(th)), 0.4)); } rings.push(r); }
    for (let j = 0; j < HR; j++) for (let k = 0; k < HR * 2; k++) { const k2 = (k + 1) % (HR * 2); qd(rings[j][k], rings[j + 1][k], rings[j + 1][k2], rings[j][k2], hc); }
  }
  { const S = 6 + (lv < 2 ? 2 : 0) - (lv > 2 ? 3 : 0), a0 = [0, hc[1] - 0.004, hc[2] + 0.018], a1 = [0, hc[1] - 0.012, hc[2] + 0.068], rings = [];
    for (let j = 0; j <= NR; j++) { const f = j / NR, cx = mix(a0[0], a1[0], f), cy = mix(a0[1], a1[1], f), cz = mix(a0[2], a1[2], f), rad = mix(0.0075, 0.0045, f) + 0.0028 * ss01((f - 0.8) / 0.2), r = [];
      for (let k = 0; k < S; k++) { const a = k / S * TAU; r.push(m.v(cx + cos(a) * rad, cy + sin(a) * rad * 1.15, cz, 0.4)); } rings.push([r, [cx, cy, cz - 0.01]]); }
    for (let j = 0; j < NR; j++) for (let k = 0; k < S; k++) { const k2 = (k + 1) % S; qd(rings[j][0][k], rings[j + 1][0][k], rings[j + 1][0][k2], rings[j][0][k2], rings[j][1]); }
    const e = rings[NR][0], ctr = m.v(a1[0], a1[1], a1[2] + 0.001, 0.4); for (let k = 0; k < S; k++) m.tri(e[k], e[(k + 1) % S], ctr);
  }
  // eyes: domes on the sides of the head
  if (ER) for (const sg of [1, -1]) {
    const cx = sg * 0.013, cy = hc[1] + 0.004, cz = hc[2] + 0.006, r = 0.0055, NE = ER * 4, ap = m.v(cx + sg * r, cy, cz, 0.9); let pv = null;
    for (let j = 1; j <= ER; j++) { const th = j / ER * PI * 0.5, cur = []; for (let k = 0; k < NE; k++) { const a = k / NE * TAU; cur.push(m.v(cx + sg * cos(th) * r, cy + cos(a) * sin(th) * r, cz + sin(a) * sin(th) * r, 0.9)); }
      for (let k = 0; k < NE; k++) { const k2 = (k + 1) % NE; if (!pv) { m.tri(ap, cur[k], cur[k2]); } else qd(pv[k], cur[k], cur[k2], pv[k2], [cx - sg * r, cy, cz]); } pv = cur; }
  }
  // fins: membranes; the dorsal on the back of the trunk, the pectorals behind the head
  const memb = (A, B, nT, nS, aux) => { const gr = [];
    for (let s = 0; s <= nS; s++) { const r = []; for (let t = 0; t <= nT; t++) { const a = A(t / nT), b = B(t / nT), f = s / nS; r.push(m.v(mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f), aux)); } gr.push(r); }
    for (let s = 0; s < nS; s++) for (let t = 0; t < nT; t++) m.quad(gr[s][t], gr[s][t + 1], gr[s + 1][t + 1], gr[s + 1][t]); };
  if (FN) {
    // the dorsal fin's base runs along the back over the trunk (s 0.66 .. 0.8); it stands out backwards (-z)
    const back = (t) => { const s = 0.66 + 0.14 * t, c = seaSpine(s), r = seaRad(s) * 1.2; return [0, c[1], c[2] - r]; };
    memb(back, (t) => { const b = back(t); return [0, b[1] + 0.004, b[2] - 0.022 * sin(PI * pow(t, 0.8)) - 0.004]; }, FN > 1 ? 6 : 3, FN > 1 ? 2 : 1, 0.6);
    if (FN > 1) for (const sg of [1, -1]) {
      const bx = sg * 0.012, by = N[1] - 0.004, bz = N[2] - 0.004;
      memb((t) => [bx, by - 0.01 * t, bz + 0.002 * t], (t) => [bx + sg * 0.012, by + 0.002 - 0.014 * t, bz - 0.008 - 0.004 * sin(PI * t)], 3, 1, 0.5);
    }
  }
  return m;
}
const SEAHORSE = crSpecies('seahorse', SHMAX, meshSeahorse, { vs: 'vsSea', fs: 'fsSea', wgsl: /*wgsl*/`
// seahorse: a = where the tail grips, scale; b = up the stem, spin; c = seed, head turn, mesh level; d = dither
struct SO { @builtin(position) cp: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) op: vec3f,
  @location(3) @interpolate(flat) k: vec4f, @location(4) @interpolate(flat) fd: vec2f, @location(5) u: f32 };
fn rotX(v: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(v.x, v.y * c - v.z * s, v.y * s + v.z * c); }
fn rotY(v: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }
@vertex fn vsSea(i: CVI) -> SO {
  var o: SO;
  var l = i.p; var n = i.n.xyz; let u = i.n.w; let t = g.cam.w; let sd = i.c.x;
  // the spine position s of this vertex (the head and fins count as the top)
  let s = select(1., sat((u - .1) / .25), u < .37);
  // fins flutter: a fast wave across the dorsal fin, the pectorals beating
  if (u > .55 && u < .7) { let e = sat((.075 - l.z) / .03); l.x += sin(t * ${SEA_FLUTTER} + l.y * 900.) * .0045 * e; }
  if (u > .45 && u < .55) { l.z += sin(t * ${SEA_FLUTTER} * .8 + sd * 9.) * .004 * sat(abs(l.x) / .02 - .5); }
  // the head turns to look (c.y) and nods; the body above the grip sways and leans with the swell
  if (u > .37) { let pv = vec3f(0., .262, .09); let yw = i.c.y; let nd = .12 * sin(t * .5 + sd * 13.);
    l = pv + rotY(rotX(l - pv, nd), yw); n = rotY(rotX(n, nd), yw); }
  let w = ss(.4, .8, s);
  let lean = (.1 * sin(t * .6 + sd * 20.) + .04 * sin(t * 1.7 + sd * 7.)) * w; let turn = .18 * sin(t * .3 + sd * 31.) * w;
  let pv = vec3f(0., .015, .024); l = pv + rotY(rotX(l - pv, lean), turn); n = rotY(rotX(n, lean), turn);
  let Y = normalize(i.b.xyz); let X0 = normalize(cross(Y, vec3f(0., 0., 1.)) + vec3f(1e-5, 0., 0.)); let Z0 = cross(X0, Y);
  let cs = cos(i.b.w); let sn = sin(i.b.w); let X = X0 * cs + Z0 * sn; let Z = Z0 * cs - X0 * sn;
  let wp = i.a.xyz + (X * l.x + Y * l.y + Z * l.z) * i.a.w;
  o.cp = g.vp * vec4f(wp, 1.); o.wp = wp; o.n = X * n.x + Y * n.y + Z * n.z; o.op = i.p; o.k = i.c; o.fd = i.d.xy; o.u = u;
  return o;
}
@fragment fn fsSea(i: SO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let n0 = normalize(i.n); let nn = select(n0, select(-n0, n0, ff), i.u > .45 && i.u < .7); // the fins are open sheets
  let L = g.sun.xyz; let V = normalize(g.cam.xyz - i.wp); let dist = length(g.cam.xyz - i.wp); let z = zone(i.wp); let p = i.op; let lv = i.k.z;
  // colour by seed: yellow, orange-red, brown; a darker back, paler belly; the ring plates edged dark, white speckles
  let v = floor(fract(i.k.x * 5.3) * 3.);
  var base = vec3f(.95, .7, .12); if (v > .5) { base = vec3f(.95, .38, .12); } if (v > 1.5) { base = vec3f(.5, .3, .14); }
  var alb = base; var trn = 0.; var spec = .4;
  if (i.u < .37) {
    let s = sat((i.u - .1) / .25);
    let ring = abs(fract(s * select(30., 40., s < .42)) - .5) * 2.;
    alb *= .55 + .45 * ss(.95, .6, ring) * (1. - .25 * ss(.0, .5, p.z - .09 * ss(.42, .6, s)));
    alb = mix(alb, vec3f(.95, .92, .85), step(.93, hs(floor(p.y * 400.) + floor(p.x * 400. + p.z * 300.) * 7. + i.k.x)) * ss(1.5, .5, lv) * .6);
  } else if (i.u < .45) {
    alb *= .85 + .15 * sin(p.y * 600.); // fine bands round the snout and head
    alb = mix(alb, vec3f(.15, .08, .03), ss(.004, .0, abs(p.z - .175)) * .5); // dark tip of the snout
    if (lv > 1.5) { alb = mix(alb, vec3f(.02), ss(.006, .004, length(vec2f(p.y - .278, p.z - .114)))); } // painted eye far away
  } else if (i.u < .7) { alb = mix(base, vec3f(1.), .3); trn = .7; spec = .2; } // fins: thin and clear
  else { let ec = length(vec2f(p.y - .278, p.z - .114)) / .0055; alb = mix(vec3f(.85, .6, .1), vec3f(.01), ss(.7, .5, ec)); spec = 2.; }
  let E = sunE(i.wp.y, z) * shadow1(i.wp + nn * .03); let ca = caus(i.wp, dist);
  var c = alb * (E * (.2 + .8 * sat(dot(nn, L))) * (.45 + ca) + amb(i.wp, nn, .7, z) * ${FR_AMB} + hlW(nn, V));
  c += alb * trn * hlW(-nn, V) * .4;
  c += (E + vec3f(.4)) * pow(sat(dot(nn, normalize(V + L))), 40.) * spec * .4;
  c *= ${FR_LIT};
  let nz = ign(i.cp.xy); if (nz < i.fd.x || nz >= i.fd.y) { discard; }
  return fin(fog(c, i.wp, z));
}
`,
  put(k, a, o, lv) {
    a[o] = SH.P[k * 3]; a[o + 1] = SH.P[k * 3 + 1]; a[o + 2] = SH.P[k * 3 + 2]; a[o + 3] = SH.sz[k];
    a[o + 4] = SH.Y[k * 3]; a[o + 5] = SH.Y[k * 3 + 1]; a[o + 6] = SH.Y[k * 3 + 2]; a[o + 7] = SH.spin[k];
    a[o + 8] = SH.seed[k]; a[o + 9] = SH.look[k]; a[o + 10] = lv; a[o + 11] = 0;
  },
  step(dt) {
    const cx = CRC[0], cy = CRC[1], cz = CRC[2];
    for (let k = 0; k < SH.n; k++) {
      const p = k * 3, dx = cx - SH.P[p], dz = cz - SH.P[p + 2], d = hypot(dx, cy - SH.P[p + 1], dz);
      // the head turns towards the submarine when it is close: the angle between its belly direction and the camera
      let want = 0;
      if (d < SEA_LOOK) {
        const Yx = SH.Y[p], Yy = SH.Y[p + 1], Yz = SH.Y[p + 2], l = hypot(Yy, Yx) || 1, ax = Yy / l, ay = -Yx / l;
        const zx = ay * Yz, zz = ax * Yy - ay * Yx, zy = -ax * Yz, c = cos(SH.spin[k]), s = sin(SH.spin[k]);
        const fx = c * zx - s * ax, fz = c * zz, sx = ax * c + zx * s, sz = zz * s; // belly (Z) and side (X) directions, flat
        want = clamp(atan2(dx * sx + dz * sz, dx * fx + dz * fz), -0.8, 0.8);
      }
      SH.look[k] += (want - SH.look[k]) * min(1, dt * 1.5);
      crPut(SEAHORSE, k, SH.P[p], SH.P[p + 1] + 0.12 * SH.sz[k], SH.P[p + 2], 0.25 * SH.sz[k]);
    }
  },
});

// ================================================================ octopuses
// One or two octopuses sit on flat rock, their eight arms spread over it, writhing (each arm curls and uncurls on its
// own, the tips coiling), the mantle breathing. Their skin changes colour slowly: red-brown, mottled sand, dark
// purple-red, pale, with dark clouds passing over now and then. When the submarine comes close they flush dark and
// draw their arms in.
// ---------------------------------------------------------------- tuning
const OCTO_N = [2, 2, 1][LV];   // octopuses per quality level (High, Medium, Low)
const OCTO_SIZE = [0.9, 1.15];  // scale on the model (arms ~0.5 m long: ~1.2 m across)
const OCTO_FLAT = 0.08;         // the rock under the arms may differ from flat by at most this (m)
const OCTO_ALARM = [5, 8];      // metres: closer than this it flushes and draws in, farther than this it relaxes
const OCTO_ARM = 0.5;           // arm length (m, before the scale)

const OCMAX = 2, OC = { P: new Float64Array(OCMAX * 3), N: new Float64Array(OCMAX * 3), yaw: new Float64Array(OCMAX), sz: new Float64Array(OCMAX),
  seed: new Float64Array(OCMAX), al: new Float64Array(OCMAX), on: new Uint8Array(OCMAX), n: 0 };
CR_INIT.push(() => {
  rseed(760);
  for (let tr = 0; tr < 3000 && OC.n < OCTO_N; tr++) {
    const x = GX0 + 6 + rnd() * (GNX * GS - 12), z = GZ0 + 6 + rnd() * (GNZ * GS - 12), y = fdFloor(x, GY0 + GNY * GS + 2, z);
    if (!(y === y) || y < GY0) continue;
    const s = rr(OCTO_SIZE[0], OCTO_SIZE[1]), r = (OCTO_ARM + 0.1) * s;
    crAway(x, y + 0.2, z); if (CRG[1] < 0.85) continue;            // flat-topped rock
    if (crClear(x, y + 0.45, z) < 0.35) continue;                  // room over it
    let ok = true;
    for (let k = 0; k < 8 && ok; k++) { const a = k / 8 * TAU, f = fdFloor(x + cos(a) * r, y + 0.6, z + sin(a) * r); ok = f === f && abs(f - y) < OCTO_FLAT; }
    if (!ok) continue;
    let far = true; for (let j = 0; j < OC.n; j++) if (hypot(OC.P[j * 3] - x, OC.P[j * 3 + 2] - z) < 25) far = false;
    if (!far) continue;
    const k = OC.n++; OC.P.set([x, y - 0.01, z], k * 3); OC.N.set([0, 1, 0], k * 3); OC.yaw[k] = rnd() * TAU; OC.sz[k] = s; OC.seed[k] = rnd();
  }
  if (OC.n < OCTO_N) console.log('octopus: found ' + OC.n + ' flat rock tops');
});

// ---------------------------------------------------------------- octopus mesh
// Metres, y up from the rock. The head (with the eyes) sits low at the front (+x), the mantle rises behind it. aux:
// 0.15 mantle, 0.3 head, 0.4 siphon, 0.9 eyes; arms: -(0.1 + 0.1 k) skin of arm k, -(0.15 + 0.1 k) its suckers. An
// arm vertex is stored in the arm's own space: x = t (0 root .. 1 tip), y, z = its offset from the arm's centre line
// across the arm (up, side); the vertex shader lays the arm out along its curve.
// Levels: [body rings, body sides, arm segments, arm sides, suckers per arm (0: painted), sucker sides, papillae]
const OCTO_LODS = [[16, 24, 32, 10, 24, 6, 1], [10, 14, 18, 7, 12, 4, 1], [6, 9, 10, 5, 0, 0, 0], [4, 6, 5, 4, 0, 0, 0]];
const octoRad = (t) => 0.026 * pow(1 - t, 0.85) + 0.0035; // arm radius (m)
function meshOcto(lv) {
  const [BR, BS, AS, AD, SK, SS_, PAP] = OCTO_LODS[lv], m = new Mesh();
  // an ellipsoid (centre c, radii r, tilted back by tilt round z), dented by papillae close up
  const ell = (c, r, tilt, aux, cut) => {
    const rings = [], ct = cos(tilt), st = sin(tilt);
    for (let j = 0; j <= BR; j++) { const th = j / BR * PI, row = [];
      for (let k = 0; k < BS; k++) { const a = k / BS * TAU; let x = sin(th) * cos(a) * r[0], y = cos(th) * r[1], z = sin(th) * sin(a) * r[2];
        if (PAP && aux < 0.2) { const b = 1 + 0.06 * max(0, sin(x * 90 + 1.3) * sin(y * 80) * sin(z * 85 + 0.7)); x *= b; y *= b; z *= b; }
        if (cut && y < -r[1] * 0.55) y = -r[1] * 0.55 + (y + r[1] * 0.55) * 0.2; // flattened underneath
        row.push(m.v(c[0] + x * ct - y * st, c[1] + x * st + y * ct, c[2] + z, aux)); }
      rings.push(row); }
    for (let j = 0; j < BR; j++) for (let k = 0; k < BS; k++) { const k2 = (k + 1) % BS; m.quad(rings[j][k], rings[j][k2], rings[j + 1][k2], rings[j + 1][k]); }
  };
  ell([-0.07, 0.16, 0], [0.12, 0.085, 0.09], 0.75, 0.15, false); // mantle: up and back
  ell([0.03, 0.075, 0], [0.075, 0.06, 0.08], 0, 0.3, true);       // head, over the arm roots
  // eyes: domes high on the sides of the head
  for (const sg of [1, -1]) { const ER = max(2, BR >> 2), NE = ER * 4, cx = 0.055, cy = 0.11, cz = sg * 0.05, r = 0.022; let pv = null;
    const ap = m.v(cx + 0.004, cy + 0.004, cz + sg * r, 0.9);
    for (let j = 1; j <= ER; j++) { const th = j / ER * PI * 0.55, cur = []; for (let k = 0; k < NE; k++) { const a = k / NE * TAU; cur.push(m.v(cx + cos(a) * sin(th) * r, cy + sin(a) * sin(th) * r, cz + sg * cos(th) * r, 0.9)); }
      for (let k = 0; k < NE; k++) { const k2 = (k + 1) % NE; if (!pv) { if (sg > 0) m.tri(ap, cur[k], cur[k2]); else m.tri(ap, cur[k2], cur[k]); } else if (sg > 0) m.quad(pv[k], cur[k], cur[k2], pv[k2]); else m.quad(pv[k], pv[k2], cur[k2], cur[k]); } pv = cur; } }
  // siphon: a short tube on the left side
  if (lv < 2) { const pts = [[-0.01, 0.06, -0.07], [0.0, 0.055, -0.095], [0.008, 0.05, -0.11]]; m.tube(pts, (k) => [0.016, 0.013, 0.012][k], 6, false, () => 0.4); }
  // arms, in arm space; the cross-section a circle, then the suckers: two staggered rows of cups underneath
  for (let k = 0; k < 8; k++) {
    const sk = -(0.1 + 0.1 * k), su = -(0.15 + 0.1 * k), rings = [];
    for (let j = 0; j <= AS; j++) { const t = j / AS, r = octoRad(t), row = []; for (let q = 0; q < AD; q++) { const a = q / AD * TAU; row.push(m.v(t, cos(a) * r, sin(a) * r, sk)); } rings.push(row); }
    for (let j = 0; j < AS; j++) for (let q = 0; q < AD; q++) { const q2 = (q + 1) % AD; m.quad(rings[j][q], rings[j + 1][q], rings[j + 1][q2], rings[j][q2]); }
    const tip = m.v(1.02, 0, 0, sk); for (let q = 0; q < AD; q++) m.tri(rings[AS][q], tip, rings[AS][(q + 1) % AD]);
    for (let n = 0; n < SK; n++) {
      const t = 0.04 + 0.9 * pow((n + 0.5) / SK, 1.1), row = n % 2 ? 1 : -1, r = octoRad(t), rs = r * 0.4, h = r * 0.16, be = PI + row * 0.36; // underneath
      const L = OCTO_ARM, ring = [], cup = [];
      for (let q = 0; q < SS_; q++) {
        const a = q / SS_ * TAU, dt = cos(a) * rs / L, db = sin(a) * rs / r, b = be + db;
        ring.push(m.v(t + dt, cos(b) * r * 0.98, sin(b) * r * 0.98, su));
        cup.push(m.v(t + dt * 0.85, cos(b) * (r + h), sin(b) * (r + h), su));
      }
      const mid = m.v(t, cos(be) * (r + h * 0.4), sin(be) * (r + h * 0.4), su); // the cup's hollow
      for (let q = 0; q < SS_; q++) { const q2 = (q + 1) % SS_; m.quad(ring[q], ring[q2], cup[q2], cup[q]); m.tri(cup[q], cup[q2], mid); }
    }
  }
  return m;
}
const OCTO = crSpecies('octopus', OCMAX, meshOcto, { vs: 'vsOcto', fs: 'fsOcto', wgsl: /*wgsl*/`
// octopus: a = position, scale; b = up, yaw; c = seed, alarm (0..1), mesh level; d = dither
struct OO { @builtin(position) cp: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) op: vec3f,
  @location(3) @interpolate(flat) k: vec4f, @location(4) @interpolate(flat) fd: vec2f, @location(5) u: f32, @location(6) ar: vec2f };
struct AF { p: vec3f, T: vec3f };
fn octoRad(t: f32) -> f32 { return .026 * pow(1. - t, .85) + .0035; }
// an arm's curvature round the vertical (turning) and its climb angle, at s along it (0 root .. 1 tip): a slow wave
// runs out along each arm, and the tip coils and uncoils; alarmed (al), it curls in tighter
fn octoKH(k: f32, s: f32, tm: f32, sd: f32, al: f32) -> f32 {
  return (1.5 * sin(4.2 * s - 1.1 * tm + k * 1.7 + sd * 5.) * (.25 + s) + 8. * ss(.7, 1., s) * sin(tm * .4 + k * 2.3 + sd * 3.)) * (1. + .8 * al);
}
fn octoPsi(k: f32, s: f32, tm: f32, sd: f32, al: f32) -> f32 {
  return -.7 * (1. - ss(0., .2, s)) + (1.1 * ss(.65, 1., s) * (.5 + .5 * sin(tm * .55 + k * 1.9 + sd * 4.)) + .2 * sin(3. * s - tm * .8 + k)) * (1. + al);
}
// the centre line of arm k at t: integrated from its root under the head, 10 steps
fn octoArm(k: f32, t: f32, tm: f32, sd: f32, al: f32) -> AF {
  let th = (k + .5) * .7853982 + .12 * sin(sd * 40. + k * 2.1);
  var p = vec3f(.03, .05, 0.) + vec3f(cos(th), 0., sin(th)) * .055;
  let L = ${OCTO_ARM} * (1. + .12 * sin(k * 3.7 + sd * 9.)) * (1. - .3 * al);
  var ph = th; let ds = t / 10.; var dir = vec3f(cos(th), 0., sin(th));
  for (var j = 0; j < 10; j++) {
    let s = (f32(j) + .5) * ds;
    ph += ds * octoKH(k, s, tm, sd, al);
    let ps = octoPsi(k, s, tm, sd, al);
    dir = vec3f(cos(ps) * cos(ph), sin(ps), cos(ps) * sin(ph));
    p += dir * L * ds;
  }
  return AF(p, dir);
}
@vertex fn vsOcto(i: CVI) -> OO {
  var o: OO;
  let u = i.n.w; let tm = g.cam.w; let sd = i.c.x; let al = i.c.y;
  var l = i.p; var n = i.n.xyz; var ar = vec2f(-1., 0.);
  if (u < -.05) {
    // an arm: laid out along its curve, resting on the rock (never in it)
    let q = (-u - .1) * 10.; let k = floor(q + .25); let t = i.p.x; let tc = min(t, 1.);
    let A = octoArm(k, tc, tm, sd, al);
    let T = normalize(A.T); let S = normalize(cross(T, vec3f(0., 1., 0.)) + vec3f(0., 0., 1e-5)); let U = cross(S, T);
    var c = A.p + T * max(t - 1., 0.) * ${OCTO_ARM};
    c.y = max(c.y, octoRad(tc) * .85);
    l = c + U * i.p.y + S * i.p.z; n = normalize(U * i.p.y + S * i.p.z + T * 1e-4);
    ar = vec2f(tc, -i.p.y / max(length(i.p.yz), 1e-5));
  } else if (u < .2) {
    // the mantle breathes
    let pc = vec3f(-.07, .16, 0.); l = pc + (l - pc) * (1. + .05 * sin(tm * 1.6 + sd * 7.) * (1. - .5 * al));
  }
  let Y = normalize(i.b.xyz); let X0 = normalize(cross(Y, vec3f(0., 0., 1.)) + vec3f(1e-5, 0., 0.)); let Z0 = cross(X0, Y);
  let cs = cos(i.b.w); let sn = sin(i.b.w); let X = X0 * cs + Z0 * sn; let Z = Z0 * cs - X0 * sn;
  let w = i.a.xyz + (X * l.x + Y * l.y + Z * l.z) * i.a.w;
  o.cp = g.vp * vec4f(w, 1.); o.wp = w; o.n = X * n.x + Y * n.y + Z * n.z; o.op = i.p; o.k = i.c; o.fd = i.d.xy; o.u = u; o.ar = ar;
  return o;
}
// smooth value noise (trilinear over a hashed lattice)
fn vn3(p: vec3f) -> f32 {
  let b = floor(p); let f = p - b; let w = f * f * (3. - 2. * f);
  let h = b.x + b.y * 57. + b.z * 113.;
  let a = mix(mix(hs(h), hs(h + 1.), w.x), mix(hs(h + 57.), hs(h + 58.), w.x), w.y);
  let c = mix(mix(hs(h + 113.), hs(h + 114.), w.x), mix(hs(h + 170.), hs(h + 171.), w.x), w.y);
  return mix(a, c, w.z);
}
@fragment fn fsOcto(i: OO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let tm = g.cam.w; let sd = i.k.x; let al = i.k.y; let lv = i.k.z; let arm = i.u < -.05;
  let n0 = normalize(i.n); let n = select(select(-n0, n0, ff), n0, arm);
  let L = g.sun.xyz; let V = normalize(g.cam.xyz - i.wp); let dist = length(g.cam.xyz - i.wp); let z = zone(i.wp);
  // the skin's look drifts between four: red-brown, mottled sand, dark purple-red, pale (smoothly, by time)
  let f1 = ss(.2, .8, .5 + .5 * sin(tm * .17 + sd * 20.)); let f2 = ss(.25, .75, .5 + .5 * sin(tm * .11 + sd * 31. + 1.));
  let base = mix(mix(vec3f(.5, .13, .05), vec3f(.62, .47, .28), f1), mix(vec3f(.32, .05, .1), vec3f(.78, .66, .58), f1), f2);
  // mottling in the skin's own space (body: its shape; arms: along and round them)
  var q = i.op * 32.; if (arm) { q = vec3f(i.op.x * 16. + floor((-i.u - .1) * 10. + .25) * 7.3, i.op.y * 40., i.op.z * 40.); }
  let m1 = vn3(q + sd * 9.); let m2 = vn3(q * 2.7 + 3.1);
  var alb = base * (.62 + .5 * m1);
  alb = mix(alb, alb * .35, ss(.62, .78, m2) * (.3 + .7 * f1 * (1. - f2))); // dark spots, strongest in the sand look
  // now and then a dark cloud passes over the skin
  let cl = ss(.55, .9, sin(tm * .23 + sd * 9.)); let wv = .5 + .5 * sin(dot(i.wp.xz, vec2f(.8, .6)) * 14. - tm * 2.5);
  alb *= 1. - .45 * cl * ss(.6, .95, wv);
  alb = mix(alb, vec3f(.34, .04, .03), al * .75); // alarmed: flushed dark
  var spec = .35; var trn = 0.;
  if (arm) {
    alb = mix(alb, vec3f(.82, .66, .58) * .85, ss(.2, .8, i.ar.y) * .65); // paler underneath
    let q2 = (-i.u - .1) * 10. + .25;
    if (fract(q2) > .5) { // a sucker: pale cups with a darker rim and hollow
      let rr = length(i.op.yz) / octoRad(min(i.op.x, 1.));
      alb = vec3f(.88, .74, .64) * (.55 + .45 * ss(1.08, 1.2, rr)); spec = .7;
    } else if (lv > 1.5) { // far away the suckers are painted on
      alb = mix(alb, vec3f(.9, .76, .66), ss(.7, .9, i.ar.y) * step(.5, fract(i.op.x * 40.)) * .5);
    }
  } else if (i.u > .8) {
    // eye: a golden iris with the octopus's horizontal bar pupil
    let e = vec2f(i.op.x - .058, i.op.y - .113);
    alb = mix(vec3f(.75, .58, .22), vec3f(.02), step(abs(e.y), .0045) * step(abs(e.x), .013)) ; spec = 2.;
  } else { trn = .15; }
  let E = sunE(i.wp.y, z) * shadow1(i.wp + n * .03); let ca = caus(i.wp, dist);
  var c = alb * (E * (.2 + .8 * sat(dot(n, L))) * (.45 + ca) + amb(i.wp, n, .6, z) * ${FR_AMB} + hlW(n, V));
  c += alb * trn * hlW(-n, V) * .3;
  c += (E + vec3f(.35)) * pow(sat(dot(n, normalize(V + L))), 30.) * spec * .35; // wet skin
  c *= ${FR_LIT};
  let nz = ign(i.cp.xy); if (nz < i.fd.x || nz >= i.fd.y) { discard; }
  return fin(fog(c, i.wp, z));
}
`,
  put(k, a, o, lv) {
    a[o] = OC.P[k * 3]; a[o + 1] = OC.P[k * 3 + 1]; a[o + 2] = OC.P[k * 3 + 2]; a[o + 3] = OC.sz[k];
    a[o + 4] = OC.N[k * 3]; a[o + 5] = OC.N[k * 3 + 1]; a[o + 6] = OC.N[k * 3 + 2]; a[o + 7] = OC.yaw[k];
    a[o + 8] = OC.seed[k]; a[o + 9] = OC.al[k]; a[o + 10] = lv; a[o + 11] = 0;
  },
  step(dt) {
    const cx = CRC[0], cy = CRC[1], cz = CRC[2];
    for (let k = 0; k < OC.n; k++) {
      const d = hypot(OC.P[k * 3] - cx, OC.P[k * 3 + 1] - cy, OC.P[k * 3 + 2] - cz);
      OC.on[k] = d < OCTO_ALARM[0] ? 1 : d > OCTO_ALARM[1] ? 0 : OC.on[k];
      OC.al[k] += (OC.on[k] - OC.al[k]) * min(1, dt * (OC.on[k] ? 1.2 : 0.3)); // flushes quickly, relaxes slowly
      crPut(OCTO, k, OC.P[k * 3], OC.P[k * 3 + 1] + 0.1 * OC.sz[k], OC.P[k * 3 + 2], 0.75 * OC.sz[k]);
    }
  },
});
