'use strict';
// Little Metropolis 3D: a WebGL renderer (three.js) with the same interface as the 2D Renderer.
// The simulation, the tools, the menus and the saved games are shared with the 2D version.
const LV = 0.3;        // height of one terrain level (tiles; a bit higher than true scale, so hills are easy to see)
const ZPX = 1 / 39;    // sprite pixels (heights) -> tiles
const RPX = 1 / 45.3;  // sprite pixels (radius, width) -> tiles
const CHUNK = 32;      // terrain chunk size in tiles
const TPX = 32;        // ground texture pixels per tile
const WATER_Y = -0.05;

// ---------- small helpers ----------
const col3 = (() => {
  const cache = new Map();
  return str => {
    let c = cache.get(str);
    if (c) return c;
    let a = 1, color;
    if (typeof str !== 'string') { color = new THREE.Color('#9e9e9e'); }
    else if (str.startsWith('rgba')) { const m = str.match(/[\d.]+/g); color = new THREE.Color(`rgb(${m[0]},${m[1]},${m[2]})`); a = +m[3]; }
    else { try { color = new THREE.Color(str); } catch (e) { color = new THREE.Color('#9e9e9e'); } }
    c = { c: color, a };
    cache.set(str, c);
    return c;
  };
})();
const hashI = i => ((i * 2654435761) >>> 0) / 4294967296;

// Collects triangles with normals, colors (and uvs) and turns them into a BufferGeometry.
class GeoBuilder {
  constructor(uv = false) { this.p = []; this.n = []; this.c = []; this.u = uv ? [] : null; }
  get empty() { return this.p.length === 0; }
  tri(a, b, c, n, color, ua, ub, uc) {
    this.p.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) { this.n.push(n[0], n[1], n[2]); this.c.push(color.r, color.g, color.b); }
    if (this.u) this.u.push(...(ua || [0, 0]), ...(ub || [0, 0]), ...(uc || [0, 0]));
  }
  // convex polygon (array of [x,y,z]); normal from Newell's method, optionally pointed away from 'center'
  poly(pts, color, center, uvs) {
    if (pts.length < 3) return;
    let nx = 0, ny = 0, nz = 0;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    let flip = false;
    if (center) {
      let fx = 0, fy = 0, fz = 0;
      for (const p of pts) { fx += p[0]; fy += p[1]; fz += p[2]; }
      fx /= pts.length; fy /= pts.length; fz /= pts.length;
      if (nx * (fx - center[0]) + ny * (fy - center[1]) + nz * (fz - center[2]) < 0) flip = true;
    } else if (ny < -0.2) flip = true;
    if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    const n = [nx, ny, nz];
    for (let k = 1; k < pts.length - 1; k++) {
      if (flip) this.tri(pts[0], pts[k + 1], pts[k], n, color, uvs && uvs[0], uvs && uvs[k + 1], uvs && uvs[k]);
      else this.tri(pts[0], pts[k], pts[k + 1], n, color, uvs && uvs[0], uvs && uvs[k], uvs && uvs[k + 1]);
    }
  }
  box(x0, y0, z0, x1, y1, z1, color) {
    const P = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
    const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    for (const f of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]]) this.poly(f.map(k => P[k]), color, c);
  }
  // a thin beam between two points
  beam(a, b, th, color) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
    if (l < 1e-6) return;
    const dir = d.map(v => v / l);
    let s = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let s1 = cross(dir, s); const l1 = Math.hypot(...s1); s1 = s1.map(v => v / l1 * th / 2);
    let s2 = cross(dir, s1); const l2 = Math.hypot(...s2); s2 = s2.map(v => v / l2 * th / 2);
    const P = [];
    for (const e of [a, b]) for (const [i, j] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) P.push([e[0] + s1[0] * i + s2[0] * j, e[1] + s1[1] * i + s2[1] * j, e[2] + s1[2] * i + s2[2] * j]);
    const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    for (const f of [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [0, 1, 2, 3], [4, 5, 6, 7]]) this.poly(f.map(k => P[k]), color, c);
  }
  // upright surface of revolution: prof = [[radius, y], ...] from bottom to top
  lathe(cx, cz, prof, color, seg = 14, cap = true) {
    for (let k = 0; k < seg; k++) {
      const a0 = k / seg * Math.PI * 2, a1 = (k + 1) / seg * Math.PI * 2;
      for (let j = 0; j < prof.length - 1; j++) {
        const [r0, y0] = prof[j], [r1, y1] = prof[j + 1];
        const p = (r, y, a) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
        this.poly([p(r0, y0, a0), p(r0, y0, a1), p(r1, y1, a1), p(r1, y1, a0)].filter((q, i, arr) => i === 0 || Math.hypot(q[0] - arr[i - 1][0], q[1] - arr[i - 1][1], q[2] - arr[i - 1][2]) > 1e-7), color, [cx, (y0 + y1) / 2, cz]);
      }
    }
    if (cap) { const [r, y] = prof[prof.length - 1]; if (r > 1e-4) { const pts = []; for (let k = 0; k < seg; k++) { const a = k / seg * Math.PI * 2; pts.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]); } this.poly(pts, color, [cx, y - 1, cz]); } }
  }
  sphere(cx, cy, cz, r, color, flat = 0.5) {
    const prof = []; for (let k = 0; k <= 6; k++) { const a = -Math.PI / 2 + k / 6 * Math.PI; prof.push([Math.cos(a) * r, cy + Math.sin(a) * r]); }
    this.lathe(cx, cz, prof, color, 9, false); void flat;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.u) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.computeBoundingSphere();
    return g;
  }
}

// ---------- text signs: all texts share one texture atlas ----------
const SignAtlas = {
  W: 1024, cellW: 256, cellH: 32, cells: new Map(), next: 0,
  init() {
    if (this.canvas) return;
    this.canvas = document.createElement('canvas'); this.canvas.width = this.canvas.height = this.W;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.encoding = THREE.sRGBEncoding; this.tex.anisotropy = 4;
  },
  cell(text, color) {
    this.init();
    const key = text + '|' + color;
    let c = this.cells.get(key);
    if (c) return c;
    const per = this.W / this.cellW, k = this.next++ % ((this.W / this.cellH) * per);
    const x = (k % per) * this.cellW, y = Math.floor(k / per) * this.cellH, g = this.ctx;
    g.clearRect(x, y, this.cellW, this.cellH);
    g.font = 'bold 26px sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
    const tw = Math.min(this.cellW - 6, g.measureText(text).width);
    g.fillStyle = typeof color === 'string' && !color.startsWith('rgba') ? color : '#ffffff';
    g.fillText(text, x + this.cellW / 2, y + this.cellH / 2 + 1, this.cellW - 6);
    this.tex.needsUpdate = true;
    c = { u0: x / this.W, u1: (x + this.cellW) / this.W, v0: 1 - (y + this.cellH) / this.W, v1: 1 - y / this.W, aspect: tw / this.cellH, fill: tw / this.cellW };
    this.cells.set(key, c);
    return c;
  },
};

// Parts that the 2D version paints directly on the screen get their own 3D shapes here.
const Zh = px => px * ZPX, Rr = px => px * RPX, C3 = c => col3(c).c;
function disc(B, cx, cz, y, r, color, seg = 18) { const pts = []; for (let k = 0; k < seg; k++) { const a = k / seg * Math.PI * 2; pts.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]); } B.poly(pts, C3(color), [cx, y - 1, cz]); }
function flag(B, x, z, y0, y1, color, len = 0.2) { const pts = [[x, y1, z], [x, y0, z], [x + len, (y0 + y1) / 2, z]]; B.poly(pts, C3(color)); B.poly(pts.slice().reverse(), C3(color)); }
function curveBeams(B, a, c, b, th, color, n = 8) {
  let prev = a;
  for (let k = 1; k <= n; k++) { const t = k / n, p = [0, 1, 2].map(j => (1 - t) * (1 - t) * a[j] + 2 * (1 - t) * t * c[j] + t * t * b[j]); B.beam(prev, p, th, C3(color)); prev = p; }
}
const EXTRA3D = {
  wind: B => B.lathe(0.5, 0.5, [[0.045, 0], [0.022, Zh(51)]], C3('#f2f2f2'), 10, true),
  wtower: B => B.lathe(0.5, 0.5, [[Rr(11), Zh(45)], [0, Zh(54)]], C3('#64b5f6'), 14, false),
  police: B => flag(B, 1.85, 0.3, Zh(33), Zh(40), '#1e5bb8'),
  school: B => flag(B, 1.7, 1.7, Zh(27), Zh(34), '#e53935'),
  park: B => disc(B, 0.5, 0.5, Zh(3) + 0.004, Rr(4.5), '#4fc3f7'),
  fountain: B => { disc(B, 0.5, 0.5, Zh(4) + 0.004, Rr(11), '#4fc3f7'); B.lathe(0.5, 0.5, [[Rr(6), Zh(5)], [Rr(2.5), Zh(15)], [0, Zh(19)]], C3('#d6f1ff'), 12, false); },
  cityhall: B => { const y = Zh(34), r = Rr(13), prof = []; for (let k = 0; k <= 5; k++) { const a = k / 5 * Math.PI / 2; prof.push([Math.cos(a) * r, y + Math.sin(a) * r]); } B.lathe(1.0, 0.88, prof, C3('#2e7d32'), 14, false); B.beam([1.0, y + r, 0.88], [1.0, y + r + 0.3, 0.88], 0.015, C3('#9e9e9e')); flag(B, 1.0, 0.88, y + r + 0.18, y + r + 0.3, '#e53935', 0.16); },
  stadium: B => {
    const cx = 1.5, cz = 1.5, R = 1.0, top = Zh(18), seg = 32, grey = C3('#9e9e9e'), rim = C3('#bdbdbd'), seat = C3('#1565c0');
    B.lathe(cx, cz, [[R, 0], [R, top]], grey, seg, false);
    for (let k = 0; k < seg; k++) {
      const a0 = k / seg * Math.PI * 2, a1 = (k + 1) / seg * Math.PI * 2, P = (r, y, a) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
      B.poly([P(R, top, a0), P(R, top, a1), P(R * 0.88, top, a1), P(R * 0.88, top, a0)], rim, [cx, top - 1, cz]);
      const am = (a0 + a1) / 2, ref = [cx + Math.cos(am) * R * 2, -2, cz + Math.sin(am) * R * 2];
      B.poly([P(R * 0.88, top, a0), P(R * 0.88, top, a1), P(R * 0.64, Zh(3), a1), P(R * 0.64, Zh(3), a0)], k % 2 ? seat : C3('#1e88e5'), ref);
    }
    disc(B, cx, cz, Zh(2), R * 0.66, '#e0e0e0', seg); disc(B, cx, cz, Zh(2) + 0.004, R * 0.58, '#43a047', seg);
    B.beam([cx - 0.3, Zh(2) + 0.008, cz], [cx + 0.3, Zh(2) + 0.008, cz], 0.012, C3('#ffffff'));
  },
  goldtower: B => { B.beam([1, Zh(270), 1], [1, Zh(296), 1], 0.03, C3('#ffd54f')); B.sphere(1, Zh(297), 1, 0.03, C3('#ffffff')); },
  plaza: B => B.sphere(0.5, Zh(14.5), 0.5, 0.03, C3('#fff59d')),
  bigpark: B => B.lathe(1.0, 1.0, [[Rr(10), Zh(7)], [0, Zh(16)]], C3('#c62828'), 12, false),
  castle: B => { for (const [x, z] of [[0.37, 0.37], [2.63, 0.37], [0.37, 2.63], [2.63, 2.63]]) B.lathe(x, z, [[Rr(10), Zh(30)], [0, Zh(48)]], C3('#c62828'), 12, false); B.beam([1.5, Zh(54), 1.45], [1.5, Zh(68), 1.45], 0.015, C3('#5d4037')); flag(B, 1.5, 1.45, Zh(62), Zh(68), '#1e88e5', 0.18); },
  lighthouse: B => B.lathe(0.65, 0.45, [[Rr(6), Zh(67)], [0, Zh(74)]], C3('#37474f'), 10, false),
  observatory: B => { const y = Zh(16), r = Rr(14), prof = []; for (let k = 0; k <= 5; k++) { const a = k / 5 * Math.PI / 2; prof.push([Math.cos(a) * r, y + Math.sin(a) * r]); } B.lathe(1.4, 0.9, prof, C3('#e6eaec'), 14, false); B.beam([1.4, y + r * 0.6, 0.9], [1.6, y + r * 1.3, 0.8], 0.05, C3('#37474f')); },
  spacecenter: B => B.lathe(2.2, 2.25, [[Rr(8), Zh(96)], [0, Zh(118)]], C3('#fafafa'), 12, false),
  arena: B => { B.lathe(1.5, 1.5, [[Rr(56), Zh(30.5)], [Rr(44), Zh(34)], [Rr(20), Zh(36.5)], [0, Zh(37)]], C3('#dfe5e8'), 28, false); disc(B, 1.5, 1.5, Zh(37) + 0.006, Rr(16), '#ef6c00', 20); B.beam([1.5 - Rr(16), Zh(37) + 0.01, 1.5], [1.5 + Rr(16), Zh(37) + 0.01, 1.5], 0.01, C3('#3e2723')); B.beam([1.5, Zh(37) + 0.01, 1.5 - Rr(16)], [1.5, Zh(37) + 0.01, 1.5 + Rr(16)], 0.01, C3('#3e2723')); },
  balloon: B => { B.sphere(1.45, Zh(32), 0.85, Rr(15), C3('#e53935')); B.lathe(1.45, 0.85, [[Rr(15) * 0.98, Zh(30)], [Rr(15) * 0.98, Zh(34)]], C3('#fdd835'), 12, false); for (const o of [-0.05, 0.05]) B.beam([1.45 + o, Zh(4), 0.85], [1.45 + o * 3, Zh(22), 0.85], 0.006, C3('#5d4037')); },
  waterpark: B => {
    for (const [col, tx, ty, cx, cy] of [['#fdd835', 1.0, 2.2, 1.4, 0.4], ['#43a047', 1.4, 1.9, 0.1, 1.5], ['#1e88e5', 2.1, 0.8, 1.2, 1.1]]) curveBeams(B, [0.5, Zh(38), 0.5], [cx, Zh(26), cy], [tx, Zh(2), ty], 0.06, col, 10);
    for (const [x, z, c] of [[1.9, 1.5, '#e53935'], [2.6, 1.55, '#fdd835'], [0.4, 2.85, '#1e88e5'], [1.3, 2.85, '#43a047']]) { B.beam([x, 0, z], [x, Zh(9), z], 0.012, C3('#9e9e9e')); B.lathe(x, z, [[Rr(6), Zh(8)], [0, Zh(10.5)]], C3(c), 10, false); }
  },
  palace: B => { disc(B, 1.5, 2.35, Zh(3) + 0.004, Rr(7.5), '#4fc3f7'); B.lathe(1.5, 2.35, [[Rr(2), Zh(3)], [0, Zh(12)]], C3('#d6f1ff'), 8, false); },
  busstop: B => { const c = [0.87, Zh(20), 0.77]; const pts = []; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; pts.push([c[0] + Math.cos(a) * 0.06, c[1] + Math.sin(a) * 0.06, c[2]]); } B.poly(pts, C3('#fdd835')); B.poly(pts.slice().reverse(), C3('#fdd835')); },
};
// Turns the recorded primitives of a 2D building into 3D geometry (local coordinates: x, height, z).
function buildModel(rec, key) {
  const S = new GeoBuilder(), D = new GeoBuilder(), L = new GeoBuilder(), T = new GeoBuilder(true);
  const P = p => [p[0], (p[2] || 0) * ZPX, p[1]];
  const smoke = [];
  for (const q of rec.prims) {
    switch (q[0]) {
      case 'solid': {
        const faces = q[1];
        let cx = 0, cy = 0, cz = 0, n = 0;
        for (const [pts] of faces) for (const p of pts) { const w = P(p); cx += w[0]; cy += w[1]; cz += w[2]; n++; }
        const c = [cx / n, cy / n, cz / n];
        for (const [pts, colr] of faces) { const k = col3(colr); S.poly(pts.map(P), k.c, c); }
        break;
      }
      case 'poly': { const k = col3(q[2]); if (k.a < 0.3) break; D.poly(q[1].map(P), k.c); break; }
      case 'light': { const k = col3(q[2]); L.poly(q[1].map(P), k.c); break; }
      case 'line': {
        const k = col3(q[3]); if (k.a < 0.5) break;
        const a = P(q[1]), b = P(q[2]);
        if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.03) break;
        S.beam(a, b, Math.max(0.012, q[4] * RPX * 0.7), k.c);
        break;
      }
      case 'cyl': { const [, x, y, z, r, h, colr] = q; const R = r * RPX; S.lathe(x, y, [[R, z * ZPX], [R, (z + h) * ZPX]], col3(colr).c, 14); break; }
      case 'bands': {
        const [, x, y, z, r, h, n, colr] = q, k = col3(colr), R = r * RPX * 1.02;
        const dark = k.c.clone().lerp(new THREE.Color(1, 1, 1), 0.15);
        for (let j = 0; j < n; j++) { const zc = z + (j + 0.55) * h / n, hh = h / n * 0.28; D.lathe(x, y, [[R, (zc - hh) * ZPX], [R, (zc + hh) * ZPX]], dark, 14, false); }
        break;
      }
      case 'sphere': { const [, x, y, z, r, colr] = q; S.sphere(x, z * ZPX + r * RPX, y, r * RPX, col3(colr).c); break; }
      case 'tree': {
        const [, x, y, s, type, colr] = q, k = col3(colr).c;
        S.lathe(x, y, [[0.02 * s, 0], [0.016 * s, 0.16 * s]], col3('#6d4c2f').c, 6, false);
        if (type === 1) S.lathe(x, y, [[0.13 * s, 0.08 * s], [0.0, 0.46 * s]], col3(Spr.season() === 3 ? '#2f5d3a' : colr).c, 8, false);
        else if (type === 3) S.lathe(x, y, [[0.0, 0.12 * s], [0.07 * s, 0.22 * s], [0.07 * s, 0.4 * s], [0, 0.55 * s]], k, 8, false);
        else S.sphere(x, 0.28 * s, y, 0.14 * s, k);
        break;
      }
      case 'tower': { const [, x, y, r, h, colr] = q, R = r * RPX, H = h * ZPX; S.lathe(x, y, [[R, 0], [R * 0.78, H * 0.6], [R * 0.82, H * 0.85], [R * 0.86, H]], col3(colr).c, 18, false); break; }
      case 'cone': { const [, x, y, z, r, h, colr] = q; S.lathe(x, y, [[r * RPX, z * ZPX], [0, (z + h) * ZPX]], col3(colr).c, 12, false); break; }
      case 'dome': { const [, x, y, z, r, colr] = q, R = r * RPX, prof = []; for (let k = 0; k <= 5; k++) { const a = k / 5 * Math.PI / 2; prof.push([Math.cos(a) * R, z * ZPX + Math.sin(a) * R]); } S.lathe(x, y, prof, col3(colr).c, 14, false); break; }
      case 'sign': {
        const [, a, b, nrm, text, colr, size] = q;
        const cell = SignAtlas.cell(text, colr);
        const A = P(a), B = P(b), len = Math.hypot(B[0] - A[0], B[2] - A[2]);
        if (len < 0.05) break;
        let h = size * ZPX * 1.25, w = h * 8 * Math.max(0.3, cell.fill);
        if (w > len * 0.95) { h *= len * 0.95 / w; w = len * 0.95; }
        const mx = (A[0] + B[0]) / 2 + nrm[0] * 0.006, mz = (A[2] + B[2]) / 2 + nrm[1] * 0.006, dx = (B[0] - A[0]) / len, dz = (B[2] - A[2]) / len;
        const y1 = A[1] + h * 0.15, y0 = y1 - h, hw = w / 2;
        // full cell width maps to w / fill: keep the text centred
        const cw = (cell.u1 - cell.u0), uPad = cw * (1 - Math.max(0.3, cell.fill)) / 2;
        const p0 = [mx - dx * hw, y0, mz - dz * hw], p1 = [mx + dx * hw, y0, mz + dz * hw], p2 = [mx + dx * hw, y1, mz + dz * hw], p3 = [mx - dx * hw, y1, mz - dz * hw];
        const uv = [[cell.u0 + uPad, cell.v0], [cell.u1 - uPad, cell.v0], [cell.u1 - uPad, cell.v1], [cell.u0 + uPad, cell.v1]];
        const n = [nrm[0], 0, nrm[1]], white = new THREE.Color(1, 1, 1);
        T.tri(p0, p1, p2, n, white, uv[0], uv[1], uv[2]); T.tri(p0, p2, p3, n, white, uv[0], uv[2], uv[3]);
        break;
      }
    }
  }
  if (key && EXTRA3D[key]) EXTRA3D[key](S, D);
  const m = rec.meta || {};
  if (m.chimneys) for (const c of m.chimneys) smoke.push([c[0], (c[2] || 0) * ZPX, c[1]]);
  return { solid: S.empty ? null : S.geometry(), deco: D.empty ? null : D.geometry(), light: L.empty ? null : L.geometry(), sign: T.empty ? null : T.geometry(), smoke, meta: m };
}

