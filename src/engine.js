import * as L from '../vendor/pdf-lib.js';
import { Sfnt } from './sfnt.js';
const {
  PDFName,
  PDFDict,
  PDFArray,
  PDFRef,
  PDFRawStream,
  PDFStream,
  PDFNumber,
  PDFHexString,
  PDFContext,
  PDFWriter,
} = L;
const N = (s) => PDFName.of(s);
const enc = new TextEncoder();
const lat = (b) => {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
};
export const f = (n) => {
  const s = (Math.abs(n) < 1e-6 ? 0 : n).toFixed(5);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
};
export const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];
export const inv = (m) => {
  const d = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [
    m[3] / d,
    -m[1] / d,
    -m[2] / d,
    m[0] / d,
    (m[2] * m[5] - m[3] * m[4]) / d,
    (m[1] * m[4] - m[0] * m[5]) / d,
  ];
};
export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

const WS = new Set([0, 9, 10, 12, 13, 32]),
  DL = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));
export function tokenize(u) {
  const ops = [];
  let i = 0,
    args = [];
  const n = u.length;
  function skip() {
    for (;;) {
      while (i < n && WS.has(u[i])) i++;
      if (u[i] === 37) {
        while (i < n && u[i] !== 10 && u[i] !== 13) i++;
      } else break;
    }
  }
  function value() {
    skip();
    if (i >= n) return null;
    const s = i,
      c = u[i];
    if (c === 40) {
      const b = [];
      let d = 1;
      i++;
      while (i < n && d) {
        let k = u[i++];
        if (k === 92) {
          k = u[i++];
          if (k === 110) b.push(10);
          else if (k === 114) b.push(13);
          else if (k === 116) b.push(9);
          else if (k === 98) b.push(8);
          else if (k === 102) b.push(12);
          else if (k === 13) {
            if (u[i] === 10) i++;
          } else if (k === 10) {
          } else if (k >= 48 && k <= 55) {
            let v = k - 48;
            for (let q = 0; q < 2 && u[i] >= 48 && u[i] <= 55; q++) v = v * 8 + u[i++] - 48;
            b.push(v & 255);
          } else b.push(k);
        } else if (k === 40) {
          d++;
          b.push(k);
        } else if (k === 41) {
          if (--d) b.push(k);
        } else if (k === 13) {
          b.push(10);
          if (u[i] === 10) i++;
        } else b.push(k);
      }
      return { t: 's', v: Uint8Array.from(b), s, e: i };
    }
    if (c === 60 && u[i + 1] !== 60) {
      i++;
      let h = '';
      while (i < n && u[i] !== 62) {
        if (!WS.has(u[i])) h += String.fromCharCode(u[i]);
        i++;
      }
      i++;
      if (h.length % 2) h += '0';
      return { t: 's', v: Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16) || 0), s, e: i };
    }
    if (c === 60) {
      i += 2;
      for (;;) {
        skip();
        if (i >= n) break;
        if (u[i] === 62 && u[i + 1] === 62) {
          i += 2;
          break;
        }
        if (!value()) break;
      }
      return { t: 'd', s, e: i };
    }
    if (c === 91) {
      i++;
      const v = [];
      for (;;) {
        skip();
        if (i >= n) break;
        if (u[i] === 93) {
          i++;
          break;
        }
        const x = value();
        if (!x) break;
        v.push(x);
      }
      return { t: 'a', v, s, e: i };
    }
    if (c === 47) {
      i++;
      while (i < n && !WS.has(u[i]) && !DL.has(u[i])) i++;
      return { t: 'n', v: lat(u.subarray(s + 1, i)), s, e: i };
    }
    if (DL.has(c)) {
      i++;
      return { t: 'x', s, e: i };
    }
    while (i < n && !WS.has(u[i]) && !DL.has(u[i])) i++;
    const w = lat(u.subarray(s, i));
    if (/^[+\-.\d]/.test(w)) return { t: '#', v: parseFloat(w.replace(/^--/, '-')) || 0, s, e: i };
    if (w === 'true' || w === 'false' || w === 'null') return { t: 'k', v: w, s, e: i };
    return { t: 'op', v: w, s, e: i };
  }
  for (;;) {
    const v = value();
    if (!v) break;
    if (v.t !== 'op') {
      args.push(v);
      continue;
    }
    if (v.v === 'BI') {
      while (i < n) {
        const x = value();
        if (!x || (x.t === 'op' && x.v === 'ID')) break;
      }
      i++;
      while (i < n) {
        if (u[i] === 69 && u[i + 1] === 73 && WS.has(u[i - 1]) && (i + 2 >= n || WS.has(u[i + 2]))) {
          let ok = true;
          for (let k = i + 3; k < Math.min(n, i + 12); k++)
            if (u[k] > 127) {
              ok = false;
              break;
            }
          if (ok) break;
        }
        i++;
      }
      i += 2;
      ops.push({ op: 'BI', a: [], s: v.s, e: Math.min(i, n) });
      args = [];
      continue;
    }
    ops.push({ op: v.v, a: args, s: args.length ? args[0].s : v.s, e: v.e });
    args = [];
  }
  return ops;
}

