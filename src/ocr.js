import * as O from './ops.js';
import Tesseract from '../vendor/tesseract/tesseract.esm.min.js';

const { L, N } = O;
const V = new URL('../vendor/tesseract/', import.meta.url).href;
const LANGS = { por: 'por', eng: 'eng', ambos: 'por+eng' };

export async function hasText(pdf, n) {
  const { items } = await (await pdf.getPage(n)).getTextContent();
  return items.map((i) => i.str.trim()).join('').length > 8;
}

async function worker(lang) {
  return Tesseract.createWorker(LANGS[lang], 1, {
    workerPath: new URL('ocr-worker.js', import.meta.url).href,
    corePath: V + 'tesseract-core-simd-lstm.wasm.js',
    langPath: V,
    workerBlobURL: false,
    cacheMethod: 'none',
    gzip: true,
  });
}

const area = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
const shared = (a, b) =>
  area({
    x0: Math.max(a.x0, b.x0),
    y0: Math.max(a.y0, b.y0),
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
  });

function unique(groups) {
  const all = groups.flat().flatMap((l) => l.words),
    drop = new Set();
  for (const w of all)
    for (const o of all)
      if (
        o !== w &&
        !drop.has(o) &&
        area(o.bbox) >= area(w.bbox) &&
        shared(w.bbox, o.bbox) > area(w.bbox) * 0.5
      )
        drop.add(w);
  return groups
    .map((g) =>
      g.map((l) => ({ ...l, words: l.words.filter((w) => !drop.has(w)) })).filter((l) => l.words.length),
    )
    .filter((g) => g.length);
}

function linesOf(data) {
  const out = [];
  for (const block of data.blocks || [])
    for (const par of block.paragraphs || []) {
      const group = [];
      for (const line of par.lines || []) {
        const words = line.words.filter((w) => w.text.trim() && w.confidence > 40);
        if (!words.length) continue;
        const mean = words.reduce((s, w) => s + w.confidence, 0) / words.length;
        if (mean < 55 && words.length < 3) continue;
        const { baseline: b, bbox } = line;
        group.push({ words, base: b ? (b.y0 + b.y1) / 2 : bbox.y1 });
      }
      if (group.length) out.push(group);
    }
  return unique(out);
}

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] || 0;
const width = (font, text) => [...text].reduce((s, c) => s + font.widthOfTextAtSize(c, 1), 0) || 0.5;

function bestFamily(words, fonts) {
  const long = words.filter((w) => w.str.length > 3);
  if (long.length < 4) return fonts[0];
  const spread = (pair) => {
    const r = long.map((w) => (w.bbox.x1 - w.bbox.x0) / width(pair[0], w.str));
    const m = r.reduce((s, v) => s + v, 0) / r.length;
    return Math.sqrt(r.reduce((s, v) => s + (v - m) ** 2, 0) / r.length) / m;
  };
  return fonts.map((p) => [spread(p), p]).sort((a, b) => a[0] - b[0])[0][1];
}

function sample(g, box, W, H) {
  const pad = 4,
    x = Math.max(0, box.x0 - pad),
    y = Math.max(0, box.y0 - pad),
    w = Math.min(W, box.x1 + pad) - x,
    h = Math.min(H, box.y1 + pad) - y,
    d = g.getImageData(x, y, w, h).data,
    ring = [[], [], []];
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c += r < 2 || r >= h - 2 ? 1 : Math.max(1, w - 1)) {
      const i = (r * w + c) * 4;
      ring.forEach((l, k) => l.push(d[i + k]));
    }
  const bg = ring.map(median),
    far = (i) => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
  let top = 0;
  for (let i = 0; i < d.length; i += 4) top = Math.max(top, far(i));
  const ink = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < d.length; i += 4)
    if (far(i) > top * 0.65) {
      ink.forEach((_, k) => (ink[k] += d[i + k]));
      count++;
    }
  return { x, y, w, h, bg, ink: ink.map((v) => v / (count || 1)), dense: count / (area(box) || 1) };
}

function blankPaper(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let dark = 0,
    all = 0;
  for (let i = 0; i < d.length; i += 28) {
    all++;
    if (d[i] + d[i + 1] + d[i + 2] < 735) dark++;
  }
  return dark / all < 0.0004;
}

function hidden(page, groups, scale, font) {
  O.stamp(page, (w, h) => {
    const key = page.node.newFontDictionary(font.name, font.ref),
      ops = [L.beginText(), L.setTextRenderingMode(L.TextRenderingMode.Invisible)];
    for (const line of groups.flat())
      for (const word of line.words) {
        const box = word.bbox,
          size = Math.max(3, ((box.y1 - box.y0) / scale) * 1.15),
          squeeze = ((box.x1 - box.x0) / scale / (width(font, word.str) * size)) * 100;
        ops.push(
          L.setFontAndSize(key, size),
          L.setCharacterSqueeze(Math.max(20, Math.min(400, squeeze))),
          L.setTextMatrix(1, 0, 0, 1, box.x0 / scale, h - line.base / scale),
          L.showText(font.encodeText(word.str + ' ')),
        );
      }
    page.pushOperators(...ops, L.endText());
  });
}

