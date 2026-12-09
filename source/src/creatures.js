// ============================================================================
// sea creatures: behaviour, level of detail, meshes and shaders
// ============================================================================
// Everything here is scenery. The navigation grid and A* never see it, and nothing here changes the route, the costs
// or the rules.
// Each frame on the CPU: behaviour (where each creature is and which way it faces), keeping clear of rock and the
// set pieces (crClear), then level of detail: every creature in view goes into the instance list of the mesh level
// its distance calls for. Each frame on the GPU: one instanced draw per species and level; body motion (pulsing,
// swimming) is in the vertex shader. Nothing is allocated per frame: every list is a preallocated typed array.
//
// Instances are 4 x vec4 (64 bytes): a = position, size; b = orientation; c, d = per-species values, with d.xy the
// level's dither range (below).

// ---------------------------------------------------------------- tuning: level of detail
// Mesh level 0 (finest) is used up to CR_LOD[0] metres, level 1 to CR_LOD[1], level 2 to CR_LOD[2], level 3 beyond.
// Around each threshold, over CR_BAND of its distance, both levels are drawn and split the pixels between them with
// the same screen-space noise (a dither cross-fade), so a model never visibly jumps from one level to the next.
const CR_LODK = [1, 0.8, 0.6][LV];                   // quality scale on every distance here (Low draws detail nearer)
const CR_LOD = [4, 10, 25].map((d) => d * CR_LODK);   // metres: < 4 close-up, 4-10 near, 10-25 middle, > 25 far
const CR_BAND = 0.3;                                  // width of each cross-fade band, as a share of its threshold
const CR_FAR = 130 * CR_LODK;                         // not drawn beyond this (the fog has swallowed them by then)

// ---------------------------------------------------------------- tuning: jellyfish (stage 2)
const JELLY_PER = [5, 15];        // jellyfish per swarm on High (min, max); the swarm's old boulder count sets where
const JELLY_QK = [1, 0.7, 0.45][LV]; // share of them kept per quality level (High, Medium, Low)
const JELLY_SIZE = [0.28, 0.6];   // bell radius in metres, most of them
const JELLY_BIG = [0.8, 1.15, 0.18]; // the big ones: bell radius range, and their share
const JELLY_RATE = [0.42, 0.8];   // bell beats per second (each one its own)
const JELLY_STROKE = 0.28;        // share of a beat spent contracting (quick); the rest relaxes slowly
const JELLY_THRUST = 2.2;         // push of a contraction at its peak (m/s² per metre of bell radius)
const JELLY_DRAG = 1.1;           // water drag (1/s): the glide after each stroke dies away
const JELLY_SINK = 0.06;          // slow sinking between strokes (m/s²)
const JELLY_HOME = 0.035;         // pull back towards its place in the swarm (1/s²)
const JELLY_TURN = 0.35;          // how fast the bell axis turns towards where it wants to go (1/s)
const JELLY_CLEAR = 1.5;          // metres kept between the jellyfish (bell and tentacles) and rock or wreck
const JELLY_SUB = 3.5;            // metres kept from the submarine: it drifts aside
const JELLY_GLOW = 0.35;          // strength of the bioluminescence (rim, canals, inner lights, tentacle beads)

