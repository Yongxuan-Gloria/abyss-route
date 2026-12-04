// ============================================================================
// the submarine cockpit: a Canvas 2D layer over the scene with the round porthole cut out of it
// ============================================================================
// Everything is laid out on a 1600x900 board scaled to fit the window; the porthole sits at the window's centre, so
// its crosshair is where the camera looks. The parts that never change (panels, frame, rivets, gauge faces, glass)
// are drawn once into `ckStatic`; needles, lamps, text and the radar are drawn every frame on top.
const ckCanvas = document.getElementById('u'), ck = ckCanvas.getContext('2d');
const VW = 1600, VH = 900, PCX = 800, PCY = 450, PR = 268, PF = 314;
const CKF = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif';
const CKM = 'ui-monospace,"SF Mono",Menlo,Consolas,' + CKF;
let ckW = 0, ckH = 0, ckS = 1, ckX = 0, ckY = 0, ckDpr = 1, ckStatic = null, ckT = 0, ckHover = null, ckDrag = null;
const ckPull = { r: 0, n: 0, a: 0 }; // lever animations
// places on the board
const FUEL = [228, 255, 96], LAMPS = [[148, 432], [228, 432], [308, 432]], RADAR = [228, 700, 124];
const COMP = [800, 838, 54], DGAUGE = [930, 842, 40], CRT = [1128, 140, 432, 420];
// top row of switches and knobs: x, y, kind, label
const CTL = [
  { id: 'w', x: 150, y: 62, r: 30, label: '躲声呐权重 w' },
  { id: 'hm', x: 330, y: 62, r: 27, label: 'h 模式' },
  { id: 'search', x: 500, y: 62, label: '搜索范围' },
  { id: 'radar', x: 590, y: 62, label: '雷达屏' },
  { id: 'step', x: 800, y: 62, label: '按建议走一步' },
  { id: 'r', x: 1010, y: 62, label: '重来' },
  { id: 'n', x: 1100, y: 62, label: '生成新海域' },
  { id: 'mute', x: 1300, y: 62, label: '声音' },
  { id: 'menu', x: 1450, y: 62, label: '菜单' },
];
const ctlRect = (c) => c.id === 'step' ? [c.x - 105, c.y - 32, 210, 64] : c.r ? [c.x - c.r - 40, c.y - 40, 2 * c.r + 80, 82] : [c.x - 40, c.y - 40, 80, 82];

