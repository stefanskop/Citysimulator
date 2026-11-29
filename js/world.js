'use strict';
// The map: terrain, heights, roads, zones and buildings stored in flat typed arrays.
class World {
  constructor(size = MAP_SIZE) {
    this.size = size;
    const n = this.n = size * size;
    // saved data
    this.terrain = new Uint8Array(n); // 0 = land, 1 = water
    this.H = new Uint8Array((size + 1) * (size + 1)); // height of every tile corner
    this.trees = new Uint8Array(n);   // 0..3 forest density
    this.kind = new Uint8Array(n);
    this.zone = new Uint8Array(n);
    this.dense = new Uint8Array(n);   // 0 = low density, 1 = high density
    this.level = new Uint8Array(n);
    this.bld = new Uint8Array(n);     // building id (BLD index)
    this.anchor = new Int32Array(n).fill(-1); // origin tile of a building
    this.variant = new Uint8Array(n);
    this.rubble = new Uint8Array(n);
    this.fire = new Uint8Array(n);
    this.tunnel = new Uint8Array(n);  // 1 = this way or railway runs in a tunnel
    this.subway = new Uint8Array(n);  // 1 = subway tunnel under this tile
    // computed data (not saved)
    this.powered = new Uint8Array(n);
    this.watered = new Uint8Array(n);
    this.roadDist = new Uint8Array(n);
    this.pollution = new Uint8Array(n);
    this.landValue = new Uint8Array(n);
    this.crime = new Uint8Array(n);
    this.traffic = new Uint8Array(n);
    this.covFire = new Uint8Array(n);
    this.covPolice = new Uint8Array(n);
    this.covEdu = new Uint8Array(n);
    this.covUni = new Uint8Array(n);
    this.covLib = new Uint8Array(n);
    this.covHealth = new Uint8Array(n);
    this.covGarbage = new Uint8Array(n);
    this.covTransit = new Uint8Array(n);
    this.maxH = 0;
    this.version = 0;
  }

