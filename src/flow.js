import { h, icon, store, toast } from './util.js';
import { analyse, paragraphs } from './ops.js';
import { renderPage } from './pdfjs.js';

const FACES = {
  serif: ['Com serifa', "Georgia, 'Times New Roman', serif"],
  sans: ['Sem serifa', "Inter, 'Segoe UI', system-ui, sans-serif"],
  larga: ['Letras abertas', "Verdana, 'DejaVu Sans', sans-serif"],
};
const same = (s) => s.trim().toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');

function gutter(a) {
  const it = a.items.filter((i) => i.s.trim() && Math.abs(i.ang) < 0.1),
    total = it.reduce((s, i) => s + i.s.length, 0);
  if (total < 400) return null;
  let best = null;
  for (let x = a.w * 0.35; x <= a.w * 0.65; x += 3) {
    let l = 0,
      r = 0,
      over = 0;
    for (const i of it)
      if (i.x + i.w <= x) l += i.s.length;
      else if (i.x >= x) r += i.s.length;
      else over += i.s.length;
    if (l > total * 0.25 && r > total * 0.25 && over < total * 0.2 && (!best || over < best.over))
      best = { x, over, to: x };
    else if (best && over === best.over && best.to === x - 3) best.to = x;
  }
  if (!best) return null;
  const x = (best.x + best.to) / 2,
    left = it.filter((i) => i.x + i.w <= x),
    lines = new Set(left.map((i) => Math.round(i.y))),
    wide = [...lines].filter(
      (y) => left.filter((i) => Math.round(i.y) === y).reduce((s, i) => s + i.w, 0) > a.w * 0.2,
    );
  return wide.length > lines.size * 0.5 ? x : null;
}

function split(a) {
  const x = gutter(a);
  if (!x) return [a];
  const parts = [];
  let l = [],
    r = [];
  const shut = () => {
    for (const lines of [l, r]) if (lines.length) parts.push({ ...a, lines, pics: [] });
    l = [];
    r = [];
  };
  for (const line of a.lines) {
    const cross = line.cells.some((c) => c.x0 < x - 4 && c.x1 > x + 4);
    if (cross) {
      const last = parts.at(-1);
      if (l.length || r.length || !last?.full) {
        shut();
        parts.push({ ...a, lines: [line], pics: [], full: true });
      } else last.lines.push(line);
      continue;
    }
    const L = line.cells.filter((c) => c.x1 <= x + 4),
      R = line.cells.filter((c) => c.x1 > x + 4);
    if (L.length) l.push({ ...line, cells: L });
    if (R.length) r.push({ ...line, cells: R });
  }
  shut();
  return parts;
}

function blocks(a, skip) {
  a.lines = a.lines.filter((l) => {
    const edge = l.y < a.h * 0.09 || l.y > a.h * 0.92,
      t = l.cells.map((c) => c.text).join(' ');
    return !(
      edge &&
      (/^\W*(p[áa]g(ina)?\.?\s*)?\d{1,4}(\s*(de|\/)\s*\d+)?\W*$/i.test(t) || skip.has(same(t)))
    );
  });
  const out = [];
  for (const part of split(a))
    for (const b of paragraphs({ ...part, pics: [] })) {
      const p = out.at(-1);
      if (
        p?.runs &&
        b.runs &&
        !p.level &&
        !b.level &&
        !b.bullet &&
        /[a-zà-ú,;-]$/.test(p.text) &&
        /^[a-zà-ú]/.test(b.text)
      ) {
        const cut = /[a-zà-ú]-$/.test(p.text),
          last = p.runs.at(-1);
        last.t = cut ? last.t.trimEnd().slice(0, -1) : last.t.trimEnd() + ' ';
        p.runs.push(...b.runs);
        p.text += b.text;
      } else out.push(b);
    }
  for (const i of a.pics) {
    const at = out.findIndex((b) => b.y > i.y + 4 && (b.x0 == null || (b.x0 < i.x + i.w && b.x1 > i.x)));
    out.splice(at < 0 ? out.length : at, 0, { pic: i, y: i.y });
  }
  return out;
}