// ---------------------------------------------------------------- drawing helpers (board coordinates)
const ckTxt = (c, s, x, y, size, col, align = 'center', font = CKF, weight = 600) => { c.font = `${weight} ${size}px ${font}`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(s, x, y); };
function ckRing(c, x, y, r0, r1, stops, ang = -0.8) {
  const dx = Math.cos(ang) * r1, dy = Math.sin(ang) * r1, g = c.createLinearGradient(x - dx, y - dy, x + dx, y + dy);
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
  c.beginPath(); c.arc(x, y, r1, 0, TAU); c.arc(x, y, r0, 0, TAU, true); c.fillStyle = g; c.fill();
  c.lineWidth = 1.5; c.strokeStyle = 'rgba(0,0,0,.55)'; c.beginPath(); c.arc(x, y, r1, 0, TAU); c.stroke();
  c.strokeStyle = 'rgba(255,236,190,.28)'; c.beginPath(); c.arc(x, y, r0 + 1, 0, TAU); c.stroke();
}
const BRASS = ['#f6dea6', '#b88a45', '#6e4b1c', '#9c7436', '#e9c987'];
const STEEL = ['#8d969c', '#4b5358', '#23292d', '#3c4449', '#7d868c'];
function ckRivet(c, x, y, r, brass = true) {
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, brass ? '#fff1c8' : '#e3e8ea'); g.addColorStop(0.45, brass ? '#b98b46' : '#7d878d'); g.addColorStop(1, brass ? '#4a3212' : '#22282c');
  c.fillStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.arc(x + r * 0.25, y + r * 0.35, r * 1.05, 0, TAU); c.fill();
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
}
// a round instrument: brass bezel and a dark face
function ckGauge(c, x, y, r, face = '#151a1c') {
  c.fillStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.arc(x + 4, y + 6, r + 13, 0, TAU); c.fill();
  ckRing(c, x, y, r, r + 12, BRASS);
  const g = c.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r);
  g.addColorStop(0, face === '#151a1c' ? '#2a3133' : face); g.addColorStop(1, '#0b0e0f');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + 0.5; ckRivet(c, x + Math.cos(a) * (r + 6), y + Math.sin(a) * (r + 6), 2.3); }
}
// glass gloss over an instrument (drawn after its needle)
function ckGloss(c, x, y, r) {
  const g = c.createLinearGradient(x - r, y - r, x + r * 0.2, y + r * 0.4);
  g.addColorStop(0, 'rgba(255,255,255,.16)'); g.addColorStop(0.5, 'rgba(255,255,255,.03)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.beginPath(); c.ellipse(x - r * 0.12, y - r * 0.2, r * 0.86, r * 0.7, -0.6, 0, TAU); c.fill();
}
function ckNeedle(c, x, y, len, a, col, w = 3) {
  c.save(); c.translate(x, y); c.rotate(a);
  c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 4; c.shadowOffsetY = 2;
  c.fillStyle = col; c.beginPath(); c.moveTo(len, 0); c.lineTo(-len * 0.18, -w); c.lineTo(-len * 0.18, w); c.closePath(); c.fill();
  c.restore();
  ckRivet(c, x, y, 5);
}
function ckRound(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
// a brass name plate
function ckPlate(c, x, y, w, h, s, size = 15) {
  const g = c.createLinearGradient(x, y, x, y + h); g.addColorStop(0, '#d8b678'); g.addColorStop(0.5, '#a17a3c'); g.addColorStop(1, '#6f5023');
  ckRound(c, x, y, w, h, 4); c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 1; c.stroke();
  ckTxt(c, s, x + w / 2 + 0.5, y + h / 2 + 1, size, 'rgba(255,240,205,.5)'); ckTxt(c, s, x + w / 2, y + h / 2, size, '#2b1c07');
  ckRivet(c, x + 6, y + h / 2, 2); ckRivet(c, x + w - 6, y + h / 2, 2);
}

// ---------------------------------------------------------------- the parts that never change
function ckBuildStatic() {
  const s = document.createElement('canvas'); s.width = ckW; s.height = ckH;
  const c = s.getContext('2d');
  // hull panels fill the whole window
  let g = c.createLinearGradient(0, 0, 0, ckH); g.addColorStop(0, '#2b3237'); g.addColorStop(0.5, '#1b2125'); g.addColorStop(1, '#0d1013');
  c.fillStyle = g; c.fillRect(0, 0, ckW, ckH);
  c.setTransform(ckS, 0, 0, ckS, ckX, ckY);
  const L = -ckX / ckS, T = -ckY / ckS, R = (ckW - ckX) / ckS, B = (ckH - ckY) / ckS;
  rseed(77);
  // brushed metal
  for (let i = 0; i < 900; i++) { const y = T + rnd() * (B - T), x = L + rnd() * (R - L); c.strokeStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${0.015 + rnd() * 0.03})`; c.lineWidth = 0.6; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 40 + rnd() * 160, y + rnd() * 2 - 1); c.stroke(); }
  // panel seams with rivets
  const seam = (x0, y0, x1, y1) => {
    c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x0 + 1.5, y0 + 1.5); c.lineTo(x1 + 1.5, y1 + 1.5); c.stroke();
    const n = Math.floor(Math.hypot(x1 - x0, y1 - y0) / 46);
    for (let i = 0; i <= n; i++) ckRivet(c, x0 + (x1 - x0) * i / n + (x0 === x1 ? 9 : 0), y0 + (y1 - y0) * i / n + (y0 === y1 ? 9 : 0), 2.6, false);
  };
  seam(L, 124, R, 124); seam(462, 124, 462, B); seam(1100, 124, 1100, B); seam(L, 560, 462, 560); seam(462, 770, 1100, 770);
  // warm cabin lamps
  c.globalCompositeOperation = 'lighter';
  for (const [x, y, r, a] of [[800, 140, 700, 0.10], [130, 140, 420, 0.08], [1470, 150, 420, 0.08], [800, 900, 360, 0.06]]) {
    g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(255,170,90,${a})`); g.addColorStop(1, 'rgba(255,170,90,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  c.globalCompositeOperation = 'source-over';
  // top control strip
  g = c.createLinearGradient(0, 8, 0, 116); g.addColorStop(0, '#3a4247'); g.addColorStop(1, '#1a1f22');
  ckRound(c, 24, 8, 1552, 108, 10); c.fillStyle = g; c.fill(); c.strokeStyle = '#b88a45'; c.lineWidth = 2; c.stroke();
  for (const x of [34, 1566]) for (const y of [20, 104]) ckRivet(c, x, y, 3);
  // porthole: shadow, heavy frame, rivets, then the glass is cut out
  g = c.createRadialGradient(PCX, PCY, PF - 10, PCX, PCY, PF + 60); g.addColorStop(0, 'rgba(0,0,0,.75)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g; c.beginPath(); c.arc(PCX, PCY, PF + 60, 0, TAU); c.fill();
  ckRing(c, PCX, PCY, PR, PF, STEEL, -1.0);
  ckRing(c, PCX, PCY, PF - 12, PF - 8, ['#5b4520', '#d6b36f', '#5b4520']);
  ckRing(c, PCX, PCY, PR, PR + 7, ['#1a1d1f', '#6d757a', '#121516']);
  for (let i = 0; i < 28; i++) { const a = i * TAU / 28; ckRivet(c, PCX + Math.cos(a) * (PR + 22), PCY + Math.sin(a) * (PR + 22), 4.4); }
  for (const a of [-2.6, -0.55]) { const x = PCX + Math.cos(a) * (PF + 4), y = PCY + Math.sin(a) * (PF + 4); c.fillStyle = '#2a3034'; ckRound(c, x - 16, y - 9, 32, 18, 4); c.fill(); ckRivet(c, x - 9, y, 3, false); ckRivet(c, x + 9, y, 3, false); }
  c.save(); c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.arc(PCX, PCY, PR, 0, TAU); c.fill(); c.restore();
  // the glass: dark inner lip, condensation along the rim, a few scratches and a faint reflection
  c.save(); c.beginPath(); c.arc(PCX, PCY, PR, 0, TAU); c.clip();
  g = c.createRadialGradient(PCX, PCY, PR * 0.62, PCX, PCY, PR); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.8, 'rgba(0,4,8,.25)'); g.addColorStop(1, 'rgba(0,4,8,.8)');
  c.fillStyle = g; c.fillRect(PCX - PR, PCY - PR, 2 * PR, 2 * PR);
  g = c.createRadialGradient(PCX, PCY + PR * 0.2, PR * 0.55, PCX, PCY + PR * 0.2, PR * 1.1); g.addColorStop(0, 'rgba(200,225,235,0)'); g.addColorStop(1, 'rgba(200,225,235,.13)');
  c.fillStyle = g; c.fillRect(PCX - PR, PCY - PR, 2 * PR, 2 * PR);
  rseed(78);
  for (let i = 0; i < 700; i++) {
    const a = rnd() * TAU, d = PR * (1 - Math.pow(rnd(), 2.2) * 0.55), r = 0.4 + rnd() * rnd() * 2.6;
    const x = PCX + Math.cos(a) * d, y = PCY + Math.sin(a) * d + (Math.sin(a) > 0 ? 6 : 0);
    c.fillStyle = `rgba(215,235,245,${0.04 + rnd() * 0.12})`; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    if (r > 1.6) { c.fillStyle = 'rgba(255,255,255,.2)'; c.beginPath(); c.arc(x - r * 0.3, y - r * 0.3, r * 0.3, 0, TAU); c.fill(); }
  }
  for (let i = 0; i < 16; i++) {
    const x = PCX + (rnd() - 0.5) * PR * 1.6, y = PCY + (rnd() - 0.5) * PR * 1.6, a = rnd() * PI, l = 20 + rnd() * 110;
    c.strokeStyle = `rgba(230,240,245,${0.05 + rnd() * 0.08})`; c.lineWidth = 0.5 + rnd() * 0.6;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + rnd() * 8, y + Math.sin(a) * l * 0.5 + rnd() * 8, x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
  }
  c.strokeStyle = 'rgba(255,255,255,.05)'; c.lineWidth = 26; c.beginPath(); c.arc(PCX, PCY, PR * 0.8, -2.5, -1.75); c.stroke();
  c.lineWidth = 8; c.beginPath(); c.arc(PCX, PCY, PR * 0.68, -2.45, -1.95); c.stroke();
  c.restore();
  // fuel gauge face
  {
    const [x, y, r] = FUEL; ckGauge(c, x, y, r, '#1c2224');
    const ang = (f) => (135 + f * 270) * PI / 180;
    c.lineWidth = 9; c.strokeStyle = 'rgba(200,40,30,.75)'; c.beginPath(); c.arc(x, y, r - 14, ang(0), ang(0.15)); c.stroke();
    for (let i = 0; i <= 20; i++) {
      const a = ang(i / 20), big = i % 5 === 0, r0 = r - (big ? 22 : 15);
      c.strokeStyle = '#e9e1cf'; c.lineWidth = big ? 3 : 1.4; c.beginPath(); c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); c.lineTo(x + Math.cos(a) * (r - 8), y + Math.sin(a) * (r - 8)); c.stroke();
    }
    ckTxt(c, 'E', x + Math.cos(ang(0)) * (r - 34), y + Math.sin(ang(0)) * (r - 34) - 8, 17, '#ff8a70');
    ckTxt(c, '½', x + Math.cos(ang(0.5)) * (r - 36), y + Math.sin(ang(0.5)) * (r - 36), 16, '#e9e1cf');
    ckTxt(c, 'F', x + Math.cos(ang(1)) * (r - 34), y + Math.sin(ang(1)) * (r - 34) - 8, 17, '#e9e1cf');
    ckTxt(c, '燃料', x, y - 30, 16, '#d9c9a3');
  }
  // sonar warning lamps
  ckPlate(c, 162, 386, 132, 24, '声呐警报', 14);
  for (const [x, y] of LAMPS) { ckRing(c, x, y, 21, 29, BRASS); }
  // radar bezel
  { const [x, y, r] = RADAR; ckGauge(c, x, y, r, '#04140c'); ckPlate(c, x - 78, y - r - 40, 156, 24, '声呐雷达 · 俯视', 14); }
  // compass and depth gauge
  { const [x, y, r] = COMP; ckGauge(c, x, y, r, '#1c2224'); }
  { const [x, y, r] = DGAUGE; ckGauge(c, x, y, r, '#1c2224');
    for (let i = 0; i <= 12; i++) { const a = (135 + i / 12 * 270) * PI / 180, big = i % 3 === 0; c.strokeStyle = '#e9e1cf'; c.lineWidth = big ? 2 : 1; c.beginPath(); c.moveTo(x + Math.cos(a) * (r - (big ? 11 : 7)), y + Math.sin(a) * (r - (big ? 11 : 7))); c.lineTo(x + Math.cos(a) * (r - 3), y + Math.sin(a) * (r - 3)); c.stroke(); }
    ckTxt(c, '深度 m', x, y + 18, 11, '#d9c9a3');
  }
  ckRound(c, 594, 812, 136, 52, 8); c.fillStyle = '#0c0f10'; c.fill(); c.strokeStyle = '#b88a45'; c.lineWidth = 2; c.stroke();
  // the green screen
  {
    const [x, y, w, h] = CRT;
    c.fillStyle = 'rgba(0,0,0,.5)'; ckRound(c, x - 14, y - 8, w + 28, h + 28, 18); c.fill();
    g = c.createLinearGradient(x, y - 18, x, y + h + 18); g.addColorStop(0, '#3a4146'); g.addColorStop(1, '#15191c');
    ckRound(c, x - 18, y - 18, w + 36, h + 36, 16); c.fillStyle = g; c.fill(); c.strokeStyle = '#b88a45'; c.lineWidth = 2.5; c.stroke();
    for (const [a, b] of [[x - 8, y - 8], [x + w + 8, y - 8], [x - 8, y + h + 8], [x + w + 8, y + h + 8]]) ckRivet(c, a, b, 3.5);
    g = c.createRadialGradient(x + w / 2, y + h / 2, 10, x + w / 2, y + h / 2, w * 0.75); g.addColorStop(0, '#062615'); g.addColorStop(1, '#010a05');
    ckRound(c, x, y, w, h, 12); c.fillStyle = g; c.fill();
    ckPlate(c, x + w / 2 - 80, y + h + 26, 160, 24, 'A* 航线计算机', 14);
  }
  // message plate and key legend
  ckRound(c, 1124, 628, 440, 66, 10); c.fillStyle = '#0b0e10'; c.fill(); c.strokeStyle = '#6e4b1c'; c.lineWidth = 2; c.stroke();
  const keys = [['← →', '转向 90°'], ['↑ / W', '前进一格'], ['E / Q', '上浮 / 下潜'], ['空格', '按建议走一步'], ['R / N', '重来 / 新海域'], ['1 2 3', 'h 模式'], ['[ ]', '调 w'], ['G / T', '搜索范围 / 雷达'], ['拖动', '舷窗环视'], ['滚轮', '准星距离'], ['C', '视线回正'], ['Esc', '菜单']];
  keys.forEach(([k, v], i) => {
    const x = 1132 + (i % 2) * 218, y = 722 + ((i / 2) | 0) * 27;
    ckRound(c, x, y - 11, 62, 22, 5); c.fillStyle = '#2b3236'; c.fill();
    ckTxt(c, k, x + 31, y, 13, '#e7dcc4', 'center', CKF, 700); ckTxt(c, v, x + 72, y, 14, '#a9b2b5', 'left');
  });
  // labels of the top row
  for (const t of CTL) if (t.id !== 'step') ckTxt(c, t.label, t.x, 104, 13, '#cbb98f');
  c.setTransform(1, 0, 0, 1, 0, 0);
  return s;
}

// ---------------------------------------------------------------- every frame
const ADV_TXT = { F: '前进', L: '左转', R: '右转', B: '掉头', U: '上浮', D: '下潜', '': '—' };
function ckResize() {
  ckDpr = Math.min(devicePixelRatio || 1, 2);
  const w = Math.round(innerWidth * ckDpr), h = Math.round(innerHeight * ckDpr);
  if (w === ckW && h === ckH) return;
  ckW = ckCanvas.width = w; ckH = ckCanvas.height = h;
  ckS = Math.min(w / VW, h / VH); ckX = (w - VW * ckS) / 2; ckY = (h - VH * ckS) / 2;
  ckStatic = ckBuildStatic();
}
function drawCockpit(dt) {
  ckResize(); ckT += dt;
  const c = ck, t = ckT;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, ckW, ckH); c.drawImage(ckStatic, 0, 0);
  c.setTransform(ckS, 0, 0, ckS, ckX, ckY);
  const adv = advice(), play = GM.state === 'play';
  // sonar hit: the glass flushes red
  if (AN.flash > 0) {
    c.save(); c.beginPath(); c.arc(PCX, PCY, PR, 0, TAU); c.clip();
    const g = c.createRadialGradient(PCX, PCY, PR * 0.2, PCX, PCY, PR); g.addColorStop(0, `rgba(255,20,10,${0.18 * AN.flash})`); g.addColorStop(1, `rgba(255,20,10,${0.55 * AN.flash})`);
    c.fillStyle = g; c.fillRect(PCX - PR, PCY - PR, 2 * PR, 2 * PR); c.restore();
  }
  // crosshair, and how far it reaches
  {
    const col = GM.aimHit ? 'rgba(255,140,110,.85)' : 'rgba(150,255,200,.8)';
    c.strokeStyle = col; c.lineWidth = 1.5; c.beginPath(); c.arc(PCX, PCY, 10, 0, TAU); c.stroke();
    c.beginPath(); for (const [a, b, e, f] of [[-26, 0, -14, 0], [14, 0, 26, 0], [0, -26, 0, -14], [0, 14, 0, 26]]) { c.moveTo(PCX + a, PCY + b); c.lineTo(PCX + e, PCY + f); } c.stroke();
    ckTxt(c, `准星 ${GM.aimDist} 格`, PCX + 34, PCY + 22, 12, col, 'left');
  }
  // where the next step of the route is when it is not straight ahead
  if (play && adv && adv !== 'F') {
    const p = 0.6 + 0.4 * Math.sin(t * 6), pos = { L: [PCX - PR + 44, PCY, PI], R: [PCX + PR - 44, PCY, 0], B: [PCX, PCY + PR - 44, PI / 2], U: [PCX, PCY - PR + 44, -PI / 2], D: [PCX, PCY + PR - 44, PI / 2] }[adv];
    c.save(); c.translate(pos[0], pos[1]); c.rotate(pos[2]);
    c.shadowColor = '#ffb732'; c.shadowBlur = 18; c.fillStyle = `rgba(255,196,70,${p})`;
    c.beginPath(); c.moveTo(22, 0); c.lineTo(-10, -20); c.lineTo(-4, 0); c.lineTo(-10, 20); c.closePath(); c.fill();
    if (adv === 'B') { c.beginPath(); c.moveTo(4, 0); c.lineTo(-28, -20); c.lineTo(-22, 0); c.lineTo(-28, 20); c.closePath(); c.fill(); }
    c.restore();
    const tx = { L: [pos[0] + 34, pos[1] + 34], R: [pos[0] - 34, pos[1] + 34], B: [pos[0], pos[1] - 38], U: [pos[0], pos[1] + 36], D: [pos[0], pos[1] - 38] }[adv];
    ckTxt(c, adv === 'B' ? '航线在身后' : ADV_TXT[adv], tx[0], tx[1], 15, `rgba(255,210,120,${p})`, 'center', CKF, 700);
  }
  // fuel needle and readout
  {
    const [x, y, r] = FUEL, f = GM.fuelMax ? GM.fuel / GM.fuelMax : 0, a = (135 + f * 270) * PI / 180 + Math.sin(t * 13) * 0.004;
    ckNeedle(c, x, y, r - 20, a, f < 0.15 ? '#ff5d43' : '#ffb347'); ckGloss(c, x, y, r);
    ckRound(c, x - 48, y + 50, 96, 26, 4); c.fillStyle = '#071209'; c.fill();
    ckTxt(c, `${fmt(GM.fuel)} / ${GM.fuelMax}`, x, y + 63, 16, f < 0.15 ? '#ff6b50' : '#8dffb0', 'center', CKM, 700);
  }
  // warning lamps: one per sonar hit
  LAMPS.forEach(([x, y], i) => {
    const on = GM.hits > i, blink = on && AN.flash > 0 ? 0.5 + 0.5 * Math.sin(t * 30) : 1;
    const g = c.createRadialGradient(x - 5, y - 6, 2, x, y, 21);
    if (on) { g.addColorStop(0, '#fff0e0'); g.addColorStop(0.35, `rgba(255,60,40,${blink})`); g.addColorStop(1, '#5a0805'); }
    else { g.addColorStop(0, '#6b2a25'); g.addColorStop(0.4, '#3a0d0a'); g.addColorStop(1, '#170403'); }
    c.fillStyle = g; c.beginPath(); c.arc(x, y, 21, 0, TAU); c.fill();
    if (on) { c.save(); c.globalCompositeOperation = 'lighter'; const h = c.createRadialGradient(x, y, 10, x, y, 60); h.addColorStop(0, `rgba(255,40,20,${0.35 * blink})`); h.addColorStop(1, 'rgba(255,40,20,0)'); c.fillStyle = h; c.fillRect(x - 60, y - 60, 120, 120); c.restore(); }
    ckGloss(c, x, y, 21);
  });
  ckTxt(c, `${GM.hits} / 3`, 228, 474, 14, GM.hits ? '#ff8a70' : '#a9b2b5');
  drawRadar(c, t);
  // compass: the bezel turns with the heading; the needle shows the advised next step
  {
    const [x, y, r] = COMP, hd = -gYaw;
    ['北', '东', '南', '西'].forEach((s, i) => { const a = hd + i * PI / 2 - PI / 2; ckTxt(c, s, x + Math.cos(a) * (r - 13), y + Math.sin(a) * (r - 13), 13, i ? '#e9e1cf' : '#ff8a70', 'center', CKF, 700); });
    for (let i = 0; i < 16; i++) { if (i % 4 === 0) continue; const a = hd + i * PI / 8 - PI / 2; c.strokeStyle = '#8f8a7c'; c.lineWidth = 1; c.beginPath(); c.moveTo(x + Math.cos(a) * (r - 6), y + Math.sin(a) * (r - 6)); c.lineTo(x + Math.cos(a) * (r - 1), y + Math.sin(a) * (r - 1)); c.stroke(); }
    const target = { F: -PI / 2, R: 0, B: PI / 2, L: PI, U: -PI / 2, D: -PI / 2 }[adv] ?? -PI / 2 + Math.sin(t * 0.8) * 0.4;
    ckCompA += ((((target - ckCompA) % TAU) + 3 * PI) % TAU - PI) * Math.min(1, dt * 6);
    ckNeedle(c, x, y, r - 22, ckCompA + Math.sin(t * 9) * 0.01, adv === 'U' || adv === 'D' ? 'rgba(255,179,71,.35)' : '#ffb347', 3.5);
    ckGloss(c, x, y, r);
    ckTxt(c, '建议下一步', 662, 826, 12, '#a9b2b5');
    ckTxt(c, ADV_TXT[adv], 662, 848, 20, adv ? '#ffc35a' : '#6b7377', 'center', CKF, 800);
  }
  // depth gauge, with lamps for up / down advice
  {
    const [x, y, r] = DGAUGE, d = -gY, a = (135 + Math.min(d / 60, 1) * 270) * PI / 180;
    ckNeedle(c, x, y, r - 10, a, '#e9e1cf', 2.2); ckTxt(c, d.toFixed(0), x, y + 30, 11, '#ffcf80', 'center', CKM, 700); ckGloss(c, x, y, r);
    for (const [s, yy, on] of [['▲ 上浮', 818, adv === 'U'], ['▼ 下潜', 866, adv === 'D']]) {
      const p = on ? 0.6 + 0.4 * Math.sin(t * 6) : 0;
      c.fillStyle = on ? `rgba(255,190,70,${p})` : '#2a2416'; c.beginPath(); c.arc(992, yy, 7, 0, TAU); c.fill();
      ckTxt(c, s, 1004, yy, 13, on ? '#ffd27a' : '#6b6658', 'left');
    }
  }
  drawCRT(c, t);
  // message line
  if (GM.msg) {
    const bad = GM.msgBad && GM.msgT < 1.2 ? 0.55 + 0.45 * Math.sin(GM.msgT * 18) : 1, a = Math.max(0.45, 1 - GM.msgT / 10);
    ckTxt(c, '通讯', 1146, 646, 12, '#8b7a55', 'left');
    c.save(); c.globalAlpha = a * bad; wrapText(c, GM.msg, 1146, 668, 404, 16, GM.msgBad ? '#ff8a70' : '#e7dcc4'); c.restore();
  }
  drawControls(c, t);
  // the end of a run
  if (GM.state !== 'play') {
    const win = GM.state === 'win';
    c.fillStyle = 'rgba(2,8,10,.72)'; ckRound(c, PCX - 210, PCY - 92, 420, 184, 14); c.fill();
    c.strokeStyle = win ? '#ffc35a' : '#ff5d43'; c.lineWidth = 2; c.stroke();
    ckTxt(c, win ? '货物送达！' : '任务失败', PCX, PCY - 52, 34, win ? '#ffd27a' : '#ff7a5c', 'center', CKF, 800);
    ckTxt(c, win ? `${GM.steps} 步 · 花费代价 ${fmt(GM.spent)} · 被照到 ${GM.hits} 次` : GM.why, PCX, PCY - 4, 17, '#e7dcc4');
    if (win) ckTxt(c, `剩余燃料 ${fmt(GM.fuel)} / ${GM.fuelMax}`, PCX, PCY + 24, 15, '#a9b2b5');
    ckTxt(c, 'R 重来 · N 生成新海域', PCX, PCY + 60, 16, '#8dffb0');
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
}
let ckCompA = -PI / 2;
function wrapText(c, s, x, y, w, size, col) {
  c.font = `600 ${size}px ${CKF}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = col;
  let line = '', yy = y;
  for (const ch of s) { if (c.measureText(line + ch).width > w) { c.fillText(line, x, yy); line = ch; yy += size + 4; } else line += ch; }
  c.fillText(line, x, yy);
}

// the A* computer's green screen
function drawCRT(c, t) {
  const [x, y, w, h] = CRT, X = x + 20, V = x + w - 20;
  c.save(); ckRound(c, x, y, w, h, 12); c.clip();
  const G1 = '#7dffa8', G2 = '#52c983', RED = '#ff6b50', AMB = '#ffc35a';
  c.shadowColor = 'rgba(60,255,140,.45)'; c.shadowBlur = 3;
  let ly = y + 24; const LH = 23;
  const row = (k, v, col = G1, vcol) => { ckTxt(c, k, X, ly, 16, col, 'left', CKM, 600); if (v !== undefined) ckTxt(c, v, V, ly, 16, vcol || col, 'right', CKM, 700); ly += LH; };
  const rule = () => { c.fillStyle = G2; c.fillRect(X, ly - 10, w - 40, 1); ly += 6; };
  row('A* 航线计算机', `第 ${GM.seed} 号海域`, G1, G2);
  rule();
  row('h 模式', `${HMODE_NAME[GM.hm]}（${HMODE_DESC[GM.hm]}）`);
  row('躲声呐权重 w', String(GM.w));
  rule();
  const hs = hStar[GM.pos], hc = hOf(GM.pos);
  if (GM.state === 'win') row('已到达交货点', '');
  else if (!GM.planned) row('找不到通往交货点的航线', '', RED);
  else {
    const sub = GM.pCost > hs + 1e-6;
    row('到交货点最低代价', fmt(GM.pCost), sub ? AMB : G1);
    row('  其中 燃料', fmt(GM.pFuel));
    row('  其中 进入声呐格数', `${GM.pSonar}  (×w = ${fmt(GM.pSonar * GM.w)})`);
    if (sub) row('  ⚠ 不是最优：比真实最低多', fmt(GM.pCost - hs), AMB);
  }
  const over = hc > hs + 1e-6;
  row('当前位置 h', over ? `${fmt(hc)}  高估了！` : fmt(hc), over ? RED : G1);
  row('真实最低代价 h*', fmt(hs), G2);
  row('本次展开节点数', String(GM.pExp));
  rule();
  const a = GM.aimCell;
  if (a < 0) row('准星：作业海域外', '', G2);
  else {
    row(`准星 ▸ ${TERR_NAME[gTerr[a]]}`, `距离 ${manh(GM.pos, a)} 格`);
    if (gPass[a]) {
      row('  洋流', gCur[a] >= 0 ? DIR_NAME[gCur[a]] : '无', gCur[a] >= 0 ? G1 : G2);
      row('  声呐覆盖', gSon[a] ? '是（进入算被照到）' : '否', gSon[a] ? RED : G2);
      const seen = sStamp[a] === sGen && sG[a] < Infinity, ha = hOf(a), hsa = hStar[a], ov = ha > hsa + 1e-6;
      row('  g / h / f', `${seen ? fmt(sG[a]) : '—'} / ${fmt(ha)} / ${seen ? fmt(sG[a] + ha) : '—'}`);
      row('  真实 h*', ov ? `${fmt(hsa)}  h 高估了！` : fmt(hsa), ov ? RED : G2);
    } else row('  无法通行', '', G2);
  }
  // scanlines and flicker
  c.shadowBlur = 0;
  c.fillStyle = 'rgba(0,0,0,.18)'; for (let yy = y; yy < y + h; yy += 3) c.fillRect(x, yy, w, 1);
  const sy = y + ((t * 60) % (h + 80)) - 40, g = c.createLinearGradient(0, sy - 40, 0, sy + 40);
  g.addColorStop(0, 'rgba(120,255,170,0)'); g.addColorStop(0.5, 'rgba(120,255,170,.045)'); g.addColorStop(1, 'rgba(120,255,170,0)');
  c.fillStyle = g; c.fillRect(x, sy - 40, w, 80);
  c.restore();
  ckGlossRect(c, x, y, w, h);
}
function ckGlossRect(c, x, y, w, h) {
  const g = c.createLinearGradient(x, y, x + w * 0.6, y + h); g.addColorStop(0, 'rgba(255,255,255,.07)'); g.addColorStop(0.4, 'rgba(255,255,255,0)');
  c.fillStyle = g; ckRound(c, x, y, w, h, 12); c.fill();
}

// the top-down sonar scope: heading up, the submarine's layer, ±6 cells
function drawRadar(c, t) {
  const [X, Y, R] = RADAR;
  c.save(); c.beginPath(); c.arc(X, Y, R, 0, TAU); c.clip();
  if (!GM.showRadar) { ckTxt(c, '雷达关闭', X, Y, 18, '#1f5c3a'); ckTxt(c, '（T 或上方开关）', X, Y + 24, 12, '#1f5c3a'); c.restore(); ckGloss(c, X, Y, R); return; }
  const S = R / 6.8, h = GM.head, fx = [0, 1, 0, -1][h], fz = [-1, 0, 1, 0][h], rx = -fz, rz = fx;
  const px = gx(GM.pos), py = gy(GM.pos), pz = gz(GM.pos);
  // sub-cell motion while moving, so the scope glides with the submarine
  const ox = (gX - cwx(GM.pos)) / GS, oz = (gZ - cwz(GM.pos)) / GS, ya = ((gYaw - h * PI / 2 + PI) % TAU + TAU) % TAU - PI;
  c.translate(X, Y); c.rotate(-ya);
  const P = (dx, dz) => [(dx * rx + dz * rz) * S, -(dx * fx + dz * fz) * S];
  c.strokeStyle = 'rgba(60,200,120,.12)'; c.lineWidth = 1;
  for (let i = -7; i <= 7; i++) { c.beginPath(); c.moveTo((i - 0.5) * S, -R); c.lineTo((i - 0.5) * S, R); c.moveTo(-R, (i - 0.5) * S); c.lineTo(R, (i - 0.5) * S); c.stroke(); }
  for (let dz = -7; dz <= 7; dz++) for (let dx = -7; dx <= 7; dx++) {
    const x = px + dx, z = pz + dz; if (!gin(x, py, z)) continue;
    const cc = gid(x, py, z), [sx, sy] = P(dx - ox, dz - oz);
    if (!gPass[cc]) { c.fillStyle = gTerr[cc] === 3 ? 'rgba(200,150,80,.45)' : 'rgba(70,190,110,.42)'; c.fillRect(sx - S / 2 + 1, sy - S / 2 + 1, S - 2, S - 2); continue; }
    if (gSon[cc]) { c.fillStyle = 'rgba(255,50,40,.22)'; c.fillRect(sx - S / 2, sy - S / 2, S, S); }
    if (gTerr[cc] === 1) { c.fillStyle = 'rgba(110,230,120,.5)'; for (let k = 0; k < 3; k++) c.fillRect(sx - 5 + k * 4, sy - 3 + (k & 1) * 5, 1.6, 1.6); }
    const cu = gCur[cc];
    if (cu >= 0) {
      c.strokeStyle = 'rgba(120,220,255,.55)'; c.lineWidth = 1.2;
      if (cu === 2 || cu === 3) { c.beginPath(); c.arc(sx, sy, 3.5, 0, TAU); c.stroke(); if (cu === 2) { c.fillStyle = 'rgba(120,220,255,.7)'; c.beginPath(); c.arc(sx, sy, 1.2, 0, TAU); c.fill(); } }
      else { const [ax, ay] = P(GDX[cu], GDZ[cu]), l = Math.hypot(ax, ay), ux = ax / l, uy = ay / l; c.beginPath(); c.moveTo(sx - ux * 5, sy - uy * 5); c.lineTo(sx + ux * 5, sy + uy * 5); c.lineTo(sx + ux * 2 - uy * 3, sy + uy * 2 + ux * 3); c.moveTo(sx + ux * 5, sy + uy * 5); c.lineTo(sx + ux * 2 + uy * 3, sy + uy * 2 - ux * 3); c.stroke(); }
    }
  }
  // sonar stations
  for (const s of GM.stations) {
    const [sx, sy] = P(gx(s.c) - px - ox, gz(s.c) - pz - oz), rr = s.r * S * (0.3 + 0.7 * ((t / 3.4 + (s.c % 7) / 7) % 1));
    c.strokeStyle = 'rgba(255,70,50,.5)'; c.lineWidth = 1.5; c.beginPath(); c.arc(sx, sy, rr, 0, TAU); c.stroke();
    c.fillStyle = '#ff4a35'; c.beginPath(); c.arc(sx, sy, 4, 0, TAU); c.fill();
  }
  // the route: on this layer bright, above / below dimmer and marked
  const Pth = GM.path;
  if (GM.state === 'play') for (let i = 1; i < Pth.length; i++) {
    const cc = Pth[i], dy = gy(cc) - py, [sx, sy] = P(gx(cc) - px - ox, gz(cc) - pz - oz);
    if (Math.abs(sx) > R || Math.abs(sy) > R) continue;
    c.fillStyle = dy ? 'rgba(255,190,70,.45)' : '#ffc35a'; c.beginPath(); c.arc(sx, sy, dy ? 2.5 : 3.6, 0, TAU); c.fill();
    if (dy) ckTxt(c, dy > 0 ? '+' + dy : String(dy), sx + 6, sy - 6, 9, 'rgba(255,200,110,.8)', 'left');
  }
  // the goal (or an arrow toward it)
  {
    let [sx, sy] = P(gx(GM.goal) - px - ox, gz(GM.goal) - pz - oz); const l = Math.hypot(sx, sy), lim = R - 14;
    const pulse = 0.6 + 0.4 * Math.sin(t * 4);
    if (l > lim) { sx *= lim / l; sy *= lim / l; c.save(); c.translate(sx, sy); c.rotate(Math.atan2(sy, sx)); c.fillStyle = `rgba(90,255,210,${pulse})`; c.beginPath(); c.moveTo(9, 0); c.lineTo(-6, -6); c.lineTo(-6, 6); c.closePath(); c.fill(); c.restore(); }
    else { c.strokeStyle = `rgba(90,255,210,${pulse})`; c.lineWidth = 2; c.beginPath(); c.arc(sx, sy, 7, 0, TAU); c.stroke(); c.fillStyle = '#5affd2'; c.beginPath(); c.arc(sx, sy, 2.5, 0, TAU); c.fill(); }
  }
  // sweep
  const sa = (t * 1.6) % TAU, g = c.createConicGradient ? c.createConicGradient(sa - 1.2, 0, 0) : null;
  if (g) { g.addColorStop(0, 'rgba(60,255,140,0)'); g.addColorStop(1.2 / TAU, 'rgba(60,255,140,.22)'); g.addColorStop(1.2 / TAU + 0.001, 'rgba(60,255,140,0)'); g.addColorStop(1, 'rgba(60,255,140,0)'); c.fillStyle = g; c.fillRect(-R, -R, 2 * R, 2 * R); }
  c.restore();
  // the submarine at the centre (always pointing up)
  c.fillStyle = '#c8ffe0'; c.beginPath(); c.moveTo(X, Y - 9); c.lineTo(X - 6, Y + 7); c.lineTo(X + 6, Y + 7); c.closePath(); c.fill();
  ckTxt(c, `第 ${py + 1} 层 / 共 ${GNY} 层`, X, Y + R - 20, 11, '#3fae6a');
  ckGloss(c, X, Y, R);
}

// the top row: knob for w, switch for the h mode, toggles, the step button, levers, sound and menu
function drawControls(c, t) {
  for (const k of CTL) {
    const hov = ckHover === k.id, { x, y } = k;
    if (k.id === 'w' || k.id === 'hm') {
      const n = k.id === 'w' ? 9 : 3, v = k.id === 'w' ? GM.w : GM.hm;
      const ang = (i) => k.id === 'w' ? (-225 + i / 8 * 270) * PI / 180 : [-150, -90, -30][i] * PI / 180;
      for (let i = 0; i < n; i++) {
        const a = ang(i), on = i === v;
        if (k.id === 'w') ckTxt(c, String(i), x + Math.cos(a) * (k.r + 13), y + Math.sin(a) * (k.r + 13), 11, on ? '#ffc35a' : '#8f8a7c', 'center', CKM, 700);
        else ckTxt(c, HMODE_NAME[i], x + Math.cos(a) * (k.r + 22), y + Math.sin(a) * (k.r + 13) + 2, 12, on ? '#ffc35a' : '#8f8a7c', 'center', CKF, 700);
      }
      c.fillStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.arc(x + 2, y + 4, k.r, 0, TAU); c.fill();
      const g = c.createRadialGradient(x - 8, y - 10, 2, x, y, k.r); g.addColorStop(0, hov ? '#fff3cf' : '#e9cf94'); g.addColorStop(0.5, '#a77c3c'); g.addColorStop(1, '#4b3313');
      c.fillStyle = g; c.beginPath(); c.arc(x, y, k.r - 6, 0, TAU); c.fill();
      for (let i = 0; i < 18; i++) { const a = i * TAU / 18; c.strokeStyle = 'rgba(40,25,5,.45)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x + Math.cos(a) * (k.r - 9), y + Math.sin(a) * (k.r - 9)); c.lineTo(x + Math.cos(a) * (k.r - 6), y + Math.sin(a) * (k.r - 6)); c.stroke(); }
      const a = ang(v); c.strokeStyle = '#2b1c07'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5); c.lineTo(x + Math.cos(a) * (k.r - 11), y + Math.sin(a) * (k.r - 11)); c.stroke(); c.lineCap = 'butt';
      if (k.id === 'w') { ckTxt(c, '−', x - k.r - 22, y + 18, 18, hov ? '#ffc35a' : '#6b6658'); ckTxt(c, '+', x + k.r + 22, y + 18, 18, hov ? '#ffc35a' : '#6b6658'); }
    } else if (k.id === 'search' || k.id === 'radar' || k.id === 'mute') {
      const on = k.id === 'search' ? GM.showSearch : k.id === 'radar' ? GM.showRadar : !muted;
      ckRound(c, x - 16, y - 30, 32, 60, 7); c.fillStyle = '#121618'; c.fill(); c.strokeStyle = hov ? '#ffc35a' : '#6e4b1c'; c.lineWidth = 2; c.stroke();
      ckRivet(c, x, y, 7, false);
      const ty = on ? y - 22 : y + 22; c.strokeStyle = '#c9d0d4'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); c.lineTo(x, ty); c.stroke(); c.lineCap = 'butt';
      ckRivet(c, x, ty, 6, false);
      c.fillStyle = on ? '#5affa0' : '#1d2b22'; c.beginPath(); c.arc(x + 28, y - 18, 4.5, 0, TAU); c.fill();
      if (on) { c.fillStyle = 'rgba(90,255,160,.25)'; c.beginPath(); c.arc(x + 28, y - 18, 10, 0, TAU); c.fill(); }
      ckTxt(c, on ? '开' : '关', x + 28, y + 2, 12, on ? '#8dffb0' : '#6b6658');
    } else if (k.id === 'step') {
      const ok = GM.state === 'play' && !!advice(), p = ok ? 0.75 + 0.25 * Math.sin(t * 3) : 0.3;
      const g = c.createLinearGradient(0, y - 30, 0, y + 30); g.addColorStop(0, `rgba(255,${hov ? 215 : 190},90,${p})`); g.addColorStop(1, `rgba(170,95,20,${p})`);
      ckRound(c, x - 100, y - 30, 200, 60, 12); c.fillStyle = '#121618'; c.fill();
      ckRound(c, x - 94, y - 25, 188, 50, 10); c.fillStyle = g; c.fill(); c.strokeStyle = '#2b1c07'; c.lineWidth = 2; c.stroke();
      if (ok) { c.save(); c.shadowColor = '#ffb732'; c.shadowBlur = 20; c.strokeStyle = 'rgba(255,200,100,.5)'; c.stroke(); c.restore(); }
      ckTxt(c, '按建议走一步', x, y - 4, 19, '#2b1c07', 'center', CKF, 800); ckTxt(c, '空格', x, y + 15, 11, 'rgba(43,28,7,.75)');
    } else if (k.id === 'r' || k.id === 'n') {
      const pull = k.id === 'r' ? ckPull.r : ckPull.n, dy = Math.sin(Math.min(pull, 1) * PI) * 22;
      ckRound(c, x - 8, y - 32, 16, 64, 6); c.fillStyle = '#0c0f10'; c.fill();
      c.strokeStyle = '#8d969c'; c.lineWidth = 6; c.beginPath(); c.moveTo(x, y + 20); c.lineTo(x, y - 22 + dy); c.stroke();
      ckRound(c, x - 22, y - 32 + dy, 44, 14, 6); c.fillStyle = k.id === 'r' ? (hov ? '#ff7a5c' : '#c2402a') : (hov ? '#5ad7ff' : '#2a86b8'); c.fill();
      ckTxt(c, k.id === 'r' ? 'R' : 'N', x + 30, y + 14, 12, '#8f8a7c', 'left', CKM, 700);
    } else if (k.id === 'menu') {
      ckRound(c, x - 34, y - 22, 68, 44, 8); c.fillStyle = hov ? '#3a4247' : '#22282c'; c.fill(); c.strokeStyle = '#b88a45'; c.lineWidth = 2; c.stroke();
      ckTxt(c, '≡ Esc', x, y, 15, '#e7dcc4', 'center', CKF, 700);
    }
  }
  ckPull.r = Math.max(0, ckPull.r - 0.04); ckPull.n = Math.max(0, ckPull.n - 0.04);
}

// ---------------------------------------------------------------- mouse
function cockpitInput() {
  const toBoard = (e) => [(e.clientX * ckDpr - ckX) / ckS, (e.clientY * ckDpr - ckY) / ckS];
  const hit = (x, y) => { for (const k of CTL) { const [a, b, w, h] = ctlRect(k); if (x >= a && x <= a + w && y >= b && y <= b + h) return k; } return null; };
  const inGlass = (x, y) => Math.hypot(x - PCX, y - PCY) < PR;
  ckCanvas.addEventListener('mousedown', (e) => {
    sound(); const [x, y] = toBoard(e), k = hit(x, y);
    if (k) {
      sfx('click');
      if (k.id === 'w') setW(GM.w + (x < k.x ? -1 : 1));
      else if (k.id === 'hm') { const a = Math.atan2(y - k.y, x - k.x) * 180 / PI; setHM(y < k.y - 4 ? (a < -120 ? 0 : a > -60 ? 2 : 1) : GM.hm + 1); }
      else if (k.id === 'search') { GM.showSearch = !GM.showSearch; gDirty |= 1; }
      else if (k.id === 'radar') GM.showRadar = !GM.showRadar;
      else if (k.id === 'step') autoStep();
      else if (k.id === 'r') { ckPull.r = 1.6; restart(); }
      else if (k.id === 'n') { ckPull.n = 1.6; newSea(GM.seed + 1); }
      else if (k.id === 'mute') mute();
      else if (k.id === 'menu') ui(true);
      return;
    }
    if (inGlass(x, y)) { ckDrag = [e.clientX, e.clientY]; ckCanvas.style.cursor = 'grabbing'; }
  });
  addEventListener('mousemove', (e) => {
    if (ckDrag) {
      lookYaw = clamp(lookYaw - (e.clientX - ckDrag[0]) * 0.004, -1.2, 1.2); lookPit = clamp(lookPit + (e.clientY - ckDrag[1]) * 0.004, -0.85, 0.85);
      ckDrag[0] = e.clientX; ckDrag[1] = e.clientY; return;
    }
    const [x, y] = toBoard(e), k = hit(x, y); ckHover = k ? k.id : null;
    ckCanvas.style.cursor = k ? 'pointer' : inGlass(x, y) ? 'grab' : 'default';
  });
  addEventListener('mouseup', () => { if (ckDrag) { ckDrag = null; ckCanvas.style.cursor = 'grab'; } });
  ckCanvas.addEventListener('dblclick', () => { lookYaw = lookPit = 0; });
  ckCanvas.addEventListener('wheel', (e) => {
    e.preventDefault(); const [x, y] = toBoard(e), k = hit(x, y), s = e.deltaY > 0 ? -1 : 1;
    if (k && k.id === 'w') setW(GM.w + s);
    else if (k && k.id === 'hm') setHM(GM.hm + s);
    else { GM.aimDist = clamp(GM.aimDist + s, 1, 14); }
  }, { passive: false });
}