// ---------------------------------------------------------------- how far from anything solid (CPU)
// crClear(x, y, z): metres of open water around a point (< 0 inside rock or a set piece). The 1.5 m volume
// (makeWorld's volD r channel = 0.5 - D / 12) everywhere; near rock faces the 0.75 m collision bricks of main.js
// (exact to ±1 m); and the capsules of the meshes that are not in the density field (shipwreck, whale fluke).
let crVR = null;
const CRH = [NX / 2, NY / 2, NZ / 2], CRG = new Float64Array(3);
const crCoarse = (x, y, z) => {
  let u = ((x - OX) / VS - 0.5) * 0.5, v = ((y - OY) / VS - 0.5) * 0.5, w = ((z - OZ) / VS - 0.5) * 0.5;
  u = u < 0 ? 0 : u > CRH[0] - 1.001 ? CRH[0] - 1.001 : u; v = v < 0 ? 0 : v > CRH[1] - 1.001 ? CRH[1] - 1.001 : v; w = w < 0 ? 0 : w > CRH[2] - 1.001 ? CRH[2] - 1.001 : w;
  const iu = u | 0, iv = v | 0, iw = w | 0, fu = u - iu, fv = v - iv, fw = w - iw, sy = CRH[0], sz = CRH[0] * CRH[1], i = iu + sy * iv + sz * iw;
  const a = crVR[i] + (crVR[i + 1] - crVR[i]) * fu, b = crVR[i + sy] + (crVR[i + sy + 1] - crVR[i + sy]) * fu;
  const c = crVR[i + sz] + (crVR[i + sz + 1] - crVR[i + sz]) * fu, d = crVR[i + sz + sy] + (crVR[i + sz + sy + 1] - crVR[i + sz + sy]) * fu;
  const e = a + (b - a) * fv;
  return (0.5 - (e + (c + (d - c) * fv - e) * fw) / 255) * 12;
};
const crFine = (x, y, z) => {
  const fx = (x - OX) / VS - CO, fy = (y - OY) / VS, fz = (z - OZ) / VS - CO;
  if (!(fx >= 0 && fz >= 0 && fy >= 4 && fx < CN * 4 - 1 && fz < CN * 4 - 1 && fy < NY - 5)) return NaN;
  const ix = fx | 0, iy = fy | 0, iz = fz | 0, u = fx - ix, v = fy - iy;
  const a = cv(ix, iy, iz), b = cv(ix, iy + 1, iz), c = cv(ix, iy, iz + 1), d = cv(ix, iy + 1, iz + 1);
  const p = a + (cv(ix + 1, iy, iz) - a) * u, q = b + (cv(ix + 1, iy + 1, iz) - b) * u, r = c + (cv(ix + 1, iy, iz + 1) - c) * u, s = d + (cv(ix + 1, iy + 1, iz + 1) - d) * u;
  const e = p + (q - p) * v; return (e + (r + (s - r) * v - e) * (fz - iz)) / 127;
};
let crGrp = []; // per set piece: first capsule, end, and its bounds grown by 8 m
function crClear(x, y, z) {
  let D = crCoarse(x, y, z);
  if (D > -2.5) { const f = crFine(x, y, z); if (f === f) D = f > -0.99 && f < 0.99 ? f : f <= -0.99 ? min(D, -1) : max(D, 1); }
  let c = -D;
  for (let g = 0; g < crGrp.length; g += 8) {
    if (x < crGrp[g + 2] || y < crGrp[g + 3] || z < crGrp[g + 4] || x > crGrp[g + 5] || y > crGrp[g + 6] || z > crGrp[g + 7]) continue;
    for (let i = crGrp[g]; i < crGrp[g + 1]; i += 7) {
      const ax = SETCAPS[i], ay = SETCAPS[i + 1], az = SETCAPS[i + 2], bx = SETCAPS[i + 3] - ax, by = SETCAPS[i + 4] - ay, bz = SETCAPS[i + 5] - az;
      const px = x - ax, py = y - ay, pz = z - az; let h = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz); h = h < 0 ? 0 : h > 1 ? 1 : h;
      const dd = hypot(px - bx * h, py - by * h, pz - bz * h) - SETCAPS[i + 6]; if (dd < c) c = dd;
    }
  }
  return c;
}
// the direction away from solid things (into CRG), by central differences over ±e
function crAway(x, y, z, e = 0.6) {
  const gx = crClear(x + e, y, z) - crClear(x - e, y, z), gy = crClear(x, y + e, z) - crClear(x, y - e, z), gz = crClear(x, y, z + e) - crClear(x, y, z - e);
  const l = hypot(gx, gy, gz) || 1; CRG[0] = gx / l; CRG[1] = gy / l; CRG[2] = gz / l;
}
// load time: keep the volume's openness channel and group the set-piece capsules
function crWorld(Wd) {
  const n = CRH[0] * CRH[1] * CRH[2]; crVR = new Uint8Array(n);
  for (let i = 0; i < n; i++) crVR[i] = Wd.volD[i * 2];
  // capsules 0-8 are the whale fluke, 9-16 the shipwreck (world.js)
  for (const [i0, i1] of [[0, 9], [9, SETCAPS.length / 7]]) {
    const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = i0 * 7; i < i1 * 7; i += 7) for (let k = 0; k < 3; k++) { const r = SETCAPS[i + 6] + 8; b[k] = min(b[k], SETCAPS[i + k] - r, SETCAPS[i + 3 + k] - r); b[k + 3] = max(b[k + 3], SETCAPS[i + k] + r, SETCAPS[i + 3 + k] + r); }
    crGrp.push(i0 * 7, i1 * 7, ...b);
  }
  crGrp = new Float64Array(crGrp);
  jellyPlace();
}

