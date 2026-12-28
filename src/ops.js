import * as L from '../vendor/pdf-lib.js';
import { ask } from './util.js';
import { openPdf, pdfjs, renderPage, toBlob } from './pdfjs.js';
import { inv, gc, f } from './engine.js';

export { L };
const { PDFName, PDFArray, PDFDict, PDFRawStream, PDFRef, PDFHexString, PDFString, PDFDocument, degrees } = L;
export const N = (s) => PDFName.of(s);
export const MM = 72 / 25.4;
export const SIZES = {
  a4: [595.28, 841.89],
  a5: [419.53, 595.28],
  a3: [841.89, 1190.55],
  carta: [612, 792],
  oficio: [612, 1008],
};
const pass = new WeakMap();

export async function read(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder('latin1').decode(bytes.subarray(0, 1100)).includes('%PDF'))
    throw new Error(`${file.name} não é um PDF`);
  return bytes;
}
export async function js(file) {
  return openPdf(await read(file), {
    onPassword: async (wrong) => {
      const p = await ask(
        file.name,
        wrong ? 'Senha errada. Tente de novo' : 'Este PDF tem senha',
        '',
        'password',
      );
      if (p != null) pass.set(file, p);
      return p;
    },
    ...(pass.has(file) ? { password: pass.get(file) } : {}),
  });
}
export const openBytes = (bytes, password) => openPdf(bytes, password ? { password } : {});
export async function load(file) {
  const bytes = await read(file),
    o = { updateMetadata: false };
  try {
    return await PDFDocument.load(bytes, o);
  } catch (e) {
    if (!/encrypt/i.test(e.message)) throw e;
  }
  if (!pass.has(file)) {
    const d = await js(file);
    if (!pass.has(file)) pass.set(file, '');
    d.loadingTask.destroy();
  }
  return PDFDocument.load(bytes, { ...o, password: pass.get(file) });
}
export const save = (doc, o = {}) => doc.save({ updateFieldAppearances: false, ...o });

export function range(text, n, empty = true) {
  const t = String(text || '')
    .trim()
    .toLowerCase();
  if (!t) return empty ? [...Array(n).keys()] : [];
  const out = [];
  for (const part of t
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (/^(í|i)mpar(es)?$/.test(part)) {
      for (let i = 0; i < n; i += 2) out.push(i);
      continue;
    }
    if (/^par(es)?$/.test(part)) {
      for (let i = 1; i < n; i += 2) out.push(i);
      continue;
    }
    const m = /^(\d*)\s*(-?)\s*(\d*)$/.exec(part);
    if (!m || (!m[1] && !m[3])) throw new Error(`Não entendi "${part}". Exemplo: 1-3, 5, 8-`);
    const a = +(m[1] || 1),
      b = m[2] ? +(m[3] || n) : a,
      step = a <= b ? 1 : -1;
    if (a > n || a < 1 || b < 1) throw new Error(`O arquivo tem ${n} páginas`);
    for (let i = a; step > 0 ? i <= Math.min(b, n) : i >= b; i += step) out.push(i - 1);
  }
  return out;
}

export function visual(page) {
  const b = page.getCropBox(),
    r = ((page.getRotation().angle % 360) + 360) % 360,
    x1 = b.x + b.width,
    y1 = b.y + b.height;
  if (r === 90) return { w: b.height, h: b.width, m: [0, 1, -1, 0, x1, b.y], r };
  if (r === 180) return { w: b.width, h: b.height, m: [-1, 0, 0, -1, x1, y1], r };
  if (r === 270) return { w: b.height, h: b.width, m: [0, -1, 1, 0, b.x, y1], r };
  return { w: b.width, h: b.height, m: [1, 0, 0, 1, b.x, b.y], r };
}
export function stamp(page, draw, under) {
  const v = visual(page);
  page.contentStream = undefined;
  page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(...v.m));
  draw(v.w, v.h);
  page.pushOperators(L.popGraphicsState());
  page.contentStream = undefined;
  if (under) {
    const c = page.node.Contents();
    if (c instanceof PDFArray) {
      const last = c.get(c.size() - 1);
      c.remove(c.size() - 1);
      c.insert(0, last);
    }
  }
}
export function latin(font, text) {
  const set = new Set(font.getCharacterSet());
  return [...String(text).normalize('NFC')]
    .map((c) => (set.has(c.codePointAt(0)) || c === '\n' ? c : '?'))
    .join('');
}
export const color = (hex) => {
  const m = /^#?(..)(..)(..)/.exec(hex || '#000000');
  return L.rgb(...m.slice(1).map((v) => parseInt(v, 16) / 255));
};
export async function embed(doc, blob) {
  const b = new Uint8Array(await blob.arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8) return doc.embedJpg(b);
  if (b[0] === 0x89 && b[1] === 0x50) return doc.embedPng(b);
  const c = await canvasOf(blob);
  return doc.embedPng(await (await toBlob(c)).arrayBuffer());
}
export async function canvasOf(blob, max = Infinity) {
  let bm;
  try {
    bm = await createImageBitmap(blob);
  } catch {
    throw new Error(`O navegador não lê esta imagem: ${blob.name || blob.type}`);
  }
  const s = Math.min(1, max / Math.max(bm.width, bm.height)),
    c = document.createElement('canvas');
  c.width = Math.round(bm.width * s);
  c.height = Math.round(bm.height * s);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(bm, 0, 0, c.width, c.height);
  bm.close();
  return c;
}