function holes(a) {
  const out = [];
  for (const part of split(a)) {
    const x0 = Math.min(...part.lines.map((l) => l.cells[0].x0)),
      x1 = Math.max(...part.lines.map((l) => l.cells.at(-1).x1)),
      wide = part.lines.length > 2 ? [x0, x1] : [a.w * 0.08, a.w * 0.92];
    part.lines.forEach((l, i) => {
      const from = i ? part.lines[i - 1].y + part.lines[i - 1].size * 0.35 : l.y,
        to = l.y - l.size;
      if (to - from < 40) return;
      const box = { x: Math.max(0, wide[0] - 6), y: from, w: wide[1] - wide[0] + 12, h: to - from };
      if (!a.pics.some((p) => p.y < to && p.y + p.h > from && p.x < box.x + box.w && p.x + p.w > box.x))
        out.push(box);
    });
  }
  return out;
}
async function sketches(pdf, n, a) {
  const list = holes(a);
  if (!list.length) return;
  const S = 2,
    page = await renderPage(pdf, n, S);
  for (const b of list) {
    const w = Math.round(b.w * S),
      hh = Math.round(b.h * S),
      { data } = page.getContext('2d').getImageData(Math.round(b.x * S), Math.round(b.y * S), w, hh);
    let top = hh,
      end = 0;
    for (let y = 0; y < hh; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i] + data[i + 1] + data[i + 2] < 720) {
          top = Math.min(top, y);
          end = y;
          break;
        }
      }
    if (end - top < 24) continue;
    const c = h('canvas', { width: w, height: end - top + 9 });
    c.getContext('2d').drawImage(page, -Math.round(b.x * S), -Math.round(b.y * S) - top + 4);
    a.pics.push({ x: b.x, y: b.y + top / S, w: b.w, h: (end - top) / S, node: c });
  }
}

function draw(list, urls) {
  const main = {};
  list.forEach((b) => b.runs && (main[Math.round(b.size)] = (main[Math.round(b.size)] || 0) + b.text.length));
  return list.map((b) => {
    if (b.pic?.node) return b.pic.node;
    if (b.pic) {
      const u = URL.createObjectURL(new Blob([b.pic.data], { type: 'image/jpeg' }));
      urls.push(u);
      return h('img', { src: u, alt: '', width: Math.round(b.pic.w * 1.35) });
    }
    if (b.table)
      return h(
        'div',
        { class: 'tb' },
        h(
          'table',
          {},
          b.table.map((r) =>
            h(
              'tr',
              {},
              r.map((c) => h('td', {}, c)),
            ),
          ),
        ),
      );
    const kids = b.runs.map((r) => {
      const t = r.t.replace(/\t/g, '  ');
      return r.b && !b.level ? h('b', {}, r.i ? h('i', {}, t) : t) : r.i ? h('i', {}, t) : t;
    });
    return h(
      b.level ? 'h' + (b.level + 1) : 'p',
      { class: b.align === 'center' ? 'c' : b.bullet ? 'bl' : '' },
      ...kids,
    );
  });
}

