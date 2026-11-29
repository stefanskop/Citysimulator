'use strict';
// The city simulation: growth, power, services, demand, budget, rewards and fires.
class Sim {
  constructor(world, state, hooks = {}) {
    this.w = world; this.s = state; this.hooks = hooks;
    this.burning = new Set();
    for (let i = 0; i < world.n; i++) if (world.fire[i]) this.burning.add(i);
    this.lastFireMsg = -999;
    if (!state.stats) state.stats = {};
    if (!state.flags) state.flags = {};
    if (state.flags.milestone === undefined) state.flags.milestone = 0;
    if (!state.flags.advice) state.flags.advice = {};
    if (!state.flags.unlocked) state.flags.unlocked = {};
    if (!state.demand.p) { state.demand.p = 0.3; state.demand.a = 0.3; }
    this.recount();
    this.refresh();
    this.computeMaps();
    this.checkUnlocks(true);
  }

  static newState(o) {
    return {
      v: SAVE_VERSION, cityName: o.name, seed: o.seed, day: 0, funds: o.funds,
      tax: { r: 7, c: 7, i: 7 }, demand: { r: 0.6, c: 0.3, i: 0.6, p: 0.3, a: 0.3 },
      stats: {}, last: null, history: [], flags: { milestone: 0, advice: {}, unlocked: {} },
    };
  }

  get year() { return START_YEAR + Math.floor(this.s.day / 360); }
  get month() { return Math.floor(this.s.day / 30) % 12; }
  dateString() { return `${MONTHS[this.month]} ${this.year}`; }
  msg(text, i = -1, type = 'info') { if (this.hooks.message) this.hooks.message(text, i, type); }
  count(key) { const c = this.s.stats.counts; return (c && c[key]) || 0; }

  // ---------- unlocking ----------
  isUnlocked(def) {
    if (!def.unlock) return true;
    return !!this.s.flags.unlocked[def.key || def.ukey];
  }
  unlockText(def) {
    const u = def.unlock;
    if (!u) return '';
    const parts = [];
    if (u.pop) parts.push(`${U.num(u.pop)} residents`);
    if (u.funds) parts.push(`${U.money(u.funds)} in the city funds`);
    if (u.portJobs) parts.push(`${U.num(u.portJobs)} jobs in the seaport`);
    if (u.airJobs) parts.push(`${U.num(u.airJobs)} jobs at the airport`);
    if (u.uni) parts.push('a university');
    if (u.lib) parts.push('a library');
    if (u.years) parts.push(`a city age of ${u.years} years`);
    if (u.parks) parts.push(`${u.parks} parks`);
    if (u.stations) parts.push(`${u.stations} train stations`);
    if (u.recycling) parts.push('a recycling center');
    if (u.regional) parts.push('a motorway connection');
    return 'Needs ' + parts.join(' and ');
  }
  unlockProgress(def) {
    const u = def.unlock, st = this.s.stats;
    if (!u) return 1;
    const parts = [];
    if (u.pop) parts.push(st.res / u.pop);
    if (u.funds) parts.push(this.s.funds / u.funds);
    if (u.portJobs) parts.push(st.port / u.portJobs);
    if (u.airJobs) parts.push(st.air / u.airJobs);
    if (u.uni) parts.push(this.count('university') / u.uni);
    if (u.lib) parts.push(this.count('library') / u.lib);
    if (u.years) parts.push(this.s.day / 360 / u.years);
    if (u.parks) parts.push(this.count('_parks') / u.parks);
    if (u.stations) parts.push(this.count('trainstation') / u.stations);
    if (u.recycling) parts.push(this.count('recycling') / u.recycling);
    if (u.regional) parts.push(st.regional ? 1 : 0);
    return U.clamp(Math.min(...parts), 0, 1);
  }
  checkUnlocks(silent) {
    const f = this.s.flags.unlocked, st = this.s.stats;
    for (const def of UNLOCKABLES) {
      if (f[def.key]) continue;
      const u = def.unlock;
      const ok = (!u.pop || st.res >= u.pop) && (!u.funds || this.s.funds >= u.funds) && (!u.portJobs || st.port >= u.portJobs)
        && (!u.airJobs || st.air >= u.airJobs) && (!u.uni || this.count('university') >= u.uni)
        && (!u.lib || this.count('library') >= u.lib) && (!u.years || this.s.day >= u.years * 360)
        && (!u.parks || this.count('_parks') >= u.parks) && (!u.stations || this.count('trainstation') >= u.stations)
        && (!u.recycling || this.count('recycling') >= u.recycling) && (!u.regional || st.regional);
      if (!ok) continue;
      f[def.key] = true;
      if (silent) continue;
      if (def.reward) this.msg(`🏆 Reward! You can now build a ${def.name} for free. Look in the toolbar under "Rewards".`, -1, 'reward');
      else this.msg(`New in the toolbar: ${def.name}!`, -1, 'good');
      if (this.hooks.unlocked) this.hooks.unlocked(def);
    }
  }