export async function append(out, src, idx, put = (p) => out.addPage(p)) {
  const pages = await out.copyPages(src, idx),
    roots = new Set();
  for (const p of pages) {
    put(p);
    const an = p.node.Annots();
    for (let i = 0; an && i < an.size(); i++) {
      let ref = an.get(i),
        d = out.context.lookup(ref);
      if (!(d instanceof PDFDict) || d.get(N('Subtype')) !== N('Widget') || !(ref instanceof PDFRef))
        continue;
      while (d.get(N('Parent')) instanceof PDFRef) {
        ref = d.get(N('Parent'));
        d = out.context.lookup(ref);
      }
      roots.add(ref);
    }
  }
  if (roots.size) {
    const af = out.catalog.getOrCreateAcroForm(),
      had = new Set((af.Fields?.() || out.context.obj([])).asArray().map(String));
    roots.forEach((r) => had.has(String(r)) || af.addField(r));
    if (!af.dict.get(N('DA'))) af.dict.set(N('DA'), PDFString.of('/Helv 0 Tf 0 g'));
  }
  return pages;
}

export function outline(doc, items) {
  const ctx = doc.context;
  if (!items.length) {
    doc.catalog.delete(N('Outlines'));
    return;
  }
  const root = { kids: [] },
    stack = [root];
  for (const it of items) {
    const n = { ...it, kids: [] };
    stack.length = Math.min(stack.length, Math.max(1, it.level || 1));
    stack.at(-1).kids.push(n);
    stack.push(n);
  }
  const pages = doc.getPages(),
    rr = ctx.nextRef(),
    count = (n) => n.kids.reduce((s, k) => s + 1 + count(k), 0);
  const build = (kids, parent) => {
    const refs = kids.map(() => ctx.nextRef());
    kids.forEach((k, i) => {
      const p = pages[Math.min(k.page, pages.length - 1)],
        d = ctx.obj({
          Title: PDFHexString.fromText(k.title),
          Parent: parent,
          Dest: [p.ref, 'XYZ', null, k.y ?? null, null],
        });
      if (i) d.set(N('Prev'), refs[i - 1]);
      if (i < kids.length - 1) d.set(N('Next'), refs[i + 1]);
      if (k.kids.length) {
        const r = build(k.kids, refs[i]);
        d.set(N('First'), r[0]);
        d.set(N('Last'), r.at(-1));
        d.set(N('Count'), ctx.obj(-count(k)));
      }
      ctx.assign(refs[i], d);
    });
    return refs;
  };
  const r = build(root.kids, rr);
  ctx.assign(rr, ctx.obj({ Type: 'Outlines', First: r[0], Last: r.at(-1), Count: r.length }));
  doc.catalog.set(N('Outlines'), rr);
  doc.catalog.set(N('PageMode'), N('UseOutlines'));
}

export async function sheets(out, src) {
  const l = src.getPages().filter((p) => p.node.Contents()),
    e = await out.embedPages(
      l,
      l.map((p) => {
        const b = p.getCropBox();
        return { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height };
      }),
      l.map((p) => inv(visual(p).m)),
    );
  return new Map(l.map((p, i) => [p, e[i]]));
}
export function place(set, page, target, x, y, w, h, align = [0.5, 0.5]) {
  const v = visual(page),
    e = set.get(page);
  if (!e) return;
  const s = Math.min(w / v.w, h / v.h);
  target.drawPage(e, {
    x: x + (w - v.w * s) * align[0],
    y: y + (h - v.h * s) * align[1],
    xScale: s,
    yScale: s,
  });
}
export async function resize(page, [W, H], margin = 0, keep = true) {
  const v = visual(page);
  if (keep && v.w > v.h !== W > H) [W, H] = [H, W];
  const s = Math.min((W - 2 * margin) / v.w, (H - 2 * margin) / v.h);
  page.scale(s, s);
  const b = page.getCropBox(),
    turned = v.r % 180,
    pw = turned ? H : W,
    ph = turned ? W : H,
    x = b.x - (pw - b.width) / 2,
    y = b.y - (ph - b.height) / 2;
  ['MediaBox', 'CropBox', 'TrimBox', 'BleedBox', 'ArtBox'].forEach((k) => page.node.delete(N(k)));
  page.setMediaBox(x, y, pw, ph);
  page.setCropBox(x, y, pw, ph);
}

export async function raster(pdf, idx, { dpi = 150, q = 0.82, gray, tick, paint } = {}) {
  const out = await PDFDocument.create();
  for (const i of idx) {
    tick?.(`Página ${i + 1}`);
    let c = await renderPage(pdf, i + 1, dpi / 72, { annotationMode: 1 });
    if (paint) await paint(c, i, dpi / 72);
    if (gray) {
      const d = document.createElement('canvas');
      d.width = c.width;
      d.height = c.height;
      const g = d.getContext('2d');
      g.filter = 'grayscale(1)';
      g.drawImage(c, 0, 0);
      c = d;
    }
    const im = await out.embedJpg(await (await toBlob(c, 'image/jpeg', q)).arrayBuffer()),
      w = (c.width * 72) / dpi,
      h = (c.height * 72) / dpi;
    out.addPage([w, h]).drawImage(im, { x: 0, y: 0, width: w, height: h });
    c.width = c.height = 0;
  }
  return out;
}

