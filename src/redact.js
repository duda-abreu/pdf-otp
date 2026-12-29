import * as O from './ops.js';
import { Engine, PageModel, streamBytes, f, inv, apply } from './engine.js';
import { openPdf, pdfjs, renderPage, toBlob } from './pdfjs.js';
import { find, wordRule, same } from './secrets.js';

const { L, N } = O;
const { PDFArray, PDFDict, PDFHexString, PDFString, PDFStream } = L;
const lk = (d, k) => d.lookup(N(k));
const open = (bytes) => openPdf(bytes, { fontExtraProperties: true });
const load = (bytes) => L.PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });

async function model(eng, page, pj) {
  const own = !pj,
    pdf = pj ? null : await open(await eng.mini(page)),
    p = pj || (await pdf.getPage(1)),
    ops = await p.getOperatorList({ annotationMode: 0 }),
    fonts = new Set();
  ops.fnArray.forEach((fn, i) => fn === pdfjs.OPS.setFont && fonts.add(ops.argsArray[i][0]));
  await Promise.all(
    [...fonts].map((id) =>
      Promise.race([
        new Promise((r) => (p.commonObjs.has(id) ? r() : p.commonObjs.get(id, r))),
        new Promise((r) => setTimeout(r, 5000)),
      ]),
    ),
  );
  const pm = new PageModel(eng, page);
  pm.all = true;
  pm.parse(ops, pdfjs.OPS, (n) => (p.commonObjs.has(n) ? p.commonObjs.get(n) : null));
  if (own) pdf.destroy();
  return pm;
}

function script(pm) {
  const lines = pm.blocks.flatMap((b) => b.lines),
    seen = new Set(lines);
  pm.lines.forEach((l) => seen.has(l) || lines.push(l));
  let text = '';
  const map = [];
  for (const l of lines) {
    for (const c of l.ch)
      for (const u of c.c) {
        text += u;
        for (let i = 0; i < u.length; i++) map.push([l, c]);
      }
    text += '\n';
    map.push(null);
  }
  return { text, map };
}
function quads(map, a, b) {
  const by = new Map();
  for (let i = a; i < b; i++) if (map[i]) by.set(map[i][0], [...(by.get(map[i][0]) || []), map[i][1]]);
  return [...by].map(([l, ch]) => {
    const z = l.size,
      x0 = Math.min(...ch.map((c) => c.x)) - z * 0.05,
      x1 = Math.max(...ch.map((c) => c.x + c.w)) + z * 0.05,
      c = Math.cos(l.ang),
      s = Math.sin(l.ang);
    return [
      [x0, -0.24],
      [x1, -0.24],
      [x1, 0.92],
      [x0, 0.92],
    ].map(([x, k]) => {
      const y = l.pe + k * z;
      return [x * c - y * s, x * s + y * c];
    });
  });
}
const bounds = (q) => {
  const xs = q.map((p) => p[0]),
    ys = q.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
export const inside = (q, x, y) => {
  let sign = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i],
      b = q[(i + 1) % q.length],
      v = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (Math.abs(v) < 1e-9) continue;
    if (sign && Math.sign(v) !== sign) return false;
    sign = Math.sign(v);
  }
  return true;
};
function covered(pm, list) {
  const runs = new Map();
  for (const r of pm.runs)
    r.glyphs?.forEach((q, i) => {
      const [x, y] = apply(r.M, q.x + (q.w * r.g.size * r.g.tz) / 2000, r.g.ts + r.g.size * 0.3);
      if (list.some((k) => inside(k, x, y)))
        (runs.get(r) || runs.set(r, { kill: new Set(), emit: [] }).get(r)).kill.add(i);
    });
  return runs;
}
const onImage = (pm, list) =>
  pm.images.some(({ ctm }) => {
    const b = bounds(
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].map(([x, y]) => apply(ctm, x, y)),
    );
    return list.some((q) => {
      const k = bounds(q);
      return k[0] < b[2] && k[2] > b[0] && k[1] < b[3] && k[3] > b[1];
    });
  });