class Renderer3D extends Renderer {
  constructor(canvas, minimap) {
    super(canvas, minimap);
    this.gl = document.getElementById('view3d');
    this.three = new THREE.WebGLRenderer({ canvas: this.gl, antialias: true, powerPreference: 'high-performance' });
    if (THREE.ColorManagement) THREE.ColorManagement.legacyMode = false;
    const R = this.three;
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
    R.outputEncoding = THREE.sRGBEncoding; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 0.95;
    this.aniso = R.capabilities.getMaxAnisotropy();
    this.scene = new THREE.Scene();
    this.ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, -400, 800);
    this.persp = new THREE.PerspectiveCamera(42, 1, 0.3, 900);
    this.camera = this.ortho; this.perspective = false;
    this.theta = 0; this.elev = Math.asin(0.5); this.groundY = 0;
    this.hemi = new THREE.HemisphereLight('#cfe6ff', '#56684a', 0.6); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff4e0', 2.2);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.scene.fog = new THREE.Fog('#a9c8e4', 200, 600);
    this.skyCol = new THREE.Color('#9fc9ec'); this.scene.background = this.skyCol;
    // shared materials
    this.mat = {
      solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05 }),
      deco: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
      light: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, depthWrite: false, fog: false }),
      water: new THREE.MeshStandardMaterial({ color: '#2f73b0', roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.84 }),
      struct: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.15 }),
      ghost: new THREE.MeshBasicMaterial({ color: '#7dff9a', transparent: true, opacity: 0.45, depthWrite: false }),
      ghostBad: new THREE.MeshBasicMaterial({ color: '#ff6b6b', transparent: true, opacity: 0.45, depthWrite: false }),
    };
    this.mat.sign = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, depthWrite: false });
    this.models = new Map();        // recorded model -> { geos, meshes }
    this.raycaster = new THREE.Raycaster();
    this.bindCameraInput();
  }

  // ---------- camera: the 2D camera values (cam.x, cam.y, cam.z) steer the 3D camera ----------
  fwd(x, y, th = this.theta) {
    const S = this.w.size, dx = x - S / 2, dy = y - S / 2;
    const u = S / 2 + dx * Math.cos(th) - dy * Math.sin(th), v = S / 2 + dx * Math.sin(th) + dy * Math.cos(th);
    return [(u - v) * HW, (u + v) * HH];
  }
  inv(cx, cy, th = this.theta) {
    const S = this.w.size, a = cx / HW, b = cy / HH, u = (a + b) / 2, v = (b - a) / 2, du = u - S / 2, dv = v - S / 2;
    return [S / 2 + du * Math.cos(th) + dv * Math.sin(th), S / 2 - du * Math.sin(th) + dv * Math.cos(th)];
  }
  centerOn(x, y) { const [cx, cy] = this.fwd(x, y); this.cam.x = cx; this.cam.y = cy; this.clamp(); }
  rotate(dir) {
    this.rot = (this.rot + dir + 4) % 4;
    this.thetaGoal = (this.thetaGoal ?? this.theta) + dir * Math.PI / 2;
    this.mmVersion = -1;
  }
  bindCameraInput() {
    // middle mouse button or Alt + left/right drag: turn and tilt the camera freely
    const cv = this.cv;
    let drag = null;
    cv.addEventListener('mousedown', e => {
      if (!(e.button === 1 || e.altKey)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      drag = { x: e.clientX, y: e.clientY, th: this.thetaGoal ?? this.theta, el: this.elev };
    }, true);
    window.addEventListener('mousemove', e => {
      if (!drag) return;
      const g = drag.th + (e.clientX - drag.x) * 0.006;
      this.thetaGoal = g;
      this.elev = U.clamp(drag.el + (e.clientY - drag.y) * 0.005, 0.22, 1.45);
    });
    window.addEventListener('mouseup', () => {
      if (!drag) return;
      drag = null;
      // snap the minimap direction to the closest quarter turn
      this.rot = ((Math.round(this.thetaGoal / (Math.PI / 2)) % 4) + 4) % 4; this.mmVersion = -1;
    });
  }
  togglePerspective() { this.perspective = !this.perspective; this.camera = this.perspective ? this.persp : this.ortho; return this.perspective; }
  tilt(d) { this.elev = U.clamp(this.elev + d, 0.22, 1.45); }
  resize() {
    super.resize();
    const r = this.gl.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    this.three.setPixelRatio(dpr);
    this.three.setSize(Math.max(1, r.width), Math.max(1, r.height), false);
    this.persp.aspect = r.width / Math.max(1, r.height); this.persp.updateProjectionMatrix();
    const V = r.height / 2 / 45.25;
    this.ortho.left = -V * r.width / r.height; this.ortho.right = -this.ortho.left; this.ortho.top = V; this.ortho.bottom = -V;
    this.ortho.updateProjectionMatrix();
  }
  updateCamera(dt) {
    const S = this.w.size;
    // keep the same map point in the middle while the view turns
    if (this.thetaGoal !== undefined && Math.abs(this.thetaGoal - this.theta) > 1e-4) {
      const [tx, ty] = this.inv(this.cam.x, this.cam.y);
      this.theta += (this.thetaGoal - this.theta) * Math.min(1, dt * 7);
      if (Math.abs(this.thetaGoal - this.theta) < 0.002) this.theta = this.thetaGoal;
      const [cx, cy] = this.fwd(tx, ty); this.cam.x = cx; this.cam.y = cy;
    }
    let [tx, ty] = this.inv(this.cam.x, this.cam.y);
    tx = U.clamp(tx, -2, S + 2); ty = U.clamp(ty, -2, S + 2);
    const gy = this.w.heightAt(U.clamp(tx, 0, S - 0.01), U.clamp(ty, 0, S - 0.01)) * LV;
    this.groundY += (gy - this.groundY) * Math.min(1, dt * 4);
    const T = new THREE.Vector3(tx, this.groundY, ty);
    const hx = (Math.cos(this.theta) + Math.sin(this.theta)) / Math.SQRT2, hz = (Math.cos(this.theta) - Math.sin(this.theta)) / Math.SQRT2;
    const dir = new THREE.Vector3(hx * Math.cos(this.elev), Math.sin(this.elev), hz * Math.cos(this.elev));
    if (this.perspective) {
      const D = 36 / this.cam.z;
      this.persp.position.copy(T).addScaledVector(dir, D);
    } else {
      this.ortho.zoom = this.cam.z; this.ortho.updateProjectionMatrix();
      this.ortho.position.copy(T).addScaledVector(dir, 200);
    }
    this.camera.lookAt(T);
    this.target = T;
  }
  screenToTile(sx, sy) {
    const S = this.w.size, r = this.gl.getBoundingClientRect();
    const ndc = new THREE.Vector2(sx / r.width * 2 - 1, -(sy / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.chunks.map(c => c.mesh), false)[0];
    let p = hit && hit.point;
    if (!p) { const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); p = new THREE.Vector3(); if (!this.raycaster.ray.intersectPlane(plane, p)) return { x: -1, y: -1 }; }
    return { x: U.clamp(Math.floor(p.x), -1, S), y: U.clamp(Math.floor(p.z), -1, S) };
  }

  // ---------- world ----------
  setWorld(w) {
    this.waterVersion = -1;
    super.setWorld(w);
    this.structHash = this.treeHash = this.terrainHash = null; this.treeMeshes = null; this.lampMeshes = null; this.poleMesh = this.headMesh = null; this.structMesh = this.wireMesh = this.waterMesh = this.skirt = null;
    this.theta = 0; this.thetaGoal = 0; this.elev = Math.asin(0.5);
    if (this.root) { this.scene.remove(this.root); this.root.traverse(o => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); }); }
    for (const m of this.models.values()) for (const k in m.meshes) if (m.meshes[k]) { m.meshes[k].dispose && m.meshes[k].dispose(); }
    this.models = new Map();
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.season = -1; this.builtVersion = -1; this.sigs = new Uint32Array(w.n); this.tileCache = new Map();
    this.buildTerrain();
    this.buildOverlay();
    this.buildDynamic();
    this.lastScan = -9;
  }
  cornerY(cx, cy) {
    const w = this.w, S = w.size;
    let land = false, water = false;
    for (const [tx, ty] of [[cx - 1, cy - 1], [cx, cy - 1], [cx - 1, cy], [cx, cy]]) {
      if (tx < 0 || ty < 0 || tx >= S || ty >= S) continue;
      if (w.terrain[ty * S + tx]) water = true; else land = true;
    }
    if (water && !land) return -0.16 - Math.min(4, this.wCorner[cy * (S + 1) + cx]) * 0.12;
    return w.H[cy * (S + 1) + cx] * LV;
  }
  buildTerrain() {
    const w = this.w, S = w.size, n = Math.ceil(S / CHUNK);
    this.chunks = [];
    this.updateWater();
    for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = CHUNK * TPX;
      const glow = document.createElement('canvas'); glow.width = glow.height = CHUNK * 8;
      const tex = new THREE.CanvasTexture(canvas); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = this.aniso;
      const gtex = new THREE.CanvasTexture(glow); gtex.encoding = THREE.sRGBEncoding;
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, flatShading: true, emissive: new THREE.Color('#ffffff'), emissiveMap: gtex, emissiveIntensity: 0 });
      const geo = new THREE.BufferGeometry();
      const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true;
      this.root.add(mesh);
      this.chunks.push({ cx, cy, canvas, ctx: canvas.getContext('2d'), glow, gctx: glow.getContext('2d'), tex, gtex, mat, geo, mesh, dirty: true });
    }
    this.terrainGeometry();
    // earth under the map
    const side = new THREE.Mesh(new THREE.BoxGeometry(S, 2, S), new THREE.MeshStandardMaterial({ color: '#6b4f32', roughness: 1 }));
    side.position.set(S / 2, -1.25, S / 2); this.root.add(side);
  }
  terrainGeometry() {
    const S = this.w.size;
    for (const ch of this.chunks) {
      const x0 = ch.cx * CHUNK, y0 = ch.cy * CHUNK, N = CHUNK, pos = [], uv = [], idx = [];
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
        const X = Math.min(S, x0 + i), Y = Math.min(S, y0 + j);
        pos.push(X, this.cornerY(X, Y), Y); uv.push(i / N, 1 - j / N);
      }
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const g = ch.geo;
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox();
      g.attributes.position.needsUpdate = true;
    }
    // earth walls around the map that follow the hills
    const B = new GeoBuilder(), top = col3('#7a5c3c').c, low = -1.25;
    for (let k = 0; k < S; k++) {
      const edges = [[[k, 0], [k + 1, 0], [S / 2, -1, -5]], [[S, k], [S, k + 1], [S + 5, -1, S / 2]], [[k, S], [k + 1, S], [S / 2, -1, S + 5]], [[0, k], [0, k + 1], [-5, -1, S / 2]]];
      for (const [[ax, ay], [bx, by]] of edges) {
        const ya = this.cornerY(ax, ay), yb = this.cornerY(bx, by);
        B.poly([[ax, low, ay], [bx, low, by], [bx, yb, by], [ax, ya, ay]], top, [S / 2, ya / 2, S / 2]);
      }
    }
    if (this.skirt) { this.root.remove(this.skirt); this.skirt.geometry.dispose(); }
    this.skirt = new THREE.Mesh(B.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
    this.root.add(this.skirt);
  }

  // ---------- ground painting (roads, lots, rails ... drawn into the terrain texture) ----------
  tileSig(i) {
    const w = this.w, S = w.size, x = i % S, y = (i / S) | 0, k = w.kind[i];
    const parts = [k, w.terrain[i], w.tunnel[i], w.rubble[i], w.fire[i] ? 1 : 0, this.band(i), w.tileMax(i) - w.tileMin(i)];
    if (w.terrain[i]) parts.push('w', this.wCorner[y * (S + 1) + x]);
    else parts.push('s', w.shoreMask(x, y), w.variant[i] & 3, w.trees[i] ? 1 : 0);
    if (!w.tunnel[i]) {
      if (k === K.ROAD || k === K.ROADPOWER) parts.push(w.roadMask(x, y));
      else if (k === K.HIGHWAY) parts.push(w.mask(x, y, j => w.kind[j] === K.HIGHWAY || w.kind[j] === K.MOTORWAY), w.mask(x, y, j => w.isRoad(j) && w.linksUp(j, i)));
      else if (k === K.MOTORWAY) parts.push(w.mask(x, y, j => w.kind[j] === K.MOTORWAY), w.mask(x, y, j => w.kind[j] === K.HIGHWAY && w.linksUp(j, i)));
      else if (k === K.RAIL) parts.push(w.railMask(x, y));
      else if (k === K.RAILROAD) parts.push(w.roadMask(x, y), w.railMask(x, y));
      else if (k === K.ZONE) {
        parts.push(w.zone[i], w.level[i] ? 1 : 0, w.dense[i], w.variant[i] & 7);
        if (w.zone[i] === Z.AIR && w.level[i]) { const r = this.airRoles.get(i); if (r) parts.push(r.role, r.axis, this.airEnds(i, r)); }
        if (w.zone[i] === Z.PORT) parts.push(w.waterDir(x, y));
        if (this.garbageOn && w.level[i] && w.zone[i] <= 2 && w.covGarbage[i] < 30) parts.push('g');
      } else if (k === K.BUILDING) parts.push(w.bld[i], (w.anchor[i] % S) - x, ((w.anchor[i] / S) | 0) - y);
    }
    const str = parts.join(',');
    let h = 2166136261;
    for (let c = 0; c < str.length; c++) h = Math.imul(h ^ str.charCodeAt(c), 16777619);
    return h >>> 0;
  }
  // height band like in the 2D version: meadow, darker meadow, dry grass, rock, snow
  band(i) { const w = this.w; if (!w.maxH) return 0; const b = w.tileMin(i); return b <= 3 ? 0 : b <= 6 ? 1 : b <= 9 ? 2 : b <= 12 ? 3 : 4; }
  airEnds(i, r) {
    const w = this.w, S = w.size, x = i % S, y = (i / S) | 0, [dx, dy] = r.axis === 'x' ? [1, 0] : [0, 1];
    const same = (a, b) => { if (!w.inb(a, b)) return false; const q = this.airRoles.get(w.idx(a, b)); return !!q && q.role === r.role; };
    return (same(x - dx, y - dy) ? 0 : 1) | (same(x + dx, y + dy) ? 0 : 2);
  }
  paintGround(force) {
    const w = this.w, S = w.size, season = Spr.season();
    if (season !== this.season) { this.season = season; force = true; this.tileCache.clear(); }
    for (let i = 0; i < w.n; i++) {
      const sg = this.tileSig(i);
      if (!force && sg === this.sigs[i]) continue;
      this.sigs[i] = sg;
      const x = i % S, y = (i / S) | 0, ch = this.chunks[Math.floor(y / CHUNK) * Math.ceil(S / CHUNK) + Math.floor(x / CHUNK)];
      const lx = (x % CHUNK) * TPX, ly = (y % CHUNK) * TPX;
      let img = this.tileCache.get(sg);
      if (!img) {
        img = document.createElement('canvas'); img.width = img.height = TPX;
        this.drawTile(img.getContext('2d'), i, TPX);
        if (this.tileCache.size > 3000) this.tileCache.clear();
        this.tileCache.set(sg, img);
      }
      ch.ctx.drawImage(img, lx, ly);
      // night glow of street lamps
      const gx = (x % CHUNK) * 8, gy = (y % CHUNK) * 8;
      ch.gctx.fillStyle = '#000'; ch.gctx.fillRect(gx, gy, 8, 8);
      if (w.isRoad(i) && !w.tunnel[i] && !w.terrain[i]) { const gr = ch.gctx.createRadialGradient(gx + 4, gy + 4, 0, gx + 4, gy + 4, 6); gr.addColorStop(0, 'rgba(255,205,130,0.85)'); gr.addColorStop(1, 'rgba(255,205,130,0)'); ch.gctx.fillStyle = gr; ch.gctx.fillRect(gx, gy, 8, 8); }
      ch.dirty = true;
    }
    for (const ch of this.chunks) if (ch.dirty) { ch.tex.needsUpdate = true; ch.gtex.needsUpdate = true; ch.dirty = false; }
  }
  // draws one tile (top view) at size T
  drawTile(g, i, T) {
    const w = this.w, S = w.size, x = i % S, y = (i / S) | 0, k = w.kind[i], season = Spr.season();
    const R = (a, b, c, d, f) => { g.fillStyle = f; g.fillRect(a * T, b * T, c * T, d * T); };
    const rnd = U.mulberry32(i * 7 + 13);
    const GRASS = [['#62a83e', '#5c9f3a'], ['#5b9a39', '#559236'], ['#7d9a42', '#748f3c'], ['#dfe7ea', '#d6e0e4']][season];
    const band = this.band(i), steep = w.tileMax(i) - w.tileMin(i) >= 2;
    const mix = (a, b, f) => { const p = U.rgb(a), q = U.rgb(b); return `rgb(${Math.round(p[0] + (q[0] - p[0]) * f)},${Math.round(p[1] + (q[1] - p[1]) * f)},${Math.round(p[2] + (q[2] - p[2]) * f)})`; };
    const grass = () => {
      const base = GRASS[w.variant[i] & 1];
      let c = base;
      if (band === 1) c = season === 3 ? base : U.shade(base, 0.86);
      else if (band === 2) c = season === 3 ? '#e9eef0' : mix(base, '#8b8a5a', 0.5);
      else if (band === 3) c = season === 3 ? '#f1f4f6' : '#8f8b80';
      else if (band === 4) c = '#f1f4f6';
      g.fillStyle = c; g.fillRect(0, 0, T, T);
      if ((band === 2 || band === 3) && season !== 3) for (let n = 0; n < (band === 3 ? 10 : 5); n++) { g.fillStyle = rnd() < 0.5 ? '#9e9e9e' : '#7d7a72'; g.fillRect(rnd() * T, rnd() * T, 2 + rnd() * 4, 2 + rnd() * 3); }
      if (band === 3 && season !== 3) for (let n = 0; n < 3; n++) { g.fillStyle = '#f5f7f8'; g.fillRect(rnd() * T * 0.7, rnd() * T * 0.7, T * 0.25, T * 0.15); }
      if (steep && band < 4 && season !== 3) { g.fillStyle = 'rgba(110,100,85,0.35)'; for (let n = 0; n < 6; n++) g.fillRect(rnd() * T, rnd() * T, 3 + rnd() * 5, 2); }
      for (let n = 0; n < 22; n++) { g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,200,0.12)' : 'rgba(0,40,0,0.12)'; g.fillRect(rnd() * T, rnd() * T, 1 + rnd() * 3, 1); }
      if (w.trees[i] && season !== 3) { g.fillStyle = 'rgba(30,50,20,0.25)'; g.fillRect(0, 0, T, T); }
      if ((w.variant[i] & 3) === 1 && season < 2 && band === 0) for (let n = 0; n < 5; n++) { g.fillStyle = ['#fff59d', '#f48fb1', '#ffffff', '#ce93d8'][n % 4]; g.fillRect(rnd() * T, rnd() * T, 1.5, 1.5); }
    };
    if (w.terrain[i]) { // river or lake bed, seen through the water
      const d = Math.min(4, this.wCorner[y * (S + 1) + x]);
      g.fillStyle = ['#b9ad84', '#8f9a86', '#6f8a86', '#58787d', '#476670'][d]; g.fillRect(0, 0, T, T);
      for (let n = 0; n < 10; n++) { g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(rnd() * T, rnd() * T, 3, 2); }
      return;
    }
    grass();
    const sm = w.shoreMask(x, y);
    if (sm) {
      const sand = season === 3 ? '#e8e4d8' : '#d9c78f';
      if (sm & 1) R(0, 0, 1, 0.22, sand); if (sm & 2) R(0.78, 0, 0.22, 1, sand); if (sm & 4) R(0, 0.78, 1, 0.22, sand); if (sm & 8) R(0, 0, 0.22, 1, sand);
    }
    if (w.tunnel[i]) return;
    const asphalt = '#4b5056', walk = season === 3 ? '#d8d8d4' : '#c4bfb3';
    const dash = (x0, y0, x1, y1, col = 'rgba(255,224,138,0.95)', wd = 1.2, d = [3, 3]) => { g.strokeStyle = col; g.lineWidth = wd; g.setLineDash(d); g.beginPath(); g.moveTo(x0 * T, y0 * T); g.lineTo(x1 * T, y1 * T); g.stroke(); g.setLineDash([]); };
    const roadArms = (mask, a = 0.2, b = 0.8, sw = 0.08, markings = true) => {
      const arms = [[a, 0, b - a, a], [b, a, 1 - b, b - a], [a, b, b - a, 1 - b], [0, a, a, b - a]];
      R(a - sw, a - sw, b - a + 2 * sw, b - a + 2 * sw, walk);
      for (let n = 0; n < 4; n++) if (mask & (1 << n)) { const [x0, y0, ww, hh] = arms[n]; if (n % 2 === 0) R(a - sw, y0, b - a + 2 * sw, hh, walk); else R(x0, a - sw, ww, b - a + 2 * sw, walk); }
      R(a, a, b - a, b - a, asphalt);
      for (let n = 0; n < 4; n++) if (mask & (1 << n)) { const [x0, y0, ww, hh] = arms[n]; R(x0, y0, ww, hh, asphalt); }
      if (!markings) return;
      let cnt = 0; for (let n = 0; n < 4; n++) if (mask & (1 << n)) cnt++;
      const ends = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], near = [[0.5, a], [b, 0.5], [0.5, b], [a, 0.5]];
      for (let n = 0; n < 4; n++) if (mask & (1 << n)) { const e = ends[n], q = cnt <= 2 ? [0.5, 0.5] : near[n]; dash(e[0], e[1], q[0], q[1]); }
      if (cnt >= 3) for (let n = 0; n < 4; n++) if (mask & (1 << n)) for (let s = 0; s < 5; s++) {
        const t = a + 0.04 + s * 0.12;
        if (n === 0) R(t, a - 0.13, 0.06, 0.11, 'rgba(255,255,255,0.85)'); else if (n === 2) R(t, b + 0.02, 0.06, 0.11, 'rgba(255,255,255,0.85)');
        else if (n === 1) R(b + 0.02, t, 0.11, 0.06, 'rgba(255,255,255,0.85)'); else R(a - 0.13, t, 0.11, 0.06, 'rgba(255,255,255,0.85)');
      }
    };
    const tracks = (mask, ballast = true) => {
      const E = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], arms = [0, 1, 2, 3].filter(n => mask & (1 << n)), has = n => arms.includes(n);
      const paths = [];
      const st = (a, b, tm = 1) => t => { const p = E[a], q = E[b], s = t * tm; return [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s]; };
      const cv = (a, b) => t => { const p = E[a], q = E[b]; return [(1 - t) * (1 - t) * p[0] + 2 * (1 - t) * t * 0.5 + t * t * q[0], (1 - t) * (1 - t) * p[1] + 2 * (1 - t) * t * 0.5 + t * t * q[1]]; };
      if (!arms.length) paths.push(st(0, 2)); else if (arms.length === 1) paths.push(st(arms[0], (arms[0] + 2) % 4, 0.55));
      else {
        if (has(0) && has(2)) paths.push(st(0, 2)); if (has(1) && has(3)) paths.push(st(1, 3));
        for (const a of arms) { if (has((a + 2) % 4)) continue; for (const b of [(a + 1) % 4, (a + 3) % 4]) if (has(b) && (arms.length === 2 || has((b + 2) % 4)) && !(arms.length === 2 && b < a)) paths.push(cv(a, b)); }
      }
      const stroke = (f, col, wd, off = 0, dashArr) => {
        g.strokeStyle = col; g.lineWidth = wd; g.setLineDash(dashArr || []); g.beginPath();
        for (let s = 0; s <= 12; s++) {
          const t = s / 12, p = f(t), q = f(Math.min(1, t + 0.01)), r2 = f(Math.max(0, t - 0.01));
          let dx = q[0] - r2[0], dy = q[1] - r2[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
          const X = (p[0] - dy * off) * T, Y = (p[1] + dx * off) * T;
          s ? g.lineTo(X, Y) : g.moveTo(X, Y);
        }
        g.stroke(); g.setLineDash([]);
      };
      if (ballast) for (const f of paths) stroke(f, season === 3 ? '#bdb8ae' : '#968c7a', T * 0.4);
      for (const f of paths) stroke(f, '#5d4037', T * 0.28, 0, [1.5, 2.2]);
      for (const f of paths) for (const o of [-0.075, 0.075]) stroke(f, '#d0d7db', 1.3, o);
    };
    switch (k) {
      case K.ROAD: case K.ROADPOWER: roadArms(w.roadMask(x, y)); break;
      case K.RAILROAD: { const rm = w.roadMask(x, y), lm = w.railMask(x, y); roadArms(rm, 0.2, 0.8, 0.08, false); tracks(lm & ((lm & 5) ? 5 : 10) || 5, false); break; }
      case K.RAIL: tracks(w.railMask(x, y)); break;
      case K.HIGHWAY: case K.MOTORWAY: {
        const mw = k === K.MOTORWAY;
        const main = mw ? w.mask(x, y, j => w.kind[j] === K.MOTORWAY) : w.mask(x, y, j => w.kind[j] === K.HIGHWAY || w.kind[j] === K.MOTORWAY);
        const side = mw ? w.mask(x, y, j => w.kind[j] === K.HIGHWAY && w.linksUp(j, i)) : w.mask(x, y, j => w.isRoad(j) && w.linksUp(j, i));
        const vM = (main & 5) !== 0, uM = (main & 10) !== 0, e0 = mw ? 0.02 : 0.06, e1 = 1 - e0;
        if (vM && uM) {
          R(e0, e0, e1 - e0, e1 - e0, asphalt);
          for (let n = 0; n < 4; n++) if ((main | side) & (1 << n)) { if (n === 0) R(e0, 0, e1 - e0, e0, asphalt); if (n === 2) R(e0, e1, e1 - e0, e0, asphalt); if (n === 3) R(0, e0, e0, e1 - e0, asphalt); if (n === 1) R(e1, e0, e0, e1 - e0, asphalt); }
          let c = 0; for (let n = 0; n < 4; n++) if (main & (1 << n)) c++;
          if (c >= 3) { g.fillStyle = season === 3 ? '#e3eaec' : '#6aa84f'; g.beginPath(); g.arc(T / 2, T / 2, T * 0.2, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#e0e0e0'; g.lineWidth = 1; g.stroke(); }
          else { const E = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], ks = [0, 1, 2, 3].filter(n => main & (1 << n)); g.strokeStyle = '#d7d7d7'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(E[ks[0]][0] * T, E[ks[0]][1] * T); g.quadraticCurveTo(T / 2, T / 2, E[ks[1]][0] * T, E[ks[1]][1] * T); g.stroke(); }
          break;
        }
        const alongV = vM || (!uM && (side & 5));
        g.save(); if (!alongV) { g.translate(T / 2, T / 2); g.rotate(Math.PI / 2); g.translate(-T / 2, -T / 2); }
        // in this frame the road runs from top (low) to bottom (high)
        const lo = alongV ? 1 : 8, hi = alongV ? 4 : 2, sA = alongV ? 8 : 4, sB = alongV ? 2 : 1;
        const mode = b => (main & b ? 'cont' : side & b ? 'taper' : 'end');
        const ml = mode(lo), mh = mode(hi), b0 = ml === 'cont' ? 0 : ml === 'taper' ? 0.5 : e0, b1 = mh === 'cont' ? 1 : mh === 'taper' ? 0.5 : e1;
        R(e0, b0, e1 - e0, b1 - b0, asphalt);
        const tw = mw ? [0.06, 0.94] : [0.2, 0.8];
        const trap = (yEdge) => { g.fillStyle = asphalt; g.beginPath(); g.moveTo(e0 * T, 0.5 * T); g.lineTo(e1 * T, 0.5 * T); g.lineTo(tw[1] * T, yEdge * T); g.lineTo(tw[0] * T, yEdge * T); g.closePath(); g.fill(); };
        if (ml === 'taper') trap(0); if (mh === 'taper') trap(1);
        // ramps from the side: they join from the left (sA) or right (sB) in this frame
        const rotSide = b => alongV ? b : ({ 4: 8, 1: 2 })[b];
        if (side & sA) R(0, 0.22, e0 + 0.04, 0.56, asphalt);
        if (side & sB) R(e1 - 0.04, 0.22, 1 - e1 + 0.04, 0.56, asphalt);
        void rotSide;
        const lanes = mw ? [0.18, 0.32, 0.68, 0.82] : [0.28, 0.72];
        for (const o of lanes) dash(o, b0, o, b1, 'rgba(255,255,255,0.8)', 1, [4, 4]);
        if (mw) R(0.45, b0, 0.1, b1 - b0, season === 3 ? '#e3eaec' : '#5d8f3a'); else R(0.48, b0, 0.04, b1 - b0, '#d7d7d7');
        for (const [a, bit] of [[e0 + 0.02, sA], [e1 - 0.02, sB]]) {
          if (side & bit) { dash(a, b0, a, 0.22, '#f5f5f5', 1, []); dash(a, 0.78, a, b1, '#f5f5f5', 1, []); dash(a, 0.22, a, 0.78, '#ffffff', 1, [2, 2]); }
          else dash(a, b0, a, b1, '#f5f5f5', 1, []);
        }
        g.restore();
        break;
      }
      case K.ZONE: {
        const z = w.zone[i], L = w.level[i];
        if (!L) {
          const zc = zoneColor(z, w.dense[i]);
          g.fillStyle = U.rgba(zc, w.dense[i] ? 0.6 : 0.45); g.fillRect(T * 0.06, T * 0.06, T * 0.88, T * 0.88);
          g.strokeStyle = U.shade(zc, w.dense[i] ? 0.7 : 1.2); g.setLineDash([3, 2]); g.lineWidth = 1.2; g.strokeRect(T * 0.06, T * 0.06, T * 0.88, T * 0.88); g.setLineDash([]);
          if (w.rubble[i]) for (let n = 0; n < 8; n++) R(0.15 + rnd() * 0.65, 0.15 + rnd() * 0.65, 0.07, 0.07, '#7a6a5a');
          break;
        }
        if (z === Z.R) { R(0.04, 0.04, 0.92, 0.92, season === 3 ? '#e3eaec' : season === 2 ? '#8fa042' : '#6cae48'); g.strokeStyle = season === 3 ? '#cfd8dc' : '#3e7a2c'; g.lineWidth = 2; g.strokeRect(2, 2, T - 4, T - 4); }
        else if (z === Z.C) { R(0, 0, 1, 1, '#aeb0b2'); g.strokeStyle = 'rgba(0,0,0,0.1)'; g.lineWidth = 0.6; for (let n = 1; n < 4; n++) { g.beginPath(); g.moveTo(n * T / 4, 0); g.lineTo(n * T / 4, T); g.moveTo(0, n * T / 4); g.lineTo(T, n * T / 4); g.stroke(); } }
        else if (z === Z.I) { R(0, 0, 1, 1, '#958c7c'); for (let n = 0; n < 18; n++) R(rnd(), rnd(), 0.05, 0.03, rnd() < 0.5 ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.12)'); }
        else if (z === Z.PORT) { R(0, 0, 1, 1, '#a3a8ad'); dash(0.05, 0.5, 0.95, 0.5, 'rgba(253,216,53,0.8)', 1, [4, 3]); }
        else if (z === Z.AIR) {
          const r = this.airRoles.get(i) || { role: 'b', axis: 'x' };
          if (r.role === 'rw' || r.role === 'tw') {
            const ends = this.airEnds(i, r);
            g.save(); if (r.axis === 'y') { g.translate(T / 2, T / 2); g.rotate(Math.PI / 2); g.translate(-T / 2, -T / 2); }
            R(0, 0.1, 1, 0.8, r.role === 'rw' ? '#4a4f55' : '#5a5f66');
            if (r.role === 'rw') { dash(0, 0.5, 1, 0.5, '#ffffff', 1.4, [5, 4]); dash(0, 0.14, 1, 0.14, '#ffffff', 0.8, []); dash(0, 0.86, 1, 0.86, '#ffffff', 0.8, []); if (ends & 1) for (let n = 0; n < 6; n++) R(0.06, 0.2 + n * 0.11, 0.18, 0.06, '#ffffff'); if (ends & 2) for (let n = 0; n < 6; n++) R(0.76, 0.2 + n * 0.11, 0.18, 0.06, '#ffffff'); }
            else dash(0, 0.5, 1, 0.5, '#fdd835', 1.2, []);
            g.restore();
          } else R(0, 0, 1, 1, r.role === 'ap' ? '#9ea3a8' : '#b4b8bb');
        }
        if (z <= 3) { g.save(); g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = T * 0.18; g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(T * 0.14, T * 0.14, T * 0.72, T * 0.72); g.restore(); }
        if (this.garbageOn && z <= 2 && w.covGarbage[i] < 30) for (let n = 0; n < 3; n++) { g.fillStyle = n === 1 ? '#455a64' : '#263238'; g.beginPath(); g.arc(T * (0.8 + (n % 2) * 0.08), T * (0.86 - n * 0.06), 1.8, 0, Math.PI * 2); g.fill(); }
        break;
      }
      case K.BUILDING: {
        const def = BLD[w.bld[i]], col = Spr.PAD_COL[def.ground] || '#a9aaa4';
        let c = col;
        if (season === 3 && (def.ground === 'park' || def.ground === 'garden' || def.ground === 'grass')) c = '#e3eaec';
        else if (season === 2 && (def.ground === 'park' || def.ground === 'garden')) c = '#8fa042';
        R(0, 0, 1, 1, c);
        if (def.ground === 'concrete' || def.ground === 'plaza') { g.strokeStyle = 'rgba(0,0,0,0.1)'; g.lineWidth = 0.6; for (const v of [0.5]) { g.beginPath(); g.moveTo(v * T, 0); g.lineTo(v * T, T); g.moveTo(0, v * T); g.lineTo(T, v * T); g.stroke(); } }
        else if (def.ground === 'park') { R(0, 0.44, 1, 0.12, '#d8cba6'); R(0.44, 0, 0.12, 1, '#d8cba6'); }
        break;
      }
      default:
        if (w.rubble[i]) { R(0.05, 0.05, 0.9, 0.9, '#86735e'); for (let n = 0; n < 12; n++) R(0.1 + rnd() * 0.75, 0.1 + rnd() * 0.75, 0.08, 0.08, rnd() < 0.5 ? '#8e8e8e' : '#6d5a48'); }
    }
    if (w.fire[i]) { g.fillStyle = 'rgba(20,10,0,0.5)'; g.fillRect(0, 0, T, T); }
  }

  // ---------- overlay (information maps, preview, subway) ----------
  buildOverlay() {
    const S = this.w.size;
    this.ovCanvas = document.createElement('canvas'); this.ovCanvas.width = this.ovCanvas.height = S;
    this.ovCtx = this.ovCanvas.getContext('2d');
    this.ovMeshes = [];
    for (const ch of this.chunks) {
      const t = new THREE.CanvasTexture(this.ovCanvas); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearFilter;
      t.repeat.set(CHUNK / S, CHUNK / S); t.offset.set(ch.cx * CHUNK / S, 1 - (ch.cy + 1) * CHUNK / S);
      const m = new THREE.Mesh(ch.geo, new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.62, depthTest: false, depthWrite: false, fog: false }));
      m.renderOrder = 10; m.visible = false; m.userData.shared = true;
      this.root.add(m); this.ovMeshes.push(m);
    }
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(15), 3));
    this.hoverLine = new THREE.Line(hg, new THREE.LineBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }));
    this.hoverLine.renderOrder = 11; this.hoverLine.visible = false; this.root.add(this.hoverLine);
    this.ghost = new THREE.Group(); this.root.add(this.ghost);
    this.ovSig = '';
  }
  updateOverlay() {
    const w = this.w, S = w.size, pv = this.preview, ov = this.overlay;
    const sig = ov + '|' + w.version + '|' + this.subwayView + '|' + (pv && pv.tiles ? pv.tiles.length + ':' + pv.tiles.map(p => p.x * 131 + p.y * 7 + (p.ok ? 1 : 0) + (p.tunnel ? 2 : 0)).reduce((a, b) => (a * 31 + b) | 0, 0) : 'n') + '|' + (pv && pv.building ? pv.building.x + ',' + pv.building.y + pv.building.ok : '');
    if (sig !== this.ovSig) {
      this.ovSig = sig;
      const g = this.ovCtx; g.clearRect(0, 0, S, S);
      let any = false;
      if (ov !== 'none') { for (let i = 0; i < w.n; i++) { const c = this.overlayColor(i); if (c) { g.fillStyle = c; g.fillRect(i % S, (i / S) | 0, 1, 1); any = true; } } }
      if (this.subwayView) { for (let i = 0; i < w.n; i++) if (w.subway[i]) { g.fillStyle = w.kind[i] === K.BUILDING && BLD[w.bld[i]].key === 'subwaystation' ? '#ffffff' : '#b347e6'; g.fillRect(i % S, (i / S) | 0, 1, 1); any = true; } }
      if (pv && pv.tiles) for (const p of pv.tiles) { g.fillStyle = p.tunnel ? '#50a0ff' : p.ok ? '#78ff8c' : '#ff4646'; g.fillRect(p.x, p.y, 1, 1); any = true; }
      if (pv && pv.building) { const b = pv.building; g.fillStyle = b.ok ? '#78ff8c' : '#ff4646'; g.fillRect(b.x, b.y, b.def.size, b.def.size); any = true; }
      for (const m of this.ovMeshes) { m.visible = any; m.material.map.needsUpdate = true; }
    }
    // hover outline
    if (this.hover && w.inb(this.hover.x, this.hover.y) && !(pv && pv.building)) {
      const { x, y } = this.hover, a = this.hoverLine.geometry.attributes.position;
      const pts = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1], [x, y]];
      pts.forEach(([cx, cy], k) => a.setXYZ(k, cx, this.cornerY(cx, cy) + 0.03, cy));
      a.needsUpdate = true; this.hoverLine.visible = true;
    } else this.hoverLine.visible = false;
    // building ghost
    const gk = pv && pv.building ? pv.building.def.key + pv.building.x + ',' + pv.building.y + pv.building.ok : '';
    if (gk !== this.ghostKey) {
      this.ghostKey = gk;
      while (this.ghost.children.length) this.ghost.remove(this.ghost.children[0]);
      if (gk) {
        const b = pv.building, md = this.model(Spr.record('building', b.def.key), b.def.key);
        const [, mx] = w.areaRange(U.clamp(b.x, 0, S - b.def.size), U.clamp(b.y, 0, S - b.def.size), b.def.size);
        for (const geo of [md.geos.solid, md.geos.deco]) if (geo) { const m = new THREE.Mesh(geo, b.ok ? this.mat.ghost : this.mat.ghostBad); m.userData.shared = true; this.ghost.add(m); }
        this.ghost.position.set(b.x, mx * LV + 0.01, b.y);
      }
    }
  }

  // ---------- buildings: one model per building design, drawn with instancing ----------
  model(rec, key) {
    let m = this.models.get(rec);
    if (!m) { m = { geos: buildModel(rec, key), meshes: {}, list: [], cap: 0 }; this.models.set(rec, m); }
    return m;
  }
  rebuildObjects() {
    const w = this.w, S = w.size;
    this.updateAirRoles(); this.updateBridges(); this.updateWater();
    for (const m of this.models.values()) m.list = [];
    const found = [], smoke = [], bolts = [];
    this.fx = { rotors: [], helis: [], races: [], coasters: [], wheels: [], balloons: [], crowds: [] };
    if (!this.prevLevel || this.prevLevel.length !== w.n) { this.prevLevel = Uint8Array.from(w.level); this.cranes = new Map(); }
    for (let i = 0; i < w.n; i++) {
      const k = w.kind[i];
      if (k === K.ZONE && w.level[i]) {
        const z = w.zone[i], L = w.level[i], x = i % S, y = (i / S) | 0;
        let rec = null;
        if (z === Z.PORT) { const wd = w.waterDir(x, y); rec = Spr.record('port', L, wd !== 0, wd, w.variant[i]); }
        else if (z === Z.AIR) { const r = this.airRoles.get(i); if (r && (r.role === 'ap' || r.role === 'b' || r.role === 'tower')) rec = Spr.record('air', r.role, L, r.axis, w.variant[i]); }
        else rec = Spr.record('zone', z, L, w.variant[i]);
        const c = w.tileCorners(x, y), mn = Math.min(...c), mx = Math.max(...c);
        if (mx > mn) found.push([x, y, 1, mn, mx]);
        if (rec) { const md = this.model(rec); md.list.push([x, mx * LV, y]); for (const s of md.geos.smoke) smoke.push([x + s[0], mx * LV + s[1], y + s[2], i]); }
        // a crane stands next to buildings that just grew
        if (L > this.prevLevel[i] && (L >= 3 || (z <= 3 && L >= 2))) this.cranes.set(i, { t: this.nowT || 0, x, y: mx * LV, z: y, h: (this.objH ? this.objH[i] : 40) * ZPX });
        if (z === Z.AIR && this.airRoles.get(i) && this.airRoles.get(i).role === 'tower' && L >= 2) this.fx.helis.push([x + 0.5, mx * LV + 0.6, y + 0.5, i]);
        if (!w.powered[i]) bolts.push([x + 0.5, mx * LV + 0.9, y + 0.5]);
      } else if (k === K.BUILDING && w.anchor[i] === i) {
        const def = BLD[w.bld[i]], x = i % S, y = (i / S) | 0, [mn, mx] = w.areaRange(x, y, def.size);
        if (mx > mn) found.push([x, y, def.size, mn, mx]);
        const md = this.model(Spr.record('building', def.key), def.key), base = mx * LV, meta = md.geos.meta || {};
        md.list.push([x, base, y]);
        if (meta.hub) this.fx.rotors.push([x + meta.hub[0], base + meta.hub[2] * ZPX, y + meta.hub[1], 'wind', i]);
        if (meta.mill) this.fx.rotors.push([x + meta.mill[0], base + meta.mill[2] * ZPX, y + meta.mill[1], 'mill', i]);
        if (meta.heli && w.powered[i]) for (const h of meta.heli) this.fx.helis.push([x + h[0], base + (h[2] || 0) * ZPX, y + h[1], i]);
        if (meta.race) this.fx.races.push([x, base, y, meta.race]);
        if (meta.coaster) this.fx.coasters.push([x, base, y, meta.coaster]);
        if (def.key === 'ferriswheel') this.fx.wheels.push([x + 1.0, base + Zh(48), y + 1.0]);
        if (def.key === 'balloon') this.fx.balloons.push([x + 1, base, y + 1, i]);
        if (def.cat === 'parks' || def.reward || def.cat === 'leisure' || def.key === 'busstop' || def.key === 'subwaystation' || def.key === 'trainstation') this.fx.crowds.push([x, base, y, def.size, def.key, i]);
        if (w.powered[i]) for (const s of md.geos.smoke) smoke.push([x + s[0], mx * LV + s[1], y + s[2], i]);
        if (!w.powered[i] && !def.power && !def.reward && def.cat !== 'parks') bolts.push([x + def.size / 2, mx * LV + 1.2, y + def.size / 2]);
      }
    }
    this.smokeSources = smoke; this.boltSpots = bolts;
    this.prevLevel.set(w.level);
    const mtx = new THREE.Matrix4();
    for (const m of this.models.values()) {
      const n = m.list.length;
      if (n > m.cap) {
        for (const key in m.meshes) { this.root.remove(m.meshes[key]); m.meshes[key].dispose(); }
        m.meshes = {}; m.cap = Math.max(4, 1 << Math.ceil(Math.log2(n)));
        for (const key of ['solid', 'deco', 'light', 'sign']) {
          const geo = m.geos[key]; if (!geo) continue;
          const mesh = new THREE.InstancedMesh(geo, this.mat[key], m.cap);
          mesh.frustumCulled = false; mesh.userData.shared = true;
          mesh.castShadow = key === 'solid'; mesh.receiveShadow = key !== 'light' && key !== 'sign';
          if (key === 'sign' && this.mat.sign.map !== SignAtlas.tex) { this.mat.sign.map = SignAtlas.tex; this.mat.sign.needsUpdate = true; }
          this.root.add(mesh); m.meshes[key] = mesh;
        }
      }
      for (const key in m.meshes) {
        const mesh = m.meshes[key];
        m.list.forEach(([x, y, z], k) => { mtx.makeTranslation(x, y, z); mesh.setMatrixAt(k, mtx); });
        mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
      }
    }
    const sh = this.hash(w.kind, w.H, w.tunnel, w.terrain) ^ found.length * 7919;
    if (sh !== this.structHash) { this.structHash = sh; this.buildStructures(found); this.buildWater(); this.buildLamps(); }
    const trh = this.hash(w.trees, w.kind, w.H, w.terrain);
    if (trh !== this.treeHash) { this.treeHash = trh; this.buildTrees(); }
  }
  // foundations on slopes, bridges, tunnel portals and power lines (one merged mesh)
  buildStructures(found) {
    const w = this.w, S = w.size, B = new GeoBuilder();
    const earth = new THREE.Color('#9c8a74').convertSRGBToLinear ? col3('#9c8a74').c : col3('#9c8a74').c;
    for (const [x, y, n, mn, mx] of found) B.box(x, mn * LV - 0.05, y, x + n, mx * LV, y + n, earth);
    const steel = col3('#4f6f7a').c, conc = col3('#a8a8a8').c, deck = col3('#8f8f8f').c, red = col3('#b23a2e').c, white = col3('#eceff1').c, stone = col3('#9e8f7d').c, dark = col3('#141414').c;
    for (let i = 0; i < w.n; i++) {
      if (!this.bAxis[i]) continue;
      const ax = this.bAxis[i], L = this.bLen[i], k = this.bIdx[i], x = i % S, y = (i / S) | 0, kind = w.kind[i];
      const wid = kind === K.MOTORWAY ? 0.5 : kind === K.HIGHWAY ? 0.47 : kind === K.RAIL ? 0.3 : 0.37;
      const P = (s, l, zpx) => ax === 1 ? [x - k + s, zpx * ZPX, y + 0.5 + l] : [x + 0.5 + l, zpx * ZPX, y - k + s];
      const z0 = this.deckZ(k, L), z1 = this.deckZ(k + 1, L);
      // deck as a slab between the two ends of this tile
      const a = [P(k, -wid, z0), P(k + 1, -wid, z1), P(k + 1, wid, z1), P(k, wid, z0)];
      const lower = a.map(p => [p[0], p[1] - 0.09, p[2]]);
      B.poly(a, deck, [a[0][0], -5, a[0][2]]); B.poly(lower.slice().reverse(), conc, [a[0][0], 5, a[0][2]]);
      for (const [p, q] of [[0, 1], [3, 2]]) B.poly([a[p], a[q], lower[q], lower[p]], conc, [(a[0][0] + a[2][0]) / 2, a[0][1] - 0.05, (a[0][2] + a[2][2]) / 2]);
      const style = L <= 2 ? 'beam' : L <= 6 ? 'truss' : L <= 11 ? 'stay' : 'susp';
      const zm = this.deckZ(k + 0.5, L);
      if (style !== 'stay' && style !== 'susp' || k % 2 === 0) for (const l of [-0.18, 0.18]) B.box(...P(k + 0.45, l - 0.05, -30).map((v, j) => j === 1 ? -0.6 : v), ...P(k + 0.55, l + 0.05, zm - 2).map((v, j) => j === 1 ? (zm - 2) * ZPX : v).map((v, j) => v), conc);
      for (const l of [-wid, wid]) {
        B.beam(P(k, l, z0 + 2.5), P(k + 1, l, z1 + 2.5), 0.02, white);
        if (style === 'truss') {
          const zt = s => this.deckZ(s, L) + 15 * smooth(Math.min(1, Math.min(s, L - s) / 0.6));
          B.beam(P(k, l, zt(k)), P(k + 1, l, zt(k + 1)), 0.04, steel);
          B.beam(P(k, l, z0), P(k + 0.5, l, zt(k + 0.5)), 0.03, steel); B.beam(P(k + 0.5, l, zt(k + 0.5)), P(k + 1, l, z1), 0.03, steel);
          if (k > 0) B.beam(P(k, l, z0), P(k, l, zt(k)), 0.03, steel);
        } else if (style === 'stay') {
          const sp = L / 2, zP = this.deckZ(sp, L) + 62;
          if (k <= sp && sp < k + 1) B.beam(P(sp, l, 0), P(sp, l, zP + 6), 0.09, white);
          for (let q = 1; q * 0.5 < L / 2 - 0.2; q++) for (const dir of [-1, 1]) { const sa = sp + dir * q * 0.5; if (sa >= k && sa < k + 1) B.beam(P(sp, l, zP - q * 2.2), P(sa, l, this.deckZ(sa, L) + 1), 0.012, white); }
        } else if (style === 'susp') {
          const sT1 = Math.max(1.5, Math.round(L * 0.2) + 0.5), sT2 = L - sT1, top = 16 + 70 + Math.min(30, L * 2), mid = (sT1 + sT2) / 2, half = (sT2 - sT1) / 2;
          const cable = s => s <= sT1 ? this.deckZ(s, L) + 2 + (top - this.deckZ(s, L) - 2) * (s / sT1) : s >= sT2 ? this.deckZ(s, L) + 2 + (top - this.deckZ(s, L) - 2) * ((L - s) / (L - sT2)) : 25 + (top - 25) * Math.pow((s - mid) / half, 2);
          for (const st of [sT1, sT2]) if (st >= k && st < k + 1) B.beam(P(st, l, 0), P(st, l, cable(st) + 6), 0.09, red);
          for (let q = 0; q < 4; q++) { const s0 = k + q / 4, s1 = k + (q + 1) / 4; B.beam(P(s0, l, cable(s0)), P(s1, l, cable(s1)), 0.025, red); if (s0 > sT1 && s0 < sT2) B.beam(P(s0, l, this.deckZ(s0, L) + 2), P(s0, l, cable(s0)), 0.008, red); }
        }
      }
    }
    // tunnel portals
    const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
    for (let i = 0; i < w.n; i++) {
      if (!w.tunnel[i]) continue;
      const x = i % S, y = (i / S) | 0, m = w.trackMask(x, y), kind = w.kind[i];
      for (let b = 0; b < 4; b++) {
        if (!(m & (1 << b))) continue;
        const j = w.idx(x + DX[b], y + DY[b]);
        if (w.tunnel[j]) continue;
        const ex = x + 0.5 + DX[b] * 0.5, ey = y + 0.5 + DY[b] * 0.5, gz = w.heightAt(ex, ey) * LV;
        const hw = (kind === K.MOTORWAY ? 1 : kind === K.HIGHWAY ? 0.92 : kind === K.RAIL ? 0.5 : 0.66) / 2 + 0.1;
        const ox = DX[b], oy = DY[b], px = -oy, py = ox;
        const Q = (o, s, h) => [ex + ox * o + px * s, gz + h, ey + oy * o + py * s];
        B.poly([Q(0, -hw, -0.1), Q(0, hw, -0.1), Q(0, hw, 0.48), Q(0, -hw, 0.48)], stone, Q(-1, 0, 0.2));
        B.poly([Q(-0.12, -hw, 0.48), Q(-0.12, hw, 0.48), Q(0, hw, 0.48), Q(0, -hw, 0.48)], stone, Q(-0.06, 0, 0));
        const ow = hw - 0.12, arch = [Q(0.005, -ow, 0)];
        for (let s = 0; s <= 8; s++) { const a = Math.PI - s / 8 * Math.PI; arch.push(Q(0.005, Math.cos(a) * ow, 0.2 + Math.sin(a) * 0.16)); }
        arch.push(Q(0.005, ow, 0));
        B.poly(arch, dark, Q(-1, 0, 0.2));
      }
    }
    // power poles and wires
    const pole = col3('#6d5a43').c;
    const wires = [];
    for (let i = 0; i < w.n; i++) {
      const k = w.kind[i];
      if (k !== K.POWER && k !== K.ROADPOWER) continue;
      const x = i % S, y = (i / S) | 0, gz = w.heightAt(x + 0.5, y + 0.5) * LV, hgt = 0.65;
      B.box(x + 0.48, gz, y + 0.48, x + 0.52, gz + hgt, y + 0.52, pole);
      B.box(x + 0.36, gz + hgt - 0.03, y + 0.485, x + 0.64, gz + hgt, y + 0.515, pole);
      const m = w.powerMask(x, y);
      if (m & 2) wires.push([x + 0.5, gz + hgt, y + 0.5, x + 1.5, w.heightAt(x + 1.5, y + 0.5) * LV + hgt, y + 0.5]);
      if (m & 4) wires.push([x + 0.5, gz + hgt, y + 0.5, x + 0.5, w.heightAt(x + 0.5, y + 1.5) * LV + hgt, y + 1.5]);
    }
    if (this.structMesh) { this.root.remove(this.structMesh); this.structMesh.geometry.dispose(); this.structMesh = null; }
    if (!B.empty) { this.structMesh = new THREE.Mesh(B.geometry(), this.mat.struct); this.structMesh.castShadow = true; this.structMesh.receiveShadow = true; this.root.add(this.structMesh); }
    if (this.wireMesh) { this.root.remove(this.wireMesh); this.wireMesh.geometry.dispose(); this.wireMesh = null; }
    if (wires.length) {
      const pos = [];
      for (const [ax, ay, az, bx, by, bz] of wires) for (const o of [-0.1, 0.1]) {
        let px = ax === bx ? o : 0, pz = ax === bx ? 0 : o;
        for (let s = 0; s < 6; s++) { const t0 = s / 6, t1 = (s + 1) / 6, sag = t => Math.sin(t * Math.PI) * 0.08; pos.push(ax + (bx - ax) * t0 + px, ay + (by - ay) * t0 - sag(t0), az + (bz - az) * t0 + pz, ax + (bx - ax) * t1 + px, ay + (by - ay) * t1 - sag(t1), az + (bz - az) * t1 + pz); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      this.wireMesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#2b2b2b' })); this.root.add(this.wireMesh);
    }
  }
  buildWater() {
    const w = this.w, S = w.size, pos = [];
    for (let i = 0; i < w.n; i++) {
      if (!w.terrain[i]) continue;
      const x = i % S, y = (i / S) | 0, e = 0.02;
      pos.push(x - e, WATER_Y, y - e, x - e, WATER_Y, y + 1 + e, x + 1 + e, WATER_Y, y - e, x + 1 + e, WATER_Y, y - e, x - e, WATER_Y, y + 1 + e, x + 1 + e, WATER_Y, y + 1 + e);
    }
    if (this.waterMesh) { this.root.remove(this.waterMesh); this.waterMesh.geometry.dispose(); this.waterMesh = null; }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    this.waterMesh = new THREE.Mesh(g, this.mat.water); this.waterMesh.receiveShadow = true; this.waterMesh.renderOrder = 2; this.root.add(this.waterMesh);
  }
  buildTrees() {
    const w = this.w, S = w.size, season = Spr.season(), spots = [];
    for (let i = 0; i < w.n; i++) {
      if (!w.trees[i] || w.terrain[i] || (w.kind[i] !== K.EMPTY && !w.tunnel[i])) continue;
      const x = i % S, y = (i / S) | 0, cnt = [0, 2, 3, 5][w.trees[i]], rnd = U.mulberry32(i * 31 + 7);
      for (let k = 0; k < cnt; k++) {
        const tx = x + 0.15 + rnd() * 0.7, ty = y + 0.15 + rnd() * 0.7, s = 0.8 + rnd() * 0.5, type = [0, 0, 1, 1, 1, 2, 3, 4][(rnd() * 8) | 0];
        spots.push([tx, w.heightAt(tx, ty) * LV, ty, s, type, rnd()]);
      }
    }
    if (!this.treeMeshes) {
      const trunk = new THREE.CylinderGeometry(0.02, 0.03, 0.2, 5); trunk.translate(0, 0.1, 0);
      const cone = new THREE.ConeGeometry(0.15, 0.48, 7); cone.translate(0, 0.34, 0);
      const blob = new THREE.IcosahedronGeometry(0.15, 1); blob.translate(0, 0.3, 0);
      const pop = new THREE.SphereGeometry(0.09, 7, 5); pop.scale(1, 2.6, 1); pop.translate(0, 0.38, 0);
      const mk = geo => { const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true }), 1); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.userData.shared = true; this.root.add(m); return m; };
      this.treeMeshes = { trunk: mk(trunk), cone: mk(cone), blob: mk(blob), pop: mk(pop) };
      this.treeMeshes.trunk.material.color.set('#6d4c2f');
    }
    const T = this.treeMeshes, lists = { cone: [], blob: [], pop: [] };
    for (const s of spots) lists[s[4] === 1 ? 'cone' : s[4] === 3 ? 'pop' : 'blob'].push(s);
    const ensure = (key, n) => {
      const m = T[key];
      if (m.instanceMatrix.count >= n) return m;
      this.root.remove(m); m.dispose();
      const nm = new THREE.InstancedMesh(m.geometry, m.material, Math.max(16, Math.ceil(n * 1.3)));
      nm.castShadow = true; nm.receiveShadow = true; nm.frustumCulled = false; nm.userData.shared = true; this.root.add(nm); T[key] = nm; return nm;
    };
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    const tr = ensure('trunk', spots.length);
    spots.forEach(([x, y, z, s], k) => { mtx.compose(p.set(x, y, z), q.identity(), sc.set(s, s, s)); tr.setMatrixAt(k, mtx); });
    tr.count = spots.length; tr.instanceMatrix.needsUpdate = true;
    const GREEN = ['#3f8f3a', '#4caf50', '#5a9e3a', '#2e7d32', '#558b2f'], AUT = ['#d4802a', '#c0392b', '#e6b422', '#b5651d', '#9c7c38'];
    for (const key of ['cone', 'blob', 'pop']) {
      const list = lists[key], m = ensure(key, list.length);
      list.forEach(([x, y, z, s, type, r], k) => {
        mtx.compose(p.set(x, y, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r * 6), sc.set(s, s, s)); m.setMatrixAt(k, mtx);
        let col = key === 'cone' ? (season === 3 ? '#4a6b52' : '#2f6b2a') : GREEN[(r * 5) | 0];
        if (key !== 'cone' && season === 2) col = AUT[(r * 5) | 0];
        if (key !== 'cone' && season === 3) col = '#a1938a';
        if (type === 4 && season === 0) col = '#f8bbd0';
        if (type === 2 && season !== 3) col = season === 2 ? '#e6b422' : '#8bc34a';
        m.setColorAt(k, c.set(col).offsetHSL(0, 0, (r - 0.5) * 0.06));
      });
      m.count = list.length; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  buildLamps() {
    const w = this.w, S = w.size, pts = [];
    for (let i = 0; i < w.n; i++) {
      if (!w.isRoad(i) || w.terrain[i] || w.tunnel[i]) continue;
      const x = i % S, y = (i / S) | 0, m = w.roadMask(x, y);
      if (((i * 2654435761) >>> 0) % 2) continue;
      const gz = w.heightAt(x + 0.5, y + 0.5) * LV;
      if (m === 5 || m === 1 || m === 4) { pts.push([x + 0.14, gz, y + 0.5]); pts.push([x + 0.86, gz, y + 0.5]); }
      else if (m === 10 || m === 2 || m === 8) { pts.push([x + 0.5, gz, y + 0.14]); pts.push([x + 0.5, gz, y + 0.86]); }
    }
    if (!this.lampMeshes) {
      const pole = new THREE.CylinderGeometry(0.008, 0.012, 0.36, 5); pole.translate(0, 0.18, 0);
      const head = new THREE.BoxGeometry(0.06, 0.025, 0.06); head.translate(0, 0.37, 0);
      this.lampHeadMat = new THREE.MeshStandardMaterial({ color: '#eceff1', emissive: new THREE.Color('#ffd27a'), emissiveIntensity: 0 });
      this.lampMeshes = { pole, head };
    }
    for (const key of ['poleMesh', 'headMesh']) if (this[key]) { this.root.remove(this[key]); this[key].dispose(); }
    const n = Math.max(1, pts.length);
    this.poleMesh = new THREE.InstancedMesh(this.lampMeshes.pole, new THREE.MeshStandardMaterial({ color: '#455a64' }), n);
    this.headMesh = new THREE.InstancedMesh(this.lampMeshes.head, this.lampHeadMat, n);
    const mtx = new THREE.Matrix4();
    pts.forEach(([x, y, z], k) => { mtx.makeTranslation(x, y, z); this.poleMesh.setMatrixAt(k, mtx); this.headMesh.setMatrixAt(k, mtx); });
    for (const m of [this.poleMesh, this.headMesh]) { m.count = pts.length; m.frustumCulled = false; m.userData.shared = true; this.root.add(m); }
    this.poleMesh.castShadow = true;
    // traffic lights at junctions: two poles per junction, the heads change color in updateDetails
    const tl = [];
    for (let i = 0; i < w.n; i++) {
      if (!w.isRoad(i) || w.terrain[i] || w.tunnel[i]) continue;
      const x = i % S, y = (i / S) | 0, m = w.roadMask(x, y);
      let c = 0; for (let k = 0; k < 4; k++) if (m & (1 << k)) c++;
      if (c < 3) continue;
      const gz = w.heightAt(x + 0.5, y + 0.5) * LV;
      tl.push([x + 0.16, gz, y + 0.16, 0, i], [x + 0.84, gz, y + 0.84, 1, i]);
    }
    this.trafficLights = tl;
    if (this.tlPole) { this.root.remove(this.tlPole); this.tlPole.dispose(); }
    const pg = new THREE.CylinderGeometry(0.008, 0.01, 0.3, 5); pg.translate(0, 0.15, 0);
    this.tlPole = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: '#37474f' }), Math.max(1, tl.length));
    tl.forEach(([x, y, z], k) => { mtx.makeTranslation(x, y, z); this.tlPole.setMatrixAt(k, mtx); });
    this.tlPole.count = tl.length; this.tlPole.frustumCulled = false; this.tlPole.userData.shared = true; this.root.add(this.tlPole);
  }

  // ---------- moving things ----------
  buildDynamic() {
    const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    const mk = (n, color, opts = {}) => { const { shadow, ...mo } = opts; const m = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.2, ...mo }), n); m.frustumCulled = false; m.castShadow = !!shadow; m.setColorAt(0, new THREE.Color(1, 1, 1)); m.count = 0; m.userData.shared = true; this.root.add(m); return m; };
    this.dyn = {
      body: mk(4000, '#ffffff'), cab: mk(4000, '#ffffff'), light: mk(4000, '#fff4d6', { emissive: new THREE.Color('#fff4d6'), emissiveIntensity: 1 }),
      train: mk(600, '#ffffff', { shadow: true }), ship: mk(300, '#ffffff', { shadow: true }), plane: mk(200, '#eceff1', { shadow: true }),
      fire: mk(400, '#ff7a1a', { emissive: new THREE.Color('#ff5a00'), emissiveIntensity: 1.6, transparent: true, opacity: 0.85 }),
      people: mk(2000, '#ffffff'), heads: mk(2000, '#f1c27d'), fun: mk(400, '#ffffff', { shadow: true }),
      signal: mk(2000, '#ffffff', { emissive: new THREE.Color('#222222') }),
    };
    this.pools = {};
    // smoke and warning bolts are sprites
    const smokeTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    const boltTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#ffd400'; g.strokeStyle = '#000'; g.lineWidth = 3; g.beginPath(); g.moveTo(38, 4); g.lineTo(14, 36); g.lineTo(30, 36); g.lineTo(22, 60); g.lineTo(50, 24); g.lineTo(34, 24); g.closePath(); g.fill(); g.stroke(); return new THREE.CanvasTexture(c); })();
    this.smokePool = []; this.boltPool = [];
    for (let k = 0; k < 180; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: '#d0d0d0', transparent: true, depthWrite: false })); s.visible = false; this.root.add(s); this.smokePool.push(s); }
    for (let k = 0; k < 80; k++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: boltTex, transparent: true })); s.visible = false; s.renderOrder = 12; this.root.add(s); this.boltPool.push(s); }
  }
  updateCars(t) {
    const w = this.w, S = w.size, D = this.dyn, T = this.target, hi = this.env.detail !== 'low';
    const R = Math.min(64, Math.max(14, 34 / this.cam.z));
    const x0 = Math.max(0, Math.floor(T.x - R)), x1 = Math.min(S - 1, Math.ceil(T.x + R)), y0 = Math.max(0, Math.floor(T.z - R)), y1 = Math.min(S - 1, Math.ceil(T.z + R));
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    const ends = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
    let n = 0, nl = 0;
    const night = this.env.night > 0.25;
    const COLS = ['#e53935', '#1e88e5', '#fdd835', '#fafafa', '#43a047', '#8e24aa', '#424242'];
    for (let y = y0; y <= y1 && n < 3900; y++) for (let x = x0; x <= x1 && n < 3900; x++) {
      const i = y * S + x;
      if (!w.isWay(i) || w.traffic[i] <= 25 || w.tunnel[i]) continue;
      const mask = w.roadMask(x, y), arms = [];
      for (let k = 0; k < 4; k++) if (mask & (1 << k)) arms.push(k);
      if (!arms.length) continue;
      const kind = w.kind[i], hwy = kind === K.HIGHWAY, mwy = kind === K.MOTORWAY, big = hwy || mwy;
      let cnt = w.traffic[i] < 90 ? 1 : w.traffic[i] < 170 ? 2 : 3; if (hwy) cnt += 1; if (mwy) cnt += 2; if (!hi) cnt = 1;
      const onBridge = w.terrain[i] === 1;
      for (let cI = 0; cI < cnt; cI++) {
        const h = (i * 37 + cI * 101) & 0xffff, a = arms[h % arms.length];
        let b = arms[(h >> 4) % arms.length];
        if (big && arms.length === 2) b = arms[(arms.indexOf(a) + 1) % 2];
        if (b === a && arms.length > 1) b = arms[(arms.indexOf(a) + 1) % arms.length];
        const tt = (t * (mwy ? 1.1 : hwy ? 0.9 : 0.45) + (h % 97) / 97) % 1;
        if (a === b && tt >= 0.5) continue;
        let p0, p1, f;
        if (tt < 0.5) { p0 = ends[a]; p1 = [0.5, 0.5]; f = tt * 2; } else { p0 = [0.5, 0.5]; p1 = ends[b]; f = (tt - 0.5) * 2; }
        let dx = p1[0] - p0[0], dy = p1[1] - p0[1]; const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
        const lane = mwy ? [0.12, 0.25, 0.38][cI % 3] : hwy ? (cI % 2 ? 0.33 : 0.16) : 0.11;
        // drive on the right: offset to the right of the driving direction
        const fx = x + p0[0] + (p1[0] - p0[0]) * f - dy * lane, fy = y + p0[1] + (p1[1] - p0[1]) * f + dx * lane;
        const gz = onBridge ? this.deckAt(i, fx, fy) * ZPX + 0.005 : w.heightAt(fx, fy) * LV;
        const type = big ? (h % 4 === 0 ? 'truck' : 'car') : (w.covTransit[i] > 20 && h % 11 === 0) ? 'bus' : (w.covGarbage[i] > 20 && h % 13 === 0) ? 'garbage' : h % 7 === 0 ? 'van' : 'car';
        const L = { truck: 0.3, bus: 0.32, garbage: 0.24, van: 0.2, car: 0.16 }[type], H = { truck: 0.1, bus: 0.11, garbage: 0.1, van: 0.09, car: 0.05 }[type], W = type === 'car' ? 0.085 : 0.095;
        q.setFromAxisAngle(up, Math.atan2(-dy, dx));
        mtx.compose(p.set(fx, gz, fy), q, sc.set(L, H, W)); D.body.setMatrixAt(n, mtx);
        D.body.setColorAt(n, c.set(type === 'car' ? COLS[h % COLS.length] : type === 'bus' ? '#fbc02d' : type === 'garbage' ? '#43a047' : type === 'truck' ? '#eceff1' : '#f5f5f5'));
        if (type === 'car') { mtx.compose(p.set(fx - dx * 0.01, gz + H, fy - dy * 0.01), q, sc.set(L * 0.55, 0.035, W * 0.9)); }
        else if (type === 'bus') { mtx.compose(p.set(fx, gz + H * 0.45, fy), q, sc.set(L * 1.01, H * 0.28, W * 1.02)); }
        else { mtx.compose(p.set(fx + dx * L * 0.38, gz, fy + dy * L * 0.38), q, sc.set(L * 0.25, H * 0.92, W * 1.02)); }
        D.cab.setMatrixAt(n, mtx);
        D.cab.setColorAt(n, c.set(type === 'truck' ? '#c62828' : type === 'car' ? '#2b3a46' : '#37474f'));
        if (night) { mtx.compose(p.set(fx + dx * L * 0.51, gz + 0.025, fy + dy * L * 0.51), q, sc.set(0.01, 0.018, W * 0.8)); D.light.setMatrixAt(nl++, mtx); }
        n++;
      }
    }
    D.body.count = n; D.cab.count = n; D.light.count = nl;
    for (const m of [D.body, D.cab, D.light]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  updateTrainsAndShips(dt, t) {
    const w = this.w, D = this.dyn, mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    this.updateTrains(dt);
    let n = 0;
    for (const tr of this.trains) for (let cI = 0; cI <= tr.cars && n < 590; cI++) {
      const { k, p: pp } = this.trainPos(tr, cI * 0.45), [fx, fy, dx, dy] = this.segPoint(tr.path[k], pp), i = Math.floor(fy) * w.size + Math.floor(fx);
      if (w.tunnel[i]) continue;
      const gz = w.terrain[i] === 1 ? this.deckAt(i, fx, fy) * ZPX : w.heightAt(fx, fy) * LV;
      q.setFromAxisAngle(up, Math.atan2(-dy, dx));
      mtx.compose(p.set(fx, gz + 0.02, fy), q, sc.set(0.4, cI === 0 ? 0.16 : 0.15, 0.13)); D.train.setMatrixAt(n, mtx);
      D.train.setColorAt(n, c.set(cI === 0 ? '#c62828' : tr.freight ? ['#c62828', '#1565c0', '#2e7d32', '#ef6c00', '#6d4c41'][(tr.seed + cI) % 5] : '#eceff1'));
      n++;
    }
    D.train.count = n; D.train.instanceMatrix.needsUpdate = true; if (D.train.instanceColor) D.train.instanceColor.needsUpdate = true;
    // ships: hull + superstructure as two boxes
    this.updateShips(dt);
    n = 0;
    for (const sh of this.ships) {
      if (n > 290) break;
      const fx = sh.x + 0.5 + (sh.nx - sh.x) * Math.min(1, sh.prog), fy = sh.y + 0.5 + (sh.ny - sh.y) * Math.min(1, sh.prog);
      q.setFromAxisAngle(up, Math.atan2(-sh.dy, sh.dx));
      const dims = [[0.75, 0.1, 0.22], [0.55, 0.09, 0.2], [0.22, 0.05, 0.08], [0.16, 0.04, 0.07]][sh.type];
      mtx.compose(p.set(fx, WATER_Y - 0.03, fy), q, sc.set(...dims)); D.ship.setMatrixAt(n, mtx);
      D.ship.setColorAt(n++, c.set(sh.type === 0 ? ['#8e2a2a', '#1f3b70', '#2e5d32', '#424242'][sh.seed & 3] : '#fafafa'));
      if (sh.type === 0) { mtx.compose(p.set(fx + sh.dx * 0.08, WATER_Y + 0.07, fy + sh.dy * 0.08), q, sc.set(0.45, 0.09, 0.18)); D.ship.setMatrixAt(n, mtx); D.ship.setColorAt(n++, c.set(ACCENT_3D[sh.seed & 3])); }
      else if (sh.type === 1) { mtx.compose(p.set(fx, WATER_Y + 0.07, fy), q, sc.set(0.36, 0.1, 0.16)); D.ship.setMatrixAt(n, mtx); D.ship.setColorAt(n++, c.set('#1e88e5')); }
      else if (sh.type === 2) { mtx.compose(p.set(fx, WATER_Y + 0.02, fy), q, sc.set(0.02, 0.5, 0.012)); D.ship.setMatrixAt(n, mtx); D.ship.setColorAt(n++, c.set('#5d4037')); mtx.compose(p.set(fx - sh.dx * 0.05, WATER_Y + 0.12, fy - sh.dy * 0.05), q, sc.set(0.1, 0.36, 0.01)); D.ship.setMatrixAt(n, mtx); D.ship.setColorAt(n++, c.set(['#ffffff', '#ffeb3b', '#ef5350', '#4fc3f7'][sh.seed & 3])); }
    }
    D.ship.count = n; D.ship.instanceMatrix.needsUpdate = true; if (D.ship.instanceColor) D.ship.instanceColor.needsUpdate = true;
    // planes on the runways
    n = 0;
    for (const rw of this.runways) {
      if (rw.level < 1) continue;
      const count = rw.level >= 3 ? 3 : rw.level >= 2 ? 2 : 1, big = rw.level >= 2 ? 1.5 : 0.9, ground = w.heightAt(rw.a[0], rw.a[1]) * LV;
      const dx = rw.b[0] - rw.a[0], dy = rw.b[1] - rw.a[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
      for (let k = 0; k < count && n < 190; k++) {
        const ph = (t / 22 + k / count + rw.a[0] * 0.013) % 1, landing = k % 2 === 1, qq = landing ? 1 - ph : ph;
        let s, z;
        if (qq < 0.45) { const r = qq / 0.45; s = r * r * len * 0.75; z = 0; } else { const r = (qq - 0.45) / 0.55; s = len * 0.75 + r * 40; z = r * r * 6; }
        const x = rw.a[0] + ux * s, y = rw.a[1] + uy * s, dirx = landing ? -ux : ux, diry = landing ? -uy : uy;
        q.setFromAxisAngle(up, Math.atan2(-diry, dirx));
        const y3 = ground + 0.06 + z;
        mtx.compose(p.set(x, y3, y), q, sc.set(0.5 * big, 0.08 * big, 0.08 * big)); D.plane.setMatrixAt(n++, mtx);
        mtx.compose(p.set(x, y3 + 0.02 * big, y), q, sc.set(0.12 * big, 0.015 * big, 0.6 * big)); D.plane.setMatrixAt(n++, mtx);
        mtx.compose(p.set(x - dirx * 0.22 * big, y3 + 0.02 * big, y - diry * 0.22 * big), q, sc.set(0.07 * big, 0.14 * big, 0.015 * big)); D.plane.setMatrixAt(n++, mtx);
      }
    }
    D.plane.count = n; D.plane.instanceMatrix.needsUpdate = true;
  }
  updateEffects(t) {
    const w = this.w, S = w.size, T = this.target, D = this.dyn;
    // chimney smoke near the camera
    const near = (this.smokeSources || []).filter(s => Math.abs(s[0] - T.x) < 40 && Math.abs(s[2] - T.z) < 40).slice(0, 60);
    let k = 0;
    for (const [x, y, z, id] of near) for (let j = 0; j < 3; j++) {
      const sp = this.smokePool[k++]; if (!sp) break;
      const f = (t * 0.25 + j / 3 + (id % 13) * 0.07) % 1;
      sp.position.set(x + f * 0.4, y + 0.05 + f * 1.1, z + f * 0.2); const sz = 0.18 + f * 0.5; sp.scale.set(sz, sz, 1);
      sp.material.opacity = 0.55 * (1 - f); sp.visible = true;
    }
    for (; k < this.smokePool.length; k++) this.smokePool[k].visible = false;
    // warning bolts for buildings without power (blinking)
    k = 0;
    if (Math.floor(t * 2) % 2 === 0) for (const [x, y, z] of this.boltSpots || []) { if (k >= this.boltPool.length) break; if (Math.abs(x - T.x) > 45 || Math.abs(z - T.z) > 45) continue; const b = this.boltPool[k++]; b.position.set(x, y + 0.2, z); b.scale.set(0.35, 0.35, 1); b.visible = true; }
    for (; k < this.boltPool.length; k++) this.boltPool[k].visible = false;
    // fires
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    let n = 0;
    if (t - (this.lastFireScan || -9) > 0.5) { this.lastFireScan = t; this.fireTiles = []; for (let i = 0; i < w.n; i++) if (w.fire[i]) this.fireTiles.push(i); }
    for (const i of this.fireTiles || []) {
      if (n > 390) break;
      const x = i % S, y = (i / S) | 0, gz = w.tileMax(i) * LV;
      for (let j = 0; j < 3; j++) { const fl = 0.6 + 0.4 * Math.abs(Math.sin(t * 9 + j * 2.1 + i)); mtx.compose(p.set(x + 0.25 + j * 0.25, gz, y + 0.5 + (j - 1) * 0.15), q, sc.set(0.16, 0.5 * fl, 0.16)); D.fire.setMatrixAt(n++, mtx); }
    }
    D.fire.count = n; D.fire.instanceMatrix.needsUpdate = true;
  }

  // ---------- small moving details: people, traffic lights, helicopters, balloons, cranes, wheels ----------
  pool(name, n, make) {
    const P = this.pools[name] || (this.pools[name] = []);
    while (P.length < n) { const o = make(); o.visible = false; this.root.add(o); P.push(o); }
    return P;
  }
  updateDetails(t) {
    const w = this.w, S = w.size, T = this.target, D = this.dyn, fx = this.fx || {};
    const near = (x, z, r) => Math.abs(x - T.x) < r && Math.abs(z - T.z) < r;
    const hi = this.env.detail === 'high', close = this.perspective || this.cam.z >= 0.8;
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    const PCOL = ['#e53935', '#1e88e5', '#fdd835', '#8e24aa', '#43a047', '#fafafa', '#ff7043'];
    // people on the sidewalks, in parks and at stops
    let n = 0;
    const person = (x, y, z, h) => { if (n >= 1990) return; mtx.compose(p.set(x, y, z), q.identity(), sc.set(0.03, 0.075, 0.03)); D.people.setMatrixAt(n, mtx); D.people.setColorAt(n, c.set(PCOL[h % PCOL.length])); mtx.compose(p.set(x, y + 0.075, z), q, sc.set(0.024, 0.024, 0.024)); D.heads.setMatrixAt(n, mtx); n++; };
    if (hi && close) {
      const R = this.perspective ? 30 : Math.min(30, 22 / this.cam.z);
      const x0 = Math.max(0, Math.floor(T.x - R)), x1 = Math.min(S - 1, Math.ceil(T.x + R)), y0 = Math.max(0, Math.floor(T.z - R)), y1 = Math.min(S - 1, Math.ceil(T.z + R));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * S + x;
        if (!w.isRoad(i) || w.traffic[i] <= 15 || w.terrain[i] || w.tunnel[i]) continue;
        const m = w.roadMask(x, y), alongV = (m & 5) && !(m & 10), alongU = (m & 10) && !(m & 5);
        if (!alongV && !alongU) continue;
        const hsh = (i * 2654435761) >>> 0, cnt = w.traffic[i] > 90 ? 2 : 1;
        for (let k = 0; k < cnt; k++) {
          const hk = (hsh >>> (k * 5)) & 31, dir = hk % 2 ? 1 : -1, lat = hk % 4 < 2 ? 0.15 : 0.85, b = (((t * 0.07 * dir + hk / 31) % 1) + 1) % 1;
          const px = alongV ? x + lat : x + b, pz = alongV ? y + b : y + lat;
          person(px, w.heightAt(px, pz) * LV, pz, hk);
        }
      }
      for (const [x, y, z, size, key, id] of fx.crowds || []) {
        if (!near(x, z, R)) continue;
        const cnt = key === 'busstop' || key === 'subwaystation' ? 3 : Math.min(10, size * 2);
        for (let k = 0; k < cnt; k++) {
          const hk = (id * 13 + k * 29) & 255;
          let a, b;
          if (key === 'busstop') { a = 0.3 + k * 0.14; b = 0.75; }
          else { const ph = (t * 0.03 * (hk % 2 ? 1 : -1) + hk / 255) % 1; a = 0.1 + (hk % 7) / 7 * (size - 0.2); b = ((ph + 1) % 1) * (size - 0.2) + 0.1; if (hk % 3 === 0) [a, b] = [b, a]; }
          person(x + a, y, z + b, hk);
        }
      }
    }
    D.people.count = n; D.heads.count = n;
    for (const m of [D.people, D.heads]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    // traffic light heads
    n = 0;
    for (const [x, y, z, axis, i] of this.trafficLights || []) {
      if (n >= 1990 || !near(x, z, 60)) continue;
      const ph = (t * 0.2 + (((i * 2654435761) >>> 0) % 10) / 10 + axis * 0.5) % 1, col = ph < 0.45 ? '#43ff64' : ph < 0.5 ? '#ffd600' : '#ff3d3d';
      mtx.compose(p.set(x, y + 0.3, z), q.identity(), sc.set(0.03, 0.05, 0.03)); D.signal.setMatrixAt(n, mtx); D.signal.setColorAt(n++, c.set(col));
    }
    D.signal.count = n; D.signal.instanceMatrix.needsUpdate = true; if (D.signal.instanceColor) D.signal.instanceColor.needsUpdate = true;
    // race cars and roller coasters
    n = 0;
    for (const [ax, base, ay, [cx, cy, rx, ry]] of fx.races || []) for (let k = 0; k < 5; k++) {
      const th = t * (0.55 + k * 0.03) + k * 1.25, x = ax + cx + Math.cos(th) * rx, z = ay + cy + Math.sin(th) * ry;
      let dx = -Math.sin(th) * rx, dz = Math.cos(th) * ry; const l = Math.hypot(dx, dz); dx /= l; dz /= l;
      q.setFromAxisAngle(up, Math.atan2(-dz, dx)); mtx.compose(p.set(x, base + 0.01, z), q, sc.set(0.16, 0.045, 0.08)); D.fun.setMatrixAt(n, mtx); D.fun.setColorAt(n++, c.set(PCOL[k]));
    }
    for (const [ax, base, ay, pts] of fx.coasters || []) {
      const N = pts.length, s0 = (t * 3) % N;
      for (let k = 0; k < 3; k++) {
        const sx = (s0 - k * 0.35 + N) % N, i0 = Math.floor(sx), f = sx - i0, a = pts[i0], b = pts[(i0 + 1) % N];
        const x = ax + a[0] + (b[0] - a[0]) * f, z = ay + a[1] + (b[1] - a[1]) * f, y = base + (a[2] + (b[2] - a[2]) * f) * ZPX;
        q.setFromAxisAngle(up, Math.atan2(-(b[1] - a[1]), b[0] - a[0])); mtx.compose(p.set(x, y + 0.02, z), q, sc.set(0.12, 0.06, 0.07)); D.fun.setMatrixAt(n, mtx); D.fun.setColorAt(n++, c.set(['#fdd835', '#1e88e5', '#43a047'][k]));
      }
    }
    // birds: small flocks over the city by day
    if (hi && this.env.night < 0.5) for (let f = 0; f < 3; f++) {
      const a = t * 0.05 + f * 2.1, bx = T.x + Math.cos(a) * 14, bz = T.z + Math.sin(a * 1.3) * 10, dx = -Math.sin(a), dz = Math.cos(a * 1.3) * 1.3, l = Math.hypot(dx, dz) || 1;
      for (let k = 0; k < 5; k++) {
        const side = k % 2 ? 1 : -1, back = Math.ceil(k / 2) * 0.35;
        const x = bx - dx / l * back + dz / l * side * back * 0.6, z = bz - dz / l * back - dx / l * side * back * 0.6, flap = 0.6 + 0.4 * Math.sin(t * 10 + k);
        q.setFromAxisAngle(up, Math.atan2(-dz, dx)); mtx.compose(p.set(x, this.groundY + 3 + f * 0.6, z), q, sc.set(0.05, 0.01, 0.2 * flap)); D.fun.setMatrixAt(n, mtx); D.fun.setColorAt(n++, c.set('#263238'));
      }
    }
    D.fun.count = n; D.fun.instanceMatrix.needsUpdate = true; if (D.fun.instanceColor) D.fun.instanceColor.needsUpdate = true;
    // wind turbines and windmills
    const rot = (fx.rotors || []).filter(r => near(r[0], r[2], 50)).slice(0, 60);
    const RP = this.pool('rotor', rot.length, () => {
      const g = new THREE.Group(), hub = new THREE.Group(); g.add(hub);
      for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.42, 0.012), new THREE.MeshStandardMaterial({ color: '#fafafa' })); b.position.y = 0.21; const arm = new THREE.Group(); arm.rotation.z = k * Math.PI * 2 / 3; arm.add(b); hub.add(arm); }
      g.userData.hub = hub; return g;
    });
    RP.forEach((g, k) => {
      const r = rot[k]; if (!r) { g.visible = false; return; }
      const mill = r[3] === 'mill', arms = g.userData.hub.children;
      arms.forEach((arm, j) => { arm.visible = mill || j < 3; arm.rotation.z = j * Math.PI * 2 / (mill ? 4 : 3); arm.children[0].scale.set(mill ? 2.4 : 1, mill ? 1.2 : 1, 1); arm.children[0].material.color.set(mill ? '#f2ead8' : '#fafafa'); });
      g.position.set(r[0], r[1], r[2]); g.rotation.y = Math.PI / 4;
      g.userData.hub.rotation.z = t * (mill ? 0.8 : 2.2) + r[4]; g.visible = true;
    });
    // Ferris wheel: the ring turns, the cabins stay upright
    const WP = this.pool('wheel', (fx.wheels || []).length, () => {
      const g = new THREE.Group(), ring = new THREE.Group();
      ring.add(new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.022, 6, 40), new THREE.MeshStandardMaterial({ color: '#eceff1' })));
      for (let k = 0; k < 12; k++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.95, 0.008), new THREE.MeshStandardMaterial({ color: '#cfd8dc' })); s.position.set(Math.cos(k / 12 * Math.PI * 2) * 0.475, Math.sin(k / 12 * Math.PI * 2) * 0.475, 0); s.rotation.z = k / 12 * Math.PI * 2 - Math.PI / 2; ring.add(s); }
      g.add(ring); g.userData.ring = ring; g.userData.cabins = [];
      for (let k = 0; k < 12; k++) { const cb = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 0.09), new THREE.MeshStandardMaterial({ color: ACCENT_3D[k & 3] })); g.add(cb); g.userData.cabins.push(cb); }
      return g;
    });
    WP.forEach((g, k) => {
      const wv = (fx.wheels || [])[k]; if (!wv) { g.visible = false; return; }
      g.position.set(wv[0], wv[1], wv[2]); g.visible = true;
      const a0 = t * 0.15; g.userData.ring.rotation.z = a0;
      g.userData.cabins.forEach((cb, j) => { const a = a0 + j / 12 * Math.PI * 2; cb.position.set(Math.cos(a) * 0.95, Math.sin(a) * 0.95 - 0.06, 0); });
    });
    // helicopters
    const heli = (fx.helis || []).filter(h => near(h[0], h[2], 60)).slice(0, 8);
    const HP = this.pool('heli', heli.length, () => {
      const g = new THREE.Group(), cols = ['#c62828', '#1565c0', '#fafafa', '#f9a825'];
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: cols[(Math.random() * 4) | 0] })); g.add(body);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.02, 0.02), body.material); tail.position.set(-0.16, 0.02, 0); g.add(tail);
      const rotor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.005, 0.025), new THREE.MeshStandardMaterial({ color: '#37474f' })); rotor.position.y = 0.06; g.add(rotor);
      g.userData.rotor = rotor; g.children.forEach(m => { m.castShadow = true; }); return g;
    });
    HP.forEach((g, k) => {
      const h = heli[k]; if (!h) { g.visible = false; return; }
      const [hx, hy, hz, id] = h, ph = (t / 26 + (id % 13) * 0.077) % 1, r = (3.5 + (id % 5)) * 0.7, wd = id % 2 ? 1 : -1;
      let x = hx, z = hz, y;
      if (ph < 0.15) y = hy + ph / 0.15 * 1.3; else if (ph > 0.85) y = hy + (1 - ph) / 0.15 * 1.3;
      else { const a = (ph - 0.15) / 0.7 * Math.PI * 2 * wd, kk = Math.sin((ph - 0.15) / 0.7 * Math.PI); x = hx + (Math.cos(a) - 1) * r * kk; z = hz + Math.sin(a) * r * kk; y = hy + 1.3 + kk * 0.8; g.rotation.y = -a - Math.PI / 2 * wd; }
      g.position.set(x, y, z); g.userData.rotor.rotation.y = t * 25; g.visible = true;
    });
    // hot-air balloons
    const bl = []; for (const b of fx.balloons || []) for (let k = 0; k < 3; k++) bl.push([b, k]);
    const BP = this.pool('balloon', bl.length, () => {
      const g = new THREE.Group(), cols = [['#e53935', '#fdd835'], ['#1e88e5', '#ffffff'], ['#43a047', '#ff7043']][this.pools.balloon ? this.pools.balloon.length % 3 : 0];
      const env = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 9), new THREE.MeshStandardMaterial({ color: cols[0] })); env.scale.y = 1.2; env.position.y = 0.42; g.add(env);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.1, 12, 1, true), new THREE.MeshStandardMaterial({ color: cols[1] })); band.position.y = 0.42; g.add(band);
      const basket = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.08), new THREE.MeshStandardMaterial({ color: '#8d6e63' })); g.add(basket);
      g.children.forEach(m => { m.castShadow = true; }); return g;
    });
    BP.forEach((g, k) => {
      const e = bl[k]; if (!e) { g.visible = false; return; }
      const [[bx, base, bz, id], j] = e, ph = (t / 70 + j / 3 + id * 0.01) % 1;
      const upA = ph < 0.1 ? ph / 0.1 : ph > 0.9 ? (1 - ph) / 0.1 : 1;
      const du = (ph - 0.1) * 18 * (j % 2 ? 1 : -0.6), dv = Math.sin(ph * 6 + j) * 3 - (ph - 0.1) * 8;
      g.position.set(bx + Math.max(0, du) * upA * 0.7, base + 0.2 + upA * (2.3 + j * 0.6), bz + dv * upA * 0.7); g.visible = true;
    });
    // construction cranes (for 14 seconds after a building grew)
    const cr = [];
    for (const [i, cn] of this.cranes || []) { if ((this.nowT || 0) - cn.t > 14) { this.cranes.delete(i); continue; } if (near(cn.x, cn.z, 50)) cr.push([i, cn]); }
    const CP = this.pool('crane', Math.min(30, cr.length), () => {
      const g = new THREE.Group(), y = new THREE.MeshStandardMaterial({ color: '#f9a825' });
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1, 0.05), y); tower.position.y = 0.5; g.add(tower);
      const jib = new THREE.Group(); const arm = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.04, 0.04), y); arm.position.x = 0.25; jib.add(arm);
      const cw = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.07), new THREE.MeshStandardMaterial({ color: '#616161' })); cw.position.x = -0.18; jib.add(cw);
      const hook = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.3, 0.006), new THREE.MeshStandardMaterial({ color: '#424242' })); hook.position.set(0.5, -0.15, 0); jib.add(hook);
      g.add(jib); g.userData.tower = tower; g.userData.jib = jib; g.children.forEach(m => { m.castShadow = true; }); return g;
    });
    CP.forEach((g, k) => {
      const e = cr[k]; if (!e) { g.visible = false; return; }
      const [i, cn] = e, H = cn.h + 0.45, side = i % 2;
      g.position.set(cn.x + (side ? 0.92 : 0.08), cn.y, cn.z + (side ? 0.08 : 0.92));
      g.userData.tower.scale.y = H; g.userData.tower.position.y = H / 2; g.userData.jib.position.y = H; g.userData.jib.rotation.y = Math.sin(t * 0.4 + i) * 0.9 + (side ? Math.PI : 0); g.visible = true;
    });
  }

  // ---------- light: day, night, dusk ----------
  updateLight() {
    const e = this.env, n = e.night, warm = e.warm, T = this.target;
    const elev = 0.2 + (1 - n) * 0.55; // a lower sun makes the slopes of the hills visible
    const dir = new THREE.Vector3(-0.55, Math.sin(elev) * 1.2, -0.75).normalize();
    this.sun.position.copy(T).addScaledVector(dir, 120);
    this.sun.target.position.copy(T); this.sun.target.updateMatrixWorld();
    const half = U.clamp(28 / this.cam.z, 14, 90);
    const sc = this.sun.shadow.camera;
    if (sc.right !== half) { sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 1; sc.far = 300; sc.updateProjectionMatrix(); }
    this.sun.intensity = 2.6 * (1 - n * 0.92);
    this.sun.color.set('#fff2dc').lerp(new THREE.Color('#ff9a5a'), warm * 0.8);
    this.hemi.intensity = 0.48 - n * 0.3;
    this.hemi.color.set('#cfe6ff').lerp(new THREE.Color('#4a5f9a'), n);
    this.skyCol.set('#9fc9ec').lerp(new THREE.Color('#f3a66c'), warm * 0.6).lerp(new THREE.Color('#0b1424'), n);
    const W = e.weather || {};
    const fogNear = W.fog > 0.05 ? 20 + (1 - W.fog) * 120 : 160 / Math.min(2, this.cam.z), fogFar = W.fog > 0.05 ? 60 + (1 - W.fog) * 200 : 520 / Math.min(2, this.cam.z);
    this.scene.fog.near = this.perspective ? fogNear : 1e4; this.scene.fog.far = this.perspective ? fogFar : 2e4;
    this.scene.fog.color.copy(this.skyCol).lerp(new THREE.Color('#d0d6dd'), W.fog || 0);
    const glow = Math.min(1, n * 1.2);
    this.mat.light.opacity = glow;
    if (this.lampHeadMat) this.lampHeadMat.emissiveIntensity = glow * 3;
    for (const ch of this.chunks) ch.mat.emissiveIntensity = glow * 0.5;
    this.dyn.light.visible = glow > 0.2;
    this.mat.water.color.set('#2f73b0').lerp(new THREE.Color('#0f2640'), n);
    const shadows = e.detail !== 'low';
    if (this.three.shadowMap.enabled !== shadows) { this.three.shadowMap.enabled = shadows; this.sun.castShadow = shadows; for (const m of [this.mat.solid, this.mat.deco, this.mat.struct]) m.needsUpdate = true; for (const ch of this.chunks) ch.mat.needsUpdate = true; }
  }

  // ---------- rain, snow and fog on the 2D layer above the 3D view ----------
  drawWeather2D(t) {
    const g = this.g, cv = this.cv, W = this.env.weather || {};
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    const Wd = cv.width, Hd = cv.height;
    if (W.rain > 0.02) {
      g.fillStyle = `rgba(60,70,90,${0.12 * W.rain})`; g.fillRect(0, 0, Wd, Hd);
      g.strokeStyle = 'rgba(200,215,235,0.45)'; g.lineWidth = 1; g.beginPath();
      for (let k = 0, n = Math.round(260 * W.rain); k < n; k++) { const x = ((k * 97.3 + t * 260) % (Wd + 100)) - 50, y = ((k * 57.1 + t * 900 + k * k) % (Hd + 40)) - 20; g.moveTo(x, y); g.lineTo(x - 4, y + 14); }
      g.stroke();
    }
    if (W.snow > 0.02) { g.fillStyle = 'rgba(255,255,255,0.85)'; for (let k = 0, n = Math.round(220 * W.snow); k < n; k++) { const x = ((k * 97.3 + Math.sin(t + k) * 20) % Wd + Wd) % Wd, y = ((k * 57.1 + t * 60 + k * k) % (Hd + 20)) - 10; g.fillRect(x, y, 2, 2); } }
    if (W.fog > 0.02 && !this.perspective) { g.fillStyle = `rgba(225,230,236,${0.32 * W.fog})`; g.fillRect(0, 0, Wd, Hd); }
    if (W.clouds > 0.3 && !W.rain) { g.fillStyle = `rgba(80,90,110,${0.08 * W.clouds})`; g.fillRect(0, 0, Wd, Hd); }
  }

  render(t) {
    const w = this.w;
    const dt = this.lastT ? Math.min(0.25, t - this.lastT) : 0; this.lastT = t;
    this.nowT = t;
    const seasonChanged = Spr.season() !== this.season;
    // the city changes often (it grows every game day): rebuild at most a few times per second
    if (seasonChanged || this.garbageSeen !== this.garbageOn || (this.builtVersion !== w.version && t - (this.lastBuild || -9) > 0.35)) {
      this.lastBuild = t;
      this.updateWater();
      const th = this.hash(w.H, w.terrain);
      if (th !== this.terrainHash) { this.terrainHash = th; this.terrainGeometry(); }
      this.updateAirRoles();
      this.garbageSeen = this.garbageOn;
      this.paintGround(seasonChanged);
      if (seasonChanged) { for (const m of this.models.values()) for (const key in m.meshes) { this.root.remove(m.meshes[key]); m.meshes[key].dispose(); } this.models = new Map(); this.treeHash = null; }
      this.rebuildObjects();
      this.builtVersion = w.version;
    }
    this.subwayView = !!this.subwayTool || this.overlay === 'transit';
    this.updateCamera(dt);
    this.updateOverlay();
    this.updateLight();
    const detail = this.env.detail !== 'low';
    const near = this.perspective || this.cam.z >= 0.42;
    for (const m of this.models.values()) { if (m.meshes.deco) m.meshes.deco.visible = near; if (m.meshes.sign) m.meshes.sign.visible = near; }
    this.updateCars(t);
    if (detail) this.updateTrainsAndShips(dt, t); else { this.dyn.train.count = 0; this.dyn.ship.count = 0; this.dyn.plane.count = 0; }
    this.updateEffects(t);
    this.updateDetails(t);
    this.three.render(this.scene, this.camera);
    this.drawWeather2D(t);
  }
  hash(...arrs) { let h = 0; for (const a of arrs) for (let k = 0; k < a.length; k++) h = (Math.imul(h, 31) + a[k]) | 0; return h; }
}
const ACCENT_3D = ['#e53935', '#43a047', '#1e88e5', '#fb8c00'];