const lk = (d, k) => d.lookup(N(k));
const num = (d, k, v = 0) => lk(d, k)?.asNumber?.() ?? v;
const filters = (d) => {
  const x = lk(d, 'Filter');
  return !x
    ? []
    : x instanceof PDFArray
      ? x.asArray().map((v) => v.asString().slice(1))
      : [x.asString().slice(1)];
};
function space(d) {
  const c = lk(d, 'ColorSpace');
  if (!c) return null;
  if (c instanceof PDFName)
    return (
      { DeviceRGB: 3, DeviceGray: 1, DeviceCMYK: 4, CalRGB: 3, CalGray: 1 }[c.asString().slice(1)] || null
    );
  if (!(c instanceof PDFArray)) return null;
  const k = c.lookup(0).asString().slice(1);
  if (k === 'ICCBased') return num(c.lookup(1).dict, 'N');
  if (k === 'CalRGB') return 3;
  if (k === 'CalGray') return 1;
  if (k === 'Indexed') {
    const base = space({ lookup: () => c.lookup(1) }),
      t = c.lookup(3);
    if (![1, 3].includes(base)) return null;
    return { base, table: t instanceof PDFRawStream ? L.decodePDFRawStream(t).decode() : t.asBytes() };
  }
  return null;
}
function unpredict(b, d, comps, bpc) {
  let p = lk(d, 'DecodeParms');
  if (p instanceof PDFArray) p = p.lookup(p.size() - 1);
  if (!(p instanceof PDFDict)) return b;
  const pr = num(p, 'Predictor', 1),
    bpp = Math.max(1, Math.ceil((num(p, 'Colors', comps) * num(p, 'BitsPerComponent', bpc)) / 8)),
    row = Math.ceil((num(p, 'Columns', 1) * num(p, 'Colors', comps) * num(p, 'BitsPerComponent', bpc)) / 8);
  if (pr < 2) return b;
  if (pr === 2) {
    if (bpc !== 8) return null;
    for (let r = 0; r + row <= b.length; r += row)
      for (let i = bpp; i < row; i++) b[r + i] = (b[r + i] + b[r + i - bpp]) & 255;
    return b;
  }
  const rows = Math.floor(b.length / (row + 1)),
    o = new Uint8Array(rows * row);
  for (let y = 0; y < rows; y++) {
    const t = b[y * (row + 1)],
      s = y * (row + 1) + 1,
      q = y * row;
    for (let i = 0; i < row; i++) {
      const a = i >= bpp ? o[q + i - bpp] : 0,
        u = y ? o[q + i - row] : 0,
        c = i >= bpp && y ? o[q + i - row - bpp] : 0;
      let v = 0;
      if (t === 1) v = a;
      else if (t === 2) v = u;
      else if (t === 3) v = (a + u) >> 1;
      else if (t === 4) {
        const e = a + u - c,
          pa = Math.abs(e - a),
          pb = Math.abs(e - u),
          pc = Math.abs(e - c);
        v = pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
      }
      o[q + i] = b[s + i] + v;
    }
  }
  return o;
}
export async function picture(st) {
  const d = st.dict,
    fl = filters(d),
    w = num(d, 'Width'),
    h = num(d, 'Height'),
    bpc = num(d, 'BitsPerComponent', 8),
    cs = space(d);
  if (!w || !h || lk(d, 'ImageMask')?.asBoolean?.()) return null;
  if (fl.length === 1 && fl[0] === 'DCTDecode') {
    if (cs === 4) return { w, h, raw: st.getContents(), type: 'jpg' };
    return {
      w,
      h,
      raw: st.getContents(),
      type: 'jpg',
      canvas: await canvasOf(new Blob([st.getContents()], { type: 'image/jpeg' })).catch(() => null),
    };
  }
  if (
    fl.some(
      (x) => !['FlateDecode', 'LZWDecode', 'ASCII85Decode', 'ASCIIHexDecode', 'RunLengthDecode'].includes(x),
    ) ||
    !cs ||
    cs === 4 ||
    (bpc !== 8 && !(cs.table || cs === 1)) ||
    bpc > 8
  )
    return null;
  const comps = cs.table ? 1 : cs,
    b = unpredict(fl.length ? L.decodePDFRawStream(st).decode() : st.getContents(), d, comps, bpc);
  if (!b) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d'),
    im = g.createImageData(w, h),
    row = Math.ceil((w * comps * bpc) / 8),
    max = (1 << bpc) - 1;
  for (let y = 0, o = 0; y < h; y++)
    for (let x = 0; x < w; x++, o += 4) {
      let R, G, B;
      if (comps === 3) {
        const i = y * row + x * 3;
        R = b[i];
        G = b[i + 1];
        B = b[i + 2];
      } else {
        const v =
          bpc === 8 ? b[y * row + x] : (b[y * row + ((x * bpc) >> 3)] >> (8 - bpc - ((x * bpc) & 7))) & max;
        if (cs.table) {
          const i = v * cs.base;
          R = cs.table[i];
          G = cs.base === 3 ? cs.table[i + 1] : R;
          B = cs.base === 3 ? cs.table[i + 2] : R;
        } else R = G = B = (v * 255) / max;
      }
      im.data[o] = R;
      im.data[o + 1] = G;
      im.data[o + 2] = B;
      im.data[o + 3] = 255;
    }
  g.putImageData(im, 0, 0);
  return { w, h, canvas: c, type: 'png' };
}
export const images = (doc) =>
  doc.context
    .enumerateIndirectObjects()
    .filter(([, o]) => o instanceof PDFRawStream && o.dict.get(N('Subtype')) === N('Image'));