async function rebuild(doc, page, groups, scale, canvas, fonts) {
  const g = canvas.getContext('2d', { willReadFrequently: true }),
    words = groups.flat().flatMap((l) => l.words),
    family = bestFamily(words, fonts);
  for (const w of words) w.look = sample(g, w.bbox, canvas.width, canvas.height);
  const usual = median(words.map((w) => w.look.dense));
  for (const { look } of words) {
    g.fillStyle = `rgb(${look.bg.join(',')})`;
    g.fillRect(look.x, look.y, look.w, look.h);
  }
  const s = Math.min(1, 200 / 72 / scale),
    small = document.createElement('canvas');
  small.width = Math.round(canvas.width * s);
  small.height = Math.round(canvas.height * s);
  const k = small.getContext('2d');
  k.imageSmoothingQuality = 'high';
  k.drawImage(canvas, 0, 0, small.width, small.height);
  const back = blankPaper(small)
    ? null
    : await doc.embedJpg(await (await O.toBlob(small, 'image/jpeg', 0.85)).arrayBuffer());

  const drawn = [];
  for (const group of groups) {
    const rows = group.map((line) => {
      const bold = median(line.words.map((w) => w.look.dense)) > usual * 1.3,
        font = family[bold ? 1 : 0],
        real = line.words.reduce((t, w) => t + w.bbox.x1 - w.bbox.x0, 0),
        natural = line.words.reduce((t, w) => t + width(font, w.str), 0);
      return { ...line, font, size: real / natural / scale };
    });
    const usualSize = median(rows.map((r) => r.size)),
      left = Math.min(...rows.map((r) => r.words[0].bbox.x0)) / scale,
      right = Math.max(...rows.map((r) => r.words.at(-1).bbox.x1)) / scale,
      snap = (v, to) => (Math.abs(v - to) < usualSize * 0.35 ? to : v);
    for (const r of rows) {
      if (Math.abs(r.size - usualSize) < usualSize * 0.14) r.size = usualSize;
      r.size = Math.round(r.size * 4) / 4;
      const c = [0, 1, 2].map((i) => median(r.words.map((w) => w.look.ink[i])));
      r.color = Math.max(...c) < 95 ? [0, 0, 0] : c.map((v) => v / 255);
      r.text = r.words.map((w) => w.str).join(' ');
      const x0 = snap(r.words[0].bbox.x0 / scale, left),
        x1 = snap(r.words.at(-1).bbox.x1 / scale, right),
        gap = (x1 - x0 - width(r.font, r.text) * r.size) / Math.max(1, r.words.length - 1);
      r.x = x0;
      r.gap = Math.max(-0.12 * r.size, Math.min(r.size, gap));
      drawn.push(r);
    }
  }
  page.node.set(N('Contents'), doc.context.obj([]));
  page.node.set(N('Resources'), doc.context.obj({}));
  O.stamp(page, (w, h) => {
    if (back) page.drawImage(back, { x: 0, y: 0, width: w, height: h });
    const keys = new Map(),
      ops = [L.beginText()];
    for (const r of drawn) {
      if (!keys.has(r.font)) keys.set(r.font, page.node.newFontDictionary(r.font.name, r.font.ref));
      ops.push(
        L.setFillingRgbColor(...r.color),
        L.setFontAndSize(keys.get(r.font), r.size),
        L.setWordSpacing(r.gap),
        L.setTextMatrix(1, 0, 0, 1, r.x, h - r.base / scale),
        L.showText(r.font.encodeText(r.text)),
      );
    }
    page.pushOperators(...ops, L.endText());
  });
}

export async function recognize(
  doc,
  pdf,
  { pages, mode = 'busca', lang = 'ambos', straight = true, all, tick } = {},
) {
  const F = L.StandardFonts,
    text = [],
    todo = [];
  for (const i of pages || [...Array(pdf.numPages).keys()])
    if (all || !(await hasText(pdf, i + 1))) todo.push(i);
  if (!todo.length) return { count: 0, text };
  tick?.('Preparando leitura', 0);
  const w = await worker(lang);
  try {
    const plain = await doc.embedFont(F.Helvetica);
    const fonts =
      mode === 'editar'
        ? [
            [plain, await doc.embedFont(F.HelveticaBold)],
            [await doc.embedFont(F.TimesRoman), await doc.embedFont(F.TimesRomanBold)],
            [await doc.embedFont(F.Courier), await doc.embedFont(F.CourierBold)],
          ]
        : [];
    for (const [k, i] of todo.entries()) {
      tick?.(`Lendo página ${i + 1} (${k + 1} de ${todo.length})`, k / todo.length);
      const page = doc.getPage(i),
        v = O.visual(page),
        dpi = Math.min(300, (4200 / Math.max(v.w, v.h)) * 72);
      let canvas = await O.renderPage(pdf, i + 1, dpi / 72, { annotationMode: 0, intent: 'print' });
      if (straight && mode === 'editar') canvas = O.enhance(canvas, 'original', true);
      const { data } = await w.recognize(canvas, {}, { blocks: true, text: true }),
        groups = linesOf(data);
      text.push({
        page: i + 1,
        text: groups.map((g) => g.map((l) => l.words.map((w) => w.text).join(' ')).join('\n')).join('\n\n'),
      });
      if (!groups.length || mode === 'txt') continue;
      for (const word of groups.flat().flatMap((l) => l.words)) word.str = O.latin(plain, word.text.trim());
      const scale = canvas.width / v.w;
      if (mode === 'editar') await rebuild(doc, page, groups, scale, canvas, fonts);
      else hidden(page, groups, scale, plain);
      canvas.width = canvas.height = 0;
    }
  } finally {
    await w.terminate();
  }
  if (mode === 'editar') O.gc(doc);
  return { count: todo.length, text };
}

export async function recognizeBytes(bytes, password, options) {
  const doc = await L.PDFDocument.load(bytes, { password: password || undefined, updateMetadata: false }),
    pdf = await O.openBytes(bytes, password);
  try {
    const r = await recognize(doc, pdf, options);
    return { ...r, bytes: r.count ? await O.save(doc) : null };
  } finally {
    pdf.destroy();
  }
}
