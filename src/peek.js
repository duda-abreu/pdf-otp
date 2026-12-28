import { $, h } from './util.js';
import { renderPage } from './pdfjs.js';
import { pageRows } from './rows.js';

const KINDS = [
  ['fig', 'Figura', '[Ff]iguras?|FIGURAS?|[Ff]igures?|FIGURE|[Ff]igs?\\.?'],
  ['tab', 'Tabela', '[Tt]abelas?|TABELAS?|[Tt]ables?|TABLE|[Tt]abs?\\.'],
  ['qua', 'Quadro', '[Qq]uadros?|QUADROS?'],
  ['gra', 'Gráfico', '[Gg]ráficos?|GRÁFICOS?'],
  ['alg', 'Algoritmo', '[Aa]lgoritmos?|ALGORITMO|[Aa]lgorithms?|ALGORITHM'],
  ['teo', 'Teorema', '[Tt]eoremas?|TEOREMA|[Tt]heorems?|THEOREM'],
  ['lem', 'Lema', '[Ll]emas?|LEMA|[Ll]emmas?|LEMMA'],
  ['def', 'Definição', '[Dd]efiniç(?:ão|ões)|DEFINIÇÃO|[Dd]efinitions?'],
  ['pro', 'Proposição', '[Pp]roposiç(?:ão|ões)|[Pp]ropositions?'],
  ['cor', 'Corolário', '[Cc]orolários?|[Cc]orollar(?:y|ies)'],
  ['exe', 'Exemplo', '[Ee]xemplos?|EXEMPLO|[Ee]xamples?'],
  ['equ', 'Equação', '[Ee]quaç(?:ão|ões)|[Ee]quations?|[Ee]qs?\\.'],
  ['sec', 'Seção', '[Ss]eç(?:ão|ões)|[Ss]ections?|[Ss]ec\\.|[Cc]apítulos?|[Cc]hapters?'],
];
const NUM = '(\\d+(?:\\.\\d+)*(?:[a-z](?![a-zà-ú]))?|[A-Z](?:\\.\\d+)+)',
  EDGE = '(?<![A-Za-zÀ-ú])',
  WORDS = KINDS.map(([k, name, re]) => ({
    k,
    name,
    use: new RegExp(`${EDGE}(?:${re})\\s*\\(?${NUM}\\)?`, 'g'),
    own: new RegExp(`^\\s*(?:${re})\\s*\\(?${NUM}\\)?\\s*([.:|–—-]?)`),
  })),
  CITE = /\[(\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*)\]/g,
  NAME = /([A-ZÀ-Ú][A-Za-zÀ-ú'’-]{2,})([^()\d]{0,60}?)[,\s(]+((?:19|20)\d{2})[a-z]?(?!\d)/g,
  LEADER = /(\.\s?){4,}|…{2,}|\s\d+\s*$/,
  BIB = /^\s*(\d+\.?\s*)?(refer[êe]ncias|references|bibliografia|bibliography)\b/i;

export function refAt(text, at) {
  const inside = (m) => at >= m.index && at <= m.index + m[0].length;
  for (const w of WORDS)
    for (const m of text.matchAll(w.use))
      if (inside(m)) return { k: w.k, name: w.name, id: m[1].replace(/(\d)[a-z]$/, '$1') };
  for (const m of text.matchAll(CITE))
    if (inside(m)) {
      let best = null;
      for (const d of m[1].matchAll(/\d+/g)) {
        const mid = m.index + 1 + d.index + d[0].length / 2,
          far = Math.abs(mid - at);
        if (!best || far < best.far) best = { far, id: d[0] };
      }
      return { k: 'cit', name: 'Referência', id: best.id };
    }
  for (const m of text.matchAll(NAME))
    if (inside(m)) return { k: 'aut', id: m[3], names: (m[1] + m[2]).match(/[A-ZÀ-Ú][A-Za-zÀ-ú'’-]{2,}/g) };
  return null;
}

const cache = new WeakMap();
const index = (pdf) => {
  if (!cache.has(pdf))
    cache.set(
      pdf,
      (async () => {
        const pages = [];
        for (let n = 1; n <= pdf.numPages; n++) pages.push(await pageRows(pdf, n));
        const rows = pages.flatMap((p) => p.rows);
        return { pages, rows, bib: rows.findLastIndex((r) => BIB.test(r.text) && r.text.trim().length < 40) };
      })(),
    );
  return cache.get(pdf);
};

export async function resolve(pdf, ref, from) {
  const { pages, rows, bib } = await index(pdf);
  let best = null;
  const take = (r, score) => {
    if (score > 0 && (!best || score > best.score)) best = { r, score };
  };
  const id = ref.id.replace(/\./g, '\\.');
  if (ref.k === 'cit') {
    const own = new RegExp(`^\\s*\\[${id}\\]`),
      loose = new RegExp(`^\\s*${id}\\.?\\s+[A-ZÀ-Ú]`);
    rows.forEach((r, i) => {
      if (own.test(r.text)) take(r, (i > bib && bib >= 0 ? 5 : 2) + i / rows.length);
      else if (bib >= 0 && i > bib && loose.test(r.text)) take(r, 1);
    });
  } else if (ref.k === 'aut') {
    if (bib < 0) return null;
    const own = new RegExp(
      `^\\s*(${ref.names.map((x) => x.replace(/[^\wÀ-ú]/g, '.')).join('|')})(?![A-Za-zÀ-ú])`,
      'i',
    );
    for (let i = bib + 1; i < rows.length; i++)
      if (own.test(rows[i].text)) {
        const near = rows
          .slice(i, i + 6)
          .map((r) => r.text)
          .join(' ');
        if (near.includes(ref.id))
          take({ ...rows[i], who: own.exec(rows[i].text)[1] }, 5 - near.indexOf(ref.id) / 400);
      }
  } else if (ref.k === 'equ') {
    const own = new RegExp(`\\(${id}\\)\\s*$`);
    for (const r of rows) if (own.test(r.text)) take(r, r.text.trim().length < 90 ? 3 : 1);
  } else {
    const kind = WORDS.find((w) => w.k === ref.k),
      head = new RegExp(`^\\s*${id}\\.?\\s+[A-ZÀ-Ú]`);
    for (const r of rows) {
      const m = kind.own.exec(r.text),
        list = LEADER.test(r.text) && r.text.length > 12 ? 3 : 0;
      if (m && m[1] === ref.id)
        take(r, (m[2] ? 5 : r.text.trim().length <= m[0].trim().length + 1 ? 4 : 1.5) - list);
      else if (ref.k === 'sec' && head.test(r.text) && r.text.length < 120) take(r, 2 + r.h / 20 - list);
    }
  }
  if (!best) return null;
  const { r } = best;
  if (from?.n === r.n) {
    const own = from.text.indexOf(r.text.trim().slice(0, 18));
    if (own >= 0 && from.at >= own && from.at <= own + 18) return null;
  }
  const page = pages[r.n - 1];
  return { who: r.who, n: r.n, y: r.y, h: r.h, page, side: { fig: 'above', gra: 'above' }[ref.k] || 'below' };
}

export async function fromDest(pdf, hash) {
  let to = unescape(hash);
  try {
    to = JSON.parse(to);
  } catch {}
  const d = Array.isArray(to) ? to : await pdf.getDestination(to);
  if (!d) return null;
  const n = (typeof d[0] === 'object' ? await pdf.getPageIndex(d[0]) : d[0]) + 1,
    vp = (await pdf.getPage(n)).getViewport({ scale: 1 }),
    at = d[1]?.name === 'XYZ' ? d[3] : /^FitB?H$/.test(d[1]?.name) ? d[2] : null,
    y = typeof at === 'number' ? vp.convertToViewportPoint(0, at)[1] : 0;
  return { n, y, h: 0, page: { w: vp.width, h: vp.height }, side: 'below' };
}

export class Peek {
  constructor(hooks) {
    this.hooks = hooks;
    this.box = h(
      'div',
      { id: 'peek', role: 'dialog', 'aria-label': 'Prévia', hidden: true },
      h(
        'header',
        {},
        (this.name = h('b')),
        (this.where = h('span')),
        h('button', { onclick: () => this.go() }, 'Ir para lá'),
      ),
      (this.view = h('div', { class: 'pv', tabIndex: 0 })),
    );
    document.body.append(this.box);
    this.box.addEventListener('pointerenter', () => clearTimeout(this.off));
    this.box.addEventListener('pointerleave', () => this.leave());
    addEventListener('pointerdown', (e) => this.box.contains(e.target) || this.hide(), true);
    addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || this.box.hidden) return;
        e.stopPropagation();
        this.hide();
      },
      true,
    );
  }
  watch(e, find) {
    if (this.box.contains(e.target)) return;
    clearTimeout(this.on);
    const at = { x: e.clientX, y: e.clientY };
    if (!this.box.hidden && Math.hypot(at.x - this.at.x, at.y - this.at.y) > 14) this.leave();
    if (e.buttons) return;
    this.on = setTimeout(async () => {
      const job = (this.job = {}),
        pdf = this.hooks.pdf();
      const got = await find();
      if (!got || !pdf || job !== this.job) return;
      let spot, title;
      if (got.hash) {
        spot = await fromDest(pdf, got.hash).catch(() => null);
        title = got.title || 'Link';
      } else {
        const ref = refAt(got.text, got.at);
        if (!ref) return;
        spot = await resolve(pdf, ref, got);
        title =
          ref.k === 'cit'
            ? `Referência [${ref.id}]`
            : ref.k === 'aut'
              ? `${spot?.who}, ${ref.id}`
              : `${ref.name} ${ref.id}`;
      }
      if (spot && job === this.job) this.show(pdf, spot, title, at);
    }, 320);
  }
  leave() {
    clearTimeout(this.on);
    clearTimeout(this.off);
    this.job = null;
    this.off = setTimeout(() => this.hide(), 280);
  }
  hide() {
    clearTimeout(this.on);
    clearTimeout(this.off);
    this.job = null;
    this.box.hidden = true;
    this.view.replaceChildren();
  }
  async show(pdf, spot, title, at) {
    clearTimeout(this.off);
    const W = Math.min(640, innerWidth - 24),
      H = Math.min(400, Math.round(innerHeight * 0.55)),
      k = (W - 16) / spot.page.w,
      job = this.job,
      c = await renderPage(pdf, spot.n, k * Math.min(2, Math.max(1.25, devicePixelRatio)), {
        annotationMode: 1,
      });
    if (job !== this.job || !document.body.contains(this.box)) return;
    this.spot = spot;
    this.at = at;
    this.name.textContent = title;
    this.where.textContent = 'página ' + spot.n;
    c.style.width = W - 16 + 'px';
    const mark = h('i', {
      style: { top: (spot.y - spot.h) * k + 'px', height: spot.h * 1.3 * k + 'px' },
      hidden: !spot.h,
    });
    this.view.replaceChildren(h('div', { class: 'pg' }, c, mark));
    this.box.hidden = false;
    this.box.style.width = W + 'px';
    this.view.style.height = H + 'px';
    this.view.scrollTop = spot.side === 'above' ? spot.y * k - H + 46 : (spot.y - spot.h) * k - 18;
    const full = this.box.offsetHeight,
      below = at.y + 20 + full < innerHeight - 8;
    this.box.style.left = Math.max(12, Math.min(innerWidth - W - 12, at.x - W / 2)) + 'px';
    this.box.style.top = (below ? at.y + 20 : Math.max(8, at.y - full - 20)) + 'px';
  }
  open(pdf, n, title, at) {
    this.job = {};
    return pdf.getPage(n).then((p) => {
      const v = p.getViewport({ scale: 1 });
      return this.show(pdf, { n, y: 0, h: 0, page: { w: v.width, h: v.height }, side: 'below' }, title, at);
    });
  }
  go() {
    const { n, y, page } = this.spot;
    this.hide();
    this.hooks.go(n, y / page.h);
  }
}

export function textUnder(e) {
  const span = e.target.closest?.('.textLayer span');
  if (!span) return null;
  const c = document.caretPositionFromPoint?.(e.clientX, e.clientY),
    r = c ? [c.offsetNode, c.offset] : null;
  if (!r || !span.contains(r[0])) return null;
  const layer = span.closest('.textLayer'),
    all = [...layer.querySelectorAll('span[role=presentation], br')],
    own = r[0].parentElement.closest('span[role=presentation]'),
    i = all.indexOf(own);
  if (i < 0) return null;
  const lead = document.createRange();
  lead.setStart(own, 0);
  lead.setEnd(...r);
  const str = (x) => (x.tagName === 'BR' ? ' ' : x.textContent),
    before = all
      .slice(Math.max(0, i - 6), i)
      .map(str)
      .join(''),
    after = all
      .slice(i + 1, i + 7)
      .map(str)
      .join('');
  return {
    text: before + own.textContent + after,
    at: before.length + lead.toString().length,
    n: +layer.closest('.page').dataset.pageNumber,
  };
}