export async function compress(doc, { dpi = 130, q = 0.7, gray, tick } = {}) {
  const side = (Math.max(...doc.getPages().map((p) => Math.max(p.getWidth(), p.getHeight()))) * dpi) / 72,
    list = images(doc),
    masks = new Set(list.flatMap(([, o]) => ['SMask', 'Mask'].map((k) => String(o.dict.get(N(k))))));
  let done = 0;
  for (const [ref, st] of list) {
    tick?.(`Imagem ${++done} de ${list.length}`);
    if (masks.has(String(ref)) || lk(st.dict, 'Decode') || lk(st.dict, 'Mask') instanceof PDFArray) continue;
    const p = await picture(st).catch(() => null);
    if (!p?.canvas) continue;
    const s = Math.min(1, side / Math.max(p.w, p.h)),
      c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(p.w * s));
    c.height = Math.max(1, Math.round(p.h * s));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    if (gray) g.filter = 'grayscale(1)';
    g.drawImage(p.canvas, 0, 0, c.width, c.height);
    const b = new Uint8Array(await (await toBlob(c, 'image/jpeg', q)).arrayBuffer());
    if (b.length >= st.getContents().length * 0.95 && !gray) continue;
    const d = st.dict.clone(doc.context);
    ['DecodeParms', 'Intent'].forEach((k) => d.delete(N(k)));
    d.set(N('Filter'), N('DCTDecode'));
    d.set(N('ColorSpace'), N('DeviceRGB'));
    d.set(N('BitsPerComponent'), doc.context.obj(8));
    d.set(N('Width'), doc.context.obj(c.width));
    d.set(N('Height'), doc.context.obj(c.height));
    d.set(N('Length'), doc.context.obj(b.length));
    doc.context.assign(ref, PDFRawStream.of(d, b));
  }
  slim(doc);
  return doc;
}
export function slim(doc) {
  for (const p of doc.getPages()) ['Thumb', 'PieceInfo'].forEach((k) => p.node.delete(N(k)));
  doc.catalog.delete(N('PieceInfo'));
  for (const [ref, o] of doc.context.enumerateIndirectObjects())
    if (
      o instanceof PDFRawStream &&
      !o.dict.get(N('Filter')) &&
      o.getContents().length > 200 &&
      o.dict.get(N('Type')) !== N('Metadata')
    ) {
      const d = o.dict.clone(doc.context),
        z = doc.context.flateStream(o.getContents());
      d.set(N('Filter'), N('FlateDecode'));
      doc.context.assign(ref, PDFRawStream.of(d, z.getContents()));
    }
  gc(doc);
}
export function sanitize(doc, o = {}) {
  const c = doc.catalog;
  if (o.meta !== false) {
    const info = doc.context.trailerInfo.Info,
      d = info && doc.context.lookup(info);
    if (d instanceof PDFDict) d.keys().forEach((k) => d.delete(k));
    c.delete(N('Metadata'));
    doc
      .getPages()
      .forEach((p) => ['Metadata', 'PieceInfo', 'LastModified'].forEach((k) => p.node.delete(N(k))));
    for (const [, x] of doc.context.enumerateIndirectObjects()) (x.dict || x).delete?.(N('Metadata'));
  }
  const names = lk(c, 'Names');
  if (o.js !== false) {
    ['OpenAction', 'AA'].forEach((k) => c.delete(N(k)));
    names?.delete(N('JavaScript'));
    for (const p of doc.getPages()) {
      p.node.delete(N('AA'));
      const an = p.node.Annots();
      for (let i = 0; an && i < an.size(); i++) {
        const a = an.lookup(i);
        if (!(a instanceof PDFDict)) continue;
        a.delete(N('AA'));
        const act = lk(a, 'A');
        if (act instanceof PDFDict && ['/JavaScript', '/Launch'].includes(String(act.get(N('S')))))
          a.delete(N('A'));
      }
    }
  }
  if (o.files !== false) {
    names?.delete(N('EmbeddedFiles'));
    c.delete(N('AF'));
  }
  if (o.notes)
    for (const p of doc.getPages()) {
      const an = p.node.Annots();
      for (let i = (an?.size() || 0) - 1; i >= 0; i--) {
        const s = String(an.lookup(i)?.get?.(N('Subtype')));
        if (!['/Link', '/Widget'].includes(s)) an.remove(i);
      }
    }
  gc(doc);
}
export async function flatten(doc) {
  let form = null;
  if (doc.catalog.get(N('AcroForm'))) {
    form = doc.getForm();
    try {
      form.updateFieldAppearances(await doc.embedFont(L.StandardFonts.Helvetica));
    } catch {
      form = doc.getForm();
    }
  }
  for (const p of doc.getPages()) {
    const an = p.node.Annots();
    if (!an) continue;
    const ops = [];
    for (let i = an.size() - 1; i >= 0; i--) {
      const a = an.lookup(i);
      if (!(a instanceof PDFDict)) continue;
      const s = String(a.get(N('Subtype')));
      if (s === '/Link') continue;
      const F = num(a, 'F');
      an.remove(i);
      if (F & 2 || F & 32 || s === '/Popup') continue;
      let ap = lk(a, 'AP'),
        n = ap && ap.lookup(N('N')),
        ref = ap?.get(N('N'));
      if (n instanceof PDFDict && !(n instanceof L.PDFStream) && !n.dict) {
        const st = a.get(N('AS'));
        ref = st && n.get(st);
        n = ref && doc.context.lookup(ref);
      }
      if (!n?.dict || !(ref instanceof PDFRef)) continue;
      const bb = lk(n.dict, 'BBox')
          .asArray()
          .map((v) => v.asNumber()),
        m = lk(n.dict, 'Matrix')
          ?.asArray()
          .map((v) => v.asNumber()) || [1, 0, 0, 1, 0, 0],
        R = lk(a, 'Rect')
          .asArray()
          .map((v) => v.asNumber()),
        pts = [
          [0, 1],
          [2, 1],
          [0, 3],
          [2, 3],
        ].map(([x, y]) => [m[0] * bb[x] + m[2] * bb[y] + m[4], m[1] * bb[x] + m[3] * bb[y] + m[5]]),
        xs = pts.map((q) => q[0]),
        ys = pts.map((q) => q[1]),
        x0 = Math.min(...xs),
        y0 = Math.min(...ys),
        sx = Math.abs(R[2] - R[0]) / (Math.max(...xs) - x0 || 1),
        sy = Math.abs(R[3] - R[1]) / (Math.max(...ys) - y0 || 1);
      n.dict.set(N('Subtype'), N('Form'));
      const k = p.node.newXObject('Fx', ref);
      ops.unshift([k, [sx, 0, 0, sy, Math.min(R[0], R[2]) - x0 * sx, Math.min(R[1], R[3]) - y0 * sy]]);
    }
    p.contentStream = undefined;
    ops.forEach(([k, m]) =>
      p.pushOperators(
        L.pushGraphicsState(),
        L.concatTransformationMatrix(...m),
        L.drawObject(k),
        L.popGraphicsState(),
      ),
    );
    p.contentStream = undefined;
  }
  doc.catalog.delete(N('AcroForm'));
  return doc;
}

