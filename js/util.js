'use strict';
// Small helper functions used everywhere.
const U = (() => {
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function hash2(x, y, s) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 982451653)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const s = t => t * t * (3 - 2 * t);
    const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
    const u = s(xf), v = s(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, seed, oct = 4) {
    let sum = 0, amp = 1, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) { sum += amp * vnoise(x * f, y * f, seed + i * 17); norm += amp; amp *= 0.5; f *= 2; }
    return sum / norm;
  }
  const cc = new Map();
  function rgb(hex) {
    let c = cc.get(hex);
    if (c) return c;
    if (hex[0] === 'r') { const m = hex.match(/[\d.]+/g); c = [+m[0], +m[1], +m[2]]; cc.set(hex, c); return c; }
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map(ch => ch + ch).join('');
    c = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    cc.set(hex, c);
    return c;
  }
  const k255 = v => Math.max(0, Math.min(255, Math.round(v)));
  function shade(hex, f) { const [r, g, b] = rgb(hex); return `rgb(${k255(r * f)},${k255(g * f)},${k255(b * f)})`; }
  function rgba(hex, a) { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  // Separable box blur on a w*h float map (outside counts as 0).
  function boxBlur(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h), div = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const row = y * w; let sum = 0;
      for (let x = 0; x <= r && x < w; x++) sum += src[row + x];
      for (let x = 0; x < w; x++) {
        tmp[row + x] = sum / div;
        const xo = x - r, xi = x + r + 1;
        if (xo >= 0) sum -= src[row + xo];
        if (xi < w) sum += src[row + xi];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = 0; y <= r && y < h; y++) sum += tmp[y * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = sum / div;
        const yo = y - r, yi = y + r + 1;
        if (yo >= 0) sum -= tmp[yo * w + x];
        if (yi < h) sum += tmp[yi * w + x];
      }
    }
    return out;
  }
  function rleEncode(bytes) {
    const out = [];
    let i = 0;
    while (i < bytes.length) {
      const v = bytes[i]; let n = 1;
      while (n < 255 && i + n < bytes.length && bytes[i + n] === v) n++;
      out.push(n, v); i += n;
    }
    return new Uint8Array(out);
  }
  function rleDecode(bytes, len) {
    const out = new Uint8Array(len); let p = 0;
    for (let i = 0; i + 1 < bytes.length; i += 2) { out.fill(bytes[i + 1], p, p + bytes[i]); p += bytes[i]; }
    return out;
  }
  function b64enc(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64dec(str) {
    const s = atob(str); const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  }
  function pack(typed) { return b64enc(rleEncode(new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength))); }
  function unpack(str, Type, len) { return new Type(rleDecode(b64dec(str), len * Type.BYTES_PER_ELEMENT).buffer); }
  function money(n) { const s = Math.round(Math.abs(n)).toLocaleString('en-US'); return (n < 0 ? '-$' : '$') + s; }
  function num(n) { return Math.round(n).toLocaleString('en-US'); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
    const h = Math.round(m / 60);
    if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
    const d = Math.round(h / 24);
    return d + (d === 1 ? ' day ago' : ' days ago');
  }
  return { mulberry32, hashStr, hash2, vnoise, fbm, rgb, shade, rgba, clamp, boxBlur, pack, unpack, money, num, uid, esc, ago };
})();
