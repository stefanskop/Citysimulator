'use strict';
// Draws the isometric map (with hills and 4 view directions), traffic, ships, planes, effects, previews and the minimap.
const RAMP_BAD = ['#3cb043', '#8bc34a', '#cddc39', '#ffeb3b', '#ffc107', '#ff9800', '#ff5722', '#e53935'];
const RAMP_GOOD = ['#b71c1c', '#e53935', '#ff7043', '#ffca28', '#d4e157', '#9ccc65', '#43a047', '#1b5e20'];
const RAMP_COV = ['#e3f2fd', '#bbdefb', '#90caf9', '#64b5f6', '#42a5f5', '#1e88e5', '#1565c0', '#0d47a1'];
const RAMP_HEIGHT = ['#1b5e20', '#2e7d32', '#558b2f', '#9e9d24', '#f9a825', '#ef6c00', '#8d6e63', '#eeeeee'];
const CAR_COLORS = ['#e53935', '#1e88e5', '#fdd835', '#fafafa', '#43a047', '#8e24aa', '#424242'];
const smooth = t => t * t * (3 - 2 * t);

class Renderer {
  constructor(canvas, minimap) {
    this.cv = canvas; this.g = canvas.getContext('2d');
    this.mm = minimap; this.mg = minimap.getContext('2d');
    this.cam = { x: 0, y: 0, z: 1 };
    this.rot = 0;
    this.overlay = 'none';
    this.preview = null;
    this.hover = null;
    this.mmVersion = -1; this.mmTime = 0;
    this.dpr = 1;
    this.ships = []; this.lastT = 0;
    this.env = { night: 0, warm: 0, weather: { clouds: 0, rain: 0, snow: 0, fog: 0 }, detail: 'high' };
    this.lightCanvas = document.createElement('canvas');
    this.dl = []; this.lights = [];
  }
  // ---------- caches: water depth and object heights (for shadows) ----------
  updateWater() {
    const w = this.w;
    if (this.waterVersion === w.version) return;
    this.waterVersion = w.version;
    const S = w.size, n = w.n, dist = new Uint8Array(n).fill(9), q = [];
    for (let i = 0; i < n; i++) {
      if (!w.terrain[i]) { dist[i] = 0; continue; }
      const x = i % S, y = (i / S) | 0;
      if ((x > 0 && !w.terrain[i - 1]) || (x < S - 1 && !w.terrain[i + 1]) || (y > 0 && !w.terrain[i - S]) || (y < S - 1 && !w.terrain[i + S])) { dist[i] = 1; q.push(i); }
    }
    for (let k = 0; k < q.length; k++) {
      const i = q[k], x = i % S, y = (i / S) | 0, d = dist[i];
      if (d >= 6) continue;
      for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1]) if (j >= 0 && dist[j] > d + 1) { dist[j] = d + 1; q.push(j); }
    }
    const C = S + 1, wc = new Uint8Array(C * C);
    for (let cy = 0; cy <= S; cy++) for (let cx = 0; cx <= S; cx++) {
      let sum = 0, cnt = 0, land = false;
      for (const [tx, ty] of [[cx - 1, cy - 1], [cx, cy - 1], [cx - 1, cy], [cx, cy]]) {
        if (tx < 0 || ty < 0 || tx >= S || ty >= S) continue;
        const d = dist[ty * S + tx];
        if (d === 0) land = true; else { sum += Math.min(6, d); cnt++; }
      }
      wc[cy * C + cx] = land || !cnt ? 0 : Math.min(4, Math.round(sum / cnt - 1));
    }
    this.wCorner = wc;
    // heights of things standing on tiles (for long shadows)
    const HZONE = [null, [0, 10, 18, 34, 100], [0, 12, 26, 55, 140], [0, 12, 20, 30, 55], [0, 8, 14, 30, 46], [0, 4, 8, 12, 16]];
    const HB = { coal: 70, wind: 10, solar: 4, wtower: 45, pump: 18, police: 24, fire: 30, hospital: 46, school: 18, university: 35, park: 10,
      marina: 8, fountain: 8, cityhall: 40, mansion: 26, stadium: 18, goldtower: 230, monument: 90, library: 22, playground: 6, plaza: 10,
      garden: 8, citypark: 12, bigpark: 12, tennis: 8, basketball: 30, mall: 26, football: 22, clocktower: 66, ferriswheel: 70, zoo: 10,
      opera: 40, tvtower: 170, cathedral: 85, castle: 50, lighthouse: 66, observatory: 30, spacecenter: 100, seaport: 30, airport: 20,
      garbage: 14, landfill: 10, recycling: 22, incinerator: 70, busstop: 8, trainstation: 30, subwaystation: 10, megamall: 40, arena: 44, bigstadium: 46,
      bandstand: 14, windmill: 50, arch: 50, museum: 36, botanic: 30, balloon: 30, aquarium: 30, racetrack: 12, concert: 40, grandstation: 50,
      ecotower: 160, gas: 70, hydro: 30, nuclear: 95, fusion: 50, waterpark: 30, amusement: 60, palace: 50, glasspyramid: 60, skytower: 250 };
    const oh = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const k = w.kind[i];
      if (k === K.ZONE && w.level[i]) oh[i] = Math.min(255, HZONE[w.zone[i]][w.level[i]]);
      else if (k === K.BUILDING) oh[i] = Math.min(255, HB[BLD[w.bld[i]].key] || 20);
      else if ((k === K.EMPTY || w.tunnel[i]) && w.trees[i]) oh[i] = 8 + w.trees[i] * 3;
    }
    this.objH = oh;
  }
  wcAt(u, v) { const [x, y] = this.ptToWorld(u, v); return this.wCorner[y * (this.w.size + 1) + x]; }
  oblit(s, u, v, z = 0) { this.blit(s, u, v, z); if (this.nightOn) this.dl.push([s, u, v, z]); }
  addLight(x, y, r, col) { if (this.nightOn) this.lights.push([x, y, r, col]); }
  setWorld(w) {
    this.w = w;
    this.rot = 0;
    this.cam.x = 0; this.cam.y = w.size * HH; this.cam.z = 1;
    this.mmCanvas = document.createElement('canvas');
    this.mmCanvas.width = w.size * 2; this.mmCanvas.height = w.size;
    this.mmVersion = -1; this.bridgeVersion = -1; this.airVersion = -1; this.shipVersion = -1; this.shipSig = '';
    this.ships = []; this.trains = []; this.trainVersion = -1; this.trainSig = '';
    this.seenLevel = new Uint8Array(w.n).fill(255); this.constructions = new Map();
  }
  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.dpr = dpr;
    const r = this.cv.getBoundingClientRect();
    this.cv.width = Math.max(1, Math.round(r.width * dpr));
    this.cv.height = Math.max(1, Math.round(r.height * dpr));
  }
  get viewW() { return this.cv.width / this.dpr; }
  get viewH() { return this.cv.height / this.dpr; }

  // ---------- rotation ----------
  toView(x, y) { const S = this.w.size; switch (this.rot) { case 0: return [x, y]; case 1: return [S - 1 - y, x]; case 2: return [S - 1 - x, S - 1 - y]; default: return [y, S - 1 - x]; } }
  toWorld(u, v) { const S = this.w.size; switch (this.rot) { case 0: return [u, v]; case 1: return [v, S - 1 - u]; case 2: return [S - 1 - u, S - 1 - v]; default: return [S - 1 - v, u]; } }
  ptToView(x, y) { const S = this.w.size; switch (this.rot) { case 0: return [x, y]; case 1: return [S - y, x]; case 2: return [S - x, S - y]; default: return [y, S - x]; } }
  ptToWorld(u, v) { const S = this.w.size; switch (this.rot) { case 0: return [u, v]; case 1: return [v, S - u]; case 2: return [S - u, S - v]; default: return [S - v, u]; } }
  dirToView(dx, dy) { switch (this.rot) { case 0: return [dx, dy]; case 1: return [-dy, dx]; case 2: return [-dx, -dy]; default: return [dy, -dx]; } }
  rotMask(m) { const r = this.rot; return r ? ((m << r) | (m >> (4 - r))) & 15 : m; }
  rotate(dir) {
    const c = this.camViewPoint(), wp = this.ptToWorld(c[0], c[1]);
    this.rot = (this.rot + dir + 4) % 4;
    const [u, v] = this.ptToView(wp[0], wp[1]);
    this.cam.x = (u - v) * HW; this.cam.y = (u + v) * HH;
    this.mmVersion = -1;
  }
  camViewPoint() { const a = this.cam.x / HW, b = this.cam.y / HH; return [(a + b) / 2, (b - a) / 2]; }
  cornerAt(u, v) { const [x, y] = this.ptToWorld(u, v); return this.w.H[y * (this.w.size + 1) + x]; }
  // heights of the 4 corners of a view tile: [top, right, bottom, left]
  tileGeom(u, v) {
    const c = [this.cornerAt(u, v), this.cornerAt(u + 1, v), this.cornerAt(u + 1, v + 1), this.cornerAt(u, v + 1)];
    const mn = Math.min(c[0], c[1], c[2], c[3]), mx = Math.max(c[0], c[1], c[2], c[3]);
    return { base: mn, top: mx, code: (c[0] - mn) + (c[1] - mn) * 3 + (c[2] - mn) * 9 + (c[3] - mn) * 27, c };
  }
  heightAtView(u, v) { const [x, y] = this.ptToWorld(u, v); return this.w.heightAt(x, y); }

  // ---------- camera and picking ----------
  screenToWorld(sx, sy) {
    const z = this.cam.z;
    return { x: this.cam.x + (sx - this.viewW / 2) / z, y: this.cam.y + (sy - this.viewH / 2) / z };
  }
  screenToTile(sx, sy) {
    const p = this.screenToWorld(sx, sy), S = this.w.size;
    for (let h = this.w.maxH; h >= 0; h--) {
      const a = p.x / HW, b = (p.y + h * HZ) / HH;
      const u = Math.floor((a + b) / 2), v = Math.floor((b - a) / 2);
      if (u < 0 || v < 0 || u >= S || v >= S) continue;
      const gm = this.tileGeom(u, v);
      const fu = (a + b) / 2 - u, fv = (b - a) / 2 - v;
      const hh = this.heightAtView(u + fu, v + fv);
      if (Math.abs(hh - h) <= 0.5 || (h === 0 && gm.top === 0)) { const [x, y] = this.toWorld(u, v); return { x, y }; }
    }
    const a = p.x / HW, b = p.y / HH;
    const [x, y] = this.toWorld(Math.floor((a + b) / 2), Math.floor((b - a) / 2));
    return { x, y };
  }
  centerOn(x, y) {
    const [u, v] = this.ptToView(x, y), h = this.w.heightAt(U.clamp(x, 0, this.w.size - 0.01), U.clamp(y, 0, this.w.size - 0.01));
    this.cam.x = (u - v) * HW; this.cam.y = (u + v) * HH - h * HZ; this.clamp();
  }
  zoomAt(sx, sy, f) {
    const before = this.screenToWorld(sx, sy);
    this.cam.z = U.clamp(this.cam.z * f, 0.2, 3);
    const after = this.screenToWorld(sx, sy);
    this.cam.x += before.x - after.x; this.cam.y += before.y - after.y;
    this.clamp();
  }
  clamp() {
    const S = this.w.size;
    this.cam.x = U.clamp(this.cam.x, -S * HW, S * HW);
    this.cam.y = U.clamp(this.cam.y, -this.w.maxH * HZ, S * TH);
  }
  blit(s, u, v, z = 0) {
    this.g.drawImage(s.c, (u - v) * HW - s.n * HW - Spr.PAD, (u + v) * HH - s.extra - Spr.PAD - z, s.w, s.h);
  }
  projW(x, y, z) { const [u, v] = this.ptToView(x, y); return [(u - v) * HW, (u + v) * HH - z]; }
  projV(u, v, z) { return [(u - v) * HW, (u + v) * HH - z]; }

  groundSprite(i, x, y, u, v, code, t) {
    const w = this.w, k = w.kind[i];
    if (w.terrain[i] === 1) {
      const land = this.rotMask(w.mask(x, y, j => w.terrain[j] === 0));
      return Spr.waterTile([this.wcAt(u, v), this.wcAt(u + 1, v), this.wcAt(u + 1, v + 1), this.wcAt(u, v + 1)], land);
    }
    if (w.tunnel[i]) return Spr.grass(w.variant[i] & 3, this.rotMask(w.shoreMask(x, y)), code, this.band);
    switch (k) {
      case K.ROAD: case K.ROADPOWER: return Spr.road(this.rotMask(w.roadMask(x, y)), false, code);
      case K.RAIL: return Spr.rail(this.rotMask(w.railMask(x, y)), code);
      case K.RAILROAD: return Spr.railRoad(this.rotMask(w.roadMask(x, y)), this.rotMask(w.railMask(x, y)), code);
      case K.HIGHWAY: {
        const main = this.rotMask(w.mask(x, y, j => w.kind[j] === K.HIGHWAY || w.kind[j] === K.MOTORWAY));
        const side = this.rotMask(w.mask(x, y, j => w.isRoad(j)));
        return Spr.bigRoad('hw', main, side, code);
      }
      case K.MOTORWAY: {
        const main = this.rotMask(w.mask(x, y, j => w.kind[j] === K.MOTORWAY));
        const side = this.rotMask(w.mask(x, y, j => w.kind[j] === K.HIGHWAY));
        return Spr.bigRoad('mw', main, side, code);
      }
      case K.ZONE: {
        const z = w.zone[i];
        if (!w.level[i]) return Spr.zone(z, w.rubble[i], code, w.dense[i]);
        if (z === Z.PORT) return Spr.portGround(this.rotMask(w.waterDir(x, y)), code);
        if (z === Z.AIR) {
          const r = this.airRoles.get(i) || { role: 'b', axis: 'x' };
          let alongV = false, ends = 0;
          if (r.role === 'rw' || r.role === 'tw') {
            alongV = (r.axis === 'x') === (this.rot % 2 === 1);
            const isRw = (uu, vv) => { if (uu < 0 || vv < 0 || uu >= w.size || vv >= w.size) return false; const [a, b] = this.toWorld(uu, vv); const q = this.airRoles.get(w.idx(a, b)); return !!q && q.role === r.role; };
            if (!isRw(alongV ? u : u - 1, alongV ? v - 1 : v)) ends |= 1;
            if (!isRw(alongV ? u : u + 1, alongV ? v + 1 : v)) ends |= 2;
          }
          return Spr.airGround(r.role, w.level[i], alongV, ends, code);
        }
        return Spr.lot(z, code);
      }
      case K.BUILDING: return Spr.pad(BLD[w.bld[i]].ground, code);
      default:
        if (w.rubble[i]) return Spr.rubble(w.variant[i] % 2, code);
        return Spr.grass(w.variant[i] & 3, this.rotMask(w.shoreMask(x, y)), code, this.band);
    }
  }

  overlayColor(i) {
    const w = this.w, k = w.kind[i];
    const ramp = (v, r, min = 12) => (v < min ? null : r[Math.min(7, v >> 5)]);
    switch (this.overlay) {
      case 'power':
        if (k !== K.EMPTY) return w.powered[i] ? '#ffe600' : '#ff3030';
        return null;
      case 'water':
        if (w.terrain[i] === 1) return null;
        return w.watered[i] ? '#2f8cff' : (k === K.ZONE ? '#ff3030' : null);
      case 'pollution': return ramp(w.pollution[i], RAMP_BAD);
      case 'crime': return ramp(w.crime[i], RAMP_BAD);
      case 'traffic': return w.isWay(i) ? ramp(w.traffic[i], RAMP_BAD, 0) : null;
      case 'landvalue': return w.terrain[i] ? null : ramp(w.landValue[i], RAMP_GOOD, 0);
      case 'police': return ramp(w.covPolice[i], RAMP_COV, 1);
      case 'fire': return ramp(w.covFire[i], RAMP_COV, 1);
      case 'education': return ramp(Math.min(255, w.covEdu[i] * 0.6 + w.covLib[i] * 0.45 + w.covUni[i] * 0.35), RAMP_COV, 1);
      case 'university': return ramp(w.covUni[i], RAMP_COV, 1);
      case 'health': return ramp(w.covHealth[i], RAMP_COV, 1);
      case 'garbage':
        if (k === K.ZONE && w.level[i] && w.zone[i] <= 2 && this.garbageOn && w.covGarbage[i] < 30) return '#e53935';
        return ramp(w.covGarbage[i], RAMP_COV, 1);
      case 'transit': return ramp(w.covTransit[i], RAMP_COV, 1);
      case 'height': return w.terrain[i] ? null : RAMP_HEIGHT[Math.min(7, Math.floor(w.tileMax(i) / Math.max(1, w.maxH) * 7.99))];
    }
    return null;
  }

  // ---------- airport layout: runway, taxiway, apron and buildings depend on the shape of the zone ----------
  updateAirRoles() {
    const w = this.w;
    if (this.airVersion === w.version) return;
    this.airVersion = w.version;
    this.airRoles = new Map(); this.runways = [];
    const S = w.size, seen = new Uint8Array(w.n);
    const isAir = i => w.kind[i] === K.ZONE && w.zone[i] === Z.AIR;
    for (let s0 = 0; s0 < w.n; s0++) {
      if (seen[s0] || !isAir(s0)) continue;
      const comp = [s0]; seen[s0] = 1;
      for (let q = 0; q < comp.length; q++) {
        const i = comp[q], x = i % S, y = (i / S) | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1]) if (j >= 0 && !seen[j] && isAir(j)) { seen[j] = 1; comp.push(j); }
      }
      let x0 = S, y0 = S, x1 = 0, y1 = 0, lvl = 0;
      for (const i of comp) { const x = i % S, y = (i / S) | 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); lvl += w.level[i]; }
      const W = x1 - x0 + 1, Hh = y1 - y0 + 1, axis = W >= Hh ? 'x' : 'y';
      const long = Math.max(W, Hh), short = Math.min(W, Hh);
      const rowOf = i => (axis === 'x' ? ((i / S) | 0) - y0 : (i % S) - x0);
      const lastRow = short - 1;
      let towerSet = false;
      for (const i of comp) {
        let role = 'b';
        if (long >= 5 && short >= 3) {
          const r = rowOf(i);
          role = r === lastRow ? 'rw' : r === lastRow - 1 ? 'tw' : r === lastRow - 2 ? 'ap' : 'b';
        }
        this.airRoles.set(i, { role, axis });
      }
      // control tower: the first building tile (or apron tile in narrow airports)
      for (const want of ['b', 'ap']) {
        if (towerSet) break;
        for (const i of comp) { const r = this.airRoles.get(i); if (r.role === want && (want === 'b' || (i % S === x0 || ((i / S) | 0) === y0))) { r.role = 'tower'; towerSet = true; break; } }
      }
      if (long >= 5 && short >= 3) {
        const row = axis === 'x' ? y1 : x1;
        const level = lvl / comp.length;
        if (axis === 'x') this.runways.push({ a: [x0 + 0.6, row + 0.5], b: [x1 + 0.4, row + 0.5], level, len: W });
        else this.runways.push({ a: [row + 0.5, y0 + 0.6], b: [row + 0.5, y1 + 0.4], level, len: Hh });
      }
    }
  }

  // ---------- bridges: span length decides the style ----------
  updateBridges() {
    const w = this.w;
    if (this.bridgeVersion === w.version) return;
    this.bridgeVersion = w.version;
    const S = w.size, n = w.n;
    this.bAxis = new Uint8Array(n); this.bLen = new Uint16Array(n); this.bIdx = new Uint16Array(n);
    const isB0 = i => w.terrain[i] === 1 && w.isTrack(i);
    for (let i = 0; i < n; i++) {
      if (!isB0(i) || this.bAxis[i]) continue;
      const rail = w.kind[i] === K.RAIL, isB = j => isB0(j) && (w.kind[j] === K.RAIL) === rail;
      const x = i % S, y = (i / S) | 0, m = w.trackMask(x, y);
      const ax = (m & 10) && !(m & 5) ? 1 : 2;
      let s = 0;
      if (ax === 1) { while (x - s - 1 >= 0 && isB(i - s - 1)) s++; } else { while (y - s - 1 >= 0 && isB(i - (s + 1) * S)) s++; }
      const start = ax === 1 ? i - s : i - s * S, step = ax === 1 ? 1 : S;
      let L = 0;
      while (true) {
        const j = start + L * step;
        if (j >= n || !isB(j) || (ax === 1 && ((j / S) | 0) !== y) || (ax === 2 && j % S !== x)) break;
        L++;
      }
      for (let k = 0; k < L; k++) { const j = start + k * step; this.bAxis[j] = ax; this.bLen[j] = L; this.bIdx[j] = k; }
    }
  }
  deckZ(s, L) {
    if (L <= 2) return 3;
    return 2 + 14 * smooth(Math.min(1, Math.min(s, L - s) / 1.3));
  }
  // deck height at a world point on a bridge tile
  deckAt(i, wx, wy) {
    const ax = this.bAxis[i];
    if (!ax) return 0;
    const S = this.w.size, x = i % S, y = (i / S) | 0;
    const s = this.bIdx[i] + (ax === 1 ? wx - x : wy - y);
    return this.deckZ(U.clamp(s, 0, this.bLen[i]), this.bLen[i]);
  }
  drawBridge(x, y, i) {
    const g = this.g, w = this.w, ax = this.bAxis[i], L = this.bLen[i], k = this.bIdx[i];
    if (!ax) return;
    const kind = w.kind[i];
    const hwy = kind === K.HIGHWAY, mwy = kind === K.MOTORWAY, rail = kind === K.RAIL;
    const edge = mwy ? [0.0, 1.0] : hwy ? [0.03, 0.97] : rail ? [0.2, 0.8] : [0.13, 0.87];
    const asp = mwy ? [0.03, 0.97] : hwy ? [0.06, 0.94] : [0.2, 0.8];
    const x0 = ax === 1 ? x - k : x, y0 = ax === 2 ? y - k : y;
    const P = (s, l, z) => ax === 1 ? this.projW(x0 + s, y + l, z) : this.projW(x + l, y0 + s, z);
    const depth = l => { const [u, v] = ax === 1 ? this.ptToView(x0 + k + 0.5, y + l) : this.ptToView(x + l, y0 + k + 0.5); return u + v; };
    const [far, near] = depth(edge[0]) < depth(edge[1]) ? edge : [edge[1], edge[0]];
    const ln = (a, b, col, wd) => { g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); };
    const poly = (pts, col, stroke) => { g.beginPath(); pts.forEach((p, q) => q ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fillStyle = col; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = 0.5; g.stroke(); } };
    const s0 = k, s1 = k + 1, z0 = this.deckZ(s0, L), z1 = this.deckZ(s1, L), zm = this.deckZ(s0 + 0.5, L);
    const style = L <= 2 ? 'beam' : L <= 6 ? 'truss' : L <= 11 ? 'stay' : 'susp';
    // structure parameters
    const sp = L / 2, zP = this.deckZ(sp, L) + 62;
    const sT1 = Math.max(1.5, Math.round(L * 0.2) + 0.5), sT2 = L - sT1, zT = zm + 0 + 70 + Math.min(30, L * 2);
    const cable = s => {
      const top = 16 + 70 + Math.min(30, L * 2), mid = (sT1 + sT2) / 2, half = (sT2 - sT1) / 2;
      if (s <= sT1) return this.deckZ(s, L) + 2 + (top - this.deckZ(s, L) - 2) * (s / sT1);
      if (s >= sT2) return this.deckZ(s, L) + 2 + (top - this.deckZ(s, L) - 2) * ((L - s) / (L - sT2));
      return 25 + (top - 25) * Math.pow((s - mid) / half, 2);
    };
    void zT;
    const sideStructure = l => {
      if (style === 'truss') {
        const zt = s => this.deckZ(s, L) + 15 * smooth(Math.min(1, Math.min(s, L - s) / 0.6));
        const col = '#4f6f7a';
        ln(P(s0, l, zt(s0)), P(s1, l, zt(s1)), col, 1.6);
        if (k > 0) ln(P(s0, l, z0 + 1), P(s0, l, zt(s0)), col, 1);
        ln(P(s0, l, z0 + 1), P(s0 + 0.5, l, zt(s0 + 0.5)), col, 1);
        ln(P(s0 + 0.5, l, zt(s0 + 0.5)), P(s1, l, z1 + 1), col, 1);
      } else if (style === 'stay') {
        if (s0 <= sp && sp < s1 + 1e-6 && Math.abs(sp - s0 - 0.5) <= 0.5) ln(P(sp, l, 0), P(sp, l, zP + 6), '#eceff1', 3.4);
        for (let q = 1; q * 0.5 < L / 2 - 0.2; q++) for (const dir of [-1, 1]) {
          const sa = sp + dir * q * 0.5;
          if (sa < s0 || sa >= s1) continue;
          ln(P(sp, l, zP - q * 2.2), P(sa, l, this.deckZ(sa, L) + 1), 'rgba(240,240,240,0.9)', 0.6);
        }
      } else if (style === 'susp') {
        for (const st of [sT1, sT2]) if (st >= s0 && st < s1) ln(P(st, l, 0), P(st, l, cable(st) + 6), '#b23a2e', 3.2);
        g.strokeStyle = '#c0392b'; g.lineWidth = 1.3; g.beginPath();
        for (let q = 0; q <= 6; q++) { const s = s0 + q / 6, p = P(s, l, cable(s)); q ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
        g.stroke();
        for (let q = 0; q < 4; q++) { const s = s0 + (q + 0.5) / 4; if (s > sT1 && s < sT2) ln(P(s, l, this.deckZ(s, L) + 2), P(s, l, cable(s)), 'rgba(160,50,40,0.8)', 0.5); }
      }
    };
    // piers
    const hasPylonHere = (style === 'stay' && sp >= s0 && sp < s1) || (style === 'susp' && ((sT1 >= s0 && sT1 < s1) || (sT2 >= s0 && sT2 < s1)));
    if (!hasPylonHere && (L <= 2 || k % 2 === 0 || style === 'beam' || style === 'truss')) {
      for (const l of [0.32, 0.68]) ln(P(s0 + 0.5, l, -1), P(s0 + 0.5, l, zm - 2), '#9a9a9a', 3);
    }
    // far side
    sideStructure(far);
    ln(P(s0, far, z0 + 2.5), P(s1, far, z1 + 2.5), '#e0e0e0', 0.9);
    // deck
    poly([P(s0, edge[0], z0), P(s1, edge[0], z1), P(s1, edge[1], z1), P(s0, edge[1], z0)], rail ? '#8a8072' : mwy || hwy ? '#8f8f8f' : '#a8a8a8');
    if (rail) {
      for (let q = 0; q < 6; q++) { const sa = s0 + (q + 0.5) / 6, za = this.deckZ(sa, L); ln(P(sa, 0.3, za + 0.4), P(sa, 0.7, za + 0.4), '#5d4037', 1.4); }
      for (const l of [0.4, 0.6]) ln(P(s0, l, z0 + 1), P(s1, l, z1 + 1), '#cfd8dc', 0.9);
    } else poly([P(s0, asp[0], z0 + 0.1), P(s1, asp[0], z1 + 0.1), P(s1, asp[1], z1 + 0.1), P(s0, asp[1], z0 + 0.1)], '#555a60');
    g.setLineDash([2.5, 2.5]);
    if (rail) { /* no lane markings */ } else if (mwy) { for (const l of [0.2, 0.35, 0.65, 0.8]) ln(P(s0, l, z0 + 0.2), P(s1, l, z1 + 0.2), 'rgba(255,255,255,0.8)', 0.6); }
    else if (hwy) { for (const l of [0.28, 0.72]) ln(P(s0, l, z0 + 0.2), P(s1, l, z1 + 0.2), 'rgba(255,255,255,0.8)', 0.6); }
    else ln(P(s0, 0.5, z0 + 0.2), P(s1, 0.5, z1 + 0.2), 'rgba(255,230,140,0.9)', 0.7);
    g.setLineDash([]);
    if (hwy || mwy) { ln(P(s0, 0.5, z0 + 1.5), P(s1, 0.5, z1 + 1.5), '#cfcfcf', 1.4); }
    // near girder face and railing
    poly([P(s0, near, z0), P(s1, near, z1), P(s1, near, z1 - 3.5), P(s0, near, z0 - 3.5)], '#6f7980');
    if (style === 'stay' || style === 'susp') { // cross beams of pylons
      for (const st of style === 'stay' ? [sp] : [sT1, sT2]) if (st >= s0 && st < s1) {
        const top = style === 'stay' ? zP + 4 : cable(st) + 4;
        ln(P(st, edge[0], top), P(st, edge[1], top), style === 'stay' ? '#eceff1' : '#b23a2e', 2.4);
        if (style === 'susp') ln(P(st, edge[0], top * 0.62), P(st, edge[1], top * 0.62), '#b23a2e', 2);
      }
    }
    ln(P(s0, near, z0 + 2.5), P(s1, near, z1 + 2.5), '#eeeeee', 0.9);
    sideStructure(near);
  }

  // ---------- ships ----------
  updateShips(dt) {
    const w = this.w, S = w.size;
    if (this.shipVersion !== w.version) {
      this.shipVersion = w.version;
      const comp = new Int32Array(w.n).fill(-1), sizes = [];
      for (let s0 = 0; s0 < w.n; s0++) {
        if (comp[s0] >= 0 || !w.terrain[s0]) continue;
        const id = sizes.length, q = [s0]; comp[s0] = id;
        for (let k = 0; k < q.length; k++) {
          const i = q[k], x = i % S, y = (i / S) | 0;
          for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1]) if (j >= 0 && comp[j] < 0 && w.terrain[j]) { comp[j] = id; q.push(j); }
        }
        sizes.push(q.length);
      }
      const port = new Float32Array(sizes.length), boats = new Float32Array(sizes.length);
      for (let i = 0; i < w.n; i++) {
        const k = w.kind[i];
        const isPort = k === K.ZONE && w.zone[i] === Z.PORT && w.level[i];
        const isMarina = k === K.BUILDING && (BLD[w.bld[i]].key === 'marina' || BLD[w.bld[i]].key === 'seaport');
        if (!isPort && !isMarina) continue;
        const x = i % S, y = (i / S) | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1]) {
          if (j < 0 || comp[j] < 0) continue;
          if (isPort) port[comp[j]] += w.level[i];
          else boats[comp[j]] += BLD[w.bld[i]].key === 'seaport' ? 3 : 0.5;
        }
      }
      this.waterComp = comp;
      const want = [];
      for (let c = 0; c < sizes.length; c++) {
        if (sizes[c] < 12) continue;
        const cargo = Math.min(10, Math.ceil(port[c] / 8)), sail = Math.min(8, Math.ceil(boats[c])), ferry = port[c] > 0 && sizes[c] > 150 ? 1 : 0;
        const fun = sizes[c] >= 40 ? Math.min(4, 1 + Math.floor(sizes[c] / 160)) : 0; // small boats on every bigger lake
        if (cargo + sail + ferry + fun) want.push([c, cargo, sail, ferry, fun]);
      }
      const sig = want.map(a => a.join(',')).join(';');
      if (sig !== this.shipSig) {
        this.shipSig = sig;
        this.ships = [];
        for (const [c, cargo, sail, ferry, fun] of want) {
          const tiles = [];
          for (let i = 0; i < w.n; i++) if (comp[i] === c) tiles.push(i);
          const add = (type, n) => { for (let k = 0; k < n; k++) { const i = tiles[(Math.random() * tiles.length) | 0]; this.ships.push({ x: i % S, y: (i / S) | 0, nx: i % S, ny: (i / S) | 0, prog: 1, type, seed: (Math.random() * 99) | 0, speed: type === 2 ? 0.5 : type === 3 ? 0.8 : 0.35, wait: 0, dx: 1, dy: 0 }); } };
          add(0, cargo); add(2, sail); add(1, ferry); add(3, fun);
        }
      }
    }
    for (const sh of this.ships) {
      if (sh.wait > 0) { sh.wait -= dt; continue; }
      sh.prog += dt * sh.speed;
      while (sh.prog >= 1) {
        sh.prog -= 1;
        sh.x = sh.nx; sh.y = sh.ny;
        const isW = (x, y) => w.inb(x, y) && w.terrain[w.idx(x, y)] === 1;
        const opts = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => isW(sh.x + dx, sh.y + dy) && !(dx === -sh.dx && dy === -sh.dy));
        let d;
        if (isW(sh.x + sh.dx, sh.y + sh.dy) && Math.random() < 0.75) d = [sh.dx, sh.dy];
        else if (opts.length) d = opts[(Math.random() * opts.length) | 0];
        else if (isW(sh.x - sh.dx, sh.y - sh.dy)) d = [-sh.dx, -sh.dy];
        else { sh.prog = 0; break; }
        sh.dx = d[0]; sh.dy = d[1]; sh.nx = sh.x + d[0]; sh.ny = sh.y + d[1];
        if (sh.type === 0 && Math.random() < 0.25) { // stop at the quay for loading
          const nearPort = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => w.inb(sh.x + a, sh.y + b) && w.zone[w.idx(sh.x + a, sh.y + b)] === Z.PORT && w.kind[w.idx(sh.x + a, sh.y + b)] === K.ZONE);
          if (nearPort) sh.wait = 3 + Math.random() * 4;
        }
      }
    }
  }
  // ---------- trains ----------
  updateTrains(dt) {
    const w = this.w, S = w.size;
    if (this.trainVersion !== w.version) {
      this.trainVersion = w.version;
      const comp = new Int32Array(w.n).fill(-1), nets = [];
      this.stationAdj = new Set();
      for (let s0 = 0; s0 < w.n; s0++) {
        if (comp[s0] >= 0 || !w.isRail(s0)) continue;
        const id = nets.length, q = [s0]; comp[s0] = id; let st = 0, border = false;
        for (let k = 0; k < q.length; k++) {
          const i = q[k], x = i % S, y = (i / S) | 0;
          if (x === 0 || y === 0 || x === S - 1 || y === S - 1) border = true;
          for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1]) {
            if (j < 0) continue;
            if (w.kind[j] === K.BUILDING && (BLD[w.bld[j]].key === 'trainstation' || BLD[w.bld[j]].key === 'grandstation')) { st++; this.stationAdj.add(i); }
            if (comp[j] < 0 && w.isRail(j)) { comp[j] = id; q.push(j); }
          }
        }
        nets.push({ tiles: q, st, border });
      }
      const want = nets.map((nw, c) => [c, nw.tiles.length < 4 ? 0 : nw.st ? Math.min(6, 1 + Math.floor(nw.tiles.length / 30) + Math.min(2, Math.floor(nw.st / 4))) : nw.border ? 1 : 0]);
      const sig = want.map(a => a.join(',')).join(';') + '|' + nets.map(nw => nw.tiles.length).join(',');
      if (sig !== this.trainSig) {
        this.trainSig = sig; this.trains = [];
        for (const [c, cnt] of want) for (let k = 0; k < cnt; k++) {
          const tl = nets[c].tiles, i = tl[(Math.random() * tl.length) | 0];
          const m = w.railMask(i % S, (i / S) | 0), dirs = [0, 1, 2, 3].filter(d => m & (1 << d));
          this.trains.push({ path: [{ i, a: -1, b: dirs.length ? dirs[(Math.random() * dirs.length) | 0] : -1 }], s: 0, wait: 0,
            freight: Math.random() < 0.4, cars: 3 + ((Math.random() * 3) | 0), seed: (Math.random() * 999) | 0 });
        }
      }
    }
    const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
    for (const tr of this.trains) {
      if (tr.wait > 0) { tr.wait -= dt; continue; }
      let head = tr.path[tr.path.length - 1];
      const slow = this.stationAdj.has(head.i);
      tr.s += dt * (slow ? 0.45 : 1.1);
      let guard = 0;
      while (tr.s >= this.segLen(head) && guard++ < 4) {
        if (head.b < 0) { this.reverseTrain(tr); head = tr.path[tr.path.length - 1]; continue; }
        tr.s -= this.segLen(head);
        const x = head.i % S, y = (head.i / S) | 0, nx = x + DX[head.b], ny = y + DY[head.b];
        if (!w.inb(nx, ny) || !w.isRail(w.idx(nx, ny))) { head.b = -1; tr.s = this.segLen(head); continue; }
        const j = w.idx(nx, ny), a = (head.b + 2) % 4, m = w.railMask(nx, ny);
        const opts = [0, 1, 2, 3].filter(d => d !== a && (m & (1 << d)));
        const b = opts.includes((a + 2) % 4) && Math.random() < 0.75 ? (a + 2) % 4 : opts.length ? opts[(Math.random() * opts.length) | 0] : -1;
        head = { i: j, a, b }; tr.path.push(head);
        if (this.stationAdj.has(j) && Math.random() < 0.5) tr.wait = 2 + Math.random() * 3;
        const need = tr.cars * 0.45 + 2;
        let tot = 0; for (let k = tr.path.length - 1; k >= 0; k--) { tot += this.segLen(tr.path[k]); if (tot > need) { tr.path.splice(0, k); break; } }
      }
    }
  }
  segLen(e) { return e.a < 0 || e.b < 0 ? 0.5 : 1; }
  // point and direction on a path element (world coordinates)
  segPoint(e, p) {
    const S = this.w.size, x = e.i % S, y = (e.i / S) | 0;
    const E = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], c = [0.5, 0.5];
    let P, dx, dy;
    if (e.a < 0 && e.b < 0) { P = c; dx = 1; dy = 0; }
    else if (e.a < 0) { const q = p / 0.5, t = E[e.b]; P = [c[0] + (t[0] - c[0]) * q, c[1] + (t[1] - c[1]) * q]; dx = t[0] - c[0]; dy = t[1] - c[1]; }
    else if (e.b < 0) { const q = p / 0.5, f = E[e.a]; P = [f[0] + (c[0] - f[0]) * q, f[1] + (c[1] - f[1]) * q]; dx = c[0] - f[0]; dy = c[1] - f[1]; }
    else {
      const f = E[e.a], t = E[e.b], q = p;
      P = [(1 - q) * (1 - q) * f[0] + 2 * (1 - q) * q * c[0] + q * q * t[0], (1 - q) * (1 - q) * f[1] + 2 * (1 - q) * q * c[1] + q * q * t[1]];
      dx = 2 * (1 - q) * (c[0] - f[0]) + 2 * q * (t[0] - c[0]); dy = 2 * (1 - q) * (c[1] - f[1]) + 2 * q * (t[1] - c[1]);
    }
    const l = Math.hypot(dx, dy) || 1;
    return [x + P[0], y + P[1], dx / l, dy / l];
  }
  trainPos(tr, dist) {
    let k = tr.path.length - 1, p = tr.s - dist;
    while (p < 0 && k > 0) { k--; p += this.segLen(tr.path[k]); }
    if (p < 0) p = 0;
    return { k, p: Math.min(p, this.segLen(tr.path[k])) };
  }
  reverseTrain(tr) {
    const { k, p } = this.trainPos(tr, tr.cars * 0.45);
    tr.path = tr.path.slice(k).reverse().map(e => ({ i: e.i, a: e.b, b: e.a }));
    tr.s = this.segLen(tr.path[tr.path.length - 1]) - p;
    if (tr.path.length === 1 && tr.path[0].b < 0 && tr.path[0].a < 0) tr.s = 0;
  }
  trainsByTile() {
    const map = new Map(), S = this.w.size;
    this.trainNear = new Set();
    for (const tr of this.trains) {
      for (let c = 0; c <= tr.cars; c++) {
        const { k, p } = this.trainPos(tr, c * 0.45);
        const [fx, fy, dx, dy] = this.segPoint(tr.path[k], p);
        const i = Math.floor(fy) * S + Math.floor(fx);
        if (!map.has(i)) map.set(i, []);
        map.get(i).push([tr, c, fx, fy, dx, dy]);
        this.trainNear.add(i);
      }
    }
    return map;
  }
  drawTrainCar(tr, c, fx, fy, dx, dy, i) {
    const w = this.w;
    if (w.tunnel[i]) return;
    const [u, v] = this.ptToView(fx, fy), [du, dv] = this.dirToView(dx, dy);
    const gz = w.terrain[i] === 1 ? this.deckAt(i, fx, fy) + 0.5 : this.heightAtView(u, v) * HZ;
    const type = c === 0 ? 'loco' : tr.freight ? 'freight' : 'coach';
    Spr.drawVehicle(this.g, u, v, gz, du, dv, type, tr.freight ? ['#c62828', '#1565c0', '#2e7d32', '#ef6c00', '#6d4c41'][(tr.seed + c) % 5] : '#eceff1', tr.seed);
    if (this.nightOn) {
      const p = this.projV(u, v, gz + 3);
      if (c === 0) this.addLight(p[0] + du * 4, p[1], 9, 'rgba(255,240,200,0.7)'); else this.addLight(p[0], p[1], 6, 'rgba(255,220,140,0.45)');
    }
  }
  // stone portal where a road or railway enters a hill
  drawPortal(x, y, i, dirBit) {
    const w = this.w, DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
    const [du, dv] = this.dirToView(DX[dirBit], DY[dirBit]);
    if (du + dv <= 0) return; // faces away from the viewer
    const ex = x + 0.5 + DX[dirBit] * 0.5, ey = y + 0.5 + DY[dirBit] * 0.5;
    const [u, v] = this.ptToView(ex, ey), z = w.heightAt(ex, ey) * HZ;
    const k = w.kind[i], width = k === K.MOTORWAY ? 1 : k === K.HIGHWAY ? 0.92 : k === K.RAIL ? 0.5 : 0.66;
    Spr.drawPortal(this.g, u, v, z, du, dv, width);
  }
  shipsByTile() {
    const map = new Map(), S = this.w.size;
    for (const sh of this.ships) {
      const fx = sh.x + 0.5 + (sh.nx - sh.x) * Math.min(1, sh.prog), fy = sh.y + 0.5 + (sh.ny - sh.y) * Math.min(1, sh.prog);
      const i = Math.floor(fy) * S + Math.floor(fx);
      if (!map.has(i)) map.set(i, []);
      map.get(i).push([sh, fx, fy]);
    }
    return map;
  }
  drawShipAt(sh, fx, fy) {
    const [u, v] = this.ptToView(fx, fy), [du, dv] = this.dirToView(sh.dx, sh.dy);
    const g = this.g;
    if (this.cam.z >= 0.45) { // wake
      const a = this.projV(u - du * 0.4, v - dv * 0.4, 0), b = this.projV(u - du * 1.1, v - dv * 1.1, 0);
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    }
    Spr.drawShip(g, u, v, 0, du, dv, sh.type, sh.seed);
  }

  render(t) {
    const g = this.g, cv = this.cv, w = this.w, S = w.size, z = this.cam.z * this.dpr;
    const dt = this.lastT ? Math.min(0.25, t - this.lastT) : 0; this.lastT = t;
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (!this.bgGrad || this.bgH !== cv.height) {
      this.bgH = cv.height; this.bgGrad = g.createLinearGradient(0, 0, 0, cv.height);
      this.bgGrad.addColorStop(0, '#1d3247'); this.bgGrad.addColorStop(1, '#0e1823');
    }
    g.fillStyle = this.bgGrad; g.fillRect(0, 0, cv.width, cv.height);
    g.setTransform(z, 0, 0, z, cv.width / 2 - this.cam.x * z, cv.height / 2 - this.cam.y * z);
    const vw = cv.width / z, vh = cv.height / z;
    const left = this.cam.x - vw / 2, right = this.cam.x + vw / 2, top = this.cam.y - vh / 2, bottom = this.cam.y + vh / 2;
    this.updateBridges();
    this.updateAirRoles();
    this.updateWater();
    this.updateShips(dt);
    this.updateTrains(dt);
    const trains = this.trainsByTile();
    this.subwayView = !!this.subwayTool || this.overlay === 'transit';
    const balloons = [];
    const env = this.env, hi = env.detail === 'high', mid = env.detail !== 'low';
    this.nightOn = env.night > 0.05;
    this.dl = []; this.lights = [];
    const ships = this.shipsByTile();

    this.drawSlab();

    const dMin = Math.max(0, Math.floor(top / HH) - 2);
    const dMax = Math.min(2 * S - 2, Math.ceil((bottom + w.maxH * HZ + 220) / HH));
    const range = (d, m) => {
      const x0 = Math.max(0, d - S + 1), x1 = Math.min(S - 1, d);
      const xa = Math.floor((left / HW + d) / 2) - m, xb = Math.ceil((right / HW + d) / 2) + m;
      return [Math.max(x0, xa), Math.min(x1, xb)];
    };
    const ov = this.overlay !== 'none' || this.subwayView;
    const pv = this.preview;
    const previewSet = new Map();
    if (pv && pv.tiles) for (const p of pv.tiles) { const [u, v] = this.toView(p.x, p.y); previewSet.set(v * S + u, p.tunnel ? 2 : p.ok); }
    if (pv && pv.building) {
      const b = pv.building;
      for (let dy = 0; dy < b.def.size; dy++) for (let dx = 0; dx < b.def.size; dx++) {
        if (!w.inb(b.x + dx, b.y + dy)) continue;
        const [u, v] = this.toView(b.x + dx, b.y + dy); previewSet.set(v * S + u, b.ok);
      }
    }

    const groundRow = d => {
      if (d > 2 * S - 2) return;
      const [x0, x1] = range(d, 1);
      for (let u = x0; u <= x1; u++) {
        const v = d - u, [x, y] = this.toWorld(u, v), i = y * S + x;
        const gm = this.tileGeom(u, v);
        const b = gm.base;
        this.band = !w.maxH ? 0 : b <= 3 ? 0 : b <= 6 ? 1 : b <= 9 ? 2 : b <= 12 ? 3 : 4;
        this.blit(this.groundSprite(i, x, y, u, v, gm.code, t), u, v, gm.base * HZ);
        if (w.terrain[i] === 1) {
          const land = w.mask(x, y, j => w.terrain[j] === 0);
          if (land && this.cam.z >= 0.4 && mid) this.drawFoam(u, v, this.rotMask(land), t);
          if (hi && this.cam.z >= 0.5 && !w.isWay(i)) this.glint(u, v, i, t);
        } else if (mid && !ov) this.castShadows(u, v, gm, S);
        if (this.overlay !== 'none') { const c = this.overlayColor(i); if (c) { g.globalAlpha = 0.6; this.blit(Spr.tint(c, gm.code), u, v, gm.base * HZ); g.globalAlpha = 1; } }
        const pk = previewSet.get(v * S + u);
        if (pk !== undefined) this.diamond(u, v, gm, pk === 2 ? 'rgba(80,160,255,0.55)' : pk ? 'rgba(120,255,140,0.45)' : 'rgba(255,70,70,0.5)');
      }
    };
    const detail = this.cam.z >= 0.4;
    const bolts = [], helis = [];
    const objectRow = d => {
      const [x0, x1] = range(d, 4);
      if (this.cam.z >= 0.5 && !ov) {
        const [c0, c1] = range(d, 1);
        for (let u = c0; u <= c1; u++) {
          const v = d - u, [x, y] = this.toWorld(u, v), i = y * S + x;
          if (w.tunnel[i]) continue;
          if (w.isWay(i) && w.traffic[i] > 25 && !w.terrain[i]) this.drawCars(u, v, x, y, i, t);
          if (mid && w.isRoad(i) && !w.terrain[i] && this.cam.z >= 0.55) this.drawStreet(u, v, x, y, i, t, hi);
        }
      }
      if (ov) g.globalAlpha = 0.45;
      for (let u = x0; u <= x1; u++) {
        const v = d - u, [x, y] = this.toWorld(u, v), i = y * S + x, k = w.kind[i];
        let h = 8, gm = null;
        const tl = trains.get(i);
        if (w.terrain[i] === 1) {
          const list = ships.get(i);
          if (list) for (const [sh, fx, fy] of list) this.drawShipAt(sh, fx, fy);
          if (w.isTrack(i)) {
            this.drawBridge(x, y, i);
            if (this.cam.z >= 0.5 && !ov && w.isWay(i) && w.traffic[i] > 25) this.drawCars(u, v, x, y, i, t);
          }
          if (tl && detail) for (const e of tl) this.drawTrainCar(...e, i);
        } else if (w.tunnel[i]) {
          if (w.trees[i]) this.oblit(Spr.trees(w.trees[i], w.variant[i] & 7), u, v, this.heightAtView(u + 0.5, v + 0.5) * HZ);
          const m = w.trackMask(x, y), DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
          for (let b = 0; b < 4; b++) if (m & (1 << b)) { const j = w.idx(x + DX[b], y + DY[b]); if (!w.tunnel[j]) this.drawPortal(x, y, i, b); }
        } else if (k === K.RAIL || k === K.RAILROAD) {
          if (tl && detail) for (const e of tl) this.drawTrainCar(...e, i);
          if (k === K.RAILROAD && detail) this.crossing(u, v, x, y, i, t);
        } else if (k === K.EMPTY) {
          if (w.trees[i]) this.oblit(Spr.trees(w.trees[i], w.variant[i] & 7), u, v, this.heightAtView(u + 0.5, v + 0.5) * HZ);
        } else if (k === K.ZONE) {
          const L = w.level[i];
          if (L) {
            gm = this.tileGeom(u, v);
            const z0 = w.zone[i];
            if (gm.top > gm.base) this.platform(u, v, 1, gm.base, gm.top, Spr.LOT[z0]);
            let s = null;
            if (z0 === Z.PORT) { const wd = w.waterDir(x, y); s = Spr.portBld(L, wd !== 0, wd, w.variant[i], this.rot); }
            else if (z0 === Z.AIR) {
              const r = this.airRoles.get(i);
              if (r && (r.role === 'ap' || r.role === 'b' || r.role === 'tower')) s = Spr.airBld(r.role, L, r.axis, w.variant[i], this.rot);
              if (r && r.role === 'tower' && L >= 2) helis.push([u + 0.5, v + 0.5, gm.top * HZ + 4, i]);
            } else s = Spr.zoneBld(z0, L, w.variant[i], this.rot);
            const seen = this.seenLevel[i];
            if (seen !== 255 && L > seen && (L >= 3 || (z0 <= 3 && L >= 2))) this.constructions.set(i, t);
            this.seenLevel[i] = L;
            if (s) {
              this.oblit(s, u, v, gm.top * HZ);
              const c0 = this.constructions.get(i);
              if (c0 !== undefined) { if (t - c0 > 14) this.constructions.delete(i); else if (detail) this.crane(u, v, gm.top * HZ, s.extra * 0.75, t, i); }
              if (mid && detail && this.garbageOn && z0 <= 2 && w.covGarbage[i] < 30) this.trashBags(u, v, gm.top * HZ, w.variant[i]);
              h = s.extra * 0.6 + gm.top * HZ;
              if (detail && s.meta.chimneys) this.smoke(u, v, gm.top * HZ, s.meta.chimneys, t, w.variant[i]);
            }
            if (!w.powered[i]) bolts.push([u + 0.5, v + 0.5, h]);
          }
        } else if (k === K.POWER || k === K.ROADPOWER) {
          this.oblit(Spr.poles(this.rotMask(w.powerMask(x, y))), u, v, this.heightAtView(u + 0.5, v + 0.5) * HZ);
        } else if (k === K.BUILDING) {
          const a = w.anchor[i], ax = a % S, ay = (a / S) | 0, def = BLD[w.bld[i]], n = def.size;
          const p1 = this.ptToView(ax, ay), p2 = this.ptToView(ax + n, ay + n);
          const vx0 = Math.min(p1[0], p2[0]), vy0 = Math.min(p1[1], p2[1]);
          if (u === vx0 + n - 1 && v === vy0 + n - 1) {
            const [mn, mx] = w.areaRange(ax, ay, n);
            if (mx > mn) this.platform(vx0, vy0, n, mn, mx, Spr.PAD_COL[def.ground] || '#a9aaa4');
            const s = Spr.building(def.key, this.rot), lift = mx * HZ;
            this.oblit(s, vx0, vy0, lift);
            if (hi && def.cat === 'parks' && this.cam.z >= 0.7) this.parkWalkers(vx0, vy0, n, lift, t, a);
            if (hi && this.cam.z >= 0.7 && (def.key === 'busstop' || def.key === 'subwaystation' || def.key === 'trainstation' || def.reward || def.cat === 'leisure') && !ov) this.crowd(vx0, vy0, n, lift, t, a, def.key);
            if (def.key === 'balloon') balloons.push([vx0 + 1, vy0 + 1, lift, a]);
            if (def.key === 'ferriswheel' && detail && !ov) this.wheelCabins(vx0, vy0, lift, t);
            if (this.nightOn && (def.cat === 'parks' || def.reward || def.cat === 'leisure')) for (let k = 0; k < n; k++) { const p = this.projV(vx0 + (k + 0.5) * 1, vy0 + n / 2, lift + 10); this.addLight(p[0], p[1], 14, 'rgba(255,220,150,0.5)'); }
            if (detail && s.meta.chimneys && w.powered[a]) this.smoke(vx0, vy0, lift, s.meta.chimneys, t, w.variant[a]);
            if (s.meta.hub) this.blades(vx0, vy0, lift, s.meta.hub, t, w.variant[a]);
            if (s.meta.mill) this.millSails(vx0, vy0, lift, s.meta.mill, t);
            if (s.meta.race && detail && !ov) this.raceCars(ax, ay, lift, s.meta.race, t);
            if (s.meta.coaster && detail && !ov) this.coasterCars(ax, ay, lift, s.meta.coaster, t);
            if (s.meta.runway && detail) this.planes(vx0, vy0, lift, s.meta.runway, t, w.variant[a]);
            if (s.meta.heli && w.powered[a]) for (const hp of s.meta.heli) helis.push([vx0 + hp[0], vy0 + hp[1], lift + hp[2], a]);
            if (!w.powered[a] && !def.power && !def.reward && def.cat !== 'parks') bolts.push([vx0 + n / 2, vy0 + n / 2, s.extra * 0.6 + lift]);
          }
          h = 20;
        }
        else if (tl && detail) for (const e of tl) this.drawTrainCar(...e, i);
        if (w.fire[i]) { const fz = gm ? gm.top * HZ : this.heightAtView(u + 0.5, v + 0.5) * HZ; this.fireTruck(x, y, u, v, i, fz, t); this.drawFire(u, v, t, h, fz); }
      }
      g.globalAlpha = 1;
    };
    groundRow(dMin);
    for (let d = dMin; d <= dMax; d++) {
      groundRow(d + 1);
      objectRow(d);
    }

    // sky: planes, helicopters, birds and weather
    if (detail && !ov) {
      for (const rw of this.runways) this.runwayPlanes(rw, t);
      helis.slice(0, 8).forEach(([u, v, z0, id]) => this.helicopter(u, v, z0, id, t));
      if (hi && env.night < 0.5 && this.cam.z >= 0.5) this.birds(t);
      for (const b of balloons) this.balloonFlight(b, t);
    }
    if (this.subwayView) this.drawSubway(dMin, dMax, range, t);
    if (!ov) this.drawWeather(t);
    if (!ov) this.applyNight(z);
    if (mid) this.vignette();

    // building ghost
    if (pv && pv.building && w.inb(pv.building.x, pv.building.y)) {
      const b = pv.building, n = b.def.size;
      const p1 = this.ptToView(b.x, b.y), p2 = this.ptToView(b.x + n, b.y + n);
      const [, mx] = w.areaRange(U.clamp(b.x, 0, S - n), U.clamp(b.y, 0, S - n), n);
      g.globalAlpha = 0.6;
      this.blit(Spr.building(b.def.key, this.rot), Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]), mx * HZ);
      g.globalAlpha = 1;
    }
    if (this.hover && w.inb(this.hover.x, this.hover.y) && !(pv && pv.building)) {
      const [u, v] = this.toView(this.hover.x, this.hover.y);
      this.diamond(u, v, this.tileGeom(u, v), null, '#ffffff');
    }
    if (Math.floor(t * 2) % 2 === 0) for (const [bx, by, bh] of bolts) this.bolt(bx, by, bh);
  }

  vignette() {
    const g = this.g, cv = this.cv;
    if (!this.vg || this.vgW !== cv.width || this.vgH !== cv.height) {
      this.vgW = cv.width; this.vgH = cv.height;
      const r = Math.hypot(cv.width, cv.height) / 2;
      this.vg = g.createRadialGradient(cv.width / 2, cv.height / 2, r * 0.55, cv.width / 2, cv.height / 2, r);
      this.vg.addColorStop(0, 'rgba(10,20,30,0)'); this.vg.addColorStop(1, 'rgba(10,20,30,0.32)');
    }
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = this.vg; g.fillRect(0, 0, cv.width, cv.height); g.restore();
  }
  // subway tunnels are only visible while the subway tool or the public transport overlay is selected
  drawSubway(dMin, dMax, range, t) {
    const w = this.w, g = this.g, S = w.size, E = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
    g.lineCap = 'round';
    for (let d = dMin; d <= dMax; d++) {
      const [x0, x1] = range(d, 1);
      for (let u = x0; u <= x1; u++) {
        const v = d - u, [x, y] = this.toWorld(u, v), i = y * S + x;
        if (!w.subway[i]) continue;
        const m = this.rotMask(w.subwayMask(x, y)), z = this.heightAtView(u + 0.5, v + 0.5) * HZ;
        const c = this.projV(u + 0.5, v + 0.5, z + 1);
        for (const [col, wd] of [['rgba(40,10,60,0.7)', 6], ['#b347e6', 3.2]]) {
          g.strokeStyle = col; g.lineWidth = wd; g.beginPath();
          let any = false;
          for (let b = 0; b < 4; b++) if (m & (1 << b)) { const e = this.projV(u + E[b][0], v + E[b][1], this.heightAtView(u + E[b][0], v + E[b][1]) * HZ + 1); g.moveTo(c[0], c[1]); g.lineTo(e[0], e[1]); any = true; }
          if (!any) { g.moveTo(c[0] - 0.1, c[1]); g.lineTo(c[0] + 0.1, c[1]); }
          g.stroke();
        }
        if (w.kind[i] === K.BUILDING && BLD[w.bld[i]].key === 'subwaystation') {
          g.fillStyle = w.covTransit[i] ? '#ffffff' : '#ff8a80'; g.beginPath(); g.arc(c[0], c[1], 6, 0, Math.PI * 2); g.fill();
          g.strokeStyle = '#7b1fa2'; g.lineWidth = 2; g.stroke();
          g.fillStyle = '#7b1fa2'; g.font = 'bold 8px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('U', c[0], c[1] + 0.5);
        } else if (((i * 7 + Math.floor(t * 1.5)) % 9) === 0) { g.fillStyle = '#fff59d'; g.beginPath(); g.arc(c[0], c[1], 2, 0, Math.PI * 2); g.fill(); }
      }
    }
    g.lineCap = 'butt'; g.textAlign = 'start'; g.textBaseline = 'alphabetic';
  }
  // a tower crane next to a building that is growing
  crane(u, v, z0, hgt, t, i) {
    const g = this.g, side = i % 2 ? 1 : 0;
    const bu = side ? u + 0.92 : u + 0.08, bv = side ? v + 0.08 : v + 0.92;
    const base = this.projV(bu, bv, z0), top = this.projV(bu, bv, z0 + hgt + 16);
    g.strokeStyle = '#f9a825'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(base[0], base[1]); g.lineTo(top[0], top[1]); g.stroke();
    g.lineWidth = 0.5; g.beginPath();
    for (let k = 0; k < hgt + 16; k += 4) { const a = this.projV(bu, bv, z0 + k); g.moveTo(a[0] - 1.2, a[1]); g.lineTo(a[0] + 1.2, a[1] - 3); }
    g.stroke();
    const ang = Math.sin(t * 0.4 + i) * 0.9, ju = Math.cos(ang), jv = Math.sin(ang);
    const j1 = this.projV(bu + ju * 0.7, bv + jv * 0.7, z0 + hgt + 16), j0 = this.projV(bu - ju * 0.25, bv - jv * 0.25, z0 + hgt + 16);
    g.strokeStyle = '#f9a825'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(j0[0], j0[1]); g.lineTo(j1[0], j1[1]); g.stroke();
    g.fillStyle = '#616161'; g.fillRect(j0[0] - 1.5, j0[1] - 1, 3, 3);
    const hk = this.projV(bu + ju * 0.5, bv + jv * 0.5, z0 + hgt + 16), hl = 10 + Math.sin(t * 0.7 + i) * 5;
    g.strokeStyle = '#424242'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(hk[0], hk[1]); g.lineTo(hk[0], hk[1] + hl); g.stroke();
    g.fillStyle = '#8d6e63'; g.fillRect(hk[0] - 1.5, hk[1] + hl, 3, 1.5);
    if (this.nightOn) this.addLight(top[0], top[1], 5, 'rgba(255,60,60,0.8)');
  }
  trashBags(u, v, z, vr) {
    const g = this.g;
    for (let k = 0; k < 3; k++) {
      const p = this.projV(u + 0.78 + (k % 2) * 0.1, v + 0.86 - k * 0.06 + ((vr >> k) & 1) * 0.03, z);
      g.fillStyle = k === 1 ? '#455a64' : '#263238';
      g.beginPath(); g.ellipse(p[0], p[1] - 1.3, 1.9, 1.5, 0, 0, Math.PI * 2); g.fill();
    }
  }
  // people waiting at stops and visiting attractions
  crowd(u0, v0, n, lift, t, seed, key) {
    const cnt = key === 'busstop' || key === 'subwaystation' ? 2 + (seed % 2) : Math.min(8, n * 2);
    for (let k = 0; k < cnt; k++) {
      const hk = (seed * 13 + k * 29) & 255;
      let a, b;
      if (key === 'busstop') { a = 0.3 + k * 0.14; b = 0.75; }
      else if (key === 'subwaystation') { a = 0.25 + ((t * 0.05 + hk / 255) % 1) * 0.5; b = 0.82 + (k % 2) * 0.06; }
      else { const ph = (t * 0.03 * (hk % 2 ? 1 : -1) + hk / 255) % 1; a = 0.1 + (hk % 7) / 7 * (n - 0.2); b = ((ph + 1) % 1) * 0.15 + n - 0.13; if (hk % 3 === 0) [a, b] = [b, a]; }
      const p = this.projV(u0 + a, v0 + b, lift);
      this.person(p[0], p[1], ['#e53935', '#1e88e5', '#fdd835', '#8e24aa', '#43a047', '#ff7043'][hk % 6]);
    }
  }
  wheelCabins(u0, v0, lift, t) {
    const g = this.g, a0 = t * 0.15;
    for (let k = 0; k < 12; k++) {
      const a = a0 + k / 12 * Math.PI * 2;
      const [x, y] = this.rot % 2 ? [1, 1 + Math.cos(a) * 0.95] : [1 + Math.cos(a) * 0.95, 1];
      const p = this.projV(u0 + x, v0 + y, lift + 48 + Math.sin(a) * 38);
      g.fillStyle = ['#e53935', '#43a047', '#1e88e5', '#fb8c00'][k & 3]; g.fillRect(p[0] - 2, p[1] + 0.5, 4, 3.2);
      if (this.nightOn) this.addLight(p[0], p[1] + 2, 5, 'rgba(255,230,160,0.6)');
    }
  }
  balloonFlight([u0, v0, lift, seed], t) {
    const g = this.g;
    for (let k = 0; k < 3; k++) {
      const T = 70, ph = (t / T + k / 3 + seed * 0.01) % 1;
      const up = ph < 0.1 ? ph / 0.1 : ph > 0.9 ? (1 - ph) / 0.1 : 1;
      const du = (ph - 0.1) * 18 * (k % 2 ? 1 : -0.6), dv = Math.sin(ph * 6 + k) * 3 - (ph - 0.1) * 8;
      const z = lift + 8 + up * (90 + k * 25);
      const gu = u0 + Math.max(0, du) * up, gv = v0 + dv * up;
      const p = this.projV(gu, gv, z), sh = this.projV(gu, gv, lift);
      g.fillStyle = `rgba(0,0,0,${0.12 * up})`; g.beginPath(); g.ellipse(sh[0], sh[1], 6, 2.5, 0, 0, Math.PI * 2); g.fill();
      const cols = [['#e53935', '#fdd835'], ['#1e88e5', '#ffffff'], ['#43a047', '#ff7043']][k];
      for (let s = 0; s < 4; s++) { g.fillStyle = cols[s % 2]; g.beginPath(); g.ellipse(p[0], p[1] - 10, 7 - s * 1.6, 9, 0, 0, Math.PI * 2); g.fill(); }
      g.strokeStyle = '#5d4037'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(p[0] - 4, p[1] - 4); g.lineTo(p[0] - 1.5, p[1] + 2); g.moveTo(p[0] + 4, p[1] - 4); g.lineTo(p[0] + 1.5, p[1] + 2); g.stroke();
      g.fillStyle = '#8d6e63'; g.fillRect(p[0] - 2, p[1] + 2, 4, 3);
    }
  }
  // level crossing: barriers close when a train comes
  crossing(u, v, x, y, i, t) {
    const w = this.w, g = this.g, S = w.size;
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2; dx++) { const tx = x + dx, ty = y + dy; if (w.inb(tx, ty) && this.trainNear && this.trainNear.has(ty * S + tx)) { near = true; break; } }
    const rm = this.rotMask(w.railMask(x, y)), railV = (rm & 5) !== 0;
    const gz = this.heightAtView(u + 0.5, v + 0.5) * HZ;
    for (const [a, b] of railV ? [[0.12, 0.28], [0.88, 0.72]] : [[0.28, 0.12], [0.72, 0.88]]) {
      const base = this.projV(u + a, v + b, gz), top = [base[0], base[1] - 6];
      g.strokeStyle = '#eceff1'; g.lineWidth = 1; g.beginPath(); g.moveTo(base[0], base[1]); g.lineTo(top[0], top[1]); g.stroke();
      const end = near ? this.projV(u + (railV ? 0.5 : a), v + (railV ? b : 0.5), gz + 5) : [top[0], top[1] - 9];
      g.strokeStyle = '#e53935'; g.lineWidth = 1.2; g.setLineDash([1.5, 1.5]); g.beginPath(); g.moveTo(top[0], top[1]); g.lineTo(end[0], end[1]); g.stroke(); g.setLineDash([]);
      if (near && Math.floor(t * 4) % 2) { g.fillStyle = '#ff1744'; g.beginPath(); g.arc(top[0], top[1] + 1, 1.1, 0, Math.PI * 2); g.fill(); this.addLight(top[0], top[1], 6, 'rgba(255,30,60,0.8)'); }
    }
  }
  // white foam moving along the shore
  drawFoam(u, v, land, t) {
    const g = this.g;
    g.save();
    g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1.1; g.setLineDash([2.5, 3.5]);
    g.lineDashOffset = -(t * 4 + (u + v) * 2.3);
    const E = [[[0, 0.06], [1, 0.06]], [[0.94, 0], [0.94, 1]], [[0, 0.94], [1, 0.94]], [[0.06, 0], [0.06, 1]]];
    g.beginPath();
    for (let k = 0; k < 4; k++) if (land & (1 << k)) {
      const [a, b] = E[k], p = this.projV(u + a[0], v + a[1], 0.3), q = this.projV(u + b[0], v + b[1], 0.3);
      g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]);
    }
    g.stroke();
    g.restore();
  }
  // sun glitter on the water
  glint(u, v, i, t) {
    const h = ((i * 2654435761) >>> 0) / 4294967296, ph = (t * 0.32 + h) % 1;
    if (ph > 0.14) return;
    const a = Math.sin(ph / 0.14 * Math.PI) * (this.env.night > 0.5 ? 0.3 : 0.85);
    const p = this.projV(u + 0.2 + (h * 7 % 1) * 0.6, v + 0.2 + (h * 13 % 1) * 0.6, 0.5);
    const g = this.g;
    g.fillStyle = `rgba(255,255,255,${a})`;
    g.beginPath(); g.ellipse(p[0], p[1], 2.6, 0.8, 0, 0, Math.PI * 2); g.fill();
    g.fillRect(p[0] - 0.4, p[1] - 1.6, 0.8, 3.2);
  }
  // long shadows from tall neighbours (the sun shines from the upper left)
  castShadows(u, v, gm, S) {
    if (u === 0) return;
    let cover = 0;
    for (let k = 1; k <= 5 && u - k >= 0; k++) {
      const [x, y] = this.toWorld(u - k, v), h = this.objH[y * S + x];
      if (!h) continue;
      const reach = 0.88 + h / 42 - k;
      if (reach > cover) cover = Math.min(1, reach);
    }
    if (cover <= 0.02) return;
    const c = gm.c, H = (a, b) => HZ * (c[0] * (1 - a) * (1 - b) + c[1] * a * (1 - b) + c[2] * a * b + c[3] * (1 - a) * b);
    const P = (a, b) => this.projV(u + a, v + b, H(a, b));
    const g = this.g, pts = [P(0, 0.12), P(cover, 0.12), P(cover, 0.88), P(0, 0.88)];
    g.fillStyle = 'rgba(15,30,10,0.18)';
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < 4; k++) g.lineTo(pts[k][0], pts[k][1]); g.closePath(); g.fill();
  }
  person(px, py, col) {
    const g = this.g;
    g.fillStyle = '#37474f'; g.fillRect(px - 0.6, py - 1.4, 1.2, 1.4);
    g.fillStyle = col; g.fillRect(px - 0.75, py - 3.6, 1.5, 2.3);
    g.fillStyle = '#f1c27d'; g.beginPath(); g.arc(px, py - 4.3, 0.8, 0, Math.PI * 2); g.fill();
  }
  // lamps, traffic lights, parked cars and people on the sidewalks
  drawStreet(u, v, x, y, i, t, hi) {
    const w = this.w, g = this.g;
    const mask = this.rotMask(w.roadMask(x, y));
    let cnt = 0; for (let k = 0; k < 4; k++) if (mask & (1 << k)) cnt++;
    const hsh = (i * 2654435761) >>> 0, gz = this.heightAtView(u + 0.5, v + 0.5) * HZ;
    const P = (a, b, z = 0) => this.projV(u + a, v + b, gz + z);
    const straightV = mask === 5 || mask === 1 || mask === 4, straightU = mask === 10 || mask === 2 || mask === 8;
    if ((straightV || straightU) && hsh % 2 === 0) { // street lamps
      for (const lat of [0.14, 0.86]) {
        const base = straightV ? P(lat, 0.5) : P(0.5, lat), top = [base[0], base[1] - 12];
        g.strokeStyle = '#455a64'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(base[0], base[1]); g.lineTo(top[0], top[1]); g.stroke();
        g.fillStyle = this.nightOn ? '#fff3c4' : '#cfd8dc'; g.fillRect(top[0] - 1.4, top[1] - 0.8, 2.8, 1.2);
        this.addLight(top[0], top[1] + 4, 16, 'rgba(255,214,130,0.55)');
      }
    }
    if (cnt >= 3) { // traffic lights
      const ph = (t * 0.2 + (hsh % 10) / 10) % 1;
      for (const [a, b, axis] of [[0.16, 0.16, 0], [0.84, 0.84, 1]]) {
        const base = P(a, b), top = [base[0], base[1] - 9];
        g.strokeStyle = '#37474f'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(base[0], base[1]); g.lineTo(top[0], top[1]); g.stroke();
        const p2 = (ph + axis * 0.5) % 1, col = p2 < 0.45 ? '#43ff64' : p2 < 0.5 ? '#ffd600' : '#ff3d3d';
        g.fillStyle = '#263238'; g.fillRect(top[0] - 1, top[1] - 2.5, 2, 3);
        g.fillStyle = col; g.beginPath(); g.arc(top[0], top[1] - 1, 0.8, 0, Math.PI * 2); g.fill();
        this.addLight(top[0], top[1] - 1, 4, col);
      }
    }
    if ((straightV || straightU) && hsh % 3 === 0) { // a parked car next to busy lots
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const j = w.idx(U.clamp(x + dx, 0, w.size - 1), U.clamp(y + dy, 0, w.size - 1)); return w.kind[j] === K.ZONE && w.level[j] && w.zone[j] <= 2; });
      if (nb) {
        const lat = hsh % 2 ? 0.27 : 0.73, b = 0.3 + (hsh % 5) * 0.08;
        const [pa, pb] = straightV ? [lat, b] : [b, lat], [dx, dy] = straightV ? [0, 1] : [1, 0];
        this.carShape(u + pa, v + pb, dx, dy, gz, CAR_COLORS[(hsh >>> 4) % CAR_COLORS.length], 0.08, 2.5);
      }
    }
    if (hi && this.cam.z >= 0.7 && w.traffic[i] > 15) { // pedestrians
      const n = w.traffic[i] > 90 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const hk = (hsh >>> (k * 5)) & 31, dir = hk % 2 ? 1 : -1, lat = hk % 4 < 2 ? 0.165 : 0.835;
        const b = (((t * 0.07 * dir + hk / 31) % 1) + 1) % 1;
        const along = straightU ? 'u' : 'v';
        const p = along === 'v' ? P(lat, b) : P(b, lat);
        this.person(p[0], p[1], ['#e53935', '#1e88e5', '#fdd835', '#8e24aa', '#43a047', '#fafafa'][hk % 6]);
      }
    }
  }
  carShape(cu, cv, dx, dy, gz, col, L = 0.08, hgt = 2.5, Wd = 0.045, type = 'car') {
    Spr.drawVehicle(this.g, cu, cv, gz, dx, dy, type, col, 0, L, Wd, hgt);
  }
  parkWalkers(u0, v0, n, lift, t, seed) {
    for (let k = 0; k < Math.min(6, n * 2); k++) {
      const hk = (seed * 31 + k * 17) & 255, b = ((t * 0.04 * (hk % 2 ? 1 : -1) + hk / 255) % 1 + 1) % 1 * n;
      const lane = (Math.floor(hk / 2) % n) + 0.5;
      const p = hk % 3 ? this.projV(u0 + b, v0 + lane, lift) : this.projV(u0 + lane, v0 + b, lift);
      this.person(p[0], p[1], ['#e53935', '#1e88e5', '#fdd835', '#8e24aa', '#ff7043'][hk % 5]);
    }
  }
  // a fire truck on the nearest road, spraying water
  fireTruck(x, y, u, v, i, fz, t) {
    const w = this.w;
    if (w.covFire[i] < 40) return;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
      if (!w.inb(x + dx, y + dy) || !w.isRoad(w.idx(x + dx, y + dy))) continue;
      const [ru, rv] = this.ptToView(x + dx + 0.5, y + dy + 0.5), gz = w.heightAt(x + dx + 0.5, y + dy + 0.5) * HZ;
      const [du, dv] = this.dirToView(dx === 0 ? 1 : 0, dx === 0 ? 0 : 1);
      this.carShape(ru, rv, du, dv, gz, '#d32f2f', 0.13, 5, 0.06, 'fire');
      const top = this.projV(ru, rv, gz + 6), g = this.g;
      const blink = Math.floor(t * 6) % 2;
      g.fillStyle = blink ? '#2979ff' : '#ff1744'; g.beginPath(); g.arc(top[0], top[1], 1.3, 0, Math.PI * 2); g.fill();
      this.addLight(top[0], top[1], 10, blink ? 'rgba(41,121,255,0.8)' : 'rgba(255,23,68,0.8)');
      const target = this.projV(u + 0.5, v + 0.5, fz + 10);
      g.strokeStyle = 'rgba(180,220,255,0.8)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(top[0], top[1]);
      g.quadraticCurveTo((top[0] + target[0]) / 2, Math.min(top[1], target[1]) - 18 - Math.sin(t * 9) * 2, target[0], target[1]); g.stroke();
      return;
    }
  }
  birds(t) {
    const g = this.g, c = this.camViewPoint();
    g.strokeStyle = 'rgba(30,30,30,0.75)'; g.lineWidth = 0.8;
    for (let f = 0; f < 3; f++) {
      const a = t * 0.05 + f * 2.1;
      const cu = c[0] + Math.cos(a) * 14, cv = c[1] + Math.sin(a * 1.3) * 10;
      const [du, dv] = [-Math.sin(a), Math.cos(a * 1.3) * 1.3];
      const len = Math.hypot(du, dv) || 1;
      for (let k = 0; k < 5; k++) {
        const side = k % 2 ? 1 : -1, back = Math.ceil(k / 2) * 0.35;
        const bu = cu - du / len * back + dv / len * side * back * 0.6, bv = cv - dv / len * back - du / len * side * back * 0.6;
        const p = this.projV(bu, bv, 90 + f * 20), fl = Math.sin(t * 10 + k) * 1.5;
        g.beginPath(); g.moveTo(p[0] - 2.5, p[1] - fl); g.lineTo(p[0], p[1]); g.lineTo(p[0] + 2.5, p[1] - fl); g.stroke();
      }
    }
  }
  drawWeather(t) {
    const g = this.g, W = this.env.weather, S = this.w.size, cv = this.cv;
    if (W.clouds > 0.02) {
      const n = Math.round(W.clouds * 10);
      for (let k = 0; k < n; k++) {
        const cu = ((k * 37.3 + t * 0.35) % (S + 60)) - 30, cvv = ((k * 53.7) % (S + 20)) - 10;
        const sh = this.projV(cu + 4, cvv + 4, 0);
        g.globalCompositeOperation = 'multiply';
        g.fillStyle = 'rgba(110,120,135,0.28)';
        g.beginPath(); g.ellipse(sh[0], sh[1], 150, 70, 0, 0, Math.PI * 2); g.fill();
        g.globalCompositeOperation = 'source-over';
        if (this.cam.z < 1.1) {
          const p = this.projV(cu, cvv, 260), a = 0.45 * W.clouds * Math.min(1, (1.1 - this.cam.z) * 2);
          g.fillStyle = `rgba(255,255,255,${a})`;
          for (const [ox, oy, r] of [[0, 0, 60], [55, 10, 45], [-50, 12, 42], [20, -25, 40], [-25, -18, 35]]) { g.beginPath(); g.arc(p[0] + ox, p[1] + oy, r, 0, Math.PI * 2); g.fill(); }
        }
      }
    }
    const fall = Math.max(W.rain, W.snow);
    if (fall > 0.02 || W.fog > 0.02) {
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
      const Wd = cv.width, Hd = cv.height;
      if (W.rain > 0.02) {
        g.fillStyle = `rgba(60,70,90,${0.12 * W.rain})`; g.fillRect(0, 0, Wd, Hd);
        g.strokeStyle = 'rgba(200,215,235,0.45)'; g.lineWidth = 1;
        g.beginPath();
        const n = Math.round(260 * W.rain);
        for (let k = 0; k < n; k++) {
          const x = ((k * 97.3 + t * 260) % (Wd + 100)) - 50, y = ((k * 57.1 + t * 900 + k * k) % (Hd + 40)) - 20;
          g.moveTo(x, y); g.lineTo(x - 4, y + 14);
        }
        g.stroke();
      }
      if (W.snow > 0.02) {
        g.fillStyle = 'rgba(255,255,255,0.85)';
        const n = Math.round(220 * W.snow);
        for (let k = 0; k < n; k++) {
          const x = ((k * 97.3 + Math.sin(t + k) * 20) % Wd + Wd) % Wd, y = ((k * 57.1 + t * 60 + k * k) % (Hd + 20)) - 10;
          g.fillRect(x, y, 2, 2);
        }
      }
      if (W.fog > 0.02) { g.fillStyle = `rgba(225,230,236,${0.38 * W.fog})`; g.fillRect(0, 0, Wd, Hd); }
      g.restore();
    }
  }
  // darkens the scene at night and adds the city lights (windows, lamps, cars)
  applyNight(zoom) {
    const g = this.g, cv = this.cv, e = this.env, n = e.night, warm = e.warm;
    if (n < 0.02 && warm < 0.02) return;
    const day = [255, 255, 255], dusk = [255, 196, 150], night = [42, 56, 112];
    const c = day.map((v, k) => v + (dusk[k] - v) * warm * 0.55).map((v, k) => Math.round(v + (night[k] - v) * n * 0.88));
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; g.fillRect(0, 0, cv.width, cv.height);
    g.restore();
    if (!this.nightOn) return;
    const L = this.lightCanvas;
    if (L.width !== cv.width || L.height !== cv.height) { L.width = cv.width; L.height = cv.height; }
    const lg = L.getContext('2d');
    lg.setTransform(1, 0, 0, 1, 0, 0); lg.clearRect(0, 0, L.width, L.height);
    lg.setTransform(zoom, 0, 0, zoom, cv.width / 2 - this.cam.x * zoom, cv.height / 2 - this.cam.y * zoom);
    for (const [s, u, v, z] of this.dl) {
      const dx = (u - v) * HW - s.n * HW - Spr.PAD, dy = (u + v) * HH - s.extra - Spr.PAD - z;
      lg.globalCompositeOperation = 'destination-out'; lg.drawImage(s.c, dx, dy, s.w, s.h);
      if (s.lc) { lg.globalCompositeOperation = 'source-over'; lg.drawImage(s.lc, dx, dy, s.w, s.h); }
    }
    lg.globalCompositeOperation = 'lighter';
    for (const [x, y, r, col] of this.lights) {
      const gr = lg.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      lg.fillStyle = gr; lg.beginPath(); lg.arc(x, y, r, 0, Math.PI * 2); lg.fill();
    }
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, n * 1.1);
    g.drawImage(L, 0, 0);
    g.restore();
  }

  drawSlab() {
    const g = this.g, S = this.w.size, sd = 26;
    g.fillStyle = '#6b4f32';
    g.beginPath();
    for (let u = 0; u <= S; u++) { const p = this.projV(u, S, this.cornerAt(u, S) * HZ); u ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
    g.lineTo(0, S * TH + sd); g.lineTo(-S * HW, S * HH + sd); g.closePath(); g.fill();
    g.fillStyle = '#523b25';
    g.beginPath();
    for (let v = S; v >= 0; v--) { const p = this.projV(S, v, this.cornerAt(S, v) * HZ); v === S ? g.moveTo(p[0], p[1]) : g.lineTo(p[0], p[1]); }
    g.lineTo(S * HW, S * HH + sd); g.lineTo(0, S * TH + sd); g.closePath(); g.fill();
  }

  platform(u, v, n, h0, h1, topCol) {
    const g = this.g, z0 = h0 * HZ, z1 = h1 * HZ;
    const P = (a, b, z) => this.projV(a, b, z);
    const face = (pts, col) => { g.beginPath(); pts.forEach((p, k) => k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fillStyle = col; g.fill(); };
    face([P(u, v + n, z0), P(u + n, v + n, z0), P(u + n, v + n, z1), P(u, v + n, z1)], '#9c8a74');
    face([P(u + n, v, z0), P(u + n, v + n, z0), P(u + n, v + n, z1), P(u + n, v, z1)], '#7d6d5a');
    face([P(u, v, z1), P(u + n, v, z1), P(u + n, v + n, z1), P(u, v + n, z1)], topCol);
  }

  diamond(u, v, gm, fill, stroke) {
    const g = this.g, c = gm.c;
    const P = (a, b, h) => this.projV(a, b, h * HZ);
    g.beginPath();
    const p = [P(u, v, c[0]), P(u + 1, v, c[1]), P(u + 1, v + 1, c[2]), P(u, v + 1, c[3])];
    g.moveTo(p[0][0], p[0][1]); for (let k = 1; k < 4; k++) g.lineTo(p[k][0], p[k][1]); g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1.5 / this.cam.z; g.stroke(); }
  }

  drawCars(u, v, x, y, i, t) {
    const w = this.w, g = this.g;
    const mask = this.rotMask(w.roadMask(x, y));
    const arms = [];
    for (let k = 0; k < 4; k++) if (mask & (1 << k)) arms.push(k);
    if (!arms.length) return;
    const ends = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
    const kind = w.kind[i], hwy = kind === K.HIGHWAY, mwy = kind === K.MOTORWAY, big = hwy || mwy;
    let n = w.traffic[i] < 90 ? 1 : w.traffic[i] < 170 ? 2 : 3;
    if (hwy) n += 1; if (mwy) n += 2;
    const onBridge = w.terrain[i] === 1;
    for (let c = 0; c < n; c++) {
      const h = (i * 37 + c * 101) & 0xffff;
      const a = arms[h % arms.length];
      let b = arms[(h >> 4) % arms.length];
      if (big && arms.length === 2) b = arms[(arms.indexOf(a) + 1) % 2];
      if (b === a && arms.length > 1) b = arms[(arms.indexOf(a) + 1) % arms.length];
      const tt = (t * (mwy ? 1.1 : hwy ? 0.9 : 0.45) + (h % 97) / 97) % 1;
      let p0, p1, f;
      if (tt < 0.5) { p0 = ends[a]; p1 = [0.5, 0.5]; f = tt * 2; } else { p0 = [0.5, 0.5]; p1 = ends[b]; f = (tt - 0.5) * 2; }
      if (a === b && tt >= 0.5) continue;
      let dx = p1[0] - p0[0], dy = p1[1] - p0[1];
      const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      const lane = mwy ? [0.12, 0.25, 0.38][c % 3] : hwy ? (c % 2 ? 0.33 : 0.16) : 0.11;
      const px = p0[0] + (p1[0] - p0[0]) * f - dy * lane, py = p0[1] + (p1[1] - p0[1]) * f + dx * lane;
      let gz;
      if (onBridge) { const [wx, wy] = this.ptToWorld(u + px, v + py); gz = this.deckAt(i, wx, wy) + 0.3; }
      else gz = this.heightAtView(u + px, v + py) * HZ;
      const pt = (a2, b2, zz) => this.projV(u + px + a2, v + py + b2, zz + gz);
      const busy = w.covTransit[i] > 20, trash = w.covGarbage[i] > 20;
      const type = big ? (h % 4 === 0 ? 'truck' : h % 7 === 0 ? 'van' : h % 19 === 0 ? 'police' : 'car')
        : busy && h % 11 === 0 ? 'bus' : trash && h % 11 === 0 ? 'garbage' : h % 7 === 0 ? 'van' : h % 9 === 0 ? 'taxi'
        : h % 23 === 0 ? 'police' : h % 29 === 0 ? 'ambulance' : h % 6 === 0 ? 'bike' : 'car';
      const L = { truck: 0.14, bus: 0.17, garbage: 0.12, van: 0.1, bike: 0.05 }[type] || 0.08;
      const col = type === 'car' ? CAR_COLORS[h % CAR_COLORS.length] : type === 'bike' ? ['#e53935', '#1e88e5', '#43a047'][h % 3] : null;
      Spr.drawVehicle(g, u + px, v + py, gz, dx, dy, type, col, Math.floor(t * 5) % 2);
      const hgt = 3;
      if ((type === 'police' || type === 'ambulance') && this.nightOn) { const p = pt(0, 0, 5); this.addLight(p[0], p[1], 7, Math.floor(t * 5) % 2 ? 'rgba(41,121,255,0.8)' : 'rgba(255,40,40,0.8)'); }
      if (this.nightOn) { const f = pt(dx * L, dy * L, 1.5); g.fillStyle = '#fff8e1'; g.fillRect(f[0] - 0.6, f[1] - 0.6, 1.2, 1.2); this.addLight(f[0], f[1], 6, 'rgba(255,240,200,0.6)'); }
    }
  }

  smoke(u, v, lift, chimneys, t, vr) {
    const g = this.g;
    for (const [cx, cy, cz] of chimneys) {
      const [bx, by] = this.projV(u + cx, v + cy, cz + lift);
      for (let k = 0; k < 4; k++) {
        const f = (t * 0.25 + k / 4 + vr * 0.013) % 1;
        g.fillStyle = `rgba(200,200,200,${0.5 * (1 - f)})`;
        g.beginPath(); g.arc(bx + f * 12, by - f * 30 - 2, 2.5 + f * 6, 0, Math.PI * 2); g.fill();
      }
    }
  }

  blades(u, v, lift, hub, t, vr) {
    const g = this.g;
    const [cx, cy] = this.projV(u + hub[0], v + hub[1], hub[2] + lift);
    const a0 = t * 2.2 + vr;
    g.strokeStyle = '#fafafa'; g.lineWidth = 1.6; g.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const a = a0 + k * Math.PI * 2 / 3;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 6, cy + Math.sin(a) * 17); g.stroke();
    }
    g.lineCap = 'butt';
    g.fillStyle = '#9e9e9e'; g.beginPath(); g.arc(cx, cy, 1.3, 0, Math.PI * 2); g.fill();
  }

  millSails(u, v, lift, hub, t) {
    const g = this.g, [cx, cy] = this.projV(u + hub[0], v + hub[1], hub[2] + lift), a0 = t * 0.8;
    for (let k = 0; k < 4; k++) {
      const a = a0 + k * Math.PI / 2, ex = Math.cos(a), ey = Math.sin(a);
      const tip = [cx + ex * 20, cy + ey * 20], px = -ey, py = ex;
      g.strokeStyle = '#5d4037'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(tip[0], tip[1]); g.stroke();
      g.fillStyle = 'rgba(245,240,225,0.85)';
      g.beginPath(); g.moveTo(cx + ex * 5, cy + ey * 5); g.lineTo(tip[0], tip[1]); g.lineTo(tip[0] + px * 4, tip[1] + py * 4); g.lineTo(cx + ex * 5 + px * 4, cy + ey * 5 + py * 4); g.closePath(); g.fill();
    }
    g.fillStyle = '#4e342e'; g.beginPath(); g.arc(cx, cy, 1.6, 0, Math.PI * 2); g.fill();
  }
  raceCars(ax, ay, lift, [cx, cy, rx, ry], t) {
    for (let k = 0; k < 5; k++) {
      const th = t * (0.55 + k * 0.03) + k * 1.25;
      const [u, v] = this.ptToView(ax + cx + Math.cos(th) * rx, ay + cy + Math.sin(th) * ry);
      let dx = -Math.sin(th) * rx, dy = Math.cos(th) * ry; const l = Math.hypot(dx, dy); dx /= l; dy /= l;
      const [du, dv] = this.dirToView(dx, dy);
      Spr.drawVehicle(this.g, u, v, lift + 0.5, du, dv, 'car', ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#fafafa'][k]);
    }
  }
  coasterCars(ax, ay, lift, pts, t) {
    const N = pts.length, s0 = (t * 3) % N;
    for (let c = 0; c < 3; c++) {
      const s = (s0 - c * 0.35 + N) % N, i0 = Math.floor(s), f = s - i0, a = pts[i0], b = pts[(i0 + 1) % N];
      const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, z = a[2] + (b[2] - a[2]) * f;
      const [u, v] = this.ptToView(ax + x, ay + y);
      let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const [du, dv] = this.dirToView(dx, dy);
      Spr.drawVehicle(this.g, u, v, lift + z + 1, du, dv, 'box', ['#fdd835', '#1e88e5', '#43a047'][c], 0, 0.06, 0.035, 2.5);
    }
  }
  // old airport building (version 2 saves)
  planes(u, v, lift, runway, t, vr) {
    const [a, b] = runway;
    const T = 16, ph = (t / T + vr * 0.07) % 1;
    if (ph > 0.85) return;
    let s, z;
    if (ph < 0.55) { const q = ph / 0.55; s = q * q * 0.8; z = 0; } else { const q = (ph - 0.55) / 0.3; s = 0.8 + q * 0.9; z = q * q * 120; }
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    Spr.drawPlaneAt(this.g, u + a[0] + dx * s, v + a[1] + dy * s, lift + 3 + z, dx / len, dy / len, 1.3);
  }
  // planes taking off and landing on airport zones
  runwayPlanes(rw, t) {
    if (rw.level < 1) return;
    const count = rw.level >= 3 ? 3 : rw.level >= 2 ? 2 : 1;
    const big = rw.level >= 2 ? 1.5 : 0.8;
    const ground = this.w.heightAt(rw.a[0], rw.a[1]) * HZ;
    const dx = rw.b[0] - rw.a[0], dy = rw.b[1] - rw.a[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    for (let k = 0; k < count; k++) {
      const T = 22, ph = (t / T + k / count + rw.a[0] * 0.013) % 1;
      const landing = k % 2 === 1;
      let s, z;
      const q = landing ? 1 - ph : ph;
      if (q < 0.45) { const r = q / 0.45; s = r * r * len * 0.75; z = 0; } else { const r = (q - 0.45) / 0.55; s = len * 0.75 + r * 40; z = r * r * 230; }
      const wx = rw.a[0] + ux * s, wy = rw.a[1] + uy * s;
      if (wx < -6 || wy < -6 || wx > this.w.size + 6 || wy > this.w.size + 6) continue;
      const [u, v] = this.ptToView(wx, wy), [du, dv] = this.dirToView(landing ? -ux : ux, landing ? -uy : uy);
      if (z > 2) { const p = this.projV(u, v, ground); this.g.fillStyle = `rgba(0,0,0,${Math.max(0, 0.22 - z / 900)})`; this.g.beginPath(); this.g.ellipse(p[0] + z * 0.15, p[1], 9 * big, 3.5 * big, 0, 0, Math.PI * 2); this.g.fill(); }
      Spr.drawPlaneAt(this.g, u, v, ground + 3 + z, du, dv, big);
    }
  }
  helicopter(u, v, z0, id, t) {
    const T = 26, ph = (t / T + (id % 13) * 0.077) % 1;
    let x, y, z;
    const r = 3.5 + (id % 5), w = (id % 2 ? 1 : -1);
    if (ph < 0.15) { z = z0 + (ph / 0.15) * 50; x = u; y = v; }
    else if (ph > 0.85) { z = z0 + ((1 - ph) / 0.15) * 50; x = u; y = v; }
    else {
      const a = (ph - 0.15) / 0.7 * Math.PI * 2 * w, k = Math.sin((ph - 0.15) / 0.7 * Math.PI);
      x = u + (Math.cos(a) - 1) * r * k; y = v + Math.sin(a) * r * k; z = z0 + 50 + k * 30;
    }
    const p = this.projV(x, y, z);
    const sh = this.projV(x, y, this.heightAtView(U.clamp(x, 0, this.w.size - 0.01), U.clamp(y, 0, this.w.size - 0.01)) * HZ);
    this.g.fillStyle = 'rgba(0,0,0,0.15)'; this.g.beginPath(); this.g.ellipse(sh[0], sh[1], 6, 2.5, 0, 0, Math.PI * 2); this.g.fill();
    Spr.drawHeli(this.g, p[0], p[1], t, ['#c62828', '#1565c0', '#fafafa', '#f9a825'][id % 4]);
  }

  drawFire(u, v, t, h, base) {
    const g = this.g;
    const [cx, cy] = this.projV(u + 0.5, v + 0.5, base);
    for (let k = 0; k < 3; k++) {
      const ox = (k - 1) * 9, fl = Math.sin(t * 13 + k * 2.1 + u) * 3;
      const tp = cy - 10 - (h - base) * 0.6 - fl - (k === 1 ? 6 : 0);
      const gr = g.createLinearGradient(0, cy, 0, tp);
      gr.addColorStop(0, 'rgba(255,80,0,0.95)'); gr.addColorStop(0.6, 'rgba(255,170,0,0.9)'); gr.addColorStop(1, 'rgba(255,240,120,0.6)');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(cx + ox - 6, cy + 2);
      g.quadraticCurveTo(cx + ox - 6, tp + 8, cx + ox, tp);
      g.quadraticCurveTo(cx + ox + 6, tp + 8, cx + ox + 6, cy + 2);
      g.closePath(); g.fill();
    }
    for (let k = 0; k < 3; k++) {
      const f = (t * 0.4 + k / 3) % 1;
      g.fillStyle = `rgba(60,60,60,${0.45 * (1 - f)})`;
      g.beginPath(); g.arc(cx + f * 10, cy - 20 - (h - base) * 0.6 - f * 35, 4 + f * 8, 0, Math.PI * 2); g.fill();
    }
  }

  bolt(u, v, h) {
    const g = this.g;
    const [cx, cy] = this.projV(u, v, h + 6);
    g.fillStyle = '#ffd400'; g.strokeStyle = '#000'; g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx + 2, cy - 10); g.lineTo(cx - 5, cy + 1); g.lineTo(cx - 0.5, cy + 1);
    g.lineTo(cx - 3, cy + 10); g.lineTo(cx + 5, cy - 2); g.lineTo(cx + 0.5, cy - 2);
    g.closePath(); g.fill(); g.stroke();
  }

  // ---------- minimap (drawn in the current view direction) ----------
  minimapColor(i) {
    const w = this.w;
    if (w.fire[i]) return [255, 60, 0];
    const k = w.tunnel[i] ? K.EMPTY : w.kind[i];
    if (w.terrain[i] === 1) return w.isTrack(i) ? [120, 120, 120] : [52, 118, 196];
    switch (k) {
      case K.ROAD: case K.ROADPOWER: return [95, 95, 100];
      case K.HIGHWAY: return [60, 60, 66];
      case K.MOTORWAY: return [40, 40, 46];
      case K.RAIL: case K.RAILROAD: return [120, 92, 70];
      case K.POWER: return [170, 150, 90];
      case K.ZONE: {
        const L = w.level[i], z = w.zone[i];
        const c = U.rgb(zoneColor(z, w.dense[i]));
        return L ? c.map(v => v * 0.8) : c.map(v => v * 0.5 + 120);
      }
      case K.BUILDING: { const d = BLD[w.bld[i]]; return d.cat === 'parks' ? [40, 150, 40] : d.reward ? [255, 215, 80] : d.cat === 'leisure' ? [240, 120, 60] : [215, 215, 225]; }
    }
    if (w.rubble[i]) return [130, 105, 80];
    const h = w.tileMax(i), f = 0.85 + h * 0.035;
    return w.trees[i] ? [38 * f, 98 * f, 38 * f] : [96 * f, 158 * f, 62 * f];
  }
  updateMinimap() {
    const w = this.w, now = performance.now();
    if (w.version === this.mmVersion && now - this.mmTime < 1500) return;
    this.mmVersion = w.version; this.mmTime = now;
    const S = w.size, ctx = this.mmCanvas.getContext('2d');
    const img = ctx.createImageData(S * 2, S), data = img.data;
    for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) {
      const [x, y] = this.toWorld(u, v);
      const c = this.minimapColor(y * S + x);
      const px = u - v + S - 1, py = (u + v) >> 1;
      for (let o = 0; o < 2; o++) {
        const p = (py * S * 2 + px + o) * 4;
        data[p] = c[0]; data[p + 1] = c[1]; data[p + 2] = c[2]; data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  drawMinimap() {
    const mg = this.mg, mm = this.mm, S = this.w.size;
    mg.clearRect(0, 0, mm.width, mm.height);
    mg.imageSmoothingEnabled = false;
    mg.drawImage(this.mmCanvas, 0, 0, mm.width, mm.height);
    const sc = mm.width / (S * 2);
    const vw = this.viewW / this.cam.z, vh = this.viewH / this.cam.z;
    const x0 = ((this.cam.x - vw / 2) / HW + S) * sc, ys = mm.height / S;
    mg.strokeStyle = '#fff'; mg.lineWidth = 1.5;
    mg.strokeRect(x0, ((this.cam.y - vh / 2) / TH) * ys, (vw / HW) * sc, (vh / TH) * ys);
  }
  minimapToTile(px, py) {
    const S = this.w.size, mm = this.mm;
    const a = px * (S * 2 / mm.width) - S, b = py * (S / mm.height) * 2;
    const [x, y] = this.ptToWorld((a + b) / 2, (b - a) / 2);
    return { x, y };
  }
}