const OPS = pdfjs.OPS,
  mm = pdfjs.Util.transform;
export async function analyse(pdf, n, pics) {
  const p = await pdf.getPage(n),
    vp = p.getViewport({ scale: 1 }),
    tc = await p.getTextContent({ disableNormalization: false }),
    ops = await p.getOperatorList(),
    fonts = {},
    T = vp.transform;
  const font = (id) =>
    (fonts[id] ||= (() => {
      let o = null;
      try {
        o = p.commonObjs.get(id);
      } catch {
        o = null;
      }
      const nm = (o?.name || '').replace(/^[A-Z]{6}\+/, ''),
        st = tc.styles[id]?.fontFamily || '';
      return {
        name: nm,
        b: /bold|black|heavy|semibold|demi/i.test(nm) || !!o?.bold,
        i: /italic|oblique/i.test(nm) || !!o?.italic,
        mono: /mono|courier|consol/i.test(nm + st),
        serif: st === 'serif',
      };
    })());
  const it = tc.items
    .filter((i) => i.str && i.transform)
    .map((i) => {
      const m = mm(T, i.transform),
        size = Math.hypot(m[2], m[3]) || 10;
      return {
        s: i.str,
        x: m[4],
        y: m[5],
        w: i.width,
        size,
        font: font(i.fontName),
        ang: Math.atan2(m[1], m[0]),
        eol: i.hasEOL,
      };
    });
  const rows = [];
  for (const i of it
    .filter((i) => i.s.trim() && Math.abs(i.ang) < 0.1)
    .sort((a, b) => a.y - b.y || a.x - b.x)) {
    const r = rows.findLast((r) => Math.abs(r.y - i.y) < Math.min(r.size, i.size) * 0.45);
    if (r) {
      r.items.push(i);
      r.size = Math.max(r.size, i.size);
    } else rows.push({ y: i.y, size: i.size, items: [i] });
  }
  rows.forEach((r) => {
    r.items.sort((a, b) => a.x - b.x);
    r.cuts = r.items
      .slice(1)
      .filter((i, k) => i.x - r.items[k].x - r.items[k].w > i.size * 0.26)
      .map((i) => i.x);
  });
  const lines = [],
    near = (r, x) => r && r.cuts.some((c) => Math.abs(c - x) < 1.2);
  for (const [n, r] of rows.entries()) {
    const up = rows[n - 1],
      dn = rows[n + 1],
      col = (x) =>
        (up && r.y - up.y < r.size * 3 && near(up, x)) || (dn && dn.y - r.y < r.size * 3 && near(dn, x));
    const cells = [];
    let c = null;
    for (const i of r.items) {
      const gap = c ? i.x - c.x1 : 0;
      if (!c || gap > Math.max(i.size * 1.15, 7) || (gap > i.size * 0.26 && col(i.x)))
        cells.push((c = { x0: i.x, x1: i.x + i.w, runs: [] }));
      else if (gap > i.size * 0.16 && !/\s$/.test(c.runs.at(-1).t) && !/^\s/.test(i.s))
        c.runs.at(-1).t += ' ';
      const l = c.runs.at(-1);
      if (l && l.b === i.font.b && l.i === i.font.i && Math.abs(l.size - i.size) < 0.4) l.t += i.s;
      else c.runs.push({ t: i.s, b: i.font.b, i: i.font.i, size: i.size, font: i.font });
      c.x1 = Math.max(c.x1, i.x + i.w);
    }
    lines.push({
      y: r.y,
      size: r.size,
      cells: cells.map((c) => ({ ...c, text: c.runs.map((q) => q.t).join('') })),
    });
  }
  const out = { w: vp.width, h: vp.height, lines, items: it, pics: [] };
  if (pics) {
    let m = [...T];
    const st = [],
      boxes = [];
    ops.fnArray.forEach((fn, i) => {
      const a = ops.argsArray[i];
      if (fn === OPS.save) st.push(m);
      else if (fn === OPS.restore) m = st.pop() || m;
      else if (fn === OPS.transform) m = mm(m, a);
      else if (fn === OPS.paintFormXObjectBegin) {
        st.push(m);
        if (a[0]) m = mm(m, a[0]);
      } else if (fn === OPS.paintFormXObjectEnd) m = st.pop() || m;
      else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
        const q = [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]),
          xs = q.map((v) => v[0]),
          ys = q.map((v) => v[1]);
        boxes.push([
          Math.max(0, Math.min(...xs)),
          Math.max(0, Math.min(...ys)),
          Math.min(vp.width, Math.max(...xs)),
          Math.min(vp.height, Math.max(...ys)),
        ]);
      }
    });
    const good = boxes.filter((b) => b[2] - b[0] > 12 && b[3] - b[1] > 12);
    if (good.length && good.length < 60) {
      const S = 2,
        c = await bare(pdf, n, S);
      for (const b of good) {
        const k = document.createElement('canvas'),
          w = Math.round((b[2] - b[0]) * S),
          h = Math.round((b[3] - b[1]) * S);
        k.width = w;
        k.height = h;
        k.getContext('2d').drawImage(c, b[0] * S, b[1] * S, w, h, 0, 0, w, h);
        out.pics.push({
          x: b[0],
          y: b[1],
          w: b[2] - b[0],
          h: b[3] - b[1],
          data: new Uint8Array(await (await toBlob(k, 'image/jpeg', 0.9)).arrayBuffer()),
        });
      }
    }
  }
  return out;
}
export async function emptiness(pdf, n) {
  const p = await pdf.getPage(n),
    text = (await p.getTextContent()).items
      .map((i) => i.str)
      .join('')
      .trim(),
    v = p.getViewport({ scale: 1 }),
    c = await renderPage(pdf, n, Math.min(2, 900 / Math.max(v.width, v.height)), { annotationMode: 1 }),
    { width: W, height: H } = c,
    { data } = c.getContext('2d').getImageData(0, 0, W, H),
    mx = Math.round(W * 0.03),
    my = Math.round(H * 0.03),
    hist = new Uint32Array(256),
    lum = (i) => (data[i] * 77 + data[i + 1] * 151 + data[i + 2] * 28) >> 8;
  for (let y = my; y < H - my; y++) for (let x = mx; x < W - mx; x++) hist[lum((y * W + x) * 4)]++;
  const paper = hist.indexOf(Math.max(...hist)),
    total = (W - 2 * mx) * (H - 2 * my);
  let ink = 0;
  hist.forEach((q, i) => {
    if (Math.abs(i - paper) > 45) ink += q;
  });
  c.width = 0;
  return { text, ink: ink / total };
}
export async function bare(pdf, n, scale) {
  const p = await pdf.getPage(n),
    vp = p.getViewport({ scale }),
    c = document.createElement('canvas');
  c.width = Math.ceil(vp.width);
  c.height = Math.ceil(vp.height);
  const g = c.getContext('2d');
  g.fillText = g.strokeText = () => {};
  await p.render({ canvas: null, canvasContext: g, viewport: vp, background: '#fff' }).promise;
  return c;
}
export function paragraphs(a) {
  const sizes = {};
  a.lines.forEach((l) =>
    l.cells.forEach((c) => {
      sizes[Math.round(l.size * 2) / 2] = (sizes[Math.round(l.size * 2) / 2] || 0) + c.text.length;
    }),
  );
  const body = +(Object.entries(sizes).sort((x, y) => y[1] - x[1])[0]?.[0] || 11),
    out = [];
  let p = null,
    prev = null;
  const table = tables(a),
    used = new Set(table.flatMap((t) => t.lines));
  for (const l of a.lines) {
    if (used.has(l)) {
      const t = table.find((t) => t.lines[0] === l);
      if (t) out.push({ table: t.rows, y: l.y });
      p = prev = null;
      continue;
    }
    const c = {
        x0: l.cells[0].x0,
        x1: l.cells.at(-1).x1,
        runs: l.cells.flatMap((q, i) => (i ? [{ ...q.runs[0], t: '\t' }, ...q.runs] : q.runs)),
      },
      bullet = /^\s*([•●▪◦‣–-]|\d{1,3}[.)])\s+/.test(c.runs.map((r) => r.t).join('')),
      gap = prev ? l.y - prev.y : 0;
    const same =
      p &&
      Math.abs(p.size - l.size) < 0.6 &&
      gap < l.size * 1.75 &&
      !bullet &&
      l.cells.length === 1 &&
      prev.cells.length === 1 &&
      Math.abs(c.x0 - p.x0) < l.size * 2.4 &&
      prev.x1 > p.x1 - l.size * 4;
    if (same) {
      const last = p.runs.at(-1);
      if (/[a-zà-ú]-$/i.test(last.t) && /^[a-zà-ú]/.test(c.runs[0].t)) last.t = last.t.slice(0, -1);
      else if (!/\s$/.test(last.t)) last.t += ' ';
      for (const r of c.runs) {
        const z = p.runs.at(-1);
        if (z.b === r.b && z.i === r.i && Math.abs(z.size - r.size) < 0.4) z.t += r.t;
        else p.runs.push({ ...r });
      }
      p.x0 = Math.min(p.x0, c.x0);
      p.x1 = Math.max(p.x1, c.x1);
      p.n++;
    } else {
      p = { runs: c.runs.map((r) => ({ ...r })), size: l.size, x0: c.x0, x1: c.x1, y: l.y, n: 1, bullet };
      out.push(p);
    }
    prev = { y: l.y, x1: c.x1, cells: l.cells };
  }
  const L0 = Math.min(...out.filter((q) => q.runs).map((q) => q.x0)),
    R0 = Math.max(...out.filter((q) => q.runs).map((q) => q.x1));
  for (const q of out)
    if (q.runs) {
      q.text = q.runs
        .map((r) => r.t)
        .join('')
        .trim();
      const k = q.size / body;
      q.level =
        q.text.length < 160 && q.n < 4
          ? k > 1.7
            ? 1
            : k > 1.32
              ? 2
              : k > 1.12 || (q.runs.every((r) => r.b || !r.t.trim()) && q.n === 1 && q.text.length < 90)
                ? 3
                : 0
          : 0;
      const l = q.x0 - L0,
        r = R0 - q.x1;
      q.align =
        l > q.size * 2 && Math.abs(l - r) < q.size * 1.6
          ? 'center'
          : l > (R0 - L0) * 0.45 && r < q.size
            ? 'right'
            : 'left';
    }
  a.pics.forEach((i) => {
    const at = out.findIndex((q) => q.y > i.y + 4);
    out.splice(at < 0 ? out.length : at, 0, { pic: i, y: i.y });
  });
  return out;
}
export function tables(a) {
  const out = [];
  let g = [];
  const flush = () => {
    if (g.length >= 2 && g.filter((l) => l.cells.length > 1).length >= 2) {
      const e = [];
      g.flatMap((l) => l.cells)
        .sort((x, y) => x.x0 - y.x0)
        .forEach((c) => {
          const k = e.findLast((k) => c.x0 < k.x1 - 1 || c.x0 - k.x0 < 9);
          if (k) {
            k.x1 = Math.max(k.x1, Math.min(c.x1, k.x1 + 1e9));
          } else e.push({ x0: c.x0, x1: c.x1 });
        });
      if (e.length > 1) {
        const wide = g.reduce((s, l) => s + l.cells.reduce((q, c) => q + c.text.length, 0), 0) / g.length;
        out.push({
          lines: g,
          rows: g.map((l) =>
            e.map((k) =>
              l.cells
                .filter((c) => c.x0 >= k.x0 - 1 && c.x0 < k.x1)
                .map((c) => c.text.trim())
                .join(' '),
            ),
          ),
          wide,
        });
      }
    }
    g = [];
  };
  for (const l of a.lines) {
    const last = g.at(-1);
    if (l.cells.length > 1 && (!last || l.y - last.y < l.size * 3.2)) g.push(l);
    else if (
      last &&
      l.cells.length === 1 &&
      l.y - last.y < l.size * 1.9 &&
      last.cells.some((c) => Math.abs(c.x0 - l.cells[0].x0) < 4) &&
      g.length > 1 &&
      l.cells[0].text.length < 40
    )
      g.push(l);
    else {
      flush();
      if (l.cells.length > 1) g.push(l);
    }
  }
  flush();
  return out;
}

