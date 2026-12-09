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

const { ceil, sign } = Math;

// ---------------------------------------------------------------- tuning: level of detail
// Mesh level 0 (finest) is used up to CR_LOD[0] metres, level 1 to CR_LOD[1], level 2 to CR_LOD[2], level 3 beyond.
// Around each threshold, over CR_BAND of its distance, both levels are drawn and split the pixels between them with
// the same screen-space noise (a dither cross-fade), so a model never visibly jumps from one level to the next.
const CR_LODK = [1, 0.8, 0.6][LV];                   // quality scale on every distance here (Low draws detail nearer)
const CR_LOD = [4, 10, 25].map((d) => d * CR_LODK);   // metres: < 4 close-up, 4-10 near, 10-25 middle, > 25 far
const CR_BAND = 0.3;                                  // width of each cross-fade band, as a share of its threshold
const CR_FAR = 130 * CR_LODK;                         // not drawn beyond this (the fog has swallowed them by then)

// ---------------------------------------------------------------- tuning: lighting of the friendly creatures (stage 7)
// main.js's post pass only scales the scene by the headlight beam; on its own the blue water light washes the
// friendly creatures' colours out (orange clownfish, brown turtles, red octopuses), and up close exposure x beam is ~2x
const FR_HEAD = 0.9;        // white headlight light on them (lamp at the eye: lit where they face it)
const FR_AMB = 0.35;        // their share of the water's (blue) ambient light
const FR_LIT = 0.4;         // their light overall, kept lower than the far scenery's or their colours saturate to white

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
  fishInit(Wd);
  for (const f of CR_INIT) f(Wd);
}
const CR_INIT = []; // load-time set-up of other files' creatures (friends.js), run after the fish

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
  const dx = x - CRC[0], dy = y - CRC[1], dz = z - CRC[2], d = sqrt(dx * dx + dy * dy + dz * dz), far = sp.far || CR_FAR;
  if (d > far + r || !crSee(dx, dy, dz, r)) return;
  if (sp.levels === 1) { crEmit(sp, i, 0, 0, 1 - sstep(far * 0.8, far, d)); return; } // one mesh level, faded out far away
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
  for (const sp of CR_ALL) { sp.meshes = [0, 1, 2, 3].slice(0, sp.levels || 4).map((k) => sp.mk(k).build()); out.push(...sp.meshes); sp.tris = sp.meshes.map((m) => m.ib.length / 3); }
  return out;
}
// load time, after the meshes are uploaded: instance buffers and pipelines
let ibCr, crGlowBGL, crGlowPL, crGlowBG;
function crGPU() {
  ibCr = { arrayStride: 64, stepMode: 'instance', attributes: [A(2, 0, 'float32x4'), A(3, 16, 'float32x4'), A(4, 32, 'float32x4'), A(5, 48, 'float32x4')] };
  for (const sp of CR_ALL) for (const L of sp.L) L.buf = device.createBuffer({ size: L.a.byteLength, usage: BU.VERTEX | BU.COPY_DST });
  const mS = mod(W_CRE), mG = mod(W_CREG), mods = new Map();
  // a species with its own WGSL (sp.wgsl, sp.wgslG: friends.js) gets its own modules; the rest share W_CRE / W_CREG
  const own = (src) => mods.get(src) || (mods.set(src, mod(src)), mods.get(src));
  // see-through bodies: premultiplied "over" for the colour; the alpha channel (main.js: creature mask) is kept
  const OVER = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
  crGlowBGL = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: VF, buffer: {} }, { binding: 1, visibility: SS.FRAGMENT, texture: { sampleType: 'depth', multisampled: AA > 1 } }] });
  crGlowPL = device.createPipelineLayout({ bindGroupLayouts: [crGlowBGL] });
  for (const sp of CR_ALL) {
    const ms = sp.wgsl ? own(S_B + S_CRI + S_FISHV + sp.wgsl) : mS, mg = sp.wgslG ? own(S_CREG + sp.wgslG) : mG;
    sp.pipe = scenePipe(ms, sp.vs, sp.fs, [vbSolid, ibCr], sp.clear ? { blend: OVER } : {});
    // glow: added to the marker layer, which main.js adds after the headlight darkens the scene, so it shows in the dark
    if (sp.fsGlow) sp.glow = device.createRenderPipeline({ layout: crGlowPL, vertex: { module: mg, entryPoint: sp.vsGlow || sp.vs, buffers: [vbSolid, ibCr] },
      fragment: { module: mg, entryPoint: sp.fsGlow, targets: [{ format: HDR, blend: ADD }] }, primitive: { topology: 'triangle-list' } });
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

// ================================================================ fish schools and mantas (stages 3, 4)
// The schools still swim the loops makeWorld gave them (world.js SCH; mantas likewise), but the CPU now works out
// where each fish is: that lets them keep clear of rock and dart away from the submarine, and lets each one take the
// mesh level its distance calls for. A school's loop: P(ta) = centre + (R cos ta, 2.2 sin(3 ta + ph), 0.6 R sin ta);
// a fish swims on it at its own phase, up to ±2.5 m beside it and ±1.6 m above or below, weaving a little.
// ---------------------------------------------------------------- tuning: fish
const FISH_MAX = 4500;       // fish slots (makeWorld's 4260 in schools + the passers-by)
const FISH_QK = [1, 0.85, 0.6][LV]; // share of the school fish drawn per quality level (High, Medium, Low)
const FISH_CLEAR = 1.5;      // metres kept between any fish of a school and rock, wreck or fluke (checked at load)
const FISH_LAT = 3.0;        // how far a fish can be beside its school's path: ±2.5 m place + 0.5 m weave
const FISH_VERT = 2.0;       // and above or below it: ±1.6 m + 0.4 m bob
const FISH_HALF = 0.3;       // half a fish's length (big fish: half their own), added to the clearance
const FISH_SCARE = 6;        // a fish takes fright when the submarine comes closer than this (m)...
const FISH_CALM = 10;        // ...and calms down only once it is farther than this again (m)
const FISH_WAVE = 7;         // speed at which the fright spreads through a school from the first fish (m/s)
const FISH_REACH = 16;       // how far through the school it spreads (m from where it started)
const FISH_HOLD = 1.5;       // seconds a school stays nervous after the submarine has gone beyond FISH_CALM
const FISH_FLEE = 4.5;       // how far a frightened fish darts off its path (m); fish warned by the others go 60%
const FISH_UPDOWN = 0.7;     // up or down share of the escape (each fish has its own sign, so the school splits)
const FISH_DART = 4.5;       // spring rate darting away (1/s): quick, but eased in and out
const FISH_BACK = 0.9;       // spring rate drifting back into the school afterwards (1/s): slow
const FISH_ACC = 16;         // most acceleration a fish manages (m/s²): starts and stops are never instant
const FISH_TAIL = 9;         // tail beat (rad/s) cruising...
const FISH_TAILK = 1.6;      // ...and this share faster at full fright (integrated, so the rate changes smoothly)
const FISH_BODY = 0.6;       // open water kept round a fish while it is off its path (m)
const FISH_PITCH = 0.6;      // steepest climb or dive (vertical share of the heading)
// passers-by (were main.js ESC): first slot, count, size, speed (m/s), species (0 blue, 1 silver jacks, 2 yellow)
const FISH_ESC = [[0, 45, 0.3, 2.0, 0], [45, 6, 1.1, 1.25, 1], [51, 50, 0.19, 2.4, 2]], FISH_ESCN = 101;
const FISH_ESCR = 70;        // radius of a passing school's loop (m); it crosses 8-14 m ahead of the camera
const FISH_ESCLIFE = 40;     // seconds a passing school is followed (by then it is far off in the fog)
// ---------------------------------------------------------------- tuning: mantas
const MANTA_SCARE = 9;       // they notice the submarine from a little farther than fish...
const MANTA_CALM = 15;       // ...and settle beyond this
const MANTA_FLEE = 4;        // but only glide this far off their loop (m), rising a little
const MANTA_EASE = 0.45;     // how fast they make up their minds (1/s): slow
const MANTA_SPRING = 0.7;    // spring rate of the glide aside (1/s): slow and soft
const MANTA_ACC = 2.5;       // most acceleration (m/s²)
const MANTA_CLEAR = 1.5;     // metres between wing tips and rock: loop fit at load, and the escort at run time

// ---------------------------------------------------------------- loops and clearance
// pathAt fills PT: position, heading T, side S = up x T, Up = T x S, and |dP/dta|
const PT = new Float64Array(13);
function pathAt(cx, cy, cz, R, zs, ya, yk, ph, ta) {
  const c = cos(ta), s = sin(ta), q = yk * ta + ph;
  PT[0] = cx + R * c; PT[1] = cy + ya * sin(q); PT[2] = cz + zs * R * s;
  const tx = -R * s, ty = ya * yk * cos(q), tz = zs * R * c, tl = sqrt(tx * tx + ty * ty + tz * tz) || 1;
  PT[3] = tx / tl; PT[4] = ty / tl; PT[5] = tz / tl; PT[12] = tl;
  let sx = PT[5], sz = -PT[3]; const sl = sqrt(sx * sx + sz * sz) || 1; sx /= sl; sz /= sl;
  PT[6] = sx; PT[7] = 0; PT[8] = sz;
  PT[9] = PT[4] * sz; PT[10] = PT[5] * sx - PT[3] * sz; PT[11] = -PT[4] * sx;
}
// is a loop (from angle a0 to a1, n steps) clear by `need` metres everywhere in its band (±lat beside, ±vert above)?
function pathClear(cx, cy, cz, R, zs, ya, yk, ph, lat, vert, need, a0, a1, n) {
  for (let k = 0; k <= n; k++) {
    pathAt(cx, cy, cz, R, zs, ya, yk, ph, a0 + (a1 - a0) * k / n);
    if (PT[1] + vert > -1.2) return false; // and under the surface
    for (let b = 0; b < 9; b++) {
      const u = (b % 3 - 1) * lat, v = ((b / 3 | 0) - 1) * vert;
      if (crClear(PT[0] + PT[6] * u + PT[9] * v, PT[1] + PT[10] * v, PT[2] + PT[8] * u + PT[11] * v) < need) return false;
    }
  }
  return true;
}
// Load time: a loop that is not clear is moved the least it takes: up or down (to ±16 m), sideways (4 to 30 m),
// made smaller (down to 0.4 x), and last the school packed tighter round its path (or the manta made smaller), cheapest
// first. Returns [cx, cy, cz, R, band scale] or null.
const FIT_DY = 16, FIT_SHIFT = [4, 8, 12, 20, 30], FIT_R = [1, 0.85, 0.7, 0.55, 0.4], FIT_BAND = [1, 0.6, 0.35];
const FIT_CAND = [];
for (const e of FIT_BAND) for (const sc of FIT_R) for (let dy = -FIT_DY; dy <= FIT_DY; dy++)
  for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7]])
    for (const sh of ox || oz ? FIT_SHIFT : [0]) FIT_CAND.push([abs(dy) + (1 - sc) * 30 + sh * 0.6 + (1 - e) * 40, sc, dy, ox * sh, oz * sh, e]);