async function flat(page) {
  const items = (await page.getTextContent({ includeMarkedContent: false })).items,
    map = [];
  let text = '',
    prev = null;
  for (const i of items) {
    if (!i.str && !i.hasEOL) continue;
    if (prev && (prev.hasEOL || Math.abs(prev.transform[5] - i.transform[5]) > i.height * 0.5)) {
      text += '\n';
      map.push(null);
    }
    for (let k = 0; k < i.str.length; k++) map.push([i, k]);
    text += i.str;
    prev = i;
  }
  return { text, map };
}
function rough({ map }, a, b) {
  const by = new Map();
  for (let i = a; i < b; i++)
    if (map[i]) {
      const e = by.get(map[i][0]);
      if (e) e[1] = map[i][1];
      else by.set(map[i][0], [map[i][1], map[i][1]]);
    }
  return [...by].map(([i, [p, q]]) => {
    const t = i.transform,
      n = i.str.length || 1,
      z = Math.hypot(t[2], t[3]) || i.height,
      an = Math.atan2(t[1], t[0]),
      x0 = Math.max(0, (p / n) * i.width - z),
      x1 = Math.min(i.width, ((q + 1) / n) * i.width + z);
    return [
      [x0, -0.28 * z],
      [x1, -0.28 * z],
      [x1, 0.95 * z],
      [x0, 0.95 * z],
    ].map(([x, y]) => [
      t[4] + Math.cos(an) * x - Math.sin(an) * y,
      t[5] + Math.sin(an) * x + Math.cos(an) * y,
    ]);
  });
}
const notes = async (page) =>
  (await page.getAnnotations()).map((a) => ({
    link: a.subtype === 'Link',
    text: [
      a.fieldValue,
      a.defaultFieldValue,
      a.buttonValue,
      a.contentsObj?.str,
      a.titleObj?.str,
      a.richText?.str,
      a.alternativeText,
      a.url,
      a.unsafeUrl,
      ...(a.textContent || []),
    ]
      .flat()
      .filter((x) => typeof x === 'string')
      .join('\n'),
  }));
const garbled = (t) => {
  const s = t.replace(/\s/g, ''),
    n = (s.match(/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff\ufffd]/g) || []).length;
  return n > 4 && n > s.length * 0.2;
};

export async function scan(file, list, { ocr = true, tick } = {}) {
  const locked = new TextDecoder('latin1').decode(await O.read(file)).includes('/Encrypt');
  let doc = await O.load(file),
    bytes = await O.save(doc),
    pdf = await openPdf(bytes),
    flatten = !!lk(doc.catalog, 'AcroForm');
  const blind = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    tick(`Lendo página ${n} de ${pdf.numPages}`);
    const p = await pdf.getPage(n);
    if (!flatten) flatten = (await notes(p)).some((a) => !a.link && find(a.text, list).length);
    const t = (await flat(p)).text;
    if (!t.trim() || garbled(t)) blind.push(n - 1);
  }
  if (flatten) {
    pdf.destroy();
    await O.flatten(doc);
    bytes = await O.save(doc);
    doc = await load(bytes);
    pdf = await openPdf(bytes);
  }
  const read = new Set();
  if (ocr && blind.length) {
    const { recognize } = await import('./ocr.js');
    await recognize(doc, pdf, { pages: blind, all: true, tick });
    blind.forEach((i) => read.add(i + 1));
    pdf.destroy();
    bytes = await O.save(doc);
  }
  pdf.destroy();
  doc = await load(bytes);
  pdf = await open(bytes);
  const eng = new Engine(doc),
    hits = [],
    pics = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    tick(`Procurando na página ${n} de ${pdf.numPages}`);
    const p = await pdf.getPage(n),
      pm = await model(eng, doc.getPage(n - 1), p),
      s = script(pm),
      got = find(s.text, list).map((x) => ({
        page: n,
        kind: x.kind,
        text: x.text,
        quads: quads(s.map, x.a, x.b),
        burn: read.has(n),
        on: true,
      })),
      known = new Set(got.map((x) => same(x.text))),
      alt = await flat(p);
    for (const x of find(alt.text, list))
      if (!known.has(same(x.text)))
        got.push({ page: n, kind: x.kind, text: x.text, quads: rough(alt, x.a, x.b), burn: true, on: true });
    hits.push(...got.filter((x) => x.quads.length));
    if (pm.images.length && !read.has(n)) pics.push(n);
    p.cleanup();
  }
  return {
    bytes,
    pdf,
    hits,
    pics,
    read: [...read],
    blind: ocr ? [] : blind.map((i) => i + 1),
    flatten,
    locked,
  };
}