// ---------------------------------------------------------------- species, level of detail, drawing
const CR_ALL = [];
// a species: its mesh levels (finest first), one instance list per level, its pipelines and flags
function crSpecies(name, cap, mk, o = {}) {
  const sp = { name, cap, mk, meshes: null, L: [0, 1, 2, 3].map(() => ({ a: new Float32Array(max(cap, 1) * 16), n: 0, buf: null })), ...o };
  CR_ALL.push(sp); return sp;
}
// the camera this frame (render() fills F[...] first)
const CRC = new Float64Array(12);
function crCam() {
  CRC[0] = F[CX]; CRC[1] = F[CY]; CRC[2] = F[CZ]; CRC[3] = F[FX]; CRC[4] = F[FY]; CRC[5] = F[FZ];
  CRC[6] = F[RX]; CRC[7] = F[RZ]; CRC[8] = F[UX]; CRC[9] = F[UY]; CRC[10] = F[UZ]; CRC[11] = TANH * W / H;
}
// in view? (sphere of radius r at camera-relative dx, dy, dz)
function crSee(dx, dy, dz, r) {
  const zc = dx * CRC[3] + dy * CRC[4] + dz * CRC[5]; if (zc < -r) return false;
  const xc = dx * CRC[6] + dz * CRC[7], yc = dx * CRC[8] + dy * CRC[9] + dz * CRC[10];
  return abs(xc) <= zc * CRC[11] + r * 1.6 && abs(yc) <= zc * TANH + r * 1.6;
}
// Puts instance i of a species into the level lists its distance calls for. sp.put(i, array, offset, level) writes
// the first 14 floats; the dither range goes into the last two.
function crPut(sp, i, x, y, z, r) {
  const dx = x - CRC[0], dy = y - CRC[1], dz = z - CRC[2], d = sqrt(dx * dx + dy * dy + dz * dz);
  if (d > CR_FAR + r || !crSee(dx, dy, dz, r)) return;
  let k = 0; while (k < 3 && d >= CR_LOD[k] * (1 + CR_BAND / 2)) k++;
  if (k < 3 && d > CR_LOD[k] * (1 - CR_BAND / 2)) { const f = (d - CR_LOD[k] * (1 - CR_BAND / 2)) / (CR_LOD[k] * CR_BAND); crEmit(sp, i, k, f, 1); crEmit(sp, i, k + 1, 0, f); return; }
  crEmit(sp, i, k, 0, k === 3 ? 1 - sstep(CR_FAR * 0.8, CR_FAR, d) : 1);
}
function crEmit(sp, i, k, lo, hi) {
  const L = sp.L[k]; if (L.n >= sp.cap || hi <= lo) return;
  const o = L.n++ * 16; sp.put(i, L.a, o, k); L.a[o + 12] = lo; L.a[o + 13] = hi;
}
// load time: every species' mesh levels, appended to main.js's mesh list (one shared vertex / index buffer)
function crMeshes() {
  const out = [];
  for (const sp of CR_ALL) { sp.meshes = [0, 1, 2, 3].map((k) => sp.mk(k).build()); out.push(...sp.meshes); sp.tris = sp.meshes.map((m) => m.ib.length / 3); }
  return out;
}
// load time, after the meshes are uploaded: instance buffers and pipelines
let ibCr, crGlowBGL, crGlowPL, crGlowBG;
function crGPU() {
  ibCr = { arrayStride: 64, stepMode: 'instance', attributes: [A(2, 0, 'float32x4'), A(3, 16, 'float32x4'), A(4, 32, 'float32x4'), A(5, 48, 'float32x4')] };
  for (const sp of CR_ALL) for (const L of sp.L) L.buf = device.createBuffer({ size: L.a.byteLength, usage: BU.VERTEX | BU.COPY_DST });
  const mS = mod(W_CRE), mG = mod(W_CREG);
  // see-through bodies: premultiplied "over" for the colour; the alpha channel (main.js: creature mask) is kept
  const OVER = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
  crGlowBGL = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: VF, buffer: {} }, { binding: 1, visibility: SS.FRAGMENT, texture: { sampleType: 'depth', multisampled: AA > 1 } }] });
  crGlowPL = device.createPipelineLayout({ bindGroupLayouts: [crGlowBGL] });
  for (const sp of CR_ALL) {
    sp.pipe = scenePipe(mS, sp.vs, sp.fs, [vbSolid, ibCr], sp.clear ? { blend: OVER } : {});
    // glow: added to the marker layer, which main.js adds after the headlight darkens the scene, so it shows in the dark
    if (sp.fsGlow) sp.glow = device.createRenderPipeline({ layout: crGlowPL, vertex: { module: mG, entryPoint: sp.vs, buffers: [vbSolid, ibCr] },
      fragment: { module: mG, entryPoint: sp.fsGlow, targets: [{ format: HDR, blend: ADD }] }, primitive: { topology: 'triangle-list' } });
  }
}
function crResize(vDp) { crGlowBG = device.createBindGroup({ layout: crGlowBGL, entries: [{ binding: 0, resource: { buffer: ubo } }, { binding: 1, resource: vDp }] }); }
// per frame, from render(): behaviour, level of detail, upload
let crT = -1;
function crFrame() {
  const t = F[TIME], dt = crT < 0 ? 0 : clamp(t - crT, 0, 0.1); crT = t;
  crCam();
  for (const sp of CR_ALL) { for (const L of sp.L) L.n = 0; sp.step(dt, t); }
  for (const sp of CR_ALL) for (const L of sp.L) if (L.n) Q.writeBuffer(L.buf, 0, L.a, 0, L.n * 16);
}
function crDraw(r, clear) {
  r.setVertexBuffer(0, vbMesh); r.setIndexBuffer(ibMesh, 'uint32');
  for (const sp of CR_ALL) {
    if (!sp.clear !== !clear) continue;
    r.setPipeline(sp.pipe);
    for (let k = 3; k >= 0; k--) { const L = sp.L[k]; if (!L.n) continue; const m = sp.meshes[k]; r.setVertexBuffer(1, L.buf); r.drawIndexed(m.ib.length, L.n, m.i0, m.v0, 0); }
  }
}
function crDrawGlow(r) {
  r.setBindGroup(0, crGlowBG); r.setVertexBuffer(0, vbMesh); r.setIndexBuffer(ibMesh, 'uint32');
  for (const sp of CR_ALL) {
    if (!sp.glow) continue;
    r.setPipeline(sp.glow);
    for (let k = 3; k >= 0; k--) { const L = sp.L[k]; if (!L.n) continue; const m = sp.meshes[k]; r.setVertexBuffer(1, L.buf); r.drawIndexed(m.ib.length, L.n, m.i0, m.v0, 0); }
  }
}