FIT_CAND.sort((a, b) => a[0] - b[0]);
function fitLoop(cx, cy, cz, R, zs, ya, yk, ph, lat, vert, need) {
  for (const [, sc, dy, ox, oz, e] of FIT_CAND) {
    const r = R * sc, n = max(48, ceil(TAU * r / 1.5));
    if (pathClear(cx + ox, cy + dy, cz + oz, r, zs, ya, yk, ph, lat * e, vert * e, need, 0, TAU, n)) return [cx + ox, cy + dy, cz + oz, r, e];
  }
  return null;
}
const CR_FIT = []; // what the load-time fit did (for the record: DBG and the console)

// ---------------------------------------------------------------- fish state
// per fish (stride 12): loop centre xyz, R, angular speed, phase, vertical phase, side offset, vertical offset, seed
// (species in its integer part), length scale, school
const FS = new Float64Array(FISH_MAX * 12);
const FP = new Float64Array(FISH_MAX * 3), FH = new Float64Array(FISH_MAX * 3);   // where it is, its heading
const FO = new Float64Array(FISH_MAX * 3), FV = new Float64Array(FISH_MAX * 3);   // offset from its path, its velocity
const FTP = new Float64Array(FISH_MAX), FK = new Float64Array(FISH_MAX), FUD = new Float64Array(FISH_MAX); // tail phase, fright 0..1, up/down
const FA = new Uint8Array(FISH_MAX), FQ = new Uint8Array(FISH_MAX); // 0 calm, 1 frightened, 2 warned by the others; drawn at this quality
// per school (makeWorld's, then the three passer-by groups): first, end, on, nervous, origin and start of the fright,
// last time the submarine was within FISH_CALM, fish still off their paths, bounds (centre, radius), end of life
const SCMAX = 24, SC_I0 = new Int32Array(SCMAX), SC_I1 = new Int32Array(SCMAX), SC_ON = new Uint8Array(SCMAX), SC_A = new Uint8Array(SCMAX);
const SC_O = new Float64Array(SCMAX * 3), SC_T0 = new Float64Array(SCMAX), SC_L = new Float64Array(SCMAX), SC_MOV = new Int32Array(SCMAX);
const SC_B = new Float64Array(SCMAX * 4), SC_END = new Float64Array(SCMAX), SC_E = new Float64Array(SCMAX).fill(1); // ..., band scale
let FN = 0, SCN = 0, SCE = 0; // fish slots in use, schools in all, first passer-by school
const ESC_NEXT = new Float64Array(3);
function fishSet(i, cx, cy, cz, R, spd, ph0, vph, seed, scale, g) {
  const o = i * 12;
  FS[o] = cx; FS[o + 1] = cy; FS[o + 2] = cz; FS[o + 3] = R; FS[o + 4] = spd; FS[o + 5] = ph0; FS[o + 6] = vph;
  FS[o + 7] = (rnd() - 0.5) * 5; FS[o + 8] = (rnd() - 0.5) * 3.2; FS[o + 9] = seed; FS[o + 10] = scale; FS[o + 11] = g;
  FUD[i] = rnd() < 0.5 ? -1 : 1; FTP[i] = rnd() * TAU; FA[i] = 0; FK[i] = 0;
  FO[i * 3] = FO[i * 3 + 1] = FO[i * 3 + 2] = FV[i * 3] = FV[i * 3 + 1] = FV[i * 3 + 2] = 0;
}
// mantas (stride 8, as makeWorld gives them: centre xyz, R, phase, angular speed, size, vertical phase) + the escort
const MMAX = 8, MS = new Float64Array(MMAX * 8), MO = new Float64Array(MMAX * 3), MV = new Float64Array(MMAX * 3), MP = new Float64Array(MMAX * 3), MH = new Float64Array(MMAX * 3);
const MA = new Float64Array(MMAX), MF = new Uint8Array(MMAX), MFP = new Float64Array(MMAX), MSH = new Float64Array(MMAX), MESC = new Float64Array(3);
let MN = 0, mescOn = false;

