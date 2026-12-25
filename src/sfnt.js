export class Sfnt {
  constructor(buf, wanted) {
    this.u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.dv = new DataView(this.u8.buffer, this.u8.byteOffset, this.u8.byteLength);
    const dv = this.dv;
    let bases = [0];
    if (dv.getUint32(0) === 0x74746366) {
      bases = Array.from({ length: dv.getUint32(8) }, (_, i) => dv.getUint32(12 + i * 4));
    }
    let chosen = bases[0];
    if (wanted && bases.length > 1)
      for (const b of bases) {
        this.readDir(b);
        if (this.psName() === wanted) {
          chosen = b;
          break;
        }
      }
    this.readDir(chosen);
    this.isCFF = !!this.t['CFF '];
    const head = this.t.head?.o,
      hhea = this.t.hhea?.o;
    this.upem = head != null ? dv.getUint16(head + 18) : 1000;
    this.bbox = head != null ? [36, 38, 40, 42].map((k) => dv.getInt16(head + k)) : [0, -200, 1000, 900];
    this.longLoca = head != null && dv.getInt16(head + 50) === 1;
    this.numGlyphs = this.t.maxp ? dv.getUint16(this.t.maxp.o + 4) : 0;
    this.nHM = hhea != null ? dv.getUint16(hhea + 34) : 0;
    this.ascent = hhea != null ? dv.getInt16(hhea + 4) : 900;
    this.descent = hhea != null ? dv.getInt16(hhea + 6) : -200;
    const post = this.t.post?.o;
    this.italicAngle = post != null ? dv.getInt32(post + 4) / 65536 : 0;
    this.cmap = this.readCmap();
  }
  readDir(b) {
    const dv = this.dv,
      n = dv.getUint16(b + 4);
    this.t = {};
    this.version = dv.getUint32(b);
    for (let i = 0; i < n; i++) {
      const p = b + 12 + i * 16;
      const tag = String.fromCharCode(...this.u8.subarray(p, p + 4));
      this.t[tag] = { o: dv.getUint32(p + 8), l: dv.getUint32(p + 12) };
    }
  }
  psName() {
    const t = this.t.name;
    if (!t) return '';
    const dv = this.dv,
      n = dv.getUint16(t.o + 2),
      so = t.o + dv.getUint16(t.o + 4);
    for (let i = 0; i < n; i++) {
      const p = t.o + 6 + i * 12;
      if (dv.getUint16(p + 6) !== 6) continue;
      const l = dv.getUint16(p + 8),
        o = so + dv.getUint16(p + 10);
      let s = '';
      if (dv.getUint16(p) === 3) for (let k = 0; k < l; k += 2) s += String.fromCharCode(dv.getUint16(o + k));
      else for (let k = 0; k < l; k++) s += String.fromCharCode(this.u8[o + k]);
      return s;
    }
    return '';
  }
  readCmap() {
    const m = new Map(),
      t = this.t.cmap;
    if (!t) return m;
    const dv = this.dv,
      n = dv.getUint16(t.o + 2);
    const subs = [];
    for (let i = 0; i < n; i++) {
      const p = t.o + 4 + i * 8;
      subs.push({ pid: dv.getUint16(p), eid: dv.getUint16(p + 2), o: t.o + dv.getUint32(p + 4) });
    }
    const score = (s) =>
      s.pid === 3 && s.eid === 10
        ? 5
        : s.pid === 3 && s.eid === 1
          ? 4
          : s.pid === 0
            ? 3
            : s.pid === 3
              ? 2
              : 1;
    subs.sort((a, b) => score(b) - score(a));
    for (const s of subs) {
      const f = dv.getUint16(s.o);
      if (f === 12) {
        const g = dv.getUint32(s.o + 12);
        for (let i = 0; i < g; i++) {
          const p = s.o + 16 + i * 12,
            a = dv.getUint32(p),
            b = dv.getUint32(p + 4),
            gid = dv.getUint32(p + 8);
          for (let c = a; c <= b; c++) m.set(c, gid + c - a);
        }
      } else if (f === 4) {
        const sc = dv.getUint16(s.o + 6) / 2,
          e = s.o + 14,
          st = e + sc * 2 + 2,
          dl = st + sc * 2,
          ro = dl + sc * 2;
        for (let i = 0; i < sc; i++) {
          const a = dv.getUint16(st + i * 2),
            b = dv.getUint16(e + i * 2),
            d = dv.getInt16(dl + i * 2),
            r = dv.getUint16(ro + i * 2);
          for (let c = a; c <= b && c < 0xffff; c++) {
            let gid;
            if (!r) gid = (c + d) & 0xffff;
            else {
              const p = ro + i * 2 + r + (c - a) * 2;
              if (p + 2 > this.u8.length) continue;
              gid = dv.getUint16(p);
              if (gid) gid = (gid + d) & 0xffff;
            }
            if (gid) m.set(c, gid);
          }
        }
      } else continue;
      if (m.size) return m;
    }
    return m;
  }
  adv(gid) {
    if (!this.t.hmtx || !this.nHM) return 500;
    return (this.dv.getUint16(this.t.hmtx.o + Math.min(gid, this.nHM - 1) * 4) * 1000) / this.upem;
  }
  loca(g) {
    const o = this.t.loca.o;
    return this.longLoca ? this.dv.getUint32(o + g * 4) : this.dv.getUint16(o + g * 2) * 2;
  }
  hasGlyph(cp) {
    const g = this.cmap.get(cp);
    if (!g) return false;
    if (cp === 32 || cp === 160 || !this.t.loca) return true;
    return this.loca(g + 1) > this.loca(g);
  }
  table(tag) {
    const t = this.t[tag];
    return this.u8.slice(t.o, t.o + t.l);
  }

  subset(gids) {
    if (this.isCFF || !this.t.glyf) return this.u8.slice();
    const need = new Set([0, ...gids]),
      dv = this.dv,
      gl = this.t.glyf.o;
    for (const g of need) {
      const a = this.loca(g),
        b = this.loca(g + 1);
      if (b <= a || dv.getInt16(gl + a) >= 0) continue;
      let p = gl + a + 10,
        fl;
      do {
        fl = dv.getUint16(p);
        need.add(dv.getUint16(p + 2));
        p += 4;
        p += fl & 1 ? 4 : 2;
        if (fl & 8) p += 2;
        else if (fl & 0x40) p += 4;
        else if (fl & 0x80) p += 8;
      } while (fl & 0x20);
    }
    const loca = new Uint8Array((this.numGlyphs + 1) * 4),
      ld = new DataView(loca.buffer),
      parts = [];
    let off = 0;
    for (let g = 0; g < this.numGlyphs; g++) {
      ld.setUint32(g * 4, off);
      if (!need.has(g)) continue;
      const a = this.loca(g),
        b = this.loca(g + 1);
      if (b > a) {
        const l = (b - a + 3) & ~3,
          c = new Uint8Array(l);
        c.set(this.u8.subarray(gl + a, gl + b));
        parts.push(c);
        off += l;
      }
    }
    ld.setUint32(this.numGlyphs * 4, off);
    const glyf = new Uint8Array(off);
    let q = 0;
    for (const c of parts) {
      glyf.set(c, q);
      q += c.length;
    }
    const out = { glyf, loca };
    for (const t of ['head', 'hhea', 'maxp', 'hmtx', 'cvt ', 'fpgm', 'prep'])
      if (this.t[t]) out[t] = this.table(t);
    new DataView(out.head.buffer).setInt16(50, 1);
    const tags = Object.keys(out).sort(),
      n = tags.length;
    let pos = 12 + n * 16;
    const total = tags.reduce((s, t) => s + ((out[t].length + 3) & ~3), pos);
    const res = new Uint8Array(total),
      rd = new DataView(res.buffer),
      lg = Math.floor(Math.log2(n));
    rd.setUint32(0, 0x00010000);
    rd.setUint16(4, n);
    rd.setUint16(6, 16 << lg);
    rd.setUint16(8, lg);
    rd.setUint16(10, n * 16 - (16 << lg));
    tags.forEach((t, i) => {
      const p = 12 + i * 16,
        d = out[t];
      for (let k = 0; k < 4; k++) res[p + k] = t.charCodeAt(k);
      res.set(d, pos);
      let sum = 0;
      for (let k = pos; k < pos + ((d.length + 3) & ~3); k += 4) sum = (sum + rd.getUint32(k)) >>> 0;
      rd.setUint32(p + 4, sum);
      rd.setUint32(p + 8, pos);
      rd.setUint32(p + 12, d.length);
      pos += (d.length + 3) & ~3;
    });
    return res;
  }
}
