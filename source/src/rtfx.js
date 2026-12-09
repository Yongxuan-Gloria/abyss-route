// ============================================================================
// simulated ray-traced lighting (stage 8)
// ============================================================================
// Seven effects that imitate ray tracing cheaply, each switched on and off on its own (Shift + 1..7) and set per
// quality level. They work from what the renderer already has: the depth buffer, the scene colour, and the coarse
// distance field of the rock (main.js's tVol, 1.5 m cells: open water in metres = (r - 0.5) x 12). No new passes:
// effects 1, 2, 3, 5, 6, 7 are in the composite (shaders.js W_POST), 4 is in the jellyfish shader (creatures.js).
//   1 headlight soft shadows: from each lit pixel, a sphere-traced ray to the lamp through the distance field
//   2 ambient occlusion: screen-space, from the depth buffer (fine contact shadows the 1.5 m volume cannot give)
//   3 bioluminescent light: the glowing jellyfish, the companion and the anemones light what is near them
//   4 jellyfish refraction and translucency: the water behind the bell is bent, the headlight shines through it
//   5 screen-space reflections: the underside of the sea surface mirrors the scene (total internal reflection)
//   6 headlight shafts with occlusion: the beam's glow in the water, shadowed by rock between lamp and water
//   7 one-bounce global illumination: light from surfaces in the beam bounces onto their neighbours
// The uniform G (shaders.js) carries them: fx = (enabled bits, glow lights in use, quality steps, 0) and bl = the glow
// lights (2 vec4 each: position, radius; colour x strength).

// ---------------------------------------------------------------- tuning
const RTFX_NAME = ['headlight soft shadows (SDF)', 'ambient occlusion', 'bioluminescent light', 'jellyfish refraction + translucency',
  'reflections on the sea surface (SSR)', 'headlight shafts with occlusion', 'one-bounce GI'];
const RTFX_ON = [[1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 0, 1, 0], [0, 0, 1, 1, 0, 0, 0]][LV]; // on at the start (High, Medium, Low)
const RTFX_STEPS = [1, 0.75, 0.5][LV]; // share of the full sample counts the effects take (shaders.js W_POST)
// (RTFX_LAMP, where the lamp for the shadows and shafts sits, is in shaders.js: the composite shader is built first)
const BL_MAX = 16;          // glow lights at most (uniform G.bl)
const BL_RANGE = 30;        // metres: glowing creatures farther than this give no light
const BL_JELLY = [4, 2.2];  // jellyfish light: strength and reach (x bell radius + 2 m)
const BL_BUD = [0.8, 2.5];  // the companion fish's photophores: strength, reach (m)
const BL_ANEM = [0.35, 1.2]; // anemone tips: strength, reach (m)

const RTFX = { on: RTFX_ON.slice(), n: 0, dbg: 0 }; // dbg 1..7: show that effect's own term in grey (tests only)
function rtfxToggle(k) {
  RTFX.on[k] ^= 1;
  say2(`Effect ${k + 1} · ${RTFX_NAME[k]}: ${RTFX.on[k] ? 'on' : 'off'}  (Shift+${k + 1}; P shows the frame time)`, 0);
}
const rtfxBits = () => RTFX.on.reduce((b, v, k) => b | (v << k), 0);
const rtfxList = () => RTFX.on.map((v, k) => v ? k + 1 : '·').join('');

// ---------------------------------------------------------------- per frame: flags and the glow lights (into UB[72..])
// The nearest glowing creatures in view range: a fixed-size candidate list sorted by distance (no allocation).
const BLC = new Float64Array(64 * 8), BLD = new Float64Array(64), BLO = new Int32Array(64);
let blN = 0;
function blAdd(x, y, z, rad, r, g, b, d) {
  if (blN >= 64) return; // (never this many within range in practice)
  const o = blN * 8; BLC[o] = x; BLC[o + 1] = y; BLC[o + 2] = z; BLC[o + 3] = rad; BLC[o + 4] = r; BLC[o + 5] = g; BLC[o + 6] = b; BLD[blN++] = d;
}
const JCOL = [[0.3, 0.86, 0.95], [0.45, 0.62, 1], [0.8, 0.42, 0.95]]; // creatures.js jCol, roughly
function rtfxFrame(U) {
  U[72] = rtfxBits(); U[74] = RTFX_STEPS; U[75] = RTFX.dbg; blN = 0;
  if (RTFX.on[2]) {
    const cx = F[CX], cy = F[CY], cz = F[CZ];
    for (let i = 0; i < JN; i++) {
      const x = JP[i * 3], y = JP[i * 3 + 1] - JS[i], z = JP[i * 3 + 2], d = hypot(x - cx, y - cy, z - cz); if (d > BL_RANGE) continue;
      const c = JCOL[min(2, JC[i] | 0)], k = BL_JELLY[0] * JELLY_GLOW * (0.6 + 0.4 * jSqJS(JPH[i]));
      blAdd(x, y, z, JS[i] * BL_JELLY[1] + 2, c[0] * k, c[1] * k, c[2] * k, d);
    }
    if (BUD.init && !menu) { const d = hypot(BUD.P[0] - cx, BUD.P[1] - cy, BUD.P[2] - cz); blAdd(BUD.P[0], BUD.P[1], BUD.P[2], BL_BUD[1], 0.25 * BL_BUD[0], 0.95 * BL_BUD[0], BL_BUD[0], d); }
    for (let k = 0; k < ANM.n; k++) { const x = ANM.P[k * 3], y = ANM.P[k * 3 + 1] + ANM.R[k] * 0.6, z = ANM.P[k * 3 + 2], d = hypot(x - cx, y - cy, z - cz); if (d < BL_RANGE) blAdd(x, y, z, BL_ANEM[1], 0.8 * BL_ANEM[0], 0.4 * BL_ANEM[0], 0.9 * BL_ANEM[0], d); }
    // the nearest BL_MAX of them
    for (let i = 0; i < blN; i++) { let j = i; while (j > 0 && BLD[BLO[j - 1]] > BLD[i]) { BLO[j] = BLO[j - 1]; j--; } BLO[j] = i; }
  }
  const n = min(blN, BL_MAX); U[73] = n;
  for (let i = 0; i < n; i++) { const o = BLO[i] * 8, u = 76 + i * 8; for (let k = 0; k < 8; k++) U[u + k] = BLC[o + k]; }
  RTFX.n = n;
}
// the jellyfish's contraction (creatures.js jSq in WGSL): quick stroke, slow relaxation
const jSqJS = (ph) => ph < JELLY_STROKE ? ss01(ph / JELLY_STROKE) : 1 - ss01((ph - JELLY_STROKE) / (1 - JELLY_STROKE));