export const RISK = {
  CPF: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g,
  CNPJ: /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g,
  RG: /\b\d{1,2}\.\d{3}\.\d{3}-[\dxX]\b/g,
  'E-mail': /[\w.+-]+@[\w-]+\.[\w.-]+\w/g,
  Telefone: /(?:\+55\s?)?\(?\b\d{2}\)?\s?9?\d{4}[-\s]\d{4}\b/g,
  Cartão: /\b(?:\d{4}[ -]?){3}\d{4}\b/g,
  CEP: /\b\d{5}-\d{3}\b/g,
};
export async function locate(pdf, n, regs) {
  const p = await pdf.getPage(n),
    vp = p.getViewport({ scale: 1 }),
    items = (await p.getTextContent()).items.filter((i) => i.str),
    hits = [];
  let s = '',
    map = [],
    prev = null;
  for (const i of items) {
    if (prev && (prev.hasEOL || Math.abs(prev.transform[5] - i.transform[5]) > i.height * 0.5)) {
      s += '\n';
      map.push(null);
    }
    for (let k = 0; k < i.str.length; k++) {
      s += i.str[k];
      map.push([i, k]);
    }
    prev = i;
  }
  const cv = document.createElement('canvas').getContext('2d');
  for (const [kind, re] of regs)
    for (const m of s.matchAll(re)) {
      if (!m[0]) continue;
      const by = new Map();
      for (let k = m.index; k < m.index + m[0].length; k++) {
        const q = map[k];
        if (!q) continue;
        const e = by.get(q[0]);
        if (e) e[1] = q[1];
        else by.set(q[0], [q[1], q[1]]);
      }
      const rects = [...by].map(([i, [a, b]]) => {
        cv.font = '100px sans-serif';
        const W = cv.measureText(i.str).width || 1,
          x0 = (cv.measureText(i.str.slice(0, a)).width / W) * i.width,
          x1 = (cv.measureText(i.str.slice(0, b + 1)).width / W) * i.width,
          t = i.transform,
          an = Math.atan2(t[1], t[0]),
          size = Math.hypot(t[2], t[3]),
          pt = (dx, dy) =>
            vp.convertToViewportPoint(
              t[4] + Math.cos(an) * dx - Math.sin(an) * dy,
              t[5] + Math.sin(an) * dx + Math.cos(an) * dy,
            ),
          q = [
            pt(x0 - 1.5, -size * 0.28),
            pt(x1 + 1.5, -size * 0.28),
            pt(x0 - 1.5, size * 0.95),
            pt(x1 + 1.5, size * 0.95),
          ],
          xs = q.map((v) => v[0]),
          ys = q.map((v) => v[1]);
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      });
      hits.push({
        kind,
        text: m[0],
        rects,
        page: n,
        near: s.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, ' '),
      });
    }
  return hits;
}
export async function textOf(pdf, n) {
  const a = await analyse(pdf, n);
  return a.lines.map((l) => l.cells.map((c) => c.text).join('\t')).join('\n');
}