function fishInit(Wd) {
  rseed(315); const t0 = performance.now();
  const src = Wd.fish, n = min(src.length / 9, FISH_MAX - FISH_ESCN);
  // the schools, one loop each: check it, and move it if it runs through anything
  let g = -1, cur = null;
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    if (src[o + 8] !== g) {
      g = src[o + 8]; SC_I0[g] = i; SC_ON[g] = 1; SCN = g + 1;
      const R = src[o + 3], vph = src[o + 7] * 17, need = FISH_CLEAR + FISH_HALF;
      let c = [src[o], src[o + 1], src[o + 2], R, 1];
      const ok = pathClear(c[0], c[1], c[2], R, 0.6, 2.2, 3, vph, FISH_LAT, FISH_VERT, need, 0, TAU, max(64, ceil(TAU * R / 1.2)));
      if (!ok) { const f = fitLoop(c[0], c[1], c[2], R, 0.6, 2.2, 3, vph, FISH_LAT, FISH_VERT, need); CR_FIT.push(['school', g, c.map((v) => +v.toFixed(1)), f ? f.map((v) => +v.toFixed(1)) : 'none']); if (f) c = f; }
      SC_B[g * 4] = c[0]; SC_B[g * 4 + 1] = c[1]; SC_B[g * 4 + 2] = c[2]; SC_B[g * 4 + 3] = c[3] + 9 + FISH_FLEE;
      cur = c; SC_E[g] = c[4];
    }
    const c = cur, R0 = src[o + 3], R = c[3];
    // as the old shader had it: phase spread along 26 m of the loop, size 0.75-1.25 x
    fishSet(i, c[0], c[1], c[2], R, src[o + 5] * R0 / R, src[o + 7] * 6.3 + (rnd() - 0.5) * 26 / R, src[o + 7] * 17, src[o + 4], src[o + 6] * (0.75 + 0.5 * rnd()), g);
    FS[i * 12 + 7] *= c[4]; FS[i * 12 + 8] *= c[4]; // packed tighter if the fit had to
    FQ[i] = rnd() < FISH_QK ? 1 : 0;
    SC_I1[g] = i + 1;
  }
  FN = n; SCE = SCN;
  for (let e = 0; e < 3; e++) { const g2 = SCE + e; SC_I0[g2] = FN + FISH_ESC[e][0]; SC_I1[g2] = SC_I0[g2] + FISH_ESC[e][1]; SC_ON[g2] = 0; for (let i = SC_I0[g2]; i < SC_I1[g2]; i++) FQ[i] = 1; }
  SCN = SCE + 3; FN += FISH_ESCN;
  // the mantas, the same way (their band: the wing span beside, flapping and banking above and below)
  const ms = Wd.mantas; MN = min(ms.length / 8, MMAX - 1);
  for (let m = 0; m < MN; m++) {
    for (let k = 0; k < 8; k++) MS[m * 8 + k] = ms[m * 8 + k];
    const o = m * 8, sz = MS[o + 6];
    if (!pathClear(MS[o], MS[o + 1], MS[o + 2], MS[o + 3], 0.75, 2.5, 2, MS[o + 7], sz, 0.65 * sz, MANTA_CLEAR, 0, TAU, max(64, ceil(TAU * MS[o + 3] / 1.2)))) {
      const f = fitLoop(MS[o], MS[o + 1], MS[o + 2], MS[o + 3], 0.75, 2.5, 2, MS[o + 7], sz, 0.65 * sz, MANTA_CLEAR);
      CR_FIT.push(['manta', m, [MS[o], MS[o + 1], MS[o + 2], MS[o + 3]].map((v) => +v.toFixed(1)), f ? f.map((v) => +v.toFixed(1)) : 'none']);
      if (f) { for (let k = 0; k < 4; k++) MS[o + k] = f[k]; MS[o + 6] *= f[4]; }
    }
  }
  // the escort: a manta circling high over the camera (main.js used to draw it), its loop trailing the camera
  MS.set([0, 0, 0, 17, 0, 0.055, 3.4, 0.3], MN * 8); MN++;
  for (let m = 0; m < MN; m++) { MFP[m] = MS[m * 8 + 7] * 5; MSH[m] = 1; }
  CR_FIT.ms = performance.now() - t0;
  if (CR_FIT.length) console.log('creature loops moved clear of rock:', JSON.stringify(CR_FIT), (CR_FIT.ms | 0) + ' ms');
}

// passers-by: now and then a school swims past the visor on a long, nearly straight arc of a 70 m loop, then goes on
// into the fog. The arc it will swim (from a little before it comes into view until it is gone) has to be clear;
// if a try is not, another crossing is tried, and if none is, it comes a little later.
function fishEsc(t) {
  if (menu) { ESC_NEXT[0] = t + 2; ESC_NEXT[1] = t + 12; ESC_NEXT[2] = t + 23; return; } // the first come right after the dive
  for (let e = 0; e < 3; e++) {
    const g = SCE + e;
    if (SC_ON[g] && t > SC_END[g]) SC_ON[g] = 0;
    if (t < ESC_NEXT[e]) continue;
    ESC_NEXT[e] = escSpawn(e, g, t) ? t + 18 + rnd() * 16 : t + 4;
  }
}
function escSpawn(e, g, t) {
  const [, n, size, v, sp] = FISH_ESC[e], R = FISH_ESCR, fl = hypot(F[FX], F[FZ]) || 1, fx = F[FX] / fl, fz = F[FZ] / fl;
  for (let tr = 0; tr < 12; tr++) {
    const ahead = 8 + rnd() * 6, side = (rnd() - 0.5) * 6, qx = CRC[0] + fx * ahead - fz * side, qz = CRC[2] + fz * ahead + fx * side;
    const sg = rnd() < 0.5 ? -1 : 1, a0 = atan2(fz, fx / 0.6) + (rnd() - 0.5) * 0.6;
    const cx = qx - R * cos(a0), cy = CRC[1] + (rnd() - 0.6) * 2.5, cz = qz - R * 0.6 * sin(a0), by = sg * v / R, vph = rnd() * TAU;
    const ts = a0 - sg * 22 / R, te = ts + by * FISH_ESCLIFE;
    if (!pathClear(cx, cy, cz, R, 0.6, 2.2, 3, vph, FISH_LAT, FISH_VERT, FISH_CLEAR + size * 0.5, ts - sg * 13 / R, te + sg * 13 / R, ceil(v * FISH_ESCLIFE / 1.5) + 18)) continue;
    for (let i = SC_I0[g]; i < SC_I1[g]; i++) fishSet(i, cx, cy, cz, R, by, ts - t * by + (rnd() - 0.5) * 26 / R, vph, sp + rnd() * 0.999, size * (0.75 + 0.5 * rnd()), g);
    SC_ON[g] = 1; SC_A[g] = 0; SC_MOV[g] = 0; SC_END[g] = t + FISH_ESCLIFE;
    SC_B[g * 4] = cx; SC_B[g * 4 + 1] = cy; SC_B[g * 4 + 2] = cz; SC_B[g * 4 + 3] = R + 9 + FISH_FLEE;
    return true;
  }
  return false;
}