const shape = (q) => q.map(([x, y], i) => `${f(x)} ${f(y)} ${i ? 'l' : 'm'}`).join(' ') + ' h f';

async function burn(doc, pdf, i, list) {
  const p = await pdf.getPage(i + 1),
    dpi = Math.min(200, (5000 / Math.max(...p.getViewport({ scale: 1 }).viewBox.slice(2))) * 72),
    vp = p.getViewport({ scale: dpi / 72 }),
    c = await renderPage(pdf, i + 1, dpi / 72, { annotationMode: 1 }),
    g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = g.strokeStyle = '#000';
  g.lineWidth = 2;
  for (const q of list) {
    g.beginPath();
    q.forEach(([x, y]) => g.lineTo(...vp.convertToViewportPoint(x, y)));
    g.closePath();
    g.fill();
    g.stroke();
  }
  const img = await doc.embedJpg(await (await toBlob(c, 'image/jpeg', 0.92)).arrayBuffer()),
    m = inv(vp.transform),
    o = apply(m, 0, c.height),
    a = apply(m, c.width, c.height),
    b = apply(m, 0, 0),
    page = doc.getPage(i),
    node = page.node,
    ctx = doc.context,
    box = page.getMediaBox(),
    crop = page.getCropBox(),
    r = page.getRotation().angle;
  c.width = c.height = 0;
  for (const k of [...node.keys()]) if (!['/Type', '/Parent'].includes(k.asString())) node.delete(k);
  node.set(N('Rotate'), ctx.obj(r));
  node.set(N('MediaBox'), ctx.obj([box.x, box.y, box.x + box.width, box.y + box.height]));
  node.set(N('CropBox'), ctx.obj([crop.x, crop.y, crop.x + crop.width, crop.y + crop.height]));
  node.set(N('Resources'), ctx.obj({ XObject: { PDMr: img.ref } }));
  const cm = [a[0] - o[0], a[1] - o[1], b[0] - o[0], b[1] - o[1], o[0], o[1]];
  node.set(N('Contents'), ctx.register(ctx.flateStream(`q ${cm.map(f).join(' ')} cm /PDMr Do Q\n`)));
  await img.embed();
}

async function erase(eng, page, list) {
  const span = /\/(ActualText|Alt|E)\b/,
    dec = new TextDecoder('latin1');
  for (let k = 0; k < 6; k++) {
    const pm = await model(eng, page);
    if (pm.locked || onImage(pm, list)) return false;
    const runs = covered(pm, list),
      ops = new Map();
    for (const ct of pm.containers) {
      const m = new Map();
      for (const o of ct.ops)
        if (o.op === 'BDC' && span.test(dec.decode(ct.u.subarray(o.s, o.e)))) m.set(o, '/Span BMC');
      if (m.size) ops.set(ct, m);
    }
    if (!runs.size && !ops.size) {
      pm.append('0 g\n' + list.map(shape).join('\n'));
      return true;
    }
    pm.rewrite({ runs, ops });
  }
  return false;
}

