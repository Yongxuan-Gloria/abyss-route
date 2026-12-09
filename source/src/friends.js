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