const FISH = crSpecies('fish', FISH_MAX, meshFishL, { vs: 'vsFish', fs: 'fsFish',
  put(i, a, o, k) {
    a[o] = FP[i * 3]; a[o + 1] = FP[i * 3 + 1]; a[o + 2] = FP[i * 3 + 2]; a[o + 3] = FS[i * 12 + 10];
    a[o + 4] = FH[i * 3]; a[o + 5] = FH[i * 3 + 1]; a[o + 6] = FH[i * 3 + 2]; a[o + 7] = FTP[i];
    a[o + 8] = FS[i * 12 + 9]; a[o + 9] = FK[i]; a[o + 10] = k; a[o + 11] = 0.22 * (1 + 0.5 * FK[i]);
  },
  step(dt, t) {
    const sx = CRC[0], sy = CRC[1], sz = CRC[2];
    fishEsc(t);
    for (let g = 0; g < SCN; g++) {
      if (!SC_ON[g]) continue;
      const bx = SC_B[g * 4] - sx, by = SC_B[g * 4 + 1] - sy, bz = SC_B[g * 4 + 2] - sz, br = SC_B[g * 4 + 3];
      const dc = sqrt(bx * bx + by * by + bz * bz) - br;
      // a school far away and out of view, calm and on its path, is skipped
      if (dc > FISH_CALM && !SC_A[g] && !SC_MOV[g] && (dc > CR_FAR || !crSee(bx, by, bz, br))) continue;
      let minD = 1e9, mov = 0;
      for (let i = SC_I0[g]; i < SC_I1[g]; i++) {
        if (!FQ[i]) continue;
        const o = i * 12, p = i * 3, spd = FS[o + 4], sd = FS[o + 9];
        pathAt(FS[o], FS[o + 1], FS[o + 2], FS[o + 3], 0.6, 2.2, 3, FS[o + 6], t * spd + FS[o + 5]);
        const we = SC_E[g], la = FS[o + 7] + sin(t * 0.6 + sd * 40) * 0.5 * we, ve = FS[o + 8] + cos(t * 0.5 + sd * 31) * 0.4 * we;
        const px = PT[0] + PT[6] * la + PT[9] * ve, py = PT[1] + PT[10] * ve, pz = PT[2] + PT[8] * la + PT[11] * ve;
        let ox = FO[p], oy = FO[p + 1], oz = FO[p + 2], vx = FV[p], vy = FV[p + 1], vz = FV[p + 2];
        const qx = px + ox - sx, qy = py + oy - sy, qz = pz + oz - sz, d = sqrt(qx * qx + qy * qy + qz * qz);
        if (d < minD) minD = d;
        // fright: the submarine close, or the wave of alarm from the first frightened fish reaching this one
        if (!FA[i]) {
          if (d < FISH_SCARE) { FA[i] = 1; if (!SC_A[g]) { SC_A[g] = 1; SC_O[g * 3] = sx; SC_O[g * 3 + 1] = sy; SC_O[g * 3 + 2] = sz; SC_T0[g] = SC_L[g] = t; } }
          else if (SC_A[g]) { const r = hypot(px - SC_O[g * 3], py - SC_O[g * 3 + 1], pz - SC_O[g * 3 + 2]); if (r < FISH_REACH && (t - SC_T0[g]) * FISH_WAVE > r) FA[i] = 2; }
        } else if (d > FISH_CALM && !SC_A[g]) FA[i] = 0;
        if (FA[i] || ox * ox + oy * oy + oz * oz + vx * vx + vy * vy + vz * vz > 1e-6) {
          // where it wants to be: away from the submarine (sideways) and up or down; or back on its path
          let tx = 0, ty = 0, tz = 0, w = FISH_BACK;
          if (FA[i]) {
            const ax = px - sx, az = pz - sz, al = sqrt(ax * ax + az * az) || 1, k = FA[i] === 1 ? FISH_FLEE : FISH_FLEE * 0.6;
            const ud = FUD[i] * FISH_UPDOWN, hn = sqrt(1 - ud * ud);
            tx = ax / al * hn * k; ty = ud * k; tz = az / al * hn * k; w = FISH_DART;
          }
          // a critically damped spring, its pull capped: it speeds up, then slows into place
          let ax = (tx - ox) * w * w - 2 * w * vx, ay = (ty - oy) * w * w - 2 * w * vy, az = (tz - oz) * w * w - 2 * w * vz;
          const am = sqrt(ax * ax + ay * ay + az * az); if (am > FISH_ACC) { const f = FISH_ACC / am; ax *= f; ay *= f; az *= f; }
          vx += ax * dt; vy += ay * dt; vz += az * dt; ox += vx * dt; oy += vy * dt; oz += vz * dt;
          // off its path it might reach rock: it turns away along the rock instead
          const c = crClear(px + ox, py + oy, pz + oz), need = FISH_BODY + FS[o + 10] * 0.5;
          if (c < need) {
            crAway(px + ox, py + oy, pz + oz); const k = need - c; ox += CRG[0] * k; oy += CRG[1] * k; oz += CRG[2] * k;
            const vn = vx * CRG[0] + vy * CRG[1] + vz * CRG[2]; if (vn < 0) { vx -= CRG[0] * vn; vy -= CRG[1] * vn; vz -= CRG[2] * vn; }
          }
          if (py + oy > -0.8) { oy = -0.8 - py; vy = min(vy, 0); }
          mov++;
        } else ox = oy = oz = vx = vy = vz = 0;
        FO[p] = ox; FO[p + 1] = oy; FO[p + 2] = oz; FV[p] = vx; FV[p + 1] = vy; FV[p + 2] = vz;
        // fright shows in the tail: it beats faster and wider (the phase is summed, so it never jumps)
        const fk = FK[i] += ((FA[i] ? 1 : 0) - FK[i]) * min(1, dt * 3);
        FTP[i] = (FTP[i] + dt * FISH_TAIL * (1 + FISH_TAILK * fk)) % TAU;
        // heading: along its path plus its dart, so the head turns the way it flees
        const vp = spd * PT[12];
        let hx = PT[3] * vp + vx, hy = PT[4] * vp + vy, hz = PT[5] * vp + vz, hl = sqrt(hx * hx + hy * hy + hz * hz) || 1;
        hx /= hl; hy /= hl; hz /= hl;
        if (abs(hy) > FISH_PITCH) { const f = sqrt((1 - FISH_PITCH * FISH_PITCH) / max(1e-6, hx * hx + hz * hz)); hy = sign(hy) * FISH_PITCH; hx *= f; hz *= f; }
        FH[p] = hx; FH[p + 1] = hy; FH[p + 2] = hz;
        FP[p] = px + ox; FP[p + 1] = py + oy; FP[p + 2] = pz + oz;
        crPut(FISH, i, FP[p], FP[p + 1], FP[p + 2], FS[o + 10] * 0.6);
      }
      if (SC_A[g]) { if (minD < FISH_CALM) SC_L[g] = t; else if (t - SC_L[g] > FISH_HOLD) SC_A[g] = 0; }
      SC_MOV[g] = mov;
    }
  },
});

