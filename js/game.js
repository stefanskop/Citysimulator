'use strict';
// In-game controller: input, tools, top bar, dialogs, saving.
const SPEEDS = [0, 170, 70, 18]; // milliseconds per game day
const SPEED_NAMES = ['Paused', 'Slow', 'Normal', 'Fast'];
const MSG_ICONS = { info: 'ℹ️', advice: '💡', fire: '🔥', warn: '⚠️', good: '🎉', save: '💾', reward: '🏆' };

const $ = id => document.getElementById(id);

const Game = {
  init() {
    this.cv = $('view');
    this.renderer = new (typeof Renderer3D !== 'undefined' ? Renderer3D : Renderer)(this.cv, $('minimap')); // the 3D version brings its own renderer
    this.keys = {};
    this.messages = [];
    this.loop = this.loop.bind(this);
    this.prefs = Object.assign({ dayNight: true, seasons: true, weather: true, detail: 'high' }, Store.get('lm.prefs', {}));
    this.dayTime = 0.33;
    this.weather = { clouds: 0, rain: 0, snow: 0, fog: 0 };
    this.weatherTarget = { clouds: 0, rain: 0, snow: 0, fog: 0 };
    this.weatherTimer = 30;
    this.buildToolbar();
    this.bindInput();
    this.bindTopbar();
    const sel = $('overlay-select');
    sel.innerHTML = OVERLAYS.map(o => `<option value="${o.id}">${o.name}</option>`).join('');
    sel.addEventListener('change', () => { this.renderer.overlay = sel.value; sel.blur(); });
    window.addEventListener('resize', () => { if (this.running) this.renderer.resize(); });
  },

  start(world, state, meta) {
    this.world = world; this.state = state;
    this.cityId = meta.cityId; this.player = meta.player;
    this.messages = [];
    this.sim = new Sim(world, state, {
      message: (t, i, type) => this.news(t, i, type),
      newYear: () => this.save('auto'),
      unlocked: () => this.refreshToolbar(),
    });
    this.renderer.setWorld(world);
    this.refreshToolbar();
    this.renderer.resize();
    if (state.cam) { Object.assign(this.renderer.cam, state.cam); this.renderer.clamp(); }
    this.renderer.overlay = 'none'; $('overlay-select').value = 'none';
    this.speed = 2; this.acc = 0; this.lastTs = 0; this.lastUi = 0;
    this.dayTime = state.dayTime ?? 0.33;
    this.setTool('query');
    this.closeModal(); this.hideQuery();
    this.running = true;
    requestAnimationFrame(this.loop);
    this.updateUI();
    $('news-text').textContent = '';
    if (meta.isNew) {
      this.news(`Welcome to ${state.cityName}, Mayor ${meta.player.name}!`, -1, 'good');
      this.showWelcome();
    } else {
      this.news(`Welcome back to ${state.cityName}, Mayor ${meta.player.name}!`, -1, 'good');
    }
  },
  stop() { this.running = false; },

  loop(ts) {
    if (!this.running) return;
    const dt = this.lastTs ? Math.min(250, ts - this.lastTs) : 16;
    this.lastTs = ts;
    const ms = SPEEDS[this.speed];
    if (ms && !this.modalOpen) {
      this.acc += dt;
      let n = 0;
      while (this.acc >= ms && n < 40) { this.sim.tick(); this.acc -= ms; n++; }
      if (n >= 40) this.acc = 0;
    }
    // keyboard scrolling
    const cam = this.renderer.cam, sp = 700 * dt / 1000 / cam.z;
    let moved = false;
    if (this.keys.ArrowLeft || this.keys.a) { cam.x -= sp; moved = true; }
    if (this.keys.ArrowRight || this.keys.d) { cam.x += sp; moved = true; }
    if (this.keys.ArrowUp || this.keys.w) { cam.y -= sp; moved = true; }
    if (this.keys.ArrowDown || this.keys.s) { cam.y += sp; moved = true; }
    if (moved) this.renderer.clamp();

    this.updateEnvironment(dt / 1000);
    this.renderer.render(ts / 1000);
    this.renderer.updateMinimap();
    this.renderer.drawMinimap();
    if (ts - this.lastUi > 250) { this.updateUI(); this.lastUi = ts; }
    requestAnimationFrame(this.loop);
  },

  // ---------- toolbar (single tools and groups with a pop-up menu) ----------
  buildToolbar() {
    const tb = $('toolbar');
    tb.innerHTML = '';
    this.groupTool = {};
    for (const grp of TOOL_GROUPS) {
      const b = document.createElement('button');
      b.className = 'tool' + (grp.tools.length > 1 ? ' group' : '');
      b.dataset.group = grp.id;
      b.title = grp.name;
      this.groupTool[grp.id] = grp.tools[0];
      b.addEventListener('click', () => {
        if (grp.tools.length === 1) { this.closeFlyout(); this.setTool(grp.tools[0]); }
        else this.openFlyout(grp, b);
      });
      b.addEventListener('mouseenter', () => { if (grp.tools.length === 1) this.showToolInfo(TOOLS.find(t => t.id === grp.tools[0])); });
      b.addEventListener('mouseleave', () => this.showToolInfo(this.tool));
      tb.appendChild(b);
      this.setGroupIcon(grp.id);
    }
  },
  setGroupIcon(gid) {
    const b = document.querySelector(`#toolbar .tool[data-group="${gid}"]`);
    if (!b) return;
    const grp = TOOL_GROUPS.find(g => g.id === gid);
    const t = grp.id === 'g_rewards' ? null : TOOLS.find(x => x.id === this.groupTool[gid]);
    b.innerHTML = '';
    if (!t) b.innerHTML = '<span class="emoji">🏆</span>';
    else if (t.emoji) b.innerHTML = `<span class="emoji">${t.emoji}</span>`;
    else b.appendChild(this.toolIcon(t));
    if (grp.tools.length > 1) b.insertAdjacentHTML('beforeend', '<span class="more">▸</span>');
    if (gid === 'g_rewards' && this.sim) {
      const ready = grp.tools.some(id => { const d = TOOLS.find(x => x.id === id).building; return this.sim.isUnlocked(d) && !this.sim.count(d.key); });
      if (ready) b.insertAdjacentHTML('beforeend', '<span class="badge">!</span>');
    }
  },
  refreshToolbar() { if (!this.sim) return; TOOL_GROUPS.forEach(g => this.setGroupIcon(g.id)); this.markActive(); },
  toolState(t) {
    const d = t.building || (t.ukey ? { key: t.ukey, unlock: t.unlock } : null);
    if (!d || !this.sim) return { ok: true };
    if (!this.sim.isUnlocked(d)) return { ok: false, why: this.sim.unlockText(d) };
    if (d.reward && this.sim.count(d.key)) return { ok: false, why: 'Already built' };
    return { ok: true };
  },
  openFlyout(grp, btn) {
    const fl = $('flyout');
    if (!fl.classList.contains('hidden') && fl.dataset.group === grp.id) { this.closeFlyout(); return; }
    fl.dataset.group = grp.id;
    fl.innerHTML = `<div class="fl-title">${U.esc(grp.name)}</div>`;
    fl.classList.toggle('grid', grp.tools.length > 7);
    for (const id of grp.tools) {
      const t = TOOLS.find(x => x.id === id), st = this.toolState(t);
      const row = document.createElement('button');
      row.className = 'fl-item' + (st.ok ? '' : ' locked') + (this.tool && this.tool.id === id ? ' active' : '');
      row.appendChild(this.toolIcon(t));
      const price = t.building && t.building.reward ? 'Free' : t.cost ? '$' + U.num(t.cost) + (t.type === 'line' ? ' / tile' : '') : '';
      row.insertAdjacentHTML('beforeend', `<span class="fl-text"><b>${U.esc(t.name)}</b><small>${st.ok ? price : '🔒 ' + U.esc(st.why)}</small></span>`);
      row.addEventListener('mouseenter', () => this.showToolInfo(t));
      row.addEventListener('click', () => {
        if (!st.ok) { this.news(`${t.name}: ${st.why}.`, -1, 'warn'); return; }
        this.groupTool[grp.id] = id;
        this.setGroupIcon(grp.id);
        this.setTool(id);
        this.closeFlyout();
      });
      fl.appendChild(row);
    }
    const r = btn.getBoundingClientRect();
    fl.classList.remove('hidden');
    fl.style.left = (r.right + 8) + 'px';
    fl.style.top = Math.max(64, Math.min(window.innerHeight - fl.offsetHeight - 10, r.top - 6)) + 'px';
  },
  closeFlyout() { $('flyout').classList.add('hidden'); },
  toolIcon(t) {
    const c = document.createElement('canvas');
    c.width = 84; c.height = 84;
    const g = c.getContext('2d');
    if (t.emoji) { g.font = '52px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t.emoji, 42, 46); return c; }
    let list;
    if (t.id === 'road') list = [Spr.road(10, false)];
    else if (t.id === 'highway') list = [Spr.highway(5, false)];
    else if (t.id === 'power') list = [Spr.grass(0, 0), Spr.poles(10)];
    else if (t.id === 'motorway') list = [Spr.motorway(5)];
    else if (t.id === 'rail') list = [Spr.rail(5)];
    else if (t.zone === Z.PORT) list = [Spr.portGround(4), Spr.portBld(3, true, 4, 1)];
    else if (t.zone === Z.AIR) list = [Spr.airGround('ap', 3, false, 0), Spr.airBld('ap', 3, 'x', 1)];
    else if (t.zone) list = [Spr.lot(t.zone), Spr.zoneBld(t.zone, t.dense ? (t.zone === 1 ? 4 : 3) : 1, t.dense ? 6 : 9)];
    else list = [Spr.pad(t.building.ground, 0, t.building.size), Spr.building(t.building.key)];
    Spr.drawIcon(g, list, 84, 84);
    return c;
  },
  markActive() {
    document.querySelectorAll('#toolbar .tool').forEach(b => {
      const grp = TOOL_GROUPS.find(g => g.id === b.dataset.group);
      b.classList.toggle('active', !!this.tool && grp.tools.includes(this.tool.id));
    });
  },
  setTool(id) {
    this.tool = TOOLS.find(t => t.id === id);
    const grp = TOOL_GROUPS.find(g => g.tools.includes(id));
    if (grp && this.groupTool[grp.id] !== id) { this.groupTool[grp.id] = id; this.setGroupIcon(grp.id); }
    this.markActive();
    this.drag = null;
    this.showToolInfo(this.tool);
    this.cv.style.cursor = this.tool.type === 'query' ? 'grab' : 'crosshair';
    this.renderer.subwayTool = id === 'subway' || id === 'b_subwaystation';
    this.updatePreview();
  },
  showToolInfo(t) {
    if (!t) return;
    const free = t.building && t.building.reward;
    const cost = free ? '<span class="cost">Free reward</span>' : t.cost ? `<span class="cost">$${U.num(t.cost)}${t.type === 'line' || t.type === 'rect' ? ' per tile' : ''}</span>` : '';
    const up = t.building && t.building.upkeep ? `<span class="upkeep">Upkeep: $${t.building.upkeep}/month</span>` : '';
    const st = this.toolState(t);
    const lock = st.ok ? '' : `<p class="locked">🔒 ${U.esc(st.why)}</p>`;
    $('toolinfo').innerHTML = `<b>${U.esc(t.name)}</b>${cost}${up}<p>${U.esc(t.desc)}</p>${lock}`;
  },
  rotate(dir) {
    this.renderer.rotate(dir);
    this.news(`View rotated. You are now looking from the ${['north', 'east', 'south', 'west'][this.renderer.rot]}.`, -1, 'info');
  },

  // ---------- input ----------
  bindInput() {
    const cv = this.cv;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('mousedown', e => this.onDown(e));
    window.addEventListener('mousemove', e => this.onMove(e));
    window.addEventListener('mouseup', e => this.onUp(e));
    cv.addEventListener('mouseleave', () => { if (!this.drag) { this.hover = null; this.renderer.hover = null; this.updatePreview(); } });
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      const m = this.mousePos(e);
      this.renderer.zoomAt(m.x, m.y, e.deltaY < 0 ? 1.15 : 1 / 1.15);
    }, { passive: false });
    window.addEventListener('keydown', e => this.onKey(e));
    window.addEventListener('keyup', e => { this.keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] = false; });
    window.addEventListener('blur', () => { this.keys = {}; });
    // touch: one finger pans, two fingers zoom
    let touch = null;
    cv.addEventListener('touchstart', e => {
      e.preventDefault();
      const t = e.touches;
      if (t.length === 1) touch = { x: t[0].clientX, y: t[0].clientY, cx: this.renderer.cam.x, cy: this.renderer.cam.y, moved: false };
      else if (t.length === 2) touch = { dist: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), z: this.renderer.cam.z };
    }, { passive: false });
    cv.addEventListener('touchmove', e => {
      e.preventDefault();
      const t = e.touches, cam = this.renderer.cam;
      if (!touch) return;
      if (t.length === 1 && touch.cx !== undefined) {
        const dx = t[0].clientX - touch.x, dy = t[0].clientY - touch.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) touch.moved = true;
        cam.x = touch.cx - dx / cam.z; cam.y = touch.cy - dy / cam.z; this.renderer.clamp();
      } else if (t.length === 2 && touch.dist) {
        const d = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
        cam.z = U.clamp(touch.z * d / touch.dist, 0.2, 3); this.renderer.clamp();
      }
    }, { passive: false });
    cv.addEventListener('touchend', e => {
      if (touch && touch.cx !== undefined && !touch.moved && e.changedTouches.length) {
        const r = cv.getBoundingClientRect(), ct = e.changedTouches[0];
        const tile = this.renderer.screenToTile(ct.clientX - r.left, ct.clientY - r.top);
        if (this.world.inb(tile.x, tile.y)) this.useToolAt(tile);
      }
      touch = null;
    });
    // minimap
    const mm = $('minimap');
    let mmDown = false;
    const mmGo = e => {
      const r = mm.getBoundingClientRect();
      const t = this.renderer.minimapToTile((e.clientX - r.left) * mm.width / r.width, (e.clientY - r.top) * mm.height / r.height);
      this.renderer.centerOn(t.x, t.y);
    };
    mm.addEventListener('mousedown', e => { mmDown = true; mmGo(e); });
    window.addEventListener('mousemove', e => { if (mmDown) mmGo(e); });
    window.addEventListener('mouseup', () => { mmDown = false; });
  },
  mousePos(e) { const r = this.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; },
  clampTile(t) { const S = this.world.size - 1; return { x: U.clamp(t.x, 0, S), y: U.clamp(t.y, 0, S) }; },

  onDown(e) {
    if (!this.running || this.modalOpen) return;
    const m = this.mousePos(e), cam = this.renderer.cam;
    this.hideQuery();
    this.closeFlyout();
    if (e.button === 1 || e.button === 2 || (e.button === 0 && this.tool.type === 'query')) {
      this.pan = { sx: m.x, sy: m.y, cx: cam.x, cy: cam.y, moved: false, query: e.button === 0 };
      if (e.button === 0) this.cv.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    const t = this.renderer.screenToTile(m.x, m.y);
    if (!this.world.inb(t.x, t.y)) return;
    if (this.tool.type === 'building') { this.placeBuildingAt(t); return; }
    this.drag = { start: t, end: t };
    this.updatePreview();
  },
  onMove(e) {
    if (!this.running) return;
    const m = this.mousePos(e), cam = this.renderer.cam;
    if (this.pan) {
      const dx = m.x - this.pan.sx, dy = m.y - this.pan.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) this.pan.moved = true;
      cam.x = this.pan.cx - dx / cam.z; cam.y = this.pan.cy - dy / cam.z;
      this.renderer.clamp();
      return;
    }
    if (e.target !== this.cv && !this.drag) return;
    const t = this.renderer.screenToTile(m.x, m.y);
    this.hover = this.world.inb(t.x, t.y) ? t : null;
    this.renderer.hover = this.hover;
    if (this.drag) this.drag.end = this.clampTile(t);
    this.updatePreview();
    const tip = $('cursor-tip');
    tip.style.left = (e.clientX + 16) + 'px'; tip.style.top = (e.clientY + 18) + 'px';
  },
  onUp(e) {
    if (this.pan) {
      if (!this.pan.moved && this.pan.query) {
        const m = this.mousePos(e), t = this.renderer.screenToTile(m.x, m.y);
        if (this.world.inb(t.x, t.y)) this.showQuery(t, e.clientX, e.clientY);
      }
      this.pan = null;
      if (this.tool.type === 'query') this.cv.style.cursor = 'grab';
      return;
    }
    if (this.drag && e.button === 0) {
      this.applyTiles(this.dragTiles());
      this.drag = null;
      this.updatePreview();
    }
  },
  useToolAt(t) { // used by touch
    if (this.tool.type === 'query') { const r = this.cv.getBoundingClientRect(); this.showQuery(t, r.left + r.width / 2, r.top + 80); }
    else if (this.tool.type === 'building') this.placeBuildingAt(t);
    else this.applyTiles([[t.x, t.y]]);
  },
  onKey(e) {
    if (!this.running) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (this.modalOpen) { if (k === 'Escape') this.closeModal(); return; }
    this.keys[k] = true;
    if (k === 'Escape') { this.drag = null; this.hideQuery(); this.closeFlyout(); this.setTool('query'); }
    else if (k === ',' || k === 'z') this.rotate(-1);
    else if (k === 'n') { this.prefs.dayNight = !this.prefs.dayNight; this.savePrefs(); this.news(this.prefs.dayNight ? 'Day and night are switched on.' : 'Day and night are switched off. It is always day now.', -1, 'info'); }
    else if (k === '.' || k === 'x') this.rotate(1);
    else if (k === ' ') { e.preventDefault(); this.setSpeed(this.speed ? 0 : (this.prevSpeed || 2)); }
    else if (k === '+' || k === '=') this.renderer.zoomAt(this.renderer.viewW / 2, this.renderer.viewH / 2, 1.2);
    else if (k === '-') this.renderer.zoomAt(this.renderer.viewW / 2, this.renderer.viewH / 2, 1 / 1.2);
    else {
      const t = TOOLS.find(t => t.key === k);
      if (t) { this.closeFlyout(); this.setTool(t.id); }
    }
    if (k.startsWith('Arrow')) e.preventDefault();
  },

  // ---------- tools ----------
  dragTiles() {
    const d = this.drag; if (!d) return [];
    const a = d.start, b = d.end, out = [];
    if (this.tool.type === 'line') {
      let x = a.x, y = a.y;
      const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
      if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
        while (x !== b.x) { out.push([x, y]); x += dx; }
        while (y !== b.y) { out.push([x, y]); y += dy; }
      } else {
        while (y !== b.y) { out.push([x, y]); y += dy; }
        while (x !== b.x) { out.push([x, y]); x += dx; }
      }
      out.push([b.x, b.y]);
    } else {
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push([x, y]);
    }
    return out;
  },
  // Returns the cost of using the tool on tile i (0 = nothing to do, -1 = not allowed). Executes it if run is true.
  toolAction(tool, i, run) {
    const w = this.world, k = w.kind[i], water = w.terrain[i] === 1;
    const clear = (w.trees[i] ? COST.trees : 0) + (w.rubble[i] ? COST.rubble : 0);
    const done = () => { w.trees[i] = 0; w.rubble[i] = 0; w.version++; };
    if (tool.zone) {
      if (water) return -1;
      if (tool.zone === Z.PORT && !w.nearWater(i % w.size, (i / w.size) | 0, 2)) return -1;
      if (k === K.ZONE) {
        if (w.zone[i] === tool.zone && w.dense[i] === tool.dense) return 0;
        if (w.level[i] > 0) return -1;
        if (run) { w.zone[i] = tool.zone; w.dense[i] = tool.dense; done(); }
        return tool.cost;
      }
      if (k === K.EMPTY) { if (run) { w.kind[i] = K.ZONE; w.zone[i] = tool.zone; w.dense[i] = tool.dense; w.level[i] = 0; done(); } return tool.cost + clear; }
      return -1;
    }
    switch (tool.id) {
      case 'trees':
        if (water || k !== K.EMPTY) return -1;
        if (w.trees[i] >= 3) return 0;
        if (run) { w.trees[i] = Math.min(3, w.trees[i] + 2); w.rubble[i] = 0; w.version++; }
        return COST.plant;
      case 'rail':
        if (k === K.RAIL || k === K.RAILROAD) return 0;
        if (water) {
          if (k === K.EMPTY || k === K.POWER) { if (run) { w.kind[i] = K.RAIL; done(); } return COST.railBridge; }
          return -1;
        }
        if (k === K.EMPTY) { if (run) { w.kind[i] = K.RAIL; done(); } return COST.rail + clear; }
        if (k === K.POWER) { if (run) { w.kind[i] = K.RAIL; done(); } return COST.rail; }
        if ((k === K.ROAD || k === K.ROADPOWER) && !w.tunnel[i]) { if (run) { w.kind[i] = K.RAILROAD; done(); } return COST.rail; }
        if (k === K.ZONE && w.level[i] === 0) { if (run) { w.kind[i] = K.RAIL; w.zone[i] = 0; done(); } return COST.rail; }
        return -1;
      case 'subway':
        if (w.subway[i]) return 0;
        if (run) { w.subway[i] = 1; w.version++; }
        return water ? COST.subwayWater : COST.subway;
      case 'motorway':
        if (k === K.MOTORWAY) return 0;
        if (k === K.RAIL || k === K.RAILROAD) return -1;
        if (water) {
          if (k === K.EMPTY || k === K.HIGHWAY) { if (run) { w.kind[i] = K.MOTORWAY; done(); } return COST.mwBridge; }
          return -1;
        }
        if (k === K.EMPTY) { if (run) { w.kind[i] = K.MOTORWAY; done(); } return COST.motorway + clear; }
        if (k === K.ROAD || k === K.ROADPOWER || k === K.POWER || k === K.HIGHWAY) { if (run) { w.kind[i] = K.MOTORWAY; done(); } return COST.motorway; }
        if (k === K.ZONE && w.level[i] === 0) { if (run) { w.kind[i] = K.MOTORWAY; w.zone[i] = 0; done(); } return COST.motorway; }
        return -1;
      case 'highway':
        if (k === K.HIGHWAY) return 0;
        if (k === K.MOTORWAY || k === K.RAIL || k === K.RAILROAD) return -1;
        if (water) {
          if (k === K.EMPTY || k === K.ROAD || k === K.ROADPOWER || k === K.POWER) { if (run) { w.kind[i] = K.HIGHWAY; done(); } return COST.hwBridge; }
          return -1;
        }
        if (k === K.EMPTY) { if (run) { w.kind[i] = K.HIGHWAY; done(); } return COST.highway + clear; }
        if (k === K.ROAD || k === K.ROADPOWER || k === K.POWER) { if (run) { w.kind[i] = K.HIGHWAY; done(); } return COST.highway; }
        if (k === K.ZONE && w.level[i] === 0) { if (run) { w.kind[i] = K.HIGHWAY; w.zone[i] = 0; done(); } return COST.highway; }
        return -1;
      case 'road':
        if (k === K.ROAD || k === K.ROADPOWER || k === K.HIGHWAY || k === K.RAILROAD) return 0;
        if (k === K.MOTORWAY) return -1;
        if (k === K.RAIL) { if (water || w.tunnel[i]) return -1; if (run) { w.kind[i] = K.RAILROAD; done(); } return COST.road; }
        if (water) {
          if (k === K.EMPTY) { if (run) { w.kind[i] = K.ROAD; done(); } return COST.bridge; }
          if (k === K.POWER) { if (run) { w.kind[i] = K.ROADPOWER; done(); } return COST.bridge; }
          return -1;
        }
        if (k === K.EMPTY) { if (run) { w.kind[i] = K.ROAD; done(); } return COST.road + clear; }
        if (k === K.POWER) { if (run) { w.kind[i] = K.ROADPOWER; done(); } return COST.road; }
        if (k === K.ZONE && w.level[i] === 0) { if (run) { w.kind[i] = K.ROAD; w.zone[i] = 0; done(); } return COST.road; }
        return -1;
      case 'power':
        if (k === K.POWER || k === K.ROADPOWER || k === K.ZONE || k === K.BUILDING || k === K.RAIL || k === K.RAILROAD || k === K.HIGHWAY || k === K.MOTORWAY) return 0;
        if (k === K.ROAD) { if (run) { w.kind[i] = K.ROADPOWER; done(); } return water ? COST.powerWater : COST.power; }
        if (k === K.EMPTY) { if (run) { w.kind[i] = K.POWER; done(); } return (water ? COST.powerWater : COST.power) + clear; }
        return -1;
      case 'bulldoze':
        if (k === K.BUILDING) {
          const def = BLD[w.bld[i]];
          if (run) for (const j of w.removeBuilding(i)) this.sim.extinguish(j);
          return COST.bulldoze * def.size * def.size;
        }
        if (k === K.ZONE) {
          const L = w.level[i];
          if (run) {
            this.sim.extinguish(i);
            if (L > 0) this.sim.setLevel(i, 0);
            else { w.kind[i] = K.EMPTY; w.zone[i] = 0; }
            done();
          }
          return COST.bulldoze * Math.max(1, L);
        }
        if (k !== K.EMPTY) { if (run) { w.kind[i] = K.EMPTY; if (w.tunnel[i]) { w.tunnel[i] = 0; w.version++; } else done(); } return COST.bulldoze * (w.tunnel[i] ? 4 : 1); }
        if (w.trees[i] || w.rubble[i]) { if (run) { this.sim.extinguish(i); done(); } return clear; }
        if (w.subway[i] && this.renderer.subwayView) { if (run) { w.subway[i] = 0; w.version++; } return COST.bulldoze; }
        return 0;
    }
    return -1;
  },
  // Where a straight road or railway runs deep below the hills, it becomes a tunnel.
  planTunnels(tool, tiles) {
    const res = new Set(), w = this.world;
    if (!['road', 'highway', 'motorway', 'rail'].includes(tool.id) || tiles.length < 3) return res;
    if (!tiles.every(t => t[0] === tiles[0][0]) && !tiles.every(t => t[1] === tiles[0][1])) return res;
    const n = tiles.length, idx = t => w.idx(t[0], t[1]);
    const hA = w.tileMin(idx(tiles[0])), hB = w.tileMin(idx(tiles[n - 1]));
    const kindOf = { road: K.ROAD, highway: K.HIGHWAY, motorway: K.MOTORWAY, rail: K.RAIL }[tool.id];
    for (let k = 1; k < n - 1; k++) {
      const i = idx(tiles[k]), ref = hA + (hB - hA) * k / (n - 1);
      if (w.terrain[i] || w.tileMin(i) < ref + 2) continue;
      if (w.kind[i] === K.EMPTY || (w.tunnel[i] && w.kind[i] === kindOf)) res.add(i);
    }
    return res;
  },
  tunnelAction(tool, i, run) {
    const w = this.world;
    if (w.tunnel[i]) return 0;
    const kind = { road: K.ROAD, highway: K.HIGHWAY, motorway: K.MOTORWAY, rail: K.RAIL }[tool.id];
    if (run) { w.kind[i] = kind; w.tunnel[i] = 1; w.rubble[i] = 0; w.version++; }
    return COST.tunnel[tool.id];
  },
  terraRect(tiles) {
    const xs = tiles.map(t => t[0]), ys = tiles.map(t => t[1]);
    const start = this.drag ? this.drag.start : { x: xs[0], y: ys[0] };
    const target = Math.min(...this.world.tileCorners(start.x, start.y));
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), target];
  },
  applyTiles(tiles) {
    const tool = this.tool, w = this.world;
    const st = this.toolState(tool);
    if (!st.ok) { this.news(`${tool.name}: ${st.why}.`, -1, 'warn'); return; }
    if (tool.type === 'terra') {
      if (!tiles.length) return;
      const [x0, y0, x1, y1, target] = this.terraRect(tiles);
      const r = w.terraform(tool.id, x0, y0, x1, y1, target, false);
      if (!r.ok) { this.news(r.reason, -1, 'warn'); return; }
      if (r.cost > this.state.funds) { this.news(`Not enough money! This costs ${U.money(r.cost)}.`, -1, 'warn'); return; }
      w.terraform(tool.id, x0, y0, x1, y1, target, true);
      this.state.funds -= r.cost;
      this.sim.refresh();
      this.updateUI();
      return;
    }
    let spent = 0, broke = false;
    const tun = this.planTunnels(tool, tiles);
    for (const [x, y] of tiles) {
      const i = w.idx(x, y);
      const act = tun.has(i) ? (run => this.tunnelAction(tool, i, run)) : (run => this.toolAction(tool, i, run));
      const c = act(false);
      if (c <= 0) continue;
      if (this.state.funds - spent < c) { broke = true; break; }
      act(true);
      spent += c;
    }
    if (tun.size && spent > 0) this.news(`You built a tunnel through the hill (${tun.size} tiles).`, -1, 'info');
    if (spent > 0) {
      this.state.funds -= spent;
      this.sim.refresh();
      this.sim.recount();
    }
    if (broke) this.news('Not enough money! You cannot afford all of that.', -1, 'warn');
    this.updateUI();
  },
  buildingOrigin(def, t) { const o = Math.floor((def.size - 1) / 2); return { x: t.x - o, y: t.y - o }; },
  placeBuildingAt(t) {
    const def = this.tool.building, o = this.buildingOrigin(def, t), w = this.world;
    const st = this.toolState(this.tool);
    if (!st.ok) { this.news(`${def.name}: ${st.why}.`, -1, 'warn'); return; }
    const reason = w.canPlaceBuilding(def, o.x, o.y);
    if (reason) { this.news(reason, -1, 'warn'); return; }
    const cost = def.cost + w.clearCost(def, o.x, o.y);
    if (this.state.funds < cost) { this.news(`Not enough money! A ${def.name} costs ${U.money(cost)}.`, -1, 'warn'); return; }
    w.placeBuilding(def, o.x, o.y);
    this.state.funds -= cost;
    this.sim.refresh();
    this.news(def.reward ? `Wonderful! Your new ${def.name} makes the whole neighborhood more beautiful.` : `You built a ${def.name}.`, -1, def.reward ? 'reward' : 'info');
    if (def.reward) { this.refreshToolbar(); this.setTool('query'); }
    this.updatePreview();
    this.updateUI();
  },
  updatePreview() {
    const r = this.renderer, tip = $('cursor-tip');
    r.preview = null;
    tip.classList.add('hidden');
    if (!this.world || !this.tool) return;
    const tool = this.tool;
    if (tool.type === 'building' && this.hover) {
      const def = tool.building, o = this.buildingOrigin(def, this.hover);
      const st = this.toolState(tool);
      const reason = st.ok ? this.world.canPlaceBuilding(def, o.x, o.y) : st.why;
      r.preview = { building: { def, x: o.x, y: o.y, ok: !reason } };
      tip.textContent = reason || (def.reward ? 'Free' : U.money(def.cost + this.world.clearCost(def, o.x, o.y)));
      tip.classList.remove('hidden');
      tip.classList.toggle('bad', !!reason);
      return;
    }
    if (tool.type === 'query') return;
    const tiles = this.drag ? this.dragTiles() : (this.hover ? [[this.hover.x, this.hover.y]] : []);
    if (!tiles.length) return;
    if (tool.type === 'terra') {
      const [x0, y0, x1, y1, target] = this.terraRect(tiles);
      const res = this.world.terraform(tool.id, x0, y0, x1, y1, target, false);
      r.preview = { tiles: tiles.map(([x, y]) => ({ x, y, ok: res.ok })) };
      tip.textContent = res.ok ? U.money(res.cost) : res.reason;
      tip.classList.toggle('bad', !res.ok || res.cost > this.state.funds);
      tip.classList.remove('hidden');
      return;
    }
    let cost = 0;
    const list = [];
    const tun = this.drag ? this.planTunnels(tool, tiles) : new Set();
    for (const [x, y] of tiles) {
      const i = this.world.idx(x, y), isT = tun.has(i);
      const c = isT ? this.tunnelAction(tool, i, false) : this.toolAction(tool, i, false);
      list.push({ x, y, ok: c >= 0, tunnel: isT });
      if (c > 0) cost += c;
    }
    r.preview = { tiles: list };
    if (this.drag) {
      tip.textContent = U.money(cost) + (tun.size ? ` (with a tunnel of ${tun.size} tiles)` : '');
      tip.classList.toggle('bad', cost > this.state.funds);
      tip.classList.remove('hidden');
    }
  },

  // ---------- inspect ----------
  describe(v, words) { return words[Math.min(words.length - 1, Math.floor(v / 256 * words.length))]; },
  showQuery(t, sx, sy) {
    const w = this.world, i = w.idx(t.x, t.y), k = w.kind[i];
    const rows = [];
    let title = 'Grass';
    const lvl = ['very low', 'low', 'medium', 'high', 'very high'];
    if (w.terrain[i] === 1) title = (k === K.ROAD || k === K.ROADPOWER) ? 'Bridge' : 'Water';
    else if (k === K.EMPTY) title = w.rubble[i] ? 'Rubble' : w.trees[i] ? 'Forest' : 'Grass';
    if (k === K.ROAD) title = w.terrain[i] ? 'Bridge' : 'Road';
    if (k === K.HIGHWAY) title = w.terrain[i] ? 'Highway bridge' : 'Highway';
    if (k === K.MOTORWAY) title = w.terrain[i] ? 'Motorway bridge' : 'Motorway';
    if (k === K.ROADPOWER) title = 'Road with power line';
    if (k === K.RAIL) title = w.terrain[i] ? 'Railway bridge' : 'Railway';
    if (k === K.RAILROAD) title = 'Level crossing (road and railway)';
    if (w.tunnel[i]) title = { [K.ROAD]: 'Road tunnel', [K.HIGHWAY]: 'Highway tunnel', [K.MOTORWAY]: 'Motorway tunnel', [K.RAIL]: 'Railway tunnel' }[k] || title;
    if (k === K.POWER) title = 'Power line';
    if (k === K.ZONE) {
      const z = w.zone[i], L = w.level[i];
      title = `${ZONE_NAMES[z]} zone`;
      if (z <= 3) { title = `${ZONE_NAMES[z]} zone (${w.dense[i] ? 'high' : 'low'} density)`; }
      rows.push(['Building', LEVEL_NAMES[z][L] + (L ? ` (level ${L})` : '')]);
      if (!L && w.dense[i]) rows.push(['', '<span class="bad">High density needs water and a good land value.</span>']);
      if (z === Z.AIR && L) { const r = this.renderer.airRoles && this.renderer.airRoles.get(i); if (r) rows.push(['Part', { rw: 'Runway', tw: 'Taxiway', ap: 'Apron (parking for planes)', b: 'Terminal and hangars', tower: 'Control tower' }[r.role]]); }
      if (L) rows.push([z === Z.R ? 'Residents' : 'Jobs', U.num(POP[z][L])]);
      if (L && z <= 2 && this.state.stats.garbageOn) rows.push(['Garbage collection', w.covGarbage[i] >= 30 ? 'yes' : '<span class="bad">no – trash is piling up</span>']);
      rows.push(['Electricity', w.powered[i] ? 'yes' : '<span class="bad">no</span>']);
      rows.push(['Water', w.watered[i] ? 'yes' : 'no']);
      rows.push(['Road nearby', w.roadDist[i] <= 3 ? 'yes' : '<span class="bad">no – too far away</span>']);
    }
    if (k === K.BUILDING) {
      const o = w.buildingOrigin(i), def = o.def;
      title = def.name;
      rows.push(['Upkeep', `$${def.upkeep} per month`]);
      if (def.power) rows.push(['Produces', `${def.power} units of electricity`]);
      else if (def.key !== 'park') rows.push(['Electricity', w.powered[o.i] ? 'yes' : '<span class="bad">no – connect it to a road or power line</span>']);
      if (def.water) rows.push(['Water supply', `within ${def.water} tiles`]);
      if (def.radius) rows.push(['Range', `${def.radius} tiles`]);
      if (def.garbageCap) rows.push(['Takes the trash of', `${U.num(def.garbageCap)} people`]);
      if (def.key === 'subwaystation') rows.push(['Connected', w.covTransit[o.i] ? 'yes' : '<span class="bad">no – connect it to another station with a tunnel</span>']);
    }
    if (w.terrain[i] !== 1) {
      rows.push(['Height', `${w.tileMax(i) * 10} m above the water`]);
      rows.push(['Land value', `${this.describe(w.landValue[i], lvl)} (${w.landValue[i]})`]);
      rows.push(['Pollution', this.describe(w.pollution[i], lvl)]);
      if (w.crime[i]) rows.push(['Crime', this.describe(w.crime[i], lvl)]);
    }
    if (w.subway[i]) rows.push(['Underground', 'Subway tunnel']);
    if (w.covTransit[i] && w.terrain[i] !== 1) rows.push(['Public transport', this.describe(w.covTransit[i], ['far away', 'nearby', 'very close'])]);
    if (w.isWay(i)) rows.push(['Traffic', this.describe(w.traffic[i], ['light', 'moderate', 'heavy', 'very heavy'])]);
    if (w.fire[i]) rows.push(['', '<span class="bad">🔥 This building is on fire!</span>']);
    const q = $('query');
    q.innerHTML = `<div class="q-head"><b>${title}</b><span>(${t.x}, ${t.y})</span><button class="close">✕</button></div>`
      + `<table>${rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table>`;
    q.querySelector('.close').onclick = () => this.hideQuery();
    q.classList.remove('hidden');
    const qw = q.offsetWidth, qh = q.offsetHeight;
    q.style.left = Math.min(window.innerWidth - qw - 10, sx + 14) + 'px';
    q.style.top = Math.min(window.innerHeight - qh - 10, Math.max(60, sy - 20)) + 'px';
  },
  hideQuery() { $('query').classList.add('hidden'); },

  // ---------- top bar ----------
  bindTopbar() {
    document.querySelectorAll('#speed button').forEach(b => b.addEventListener('click', () => this.setSpeed(+b.dataset.speed)));
    $('btn-budget').onclick = () => this.showBudget();
    $('btn-stats').onclick = () => this.showStats();
    $('btn-help').onclick = () => this.showHelp();
    $('btn-settings').onclick = () => this.showSettings();
    $('btn-menu').onclick = () => this.showMenu();
    $('btn-rot-l').onclick = () => this.rotate(-1);
    $('btn-rot-r').onclick = () => this.rotate(1);
    $('news').onclick = e => {
      if (e.target.id === 'news-log') { this.showLog(); return; }
      if (this.lastMsg && this.lastMsg.i >= 0) this.jumpTo(this.lastMsg.i);
    };
    $('modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') this.closeModal(); });
  },
  setSpeed(s) {
    if (s === 0 && this.speed) this.prevSpeed = this.speed;
    this.speed = s;
    this.updateUI();
  },
  updateUI() {
    if (!this.sim) return;
    const s = this.state, st = s.stats;
    $('tb-name').textContent = s.cityName;
    $('tb-date').textContent = this.sim.dateString();
    const hrs = this.dayTime * 24, hh = Math.floor(hrs), mm = Math.floor((hrs - hh) * 60 / 10) * 10;
    const isDay = hrs >= 6 && hrs < 20, W = this.weather;
    const wx = W.snow > 0.3 ? '🌨️' : W.rain > 0.3 ? '🌧️' : W.fog > 0.3 ? '🌫️' : W.clouds > 0.4 ? '⛅' : isDay ? '☀️' : '🌙';
    $('tb-clock').textContent = this.prefs.dayNight ? `${wx} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` : wx;
    const f = $('tb-funds'); f.textContent = U.money(s.funds); f.classList.toggle('neg', s.funds < 0);
    $('tb-pop').textContent = U.num(st.res);
    this.renderer.garbageOn = !!st.garbageOn;
    const p = $('tb-power'); p.textContent = `${U.num(st.powerUse || 0)} / ${U.num(st.powerCap || 0)}`;
    p.classList.toggle('neg', (st.powerUse || 0) > (st.powerCap || 0));
    const un = s.flags.unlocked;
    $('rci-p').parentNode.parentNode.classList.toggle('hidden', !un.zonePort);
    $('rci-a').parentNode.parentNode.classList.toggle('hidden', !un.zoneAir);
    for (const z of ['r', 'c', 'i', 'p', 'a']) {
      const d = s.demand[z] || 0, el = $('rci-' + z);
      const h = Math.min(50, Math.abs(d) * 50);
      el.style.height = h + '%';
      el.style.top = d >= 0 ? (50 - h) + '%' : '50%';
    }
    document.querySelectorAll('#speed button').forEach(b => b.classList.toggle('active', +b.dataset.speed === this.speed));
    $('speed').title = 'Game speed: ' + SPEED_NAMES[this.speed];
  },

  // ---------- messages ----------
  news(text, i = -1, type = 'info') {
    const m = { text, i, type, date: this.sim ? this.sim.dateString() : '' };
    this.messages.unshift(m);
    if (this.messages.length > 80) this.messages.pop();
    this.lastMsg = m;
    const el = $('news-text');
    el.innerHTML = `<span class="ico">${MSG_ICONS[type] || ''}</span>${U.esc(text)}`;
    const box = $('news');
    box.classList.toggle('clickable', i >= 0);
    box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
  },
  jumpTo(i) { const S = this.world.size; this.renderer.centerOn(i % S + 0.5, ((i / S) | 0) + 0.5); },
  showLog() {
    const html = this.messages.length ? `<ul class="log">${this.messages.map((m, k) =>
      `<li data-k="${k}" class="${m.i >= 0 ? 'clickable' : ''}"><span class="ico">${MSG_ICONS[m.type] || ''}</span><span class="d">${m.date}</span> ${U.esc(m.text)}</li>`).join('')}</ul>`
      : '<p>No messages yet.</p>';
    this.openModal('Messages', html, body => {
      body.querySelectorAll('li.clickable').forEach(li => li.onclick = () => { this.jumpTo(this.messages[+li.dataset.k].i); this.closeModal(); });
    });
  },

  // ---------- dialogs ----------
  openModal(title, html, onMount, wide) {
    $('modal-title').textContent = title;
    const body = $('modal-body');
    body.innerHTML = html;
    $('modal').classList.remove('hidden');
    $('modal-box').classList.toggle('wide', !!wide);
    $('modal-close').onclick = () => this.closeModal();
    this.modalOpen = true;
    if (onMount) onMount(body);
  },
  closeModal() { $('modal').classList.add('hidden'); this.modalOpen = false; },

  showWelcome() {
    this.openModal('Welcome, Mayor!', `
      <p>You are the new mayor of <b>${U.esc(this.state.cityName)}</b>. The land is empty – let's build a city!</p>
      <ol class="steps">
        <li><b>Build a power plant.</b> Choose the coal power plant or a few wind turbines.</li>
        <li><b>Build roads.</b> Click and drag with the road tool.</li>
        <li><b>Zone land</b> next to the roads: green for homes (R), blue for shops (C), yellow for factories (I).</li>
        <li><b>Connect</b> the power plant to your roads and zones – with a road or a power line. Electricity flows through roads, zones and buildings that touch each other.</li>
        <li><b>Watch the demand bars</b> (R, C, I) at the top. A high bar means people want more of this zone.</li>
      </ol>
      <p>Later your citizens will want water, police, fire stations, schools, hospitals and parks.</p>
      <p class="hint">Tip: Click "❓ Help" at the top any time to read the instructions again.</p>
      <div class="btn-row"><button class="primary" id="welcome-ok">Let's go!</button></div>`, body => {
      body.querySelector('#welcome-ok').onclick = () => this.closeModal();
    });
  },

  showHelp() {
    this.openModal('Help', `
      <h3>How to play</h3>
      <ol class="steps">
        <li>Build a <b>power plant</b>. Electricity flows through <b>roads</b>, zones and buildings that touch each other. Use <b>power lines</b> to cross empty land.</li>
        <li>Build <b>roads</b>. Every zone needs a road within 3 tiles.</li>
        <li><b>Zone</b> land: <span class="zr">Residential</span> for homes, <span class="zc">Commercial</span> for shops and offices, <span class="zi">Industrial</span> for factories.</li>
        <li>People move in when there are <b>jobs</b>. Shops need <b>customers</b>. Factories need <b>workers</b>.</li>
        <li>Buildings grow bigger when they have <b>water</b> and a high <b>land value</b>.</li>
        <li>Parks, water, schools, hospitals and police raise the land value. Pollution and crime lower it.</li>
        <li>Fire stations protect your city from <b>fires</b>.</li>
        <li>A <b>university</b> is needed for office towers. A <b>seaport</b> or an <b>airport</b> is needed for heavy industry.</li>
        <li><b>Highways</b> take traffic away from the streets. Connect them to normal roads.</li>
        <li>When your city reaches <b>milestones</b>, you get <b>rewards</b>: special buildings for free!</li>
        <li>On <b>hills</b>, buildings stand on a foundation. Homes with a view are worth more.</li>
        <li>Every zone has two <b>densities</b>: light colors for small buildings, dark colors for big blocks and skyscrapers.</li>
        <li>A <b>seaport zone</b> and an <b>airport zone</b> grow step by step like other zones. Ships and planes bring money and help the economy.</li>
        <li>Use the <b>landscape tools</b> to raise or lower the land. Dig below the ground and water appears – you can make canals!</li>
        <li>A <b>motorway</b> to the edge of the map connects your city with the whole country.</li>
        <li>Cities make <b>trash</b>. From 800 residents you need a <b>garbage depot</b> and a <b>landfill</b> (later a recycling center or a waste-to-energy plant).</li>
        <li><b>Public transport</b> takes traffic off the roads: bus stops next to roads, train stations next to railways and subway stations on top of subway tunnels.</li>
        <li>Drag a road or a railway <b>straight through a mountain</b> – where the mountain is much higher, a <b>tunnel</b> is built automatically.</li>
        <li>Look at <b>🏆 Rewards and goals</b> (in the statistics or the menu) to see what you can win next.</li>
        <li>Keep an eye on your <b>budget</b>. Taxes bring money, but high taxes scare people away.</li>
      </ol>
      <h3>Controls</h3>
      <table class="keys">
        <tr><td>Left mouse</td><td>Use the selected tool (drag for roads, lines and zones)</td></tr>
        <tr><td>Right mouse / drag</td><td>Move the map</td></tr>
        <tr><td>Mouse wheel, + / -</td><td>Zoom in and out</td></tr>
        <tr><td>Arrow keys / WASD</td><td>Scroll the map</td></tr>
        <tr><td>Space</td><td>Pause / continue</td></tr>
        <tr><td>Q, B, R, P, 1, 2, 3</td><td>Inspect, Bulldozer, Road, Power line, Zones</td></tr>
        <tr><td>Esc</td><td>Cancel / back to Inspect</td></tr>
        <tr><td>Z / X  or  , / .</td><td>Rotate the view by 90 degrees (also the ⟲ ⟳ buttons)</td></tr>
        <tr><td>H / M</td><td>Highway / Motorway</td></tr>
        <tr><td>N</td><td>Switch day and night on or off (more options: ⚙️ Settings)</td></tr>
        <tr><td>1 – 6</td><td>Zones: residential, commercial, industrial (low / high density)</td></tr>
        <tr><td>7 / 8</td><td>Seaport zone / Airport zone</td></tr>
        <tr><td>T / U</td><td>Railway / Subway tunnel</td></tr>
      </table>
      <h3>Small dictionary</h3>
      <table class="keys">
        <tr><td>mayor</td><td>the leader of a city (that's you!)</td></tr>
        <tr><td>zone (to zone)</td><td>an area for a special use; to mark land for homes, shops or factories</td></tr>
        <tr><td>demand</td><td>how much people want something</td></tr>
        <tr><td>funds</td><td>the money the city has</td></tr>
        <tr><td>upkeep</td><td>money you pay every month to keep something running</td></tr>
        <tr><td>tax / taxes</td><td>money citizens and companies pay to the city</td></tr>
        <tr><td>land value</td><td>how much the land is worth – how nice a place is</td></tr>
        <tr><td>pollution</td><td>dirty air, e.g. from factories and traffic</td></tr>
        <tr><td>crime</td><td>illegal actions like stealing</td></tr>
        <tr><td>power grid</td><td>all connected power lines and buildings</td></tr>
        <tr><td>brownout / blackout</td><td>not enough electricity / no electricity at all</td></tr>
        <tr><td>rubble</td><td>broken pieces left after a building is destroyed</td></tr>
        <tr><td>bulldozer</td><td>a big machine that pushes things away</td></tr>
        <tr><td>highway</td><td>a big, fast road (in Germany: Autobahn)</td></tr>
        <tr><td>seaport / harbor</td><td>a place where ships load and unload goods</td></tr>
        <tr><td>marina</td><td>a small harbor for leisure boats</td></tr>
        <tr><td>reward</td><td>something good you get for a success</td></tr>
        <tr><td>milestone</td><td>an important step or goal</td></tr>
        <tr><td>suspension bridge</td><td>a long bridge that hangs on big cables</td></tr>
        <tr><td>slope / hill</td><td>ground that goes up or down</td></tr>
        <tr><td>density</td><td>how many people or buildings are in one place</td></tr>
        <tr><td>dawn / dusk</td><td>the time when the sun comes up / goes down</td></tr>
        <tr><td>season</td><td>spring, summer, autumn (fall) or winter</td></tr>
        <tr><td>foam</td><td>white bubbles on the water at the shore</td></tr>
        <tr><td>on-ramp / to merge</td><td>a short road onto a highway / to drive into another lane</td></tr>
        <tr><td>cable-stayed bridge</td><td>a bridge held by straight cables from tall towers</td></tr>
        <tr><td>runway</td><td>the long road where planes take off and land</td></tr>
        <tr><td>to dig / a canal</td><td>to make a hole in the ground / a river made by people</td></tr>
        <tr><td>library</td><td>a building where you can borrow books</td></tr>
        <tr><td>trash / garbage</td><td>things people throw away</td></tr>
        <tr><td>landfill</td><td>a place where the trash is put into the ground</td></tr>
        <tr><td>to recycle</td><td>to make new things from old ones</td></tr>
        <tr><td>public transport</td><td>buses, trains and subways that everybody can use</td></tr>
        <tr><td>subway (UK: underground)</td><td>a train that runs in tunnels under the city</td></tr>
        <tr><td>railway / track</td><td>the road for trains / the two steel rails</td></tr>
        <tr><td>level crossing</td><td>where a road crosses a railway</td></tr>
        <tr><td>tunnel</td><td>a way through a mountain or under the ground</td></tr>
        <tr><td>goal</td><td>something you want to reach</td></tr>
      </table>`, null, true);
  },

  showBudget() {
    const render = body => {
      const b = this.sim.computeBudget(), s = this.state;
      const row = (name, v, cls = '') => `<tr class="${cls}"><td>${name}</td><td>${U.money(v)}</td></tr>`;
      const e = b.exp;
      body.querySelector('#budget-table').innerHTML = `
        <tr class="head"><td colspan="2">Income (this month)</td></tr>
        ${row('Residential taxes', b.inc.r)}${row('Commercial taxes', b.inc.c)}${row('Industrial taxes', b.inc.i)}
        ${row('Trade and tourism (seaport, airport)', b.inc.trade)}${row('Tickets (sports, leisure, attractions)', b.inc.tickets)}
        ${row('Total income', b.ti, 'sum')}
        <tr class="head"><td colspan="2">Expenses (this month)</td></tr>
        ${row('Roads, railways, tunnels and power lines', e.roads)}${row('Seaport and airport', e.transport)}${row('Power plants', e.power)}${row('Water supply', e.water)}
        ${row('Public transport (bus, train, subway)', e.transit)}${row('Garbage collection', e.garbage)}
        ${row('Police', e.police)}${row('Fire department', e.fire)}${row('Education', e.education)}
        ${row('Health care', e.health)}${row('Parks', e.parks)}${row('Sports and leisure', e.leisure)}
        ${row('Total expenses', b.te, 'sum')}
        ${row('Balance per month', b.balance, 'total ' + (b.balance < 0 ? 'neg' : 'pos'))}
        ${row('Balance per year (estimate)', b.balance * 12, 'total ' + (b.balance < 0 ? 'neg' : 'pos'))}`;
      for (const z of ['r', 'c', 'i']) body.querySelector('#tax-' + z + '-v').textContent = s.tax[z] + '%';
    };
    const slider = (z, name) => `<div class="tax"><label>${name} tax <b id="tax-${z}-v"></b></label>
      <input type="range" min="0" max="20" step="1" value="${this.state.tax[z]}" data-z="${z}"></div>`;
    this.openModal('Budget', `
      <p>Funds: <b>${U.money(this.state.funds)}</b></p>
      <h3>Taxes</h3>
      ${slider('r', 'Residential')}${slider('c', 'Commercial')}${slider('i', 'Industrial')}
      <p class="hint">High taxes bring more money, but fewer people and companies want to come to your city. 7% is normal.</p>
      <table id="budget-table" class="budget"></table>`, body => {
      body.querySelectorAll('input[type=range]').forEach(inp => inp.addEventListener('input', () => {
        this.state.tax[inp.dataset.z] = +inp.value; render(body);
      }));
      render(body);
    });
  },

  showStats() {
    const s = this.state, st = s.stats, c = st.counts || {};
    const lvl = v => this.describe(v, ['very low', 'low', 'medium', 'high', 'very high']);
    const unemployed = Math.max(0, Math.round(st.res * 0.5 - st.com - st.ind));
    this.openModal('Statistics', `
      <div class="stats-grid">
        <div><label>Population</label><b>${U.num(st.res)}</b></div>
        <div><label>Commercial jobs</label><b>${U.num(st.com)}</b></div>
        <div><label>Industrial jobs</label><b>${U.num(st.ind)}</b></div>
        <div><label>Job seekers</label><b>${U.num(unemployed)}</b></div>
        <div><label>Electricity used</label><b>${U.num(st.powerUse || 0)} / ${U.num(st.powerCap || 0)}</b></div>
        <div><label>Average land value</label><b>${lvl(st.avgLandValue || 0)}</b></div>
        <div><label>Average pollution</label><b>${lvl(st.avgPollution || 0)}</b></div>
        <div><label>Average crime</label><b>${lvl(st.avgCrime || 0)}</b></div>
        <div><label>Roads</label><b>${U.num((st.roads || 0) + (st.bridges || 0))} tiles</b></div>
        <div><label>Police / fire stations</label><b>${c.police || 0} / ${c.fire || 0}</b></div>
        <div><label>Schools / hospitals</label><b>${c.school || 0} / ${c.hospital || 0}</b></div>
        <div><label>Parks / marinas</label><b>${c.park || 0} / ${c.marina || 0}</b></div>
        <div><label>Universities</label><b>${c.university || 0}</b></div>
        <div><label>Seaport jobs</label><b>${U.num(st.port || 0)}</b></div>
        <div><label>Airport jobs</label><b>${U.num(st.air || 0)}</b></div>
        <div><label>Motorway connection</label><b>${st.regional ? 'yes' : 'no'}</b></div>
        <div><label>Libraries</label><b>${c.library || 0}</b></div>
        <div><label>Highways</label><b>${U.num((st.highways || 0) + (st.hwBridges || 0))} tiles</b></div>
        <div><label>Garbage: trash / capacity</label><b>${U.num(st.garbageNeed || 0)} / ${U.num(st.garbageCap || 0)}</b></div>
        <div><label>Garbage depots / landfills</label><b>${c.garbage || 0} / ${(c.landfill || 0) + (c.recycling || 0) + (c.incinerator || 0)}</b></div>
        <div><label>Bus stops</label><b>${c.busstop || 0}</b></div>
        <div><label>Train stations</label><b>${c.trainstation || 0}</b></div>
        <div><label>Subway stations (connected)</label><b>${c.subwaystation || 0} (${c._subwayActive || 0})</b></div>
        <div><label>Railway</label><b>${U.num((st.rails || 0) + (st.railBridges || 0))} tiles</b></div>
        <div><label>Railway connection</label><b>${st.railRegional ? 'yes' : 'no'}</b></div>
        <div><label>Tunnels</label><b>${U.num(st.tunnels || 0)} tiles</b></div>
      </div>
      <div class="btn-row"><button class="primary" id="st-rewards">🏆 Rewards and goals</button></div>
      <h3>History</h3>
      <canvas id="chart" width="640" height="220"></canvas>
      <p class="legend"><span class="l-pop">■ Population</span> <span class="l-funds">■ Funds</span></p>`, body => { this.drawChart(body.querySelector('#chart')); body.querySelector('#st-rewards').onclick = () => this.showRewards(); }, true);
  },
  showRewards() {
    const list = BUILDINGS.filter(b => b.reward);
    const done = list.filter(b => this.sim.count(b.key)).length;
    this.openModal('Rewards and goals', `
      <p>You have built <b>${done}</b> of <b>${list.length}</b> rewards. Reach the goals to get special buildings for free!</p>
      <div class="rewards">${list.map(b => {
        const un = this.sim.isUnlocked(b), built = this.sim.count(b.key) > 0, pr = this.sim.unlockProgress(b);
        const status = built ? '<span class="good">✔ Built</span>' : un ? '<span class="ready">Ready – build it now!</span>' : `${Math.floor(pr * 100)}%`;
        return `<div class="rw ${built ? 'built' : un ? 'ready' : ''}" data-key="${b.key}"><span class="rw-ico"></span><span class="rw-text"><b>${U.esc(b.name)}</b>
          <small>${U.esc(this.sim.unlockText(b).replace('Needs ', 'Goal: '))}</small><span class="rw-bar"><i style="width:${built || un ? 100 : pr * 100}%"></i></span></span><span class="rw-st">${status}</span></div>`;
      }).join('')}</div>`, body => {
      body.querySelectorAll('.rw').forEach(el => {
        const t = TOOLS.find(x => x.id === 'b_' + el.dataset.key);
        el.querySelector('.rw-ico').appendChild(this.toolIcon(t));
        if (el.classList.contains('ready')) el.onclick = () => { this.closeModal(); this.setTool(t.id); };
      });
    }, true);
  },
  drawChart(cv) {
    const g = cv.getContext('2d'), h = this.state.history, W = cv.width, H = cv.height;
    g.fillStyle = '#0f1a26'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.1)';
    for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(0, H * k / 4); g.lineTo(W, H * k / 4); g.stroke(); }
    if (h.length < 2) { g.fillStyle = '#9fb3c8'; g.font = '14px sans-serif'; g.fillText('Play a few months to see the history.', 20, H / 2); return; }
    const plot = (key, col) => {
      const vals = h.map(e => e[key]);
      const mn = Math.min(0, ...vals), mx = Math.max(1, ...vals);
      g.strokeStyle = col; g.lineWidth = 2; g.beginPath();
      vals.forEach((v, k) => { const x = k / (vals.length - 1) * (W - 20) + 10, y = H - 10 - (v - mn) / (mx - mn) * (H - 30); k ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke();
      g.fillStyle = col; g.font = '12px sans-serif';
      g.fillText((key === 'funds' ? U.money(mx) : U.num(mx)), key === 'funds' ? W - 90 : 10, 14);
    };
    plot('pop', '#5ad46a');
    plot('funds', '#f2c14e');
  },

  showMenu() {
    this.openModal('Menu', `
      <div class="menu-col">
        <button class="primary" id="m-save">💾 Save city</button>
        <button id="m-export">📤 Export city to a file</button>
        <button id="m-exit">🚪 Save and exit to main menu</button>
        <button id="m-exit-nosave" class="danger">Exit without saving</button>
        <button id="m-rewards">🏆 Rewards and goals</button>
        <button id="m-settings">⚙️ Settings (graphics, day and night, weather)</button>
        <button id="m-close">Back to the game</button>
      </div>`, body => {
      body.querySelector('#m-save').onclick = () => { this.save(); this.closeModal(); };
      body.querySelector('#m-export').onclick = () => { App.downloadCity(this.serialize()); };
      body.querySelector('#m-exit').onclick = () => { if (this.save()) { this.closeModal(); App.showCities(); } };
      body.querySelector('#m-exit-nosave').onclick = () => {
        Dialog.confirm('Do you really want to leave? Everything since your last save will be lost.', 'Leave').then(ok => { if (ok) { this.closeModal(); App.showCities(); } });
      };
      body.querySelector('#m-close').onclick = () => this.closeModal();
      body.querySelector('#m-settings').onclick = () => this.showSettings();
      body.querySelector('#m-rewards').onclick = () => this.showRewards();
    });
  },

  // ---------- day and night, seasons, weather ----------
  updateEnvironment(sec) {
    const p = this.prefs, env = this.renderer.env;
    const speedF = [0, 0.5, 1, 2.5][this.speed];
    if (p.dayNight) this.dayTime = (this.dayTime + sec * speedF / 600) % 1; // one day = 10 minutes at normal speed
    this.state.dayTime = this.dayTime;
    const e = Math.sin((this.dayTime - 0.25) * Math.PI * 2); // height of the sun
    env.night = p.dayNight ? U.clamp((0.1 - e) / 0.38, 0, 1) : 0;
    env.warm = p.dayNight ? U.clamp(1 - Math.abs(e - 0.1) / 0.22, 0, 1) * (1 - env.night) : 0;
    env.detail = p.detail;
    const m = this.sim.month;
    const season = p.seasons ? [3, 3, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3][m] : 1;
    Spr.setSeason(season);
    // weather changes every now and then
    const W = this.weather, T = this.weatherTarget;
    if (p.weather) {
      this.weatherTimer -= sec * Math.max(0.3, speedF);
      if (this.weatherTimer <= 0) {
        this.weatherTimer = 40 + Math.random() * 70;
        const r = Math.random(), winter = season === 3;
        T.clouds = r < 0.45 ? 0 : r < 0.75 ? 0.6 : 1;
        T.rain = r > 0.82 && !winter ? 0.6 + Math.random() * 0.4 : 0;
        T.snow = r > 0.75 && winter ? 0.7 : 0;
        if (T.rain || T.snow) T.clouds = 1;
      }
      const hour = this.dayTime * 24;
      T.fog = hour > 5 && hour < 9 && (season === 2 || season === 3 || Math.random() < 0.002) ? 0.7 : 0;
    } else { T.clouds = T.rain = T.snow = T.fog = 0; }
    for (const k of ['clouds', 'rain', 'snow', 'fog']) W[k] += (T[k] - W[k]) * Math.min(1, sec * 0.4);
    env.weather = W;
  },
  savePrefs() { Store.set('lm.prefs', this.prefs); },
  showSettings() {
    const p = this.prefs;
    const chk = (id, label, on, hint) => `<label class="set-row"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span><b>${label}</b><small>${hint}</small></span></label>`;
    this.openModal('Settings', `
      <div class="settings">
        ${chk('set-day', 'Day and night', p.dayNight, 'The time of day changes with the game (one day lasts 10 minutes). At night the windows, street lamps and cars light up. Key: N')}
        ${chk('set-season', 'Seasons', p.seasons, 'Snow in winter, colorful leaves in autumn, blossoms in spring.')}
        ${chk('set-weather', 'Weather', p.weather, 'Clouds, rain, snow and morning fog.')}
        <label class="set-row"><span><b>Graphics detail</b><small>Low is faster on old computers. High shows people, lamps, birds and sparkling water.</small></span>
          <select id="set-detail"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
      </div>`, body => {
      body.querySelector('#set-detail').value = p.detail;
      const save = () => {
        p.dayNight = body.querySelector('#set-day').checked;
        p.seasons = body.querySelector('#set-season').checked;
        p.weather = body.querySelector('#set-weather').checked;
        p.detail = body.querySelector('#set-detail').value;
        if (!p.dayNight) this.dayTime = 0.45;
        this.savePrefs(); this.updateUI();
      };
      body.querySelectorAll('input, select').forEach(el => el.addEventListener('change', save));
    });
  },

  // ---------- saving ----------
  serialize() {
    this.state.cam = { x: this.renderer.cam.x, y: this.renderer.cam.y, z: this.renderer.cam.z };
    return { v: 1, id: this.cityId, name: this.state.cityName, state: this.state, world: this.world.serialize() };
  },
  save(mode) {
    const data = this.serialize();
    const ok = Store.saveCity(this.player.id, data, {
      pop: this.state.stats.res, date: this.sim.dateString(), funds: Math.round(this.state.funds),
    });
    if (ok) { if (mode !== 'silent') this.news(mode === 'auto' ? 'Happy New Year! Your city was saved automatically.' : 'Your city has been saved.', -1, 'save'); }
    else this.news('Saving failed! The browser storage may be full. Try "Export city to a file".', -1, 'warn');
    return ok;
  },
};