const text = (o) => {
  try {
    const s = o.decodeText();
    return /[\u0000-\u0008\u000e-\u001f\ufffd]/.test(s) ? '' : s;
  } catch {
    return '';
  }
};
function strings(doc, fn) {
  const walk = (o) => {
    if (o instanceof PDFArray)
      for (let i = 0; i < o.size(); i++) {
        const v = o.get(i);
        if (v instanceof PDFString || v instanceof PDFHexString) {
          const r = fn(text(v));
          if (r != null) o.set(i, PDFHexString.fromText(r));
        } else walk(v);
      }
    else if (o instanceof PDFDict)
      for (const [k, v] of o.entries())
        if (v instanceof PDFString || v instanceof PDFHexString) {
          const r = fn(text(v));
          if (r == null) continue;
          if (k.asString() === '/URI') o.delete(k);
          else o.set(k, PDFHexString.fromText(r));
        } else walk(v);
    else if (o instanceof PDFStream) walk(o.dict);
  };
  for (const [, o] of doc.context.enumerateIndirectObjects())
    if (o instanceof PDFString || o instanceof PDFHexString) fn(text(o));
    else walk(o);
}
const chooser = (hits, list) => {
  const on = new Set(hits.filter((x) => x.on && x.text).map((x) => same(x.text))),
    off = new Set(hits.filter((x) => !x.on).map((x) => same(x.text)));
  return (s) => find(s, list).filter((x) => on.has(same(x.text)) || !off.has(same(x.text)));
};

async function apply1(src, hits, list, forced, tick) {
  const doc = await load(src),
    pdf = await openPdf(src),
    eng = new Engine(doc),
    by = new Map(),
    images = [];
  for (const x of hits) if (x.on) by.set(x.page, [...(by.get(x.page) || []), x]);
  for (const [n, l] of [...by].sort((a, b) => a[0] - b[0])) {
    tick(`Apagando na página ${n}`);
    const q = l.flatMap((x) => x.quads),
      hard = forced.has(n) || l.some((x) => x.burn);
    if (hard || !(await erase(eng, doc.getPage(n - 1), q))) {
      await burn(doc, pdf, n - 1, q);
      images.push(n);
    }
  }
  pdf.destroy();
  const cat = doc.catalog;
  for (const k of ['StructTreeRoot', 'MarkInfo', 'Collection', 'PieceInfo']) cat.delete(N(k));
  const names = lk(cat, 'Names');
  ['Templates', 'AlternatePresentations', 'Renditions'].forEach((k) => names?.delete?.(N(k)));
  for (const p of doc.getPages()) {
    ['Thumb', 'PieceInfo', 'B'].forEach((k) => p.node.delete(N(k)));
    const an = p.node.Annots();
    for (let i = (an?.size() || 0) - 1; i >= 0; i--)
      if (
        ['/FileAttachment', '/RichMedia', '/Screen', '/Movie', '/Sound'].includes(
          String(an.lookup(i)?.get?.(N('Subtype'))),
        )
      )
        an.remove(i);
  }
  for (const [, x] of doc.context.enumerateIndirectObjects())
    ['PieceInfo', 'Metadata'].forEach((k) => (x.dict || x).delete?.(N(k)));
  O.sanitize(doc);
  const pickd = chooser(hits, list);
  strings(doc, (s) => {
    const l = s && pickd(s);
    if (!l?.length) return null;
    let o = s;
    for (const x of [...l].reverse()) o = o.slice(0, x.a) + '█'.repeat(5) + o.slice(x.b);
    return o;
  });
  O.gc(doc);
  return { bytes: await O.save(doc), images };
}

