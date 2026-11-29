'use strict';
// Players and saved cities are kept in the browser's localStorage.
const Store = {
  get(k, def) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  },
  set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { console.error(e); return false; }
  },
  remove(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },

  players() { return this.get('lm.players', []); },
  pinHash(pin) { return 'h' + U.hashStr('lm-pin:' + pin).toString(36); },
  addPlayer(name, pin) {
    const p = { id: U.uid(), name, created: Date.now(), pin: this.pinHash(pin) };
    const list = this.players(); list.push(p);
    this.set('lm.players', list);
    return p;
  },
  setPin(id, pin) {
    const list = this.players(), p = list.find(q => q.id === id);
    if (p) { p.pin = this.pinHash(pin); this.set('lm.players', list); }
  },
  removePlayer(id) {
    for (const c of this.cities(id)) this.remove('lm.city.' + c.id);
    this.remove('lm.cities.' + id);
    this.set('lm.players', this.players().filter(p => p.id !== id));
  },

  cities(pid) { return this.get('lm.cities.' + pid, []); },
  saveCity(pid, data, meta) {
    if (!this.set('lm.city.' + data.id, data)) return false;
    const list = this.cities(pid).filter(c => c.id !== data.id);
    list.unshift({ id: data.id, name: data.name, savedAt: Date.now(), ...meta });
    return this.set('lm.cities.' + pid, list);
  },
  loadCity(id) { return this.get('lm.city.' + id, null); },
  removeCity(pid, id) {
    this.remove('lm.city.' + id);
    this.set('lm.cities.' + pid, this.cities(pid).filter(c => c.id !== id));
  },
};