  generate(seed, opts = {}) {
    const S = this.size, rnd = U.mulberry32(seed);
    const waterLevel = { none: -1, some: 0.34, lots: 0.43 }[opts.water || 'some'];
    const treeLevel = { few: 0.7, normal: 0.62, many: 0.54 }[opts.trees || 'normal'];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        let h = U.fbm(x / 30, y / 30, seed, 4);
        const dist = Math.hypot((x - S / 2) / (S / 2), (y - S / 2) / (S / 2));
        h += 0.12 * (1 - Math.min(1, dist)); // fewer lakes in the center
        if (h < waterLevel) this.terrain[i] = 1;
        this.variant[i] = (rnd() * 256) | 0;
      }
    }
    // a river
    const wantRiver = opts.water === 'lots' || (opts.water !== 'none' && rnd() < 0.65);
    if (wantRiver) {
      const vertical = rnd() < 0.5;
      let p = S * 0.15 + rnd() * S * 0.7;
      for (let t = 0; t < S; t++) {
        p += (U.vnoise(t / 12, 3.7, seed + 5) - 0.5) * 2.4;
        p = U.clamp(p, 4, S - 5);
        const wdt = 1.2 + U.vnoise(t / 20, 9.1, seed + 8) * 1.8;
        for (let o = Math.floor(p - wdt); o <= Math.ceil(p + wdt); o++) {
          if (o < 0 || o >= S) continue;
          const x = vertical ? o : t, y = vertical ? t : o;
          this.terrain[y * S + x] = 1;
        }
      }
    }
    // remove single water tiles and single land holes
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
        const i = y * S + x;
        const wn = this.terrain[i - 1] + this.terrain[i + 1] + this.terrain[i - S] + this.terrain[i + S];
        if (this.terrain[i] && wn <= 1) this.terrain[i] = 0;
        else if (!this.terrain[i] && wn >= 3) this.terrain[i] = 1;
      }
    }
    // hills
    const amp = { flat: 0, hills: 17, mountains: 34 }[opts.hills || 'hills'];
    const C = S + 1;
    for (let cy = 0; cy <= S; cy++) for (let cx = 0; cx <= S; cx++) {
      let e = U.fbm(cx / 34, cy / 34, seed + 300, 5);
      if (opts.hills === 'mountains') e = 0.38 + Math.pow(Math.max(0, e - 0.38), 0.85) * 1.2;
      this.H[cy * C + cx] = Math.max(0, Math.floor((e - 0.4) * amp));
    }
    for (let i = 0; i < this.n; i++) if (this.terrain[i]) this.setTileCorners(i, 0);
    this.relaxHeights();
    // forests (fewer trees on high mountains)
    for (let i = 0; i < this.n; i++) {
      if (this.terrain[i]) continue;
      const x = i % S, y = (i / S) | 0;
      const f = U.fbm(x / 13, y / 13, seed + 99, 3) - this.tileMax(i) * 0.012;
      if (f > treeLevel) this.trees[i] = 1 + (f > treeLevel + 0.05 ? 1 : 0) + (f > treeLevel + 0.1 ? 1 : 0);
    }
    this.version++;
  }

  // Makes sure neighbouring corners differ by at most one level (only lowers corners).
  relaxHeights() {
    const C = this.size + 1, H = this.H;
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
      const c = y * C + x;
      if (x > 0 && H[c] > H[c - 1] + 1) H[c] = H[c - 1] + 1;
      if (y > 0 && H[c] > H[c - C] + 1) H[c] = H[c - C] + 1;
    }
    for (let y = C - 1; y >= 0; y--) for (let x = C - 1; x >= 0; x--) {
      const c = y * C + x;
      if (x < C - 1 && H[c] > H[c + 1] + 1) H[c] = H[c + 1] + 1;
      if (y < C - 1 && H[c] > H[c + C] + 1) H[c] = H[c + C] + 1;
    }
    let m = 0;
    for (let k = 0; k < H.length; k++) if (H[k] > m) m = H[k];
    this.maxH = m;
  }
  // ---------- terraforming ----------
  // op: 'raise' | 'lower' | 'level'. Rect in tiles. Returns { ok, cost, reason }. Changes the map only if run is true.
  terraform(op, x0, y0, x1, y1, target, run) {
    const S = this.size, C = S + 1, H = this.H;
    const nh = new Map();
    const cur = c => (nh.has(c) ? nh.get(c) : H[c]);
    const queue = [];
    const toWater = [], toLand = [];
    for (let cy = y0; cy <= y1 + 1; cy++) for (let cx = x0; cx <= x1 + 1; cx++) {
      const c = cy * C + cx, h = H[c];
      let t = op === 'raise' ? h + 1 : op === 'lower' ? h - 1 : target;
      t = U.clamp(t, 0, MAX_HEIGHT);
      if (t !== h) { nh.set(c, t); queue.push(c); }
    }
    if (op === 'lower') { // flat tiles at the bottom become water
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = this.idx(x, y);
        if (!this.terrain[i] && Math.max(...this.tileCorners(x, y)) === 0) toWater.push(i);
      }
    }
    if (op === 'raise') { // raising water fills it with earth first
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = this.idx(x, y);
        if (this.terrain[i]) toLand.push(i);
      }
      if (toLand.length) { nh.clear(); queue.length = 0; } // first click only fills the water
    }
    // keep neighbouring corners within one level
    const fixed = new Set(queue);
    while (queue.length) {
      const c = queue.shift(), h = cur(c), cx = c % C, cy = (c / C) | 0;
      const nb = [cx > 0 ? c - 1 : -1, cx < S ? c + 1 : -1, cy > 0 ? c - C : -1, cy < S ? c + C : -1];
      for (const n of nb) {
        if (n < 0 || fixed.has(n)) continue;
        const v = cur(n);
        if (v < h - 1) { nh.set(n, h - 1); queue.push(n); } else if (v > h + 1) { nh.set(n, h + 1); queue.push(n); }
      }
    }
    // check the tiles touched by changed corners
    const touched = new Set();
    for (const c of nh.keys()) {
      const cx = c % C, cy = (c / C) | 0;
      for (const [tx, ty] of [[cx - 1, cy - 1], [cx, cy - 1], [cx - 1, cy], [cx, cy]]) if (this.inb(tx, ty)) touched.add(this.idx(tx, ty));
    }
    const fill = [];
    for (const i of touched) {
      if (this.kind[i] !== K.EMPTY) return { ok: false, reason: 'Something is built here. Clear the area with the bulldozer first.' };
      if (this.terrain[i]) {
        if (op === 'lower') { // water corners must stay at the bottom
          const x = i % S, y = (i / S) | 0;
          if ([[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]].some(([a, b]) => cur(b * C + a) > 0)) fill.push(i);
        } else fill.push(i);
      }
    }
    for (const i of toWater) if (this.kind[i] !== K.EMPTY) return { ok: false, reason: 'Something is built here. Clear the area with the bulldozer first.' };
    for (const i of toLand) if (this.kind[i] !== K.EMPTY) return { ok: false, reason: 'There is a bridge here.' };
    const cost = nh.size * COST.terra + (toWater.length + toLand.length + fill.length) * COST.water;
    if (!nh.size && !toWater.length && !toLand.length) return { ok: false, cost: 0, reason: op === 'raise' ? 'The land cannot get any higher.' : 'Nothing to change here.' };
    if (run) {
      for (const [c, h] of nh) H[c] = h;
      for (const i of [...toLand, ...fill]) { this.terrain[i] = 0; }
      for (const i of toWater) { this.terrain[i] = 1; this.trees[i] = 0; this.rubble[i] = 0; }
      for (const i of touched) { if (!this.terrain[i]) this.rubble[i] = 0; }
      let m = 0; for (let k = 0; k < H.length; k++) if (H[k] > m) m = H[k];
      this.maxH = m;
      this.version++;
    }
    return { ok: true, cost };
  }
  setTileCorners(i, h) {
    const S = this.size, C = S + 1, x = i % S, y = (i / S) | 0, c = y * C + x;
    this.H[c] = h; this.H[c + 1] = h; this.H[c + C] = h; this.H[c + C + 1] = h;
  }
  cornerH(cx, cy) { return this.H[cy * (this.size + 1) + cx]; }
  // corners in order: (x,y) (x+1,y) (x+1,y+1) (x,y+1)
  tileCorners(x, y) {
    const C = this.size + 1, c = y * C + x, H = this.H;
    return [H[c], H[c + 1], H[c + C + 1], H[c + C]];
  }
  tileMin(i) { const S = this.size, c = this.tileCorners(i % S, (i / S) | 0); return Math.min(c[0], c[1], c[2], c[3]); }
  tileMax(i) { const S = this.size, c = this.tileCorners(i % S, (i / S) | 0); return Math.max(c[0], c[1], c[2], c[3]); }
  // height (in levels) at any point of the map, fx/fy in tile units
  heightAt(fx, fy) {
    const S = this.size;
    const x = U.clamp(Math.floor(fx), 0, S - 1), y = U.clamp(Math.floor(fy), 0, S - 1);
    const u = U.clamp(fx - x, 0, 1), v = U.clamp(fy - y, 0, 1);
    const [a, b, c, d] = this.tileCorners(x, y);
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * u * v + d * (1 - u) * v;
  }
  areaRange(x, y, n) {
    let mn = 255, mx = 0;
    for (let cy = y; cy <= y + n; cy++) for (let cx = x; cx <= x + n; cx++) {
      const h = this.cornerH(cx, cy); if (h < mn) mn = h; if (h > mx) mx = h;
    }
    return [mn, mx];
  }

  idx(x, y) { return y * this.size + x; }
  inb(x, y) { return x >= 0 && y >= 0 && x < this.size && y < this.size; }
  isRoad(i) { const k = this.kind[i]; return k === K.ROAD || k === K.ROADPOWER || k === K.RAILROAD; }
  isRail(i) { const k = this.kind[i]; return k === K.RAIL || k === K.RAILROAD; }
  isHighway(i) { return this.kind[i] === K.HIGHWAY; }
  isWay(i) { const k = this.kind[i]; return k === K.ROAD || k === K.ROADPOWER || k === K.HIGHWAY || k === K.MOTORWAY || k === K.RAILROAD; }
  // anything a bridge or tunnel can carry
  isTrack(i) { return this.isWay(i) || this.kind[i] === K.RAIL; }
  isMotorway(i) { return this.kind[i] === K.MOTORWAY; }
  hasLine(i) { const k = this.kind[i]; return k === K.POWER || k === K.ROADPOWER; }

  // bit 1 = north (y-1), 2 = east (x+1), 4 = south (y+1), 8 = west (x-1)
  mask(x, y, test) {
    let m = 0;
    if (y > 0 && test(this.idx(x, y - 1))) m |= 1;
    if (x < this.size - 1 && test(this.idx(x + 1, y))) m |= 2;
    if (y < this.size - 1 && test(this.idx(x, y + 1))) m |= 4;
    if (x > 0 && test(this.idx(x - 1, y))) m |= 8;
    return m;
  }
  // which neighbours a road-like tile connects to (roads <-> highways <-> motorways)
  roadMask(x, y) {
    const i = this.idx(x, y), k = this.kind[i];
    if (k === K.MOTORWAY) return this.mask(x, y, j => this.kind[j] === K.MOTORWAY || (this.kind[j] === K.HIGHWAY && this.linksUp(j, i)));
    if (k === K.HIGHWAY) return this.mask(x, y, j => this.kind[j] === K.HIGHWAY || (this.kind[j] === K.MOTORWAY && this.linksUp(i, j)) || (this.isRoad(j) && this.linksUp(j, i)));
    return this.mask(x, y, j => this.isRoad(j) || (this.kind[j] === K.HIGHWAY && this.linksUp(i, j)));
  }
  // Does the smaller way at tile a really lead into the bigger way at tile b?
  // A road that only runs alongside a highway is not connected to it (no ramp on every tile).
  linksUp(a, b) {
    const S = this.size, ax = a % S, ay = (a / S) | 0, bx = b % S, by = (b / S) | 0;
    const ka = this.kind[a], same = ka === K.HIGHWAY ? (j => this.kind[j] === K.HIGHWAY) : (j => this.isRoad(j));
    const own = this.mask(ax, ay, same);
    const dir = by < ay ? 1 : bx > ax ? 2 : by > ay ? 4 : 8, opp = { 1: 4, 2: 8, 4: 1, 8: 2 }[dir];
    if (own & opp) return true;
    let c = 0; for (let k = 0; k < 4; k++) if (own & (1 << k)) c++;
    return c <= 1;
  }
  railMask(x, y) { return this.mask(x, y, j => this.isRail(j)); }
  // connections of any track tile (used by bridges and tunnels)
  trackMask(x, y) { return this.kind[this.idx(x, y)] === K.RAIL ? this.railMask(x, y) : this.roadMask(x, y); }
  subwayMask(x, y) { return this.mask(x, y, j => this.subway[j] === 1); }
  nearWater(x, y, r) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const tx = x + dx, ty = y + dy;
      if (this.inb(tx, ty) && this.terrain[this.idx(tx, ty)] === 1) return true;
    }
    return false;
  }
  // world direction (bit like masks) of the first water neighbour, or 0
  waterDir(x, y) { return this.mask(x, y, j => this.terrain[j] === 1); }
  highwayMask(x, y) { return this.mask(x, y, j => this.isHighway(j)); }
  powerMask(x, y) {
    return this.mask(x, y, j => this.hasLine(j) || (this.kind[j] === K.BUILDING && BLD[this.bld[j]].power));
  }
  shoreMask(x, y) { return this.mask(x, y, j => this.terrain[j] === 1 && !this.isTrack(j)); }

  canPlaceBuilding(def, x, y) {
    const s = def.size;
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) {
      const tx = x + dx, ty = y + dy;
      if (!this.inb(tx, ty)) return 'Not on the map.';
      const i = this.idx(tx, ty);
      if (this.terrain[i]) return 'You cannot build on water.';
      if (this.kind[i] !== K.EMPTY) return 'This place is not free. Use the bulldozer first.';
    }
    const [mn, mx] = this.areaRange(x, y, s);
    if (mx - mn > 1) return 'The ground is too steep here. Find a flatter place.';
    if (def.needsRoad || def.needsRail) {
      let ok = false;
      for (let dy = -1; dy <= s; dy++) for (let dx = -1; dx <= s; dx++) {
        if ((dx === -1 || dx === s) && (dy === -1 || dy === s)) continue; // no corners
        const tx = x + dx, ty = y + dy;
        if (!this.inb(tx, ty)) continue;
        const j = this.idx(tx, ty);
        if (this.tunnel[j]) continue;
        if (def.needsRoad && this.isRoad(j)) ok = true;
        if (def.needsRail && this.isRail(j)) ok = true;
      }
      if (!ok) return def.needsRoad ? 'A bus stop must be built next to a road.' : 'A train station must be built next to a railway.';
    }
    if (def.needsSubway) {
      let ok = false;
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) if (this.subway[this.idx(x + dx, y + dy)]) ok = true;
      if (!ok) return 'A subway station must be built on top of a subway tunnel. Dig a tunnel first.';
    }
    if (def.needsWater) {
      let nearWater = false;
      for (let dy = -1; dy <= s; dy++) for (let dx = -1; dx <= s; dx++) {
        const tx = x + dx, ty = y + dy;
        if (this.inb(tx, ty) && this.terrain[this.idx(tx, ty)] === 1) nearWater = true;
      }
      if (!nearWater) return `A ${def.name.toLowerCase()} must be built next to water.`;
    }
    return '';
  }
  clearCost(def, x, y) {
    let c = 0;
    for (let dy = 0; dy < def.size; dy++) for (let dx = 0; dx < def.size; dx++) {
      if (!this.inb(x + dx, y + dy)) continue;
      const i = this.idx(x + dx, y + dy);
      if (this.trees[i]) c += COST.trees;
      if (this.rubble[i]) c += COST.rubble;
    }
    return c;
  }
  placeBuilding(def, x, y) {
    const o = this.idx(x, y);
    const v = (Math.random() * 256) | 0;
    for (let dy = 0; dy < def.size; dy++) for (let dx = 0; dx < def.size; dx++) {
      const i = this.idx(x + dx, y + dy);
      this.kind[i] = K.BUILDING; this.bld[i] = def.id; this.anchor[i] = o;
      this.trees[i] = 0; this.rubble[i] = 0; this.zone[i] = 0; this.level[i] = 0; this.fire[i] = 0;
      this.variant[i] = v;
    }
    this.version++;
  }
  // Removes the whole building that covers tile i. Returns the list of freed tiles.
  removeBuilding(i, asRubble = false) {
    const o = this.anchor[i];
    if (o < 0) return [];
    const def = BLD[this.bld[i]];
    const ox = o % this.size, oy = (o / this.size) | 0;
    const freed = [];
    for (let dy = 0; dy < def.size; dy++) for (let dx = 0; dx < def.size; dx++) {
      const j = this.idx(ox + dx, oy + dy);
      this.kind[j] = K.EMPTY; this.bld[j] = 0; this.anchor[j] = -1; this.fire[j] = 0;
      this.rubble[j] = asRubble ? 1 : 0;
      freed.push(j);
    }
    this.version++;
    return freed;
  }
  buildingOrigin(i) {
    const o = this.anchor[i];
    return { x: o % this.size, y: (o / this.size) | 0, i: o, def: BLD[this.bld[i]] };
  }

  static SAVED = [['terrain', Uint8Array], ['trees', Uint8Array], ['kind', Uint8Array], ['zone', Uint8Array],
    ['level', Uint8Array], ['bld', Uint8Array], ['anchor', Int32Array], ['variant', Uint8Array],
    ['rubble', Uint8Array], ['fire', Uint8Array], ['dense', Uint8Array], ['tunnel', Uint8Array], ['subway', Uint8Array]];

  serialize() {
    const out = { size: this.size, H: U.pack(this.H) };
    for (const [name] of World.SAVED) out[name] = U.pack(this[name]);
    return out;
  }
  static deserialize(data) {
    const w = new World(data.size);
    for (const [name, Type] of World.SAVED) {
      if (data[name]) w[name] = U.unpack(data[name], Type, w.n);
    }
    if (data.H) w.H = U.unpack(data.H, Uint8Array, (w.size + 1) * (w.size + 1));
    if (!data.dense) { // saves from version 1 and 2: tall buildings become high density zones
      for (let i = 0; i < w.n; i++) if (w.kind[i] === K.ZONE && w.level[i] >= 3) w.dense[i] = 1;
    }
    w.relaxHeights();
    w.version++;
    return w;
  }
}