export async function verify(bytes, hits, list, images, tick) {
  const left = new Set(),
    why = [],
    fail = (n, t) => {
      left.add(n);
      why.push([n, t]);
    },
    use = hits.filter((x) => x.on),
    keep = hits.filter((x) => !x.on),
    pickd = chooser(hits, list),
    doc = await load(bytes),
    pdf = await openPdf(bytes),
    eng = new Engine(doc);
  let marks = 0;
  for (let i = bytes.length - 5; i >= 0; i--)
    if (
      bytes[i] === 37 &&
      bytes[i + 1] === 37 &&
      bytes[i + 2] === 69 &&
      bytes[i + 3] === 79 &&
      bytes[i + 4] === 70
    )
      marks++;
  if (marks !== 1) fail(0, 'versão antiga dentro do arquivo');
  for (let n = 1; n <= pdf.numPages; n++) {
    tick(`Conferindo página ${n} de ${pdf.numPages}`);
    const p = await pdf.getPage(n),
      seen = new Map();
    for (const x of find((await flat(p)).text, list)) {
      const k = same(x.text);
      seen.set(k, (seen.get(k) || 0) + 1);
    }
    const gone = new Set(use.filter((x) => x.page === n).map((x) => same(x.text))),
      stay = keep.filter((x) => x.page === n).map((x) => same(x.text));
    for (const [k, c] of seen)
      if (c > stay.filter((x) => x === k).length && (gone.has(k) || !stay.includes(k)))
        fail(n, 'texto ainda legível');
    for (const a of await notes(p)) if (pickd(a.text).length) fail(n, 'dado em campo, link ou comentário');
    const q = use.filter((x) => x.page === n).flatMap((x) => x.quads);
    if (!q.length) continue;
    const pm = await model(eng, doc.getPage(n - 1));
    if (images.includes(n)) {
      if (pm.runs.length) fail(n, 'texto atrás da imagem');
    } else {
      if (pm.locked || covered(pm, q).size) fail(n, 'letra debaixo da tarja');
      if (onImage(pm, q)) fail(n, 'imagem debaixo da tarja');
    }
    const c = await renderPage(pdf, n, 1.5),
      g = c.getContext('2d', { willReadFrequently: true }),
      vp = p.getViewport({ scale: 1.5 }),
      px = g.getImageData(0, 0, c.width, c.height).data;
    let light = 0;
    for (const k of q)
      for (let u = 0.12; u < 0.9; u += 0.095)
        for (const v of [0.25, 0.5, 0.75]) {
          const s = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
            [x, y] = vp.convertToViewportPoint(...s(s(k[0], k[1], u), s(k[3], k[2], u), v)),
            i = ((y | 0) * c.width + (x | 0)) * 4;
          if (x < 0 || y < 0 || x >= c.width || y >= c.height) continue;
          if (px[i] + px[i + 1] + px[i + 2] > 180) light++;
        }
    if (light) fail(n, 'tarja não cobre tudo');
    c.width = c.height = 0;
    p.cleanup();
  }
  strings(doc, (s) => {
    if (s && pickd(s).length) fail(0, 'dado em texto escondido do arquivo');
    return null;
  });
  const off = new Set(keep.map((x) => same(x.text))),
    raw = [...new Set(use.map((x) => x.text))].filter((t) => t && same(t).length > 5 && !off.has(same(t))),
    re =
      raw.length &&
      new RegExp(
        raw.map((t) => wordRule(t).source.replace(/\[\\s\.\\-\/\(\)\]\*/g, '[.\\-/]?')).join('|'),
        'u',
      ),
    dec = new TextDecoder('latin1');
  if (re)
    for (const [, o] of doc.context.enumerateIndirectObjects()) {
      if (!(o instanceof PDFStream)) continue;
      const kind = String(o.dict.get(N('Subtype')));
      if (kind === '/Image' || o.dict.has(N('Length1')) || /Type1C|OpenType|CIDFont/.test(kind)) continue;
      const s = dec.decode(streamBytes(o));
      if (s.length < 4e6 && re.test(s.toLowerCase())) fail(0, 'dado em trecho escondido do arquivo');
    }
  pdf.destroy();
  return { ok: !why.length, pages: [...left].filter(Boolean), why };
}

export async function redact(src, hits, list, tick) {
  const all = [...new Set(hits.filter((x) => x.on).map((x) => x.page))];
  let forced = new Set();
  for (let k = 0; ; k++) {
    const r = await apply1(src, hits, list, forced, tick),
      v = await verify(r.bytes, hits, list, r.images, tick);
    if (v.ok) return r;
    console.warn('conferência', v.why);
    const next = new Set([...forced, ...(v.pages.length && !k ? v.pages : all)]);
    if (k > 1 || next.size === forced.size)
      throw new Error(
        `A conferência achou sobra e o arquivo não foi baixado: ${[...new Set(v.why.map(([n, t]) => (n ? `página ${n}, ` : '') + t))].join('; ')}.`,
      );
    forced = next;
  }
}