export class Flow {
  constructor(host, sub, hooks) {
    Object.assign(this, { host, sub, hooks, current: 1 });
    host.addEventListener('scroll', () => {
      if (this.wait) return;
      this.wait = requestAnimationFrame(() => {
        this.wait = 0;
        this.where();
      });
    });
  }
  async open(pdf, page) {
    this.close();
    this.pdf = pdf;
    this.cfg = { size: 19, face: 'serif', width: 700, gap: 1.65, ...(await store.get('flow', {})) };
    this.edges = new Map();
    this.urls = [];
    this.secs = Array.from({ length: pdf.numPages }, (_, i) =>
      h('section', { 'data-n': i + 1 }, h('small', {}, 'Página ' + (i + 1)), h('div', { class: 'wait' })),
    );
    this.host.replaceChildren(h('article', {}, this.secs));
    this.bar();
    this.style();
    this.io = new IntersectionObserver(
      (es) => es.forEach((e) => e.isIntersecting && this.fill(+e.target.dataset.n)),
      {
        root: this.host,
        rootMargin: '1200px',
      },
    );
    await this.fill(page);
    if (this.pdf !== pdf) return;
    this.goto(page);
    this.secs.forEach((s) => this.io.observe(s));
  }
  close() {
    this.io?.disconnect();
    this.urls?.forEach((u) => URL.revokeObjectURL(u));
    this.pdf = null;
    this.secs = [];
    this.host.replaceChildren();
  }
  edge(n) {
    if (n < 1 || n > this.pdf.numPages) return [];
    if (!this.edges.has(n))
      this.edges.set(
        n,
        this.pdf.getPage(n).then(async (p) => {
          const vp = p.getViewport({ scale: 1 }),
            rows = {};
          for (const i of (await p.getTextContent()).items) {
            const y = vp.convertToViewportPoint(i.transform[4], i.transform[5])[1];
            if (i.str.trim() && (y < vp.height * 0.09 || y > vp.height * 0.92))
              (rows[Math.round(y)] ||= []).push(i.str);
          }
          return Object.values(rows).map((r) => same(r.join(' ')));
        }),
      );
    return this.edges.get(n);
  }
  fill(n) {
    const s = this.secs[n - 1];
    return (s.job ||= this.make(n, s).catch((e) => {
      console.error(e);
      s.querySelector('.wait')?.replaceWith(h('p', { class: 'off' }, 'Não consegui ler esta página.'));
    }));
  }
  async make(n, s) {
    const pdf = this.pdf,
      [a, ...near] = await Promise.all([
        analyse(pdf, n, 1),
        ...[n - 2, n - 1, n + 1, n + 2].map((k) => this.edge(k)),
      ]);
    if (this.pdf !== pdf) return;
    await sketches(pdf, n, a);
    if (this.pdf !== pdf) return;
    const list = blocks(a, new Set(near.flat())),
      words = list.some((b) => b.runs || b.table);
    let body;
    if (words) body = draw(list, this.urls);
    else {
      const c = await renderPage(pdf, n, 1.6);
      if (this.pdf !== pdf) return;
      body = [
        c,
        a.pics.length || a.items.length
          ? h(
              'p',
              { class: 'off' },
              'Página sem texto. ',
              h('button', { onclick: () => this.hooks.scan() }, 'Reconhecer texto (OCR)'),
            )
          : '',
      ];
    }
    s.replaceChildren(
      h(
        'small',
        {},
        'Página ' + n,
        words ? h('button', { onclick: (e) => this.hooks.look(n, e) }, 'Ver original') : '',
      ),
      ...body,
    );
  }
  where() {
    const top = this.host.getBoundingClientRect().top + 90,
      s = this.secs.findLast((x) => x.getBoundingClientRect().top <= top) || this.secs[0];
    if (!s) return;
    const n = +s.dataset.n;
    if (n === this.current) return;
    this.current = n;
    this.hooks.page(n);
    this.hooks.ui();
  }
  goto(n) {
    const s = this.secs[n - 1];
    if (!s) return;
    this.current = n;
    const go = () =>
      (this.host.scrollTop += s.getBoundingClientRect().top - this.host.getBoundingClientRect().top - 12);
    go();
    this.fill(n).then(() => this.pdf && this.current === n && go());
  }
  style() {
    const a = this.host.firstChild?.style;
    if (!a) return;
    a.fontSize = this.cfg.size + 'px';
    a.fontFamily = FACES[this.cfg.face][1];
    a.maxWidth = this.cfg.width + 'px';
    a.lineHeight = this.cfg.gap;
  }
  set(k, v) {
    const n = this.current,
      s = this.secs[n - 1],
      from = s.getBoundingClientRect(),
      part = (this.host.getBoundingClientRect().top - from.top) / (from.height || 1);
    this.cfg[k] = v;
    store.set('flow', this.cfg).catch(() => {});
    this.style();
    const to = s.getBoundingClientRect();
    this.host.scrollTop += to.top + part * to.height - this.host.getBoundingClientRect().top;
    this.out.textContent = Math.round(this.cfg.size);
    this.hooks.ui();
  }
  size(d) {
    this.set('size', d ? Math.max(13, Math.min(40, Math.round(this.cfg.size) + d)) : 19);
  }
  async copy() {
    await this.fill(this.current);
    const t = [...this.secs[this.current - 1].children].slice(1).map((e) => e.innerText);
    await navigator.clipboard.writeText(t.join('\n\n'));
    toast('Texto da página copiado');
  }
  bar() {
    const choose = (label, k, opts) =>
      h(
        'label',
        {},
        label,
        h(
          'select',
          { onchange: (e) => this.set(k, isNaN(e.target.value) ? e.target.value : +e.target.value) },
          opts.map(([v, t]) => h('option', { value: v, selected: this.cfg[k] === v }, t)),
        ),
      );
    this.sub.hidden = false;
    this.sub.replaceChildren(
      h('button', {
        title: 'Letra menor (Ctrl -)',
        'aria-label': 'Letra menor',
        html: icon('minus'),
        onclick: () => this.size(-1),
      }),
      (this.out = h('span', { 'aria-label': 'Tamanho da letra' }, String(Math.round(this.cfg.size)))),
      h('button', {
        title: 'Letra maior (Ctrl +)',
        'aria-label': 'Letra maior',
        html: icon('plus'),
        onclick: () => this.size(1),
      }),
      choose(
        'Letra',
        'face',
        Object.entries(FACES).map(([k, [t]]) => [k, t]),
      ),
      choose('Largura', 'width', [
        [560, 'Estreita'],
        [700, 'Média'],
        [900, 'Larga'],
        [9999, 'Janela inteira'],
      ]),
      choose('Entre linhas', 'gap', [
        [1.4, 'Justo'],
        [1.65, 'Normal'],
        [2, 'Folgado'],
      ]),
      h('button', { class: 't', html: icon('copy') + 'Copiar página', onclick: () => this.copy() }),
    );
  }
}