const MANTA = crSpecies('manta', MMAX, () => meshManta(), { vs: 'vsManta', fs: 'fsManta', levels: 1, far: CR_FAR * 1.4,
  put(i, a, o) {
    a[o] = MP[i * 3]; a[o + 1] = MP[i * 3 + 1]; a[o + 2] = MP[i * 3 + 2]; a[o + 3] = MS[i * 8 + 6] * MSH[i];
    a[o + 4] = MH[i * 3]; a[o + 5] = MH[i * 3 + 1]; a[o + 6] = MH[i * 3 + 2]; a[o + 7] = -0.28 * sign(MS[i * 8 + 5]);
    a[o + 8] = MS[i * 8 + 7]; a[o + 9] = MFP[i]; a[o + 10] = 0; a[o + 11] = 0;
  },
  step(dt, t) {
    const sx = CRC[0], sy = CRC[1], sz = CRC[2];
    // the escort's loop trails the camera
    const ke = mescOn ? min(1, dt * 0.35) : 1; mescOn = true;
    MESC[0] += (sx - MESC[0]) * ke; MESC[1] += (sy - MESC[1]) * ke; MESC[2] += (sz - MESC[2]) * ke;
    const e = (MN - 1) * 8; MS[e] = MESC[0]; MS[e + 1] = MESC[1] + 3.5; MS[e + 2] = MESC[2];
    for (let m = 0; m < MN; m++) {
      const o = m * 8, p = m * 3, spd = MS[o + 5], s = MS[o + 6];
      pathAt(MS[o], MS[o + 1], MS[o + 2], MS[o + 3], 0.75, 2.5, 2, MS[o + 7], t * spd + MS[o + 4]);
      const px = PT[0], py = PT[1], pz = PT[2], Sx = PT[6], Sz = PT[8];
      let ox = MO[p], oy = MO[p + 1], oz = MO[p + 2], vx = MV[p], vy = MV[p + 1], vz = MV[p + 2];
      const d = hypot(px + ox - sx, py + oy - sy, pz + oz - sz);
      MF[m] = d < MANTA_SCARE ? 1 : d > MANTA_CALM ? 0 : MF[m];
      MA[m] += (MF[m] - MA[m]) * min(1, dt * MANTA_EASE);
      // drift aside and a little up, slowly
      let ax = px - sx, az = pz - sz; const al = sqrt(ax * ax + az * az) || 1, k = MANTA_FLEE * MA[m];
      const tx = ax / al * 0.85 * k, ty = 0.5 * k, tz = az / al * 0.85 * k, w = MANTA_SPRING;
      ax = (tx - ox) * w * w - 2 * w * vx; let ay = (ty - oy) * w * w - 2 * w * vy; az = (tz - oz) * w * w - 2 * w * vz;
      const am = sqrt(ax * ax + ay * ay + az * az); if (am > MANTA_ACC) { const f = MANTA_ACC / am; ax *= f; ay *= f; az *= f; }
      vx += ax * dt; vy += ay * dt; vz += az * dt; ox += vx * dt; oy += vy * dt; oz += vz * dt;
      // never into rock: the body and both wing tips (the escort's loop is not checked at load: this keeps it clear)
      let cm = 1e9, wx = 0, wy = 0, wz = 0;
      for (let b = -1; b <= 1; b++) { const qx = px + ox + Sx * s * 0.9 * b, qy = py + oy, qz = pz + oz + Sz * s * 0.9 * b, c = crClear(qx, qy, qz); if (c < cm) { cm = c; wx = qx; wy = qy; wz = qz; } }
      if (cm < MANTA_CLEAR) {
        crAway(wx, wy, wz); const kk = min(MANTA_CLEAR - cm, 2 * dt + 0.02); ox += CRG[0] * kk; oy += CRG[1] * kk; oz += CRG[2] * kk;
        const vn = vx * CRG[0] + vy * CRG[1] + vz * CRG[2]; if (vn < 0) { vx -= CRG[0] * vn; vy -= CRG[1] * vn; vz -= CRG[2] * vn; }
      }
      if (py + oy > -1.5) { oy = -1.5 - py; vy = min(vy, 0); }
      MO[p] = ox; MO[p + 1] = oy; MO[p + 2] = oz; MV[p] = vx; MV[p + 1] = vy; MV[p + 2] = vz;
      // last resort: still touching rock, it shrinks away (and grows back once clear)
      MSH[m] += ((cm < 0.3 ? 0 : 1) - MSH[m]) * min(1, dt * 1.5);
      MFP[m] = (MFP[m] + dt * 1.25 * (1 + 0.6 * MA[m])) % TAU;
      const vp = spd * PT[12];
      let hx = PT[3] * vp + vx, hy = PT[4] * vp + vy, hz = PT[5] * vp + vz; const hl = sqrt(hx * hx + hy * hy + hz * hz) || 1;
      MH[p] = hx / hl; MH[p + 1] = hy / hl; MH[p + 2] = hz / hl;
      MP[p] = px + ox; MP[p + 1] = py + oy; MP[p + 2] = pz + oz;
      if (MSH[m] > 0.02) crPut(MANTA, m, MP[p], MP[p + 1], MP[p + 2], s * 2);
    }
  },
});