const lk = (ctx, o) => (o instanceof PDFRef ? ctx.lookup(o) : o);
export function streamBytes(st) {
  if (!st) return new Uint8Array();
  if (st instanceof PDFRawStream) {
    try {
      return L.decodePDFRawStream(st).decode();
    } catch {
      return st.getContents();
    }
  }
  return st.getUnencodedContents ? st.getUnencodedContents() : st.getContents();
}
export function pageBytes(page) {
  const ctx = page.doc.context,
    c = lk(ctx, page.node.get(N('Contents')));
  if (!c) return new Uint8Array();
  const list = c instanceof PDFArray ? c.asArray().map((r) => lk(ctx, r)) : [c];
  const parts = list.filter(Boolean).map(streamBytes),
    out = new Uint8Array(parts.reduce((s, p) => s + p.length + 1, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
    out[o++] = 10;
  }
  return out;
}
export function setPageBytes(page, bytes) {
  const ctx = page.doc.context;
  page.node.set(N('Contents'), ctx.register(ctx.flateStream(bytes)));
}
export function pageResources(page) {
  const ctx = page.doc.context;
  let r = page.node.Resources();
  if (!r) {
    r = ctx.obj({});
    page.node.set(N('Resources'), r);
  }
  return r;
}
function resAdd(ctx, res, kind, prefix, ref) {
  let d = lk(ctx, res.get(N(kind)));
  if (!d) {
    d = ctx.obj({});
    res.set(N(kind), d);
  }
  for (const [k, v] of d.entries()) if (v === ref) return k.asString().slice(1);
  let i = 1;
  while (d.has(N(prefix + i))) i++;
  d.set(N(prefix + i), ref);
  return prefix + i;
}

export async function miniPdf(doc, page) {
  await doc.flush();
  const src = doc.context,
    ctx = PDFContext.create();
  ctx.largestObjectNumber = src.largestObjectNumber;
  const seen = new Set(),
    stack = [];
  const visit = (o) => {
    if (o instanceof PDFRef) {
      if (!seen.has(o.tag)) {
        seen.add(o.tag);
        const v = src.lookup(o);
        if (v !== undefined) {
          ctx.assign(o, v);
          stack.push(v);
        }
      }
    } else if (o instanceof PDFArray) o.asArray().forEach(visit);
    else if (o instanceof PDFDict)
      for (const [k, v] of o.entries()) {
        if (!['/Parent', '/P', '/StructParent', '/Dest', '/B'].includes(k.asString())) visit(v);
      }
    else if (o instanceof PDFStream) visit(o.dict);
  };
  const nd = ctx.obj({ Type: 'Page' }),
    box = page.getMediaBox(),
    crop = page.getCropBox();
  nd.set(N('MediaBox'), ctx.obj([box.x, box.y, box.x + box.width, box.y + box.height]));
  nd.set(N('CropBox'), ctx.obj([crop.x, crop.y, crop.x + crop.width, crop.y + crop.height]));
  nd.set(N('Rotate'), PDFNumber.of(page.getRotation().angle));
  for (const k of ['Contents', 'Group']) if (page.node.get(N(k))) nd.set(N(k), page.node.get(N(k)));
  nd.set(N('Resources'), pageResources(page));
  const an = lk(src, page.node.get(N('Annots')));
  if (an instanceof PDFArray) {
    const list = [];
    for (const r of an.asArray()) {
      const d = lk(src, r);
      if (!(d instanceof PDFDict)) continue;
      const c = ctx.obj({});
      for (const [k, v] of d.entries())
        if (
          !['/P', '/Parent', '/Dest', '/A', '/AA', '/Popup', '/IRT', '/StructParent'].includes(k.asString())
        )
          c.set(k, v);
      list.push(c);
    }
    nd.set(N('Annots'), ctx.obj(list));
  }
  const oc = lk(src, doc.catalog.get(N('OCProperties')));
  visit(nd);
  while (stack.length) visit(stack.pop());
  const pages = ctx.nextRef(),
    pr = ctx.nextRef();
  nd.set(N('Parent'), pages);
  ctx.assign(pr, nd);
  ctx.assign(pages, ctx.obj({ Type: 'Pages', Kids: [pr], Count: 1 }));
  const cat = ctx.obj({ Type: 'Catalog', Pages: pages });
  if (oc) {
    cat.set(N('OCProperties'), oc);
    visit(oc);
    while (stack.length) visit(stack.pop());
  }
  ctx.trailerInfo.Root = ctx.register(cat);
  return PDFWriter.forContext(ctx, Infinity).serializeToBuffer();
}

export function gc(doc) {
  const ctx = doc.context,
    seen = new Set(),
    stack = [];
  const visit = (o) => {
    if (o instanceof PDFRef) {
      if (!seen.has(o.tag)) {
        seen.add(o.tag);
        const v = ctx.lookup(o);
        if (v !== undefined) stack.push(v);
      }
    } else if (o instanceof PDFArray) o.asArray().forEach(visit);
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) visit(v);
    else if (o instanceof PDFStream) visit(o.dict);
  };
  const t = ctx.trailerInfo;
  [t.Root, t.Info, t.Encrypt].forEach((o) => o && visit(o));
  while (stack.length) visit(stack.pop());
  let n = 0;
  for (const [ref] of ctx.enumerateIndirectObjects())
    if (!seen.has(ref.tag)) {
      ctx.delete(ref);
      n++;
    }
  return n;
}