  // ---------- counting ----------
  recount() {
    const w = this.w, c = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < w.n; i++) {
      if (w.kind[i] !== K.ZONE || !w.level[i]) continue;
      c[w.zone[i]] += POP[w.zone[i]][w.level[i]];
    }
    const st = this.s.stats; st.res = c[1]; st.com = c[2]; st.ind = c[3]; st.port = c[4]; st.air = c[5];
  }
  addPop(z, d) {
    const st = this.s.stats;
    if (z === Z.R) st.res += d; else if (z === Z.C) st.com += d; else if (z === Z.I) st.ind += d; else if (z === Z.PORT) st.port += d; else st.air += d;
  }
  setLevel(i, L) {
    const w = this.w, z = w.zone[i], old = w.level[i];
    if (old === L) return;
    this.addPop(z, POP[z][L] - POP[z][old]);
    w.level[i] = L; w.variant[i] = (Math.random() * 256) | 0; w.rubble[i] = 0;
    w.version++;
    if ((old === 0) !== (L === 0)) this.powerDirty = true;
  }

  // ---------- daily tick ----------
  tick() {
    const s = this.s, w = this.w;
    const per = Math.ceil(w.n / 30), start = (s.day % 30) * per;
    for (let k = 0; k < per; k++) {
      const idx = start + k;
      if (idx >= w.n) break;
      const i = (idx * 7919) % w.n; // shuffled order so growth looks natural
      if (w.kind[i] === K.ZONE) this.growTile(i);
    }
    this.fireTick();
    if (this.powerDirty) this.computePower();
    s.day++;
    if (s.day % 30 === 0) this.monthly();
  }

  edu(i) { const w = this.w; return Math.min(255, w.covEdu[i] * 0.6 + w.covLib[i] * 0.45 + w.covUni[i] * 0.35); }

  // highest level a zone tile can reach right now; dense zones start at level 3
  maxLevel(i) {
    const w = this.w, z = w.zone[i], st = this.s.stats, pop = st.res;
    const lv = w.landValue[i] / 255, water = w.watered[i];
    if (z === Z.PORT) { if (!water) return 1; return pop >= 4000 ? 4 : pop >= 1500 ? 3 : 2; }
    if (z === Z.AIR) { if (!water) return 1; return pop >= 12000 ? 4 : pop >= 6000 ? 3 : 2; }
    if (!w.dense[i]) return water ? 2 : 1;
    if (!water) return 0;
    if (z === Z.I) {
      if (pop < 800) return 0;
      return pop >= 3000 && (st.port >= 50 || st.air >= 40 || this.count('seaport') || this.count('airport')) ? 4 : 3;
    }
    if (lv < 0.22) return 0;
    let m = 3;
    if (lv >= 0.5) {
      if (z === Z.R && this.edu(i) > 90) m = 4;
      if (z === Z.C && pop >= 2500 && (w.covUni[i] > 40 || st.air >= 40 || this.count('airport'))) m = 4;
    }
    return m;
  }

  growTile(i) {
    const w = this.w;
    if (w.fire[i]) return;
    const z = w.zone[i], L = w.level[i];
    if (w.roadDist[i] > 3 || !w.powered[i]) {
      if (L > 0 && Math.random() < 0.2) this.setLevel(i, w.dense[i] && L === 3 ? 0 : L - 1);
      return;
    }
    const D = this.s.demand;
    const d = [0, D.r, D.c, D.i, D.p, D.a][z];
    const lv = w.landValue[i] / 255, pol = w.pollution[i] / 255, cr = w.crime[i] / 255;
    let q;
    const trash = this.s.stats.garbageOn && w.covGarbage[i] < 30 ? 0.15 : 0;
    if (z === Z.R) q = lv * 0.9 - pol * 1.0 - cr * 0.5 + this.edu(i) / 255 * 0.1 + w.covHealth[i] / 255 * 0.1 + w.covTransit[i] / 255 * 0.05 - 0.2 - trash;
    else if (z === Z.C) q = lv * 0.7 - cr * 0.5 - pol * 0.3 + w.covTransit[i] / 255 * 0.08 - 0.15 - trash * 0.6;
    else q = 0.15 - cr * 0.2;
    const score = d + q * 0.6;
    const maxL = this.maxLevel(i);
    const minL = w.dense[i] ? 3 : 1;
    if (L > maxL) { if (Math.random() < 0.3) this.setLevel(i, maxL < minL ? 0 : L - 1); return; }
    if (score > 0 && L < maxL && Math.random() < 0.12 + score * 0.5) this.setLevel(i, Math.max(L + 1, minL));
    else if (score < -0.3 && L > 0 && Math.random() < 0.15) this.setLevel(i, L - 1 < minL ? 0 : L - 1);
  }

  // ---------- networks and coverage ----------
  refresh() {
    this.computeRoadDist();
    this.computePower();
    this.computeServices();
  }

  computeRoadDist() {
    const w = this.w, S = w.size, n = w.n, dist = w.roadDist;
    dist.fill(255);
    const q = new Int32Array(n); let qh = 0, qt = 0;
    for (let i = 0; i < n; i++) if (w.isRoad(i) && !w.tunnel[i]) { dist[i] = 0; q[qt++] = i; }
    while (qh < qt) {
      const i = q[qh++], d = dist[i];
      if (d >= 4) continue;
      const x = i % S, y = (i / S) | 0;
      const nb = [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1];
      for (const j of nb) if (j >= 0 && dist[j] > d + 1) { dist[j] = d + 1; q[qt++] = j; }
    }
  }

  computePower() {
    const w = this.w, S = w.size, n = w.n, pw = w.powered;
    pw.fill(0);
    const seen = new Uint8Array(n), q = new Int32Array(n);
    const cond = i => w.kind[i] !== K.EMPTY; // roads, power lines, zones and buildings carry electricity
    let totalCap = 0, totalUse = 0;
    for (let s0 = 0; s0 < n; s0++) {
      if (seen[s0] || w.kind[s0] !== K.BUILDING || !BLD[w.bld[s0]].power) continue;
      let qh = 0, qt = 0, cap = 0;
      q[qt++] = s0; seen[s0] = 1;
      while (qh < qt) {
        const i = q[qh++];
        if (w.kind[i] === K.BUILDING && w.anchor[i] === i && BLD[w.bld[i]].power) {
          const def = BLD[w.bld[i]];
          cap += def.key === 'wind' ? def.power + Math.min(15, w.tileMax(i) * 3) : def.power;
        }
        const x = i % S, y = (i / S) | 0;
        const nb = [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1];
        for (const j of nb) if (j >= 0 && !seen[j] && cond(j)) { seen[j] = 1; q[qt++] = j; }
      }
      let rem = cap;
      for (let k = 0; k < qt; k++) {
        const i = q[k], kd = w.kind[i];
        let c = 0;
        if (kd === K.ZONE && w.level[i]) c = 1;
        else if (kd === K.BUILDING && !BLD[w.bld[i]].power && !BLD[w.bld[i]].reward && BLD[w.bld[i]].cat !== 'parks') c = 1;
        totalUse += c;
        if (c === 0 || rem >= c) { pw[i] = 1; rem -= c; }
      }
      totalCap += cap;
    }
    const st = this.s.stats;
    st.powerCap = totalCap; st.powerUse = totalUse;
    this.powerDirty = false;
  }

  stamp(map, cx, cy, R, binary) {
    const w = this.w;
    for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) {
      for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
        if (!w.inb(x, y)) continue;
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d > R) continue;
        const i = y * w.size + x;
        const v = binary ? 1 : Math.min(255, Math.round(255 * (1.3 - d / R)));
        if (v > map[i]) map[i] = v;
      }
    }
  }

  computeServices() {
    const w = this.w, S = w.size;
    for (const m of ['watered', 'covFire', 'covPolice', 'covEdu', 'covUni', 'covLib', 'covHealth', 'covGarbage', 'covTransit']) w[m].fill(0);
    const counts = { _parks: 0, _subwayActive: 0 };
    BUILDINGS.forEach(b => { counts[b.key] = 0; });
    const st = this.s.stats;
    // subway: stations work when at least two of them are connected by tunnels
    const comp = new Int32Array(w.n).fill(-1), compSt = [];
    for (let s0 = 0; s0 < w.n; s0++) {
      if (!w.subway[s0] || comp[s0] >= 0) continue;
      const id = compSt.length, q = [s0]; comp[s0] = id; let nst = 0;
      for (let k = 0; k < q.length; k++) {
        const i = q[k], x = i % S, y = (i / S) | 0;
        if (w.kind[i] === K.BUILDING && BLD[w.bld[i]].key === 'subwaystation') nst++;
        for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1]) if (j >= 0 && w.subway[j] && comp[j] < 0) { comp[j] = id; q.push(j); }
      }
      compSt.push(nst);
    }
    // garbage: how much trash can the city handle?
    let cap = 0;
    for (let i = 0; i < w.n; i++) {
      if (w.kind[i] !== K.BUILDING || w.anchor[i] !== i) continue;
      const def = BLD[w.bld[i]];
      if (def.garbageCap && (w.powered[i] || def.key === 'landfill')) cap += def.garbageCap;
    }
    const need = (st.res || 0) + ((st.com || 0) + (st.ind || 0)) * 0.5;
    const gf = need <= 0 ? (cap > 0 ? 1 : 0) : Math.min(1, cap / need);
    st.garbageCap = cap; st.garbageNeed = Math.round(need); st.garbageOn = (st.res || 0) >= 800;
    for (let i = 0; i < w.n; i++) {
      if (w.kind[i] !== K.BUILDING || w.anchor[i] !== i) continue;
      const def = BLD[w.bld[i]];
      counts[def.key]++;
      if (def.cat === 'parks') counts._parks++;
      if (!w.powered[i] && def.cat !== 'parks' && !def.reward) continue;
      const cx = (i % S) + def.size / 2, cy = ((i / S) | 0) + def.size / 2;
      if (def.water) this.stamp(w.watered, cx, cy, def.water, true);
      if (def.key === 'subwaystation' && !(comp[i] >= 0 && compSt[comp[i]] >= 2)) continue;
      if (def.key === 'subwaystation') counts._subwayActive++;
      if (def.cover === 'covGarbage') { if (gf > 0) this.stampScaled(w.covGarbage, cx, cy, def.radius, gf); continue; }
      if (def.cover) this.stamp(w[def.cover], cx, cy, def.radius, false);
    }
    st.counts = counts;
  }
  stampScaled(map, cx, cy, R, f) {
    const w = this.w;
    for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
      if (!w.inb(x, y)) continue;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d > R) continue;
      const i = y * w.size + x, v = Math.min(255, Math.round(255 * Math.min(1, 1.5 - d / R) * f));
      if (v > map[i]) map[i] = v;
    }
  }
  // Is a railway at the map border connected to a train station?
  railConnection() {
    const w = this.w, S = w.size, seen = new Uint8Array(w.n), q = [];
    for (let k = 0; k < S; k++) for (const i of [k, (S - 1) * S + k, k * S, k * S + S - 1]) if (w.isRail(i) && !seen[i]) { seen[i] = 1; q.push(i); }
    while (q.length) {
      const i = q.pop(), x = i % S, y = (i / S) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1]) {
        if (j < 0 || seen[j]) continue;
        if (w.kind[j] === K.BUILDING) { const key = BLD[w.bld[j]].key; if (key === 'trainstation' || key === 'grandstation') return true; }
        if (w.isRail(j)) { seen[j] = 1; q.push(j); }
      }
    }
    return false;
  }

  // Is a motorway at the map border connected to the city's roads?
  regionalConnection() {
    const w = this.w, S = w.size, seen = new Uint8Array(w.n), q = [];
    for (let k = 0; k < S; k++) for (const i of [k, (S - 1) * S + k, k * S, k * S + S - 1]) if (w.isMotorway(i) && !seen[i]) { seen[i] = 1; q.push(i); }
    let roads = 0;
    while (q.length) {
      const i = q.pop(), x = i % S, y = (i / S) | 0;
      if (w.isRoad(i)) roads++;
      for (const j of [x > 0 ? i - 1 : -1, x < S - 1 ? i + 1 : -1, y > 0 ? i - S : -1, y < S - 1 ? i + S : -1]) {
        if (j < 0 || seen[j] || !w.isWay(j)) continue;
        if (w.isMotorway(i) && w.isRoad(j)) continue; // motorways only connect to highways
        seen[j] = 1; q.push(j);
      }
    }
    return roads > 0;
  }

  // ---------- monthly maps: traffic, pollution, crime, land value ----------
  computeMaps() {
    const w = this.w, S = w.size, n = w.n, st = this.s.stats;
    const dens = new Float32Array(n), pol = new Float32Array(n), park = new Float32Array(n), water = new Float32Array(n);
    const land = new Float32Array(n), hw = new Float32Array(n);
    let roads = 0, bridges = 0, highways = 0, hwBridges = 0, motorways = 0, mwBridges = 0, lines = 0, rails = 0, railBridges = 0, tunnels = 0, subways = 0;
    let zoneTiles = 0, unpoweredZones = 0, noRoadZones = 0, denseWaiting = 0;
    for (let i = 0; i < n; i++) {
      const k = w.kind[i];
      if (w.terrain[i] === 1) water[i] = 1;
      if (w.subway[i]) subways++;
      if (w.tunnel[i]) tunnels++;
      if (k === K.RAIL || k === K.RAILROAD) { if (w.terrain[i]) railBridges++; else rails++; }
      if (w.trees[i]) park[i] += 0.1 * w.trees[i];
      if (k === K.ZONE) {
        zoneTiles++;
        if (!w.powered[i]) unpoweredZones++;
        if (w.roadDist[i] > 3) noRoadZones++;
        const L = w.level[i], z = w.zone[i];
        if (!L && w.dense[i] && w.powered[i] && w.roadDist[i] <= 3) denseWaiting++;
        if (L) {
          dens[i] = POP[z][L];
          if (z === Z.I) pol[i] = (w.dense[i] ? 60 + L * 45 : 25 + L * 25) * (1 - w.covUni[i] / 255 * 0.4);
          else if (z === Z.PORT) pol[i] = 30 + L * 25;
          else if (z === Z.AIR) pol[i] = 50 + L * 30; // noise
        }
      } else if (k === K.BUILDING) {
        const def = BLD[w.bld[i]];
        if (def.pollution) pol[i] = def.pollution;
        if (def.park) park[i] += def.park;
        if (def.landmark) land[i] = def.landmark;
      } else if (k === K.ROAD || k === K.ROADPOWER || k === K.RAILROAD) {
        if (w.terrain[i]) bridges++; else roads++;
        if (k === K.ROADPOWER) lines++;
      } else if (k === K.HIGHWAY) {
        hw[i] = 1;
        if (w.terrain[i]) hwBridges++; else highways++;
      } else if (k === K.MOTORWAY) {
        hw[i] = 1.6;
        if (w.terrain[i]) mwBridges++; else motorways++;
      } else if (k === K.POWER) lines++;
    }
    const tr = U.boxBlur(U.boxBlur(dens, S, S, 4), S, S, 2);
    const hwNear = U.boxBlur(U.boxBlur(hw, S, S, 4), S, S, 2);
    for (let i = 0; i < n; i++) {
      if (w.isRoad(i)) {
        const relief = (1 - Math.min(0.6, hwNear[i] * 5)) * (1 - w.covTransit[i] / 255 * 0.45);
        w.traffic[i] = Math.min(255, tr[i] * 2.5 * relief);
        pol[i] += w.traffic[i] * 0.35;
      } else if (w.isHighway(i) || w.isMotorway(i)) {
        w.traffic[i] = Math.min(255, (tr[i] * 3 + (w.isMotorway(i) ? 90 : 40)) * (1 - w.covTransit[i] / 255 * 0.25));
        pol[i] += w.traffic[i] * 0.2;
      } else w.traffic[i] = 0;
    }
    const p = U.boxBlur(U.boxBlur(pol, S, S, 3), S, S, 2);
    const cd = U.boxBlur(dens, S, S, 3);
    const wv = U.boxBlur(water, S, S, 3);
    const pv = U.boxBlur(park, S, S, 3);
    const lm = U.boxBlur(U.boxBlur(land, S, S, 4), S, S, 2);
    let lvSum = 0, polSum = 0, crSum = 0, dev = 0;
    for (let i = 0; i < n; i++) {
      const pl = Math.min(255, p[i] * 1.6);
      w.pollution[i] = pl;
      const cr = cd[i] > 1 ? U.clamp(cd[i] * 1.1 + 10 - w.covPolice[i] * 0.9, 0, 255) : 0;
      w.crime[i] = cr;
      if (w.terrain[i] === 1) { w.landValue[i] = 0; continue; }
      const view = Math.min(12, w.tileMax(i) * 2); // nice views from the hills
      const lv = 55 + Math.min(1, wv[i] * 3) * 55 + Math.min(1, pv[i] * 5) * 70 + Math.min(1, lm[i] * 6) * 45 + view
        + w.covPolice[i] * 0.06 + w.covFire[i] * 0.04 + w.covEdu[i] * 0.08 + w.covLib[i] * 0.05 + w.covUni[i] * 0.06 + w.covHealth[i] * 0.1
        + w.covTransit[i] * 0.06 - (st.garbageOn && w.covGarbage[i] < 30 ? 28 : 0)
        - pl * 0.8 - cr * 0.4;
      w.landValue[i] = U.clamp(lv, 0, 255);
      if (w.kind[i] === K.ZONE && w.level[i]) { dev++; lvSum += w.landValue[i]; polSum += pl; crSum += cr; }
    }
    const regional = motorways + mwBridges > 0 && this.regionalConnection();
    if (regional && !st.regional) this.msg('Great news! Your city is now connected to the national motorway network. More people and companies will come.', -1, 'good');
    const railRegional = rails + railBridges > 0 && this.railConnection();
    if (railRegional && !st.railRegional) this.msg('All aboard! Your train station is now connected to the national railway network.', -1, 'good');
    let garbageMissing = 0;
    if (st.garbageOn) for (let i = 0; i < n; i++) if (w.kind[i] === K.ZONE && w.level[i] && w.zone[i] <= 2 && w.covGarbage[i] < 30) garbageMissing++;
    Object.assign(st, {
      roads, bridges, highways, hwBridges, motorways, mwBridges, lines, zoneTiles, unpoweredZones, noRoadZones, denseWaiting, regional,
      rails, railBridges, tunnels, subways, railRegional, garbageMissing,
      avgLandValue: dev ? lvSum / dev : 0, avgPollution: dev ? polSum / dev : 0, avgCrime: dev ? crSum / dev : 0,
    });
  }

  computeDemand() {
    const st = this.s.stats, t = this.s.tax;
    const res = st.res, com = st.com, ind = st.ind, jobs = com + ind + st.port + st.air;
    const years = this.s.day / 360;
    const hwBonus = Math.min(250, ((st.highways || 0) + (st.hwBridges || 0)) * 2 + ((st.motorways || 0) + (st.mwBridges || 0)) * 2);
    const reg = st.regional ? 1 : 0, rreg = st.railRegional ? 1 : 0;
    const transit = this.count('busstop') * 8 + this.count('trainstation') * 60 + this.count('_subwayActive') * 50 + this.count('grandstation') * 150;
    let shopping = 0;
    for (const b of BUILDINGS) if (b.shopping) shopping += this.count(b.key) * b.shopping;
    const resT = jobs * 2.4 + 150 + reg * 250 + rreg * 200;
    const comT = res * 0.2 + 15 + transit + hwBonus * 0.5 + st.air * 4 + shopping + this.count('stadium') * 250 + this.count('airport') * 400 + reg * 200;
    const indT = res * 0.28 + 60 + years * 5 + rreg * 300 + this.count('trainstation') * 40 + hwBonus + st.port * 3.5 + st.air * 1.5 + this.count('seaport') * 350 + reg * 350;
    const portT = ind * 0.25 + 30 + reg * 60;
    const airT = (com + res * 0.05) * 0.22 + 20 + this.count('stadium') * 60 + reg * 60;
    let dr = (resT - res) / Math.max(resT, 150);
    let dc = (comT - com) / Math.max(comT, 40);
    let di = (indT - ind) / Math.max(indT, 60);
    let dp = (portT - st.port) / Math.max(portT, 40);
    let da = (airT - st.air) / Math.max(airT, 40);
    dr -= (t.r - 7) * 0.06; dc -= (t.c - 7) * 0.06; di -= (t.i - 7) * 0.06; dp -= (t.i - 7) * 0.04; da -= (t.c - 7) * 0.04;
    const D = this.s.demand, cl = v => U.clamp(v, -1, 1);
    D.r = D.r * 0.4 + cl(dr) * 0.6;
    D.c = D.c * 0.4 + cl(dc) * 0.6;
    D.i = D.i * 0.4 + cl(di) * 0.6;
    D.p = D.p * 0.4 + cl(dp) * 0.6;
    D.a = D.a * 0.4 + cl(da) * 0.6;
  }

  // Calculates this month's income and expenses (without paying them).
  computeBudget() {
    const st = this.s.stats, t = this.s.tax;
    let tickets = 0;
    for (const b of BUILDINGS) if (b.income) tickets += this.count(b.key) * b.income;
    const inc = {
      r: st.res * t.r / 100 * 1.5, c: (st.com + st.air * 0.5) * t.c / 100 * 1.5, i: (st.ind + st.port * 0.5) * t.i / 100 * 1.5,
      trade: st.port * 0.6 + st.air * 0.8, tickets,
    };
    const exp = {
      roads: (st.roads || 0) * UPKEEP.road + (st.bridges || 0) * UPKEEP.bridge + (st.lines || 0) * UPKEEP.power
        + (st.highways || 0) * UPKEEP.highway + (st.hwBridges || 0) * UPKEEP.hwBridge
        + (st.motorways || 0) * UPKEEP.motorway + (st.mwBridges || 0) * UPKEEP.mwBridge
        + (st.rails || 0) * UPKEEP.rail + (st.railBridges || 0) * UPKEEP.railBridge + (st.tunnels || 0) * UPKEEP.tunnel,
    };
    BUDGET_CATS.forEach(c => { exp[c] = 0; });
    const counts = st.counts || {};
    for (const b of BUILDINGS) exp[b.cat] += (counts[b.key] || 0) * b.upkeep;
    exp.transport += (st.port + st.air) * 0.15;
    exp.transit += (st.subways || 0) * UPKEEP.subway;
    const ti = Object.values(inc).reduce((a, b) => a + b, 0);
    const te = Object.values(exp).reduce((a, b) => a + b, 0);
    return { inc, exp, ti, te, balance: ti - te };
  }

  monthly() {
    this.refresh();
    this.computeMaps();
    this.computeDemand();
    const b = this.computeBudget();
    this.s.funds += b.balance;
    this.s.last = b;
    if (this.s.day >= 360) this.igniteFires();
    this.milestones();
    this.checkUnlocks(false);
    this.advise();
    this.s.history.push({ d: this.s.day, pop: this.s.stats.res, funds: Math.round(this.s.funds) });
    if (this.s.history.length > 240) this.s.history.shift();
    if (this.month === 0 && this.hooks.newYear) this.hooks.newYear();
  }

  milestones() {
    const f = this.s.flags, pop = this.s.stats.res;
    while (f.milestone < MILESTONES.length && pop >= MILESTONES[f.milestone][0]) {
      this.msg(MILESTONES[f.milestone][1], -1, 'good');
      f.milestone++;
    }
  }

  advise() {
    const s = this.s, st = s.stats, now = Math.floor(s.day / 30);
    if (now % 2) return;
    const A = s.flags.advice, c = st.counts || {}, un = s.flags.unlocked;
    const tips = [];
    if (st.zoneTiles > 0 && st.powerCap === 0) tips.push(['nopower', 'Your city has no power plant. Build one and connect it to your zones with a road or a power line.']);
    if (st.powerCap > 0 && st.powerUse > st.powerCap) tips.push(['overload', 'Brownout! Your power plants cannot produce enough electricity. Build another power plant.']);
    if (st.unpoweredZones > 5 && st.powerCap > 0) tips.push(['unpowered', 'Some zones have no electricity. Connect them to a power plant with roads or power lines.']);
    if (st.noRoadZones > 5) tips.push(['noroad', 'Some zones are too far from a road. Every zone needs a road within 3 tiles. Highways do not count!']);
    if (s.funds < 0) tips.push(['debt', 'The city is in debt! Raise taxes or reduce your expenses.']);
    if (st.res > 400 && !c.wtower && !c.pump) tips.push(['water', 'Citizens want running water. Build a water tower or a water pump so that buildings can grow bigger.']);
    if (st.denseWaiting > 8) tips.push(['dense', 'Some high-density zones stay empty. They need water and a good land value – try parks, schools and less pollution.']);
    if (st.res > 600 && !c.fire) tips.push(['fire', 'There is no fire station. A small fire could destroy a whole neighborhood!']);
    if (st.avgCrime > 70) tips.push(['crime', 'Crime is rising. Build a police station near the homes.']);
    if (st.res > 1500 && !c.school) tips.push(['school', 'Parents are asking for a school for their children.']);
    if (un.library && !c.library && st.res > 2500) tips.push(['library', 'Citizens would love a library. It helps education.']);
    if (st.res > 2500 && !c.hospital) tips.push(['hospital', 'Citizens need a hospital. Good health care makes people happy.']);
    if (un.university && !c.university && st.res > 5000) tips.push(['uni', 'Companies are looking for well-educated people. A university helps to build office towers.']);
    if (un.zonePort && !st.port && st.res > 3000) tips.push(['port', 'Factories want to sell their goods all over the world. Zone a seaport at the water!']);
    if (un.zoneAir && !st.air && st.res > 7000) tips.push(['air', 'Business people want to fly. Zone a big area for an airport.']);
    if (st.garbageOn && !c.garbage) tips.push(['garbage', 'Trash is piling up in the streets! Build a garbage depot and a landfill.']);
    if (c.garbage && !st.garbageCap) tips.push(['landfill', 'The garbage trucks have nowhere to bring the trash. Build a landfill, far away from homes.']);
    if (st.garbageCap && st.garbageNeed > st.garbageCap) tips.push(['garbcap', 'The landfill is full. Build another landfill or a recycling center.']);
    if (st.garbageOn && c.garbage && st.garbageMissing > 20) tips.push(['garbcov', 'Some neighborhoods have no garbage collection. Build another garbage depot there.']);
    if (st.res > 2000 && !c.busstop) tips.push(['bus', 'Citizens want to take the bus. Build bus stops next to busy roads.']);
    if (un.trainstation && st.res > 4000 && !c.trainstation) tips.push(['train', 'Build a railway and a train station. Trains carry people and goods and take traffic off the roads.']);
    if (un.subwaystation && st.res > 9000 && !c.subwaystation) tips.push(['subway', 'The city center is crowded. Dig subway tunnels and connect two or more subway stations.']);
    if (c.subwaystation && !c._subwayActive) tips.push(['subway2', 'Your subway stations are not connected. Connect at least two stations with subway tunnels.']);
    if (st.avgPollution > 80) tips.push(['pollution', 'The air is very polluted. Keep homes away from factories, plant trees and build parks.']);
    if (st.res > 3000 && !(st.highways + st.hwBridges)) tips.push(['highway', 'The streets are getting busy. A highway can take a lot of traffic away from them.']);
    if (st.res > 6000 && !st.regional) tips.push(['motorway', 'Build a motorway to the edge of the map. It connects your city with the whole country.']);
    if (s.demand.r > 0.5) tips.push(['demR', 'People want to move to your city! Zone more residential areas.']);
    if (s.demand.c > 0.5) tips.push(['demC', 'Residents want to go shopping. Zone more commercial areas.']);
    if (s.demand.i > 0.5) tips.push(['demI', 'Companies are looking for land. Zone more industrial areas.']);
    for (const [id, text] of tips) {
      if (A[id] === undefined || now - A[id] >= 10) { A[id] = now; this.msg(text, -1, 'advice'); break; }
    }
  }

  // ---------- fire ----------
  flammable(i) {
    const w = this.w, k = w.kind[i];
    return (k === K.ZONE && w.level[i] > 0) || (k === K.BUILDING && !BLD[w.bld[i]].reward) || (k === K.EMPTY && w.trees[i] > 0);
  }
  ignite(i) {
    if (this.w.fire[i] || !this.flammable(i)) return;
    this.w.fire[i] = FIRE_DAYS;
    this.burning.add(i);
  }
  extinguish(i) { this.w.fire[i] = 0; this.burning.delete(i); }

  igniteFires() {
    const w = this.w, S = w.size;
    for (let i = 0; i < w.n; i++) {
      const k = w.kind[i];
      if (!(k === K.BUILDING || (k === K.ZONE && w.level[i])) || w.fire[i]) continue;
      const base = (k === K.ZONE && w.zone[i] === Z.I) ? (w.dense[i] ? 0.0005 : 0.0002) : 0.0001;
      if (Math.random() < base * (1 - w.covFire[i] / 255 * 0.85)) {
        this.ignite(i);
        if (w.fire[i] && this.s.day - this.lastFireMsg > 20) {
          this.lastFireMsg = this.s.day;
          this.msg(`Fire! A building is burning near (${i % S}, ${(i / S) | 0}). Click here to see it.`, i, 'fire');
        }
      }
    }
  }

  fireTick() {
    if (!this.burning.size) return;
    const w = this.w, S = w.size;
    let changed = false;
    for (const i of [...this.burning]) {
      if (!w.fire[i]) { this.burning.delete(i); continue; }
      const cov = w.covFire[i] / 255;
      if (cov > 0.25 && Math.random() < 0.08 + cov * 0.2) { this.extinguish(i); continue; }
      if (Math.random() < 0.06 * (1 - cov * 0.8)) {
        const x = i % S, y = (i / S) | 0;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const [dx, dy] = dirs[(Math.random() * 4) | 0];
        if (w.inb(x + dx, y + dy)) this.ignite(w.idx(x + dx, y + dy));
      }
      w.fire[i]--;
      if (w.fire[i] === 0) { this.burnDown(i); changed = true; }
    }
    if (changed) this.refresh();
  }

  burnDown(i) {
    const w = this.w;
    this.burning.delete(i);
    const k = w.kind[i];
    if (k === K.ZONE) { this.setLevel(i, 0); w.rubble[i] = 1; }
    else if (k === K.BUILDING) {
      for (const j of w.removeBuilding(i, true)) this.burning.delete(j);
    } else { w.trees[i] = 0; w.rubble[i] = 1; }
    w.version++;
  }
}