// ================================================================ jellyfish
// Mesh (bell radius 1, apex at y 0.7, margin at y -0.07). The vertex aux value says which part a vertex is on:
//   bell 0.32 (apex) .. 1 (margin); oral arms 0 .. 0.3; short marginal tentacles -0.02 .. -0.33; long tentacles
//   -0.35 .. -1 (root .. tip). The vertex shader animates by part (jPart in W_CRE).
// Levels: [bell rings, bell segments, oral arm sides, oral arm segments, long tentacles, their sides, their
// segments, short tentacles, their sides, their segments]
const JELLY_LODS = [
  [18, 64, 8, 20, 8, 4, 30, 32, 3, 6], // < 4 m: wavy frilled margin, inner bell, frilly oral arms, 8 long + 32 short tentacles
  [11, 40, 6, 12, 8, 3, 18, 16, 3, 3], // 4-10 m: the same parts, coarser; half the short tentacles
  [7, 22, 4, 6, 8, 3, 9, 0, 0, 0],     // 10-25 m: bell, inner bell, oral arms, long tentacles
  [4, 12, 0, 0, 4, 3, 4, 0, 0, 0],     // > 25 m: the silhouette: one bell surface and 4 tentacles
];
function meshJelly(lv) {
  const [NR, NA, aS, aN, lN, lS, lK, sN, sS, sK] = JELLY_LODS[lv], m = new Mesh();
  rseed(310); const LEN = [], SL = [];
  for (let i = 0; i < 8; i++) LEN.push(rr(2.4, 3.6));
  for (let i = 0; i < 32; i++) SL.push(rr(0.22, 0.5));
  // strands first (drawn first, so the bell blends over them)
  for (let j = 0; j < lN; j++) {
    const i = j * (8 / lN), a = (i + 0.5) / 8 * TAU, pts = [];
    for (let k = 0; k <= lK; k++) { const d = k / lK, r = 0.93 * (1 - 0.3 * d); pts.push([cos(a) * r, -0.06 - d * LEN[i], sin(a) * r]); }
    m.tube(pts, (k) => 0.016 * (1 - 0.7 * k / lK), lS, false, (k) => -(0.35 + 0.65 * k / lK));
  }
  for (let i = 0; i < sN; i++) {
    const a = (i + 0.25) / sN * TAU, L = SL[i * (32 / sN) | 0], pts = [];
    for (let k = 0; k <= sK; k++) { const d = k / sK, r = 1.02 + 0.12 * d; pts.push([cos(a) * r, -0.06 - d * L, sin(a) * r]); }
    m.tube(pts, (k) => 0.009 * (1 - 0.6 * k / sK), sS, false, (k) => -(0.02 + 0.31 * k / sK));
  }
  if (aS) for (let i = 0; i < 4; i++) { // oral arms: ruffled ribbons twisting down from inside the bell
    const a = i / 4 * TAU + 0.785, pts = [];
    for (let k = 0; k <= aN; k++) { const d = k / aN, r = 0.1 + 0.1 * d; pts.push([cos(a) * r + 0.06 * d * sin(d * 7 + i), 0.42 - d * 2, sin(a) * r + 0.06 * d * cos(d * 6 + i)]); }
    m.tube(pts, (k) => 0.075 * (1 - 0.55 * k / aN) * (1 + 0.35 * sin(k / aN * 23 + i)), aS, true, (k) => 0.3 * k / aN);
  }
  // the bell: outer surface, and (levels 0-2) the inner one a little smaller with a band joining them at the margin
  const ruff = lv < 2 ? 1 : 0;
  const bell = (sc, dy, out) => {
    const apex = m.v(0, 0.7 * sc + dy, 0, 0.32), rings = [];
    for (let j = 1; j <= NR; j++) {
      const t = j / NR, ring = [];
      for (let k = 0; k < NA; k++) {
        const ph = k / NA * TAU, w = ruff * pow(t, 8);
        const r = pow(sin(t * PI / 2), 0.85) * (1 + 0.06 * t * t * t) * (1 + 0.035 * w * cos(ph * 16)), y = 0.7 * pow(cos(t * PI / 2), 1.15) - 0.07 * pow(t, 4) + 0.025 * w * sin(ph * 16);
        ring.push(m.v(cos(ph) * r * sc, y * sc + dy, sin(ph) * r * sc, 0.32 + 0.68 * t));
      }
      rings.push(ring);
    }
    for (let k = 0; k < NA; k++) { const k2 = (k + 1) % NA; if (out) m.tri(apex, rings[0][k2], rings[0][k]); else m.tri(apex, rings[0][k], rings[0][k2]); }
    for (let j = 0; j < NR - 1; j++) for (let k = 0; k < NA; k++) {
      const k2 = (k + 1) % NA, a = rings[j][k], b = rings[j + 1][k], c = rings[j + 1][k2], d = rings[j][k2];
      if (out) m.quad(a, d, c, b); else m.quad(a, b, c, d);
    }
    return rings[NR - 1];
  };
  if (lv < 3) {
    const ri = bell(0.92, -0.05, false), ro = bell(1, 0, true);
    for (let k = 0; k < NA; k++) { const k2 = (k + 1) % NA; m.quad(ro[k], ro[k2], ri[k2], ri[k]); }
  } else bell(1, 0, true);
  return m;
}
// state: where each one is, its velocity, its place in the swarm, its bell axis, beat phase and rate, size, colour
let JN = 0;
const JMAX = 20 * JELLY_PER[1];
const JP = new Float64Array(JMAX * 3), JV = new Float64Array(JMAX * 3), JA = new Float64Array(JMAX * 3), JX = new Float64Array(JMAX * 3);
const JPH = new Float64Array(JMAX), JR = new Float64Array(JMAX), JS = new Float64Array(JMAX), JC = new Float64Array(JMAX), JSD = new Float64Array(JMAX), JW = new Float64Array(JMAX), JSP = new Float64Array(JMAX);
const JD = new Float64Array(JMAX), JO = new Int32Array(JMAX); // distance to the camera, draw order (far first)
function jellyPlace() {
  rseed(311); JN = 0;
  for (const s of SWARMS) {
    const col = rnd() * 3 | 0, want = round(mix(JELLY_PER[0], JELLY_PER[1], clamp((s[3] - 10) / 12, 0, 1)) * JELLY_QK);
    for (let n = 0, t = 0; n < want && t < 80 && JN < JMAX; t++) {
      const big = rnd() < JELLY_BIG[2], sz = big ? rr(JELLY_BIG[0], JELLY_BIG[1]) : rr(JELLY_SIZE[0], JELLY_SIZE[1]);
      const x = s[0] + rr(-1.4, 1.4) * s[4], y = min(s[1] + rr(-0.8, 0.8) * s[4], -3), z = s[2] + rr(-1.4, 1.4) * s[4];
      // the bell, and the tentacles hanging up to ~3.6 bell radii below it, all clear of rock and wreck
      if (crClear(x, y, z) < JELLY_CLEAR + sz * 1.5 || crClear(x, y - sz * 2, z) < JELLY_CLEAR || crClear(x, y - sz * 3.6, z) < JELLY_CLEAR) continue;
      const i = JN++; n++;
      JP[i * 3] = JA[i * 3] = x; JP[i * 3 + 1] = JA[i * 3 + 1] = y; JP[i * 3 + 2] = JA[i * 3 + 2] = z;
      JV[i * 3] = JV[i * 3 + 1] = JV[i * 3 + 2] = 0; JX[i * 3] = 0; JX[i * 3 + 1] = 1; JX[i * 3 + 2] = 0;
      JPH[i] = rnd(); JR[i] = rr(JELLY_RATE[0], JELLY_RATE[1]) * (big ? 0.8 : 1); JS[i] = sz; JC[i] = (rnd() < 0.8 ? col : rnd() * 3 | 0) + rr(0, 0.4); JSD[i] = rnd(); JW[i] = rnd() * TAU; JSP[i] = rnd() * TAU;
    }
  }
}
const JELLY = crSpecies('jellyfish', JMAX, meshJelly, { vs: 'vsJelly', fs: 'fsJelly', fsGlow: 'fsJellyG', clear: true,
  put(i, a, o, k) {
    a[o] = JP[i * 3]; a[o + 1] = JP[i * 3 + 1]; a[o + 2] = JP[i * 3 + 2]; a[o + 3] = JS[i];
    a[o + 4] = JX[i * 3]; a[o + 5] = JX[i * 3 + 1]; a[o + 6] = JX[i * 3 + 2]; a[o + 7] = JSP[i];
    a[o + 8] = JSD[i]; a[o + 9] = JC[i]; a[o + 10] = JPH[i]; a[o + 11] = k;
  },
  step(dt, t) {
    const sx = CRC[0], sy = CRC[1], sz = CRC[2];
    for (let i = 0; i < JN; i++) {
      const p = i * 3, s = JS[i];
      // the beat: a quick contraction pushes along the bell axis, then the bell relaxes and the jellyfish glides
      JPH[i] += JR[i] * dt; if (JPH[i] >= 1) JPH[i] -= 1;
      const th = JPH[i] < JELLY_STROKE ? sin(PI * JPH[i] / JELLY_STROKE) : 0;
      let ax = JX[p] * JELLY_THRUST * s * th, ay = JX[p + 1] * JELLY_THRUST * s * th - JELLY_SINK, az = JX[p + 2] * JELLY_THRUST * s * th;
      ax += (JA[p] - JP[p]) * JELLY_HOME; ay += (JA[p + 1] - JP[p + 1]) * JELLY_HOME; az += (JA[p + 2] - JP[p + 2]) * JELLY_HOME;
      // where it wants to point: mostly up, leaning along a slowly wandering direction and back towards its place
      JW[i] += dt * 0.12 * sin(t * 0.07 + JSD[i] * 40);
      let tx = cos(JW[i]) * 0.3 + (JA[p] - JP[p]) * 0.04, ty = 1, tz = sin(JW[i]) * 0.3 + (JA[p + 2] - JP[p + 2]) * 0.04;
      // keep clear of rock and wreck (the bell, and the tentacles below it)
      const c0 = crClear(JP[p], JP[p + 1], JP[p + 2]), c1 = crClear(JP[p], JP[p + 1] - s * 3, JP[p + 2]), c = min(c0 - s, c1), want = JELLY_CLEAR;
      if (c < want + 1.5) {
        if (c0 - s < c1) crAway(JP[p], JP[p + 1], JP[p + 2]); else crAway(JP[p], JP[p + 1] - s * 3, JP[p + 2]);
        const k = (want + 1.5 - c) * 1.5; ax += CRG[0] * k; ay += CRG[1] * k; az += CRG[2] * k;
        tx += CRG[0] * 0.8; ty += CRG[1] * 0.8; tz += CRG[2] * 0.8;
        const vn = JV[p] * CRG[0] + JV[p + 1] * CRG[1] + JV[p + 2] * CRG[2];
        if (c < want && vn < 0) { JV[p] -= CRG[0] * vn; JV[p + 1] -= CRG[1] * vn; JV[p + 2] -= CRG[2] * vn; }
        if (c < 0.3) { JP[p] += CRG[0] * (0.3 - c); JP[p + 1] += CRG[1] * (0.3 - c); JP[p + 2] += CRG[2] * (0.3 - c); } // never inside
      }
      // and drift aside from the submarine
      const ex = JP[p] - sx, ey = JP[p + 1] - sy, ez = JP[p + 2] - sz, ed = sqrt(ex * ex + ey * ey + ez * ez);
      if (ed < JELLY_SUB && ed > 1e-3) { const k = (JELLY_SUB - ed) * 1.2 / ed; ax += ex * k; ay += ey * k; az += ez * k; }
      const tl = hypot(tx, ty, tz), kt = min(1, dt * JELLY_TURN);
      JX[p] += (tx / tl - JX[p]) * kt; JX[p + 1] += (ty / tl - JX[p + 1]) * kt; JX[p + 2] += (tz / tl - JX[p + 2]) * kt;
      const xl = hypot(JX[p], JX[p + 1], JX[p + 2]); JX[p] /= xl; JX[p + 1] /= xl; JX[p + 2] /= xl;
      const dr = exp(-JELLY_DRAG * dt);
      JV[p] = (JV[p] + ax * dt) * dr; JV[p + 1] = (JV[p + 1] + ay * dt) * dr; JV[p + 2] = (JV[p + 2] + az * dt) * dr;
      JP[p] += JV[p] * dt; JP[p + 1] += JV[p + 1] * dt; JP[p + 2] += JV[p + 2] * dt;
      if (JP[p + 1] > -2) { JP[p + 1] = -2; JV[p + 1] = min(JV[p + 1], 0); }
      JD[i] = hypot(JP[p] - sx, JP[p + 1] - sy, JP[p + 2] - sz);
    }
    // see-through bodies are drawn far to near (insertion sort into a preallocated order: no allocation)
    for (let i = 0; i < JN; i++) { let j = i; while (j > 0 && JD[JO[j - 1]] < JD[i]) { JO[j] = JO[j - 1]; j--; } JO[j] = i; }
    for (let n = 0; n < JN; n++) { const i = JO[n]; crPut(JELLY, i, JP[i * 3], JP[i * 3 + 1] - JS[i] * 1.2, JP[i * 3 + 2], JS[i] * 3); }
  },
});