export function enhance(c, mode, straight) {
  if (straight) c = deskew(c);
  if (mode === 'original') return c;
  const g = c.getContext('2d', { willReadFrequently: true }),
    im = g.getImageData(0, 0, c.width, c.height),
    d = im.data,
    W = c.width,
    H = c.height,
    y = new Float32Array(W * H);
  for (let i = 0; i < y.length; i++) y[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  const I = new Float64Array((W + 1) * (H + 1));
  for (let r = 0; r < H; r++) {
    let s = 0;
    for (let x = 0; x < W; x++) {
      s += y[r * W + x];
      I[(r + 1) * (W + 1) + x + 1] = I[r * (W + 1) + x + 1] + s;
    }
  }
  const R = Math.max(12, Math.round(Math.max(W, H) / 40));
  for (let r = 0; r < H; r++)
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - R),
        x1 = Math.min(W, x + R),
        y0 = Math.max(0, r - R),
        y1 = Math.min(H, r + R),
        m =
          (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) /
          ((x1 - x0) * (y1 - y0)),
        i = r * W + x,
        o = i * 4;
      if (mode === 'pb') d[o] = d[o + 1] = d[o + 2] = y[i] < m * 0.86 ? 0 : 255;
      else {
        const k = 235 / Math.max(m, 60);
        for (let q = 0; q < 3; q++) {
          const v = (mode === 'cinza' ? y[i] : d[o + q]) * k;
          d[o + q] = Math.max(0, Math.min(255, (v - 128) * 1.15 + 136));
        }
      }
    }
  g.putImageData(im, 0, 0);
  return c;
}
function deskew(c) {
  const s = Math.min(1, 700 / Math.max(c.width, c.height)),
    t = document.createElement('canvas');
  t.width = c.width * s;
  t.height = c.height * s;
  const g = t.getContext('2d', { willReadFrequently: true });
  g.drawImage(c, 0, 0, t.width, t.height);
  const d = g.getImageData(0, 0, t.width, t.height).data,
    pts = [];
  for (let y = 1; y < t.height; y++)
    for (let x = 0; x < t.width; x += 2) {
      const i = (y * t.width + x) * 4,
        u = i - t.width * 4;
      if (d[u] + d[u + 1] + d[u + 2] - d[i] - d[i + 1] - d[i + 2] > 110)
        pts.push([x - t.width / 2, y - t.height / 2]);
    }
  const score = (a) => {
    const k = Math.tan((a * Math.PI) / 180),
      b = new Int32Array(t.height * 2);
    for (const [x, y] of pts) b[Math.round(y - x * k + t.height)]++;
    return b.reduce((q, n) => q + n * n, 0);
  };
  const flat = score(0);
  let best = 0,
    top = flat * 1.15;
  for (let a = -8; a <= 8; a += 0.2) {
    const v = score(a);
    if (v > top) {
      top = v;
      best = a;
    }
  }
  if (Math.abs(best) < 0.3) return c;
  const edge = (n) => {
    const l = [];
    for (let i = n; i < d.length; i += 4 * 37) l.push(d[i]);
    return l.sort((p, q) => p - q)[Math.floor(l.length * 0.6)];
  };
  const o = document.createElement('canvas');
  o.width = c.width;
  o.height = c.height;
  const k = o.getContext('2d');
  k.fillStyle = `rgb(${edge(0)},${edge(1)},${edge(2)})`;
  k.fillRect(0, 0, o.width, o.height);
  k.translate(o.width / 2, o.height / 2);
  k.rotate((-best * Math.PI) / 180);
  k.drawImage(c, -c.width / 2, -c.height / 2);
  k.resetTransform();
  return o;
}
export function tiff(canvases) {
  const parts = [],
    total = canvases.reduce((s, c) => s + c.width * c.height * 3, 0),
    head = 8,
    ifd = canvases.length * (2 + 12 * 12 + 4 + 6 + 16),
    buf = new Uint8Array(head + ifd + total),
    v = new DataView(buf.buffer);
  let at = head,
    px = head + ifd;
  v.setUint16(0, 0x4949, true);
  v.setUint16(2, 42, true);
  v.setUint32(4, 8, true);
  canvases.forEach((c, n) => {
    const ex = at + 2 + 144 + 4,
      w = c.width,
      h = c.height,
      tags = [
        [256, 4, 1, w],
        [257, 4, 1, h],
        [258, 3, 3, ex],
        [259, 3, 1, 1],
        [262, 3, 1, 2],
        [273, 4, 1, px],
        [277, 3, 1, 3],
        [278, 4, 1, h],
        [279, 4, 1, w * h * 3],
        [282, 5, 1, ex + 6],
        [283, 5, 1, ex + 14],
        [296, 3, 1, 2],
      ];
    v.setUint16(at, 12, true);
    tags.forEach(([t, ty, k, x], i) => {
      const o = at + 2 + i * 12;
      v.setUint16(o, t, true);
      v.setUint16(o + 2, ty, true);
      v.setUint32(o + 4, k, true);
      ty === 3 && k === 1 ? v.setUint16(o + 8, x, true) : v.setUint32(o + 8, x, true);
    });
    const next = ex + 22;
    v.setUint32(at + 146, n < canvases.length - 1 ? next : 0, true);
    [8, 8, 8].forEach((x, i) => v.setUint16(ex + i * 2, x, true));
    [6, 14].forEach((o) => {
      v.setUint32(ex + o, c.dpi || 150, true);
      v.setUint32(ex + o + 4, 1, true);
    });
    const d = c.getContext('2d').getImageData(0, 0, w, h).data;
    for (let i = 0; i < d.length; i += 4) {
      buf[px++] = d[i];
      buf[px++] = d[i + 1];
      buf[px++] = d[i + 2];
    }
    at = next;
  });
  return buf;
}
export { gc, f, pdfjs, renderPage, toBlob, degrees };
