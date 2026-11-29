'use strict';
// Start screen, player selection and city selection.

// Small in-page message box (replaces the browser's alert/confirm).
const Dialog = {
  show(text, buttons) {
    return new Promise(resolve => {
      const box = $('dialog');
      $('dialog-text').textContent = text;
      const row = $('dialog-btns');
      row.innerHTML = '';
      buttons.forEach(([label, value, cls]) => {
        const b = document.createElement('button');
        b.textContent = label; if (cls) b.className = cls;
        b.onclick = () => { box.classList.add('hidden'); resolve(value); };
        row.appendChild(b);
      });
      box.classList.remove('hidden');
      row.lastChild.focus();
    });
  },
  alert(text) { return this.show(text, [['OK', true, 'primary']]); },
  // asks for a 4-digit PIN; resolves to the PIN or null
  pin(text, okLabel = 'OK') {
    return new Promise(resolve => {
      const box = $('dialog'), row = $('dialog-btns');
      $('dialog-text').innerHTML = `${U.esc(text)}<input id="dialog-pin" class="pin-input" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="••••"><span id="dialog-err" class="pin-err"></span>`;
      row.innerHTML = '';
      const inp = $('dialog-pin');
      const finish = v => { box.classList.add('hidden'); resolve(v); };
      const ok = () => { if (!/^\d{4}$/.test(inp.value)) { $('dialog-err').textContent = 'Please enter 4 digits.'; inp.focus(); return; } finish(inp.value); };
      for (const [label, fn, cls] of [['Cancel', () => finish(null)], [okLabel, ok, 'primary']]) {
        const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls; b.onclick = fn; row.appendChild(b);
      }
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') finish(null); });
      inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 4); });
      box.classList.remove('hidden');
      inp.focus();
    });
  },
  confirm(text, okLabel = 'OK') { return this.show(text, [['Cancel', false], [okLabel, true, 'danger']]); },
};
const App = {
  init() {
    Game.init();
    $('new-player-form').addEventListener('submit', e => {
      e.preventDefault();
      const name = $('new-player-name').value.trim(), pin = $('new-player-pin').value.trim();
      if (!name) { $('new-player-name').focus(); return; }
      if (!/^\d{4}$/.test(pin)) { Dialog.alert('Please choose a PIN with 4 digits (for example 4711). You need it to delete cities or the player.').then(() => $('new-player-pin').focus()); return; }
      if (Store.players().some(p => p.name.toLowerCase() === name.toLowerCase())) { Dialog.alert('A player with this name already exists.'); return; }
      if (name.toUpperCase() === 'ADMIN' && pin !== ADMIN_PIN) { Dialog.alert('The name ADMIN is reserved for the administrator.'); return; }
      const p = Store.addPlayer(name, pin);
      $('new-player-name').value = ''; $('new-player-pin').value = '';
      this.selectPlayer(p);
    });
    $('new-player-pin').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
    $('new-city-form').addEventListener('submit', e => { e.preventDefault(); this.newCity(); });
    $('btn-random-seed').onclick = () => { $('city-seed').value = Math.floor(Math.random() * 1e6); this.drawPreview(); };
    $('city-seed').addEventListener('input', () => this.drawPreview());
    $('city-water').addEventListener('change', () => this.drawPreview());
    $('city-trees').addEventListener('change', () => this.drawPreview());
    $('city-hills').addEventListener('change', () => this.drawPreview());
    $('btn-change-player').onclick = () => this.showStart();
    $('btn-import').onclick = () => $('import-file').click();
    $('import-file').addEventListener('change', e => { if (e.target.files[0]) this.importCity(e.target.files[0]); e.target.value = ''; });
    this.showStart();
  },
  show(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('hidden', s.id !== id));
  },

  // ---------- players ----------
  showStart() {
    Game.stop();
    this.player = null;
    const list = Store.players(), el = $('player-list');
    el.innerHTML = list.length ? list.map(p => `
      <div class="card player">
        <button class="pick" data-id="${p.id}"><span class="avatar">${U.esc(p.name[0].toUpperCase())}</span>${U.esc(p.name)}${p.pin ? ' <span class="lock" title="Protected with a PIN">🔒</span>' : ''}</button>
        <button class="icon del" data-id="${p.id}" title="Delete player">🗑</button>
      </div>`).join('') : '<p class="empty">No players yet. Create one below!</p>';
    el.querySelectorAll('.pick').forEach(b => b.onclick = () => this.selectPlayer(list.find(p => p.id === b.dataset.id)));
    el.querySelectorAll('.del').forEach(b => b.onclick = () => {
      const p = list.find(p => p.id === b.dataset.id);
      this.askPin(p, `Delete the player "${p.name}" and all saved cities? Enter the PIN of ${p.name}.`).then(ok => { if (ok) { Store.removePlayer(p.id); this.showStart(); } });
    });
    this.show('screen-start');
    if (!list.length) $('new-player-name').focus();
  },
  selectPlayer(p) {
    if (!p.pin) { // players from older versions choose a PIN once
      Dialog.pin(`Hello ${p.name}! Please choose a PIN with 4 digits. You need it to delete your cities.`, 'Save PIN').then(pin => {
        if (!pin) return;
        Store.setPin(p.id, pin); p.pin = Store.pinHash(pin);
        this.player = p; this.showCities();
      });
      return;
    }
    this.player = p; this.showCities();
  },
  // The player's own PIN or the administrator PIN allows deleting.
  async askPin(p, text) {
    const pin = await Dialog.pin(text + (p.pin ? '' : ' (This player has no PIN yet – the administrator PIN is needed.)'), 'Delete');
    if (pin === null) return false;
    if (pin === ADMIN_PIN || (p.pin && Store.pinHash(pin) === p.pin)) return true;
    await Dialog.alert('Wrong PIN. Nothing was deleted.');
    return false;
  },

  // ---------- cities ----------
  showCities() {
    Game.stop();
    const p = this.player;
    $('pname').textContent = p.name;
    const list = Store.cities(p.id), el = $('city-list');
    el.innerHTML = list.length ? list.map(c => `
      <div class="card city">
        <div class="info"><b>${U.esc(c.name)}</b>
          <span>${U.num(c.pop || 0)} residents · ${U.esc(c.date || '')} · ${U.money(c.funds || 0)}</span>
          <small>Saved ${U.ago(c.savedAt)}</small></div>
        <button class="primary play" data-id="${c.id}">Play</button>
        <button class="icon exp" data-id="${c.id}" title="Export to a file">📤</button>
        <button class="icon del" data-id="${c.id}" title="Delete city">🗑</button>
      </div>`).join('') : '<p class="empty">You have no cities yet. Found your first city on the right!</p>';
    el.querySelectorAll('.play').forEach(b => b.onclick = () => this.loadCity(b.dataset.id));
    el.querySelectorAll('.exp').forEach(b => b.onclick = () => { const d = Store.loadCity(b.dataset.id); if (d) this.downloadCity(d); });
    el.querySelectorAll('.del').forEach(b => b.onclick = () => {
      const c = list.find(c => c.id === b.dataset.id);
      this.askPin(p, `Delete the city "${c.name}"? This cannot be undone. Enter your PIN.`).then(ok => { if (ok) { Store.removeCity(p.id, c.id); this.showCities(); } });
    });
    if (!$('city-seed').value) $('city-seed').value = Math.floor(Math.random() * 1e6);
    if (!$('city-name').value) $('city-name').value = this.randomName();
    this.show('screen-cities');
    this.drawPreview();
  },
  randomName() {
    const a = ['Green', 'River', 'Oak', 'Maple', 'Stone', 'Silver', 'Sun', 'Lake', 'North', 'Spring', 'Fair', 'Clear'];
    const b = ['field', 'ton', 'wood', 'ville', 'bridge', 'port', 'dale', 'view', 'haven', 'brook', 'ford', 'side'];
    return a[(Math.random() * a.length) | 0] + b[(Math.random() * b.length) | 0];
  },
  seedValue() {
    const v = $('city-seed').value.trim();
    return /^\d+$/.test(v) ? (+v % 2147483647) : U.hashStr(v || 'city');
  },
  drawPreview() {
    clearTimeout(this.pvTimer);
    this.pvTimer = setTimeout(() => {
      const w = new World(MAP_SIZE);
      w.generate(this.seedValue(), { water: $('city-water').value, trees: $('city-trees').value, hills: $('city-hills').value });
      const cv = $('map-preview'), g = cv.getContext('2d'), S = w.size;
      const img = g.createImageData(S, S);
      for (let i = 0; i < w.n; i++) {
        const f = 0.8 + w.tileMax(i) * 0.04;
        const c = w.terrain[i] ? [52, 118, 196] : w.trees[i] ? [38 * f, (98 + w.trees[i] * 5) * f, 38 * f] : [96 * f, 158 * f, 62 * f];
        img.data.set([c[0], c[1], c[2], 255], i * 4);
      }
      const tmp = document.createElement('canvas'); tmp.width = S; tmp.height = S;
      tmp.getContext('2d').putImageData(img, 0, 0);
      g.clearRect(0, 0, cv.width, cv.height);
      g.save();
      g.translate(cv.width / 2, 4);
      g.scale(1, 0.5); g.rotate(Math.PI / 4);
      const sc = (cv.width - 8) / Math.SQRT2 / S;
      g.imageSmoothingEnabled = false;
      g.drawImage(tmp, 0, 0, S * sc, S * sc);
      g.restore();
    }, 120);
  },
  newCity() {
    const name = $('city-name').value.trim() || this.randomName();
    const seed = this.seedValue();
    const funds = +$('city-money').value;
    const world = new World(MAP_SIZE);
    world.generate(seed, { water: $('city-water').value, trees: $('city-trees').value, hills: $('city-hills').value });
    const state = Sim.newState({ name, seed, funds });
    const cityId = U.uid();
    this.show('screen-game');
    Game.start(world, state, { cityId, player: this.player, isNew: true });
    Game.save('silent');
    $('city-name').value = ''; $('city-seed').value = '';
  },
  loadCity(id) {
    const data = Store.loadCity(id);
    if (!data) { Dialog.alert('This city could not be loaded.'); return; }
    try {
      const world = World.deserialize(data.world);
      this.show('screen-game');
      Game.start(world, data.state, { cityId: data.id, player: this.player, isNew: false });
    } catch (e) {
      console.error(e);
      Dialog.alert('This city could not be loaded. The save file may be damaged.');
      this.showCities();
    }
  },
  downloadCity(data) {
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (data.name || 'city').replace(/[^a-z0-9_-]+/gi, '_') + '.city.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  importCity(file) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = JSON.parse(r.result);
        if (!data.world || !data.state) throw new Error('bad file');
        World.deserialize(data.world); // check it can be read
        data.id = U.uid();
        const st = data.state;
        const ok = Store.saveCity(this.player.id, data, {
          pop: (st.stats && st.stats.res) || 0,
          date: `${MONTHS[Math.floor(st.day / 30) % 12]} ${START_YEAR + Math.floor(st.day / 360)}`,
          funds: Math.round(st.funds),
        });
        if (!ok) Dialog.alert('The city could not be saved. The browser storage may be full.');
        this.showCities();
      } catch (e) {
        Dialog.alert('This file is not a valid city file.');
      }
    };
    r.readAsText(file);
  },
};

document.addEventListener('DOMContentLoaded', () => App.init());
window.addEventListener('beforeunload', e => {
  if (Game.running) { e.preventDefault(); e.returnValue = ''; }
});