export const baseName = (n) => (n || '').replace(/^[A-Z]{6}\+/, '');
export function describe(name) {
  const b = baseName(name),
    low = b.toLowerCase();
  const bold = /bold|black|heavy|semibold|demi|(^|[-,])bd|cmbx/.test(low),
    italic = /italic|oblique|(^|[-,])it($|[^a-z])|cmti|ital/.test(low);
  let family = b
    .replace(/[-,](.*)$/, '')
    .replace(/(PS|MT)+$/g, '')
    .replace(/(Bold|Italic|Regular)+$/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2');
  if (/^times/i.test(family)) family = 'Times New Roman';
  else if (/^(helvetica|arial)$/i.test(family)) family = 'Arial';
  else if (/^courier/i.test(family)) family = 'Courier New';
  return { name: b, family: family.trim() || 'Arial', bold, italic };
}
const LIG = ['ffi', 'ffl', 'fi', 'fl', 'ff'];
export class PdfFontInfo {
  constructor(ref, dict) {
    this.ref = ref;
    this.type0 = dict?.get(N('Subtype')) === N('Type0');
    this.map = new Map();
    this.kind = 'pdf';
  }
  learn(font) {
    if (this.pj === font) return;
    this.pj = font;
    this.loaded = font.loadedName;
    this.missing = font.missingFile;
    this.type3 = font.isType3Font;
    Object.assign(this, describe(font.name));
    this.bold ||= !!font.bold;
    this.italic ||= !!font.italic;
    this.serif = !!font.isSerifFont;
    this.mono = !!font.isMonospace;
    this.fm = font.fontMatrix || [0.001, 0, 0, 0.001, 0, 0];
    this.css = font.systemFontInfo ? font.systemFontInfo.css : `"${font.loadedName}"`;
    this.ascent = font.ascent || 0.8;
    this.descent = font.descent || -0.2;
    if (this.type3 || (this.type0 && !font.cMap)) return;
    let sf = null;
    if (font.data && !font.missingFile)
      try {
        sf = new Sfnt(font.data);
      } catch {}
    const tu = font.toUnicode?._map;
    if (!tu) return;
    const twoByte = this.type0;
    for (const k in tu) {
      const code = +k,
        u = typeof tu[k] === 'number' ? String.fromCodePoint(tu[k]) : tu[k];
      if (!u || this.map.has(u) || code < 1 || (!twoByte && code > 255)) continue;
      const w = font.widths?.[code];
      if (w == null) continue;
      if (!font.missingFile) {
        const fc = font.toFontChar?.[code] ?? code;
        if (!sf || !sf.hasGlyph(typeof fc === 'number' ? fc : String(fc).codePointAt(0))) continue;
      }
      if (twoByte && !this.identity(font)) continue;
      this.map.set(u, { b: twoByte ? [code >> 8, code & 255] : [code], w: w * this.fm[0] * 1000 });
    }
  }
  identity(font) {
    return /^Identity/.test(font.cMap?.name || '');
  }
  see(u, b, w) {
    if (u && !this.map.has(u)) this.map.set(u, { b: [...b], w });
  }
  get(ch) {
    return this.map.get(ch) || (ch === '\u00a0' ? this.map.get(' ') : null);
  }
}
export class SysFont {
  constructor(sf, meta) {
    this.sf = sf;
    Object.assign(this, meta);
    this.kind = 'sys';
    this.used = new Map();
    this.map = null;
    this.css = meta.css;
    this.ascent = sf.ascent / sf.upem;
    this.descent = sf.descent / sf.upem;
  }
  get(ch) {
    const cp = ch.codePointAt(0),
      g = this.sf.cmap.get(cp);
    if (!g) return null;
    return { b: [g >> 8, g & 255], w: this.sf.adv(g), g, u: ch };
  }
  use(g, u) {
    if (!this.used.has(g)) {
      this.used.set(g, u);
      this.dirty = true;
    }
  }
  attach(doc) {
    const ctx = doc.context;
    if (this.doc !== doc) {
      this.doc = doc;
      this.ref = ctx.nextRef();
      this.r = { d: ctx.nextRef(), c: ctx.nextRef(), file: ctx.nextRef(), tu: ctx.nextRef() };
      this.dirty = true;
    }
    return this.ref;
  }
  flush() {
    if (!this.doc || !this.dirty) return;
    this.dirty = false;
    const ctx = this.doc.context,
      sf = this.sf,
      k = 1000 / sf.upem,
      nm = 'PDFOTP+' + (this.name || 'Font').replace(/[^\w-]/g, '');
    const gids = [...this.used.keys()].sort((a, b) => a - b);
    const bytes = sf.subset(gids),
      file = ctx.flateStream(bytes, sf.isCFF ? { Subtype: 'OpenType' } : { Length1: bytes.length });
    ctx.assign(this.r.file, file);
    ctx.assign(
      this.r.d,
      ctx.obj({
        Type: 'FontDescriptor',
        FontName: nm,
        Flags: 4 | (this.italic ? 64 : 0),
        FontBBox: sf.bbox.map((v) => Math.round(v * k)),
        ItalicAngle: sf.italicAngle,
        Ascent: Math.round(sf.ascent * k),
        Descent: Math.round(sf.descent * k),
        CapHeight: 700,
        StemV: this.bold ? 120 : 80,
        [sf.isCFF ? 'FontFile3' : 'FontFile2']: this.r.file,
      }),
    );
    const W = [];
    for (const g of gids) W.push(g, [Math.round(sf.adv(g) * 100) / 100]);
    const cid = {
      Type: 'Font',
      Subtype: sf.isCFF ? 'CIDFontType0' : 'CIDFontType2',
      BaseFont: nm,
      CIDSystemInfo: {
        Registry: L.PDFString.of('Adobe'),
        Ordering: L.PDFString.of('Identity'),
        Supplement: 0,
      },
      FontDescriptor: this.r.d,
      DW: 1000,
      W,
    };
    if (!sf.isCFF) cid.CIDToGIDMap = 'Identity';
    ctx.assign(this.r.c, ctx.obj(cid));
    const h16 = (s) =>
      [...Array(s.length)].map((_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('');
    let cm =
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo <</Registry (Adobe) /Ordering (UCS) /Supplement 0>> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000><ffff> endcodespacerange\n';
    for (let i = 0; i < gids.length; i += 100) {
      const p = gids.slice(i, i + 100);
      cm +=
        p.length +
        ' beginbfchar\n' +
        p.map((g) => `<${g.toString(16).padStart(4, '0')}><${h16(this.used.get(g))}>`).join('\n') +
        '\nendbfchar\n';
    }
    ctx.assign(this.r.tu, ctx.flateStream(enc.encode(cm + 'endcmap end end')));
    ctx.assign(
      this.ref,
      ctx.obj({
        Type: 'Font',
        Subtype: 'Type0',
        BaseFont: nm,
        Encoding: 'Identity-H',
        DescendantFonts: [this.r.c],
        ToUnicode: this.r.tu,
      }),
    );
  }
}
export class StdFont {
  constructor(serif, mono, bold, italic) {
    const S = L.StandardFonts,
      fam = mono ? 'Courier' : serif ? 'TimesRoman' : 'Helvetica';
    const suf = (bold ? 'Bold' : '') + (italic ? (serif && !mono ? 'Italic' : 'Oblique') : '');
    this.id = S[suf ? fam + suf : fam];
    this.kind = 'std';
    this.bold = bold;
    this.italic = italic;
    this.serif = serif;
    this.mono = mono;
    this.family = mono ? 'Courier New' : serif ? 'Times New Roman' : 'Arial';
    this.name = this.id;
    this.css = `"${this.family}"`;
    this.ascent = 0.9;
    this.descent = -0.2;
  }
  attach(doc) {
    if (this.doc !== doc) {
      this.doc = doc;
      this.pf = doc.embedStandardFont(this.id);
    }
    return this.pf.ref;
  }
  get(ch) {
    try {
      return { b: [...this.pf.encodeText(ch).asBytes()], w: this.pf.widthOfTextAtSize(ch, 1000) };
    } catch {
      return null;
    }
  }
}

export class PageModel {
  constructor(ed, page) {
    this.ed = ed;
    this.page = page;
    this.doc = ed.doc;
    this.ctx = ed.doc.context;
  }
  parse(pj, OPS, getFont) {
    this.containers = [];
    this.runs = [];
    this.images = [];
    this.locked = 0;
    const root = {
      page: true,
      u: pageBytes(this.page),
      res: pageResources(this.page),
      base: [1, 0, 0, 1, 0, 0],
    };
    this.interpret(root, 0);
    this.align(pj, OPS, getFont);
    this.buildLines();
    this.buildBlocks();
    return this;
  }
  interpret(ct, depth) {
    ct.ops = tokenize(ct.u);
    this.containers.push(ct);
    const ctx = this.ctx,
      fonts = lk(ctx, ct.res?.get(N('Font'))),
      xo = lk(ctx, ct.res?.get(N('XObject')));
    let g = {
      ctm: ct.base,
      font: null,
      size: 0,
      tc: 0,
      tw: 0,
      tz: 1,
      tl: 0,
      ts: 0,
      tr: 0,
      fill: '0 g',
      cs: '',
      gs: ct.gs || '',
    };
    const st = [];
    let tlm = [1, 0, 0, 1, 0, 0],
      after = null;
    const mc = [];
    const nl = (x, y) => {
      tlm = mul([1, 0, 0, 1, x, y], tlm);
      after = null;
    };
    ct.depth = 0;
    ct.min = 0;
    const show = (o, items) => {
      const run = {
        ct,
        o,
        items,
        g: { ...g },
        tlm: tlm.slice(),
        n: this.runs.length,
        mc: mc.find((m) => m?.at),
        after,
      };
      this.runs.push(run);
      after = run;
    };
    ct.ops.forEach((o, idx) => {
      const a = o.a,
        v = (k) => a[k]?.v;
      o.idx = idx;
      switch (o.op) {
        case 'q':
          st.push({ ...g });
          ct.depth++;
          break;
        case 'Q':
          if (st.length) g = st.pop();
          ct.depth--;
          ct.min = Math.min(ct.min, ct.depth);
          break;
        case 'cm':
          if (a.length >= 6)
            g.ctm = mul(
              a.slice(-6).map((x) => x.v),
              g.ctm,
            );
          break;
        case 'BT':
          tlm = [1, 0, 0, 1, 0, 0];
          after = null;
          break;
        case 'Tf':
          g.font = fonts?.get(N(v(0) || ''));
          g.fname = v(0);
          g.size = v(1);
          break;
        case 'Tc':
          g.tc = v(0);
          break;
        case 'Tw':
          g.tw = v(0);
          break;
        case 'Tz':
          g.tz = v(0) / 100;
          break;
        case 'TL':
          g.tl = v(0);
          break;
        case 'Ts':
          g.ts = v(0);
          break;
        case 'Tr':
          g.tr = v(0);
          break;
        case 'Td':
          nl(v(0), v(1));
          break;
        case 'TD':
          g.tl = -v(1);
          nl(v(0), v(1));
          break;
        case 'Tm':
          if (a.length >= 6) {
            tlm = a.slice(-6).map((x) => x.v);
            after = null;
          }
          break;
        case 'T*':
          nl(0, -g.tl);
          break;
        case 'Tj':
          if (a[0]?.t === 's') show(o, [a[0].v]);
          break;
        case 'TJ':
          if (a[0]?.t === 'a')
            show(
              o,
              a[0].v.map((x) => x.v),
            );
          break;
        case "'":
          nl(0, -g.tl);
          if (a[0]?.t === 's') show(o, [a[0].v]);
          break;
        case '"':
          g.tw = v(0);
          g.tc = v(1);
          nl(0, -g.tl);
          if (a[2]?.t === 's') show(o, [a[2].v]);
          break;
        case 'g':
        case 'rg':
        case 'k':
          g.fill = lat(ct.u.subarray(o.s, o.e));
          break;
        case 'cs':
          g.cs = lat(ct.u.subarray(o.s, o.e));
          g.fill = g.cs;
          break;
        case 'sc':
        case 'scn':
          g.fill = (g.cs ? g.cs + ' ' : '') + lat(ct.u.subarray(o.s, o.e));
          break;
        case 'BMC':
          mc.push(null);
          break;
        case 'BDC':
          mc.push({ o, at: /\/ActualText/.test(lat(ct.u.subarray(o.s, Math.min(o.e, o.s + 4000)))) });
          break;
        case 'EMC':
          mc.pop();
          break;
        case 'BI':
          this.images.push({ ct, o, ctm: g.ctm.slice(), inline: true });
          break;
        case 'Do': {
          const ref = xo?.get(N(v(0) || '')),
            s = lk(ctx, ref);
          if (!s?.dict) break;
          const sub = s.dict.get(N('Subtype'));
          if (sub === N('Image')) this.images.push({ ct, o, ctm: g.ctm.slice(), ref });
          else if (sub === N('Form') && depth < 6) {
            const mx = lk(ctx, s.dict.get(N('Matrix'))),
              m = mx ? mx.asArray().map((x) => lk(ctx, x).asNumber()) : [1, 0, 0, 1, 0, 0];
            this.interpret(
              {
                ref,
                stream: s,
                u: streamBytes(s),
                res: lk(ctx, s.dict.get(N('Resources'))) || ct.res,
                base: mul(m, g.ctm),
              },
              depth + 1,
            );
          }
          break;
        }
      }
    });
  }
  align(pj, OPS, getFont) {
    const shows = [];
    let s = { font: null, color: '#000000' };
    const st = [];
    for (let i = 0; i < pj.fnArray.length; i++) {
      const fn = pj.fnArray[i],
        a = pj.argsArray[i];
      if (fn === OPS.save || fn === OPS.paintFormXObjectBegin || fn === OPS.beginGroup) st.push({ ...s });
      else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd || fn === OPS.endGroup) s = st.pop() || s;
      else if (fn === OPS.setFont) s.font = a[0];
      else if (fn === OPS.setFillRGBColor)
        s.color =
          typeof a[0] === 'string'
            ? a[0]
            : '#' +
              [...a]
                .slice(0, 3)
                .map((x) => Math.round(x).toString(16).padStart(2, '0'))
                .join('');
      else if (fn === OPS.setFillColorN) s.color = '#000000';
      else if (fn === OPS.showText)
        shows.push({ font: s.font, color: s.color, gl: a[0].filter((x) => x && typeof x === 'object') });
    }
    let k = 0;
    for (const r of this.runs) {
      const bytes = r.items.reduce((n, x) => n + (typeof x === 'number' ? 0 : x.length), 0);
      let hit = null;
      for (let j = k; j < Math.min(shows.length, k + 40); j++) {
        const q = shows[j].gl.length;
        if (q === bytes || (q && q * 2 === bytes)) {
          hit = shows[j];
          k = j + 1;
          break;
        }
      }
      if (!hit) {
        r.lock = bytes > 0;
        continue;
      }
      const gs = r.g,
        font = hit.font && getFont(hit.font),
        key = gs.font instanceof PDFRef ? gs.font.tag : 'inline:' + gs.fname;
      if (!font || font.vertical) {
        r.lock = true;
        continue;
      }
      let fi = this.ed.fonts.get(key);
      if (!fi) this.ed.fonts.set(key, (fi = new PdfFontInfo(gs.font, lk(this.ctx, gs.font))));
      fi.learn(font);
      r.font = fi;
      r.color = hit.color;
      const step = hit.gl.length === bytes ? 1 : 2,
        W = fi.fm[0] * 1000;
      let gi = 0;
      r.glyphs = [];
      r.items.forEach((it, ii) => {
        if (typeof it === 'number') return;
        for (let p = 0; p < it.length; p += step) {
          const q = hit.gl[gi++],
            b = it.subarray(p, p + step),
            w = q.width * W;
          let u = q.unicode;
          if (u === '\u00a0') u = ' ';
          r.glyphs.push({ ii, b, w, u, sp: step === 1 && b[0] === 32 });
          fi.see(u, b, w);
        }
      });
    }

    for (const r of this.runs) {
      const g = r.g,
        base = r.after?.endX ?? 0;
      if (r.after?.lock) r.lock = true;
      let x = base;
      const k = (g.size * g.tz) / 1000;
      if (r.glyphs) {
        let gi = 0;
        r.items.forEach((it, ii) => {
          if (typeof it === 'number') x -= it * k;
          else
            while (gi < r.glyphs.length && r.glyphs[gi].ii === ii) {
              const q = r.glyphs[gi++];
              q.x = x;
              q.adv = q.w * k + (g.tc + (q.sp ? g.tw : 0)) * g.tz;
              x += q.adv;
            }
        });
      }
      r.endX = x;
      r.M = mul(r.tlm, g.ctm);
      const M = r.M,
        ys = Math.hypot(M[2], M[3]) || 1;
      r.usize = Math.abs(g.size) * ys;
      const sg = g.size < 0 ? -1 : 1;
      r.lin = [((M[0] * g.tz) / ys) * sg, ((M[1] * g.tz) / ys) * sg, (M[2] / ys) * sg, (M[3] / ys) * sg];
      r.hx = Math.hypot(r.lin[0], r.lin[1]) || 1;
      r.ang = Math.atan2(r.lin[1], r.lin[0]);
    }
  }
  styleOf(r) {
    if (r.style) return r.style;
    const tc = r.g.tc * Math.hypot(r.M[0], r.M[1]) * r.g.tz;
    const key = [
      r.g.fname,
      r.font.name,
      r.usize.toFixed(2),
      r.color,
      r.g.fill,
      tc.toFixed(3),
      r.g.tr,
      r.ct.ref?.tag || (r.ct.page ? 'p' : ''),
      ...r.lin.map((x) => x.toFixed(3)),
    ].join('|');
    const pool = (this.styles ||= new Map());
    if (!pool.has(key))
      pool.set(key, {
        font: r.font,
        size: r.usize,
        lin: r.lin,
        hx: r.hx,
        color: r.color,
        raw: r.g.fill,
        tc,
        tr: r.g.tr,
        ref: r.g.font,
        fname: r.g.fname,
        ct: r.ct,
        rise: 0,
      });
    return (r.style = pool.get(key));
  }
  buildLines() {
    const segs = [];
    for (const r of this.runs) {
      if (r.lock || !r.glyphs) {
        if (r.lock) this.locked++;
        continue;
      }
      if (!this.all && (r.g.tr === 3 || r.g.tr === 7)) {
        this.invisible = (this.invisible || 0) + 1;
        continue;
      }
      const st = this.styleOf(r),
        u = [Math.cos(r.ang), Math.sin(r.ang)],
        rs = r.g.ts;
      r.glyphs.forEach((q, i) => {
        const [px, py] = apply(r.M, q.x, rs);
        const k = Math.hypot(r.M[0], r.M[1]);
        q.r = r;
        q.al = px * u[0] + py * u[1];
        q.pe = -px * u[1] + py * u[0];
        q.uw = ((q.w * r.g.size * r.g.tz) / 1000) * k;
        q.st = st;
        q.i = i;
        if (r.g.size * r.g.tz < 0) {
          q.al += q.uw;
          q.uw = -q.uw;
        }
      });

      let cur = [];
      const fl = () => {
        if (cur.length)
          segs.push({
            gl: cur,
            ang: r.ang,
            size: r.usize,
            pe: cur[0].pe,
            x0: cur[0].al,
            x1: cur.at(-1).al + cur.at(-1).uw,
          });
        cur = [];
      };
      for (const q of r.glyphs) {
        const p = cur.at(-1);
        if (p && (q.al - (p.al + p.uw) > r.usize * 1.6 || q.al < p.al - r.usize)) fl();
        cur.push(q);
      }
      fl();
    }
    segs.sort((a, b) => a.x0 - b.x0);
    const lines = [],
      idx = new Map();
    for (const s of segs) {
      const ka = Math.round(s.ang * 100),
        kp = Math.round(s.pe / 4);
      let best = null;
      for (let d = -2; d <= 2; d++)
        for (const l of idx.get(ka + ':' + (kp + d)) || []) {
          const mx = Math.max(l.size, s.size),
            gap = s.x0 - l.x1;
          if (
            Math.abs(l.pe - s.pe) < mx * (Math.abs(l.size - s.size) > mx * 0.2 ? 0.5 : 0.15) &&
            gap < mx * 1.1 &&
            gap > -mx * 0.6 &&
            (!best || gap < s.x0 - best.x1)
          )
            best = l;
          else if (Math.abs(l.pe - s.pe) < mx * 0.12 && gap <= -mx * 0.6) {
            const t = s.gl.map((q) => q.u).join('');
            const near = l.gl
              .filter((q) => q.al > s.x0 - mx * 0.2 && q.al < s.x1 + mx * 0.2)
              .map((q) => q.u)
              .join('');
            if (t.trim() && near.includes(t)) {
              (l.dups ||= []).push(...s.gl);
              best = 'dup';
              break;
            }
          }
        }
      if (best === 'dup') continue;
      if (best) {
        best.gl.push(...s.gl);
        best.x1 = Math.max(best.x1, s.x1);
        if (s.size > best.size * 1.15) {
          best.size = s.size;
          best.pe = s.pe;
        }
      } else {
        const l = { ...s, gl: [...s.gl] };
        lines.push(l);
        const k = ka + ':' + kp;
        (idx.get(k) || idx.set(k, []).get(k)).push(l);
      }
    }
    this.lines = lines
      .map((l) => {
        const ch = [];
        let p = null;
        for (const q of l.gl) {
          if (p) {
            const gap = q.al - (p.al + p.uw);
            if (gap > l.size * 0.16 && p.u !== ' ' && q.u !== ' ')
              ch.push({ c: ' ', st: p.st, x: p.al + p.uw, w: gap, virt: true });
          }
          ch.push({ c: q.u, st: q.st, x: q.al, w: q.uw, q, dy: q.pe - l.pe });
          p = q;
        }
        while (ch.length && ch[0].c.trim() === '') (l.trim ||= []).push(ch.shift());
        while (ch.length && ch.at(-1).c.trim() === '') (l.trim ||= []).push(ch.pop());
        if (!ch.length) return null;
        const by = new Map();
        for (const c of ch) by.set(c.st, (by.get(c.st) || 0) + c.c.length);
        const main = [...by].sort((a, b) => b[1] - a[1])[0][0];
        return {
          ...l,
          ch,
          main,
          x0: ch[0].x,
          x1: ch.at(-1).x + ch.at(-1).w,
          text: ch.map((c) => c.c).join(''),
        };
      })
      .filter(Boolean);
  }
  buildBlocks() {
    const ls = [...this.lines].sort((a, b) => b.pe - a.pe || a.x0 - b.x0),
      blocks = [];
    const spaceW = (l) => l.size * 0.25;
    for (const l of ls) {
      let best = null;
      for (const b of blocks) {
        const p = b.lines.at(-1);
        if (Math.abs(p.ang - l.ang) > 0.01 || p === l) continue;
        const d = p.pe - l.pe,
          sz = p.size;
        if (Math.abs(p.size - l.size) > sz * 0.08 || d < sz * 0.7 || d > sz * 2.1) continue;
        if (b.lead && Math.abs(d - b.lead) > sz * 0.15) continue;
        if (
          p.main.font !== l.main.font &&
          (p.main.font.bold !== l.main.font.bold || p.main.font.family !== l.main.font.family)
        )
          continue;
        const ov = Math.min(p.x1, l.x1) - Math.max(p.x0, l.x0);
        if (ov < 0) continue;
        const left = Math.abs(b.x0 - l.x0) < sz * 2.6,
          cen = Math.abs((p.x0 + p.x1 - l.x0 - l.x1) / 2) < sz * 0.3,
          right = Math.abs(p.x1 - l.x1) < sz * 0.2;
        if (!left && !cen && !right) continue;
        if (/^\s*([•▪●◦‣-]|\d+[.)])\s/.test(l.text) && !b.list) {
          if (b.lines.length > 1 || !/^\s*([•▪●◦‣-]|\d+[.)])\s/.test(p.text)) continue;
        }
        if (!best || d < best.d) best = { b, d };
      }
      if (best) {
        const b = best.b;
        b.lines.push(l);
        b.lead = b.lead || best.d;
        b.x0 = Math.min(b.x0, l.x0);
        b.x1 = Math.max(b.x1, l.x1);
      } else blocks.push({ lines: [l], x0: l.x0, x1: l.x1, ang: l.ang });
    }
    const box = this.page.getCropBox();
    let id = 0;
    for (const b of blocks) {
      const L0 = b.lines,
        n = L0.length,
        sz = L0[0].size;
      b.id = id++;
      b.size = sz;
      b.pm = this;
      b.main = L0[0].main;
      b.lead ||= sz * 1.2;
      const dl = L0.map((l) => Math.abs(l.x0 - b.x0) < sz * 0.15),
        dr = L0.map((l) => Math.abs(l.x1 - b.x1) < sz * 0.15);
      const dc = L0.every((l) => Math.abs((l.x0 + l.x1) / 2 - (b.x0 + b.x1) / 2) < sz * 0.25);
      const horizontal = Math.abs(b.ang) < 0.01,
        mid = box.x + box.width / 2;
      if (n > 1) {
        if (dc && !dl.every(Boolean)) b.align = 'center';
        else if (dr.every(Boolean) && !dl.slice(1).every(Boolean)) b.align = 'right';
        else b.align = n > 2 && dr.filter(Boolean).length >= Math.max(2, (n - 1) * 0.7) ? 'justify' : 'left';
      } else
        b.align =
          horizontal && Math.abs((b.x0 + b.x1) / 2 - mid) < 2 && b.x0 - box.x > box.width * 0.18
            ? 'center'
            : 'left';
      b.indent =
        n > 1 && b.align !== 'center' && b.align !== 'right'
          ? L0[0].x0 - Math.min(...L0.slice(1).map((l) => l.x0))
          : 0;
      if (Math.abs(b.indent) < sz * 0.3) b.indent = 0;
      b.left =
        b.align === 'left' || b.align === 'justify'
          ? Math.min(...L0.slice(n > 1 ? 1 : 0).map((l) => l.x0))
          : b.x0;
      if (b.indent < 0) b.left = Math.min(...L0.slice(1).map((l) => l.x0));
      if (n > 1) b.width = b.x1 - b.left;
      else if (!horizontal) b.width = Infinity;
      else {
        let lim = box.x + box.width - Math.min(Math.max(b.x0 - box.x, 18), 72);
        for (const l of this.lines)
          if (l !== L0[0] && Math.abs(l.ang) < 0.01 && l.x0 > b.x1 && Math.abs(l.pe - L0[0].pe) < sz * 0.8)
            lim = Math.min(lim, l.x0 - sz * 0.4);
        b.width =
          b.align === 'center'
            ? 2 * Math.min(mid - box.x - 18, box.width)
            : Math.max(b.x1 - b.x0, lim - b.x0);
        if (b.align === 'center') b.cx = mid;
      }
      b.cx ??= (b.x0 + b.x1) / 2;
      b.right = b.x1;

      L0.forEach((l, i) => {
        const nx = L0[i + 1];
        if (!nx) return;
        const w1 = firstWord(nx);
        l.soft =
          b.align === 'center' || l.text.split(' ').length < 4
            ? false
            : l.x1 + spaceW(l) + w1 > b.x1 - sz * 0.1;
      });
      b.text = L0.map((l) => l.text).join('\n');
    }
    this.blocks = blocks;
  }

  chars(b) {
    const out = [];
    b.lines.forEach((l, i) => {
      if (i) {
        const p = b.lines[i - 1],
          hy = p.soft && /[a-zà-ú]-$/.test(p.text) && /^[a-zà-ú]/.test(l.text);
        if (!hy) out.push({ c: p.soft ? ' ' : '\n', st: p.ch.at(-1).st });
      }
      for (const c of l.ch) for (const k of c.c) out.push({ c: k, st: c.st });
    });
    return out;
  }

  glyph(st, ch) {
    const F = st.font;
    let g = F.get(ch);
    if (g) return { font: F, ...g };
    if (ch === '\t') return { font: F, skip: true, w: 2000 };
    if (/\s/.test(ch)) return { font: F, skip: true, w: 260 };
    for (const alt of this.ed.fallbacks(F)) {
      alt.attach(this.doc);
      g = alt.get(ch);
      if (g) return { font: alt, ...g };
    }
    return null;
  }
  shape(chars) {
    const out = [];
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      let hit = null;
      if (c.st.font.kind === 'pdf')
        for (const lg of LIG)
          if (
            c.c === lg[0] &&
            lg.length <= chars.length - i &&
            [...lg].every((x, k) => chars[i + k].c === x && chars[i + k].st === c.st)
          ) {
            const g =
              c.st.font.get(lg) || c.st.font.get({ ffi: 'ﬃ', ffl: 'ﬄ', fi: 'ﬁ', fl: 'ﬂ', ff: 'ﬀ' }[lg]);
            if (g) {
              hit = { font: c.st.font, ...g, c: lg };
              i += lg.length - 1;
            }
            break;
          }
      hit ||= this.glyph(c.st, c.c);
      if (!hit) {
        this.ed.missing.add(c.c);
        continue;
      }
      out.push({
        ...hit,
        c: hit.c || c.c,
        st: c.st,
        uw: (hit.w * c.st.size * c.st.hx) / 1000 + (c.st.tc || 0),
        dy: c.st.rise || 0,
      });
    }
    return out;
  }
  layout(b, chars, o = {}) {
    const align = o.align || b.align,
      width = o.width || b.width,
      lead = o.lead || b.lead,
      paras = [[]];
    for (const c of chars) c.c === '\n' ? paras.push([]) : paras.at(-1).push(c);
    const rows = [];
    paras.forEach((p, pi) => {
      const gl = this.shape(p);
      let row = [],
        w = 0,
        first = true;
      const avail = () => width - (first && pi === 0 && b.indent ? b.indent : 0) + b.size * 0.12;
      const push = (last) => {
        while (row.length && row.at(-1).c === ' ') row.pop();
        rows.push({ gl: row, first: first && pi === 0, last });
        row = [];
        w = 0;
        first = false;
      };
      let word = [],
        ww = 0;
      const put = () => {
        if (row.length && w + ww > avail()) push(false);
        for (const g of word) {
          if (row.length && w + g.uw > avail() && ww > avail()) push(false);
          row.push(g);
          w += g.uw;
        }
        word = [];
        ww = 0;
      };
      for (const g of gl) {
        if (g.c === ' ') {
          put();
          row.push(g);
          w += g.uw;
        } else {
          word.push(g);
          ww += g.uw;
          if (g.c === '-') put();
        }
      }
      put();
      push(true);
    });
    const top = b.lines[0].pe + (o.dy || 0),
      dx = o.dx || 0;
    return rows
      .map((r, i) => {
        let w = r.gl.reduce((s, g) => s + g.uw, 0),
          extra = 0;
        const ind = r.first ? b.indent : 0;
        let x = b.left + ind + dx;
        if (b.lines.length === 1 && align === 'left') x = b.x0 + dx;
        if (align === 'center') x = b.cx - w / 2 + dx;
        else if (align === 'right') x = b.right - w + dx;
        else if (align === 'justify' && !r.last) {
          const sp = r.gl.filter((g) => g.c === ' ').length,
            sob = b.left + width - x + dx - w;
          if (sp && sob < width * 0.35) extra = sob / sp;
        }
        let cx = x;
        const gl = r.gl.map((g) => {
          const q = { ...g, x: cx };
          cx += g.uw + (g.c === ' ' ? extra : 0);
          return q;
        });
        const old = b.lines[i];
        return {
          gl,
          pe: old && !o.lead ? old.pe + (o.dy || 0) : i && !o.lead ? null : top - i * lead,
          text: r.gl.map((g) => g.c).join(''),
        };
      })
      .map((r, i, all) => {
        if (r.pe == null) r.pe = all[i - 1].pe - lead;
        return r;
      });
  }

  emit(run, row, ang) {
    const u = [Math.cos(ang), Math.sin(ang)],
      ic = inv(run.g.ctm);
    let out = '',
      cur = null,
      buf = '',
      st,
      x;
    const close = () => {
      if (buf) out += `[${buf}]TJ\n`;
      buf = '';
    };
    for (const g of row.gl) {
      const s = g.st,
        lin = s.lin,
        k = s.size * s.hx;
      if (g.skip || !g.b) continue;
      const nx = g.x,
        key = g.font;
      if (cur !== key || st !== s || (g.dy || 0) !== cur.dyy) {
        close();
        const ox = nx * u[0] - (row.pe + (g.dy || 0)) * u[1],
          oy = nx * u[1] + (row.pe + (g.dy || 0)) * u[0];
        const M = mul([lin[0], lin[1], lin[2], lin[3], ox, oy], ic);
        const fn =
          g.font === s.font && s.ct === run.ct && s.fname && s.font.kind === 'pdf'
            ? s.fname
            : resAdd(
                this.ctx,
                run.ct.res,
                'Font',
                'PDM',
                g.font.kind === 'pdf' ? g.font.ref : g.font.attach(this.doc),
              );
        const raw = s.raw && s.ct === run.ct ? s.raw : rgb(s.color);
        out += `${raw} /${fn} ${f(s.size)} Tf 0 Tc 0 Tw 100 Tz 0 Ts ${s.tr === 1 || s.tr === 2 ? s.tr : 0} Tr ${M.map(f).join(' ')} Tm\n`;
        cur = key;
        cur.dyy = g.dy || 0;
        st = s;
        x = nx;
      }
      const gap = nx - x;
      if (Math.abs(gap) > 0.004) buf += f((-gap * 1000) / k) + ' ';
      if (g.font.kind === 'sys') g.font.use(g.g, g.u);
      buf += `<${hex(g.b)}>`;
      x = nx + (g.w * k) / 1000;
    }
    close();
    return out;
  }
  rewrite(edits) {
    const per = new Map();
    const add = (ct, o, s) => (per.get(ct) || per.set(ct, new Map()).get(ct)).set(o, s);
    for (const [r, e] of edits.runs || []) {
      const g = r.g,
        k = (g.size * g.tz) / 1000 || 1e-9;
      let s = '';
      if (r.o.op === '"') s += `${f(g.tw)} Tw ${f(g.tc)} Tc T* `;
      else if (r.o.op === "'") s += 'T* ';
      let gi = 0,
        t = '',
        hole = 0;
      const jump = () => {
        if (Math.abs(hole) > 1e-6) t += f(hole) + ' ';
        hole = 0;
      };
      r.items.forEach((it, ii) => {
        if (typeof it === 'number') {
          hole += it;
          return;
        }
        let h = '';
        while (gi < r.glyphs.length && r.glyphs[gi].ii === ii) {
          const q = r.glyphs[gi];
          if (e.kill.has(gi)) {
            if (h) t += `<${h}>`;
            h = '';
            hole -= q.adv / k;
          } else {
            if (hole) jump();
            h += hex(q.b);
          }
          gi++;
        }
        if (h) t += `<${h}>`;
      });
      jump();
      s += `[${t}]TJ`;
      if (e.emit.length) {
        s +=
          '\n' +
          e.emit.join('') +
          `${g.fill} /${g.fname} ${f(g.size)} Tf ${f(g.tc)} Tc ${f(g.tw)} Tw ${f(g.tz * 100)} Tz ${f(g.ts)} Ts ${g.tr} Tr ${r.tlm.map(f).join(' ')} Tm`;
        if (Math.abs(r.endX) > 1e-6) s += ` [${f(-r.endX / k)}]TJ`;
      }
      add(r.ct, r.o, s);
      if (r.mc?.at) add(r.ct, r.mc.o, '/Span BMC');
    }
    for (const [ct, m] of edits.ops || []) for (const [o, s] of m) add(ct, o, s);
    const undo = [];
    for (const [ct, m] of per) {
      const parts = [];
      let p = 0;
      for (const o of [...m.keys()].sort((a, b) => a.s - b.s)) {
        parts.push(ct.u.subarray(p, o.s), enc.encode(m.get(o) + '\n'));
        p = o.e;
      }
      parts.push(ct.u.subarray(p));
      const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
      let q = 0;
      for (const x of parts) {
        out.set(x, q);
        q += x.length;
      }
      undo.push(this.write(ct, out));
    }
    return joinUndo(undo);
  }
  write(ct, bytes) {
    const page = this.page,
      ctx = this.ctx;
    if (ct.page) {
      const before = page.node.get(N('Contents'));
      setPageBytes(page, bytes);
      const after = page.node.get(N('Contents'));
      return {
        undo: () => page.node.set(N('Contents'), before),
        redo: () => page.node.set(N('Contents'), after),
      };
    }
    const d = {};
    const nd = ctx.obj(d);
    for (const [k, v] of ct.stream.dict.entries())
      if (!['/Filter', '/DecodeParms', '/Length'].includes(k.asString())) nd.set(k, v);
    const st = ctx.flateStream(bytes);
    for (const [k, v] of nd.entries()) st.dict.set(k, v);
    ctx.assign(ct.ref, st);
    const old = ct.stream;
    return { undo: () => ctx.assign(ct.ref, old), redo: () => ctx.assign(ct.ref, st) };
  }
  append(str) {
    const u = pageBytes(this.page),
      s0 = lat(u.subarray(0, 6));
    let head = '',
      tail = '';
    if (s0 !== 'q %PDM') {
      let d = 0,
        mn = 0;
      for (const o of tokenize(u)) {
        if (o.op === 'q') d++;
        else if (o.op === 'Q') {
          d--;
          mn = Math.min(mn, d);
        }
      }
      head = 'q %PDM\n' + 'q\n'.repeat(-mn);
      tail = '\n' + 'Q\n'.repeat(d - mn + 1);
    }
    const a = enc.encode(head),
      b = enc.encode(tail + 'q\n' + str + '\nQ\n'),
      out = new Uint8Array(a.length + u.length + b.length);
    out.set(a);
    out.set(u, a.length);
    out.set(b, a.length + u.length);
    return this.write({ page: true }, out);
  }
  killMap(lines) {
    const runs = new Map(),
      k = (q) => {
        const e = runs.get(q.r) || runs.set(q.r, { kill: new Set(), emit: [] }).get(q.r);
        e.kill.add(q.i);
      };
    for (const l of lines) {
      l.ch.forEach((c) => c.q && k(c.q));
      l.dups?.forEach(k);
      l.trim?.forEach((c) => c.q && k(c.q));
    }
    return runs;
  }

  editBlock(b, chars, o = {}) {
    const rows = this.layout(b, chars, o),
      n = Math.max(rows.length, b.lines.length),
      same = (r, l) =>
        r && l && !o.force && r.text === l.text && Math.abs(r.pe - l.pe) < 0.01 && sameStyle(r.gl, l.ch);
    const dead = [],
      fresh = [];
    for (let i = 0; i < n; i++) {
      if (same(rows[i], b.lines[i])) continue;
      if (b.lines[i]) dead.push(b.lines[i]);
      if (rows[i]?.gl.length) fresh.push(rows[i]);
    }
    if (!dead.length && !fresh.length) return null;
    const runs = this.killMap(dead.length ? dead : [b.lines.at(-1)]);
    if (!dead.length) for (const e of runs.values()) e.kill.clear();
    const anchor = [...runs.keys()].sort((a, c) => a.n - c.n)[0];
    for (const r of fresh) runs.get(anchor).emit.push(this.emit(anchor, r, b.ang));
    if (o.push && rows.length)
      for (const [k, dy] of this.below(b, rows.at(-1).pe)) this.shift(k, 0, dy, runs);
    return this.rewrite({ runs });
  }
  moveBlock(b, dx, dy) {
    const c = Math.cos(b.ang),
      s = Math.sin(b.ang),
      al = dx * c + dy * s,
      pe = -dx * s + dy * c;
    return this.rewrite({ runs: this.shift(b, al, pe) });
  }
  below(b, end) {
    const out = [],
      span = (k) => [Math.min(...k.lines.map((l) => l.x0)), Math.max(...k.lines.map((l) => l.x1))],
      [x0, x1] = span(b);
    const list = this.blocks
      .filter(
        (k) =>
          k !== b &&
          Math.abs(k.ang - b.ang) < 0.01 &&
          k.lines[0].pe < b.lines.at(-1).pe &&
          span(k)[0] < x1 &&
          span(k)[1] > x0,
      )
      .sort((p, q) => q.lines[0].pe - p.lines[0].pe);
    let floor = end - b.size * 0.3,
      was = b.lines.at(-1).pe;
    for (const k of list) {
      const top = k.lines[0].pe,
        gap = Math.min(was - top - k.size, k.size * 0.8),
        need = floor - Math.max(gap, k.size * 0.15) - k.size * 0.9;
      if (top <= need) break;
      const dy = need - top;
      out.push([k, dy]);
      was = k.lines.at(-1).pe;
      floor = was + dy - k.size * 0.3;
    }
    return out;
  }
  shift(b, al, pe, into) {
    const runs = this.killMap(b.lines),
      anchor = [...runs.keys()].sort((a, d) => a.n - d.n)[0];
    for (const l of b.lines)
      runs.get(anchor).emit.push(
        this.emit(
          anchor,
          {
            pe: l.pe + pe,
            gl: l.ch
              .filter((c) => c.q)
              .map((c) => ({ font: c.st.font, b: c.q.b, w: c.q.w, st: c.st, x: c.x + al, dy: c.dy })),
          },
          b.ang,
        ),
      );
    if (into)
      for (const [r, e] of runs) {
        const t = into.get(r);
        if (t) {
          e.kill.forEach((i) => t.kill.add(i));
          t.emit.push(...e.emit);
        } else into.set(r, e);
      }
    return runs;
  }
  removeBlock(b) {
    return this.rewrite({ runs: this.killMap(b.lines) });
  }
  addText(b, chars) {
    const ct = { res: pageResources(this.page) },
      run = { g: { ctm: [1, 0, 0, 1, 0, 0] }, ct };
    const rows = this.layout(b, chars).filter((r) => r.gl.length);
    if (!rows.length) return null;
    return this.append('BT\n' + rows.map((r) => this.emit(run, r, b.ang)).join('') + 'ET');
  }

  imageOp(im, m, name) {
    const map = new Map([
      [
        im.o,
        m
          ? `q ${mul(m, inv(im.ctm)).map(f).join(' ')} cm ${name ? `/${name} Do` : lat(im.ct.u.subarray(im.o.s, im.o.e))} Q`
          : '',
      ],
    ]);
    if (m && im.inline && !name) {
      const pre = enc.encode(`q ${mul(m, inv(im.ctm)).map(f).join(' ')} cm `),
        u = im.ct.u,
        out = new Uint8Array(u.length + pre.length + 3);
      out.set(u.subarray(0, im.o.s));
      out.set(pre, im.o.s);
      out.set(u.subarray(im.o.s, im.o.e), im.o.s + pre.length);
      out.set([32, 81, 10], im.o.e + pre.length);
      out.set(u.subarray(im.o.e), im.o.e + pre.length + 3);
      return this.write(im.ct, out);
    }
    return this.rewrite({ ops: new Map([[im.ct, map]]) });
  }
  addXObject(res, ref) {
    return resAdd(this.ctx, res, 'XObject', 'PDMi', ref);
  }
}
const firstWord = (l) => {
  let w = 0;
  for (const c of l.ch) {
    if (c.c === ' ') break;
    w += c.w;
  }
  return w;
};
const sameStyle = (gl, ch) => {
  const a = gl.filter((g) => g.c !== ' '),
    b = ch.filter((c) => c.c !== ' ');
  return a.length === b.length && a.every((g, i) => g.st === b[i].st);
};
export const rgb = (c) => {
  const m = /^#?(..)(..)(..)/.exec(c || '#000000');
  return (
    m
      .slice(1)
      .map((h) => f(parseInt(h, 16) / 255))
      .join(' ') + ' rg'
  );
};
export const joinUndo = (list) => {
  const l = list.filter(Boolean);
  return l.length
    ? { undo: () => [...l].reverse().forEach((x) => x.undo()), redo: () => l.forEach((x) => x.redo()) }
    : null;
};

export class Engine {
  constructor(doc) {
    this.doc = doc;
    this.fonts = new Map();
    this.sys = [];
    this.missing = new Set();
    this.std = new Map();
  }
  addSys(sf, meta) {
    const s = new SysFont(sf, meta);
    this.sys.push(s);
    return s;
  }
  fallbacks(F) {
    const out = this.sys.filter(
      (s) => s.for === F.name || (s.family === F.family && s.bold === F.bold && s.italic === F.italic),
    );
    const k = [
        F.serif || /times|serif|roman|georgia|garamond|cambria|cmr|book/i.test(F.family || ''),
        F.mono || /cour|mono|consol/i.test(F.family || ''),
        !!F.bold,
        !!F.italic,
      ],
      id = k.join();
    let s = this.std.get(id);
    if (!s) this.std.set(id, (s = new StdFont(...k)));
    return [...out, s, ...this.sys.filter((x) => x.any)];
  }
  needs(F, text) {
    return [...new Set(text)].filter((c) => !/\s/.test(c) && !F.get(c));
  }
  flush() {
    for (const s of this.sys) s.flush();
  }
  async mini(page) {
    this.flush();
    return miniPdf(this.doc, page);
  }
}