// ---------------------------------------------------------------- fish mesh
// Length ~1.08 (nose +x at 0.51, tail fork tips at -0.57), flattened sideways (z). aux: 0.1 body, 0.9 eyes,
// 0.4 dorsal / anal / pelvic fins, -0.4 pectoral fins (they scull), 0.6 tail.
// Levels: [body rings, ring sides, eye rings (0: the eye is painted on), fin segments, tail segments]
const FISH_LODS = [
  [30, 24, 5, 6, 6], // < 4 m: round eyes, every fin with its rays, pelvic fins
  [16, 14, 3, 3, 3], // 4-10 m
  [9, 8, 0, 2, 2],   // 10-25 m: painted eyes, no pelvic fins
  [5, 5, 0, 1, 1],   // > 25 m: body, tail and dorsal fin
];
const fishProf = (u) => { const b = pow(sin(PI * min(1, pow(u, 0.62))), 0.75); return [0.168 * b + 0.026 * u * u, 0.064 * b + 0.009 * u * u]; };
// cl: the clownfish shape (friends.js): a deeper, rounder body, rounded fins, a rounded tail instead of a fork, and
// the dorsal fin notched between its spiny and soft parts
function meshFishL(lv, cl = false) {
  const [N, SD, ER, FSG, TS] = FISH_LODS[lv], m = new Mesh(), x0 = 0.5, x1 = -0.33, rings = [], KH = cl ? 1.4 : 1, KW = cl ? 1.2 : 1;
  const U = (x) => clamp((x0 - x) / (x0 - x1), 0, 1), top = (x) => fishProf(U(x))[0] * KH - 0.012 * (1 - U(x)), bot = (x) => -fishProf(U(x))[0] * 0.88 * KH - 0.012 * (1 - U(x));
  const nose = m.v(x0 + 0.012, -0.012, 0, 0.1);
  for (let i = 1; i <= N; i++) {
    const u = i / N, x = x0 + (x1 - x0) * u, [h0, w0] = fishProf(u), h = h0 * KH, w = w0 * KW, r = [];
    for (let k = 0; k < SD; k++) { const a = k / SD * TAU, sy = sin(a), cy = cos(a); r.push(m.v(x, sy * h * (sy > 0 ? 1 : 0.88) - 0.012 * (1 - u), cy * w, 0.1)); }
    rings.push(r);
  }
  for (let k = 0; k < SD; k++) m.tri(nose, rings[0][k], rings[0][(k + 1) % SD]);
  for (let i = 0; i < N - 1; i++) for (let k = 0; k < SD; k++) { const k2 = (k + 1) % SD; m.quad(rings[i][k], rings[i + 1][k], rings[i + 1][k2], rings[i][k2]); }
  // a fin: a membrane between its base A(t) and free edge B(t), nT x nS quads
  const memb = (A, B, nT, nS, aux) => {
    const gr = [];
    for (let s = 0; s <= nS; s++) { const r = []; for (let t = 0; t <= nT; t++) { const a = A(t / nT), b = B(t / nT), f = s / nS; r.push(m.v(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, aux)); } gr.push(r); }
    for (let s = 0; s < nS; s++) for (let t = 0; t < nT; t++) m.quad(gr[s][t], gr[s][t + 1], gr[s + 1][t + 1], gr[s + 1][t]);
  };
  const nT = max(2, FSG * 2), nS = max(1, FSG >> 1);
  // dorsal fin: tall in front, swept back
  if (cl) memb((t) => { const x = 0.24 - 0.42 * t; return [x, top(x) - 0.006, 0]; }, (t) => { const x = 0.24 - 0.42 * t; return [x - 0.03 * sin(PI * t), top(x) + 0.085 * pow(sin(PI * pow(t, 0.8)), 0.6) * (1 - 0.45 * exp(-pow((t - 0.42) / 0.09, 2))), 0]; }, nT + 2, nS, 0.4);
  else memb((t) => { const x = 0.2 - 0.32 * t; return [x, top(x) - 0.006, 0]; }, (t) => { const x = 0.2 - 0.32 * t; return [x - 0.07 * sin(PI * t), top(x) + 0.105 * sin(PI * pow(t, 0.55)), 0]; }, nT, nS, 0.4);
  if (lv < 3) {
    // anal fin, pectoral fins (they scull), pelvic fins up close
    const af = cl ? 0.075 : 0.055;
    memb((t) => { const x = -0.06 - 0.15 * t; return [x, bot(x) + 0.006, 0]; }, (t) => { const x = -0.06 - 0.15 * t; return [x - 0.04 * sin(PI * t), bot(x) - af * pow(sin(PI * pow(t, 0.6)), cl ? 0.6 : 1), 0]; }, nT, nS, 0.4);
    for (const sg of [1, -1]) {
      memb((t) => [0.31 - 0.05 * t, -0.03 - 0.02 * t, sg * 0.052], (t) => [0.31 - 0.05 * t - 0.12 - 0.03 * t, -0.06 - 0.03 * t, sg * (0.11 - 0.02 * t)], max(1, FSG), nS, -0.4);
      if (lv < 2) memb((t) => [0.17 - 0.05 * t, bot(0.17) + 0.01, sg * (0.012 + 0.006 * t)], (t) => [0.17 - 0.05 * t - 0.07, bot(0.17) - 0.035 + 0.01 * t, sg * (0.03 + 0.01 * t)], max(1, FSG >> 1), 1, 0.4);
    }
  }
  // forked tail: two lobes, each between its leading edge and the fork's inner edge
  if (cl) memb((t) => [x1 + 0.01, -0.035 + 0.07 * t, 0], (t) => [x1 - 0.13 - 0.05 * sin(PI * t), -0.12 + 0.24 * t, 0], max(3, TS * 2), max(1, TS >> 1), 0.6); // rounded fan
  else for (const sg of [1, -1]) memb((t) => [x1 + 0.01 - 0.14 * t - 0.11 * t * t * t, sg * (0.04 * t + 0.19 * t * t * t * t), 0], (t) => [x1 + 0.01 - 0.25 * t, sg * (0.03 + 0.2 * pow(t, 0.9)), 0], max(2, TS * 2), max(1, TS >> 1), 0.6);
  // eyes: domes standing a little out of the head
  if (ER) for (const sg of [1, -1]) {
    const cx = 0.385, cy = 0.03, cz = sg * 0.046, r = 0.026, NA = ER * 3, ap = m.v(cx, cy, cz + sg * r, 0.9);
    let prev = null;
    for (let j = 1; j <= ER; j++) {
      const th = j / ER * PI * 0.5, cur = [];
      for (let k = 0; k < NA; k++) { const a = k / NA * TAU; cur.push(m.v(cx + cos(a) * sin(th) * r, cy + sin(a) * sin(th) * r, cz + sg * cos(th) * r, 0.9)); }
      for (let k = 0; k < NA; k++) {
        const k2 = (k + 1) % NA;
        if (!prev) { if (sg > 0) m.tri(ap, cur[k], cur[k2]); else m.tri(ap, cur[k2], cur[k]); }
        else if (sg > 0) m.quad(prev[k], cur[k], cur[k2], prev[k2]); else m.quad(prev[k], prev[k2], cur[k2], cur[k]);
      }
      prev = cur;
    }
  }
  return m;
}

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
// fish vertex shader: shared by the fish, the companion and the clownfish (friends.js), and their glow passes
const S_FISHV = /*wgsl*/`
// the headlight's white light on the friendly creatures
fn hlW(n: vec3f, V: vec3f) -> vec3f { return vec3f(1., .95, .86) * (.25 + .75 * sat(dot(n, V))) * ${FR_HEAD}; }
// fish: a = position, length scale; b = heading, tail-beat phase; c = seed (species in the integer part), fright,
// mesh level, tail swing; d = dither range
struct FO { @builtin(position) cp: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) op: vec3f,
  @location(3) @interpolate(flat) k: vec4f, @location(4) @interpolate(flat) fd: vec2f, @location(5) u: f32 };
@vertex fn vsFish(i: CVI) -> FO {
  var o: FO;
  let T = normalize(i.b.xyz); let S = normalize(cross(vec3f(0., 1., 0.), T)); let Up = cross(T, S);
  let sz = i.a.w; var l = i.p * sz; var n = i.n.xyz;
  // the tail beat: a wave running back along the body, swinging wider towards the tail (rate and width from the CPU)
  let q = i.b.w + i.p.x * 1.5; let a = i.c.w * (.25 * sz - l.x);
  l.z += sin(q) * a;
  let sl = cos(q) * 1.5 / sz * a - sin(q) * i.c.w; // slope of that swing along the body, to bend the normals with it
  n = vec3f(n.x - sl * n.z, n.y, n.z);
  // pectoral fins scull gently, and fold in against the body when the fish bolts
  if (i.n.w < -.2) { let f = sat((.31 - i.p.x) / .15); l.y += sin(g.cam.w * 5. + i.c.x * 20.) * .02 * f * sz; l.z = mix(l.z, l.z * .55, i.c.y * f); }
  let w = i.a.xyz + T * l.x + Up * l.y + S * l.z;
  o.cp = g.vp * vec4f(w, 1.); o.wp = w; o.n = T * n.x + Up * n.y + S * n.z; o.op = i.p; o.k = i.c; o.fd = i.d.xy; o.u = i.n.w;
  return o;
}
`;
const W_CRE = S_B + S_CRI + S_JELLY + S_FISHV + /*wgsl*/`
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
  // rtfx.js effect 4: refraction and translucency. The gel bends the light: the water seen through the bell comes
  // from a bent ray (an IOR of 1.34; the edges bend it most); and light inside the bell scatters through it, so it
  // glows from within where it is thick (seen through more gel), brightest round the gonads and the rim
  if ((u32(g.fx.x) & 8u) != 0u && pt.x < 1.5) {
    let rv = (i.wp - g.cam.xyz) / dist; let rr = refract(rv, n, 1. / 1.34);
    let bent = fogIn(i.wp, rr, 18., z, L) - fogIn(i.wp, rv, 18., z, L);
    let thick = select(.6, (1. - ndv * .6) * (.5 + .5 * ss(1., .3, pt.y)), pt.x == 0.);
    lit += bent * 1.6 + base * (A * .9 + vec3f(.06, .07, .08)) * thick * .55;
    al = min(1., al + .1 * thick);
  }
  let T = exp(-sg(z).g * dist);
  let c = lit * T + fogIn(g.cam.xyz, (i.wp - g.cam.xyz) / dist, dist, z, L) * (1. - T);
  al *= mix(.2, 1., T) * ss(1., 2.6, dist);
  let nz = ign(i.cp.xy); if (nz < i.fd.x || nz >= i.fd.y) { discard; }
  return vec4f(min(c * al, vec3f(20.)), al);
}
@fragment fn fsFish(i: FO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let n0 = normalize(i.n); let n = select(-n0, n0, ff);
  let L = g.sun.xyz; let V = normalize(g.cam.xyz - i.wp); let dist = length(g.cam.xyz - i.wp);
  let z = zone(i.wp); let vv = vol(i.wp); let p = i.op; let sd = i.k.x; let sp = floor(sd); let lv = i.k.z;
  // countershading: a dark back (from above it melts into the deep), a pale belly (from below into the light)
  var back = vec3f(.018, .065, .17); var belly = vec3f(.44, .53, .6); var finc = vec3f(.22, .36, .55);
  if (sp == 1.) { back = vec3f(.12, .17, .22); belly = vec3f(.80, .83, .86); finc = vec3f(.4, .45, .5); }
  else if (sp == 2.) { back = vec3f(.92, .55, .10); belly = vec3f(1., .88, .30); finc = vec3f(1., .75, .2); }
  else if (sp == 3.) { back = vec3f(.025, .15, .22); belly = vec3f(.70, .82, .88); finc = vec3f(.30, .72, .85); } // the companion (friends.js)
  let up = ss(-.06, .06, p.y);
  var alb = mix(belly, back, up);
  var spec = .6; var trn = 0.; var body = 0.;
  if (i.u > 0. && i.u < .3) {
    body = 1.;
    // a gold stripe on some of the blue ones (as before), the lateral line, the gill cover, the mouth
    if (sp == 0.) { alb = mix(alb, vec3f(.95, .8, .3), step(.86, fract(sd * 7.7)) * .6 * ss(.025, .008, abs(p.y - .01))); }
    let near = ss(1.6, .4, lv); // the fine marks only on the two nearest levels
    alb *= 1. - .3 * near * ss(.007, .0, abs(p.y - .022 - .02 * sin(p.x * 5.))) * ss(.35, .2, p.x) * ss(-.3, -.15, p.x);
    alb *= 1. - .35 * ss(.012, .0, abs(length(vec2f(p.x - .45, p.y * 1.1)) - .12)) * step(p.x, .45) * ss(.12, .0, abs(p.y));
    // close up: the scale rows (darker edges, offset every other row)
    let qe = vec2f(p.x * 55., p.y * 55. + floor(p.x * 55.) * .5); let fe = abs(fract(qe) - .5);
    alb *= 1. - .22 * ss(.36, .5, max(fe.x, fe.y)) * ss(.6, .1, lv) * ss(.35, .2, p.x) * ss(-.33, -.2, p.x);
    alb *= 1. - .5 * ss(.006, .0, abs(p.y + .012 - (p.x - .45) * .25)) * ss(.44, .49, p.x);
    // the clownfish (friends.js): orange, three white bands edged in black (behind the eye, the middle with a bump
    // forward at the top, the root of the tail)
    if (sp == 4.) {
      let d = min(min(abs(p.x - .29 - 1.2 * p.y * p.y) - .036, abs(p.x - .25 * max(p.y, 0.)) - .044), abs(p.x + .29) - .022);
      alb = vec3f(1., .27, .0) * mix(.82, 1.05, up);
      alb = mix(alb, vec3f(.012), ss(.016, .007, d));
      alb = mix(alb, vec3f(.93, .93, .9), ss(.0, -.004, d));
      spec = .45;
    }
    // far levels have no eye domes: a painted eye
    if (lv > 1.5) { alb = mix(alb, vec3f(.02), ss(.032, .02, length(vec2f(p.x - .385, p.y - .03)))); }
  } else if (i.u > .8) {
    // eye: dark pupil, a gold ring round it, glassy
    let er = length(vec2f(p.x - .385, p.y - .03)) / .026;
    alb = mix(vec3f(.75, .58, .2), vec3f(.01), ss(.66, .54, er)); spec = 3.;
  } else {
    // fins: thin, with rays, the light shining through them
    var ray = .5 + .5 * sin(p.x * 140.);
    if (i.u > .5) { ray = .5 + .5 * sin(atan2(p.y, p.x + .33) * 46.); }
    else if (i.u < -.2) { ray = .5 + .5 * sin(atan2(p.y + .03, p.x - .31) * 30.); }
    alb = finc * (1. - .3 * ray * ss(2.5, 1., lv)) * mix(1., .8, up);
    trn = .8; spec = .3;
    if (sp == 4.) { // clownfish fins: orange, the dorsal, anal and tail fins edged in black
      alb = vec3f(.95, .36, .04) * (1. - .25 * ray * ss(2.5, 1., lv));
      if (i.u > -.2) { alb = mix(alb, vec3f(.01), sat(ss(.27, .31, abs(p.y)) + ss(-.45, -.5, p.x))); }
      trn = .5;
    }
  }
  let E = sunE(i.wp.y, z) * shadow1(i.wp + n * .05);
  let ca = caus(i.wp, dist);
  let ndl = dot(n, L); let H = normalize(V + L);
  let fr = sp >= 3.; // the companion and the clownfish (friends.js): lit by the headlight's white light (FR_*)
  var c = alb * (E * (.2 + .8 * sat(ndl)) * (.45 + ca) + amb(i.wp, n, vv.g, z) * select(1.1, ${FR_AMB}, fr) + select(vec3f(0.), hlW(n, V), fr));
  c += alb * trn * (E * pow(sat(dot(-V, L)), 2.) * .8 + amb(i.wp, -n, vv.g, z) * .4);
  c += E * pow(sat(dot(n, H)), 24.) * .9 * spec + vec3f(.3, .6, .7) * pow(1. - sat(dot(n, V)), 3.) * .25 * vv.g;
  // scales, up close: each one tilts its own way; some flash in the sunlight, and in the headlight (lit from the eye)
  if (body > 0. && lv < 1.5) {
    let qs = vec2f(p.x * 55., p.y * 55. + floor(p.x * 55.) * .5); let id = floor(qs); let h = hs(id.x * 13.1 + id.y * 7.7 + sd * 3.);
    let tn = normalize(n + (vec3f(hs(h + .1), hs(h + .2), hs(h + .3)) - .5) * .7);
    let gl = step(.5, h) * (1. - .5 * up) * ss(1.5, .5, lv);
    c += (E * pow(sat(dot(tn, H)), 60.) * 3. + vec3f(.55, .75, .9) * pow(sat(dot(tn, V)), 40.) * .35) * gl;
  }
  c *= select(1., ${FR_LIT}, fr);
  let nz = ign(i.cp.xy); if (nz < i.fd.x || nz >= i.fd.y) { discard; }
  return fin(fog(c, i.wp, z));
}

// manta rays (moved here from shaders.js W_ANIM): a = position, size; b = heading, bank; c = seed, flap phase; d = dither
struct MO { @builtin(position) cp: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) op: vec3f,
  @location(3) @interpolate(flat) sd: f32, @location(4) @interpolate(flat) fd: vec2f };
@vertex fn vsManta(i: CVI) -> MO {
  var o: MO;
  let t = g.cam.w; let sz = i.a.w;
  let T = normalize(i.b.xyz); var S = normalize(cross(vec3f(0., 1., 0.), T)); var Up = cross(T, S);
  let bank = i.b.w;
  let S2 = S * cos(bank) + Up * sin(bank); Up = Up * cos(bank) - S * sin(bank); S = S2;
  let u = i.n.w; let au = abs(u);
  let fp = i.c.y - au * 1.2;
  let amp = .36 * pow(au, 1.6);
  var l = i.p;
  l.y += amp * sin(fp) - .1 * sin(i.c.y);
  let tail = ss(-.5, -1.9, l.z) * step(au, .001);
  l.x += tail * sin(t * .8 + l.z * 2.) * .12;
  let sl = (.576 * pow(au, .6) * sin(fp) - .43 * pow(au, 1.6) * cos(fp)) * sign(u);
  let ln = normalize(vec3f(i.n.x - sl * i.n.y, i.n.y + sl * i.n.x, i.n.z));
  let w = i.a.xyz + (S * l.x + Up * l.y + T * l.z) * sz;
  o.cp = g.vp * vec4f(w, 1.); o.wp = w; o.n = S * ln.x + Up * ln.y + T * ln.z; o.op = i.p; o.sd = i.c.x; o.fd = i.d.xy;
  return o;
}
@fragment fn fsManta(i: MO) -> @location(0) vec4f {
  let dist = length(i.wp - g.cam.xyz);
  let ca = caus(i.wp, dist);
  let tx = textureSample(tD, sR, i.op.xz * .9 + i.sd);
  let n = normalize(i.n + (vec3f(tx.r, 0., tx.g) - vec3f(.5, 0., .5)) * .5); let L = g.sun.xyz; let V = normalize(g.cam.xyz - i.wp);
  let z = zone(i.wp); let vv = vol(i.wp);
  let top = ss(-.2, .25, normalize(i.n).y);
  let au = abs(i.op.x);
  let gill = ss(.25, .0, abs(au - .13) * 8.) * ss(.04, .12, i.op.z) * ss(.34, .26, i.op.z) * ss(.2, .8, sin(i.op.z * 110.));
  var belly = vec3f(.13, .17, .21) * (.6 + .6 * tx.b) * (1. - .7 * gill);
  belly = mix(belly, vec3f(.05, .08, .11), sat(ss(.45, .9, au + tx.a * .35) + ss(-.1, -.4, i.op.z + tx.b * .2) * .7));
  var back = vec3f(.04, .065, .10) + vec3f(.10, .16, .2) * ss(.5, .75, tx.a);
  back = mix(back, vec3f(.36, .46, .52), ss(.25, .0, abs(au - .26) * 3.5 + abs(i.op.z - .12) * 5.) * .8);
  var alb = mix(belly, back, top);
  let E = sunE(i.wp.y, z) * shadow4(i.wp + n * .3);
  let ndv = sat(dot(n, V));
  let ir = .5 + .5 * cos(TAU * (vec3f(0., .33, .67) + ndv * 1.1 + tx.a * 1.5 + .55));
  let fillN = vec3f(n.x, abs(n.y) * .55 + .25, n.z);
  var c = alb * (E * sat(dot(n, L)) * (.3 + ca) + amb(i.wp, fillN, vv.g, z) * 1.1 + side(i.wp, n, 1., z) * .8);
  c += ir * vec3f(.35, .16, .6) * (.07 + .22 * tx.b) * (.4 + E.g * .2 * ca.g) * (1. - top * .3);
  c += E * pow(sat(dot(n, normalize(V + L))), 30.) * .5 * (.3 + ca);
  let sky = amb(i.wp, vec3f(0., 1., 0.), vv.g, z);
  c += alb * sky * ca * .45 * (1. - top) + sky * pow(1. - ndv, 3.) * .35;
  let nz = ign(i.cp.xy); if (nz < i.fd.x || nz >= i.fd.y) { discard; }
  return fin(fog(c, i.wp, z));
}
`;
// the glow pass header: the uniforms, and the scene's depth (to hide glow behind solid things)
const S_CREG = S_G + /*wgsl*/`
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var tDp: texture_depth${AA > 1 ? '_multisampled' : ''}_2d;
// 0 hidden behind the scene .. 1 in front (vd: view depth of this fragment)
fn crVis(cp: vec4f, vd: f32) -> f32 { return ss(-.1, .25, g.fwd.w / max(textureLoad(tDp, vec2i(cp.xy), 0), 1e-6) - vd); }
` + S_CRI;
const W_CREG = S_CREG + S_JELLY + /*wgsl*/`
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