// ================================================================ shaders
// creature instance input (vbSolid + ibCr)
const S_CRI = /*wgsl*/`
struct CVI { @location(0) p: vec3f, @location(1) n: vec4f, @location(2) a: vec4f, @location(3) b: vec4f, @location(4) c: vec4f, @location(5) d: vec4f };
`;
// jellyfish vertex shader, shared by the scene pass and the glow pass
const S_JELLY = /*wgsl*/`
struct JO { @builtin(position) cp: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) op: vec3f,
  @location(3) @interpolate(flat) k: vec4f, @location(4) @interpolate(flat) fd: vec2f, @location(5) u: f32, @location(6) th: f32, @location(7) vd: f32 };
// 0 relaxed .. 1 fully contracted: a quick stroke over the first ${JELLY_STROKE} of the beat, then a slow relaxation
fn jSq(ph: f32) -> f32 { return select(1. - ss(${JELLY_STROKE}, 1., ph), ss(0., ${JELLY_STROKE}, ph), ph < ${JELLY_STROKE}); }
// the part a vertex is on, from its aux value: x 0 bell, 1 oral arm, 2 short tentacle, 3 long tentacle; y 0..1 along it
fn jPart(u: f32) -> vec2f {
  if (u > .31) { return vec2f(0., sat((u - .32) / .68)); }
  if (u >= 0.) { return vec2f(1., sat(u / .3)); }
  if (u > -.34) { return vec2f(2., sat((-u - .02) / .31)); }
  return vec2f(3., sat((-u - .35) / .65));
}
// palette: 0 cyan, 1 light blue, 2 pink-purple; the fraction leans a little towards the next one
fn jCol(k: f32) -> vec3f {
  let f = fract(k) * .5;
  if (k < 1.) { return mix(vec3f(.30, .86, .95), vec3f(.45, .62, 1.), f); }
  if (k < 2.) { return mix(vec3f(.45, .62, 1.), vec3f(.80, .42, .95), f); }
  return mix(vec3f(.80, .42, .95), vec3f(.30, .86, .95), f * .5);
}
// a: position, bell radius; b: bell axis, spin; c: seed, colour, beat phase, mesh level; d: dither range
@vertex fn vsJelly(i: CVI) -> JO {
  var o: JO;
  let sz = i.a.w; let ph = i.c.z; let sq = jSq(ph); let sd = i.c.x; let t = g.cam.w;
  let pt = jPart(i.n.w); let d = pt.y; var l = i.p; let nl = i.n.xyz;
  let ang = atan2(i.p.z, i.p.x);
  var th = 1.;
  if (pt.x == 0.) {
    // bell: the margin squeezes in most and the bell gets taller as it contracts; a slow wave runs round the margin
    let s = 1. - .2 * sq * d * d;
    l.x *= s; l.z *= s;
    l.y = l.y * (1. + .14 * sq) + .04 * sq * d + .025 * d * d * d * sin(ang * 8. - t * 1.7 + sd * 9.);
  } else {
    // strands: the roots follow the margin, each beat runs down them a moment later, they sway more towards the tips
    let st = .5 + .5 * sin(ang * 13.7 + sd * 21.); // smooth in the angle, so one strand keeps one value
    l.x *= 1. - .18 * jSq(fract(ph + .95)) * (1. - d); l.z *= 1. - .18 * jSq(fract(ph + .95)) * (1. - d);
    let amp = select(select(.45, .12, pt.x == 2.), .2, pt.x == 1.);
    let w = d * d; let lag = jSq(fract(ph - d * .4 + 1.));
    l.x += (sin(t * (.6 + st * .5) + st * 31. + d * 3.) + .15 * sin(t * 2.1 + d * 9. + st * 7.)) * amp * w;
    l.z += (cos(t * (.5 + st * .4) + st * 17. + d * 2.6) + .15 * cos(t * 1.8 + d * 8. + st * 5.)) * amp * w;
    l.y += .3 * amp * lag * d;
    if (i.c.w < .5 && pt.x != 1.) { let cu = ss(.75, 1., d); l.x += sin(t * 1.3 + st * 9.) * .12 * cu * amp; l.y += .1 * cu * amp; } // close up: the tips curl
    // a thin strand never gets thinner than ~1 px (it would break up into flicker); its colour thins instead (th)
    if (pt.x >= 2.) {
      let r = select(.016 * (1. - .7 * d), .009 * (1. - .6 * d), pt.x == 2.);
      let need = 1.2 * g.up.w * g.res.w * distance(i.a.xyz, g.cam.xyz) / sz;
      if (need > r) { l += nl * (need - r); th = r / need; }
    }
  }
  let Y = normalize(i.b.xyz); let X0 = normalize(cross(Y, vec3f(0., 0., 1.)) + vec3f(1e-5, 0., 0.)); let Z0 = cross(X0, Y);
  let cs = cos(i.b.w); let sn = sin(i.b.w); let X = X0 * cs + Z0 * sn; let Z = Z0 * cs - X0 * sn;
  let w = i.a.xyz + (X * l.x + Y * l.y + Z * l.z) * sz;
  o.cp = g.vp * vec4f(w, 1.); o.wp = w; o.n = X * nl.x + Y * nl.y + Z * nl.z; o.op = i.p;
  o.k = vec4f(i.c.y, sq, i.c.w, sd); o.fd = i.d.xy; o.u = i.n.w; o.th = th; o.vd = dot(w - g.cam.xyz, g.fwd.xyz);
  return o;
}
// four horseshoe gonads round the centre of the bell (seen through it)
fn jGon(op: vec3f, d: f32) -> f32 {
  let ang = atan2(op.z, op.x); let a0 = (floor(ang / 1.5707963) + .5) * 1.5707963; let gc = vec2f(cos(a0), sin(a0)) * .36;
  return ss(.07, .025, abs(length(op.xz - gc) - .14)) * ss(.75, .4, d);
}
`;
const W_CRE = S_B + S_CRI + S_JELLY + /*wgsl*/`
// the body: clear gel, bright where seen edge-on (fresnel), tinted by the water's light, glowing when lit from behind
@fragment fn fsJelly(i: JO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let n0 = normalize(i.n); let n = select(-n0, n0, ff);
  let V = normalize(g.cam.xyz - i.wp); let ndv = abs(dot(n, V)); let dist = length(g.cam.xyz - i.wp);
  let z = zone(i.wp); let base = jCol(i.k.x); let pt = jPart(i.u); let L = g.sun.xyz;
  let fres = pow(1. - ndv, 2.6);
  let E = sunE(i.wp.y, z) * shadow1(i.wp); let ca = caus(i.wp, dist);
  let A = amb(i.wp, n, .8, z);
  let back = pow(sat(dot(-V, L)), 4.);
  var lit = base * (A * (.45 + 1.2 * fres) + E * (.08 + .22 * ca * (.3 + back)));
  var al = .45 * i.th;
  if (pt.x == 0.) {
    let d = pt.y; let ang = atan2(i.op.z, i.op.x);
    let canal = ss(.93, 1., cos(ang * 8.)) * ss(.15, .5, d) * ss(1.02, .85, d);
    let gon = jGon(i.op, d) * select(0., 1., i.k.z < 1.5);
    let rim = ss(.86, .98, d);
    lit = mix(lit, base * vec3f(1.15, .75, 1.05) * (A + E * .15) * 1.3, gon * .7);
    al = .04 + .5 * fres + .22 * rim + .16 * canal + .35 * gon;
  } else if (pt.x == 1.) { al = .38; lit *= 1.15; }
  let T = exp(-sg(z).g * dist);
  let c = lit * T + fogIn(g.cam.xyz, (i.wp - g.cam.xyz) / dist, dist, z, L) * (1. - T);
  al *= mix(.2, 1., T) * ss(1., 2.6, dist);
  let nz = ign(i.cp.xy); if (nz < i.fd.x || nz >= i.fd.y) { discard; }
  return vec4f(min(c * al, vec3f(20.)), al);
}
`;
const W_CREG = S_G + /*wgsl*/`
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var tDp: texture_depth${AA > 1 ? '_multisampled' : ''}_2d;
` + S_CRI + S_JELLY + /*wgsl*/`
// bioluminescence, added after the headlight darkens the scene: the rim, the canals, the gonads, close up a few
// drifting lights inside the bell, and beads of light pulsing down the tentacles. Brighter on each contraction.
@fragment fn fsJellyG(i: JO) -> @location(0) vec4f {
  let zf = g.fwd.w / max(textureLoad(tDp, vec2i(i.cp.xy), 0), 1e-6);
  let vis = ss(-.1, .25, zf - i.vd); let nz = ign(i.cp.xy);
  if (vis <= 0. || nz < i.fd.x || nz >= i.fd.y) { discard; }
  let dist = length(g.cam.xyz - i.wp); let base = jCol(i.k.x); let pt = jPart(i.u); let t = g.cam.w;
  var e = .1;
  if (pt.x == 0.) {
    let d = pt.y; let ang = atan2(i.op.z, i.op.x);
    let rim = ss(.84, .97, d) * (.55 + .45 * i.k.y);
    let canal = ss(.95, 1., cos(ang * 8.)) * ss(.2, .6, d) * .3;
    var sp = 0.;
    if (i.k.z < .5) {
      let q = vec2f(ang * 6., d * 9.); let id = floor(q); let f = fract(q) - .5; let h = hs(id.x * 7.1 + id.y * 3.3 + i.k.w * 11.);
      sp = ss(.22, .05, length(f)) * step(.72, h) * (.5 + .5 * sin(t * (1. + h * 3.) + h * 40.));
    }
    e = rim + canal + jGon(i.op, d) * .25 * select(0., 1., i.k.z < 1.5) + sp * 1.6;
  } else if (pt.x >= 2.) {
    e = .18 * i.th * (.6 + .4 * sin(pt.y * 40. - t * 3. + i.k.w * 9.)) * select(.4, 1., i.k.z < 1.5);
  }
  let T = exp(-sg(0.).g * dist * 1.3);
  return vec4f(base * e * ${JELLY_GLOW} * T * vis * ss(1., 2.6, dist), 0.);
}
`;
