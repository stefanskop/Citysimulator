'use strict';
// Procedurally drawn isometric sprites. Every sprite is drawn once (per view rotation) and cached.
// Buildings are described as small 3D scenes, so they can be drawn from all four directions.
const Spr = (() => {
  const SR = 2;   // sprites are drawn at double resolution
  const PAD = 4;  // safety margin around every sprite
  const cache = new Map();
  const EDGE = 'rgba(0,0,0,0.22)';

  // ---------- drawing state ----------
  let g = null, ROT = 0, NN = 1, rnd = Math.random, scene = null, shadows = null, flats = null;
  let GL = null, LCV = null, SEASON = 1; // GL: lights layer of the sprite being drawn (windows at night)
  // 3D recording mode: instead of drawing, the building shapes are collected as 3D primitives (used by the 3D version)
  let REC = null, RECMODE = false, DUMMY = null;
  const recCache = new Map();
  function recRun(key, n, fn) {
    const ck = key + '~' + SEASON;
    let r = recCache.get(ck);
    if (r) return r;
    if (!DUMMY) { const c = document.createElement('canvas'); c.width = c.height = 2; DUMMY = c.getContext('2d'); }
    const pg = g, pr = rnd, pn = NN;
    g = DUMMY; REC = { p: [] }; ROT = 0; NN = n; rnd = U.mulberry32(U.hashStr(key)); scene = []; shadows = []; flats = []; GL = null;
    let meta = {};
    try { meta = fn() || {}; for (const f of flats) f(); for (const o of scene) o.fn(); }
    catch (e) { console.error('3D model', key, e); }
    finally { r = { prims: REC.p, meta, n }; REC = null; g = pg; rnd = pr; NN = pn; }
    recCache.set(ck, r);
    return r;
  }
  const isW = p => p && p.length === 3;
  function lightCtx() {
    if (!GL) {
      LCV = document.createElement('canvas'); LCV.width = g.canvas.width; LCV.height = g.canvas.height;
      GL = LCV.getContext('2d'); GL.setTransform(g.getTransform());
    }
    return GL;
  }
  function lightPoly(pts, col) {
    if (REC) { if (pts.every(isW)) REC.p.push(['light', pts, col]); return; }
    const L = lightCtx();
    L.beginPath(); L.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) L.lineTo(pts[k][0], pts[k][1]);
    L.closePath(); L.fillStyle = col; L.fill();
  }

  function make(key, n, extra, fn, rot = 0) {
    if (RECMODE) return recRun(key, n, fn);
    const ck = key + '@' + rot + '~' + SEASON;
    let s = cache.get(ck);
    if (s) return s;
    const c = document.createElement('canvas');
    const w = n * TW + PAD * 2, h = n * TH + extra + PAD * 2;
    c.width = Math.ceil(w * SR); c.height = Math.ceil(h * SR);
    g = c.getContext('2d');
    g.scale(SR, SR);
    g.translate(PAD + n * HW, PAD + extra); // origin = top corner of the footprint
    g.lineJoin = 'round';
    ROT = rot; NN = n; rnd = U.mulberry32(U.hashStr(key));
    scene = []; shadows = []; flats = []; GL = null; LCV = null;
    const meta = fn() || {};
    flush();
    // meta points are given in world-local coordinates; convert them to view coordinates
    for (const k of ['chimneys', 'hub', 'runway', 'heli', 'mill']) {
      if (!meta[k]) continue;
      const conv = p => { const [u, v] = R(p[0], p[1]); return [u, v, p[2] || 0]; };
      meta[k] = k === 'hub' || k === 'mill' ? conv(meta[k]) : meta[k].map(conv);
    }
    s = { c, n, extra, meta, w, h, lc: LCV };
    cache.set(ck, s);
    g = null; GL = null; LCV = null;
    return s;
  }

  // world-local -> view-local coordinates
  const R = (x, y) => FR ? FR(x, y) : ROT === 0 ? [x, y] : ROT === 1 ? [NN - y, x] : ROT === 2 ? [NN - x, NN - y] : [y, NN - x];
  const RD = (dx, dy) => FRD ? FRD(dx, dy) : ROT === 0 ? [dx, dy] : ROT === 1 ? [-dy, dx] : ROT === 2 ? [-dx, -dy] : [dy, -dx];
  const PV = (u, v, z = 0) => [(u - v) * HW, (u + v) * HH - z - ZB0];
  const PW = (x, y, z = 0) => { if (REC) return [x, y, z]; const [u, v] = R(x, y); return PV(u, v, z); };

  function fillPts(pts, fill, stroke) {
    if (REC) { if (fill && pts.length >= 3 && pts.every(isW)) REC.p.push(['poly', pts, fill]); return; }
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) g.lineTo(pts[k][0], pts[k][1]);
    g.closePath();
    if (fill) {
      g.fillStyle = fill; g.fill();
      if (GL) {
        GL.save(); GL.globalCompositeOperation = 'destination-out'; GL.beginPath(); GL.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) GL.lineTo(pts[k][0], pts[k][1]);
        GL.closePath(); GL.fill(); GL.restore();
      }
    }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 0.6; g.stroke(); }
  }
  const quadW = (pts, fill, stroke) => fillPts(pts.map(p => PW(p[0], p[1], p[2] || 0)), fill, stroke);
  function line(a, b, col, w = 1) { if (REC) { if (isW(a) && isW(b)) REC.p.push(['line', a, b, col, w]); return; } g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
  function circle(x, y, r, fill) { if (REC) return; g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }

  // light from the upper left
  const LX = 0.35 / 1.298, LY = 0.75 / 1.298, LZ = 1 / 1.298;
  function shadeN(nx, ny, nz) {
    const l = Math.hypot(nx, ny, nz) || 1;
    return 0.45 + 0.7 * Math.max(0, (nx * LX + ny * LY + nz * LZ) / l);
  }

  // A convex solid: list of [points, color]. Only faces looking at the viewer are drawn.
  function solid(faces, edge = EDGE) {
    if (REC) { REC.p.push(['solid', faces.map(([pts, col]) => [pts.map(p => [p[0], p[1], p[2]]), col])]); return; }
    const vf = faces.map(([pts, col, tex]) => [pts.map(p => { const [u, v] = R(p[0], p[1]); return [u, v, p[2] / 32]; }), col, tex]);
    let cx = 0, cy = 0, cz = 0, cnt = 0;
    for (const [pts] of vf) for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; cnt++; }
    cx /= cnt; cy /= cnt; cz /= cnt;
    for (const [pts, col, tex] of vf) {
      let nx = 0, ny = 0, nz = 0, fx = 0, fy = 0, fz = 0;
      for (let k = 0; k < pts.length; k++) {
        const a = pts[k], b = pts[(k + 1) % pts.length];
        nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
        fx += a[0]; fy += a[1]; fz += a[2];
      }
      fx /= pts.length; fy /= pts.length; fz /= pts.length;
      if (nx * (fx - cx) + ny * (fy - cy) + nz * (fz - cz) < 0) { nx = -nx; ny = -ny; nz = -nz; }
      if (nx + ny + nz <= 1e-6) continue; // facing away
      const sp = pts.map(p => PV(p[0], p[1], p[2] * 32));
      const sf = shadeN(nx, ny, nz);
      let fill = U.shade(col, sf);
      if (!FR && Math.abs(nz) < 0.25 * Math.hypot(nx, ny, nz)) {
        let y0 = Infinity, y1 = -Infinity;
        for (const p of sp) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        if (y1 - y0 > 7) { const gr = g.createLinearGradient(0, y1, 0, y0); gr.addColorStop(0, U.shade(col, sf * 0.84)); gr.addColorStop(Math.min(0.5, 10 / (y1 - y0)), U.shade(col, sf * 0.97)); gr.addColorStop(1, U.shade(col, sf * 1.07)); fill = gr; }
      }
      fillPts(sp, fill, edge);
      if (tex) { // rows of roof tiles parallel to the eave
        const a0 = sp[0], a1 = sp.length === 3 ? sp[2] : sp[3], b0 = sp[1], b1 = sp[2];
        const L = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        g.strokeStyle = 'rgba(0,0,0,0.14)'; g.lineWidth = 0.45; g.beginPath();
        for (let k = 1; k < 6; k++) { const t = k / 6, p = L(a0, a1, t), q = L(b0, b1, t); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); }
        g.stroke();
      }
    }
  }
  function box(x, y, w, d, z, h, col, edge = EDGE, topCol) {
    const t = z + h;
    solid([
      [[[x, y, t], [x + w, y, t], [x + w, y + d, t], [x, y + d, t]], topCol || col],
      [[[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]], col],
      [[[x, y, z], [x + w, y, z], [x + w, y, t], [x, y, t]], col],
      [[[x, y + d, z], [x + w, y + d, z], [x + w, y + d, t], [x, y + d, t]], col],
      [[[x, y, z], [x, y + d, z], [x, y + d, t], [x, y, t]], col],
      [[[x + w, y, z], [x + w, y + d, z], [x + w, y + d, t], [x + w, y, t]], col],
    ], edge);
  }
  function gable(x, y, w, d, z, rh, col, wall, axis) {
    const t = z + rh, bottom = [[[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]], col];
    if (axis === 'x') {
      const m = y + d / 2;
      solid([bottom,
        [[[x, y, z], [x + w, y, z], [x + w, m, t], [x, m, t]], col, 1],
        [[[x, y + d, z], [x + w, y + d, z], [x + w, m, t], [x, m, t]], col, 1],
        [[[x, y, z], [x, y + d, z], [x, m, t]], wall],
        [[[x + w, y, z], [x + w, y + d, z], [x + w, m, t]], wall]]);
    } else {
      const m = x + w / 2;
      solid([bottom,
        [[[x, y, z], [x, y + d, z], [m, y + d, t], [m, y, t]], col, 1],
        [[[x + w, y, z], [x + w, y + d, z], [m, y + d, t], [m, y, t]], col, 1],
        [[[x, y, z], [x + w, y, z], [m, y, t]], wall],
        [[[x, y + d, z], [x + w, y + d, z], [m, y + d, t]], wall]]);
    }
  }
  function hip(x, y, w, d, z, rh, col) {
    const t = z + rh, bottom = [[[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]], col];
    if (w >= d) {
      const r = d / 2, m = y + d / 2;
      solid([bottom,
        [[[x, y, z], [x + w, y, z], [x + w - r, m, t], [x + r, m, t]], col, 1],
        [[[x, y + d, z], [x + w, y + d, z], [x + w - r, m, t], [x + r, m, t]], col, 1],
        [[[x, y, z], [x, y + d, z], [x + r, m, t]], col, 1],
        [[[x + w, y, z], [x + w, y + d, z], [x + w - r, m, t]], col, 1]]);
    } else {
      const r = w / 2, m = x + w / 2;
      solid([bottom,
        [[[x, y, z], [x, y + d, z], [m, y + d - r, t], [m, y + r, t]], col, 1],
        [[[x + w, y, z], [x + w, y + d, z], [m, y + d - r, t], [m, y + r, t]], col, 1],
        [[[x, y, z], [x + w, y, z], [m, y + r, t]], col, 1],
        [[[x, y + d, z], [x + w, y + d, z], [m, y + d - r, t]], col, 1]]);
    }
  }
  function pyramid(x, y, w, d, z, rh, col) {
    const a = [x + w / 2, y + d / 2, z + rh];
    solid([[[[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]], col],
      [[[x, y, z], [x + w, y, z], a], col, 1], [[[x + w, y, z], [x + w, y + d, z], a], col, 1],
      [[[x + w, y + d, z], [x, y + d, z], a], col, 1], [[[x, y + d, z], [x, y, z], a], col, 1]]);
  }
  function roof(type, x, y, w, d, z, rh, col, wall) {
    const o = 0.03;
    if (SEASON === 3 && type !== 'flat' && type !== 'none' && type) col = '#eef2f4';
    if (type === 'gx' || type === 'gy') gable(x - o, y - o, w + 2 * o, d + 2 * o, z, rh, col, wall, type[1]);
    else if (type === 'hip') hip(x - o, y - o, w + 2 * o, d + 2 * o, z, rh, col);
    else if (type === 'pyr') pyramid(x, y, w, d, z, rh, col);
    else if (type !== 'none') quadW([[x + 0.035, y + 0.035, z], [x + w - 0.035, y + 0.035, z], [x + w - 0.035, y + d - 0.035, z], [x + 0.035, y + d - 0.035, z]], U.shade(col, SEASON === 3 ? 1.12 : 0.86), 'rgba(0,0,0,0.18)');
  }

  // ---------- details on walls ----------
  // sides of a box (world-local): S = y+d, E = x+w, N = y, W = x
  const SIDES = { S: [0, 1], E: [1, 0], N: [0, -1], W: [-1, 0] };
  function sideView(side) { if (REC) return 'L'; const [a, b] = RD(...SIDES[side]); return a === 0 && b === 1 ? 'L' : a === 1 && b === 0 ? 'R' : null; }
  // point on a side: t = 0..1 along the wall
  function sidePt(x, y, w, d, side, t, z) {
    switch (side) {
      case 'S': return [x + t * w, y + d, z];
      case 'N': return [x + w - t * w, y, z];
      case 'E': return [x + w, y + d - t * d, z];
      default: return [x, y + t * d, z];
    }
  }
  function decal(x, y, w, d, side, t0, t1, z0, z1, col) {
    const vs = sideView(side);
    if (!vs) return;
    quadW([sidePt(x, y, w, d, side, t0, z0), sidePt(x, y, w, d, side, t1, z0), sidePt(x, y, w, d, side, t1, z1), sidePt(x, y, w, d, side, t0, z1)],
      vs === 'L' ? col : U.shade(col, 0.8));
  }
  function wins(x, y, w, d, z, h, floors, dens, col, lit = 0.15, o = {}) {
    const mx = o.mx ?? 0.22, mz = o.mz ?? 0.3, sides = o.sides || 'SENW';
    for (const side of sides) {
      const vs = sideView(side);
      if (!vs) continue;
      const len = side === 'S' || side === 'N' ? w : d;
      const cols = o.band ? 1 : Math.max(1, Math.round(len * dens));
      const fh = h / floors;
      for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) {
        const t0 = (c + mx) / cols, t1 = (c + 1 - mx) / cols;
        const z1 = z + f * fh + fh * mz, z2 = z + (f + 1) * fh - fh * 0.18;
        const isLit = rnd() < lit && !REC;
        const wc = isLit ? '#ffe8a0' : col;
        const pts = [sidePt(x, y, w, d, side, t0, z1), sidePt(x, y, w, d, side, t1, z1), sidePt(x, y, w, d, side, t1, z2), sidePt(x, y, w, d, side, t0, z2)];
        quadW(pts, vs === 'L' ? wc : U.shade(wc, 0.8));
        if (!isLit && z2 - z1 > 2.5) { const zr = z2 - (z2 - z1) * 0.38; quadW([pts[3], pts[2], [pts[2][0], pts[2][1], zr], [pts[3][0], pts[3][1], zr - (z2 - z1) * 0.2]], 'rgba(255,255,255,0.16)'); }
        if (fh > 4.5 && !o.band) line(PW(...sidePt(x, y, w, d, side, t0 - 0.02, z1 - 0.4)), PW(...sidePt(x, y, w, d, side, t1 + 0.02, z1 - 0.4)), 'rgba(255,255,255,0.4)', 0.6);
        if (rnd() < (o.night ?? 0.5)) lightPoly(pts.map(p => PW(...p)), rnd() < 0.8 ? '#ffd37a' : '#cfe8ff');
      }
    }
  }
  // a text sign on a wall (only drawn when that wall is visible)
  function sign(x, y, w, d, side, z, text, col, size = 6) {
    if (REC) { REC.p.push(['sign', sidePt(x, y, w, d, side, 0, z), sidePt(x, y, w, d, side, 1, z), SIDES[side], text, col, size]); return; }
    const vs = sideView(side);
    if (!vs) return;
    const a = sidePt(x, y, w, d, side, 0, z), b = sidePt(x, y, w, d, side, 1, z);
    let pa = PW(...a), pb = PW(...b);
    if (pb[0] < pa[0]) [pa, pb] = [pb, pa];
    g.save();
    g.font = `bold ${size}px sans-serif`;
    let tw = g.measureText(text).width;
    const span = pb[0] - pa[0];
    if (tw > span * 0.92 && span > 0) { size = Math.max(2.2, size * span * 0.92 / tw); g.font = `bold ${size}px sans-serif`; tw = g.measureText(text).width; }
    const sl = (pb[1] - pa[1]) / (span || 1);
    const off = Math.max(0, (span - tw) / 2);
    g.transform(1, sl, 0, 1, pa[0] + off, pa[1] + off * sl);
    g.fillStyle = col; g.textBaseline = 'bottom'; g.fillText(text, 0, 0);
    g.restore();
  }
  function awning(x, y, w, d, side, z, col) {
    if (!sideView(side)) return;
    const n = 6;
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      const p0 = sidePt(x, y, w, d, side, t0, z), p1 = sidePt(x, y, w, d, side, t1, z);
      const [ox, oy] = SIDES[side];
      quadW([p0, p1, [p1[0] + ox * 0.1, p1[1] + oy * 0.1, z - 3.5], [p0[0] + ox * 0.1, p0[1] + oy * 0.1, z - 3.5]], k % 2 ? '#ffffff' : col);
    }
  }

  // ---------- round things ----------
  function cyl(x, y, z, r, h, col) {
    if (REC) { REC.p.push(['cyl', x, y, z, r, h, col]); return; }
    const [px, py] = PW(x, y, z), ry = r / 2;
    const gr = g.createLinearGradient(px - r, 0, px + r, 0);
    gr.addColorStop(0, U.shade(col, 0.98)); gr.addColorStop(0.45, U.shade(col, 0.85)); gr.addColorStop(1, U.shade(col, 0.55));
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(px - r, py - h); g.lineTo(px - r, py);
    g.ellipse(px, py, r, ry, 0, Math.PI, 0, true);
    g.lineTo(px + r, py - h); g.closePath(); g.fill();
    g.fillStyle = U.shade(col, 1.1);
    g.beginPath(); g.ellipse(px, py - h, r, ry, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = EDGE; g.lineWidth = 0.5; g.stroke();
  }
  function cylBands(x, y, z, r, h, n, col) {
    if (REC) { REC.p.push(['bands', x, y, z, r, h, n, col]); return; }
    const [px, py] = PW(x, y, z);
    g.strokeStyle = col; g.lineWidth = Math.max(1, h / n * 0.45);
    for (let k = 0; k < n; k++) {
      const zz = py - (k + 0.55) * h / n;
      g.beginPath(); g.ellipse(px, zz, r * 0.99, r / 2, 0, 0.15, Math.PI - 0.15); g.stroke();
    }
  }
  function sphere(x, y, z, r, col) {
    if (REC) { REC.p.push(['sphere', x, y, z, r, col]); return; }
    const [px, py] = PW(x, y, z + r);
    const gr = g.createRadialGradient(px - r * 0.4, py - r * 0.4, r * 0.1, px, py, r);
    gr.addColorStop(0, U.shade(col, 1.2)); gr.addColorStop(1, U.shade(col, 0.6));
    circle(px, py, r, gr);
  }
  const TREE_G = ['#2e7d32', '#388e3c', '#43a047', '#2f6b2a', '#558b2f'];
  const AUTUMN = ['#d4802a', '#c0392b', '#e6b422', '#b5651d', '#9c7c38'];
  function ellipse(x, y, rx, ry, fill) { if (REC) return; g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill(); }
  // type: 0 round, 1 conifer, 2 birch, 3 poplar, 4 fruit tree
  function tree(x, y, s, type, col) {
    if (REC) {
      let c = col || TREE_G[0];
      if (SEASON === 2 && type !== 1) c = AUTUMN[(rnd() * AUTUMN.length) | 0];
      if (SEASON === 3 && type !== 1) c = '#8d7b6a';
      REC.p.push(['tree', x, y, s, type, c]); return;
    }
    const [px, py] = PW(x, y);
    col = col || TREE_G[(rnd() * TREE_G.length) | 0];
    ellipse(px + 3 * s, py + 0.5, 5 * s, 2.2 * s, 'rgba(20,40,10,0.22)');
    if (type === 1) {
      g.fillStyle = '#5d4037'; g.fillRect(px - 0.7 * s, py - 4 * s, 1.4 * s, 4 * s);
      for (let k = 0; k < 3; k++) {
        const wd = (5.5 - k * 1.4) * s, by = py - (3 + k * 4.5) * s;
        g.fillStyle = U.shade(SEASON === 3 ? '#2f5d3a' : col, 0.7 + k * 0.14);
        g.beginPath(); g.moveTo(px - wd, by); g.lineTo(px + wd, by); g.lineTo(px, by - 7 * s); g.closePath(); g.fill();
        if (SEASON === 3) { g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.moveTo(px - wd * 0.5, by - 3.5 * s); g.lineTo(px + wd * 0.3, by - 4.2 * s); g.lineTo(px, by - 7 * s); g.closePath(); g.fill(); }
      }
      return;
    }
    const trunk = type === 2 ? '#eeeeee' : '#6d4c2f', th = type === 3 ? 5 : 6;
    g.fillStyle = trunk; g.fillRect(px - 0.8 * s, py - th * s, 1.6 * s, th * s);
    if (type === 2) { g.fillStyle = '#424242'; g.fillRect(px - 0.8 * s, py - 3 * s, 1.6 * s, 0.5 * s); g.fillRect(px - 0.8 * s, py - 5 * s, 1 * s, 0.5 * s); }
    if (SEASON === 3) { // bare branches with snow
      g.strokeStyle = '#6d4c2f'; g.lineWidth = 0.8 * s; g.beginPath();
      for (const [a, b] of [[-4, -13], [3.5, -12], [0, -15], [-2, -10], [2.5, -9]]) { g.moveTo(px, py - th * s); g.lineTo(px + a * s, py + b * s); }
      g.stroke();
      for (const [a, b] of [[-4, -13], [3.5, -12], [0, -15]]) circle(px + a * s, py + b * s, 0.9 * s, '#ffffff');
      return;
    }
    let c = col;
    if (SEASON === 2 && type !== 3) c = AUTUMN[(rnd() * AUTUMN.length) | 0];
    if (type === 2) c = SEASON === 2 ? '#e6b422' : '#8bc34a';
    if (type === 3) {
      ellipse(px, py - 12 * s, 3 * s, 8.5 * s, U.shade(SEASON === 2 ? '#c9a227' : c, 0.8));
      ellipse(px - 0.8 * s, py - 13 * s, 1.8 * s, 6.5 * s, SEASON === 2 ? '#d4b23a' : c);
      return;
    }
    const r = type === 2 ? 4.2 : 5.5;
    circle(px, py - 10 * s, r * s, U.shade(c, 0.78));
    circle(px - 1.2 * s, py - 11 * s, (r - 1.2) * s, c);
    circle(px - 2 * s, py - 12.5 * s, 2 * s, U.shade(c, 1.25));
    if (type === 4 || (SEASON === 0 && rnd() < 0.3)) {
      const dot = SEASON === 0 ? '#f8bbd0' : SEASON === 1 ? '#e53935' : '#ff9800';
      for (let k = 0; k < 6; k++) circle(px + (rnd() - 0.5) * 8 * s, py - (7 + rnd() * 7) * s, 0.8 * s, dot);
    }
  }
  function plane(x, y, z, ax, s = 1) {
    const [dx, dy] = ax, nx = -dy, ny = dx;
    planeShape((a, b, zz) => PW(x + (dx * a + nx * b) * s, y + (dy * a + ny * b) * s, z + zz * s));
  }

  // ---------- the scene (objects sorted back to front) ----------
  function add(x, y, w, d, fn, h = 0) {
    const [a, b] = R(x, y), [c, e] = R(x + w, y + d);
    scene.push({ k: (a + c) / 2 + (b + e) / 2, fn });
    if (h > 0) shadows.push([x, y, w, d, h]);
  }
  function flush() {
    for (const f of flats) f();
    for (const [x, y, w, d, h] of shadows) { // soft dark ring where buildings touch the ground
      if (h < 6) continue;
      const e = 0.035;
      quadW([[x - e, y - e, 0.2], [x + w + e, y - e, 0.2], [x + w + e, y + d + e, 0.2], [x - e, y + d + e, 0.2]], 'rgba(0,0,0,0.1)');
    }
    g.fillStyle = 'rgba(20,30,10,0.2)';
    for (const [x, y, w, d, h] of shadows) {
      const [a, b] = R(x, y), [c, e] = R(x + w, y + d);
      const u0 = Math.min(a, c), u1 = Math.max(a, c), v0 = Math.min(b, e), v1 = Math.max(b, e);
      const s = Math.min(0.3, h / 160), u2 = Math.min(NN, u1 + s), v2 = Math.min(NN, v1 + s * 0.3);
      fillPts([PV(u0 + 0.02, v0 + 0.02), PV(u2, v0 + 0.02 + s * 0.3), PV(u2, v2), PV(u0 + 0.02, v1 + 0.01)], g.fillStyle);
    }
    scene.sort((p, q) => p.k - q.k);
    for (const o of scene) o.fn();
  }
  const Flat = (x, y, w, d, col, z = 0.3, stroke) => flats.push(() => quadW([[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]], col, stroke));
  const Tree = (x, y, s = 0.85, type = 0, col) => { const c = col || TREE_G[(rnd() * TREE_G.length) | 0]; add(x - 0.05, y - 0.05, 0.1, 0.1, () => tree(x, y, s, type, c)); };
  const Cyl = (x, y, r, h, col, z = 0, bands) => add(x - 0.08, y - 0.08, 0.16, 0.16, () => { cyl(x, y, z, r, h, col); if (bands) cylBands(x, y, z, r, h, bands, 'rgba(30,45,60,0.55)'); }, h);
  const Sphere = (x, y, r, col, legs = true) => add(x - 0.1, y - 0.1, 0.2, 0.2, () => {
    if (legs) for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) line(PW(x + a * 0.08, y + b * 0.08, 0), PW(x + a * 0.05, y + b * 0.05, r), '#78909c', 1.2);
    sphere(x, y, legs ? r * 0.6 : 0, r, col);
  }, r * 2);
  const Custom = (x, y, w, d, fn, h = 0) => add(x, y, w, d, fn, h);
  const Car = (x, y, alongX, col) => add(x, y, 0.15, 0.15, () => {
    if (alongX) { box(x, y, 0.2, 0.11, 0, 3, col); box(x + 0.05, y + 0.01, 0.1, 0.09, 3, 1.6, U.shade(col, 0.8), null); }
    else { box(x, y, 0.11, 0.2, 0, 3, col); box(x + 0.01, y + 0.05, 0.09, 0.1, 3, 1.6, U.shade(col, 0.8), null); }
  });
  const Truck = (x, y, alongX, col = '#e0e0e0') => add(x, y, 0.2, 0.2, () => {
    if (alongX) { box(x, y, 0.3, 0.13, 0, 6, col); box(x + 0.3, y, 0.09, 0.13, 0, 5, '#c62828'); }
    else { box(x, y, 0.13, 0.3, 0, 6, col); box(x, y + 0.3, 0.13, 0.09, 0, 5, '#1565c0'); }
  }, 6);
  // A building block: box with windows, roof and optional extras.
  function bldg(x, y, w, d, z, h, col, o = {}) {
    box(x, y, w, d, z, h, col);
    if (o.f) wins(x, y, w, d, z + (o.wz || 0), h - (o.wz || 0) - (o.wt || 0), o.f, o.dens || 4, o.wc || WIN, o.lit ?? 0.15, o);
    if (o.door) {
      const dz = z + Math.min(7, h * 0.6);
      decal(x, y, w, d, o.door, 0.42, 0.58, z, dz, '#5d4037');
      if (sideView(o.door)) {
        const c = { S: [x + w * 0.38, y + d, w * 0.24, 0.07], N: [x + w * 0.38, y - 0.07, w * 0.24, 0.07], E: [x + w, y + d * 0.38, 0.07, d * 0.24], W: [x - 0.07, y + d * 0.38, 0.07, d * 0.24] }[o.door];
        box(c[0], c[1], c[2], c[3], dz + 0.3, 1.1, '#eceff1', 'rgba(0,0,0,0.2)');
        lightPoly([PW(...sidePt(x, y, w, d, o.door, 0.44, z + 1)), PW(...sidePt(x, y, w, d, o.door, 0.56, z + 1)), PW(...sidePt(x, y, w, d, o.door, 0.56, dz - 0.5)), PW(...sidePt(x, y, w, d, o.door, 0.44, dz - 0.5))], '#ffcf70');
      }
    }
    if (o.balc) {
      const fh = (h - (o.wz || 0)) / o.f;
      for (let f = 1; f < o.f; f++) for (const sd of 'SENW') decal(x, y, w, d, sd, 0.04, 0.96, z + (o.wz || 0) + f * fh - 0.8, z + (o.wz || 0) + f * fh + 1.6, '#f5f5f5');
    }
    roof(o.roof || 'flat', x, y, w, d, z + h, o.rh || 8, o.roofCol || col, col);
    if ((o.roof || 'flat') === 'flat' && h >= 18 && w > 0.3 && d > 0.3 && !o.plain) { // air conditioners and water tanks
      const nb = 1 + Math.floor(rnd() * 2.5);
      for (let k = 0; k < nb; k++) {
        const cw = 0.07 + rnd() * 0.06, cd = 0.06 + rnd() * 0.05;
        box(x + 0.07 + rnd() * (w - 0.14 - cw), y + 0.07 + rnd() * (d - 0.14 - cd), cw, cd, z + h, 2 + rnd() * 2.5, '#b0b4b8', 'rgba(0,0,0,0.2)');
      }
      if (rnd() < 0.3) { const tx = x + w * 0.72, ty = y + d * 0.28; for (const [a, b] of [[-0.03, 0], [0.03, 0], [0, 0.03]]) line(PW(tx + a, ty + b, z + h), PW(tx + a, ty + b, z + h + 4), '#5d4037', 0.8); cyl(tx, ty, z + h + 4, 3.5, 5, '#8d6e63'); }
    }
    if (o.top) o.top(z + h);
  }
  const Block = (x, y, w, d, h, col, o = {}) => add(x, y, w, d, () => bldg(x, y, w, d, o.z || 0, h, col, o), (o.z || 0) + h + (o.rh || 0));
  const House = (x, y, w, d, h, wall, rf, type = 'gx', o = {}) => add(x, y, w, d, () => {
    box(x, y, w, d, 0, h, wall);
    wins(x, y, w, d, 0, h, o.f || 1, o.dens || 3, '#4e6d8c', 0.12, { mx: 0.3, mz: 0.32 });
    decal(x, y, w, d, o.doorSide || 'S', 0.4, 0.58, 0, Math.min(6.5, h * 0.7), '#6b4a33');
    if (o.chimney) box(x + w * 0.7, y + d * 0.25, 0.06, 0.06, h, (o.rh || 8) + 4, '#8d6e63');
    roof(type, x, y, w, d, h, o.rh || 8, rf, wall);
  }, h + (o.rh || 8));

  // ---------- palettes ----------
  const cyc = a => a.concat(a, a); // palettes wrap around
  const WIN = '#3f5f80';
  const WALL = cyc(['#efe2c8', '#e3c9a4', '#dcd6cc', '#f0d2bd', '#cdd7dc', '#e8dcb0']);
  const ROOF = cyc(['#a3472f', '#6e4c3f', '#46597a', '#8b3a2a', '#5f6264', '#3f6b4a']);
  const BRICK = cyc(['#a0522d', '#8b4a3a', '#b5654a', '#7d4b3a']);
  const CONC = cyc(['#c9c4bb', '#b8c4ca', '#d7ccc8', '#a9b4bb']);
  const GLASS = cyc(['#5f8db8', '#4f9a96', '#6d7fa0', '#3f78a8']);
  const ACCENT = cyc(['#e53935', '#43a047', '#1e88e5', '#fb8c00']);
  const CARS = cyc(['#c62828', '#1565c0', '#f9a825', '#eeeeee', '#2e7d32', '#6a1b9a']);

  // ---------- zone buildings: 6 shapes x 4 color sets for every zone and level ----------
  const ZB = {
    '1_1': [
      p => { Tree(0.18, 0.18, 0.8); House(0.3, 0.3, 0.48, 0.42, 10, WALL[p], ROOF[p], 'gx'); Block(0.1, 0.86, 0.5, 0.05, 2.5, '#5d8f3a'); },
      p => { House(0.22, 0.25, 0.42, 0.5, 10, WALL[p + 1], ROOF[p + 1], 'gy', { doorSide: 'E' }); Block(0.72, 0.3, 0.15, 0.15, 6, '#8d6e63', { roof: 'gx', rh: 3, roofCol: '#5d4037' }); Tree(0.8, 0.78, 0.85, 1); },
      p => { House(0.1, 0.12, 0.36, 0.32, 8, WALL[p], ROOF[p + 1], 'gx'); Tree(0.8, 0.2, 0.7); House(0.52, 0.52, 0.36, 0.32, 8, WALL[p + 2], ROOF[p], 'gy'); },
      p => { Block(0.2, 0.2, 0.6, 0.3, 9, WALL[p + 2], { roof: 'hip', rh: 6, roofCol: ROOF[p], f: 1, dens: 4, wc: '#4e6d8c', lit: 0.1 }); Block(0.2, 0.5, 0.3, 0.35, 9, WALL[p + 2], { roof: 'hip', rh: 6, roofCol: ROOF[p], door: 'S' }); Tree(0.78, 0.75); },
      p => { Flat(0.56, 0.56, 0.3, 0.26, '#4fc3f7', 0.4, '#e0e0e0'); House(0.14, 0.14, 0.46, 0.4, 10, WALL[p + 1], ROOF[p + 2], 'gx'); Tree(0.85, 0.15, 0.7, 1); Tree(0.15, 0.85, 0.7, 0); },
      p => { Flat(0.66, 0.55, 0.24, 0.32, '#7a5a3a'); House(0.25, 0.28, 0.45, 0.4, 9, WALL[p + 2], ROOF[p + 2], 'gy', { chimney: true }); Tree(0.15, 0.82, 0.9, 1); Tree(0.82, 0.18, 0.8, 1); },
    ],
    '1_2': [
      p => { Tree(0.12, 0.12, 0.8); Block(0.18, 0.2, 0.6, 0.55, 17, WALL[p + 1], { f: 2, dens: 4, wc: '#4e6d8c', lit: 0.1, roof: 'hip', rh: 9, roofCol: ROOF[p + 3], door: 'S' }); Car(0.82, 0.55, false, CARS[p]); },
      p => { Block(0.12, 0.25, 0.76, 0.45, 16, WALL[p], { f: 2, dens: 5, wc: '#4e6d8c', lit: 0.1, roof: 'gx', rh: 9, roofCol: ROOF[p], door: 'S' }); Tree(0.85, 0.85, 0.7); Tree(0.15, 0.85, 0.7, 1); },
      p => { [0.1, 0.37, 0.64].forEach((x, k) => Block(x, 0.25, 0.26, 0.5, 18, WALL[(p + k * 2) % 6], { f: 2, dens: 4, wc: '#4e6d8c', lit: 0.1, roof: 'gy', rh: 7, roofCol: ROOF[(p + k) % 6], door: 'S' })); },
      p => { Block(0.15, 0.3, 0.5, 0.5, 15, WALL[p + 3], { f: 2, dens: 4, wc: '#4e6d8c', roof: 'hip', rh: 8, roofCol: ROOF[p + 2] }); Block(0.62, 0.15, 0.24, 0.24, 24, WALL[p + 3], { f: 3, dens: 4, wc: '#4e6d8c', roof: 'pyr', rh: 10, roofCol: ROOF[p + 2] }); Tree(0.82, 0.8, 0.8); },
      p => { Block(0.12, 0.12, 0.5, 0.5, 17, WALL[p], { f: 2, dens: 4, wc: '#4e6d8c', roof: 'hip', rh: 8, roofCol: ROOF[p + 4] }); Block(0.66, 0.5, 0.24, 0.34, 7, '#bdbdbd', { door: 'S' }); Tree(0.82, 0.18, 0.8, 1); },
      p => { Block(0.2, 0.18, 0.6, 0.45, 16, WALL[p + 4], { f: 2, dens: 4, wc: '#4e6d8c', roof: 'gx', rh: 11, roofCol: ROOF[p + 1] }); Block(0.24, 0.66, 0.52, 0.14, 1.5, '#a1887f'); Tree(0.1, 0.85, 1, 1); Tree(0.88, 0.85, 0.8); },
    ],
    '1_3': [
      p => { const h = 32 + p * 3; Block(0.12, 0.12, 0.76, 0.76, h, CONC[p], { f: Math.round(h / 7.5), dens: 5, lit: 0.18, top: z => box(0.45, 0.25, 0.16, 0.16, z, 4, '#9e9e9e') }); },
      p => { Block(0.12, 0.15, 0.76, 0.7, 28, BRICK[p], { f: 4, dens: 5, lit: 0.18, roof: 'gx', rh: 10, roofCol: '#5d5d5d', door: 'S' }); },
      p => { Block(0.1, 0.1, 0.8, 0.35, 32, CONC[p + 1], { f: 4, dens: 5, lit: 0.18 }); Block(0.1, 0.45, 0.35, 0.45, 32, CONC[p + 1], { f: 4, dens: 5, lit: 0.18 }); Tree(0.7, 0.7, 0.9); },
      p => { Block(0.08, 0.1, 0.36, 0.8, 26, WALL[p + 1], { f: 3, dens: 5, lit: 0.15, roof: 'hip', rh: 8, roofCol: ROOF[p] }); Tree(0.66, 0.25, 0.8); Block(0.55, 0.5, 0.37, 0.4, 30, WALL[p + 2], { f: 4, dens: 5, lit: 0.15 }); },
      p => { Block(0.15, 0.15, 0.7, 0.7, 36, CONC[p + 2], { f: 5, dens: 4, lit: 0.18, balc: true }); },
      p => { Block(0.1, 0.1, 0.8, 0.45, 40, CONC[p], { f: 5, dens: 5, lit: 0.18 }); Block(0.1, 0.55, 0.8, 0.35, 22, CONC[p], { f: 3, dens: 5, lit: 0.18 }); },
    ],
    '1_4': [
      p => { const h = 90 + p * 10; Block(0.15, 0.25, 0.7, 0.5, h, CONC[p], { f: Math.round(h / 8), dens: 5, lit: 0.2, top: z => box(0.35, 0.35, 0.3, 0.3, z, 8, '#9e9e9e') }); },
      p => { Block(0.14, 0.14, 0.72, 0.72, 60, CONC[p + 1], { f: 8, dens: 5, lit: 0.2 }); Block(0.24, 0.24, 0.52, 0.52, 45, CONC[p + 1], { z: 60, f: 6, dens: 4, lit: 0.2 }); },
      p => { Custom(0.2, 0.2, 0.6, 0.6, () => { cyl(0.5, 0.5, 0, 17, 105, CONC[p]); cylBands(0.5, 0.5, 0, 17, 105, 13, 'rgba(40,60,90,0.65)'); cyl(0.5, 0.5, 105, 12, 6, '#9e9e9e'); }, 110); },
      p => { Block(0.1, 0.12, 0.36, 0.36, 95, CONC[p + 2], { f: 12, dens: 6, lit: 0.2 }); Block(0.54, 0.52, 0.36, 0.36, 85, CONC[p + 2], { f: 11, dens: 6, lit: 0.2 }); },
      p => { Block(0.18, 0.18, 0.64, 0.64, 85, WALL[p + 2], { f: 11, dens: 5, lit: 0.2, roof: 'pyr', rh: 22, roofCol: '#4a6a8a' }); },
      p => { Block(0.08, 0.08, 0.84, 0.84, 14, '#9e9e9e', { f: 1, dens: 6, wc: '#6d9ac4', band: true }); Block(0.25, 0.25, 0.5, 0.5, 95, CONC[p + 3], { z: 14, f: 12, dens: 5, lit: 0.2 }); },
    ],
    '2_1': [
      p => { Block(0.15, 0.18, 0.7, 0.62, 12, WALL[p], { top: () => { for (const sd of 'SENW') { decal(0.15, 0.18, 0.7, 0.62, sd, 0.08, 0.92, 1, 7.5, '#5d84ad'); awning(0.15, 0.18, 0.7, 0.62, sd, 10.5, ACCENT[p]); } } }); },
      p => { Flat(0.08, 0.1, 0.55, 0.8, '#757575');
        for (const [x, y] of [[0.15, 0.2], [0.48, 0.2], [0.15, 0.62], [0.48, 0.62]]) Block(x, y, 0.03, 0.03, 9, '#bdbdbd');
        Block(0.27, 0.35, 0.06, 0.12, 4, ACCENT[p]); Block(0.27, 0.6, 0.06, 0.12, 4, ACCENT[p]);
        Block(0.12, 0.17, 0.42, 0.52, 2, '#fafafa', { z: 9, top: z => decal(0.12, 0.17, 0.42, 0.52, 'S', 0, 1, z - 2, z, ACCENT[p]) });
        Block(0.66, 0.2, 0.25, 0.55, 10, '#eeeeee', { door: 'W', f: 1, dens: 4, wc: '#5d84ad' }); },
      p => { Block(0.15, 0.25, 0.7, 0.4, 10, '#eceff1', { f: 1, dens: 6, wc: '#5d84ad', top: z => box(0.15, 0.25, 0.7, 0.4, z - 3, 1.5, ACCENT[p], null) }); Car(0.2, 0.75, true, CARS[p]); Car(0.55, 0.75, true, CARS[p + 1]); Block(0.85, 0.15, 0.03, 0.03, 20, '#9e9e9e', { top: z => box(0.8, 0.12, 0.12, 0.05, z, 6, ACCENT[p]) }); },
      p => { for (let k = 0; k < 4; k++) { const x = 0.15 + (k % 2) * 0.4, y = 0.15 + Math.floor(k / 2) * 0.4; Block(x, y, 0.25, 0.25, 4, '#a1887f', { roof: 'pyr', rh: 6, roofCol: ACCENT[(p + k) % 4] }); } },
      p => { Block(0.1, 0.15, 0.38, 0.7, 12, WALL[p], { door: 'S', f: 1, dens: 4, wc: '#5d84ad', top: () => awning(0.1, 0.15, 0.38, 0.7, 'S', 9, ACCENT[p]) }); Block(0.52, 0.15, 0.38, 0.7, 14, WALL[p + 2], { door: 'S', f: 1, dens: 4, wc: '#5d84ad', top: () => awning(0.52, 0.15, 0.38, 0.7, 'S', 10, ACCENT[p + 1]) }); },
      p => { Block(0.2, 0.2, 0.6, 0.6, 14, WALL[p + 3], { f: 1, dens: 4, wc: '#5d84ad', roof: 'gx', rh: 9, roofCol: ROOF[p], door: 'S', top: () => sign(0.2, 0.2, 0.6, 0.6, 'S', 12, 'SHOP', ACCENT[p], 5) }); Tree(0.85, 0.85, 0.7); },
    ],
    '2_2': [
      p => { const c = CONC[p]; Block(0.12, 0.14, 0.76, 0.72, 26, c, { f: 3, dens: 1, wc: '#5b7fa6', band: true, mx: 0.05, lit: 0.1, top: z => { box(0.25, 0.25, 0.2, 0.15, z, 3, '#9e9e9e'); decal(0.12, 0.14, 0.76, 0.72, 'S', 0, 1, 7, 9, ACCENT[p]); decal(0.12, 0.14, 0.76, 0.72, 'E', 0, 1, 7, 9, ACCENT[p]); } }); },
      p => { Block(0.08, 0.12, 0.84, 0.76, 24, '#d7ccc8', { f: 2, dens: 1, band: true, mx: 0.04, wc: '#6d9ac4', top: z => { sign(0.08, 0.12, 0.84, 0.76, 'S', 21, 'STORE', ACCENT[p], 6); sign(0.08, 0.12, 0.84, 0.76, 'E', 21, 'STORE', ACCENT[p], 6); } }); },
      p => { Block(0.15, 0.2, 0.7, 0.6, 18, '#e8e2d0', { roof: 'gx', rh: 7, roofCol: '#cfc6b0', top: () => { for (let k = 0; k < 5; k++) { decal(0.15, 0.2, 0.7, 0.6, 'S', 0.08 + k * 0.19, 0.14 + k * 0.19, 0, 16, '#fffdf5'); decal(0.15, 0.2, 0.7, 0.6, 'E', 0.08 + k * 0.19, 0.14 + k * 0.19, 0, 16, '#fffdf5'); } sign(0.15, 0.2, 0.7, 0.6, 'S', 17.5, 'BANK', '#5d4037', 5); } }); },
      p => { Block(0.15, 0.15, 0.7, 0.7, 30, WALL[p + 3], { f: 5, dens: 5, lit: 0.25, top: z => { box(0.3, 0.45, 0.4, 0.04, z, 6, '#b71c1c'); } }); },
      p => { Block(0.1, 0.15, 0.8, 0.7, 20, '#5e35b1', { top: () => { decal(0.1, 0.15, 0.8, 0.7, 'S', 0, 1, 9, 13, '#ffd54f'); decal(0.1, 0.15, 0.8, 0.7, 'E', 0, 1, 9, 13, '#ffd54f'); sign(0.1, 0.15, 0.8, 0.7, 'S', 12.8, 'CINEMA', '#311b92', 4); sign(0.1, 0.15, 0.8, 0.7, 'E', 12.8, 'CINEMA', '#311b92', 4); } }); },
      p => { Flat(0.1, 0.62, 0.8, 0.3, '#6b6f73'); Block(0.1, 0.1, 0.8, 0.48, 14, CONC[p + 1], { f: 1, dens: 1, band: true, wc: '#7aa0c4', mx: 0.05 }); Car(0.15, 0.7, true, CARS[p]); Car(0.45, 0.75, true, CARS[p + 2]); Car(0.7, 0.68, true, CARS[p + 1]); },
    ],
    '2_3': [
      p => { const h = 52 + p * 6; Block(0.12, 0.12, 0.76, 0.76, h, '#cfd8dc', { f: Math.round(h / 7), dens: 6, wc: GLASS[p], mx: 0.08, mz: 0.15, lit: 0.12, top: z => box(0.3, 0.3, 0.3, 0.25, z, 6, '#9e9e9e') }); },
      p => { Block(0.12, 0.12, 0.76, 0.76, 50, BRICK[p], { f: 7, dens: 1, band: true, mx: 0.06, wc: '#3e5a76', lit: 0.1 }); },
      p => { Block(0.15, 0.2, 0.7, 0.6, 64, WALL[p + 2], { f: 9, dens: 5, lit: 0.3, top: z => { box(0.25, 0.45, 0.5, 0.04, z, 8, '#b71c1c'); } }); },
      p => { Block(0.1, 0.1, 0.8, 0.8, 30, CONC[p], { f: 4, dens: 6, wc: GLASS[p], lit: 0.12 }); Block(0.2, 0.2, 0.6, 0.6, 30, CONC[p], { z: 30, f: 4, dens: 5, wc: GLASS[p], lit: 0.12 }); },
      p => { Block(0.1, 0.1, 0.8, 0.35, 50, '#b0bec5', { f: 7, dens: 6, wc: GLASS[p + 1], lit: 0.12 }); Block(0.1, 0.45, 0.35, 0.45, 40, '#b0bec5', { f: 6, dens: 6, wc: GLASS[p + 1], lit: 0.12 }); },
      p => { Block(0.1, 0.1, 0.5, 0.8, 48, CONC[p + 2], { f: 7, dens: 6, wc: GLASS[p], lit: 0.12 }); Cyl(0.76, 0.5, 9, 40, '#90caf9', 0, 6); },
    ],
    '2_4': [
      p => { Block(0.1, 0.1, 0.8, 0.8, 34, '#a89f91', { f: 4, dens: 6, lit: 0.15 }); Block(0.2, 0.2, 0.6, 0.6, 90 + p * 12, GLASS[p], { z: 34, f: 16 + p * 2, dens: 5, wc: U.shade(GLASS[p], 1.3), mx: 0.1, mz: 0.2, top: z => { box(0.3, 0.3, 0.4, 0.4, z, 10, '#a89f91'); const a = PW(0.5, 0.5, z + 10), b = PW(0.5, 0.5, z + 32); line(a, b, '#555', 1.2); circle(b[0], b[1], 1.3, '#ff4040'); } }); },
      p => { Custom(0.15, 0.15, 0.7, 0.7, () => { cyl(0.5, 0.5, 0, 19, 150, GLASS[p]); cylBands(0.5, 0.5, 0, 19, 150, 22, 'rgba(255,255,255,0.35)'); cyl(0.5, 0.5, 150, 13, 10, '#cfd8dc'); }, 160); },
      p => { Block(0.18, 0.18, 0.64, 0.64, 130, GLASS[p + 1], { f: 20, dens: 5, wc: U.shade(GLASS[p + 1], 1.3), mx: 0.12, mz: 0.2, roof: 'pyr', rh: 30, roofCol: '#d4af37' }); },
      p => { Block(0.08, 0.1, 0.38, 0.38, 140, GLASS[p], { f: 22, dens: 5, wc: U.shade(GLASS[p], 1.3), mx: 0.12, roof: 'pyr', rh: 12, roofCol: '#90a4ae' }); Block(0.54, 0.52, 0.38, 0.38, 120, GLASS[p], { f: 19, dens: 5, wc: U.shade(GLASS[p], 1.3), mx: 0.12, roof: 'pyr', rh: 12, roofCol: '#90a4ae' }); },
      p => { const c = ['#c8b89a', '#b0a491', '#bcaaa4', '#a5a5a5'][p]; Block(0.12, 0.12, 0.76, 0.76, 60, c, { f: 8, dens: 6, lit: 0.15 }); Block(0.2, 0.2, 0.6, 0.6, 45, c, { z: 60, f: 6, dens: 5, lit: 0.15 }); Block(0.3, 0.3, 0.4, 0.4, 30, c, { z: 105, f: 4, dens: 4, lit: 0.15, roof: 'pyr', rh: 28, roofCol: '#90a4ae' }); },
      p => { Block(0.22, 0.15, 0.56, 0.7, 140, GLASS[p + 2], { f: 22, dens: 5, wc: U.shade(GLASS[p + 2], 1.3), mx: 0.1, roof: 'hip', rh: 25, roofCol: '#37474f' }); },
    ],
    '3_1': [
      p => { const wall = CONC[p], rf = ROOF[p + 2]; Custom(0.12, 0.2, 0.72, 0.56, () => { box(0.12, 0.2, 0.72, 0.56, 0, 11, wall); for (let k = 0; k < 3; k++) gable(0.12 + k * 0.24, 0.2, 0.24, 0.56, 11, 6, rf, wall, 'y'); decal(0.12, 0.2, 0.72, 0.56, 'S', 0.25, 0.5, 0, 8, '#5d5d5d'); }, 17); for (let k = 0; k < 3; k++) Block(0.6 + k * 0.1, 0.82, 0.08, 0.08, 4, '#a1887f'); },
      p => { Block(0.1, 0.1, 0.6, 0.55, 12, CONC[p + 1], { roof: 'gx', rh: 5, roofCol: '#78909c', top: () => decal(0.1, 0.1, 0.6, 0.55, 'S', 0.1, 0.4, 0, 9, '#616161') }); Truck(0.75, 0.15, false); Truck(0.15, 0.75, true, ACCENT[p]); },
      p => { Block(0.1, 0.1, 0.35, 0.35, 9, '#8d6e63', { roof: 'gy', rh: 5, roofCol: '#5d4037' }); for (let k = 0; k < 4; k++) Block(0.5 + (k % 2) * 0.2, 0.15 + Math.floor(k / 2) * 0.35, 0.16, 0.28, 4 + (k % 3), '#a1887f'); Tree(0.2, 0.75, 1, 1); Tree(0.35, 0.85, 0.9, 1); },
      p => { Block(0.1, 0.42, 0.5, 0.45, 10, CONC[p], { door: 'S' }); Cyl(0.7, 0.22, 7, 24, '#cfd8dc'); Cyl(0.78, 0.55, 7, 24, '#cfd8dc'); },
      p => { Block(0.15, 0.15, 0.5, 0.5, 11, '#a7b0b5', { top: () => { decal(0.15, 0.15, 0.5, 0.5, 'S', 0.1, 0.45, 0, 8, '#616161'); decal(0.15, 0.15, 0.5, 0.5, 'S', 0.55, 0.9, 0, 8, '#616161'); } }); for (let k = 0; k < 4; k++) Block(0.72 + (k % 2) * 0.1, 0.25 + Math.floor(k / 2) * 0.3, 0.08, 0.08, 4 + k, ['#a1887f', '#8d6e63'][k % 2]); },
      p => { Block(0.12, 0.2, 0.5, 0.6, 12, BRICK[p], { roof: 'gy', rh: 7, roofCol: '#5d5d5d', f: 1, dens: 4 }); Block(0.72, 0.25, 0.1, 0.1, 36, BRICK[p + 1]); return { chimneys: [[0.77, 0.3, 36]] }; },
    ],
    '3_2': [
      p => { Block(0.1, 0.15, 0.6, 0.7, 17, CONC[p], { f: 1, dens: 5, roof: 'gy', rh: 7, roofCol: ROOF[p + 4] }); Block(0.76, 0.2, 0.12, 0.12, 44, '#9c4a3a', { top: z => box(0.76, 0.2, 0.12, 0.12, z - 8, 3, '#eeeeee', null) }); Block(0.76, 0.55, 0.14, 0.28, 5, '#78909c'); return { chimneys: [[0.82, 0.26, 44]] }; },
      p => { Block(0.1, 0.1, 0.75, 0.5, 18, BRICK[p], { f: 2, dens: 6, roof: 'gx', rh: 8, roofCol: '#5d5d5d' }); Cyl(0.8, 0.8, 4.5, 48, BRICK[p + 1]); return { chimneys: [[0.8, 0.8, 48]] }; },
      p => { Block(0.1, 0.1, 0.35, 0.3, 10, CONC[p], { door: 'S' }); for (const [x, y, c] of [[0.65, 0.25, '#eceff1'], [0.3, 0.65, '#ffcc80'], [0.7, 0.7, '#eceff1']]) Cyl(x, y, 9, 18, c); },
      p => { Block(0.08, 0.15, 0.84, 0.6, 16, '#90a4ae', { f: 1, dens: 6, top: z => { for (let k = 0; k < 4; k++) box(0.15 + k * 0.2, 0.35, 0.08, 0.15, z, 3, '#607d8b'); } }); },
      p => { Block(0.1, 0.1, 0.55, 0.75, 16, CONC[p + 2], { top: () => { for (let k = 0; k < 3; k++) decal(0.1, 0.1, 0.55, 0.75, 'E', 0.1 + k * 0.3, 0.3 + k * 0.3, 0, 9, '#616161'); } }); Truck(0.72, 0.15, false, ACCENT[p]); Truck(0.75, 0.55, false); },
      p => { for (let k = 0; k < 3; k++) Cyl(0.25 + k * 0.2, 0.3 + k * 0.05, 7, 36, '#d7ccc8'); Block(0.65, 0.55, 0.15, 0.3, 44, '#a1887f', { roof: 'gx', rh: 5, roofCol: '#6d4c41' }); Block(0.15, 0.62, 0.42, 0.28, 10, CONC[p]); },
    ],
    '3_3': [
      p => { Block(0.7, 0.08, 0.1, 0.1, 58, '#8d6e63'); Block(0.08, 0.1, 0.55, 0.8, 22, CONC[p + 1], { f: 2, dens: 6 }); Cyl(0.8, 0.4, 6, 16, '#cfd8dc'); Cyl(0.8, 0.72, 6, 16, '#cfd8dc'); return { chimneys: [[0.75, 0.13, 58]] }; },
      p => { Cyl(0.25, 0.2, 3.5, 60, '#b0bec5'); Cyl(0.42, 0.18, 4.5, 45, '#b0bec5'); Cyl(0.22, 0.45, 3, 52, '#b0bec5'); Cyl(0.65, 0.65, 9, 14, '#eceff1'); Cyl(0.35, 0.78, 8, 14, '#eceff1'); Custom(0.4, 0.4, 0.2, 0.2, () => { line(PW(0.25, 0.2, 30), PW(0.65, 0.65, 10), '#78909c', 1.5); line(PW(0.42, 0.18, 20), PW(0.35, 0.78, 10), '#78909c', 1.5); }); return { chimneys: [[0.25, 0.2, 62]] }; },
      p => { Block(0.08, 0.1, 0.45, 0.4, 18, CONC[p], { f: 2, dens: 5 }); Sphere(0.72, 0.28, 9, '#eceff1'); Sphere(0.72, 0.68, 9, '#eceff1'); Sphere(0.3, 0.72, 8, '#ffcc80'); Cyl(0.15, 0.6, 3, 40, '#9e9e9e'); return { chimneys: [[0.15, 0.6, 40]] }; },
      p => { Block(0.08, 0.08, 0.84, 0.5, 26, '#78909c', { roof: 'gx', rh: 8, roofCol: '#546e7a', f: 1, dens: 6 }); Block(0.2, 0.7, 0.1, 0.1, 50, BRICK[p]); Block(0.6, 0.7, 0.1, 0.1, 50, BRICK[p]); return { chimneys: [[0.25, 0.75, 50], [0.65, 0.75, 50]] }; },
      p => { for (let k = 0; k < 6; k++) Block(0.1 + (k % 3) * 0.2, 0.45 + Math.floor(k / 3) * 0.22, 0.18, 0.12, 5 + ((k * 7) % 3) * 4, ACCENT[(k + p) % 4]); Custom(0.1, 0.1, 0.8, 0.3, () => { box(0.15, 0.15, 0.05, 0.05, 0, 34, '#fbc02d'); box(0.8, 0.15, 0.05, 0.05, 0, 34, '#fbc02d'); box(0.12, 0.13, 0.76, 0.09, 34, 4, '#fbc02d'); }, 38); },
      p => { Custom(0.1, 0.1, 0.6, 0.6, () => { cyl(0.4, 0.4, 0, 18, 34, '#d7d7d7'); const [px, py] = PW(0.4, 0.4, 34); g.fillStyle = '#9e9e9e'; g.beginPath(); g.ellipse(px, py, 15, 7.5, 0, 0, Math.PI * 2); g.fill(); }, 34); Block(0.7, 0.65, 0.22, 0.25, 14, CONC[p]); return { chimneys: [[0.4, 0.4, 36]] }; },
    ],
    '3_4': [
      p => { Cyl(0.22, 0.18, 4.5, 78, '#bdbdbd'); Cyl(0.42, 0.14, 4.5, 70, '#bdbdbd'); Block(0.1, 0.32, 0.58, 0.58, 30, '#7d8a93', { f: 3, dens: 5 }); Cyl(0.82, 0.3, 8, 22, '#e0e0e0'); Cyl(0.8, 0.72, 8, 22, '#ffcc80'); return { chimneys: [[0.22, 0.18, 78], [0.42, 0.14, 70]] }; },
      p => { for (let k = 0; k < 4; k++) Cyl(0.15 + k * 0.17, 0.15 + (k % 2) * 0.12, 3 + (k % 2), 50 + k * 8, '#b0bec5'); Cyl(0.85, 0.15, 1.8, 80, '#9e9e9e'); for (let k = 0; k < 3; k++) Cyl(0.25 + k * 0.25, 0.7, 9, 18, k % 2 ? '#ffcc80' : '#eceff1'); return { chimneys: [[0.85, 0.15, 80]] }; },
      p => { Block(0.15, 0.15, 0.3, 0.3, 70, '#5d4037', { top: z => box(0.2, 0.2, 0.2, 0.2, z, 10, '#3e2723') }); Cyl(0.65, 0.35, 10, 30, '#8d6e63'); Block(0.4, 0.6, 0.5, 0.3, 20, '#6d6d6d'); Custom(0.5, 0.5, 0.1, 0.1, () => line(PW(0.9, 0.9, 0), PW(0.3, 0.3, 60), '#424242', 2.5)); return { chimneys: [[0.3, 0.3, 80]] }; },
      p => { Block(0.08, 0.08, 0.45, 0.84, 28, '#8d8d8d', { roof: 'gy', rh: 8, roofCol: '#546e7a' }); for (let k = 0; k < 3; k++) Block(0.65, 0.12 + k * 0.28, 0.1, 0.1, 60 + k * 6, BRICK[(p + k) % 4]); return { chimneys: [[0.7, 0.17, 60], [0.7, 0.45, 66], [0.7, 0.73, 72]] }; },
      p => { Sphere(0.3, 0.3, 11, '#eceff1'); Sphere(0.7, 0.3, 11, '#eceff1'); Block(0.1, 0.62, 0.3, 0.3, 50, '#90a4ae', { f: 6, dens: 4 }); Cyl(0.7, 0.75, 6, 60, '#bdbdbd'); return { chimneys: [[0.7, 0.75, 60]] }; },
      p => { Block(0.06, 0.06, 0.88, 0.6, 34, '#607d8b', { top: () => { for (let k = 0; k < 6; k++) decal(0.06, 0.06, 0.88, 0.6, 'S', k / 6 + 0.02, k / 6 + 0.1, 0, 34, '#455a64'); } }); Block(0.75, 0.75, 0.12, 0.12, 70, '#9c4a3a'); return { chimneys: [[0.81, 0.81, 70]] }; },
    ],
  };
  const ZB_EXTRA = { '1_1': 30, '1_2': 40, '1_3': 58, '1_4': 140, '2_1': 32, '2_2': 42, '2_3': 100, '2_4': 220, '3_1': 42, '3_2': 58, '3_3': 70, '3_4': 95 };
  function zoneBld(z, L, v, rot = 0) {
    const k = z + '_' + L, shape = v % ZB[k].length, pal = (v >> 3) & 3;
    return make(`zb${k}_${shape}_${pal}`, 1, ZB_EXTRA[k], () => ZB[k][shape](pal), rot);
  }

  // ---------- special buildings ----------
  function sailboat(x, y, col) {
    Custom(x - 0.1, y - 0.05, 0.2, 0.1, () => {
      box(x - 0.12, y - 0.04, 0.24, 0.08, -2, 3, '#fafafa');
      const a = PW(x, y, 1), b = PW(x, y, 22);
      line(a, b, '#5d4037', 0.8);
      fillPts([b, PW(x, y, 4), [a[0] + 9, a[1] - 5]], col);
    }, 0);
  }
  const BD = {
    coal: { extra: 120, draw: () => {
      Custom(0.2, 2.0, 1, 0.85, () => hip(0.2, 2.0, 1.0, 0.85, 0, 14, '#2b2b2b'));
      Block(0.25, 0.25, 1.7, 1.3, 32, '#8f9499', { f: 2, dens: 4, wz: 4 });
      Block(2.05, 0.3, 0.75, 1.1, 48, '#b0b3b6', { f: 4, dens: 4, wz: 6 });
      Custom(1.4, 1.6, 0.5, 0.5, () => line(PW(1.2, 2.3, 4), PW(2.0, 1.5, 30), '#5d4037', 2.5));
      for (const [cx, cy] of [[2.3, 1.85], [2.65, 2.4]]) Custom(cx - 0.1, cy - 0.1, 0.2, 0.2, () => { cyl(cx, cy, 0, 7, 95, '#e0e0e0'); cyl(cx, cy, 68, 7.1, 7, '#c62828'); cyl(cx, cy, 86, 7.1, 7, '#c62828'); }, 95);
      return { chimneys: [[2.3, 1.85, 95], [2.65, 2.4, 95]] };
    } },
    wind: { extra: 64, draw: () => {
      Custom(0.4, 0.4, 0.2, 0.2, () => {
        quadW([[0.38, 0.38, 0], [0.62, 0.38, 0], [0.62, 0.62, 0], [0.38, 0.62, 0]], '#bdbdbd');
        const [px, py] = PW(0.5, 0.5);
        fillPts([[px - 2.2, py], [px + 2.2, py], [px + 1, py - 50], [px - 1, py - 50]], '#f2f2f2', 'rgba(0,0,0,0.25)');
        box(0.46, 0.46, 0.08, 0.08, 49, 4, '#eeeeee');
      }, 50);
      return { hub: [0.5, 0.5, 52] };
    } },
    solar: { extra: 14, draw: () => {
      for (let r = 0; r < 4; r++) {
        const y0 = 0.12 + r * 0.45;
        Custom(0.15, y0, 1.7, 0.3, () => {
          quadW([[0.15, y0, 5], [1.85, y0, 5], [1.85, y0 + 0.32, 2], [0.15, y0 + 0.32, 2]], '#27436e', 'rgba(255,255,255,0.4)');
          for (let k = 1; k < 6; k++) line(PW(0.15 + k * 1.7 / 6, y0, 5), PW(0.15 + k * 1.7 / 6, y0 + 0.32, 2), 'rgba(160,200,255,0.5)', 0.4);
        });
      }
      Block(1.7, 1.82, 0.18, 0.12, 6, '#cfd8dc');
    } },
    wtower: { extra: 62, draw: () => {
      Custom(0.3, 0.3, 0.4, 0.4, () => {
        for (const [lx, ly] of [[0.32, 0.32], [0.68, 0.32], [0.32, 0.68], [0.68, 0.68]]) line(PW(lx, ly, 0), PW(0.5 + (lx - 0.5) * 0.4, 0.5 + (ly - 0.5) * 0.4, 32), '#78909c', 1.4);
        cyl(0.5, 0.5, 30, 11, 15, '#90caf9');
        const [px, py] = PW(0.5, 0.5, 45);
        fillPts([[px - 11, py], [px + 11, py], [px, py - 9]], '#64b5f6', 'rgba(0,0,0,0.2)');
      }, 54);
    } },
    pump: { extra: 40, draw: () => {
      Block(0.2, 0.25, 1.0, 0.75, 16, '#cfd8dc', { f: 1, dens: 4, wc: '#4f6f8f', lit: 0 });
      Block(0.3, 1.2, 1.3, 0.08, 3, '#607d8b', { z: 3 });
      Cyl(1.45, 0.7, 13, 22, '#4fc3f7');
      Cyl(1.5, 1.55, 8, 12, '#4fc3f7');
    } },
    police: { extra: 50, draw: () => {
      Custom(1.8, 0.25, 0.1, 0.1, () => { line(PW(1.85, 0.3, 0), PW(1.85, 0.3, 40), '#9e9e9e', 1); const t = PW(1.85, 0.3, 40); fillPts([t, PW(1.85, 0.3, 33), [t[0] + 9, t[1] + 3.5]], '#1e5bb8'); });
      Block(0.25, 0.25, 1.4, 1.0, 24, '#e3e8ee', { f: 1, dens: 4, wt: 11, top: () => {
        for (const s of 'SE') { decal(0.25, 0.25, 1.4, 1.0, s, 0, 1, 14, 18, '#1e5bb8'); sign(0.25, 0.25, 1.4, 1.0, s, 23.5, 'POLICE', '#1e3a6e', 6); }
        box(0.85, 0.65, 0.12, 0.12, 24, 3, '#e53935');
      } });
      for (const x of [0.35, 0.75, 1.15]) Custom(x, 1.5, 0.28, 0.15, () => { box(x, 1.5, 0.28, 0.15, 0, 4, '#fafafa'); box(x + 0.08, 1.53, 0.1, 0.09, 4, 1.5, '#1e5bb8', null); });
      return { heli: [[0.95, 0.75, 25]] };
    } },
    fire: { extra: 58, draw: () => {
      Block(1.5, 0.25, 0.35, 0.35, 42, '#a33b30', { roof: 'pyr', rh: 8, roofCol: '#5d4037', f: 4, dens: 2, wz: 10 });
      Block(0.2, 0.25, 1.25, 1.1, 22, '#b5473a', { top: () => {
        for (const s of 'SE') { for (let k = 0; k < 3; k++) decal(0.2, 0.25, 1.25, 1.1, s, 0.08 + k * 0.31, 0.32 + k * 0.31, 0, 12, '#eeeeee'); sign(0.2, 0.25, 1.25, 1.1, s, 20, 'FIRE DEPT.', '#fff3e0', 6); }
      } });
      Custom(0.45, 1.55, 0.5, 0.17, () => { box(0.45, 1.55, 0.5, 0.17, 0, 7, '#d32f2f'); box(0.47, 1.58, 0.46, 0.1, 7, 1.2, '#e0e0e0', null); });
    } },
    school: { extra: 50, draw: () => {
      const col = '#c98b54';
      Block(0.2, 0.2, 1.6, 0.55, 18, col, { f: 2, dens: 5, lit: 0.05, roof: 'hip', rh: 7, roofCol: '#8d3b2b', top: () => { sign(0.2, 0.2, 1.6, 0.55, 'S', 17.5, 'SCHOOL', '#fff8e1', 6); } });
      Block(0.2, 0.75, 0.55, 0.95, 18, col, { f: 2, dens: 4, lit: 0.05, roof: 'hip', rh: 7, roofCol: '#8d3b2b' });
      Flat(1.0, 1.0, 0.8, 0.8, '#a1887f');
      Custom(1.7, 1.7, 0.05, 0.05, () => { line(PW(1.7, 1.7, 0), PW(1.7, 1.7, 34), '#9e9e9e', 1); const t = PW(1.7, 1.7, 34); fillPts([t, PW(1.7, 1.7, 27), [t[0] + 9, t[1] + 3.5]], '#e53935'); });
      Tree(1.3, 1.6, 0.9);
    } },
    hospital: { extra: 62, draw: () => {
      Block(0.2, 0.2, 1.6, 1.3, 46, '#f4f4f4', { f: 5, dens: 4, wc: '#5d84ad', wt: 6, top: z => {
        for (const s of 'SE') sign(0.2, 0.2, 1.6, 1.3, s, 46, 'HOSPITAL', '#c62828', 6.5);
        quadW([[0.88, 0.62, z + 0.2], [1.12, 0.62, z + 0.2], [1.12, 1.08, z + 0.2], [0.88, 1.08, z + 0.2]], '#e53935');
        quadW([[0.77, 0.73, z + 0.2], [1.23, 0.73, z + 0.2], [1.23, 0.97, z + 0.2], [0.77, 0.97, z + 0.2]], '#e53935');
      } });
      Custom(1.2, 1.65, 0.36, 0.17, () => { box(1.2, 1.65, 0.36, 0.17, 0, 7, '#ffffff'); decal(1.2, 1.65, 0.36, 0.17, 'S', 0, 1, 3, 5, '#e53935'); });
      return { heli: [[1.45, 0.45, 47]] };
    } },
    park: { extra: 30, draw: () => {
      Tree(0.22, 0.22, 0.9); Tree(0.78, 0.2, 0.8, 1);
      Custom(0.45, 0.45, 0.1, 0.1, () => { cyl(0.5, 0.5, 0, 6, 3, '#b0bec5'); const [px, py] = PW(0.5, 0.5, 3); g.fillStyle = '#4fc3f7'; g.beginPath(); g.ellipse(px, py, 4.5, 2.2, 0, 0, Math.PI * 2); g.fill(); });
      Block(0.2, 0.68, 0.18, 0.06, 2.5, '#8d6e63');
      Tree(0.25, 0.8, 0.85); Tree(0.8, 0.78, 0.9);
    } },
    university: { extra: 70, draw: () => {
      Flat(0.9, 0.9, 1.2, 1.2, '#7cb860');
      Block(0.15, 0.15, 1.9, 0.6, 28, '#a0522d', { f: 3, dens: 5, lit: 0.1, roof: 'gx', rh: 10, roofCol: '#4e4e4e', top: () => sign(0.15, 0.15, 1.9, 0.6, 'S', 27, 'UNIVERSITY', '#fff3e0', 7) });
      Block(2.25, 0.2, 0.5, 0.5, 52, '#b5654a', { f: 6, dens: 2, lit: 0.1, roof: 'pyr', rh: 16, roofCol: '#2e7d32', top: () => { for (const s of 'SE') decal(2.25, 0.2, 0.5, 0.5, s, 0.3, 0.7, 40, 48, '#fafafa'); } });
      Block(0.15, 0.95, 0.6, 1.9, 20, '#b5654a', { f: 2, dens: 4, lit: 0.1, roof: 'hip', rh: 9, roofCol: '#4e4e4e' });
      Block(1.2, 2.25, 1.6, 0.6, 24, '#c98b54', { f: 3, dens: 5, lit: 0.2 });
      Tree(1.2, 1.2, 1); Tree(1.8, 1.25, 1, 1); Tree(1.25, 1.85, 0.9, 1); Tree(2.5, 1.3, 1); Tree(2.6, 1.9, 0.9);
    } },
    marina: { extra: 40, draw: () => {
      Flat(0, 0.95, 2, 1.05, '#3d7fc4', 0.1);
      for (const x of [0.4, 1.0, 1.6]) Flat(x - 0.05, 0.95, 0.1, 0.95, '#a1887f', 1.5);
      Flat(0.05, 0.9, 1.9, 0.1, '#a1887f', 1.5);
      Block(0.2, 0.15, 0.8, 0.5, 10, '#fafafa', { f: 1, dens: 4, wc: '#5d84ad', roof: 'hip', rh: 6, roofCol: '#1e88e5', door: 'S' });
      Tree(1.4, 0.3, 0.9); Tree(1.75, 0.55, 0.8, 1);
      sailboat(0.7, 1.3, '#ffffff'); sailboat(1.3, 1.25, '#ffeb3b'); sailboat(0.7, 1.72, '#ef5350'); sailboat(1.3, 1.7, '#ffffff');
    } },
    seaport: { extra: 60, draw: () => {
      Flat(0, 2.3, 3, 0.7, '#3d7fc4', 0.1);
      Block(0.2, 0.2, 1.1, 0.7, 18, '#90a4ae', { roof: 'gx', rh: 6, roofCol: '#607d8b', top: () => sign(0.2, 0.2, 1.1, 0.7, 'S', 16, 'PORT', '#fff', 6) });
      for (let k = 0; k < 8; k++) Block(1.5 + (k % 4) * 0.33, 0.3 + Math.floor(k / 4) * 0.55, 0.28, 0.14, 5 + (k % 3) * 5, ACCENT[k % 4]);
      for (let k = 0; k < 4; k++) Block(0.3 + k * 0.3, 1.3, 0.26, 0.14, 5 + (k % 2) * 5, ACCENT[(k + 2) % 4]);
      for (const cx of [0.9, 2.1]) Custom(cx, 1.9, 0.3, 0.6, () => {
        line(PW(cx, 1.8, 0), PW(cx, 1.8, 40), '#fbc02d', 2); line(PW(cx + 0.25, 1.8, 0), PW(cx + 0.25, 1.8, 40), '#fbc02d', 2);
        line(PW(cx, 2.15, 0), PW(cx, 2.15, 40), '#fbc02d', 2); line(PW(cx + 0.25, 2.15, 0), PW(cx + 0.25, 2.15, 40), '#fbc02d', 2);
        box(cx - 0.02, 1.6, 0.3, 1.1, 40, 4, '#fbc02d');
      }, 44);
      Custom(0.3, 2.45, 2.3, 0.4, () => {
        box(0.3, 2.45, 2.3, 0.38, -1, 7, '#8e2a2a');
        box(0.35, 2.5, 0.4, 0.28, 6, 14, '#fafafa');
        for (let k = 0; k < 5; k++) box(0.9 + k * 0.33, 2.5, 0.3, 0.28, 6, 6, ACCENT[(k + 1) % 4]);
      }, 20);
    } },
    airport: { extra: 70, draw: () => {
      Flat(0.15, 2.65, 3.7, 0.7, '#4a4f55');
      Flat(0.5, 2.25, 3.0, 0.2, '#5a5f66'); Flat(0.5, 1.9, 0.2, 0.5, '#5a5f66'); Flat(3.3, 1.9, 0.2, 0.5, '#5a5f66');
      Flat(0.3, 0.3, 2.1, 1.6, '#9e9e9e');
      flats.push(() => { g.setLineDash([4, 4]); line(PW(0.3, 3.0, 0.5), PW(3.7, 3.0, 0.5), '#fafafa', 0.9); g.setLineDash([]);
        for (let k = 0; k < 5; k++) { line(PW(0.25, 2.72 + k * 0.12, 0.5), PW(0.45, 2.72 + k * 0.12, 0.5), '#fafafa', 1); line(PW(3.55, 2.72 + k * 0.12, 0.5), PW(3.75, 2.72 + k * 0.12, 0.5), '#fafafa', 1); } });
      Block(0.4, 0.35, 1.8, 0.55, 16, '#e0e6ea', { f: 1, dens: 1, band: true, mx: 0.03, wc: '#6d9ac4', top: () => sign(0.4, 0.35, 1.8, 0.55, 'S', 15, 'AIRPORT', '#1e3a6e', 7) });
      Block(2.7, 0.5, 0.25, 0.25, 40, '#eceff1');
      Block(2.62, 0.42, 0.41, 0.41, 8, '#4f78a0', { z: 40, roof: 'flat', top: z => box(2.66, 0.46, 0.33, 0.33, z, 2, '#eceff1') });
      Block(2.6, 1.2, 1.1, 0.7, 16, '#b0bec5', { roof: 'gx', rh: 6, roofCol: '#78909c', top: () => decal(2.6, 1.2, 1.1, 0.7, 'S', 0.1, 0.9, 0, 12, '#616161') });
      Custom(1.2, 1.4, 0.3, 0.3, () => plane(1.3, 1.45, 3, [1, 0], 1.2));
      return { runway: [[0.4, 3.0], [3.6, 3.0]] };
    } },
    fountain: { extra: 30, draw: () => {
      Tree(0.18, 0.18, 0.8); Tree(0.82, 0.82, 0.8);
      Custom(0.3, 0.3, 0.4, 0.4, () => {
        cyl(0.5, 0.5, 0, 13, 4, '#cfd8dc');
        const [px, py] = PW(0.5, 0.5, 4); g.fillStyle = '#4fc3f7'; g.beginPath(); g.ellipse(px, py, 11, 5.5, 0, 0, Math.PI * 2); g.fill();
        cyl(0.5, 0.5, 4, 2.5, 10, '#eceff1');
        g.strokeStyle = 'rgba(200,235,255,0.9)'; g.lineWidth = 1.2;
        for (const a of [-1, 1]) { g.beginPath(); g.moveTo(px, py - 12); g.quadraticCurveTo(px + a * 6, py - 20, px + a * 9, py - 2); g.stroke(); }
      }, 14);
      Block(0.15, 0.62, 0.05, 0.2, 2.5, '#8d6e63'); Block(0.62, 0.15, 0.2, 0.05, 2.5, '#8d6e63');
    } },
    cityhall: { extra: 70, draw: () => {
      Block(0.2, 0.35, 1.6, 1.05, 24, '#ede7d9', { f: 2, dens: 5, lit: 0.1, top: z => {
        for (const s of 'SE') { for (let k = 0; k < 6; k++) decal(0.2, 0.35, 1.6, 1.05, s, 0.3 + k * 0.07, 0.33 + k * 0.07, 0, 20, '#fffdf7'); sign(0.2, 0.35, 1.6, 1.05, s, 23.5, 'CITY HALL', '#5d4037', 5.5); }
        cyl(1.0, 0.88, z, 13, 10, '#ede7d9');
        const [px, py] = PW(1.0, 0.88, z + 10);
        const gr = g.createRadialGradient(px - 4, py - 8, 2, px, py, 14); gr.addColorStop(0, '#81c784'); gr.addColorStop(1, '#2e7d32');
        g.fillStyle = gr; g.beginPath(); g.ellipse(px, py, 13, 13, 0, Math.PI, 0); g.fill();
        line([px, py - 13], [px, py - 24], '#9e9e9e', 1); fillPts([[px, py - 24], [px, py - 19], [px + 7, py - 21.5]], '#e53935');
      } });
      Tree(0.2, 1.75, 0.8); Tree(1.8, 1.75, 0.8); Tree(1.8, 0.2, 0.7, 1);
    } },
    mansion: { extra: 48, draw: () => {
      Flat(1.25, 1.35, 0.5, 0.4, '#4fc3f7', 0.4, '#eceff1');
      for (let k = 0; k < 4; k++) Block(0.1 + k * 0.45, 0.05, 0.4, 0.06, 4, '#3e7a36');
      Block(0.3, 0.3, 1.3, 0.75, 22, '#f5f0e1', { f: 2, dens: 6, wc: '#4e6d8c', lit: 0.2, roof: 'hip', rh: 12, roofCol: '#37474f', door: 'S', top: () => { for (const s of 'SE') for (let k = 0; k < 4; k++) decal(0.3, 0.3, 1.3, 0.75, s, 0.4 + k * 0.06, 0.43 + k * 0.06, 0, 18, '#ffffff'); } });
      Custom(0.6, 1.4, 0.3, 0.3, () => { cyl(0.75, 1.55, 0, 8, 3, '#cfd8dc'); cyl(0.75, 1.55, 3, 2, 7, '#eceff1'); });
      Tree(0.15, 1.85, 0.9, 1); Tree(1.85, 0.4, 0.9, 1); Tree(0.25, 1.2, 0.7); Tree(1.85, 1.85, 0.8);
    } },
    stadium: { extra: 50, draw: () => {
      Custom(0.2, 0.2, 2.6, 2.6, () => {
        const [cx, cy] = PW(1.5, 1.5), RX = 2.3 * HW * 0.62, RY = RX / 2;
        g.fillStyle = '#9e9e9e'; g.beginPath(); g.ellipse(cx, cy, RX, RY, 0, 0, Math.PI); g.lineTo(cx - RX, cy - 18); g.ellipse(cx, cy - 18, RX, RY, 0, Math.PI, 0, true); g.closePath(); g.fill();
        g.fillStyle = '#bdbdbd'; g.beginPath(); g.ellipse(cx, cy - 18, RX, RY, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#1565c0'; g.beginPath(); g.ellipse(cx, cy - 18, RX * 0.88, RY * 0.88, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#e0e0e0'; g.beginPath(); g.ellipse(cx, cy - 16, RX * 0.66, RY * 0.66, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#43a047'; g.beginPath(); g.ellipse(cx, cy - 15, RX * 0.6, RY * 0.6, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 0.8;
        g.beginPath(); g.ellipse(cx, cy - 15, RX * 0.12, RY * 0.12, 0, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.moveTo(cx - RX * 0.3, cy - 15 - RY * 0.52); g.lineTo(cx + RX * 0.3, cy - 15 + RY * 0.52); g.stroke();
      }, 18);
      for (const [x, y] of [[0.15, 0.15], [2.85, 0.15], [0.15, 2.85], [2.85, 2.85]]) Custom(x, y, 0.05, 0.05, () => { line(PW(x, y, 0), PW(x, y, 46), '#9e9e9e', 1.3); box(x - 0.06, y - 0.06, 0.12, 0.12, 46, 4, '#fff59d'); }, 46);
    } },
    goldtower: { extra: 300, draw: () => {
      const gold = '#c9a227';
      Block(0.2, 0.2, 1.6, 1.6, 50, '#a1887f', { f: 5, dens: 6, wc: '#5d4037', lit: 0.25 });
      Block(0.35, 0.35, 1.3, 1.3, 120, gold, { z: 50, f: 24, dens: 4, wc: '#fff1a8', lit: 0.3, mx: 0.15, mz: 0.15 });
      Block(0.55, 0.55, 0.9, 0.9, 70, gold, { z: 170, f: 14, dens: 4, wc: '#fff1a8', lit: 0.3, mx: 0.15, mz: 0.15, roof: 'pyr', rh: 30, roofCol: '#ffd54f', top: () => { const a = PW(1, 1, 270), b = PW(1, 1, 296); line(a, b, '#ffd54f', 1.6); circle(b[0], b[1], 1.6, '#ffffff'); } });
    } },
    monument: { extra: 120, draw: () => {
      Flat(0.3, 0.3, 1.4, 1.4, '#d7ccc8');
      Block(0.6, 0.6, 0.8, 0.8, 4, '#bcaaa4');
      Block(0.75, 0.75, 0.5, 0.5, 4, '#a1887f', { z: 4 });
      Block(0.88, 0.88, 0.24, 0.24, 90, '#eceff1', { z: 8, roof: 'pyr', rh: 12, roofCol: '#ffd54f' });
      Tree(0.25, 0.25, 0.9, 1); Tree(1.75, 0.25, 0.9, 1); Tree(0.25, 1.75, 0.9, 1); Tree(1.75, 1.75, 0.9, 1);
    } },
  };
  // ---------- more zone buildings (version 3) ----------
  const ZB2 = {
    '1_1': [
      p => { Block(0.2, 0.25, 0.55, 0.4, 8, WALL[p + 3], { f: 1, dens: 4, wc: '#4e6d8c', door: 'S' }); Block(0.78, 0.3, 0.14, 0.3, 5, '#9e9e9e'); Car(0.8, 0.36, false, CARS[p]); Tree(0.15, 0.85); },
      p => { House(0.25, 0.25, 0.5, 0.45, 4, '#8d6e63', ROOF[p + 5], 'gy', { rh: 15 }); Tree(0.12, 0.15, 0.9, 1); Tree(0.85, 0.2, 1, 1); Tree(0.85, 0.85, 0.8, 1); },
      p => { House(0.12, 0.15, 0.32, 0.3, 8, WALL[p + 4], ROOF[p + 3], 'hip'); House(0.55, 0.5, 0.33, 0.33, 9, WALL[p], ROOF[p + 2], 'hip'); Block(0.1, 0.55, 0.38, 0.04, 2.5, '#fafafa'); Flat(0.12, 0.62, 0.3, 0.25, '#7a5a3a'); },
    ],
    '1_2': [
      p => { Block(0.15, 0.15, 0.7, 0.6, 22, CONC[p + 2], { f: 3, dens: 4, lit: 0.15, balc: true, door: 'S' }); Tree(0.85, 0.85, 0.7); },
      p => { Block(0.12, 0.2, 0.76, 0.55, 22, BRICK[p], { f: 3, dens: 5, lit: 0.15, roof: 'gx', rh: 9, roofCol: '#5d5d5d', door: 'S' }); Tree(0.15, 0.88, 0.7, 1); },
      p => { Block(0.1, 0.15, 0.36, 0.5, 15, WALL[p + 2], { f: 2, dens: 4, wc: '#4e6d8c', roof: 'hip', rh: 7, roofCol: ROOF[p] }); Block(0.5, 0.15, 0.36, 0.5, 15, WALL[p + 4], { f: 2, dens: 4, wc: '#4e6d8c', roof: 'hip', rh: 7, roofCol: ROOF[p] }); Car(0.2, 0.75, true, CARS[p + 1]); Car(0.6, 0.75, true, CARS[p + 3]); },
    ],
    '1_3': [
      p => { const c = CONC[p + 3]; Block(0.08, 0.08, 0.84, 0.25, 30, c, { f: 4, dens: 5, lit: 0.18 }); Block(0.08, 0.33, 0.25, 0.59, 30, c, { f: 4, dens: 5, lit: 0.18 }); Block(0.67, 0.33, 0.25, 0.59, 30, c, { f: 4, dens: 5, lit: 0.18 }); Tree(0.5, 0.65, 0.9); },
      p => { Block(0.12, 0.12, 0.76, 0.76, 38, '#eceff1', { f: 5, dens: 5, lit: 0.18, top: () => { for (const s of 'SENW') for (let k = 0; k < 3; k++) decal(0.12, 0.12, 0.76, 0.76, s, 0.1 + k * 0.32, 0.22 + k * 0.32, 0, 38, ACCENT[p + k]); } }); },
      p => { Block(0.1, 0.1, 0.8, 0.4, 36, CONC[p], { f: 5, dens: 5, lit: 0.18, top: z => quadW([[0.14, 0.14, z + 0.3], [0.86, 0.14, z + 0.3], [0.86, 0.46, z + 0.3], [0.14, 0.46, z + 0.3]], '#7cb342') }); Block(0.1, 0.5, 0.8, 0.4, 20, CONC[p], { f: 3, dens: 5, lit: 0.18, top: z => quadW([[0.14, 0.54, z + 0.3], [0.86, 0.54, z + 0.3], [0.86, 0.86, z + 0.3], [0.14, 0.86, z + 0.3]], '#8bc34a') }); },
    ],
    '1_4': [
      p => { Custom(0.2, 0.2, 0.6, 0.6, () => { cyl(0.5, 0.5, 0, 16, 100, '#eceff1'); cylBands(0.5, 0.5, 0, 16, 100, 14, 'rgba(60,90,130,0.75)'); cyl(0.5, 0.5, 100, 10, 8, '#b0bec5'); }, 108); },
      p => { Block(0.08, 0.1, 0.24, 0.24, 90, CONC[p], { f: 12, dens: 6, lit: 0.2 }); Block(0.4, 0.45, 0.24, 0.24, 105, CONC[p], { f: 14, dens: 6, lit: 0.2 }); Block(0.68, 0.12, 0.24, 0.24, 80, CONC[p], { f: 10, dens: 6, lit: 0.2 }); },
      p => { Block(0.16, 0.16, 0.68, 0.68, 96, WALL[p + 1], { f: 12, dens: 5, lit: 0.2, top: z => { quadW([[0.2, 0.2, z + 0.3], [0.8, 0.2, z + 0.3], [0.8, 0.8, z + 0.3], [0.2, 0.8, z + 0.3]], '#7cb342'); for (const s of 'SENW') decal(0.16, 0.16, 0.68, 0.68, s, 0, 1, z - 6, z, ACCENT[p]); } }); },
    ],
    '2_1': [
      p => { Flat(0.12, 0.6, 0.76, 0.3, '#d7ccc8'); Block(0.15, 0.15, 0.6, 0.4, 10, WALL[p + 3], { f: 1, dens: 4, wc: '#5d84ad', door: 'S' }); for (const x of [0.25, 0.55]) Block(x, 0.7, 0.03, 0.03, 7, '#9e9e9e', { roof: 'pyr', rh: 3, top: z => pyramid(x - 0.1, 0.62, 0.23, 0.18, z, 3, ACCENT[p]) }); },
      p => { Block(0.2, 0.2, 0.6, 0.55, 12, '#ffe0b2', { roof: 'gx', rh: 9, roofCol: '#8d6e63', f: 1, dens: 4, wc: '#5d84ad', door: 'S', top: () => sign(0.2, 0.2, 0.6, 0.55, 'S', 11, 'BAKERY', '#6d4c41', 4.5) }); Tree(0.88, 0.2, 0.7); },
      p => { Flat(0.08, 0.55, 0.84, 0.37, '#6b6f73'); Block(0.1, 0.1, 0.8, 0.42, 11, '#fafafa', { top: z => { decal(0.1, 0.1, 0.8, 0.42, 'S', 0, 1, z - 4, z, ACCENT[p + 1]); sign(0.1, 0.1, 0.8, 0.42, 'S', z - 0.4, 'MARKET', '#fff', 4); } }); Car(0.2, 0.65, false, CARS[p]); Car(0.55, 0.7, false, CARS[p + 2]); },
    ],
    '2_2': [
      p => { Flat(0.55, 0.62, 0.32, 0.25, '#4fc3f7', 0.4, '#eceff1'); Block(0.12, 0.12, 0.5, 0.75, 30, WALL[p + 1], { f: 5, dens: 5, lit: 0.3, top: z => box(0.2, 0.3, 0.3, 0.04, z, 5, ACCENT[p]) }); Tree(0.85, 0.25, 0.7); },
      p => { [0.1, 0.38, 0.66].forEach((x, k) => Block(x, 0.2, 0.25, 0.6, 12 + k * 3, WALL[p + k * 2], { f: 1, dens: 3, wc: '#5d84ad', door: 'S', top: () => awning(x, 0.2, 0.25, 0.6, 'S', 9, ACCENT[p + k]) })); },
      p => { Flat(0.1, 0.62, 0.8, 0.28, '#9e9e9e'); Block(0.1, 0.1, 0.8, 0.48, 14, '#cfd8dc', { f: 1, dens: 1, band: true, wc: '#90caf9', mx: 0.03, wz: 1, wt: 2 }); Car(0.2, 0.7, true, CARS[p]); Car(0.5, 0.7, true, CARS[p + 1]); Car(0.2, 0.82, true, CARS[p + 2]); },
    ],
    '2_3': [
      p => { Block(0.1, 0.1, 0.8, 0.8, 46, GLASS[p + 1], { f: 7, dens: 6, wc: U.shade(GLASS[p + 1], 1.3), mx: 0.1, mz: 0.2, top: z => quadW([[0.15, 0.15, z + 0.3], [0.85, 0.15, z + 0.3], [0.85, 0.85, z + 0.3], [0.15, 0.85, z + 0.3]], '#8bc34a') }); },
      p => { Block(0.12, 0.12, 0.76, 0.76, 54, '#37474f', { f: 8, dens: 5, wc: '#90a4ae', lit: 0.2, top: () => { for (const s of 'SE') decal(0.12, 0.12, 0.76, 0.76, s, 0.15, 0.85, 30, 48, ['#e91e63', '#00bcd4', '#ffc107', '#8bc34a'][p]); } }); },
      p => { Block(0.08, 0.08, 0.36, 0.84, 50, CONC[p], { f: 7, dens: 6, wc: GLASS[p], lit: 0.12 }); Block(0.56, 0.08, 0.36, 0.84, 44, CONC[p], { f: 6, dens: 6, wc: GLASS[p], lit: 0.12 }); Block(0.44, 0.35, 0.12, 0.3, 6, '#90caf9', { z: 30 }); },
    ],
    '2_4': [
      p => { const c = GLASS[p + 2]; for (let k = 0; k < 5; k++) { const o = k % 2 ? 0.2 : 0.14, s = 1 - 2 * o; Block(o, o, s, s, 30, c, { z: k * 30, f: 4, dens: 5, wc: U.shade(c, 1.3), mx: 0.1, lit: 0.15 }); } },
      p => { Block(0.3, 0.3, 0.4, 0.4, 150, '#b0bec5', { f: 22, dens: 4, wc: GLASS[p], mx: 0.15, lit: 0.15, top: z => { cyl(0.5, 0.5, z, 11, 14, GLASS[p]); const a = PW(0.5, 0.5, z + 14), b = PW(0.5, 0.5, z + 40); line(a, b, '#757575', 1.4); } }); },
      p => { Block(0.08, 0.2, 0.84, 0.6, 125, GLASS[p + 3], { f: 20, dens: 6, wc: U.shade(GLASS[p + 3], 1.3), mx: 0.1, lit: 0.15, top: z => { quadW([[0.3, 0.3, z + 0.3], [0.7, 0.3, z + 0.3], [0.7, 0.7, z + 0.3], [0.3, 0.7, z + 0.3]], '#455a64'); const c = PW(0.5, 0.5, z + 0.5); g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath(); g.moveTo(c[0] - 3, c[1] - 2); g.lineTo(c[0] - 3, c[1] + 2); g.moveTo(c[0] + 3, c[1] - 2); g.lineTo(c[0] + 3, c[1] + 2); g.moveTo(c[0] - 3, c[1]); g.lineTo(c[0] + 3, c[1]); g.stroke(); } }); },
    ],
    '3_1': [
      p => { Block(0.12, 0.15, 0.7, 0.6, 11, CONC[p], { roof: 'gx', rh: 5, roofCol: '#78909c', top: z => { for (let k = 0; k < 3; k++) quadW([[0.18 + k * 0.21, 0.2, z + 1.5], [0.36 + k * 0.21, 0.2, z + 1.5], [0.36 + k * 0.21, 0.42, z + 4], [0.18 + k * 0.21, 0.42, z + 4]], '#27436e', 'rgba(255,255,255,0.4)'); } }); Truck(0.6, 0.8, true); },
      p => { Block(0.1, 0.1, 0.4, 0.4, 9, CONC[p + 1], { door: 'S' }); for (const y of [0.15, 0.4, 0.65]) Custom(0.6, y, 0.3, 0.15, () => { box(0.62, y, 0.3, 0.14, 0, 6, '#eceff1'); }, 6); },
      p => { for (const [x, y, c] of [[0.15, 0.15, '#8d6e63'], [0.5, 0.2, '#607d8b'], [0.2, 0.55, '#a1887f'], [0.55, 0.55, '#78909c']]) Custom(x, y, 0.3, 0.3, () => pyramid(x, y, 0.3, 0.3, 0, 9, c), 9); Block(0.75, 0.75, 0.15, 0.15, 6, '#fbc02d'); },
    ],
    '3_2': [
      p => { Block(0.1, 0.2, 0.7, 0.6, 15, '#efebe9', { f: 1, dens: 5, roof: 'gx', rh: 6, roofCol: '#8d6e63' }); Block(0.82, 0.25, 0.08, 0.08, 34, '#9e9e9e'); Block(0.82, 0.55, 0.08, 0.08, 30, '#9e9e9e'); return { chimneys: [[0.86, 0.29, 34], [0.86, 0.59, 30]] }; },
      p => { Block(0.06, 0.1, 0.88, 0.5, 14, '#90a4ae', { f: 1, dens: 7, top: () => decal(0.06, 0.1, 0.88, 0.5, 'S', 0.05, 0.4, 0, 10, '#546e7a') }); Truck(0.1, 0.72, true, ACCENT[p]); Truck(0.5, 0.72, true); },
      p => { const wall = '#cfd8dc'; Custom(0.1, 0.15, 0.8, 0.7, () => { box(0.1, 0.15, 0.8, 0.7, 0, 13, wall); for (let k = 0; k < 4; k++) gable(0.1 + k * 0.2, 0.15, 0.2, 0.7, 13, 6, '#1e88e5', wall, 'y'); }, 19); },
    ],
    '3_3': [
      p => { Block(0.1, 0.1, 0.25, 0.25, 62, '#bdbdbd'); for (let k = 0; k < 3; k++) Cyl(0.5 + k * 0.15, 0.25, 6, 32, '#d7d7d7'); Block(0.15, 0.55, 0.7, 0.35, 16, '#9e9e9e', { f: 1, dens: 5 }); Custom(0.4, 0.4, 0.1, 0.1, () => line(PW(0.3, 0.3, 50), PW(0.5, 0.25, 32), '#616161', 2.5)); return { chimneys: [[0.22, 0.22, 62]] }; },
      p => { for (let k = 0; k < 6; k++) Block(0.12 + (k % 3) * 0.26, 0.12 + Math.floor(k / 3) * 0.3, 0.14, 0.14, 10, '#78909c', { top: z => box(0.14 + (k % 3) * 0.26, 0.14 + Math.floor(k / 3) * 0.3, 0.1, 0.1, z, 6, '#b0bec5') }); Block(0.1, 0.72, 0.8, 0.2, 14, CONC[p], { f: 1, dens: 5 }); Custom(0.5, 0.5, 0.1, 0.1, () => { for (let k = 0; k < 3; k++) line(PW(0.18 + k * 0.26, 0.4, 22), PW(0.18 + k * 0.26 + 0.26, 0.4, 22), '#424242', 0.6); }); },
      p => { Block(0.1, 0.5, 0.8, 0.4, 20, BRICK[p], { f: 2, dens: 5, roof: 'gx', rh: 7, roofCol: '#5d4037' }); for (let k = 0; k < 3; k++) Cyl(0.22 + k * 0.28, 0.25, 8, 16, '#b87333'); Block(0.82, 0.12, 0.08, 0.08, 40, BRICK[p + 1]); return { chimneys: [[0.86, 0.16, 40]] }; },
    ],
    '3_4': [
      p => { Block(0.06, 0.3, 0.88, 0.62, 34, '#546e7a', { roof: 'gx', rh: 9, roofCol: '#455a64', top: () => decal(0.06, 0.3, 0.88, 0.62, 'S', 0.35, 0.65, 0, 14, '#ff6f00') }); Cyl(0.25, 0.15, 5, 85, '#9e9e9e'); Cyl(0.7, 0.15, 5, 78, '#9e9e9e'); return { chimneys: [[0.25, 0.15, 85], [0.7, 0.15, 78]] }; },
      p => { Sphere(0.25, 0.25, 10, '#eceff1'); Sphere(0.6, 0.22, 8, '#eceff1'); for (let k = 0; k < 3; k++) Cyl(0.2 + k * 0.2, 0.6, 3, 55 + k * 10, '#b0bec5'); Cyl(0.85, 0.85, 1.6, 90, '#9e9e9e'); Block(0.65, 0.5, 0.25, 0.25, 18, '#78909c'); return { chimneys: [[0.85, 0.85, 90]] }; },
      p => { Block(0.06, 0.06, 0.88, 0.6, 26, '#eceff1', { f: 1, dens: 1, band: true, wc: '#90a4ae', wz: 16, top: () => { sign(0.06, 0.06, 0.88, 0.6, 'S', 14, 'MOTORS', ACCENT[p], 6); } }); for (let k = 0; k < 6; k++) Car(0.1 + k * 0.14, 0.78, false, CARS[k]); },
    ],
  };
  for (const k in ZB2) ZB[k].push(...ZB2[k]);
  // ---------- even more zone buildings (version 4) ----------
  function coolTower(x, y, r, h, col) {
    if (REC) { REC.p.push(['tower', x, y, r, h, col]); return; }
    const [px, py] = PW(x, y, 0);
    const gr = g.createLinearGradient(px - r, 0, px + r, 0);
    gr.addColorStop(0, U.shade(col, 1.0)); gr.addColorStop(0.5, U.shade(col, 0.85)); gr.addColorStop(1, U.shade(col, 0.6));
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(px - r, py);
    g.quadraticCurveTo(px - r * 0.5, py - h * 0.65, px - r * 0.68, py - h);
    g.lineTo(px + r * 0.68, py - h);
    g.quadraticCurveTo(px + r * 0.5, py - h * 0.65, px + r, py);
    g.ellipse(px, py, r, r / 2, 0, 0, Math.PI, false);
    g.closePath(); g.fill();
    g.fillStyle = U.shade(col, 0.55); g.beginPath(); g.ellipse(px, py - h, r * 0.68, r * 0.34, 0, 0, Math.PI * 2); g.fill();
  }
  const PASTEL = cyc(['#ef9a9a', '#90caf9', '#fff59d', '#a5d6a7', '#ce93d8', '#ffcc80']);
  const ZB3 = {
    '1_1': [
      p => { House(0.1, 0.12, 0.36, 0.3, 8, WALL[p], ROOF[p], 'gx'); Block(0.52, 0.45, 0.36, 0.42, 11, '#b71c1c', { roof: 'gy', rh: 7, roofCol: '#5d4037', door: 'S', plain: true }); Cyl(0.85, 0.18, 4, 20, '#cfd8dc'); },
      p => { Flat(0.6, 0.6, 0.28, 0.25, '#4fc3f7', 0.4, '#eceff1'); Block(0.15, 0.2, 0.55, 0.4, 11, '#fafafa', { f: 1, dens: 1, band: true, wc: '#5d84ad', mx: 0.06, door: 'S', plain: true }); Block(0.15, 0.2, 0.3, 0.4, 6, '#eceff1', { z: 11, f: 1, dens: 2, wc: '#5d84ad', plain: true }); Tree(0.85, 0.2, 0.8, 3); },
      p => { Flat(0.62, 0.15, 0.25, 0.3, '#8d6e63'); House(0.22, 0.3, 0.45, 0.4, 7, '#f3e5ab', '#a1887f', 'hip', { rh: 11 }); Tree(0.12, 0.85, 0.8, 4); Tree(0.85, 0.8, 0.8, 2); },
    ],
    '1_2': [
      p => { [0.08, 0.29, 0.5, 0.71].forEach((x, k) => Block(x, 0.25, 0.2, 0.5, 20, PASTEL[p + k], { f: 3, dens: 4, wc: '#4e6d8c', roof: 'gy', rh: 8, roofCol: ROOF[(p + k) % 3], door: 'S' })); },
      p => { Block(0.15, 0.2, 0.7, 0.5, 16, WALL[p + 2], { f: 2, dens: 4, wc: '#4e6d8c', door: 'S', plain: true, top: z => { for (let k = 0; k < 3; k++) quadW([[0.2 + k * 0.21, 0.25, z + 1], [0.38 + k * 0.21, 0.25, z + 1], [0.38 + k * 0.21, 0.6, z + 3], [0.2 + k * 0.21, 0.6, z + 3]], '#27436e', 'rgba(255,255,255,0.4)'); } }); Tree(0.12, 0.85, 0.7, 2); },
      p => { Block(0.15, 0.15, 0.5, 0.3, 16, WALL[p + 3], { f: 2, dens: 4, wc: '#4e6d8c', roof: 'hip', rh: 8, roofCol: ROOF[p + 1] }); Block(0.15, 0.45, 0.25, 0.38, 16, WALL[p + 3], { f: 2, dens: 3, wc: '#4e6d8c', roof: 'hip', rh: 8, roofCol: ROOF[p + 1], door: 'E' }); Car(0.7, 0.6, false, CARS[p + 2]); Tree(0.85, 0.2, 0.8, 4); },
    ],
    '1_3': [
      p => { Block(0.12, 0.12, 0.66, 0.76, 30, BRICK[p], { f: 4, dens: 5, lit: 0.18, door: 'S' }); Block(0.62, 0.62, 0.26, 0.26, 40, BRICK[p], { f: 5, dens: 3, roof: 'pyr', rh: 11, roofCol: '#455a64' }); },
      p => { Block(0.1, 0.12, 0.8, 0.76, 34, CONC[p + 1], { f: 4, dens: 5, wz: 8, lit: 0.2, top: () => { for (const sd of 'SENW') { decal(0.1, 0.12, 0.8, 0.76, sd, 0.05, 0.95, 1, 6.5, '#7aa0c4'); awning(0.1, 0.12, 0.8, 0.76, sd, 8, ACCENT[p]); } } }); },
      p => { Block(0.1, 0.1, 0.5, 0.8, 32, WALL[p + 4], { f: 4, dens: 4, lit: 0.18 }); Cyl(0.72, 0.62, 12, 32, WALL[p + 4], 0, 4); Block(0.6, 0.1, 0.3, 0.3, 24, WALL[p + 4], { f: 3, dens: 3 }); },
    ],
    '1_4': [
      p => { const c = CONC[p + 2]; for (let k = 0; k < 4; k++) { const o = 0.1 + k * 0.07; Block(o, o, 1 - 2 * o, 1 - 2 * o, 28, c, { z: k * 28, f: 4, dens: 5, lit: 0.2, plain: true, top: z => quadW([[o + 0.02, o + 0.02, z + 0.3], [1 - o - 0.02, o + 0.02, z + 0.3], [1 - o - 0.02, o + 0.09, z + 0.3], [o + 0.02, o + 0.09, z + 0.3]], '#7cb342') }); } },
      p => { Block(0.08, 0.3, 0.32, 0.4, 110, CONC[p], { f: 14, dens: 6, lit: 0.2 }); Block(0.6, 0.3, 0.32, 0.4, 100, CONC[p], { f: 13, dens: 6, lit: 0.2 }); Block(0.4, 0.42, 0.2, 0.16, 7, '#90caf9', { z: 72, plain: true }); },
      p => { Block(0.25, 0.25, 0.5, 0.5, 125, GLASS[p + 1], { f: 20, dens: 4, wc: U.shade(GLASS[p + 1], 1.3), mx: 0.12, lit: 0.2, top: () => { for (const sd of 'SENW') for (const t of [0.1, 0.55]) decal(0.25, 0.25, 0.5, 0.5, sd, t, t + 0.12, 4, 120, '#558b2f'); } }); },
    ],
    '2_1': [
      p => { Block(0.2, 0.25, 0.55, 0.45, 11, '#fff8e1', { door: 'S', f: 1, dens: 4, wc: '#5d84ad', top: () => { awning(0.2, 0.25, 0.55, 0.45, 'S', 9, '#43a047'); awning(0.2, 0.25, 0.55, 0.45, 'E', 9, '#43a047'); } }); for (let k = 0; k < 5; k++) Custom(0.22 + k * 0.1, 0.8, 0.05, 0.05, () => { cyl(0.24 + k * 0.1, 0.84, 0, 2.2, 2.5, '#8d6e63'); circle(...PW(0.24 + k * 0.1, 0.84, 4.5), 2.3, ['#e91e63', '#ffeb3b', '#ab47bc', '#ff7043', '#ffffff'][k]); }); },
      p => { Block(0.15, 0.2, 0.7, 0.55, 12, '#ffffff', { f: 1, dens: 4, wc: '#7aa0c4', door: 'S', top: z => { for (const sd of 'SE') { decal(0.15, 0.2, 0.7, 0.55, sd, 0.42, 0.58, z - 4, z - 1, '#2e7d32'); decal(0.15, 0.2, 0.7, 0.55, sd, 0.48, 0.52, z - 5.5, z + 0.5, '#2e7d32'); } } }); Tree(0.85, 0.88, 0.6, 2); },
      p => { Flat(0.08, 0.08, 0.84, 0.84, '#5f6368'); Block(0.25, 0.25, 0.45, 0.4, 10, '#ffca28', { f: 1, dens: 4, wc: '#5d84ad', top: () => { sign(0.25, 0.25, 0.45, 0.4, 'S', 9.5, 'BURGER', '#c62828', 4.5); sign(0.25, 0.25, 0.45, 0.4, 'E', 9.5, 'BURGER', '#c62828', 4.5); } }); Custom(0.85, 0.15, 0.03, 0.03, () => { line(PW(0.86, 0.16, 0), PW(0.86, 0.16, 22), '#9e9e9e', 1); box(0.8, 0.13, 0.12, 0.05, 22, 7, '#c62828'); }, 22); Car(0.12, 0.75, true, CARS[p]); },
    ],
    '2_2': [
      p => { Flat(0.08, 0.64, 0.84, 0.28, '#6b6f73'); Block(0.08, 0.1, 0.84, 0.5, 13, '#eceff1', { top: z => { for (const sd of 'SE') { decal(0.08, 0.1, 0.84, 0.5, sd, 0, 1, z - 4, z, '#2e7d32'); sign(0.08, 0.1, 0.84, 0.5, sd, z - 0.4, 'SUPERMARKET', '#ffffff', 3.8); decal(0.08, 0.1, 0.84, 0.5, sd, 0.4, 0.6, 0, 6, '#90caf9'); } } }); for (let k = 0; k < 4; k++) Car(0.12 + k * 0.2, 0.72, false, CARS[p + k]); },
      p => { Block(0.12, 0.15, 0.76, 0.7, 20, '#263238', { f: 2, dens: 1, band: true, wc: '#80deea', lit: 0.6, mx: 0.04, top: () => { for (const sd of 'SE') sign(0.12, 0.15, 0.76, 0.7, sd, 19, 'FITNESS', '#ffeb3b', 5); } }); },
      p => { Flat(0.62, 0.55, 0.3, 0.35, '#d7ccc8'); Block(0.1, 0.12, 0.5, 0.5, 18, BRICK[p], { f: 2, dens: 3, door: 'S', top: () => awning(0.1, 0.12, 0.5, 0.5, 'S', 7, ACCENT[p + 1]) }); for (const [x, y] of [[0.7, 0.65], [0.84, 0.78]]) Custom(x, y, 0.05, 0.05, () => { line(PW(x, y, 0), PW(x, y, 7), '#9e9e9e', 0.6); pyramid(x - 0.08, y - 0.08, 0.16, 0.16, 7, 3, ACCENT[p + 2]); }); },
    ],
    '2_3': [
      p => { Block(0.12, 0.12, 0.76, 0.76, 58, WALL[p + 2], { f: 8, dens: 5, lit: 0.3, plain: true, top: z => { quadW([[0.25, 0.25, z + 0.3], [0.75, 0.25, z + 0.3], [0.75, 0.6, z + 0.3], [0.25, 0.6, z + 0.3]], '#4fc3f7', '#ffffff'); box(0.2, 0.68, 0.3, 0.12, z, 4, '#eceff1'); } }); },
      p => { Block(0.1, 0.1, 0.8, 0.8, 40, '#cfd8dc', { f: 6, dens: 6, wc: GLASS[p], lit: 0.15, plain: true, top: z => pyramid(0.3, 0.3, 0.4, 0.4, z, 15, '#90caf9') }); },
      p => { const c = BRICK[p + 1]; Custom(0.1, 0.15, 0.8, 0.7, () => { bldg(0.1, 0.15, 0.8, 0.7, 0, 34, c, { f: 4, dens: 6, wc: '#37474f', lit: 0.25, roof: 'none', plain: true }); for (let k = 0; k < 4; k++) gable(0.1 + k * 0.2, 0.15, 0.2, 0.7, 34, 6, '#546e7a', c, 'y'); }, 40); },
    ],
    '2_4': [
      p => { Block(0.15, 0.15, 0.7, 0.7, 60, GLASS[p], { f: 9, dens: 5, wc: U.shade(GLASS[p], 1.3), mx: 0.1, lit: 0.2, plain: true, top: z => pyramid(0.15, 0.15, 0.7, 0.7, z, 140, U.shade(GLASS[p], 1.15)) }); },
      p => { Block(0.2, 0.2, 0.6, 0.6, 150, '#cfd8dc', { f: 24, dens: 5, wc: GLASS[p + 1], mx: 0.12, lit: 0.2, plain: true, top: z => { for (const [x, y] of [[0.2, 0.2], [0.68, 0.2], [0.2, 0.68], [0.68, 0.68]]) pyramid(x, y, 0.12, 0.12, z, 20, '#b0bec5'); } }); },
      p => { Block(0.18, 0.18, 0.64, 0.64, 160, '#37474f', { f: 26, dens: 5, wc: '#ffe082', lit: 0.35, plain: true, top: z => { box(0.4, 0.4, 0.2, 0.2, z, 6, '#546e7a'); const a = PW(0.5, 0.5, z + 6), b = PW(0.5, 0.5, z + 34); line(a, b, '#b0bec5', 1.2); circle(b[0], b[1], 1.6, '#ff1744'); const m = PW(0.5, 0.5, z + 20); circle(m[0], m[1], 1.2, '#ff1744'); } }); },
    ],
    '3_1': [
      p => { for (let k = 0; k < 3; k++) Block(0.1 + k * 0.28, 0.15, 0.24, 0.7, 6, '#b2ebf2', { roof: 'gy', rh: 4, roofCol: '#e0f7fa', plain: true }); },
      p => { Block(0.15, 0.15, 0.6, 0.5, 11, '#90a4ae', { top: () => { for (const sd of 'SE') { decal(0.15, 0.15, 0.6, 0.5, sd, 0.1, 0.45, 0, 8, '#424242'); decal(0.15, 0.15, 0.6, 0.5, sd, 0.55, 0.9, 0, 8, '#424242'); sign(0.15, 0.15, 0.6, 0.5, sd, 11, 'GARAGE', '#fdd835', 4.5); } } }); for (let k = 0; k < 3; k++) Cyl(0.82, 0.2 + k * 0.08, 3, 2 + k * 1.5, '#212121'); Car(0.2, 0.78, true, CARS[p]); },
      p => { Block(0.15, 0.2, 0.5, 0.55, 14, BRICK[p], { roof: 'gx', rh: 6, roofCol: '#5d4037', f: 1, dens: 3 }); Cyl(0.78, 0.3, 6, 16, '#b87333'); Cyl(0.78, 0.65, 6, 16, '#b87333'); },
    ],
    '3_2': [
      p => { Block(0.1, 0.4, 0.8, 0.5, 14, '#eceff1', { f: 1, dens: 6, wc: '#7aa0c4' }); for (let k = 0; k < 4; k++) Cyl(0.15 + k * 0.2, 0.2, 4, 26, '#cfd8dc'); },
      p => { Block(0.1, 0.1, 0.55, 0.6, 15, '#a1887f', { roof: 'gx', rh: 6, roofCol: '#6d4c41', f: 1, dens: 4 }); for (let k = 0; k < 3; k++) Block(0.72, 0.12 + k * 0.18, 0.2, 0.12, 3 + k * 2, '#d7a86e'); Truck(0.15, 0.78, true, '#8d6e63'); },
      p => { Block(0.1, 0.1, 0.55, 0.8, 16, '#fff8e1', { f: 1, dens: 5, top: () => { for (const sd of 'SE') sign(0.1, 0.1, 0.55, 0.8, sd, 13, 'FOODS', ACCENT[p], 6); } }); for (let k = 0; k < 2; k++) Cyl(0.78, 0.25 + k * 0.35, 8, 34, '#e0e0e0'); },
    ],
    '3_3': [
      p => { Block(0.1, 0.1, 0.5, 0.45, 16, '#78909c', { f: 1, dens: 4 }); for (const [x, y, c] of [[0.7, 0.2, '#8d6e63'], [0.75, 0.6, '#607d8b'], [0.3, 0.75, '#a1887f']]) Custom(x - 0.12, y - 0.12, 0.24, 0.24, () => pyramid(x - 0.12, y - 0.12, 0.24, 0.24, 0, 10, c), 10); Custom(0.5, 0.5, 0.1, 0.1, () => line(PW(0.55, 0.35, 12), PW(0.7, 0.55, 6), '#424242', 2)); },
      p => { Block(0.1, 0.1, 0.8, 0.5, 22, '#fafafa', { f: 2, dens: 5, wc: '#7aa0c4', top: () => { for (const sd of 'SENW') decal(0.1, 0.1, 0.8, 0.5, sd, 0, 1, 9, 11, '#1e88e5'); } }); for (let k = 0; k < 3; k++) Cyl(0.2 + k * 0.25, 0.78, 6, 12, '#eceff1'); },
      p => { for (const [x, y] of [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]]) Cyl(x, y, 12, 20, ['#eceff1', '#ffcc80', '#eceff1', '#b0bec5'][(p + Math.round(x * 3)) % 4]); },
    ],
    '3_4': [
      p => { for (let k = 0; k < 4; k++) Cyl(0.15 + k * 0.17, 0.2 + (k % 2) * 0.1, 3.5, 60 + k * 6, '#b0bec5', 0, 6); Cyl(0.85, 0.2, 1.6, 85, '#9e9e9e'); Block(0.15, 0.6, 0.7, 0.3, 18, '#78909c'); return { chimneys: [[0.85, 0.2, 85]] }; },
      p => { Block(0.06, 0.1, 0.88, 0.3, 24, '#8d99a6', { roof: 'gx', rh: 6, roofCol: '#607d8b' }); Block(0.06, 0.55, 0.88, 0.3, 24, '#8d99a6', { roof: 'gx', rh: 6, roofCol: '#607d8b' }); for (let k = 0; k < 4; k++) Cyl(0.15 + k * 0.23, 0.47, 2.5, 50, '#9e9e9e'); return { chimneys: [[0.15, 0.47, 50], [0.61, 0.47, 50]] }; },
      p => { Custom(0.1, 0.1, 0.45, 0.45, () => coolTower(0.3, 0.3, 16, 60, '#d7d7d7'), 60); Custom(0.5, 0.5, 0.45, 0.45, () => coolTower(0.7, 0.7, 14, 52, '#d7d7d7'), 52); Block(0.62, 0.1, 0.3, 0.3, 16, '#78909c'); return { chimneys: [[0.3, 0.3, 60], [0.7, 0.7, 52]] }; },
    ],
  };
  for (const k in ZB3) ZB[k].push(...ZB3[k]);
  // ---------- even more zone buildings (version 5): 20 shapes per zone and level ----------
  const WC = '#4e6d8c';
  const roofGreen = (x, y, w, d) => z => quadW([[x + 0.03, y + 0.03, z + 0.3], [x + w - 0.03, y + 0.03, z + 0.3], [x + w - 0.03, y + d - 0.03, z + 0.3], [x + 0.03, y + d - 0.03, z + 0.3]], SEASON === 3 ? '#e3eaec' : '#7cb342');
  const solarRoof = (x, y, w, n) => z => { for (let k = 0; k < n; k++) quadW([[x, y + k * 0.16, z + 3.5], [x + w, y + k * 0.16, z + 3.5], [x + w, y + k * 0.16 + 0.12, z + 1], [x, y + k * 0.16 + 0.12, z + 1]], '#27436e', 'rgba(255,255,255,0.4)'); };
  const ZB4 = {
    '1_1': [
      p => { Block(0.12, 0.3, 0.42, 0.5, 8, WALL[p + 1], { f: 1, dens: 3, wc: WC, door: 'S', plain: true }); Car(0.62, 0.25, false, CARS[p + 2]); Custom(0.55, 0.15, 0.32, 0.44, () => { for (const [a, b] of [[0.57, 0.17], [0.85, 0.17], [0.57, 0.57], [0.85, 0.57]]) line(PW(a, b, 0), PW(a, b, 7), '#9e9e9e', 0.8); box(0.54, 0.14, 0.34, 0.46, 7, 1, '#78909c'); }, 8); Tree(0.82, 0.84, 0.8, 4); },
      p => { House(0.2, 0.25, 0.55, 0.45, 8, '#8d6e63', '#4e342e', 'gx', { chimney: true }); Custom(0.78, 0.6, 0.15, 0.2, () => { for (let k = 0; k < 3; k++) box(0.78, 0.6 + k * 0.06, 0.15, 0.05, 0, 2 + (k % 2), '#a1887f', null); }, 3); Tree(0.12, 0.12, 0.9, 1); Tree(0.88, 0.2, 1, 1); Tree(0.15, 0.85, 0.9, 1); },
      p => { House(0.1, 0.25, 0.4, 0.5, 9, PASTEL[p], ROOF[p], 'gy'); House(0.5, 0.25, 0.4, 0.5, 9, PASTEL[p + 2], ROOF[p + 1], 'gy'); Flat(0.12, 0.8, 0.76, 0.1, '#7cb342'); },
      p => { House(0.2, 0.3, 0.5, 0.45, 11, WALL[p + 3], ROOF[p + 2], 'hip', { rh: 7 }); Custom(0.62, 0.62, 0.2, 0.2, () => { cyl(0.72, 0.72, 0, 6, 16, WALL[p + 3]); cone(0.72, 0.72, 16, 7, 12, ROOF[p + 2]); }, 28); Tree(0.15, 0.15, 0.8); },
      p => { Block(0.15, 0.2, 0.55, 0.22, 6, '#fafafa', { f: 1, dens: 4, wc: '#5d84ad', plain: true, top: () => decal(0.15, 0.2, 0.55, 0.22, 'S', 0, 1, 1.5, 2.5, ACCENT[p]) }); Block(0.3, 0.6, 0.5, 0.2, 6, '#eceff1', { f: 1, dens: 4, wc: '#5d84ad', plain: true, top: () => decal(0.3, 0.6, 0.5, 0.2, 'S', 0, 1, 1.5, 2.5, ACCENT[p + 1]) }); Block(0.75, 0.25, 0.1, 0.15, 2.5, '#8d6e63', { plain: true }); Tree(0.12, 0.85, 0.8, 1); },
      p => { flats.push(() => { for (let k = 0; k < 4; k++) quadW([[0.55, 0.55 + k * 0.09, 0.4], [0.9, 0.55 + k * 0.09, 0.4], [0.9, 0.6 + k * 0.09, 0.4], [0.55, 0.6 + k * 0.09, 0.4]], SEASON === 3 ? '#e3eaec' : k % 2 ? '#558b2f' : '#6d4c41'); }); House(0.1, 0.12, 0.6, 0.3, 9, WALL[p], ROOF[p + 3], 'gx'); House(0.1, 0.42, 0.3, 0.42, 9, WALL[p], ROOF[p + 3], 'gy'); },
      p => { Flat(0.58, 0.6, 0.3, 0.25, '#4fc3f7', 0.4, '#eceff1'); Block(0.12, 0.15, 0.45, 0.45, 9, '#fafafa', { f: 1, dens: 1, band: true, wc: '#37474f', mx: 0.08, plain: true }); Block(0.3, 0.32, 0.4, 0.3, 7, '#455a64', { z: 9, f: 1, dens: 1, band: true, wc: '#90caf9', plain: true }); Tree(0.85, 0.2, 0.8, 3); },
      p => { Block(0.15, 0.2, 0.5, 0.45, 10, WALL[p + 4], { f: 1, dens: 4, wc: WC, roof: 'gx', rh: 7, roofCol: ROOF[p + 4], door: 'S' }); Block(0.68, 0.3, 0.22, 0.32, 6, '#e0e0e0', { plain: true, top: () => decal(0.68, 0.3, 0.22, 0.32, 'S', 0.1, 0.9, 0, 4.5, '#bdbdbd') }); Flat(0.66, 0.66, 0.26, 0.24, '#9e9e9e'); Custom(0.9, 0.78, 0.04, 0.04, () => { line(PW(0.91, 0.8, 0), PW(0.91, 0.8, 10), '#616161', 0.8); box(0.88, 0.74, 0.02, 0.1, 9, 3, '#fafafa', null); }, 12); },
    ],
    '1_2': [
      p => { [0.1, 0.37, 0.64].forEach((x, k) => Block(x, 0.2, 0.26, 0.55, 15, [WALL[p], WALL[p + 2], WALL[p + 4]][k], { f: 2, dens: 3, wc: WC, roof: 'gy', rh: 9, roofCol: ROOF[p + 1], door: 'S', top: z => box(x + 0.08, 0.62, 0.1, 0.08, z, 5, '#eceff1') })); },
      p => { Block(0.15, 0.2, 0.7, 0.55, 16, WALL[p + 1], { f: 2, dens: 4, wc: WC, door: 'S', roof: 'hip', rh: 12, roofCol: '#37474f', top: z => { for (let k = 0; k < 3; k++) box(0.25 + k * 0.2, 0.68, 0.08, 0.07, z + 1, 5, '#eceff1'); } }); Tree(0.1, 0.88, 0.7); },
      p => { const c = WALL[p + 3], r = ROOF[p]; Block(0.1, 0.1, 0.8, 0.25, 15, c, { f: 2, dens: 5, wc: WC, roof: 'gx', rh: 7, roofCol: r }); Block(0.1, 0.35, 0.25, 0.55, 15, c, { f: 2, dens: 3, wc: WC, roof: 'gy', rh: 7, roofCol: r }); Block(0.65, 0.35, 0.25, 0.55, 15, c, { f: 2, dens: 3, wc: WC, roof: 'gy', rh: 7, roofCol: r }); Tree(0.5, 0.62, 0.8, 4); },
      p => { House(0.12, 0.15, 0.36, 0.42, 13, WALL[p + 1], ROOF[p + 2], 'hip', { f: 2 }); House(0.52, 0.15, 0.36, 0.42, 13, WALL[p + 5], ROOF[p + 2], 'hip', { f: 2 }); Flat(0.12, 0.65, 0.76, 0.25, '#7cb342'); Tree(0.25, 0.8, 0.6, 4); Tree(0.75, 0.8, 0.6, 2); },
      p => { House(0.12, 0.15, 0.32, 0.5, 14, '#b23a2e', '#37474f', 'gy', { f: 2 }); House(0.55, 0.4, 0.32, 0.45, 12, ['#b23a2e', '#f2c14e', '#eceff1', '#3f6b8a'][p], '#37474f', 'gy', { f: 2 }); Tree(0.8, 0.15, 0.9, 1); },
      p => { Block(0.15, 0.15, 0.7, 0.65, 22, WALL[p + 2], { f: 3, dens: 4, wc: WC, wz: 7, roof: 'gx', rh: 9, roofCol: ROOF[p + 3], top: () => { for (const sd of 'SE') { decal(0.15, 0.15, 0.7, 0.65, sd, 0.08, 0.92, 1, 5.5, '#7aa0c4'); awning(0.15, 0.15, 0.7, 0.65, sd, 7, ACCENT[p + 1]); } } }); },
      p => { Flat(0.6, 0.64, 0.3, 0.25, '#4fc3f7', 0.4, '#eceff1'); Block(0.12, 0.12, 0.55, 0.45, 15, '#f5f0e6', { f: 2, dens: 3, wc: WC, roof: 'hip', rh: 7, roofCol: '#a1887f' }); Custom(0.18, 0.57, 0.44, 0.1, () => { for (let k = 0; k < 4; k++) cyl(0.24 + k * 0.11, 0.63, 0, 1.2, 9, '#fafafa'); box(0.18, 0.57, 0.44, 0.1, 9, 1.5, '#f5f0e6'); }, 11); Tree(0.88, 0.15, 0.8, 1); Tree(0.12, 0.86, 0.8, 1); },
      p => { Block(0.12, 0.2, 0.45, 0.6, 10, '#a1887f', { f: 1, dens: 1, band: true, wc: '#37474f', mx: 0.06, plain: true }); Block(0.35, 0.1, 0.5, 0.5, 9, '#eceff1', { z: 10, f: 1, dens: 1, band: true, wc: '#90caf9', mx: 0.06, plain: true }); Block(0.62, 0.64, 0.25, 0.25, 6, '#78909c', { plain: true }); Tree(0.88, 0.9, 0.7, 3); },
    ],
    '1_3': [
      p => { Block(0.08, 0.3, 0.84, 0.42, 30, '#eceff1', { f: 5, dens: 7, wc: WC, lit: 0.18, plain: true, top: () => { for (const sd of 'SE') for (let f = 0; f < 5; f++) decal(0.08, 0.3, 0.84, 0.42, sd, 0.05 + (f % 2) * 0.12, 0.22 + (f % 2) * 0.12, f * 6 + 1, f * 6 + 3, ACCENT[p + f]); } }); Tree(0.15, 0.85, 0.7); Tree(0.85, 0.15, 0.7); },
      p => { Block(0.1, 0.1, 0.35, 0.8, 32, CONC[p + 1], { f: 4, dens: 5, lit: 0.18 }); Block(0.55, 0.1, 0.35, 0.8, 32, CONC[p + 1], { f: 4, dens: 5, lit: 0.18 }); Block(0.45, 0.4, 0.1, 0.2, 4, '#90caf9', { z: 22, plain: true }); },
      p => { const c = WALL[p + 1]; Block(0.1, 0.1, 0.8, 0.3, 36, c, { f: 5, dens: 5, lit: 0.18 }); Block(0.1, 0.4, 0.8, 0.25, 24, c, { f: 3, dens: 5, lit: 0.18, plain: true, top: roofGreen(0.1, 0.4, 0.8, 0.25) }); Block(0.1, 0.65, 0.8, 0.25, 12, c, { f: 2, dens: 5, lit: 0.18, plain: true, top: roofGreen(0.1, 0.65, 0.8, 0.25) }); },
      p => { Block(0.1, 0.12, 0.65, 0.76, 30, BRICK[p + 2], { f: 4, dens: 5, lit: 0.18, door: 'S' }); Custom(0.65, 0.65, 0.3, 0.3, () => { cyl(0.75, 0.75, 0, 11, 36, BRICK[p + 2]); cylBands(0.75, 0.75, 0, 11, 36, 5, 'rgba(40,60,90,0.6)'); cone(0.75, 0.75, 36, 12, 12, '#455a64'); }, 48); },
      p => { const c = CONC[p + 3]; Block(0.08, 0.08, 0.84, 0.22, 26, c, { f: 4, dens: 5, lit: 0.18 }); Block(0.08, 0.7, 0.84, 0.22, 26, c, { f: 4, dens: 5, lit: 0.18 }); Block(0.08, 0.3, 0.22, 0.4, 26, c, { f: 4, dens: 3, lit: 0.18 }); Block(0.7, 0.3, 0.22, 0.4, 26, c, { f: 4, dens: 3, lit: 0.18 }); Tree(0.5, 0.5, 0.8); },
      p => { Block(0.12, 0.15, 0.76, 0.7, 34, WALL[p + 4], { f: 5, dens: 5, lit: 0.18, plain: true, top: z => { roofGreen(0.12, 0.15, 0.38, 0.7)(z); solarRoof(0.55, 0.2, 0.3, 4)(z); } }); },
      p => { Block(0.1, 0.1, 0.5, 0.8, 34, CONC[p], { f: 5, dens: 4, lit: 0.18 }); Custom(0.5, 0.3, 0.45, 0.45, () => { cyl(0.68, 0.55, 0, 15, 40, CONC[p]); cylBands(0.68, 0.55, 0, 15, 40, 6, 'rgba(40,60,90,0.6)'); }, 40); },
      p => { Block(0.12, 0.12, 0.76, 0.76, 32, '#fafafa', { f: 5, dens: 4, lit: 0.18, plain: true, top: () => { for (const sd of 'SENW') for (let f = 1; f < 5; f++) decal(0.12, 0.12, 0.76, 0.76, sd, 0.1, 0.9, f * 6.4 - 0.8, f * 6.4 + 1.2, ACCENT[(p + f) % 4]); } }); },
    ],
    '1_4': [
      p => { const c = CONC[p + 1]; for (let k = 0; k < 9; k++) Block(k % 2 ? 0.16 : 0.24, k % 2 ? 0.18 : 0.24, 0.6, 0.58, 13, c, { z: k * 13, f: 2, dens: 5, lit: 0.2, plain: true }); },
      p => { const c = WALL[p]; Block(0.18, 0.18, 0.64, 0.64, 55, c, { f: 7, dens: 5, lit: 0.2, plain: true }); Custom(0.2, 0.2, 0.6, 0.6, () => { for (const [a, b] of [[0.22, 0.22], [0.78, 0.22], [0.22, 0.78], [0.78, 0.78]]) box(a - 0.03, b - 0.03, 0.06, 0.06, 55, 14, c, null); for (const [a, b] of [[0.38, 0.38], [0.6, 0.55]]) { const q = PW(a, b, 55); circle(q[0], q[1] - 7, 5, '#43a047'); } }, 69); Block(0.18, 0.18, 0.64, 0.64, 45, c, { z: 69, f: 6, dens: 5, lit: 0.2 }); },
      p => { Block(0.08, 0.08, 0.32, 0.32, 70, CONC[p + 2], { f: 9, dens: 5, lit: 0.2 }); Block(0.5, 0.15, 0.4, 0.35, 105, CONC[p + 2], { f: 13, dens: 5, lit: 0.2 }); Block(0.2, 0.55, 0.4, 0.37, 88, CONC[p + 2], { f: 11, dens: 5, lit: 0.2 }); },
      p => { const c = WALL[p + 2]; Block(0.1, 0.12, 0.25, 0.76, 100, c, { f: 13, dens: 5, lit: 0.2 }); Block(0.65, 0.12, 0.25, 0.76, 100, c, { f: 13, dens: 5, lit: 0.2 }); Block(0.35, 0.35, 0.3, 0.3, 90, c, { f: 12, dens: 3, lit: 0.2 }); },
      p => { Custom(0.2, 0.2, 0.6, 0.6, () => { cyl(0.5, 0.5, 0, 18, 110, '#eceff1'); for (let k = 1; k < 14; k++) cyl(0.5, 0.5, k * 8, 19.5, 1.4, '#fafafa'); cylBands(0.5, 0.5, 0, 18, 110, 14, 'rgba(60,90,130,0.6)'); cyl(0.5, 0.5, 110, 12, 6, '#b0bec5'); }, 116); },
      p => { Block(0.2, 0.2, 0.6, 0.6, 92, GLASS[p], { f: 13, dens: 5, wc: U.shade(GLASS[p], 1.3), mx: 0.1, lit: 0.2, roof: 'pyr', rh: 24, roofCol: '#b3e5fc', top: z => { const a = PW(0.5, 0.5, z + 24), b = PW(0.5, 0.5, z + 40); line(a, b, '#90a4ae', 1.2); } }); },
      p => { Block(0.06, 0.06, 0.88, 0.88, 16, '#a1887f', { f: 2, dens: 6, plain: true, top: z => { quadW([[0.6, 0.6, z + 0.4], [0.88, 0.6, z + 0.4], [0.88, 0.88, z + 0.4], [0.6, 0.88, z + 0.4]], '#4fc3f7', '#fafafa'); } }); Block(0.12, 0.12, 0.45, 0.45, 100, CONC[p + 3], { z: 16, f: 13, dens: 5, lit: 0.2 }); },
      p => { Block(0.1, 0.25, 0.8, 0.5, 112, '#eceff1', { f: 14, dens: 6, lit: 0.2, plain: true, top: () => { for (const sd of 'SE') for (let k = 0; k < 6; k++) decal(0.1, 0.25, 0.8, 0.5, sd, 0, 1, k * 18 + 2, k * 18 + 6, PASTEL[p + k]); } }); },
    ],
    '2_1': [
      p => { Flat(0.08, 0.5, 0.84, 0.42, '#757575'); Custom(0.15, 0.55, 0.7, 0.3, () => { for (const [a, b] of [[0.2, 0.6], [0.8, 0.6], [0.2, 0.8], [0.8, 0.8]]) line(PW(a, b, 0), PW(a, b, 9), '#bdbdbd', 1); box(0.12, 0.55, 0.76, 0.32, 9, 1.6, '#fafafa'); decal(0.12, 0.55, 0.76, 0.32, 'S', 0, 1, 9, 10.6, ACCENT[p]); box(0.38, 0.65, 0.06, 0.1, 0, 4, ACCENT[p], null); box(0.58, 0.65, 0.06, 0.1, 0, 4, ACCENT[p], null); }, 11); Block(0.15, 0.1, 0.45, 0.3, 9, '#eceff1', { door: 'S', f: 1, dens: 4, wc: '#5d84ad', plain: true }); Custom(0.85, 0.15, 0.04, 0.04, () => { line(PW(0.87, 0.17, 0), PW(0.87, 0.17, 18), '#9e9e9e', 1); box(0.82, 0.12, 0.1, 0.1, 18, 6, ACCENT[p]); }, 24); },
      p => { Block(0.15, 0.15, 0.55, 0.45, 11, WALL[p + 2], { door: 'S', f: 1, dens: 3, wc: '#5d84ad', roof: 'gx', rh: 6, roofCol: '#6d4c41', top: () => awning(0.15, 0.15, 0.55, 0.45, 'S', 8, ACCENT[p]) }); for (const [x, y, c] of [[0.25, 0.75, '#e53935'], [0.55, 0.78, '#fdd835'], [0.82, 0.55, '#43a047']]) Custom(x - 0.03, y - 0.03, 0.06, 0.06, () => { line(PW(x, y, 0), PW(x, y, 7), '#9e9e9e', 0.6); const q = PW(x, y, 7); g.fillStyle = c; g.beginPath(); g.ellipse(q[0], q[1], 5, 2.4, 0, 0, Math.PI * 2); g.fill(); }, 7); },
      p => { Block(0.25, 0.25, 0.3, 0.3, 8, '#2e7d32', { plain: true, top: () => { for (const sd of 'SE') decal(0.25, 0.25, 0.3, 0.3, sd, 0.1, 0.9, 3, 6.5, '#fff59d'); } }); Block(0.62, 0.3, 0.26, 0.08, 2, '#8d6e63', { plain: true }); Tree(0.15, 0.8, 0.8); Tree(0.8, 0.8, 0.8, 4); Block(0.2, 0.65, 0.12, 0.12, 9, '#9e9e9e', { plain: true, top: z => box(0.17, 0.62, 0.18, 0.18, z, 1.2, '#e53935') }); },
      p => { Block(0.15, 0.2, 0.7, 0.55, 12, '#fff3e0', { door: 'S', f: 1, dens: 4, wc: '#5d84ad', roof: 'hip', rh: 8, roofCol: '#c62828', top: () => { for (const sd of 'SE') sign(0.15, 0.2, 0.7, 0.55, sd, 10.5, 'PIZZA', '#c62828', 5); } }); Tree(0.1, 0.88, 0.7); },
      p => { Block(0.1, 0.25, 0.8, 0.45, 10, '#e3f2fd', { plain: true, top: () => { for (const sd of 'SE') { decal(0.1, 0.25, 0.8, 0.45, sd, 0.1, 0.4, 0, 8, '#0d47a1'); decal(0.1, 0.25, 0.8, 0.45, sd, 0.55, 0.85, 0, 8, '#0d47a1'); sign(0.1, 0.25, 0.8, 0.45, sd, 9.6, 'CAR WASH', '#1565c0', 4.5); } } }); Car(0.3, 0.78, true, CARS[p]); },
      p => { House(0.2, 0.2, 0.55, 0.5, 12, '#d7ccc8', '#5d4037', 'gx', { f: 1 }); Custom(0.2, 0.7, 0.55, 0.05, () => sign(0.2, 0.2, 0.55, 0.5, 'S', 7.5, 'BOOKS', '#3e2723', 4.5), 0); Tree(0.88, 0.2, 0.8, 2); },
      p => { Block(0.2, 0.25, 0.6, 0.5, 10, PASTEL[p + 3], { door: 'S', f: 1, dens: 3, wc: '#5d84ad', plain: true, top: z => { const q = PW(0.5, 0.5, z); fillPts([[q[0] - 4, q[1] - 6], [q[0] + 4, q[1] - 6], [q[0], q[1] + 2]], '#d7a35e'); circle(q[0], q[1] - 8, 4.5, PASTEL[p]); circle(q[0], q[1] - 12, 3.5, PASTEL[p + 1]); } }); },
      p => { Flat(0.08, 0.08, 0.84, 0.84, '#bcaaa4'); for (let k = 0; k < 3; k++) Custom(0.12 + k * 0.28, 0.25 + (k % 2) * 0.3, 0.22, 0.22, () => { const x = 0.12 + k * 0.28, y = 0.25 + (k % 2) * 0.3; box(x, y, 0.22, 0.2, 0, 4, '#8d6e63', null); for (const [a, b] of [[x, y], [x + 0.22, y], [x, y + 0.2], [x + 0.22, y + 0.2]]) line(PW(a, b, 4), PW(a, b, 9), '#795548', 0.6); gable(x - 0.02, y - 0.02, 0.26, 0.24, 9, 4, ACCENT[p + k], '#fafafa', 'x'); }, 13); },
    ],
    '2_2': [
      p => { Block(0.1, 0.1, 0.6, 0.5, 18, '#ff8f00', { f: 1, dens: 1, band: true, wc: '#ffe0b2', wz: 2, wt: 10, plain: true, top: () => { for (const sd of 'SE') sign(0.1, 0.1, 0.6, 0.5, sd, 16, 'HARDWARE', '#ffffff', 5); } }); Flat(0.1, 0.62, 0.8, 0.3, '#689f38'); flats.push(() => { for (let k = 0; k < 10; k++) { const q = PW(0.15 + (k % 5) * 0.16, 0.68 + Math.floor(k / 5) * 0.12, 1); circle(q[0], q[1] - 1, 2.2, k % 3 ? '#2e7d32' : '#f06292'); } }); Block(0.75, 0.15, 0.15, 0.4, 6, '#9e9e9e', { plain: true }); },
      p => { Flat(0.08, 0.6, 0.84, 0.32, '#616161'); flats.push(() => { line(PW(0.1, 0.76, 0.5), PW(0.9, 0.76, 0.5), '#fdd835', 0.8); }); Block(0.15, 0.12, 0.6, 0.42, 13, '#c62828', { door: 'S', f: 1, dens: 3, wc: '#ffe082', plain: true, top: () => { for (const sd of 'SE') sign(0.15, 0.12, 0.6, 0.42, sd, 12, 'BURGER', '#fdd835', 5); } }); Custom(0.82, 0.2, 0.04, 0.04, () => { line(PW(0.84, 0.22, 0), PW(0.84, 0.22, 26), '#9e9e9e', 1); const q = PW(0.84, 0.22, 30); circle(q[0], q[1], 4.5, '#fdd835'); circle(q[0], q[1], 2.5, '#c62828'); }, 34); Car(0.2, 0.68, true, CARS[p + 1]); },
      p => { Block(0.15, 0.15, 0.7, 0.6, 30, WALL[p + 1], { f: 4, dens: 4, wc: WC, door: 'S', top: () => { for (const sd of 'SE') sign(0.15, 0.15, 0.7, 0.6, sd, 28.5, 'HOTEL', '#b71c1c', 5); awning(0.15, 0.15, 0.7, 0.6, 'S', 6, '#b71c1c'); } }); },
      p => { Block(0.1, 0.12, 0.8, 0.62, 16, '#1565c0', { f: 1, dens: 1, band: true, wc: '#90caf9', wz: 2, wt: 6, plain: true, top: () => { for (const sd of 'SE') sign(0.1, 0.12, 0.8, 0.62, sd, 14.5, 'ELECTRO', '#ffffff', 5); } }); Car(0.2, 0.8, true, CARS[p]); Car(0.6, 0.8, true, CARS[p + 3]); },
      p => { Block(0.12, 0.12, 0.76, 0.7, 26, BRICK[p], { f: 3, dens: 5, wc: '#3e5a76', lit: 0.2, door: 'S', top: z => box(0.2, 0.2, 0.25, 0.2, z, 3, '#9e9e9e') }); },
      p => { Custom(0.1, 0.2, 0.8, 0.6, () => { box(0.1, 0.2, 0.8, 0.6, 0, 13, '#d7ccc8'); gable(0.1, 0.35, 0.8, 0.3, 13, 7, '#b3e5fc', '#b3e5fc', 'x'); for (const sd of 'SE') for (let k = 0; k < 4; k++) decal(0.1, 0.2, 0.8, 0.6, sd, 0.05 + k * 0.24, 0.2 + k * 0.24, 1, 9, '#7aa0c4'); }, 20); Tree(0.1, 0.9, 0.7); Tree(0.9, 0.9, 0.7); },
      p => { Block(0.1, 0.15, 0.75, 0.6, 14, '#6a1b9a', { plain: true, top: z => { for (const sd of 'SE') sign(0.1, 0.15, 0.75, 0.6, sd, 12.5, 'BOWLING', '#ffeb3b', 5); const q = PW(0.6, 0.45, z); g.fillStyle = '#fafafa'; g.beginPath(); g.ellipse(q[0], q[1] - 9, 3.2, 6, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(q[0], q[1] - 17, 2, 2.6, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#e53935'; g.fillRect(q[0] - 2.2, q[1] - 15, 4.4, 1.2); } }); Car(0.2, 0.8, true, CARS[p + 2]); },
      p => { Block(0.15, 0.18, 0.7, 0.58, 15, '#eceff1', { f: 1, dens: 4, wc: '#5d84ad', door: 'S', roof: 'hip', rh: 7, roofCol: '#78909c', top: () => { for (const sd of 'SE') { decal(0.15, 0.18, 0.7, 0.58, sd, 0, 1, 10.5, 13.5, '#fdd835'); sign(0.15, 0.18, 0.7, 0.58, sd, 13.4, 'POST', '#1a237e', 4.5); } } }); Truck(0.2, 0.82, true, '#fdd835'); },
    ],
    '2_3': [
      p => { Block(0.1, 0.1, 0.8, 0.8, 50, GLASS[p], { f: 7, dens: 6, wc: U.shade(GLASS[p], 1.25), mx: 0.06, lit: 0.12, plain: true, top: z => box(0.3, 0.3, 0.4, 0.4, z - 2, 4, '#b3e5fc') }); },
      p => { Block(0.12, 0.12, 0.76, 0.76, 56, CONC[p + 1], { f: 8, dens: 5, wc: GLASS[p], lit: 0.12, plain: true, top: z => { const q = PW(0.5, 0.5, z + 0.5); g.fillStyle = '#455a64'; g.beginPath(); g.ellipse(q[0], q[1], 13, 6.5, 0, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#fafafa'; g.lineWidth = 0.8; g.stroke(); g.fillStyle = '#fafafa'; g.font = 'bold 7px sans-serif'; g.textAlign = 'center'; g.fillText('H', q[0], q[1] + 2.5); g.textAlign = 'start'; } }); },
      p => { const c = GLASS[p + 1]; Custom(0.12, 0.12, 0.76, 0.76, () => { solid([[[[0.12, 0.12, 0], [0.88, 0.12, 0], [0.88, 0.88, 0], [0.12, 0.88, 0]], c], [[[0.12, 0.12, 70], [0.88, 0.12, 70], [0.88, 0.88, 46], [0.12, 0.88, 46]], '#cfd8dc'], [[[0.12, 0.12, 0], [0.88, 0.12, 0], [0.88, 0.12, 70], [0.12, 0.12, 70]], c], [[[0.12, 0.88, 0], [0.88, 0.88, 0], [0.88, 0.88, 46], [0.12, 0.88, 46]], c], [[[0.12, 0.12, 0], [0.12, 0.88, 0], [0.12, 0.88, 46], [0.12, 0.12, 70]], c], [[[0.88, 0.12, 0], [0.88, 0.88, 0], [0.88, 0.88, 46], [0.88, 0.12, 70]], c]]); wins(0.12, 0.12, 0.76, 0.76, 0, 44, 6, 6, U.shade(c, 1.3), 0.12, { mx: 0.1 }); }, 70); },
      p => { const c = CONC[p + 2]; for (let k = 0; k < 4; k++) { const o = 0.1 + k * 0.08; Block(o, o, 1 - 2 * o, 1 - 2 * o, 16, c, { z: k * 16, f: 2, dens: 5, wc: GLASS[p], lit: 0.12, plain: true, top: roofGreen(o, o, 1 - 2 * o, 1 - 2 * o) }); } },
      p => { Block(0.1, 0.15, 0.8, 0.7, 44, BRICK[p + 1], { f: 6, dens: 1, band: true, wc: GLASS[p + 2], mx: 0.06, lit: 0.12, top: () => { for (const sd of 'SE') sign(0.1, 0.15, 0.8, 0.7, sd, 42, 'CORP', '#ffffff', 6); } }); },
      p => { Block(0.15, 0.12, 0.7, 0.76, 60, '#eceff1', { f: 9, dens: 6, wc: '#37474f', lit: 0.12, plain: true, top: () => { for (const sd of 'SE') for (let k = 0; k < 6; k++) decal(0.15, 0.12, 0.7, 0.76, sd, k / 6 + 0.06, k / 6 + 0.09, 0, 60, '#b0bec5'); } }); },
      p => { Block(0.08, 0.08, 0.84, 0.35, 42, CONC[p + 3], { f: 6, dens: 6, wc: GLASS[p + 1], lit: 0.12 }); Block(0.08, 0.43, 0.35, 0.49, 42, CONC[p + 3], { f: 6, dens: 6, wc: GLASS[p + 1], lit: 0.12 }); Flat(0.48, 0.48, 0.42, 0.42, '#7cb342'); Tree(0.62, 0.62, 0.7); Tree(0.8, 0.8, 0.7, 4); },
      p => { Flat(0.6, 0.62, 0.3, 0.28, '#4fc3f7', 0.4, '#fafafa'); Block(0.1, 0.1, 0.5, 0.8, 66, WALL[p + 4], { f: 10, dens: 5, wc: WC, lit: 0.3, top: () => { for (const sd of 'SE') decal(0.1, 0.1, 0.5, 0.8, sd, 0.42, 0.58, 10, 62, '#b71c1c'); } }); },
    ],
    '2_4': [
      p => { Block(0.2, 0.2, 0.6, 0.6, 120, GLASS[p], { f: 18, dens: 5, wc: U.shade(GLASS[p], 1.3), mx: 0.1, lit: 0.15, roof: 'pyr', rh: 50, roofCol: '#cfd8dc', top: z => { const a = PW(0.5, 0.5, z + 50), b = PW(0.5, 0.5, z + 80); line(a, b, '#b0bec5', 1.4); circle(b[0], b[1], 1.3, '#ff4040'); } }); },
      p => { const c = GLASS[p + 1]; Custom(0.15, 0.15, 0.7, 0.7, () => { solid([[[[0.15, 0.15, 0], [0.85, 0.15, 0], [0.85, 0.85, 0], [0.15, 0.85, 0]], c], [[[0.15, 0.15, 150], [0.85, 0.15, 190], [0.85, 0.85, 190], [0.15, 0.85, 150]], '#b0bec5'], [[[0.15, 0.15, 0], [0.85, 0.15, 0], [0.85, 0.15, 190], [0.15, 0.15, 150]], c], [[[0.15, 0.85, 0], [0.85, 0.85, 0], [0.85, 0.85, 190], [0.15, 0.85, 150]], c], [[[0.15, 0.15, 0], [0.15, 0.85, 0], [0.15, 0.85, 150], [0.15, 0.15, 150]], c], [[[0.85, 0.15, 0], [0.85, 0.85, 0], [0.85, 0.85, 190], [0.85, 0.15, 190]], c]]); wins(0.15, 0.15, 0.7, 0.7, 0, 146, 22, 5, U.shade(c, 1.3), 0.15, { mx: 0.12 }); }, 190); },
      p => { const c = '#d4af37'; Block(0.1, 0.1, 0.8, 0.8, 50, '#5d4037', { f: 7, dens: 5, wc: '#ffe082', lit: 0.2 }); Block(0.2, 0.2, 0.6, 0.6, 50, '#6d4c41', { z: 50, f: 7, dens: 4, wc: '#ffe082', lit: 0.2 }); Block(0.3, 0.3, 0.4, 0.4, 40, '#795548', { z: 100, f: 5, dens: 3, wc: '#ffe082', lit: 0.2, roof: 'pyr', rh: 20, roofCol: c, top: z => { const a = PW(0.5, 0.5, z + 20), b = PW(0.5, 0.5, z + 50); line(a, b, c, 1.6); } }); },
      p => { const c = GLASS[p + 2]; Block(0.08, 0.3, 0.32, 0.4, 150, c, { f: 22, dens: 4, wc: U.shade(c, 1.3), mx: 0.12, lit: 0.15 }); Block(0.6, 0.3, 0.32, 0.4, 150, c, { f: 22, dens: 4, wc: U.shade(c, 1.3), mx: 0.12, lit: 0.15 }); Block(0.4, 0.4, 0.2, 0.2, 10, '#cfd8dc', { z: 95, f: 1, dens: 2, plain: true }); },
      p => { Custom(0.15, 0.15, 0.7, 0.7, () => { const c = GLASS[p + 3]; cyl(0.5, 0.5, 0, 21, 160, c); cylBands(0.5, 0.5, 0, 21, 160, 24, 'rgba(255,255,255,0.3)'); cyl(0.5, 0.5, 160, 22, 8, '#cfd8dc'); cyl(0.5, 0.5, 168, 16, 12, c); cyl(0.5, 0.5, 180, 8, 6, '#cfd8dc'); }, 186); },
      p => { Block(0.15, 0.15, 0.7, 0.7, 140, '#263238', { f: 20, dens: 5, wc: '#546e7a', lit: 0.2, plain: true, top: () => { for (const sd of 'SE') for (let k = 0; k < 4; k++) decal(0.15, 0.15, 0.7, 0.7, sd, 0, 1, 20 + k * 32, 24 + k * 32, ['#e91e63', '#00bcd4', '#ffc107', '#8bc34a'][(k + p) % 4]); } }); },
      p => { prism([[0.12, 0.12], [0.9, 0.3], [0.3, 0.9]], 0, 140, GLASS[p], { floors: 20, wc: U.shade(GLASS[p], 1.35), top: '#b0bec5' }); },
      p => { prism(ngon(0.5, 0.5, 0.36, 8, Math.PI / 8), 0, 130, '#cfd8dc', { floors: 18, wc: GLASS[p + 1] }); Custom(0.45, 0.45, 0.1, 0.1, () => { prism(ngon(0.5, 0.5, 0.26, 8, Math.PI / 8), 130, 20, '#b0bec5', { floors: 2, wc: GLASS[p + 1] }); const a = PW(0.5, 0.5, 150), b = PW(0.5, 0.5, 180); line(a, b, '#90a4ae', 1.4); }, 180); },
    ],
    '3_1': [
      p => { flats.push(() => { for (let k = 0; k < 6; k++) { const x = 0.5 + (k % 3) * 0.14, y = 0.15 + Math.floor(k / 3) * 0.3; for (let j = 0; j < 3; j++) { const q = PW(x, y + j * 0.06, 2 + j * 0.3); g.fillStyle = '#8d6e63'; g.beginPath(); g.ellipse(q[0], q[1] - 1.5, 2.2, 2.2, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#d7b98e'; g.beginPath(); g.ellipse(q[0] - 0.3, q[1] - 1.5, 1.2, 1.2, 0, 0, Math.PI * 2); g.fill(); } } }); Block(0.1, 0.55, 0.45, 0.35, 9, '#a1887f', { roof: 'gx', rh: 4, roofCol: '#5d4037', door: 'E' }); Truck(0.5, 0.78, true, '#6d4c41'); },
      p => { Block(0.1, 0.35, 0.55, 0.5, 12, '#fff8e1', { f: 1, dens: 4, roof: 'gx', rh: 5, roofCol: '#a1887f', door: 'S', top: () => sign(0.1, 0.35, 0.55, 0.5, 'S', 11, 'BAKERY', '#6d4c41', 4) }); Cyl(0.78, 0.25, 6, 22, '#eceff1'); Cyl(0.78, 0.6, 6, 22, '#eceff1'); },
      p => { Block(0.1, 0.12, 0.7, 0.5, 11, '#cfd8dc', { plain: true, top: () => { for (const sd of 'SE') { decal(0.1, 0.12, 0.7, 0.5, sd, 0.08, 0.45, 0, 8, '#546e7a'); sign(0.1, 0.12, 0.7, 0.5, sd, 10, 'GARAGE', ACCENT[p], 4.5); } } }); Car(0.15, 0.72, true, CARS[p]); Car(0.5, 0.75, true, CARS[p + 2]); },
      p => { const wall = '#b0bec5'; Custom(0.1, 0.15, 0.8, 0.7, () => { box(0.1, 0.15, 0.8, 0.7, 0, 9, wall); for (let k = 0; k < 4; k++) quadW([[0.1 + k * 0.2, 0.15, 9], [0.1 + k * 0.2, 0.85, 9], [0.3 + k * 0.2, 0.85, 15], [0.3 + k * 0.2, 0.15, 15]], '#cfd8dc'); for (let k = 0; k < 4; k++) quadW([[0.3 + k * 0.2, 0.15, 9], [0.3 + k * 0.2, 0.85, 9], [0.3 + k * 0.2, 0.85, 15], [0.3 + k * 0.2, 0.15, 15]], '#90caf9'); }, 15); },
      p => { Block(0.1, 0.4, 0.55, 0.45, 9, BRICK[p], { roof: 'gx', rh: 5, roofCol: '#5d4037' }); Custom(0.65, 0.12, 0.25, 0.25, () => { cyl(0.78, 0.25, 0, 8, 14, BRICK[p + 1]); cyl(0.78, 0.25, 14, 4, 22, BRICK[p + 1]); }, 36); for (let k = 0; k < 3; k++) Block(0.12 + k * 0.15, 0.15, 0.12, 0.18, 4, '#b5654a', { plain: true }); return { chimneys: [[0.78, 0.25, 36]] }; },
      p => { for (let k = 0; k < 3; k++) Block(0.1, 0.12 + k * 0.27, 0.8, 0.2, 7, '#eceff1', { plain: true, top: () => { for (let j = 0; j < 5; j++) decal(0.1, 0.12 + k * 0.27, 0.8, 0.2, 'S', j * 0.2 + 0.03, j * 0.2 + 0.17, 0, 5.5, '#ef6c00'); } }); },
      p => { Custom(0.1, 0.1, 0.55, 0.5, () => { for (const [a, b] of [[0.12, 0.12], [0.63, 0.12], [0.12, 0.58], [0.63, 0.58]]) box(a, b, 0.03, 0.03, 0, 9, '#795548', null); gable(0.08, 0.08, 0.6, 0.55, 9, 5, '#8d6e63', '#795548', 'x'); for (let k = 0; k < 4; k++) box(0.2 + k * 0.1, 0.25, 0.07, 0.25, 0, 2 + k, '#d7b98e', null); }, 14); Custom(0.7, 0.65, 0.15, 0.15, () => { box(0.7, 0.68, 0.14, 0.09, 0, 3, '#fbc02d', null); box(0.82, 0.68, 0.02, 0.09, 0, 7, '#424242', null); }, 7); },
      p => { Block(0.1, 0.1, 0.3, 0.3, 9, '#eceff1', { f: 1, dens: 3, door: 'S' }); Truck(0.45, 0.12, false, ACCENT[p]); Truck(0.65, 0.12, false, ACCENT[p + 1]); Truck(0.15, 0.62, true, '#eceff1'); },
    ],
    '3_2': [
      p => { const wall = BRICK[p]; Custom(0.1, 0.15, 0.62, 0.7, () => { box(0.1, 0.15, 0.62, 0.7, 0, 14, wall); for (let k = 0; k < 3; k++) quadW([[0.1 + k * 0.2067, 0.15, 14], [0.1 + k * 0.2067, 0.85, 14], [0.3067 + k * 0.2067, 0.85, 21], [0.3067 + k * 0.2067, 0.15, 21]], '#78909c'); for (let k = 0; k < 3; k++) quadW([[0.3067 + k * 0.2067, 0.15, 14], [0.3067 + k * 0.2067, 0.85, 14], [0.3067 + k * 0.2067, 0.85, 21], [0.3067 + k * 0.2067, 0.15, 21]], '#b3e5fc'); }, 21); Block(0.78, 0.2, 0.12, 0.12, 46, BRICK[p + 1]); return { chimneys: [[0.84, 0.26, 46]] }; },
      p => { Block(0.1, 0.1, 0.5, 0.45, 15, '#eceff1', { f: 1, dens: 5, wc: '#4f8f8a' }); for (let k = 0; k < 3; k++) Cyl(0.72, 0.15 + k * 0.25, 5.5, 18, '#b0bec5'); Custom(0.1, 0.62, 0.8, 0.1, () => { box(0.1, 0.65, 0.8, 0.06, 6, 1.5, '#607d8b', null); for (let k = 0; k < 6; k++) { const q = PW(0.15 + k * 0.13, 0.68, 7.5); circle(q[0], q[1] - 1.5, 1.4, '#66bb6a'); } }, 9); },
      p => { for (let k = 0; k < 4; k++) Cyl(0.18 + k * 0.2, 0.25, 7, 40, '#fafafa'); Block(0.1, 0.5, 0.8, 0.38, 14, CONC[p], { f: 1, dens: 5, top: () => sign(0.1, 0.5, 0.8, 0.38, 'S', 12.5, 'FOODS', ACCENT[p], 5) }); },
      p => { Block(0.1, 0.15, 0.6, 0.7, 24, BRICK[p + 2], { f: 3, dens: 6, wc: '#3e5a76', roof: 'gy', rh: 7, roofCol: '#5d5d5d' }); Custom(0.75, 0.2, 0.2, 0.2, () => { for (const [a, b] of [[0.77, 0.22], [0.9, 0.22], [0.77, 0.35], [0.9, 0.35]]) line(PW(a, b, 0), PW(a, b, 24), '#5d4037', 1); cyl(0.835, 0.285, 24, 8, 10, '#8d6e63'); }, 34); },
      p => { Block(0.08, 0.08, 0.84, 0.55, 17, '#90a4ae', { plain: true, top: () => { for (let k = 0; k < 5; k++) decal(0.08, 0.08, 0.84, 0.55, 'S', 0.04 + k * 0.19, 0.17 + k * 0.19, 0, 9, '#546e7a'); } }); Truck(0.1, 0.72, true, ACCENT[p]); Truck(0.55, 0.72, true, '#eceff1'); },
      p => { Block(0.1, 0.25, 0.8, 0.6, 16, '#78909c', { plain: true }); Custom(0.05, 0.05, 0.9, 0.9, () => { for (const x of [0.08, 0.92]) for (const y of [0.1, 0.9]) box(x - 0.02, y - 0.02, 0.04, 0.04, 0, 26, '#f9a825', null); box(0.06, 0.08, 0.04, 0.84, 26, 2, '#f9a825', null); box(0.9, 0.08, 0.04, 0.84, 26, 2, '#f9a825', null); box(0.06, 0.45, 0.88, 0.06, 24, 3, '#f57f17', null); }, 28); },
      p => { Block(0.1, 0.1, 0.45, 0.4, 14, '#eceff1', { f: 1, dens: 4 }); ['#e53935', '#1e88e5', '#fdd835', '#43a047'].forEach((c, k) => Cyl(0.25 + (k % 2) * 0.45, 0.62 + Math.floor(k / 2) * 0.0, 7, 16 + k * 2, c)); Cyl(0.75, 0.3, 7, 20, '#ab47bc'); },
      p => { Block(0.08, 0.12, 0.84, 0.7, 14, '#fafafa', { f: 1, dens: 1, band: true, wc: '#90caf9', wz: 3, wt: 5, plain: true, top: z => { decal(0.08, 0.12, 0.84, 0.7, 'S', 0, 1, z - 3, z - 1.5, '#1e88e5'); decal(0.08, 0.12, 0.84, 0.7, 'E', 0, 1, z - 3, z - 1.5, '#1e88e5'); solarRoof(0.15, 0.18, 0.7, 4)(z); } }); },
    ],
    '3_3': [
      p => { Block(0.08, 0.08, 0.84, 0.42, 24, '#eceff1', { f: 1, dens: 6, wc: '#5d84ad', top: () => sign(0.08, 0.08, 0.84, 0.42, 'S', 22, 'MOTOR WORKS', ACCENT[p], 5) }); flats.push(() => { const pts = []; for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; pts.push(PW(0.5 + Math.cos(a) * 0.36, 0.72 + Math.sin(a) * 0.17, 0.5)); } fillPts(pts, null, '#424242'); g.lineWidth = 2; g.stroke(); }); Car(0.3, 0.6, true, CARS[p]); Car(0.62, 0.8, true, CARS[p + 3]); },
      p => { Sphere(0.25, 0.25, 9, '#eceff1'); Sphere(0.55, 0.22, 7, '#eceff1'); Custom(0.1, 0.45, 0.8, 0.1, () => { for (let k = 0; k < 3; k++) box(0.1, 0.47 + k * 0.03, 0.8, 0.02, 4 + k * 3, 1.2, ['#ff7043', '#78909c', '#fdd835'][k], null); }, 12); Block(0.1, 0.6, 0.45, 0.3, 14, CONC[p], { f: 1, dens: 4 }); Cyl(0.82, 0.75, 2, 60, '#9e9e9e'); return { chimneys: [[0.82, 0.75, 60]] }; },
      p => { Block(0.1, 0.1, 0.22, 0.22, 60, '#bdbdbd', { plain: true, top: z => box(0.08, 0.08, 0.26, 0.26, z, 6, '#9e9e9e') }); Custom(0.35, 0.5, 0.55, 0.2, () => { box(0.35, 0.55, 0.55, 0.12, 6, 12, '#a1887f'); for (const x of [0.4, 0.82]) box(x, 0.58, 0.04, 0.06, 0, 6, '#757575', null); }, 18); Custom(0.25, 0.3, 0.3, 0.3, () => line(PW(0.25, 0.25, 55), PW(0.6, 0.6, 18), '#616161', 2.2), 0); Block(0.6, 0.12, 0.3, 0.3, 14, CONC[p + 1]); return { chimneys: [[0.21, 0.21, 66]] }; },
      p => { for (let k = 0; k < 12; k++) Block(0.1 + (k % 4) * 0.2, 0.15 + Math.floor(k / 4) * 0.25, 0.17, 0.2, 5 + (Math.floor(k / 4) === 1 ? 5 : 0), ACCENT[(k + p) % 4], { plain: true }); Block(0.1, 0.85, 0.3, 0.08, 4, '#9e9e9e', { plain: true }); },
      p => { Block(0.08, 0.3, 0.6, 0.6, 26, '#cfd8dc', { f: 2, dens: 5 }); Cyl(0.2, 0.15, 4, 50, '#eceff1'); Cyl(0.45, 0.15, 4, 50, '#eceff1'); Cyl(0.82, 0.5, 9, 26, '#b0bec5'); return { chimneys: [[0.2, 0.15, 50], [0.45, 0.15, 50]] }; },
      p => { Block(0.1, 0.1, 0.8, 0.55, 22, '#fff3e0', { f: 2, dens: 6, wc: '#5d84ad', top: z => { for (const sd of 'SE') sign(0.1, 0.1, 0.8, 0.55, sd, 20.5, 'COOKIES', '#6d4c41', 5); const q = PW(0.5, 0.38, z); circle(q[0], q[1] - 7, 6, '#d7a35e'); for (let k = 0; k < 4; k++) circle(q[0] - 3 + k * 2, q[1] - 8 + (k % 2) * 2, 0.8, '#4e342e'); } }); Truck(0.15, 0.75, true, '#fff3e0'); },
      p => { Block(0.1, 0.45, 0.8, 0.45, 18, BRICK[p + 1], { f: 1, dens: 5 }); Custom(0.15, 0.1, 0.3, 0.3, () => { cyl(0.3, 0.25, 0, 12, 10, '#8d6e63'); cone(0.3, 0.25, 10, 12, 26, '#a1887f'); }, 36); Custom(0.55, 0.1, 0.3, 0.3, () => { cyl(0.7, 0.25, 0, 12, 10, '#8d6e63'); cone(0.7, 0.25, 10, 12, 26, '#a1887f'); }, 36); return { chimneys: [[0.3, 0.25, 36], [0.7, 0.25, 36]] }; },
      p => { Custom(0.08, 0.15, 0.84, 0.7, () => { box(0.08, 0.15, 0.84, 0.7, 0, 14, '#b0bec5'); gable(0.08, 0.15, 0.84, 0.7, 14, 14, '#cfd8dc', '#b0bec5', 'x'); decal(0.08, 0.15, 0.84, 0.7, 'S', 0.25, 0.75, 0, 12, '#455a64'); }, 28); Custom(0.75, 0.75, 0.15, 0.15, () => { const q = PW(0.82, 0.82, 0); fillPts([[q[0], q[1]], [q[0] + 6, q[1] - 3], [q[0] + 4, q[1] - 16]], '#1565c0'); }, 16); },
    ],
    '3_4': [
      p => { Custom(0.1, 0.1, 0.35, 0.35, () => { cyl(0.28, 0.28, 0, 13, 60, '#6d4c41'); cyl(0.28, 0.28, 60, 9, 22, '#5d4037'); line(PW(0.28, 0.28, 70), PW(0.6, 0.15, 30), '#795548', 3); }, 82); Block(0.5, 0.45, 0.42, 0.45, 30, '#757575', { f: 2, dens: 4 }); Cyl(0.75, 0.2, 3.5, 74, '#9e9e9e'); return { chimneys: [[0.75, 0.2, 74], [0.28, 0.28, 84]] }; },
      p => { for (let k = 0; k < 3; k++) Custom(0.15 + k * 0.22, 0.15, 0.15, 0.15, () => { cyl(0.22 + k * 0.22, 0.22, 0, 5 - k, 70 + k * 10, '#cfd8dc'); for (let j = 1; j < 5; j++) cyl(0.22 + k * 0.22, 0.22, j * 16, 5.8 - k, 1.5, '#90a4ae'); }, 90); Cyl(0.85, 0.2, 1.4, 90, '#9e9e9e'); Block(0.1, 0.55, 0.8, 0.35, 16, '#78909c'); return { chimneys: [[0.85, 0.2, 92]] }; },
      p => { Block(0.08, 0.3, 0.84, 0.62, 30, '#455a64', { roof: 'gx', rh: 10, roofCol: '#37474f' }); Custom(0.05, 0.05, 0.9, 0.25, () => { box(0.08, 0.08, 0.05, 0.05, 0, 80, '#e53935', null); box(0.87, 0.08, 0.05, 0.05, 0, 80, '#e53935', null); box(0.06, 0.06, 0.88, 0.09, 80, 6, '#e53935'); box(0.4, 0.06, 0.12, 0.12, 66, 14, '#c62828'); }, 86); },
      p => { for (let k = 0; k < 2; k++) Block(0.08, 0.15 + k * 0.4, 0.84, 0.3, 18, '#90a4ae', { plain: true, top: z => { for (let j = 0; j < 6; j++) box(0.14 + j * 0.13, 0.25 + k * 0.4, 0.04, 0.04, z, 12, '#78909c', null); } }); return { chimneys: [[0.16, 0.27, 30], [0.55, 0.67, 30]] }; },
      p => { Custom(0.08, 0.08, 0.35, 0.35, () => { for (const [a, b] of [[0.1, 0.1], [0.4, 0.1], [0.1, 0.4], [0.4, 0.4]]) line(PW(a, b, 0), PW(0.25, 0.25, 70), '#455a64', 1.4); for (let k = 1; k < 5; k++) { const f = k / 5; line(PW(0.1 + 0.15 * f, 0.1 + 0.15 * f, 70 * f), PW(0.4 - 0.15 * f, 0.4 - 0.15 * f, 70 * f), '#607d8b', 0.6); } cyl(0.25, 0.25, 70, 8, 4, '#c62828'); }, 74); Custom(0.45, 0.45, 0.5, 0.5, () => hip(0.45, 0.45, 0.5, 0.5, 0, 22, '#4e4e4e'), 22); Custom(0.3, 0.3, 0.3, 0.3, () => line(PW(0.25, 0.25, 40), PW(0.7, 0.7, 18), '#795548', 2), 0); },
      p => { for (let k = 0; k < 6; k++) Cyl(0.2 + (k % 3) * 0.3, 0.25 + Math.floor(k / 3) * 0.45, 13, 22, k % 2 ? '#eceff1' : '#cfd8dc'); },
      p => { Block(0.08, 0.15, 0.6, 0.35, 30, '#5d4037', { plain: true, top: () => { for (let k = 0; k < 8; k++) decal(0.08, 0.15, 0.6, 0.35, 'S', k / 8 + 0.02, k / 8 + 0.08, 2, 28, '#3e2723'); } }); Block(0.75, 0.15, 0.17, 0.17, 52, '#8d6e63'); Cyl(0.3, 0.75, 4, 80, '#9e9e9e'); return { chimneys: [[0.3, 0.75, 80], [0.83, 0.23, 52]] }; },
      p => { Block(0.06, 0.06, 0.88, 0.6, 30, '#fafafa', { plain: true, top: z => { for (const sd of 'SE') { decal(0.06, 0.06, 0.88, 0.6, sd, 0, 1, 18, 22, '#1565c0'); sign(0.06, 0.06, 0.88, 0.6, sd, 28, 'MEGA FACTORY', '#1565c0', 6); } } }); for (let k = 0; k < 3; k++) Truck(0.1 + k * 0.28, 0.75, false, ACCENT[(p + k) % 4]); },
    ],
  };
  for (const k in ZB4) ZB[k].push(...ZB4[k]);

  // ---------- seaport and airport zones (they grow step by step) ----------
  // side frame: a runs along the water edge, b goes inland (0 = water edge)
  function sideFrame(wd) {
    if (wd & 1) return (a, b) => [a, b];
    if (wd & 4) return (a, b) => [a, 1 - b];
    if (wd & 8) return (a, b) => [b, a];
    return (a, b) => [1 - b, a];
  }
  function rectF(F, a0, a1, b0, b1) {
    const p = F(a0, b0), q = F(a1, b1);
    return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])];
  }
  function containers(F, a0, a1, b0, b1, rows, high, seed) {
    for (let r = 0; r < rows; r++) {
      const bb0 = b0 + (b1 - b0) * r / rows, bb1 = bb0 + (b1 - b0) / rows * 0.8;
      const [x, y, w, d] = rectF(F, a0, a1, bb0, bb1);
      const hgt = 5 * (1 + ((seed + r) % high));
      Block(x, y, w, d, hgt, ACCENT[(seed + r) % 4], { top: z => { for (let k = 1; k < hgt / 5; k++) { for (const s of 'SENW') decal(x, y, w, d, s, 0, 1, k * 5 - 0.4, k * 5 + 0.4, 'rgba(0,0,0,0.35)'); } } });
    }
  }
  function crane(F, a, h) {
    const legs = [[a - 0.12, 0.1], [a + 0.12, 0.1], [a - 0.12, 0.55], [a + 0.12, 0.55]].map(([p, q]) => F(p, q));
    const [cx, cy] = F(a, 0.3);
    Custom(cx - 0.15, cy - 0.15, 0.3, 0.3, () => {
      for (const [x, y] of legs) line(PW(x, y, 0), PW(x, y, h), '#f9a825', 1.8);
      const b0 = F(a, -0.02), b1 = F(a, 0.75);
      line(PW(b0[0], b0[1], h), PW(b1[0], b1[1], h), '#f9a825', 3);
      const m = F(a, 0.45);
      box(m[0] - 0.06, m[1] - 0.06, 0.12, 0.12, h, 5, '#f57f17');
      const hk = F(a, 0.08); line(PW(hk[0], hk[1], h), PW(hk[0], hk[1], h - 14), '#424242', 0.6);
    }, h);
  }
  function portBld(L, quay, wd, v, rot) {
    return make(`port${L}_${quay ? 1 : 0}_${wd}_${v & 3}`, 1, 70, () => {
      const F = sideFrame(quay ? wd : 1), s = v & 3;
      if (quay) for (const a of [0.15, 0.5, 0.85]) { const [x, y] = F(a, 0.06); Block(x - 0.02, y - 0.02, 0.04, 0.04, 2.5, '#37474f'); }
      if (L === 1) {
        const [x, y, w, d] = rectF(F, 0.2, 0.7, 0.45, 0.85);
        Block(x, y, w, d, 8, '#8d6e63', { roof: quay ? 'gx' : 'gy', rh: 5, roofCol: '#5d4037' });
        for (let k = 0; k < 3; k++) { const [cx, cy] = F(0.78, 0.3 + k * 0.15); Block(cx - 0.04, cy - 0.04, 0.08, 0.08, 4, '#a1887f'); }
      } else if (L === 2) {
        const [x, y, w, d] = rectF(F, 0.08, 0.92, 0.35, 0.92);
        Block(x, y, w, d, 13, ['#90a4ae', '#a1887f', '#b0bec5', '#8d9ba3'][s], { roof: 'gx', rh: 5, roofCol: '#607d8b', top: () => { for (const sd of 'SENW') decal(x, y, w, d, sd, 0.3, 0.7, 0, 9, '#616161'); } });
      } else if (quay) {
        containers(F, 0.1, 0.9, 0.62, 0.95, 2, L === 4 ? 3 : 2, s);
        crane(F, 0.5, L === 4 ? 46 : 34);
      } else {
        containers(F, 0.08, 0.45, 0.08, 0.92, 3, L === 4 ? 4 : 2, s);
        containers(F, 0.55, 0.92, 0.08, 0.92, 3, L === 4 ? 3 : 2, s + 1);
        if (L === 4) Custom(0.45, 0.45, 0.1, 0.1, () => { for (const [x, y] of [[0.46, 0.4], [0.54, 0.4], [0.46, 0.6], [0.54, 0.6]]) line(PW(x, y, 0), PW(x, y, 14), '#fbc02d', 1.2); box(0.44, 0.38, 0.12, 0.24, 14, 2, '#fbc02d'); }, 16);
      }
    }, rot);
  }
  // airport: role = 'ap' (apron), 'b' (building), 'tower'; along = runway axis in world ('x' or 'y')
  function airBld(role, L, along, v, rot) {
    return make(`air_${role}_${L}_${along}_${v & 3}`, 1, role === 'tower' ? 90 : 46, () => {
      const ax = along === 'x' ? [1, 0] : [0, 1], s = v & 3;
      if (role === 'ap') {
        if (L === 1) { Custom(0.4, 0.4, 0.2, 0.2, () => plane(0.5, 0.5, 2, ax, 0.6)); return; }
        Custom(0.3, 0.3, 0.4, 0.4, () => plane(0.5, 0.5, 3, s % 2 ? ax : [ax[1], ax[0]], L >= 3 ? 1.5 : 1.15));
        if (L >= 3) Block(along === 'x' ? 0.42 : 0.05, along === 'x' ? 0.05 : 0.42, along === 'x' ? 0.08 : 0.3, along === 'x' ? 0.3 : 0.08, 3, '#b0bec5', { z: 7 });
      } else if (role === 'tower') {
        Block(0.38, 0.38, 0.24, 0.24, L >= 3 ? 52 : 30, '#eceff1');
        Block(0.3, 0.3, 0.4, 0.4, 9, '#4f78a0', { z: L >= 3 ? 52 : 30, top: z => box(0.34, 0.34, 0.32, 0.32, z, 2, '#eceff1') });
      } else if (L === 1) {
        Block(0.15, 0.2, 0.7, 0.55, 9, '#b0bec5', { roof: 'gy', rh: 5, roofCol: '#78909c', top: () => decal(0.15, 0.2, 0.7, 0.55, 'S', 0.15, 0.85, 0, 7, '#616161') });
      } else if (L === 2 || s === 3) {
        Block(0.08, 0.12, 0.84, 0.76, 15, '#cfd8dc', { roof: 'gx', rh: 7, roofCol: '#90a4ae', top: () => { for (const sd of 'SENW') decal(0.08, 0.12, 0.84, 0.76, sd, 0.1, 0.9, 0, 12, '#757575'); } });
      } else if (L === 3) {
        Block(0.06, 0.1, 0.88, 0.8, 18, '#e0e6ea', { f: 1, dens: 1, band: true, mx: 0.02, wc: '#6d9ac4', wz: 3, wt: 4, top: () => { if (s === 0) for (const sd of 'SE') sign(0.06, 0.1, 0.88, 0.8, sd, 17, 'TERMINAL', '#1e3a6e', 5); } });
      } else {
        Block(0.04, 0.04, 0.92, 0.92, 22, '#e0e6ea', { f: 2, dens: 1, band: true, mx: 0.02, wc: '#6d9ac4', lit: 0.3 });
        Custom(0.1, 0.1, 0.8, 0.8, () => gable(0.02, 0.02, 0.96, 0.96, 22, 6, '#b0bec5', '#cfd8dc', along === 'x' ? 'x' : 'y'), 28);
      }
    }, rot);
  }

  // ---------- vehicles (drawn by the renderer every frame) ----------
  let FR = null, FRD = null, ZB0 = 0;
  function withFrame(ctx, u0, v0, z0, du, dv, fn) {
    const pg = g;
    g = ctx; ZB0 = z0;
    FR = (x, y) => [u0 + du * x - dv * y, v0 + dv * x + du * y];
    FRD = (dx, dy) => [Math.round(du * dx - dv * dy), Math.round(dv * dx + du * dy)];
    try { fn(); } finally { FR = null; FRD = null; ZB0 = 0; g = pg; }
  }
  function bowPrism(a0, a1, w, z0, z1, col) {
    solid([[[[a0, -w, z0], [a1, 0, z0], [a0, w, z0]], col], [[[a0, -w, z1], [a1, 0, z1], [a0, w, z1]], U.shade(col, 1.25)],
      [[[a0, -w, z0], [a1, 0, z0], [a1, 0, z1], [a0, -w, z1]], col], [[[a0, w, z0], [a1, 0, z0], [a1, 0, z1], [a0, w, z1]], col],
      [[[a0, -w, z0], [a0, w, z0], [a0, w, z1], [a0, -w, z1]], col]]);
  }
  function drawShip(ctx, u, v, z, du, dv, type, seed) {
    withFrame(ctx, u, v, z, du, dv, () => {
      if (type === 0) { // container ship
        const hull = ['#8e2a2a', '#1f3b70', '#2e5d32', '#424242'][seed & 3];
        box(-0.42, -0.11, 0.72, 0.22, -2, 6, hull);
        bowPrism(0.3, 0.46, 0.11, -2, 4, hull);
        box(-0.42, -0.1, 0.14, 0.2, 4, 10, '#fafafa');
        for (let k = 0; k < 4; k++) box(-0.24 + k * 0.13, -0.09, 0.11, 0.18, 4, 4 + ((seed + k) % 2) * 4, ACCENT[(seed + k) & 3]);
      } else if (type === 1) { // ferry
        box(-0.32, -0.1, 0.56, 0.2, -2, 5, '#fafafa');
        bowPrism(0.24, 0.36, 0.1, -2, 3, '#fafafa');
        box(-0.26, -0.08, 0.4, 0.16, 3, 5, '#1e88e5');
        box(-0.2, -0.06, 0.24, 0.12, 8, 3, '#fafafa');
      } else if (type === 3) { // small motor boat
        box(-0.09, -0.035, 0.15, 0.07, -1, 2.2, ['#fafafa', '#e53935', '#1e88e5', '#fdd835'][seed & 3]);
        bowPrism(0.06, 0.13, 0.035, -1, 1.2, '#fafafa');
        box(-0.05, -0.025, 0.06, 0.05, 1.2, 2, '#90caf9');
      } else { // sailing boat
        box(-0.12, -0.04, 0.2, 0.08, -1, 3, '#fafafa');
        bowPrism(0.08, 0.16, 0.04, -1, 2, '#fafafa');
        const a = PW(0, 0, 2), b = PW(0, 0, 20);
        line(a, b, '#5d4037', 0.8);
        fillPts([b, PW(0, 0, 4), PW(-0.12, 0, 4)], ['#ffffff', '#ffeb3b', '#ef5350', '#4fc3f7'][seed & 3]);
      }
    });
  }
  function drawPlaneAt(ctx, u, v, z, du, dv, s) {
    withFrame(ctx, u, v, z, du, dv, () => planeShape((a, b, zz) => PW(a * s, b * s, zz * s)));
  }
  function drawHeli(ctx, x, y, t, col) {
    ctx.fillStyle = 'rgba(0,0,0,0.0)';
    ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, 5, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x + 4, y - 1); ctx.lineTo(x + 11, y - 3); ctx.stroke();
    ctx.fillStyle = '#90caf9'; ctx.beginPath(); ctx.ellipse(x - 2.5, y - 0.5, 2, 1.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(40,40,40,0.55)'; ctx.lineWidth = 0.8;
    const a = t * 40;
    ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 9, y - 5 + Math.sin(a) * 2.5); ctx.lineTo(x - Math.cos(a) * 9, y - 5 - Math.sin(a) * 2.5); ctx.stroke();
    ctx.fillStyle = 'rgba(60,60,60,0.12)'; ctx.beginPath(); ctx.ellipse(x, y - 5, 9, 2.5, 0, 0, Math.PI * 2); ctx.fill();
  }

  // ---------- new special buildings ----------
  function pond(cx, cy, rx, ry, col = '#4a90c8') {
    flats.push(() => {
      const pts = [];
      for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; pts.push([cx + Math.cos(a) * rx * (1 + 0.08 * Math.sin(a * 3)), cy + Math.sin(a) * ry, 0.4]); }
      quadW(pts, col, '#d8cba6');
    });
  }
  Object.assign(BD, {
    library: { extra: 50, draw: () => {
      Flat(0.6, 1.5, 0.8, 0.35, '#cfc6b0');
      Block(0.25, 0.3, 1.5, 1.15, 20, '#ece4d0', { f: 2, dens: 4, wc: '#5d7fa3', lit: 0.25, roof: 'gx', rh: 9, roofCol: '#8d8577', top: () => { for (const s of 'SE') { for (let k = 0; k < 6; k++) decal(0.25, 0.3, 1.5, 1.15, s, 0.2 + k * 0.11, 0.24 + k * 0.11, 0, 17, '#fffdf5'); sign(0.25, 0.3, 1.5, 1.15, s, 20, 'LIBRARY', '#5d4037', 6); } } });
      Tree(0.15, 1.8, 0.8); Tree(1.85, 1.8, 0.8);
    } },
    playground: { extra: 26, draw: () => {
      Flat(0.15, 0.15, 0.7, 0.7, '#e3cf98');
      Custom(0.2, 0.2, 0.3, 0.1, () => { for (const x of [0.2, 0.5]) line(PW(x, 0.25, 0), PW(x, 0.25, 12), '#c62828', 1.2); line(PW(0.2, 0.25, 12), PW(0.5, 0.25, 12), '#c62828', 1.2); for (const x of [0.3, 0.42]) line(PW(x, 0.25, 12), PW(x, 0.25, 5), '#555', 0.6); });
      Block(0.6, 0.55, 0.15, 0.15, 9, '#1e88e5', { roof: 'pyr', rh: 5, roofCol: '#fdd835' });
      Custom(0.4, 0.55, 0.2, 0.15, () => quadW([[0.6, 0.58, 8], [0.6, 0.68, 8], [0.36, 0.68, 1], [0.36, 0.58, 1]], '#fdd835'));
      Custom(0.25, 0.65, 0.1, 0.1, () => cyl(0.3, 0.72, 0, 5, 2, '#e53935'));
      Tree(0.88, 0.12, 0.8); Tree(0.12, 0.88, 0.7, 1);
    } },
    plaza: { extra: 26, draw: () => {
      Flat(0.35, 0.35, 0.3, 0.3, '#bcaaa4');
      Tree(0.2, 0.2, 0.75); Tree(0.8, 0.8, 0.75); Tree(0.8, 0.2, 0.7);
      Block(0.15, 0.6, 0.05, 0.2, 2.5, '#6d4c41'); Block(0.6, 0.12, 0.2, 0.05, 2.5, '#6d4c41');
      Custom(0.48, 0.48, 0.04, 0.04, () => { line(PW(0.5, 0.5, 0), PW(0.5, 0.5, 14), '#37474f', 1); const t = PW(0.5, 0.5, 14); circle(t[0], t[1], 1.6, '#fff59d'); });
    } },
    garden: { extra: 30, draw: () => {
      const cols = ['#e91e63', '#f06292', '#ffeb3b', '#ab47bc'];
      for (let k = 0; k < 4; k++) {
        const x = 0.15 + (k % 2) * 1.05, y = 0.15 + Math.floor(k / 2) * 1.05;
        Flat(x, y, 0.6, 0.6, cols[k]);
        Block(x - 0.04, y - 0.06, 0.68, 0.05, 3, '#2e7d32'); Block(x - 0.04, y + 0.61, 0.68, 0.05, 3, '#2e7d32');
      }
      Block(0.85, 0.85, 0.3, 0.3, 8, '#fafafa', { roof: 'pyr', rh: 7, roofCol: '#4caf50' });
      Tree(0.1, 1.9, 0.8, 1); Tree(1.9, 0.1, 0.8, 1); Tree(1.9, 1.9, 0.9);
    } },
    citypark: { extra: 36, draw: () => {
      pond(1.7, 1.45, 0.65, 0.48);
      [[0.3, 0.3, 1, 0], [0.75, 0.2, 0.9, 1], [0.25, 1.0, 1, 0], [0.3, 2.5, 1.1, 0], [0.9, 2.75, 0.9, 1], [2.6, 0.4, 1, 0], [2.75, 1.1, 0.9, 1], [2.55, 2.6, 1.1, 0], [1.9, 2.7, 0.9, 0], [1.2, 0.65, 0.8, 0], [0.75, 1.8, 0.9, 1]]
        .forEach(([x, y, s, t]) => Tree(x, y, s, t));
      Block(0.95, 2.2, 0.2, 0.06, 2.5, '#6d4c41'); Block(2.25, 0.85, 0.06, 0.2, 2.5, '#6d4c41');
      sailboatTiny(1.6, 1.4);
    } },
    bigpark: { extra: 40, draw: () => {
      pond(2.35, 2.2, 1.05, 0.78);
      Block(2.15, 1.05, 0.45, 0.3, 7, '#8d6e63', { roof: 'gx', rh: 5, roofCol: '#5d4037' });
      Custom(0.9, 0.9, 0.3, 0.3, () => { cyl(1.0, 1.0, 0, 9, 7, '#fafafa'); const t = PW(1.0, 1.0, 7); fillPts([[t[0] - 10, t[1]], [t[0] + 10, t[1]], [t[0], t[1] - 9]], '#c62828'); }, 16);
      [[0.3, 0.3], [0.65, 0.2], [0.2, 0.7], [0.3, 1.6], [0.25, 2.4], [0.4, 3.2], [0.9, 3.6], [1.5, 3.7], [0.2, 3.75], [3.6, 0.3], [3.2, 0.25], [3.7, 0.8], [3.75, 3.6], [3.2, 3.75], [1.6, 0.3], [2.0, 0.25], [1.1, 2.0], [1.3, 2.9], [3.7, 1.5]]
        .forEach(([x, y], k) => Tree(x, y, 0.85 + (k % 3) * 0.12, k % 3 === 0 ? 1 : 0));
      sailboatTiny(2.1, 2.3); sailboatTiny(2.7, 2.0);
    } },
    tennis: { extra: 30, draw: () => {
      for (const y of [0.15, 1.05]) {
        Flat(0.15, y, 1.3, 0.75, '#2e7d9a');
        flats.push(() => { for (const [a, b, c, d] of [[0.25, y + 0.08, 1.35, y + 0.08], [0.25, y + 0.67, 1.35, y + 0.67], [0.25, y + 0.08, 0.25, y + 0.67], [1.35, y + 0.08, 1.35, y + 0.67], [0.8, y + 0.08, 0.8, y + 0.67]]) line(PW(a, b, 0.5), PW(c, d, 0.5), '#fff', 0.7); });
        Custom(0.78, y, 0.05, 0.75, () => quadW([[0.8, y + 0.05, 0], [0.8, y + 0.7, 0], [0.8, y + 0.7, 3], [0.8, y + 0.05, 3]], 'rgba(255,255,255,0.6)'));
      }
      Block(1.55, 0.2, 0.35, 1.6, 10, '#eceff1', { top: () => { for (const sd of 'SENW') for (let k = 0; k < 3; k++) decal(1.55, 0.2, 0.35, 1.6, sd, 0.02, 0.98, 2 + k * 2.6, 3.5 + k * 2.6, '#1565c0'); } });
    } },
    basketball: { extra: 40, draw: () => {
      Block(0.15, 0.2, 1.7, 1.45, 22, '#ef6c00', { roof: 'gx', rh: 10, roofCol: '#90a4ae', top: () => { for (const s of 'SE') { decal(0.15, 0.2, 1.7, 1.45, s, 0, 1, 12, 16.5, '#263238'); sign(0.15, 0.2, 1.7, 1.45, s, 16, 'ARENA', '#ffffff', 6); } } });
      Car(0.3, 1.8, true, CARS[0]); Car(0.8, 1.8, true, CARS[1]); Car(1.3, 1.8, true, CARS[2]);
    } },
    mall: { extra: 46, draw: () => {
      Flat(0.1, 2.0, 2.8, 0.9, '#6b6f73');
      Block(0.2, 0.2, 2.6, 1.6, 22, '#eceff1', { f: 1, dens: 1, band: true, mx: 0.03, wc: '#81b6e0', wz: 4, wt: 8, top: z => { pyramid(1.1, 0.6, 0.8, 0.8, z, 12, '#90caf9'); for (const s of 'SE') sign(0.2, 0.2, 2.6, 1.6, s, 20.5, 'SHOPPING MALL', '#c62828', 7); } });
      for (let k = 0; k < 8; k++) Car(0.25 + k * 0.32, 2.1 + (k % 2) * 0.4, false, CARS[k % 6]);
    } },
    football: { extra: 70, draw: () => {
      Flat(0.6, 0.6, 2.8, 2.8, '#43a047');
      flats.push(() => {
        for (let k = 0; k < 7; k += 2) quadW([[0.6 + k * 0.4, 0.6, 0.35], [1.0 + k * 0.4, 0.6, 0.35], [1.0 + k * 0.4, 3.4, 0.35], [0.6 + k * 0.4, 3.4, 0.35]], '#4caf50');
        const L = (a, b, c, d) => line(PW(a, b, 0.5), PW(c, d, 0.5), 'rgba(255,255,255,0.9)', 0.8);
        L(0.8, 0.8, 3.2, 0.8); L(3.2, 0.8, 3.2, 3.2); L(3.2, 3.2, 0.8, 3.2); L(0.8, 3.2, 0.8, 0.8); L(2, 0.8, 2, 3.2);
        L(0.8, 1.6, 1.2, 1.6); L(1.2, 1.6, 1.2, 2.4); L(1.2, 2.4, 0.8, 2.4); L(3.2, 1.6, 2.8, 1.6); L(2.8, 1.6, 2.8, 2.4); L(2.8, 2.4, 3.2, 2.4);
      });
      const st = (x, y, w, d) => Custom(x, y, w, d, () => { box(x, y, w, d, 0, 20, '#90a4ae', EDGE, '#1e88e5'); }, 20);
      st(0.15, 0.15, 3.7, 0.4); st(0.15, 0.55, 0.4, 2.9); st(3.45, 0.55, 0.4, 2.9); st(0.15, 3.45, 3.7, 0.4);
      for (const [x, y] of [[0.1, 0.1], [3.9, 0.1], [0.1, 3.9], [3.9, 3.9]]) Custom(x, y, 0.02, 0.02, () => { line(PW(x, y, 0), PW(x, y, 62), '#9e9e9e', 1.4); box(x - 0.08, y - 0.08, 0.16, 0.16, 62, 5, '#fff59d'); }, 62);
    } },
    clocktower: { extra: 86, draw: () => {
      Block(0.32, 0.32, 0.36, 0.36, 54, '#bcaaa4', { roof: 'pyr', rh: 18, roofCol: '#455a64', top: z => { for (const s of 'SENW') decal(0.32, 0.32, 0.36, 0.36, s, 0.2, 0.8, z - 13, z - 3, '#fafafa'); } });
      Tree(0.12, 0.88, 0.7); Tree(0.88, 0.12, 0.7);
    } },
    ferriswheel: { extra: 100, draw: () => {
      Block(0.15, 1.45, 0.5, 0.4, 7, '#ef5350', { roof: 'pyr', rh: 5, roofCol: '#fafafa' });
      Custom(0.9, 0.9, 0.2, 0.2, () => {
        const cx = 1.0, cy = 1.0, zc = 48, rr = 0.95, rz = 38;
        const P = a => PW(cx + Math.cos(a) * rr, cy, zc + Math.sin(a) * rz);
        for (const o of [-0.35, 0.35]) { line(PW(cx + o, cy - 0.15, 0), PW(cx, cy, zc), '#78909c', 2); line(PW(cx + o, cy + 0.15, 0), PW(cx, cy, zc), '#78909c', 2); }
        g.strokeStyle = '#eceff1'; g.lineWidth = 1.6; g.beginPath();
        for (let k = 0; k <= 32; k++) { const p = P(k / 32 * Math.PI * 2); k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
        g.stroke();
        for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; line(PW(cx, cy, zc), P(a), 'rgba(236,239,241,0.8)', 0.6); const p = P(a); circle(p[0], p[1] + 2.5, 2.4, ACCENT[k & 3]); }
      }, 90);
    } },
    zoo: { extra: 48, draw: () => {
      Flat(0.2, 0.2, 1.2, 1.2, '#d7c08a'); Flat(1.6, 0.2, 1.2, 1.2, '#9ccc65'); Flat(0.2, 1.6, 1.2, 1.2, '#81c784');
      pond(2.2, 2.2, 0.55, 0.45);
      flats.push(() => { for (const [x, y] of [[0.2, 0.2], [1.6, 0.2], [0.2, 1.6]]) { const L = (a, b, c, d) => line(PW(a, b, 2), PW(c, d, 2), '#6d4c41', 0.7); L(x, y, x + 1.2, y); L(x + 1.2, y, x + 1.2, y + 1.2); L(x + 1.2, y + 1.2, x, y + 1.2); L(x, y + 1.2, x, y); } });
      Custom(0.6, 0.7, 0.4, 0.3, () => { box(0.6, 0.72, 0.32, 0.18, 2, 7, '#9e9e9e'); box(0.92, 0.75, 0.1, 0.12, 4, 6, '#9e9e9e'); for (const x of [0.64, 0.86]) box(x, 0.74, 0.05, 0.14, 0, 2.5, '#8d8d8d'); });
      Custom(2.1, 0.7, 0.3, 0.2, () => { box(2.1, 0.72, 0.22, 0.09, 8, 5, '#f9a825'); line(PW(2.1, 0.76, 0), PW(2.1, 0.76, 8), '#c17900', 1); line(PW(2.3, 0.76, 0), PW(2.3, 0.76, 8), '#c17900', 1); line(PW(2.3, 0.76, 12), PW(2.35, 0.76, 26), '#f9a825', 1.8); box(2.33, 0.73, 0.07, 0.06, 25, 3, '#f9a825'); });
      for (let k = 0; k < 4; k++) Custom(1.7 + k * 0.12, 1.75, 0.04, 0.04, () => { box(1.7 + k * 0.12, 1.75, 0.04, 0.04, 0, 3, '#212121'); });
      Tree(1.9, 0.5, 1); Tree(2.6, 1.1, 0.9); Tree(0.5, 2.0, 1, 1); Tree(1.0, 2.4, 0.9, 0);
      Block(2.75, 2.75, 0.2, 0.2, 10, '#8d6e63', { roof: 'pyr', rh: 6, roofCol: '#2e7d32' });
    } },
    opera: { extra: 52, draw: () => {
      Flat(0.1, 1.6, 1.8, 0.3, '#4a90c8');
      Block(0.2, 0.3, 1.6, 1.2, 8, '#d7ccc8');
      Custom(0.3, 0.4, 1.4, 1.0, () => {
        for (const [x, h] of [[0.3, 32], [0.78, 40], [1.26, 28]]) {
          const a = [x, 0.5, 8], b = [x + 0.45, 0.5, 8], c = [x + 0.45, 1.3, 8], d = [x, 1.3, 8], t = [x + 0.08, 0.9, 8 + h];
          solid([[[a, b, c, d], '#fafafa'], [[a, b, t], '#fafafa'], [[b, c, t], '#f0f0f0'], [[c, d, t], '#fafafa'], [[d, a, t], '#e8e8e8']]);
        }
      }, 48);
    } },
    tvtower: { extra: 210, draw: () => {
      Custom(0.4, 0.4, 0.2, 0.2, () => {
        cyl(0.5, 0.5, 0, 9, 6, '#bdbdbd'); cyl(0.5, 0.5, 0, 5, 132, '#eceff1');
        sphere(0.5, 0.5, 118, 13, '#90a4ae');
        cyl(0.5, 0.5, 140, 2, 38, '#e0e0e0');
        line(PW(0.5, 0.5, 178), PW(0.5, 0.5, 202), '#e53935', 1.4);
      }, 200);
    } },
    cathedral: { extra: 112, draw: () => {
      Block(0.45, 0.2, 0.9, 1.4, 30, '#cfc6b8', { f: 2, dens: 3, wc: '#5c6bc0', lit: 0.3, roof: 'gy', rh: 18, roofCol: '#546e7a' });
      for (const x of [0.38, 1.07]) Block(x, 1.6, 0.35, 0.35, 56, '#c4baa9', { roof: 'pyr', rh: 34, roofCol: '#455a64', f: 4, dens: 2, wc: '#3949ab', lit: 0.2 });
      Tree(0.15, 0.3, 0.8, 1); Tree(1.85, 0.3, 0.8, 1);
    } },
    castle: { extra: 84, draw: () => {
      const wall = '#a1887f';
      Block(0.3, 0.3, 2.4, 0.15, 16, wall); Block(0.3, 0.45, 0.15, 2.1, 16, wall); Block(2.55, 0.45, 0.15, 2.1, 16, wall); Block(0.3, 2.55, 2.4, 0.15, 16, wall, { top: () => decal(0.3, 2.55, 2.4, 0.15, 'S', 0.42, 0.58, 0, 10, '#4e342e') });
      Block(1.05, 1.0, 0.9, 0.9, 40, '#bcaaa4', { f: 3, dens: 2, wc: '#37474f', lit: 0.2, top: z => { box(1.3, 1.25, 0.4, 0.4, z, 14, wall); const t = PW(1.5, 1.45, z + 14); line(t, [t[0], t[1] - 14], '#5d4037', 1); fillPts([[t[0], t[1] - 14], [t[0], t[1] - 9], [t[0] + 8, t[1] - 11.5]], '#1e88e5'); } });
      for (const [x, y] of [[0.37, 0.37], [2.63, 0.37], [0.37, 2.63], [2.63, 2.63]]) Custom(x - 0.15, y - 0.15, 0.3, 0.3, () => { cyl(x, y, 0, 9, 30, wall); const t = PW(x, y, 30); fillPts([[t[0] - 10, t[1]], [t[0] + 10, t[1]], [t[0], t[1] - 18]], '#c62828'); }, 48);
    } },
    lighthouse: { extra: 92, draw: () => {
      Block(0.12, 0.55, 0.35, 0.3, 8, '#fafafa', { roof: 'gx', rh: 5, roofCol: '#c62828' });
      Custom(0.55, 0.35, 0.2, 0.2, () => { for (let k = 0; k < 5; k++) cyl(0.65, 0.45, k * 12, 7 - k * 0.6, 12, k % 2 ? '#c62828' : '#fafafa'); cyl(0.65, 0.45, 60, 5, 7, '#fff59d'); const t = PW(0.65, 0.45, 67); fillPts([[t[0] - 6, t[1]], [t[0] + 6, t[1]], [t[0], t[1] - 6]], '#37474f'); }, 72);
    } },
    observatory: { extra: 52, draw: () => {
      Block(0.25, 0.4, 0.95, 0.8, 14, '#eceff1', { f: 1, dens: 4 });
      Custom(1.15, 0.6, 0.6, 0.6, () => { cyl(1.4, 0.9, 0, 14, 16, '#cfd8dc'); const [px, py] = PW(1.4, 0.9, 16); const gr = g.createRadialGradient(px - 4, py - 8, 2, px, py, 14); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#90a4ae'); g.fillStyle = gr; g.beginPath(); g.ellipse(px, py, 14, 14, 0, Math.PI, 0); g.fill(); line([px - 1, py - 14], [px + 6, py - 3], '#37474f', 2.2); }, 30);
      Tree(0.2, 1.7, 0.9, 1); Tree(1.7, 1.75, 0.9, 1);
    } },
    spacecenter: { extra: 150, draw: () => {
      Block(0.2, 0.2, 1.2, 0.8, 18, '#eceff1', { f: 2, dens: 4, top: () => sign(0.2, 0.2, 1.2, 0.8, 'S', 17, 'SPACE CENTER', '#1565c0', 5) });
      Flat(1.55, 1.55, 1.25, 1.25, '#9e9e9e');
      Custom(2.45, 1.65, 0.2, 0.2, () => { box(2.48, 1.7, 0.14, 0.14, 0, 118, '#c62828'); for (let k = 1; k < 8; k++) box(2.3, 1.74, 0.2, 0.05, k * 15, 1.5, '#c62828', null); }, 118);
      Custom(2.1, 2.1, 0.2, 0.2, () => { cyl(2.15, 2.15, 4, 4, 42, '#eceff1'); cyl(2.15, 2.35, 4, 4, 42, '#eceff1'); cyl(2.2, 2.25, 4, 8, 92, '#fafafa'); cyl(2.2, 2.25, 40, 8.2, 6, '#212121'); const t = PW(2.2, 2.25, 96); fillPts([[t[0] - 8, t[1]], [t[0] + 8, t[1]], [t[0], t[1] - 22]], '#fafafa'); }, 118);
    } },
  });
  // ---------- version 5 helpers ----------
  // a grandstand with sloped seats: low at the inner side (zL), high at the outer side (zH); out = high side
  function stand(x, y, w, d, out, zL, zH, col, seat1, seat2) {
    const P = (a, b, z) => out === 'N' ? [x + a * w, y + b * d, z] : out === 'S' ? [x + a * w, y + d - b * d, z] : out === 'W' ? [x + b * w, y + a * d, z] : [x + w - b * w, y + a * d, z];
    solid([
      [[P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0)], col],
      [[P(0, 0, zH), P(1, 0, zH), P(1, 1, zL), P(0, 1, zL)], seat1],
      [[P(0, 0, 0), P(1, 0, 0), P(1, 0, zH), P(0, 0, zH)], col],
      [[P(0, 1, 0), P(1, 1, 0), P(1, 1, zL), P(0, 1, zL)], col],
      [[P(0, 0, 0), P(0, 1, 0), P(0, 1, zL), P(0, 0, zH)], col],
      [[P(1, 0, 0), P(1, 1, 0), P(1, 1, zL), P(1, 0, zH)], col]]);
    const rows = 8;
    for (let r = 1; r < rows; r += 2) {
      const b0 = r / rows, b1 = (r + 1) / rows, z0 = zH + (zL - zH) * b0, z1 = zH + (zL - zH) * b1;
      quadW([P(0.02, b0, z0 + 0.3), P(0.98, b0, z0 + 0.3), P(0.98, b1, z1 + 0.3), P(0.02, b1, z1 + 0.3)], seat2);
    }
  }
  // an upright prism with any convex floor plan (pts in world-local tiles)
  function prism(pts, z, h, col, o = {}) {
    const n = pts.length, faces = [[pts.map(p => [p[0], p[1], z + h]), o.top || col], [pts.map(p => [p[0], p[1], z]), col]];
    for (let k = 0; k < n; k++) { const a = pts[k], b = pts[(k + 1) % n]; faces.push([[[a[0], a[1], z], [b[0], b[1], z], [b[0], b[1], z + h], [a[0], a[1], z + h]], col]); }
    solid(faces);
    if (!o.floors) return;
    const cx = pts.reduce((s, p) => s + p[0], 0) / n, cy = pts.reduce((s, p) => s + p[1], 0) / n;
    for (let k = 0; k < n; k++) {
      const a = pts[k], b = pts[(k + 1) % n], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      let nx = b[1] - a[1], ny = a[0] - b[0];
      if (nx * (mx - cx) + ny * (my - cy) < 0) { nx = -nx; ny = -ny; }
      const p0 = R(mx, my), p1 = R(mx + nx, my + ny), du = p1[0] - p0[0], dv = p1[1] - p0[1];
      if (!REC && du + dv <= 0.001) continue;
      const sh = REC ? 1 : shadeN(du, dv, 0), fh = h / o.floors;
      for (let f = 0; f < o.floors; f++) {
        const z1 = z + f * fh + fh * 0.3, z2 = z + (f + 1) * fh - fh * 0.15;
        const ax = a[0] + (b[0] - a[0]) * 0.06, ay = a[1] + (b[1] - a[1]) * 0.06, bx = a[0] + (b[0] - a[0]) * 0.94, by = a[1] + (b[1] - a[1]) * 0.94;
        const q = [[ax, ay, z1], [bx, by, z1], [bx, by, z2], [ax, ay, z2]];
        quadW(q, U.shade(o.wc || '#2c4a66', sh));
        if (rnd() < 0.35) lightPoly(q.map(p => PW(...p)), '#ffd37a');
      }
    }
  }
  const ngon = (cx, cy, r, n, a0 = 0) => Array.from({ length: n }, (_, k) => [cx + Math.cos(a0 + k / n * Math.PI * 2) * r, cy + Math.sin(a0 + k / n * Math.PI * 2) * r]);
  // a cone roof drawn in screen space (front half is enough)
  function cone(x, y, z, r, h, c1, c2 = c1) {
    if (REC) { REC.p.push(['cone', x, y, z, r, h, c1]); return; }
    const [px, py] = PW(x, y, z), n = 10;
    for (let k = 0; k < n; k++) {
      const a0 = k / n * Math.PI, a1 = (k + 1) / n * Math.PI;
      fillPts([[px + Math.cos(a0) * r, py + Math.sin(a0) * r / 2], [px + Math.cos(a1) * r, py + Math.sin(a1) * r / 2], [px, py - h]], U.shade(k % 2 ? c2 : c1, 0.75 + 0.35 * Math.sin((a0 + a1) / 2) * (Math.cos((a0 + a1) / 2) < 0 ? 1 : 0.7)));
    }
  }
  // a wedge-shaped roof shell rising along x
  function shellX(x, w, y0, y1, z0, h, up, col = '#fafafa') {
    const a = up ? x : x + w, b = up ? x + w : x;
    solid([[[[a, y0, z0], [b, y0, z0], [b, y1, z0], [a, y1, z0]], col], [[[a, y0, z0], [b, y0, z0 + h], [b, y1, z0 + h], [a, y1, z0]], col],
      [[[b, y0, z0], [b, y1, z0], [b, y1, z0 + h], [b, y0, z0 + h]], '#e0e0e0'], [[[a, y0, z0], [b, y0, z0], [b, y0, z0 + h]], '#eeeeee'], [[[a, y1, z0], [b, y1, z0], [b, y1, z0 + h]], '#eeeeee']]);
  }
  function dome(x, y, z, r, col) {
    if (REC) { REC.p.push(['dome', x, y, z, r, col]); return; }
    const [px, py] = PW(x, y, z);
    const gr = g.createRadialGradient(px - r * 0.35, py - r * 0.6, r * 0.1, px, py - r * 0.2, r * 1.1);
    gr.addColorStop(0, U.shade(col, 1.25)); gr.addColorStop(1, U.shade(col, 0.7));
    g.fillStyle = gr; g.beginPath(); g.ellipse(px, py, r, r * 0.95, 0, Math.PI, 0); g.ellipse(px, py, r, r / 2, 0, 0, Math.PI); g.fill();
  }

  Object.assign(BD, {
    garbage: { extra: 32, draw: () => {
      Block(0.1, 0.1, 0.6, 0.52, 11, '#cfd8dc', { roof: 'gx', rh: 4, roofCol: '#607d8b', top: () => { decal(0.1, 0.1, 0.6, 0.52, 'S', 0.08, 0.44, 0, 8, '#2e7d32'); decal(0.1, 0.1, 0.6, 0.52, 'S', 0.54, 0.9, 0, 8, '#2e7d32'); decal(0.1, 0.1, 0.6, 0.52, 'E', 0.15, 0.85, 4, 8, '#2e7d32'); } });
      Truck(0.12, 0.74, true, '#43a047');
      ['#1565c0', '#2e7d32', '#f9a825', '#6d4c41'].forEach((c, k) => Block(0.8, 0.12 + k * 0.17, 0.12, 0.13, 5, c, { plain: true }));
    } },
    landfill: { extra: 44, draw: () => {
      flats.push(() => { for (let k = 0; k < 80; k++) { const x = 0.2 + rnd() * 2.6, y = 0.2 + rnd() * 2.6, s = 0.04 + rnd() * 0.06; quadW([[x, y, 0.4], [x + s, y, 0.4], [x + s, y + s * 0.8, 0.4], [x, y + s * 0.8, 0.4]], ['#8d6e63', '#9e9e9e', '#ef5350', '#42a5f5', '#fdd835', '#eceff1', '#66bb6a'][k % 7]); } });
      flats.push(() => { for (const [a, b, c, d] of [[0.05, 0.05, 2.95, 0.05], [2.95, 0.05, 2.95, 2.95], [2.95, 2.95, 0.05, 2.95], [0.05, 2.95, 0.05, 0.05]]) line(PW(a, b, 4), PW(c, d, 4), 'rgba(90,90,90,0.7)', 0.6); });
      const mound = (x, y, w, d, h, c) => Custom(x, y, w, d, () => {
        hip(x, y, w, d, 0, h, c);
        for (let k = 0; k < 18; k++) { const px = x + 0.2 + rnd() * (w - 0.4), py = y + 0.2 + rnd() * (d - 0.4); const p = PW(px, py, h * (0.3 + rnd() * 0.45)); circle(p[0], p[1], 0.8 + rnd(), ['#ef5350', '#42a5f5', '#fdd835', '#eceff1', '#8d6e63'][k % 5]); }
      }, h);
      mound(0.35, 0.3, 1.5, 1.2, 24, '#7a6450'); mound(1.75, 1.3, 1.0, 1.1, 15, '#6d5a48');
      Block(0.25, 2.35, 0.55, 0.4, 9, '#eceff1', { door: 'E', f: 1, dens: 3, plain: true });
      Custom(1.2, 2.2, 0.3, 0.2, () => { box(1.2, 2.25, 0.22, 0.14, 0, 4, '#fbc02d'); box(1.25, 2.27, 0.1, 0.1, 4, 3, '#fbc02d'); box(1.42, 2.22, 0.04, 0.2, 0, 3, '#616161'); }, 7);
      Tree(2.8, 0.3, 0.9, 1); Tree(2.75, 2.75, 0.9, 1); Tree(0.25, 1.9, 0.8, 1); Tree(2.2, 2.8, 0.8, 1);
    } },
    recycling: { extra: 46, draw: () => {
      Block(0.12, 0.12, 1.2, 0.85, 18, '#e0f2f1', { roof: 'gx', rh: 6, roofCol: '#26a69a', f: 1, dens: 5, wc: '#4f8f8a', top: () => { for (const sd of 'SE') sign(0.12, 0.12, 1.2, 0.85, sd, 16.5, 'RECYCLING', '#00796b', 5); } });
      Cyl(1.62, 0.4, 9, 30, '#80cbc4');
      Custom(1.3, 0.4, 0.3, 0.1, () => line(PW(1.3, 0.45, 14), PW(1.6, 0.42, 28), '#546e7a', 2));
      ['#2e7d32', '#1565c0', '#f9a825', '#9e9e9e'].forEach((c, k) => Block(0.15 + k * 0.3, 1.2, 0.24, 0.45, 6, c, { plain: true }));
      for (let k = 0; k < 6; k++) Block(1.45 + (k % 2) * 0.22, 1.12 + Math.floor(k / 2) * 0.22, 0.18, 0.18, 4 + (k % 3) * 3, ['#c8b58a', '#9fa8ad', '#b0c4a0'][k % 3], { plain: true });
      Truck(0.2, 1.8, true, '#26a69a');
    } },
    incinerator: { extra: 110, draw: () => {
      Custom(0.3, 0.15, 0.3, 0.3, () => { cyl(0.45, 0.3, 0, 7, 92, '#eceff1'); cyl(0.45, 0.3, 76, 7.1, 5, '#c62828'); cyl(0.45, 0.3, 86, 7.1, 5, '#c62828'); }, 92);
      Block(0.15, 0.55, 1.25, 1.25, 28, '#90a4ae', { f: 3, dens: 1, band: true, wc: '#37474f', mx: 0.04, top: z => box(0.35, 0.8, 0.7, 0.6, z, 10, '#78909c') });
      Block(1.45, 0.65, 0.4, 1.0, 16, '#ef6c00', { f: 1, dens: 3, plain: true });
      Custom(0.6, 0.35, 0.4, 0.3, () => line(PW(0.55, 0.35, 30), PW(0.9, 0.6, 34), '#78909c', 2.4));
      return { chimneys: [[0.45, 0.3, 92]] };
    } },
    busstop: { extra: 34, draw: () => {
      Flat(0.12, 0.62, 0.76, 0.26, '#bdbdbd');
      Custom(0.2, 0.3, 0.6, 0.3, () => {
        box(0.22, 0.32, 0.56, 0.03, 0, 10, '#90caf9', 'rgba(0,0,0,0.3)');
        box(0.22, 0.32, 0.03, 0.22, 0, 10, '#90caf9', 'rgba(0,0,0,0.3)'); box(0.75, 0.32, 0.03, 0.22, 0, 10, '#90caf9', 'rgba(0,0,0,0.3)');
        box(0.27, 0.36, 0.46, 0.07, 2.4, 0.8, '#8d6e63', null);
        box(0.18, 0.28, 0.64, 0.32, 10, 1.4, '#1565c0');
        decal(0.22, 0.32, 0.56, 0.03, 'S', 0.55, 0.95, 3, 8.5, '#ffca28');
      }, 12);
      Custom(0.85, 0.75, 0.05, 0.05, () => {
        line(PW(0.87, 0.77, 0), PW(0.87, 0.77, 18), '#78909c', 1);
        const p = PW(0.87, 0.77, 20); circle(p[0], p[1], 3.4, '#2e7d32'); circle(p[0], p[1], 2.5, '#fdd835');
        g.fillStyle = '#2e7d32'; g.font = 'bold 3.4px sans-serif'; g.textAlign = 'center'; g.fillText('H', p[0], p[1] + 1.2); g.textAlign = 'start';
      }, 22);
      Tree(0.12, 0.15, 0.7);
    } },
    trainstation: { extra: 66, draw: () => {
      Flat(0.08, 1.1, 1.84, 0.82, '#bdbdbd');
      flats.push(() => line(PW(0.1, 1.86, 0.6), PW(1.9, 1.86, 0.6), '#fdd835', 0.9));
      Block(0.15, 0.15, 1.25, 0.8, 20, '#c8a27a', { roof: 'hip', rh: 10, roofCol: '#5d4037', f: 2, dens: 4, door: 'S', top: () => { for (const sd of 'SE') sign(0.15, 0.15, 1.25, 0.8, sd, 18.6, 'STATION', '#ffffff', 5); } });
      Block(1.48, 0.25, 0.36, 0.36, 36, '#c8a27a', { roof: 'pyr', rh: 12, roofCol: '#37474f', f: 4, dens: 2, top: () => { for (const sd of 'SE') decal(1.48, 0.25, 0.36, 0.36, sd, 0.3, 0.7, 28, 33, '#fafafa'); } });
      Custom(0.1, 1.15, 1.8, 0.55, () => { for (let k = 0; k < 5; k++) line(PW(0.2 + k * 0.4, 1.42, 0), PW(0.2 + k * 0.4, 1.42, 12), '#546e7a', 1.2); box(0.1, 1.15, 1.8, 0.55, 12, 1.4, '#455a64'); }, 14);
      for (let k = 0; k < 3; k++) Block(0.35 + k * 0.5, 1.75, 0.2, 0.05, 2, '#8d6e63', { plain: true });
    } },
    subwaystation: { extra: 40, draw: () => {
      Flat(0.25, 0.3, 0.42, 0.42, '#37474f');
      flats.push(() => { for (let k = 1; k < 6; k++) line(PW(0.25, 0.3 + k * 0.07, 0.5), PW(0.67, 0.3 + k * 0.07, 0.5), 'rgba(255,255,255,0.25)', 0.6); });
      Custom(0.22, 0.27, 0.48, 0.48, () => {
        for (const [a, b] of [[0.24, 0.29], [0.68, 0.29], [0.24, 0.73], [0.68, 0.73]]) line(PW(a, b, 0), PW(a, b, 9), '#78909c', 1);
        box(0.24, 0.29, 0.02, 0.44, 0, 3, '#b0bec5', null); box(0.66, 0.29, 0.02, 0.44, 0, 3, '#b0bec5', null);
        box(0.2, 0.25, 0.52, 0.52, 9, 1, '#80deea', 'rgba(0,0,0,0.3)');
      }, 10);
      Custom(0.8, 0.15, 0.1, 0.1, () => {
        line(PW(0.84, 0.2, 0), PW(0.84, 0.2, 20), '#546e7a', 1.2);
        box(0.78, 0.14, 0.12, 0.12, 20, 8, '#1565c0');
        for (const sd of 'SENW') sign(0.78, 0.14, 0.12, 0.12, sd, 27, 'U', '#ffffff', 6);
      }, 28);
      Tree(0.15, 0.85, 0.7); Tree(0.85, 0.85, 0.7, 2);
    } },
    megamall: { extra: 84, draw: () => {
      Flat(0.1, 3.0, 3.8, 0.9, '#5f6368');
      flats.push(() => { for (let k = 0; k <= 12; k++) for (const y of [3.08, 3.5]) line(PW(0.2 + k * 0.3, y, 0.5), PW(0.2 + k * 0.3, y + 0.32, 0.5), 'rgba(255,255,255,0.7)', 0.5); });
      for (let k = 0; k < 24; k++) if (rnd() < 0.7) Car(0.29 + (k % 12) * 0.3, k < 12 ? 3.13 : 3.55, false, CARS[k % 6]);
      Block(0.2, 0.2, 2.85, 1.85, 24, '#eceff1', { f: 1, dens: 1, band: true, mx: 0.02, wc: '#7fb2dd', wz: 4, wt: 9, plain: true, top: z => {
        gable(0.55, 0.85, 2.2, 0.55, z, 9, '#b3e5fc', '#b3e5fc', 'x');
        pyramid(1.25, 0.5, 1.0, 1.0, z, 16, '#81d4fa');
        for (const [a, b] of [[0.4, 0.4], [2.7, 0.4], [0.4, 1.65], [2.6, 1.7]]) box(a, b, 0.2, 0.15, z, 3, '#b0b4b8', null);
        for (const sd of 'SE') sign(0.2, 0.2, 2.85, 1.85, sd, 21.5, 'SHOPPING MALL', '#c62828', 8);
      } });
      Block(0.2, 2.05, 1.35, 0.85, 32, '#ffe0b2', { f: 3, dens: 3, wc: '#5d84ad', top: () => { for (const sd of 'SE') sign(0.2, 2.05, 1.35, 0.85, sd, 29, 'DEPARTMENT STORE', '#6d4c41', 4.5); } });
      Block(1.65, 2.05, 1.4, 0.55, 14, '#cfd8dc', { f: 1, dens: 1, band: true, wc: '#7fb2dd', mx: 0.02, plain: true, top: () => awning(1.65, 2.05, 1.4, 0.55, 'S', 10, '#c62828') });
      Block(3.15, 0.2, 0.7, 2.7, 14, '#9e9e9e', { f: 3, dens: 1, band: true, wc: '#424242', mx: 0.02, plain: true, top: z => { for (let k = 0; k < 6; k++) box(3.25 + (k % 2) * 0.3, 0.35 + Math.floor(k / 2) * 0.8, 0.11, 0.2, z, 3, CARS[k], null); } });
      for (let k = 0; k < 6; k++) Tree(0.3 + k * 0.6, 2.96, 0.6, k % 2 ? 3 : 0);
    } },
    arena: { extra: 70, draw: () => {
      for (const [x, y] of [[0.25, 0.25], [2.75, 0.25], [0.25, 2.75], [2.75, 2.75]]) Tree(x, y, 0.8, 0);
      Custom(0.3, 0.3, 2.4, 2.4, () => {
        const cx = 1.5, cy = 1.5, r = 54;
        cyl(cx, cy, 0, r, 8, '#eceff1');
        cyl(cx, cy, 8, r + 0.5, 12, '#4f8fc0');
        cylBands(cx, cy, 8, r + 0.5, 12, 3, 'rgba(255,255,255,0.35)');
        cyl(cx, cy, 20, r, 8, '#eceff1');
        cyl(cx, cy, 28, r + 2, 2.5, '#ef6c00');
        const [px, py] = PW(cx, cy, 30.5);
        g.fillStyle = '#b0bec5'; g.beginPath(); g.ellipse(px, py, r, r / 2, 0, 0, Math.PI * 2); g.fill();
        const gr = g.createRadialGradient(px - 14, py - 14, 4, px, py - 5, r); gr.addColorStop(0, '#fafafa'); gr.addColorStop(1, '#b0bec5');
        g.fillStyle = gr; g.beginPath(); g.ellipse(px, py - 5, r * 0.82, r * 0.41, 0, 0, Math.PI * 2); g.fill();
        const bx = px, by = py - 8;
        g.fillStyle = '#ef6c00'; g.beginPath(); g.ellipse(bx, by, 16, 8, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#3e2723'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(bx - 16, by); g.lineTo(bx + 16, by); g.moveTo(bx, by - 8); g.lineTo(bx, by + 8); g.stroke();
        g.beginPath(); g.ellipse(bx - 11, by, 6, 7.5, 0, -Math.PI / 2, Math.PI / 2); g.stroke(); g.beginPath(); g.ellipse(bx + 11, by, 6, 7.5, 0, Math.PI / 2, Math.PI * 1.5); g.stroke();
        const [sx, sy] = PW(cx, cy, 13); g.fillStyle = '#ffffff'; g.font = 'bold 7px sans-serif'; g.textAlign = 'center'; g.fillText('ARENA', sx, sy + r / 2 - 1); g.textAlign = 'start';
      }, 36);
    } },
    bigstadium: { extra: 92, draw: () => {
      Flat(1.1, 1.4, 2.8, 2.2, '#43a047');
      flats.push(() => {
        for (let k = 0; k < 7; k += 2) quadW([[1.1 + k * 0.4, 1.4, 0.35], [1.5 + k * 0.4, 1.4, 0.35], [1.5 + k * 0.4, 3.6, 0.35], [1.1 + k * 0.4, 3.6, 0.35]], '#4caf50');
        const L = (a, b, c, d) => line(PW(a, b, 0.5), PW(c, d, 0.5), 'rgba(255,255,255,0.9)', 0.8);
        L(1.25, 1.55, 3.75, 1.55); L(3.75, 1.55, 3.75, 3.45); L(3.75, 3.45, 1.25, 3.45); L(1.25, 3.45, 1.25, 1.55); L(2.5, 1.55, 2.5, 3.45);
        L(1.25, 2.1, 1.65, 2.1); L(1.65, 2.1, 1.65, 2.9); L(1.65, 2.9, 1.25, 2.9); L(3.75, 2.1, 3.35, 2.1); L(3.35, 2.1, 3.35, 2.9); L(3.35, 2.9, 3.75, 2.9);
        g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 0.8; g.beginPath();
        for (let k = 0; k <= 20; k++) { const a = k / 20 * Math.PI * 2, p = PW(2.5 + Math.cos(a) * 0.3, 2.5 + Math.sin(a) * 0.3, 0.5); k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
        g.stroke();
      });
      for (const gx of [1.2, 3.74]) Custom(gx, 2.35, 0.06, 0.3, () => { box(gx, 2.35, 0.06, 0.02, 0, 4, '#fafafa', null); box(gx, 2.63, 0.06, 0.02, 0, 4, '#fafafa', null); box(gx, 2.35, 0.06, 0.3, 4, 0.6, '#fafafa', null); }, 5);
      const C1 = '#90a4ae', S1 = '#1e88e5', S2 = '#e53935';
      Custom(1.1, 0.3, 2.8, 1.1, () => { stand(1.1, 0.3, 2.8, 1.1, 'N', 4, 32, C1, S1, S2); box(1.05, 0.25, 2.9, 0.5, 32, 2, '#eceff1'); }, 34);
      Custom(1.1, 3.6, 2.8, 1.1, () => { stand(1.1, 3.6, 2.8, 1.1, 'S', 4, 32, C1, S1, S2); box(1.05, 4.25, 2.9, 0.5, 32, 2, '#eceff1'); }, 34);
      Custom(0.3, 1.4, 0.8, 2.2, () => { stand(0.3, 1.4, 0.8, 2.2, 'W', 4, 26, C1, S2, S1); box(0.25, 1.35, 0.42, 2.3, 26, 2, '#eceff1'); }, 28);
      Custom(3.9, 1.4, 0.8, 2.2, () => { stand(3.9, 1.4, 0.8, 2.2, 'E', 4, 26, C1, S2, S1); box(4.33, 1.35, 0.42, 2.3, 26, 2, '#eceff1'); }, 28);
      for (const [x, y] of [[0.3, 0.3], [3.9, 0.3], [0.3, 3.6], [3.9, 3.6]]) Block(x, y, 0.8, 1.1, 22, '#78909c', { f: 2, dens: 3, wc: '#455a64', plain: true });
      for (const [x, y] of [[0.12, 0.12], [4.88, 0.12], [0.12, 4.88], [4.88, 4.88]]) Custom(x - 0.02, y - 0.02, 0.04, 0.04, () => { line(PW(x, y, 0), PW(x, y, 78), '#9e9e9e', 1.5); box(x - 0.1, y - 0.1, 0.2, 0.2, 78, 6, '#fff59d'); }, 84);
    } },
    // ----- more power plants -----
    gas: { extra: 90, draw: () => {
      for (const x of [0.35, 0.75]) Custom(x - 0.05, 0.2, 0.1, 0.1, () => { cyl(x, 0.25, 0, 4, 70, '#cfd8dc'); cyl(x, 0.25, 62, 4.1, 4, '#c62828'); }, 70);
      Block(0.15, 0.6, 1.1, 1.2, 20, '#b0bec5', { f: 2, dens: 4, wc: '#455a64', roof: 'gx', rh: 6, roofCol: '#78909c' });
      Sphere(1.6, 0.55, 11, '#eceff1'); Sphere(1.6, 1.35, 11, '#eceff1');
      Custom(1.3, 1.7, 0.6, 0.2, () => { for (let k = 0; k < 3; k++) box(1.3 + k * 0.2, 1.72, 0.12, 0.12, 0, 7, '#78909c', null); }, 7);
      return { chimneys: [[0.35, 0.25, 70], [0.75, 0.25, 70]] };
    } },
    hydro: { extra: 50, draw: () => {
      Custom(0.1, 0.1, 1.8, 0.4, () => {
        solid([[[[0.1, 0.1, 0], [1.9, 0.1, 0], [1.9, 0.5, 0], [0.1, 0.5, 0]], '#bdbdbd'], [[[0.1, 0.1, 30], [1.9, 0.1, 30], [1.9, 0.22, 30], [0.1, 0.22, 30]], '#d5d5d5'],
          [[[0.1, 0.22, 30], [1.9, 0.22, 30], [1.9, 0.5, 0], [0.1, 0.5, 0]], '#b0b0b0'], [[[0.1, 0.1, 0], [1.9, 0.1, 0], [1.9, 0.1, 30], [0.1, 0.1, 30]], '#bdbdbd'],
          [[[0.1, 0.1, 0], [0.1, 0.5, 0], [0.1, 0.22, 30], [0.1, 0.1, 30]], '#bdbdbd'], [[[1.9, 0.1, 0], [1.9, 0.5, 0], [1.9, 0.22, 30], [1.9, 0.1, 30]], '#bdbdbd']]);
        for (const x of [0.5, 0.95, 1.4]) quadW([[x, 0.22, 30.2], [x + 0.18, 0.22, 30.2], [x + 0.18, 0.5, 0.4], [x, 0.5, 0.4]], 'rgba(160,215,250,0.85)');
      }, 30);
      Block(0.3, 0.75, 1.0, 0.7, 14, '#eceff1', { f: 1, dens: 5, wc: '#455a64', top: () => { for (const sd of 'SE') sign(0.3, 0.75, 1.0, 0.7, sd, 12.5, 'HYDRO', '#1565c0', 5); } });
      Block(1.45, 0.85, 0.35, 0.35, 8, '#78909c', { plain: true });
      Custom(1.5, 1.4, 0.3, 0.3, () => { for (const [a, b2] of [[1.55, 1.45], [1.75, 1.45], [1.55, 1.65], [1.75, 1.65]]) line(PW(a, b2, 0), PW(1.65, 1.55, 30), '#9e9e9e', 0.8); }, 30);
    } },
    nuclear: { extra: 115, draw: () => {
      Custom(0.2, 0.2, 1.4, 1.4, () => coolTower(0.9, 0.9, 34, 95, '#e0e0e0'), 95);
      Custom(2.2, 0.2, 1.4, 1.4, () => coolTower(2.9, 0.9, 34, 95, '#e0e0e0'), 95);
      Custom(0.5, 2.3, 1.2, 1.2, () => { cyl(1.1, 2.9, 0, 30, 30, '#eceff1'); dome(1.1, 2.9, 30, 30, '#f5f5f5'); }, 60);
      Block(2.0, 2.3, 1.6, 1.0, 24, '#90a4ae', { f: 2, dens: 6, wc: '#37474f', roof: 'gx', rh: 6, roofCol: '#607d8b', top: () => { for (const sd of 'SE') sign(2.0, 2.3, 1.6, 1.0, sd, 22, 'NUCLEAR POWER', '#0d47a1', 5); } });
      Block(0.4, 3.55, 0.8, 0.3, 8, '#cfd8dc', { f: 1, dens: 4, plain: true });
      return { chimneys: [[0.9, 0.9, 95], [2.9, 0.9, 95]] };
    } },
    fusion: { extra: 100, draw: () => {
      Custom(0.3, 0.3, 2.2, 2.2, () => {
        cyl(1.4, 1.4, 0, 50, 14, '#cfd8dc');
        const [px, py] = PW(1.4, 1.4, 14);
        g.lineWidth = 11; g.strokeStyle = '#607d8b'; g.beginPath(); g.ellipse(px, py - 5, 38, 19, 0, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 4; g.strokeStyle = '#4dd0e1'; g.beginPath(); g.ellipse(px, py - 9, 38, 19, 0, 0, Math.PI * 2); g.stroke();
        for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; box(1.4 + Math.cos(a) * 0.62, 1.4 + Math.sin(a) * 0.62, 0.08, 0.08, 14, 9, '#37474f', null); }
        dome(1.4, 1.4, 14, 20, '#e1f5fe');
        lightPoly([[px - 38, py - 9], [px, py - 28], [px + 38, py - 9], [px, py + 10]], 'rgba(77,208,225,0.8)');
      }, 50);
      Block(2.65, 0.3, 1.05, 1.3, 30, '#eceff1', { f: 1, dens: 1, band: true, wc: '#4dd0e1', mx: 0.03, wz: 6, wt: 6, plain: true, top: () => { for (const sd of 'SE') sign(2.65, 0.3, 1.05, 1.3, sd, 28, 'FUSION', '#00838f', 6); } });
      Block(0.3, 2.8, 2.2, 0.9, 16, '#b0bec5', { f: 1, dens: 5, wc: '#37474f' });
      Custom(2.9, 2.9, 0.6, 0.6, () => { for (let k = 0; k < 3; k++) box(2.95 + k * 0.2, 3.0, 0.12, 0.4, 0, 10, '#78909c', null); }, 10);
    } },
    // ----- rewards (third set) -----
    bandstand: { extra: 40, draw: () => {
      Tree(0.15, 0.2, 0.8); Tree(0.85, 0.85, 0.8, 4);
      Custom(0.2, 0.2, 0.6, 0.6, () => {
        cyl(0.5, 0.5, 0, 20, 3, '#eceff1');
        for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, x = 0.5 + Math.cos(a) * 0.3, y = 0.5 + Math.sin(a) * 0.3; line(PW(x, y, 3), PW(x, y, 15), '#fafafa', 1.1); }
        const ring = ngon(0.5, 0.5, 0.36, 8), apex = [0.5, 0.5, 27], rc = SEASON === 3 ? '#eef2f4' : '#2e7d32';
        solid([[ring.map(p => [p[0], p[1], 15]), rc], ...ring.map((p, k) => [[[p[0], p[1], 15], [ring[(k + 1) % 8][0], ring[(k + 1) % 8][1], 15], apex], rc, 1])]);
      }, 27);
      for (let k = 0; k < 4; k++) Block(0.15 + k * 0.18, 0.88, 0.1, 0.06, 2, '#8d6e63', { plain: true });
    } },
    windmill: { extra: 72, draw: () => {
      Flat(0.08, 0.66, 0.3, 0.26, '#7a5a3a');
      Custom(0.25, 0.25, 0.5, 0.5, () => {
        const b = ngon(0.5, 0.5, 0.26, 10), t = ngon(0.5, 0.5, 0.17, 10);
        const faces = [[b.map(p => [p[0], p[1], 0]), '#d7ccc8'], [t.map(p => [p[0], p[1], 38]), '#d7ccc8']];
        for (let k = 0; k < 10; k++) faces.push([[[b[k][0], b[k][1], 0], [b[(k + 1) % 10][0], b[(k + 1) % 10][1], 0], [t[(k + 1) % 10][0], t[(k + 1) % 10][1], 38], [t[k][0], t[k][1], 38]], '#e8ddd0']);
        solid(faces);
        const cap = ngon(0.5, 0.5, 0.21, 10), apex = [0.5, 0.5, 52];
        solid([[cap.map(p => [p[0], p[1], 38]), '#5d4037'], ...cap.map((p, k) => [[[p[0], p[1], 38], [cap[(k + 1) % 10][0], cap[(k + 1) % 10][1], 38], apex], '#6d4c41', 1])]);
      }, 52);
      return { mill: [0.5, 0.78, 42] };
    } },
    arch: { extra: 64, draw: () => {
      const st = '#e6dcc6';
      Custom(0.12, 0.3, 0.76, 0.4, () => {
        box(0.12, 0.32, 0.24, 0.36, 0, 30, st); box(0.64, 0.32, 0.24, 0.36, 0, 30, st);
        box(0.12, 0.32, 0.76, 0.36, 30, 12, st);
        for (const sd of 'SENW') decal(0.12, 0.32, 0.76, 0.36, sd, 0.05, 0.95, 33, 36, '#cbbf9f');
        box(0.16, 0.35, 0.68, 0.3, 42, 5, '#d7ccb4');
        box(0.4, 0.42, 0.2, 0.16, 47, 4, '#6b7b5a'); box(0.46, 0.46, 0.08, 0.08, 51, 6, '#5b6b4a');
      }, 57);
      Tree(0.12, 0.85, 0.7, 1); Tree(0.88, 0.85, 0.7, 1);
    } },
    museum: { extra: 58, draw: () => {
      const wall = '#efe6d8';
      Block(0.2, 0.15, 1.6, 1.05, 24, wall, { f: 2, dens: 3, wc: '#5d6d7e', plain: true, top: z => { for (const sd of 'SE') sign(0.2, 0.15, 1.6, 1.05, sd, z - 2, 'SCIENCE MUSEUM', '#5d4037', 5); } });
      Custom(0.5, 1.2, 1.0, 0.32, () => {
        for (let k = 0; k < 6; k++) cyl(0.6 + k * 0.16, 1.44, 0, 1.6, 20, '#fafafa');
        box(0.5, 1.2, 1.0, 0.32, 20, 3, wall);
        gable(0.5, 1.2, 1.0, 0.32, 23, 8, wall, wall, 'y');
      }, 31);
      Custom(1.3, 1.65, 0.4, 0.2, () => {
        const c = '#7cb342';
        for (const [a, b] of [[1.38, 1.7], [1.38, 1.8], [1.6, 1.7], [1.6, 1.8]]) box(a, b, 0.04, 0.03, 0, 6, c, null);
        box(1.35, 1.7, 0.3, 0.13, 6, 7, c, null); box(1.62, 1.73, 0.06, 0.06, 13, 12, c, null); box(1.62, 1.71, 0.13, 0.09, 25, 4, c, null); box(1.12, 1.75, 0.24, 0.04, 8, 2.5, c, null);
      }, 29);
      Tree(0.2, 1.75, 0.8, 0);
    } },
    botanic: { extra: 56, draw: () => {
      flats.push(() => { for (let k = 0; k < 8; k++) { const x = 0.2 + (k % 4) * 0.36, y = 2.05 + Math.floor(k / 4) * 0.4; quadW([[x, y, 0.4], [x + 0.26, y, 0.4], [x + 0.26, y + 0.28, 0.4], [x, y + 0.28, 0.4]], SEASON === 3 ? '#e3eaec' : ['#f06292', '#ffd54f', '#ba68c8', '#ff8a65'][k % 4], 'rgba(60,40,20,0.5)'); } });
      pond(2.3, 2.35, 0.4, 0.3);
      Custom(0.2, 0.25, 1.7, 0.8, () => {
        box(0.2, 0.25, 1.7, 0.8, 0, 10, '#b3e5fc', 'rgba(255,255,255,0.6)');
        gable(0.2, 0.25, 1.7, 0.8, 10, 14, '#d4f1fb', '#b3e5fc', 'x');
        for (let k = 1; k < 8; k++) { line(PW(0.2 + k * 0.21, 1.05, 0), PW(0.2 + k * 0.21, 1.05, 10), 'rgba(255,255,255,0.8)', 0.5); line(PW(0.2 + k * 0.21, 1.05, 10), PW(0.2 + k * 0.21, 0.65, 24), 'rgba(255,255,255,0.7)', 0.5); }
      }, 24);
      Custom(2.0, 0.4, 0.8, 0.8, () => { cyl(2.4, 0.8, 0, 26, 10, '#b3e5fc'); dome(2.4, 0.8, 10, 26, '#c8ecfb'); const [px, py] = PW(2.4, 0.8, 10); g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 0.5; for (const k of [-0.6, 0, 0.6]) { g.beginPath(); g.ellipse(px, py, 26 * Math.abs(Math.cos(k + 0.9)), 24.7, 0, Math.PI, 0); g.stroke(); } }, 36);
      for (const [x, y, ty] of [[2.8, 1.5, 3], [1.75, 1.6, 4], [0.25, 1.65, 0], [2.85, 2.85, 1], [1.7, 2.8, 2]]) Tree(x, y, 0.85, ty);
    } },
    balloon: { extra: 54, draw: () => {
      flats.push(() => { line(PW(0.6, 0.6, 0.5), PW(1.4, 1.4, 0.5), 'rgba(255,255,255,0.8)', 1.2); line(PW(1.4, 0.6, 0.5), PW(0.6, 1.4, 0.5), 'rgba(255,255,255,0.8)', 1.2); });
      Block(0.15, 1.5, 0.45, 0.35, 8, '#ffcc80', { roof: 'gx', rh: 5, roofCol: '#8d6e63', door: 'E', plain: true });
      Custom(1.2, 0.6, 0.5, 0.5, () => {
        box(1.4, 0.8, 0.1, 0.1, 0, 4, '#8d6e63', null);
        const [px, py] = PW(1.45, 0.85, 30), [bx, by] = PW(1.45, 0.85, 4);
        g.strokeStyle = '#5d4037'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(bx - 2, by - 1); g.lineTo(px - 9, py + 12); g.moveTo(bx + 2, by - 1); g.lineTo(px + 9, py + 12); g.stroke();
        for (let s = 0; s < 4; s++) { g.fillStyle = s % 2 ? '#fdd835' : '#e53935'; g.beginPath(); g.ellipse(px, py, 15 - s * 3.7, 18, 0, 0, Math.PI * 2); g.fill(); }
      }, 50);
      Truck(0.2, 0.2, true, '#1e88e5');
      Tree(1.8, 1.8, 0.8, 0);
    } },
    aquarium: { extra: 52, draw: () => {
      Block(0.15, 0.2, 1.5, 1.2, 18, '#0277bd', { f: 1, dens: 1, band: true, wc: '#4fc3f7', mx: 0.03, wz: 3, wt: 4, plain: true, top: z => {
        for (let k = 0; k < 5; k++) gable(0.15 + k * 0.3, 0.2, 0.3, 1.2, z, 6 + (k % 2) * 5, '#e1f5fe', '#e1f5fe', 'y');
        for (const sd of 'SE') sign(0.15, 0.2, 1.5, 1.2, sd, 16.5, 'AQUARIUM', '#ffffff', 5);
      } });
      Custom(1.72, 1.55, 0.12, 0.12, () => {
        line(PW(1.78, 1.6, 0), PW(1.78, 1.6, 10), '#90a4ae', 1);
        const p = PW(1.78, 1.6, 14);
        g.fillStyle = '#ff7043'; g.beginPath(); g.ellipse(p[0], p[1], 6, 3.5, 0, 0, Math.PI * 2); g.fill();
        fillPts([[p[0] + 5, p[1]], [p[0] + 10, p[1] - 4], [p[0] + 10, p[1] + 4]], '#ff7043');
        circle(p[0] - 3, p[1] - 0.8, 0.8, '#212121');
      }, 18);
      Tree(1.8, 0.3, 0.8, 3); Tree(0.2, 1.75, 0.8, 0);
    } },
    racetrack: { extra: 40, draw: () => {
      const cx = 2, cy = 1.95, rx = 1.6, ry = 1.15;
      const ell = (a, b) => { const p = []; for (let k = 0; k < 44; k++) { const t = k / 44 * Math.PI * 2; p.push(PW(cx + Math.cos(t) * a, cy + Math.sin(t) * b, 0.4)); } return p; };
      flats.push(() => {
        fillPts(ell(rx + 0.18, ry + 0.18), '#e53935'); fillPts(ell(rx + 0.15, ry + 0.15), '#55595e');
        fillPts(ell(rx - 0.15, ry - 0.15), '#fafafa'); fillPts(ell(rx - 0.18, ry - 0.18), SEASON === 3 ? '#e3eaec' : '#6aa84f');
        line(PW(cx, cy + ry - 0.15, 0.5), PW(cx, cy + ry + 0.15, 0.5), '#ffffff', 1.6);
      });
      Block(0.8, 3.4, 2.4, 0.45, 14, '#eceff1', { f: 1, dens: 6, wc: '#1565c0', plain: true, top: z => box(0.75, 3.35, 2.5, 0.55, z, 1.5, '#e53935') });
      Block(1.2, 0.12, 1.6, 0.3, 9, '#cfd8dc', { f: 1, dens: 6, plain: true, top: () => sign(1.2, 0.12, 1.6, 0.3, 'S', 8, 'PIT LANE', '#e53935', 5) });
      for (const [x, y] of [[0.25, 0.25], [3.75, 0.25], [0.25, 3.7], [3.75, 3.7]]) Tree(x, y, 0.8, 1);
      Custom(cx - 0.05, cy - 0.05, 0.1, 0.1, () => { line(PW(cx, cy, 0), PW(cx, cy, 30), '#9e9e9e', 1); const p = PW(cx, cy, 30); for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) { g.fillStyle = (a + b) % 2 ? '#212121' : '#fafafa'; g.fillRect(p[0] + a * 2.5, p[1] + b * 2.5, 2.5, 2.5); } }, 30);
      return { race: [cx, cy, rx, ry] };
    } },
    concert: { extra: 58, draw: () => {
      Block(0.2, 0.3, 1.6, 1.3, 16, '#90a4ae', { f: 1, dens: 1, band: true, wc: '#b3e5fc', mx: 0.02, wz: 1, wt: 3, plain: true, top: () => { for (const sd of 'SE') sign(0.2, 0.3, 1.6, 1.3, sd, 14, 'CONCERT HALL', '#263238', 5); } });
      Custom(0.15, 0.25, 0.55, 1.4, () => shellX(0.15, 0.55, 0.25, 1.65, 16, 18, true), 34);
      Custom(0.7, 0.25, 0.55, 1.4, () => shellX(0.7, 0.55, 0.25, 1.65, 16, 28, false), 44);
      Custom(1.25, 0.25, 0.6, 1.4, () => shellX(1.25, 0.6, 0.25, 1.65, 16, 22, true), 38);
      Tree(0.15, 1.85, 0.7, 2); Tree(1.85, 1.85, 0.7, 2);
    } },
    grandstation: { extra: 80, draw: () => {
      Custom(0.2, 0.2, 2.6, 1.6, () => {
        box(0.2, 0.2, 2.6, 1.6, 0, 14, '#a1887f');
        gable(0.2, 0.2, 2.6, 1.6, 14, 20, '#9fd3f0', '#a1887f', 'x');
        for (let k = 1; k < 10; k++) line(PW(0.2 + k * 0.26, 1.8, 14), PW(0.2 + k * 0.26, 1.0, 34), 'rgba(55,71,79,0.8)', 0.6);
      }, 34);
      Block(0.3, 1.85, 2.4, 0.9, 26, '#c8a27a', { f: 3, dens: 4, wc: '#4e6d8c', roof: 'hip', rh: 8, roofCol: '#5d4037', door: 'S', top: () => { for (const sd of 'SE') sign(0.3, 1.85, 2.4, 0.9, sd, 23, 'CENTRAL STATION', '#ffffff', 6); } });
      Block(1.3, 2.0, 0.45, 0.45, 50, '#c8a27a', { roof: 'pyr', rh: 14, roofCol: '#2e7d32', f: 6, dens: 2, top: () => { for (const sd of 'SE') decal(1.3, 2.0, 0.45, 0.45, sd, 0.25, 0.75, 40, 46, '#fafafa'); } });
    } },
    ecotower: { extra: 180, draw: () => {
      Custom(0.15, 0.15, 0.7, 0.7, () => {
        for (let k = 0; k < 8; k++) {
          const z = k * 19, o = k % 2 ? 0.27 : 0.23;
          bldg(o, o, 1 - 2 * o, 1 - 2 * o, z, 16, '#dfe6e9', { f: 2, dens: 3, wc: '#3f7f7a', plain: true });
          box(0.18, 0.18, 0.64, 0.64, z + 16, 2.5, '#8d6e63', null, SEASON === 3 ? '#e3eaec' : '#7cb342');
          for (let j = 0; j < 4; j++) box(0.2 + (j % 2) * 0.5, 0.2 + Math.floor(j / 2) * 0.5, 0.1, 0.1, z + 18.5, 3, SEASON === 2 ? '#c0782b' : '#558b2f', null);
        }
        box(0.45, 0.45, 0.1, 0.1, 152, 10, '#eceff1');
      }, 165);
    } },
    waterpark: { extra: 62, draw: () => {
      flats.push(() => {
        quadW([[0.3, 1.6, 0.4], [1.6, 1.6, 0.4], [1.6, 2.7, 0.4], [0.3, 2.7, 0.4]], '#4fc3f7', '#e0f7fa');
        quadW([[1.8, 0.3, 0.4], [2.7, 0.3, 0.4], [2.7, 1.2, 0.4], [1.8, 1.2, 0.4]], '#29b6f6', '#e0f7fa');
        const p = []; for (let k = 0; k < 30; k++) { const a = k / 30 * Math.PI * 2; p.push(PW(2.3 + Math.cos(a) * 0.45, 2.1 + Math.sin(a) * 0.3 + Math.sin(a * 2) * 0.08, 0.4)); }
        fillPts(p, '#4dd0e1', '#e0f7fa');
        for (let k = 0; k < 4; k++) line(PW(0.4, 1.75 + k * 0.25, 0.5), PW(1.5, 1.75 + k * 0.25, 0.5), 'rgba(255,255,255,0.55)', 0.6);
      });
      Custom(0.3, 0.3, 0.4, 0.4, () => {
        box(0.35, 0.35, 0.3, 0.3, 0, 40, '#ff7043');
        box(0.32, 0.32, 0.36, 0.36, 40, 2, '#fafafa');
        for (const [col, tx, ty, cx, cy] of [['#fdd835', 1.0, 2.2, 1.4, 0.4], ['#43a047', 1.4, 1.9, 0.1, 1.5], ['#1e88e5', 2.1, 0.8, 1.2, 1.1]]) {
          const a = PW(0.5, 0.5, 38), c = PW(cx, cy, 26), b = PW(tx, ty, 2);
          for (const [cc, wd] of [[U.shade(col, 0.7), 4.2], [col, 2.8]]) { g.strokeStyle = cc; g.lineWidth = wd; g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo(c[0], c[1], b[0], b[1]); g.stroke(); }
        }
      }, 42);
      for (const [x, y, c] of [[1.9, 1.5, '#e53935'], [2.6, 1.55, '#fdd835'], [0.4, 2.85, '#1e88e5'], [1.3, 2.85, '#43a047']]) Custom(x - 0.03, y - 0.03, 0.06, 0.06, () => { line(PW(x, y, 0), PW(x, y, 9), '#9e9e9e', 0.8); const p = PW(x, y, 9); g.fillStyle = c; g.beginPath(); g.ellipse(p[0], p[1], 6, 2.8, 0, 0, Math.PI * 2); g.fill(); }, 9);
      Block(2.2, 2.55, 0.65, 0.35, 10, '#fafafa', { roof: 'gx', rh: 5, roofCol: '#1e88e5', door: 'W', plain: true, top: () => sign(2.2, 2.55, 0.65, 0.35, 'S', 9, 'WATER PARK', '#1e88e5', 4) });
      Tree(2.85, 1.45, 0.8, 3); Tree(0.15, 1.3, 0.8, 3);
    } },
    amusement: { extra: 96, draw: () => {
      Flat(0.1, 1.85, 3.8, 0.3, '#d7ccc8'); Flat(1.85, 0.1, 0.3, 3.8, '#d7ccc8');
      const pts = [];
      for (let k = 0; k < 48; k++) { const a = k / 48 * Math.PI * 2; pts.push([0.95 + Math.cos(a) * 0.72, 0.95 + Math.sin(a) * 0.62 + Math.sin(a * 2) * 0.1, 12 + 32 * Math.max(0, Math.sin(a * 2 + 0.5)) + 6 * Math.sin(a * 3)]); }
      Custom(0.2, 0.2, 1.5, 1.5, () => {
        for (let k = 0; k < pts.length; k += 3) line(PW(pts[k][0], pts[k][1], 0), PW(pts[k][0], pts[k][1], pts[k][2]), '#b0bec5', 0.8);
        for (const [col, wd] of [['#b71c1c', 2.6], ['#ef5350', 1]]) { g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); pts.forEach((p, k) => { const q = PW(p[0], p[1], p[2]); k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); g.stroke(); }
      }, 50);
      Custom(2.6, 0.6, 0.7, 0.7, () => {
        cyl(2.95, 0.95, 0, 22, 3, '#fafafa'); cyl(2.95, 0.95, 3, 18, 10, '#ffcc80');
        for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, p = PW(2.95 + Math.cos(a) * 0.25, 0.95 + Math.sin(a) * 0.25, 4); g.fillStyle = ACCENT[k & 3]; g.fillRect(p[0] - 1.5, p[1] - 3, 3, 3); }
        cone(2.95, 0.95, 13, 24, 14, '#e53935', '#fafafa');
      }, 27);
      Block(0.45, 2.55, 1.0, 0.9, 22, '#f8bbd0', { f: 2, dens: 2, wc: '#7b1fa2', plain: true });
      for (const [x, y] of [[0.45, 2.55], [1.45, 2.55], [0.45, 3.45], [1.45, 3.45]]) Custom(x - 0.1, y - 0.1, 0.2, 0.2, () => { cyl(x, y, 0, 6, 32, '#f48fb1'); cone(x, y, 32, 7.5, 14, '#7b1fa2', '#9c27b0'); }, 46);
      Custom(3.2, 2.6, 0.2, 0.2, () => { box(3.25, 2.65, 0.1, 0.1, 0, 90, '#eceff1'); box(3.18, 2.58, 0.24, 0.24, 52, 5, '#e53935'); box(3.22, 2.62, 0.16, 0.16, 90, 4, '#fdd835'); }, 94);
      for (const [x, y] of [[2.5, 2.5], [3.7, 3.7], [2.6, 3.6], [3.6, 0.3]]) Tree(x, y, 0.85, 0);
      return { coaster: pts };
    } },
    palace: { extra: 72, draw: () => {
      const wall = '#f3e5c0';
      flats.push(() => {
        for (const [x, y, w, d] of [[0.9, 1.75, 0.45, 1.05], [1.65, 1.75, 0.45, 1.05]]) quadW([[x, y, 0.4], [x + w, y, 0.4], [x + w, y + d, 0.4], [x, y + d, 0.4]], SEASON === 3 ? '#dfe6e8' : '#2e7d32', 'rgba(0,0,0,0.25)');
        quadW([[1.38, 1.1, 0.4], [1.62, 1.1, 0.4], [1.62, 2.95, 0.4], [1.38, 2.95, 0.4]], '#e8dcc0');
      });
      Block(0.2, 0.2, 2.6, 0.75, 22, wall, { f: 2, dens: 6, wc: '#5d6d7e', roof: 'hip', rh: 10, roofCol: '#607d8b', plain: true });
      Block(0.2, 0.95, 0.6, 1.2, 20, wall, { f: 2, dens: 5, wc: '#5d6d7e', roof: 'hip', rh: 9, roofCol: '#607d8b', plain: true });
      Block(2.2, 0.95, 0.6, 1.2, 20, wall, { f: 2, dens: 5, wc: '#5d6d7e', roof: 'hip', rh: 9, roofCol: '#607d8b', plain: true });
      Block(1.15, 0.7, 0.7, 0.5, 26, wall, { f: 2, dens: 3, wc: '#5d6d7e', door: 'S', plain: true, top: z => { cyl(1.5, 0.95, z, 13, 6, wall); dome(1.5, 0.95, z + 6, 13, '#d4af37'); const t = PW(1.5, 0.95, z + 19); line(t, [t[0], t[1] - 9], '#d4af37', 1.2); } });
      Custom(1.4, 2.25, 0.2, 0.2, () => { cyl(1.5, 2.35, 0, 9, 3, '#cfd8dc'); const [px, py] = PW(1.5, 2.35, 3); g.fillStyle = '#4fc3f7'; g.beginPath(); g.ellipse(px, py, 7.5, 3.7, 0, 0, Math.PI * 2); g.fill(); line([px, py], [px, py - 9], 'rgba(200,235,255,0.9)', 1); }, 10);
      for (const [x, y] of [[0.3, 2.6], [2.7, 2.6], [0.3, 2.9], [2.7, 2.9]]) Tree(x, y, 0.8, 1);
    } },
    glasspyramid: { extra: 70, draw: () => {
      for (const [x, y] of [[0.12, 0.12], [1.5, 1.5]]) Flat(x, y, 0.38, 0.38, '#4fc3f7', 0.4, '#fafafa');
      Custom(0.45, 0.45, 1.1, 1.1, () => {
        pyramid(0.45, 0.45, 1.1, 1.1, 0, 54, '#9ad3f0');
        const apex = [1.0, 1.0, 54];
        for (const sd of 'SENW') {
          if (!sideView(sd)) continue;
          for (let k = 1; k < 6; k++) { const p = sidePt(0.45, 0.45, 1.1, 1.1, sd, k / 6, 0); line(PW(p[0], p[1], 0), PW(...apex), 'rgba(255,255,255,0.55)', 0.5); }
          for (let k = 1; k < 5; k++) { const f = k / 5, a = sidePt(0.45, 0.45, 1.1, 1.1, sd, 0, 0), b = sidePt(0.45, 0.45, 1.1, 1.1, sd, 1, 0); const L2 = q => [q[0] + (apex[0] - q[0]) * f, q[1] + (apex[1] - q[1]) * f, apex[2] * f]; line(PW(...L2(a)), PW(...L2(b)), 'rgba(255,255,255,0.45)', 0.5); }
        }
      }, 54);
      Custom(1.5, 0.15, 0.35, 0.35, () => pyramid(1.5, 0.15, 0.35, 0.35, 0, 15, '#9ad3f0'), 15);
      Custom(0.15, 1.5, 0.35, 0.35, () => pyramid(0.15, 1.5, 0.35, 0.35, 0, 15, '#9ad3f0'), 15);
    } },
    skytower: { extra: 290, draw: () => {
      Custom(0.25, 0.25, 0.5, 0.5, () => {
        cyl(0.5, 0.5, 0, 15, 10, '#b0bec5');
        cyl(0.5, 0.5, 10, 7, 162, '#eceff1');
        cylBands(0.5, 0.5, 10, 7, 162, 12, 'rgba(120,144,156,0.45)');
        cyl(0.5, 0.5, 172, 20, 5, '#90a4ae');
        cyl(0.5, 0.5, 177, 22, 12, '#4fc3f7');
        cylBands(0.5, 0.5, 177, 22, 12, 3, 'rgba(255,255,255,0.4)');
        cyl(0.5, 0.5, 189, 18, 5, '#eceff1');
        const a = PW(0.5, 0.5, 194), b = PW(0.5, 0.5, 276);
        line(a, b, '#cfd8dc', 2); line([b[0], b[1] + 18], b, '#e53935', 1); circle(b[0], b[1], 1.4, '#ff1744');
        const [px, py] = PW(0.5, 0.5, 183); lightPoly([[px - 22, py - 5], [px + 22, py - 5], [px + 22, py + 5], [px - 22, py + 5]], '#ffd37a');
      }, 276);
    } },
  });
  function sailboatTiny(x, y) {
    Custom(x - 0.05, y - 0.05, 0.1, 0.1, () => { box(x - 0.06, y - 0.02, 0.12, 0.04, 0, 2, '#fafafa'); const a = PW(x, y, 2), b = PW(x, y, 12); line(a, b, '#5d4037', 0.6); fillPts([b, PW(x, y, 3), [a[0] + 5, a[1] - 3]], '#fff'); });
  }

  // ---------- new ground tiles ----------
  function waterShore(v, land) {
    if (!land) return water(v);
    return make('ws' + v + '_' + land, 1, 0, () => {
      ROT = 0; NN = 1;
      const pts = [PV(0, 0), PV(1, 0), PV(1, 1), PV(0, 1)];
      pts[0][1] -= 0.8; pts[1][0] += 1.6; pts[2][1] += 0.8; pts[3][0] -= 1.6;
      fillPts(pts, WATER);
      const sh = 'rgba(150,210,235,0.55)', t = 0.18;
      if (land & 1) rectS(0, 0, 1, t, sh);
      if (land & 2) rectS(1 - t, 0, t, 1, sh);
      if (land & 4) rectS(0, 1 - t, 1, t, sh);
      if (land & 8) rectS(0, 0, t, 1, sh);
      const r2 = U.mulberry32(77 + v);
      g.strokeStyle = 'rgba(255,255,255,0.32)'; g.lineWidth = 0.8;
      for (let k = 0; k < 4; k++) {
        const [px, py] = PV(0.2 + r2() * 0.6, 0.2 + r2() * 0.6), l = 2 + r2() * 2.5;
        g.beginPath(); g.moveTo(px - l, py); g.quadraticCurveTo(px, py - 1.5, px + l, py); g.stroke();
      }
    });
  }
  function motorway(mask, code = 0) {
    return makeGround(`mw${mask}`, code, 6, () => {
      groundFill(GR(2)); slopeShade();
      const vAxis = (mask & 5) !== 0, uAxis = (mask & 10) !== 0, junction = vAxis && uAxis, along = !uAxis || (vAxis && !junction);
      const R2 = (a, b, w, d, col, z = 0) => (along ? rectS(a, b, w, d, col, null, z) : rectS(b, a, d, w, col, null, z));
      const L2 = (a0, b0, a1, b1, col, wd, z = 0) => (along ? lineS([a0, b0], [a1, b1], col, wd, z) : lineS([b0, a0], [b1, a1], col, wd, z));
      if (junction) { rectS(0.03, 0.03, 0.94, 0.94, '#4a4f55'); return; }
      R2(0.03, 0, 0.94, 1, '#4a4f55');
      R2(0.45, 0, 0.1, 1, '#5d8f3a');
      g.setLineDash([3, 3]);
      for (const o of [0.18, 0.31, 0.69, 0.82]) L2(o, 0, o, 1, 'rgba(255,255,255,0.8)', 0.6);
      g.setLineDash([]);
      for (const o of [0.06, 0.94]) L2(o, 0, o, 1, '#f5f5f5', 0.7);
      for (const o of [0.445, 0.555]) { L2(o, 0, o, 1, '#cfd8dc', 1.1, 2.5); }
      // noise barrier walls
      for (const o of [0.025, 0.975]) {
        const pts = along ? [[o, 0], [o, 1]] : [[0, o], [1, o]];
        fillPts([PS(...pts[0]), PS(...pts[1]), PS(pts[1][0], pts[1][1], 6), PS(pts[0][0], pts[0][1], 6)], 'rgba(176,190,197,0.85)', 'rgba(0,0,0,0.25)');
      }
    });
  }
  function portGround(water, code = 0) {
    return makeGround(`pg${water}`, code, 0, () => {
      groundFill('#a3a8ad'); slopeShade();
      for (let k = 1; k < 4; k++) { lineS([k / 4, 0], [k / 4, 1], 'rgba(0,0,0,0.08)', 0.5); lineS([0, k / 4], [1, k / 4], 'rgba(0,0,0,0.08)', 0.5); }
      const t = 0.1;
      if (water & 1) { rectS(0, 0, 1, t, '#78909c'); lineS([0, t], [1, t], '#fbc02d', 0.8); }
      if (water & 2) { rectS(1 - t, 0, t, 1, '#78909c'); lineS([1 - t, 0], [1 - t, 1], '#fbc02d', 0.8); }
      if (water & 4) { rectS(0, 1 - t, 1, t, '#78909c'); lineS([0, 1 - t], [1, 1 - t], '#fbc02d', 0.8); }
      if (water & 8) { rectS(0, 0, t, 1, '#78909c'); lineS([t, 0], [t, 1], '#fbc02d', 0.8); }
    });
  }
  // airport ground: role rw / tw / ap / b, alongV = runway runs along the view v axis, ends = runway ends (1 = low end, 2 = high end)
  function airGround(role, L, alongV, ends, code = 0) {
    return makeGround(`ag_${role}_${L > 1 ? 2 : 1}_${alongV ? 1 : 0}_${ends}`, code, 0, () => {
      const paved = L > 1;
      const R2 = (a, b, w, d, col) => (alongV ? rectS(a, b, w, d, col) : rectS(b, a, d, w, col));
      const L2 = (a0, b0, a1, b1, col, wd) => (alongV ? lineS([a0, b0], [a1, b1], col, wd) : lineS([b0, a0], [b1, a1], col, wd));
      groundFill(role === 'ap' && paved ? '#a7abaf' : (role === 'b' || role === 'tower') && paved ? '#b0b4b8' : SEASON === 3 ? '#e3eaec' : '#6aa84f');
      if (role === 'rw') {
        R2(0.12, 0, 0.76, 1, paved ? '#4a4f55' : '#8bc34a');
        if (paved) {
          g.setLineDash([4, 4]); L2(0.5, 0, 0.5, 1, '#fafafa', 0.9); g.setLineDash([]);
          L2(0.16, 0, 0.16, 1, '#fafafa', 0.6); L2(0.84, 0, 0.84, 1, '#fafafa', 0.6);
          for (const [bit, b0] of [[1, 0.05], [2, 0.75]]) if (ends & bit) for (let k = 0; k < 6; k++) R2(0.2 + k * 0.105, b0, 0.06, 0.2, '#fafafa');
        }
        for (let k = 0; k < 4; k++) { const [px, py] = alongV ? PS(0.1, k / 4 + 0.12) : PS(k / 4 + 0.12, 0.1); circle(px, py, 0.9, '#fff59d'); const [qx, qy] = alongV ? PS(0.9, k / 4 + 0.12) : PS(k / 4 + 0.12, 0.9); circle(qx, qy, 0.9, '#fff59d'); }
      } else if (role === 'tw') {
        R2(0.32, 0, 0.36, 1, paved ? '#5a5f66' : '#7cb342');
        if (paved) L2(0.5, 0, 0.5, 1, '#fbc02d', 0.7);
      } else if (role === 'ap' && paved) {
        L2(0.5, 0.1, 0.5, 0.9, '#fbc02d', 0.6);
      }
      slopeShade();
    });
  }

  function building(key, rot = 0) {
    const def = BLD_BY_KEY[key];
    return make('B' + key, def.size, BD[key].extra, () => BD[key].draw(), rot);
  }
  // plane drawing used by the renderer (world coordinates already projected)
  function drawPlane(ctx, P, s) {
    const prev = g; g = ctx;
    planeShape((a, b, z) => P(a * s, b * s, z * s));
    g = prev;
  }
  // a small jet: P(along, across, up) gives screen points
  function planeShape(P) {
    fillPts([P(0.12, 0, 1), P(-0.02, -0.3, 0), P(-0.1, -0.3, 0), P(-0.04, 0, 1), P(-0.1, 0.3, 0), P(-0.02, 0.3, 0)], '#e3e6ea', 'rgba(0,0,0,0.25)');
    line(P(-0.3, 0, 1.5), P(0.3, 0, 1.5), '#fafafa', 3.4);
    fillPts([P(-0.3, 0, 1.5), P(-0.22, 0, 1.5), P(-0.3, 0, 8)], '#1e5bb8');
    line(P(-0.28, -0.1, 1.5), P(-0.28, 0.1, 1.5), '#e0e0e0', 1.6);
    const n = P(0.31, 0, 1.5); circle(n[0], n[1], 1.2, '#90a4ae');
  }

  // ---------- ground tiles (drawn in view space; code = slope of the four corners) ----------
  let SC = [0, 0, 0, 0]; // corner heights of the tile being drawn: top, right, bottom, left
  const surf = (u, v) => HZ * (SC[0] * (1 - u) * (1 - v) + SC[1] * u * (1 - v) + SC[2] * u * v + SC[3] * (1 - u) * v);
  const PS = (u, v, z = 0) => PV(u, v, surf(u, v) + z);
  function decode(code) { return [code % 3, ((code / 3) | 0) % 3, ((code / 9) | 0) % 3, ((code / 27) | 0) % 3]; }
  function makeGround(key, code, extra, fn) {
    return make(key + '#' + code, 1, Math.max(...decode(code)) * HZ + extra, () => { SC = decode(code); ROT = 0; NN = 1; fn(); SC = [0, 0, 0, 0]; });
  }
  function groundFill(fill, e = 0.8) {
    const pts = [PS(0, 0), PS(1, 0), PS(1, 1), PS(0, 1)];
    pts[0][1] -= e; pts[1][0] += e * 2; pts[2][1] += e; pts[3][0] -= e * 2;
    fillPts(pts, fill);
  }
  function rectS(u, v, w, d, fill, stroke, z = 0) {
    fillPts([PS(u, v, z), PS(u + w, v, z), PS(u + w, v + d, z), PS(u, v + d, z)], fill, stroke);
  }
  function lineS(a, b, col, w, z = 0) { line(PS(a[0], a[1], z), PS(b[0], b[1], z), col, w); }
  // darker or lighter triangles on slopes
  function slopeShade() {
    if (!SC[0] && !SC[1] && !SC[2] && !SC[3]) return;
    const tris = SC[1] === SC[3] ? [[[0, 0], [1, 0], [0, 1]], [[1, 0], [1, 1], [0, 1]]] : [[[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 1], [0, 1]]];
    for (const t of tris) {
      const p = t.map(([u, v]) => [u, v, surf(u, v) / 32]);
      const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2];
      const bx = p[2][0] - p[0][0], by = p[2][1] - p[0][1], bz = p[2][2] - p[0][2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const s = shadeN(nx, ny, nz) - 0.99;
      if (Math.abs(s) < 0.01) continue;
      fillPts(t.map(([u, v]) => PS(u, v)), s < 0 ? `rgba(0,0,0,${Math.min(0.5, -s * 1.7)})` : `rgba(255,255,220,${Math.min(0.35, s * 2.2)})`);
    }
  }
  const GRASS = ['#5f9e3c', '#62a23f', '#5b9939', '#66a443'];
  const SEASON_GRASS = [['#67ad41', '#6bb145', '#63a83e', '#70b549'], GRASS, ['#7d9a42', '#84a046', '#78943d', '#88a449'], ['#e4ebee', '#dde5e9', '#e8eef0', '#e0e8eb']];
  const GR = i => SEASON_GRASS[SEASON][i & 3];
  const WATER = '#3d7fc4';
  const mixHex = (a, b, t) => { const p = U.rgb(a), q = U.rgb(b); return `rgb(${Math.round(p[0] + (q[0] - p[0]) * t)},${Math.round(p[1] + (q[1] - p[1]) * t)},${Math.round(p[2] + (q[2] - p[2]) * t)})`; };
  // band: 0 meadow, 1 hills, 2 high hills, 3 rocks, 4 snow
  function grassCol(v, band) {
    const base = GR(v);
    if (band === 0) return base;
    if (band === 1) return SEASON === 3 ? base : U.shade(base, 0.9);
    if (band === 2) return SEASON === 3 ? '#e9eef0' : mixHex(base, '#8b8a5a', 0.45);
    if (band === 3) return SEASON === 3 ? '#f1f4f6' : '#8f8b80';
    return '#f1f4f6';
  }
  function grass(v, shore, code = 0, band = 0) {
    return makeGround(`g${v}_${shore}_${band}`, code, 0, () => {
      groundFill(grassCol(v, band));
      for (let k = 0; k < 16; k++) {
        const [px, py] = PS(0.08 + rnd() * 0.84, 0.08 + rnd() * 0.84);
        g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,200,0.18)' : 'rgba(0,40,0,0.18)';
        g.fillRect(px - 1, py - 0.5, 2, 1);
      }
      g.strokeStyle = SEASON === 3 ? 'rgba(120,140,150,0.25)' : 'rgba(30,70,20,0.35)'; g.lineWidth = 0.4; g.beginPath();
      for (let k = 0; k < 14; k++) { const [px, py] = PS(0.1 + rnd() * 0.8, 0.1 + rnd() * 0.8); g.moveTo(px - 0.8, py); g.lineTo(px - 0.3, py - 1.6); g.moveTo(px, py); g.lineTo(px + 0.1, py - 2); g.moveTo(px + 0.8, py); g.lineTo(px + 0.5, py - 1.5); }
      g.stroke();
      if (band >= 2 && band < 4) for (let k = 0; k < 6; k++) { const x0 = 0.1 + rnd() * 0.75, y0 = 0.1 + rnd() * 0.75, sz = 0.04 + rnd() * 0.06; rectS(x0, y0, sz, sz, rnd() < 0.5 ? '#9e9e9e' : '#7d7a72', null, 0.6); }
      if (band === 3 && SEASON !== 3) for (let k = 0; k < 3; k++) rectS(0.2 + rnd() * 0.5, 0.2 + rnd() * 0.5, 0.15, 0.1, '#f5f7f8');
      if (v === 1 && band === 0 && SEASON !== 3) for (let k = 0; k < 10; k++) { const [px, py] = PS(0.1 + rnd() * 0.8, 0.1 + rnd() * 0.8); g.fillStyle = ['#fff59d', '#f48fb1', '#ffffff', '#ce93d8'][(rnd() * 4) | 0]; g.fillRect(px - 0.6, py - 0.6, 1.2, 1.2); }
      if (shore) {
        const s = '#d9c78f', t = 0.16;
        if (shore & 1) rectS(0, 0, 1, t, s);
        if (shore & 2) rectS(1 - t, 0, t, 1, s);
        if (shore & 4) rectS(0, 1 - t, 1, t, s);
        if (shore & 8) rectS(0, 0, t, 1, s);
      }
      slopeShade();
    });
  }
  function water(v) {
    return make('w' + v, 1, 0, () => {
      ROT = 0; NN = 1;
      const pts = [PV(0, 0), PV(1, 0), PV(1, 1), PV(0, 1)];
      pts[0][1] -= 0.8; pts[1][0] += 1.6; pts[2][1] += 0.8; pts[3][0] -= 1.6;
      fillPts(pts, WATER);
      const r2 = U.mulberry32(77 + v);
      g.strokeStyle = 'rgba(255,255,255,0.32)'; g.lineWidth = 0.8;
      for (let k = 0; k < 5; k++) {
        const [px, py] = PV(0.15 + r2() * 0.7, 0.15 + r2() * 0.7);
        const l = 2 + r2() * 2.5;
        g.beginPath(); g.moveTo(px - l, py); g.quadraticCurveTo(px, py - 1.5, px + l, py); g.stroke();
      }
    });
  }
  // water colored by depth: q = depth level (0..4) of the four corners (top, right, bottom, left)
  const WDEPTH = ['#73cfd6', '#4fb2cc', '#3794c1', '#2c78b0', '#235e97'];
  function waterTile(q, land) {
    return make(`wt${q[0]}${q[1]}${q[2]}${q[3]}_${land}`, 1, 0, () => {
      ROT = 0; NN = 1;
      const pts = [PV(0, 0), PV(1, 0), PV(1, 1), PV(0, 1)];
      pts[0][1] -= 0.8; pts[1][0] += 1.6; pts[2][1] += 0.8; pts[3][0] -= 1.6;
      const cols = q.map(d => U.rgb(WDEPTH[d]));
      const at = (a, b) => { const wt = [(1 - a) * (1 - b), a * (1 - b), a * b, (1 - a) * b]; return [0, 1, 2].map(k => Math.round(cols[0][k] * wt[0] + cols[1][k] * wt[1] + cols[2][k] * wt[2] + cols[3][k] * wt[3])); };
      const avg = at(0.5, 0.5);
      fillPts(pts, `rgb(${avg[0]},${avg[1]},${avg[2]})`);
      const N = 6; // smooth color between the four corners
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
        const c = at((a + 0.5) / N, (b + 0.5) / N), col = `rgb(${c[0]},${c[1]},${c[2]})`;
        const sq = [PV(a / N, b / N), PV((a + 1) / N, b / N), PV((a + 1) / N, (b + 1) / N), PV(a / N, (b + 1) / N)];
        g.beginPath(); g.moveTo(sq[0][0], sq[0][1]); for (let k = 1; k < 4; k++) g.lineTo(sq[k][0], sq[k][1]); g.closePath();
        g.fillStyle = col; g.fill(); g.strokeStyle = col; g.lineWidth = 0.6; g.stroke();
      }
      if (land) { // light sand bottom near the shore
        const sh = 'rgba(200,235,225,0.35)', t = 0.12;
        if (land & 1) rectS(0, 0, 1, t, sh);
        if (land & 2) rectS(1 - t, 0, t, 1, sh);
        if (land & 4) rectS(0, 1 - t, 1, t, sh);
        if (land & 8) rectS(0, 0, t, 1, sh);
      }
      const r2 = U.mulberry32(7 + q[0] * 5 + q[2] * 31 + land);
      g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 0.7;
      for (let k = 0; k < 3; k++) {
        const [px, py] = PV(0.2 + r2() * 0.6, 0.2 + r2() * 0.6), l = 3 + r2() * 3;
        g.beginPath(); g.moveTo(px - l, py + 0.8); g.quadraticCurveTo(px, py - 1, px + l, py + 0.8); g.stroke();
      }
    });
  }
  // roads and highways: mask in view directions (1 = up-right, 2 = down-right, 4 = down-left, 8 = up-left)
  function road(mask, bridge, code = 0) {
    return makeGround(`r${mask}_${bridge ? 1 : 0}`, code, bridge ? 8 : 0, () => {
      groundFill(bridge ? WATER : GR(0));
      if (!bridge) slopeShade();
      const a = 0.2, b = 0.8, sw = 0.07, z = bridge ? 4 : 0;
      const arms = [[a, 0, b - a, a], [b, a, 1 - b, b - a], [a, b, b - a, 1 - b], [0, a, a, b - a]];
      if (bridge) { rectS(a - sw + 0.04, a - sw + 0.04, b - a + 2 * sw, b - a + 2 * sw, 'rgba(0,0,0,0.25)'); }
      const swc = bridge ? '#9a9a9a' : '#bdbab1';
      rectS(a - sw, a - sw, b - a + 2 * sw, b - a + 2 * sw, swc, null, z);
      for (let k = 0; k < 4; k++) if (mask & (1 << k)) {
        const [x, y, w, d] = arms[k];
        if (k === 0 || k === 2) rectS(a - sw, y, b - a + 2 * sw, d, swc, null, z); else rectS(x, a - sw, w, b - a + 2 * sw, swc, null, z);
      }
      const asp = '#585d64';
      rectS(a, a, b - a, b - a, asp, null, z);
      for (let k = 0; k < 4; k++) if (mask & (1 << k)) { const [x, y, w, d] = arms[k]; rectS(x, y, w, d, asp, null, z); }
      const ends = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], near = [[0.5, a], [b, 0.5], [0.5, b], [a, 0.5]];
      let cnt = 0; for (let k = 0; k < 4; k++) if (mask & (1 << k)) cnt++;
      g.setLineDash([2.5, 2.5]);
      for (let k = 0; k < 4; k++) if (mask & (1 << k)) lineS(ends[k], cnt <= 2 ? [0.5, 0.5] : near[k], 'rgba(255,230,140,0.9)', 0.7, z);
      g.setLineDash([]);
      if (cnt >= 3) for (let k = 0; k < 4; k++) if (mask & (1 << k)) for (let s = 0; s < 3; s++) {
        const t = a + 0.08 + s * 0.15;
        const pts = k === 0 ? [[t, a - 0.06], [t + 0.06, a - 0.06]] : k === 2 ? [[t, b + 0.06], [t + 0.06, b + 0.06]]
          : k === 1 ? [[b + 0.06, t], [b + 0.06, t + 0.06]] : [[a - 0.06, t], [a - 0.06, t + 0.06]];
        lineS(pts[0], pts[1], 'rgba(255,255,255,0.75)', 1.2, z);
      }
    });
  }
  // main = neighbours of the same size (or bigger), side = smaller roads that join (ramps / tapers)
  function bigRoad(kind, main, side, code = 0) {
    const mw = kind === 'mw';
    return makeGround(`${kind}${main}_${side}`, code, mw ? 8 : 4, () => {
      groundFill(GR(2)); slopeShade();
      const asp = mw ? '#4a4f55' : '#4f545a', all = main | side;
      const vM = (main & 5) !== 0, uM = (main & 10) !== 0;
      let mc = 0; for (let k = 0; k < 4; k++) if (main & (1 << k)) mc++;
      if (vM && uM && mc === 2) { // a bend
        rectS(0.03, 0.03, 0.94, 0.94, asp);
        for (let k = 0; k < 4; k++) if (all & (1 << k)) { if (k === 0) rectS(0.03, 0, 0.94, 0.03, asp); if (k === 2) rectS(0.03, 0.97, 0.94, 0.03, asp); if (k === 3) rectS(0, 0.03, 0.03, 0.94, asp); if (k === 1) rectS(0.97, 0.03, 0.03, 0.94, asp); }
        const edges = [[[0.05, 0.05], [0.95, 0.05]], [[0.95, 0.05], [0.95, 0.95]], [[0.05, 0.95], [0.95, 0.95]], [[0.05, 0.05], [0.05, 0.95]]];
        for (let k = 0; k < 4; k++) if (!(all & (1 << k))) { lineS(edges[k][0], edges[k][1], '#f5f5f5', 0.8); if (mw) fillPts([PS(...edges[k][0]), PS(...edges[k][1]), PS(edges[k][1][0], edges[k][1][1], 6), PS(edges[k][0][0], edges[k][0][1], 6)], 'rgba(176,190,197,0.9)', 'rgba(0,0,0,0.25)'); else lineS(edges[k][0], edges[k][1], '#b0b0b0', 1.2, 3); }
        // curved center line
        const ends = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], ks = [0, 1, 2, 3].filter(k => main & (1 << k));
        const p0 = PS(...ends[ks[0]], 0.2), p1 = PS(...ends[ks[1]], 0.2), c = PS(0.5, 0.5, 0.2);
        g.strokeStyle = mw ? '#cfd8dc' : '#d7d7d7'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(p0[0], p0[1]); g.quadraticCurveTo(c[0], c[1], p1[0], p1[1]); g.stroke();
        return;
      }
      if (vM && uM) { // two big roads cross: a roundabout
        rectS(0.03, 0.03, 0.94, 0.94, asp);
        if (all & 1) rectS(0.03, 0, 0.94, 0.03, asp); if (all & 4) rectS(0.03, 0.97, 0.94, 0.03, asp);
        if (all & 8) rectS(0, 0.03, 0.03, 0.94, asp); if (all & 2) rectS(0.97, 0.03, 0.03, 0.94, asp);
        const pts = []; for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2; pts.push(PS(0.5 + Math.cos(a) * 0.2, 0.5 + Math.sin(a) * 0.2, 0.3)); }
        fillPts(pts, SEASON === 3 ? '#e3eaec' : '#6aa84f', '#e0e0e0');
        g.setLineDash([2, 3]); const r2 = []; for (let k = 0; k <= 24; k++) { const a = k / 24 * Math.PI * 2; r2.push(PS(0.5 + Math.cos(a) * 0.33, 0.5 + Math.sin(a) * 0.33, 0.3)); }
        g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 0.6; g.beginPath(); r2.forEach((p, k) => k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); g.setLineDash([]);
        return;
      }
      const along = vM ? 'v' : uM ? 'u' : (side & 5) ? 'v' : 'u';
      const P2 = (a, b, z = 0) => (along === 'v' ? PS(a, b, z) : PS(b, a, z));
      const poly2 = (pts, col, stroke) => fillPts(pts.map(([a, b, z]) => P2(a, b, z || 0)), col, stroke);
      const R2 = (a, b, w, d, col) => poly2([[a, b], [a + w, b], [a + w, b + d], [a, b + d]], col);
      const L2 = (a0, b0, a1, b1, col, wd, z = 0) => line(P2(a0, b0, z), P2(a1, b1, z), col, wd);
      const lowBit = along === 'v' ? 1 : 8, highBit = along === 'v' ? 4 : 2;
      const sideA0 = along === 'v' ? 8 : 1, sideA1 = along === 'v' ? 2 : 4;
      const e0 = mw ? 0.03 : 0.06, e1 = 1 - e0;
      const tw = mw ? [0.06, 0.94] : [0.2, 0.8]; // width of the smaller road at a taper
      const mode = bit => (main & bit ? 'cont' : side & bit ? 'taper' : 'end');
      const lo = mode(lowBit), hi = mode(highBit);
      const b0 = lo === 'cont' ? 0 : lo === 'taper' ? 0.5 : e0, b1 = hi === 'cont' ? 1 : hi === 'taper' ? 0.5 : e1;
      R2(e0, b0, e1 - e0, Math.max(0, b1 - b0), asp);
      if (lo === 'taper') poly2([[e0, 0.5], [e1, 0.5], [tw[1], 0], [tw[0], 0]], asp);
      if (hi === 'taper') poly2([[e0, 0.5], [e1, 0.5], [tw[1], 1], [tw[0], 1]], asp);
      if (side & sideA0) { R2(0, 0.22, e0 + 0.03, 0.56, asp); }
      if (side & sideA1) { R2(e1 - 0.03, 0.22, 1 - e1 + 0.03, 0.56, asp); }
      // lane markings
      const lanes = mw ? [0.18, 0.31, 0.69, 0.82] : [0.28, 0.72];
      g.setLineDash([3, 3]);
      for (const o of lanes) if (b1 > b0) L2(o, b0, o, b1, 'rgba(255,255,255,0.8)', 0.6);
      g.setLineDash([2.5, 2.5]);
      if (lo === 'taper' && !mw) L2(0.5, 0, 0.5, 0.45, 'rgba(255,230,140,0.9)', 0.7);
      if (hi === 'taper' && !mw) L2(0.5, 0.55, 0.5, 1, 'rgba(255,230,140,0.9)', 0.7);
      g.setLineDash([]);
      // median
      const m0 = lo === 'taper' ? 0.55 : b0, m1 = hi === 'taper' ? 0.45 : b1;
      if (m1 > m0) {
        if (mw) { R2(0.45, m0, 0.1, m1 - m0, SEASON === 3 ? '#e3eaec' : '#5d8f3a'); L2(0.445, m0, 0.445, m1, '#cfd8dc', 1.1, 2.5); L2(0.555, m0, 0.555, m1, '#cfd8dc', 1.1, 2.5); }
        else { poly2([[0.47, m0, 3], [0.53, m0, 3], [0.53, m1, 3], [0.47, m1, 3]], '#d7d7d7', 'rgba(0,0,0,0.25)'); poly2([[0.53, m0, 0], [0.53, m1, 0], [0.53, m1, 3], [0.53, m0, 3]], '#a9a9a9'); }
        if (lo === 'taper') poly2([[0.5, m0 - 0.06, 0.3], [0.56, m0, 0.3], [0.44, m0, 0.3]], '#fdd835');
        if (hi === 'taper') poly2([[0.5, m1 + 0.06, 0.3], [0.56, m1, 0.3], [0.44, m1, 0.3]], '#fdd835');
      }
      // edges with guard rails (highway) or noise walls (motorway); gaps where ramps join
      for (const [a, bit, out] of [[e0 + 0.02, sideA0, e0], [e1 - 0.02, sideA1, e1]]) {
        const segs = side & bit ? [[b0, 0.22], [0.78, b1]] : [[b0, b1]];
        for (const [s0, s1] of segs) {
          if (s1 <= s0) continue;
          L2(a, s0, a, s1, '#f5f5f5', 0.7);
          if (mw) poly2([[out, s0, 0], [out, s1, 0], [out, s1, 6], [out, s0, 6]], 'rgba(176,190,197,0.9)', 'rgba(0,0,0,0.25)');
          else { L2(out + (a < 0.5 ? 0.01 : -0.01), s0, out + (a < 0.5 ? 0.01 : -0.01), s1, '#b0b0b0', 1.2, 3); }
        }
        if (side & bit) { // merge lane: dashed line and give-way triangles
          g.setLineDash([1.5, 2]); L2(a, 0.22, a, 0.78, '#ffffff', 1); g.setLineDash([]);
          const ra = a < 0.5 ? 0.02 : 0.98;
          for (const bb of [0.32, 0.5, 0.68]) poly2([[ra, bb - 0.04, 0.3], [ra, bb + 0.04, 0.3], [a < 0.5 ? ra + 0.04 : ra - 0.04, bb, 0.3]], 'rgba(255,255,255,0.85)');
        }
      }
      // taper curbs
      if (lo === 'taper') { L2(e0, 0.5, tw[0], 0, '#e0e0e0', 0.8); L2(e1, 0.5, tw[1], 0, '#e0e0e0', 0.8); }
      if (hi === 'taper') { L2(e0, 0.5, tw[0], 1, '#e0e0e0', 0.8); L2(e1, 0.5, tw[1], 1, '#e0e0e0', 0.8); }
      if (lo === 'end') L2(e0, e0, e1, e0, '#f5f5f5', 0.8);
      if (hi === 'end') L2(e0, e1, e1, e1, '#f5f5f5', 0.8);
    });
  }
  function highway(mask, bridge, code = 0) {
    return makeGround(`hw${mask}_${bridge ? 1 : 0}`, code, bridge ? 10 : 2, () => {
      groundFill(bridge ? WATER : GR(2));
      if (!bridge) slopeShade();
      const z = bridge ? 5 : 0, a = 0.06, b = 0.94;
      const vAxis = (mask & 5) !== 0, uAxis = (mask & 10) !== 0;
      const junction = vAxis && uAxis;
      if (bridge) rectS(a + 0.04, a + 0.04, b - a, b - a, 'rgba(0,0,0,0.25)');
      rectS(a, a, b - a, b - a, '#4f545a', null, z);
      if (mask & 1) rectS(a, 0, b - a, a, '#4f545a', null, z);
      if (mask & 4) rectS(a, b, b - a, 1 - b, '#4f545a', null, z);
      if (mask & 2) rectS(b, a, 1 - b, b - a, '#4f545a', null, z);
      if (mask & 8) rectS(0, a, a, b - a, '#4f545a', null, z);
      const along = !uAxis || (vAxis && !junction); // lanes run along v
      g.setLineDash([3, 3]);
      if (!junction) {
        for (const o of [0.28, 0.72]) along ? lineS([o, 0], [o, 1], 'rgba(255,255,255,0.8)', 0.7, z) : lineS([0, o], [1, o], 'rgba(255,255,255,0.8)', 0.7, z);
      }
      g.setLineDash([]);
      // edge lines and guard rails where nothing connects
      const rail = (p, q) => { lineS(p, q, '#e8e8e8', 0.9, z + 0.3); lineS(p, q, '#b0b0b0', 1.2, z + 3); };
      if (!junction) {
        if (along) { rail([0.08, 0], [0.08, 1]); rail([0.92, 0], [0.92, 1]); } else { rail([0, 0.08], [1, 0.08]); rail([0, 0.92], [1, 0.92]); }
        // median barrier
        const m = along ? [[0.47, 0], [0.53, 0], [0.53, 1], [0.47, 1]] : [[0, 0.47], [1, 0.47], [1, 0.53], [0, 0.53]];
        fillPts(m.map(([u, v]) => PS(u, v, z + 3)), '#d7d7d7', 'rgba(0,0,0,0.25)');
        fillPts([PS(m[3][0], m[3][1], z), PS(m[2][0], m[2][1], z), PS(m[2][0], m[2][1], z + 3), PS(m[3][0], m[3][1], z + 3)], '#a9a9a9');
      } else {
        rectS(0.4, 0.4, 0.2, 0.2, null, 'rgba(255,255,255,0.4)', z);
      }
    });
  }
  // ---------- railways ----------
  const TE = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
  function trackPaths(mask) {
    const arms = [0, 1, 2, 3].filter(k => mask & (1 << k)), out = [];
    const straight = (a, b, tm = 1) => ({ tm, f: t => { const p = TE[a], q = TE[b]; return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, q[0] - p[0], q[1] - p[1]]; } });
    const curve = (a, b) => ({ tm: 1, f: t => { const p = TE[a], q = TE[b], c = 0.5; return [(1 - t) * (1 - t) * p[0] + 2 * (1 - t) * t * c + t * t * q[0], (1 - t) * (1 - t) * p[1] + 2 * (1 - t) * t * c + t * t * q[1], 2 * (1 - t) * (c - p[0]) + 2 * t * (q[0] - c), 2 * (1 - t) * (c - p[1]) + 2 * t * (q[1] - c)]; } });
    const has = k => arms.includes(k);
    if (!arms.length) out.push(straight(0, 2));
    else if (arms.length === 1) out.push(straight(arms[0], (arms[0] + 2) % 4, 0.55));
    else {
      if (has(0) && has(2)) out.push(straight(0, 2));
      if (has(1) && has(3)) out.push(straight(1, 3));
      for (const k of arms) {
        if (has((k + 2) % 4)) continue;
        for (const j of [(k + 1) % 4, (k + 3) % 4]) if (has(j) && (arms.length === 2 || has((j + 2) % 4)) && !(arms.length === 2 && j < k)) out.push(curve(k, j));
      }
    }
    return out;
  }
  function drawTracks(mask, ballast = true, z = 0) {
    const paths = trackPaths(mask), N = 10;
    const samples = paths.map(p => { const a = []; for (let k = 0; k <= N; k++) { const [u, v, du, dv] = p.f(k / N * p.tm), l = Math.hypot(du, dv) || 1; a.push([u, v, -dv / l, du / l]); } return a; });
    if (ballast) for (const sm of samples) for (let k = 0; k < N; k++) {
      const [u0, v0, n0, m0] = sm[k], [u1, v1, n1, m1] = sm[k + 1], r = 0.19;
      fillPts([PS(u0 - n0 * r, v0 - m0 * r, z), PS(u1 - n1 * r, v1 - m1 * r, z), PS(u1 + n1 * r, v1 + m1 * r, z), PS(u0 + n0 * r, v0 + m0 * r, z)], SEASON === 3 ? '#b8b4ac' : '#9a917f');
    }
    for (const sm of samples) for (let k = 0; k <= N; k++) { const [u, v, n, m] = sm[k]; lineS([u - n * 0.15, v - m * 0.15], [u + n * 0.15, v + m * 0.15], '#6d4c41', 1.5, z + 0.3); }
    for (const [col, wd, zz] of [['#5f6a70', 1.1, 0.6], ['#d5dde1', 0.45, 0.9]]) for (const sm of samples) for (const off of [-0.07, 0.07]) {
      g.strokeStyle = col; g.lineWidth = wd; g.beginPath();
      sm.forEach(([u, v, n, m], k) => { const p = PS(u + n * off, v + m * off, z + zz); k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); });
      g.stroke();
    }
    const arms = [0, 1, 2, 3].filter(k => mask & (1 << k));
    if (arms.length === 1) { const k = (arms[0] + 2) % 4, p = [0.5 + (TE[k][0] - 0.5) * 0.1, 0.5 + (TE[k][1] - 0.5) * 0.1]; rectS(p[0] - 0.08, p[1] - 0.08, 0.16, 0.16, '#e53935', 'rgba(0,0,0,0.3)', z + 2.5); }
  }
  function rail(mask, code = 0) {
    return makeGround(`rl${mask}`, code, 2, () => { groundFill(GR(3)); slopeShade(); drawTracks(mask); });
  }
  // level crossing: a road across the railway
  function railRoad(rmask, lmask, code = 0) {
    return makeGround(`rr${rmask}_${lmask}`, code, 2, () => {
      groundFill(GR(0)); slopeShade();
      const a = 0.2, b = 0.8, sw = 0.07;
      const arms = [[a, 0, b - a, a], [b, a, 1 - b, b - a], [a, b, b - a, 1 - b], [0, a, a, b - a]];
      rectS(a - sw, a - sw, b - a + 2 * sw, b - a + 2 * sw, '#bdbab1');
      for (let k = 0; k < 4; k++) if (rmask & (1 << k)) { const [x, y, w, d] = arms[k]; if (k === 0 || k === 2) rectS(a - sw, y, b - a + 2 * sw, d, '#bdbab1'); else rectS(x, a - sw, w, b - a + 2 * sw, '#bdbab1'); }
      drawTracks(lmask, true);
      rectS(a, a, b - a, b - a, '#585d64');
      for (let k = 0; k < 4; k++) if (rmask & (1 << k)) { const [x, y, w, d] = arms[k]; rectS(x, y, w, d, '#585d64'); }
      const railV = (lmask & 5) !== 0;
      if (railV) rectS(0.38, a, 0.24, b - a, '#3e4247'); else rectS(a, 0.38, b - a, 0.24, '#3e4247');
      drawTracks(lmask & (railV ? 5 : 10) || (railV ? 5 : 10), false, 0.1);
      // stop lines
      for (const o of [0.3, 0.7]) { if (railV) lineS([o === 0.3 ? 0.26 : 0.74, a + 0.02], [o === 0.3 ? 0.26 : 0.74, b - 0.02], 'rgba(255,255,255,0.85)', 1); else lineS([a + 0.02, o === 0.3 ? 0.26 : 0.74], [b - 0.02, o === 0.3 ? 0.26 : 0.74], 'rgba(255,255,255,0.85)', 1); }
    });
  }
  // a vehicle drawn as small 3D boxes (u, v: view position, du/dv: driving direction in view space)
  function drawVehicle(ctx, u, v, z, du, dv, type, col, blink = 0, L = 0.08, W = 0.045, H = 2.5) {
    withFrame(ctx, u, v, z, du, dv, () => {
      const car = (c, cab = '#90a4ae', l = 0.08, wd = 0.045) => { box(-l, -wd, 2 * l, 2 * wd, 0, 1.9, c, null); box(-l * 0.5, -wd * 0.88, l * 1.05, wd * 1.76, 1.9, 1.5, cab, null, U.shade(c, 1.08)); };
      switch (type) {
        case 'taxi': car('#fdd835'); box(-0.012, -0.015, 0.024, 0.03, 3.4, 0.9, '#212121', null); break;
        case 'police': car('#fafafa', '#1565c0'); box(-0.015, -0.03, 0.03, 0.06, 3.4, 0.8, blink ? '#2979ff' : '#ff1744', null); break;
        case 'van': box(-0.1, -0.05, 0.2, 0.1, 0, 3.8, col || '#eceff1', null); box(0.075, -0.048, 0.03, 0.096, 1.9, 1.5, '#546e7a', null); break;
        case 'ambulance': box(-0.1, -0.05, 0.2, 0.1, 0, 3.8, '#fafafa', null); box(-0.1, -0.051, 0.16, 0.102, 1.4, 0.8, '#e53935', null); box(-0.01, -0.03, 0.03, 0.06, 3.8, 0.8, blink ? '#ff1744' : '#2979ff', null); break;
        case 'bus': box(-0.17, -0.05, 0.34, 0.1, 0, 4.5, col || '#fbc02d', null); box(-0.165, -0.052, 0.33, 0.104, 2.3, 1.4, '#37474f', null); break;
        case 'truck': box(-0.14, -0.05, 0.21, 0.1, 0, 4.4, col || '#eceff1', 'rgba(0,0,0,0.15)'); box(0.08, -0.048, 0.065, 0.096, 0, 3.4, '#c62828', null); break;
        case 'garbage': box(-0.12, -0.05, 0.17, 0.1, 0, 4, '#43a047', null); box(0.06, -0.048, 0.06, 0.096, 0, 3.2, '#fafafa', null); break;
        case 'fire': box(-0.13, -0.06, 0.26, 0.12, 0, 4.5, '#d32f2f', null); box(-0.12, -0.02, 0.2, 0.04, 4.5, 0.7, '#eceff1', null); break;
        case 'bike': box(-0.05, -0.008, 0.1, 0.016, 0.4, 0.8, '#424242', null); box(-0.012, -0.014, 0.024, 0.028, 1.2, 2.4, col || '#e53935', null); box(-0.008, -0.009, 0.016, 0.018, 3.6, 0.9, '#f1c27d', null); break;
        case 'loco': box(-0.2, -0.07, 0.4, 0.14, 0, 7, '#c62828', EDGE, '#5d6164'); box(0.1, -0.072, 0.07, 0.144, 4.2, 1.6, '#263238', null); box(-0.19, -0.071, 0.38, 0.142, 1.2, 0.7, '#fafafa', null); break;
        case 'coach': box(-0.2, -0.065, 0.4, 0.13, 0, 6.5, col || '#eceff1', EDGE, '#78909c'); box(-0.19, -0.067, 0.38, 0.134, 3.3, 1.8, '#37474f', null); box(-0.2, -0.066, 0.4, 0.132, 1.1, 0.8, '#c62828', null); break;
        case 'freight': box(-0.2, -0.06, 0.4, 0.12, 0, 1.6, '#455a64', null); box(-0.18, -0.065, 0.36, 0.13, 1.6, 5, col || '#1565c0', 'rgba(0,0,0,0.25)'); break;
        case 'box': box(-L, -W, 2 * L, 2 * W, 0, H, col, null); break;
        default: car(col || '#e53935', '#90a4ae', L, W);
      }
    });
  }
  // tunnel entrance; x axis of the frame points out of the hill
  function drawPortal(ctx, u, v, z, du, dv, width) {
    withFrame(ctx, u, v, z, du, dv, () => {
      const hw = width / 2 + 0.1, ow = width / 2 - 0.03;
      box(-0.08, -hw, 0.08, hw * 2, -2, 18, '#9e8f7d');
      const pts = [PW(0.003, -ow, 0), PW(0.003, -ow, 7)];
      for (let k = 1; k < 10; k++) { const a = Math.PI - k / 10 * Math.PI; pts.push(PW(0.003, Math.cos(a) * ow, 7 + Math.sin(a) * 6)); }
      pts.push(PW(0.003, ow, 7), PW(0.003, ow, 0));
      fillPts(pts, '#121212');
      box(-0.1, -hw - 0.03, 0.12, hw * 2 + 0.06, 16, 2.5, '#7d6e5d', 'rgba(0,0,0,0.25)');
      for (const sy of [-hw, hw - 0.12]) box(0.0, sy, 0.03, 0.12, -2, 16, '#8a7b69', null);
    });
  }
  function rubble(v, code = 0) {
    return makeGround('rub' + v, code, 4, () => {
      groundFill('#86735e'); slopeShade();
      for (let k = 0; k < 16; k++) {
        const x = 0.1 + rnd() * 0.75, y = 0.1 + rnd() * 0.75, s = 0.05 + rnd() * 0.07;
        rectS(x, y, s, s, rnd() < 0.5 ? '#8e8e8e' : '#6d5a48', 'rgba(0,0,0,0.3)', 1 + rnd() * 2);
      }
    });
  }
  function zone(z, withRubble, code = 0, dense = 0) {
    return makeGround(`z${z}_${dense}${withRubble ? 'r' : ''}`, code, 4, () => {
      groundFill(GR(1)); slopeShade();
      const zc = zoneColor(z, dense);
      rectS(0.07, 0.07, 0.86, 0.86, U.rgba(zc, dense ? 0.7 : 0.55));
      g.setLineDash([3, 2]);
      rectS(0.07, 0.07, 0.86, 0.86, null, U.shade(zc, dense ? 0.75 : 1.25));
      if (dense) { g.setLineDash([]); rectS(0.2, 0.2, 0.6, 0.6, null, U.rgba('#ffffff', 0.35)); }
      g.setLineDash([]);
      if (withRubble) for (let k = 0; k < 10; k++) rectS(0.15 + rnd() * 0.65, 0.15 + rnd() * 0.65, 0.07, 0.07, '#7a6a5a', null, 1.5);
    });
  }
  const LOT = ['', '#6cb04a', '#a5a8aa', '#8f8676', '#a3a8ad', '#b0b4b8'];
  function lot(z, code = 0) {
    return makeGround('lot' + z, code, 0, () => {
      groundFill(z === Z.R && SEASON === 3 ? '#e3eaec' : z === Z.R && SEASON === 2 ? '#8fa042' : LOT[z]);
      if (z === Z.R) { for (let k = 0; k < 10; k++) { const [px, py] = PS(rnd(), rnd()); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(px, py, 2, 1); } }
      else if (z === Z.C) { for (let k = 1; k < 4; k++) lineS([k / 4, 0], [k / 4, 1], 'rgba(0,0,0,0.12)', 0.5); }
      else { for (let k = 0; k < 18; k++) { const [px, py] = PS(rnd(), rnd()); g.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.15)' : 'rgba(255,255,255,0.12)'; g.fillRect(px - 1, py, 2, 1); } }
      slopeShade();
    });
  }
  const PAD_COL = { dirt: '#8a7a5e', concrete: '#a9aaa4', yard: '#c6b796', park: '#69ad45', plaza: '#d8cfc0', garden: '#78b852', grass: GRASS[0] };
  function pad(type, code = 0, n = 1) {
    if (type === 'grass' && n === 1) return grass(0, 0, code, 0);
    return make(`pad_${type}_${n}#${code}`, n, Math.max(...decode(code)) * HZ, () => {
      SC = decode(code); ROT = 0; NN = n;
      const pts = [PS(0, 0), PS(n, 0), PS(n, n), PS(0, n)];
      if (n > 1) { SC = [0, 0, 0, 0]; pts.splice(0, 4, PV(0, 0), PV(n, 0), PV(n, n), PV(0, n)); }
      pts[0][1] -= 0.8; pts[1][0] += 1.6; pts[2][1] += 0.8; pts[3][0] -= 1.6;
      fillPts(pts, SEASON === 3 && (type === 'park' || type === 'garden' || type === 'grass') ? '#e3eaec' : SEASON === 2 && (type === 'park' || type === 'garden') ? '#8fa042' : PAD_COL[type] || GR(0));
      if (type === 'concrete' || type === 'plaza') {
        for (let k = 0; k <= n * 2; k++) { lineS([k / 2, 0], [k / 2, n], 'rgba(0,0,0,0.1)', 0.5); lineS([0, k / 2], [n, k / 2], 'rgba(0,0,0,0.1)', 0.5); }
      } else if (type === 'park') {
        rectS(0, 0.44, n, 0.12, '#d8cba6'); rectS(0.44, 0, 0.12, n, '#d8cba6');
      }
      if (n === 1) slopeShade();
      SC = [0, 0, 0, 0];
    });
  }
  function tint(color, code = 0) {
    return makeGround('tint' + color, code, 0, () => groundFill(color, 0.3));
  }

  // ---------- trees and power lines ----------
  function trees(d, v) {
    return make(`t${d}_${v}`, 1, 30, () => {
      ROT = 0; NN = 1;
      const cnt = [0, 2, 3, 5][d], pts = [];
      const kinds = [0, 0, 1, 1, 1, 2, 3, 4];
      for (let k = 0; k < cnt; k++) pts.push([0.15 + rnd() * 0.7, 0.15 + rnd() * 0.7, 0.75 + rnd() * 0.45, kinds[(rnd() * kinds.length) | 0]]);
      pts.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
      for (const p of pts) tree(p[0], p[1], p[2], p[3]);
    });
  }
  function poles(mask) {
    return make('p' + mask, 1, 34, () => {
      ROT = 0; NN = 1;
      const top = 26, [px, py] = PV(0.5, 0.5);
      const ends = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
      const wire = k => {
        const e = PV(ends[k][0], ends[k][1], top - 2);
        g.strokeStyle = '#2b2b2b'; g.lineWidth = 0.5;
        for (const off of [-4, 4]) {
          g.beginPath(); g.moveTo(px + off, py - top);
          g.quadraticCurveTo((px + off + e[0] + off) / 2, (py - top + e[1]) / 2 + 2, e[0] + off, e[1]);
          g.stroke();
        }
      };
      if (mask & 1) wire(0);
      if (mask & 8) wire(3);
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(px - 1, py - 0.5, 6, 1.5);
      line([px, py], [px, py - top - 1], '#6d5a43', 1.6);
      line([px - 5, py - top], [px + 5, py - top], '#5a4a38', 1.1);
      if (mask & 2) wire(1);
      if (mask & 4) wire(2);
    });
  }

  // Draws a list of sprites (sharing one footprint) into an icon canvas.
  function drawIcon(ctx, list, W, H) {
    const n = list[0].n;
    const maxE = Math.max(...list.map(s => s.extra));
    const w = n * TW + PAD * 2, h = n * TH + maxE + PAD * 2;
    const sc = Math.min(W / w, H / h) * 0.96;
    const ox = (W - w * sc) / 2, oy = (H - h * sc) / 2;
    for (const s of list) ctx.drawImage(s.c, ox, oy + (maxE - s.extra) * sc, s.w * sc, s.h * sc);
  }

  function setSeason(sn) { SEASON = sn; }
  // 3D: returns the primitives of a building model (zone building, special building, seaport or airport part)
  function record(kind, ...args) {
    RECMODE = true;
    try {
      if (kind === 'zone') return zoneBld(args[0], args[1], args[2], 0);
      if (kind === 'building') return building(args[0], 0);
      if (kind === 'port') return portBld(args[0], args[1], args[2], args[3], 0);
      if (kind === 'air') return airBld(args[0], args[1], args[2], args[3], 0);
    } finally { RECMODE = false; }
    return null;
  }
  const season = () => SEASON;
  return { PAD, setSeason, record, season, rail, railRoad, drawVehicle, drawPortal, waterTile, bigRoad, grass, water, waterShore, road, highway, motorway, rubble, zone, lot, pad, tint, trees, poles, zoneBld, building, drawIcon, drawPlane,
    portGround, portBld, airGround, airBld, drawShip, drawPlaneAt, drawHeli, LOT, PAD_COL };
})();
