import * as L from '../vendor/pdf-lib.js';
import { Engine, PageModel, StdFont, f, mul, inv, apply, rgb, joinUndo, gc } from './engine.js';
import { pdfjs, openPdf, toBlob } from './pdfjs.js';
import { h, icon, toast, dialog, pick, store } from './util.js';
import { find, families } from './sysfonts.js';

const { PDFName, PDFString, PDFHexString, PDFArray, PDFRef } = L;
const MM = 25.4 / 72;
const SHAPES = ['rect', 'oval', 'line', 'arrow'];

export class Editor {
  constructor(host, sub, hooks) {
    this.host = host;
    this.sub = sub;
    this.hooks = hooks;
    this.stack = [];
    this.redos = [];
    this.shape = { stroke: '#b9487d', width: 2, fill: false };
    host.addEventListener('scroll', () => {
      clearTimeout(this.st);
      this.st = setTimeout(() => this.hooks.ui(), 60);
    });
    host.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey) {
          e.preventDefault();
          this.zoom(this.scale * Math.exp(-e.deltaY / 400));
        }
      },
      { passive: false },
    );
    addEventListener('keydown', (e) => {
      if (host.hidden) return;
      if (e.key === 'Escape') {
        if (this.cur) this.commit();
        else {
          this.deselect();
          this.setTool('text');
        }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel && !this.cur) {
        e.preventDefault();
        this.deleteImage();
      }
    });
    document.addEventListener('selectionchange', () => {
      if (this.cur) {
        const r = this.range();
        if (r) {
          this.cur.sel = r;
          this.syncBar();
        }
      }
    });
  }

  async open(bytes, password, page, scale) {
    this.close();
    this.src = bytes;
    this.password = password;
    this.doc = await L.PDFDocument.load(bytes, {
      password: password || undefined,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
    this.eng = new Engine(this.doc);
    this.dirty = false;
    this.stack = [];
    this.redos = [];
    this.tool = 'text';
    this.fit = null;
    this.scanned = false;
    this.scale = Math.min(4, Math.max(0.2, scale || 1.2));
    this.pages = this.doc.getPages().map((p, i) => ({ p, i, red: [] }));
    this.host.replaceChildren(
      ...this.pages.map((pg) => {
        pg.ly = h('div', { class: 'ly' });
        pg.cv = h('canvas');
        pg.el = h('div', { class: 'ep' }, pg.cv, pg.ly);
        pg.el.pg = pg;
        pg.ly.addEventListener('pointerdown', (e) => this.down(e, pg));
        return pg.el;
      }),
    );
    this.size();
    this.io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          e.target.pg.vis = e.isIntersecting;
          if (e.isIntersecting) this.render(e.target.pg);
        }),
      { root: this.host, rootMargin: '500px' },
    );
    this.goto(page);
    this.pages.forEach((pg) => this.io.observe(pg.el));
    this.bar();
  }

  close() {
    this.io?.disconnect();
    this.cur = null;
    this.sel = null;
    this.pages?.forEach((pg) => pg.pdf?.destroy());
    this.pages = null;
    this.host.replaceChildren();
  }

  dims(pg) {
    const c = pg.p.getCropBox(),
      r = pg.p.getRotation().angle;
    return r % 180 ? [c.height, c.width] : [c.width, c.height];
  }
  size() {
    for (const pg of this.pages) {
      const [w, hh] = this.dims(pg);
      pg.el.style.width = w * this.scale + 'px';
      pg.el.style.height = hh * this.scale + 'px';
    }
  }
  get current() {
    if (!this.pages) return 1;
    const m = this.host.scrollTop + this.host.clientHeight * 0.4;
    let n = 0;
    for (const pg of this.pages) if (pg.el.offsetTop <= m) n = pg.i;
    return n + 1;
  }
  goto(n) {
    const pg = this.pages[n - 1];
    if (pg) this.host.scrollTop = pg.el.offsetTop - 14;
  }

  async zoom(v) {
    await this.commit();
    const [w, hh] = this.dims(this.pages[this.current - 1]),
      W = this.host.clientWidth - 40,
      H = this.host.clientHeight - 32;
    const s =
      v === 'page-width'
        ? W / w
        : v === 'page-fit'
          ? Math.min(W / w, H / hh)
          : v === 'auto'
            ? Math.min(1.6, W / w)
            : v === 'page-actual'
              ? 96 / 72
              : +v;
    if (!s) return;
    this.fit = +v ? null : v;
    const top = this.host.scrollTop,
      at = this.pages.find((pg) => pg.el.offsetTop + pg.el.offsetHeight > top) || this.pages[0],
      gap = top - at.el.offsetTop,
      part = gap > 0 ? gap / at.el.offsetHeight : 0;
    this.scale = Math.min(6, Math.max(0.2, s));
    this.size();
    this.host.scrollTop = at.el.offsetTop + (gap > 0 ? part * at.el.offsetHeight : gap);
    this.hooks.ui();
    clearTimeout(this.zt);
    this.zt = setTimeout(
      () =>
        this.pages?.forEach((pg) => {
          pg.done = false;
          if (pg.vis) this.render(pg);
        }),
      120,
    );
  }

  async render(pg, force) {
    if (pg.done && !force) return pg.job;
    pg.done = true;
    return (pg.job = (pg.job || Promise.resolve())
      .then(async () => {
        if (!this.pages) return;
        const pdf = await openPdf(await this.eng.mini(pg.p), { fontExtraProperties: true });
        const page = await pdf.getPage(1),
          dpr = Math.min(devicePixelRatio || 1, 2),
          vp = page.getViewport({ scale: this.scale });
        const c = document.createElement('canvas');
        c.width = Math.round(vp.width * dpr);
        c.height = Math.round(vp.height * dpr);
        await page.render({
          canvas: c,
          canvasContext: c.getContext('2d', { willReadFrequently: true }),
          viewport: page.getViewport({ scale: this.scale * dpr }),
          annotationMode: 1,
          background: '#fff',
        }).promise;
        const ops = await page.getOperatorList({ annotationMode: 0 });
        if (!this.pages) return pdf.destroy();
        pg.pm = new PageModel(this.eng, pg.p).parse(ops, pdfjs.OPS, (n) =>
          page.commonObjs.has(n) ? page.commonObjs.get(n) : null,
        );
        pg.scan = !pg.pm.blocks.length && pg.pm.images.length > 0;
        if (pg.scan && !this.scanned) {
          this.scanned = true;
          this.bar();
        }
        pg.pm.css = new Map();
        for (const fi of this.eng.fonts.values())
          if (fi.pj && page.commonObjs.has(fi.loaded)) pg.pm.css.set(fi, fi.css);
        pg.vp = vp;
        pg.dpr = dpr;
        pg.cv.replaceWith(c);
        pg.cv = c;
        pg.pdf?.destroy();
        pg.pdf = pdf;
        this.overlay(pg);
      })
      .catch((e) => {
        console.error(e);
        toast(`Página ${pg.i + 1} não carregou para edição.`, 1);
      }));
  }

  view(pg, al, pe, ang) {
    const c = Math.cos(ang),
      s = Math.sin(ang),
      [x, y] = apply(pg.vp.transform, al * c - pe * s, al * s + pe * c);
    const [dx, dy] = [
      pg.vp.transform[0] * c + pg.vp.transform[2] * s,
      pg.vp.transform[1] * c + pg.vp.transform[3] * s,
    ];
    return { x, y, rot: Math.atan2(dy, dx) };
  }
  user(pg, x, y) {
    return apply(inv(pg.vp.transform), x, y);
  }
  pageAngle(pg) {
    return (pg.p.getRotation().angle * Math.PI) / 180;
  }

  overlay(pg) {
    pg.ly.replaceChildren();
    const { pm } = pg,
      s = this.scale,
      area = pg.vp.width * pg.vp.height;
    for (const im of pm.images) {
      const q = [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ].map((p) => apply(mul(im.ctm, pg.vp.transform), ...p)),
        xs = q.map((p) => p[0]),
        ys = q.map((p) => p[1]);
      im.box = [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs) - Math.min(...xs),
        Math.max(...ys) - Math.min(...ys),
      ];
      if (im.box[2] < 4 || im.box[3] < 4 || im.box[2] * im.box[3] > area * 0.85) continue;
      const el = h('div', {
        class: 'im',
        title: 'Clique para mover, trocar ou apagar',
        style: {
          left: im.box[0] + 'px',
          top: im.box[1] + 'px',
          width: im.box[2] + 'px',
          height: im.box[3] + 'px',
        },
      });
      el.addEventListener('pointerdown', (e) => {
        if (this.tool !== 'text') return;
        e.stopPropagation();
        this.commit().then(() => this.select(pg, im));
      });
      pg.ly.append(el);
    }
    for (const b of pm.blocks) {
      const x0 = Math.min(...b.lines.map((l) => l.x0)),
        x1 = Math.max(...b.lines.map((l) => l.x1)),
        top = b.lines[0].pe + b.size * 0.95,
        bot = b.lines.at(-1).pe - b.size * 0.27;
      const v = this.view(pg, x0, top, b.ang);
      const el = h(
        'div',
        {
          class: 'eb',
          style: {
            left: v.x + 'px',
            top: v.y + 'px',
            width: (x1 - x0) * s + 'px',
            height: (top - bot) * s + 'px',
            transform: v.rot ? `rotate(${v.rot}rad)` : '',
          },
        },
        h('span', { class: 'gr', title: 'Arraste para mover', html: icon('grip') }),
      );
      el.addEventListener('pointerdown', (e) => {
        if (this.tool !== 'text' || e.button) return;
        e.stopPropagation();
        e.preventDefault();
        e.target.closest('.gr') ? this.drag(e, pg, b, el) : this.edit(pg, b, e);
      });
      b.el = el;
      pg.ly.append(el);
    }
    for (const r of pg.red) pg.ly.append(this.redBox(r));
    if (pm.invisible && !pm.blocks.length)
      pg.el.title = 'Página escaneada: o texto é imagem. Clique para escrever por cima.';
  }

  drag(e, pg, b, el) {
    this.commit();
    const sx = e.clientX,
      sy = e.clientY;
    let dx = 0,
      dy = 0;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => {
      dx = m.clientX - sx;
      dy = m.clientY - sy;
      el.style.translate = `${dx}px ${dy}px`;
      el.style.boxShadow = '0 0 0 1.5px var(--ac)';
    };
    el.onpointerup = () => {
      el.onpointermove = el.onpointerup = null;
      if (Math.hypot(dx, dy) < 2) return;
      const a = this.user(pg, 0, 0),
        c = this.user(pg, dx, dy);
      this.apply(pg, () => pg.pm.moveBlock(b, c[0] - a[0], c[1] - a[1]));
    };
  }

  async apply(pg, fn) {
    let u;
    try {
      u = await fn();
    } catch (e) {
      console.error(e);
      toast('Mudança não aplicada: ' + e.message, 1);
      return;
    }
    if (!u) return;
    this.push(pg, u);
    await this.render(pg, true);
  }
  push(pg, u) {
    this.stack.push({ pg, ...u });
    this.redos = [];
    this.dirty = true;
    this.bar();
    this.hooks.ui();
  }
  async undo() {
    if (this.cur) {
      this.cancel();
      return;
    }
    const u = this.stack.pop();
    if (!u) return;
    this.deselect();
    u.undo();
    this.redos.push(u);
    this.dirty = true;
    this.bar();
    await this.render(u.pg, true);
  }
  async redo() {
    const u = this.redos.pop();
    if (!u) return;
    this.deselect();
    u.redo();
    this.stack.push(u);
    this.dirty = true;
    this.bar();
    await this.render(u.pg, true);
  }

  near(pg, x, y) {
    let best = null,
      bd = Infinity;
    for (const b of pg.pm.blocks) {
      const x0 = Math.min(...b.lines.map((l) => l.x0)),
        x1 = Math.max(...b.lines.map((l) => l.x1)),
        c = Math.cos(b.ang),
        s = Math.sin(b.ang),
        al = x * c + y * s,
        pe = -x * s + y * c;
      const dx = Math.max(x0 - al, 0, al - x1),
        dy = Math.max(b.lines.at(-1).pe - pe, 0, pe - b.lines[0].pe),
        d = dy + dx * 0.6;
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }
  baseStyle(pg, b) {
    const ang = b ? b.ang : this.pageAngle(pg),
      m = b?.main;
    if (m && !m.font.type3 && (m.font.kind !== 'pdf' || m.font.ref instanceof PDFRef))
      return { ...m, ct: null, fname: null, tr: 0 };
    return {
      font: new StdFont(false, false, false, false),
      size: m?.size || 12,
      lin: [Math.cos(ang), Math.sin(ang), -Math.sin(ang), Math.cos(ang)],
      hx: 1,
      color: m?.color || '#000000',
      raw: null,
      tc: 0,
      tr: 0,
      ct: null,
    };
  }

  async down(e, pg) {
    if (e.button || e.target.closest('.ed,.edw,.box')) return;
    const r = pg.ly.getBoundingClientRect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top;
    if (this.tool !== 'text') {
      e.preventDefault();
      await this.commit();
      return this.rubber(e, pg, x, y);
    }
    e.preventDefault();
    if (this.cur || this.sel) {
      await this.commit();
      this.deselect();
      return;
    }
    await pg.job;
    if (!pg.pm) return;
    const [ux, uy] = this.user(pg, x, y),
      b = this.near(pg, ux, uy),
      st = this.baseStyle(pg, b),
      ang = Math.atan2(st.lin[1], st.lin[0]);
    const c = Math.cos(ang),
      s = Math.sin(ang);
    let al = ux * c + uy * s;
    const pe = -ux * s + uy * c - st.size * 0.3;
    if (b && Math.abs(al - b.left) < st.size * 1.5) al = b.left;
    const v0 = this.view(pg, al, pe, ang),
      room = Math.max(
        60,
        (Math.abs(Math.cos(v0.rot)) > 0.5 ? pg.vp.width - v0.x : pg.vp.height - v0.y) / this.scale - 24,
      );
    this.edit(pg, {
      fresh: true,
      lines: [{ pe, x0: al, x1: al, ch: [] }],
      x0: al,
      left: al,
      right: al + room,
      width: room,
      cx: al + room / 2,
      ang,
      size: st.size,
      lead: b?.lead && b.lead < st.size * 2 ? b.lead : st.size * 1.25,
      align: 'left',
      indent: 0,
      main: st,
    });
  }

  async edit(pg, b, ev) {
    if (this.cur?.b === b) return;
    const { clientX, clientY } = ev || {};
    await this.commit();
    this.deselect();
    if (!b.fresh && !pg.pm.blocks.includes(b)) {
      b = pg.pm.blocks.find((k) => k.text === b.text) || null;
      if (!b) return;
    }
    const chars = b.fresh ? [] : pg.pm.chars(b),
      el = h('div', { class: 'ed', contentEditable: 'plaintext-only', spellcheck: true, lang: 'pt-BR' });
    const cur = (this.cur = {
      pg,
      b,
      el,
      chars,
      base: b.fresh ? b.main : chars[0].st,
      styles: [],
      opts: {},
      orig: chars.map((c) => c.c).join(''),
    });
    if (b.el) b.el.style.visibility = 'hidden';
    cur.cover = this.cover(pg, b);
    if (cur.cover) pg.ly.append(cur.cover);
    pg.ly.append(el);
    this.draw(chars);
    this.place();
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('input', () => {
      cur.touched = true;
      cur.chars = this.read();
      this.place();
    });
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') {
        e.preventDefault();
        this.commit();
      }
      if ((e.ctrlKey || e.metaKey) && (k === 'b' || k === 'i')) {
        e.preventDefault();
        this.toggle(k === 'b' ? 'bold' : 'italic');
      }
      if ((e.ctrlKey || e.metaKey) && k === 's') {
        e.preventDefault();
        this.commit().then(() => document.querySelector('[data-a=save]').click());
      }
    });
    el.focus();
    const pos = clientX != null && document.caretRangeFromPoint?.(clientX, clientY),
      sel = getSelection();
    if (pos && el.contains(pos.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(pos);
    } else (sel.selectAllChildren(el), sel.collapseToEnd());
    this.bar();
  }

  cover(pg, b) {
    if (b.fresh) return null;
    const x0 = Math.min(...b.lines.map((l) => l.x0)),
      x1 = Math.max(...b.lines.map((l) => l.x1)),
      top = b.lines[0].pe + b.size,
      bot = b.lines.at(-1).pe - b.size * 0.3,
      v = this.view(pg, x0 - 1, top, b.ang),
      s = this.scale;
    return h('div', {
      style: {
        position: 'absolute',
        left: v.x + 'px',
        top: v.y + 'px',
        width: (x1 - x0 + 2) * s + 'px',
        height: (top - bot) * s + 'px',
        transformOrigin: '0 0',
        transform: `rotate(${v.rot}rad)`,
        background: this.bg(pg, b),
        zIndex: 4,
      },
    });
  }
  bg(pg, b) {
    try {
      const x0 = Math.min(...b.lines.map((l) => l.x0)),
        l = b.lines[0],
        g = pg.cv.getContext('2d'),
        n = new Map();
      for (let i = 0; i <= 8; i++)
        for (const k of [-0.32, 1.02]) {
          const v = this.view(pg, x0 + ((l.x1 - x0) * i) / 8, l.pe + l.size * k, b.ang),
            d = g.getImageData(Math.round(v.x * pg.dpr), Math.round(v.y * pg.dpr), 1, 1).data,
            c = `rgb(${d[0]},${d[1]},${d[2]})`;
          n.set(c, (n.get(c) || 0) + 1);
        }
      return [...n].sort((p, q) => q[1] - p[1])[0][0];
    } catch {
      return '#fff';
    }
  }

  cssFont(st) {
    const F = st.font,
      own = this.cur.pg.pm.css.get(F) || (F.kind !== 'pdf' ? F.css : null),
      gen = F.mono ? 'monospace' : F.serif ? 'serif' : 'sans-serif';
    return [own, F.family && `"${F.family}"`, gen].filter(Boolean).join(',');
  }
  draw(chars) {
    const { el, base } = this.cur,
      s = this.scale,
      styles = this.cur.styles;
    el.replaceChildren();
    let i = 0;
    while (i < chars.length) {
      const st = chars[i].st;
      let t = '';
      while (i < chars.length && chars[i].st === st) t += chars[i++].c;
      let k = styles.indexOf(st);
      if (k < 0) k = styles.push(st) - 1;
      const F = st.font,
        real = F.kind === 'sys' || (this.cur.pg.pm.css.has(F) && !F.missing);
      el.append(
        h(
          'span',
          {
            'data-s': k,
            style: {
              fontFamily: this.cssFont(st),
              fontSize: st.size * s + 'px',
              color: st.color,
              letterSpacing: (st.tc || 0) * s + 'px',
              fontWeight: F.bold && !real ? 700 : 400,
              fontStyle: F.italic && !real ? 'italic' : 'normal',
            },
          },
          t,
        ),
      );
    }
    if (chars.at(-1)?.c === '\n') el.append('\n');
    Object.assign(el.style, {
      fontFamily: this.cssFont(base),
      fontSize: base.size * s + 'px',
      color: base.color,
    });
  }
  read() {
    const { el, styles, base } = this.cur,
      out = [],
      w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (w.nextNode()) {
      const n = w.currentNode;
      if (n.nodeType === 3) {
        const k = n.parentElement.closest('[data-s]'),
          st = k ? styles[k.dataset.s] : out.at(-1)?.st || base;
        for (const c of n.data) out.push({ c: c === '\u00a0' ? ' ' : c === '\r' ? '\n' : c, st });
      } else if (n.tagName === 'BR') out.push({ c: '\n', st: out.at(-1)?.st || base });
    }
    return out;
  }
  place() {
    const { pg, b, el, opts } = this.cur,
      s = this.scale,
      st = this.cur.chars[0]?.st || this.cur.base,
      hx = Math.abs(st.hx - 1) > 0.02 ? st.hx : 1,
      align = opts.align || b.align,
      lead = opts.lead || b.lead,
      width = opts.width || b.width;
    const w = width === Infinity ? 4000 : width + b.size * 0.12;
    Object.assign(el.style, {
      width: (w * s) / hx + 'px',
      lineHeight: lead * s + 'px',
      textAlign: align,
      textIndent: b.indent * s + 'px',
    });
    const probe = h('span', { style: { display: 'inline-block', width: 0, height: 0 } });
    el.prepend(probe);
    const base = probe.offsetTop + probe.offsetHeight;
    probe.remove();
    const left =
        align === 'center'
          ? b.cx - w / 2
          : align === 'right'
            ? b.right - w
            : b.lines.length === 1
              ? b.x0
              : b.left,
      v = this.view(pg, left, b.lines[0].pe, b.ang),
      c = Math.cos(v.rot),
      q = Math.sin(v.rot);
    el.style.left = v.x + q * base + 'px';
    el.style.top = v.y - c * base + 'px';
    el.style.transform = `rotate(${v.rot}rad)${hx !== 1 ? ` scaleX(${hx})` : ''}`;
    if (this.cur.cover)
      this.cur.cover.style.height =
        Math.max(parseFloat(this.cur.cover.style.height), el.offsetHeight - lead * s * 0.2) + 'px';
  }
  range() {
    const { el } = this.cur,
      s = getSelection();
    if (!s.rangeCount || !el.contains(s.anchorNode)) return null;
    const r = s.getRangeAt(0),
      len = (n, o) => {
        const q = document.createRange();
        q.selectNodeContents(el);
        q.setEnd(n, o);
        return [...q.toString()].length;
      };
    return [len(r.startContainer, r.startOffset), len(r.endContainer, r.endOffset)];
  }
  restore([a, z]) {
    const { el } = this.cur,
      w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT),
      r = document.createRange();
    r.selectNodeContents(el);
    let p = 0,
      n;
    while ((n = w.nextNode())) {
      const l = n.data.length;
      if (a >= p && a <= p + l) r.setStart(n, a - p);
      if (z >= p && z <= p + l) {
        r.setEnd(n, z - p);
        break;
      }
      p += l;
    }
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  async style(fn) {
    const cur = this.cur;
    if (!cur) return;
    let [a, z] = cur.sel || [0, 0];
    const keep = [a, z];
    if (a === z) {
      a = 0;
      z = cur.chars.length;
    }
    const memo = new Map(),
      on = async (st) => {
        if (!memo.has(st)) memo.set(st, { ...st, ...(await fn(st)) });
        return memo.get(st);
      };
    const base = cur.chars.length ? null : await on(cur.base);
    for (let i = a; i < z; i++) cur.chars[i] = { c: cur.chars[i].c, st: await on(cur.chars[i].st) };
    if (this.cur !== cur) return;
    if (base) cur.base = base;
    cur.restyle = true;
    cur.el.focus();
    this.draw(cur.chars);
    this.place();
    this.restore(keep);
    this.syncBar();
  }
  async variant(st, want) {
    const F = st.font,
      q = {
        name: '',
        family: want.family || F.family,
        bold: want.bold ?? !!F.bold,
        italic: want.italic ?? !!F.italic,
        serif: F.serif,
        mono: F.mono,
      };
    const text = this.cur.chars.map((c) => c.c).join('');
    for (const [fi] of this.cur.pg.pm.css)
      if (
        fi !== F &&
        fi.ref instanceof PDFRef &&
        fi.family === q.family &&
        !!fi.bold === q.bold &&
        !!fi.italic === q.italic &&
        !this.eng.needs(fi, text).length
      )
        return { font: fi, fname: null, ct: null, raw: st.ct ? null : st.raw };
    const hit = await find(q);
    if (hit) return { font: this.sys(hit), fname: null, ct: null, raw: null };
    toast('Fonte não achada neste computador. Usei uma parecida.');
    return { font: new StdFont(q.serif, q.mono, q.bold, q.italic), fname: null, ct: null, raw: null };
  }
  sys(hit, extra) {
    return (
      this.eng.sys.find((s) => s.sf === hit.sf && s.for === extra?.for) ||
      this.eng.addSys(hit.sf, { ...hit.meta, ...extra })
    );
  }
  toggle(k) {
    const st = this.active();
    this.style((s) => this.variant(s, { [k]: !st.font[k] }));
  }
  active() {
    const c = this.cur,
      i = c.sel
        ? Math.min(c.sel[0] === c.sel[1] ? Math.max(0, c.sel[0] - 1) : c.sel[0], c.chars.length - 1)
        : 0;
    return c.chars[i]?.st || c.base;
  }

  async prepare(chars) {
    const by = new Map();
    for (const c of chars) if (c.st.font.kind === 'pdf') by.set(c.st.font, (by.get(c.st.font) || '') + c.c);
    for (const [F, t] of by) {
      const miss = this.eng.needs(F, t);
      if (!miss.length || this.eng.sys.some((s) => s.for === F.name && miss.every((c) => s.get(c)))) continue;
      const hit = await find(F);
      if (hit) {
        this.sys(hit, { for: F.name });
        if (!hit.same)
          toast(`Fonte ${F.family} não está neste computador. Letras que faltavam usam ${hit.meta.family}.`);
      }
    }
  }
  cancel() {
    const c = this.cur;
    if (!c) return;
    this.cur = null;
    c.el.remove();
    c.cover?.remove();
    if (c.b.el) c.b.el.style.visibility = '';
    this.bar();
  }
  async commit() {
    const cur = this.cur;
    if (!cur) return this.busy;
    const { pg, b, opts } = cur;
    let chars = cur.touched ? this.read() : cur.chars;
    this.cur = null;
    while (chars.length && chars.at(-1).c === '\n') chars = chars.slice(0, -1);
    const text = chars.map((c) => c.c).join(''),
      same = text === cur.orig && !cur.restyle && !Object.keys(opts).length,
      clear = () => {
        cur.el.remove();
        cur.cover?.remove();
        if (b.el) b.el.style.visibility = '';
      };
    cur.el.contentEditable = false;
    this.bar();
    if (same || (b.fresh && !text.trim())) return clear();
    this.eng.missing.clear();
    return (this.busy = this.apply(pg, async () => {
      await this.prepare(chars);
      if (!text.trim()) return pg.pm.removeBlock(b);
      return b.fresh
        ? pg.pm.addText({ ...b, ...opts }, chars)
        : pg.pm.editBlock(b, chars, { ...opts, push: this.pushDown, force: !!Object.keys(opts).length });
    }).then(() => {
      clear();
      if (this.eng.missing.size) toast('Sem letra na fonte para: ' + [...this.eng.missing].join(' '), 1);
      this.busy = null;
    }));
  }

  setTool(t) {
    this.commit();
    this.deselect();
    this.tool = t;
    this.host.classList.toggle('cross', t !== 'text');
    this.bar();
  }
  bar() {
    if (this.host.hidden || !this.pages) return;
    const sub = this.sub,
      B = (i, t, fn, on, dis) =>
        h('button', {
          title: t,
          'aria-label': t,
          html: icon(i),
          class: on ? 'on' : '',
          disabled: !!dis,
          onpointerdown: (e) => e.preventDefault(),
          onclick: fn,
        }),
      sep = () => h('i', { class: 'v' });
    const T = (id, i, t) => B(i, t, () => this.setTool(this.tool === id ? 'text' : id), this.tool === id);
    sub.hidden = false;
    const n = this.pages.reduce((s, p) => s + p.red.length, 0);
    const kids = this.cur
      ? [B('undo', 'Descartar esta edição', () => this.undo())]
      : [
          T('text', 'text', 'Editar e escrever texto'),
          B('image', 'Inserir imagem', () => this.insertImage()),
          B('sign', 'Assinatura e rubrica', () => this.sign()),
          T('rect', 'rect', 'Retângulo'),
          T('oval', 'oval', 'Elipse'),
          T('line', 'line', 'Linha (mostra medida)'),
          T('arrow', 'arrow', 'Seta'),
          T('cover', 'cover', 'Corretivo: cobrir área'),
          T('link', 'link', 'Criar link'),
          T('field', 'field', 'Campo de formulário'),
          T('hide', 'hide', 'Tarja: ocultar de verdade'),
          sep(),
          B('undo', 'Desfazer (Ctrl+Z)', () => this.undo(), 0, !this.stack.length && !this.cur),
          B('redo', 'Refazer (Ctrl+Y)', () => this.redo(), 0, !this.redos.length),
          sep(),
        ];
    if (this.scanned && !this.cur && !this.sel && this.tool === 'text')
      kids.push(
        h('button', { class: 't pri', onclick: () => this.ocr() }, 'Tornar escaneado editável'),
        h('span', { class: 'hint' }, 'Reconhece as letras da imagem e troca por texto.'),
      );
    else if (this.cur) kids.push(sep(), ...this.textBar(B, sep));
    else if (this.sel)
      kids.push(
        h('button', { class: 't', onclick: () => this.replaceImage() }, 'Trocar imagem'),
        B('trash', 'Apagar imagem', () => this.deleteImage()),
        h('span', { class: 'hint' }, 'Arraste para mover. Puxe os cantos para mudar o tamanho.'),
      );
    else if (SHAPES.includes(this.tool))
      kids.push(
        h('input', {
          type: 'color',
          value: this.shape.stroke,
          title: 'Cor',
          oninput: (e) => (this.shape.stroke = e.target.value),
        }),
        h(
          'label',
          {},
          'Espessura',
          h('input', {
            type: 'range',
            min: 0.5,
            max: 12,
            step: 0.5,
            value: this.shape.width,
            oninput: (e) => (this.shape.width = +e.target.value),
          }),
        ),
        ['rect', 'oval'].includes(this.tool)
          ? h(
              'label',
              {},
              h('input', {
                type: 'checkbox',
                checked: this.shape.fill,
                onchange: (e) => (this.shape.fill = e.target.checked),
              }),
              'Preencher',
            )
          : '',
        h('span', { class: 'hint' }, 'Arraste na página.'),
      );
    else
      kids.push(
        h(
          'span',
          { class: 'hint' },
          {
            text: 'Clique em um texto para continuar escrevendo. Clique no vazio para criar texto novo.',
            cover:
              'Arraste sobre o que quer cobrir. O conteúdo continua no arquivo; para sumir de vez, use Tarja.',
            link: 'Arraste a área do link.',
            field: 'Arraste onde fica o campo.',
            hide: 'Arraste sobre o que quer ocultar. Depois aplique.',
          }[this.tool] || '',
        ),
      );
    if (n) kids.push(h('button', { class: 't pri', onclick: () => this.redact() }, `Aplicar tarja (${n})`));
    sub.replaceChildren(...kids);
    this.syncBar();
  }
  textBar(B, sep) {
    const num = (id, t, v, step, fn, tag) =>
      h(
        'label',
        { title: t },
        tag,
        h('input', {
          type: 'number',
          id,
          value: v,
          step,
          min: 0,
          'aria-label': t,
          onchange: (e) => fn(+e.target.value),
        }),
      );
    const sel = h('select', {
      id: 'efont',
      title: 'Fonte',
      onpointerdown: async (e) => {
        if (sel.full) return;
        sel.full = true;
        const list = await families();
        const g = h(
          'optgroup',
          { label: 'Fontes do computador' },
          list.map((x) => h('option', { value: 's:' + x }, x)),
        );
        sel.append(g);
      },
    });
    sel.append(
      h('option', { value: '' }, ''),
      h(
        'optgroup',
        { label: 'Fontes deste PDF' },
        [...new Set([...this.cur.pg.pm.css.keys()].map((x) => x.family))].map((x) =>
          h('option', { value: 's:' + x }, x),
        ),
      ),
    );
    sel.onchange = () => {
      const v = sel.value.slice(2);
      if (v) this.style((st) => this.variant(st, { family: v }));
    };
    return [
      sel,
      num('esize', 'Tamanho', 0, 0.5, (v) => v > 0 && this.style((st) => ({ size: v }))),
      h(
        'button',
        {
          id: 'ebold',
          title: 'Negrito (Ctrl+B)',
          onpointerdown: (e) => e.preventDefault(),
          onclick: () => this.toggle('bold'),
        },
        h('b', {}, 'N'),
      ),
      h(
        'button',
        {
          id: 'eital',
          title: 'Itálico (Ctrl+I)',
          onpointerdown: (e) => e.preventDefault(),
          onclick: () => this.toggle('italic'),
        },
        h('em', {}, 'I'),
      ),
      h('input', {
        type: 'color',
        id: 'ecol',
        title: 'Cor do texto',
        onchange: (e) => {
          const c = e.target.value;
          this.style(() => ({ color: c, raw: null }));
        },
      }),
      sep(),
      ...[
        ['left', 'al', 'Esquerda'],
        ['center', 'ac', 'Centro'],
        ['right', 'ar', 'Direita'],
        ['justify', 'aj', 'Justificar'],
      ].map(([v, i, t]) => {
        const b = B(i, t, () => {
          this.cur.opts.align = v;
          this.place();
          this.syncBar();
        });
        b.dataset.al = v;
        return b;
      }),
      num(
        'elead',
        'Distância entre linhas',
        0,
        0.5,
        (v) => {
          if (v > 0) {
            this.cur.opts.lead = v;
            this.place();
          }
        },
        'Linha',
      ),
      num(
        'ewid',
        'Largura do parágrafo',
        0,
        5,
        (v) => {
          if (v > 10) {
            this.cur.opts.width = v;
            this.place();
          }
        },
        'Largura',
      ),
      h(
        'label',
        { title: 'Empurra o texto de baixo quando o parágrafo cresce' },
        h('input', {
          type: 'checkbox',
          checked: this.pushDown,
          onchange: (e) => {
            this.pushDown = e.target.checked;
          },
        }),
        'Abrir espaço',
      ),
      sep(),
      B('copy', 'Duplicar', () => this.duplicate()),
      B('trash', 'Apagar texto', () => {
        this.cur.chars = [];
        this.cur.touched = false;
        this.cur.restyle = true;
        this.commit();
      }),
      h(
        'button',
        { class: 't pri', onpointerdown: (e) => e.preventDefault(), onclick: () => this.commit() },
        'Pronto',
      ),
    ];
  }
  syncBar() {
    const c = this.cur,
      q = (i) => this.sub.querySelector('#' + i);
    if (!c || !q('efont')) return;
    const st = this.active();
    const o = q('efont').options[0];
    o.textContent = st.font.family + (st.font.kind === 'pdf' ? ' (original)' : '');
    q('efont').value = '';
    const put = (i, v) => {
      if (document.activeElement !== q(i)) q(i).value = v;
    };
    put('esize', +st.size.toFixed(1));
    put('ecol', /^#\w{6}$/.test(st.color) ? st.color : '#000000');
    put('elead', +(c.opts.lead || c.b.lead).toFixed(1));
    put('ewid', c.b.width === Infinity ? '' : Math.round(c.opts.width || c.b.width));
    q('ebold').classList.toggle('on', !!st.font.bold);
    q('eital').classList.toggle('on', !!st.font.italic);
    this.sub
      .querySelectorAll('[data-al]')
      .forEach((b) => b.classList.toggle('on', b.dataset.al === (c.opts.align || c.b.align)));
  }
  async duplicate() {
    const { pg, b, chars } = this.cur;
    const list = chars.map((c) => ({ c: c.c, st: c.st }));
    await this.commit();
    if (!list.length) return;
    const d = b.lead * b.lines.length + b.size * 0.4;
    await this.apply(pg, async () => {
      await this.prepare(list);
      return pg.pm.addText({ ...b, lines: [{ ...b.lines[0], pe: b.lines[0].pe - d }] }, list);
    });
  }

  select(pg, im) {
    this.deselect();
    const [x, y, w, hh] = im.box;
    let r = { x, y, w, h: hh };
    const el = h(
      'div',
      { class: 'box' },
      ...['nw', 'ne', 'sw', 'se'].map((k) =>
        h('i', {
          'data-k': k,
          style: {
            cursor: (k === 'nw' || k === 'se' ? 'nwse' : 'nesw') + '-resize',
            [k[0] === 'n' ? 'top' : 'bottom']: '-6px',
            [k[1] === 'w' ? 'left' : 'right']: '-6px',
          },
        }),
      ),
    );
    const put = () =>
      Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    put();
    pg.ly.append(el);
    this.sel = { pg, im, el };
    this.bar();
    el.onpointerdown = (e) => {
      e.stopPropagation();
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const k = e.target.dataset.k,
        s = { ...r },
        sx = e.clientX,
        sy = e.clientY;
      el.onpointermove = (m) => {
        const dx = m.clientX - sx,
          dy = m.clientY - sy;
        if (!k) r = { ...s, x: s.x + dx, y: s.y + dy };
        else {
          let nw = Math.max(8, s.w + (k[1] === 'e' ? dx : -dx)),
            nh = Math.max(8, s.h + (k[0] === 's' ? dy : -dy));
          if (!m.shiftKey) nh = (nw * s.h) / s.w;
          r = {
            w: nw,
            h: nh,
            x: k[1] === 'w' ? s.x + s.w - nw : s.x,
            y: k[0] === 'n' ? s.y + s.h - nh : s.y,
          };
        }
        put();
      };
      el.onpointerup = async () => {
        el.onpointermove = el.onpointerup = null;
        if (r.x === s.x && r.y === s.y && r.w === s.w) return;
        const V = pg.vp.transform,
          sc = [r.w / w, 0, 0, r.h / hh, r.x - (x * r.w) / w, r.y - (y * r.h) / hh],
          m = mul(mul(mul(im.ctm, V), sc), inv(V)),
          k2 = pg.pm.images.indexOf(im);
        await this.apply(pg, () => pg.pm.imageOp(im, m));
        this.sel = null;
        const again = pg.pm.images[k2];
        if (again) this.select(pg, again);
      };
    };
  }
  deselect() {
    if (!this.sel) return;
    this.sel.el.remove();
    this.sel = null;
    this.bar();
  }
  async deleteImage() {
    const { pg, im } = this.sel;
    this.deselect();
    await this.apply(pg, () => pg.pm.imageOp(im, null));
  }
  async embed(blob) {
    const b = new Uint8Array(await blob.arrayBuffer());
    if (b[0] === 0xff && b[1] === 0xd8) return this.doc.embedJpg(b);
    if (b[0] === 0x89 && b[1] === 0x50) return this.doc.embedPng(b);
    const bm = await createImageBitmap(blob),
      c = h('canvas', { width: bm.width, height: bm.height });
    c.getContext('2d').drawImage(bm, 0, 0);
    return this.doc.embedPng(new Uint8Array(await (await toBlob(c)).arrayBuffer()));
  }
  async replaceImage() {
    const { pg, im } = this.sel,
      file = await pick('image/*');
    if (!file) return;
    this.deselect();
    await this.apply(pg, async () => {
      const img = await this.embed(file),
        r = Math.hypot(im.ctm[0], im.ctm[1]) / Math.hypot(im.ctm[2], im.ctm[3]),
        q = img.width / img.height,
        k = q > r ? [1, r / q] : [q / r, 1];
      const m = mul([k[0], 0, 0, k[1], (1 - k[0]) / 2, (1 - k[1]) / 2], im.ctm);
      return pg.pm.imageOp(im, m, pg.pm.addXObject(im.ct.res, img.ref));
    });
  }
  matrix(pg, x, y, w, hh) {
    const o = this.user(pg, x, y + hh),
      a = this.user(pg, x + w, y + hh),
      b = this.user(pg, x, y);
    return [a[0] - o[0], a[1] - o[1], b[0] - o[0], b[1] - o[1], o[0], o[1]];
  }
  async placeImage(blob, frac = 0.4) {
    await this.commit();
    const pg = this.pages[this.current - 1];
    await this.render(pg);
    const img = await this.embed(blob),
      W = pg.vp.width,
      H = pg.vp.height;
    let w = Math.min(W * frac, img.width * this.scale),
      hh = (w * img.height) / img.width;
    if (hh > H * 0.6) {
      hh = H * 0.6;
      w = (hh * img.width) / img.height;
    }
    const top = Math.max(0, this.host.scrollTop - pg.el.offsetTop),
      y = Math.min(H - hh, top + Math.max(0, (Math.min(H - top, this.host.clientHeight) - hh) / 2)),
      m = this.matrix(pg, (W - w) / 2, y, w, hh);
    await this.apply(pg, () =>
      pg.pm.append(`${m.map(f).join(' ')} cm /${pg.pm.addXObject(pg.p.node.Resources(), img.ref)} Do`),
    );
    this.setTool('text');
    const im = pg.pm.images.at(-1);
    if (im) this.select(pg, im);
  }
  async insertImage() {
    const file = await pick('image/*');
    if (file) this.placeImage(file).catch(() => toast('Imagem não aceita.', 1));
  }

  async sign() {
    await this.commit();
    const saved = await store.get('signs', []),
      cv = h('canvas', { class: 'pad', width: 880, height: 300 }),
      g = cv.getContext('2d');
    let drew = false,
      last,
      mode = 'draw';
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = '#14213d';
    cv.onpointerdown = (e) => {
      cv.setPointerCapture(e.pointerId);
      last = null;
      drew = true;
      mode = 'draw';
    };
    cv.onpointermove = (e) => {
      if (!e.buttons) return;
      for (const p of e.getCoalescedEvents?.() || [e]) {
        const r = cv.getBoundingClientRect(),
          x = ((p.clientX - r.left) * 880) / r.width,
          y = ((p.clientY - r.top) * 300) / r.height;
        if (last) {
          const d = Math.hypot(x - last[0], y - last[1]);
          g.lineWidth = Math.max(2.2, 6 - d * 0.09);
          g.beginPath();
          g.moveTo(...last);
          g.lineTo(x, y);
          g.stroke();
        }
        last = [x, y];
      }
    };
    const name = h('input', {
      placeholder: 'Ou digite seu nome',
      oninput: () => {
        g.clearRect(0, 0, 880, 300);
        g.fillStyle = '#14213d';
        let z = 130;
        do {
          g.font = `${z}px "Segoe Script","Ink Free",cursive`;
          z -= 6;
        } while (g.measureText(name.value).width > 820 && z > 20);
        g.textBaseline = 'middle';
        g.fillText(name.value, 30, 150);
        drew = !!name.value;
        mode = 'type';
      },
    });
    const all = h('input', { type: 'checkbox' });
    let chosen = null,
      dlg;
    const list = h(
      'div',
      { class: 'grid2' },
      saved.map((u) =>
        h(
          'button',
          {
            style: { background: '#fff', padding: '6px' },
            onclick: (e) => {
              chosen = u;
              e.target.closest('dialog').querySelector('.pri').click();
            },
          },
          h('img', {
            src: u,
            alt: 'Assinatura salva',
            style: { maxWidth: '100%', height: '46px', objectFit: 'contain' },
          }),
        ),
      ),
    );
    const ok = await dialog(
      'Assinatura',
      h(
        'div',
        {},
        saved.length ? h('div', { class: 'fld' }, 'Salvas neste computador', list) : '',
        h('div', { class: 'fld' }, 'Assine aqui', cv),
        h('label', { class: 'fld' }, name),
        h('label', {}, all, ' Rubricar todas as páginas'),
      ),
      [
        ['Limpar', () => 'clear'],
        ['Cancelar', null],
        ['Usar', () => 'ok', true],
      ],
    );
    if (ok === 'clear') {
      await store.set('signs', []);
      toast('Assinaturas salvas apagadas');
      return;
    }
    if (ok !== 'ok' || (!chosen && !drew)) return;
    let url = chosen;
    if (!url) {
      const d = g.getImageData(0, 0, 880, 300).data;
      let x0 = 880,
        y0 = 300,
        x1 = 0,
        y1 = 0;
      for (let y = 0; y < 300; y++)
        for (let x = 0; x < 880; x++)
          if (d[(y * 880 + x) * 4 + 3] > 8) {
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
          }
      if (x1 <= x0) return;
      const c = h('canvas', { width: x1 - x0 + 9, height: y1 - y0 + 9 });
      c.getContext('2d').drawImage(cv, 4 - x0, 4 - y0);
      url = c.toDataURL();
      await store.set('signs', [url, ...saved].slice(0, 6));
    }
    const blob = await (await fetch(url)).blob();
    if (!all.checked) return this.placeImage(blob, 0.28);
    const img = await this.embed(blob),
      undo = [];
    for (const pg of this.pages) {
      await this.render(pg);
      const w = pg.vp.width * 0.12,
        hh = (w * img.height) / img.width,
        m = this.matrix(pg, pg.vp.width - w - 18 * this.scale, pg.vp.height - hh - 18 * this.scale, w, hh);
      undo.push(
        pg.pm.append(`${m.map(f).join(' ')} cm /${pg.pm.addXObject(pg.p.node.Resources(), img.ref)} Do`),
      );
      pg.done = false;
    }
    this.push(this.pages[this.current - 1], joinUndo(undo));
    this.pages.forEach((pg) => pg.vis && this.render(pg));
    toast('Rubrica em todas as páginas');
  }

  rubber(e, pg, x0, y0) {
    const box = h('div', { class: 'rub' }, h('b')),
      tool = this.tool,
      ln = tool === 'line' || tool === 'arrow';
    let x1 = x0,
      y1 = y0;
    pg.ly.append(box);
    pg.ly.setPointerCapture(e.pointerId);
    const s = this.scale;
    let svg;
    if (ln) {
      box.style.border = 'none';
      box.style.background = 'none';
      svg = h('div');
      box.append(svg);
    }
    pg.ly.onpointermove = (m) => {
      const r = pg.ly.getBoundingClientRect();
      x1 = m.clientX - r.left;
      y1 = m.clientY - r.top;
      if (m.shiftKey && ln) Math.abs(x1 - x0) > Math.abs(y1 - y0) ? (y1 = y0) : (x1 = x0);
      const w = Math.abs(x1 - x0),
        hh = Math.abs(y1 - y0);
      Object.assign(box.style, {
        left: Math.min(x0, x1) + 'px',
        top: Math.min(y0, y1) + 'px',
        width: w + 'px',
        height: hh + 'px',
      });
      const mm = (v) => ((v / s) * MM).toFixed(1);
      box.firstChild.textContent = ln
        ? mm(Math.hypot(w, hh)) + ' mm'
        : `${mm(w)} × ${mm(hh)} mm · área ${(((((w / s) * MM * hh) / s) * MM) / 100).toFixed(1)} cm² · perímetro ${mm(2 * (w + hh))} mm`;
      if (ln)
        svg.innerHTML = `<svg style="position:absolute;inset:0;width:100%;height:100%;overflow:visible"><line x1="${x1 > x0 ? 0 : w}" y1="${y1 > y0 ? 0 : hh}" x2="${x1 > x0 ? w : 0}" y2="${y1 > y0 ? hh : 0}" stroke="${this.shape.stroke}" stroke-width="${this.shape.width * s}"/></svg>`;
    };
    pg.ly.onpointerup = async () => {
      pg.ly.onpointermove = pg.ly.onpointerup = null;
      box.remove();
      const w = Math.abs(x1 - x0),
        hh = Math.abs(y1 - y0);
      if (Math.max(w, hh) < 4 || (!ln && Math.min(w, hh) < 3)) return;
      await pg.job;
      const r = { x: Math.min(x0, x1), y: Math.min(y0, y1), w, h: hh };
      if (tool === 'hide') {
        pg.red.push({ x: r.x / s, y: r.y / s, w: w / s, h: hh / s });
        this.overlay(pg);
        return this.bar();
      }
      if (tool === 'link') return this.addLink(pg, r);
      if (tool === 'field') return this.addField(pg, r);
      this.apply(pg, () => pg.pm.append(this.shapeOps(pg, tool, x0, y0, x1, y1)));
    };
  }
  shapeOps(pg, tool, x0, y0, x1, y1) {
    const P = (x, y) => this.user(pg, x, y).map(f).join(' '),
      { stroke, width, fill } = this.shape,
      col = rgb(stroke),
      S = col.replace('rg', 'RG'),
      pre = `${S} ${col} ${f(width)} w 1 J 1 j `;
    const xa = Math.min(x0, x1),
      xb = Math.max(x0, x1),
      ya = Math.min(y0, y1),
      yb = Math.max(y0, y1),
      box = `${P(xa, ya)} m ${P(xb, ya)} l ${P(xb, yb)} l ${P(xa, yb)} l h `;
    if (tool === 'cover') {
      const g = pg.cv.getContext('2d'),
        n = new Map();
      for (let i = 0; i <= 20; i++)
        for (const [x, y] of [
          [xa + ((xb - xa) * i) / 20, ya],
          [xa + ((xb - xa) * i) / 20, yb],
        ]) {
          const d = g.getImageData(Math.round(x * pg.dpr), Math.round(y * pg.dpr), 1, 1).data,
            k = [d[0], d[1], d[2]].map((v) => f(v / 255)).join(' ');
          n.set(k, (n.get(k) || 0) + 1);
        }
      return `${[...n].sort((a, b) => b[1] - a[1])[0][0]} rg ${box}f`;
    }
    if (tool === 'rect') return pre + box + (fill ? 'B' : 'S');
    if (tool === 'oval') {
      const cx = (xa + xb) / 2,
        cy = (ya + yb) / 2,
        a = (xb - xa) / 2,
        b = (yb - ya) / 2,
        k = 0.5523;
      return (
        pre +
        `${P(cx + a, cy)} m ${P(cx + a, cy + b * k)} ${P(cx + a * k, cy + b)} ${P(cx, cy + b)} c ${P(cx - a * k, cy + b)} ${P(cx - a, cy + b * k)} ${P(cx - a, cy)} c ${P(cx - a, cy - b * k)} ${P(cx - a * k, cy - b)} ${P(cx, cy - b)} c ${P(cx + a * k, cy - b)} ${P(cx + a, cy - b * k)} ${P(cx + a, cy)} c h ` +
        (fill ? 'B' : 'S')
      );
    }
    let o = pre + `${P(x0, y0)} m ${P(x1, y1)} l S`;
    if (tool === 'arrow') {
      const a = Math.atan2(y1 - y0, x1 - x0),
        z = (6 + width * 3) * this.scale;
      o += ` ${P(x1, y1)} m ${P(x1 - z * Math.cos(a - 0.45), y1 - z * Math.sin(a - 0.45))} l ${P(x1 - z * Math.cos(a + 0.45), y1 - z * Math.sin(a + 0.45))} l h f`;
    }
    return o;
  }
  urect(pg, r) {
    const a = this.user(pg, r.x, r.y),
      b = this.user(pg, r.x + r.w, r.y + r.h);
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  }
  async addLink(pg, r) {
    const i = h('input', { placeholder: 'https://… ou número da página' }),
      v = await dialog('Criar link', h('label', { class: 'fld' }, 'Site ou página', i), [
        ['Cancelar', null],
        ['Criar', () => i.value.trim(), true],
      ]);
    if (!v) return;
    const ctx = this.doc.context,
      d = { Type: 'Annot', Subtype: 'Link', Rect: this.urect(pg, r), Border: [0, 0, 0], F: 4 },
      n = /^\d+$/.test(v) ? +v : 0;
    if (n) {
      if (n < 1 || n > this.pages.length) return toast('Página não existe.', 1);
      d.Dest = [this.pages[n - 1].p.ref, 'Fit'];
    } else d.A = { Type: 'Action', S: 'URI', URI: PDFString.of(/^[a-z]+:/i.test(v) ? v : 'https://' + v) };
    const ref = ctx.register(ctx.obj(d));
    await this.apply(pg, () => {
      pg.p.node.addAnnot(ref);
      return { undo: () => pg.p.node.removeAnnot(ref), redo: () => pg.p.node.addAnnot(ref) };
    });
    toast('Link criado');
    this.setTool('text');
  }
  async addField(pg, r) {
    const form = this.doc.getForm(),
      n = form.getFields().length + 1,
      kind = h(
        'select',
        {},
        [
          ['text', 'Texto'],
          ['multi', 'Texto com várias linhas'],
          ['check', 'Caixa de seleção'],
          ['radio', 'Botão de opção'],
          ['list', 'Lista suspensa'],
        ].map(([v, t]) => h('option', { value: v }, t)),
      ),
      name = h('input', { value: 'campo_' + n }),
      opts = h('textarea', { rows: 3, placeholder: 'Uma opção por linha (lista suspensa)' }),
      max = h('input', { type: 'number', min: 0, placeholder: 'Sem limite' }),
      req = h('input', { type: 'checkbox' });
    const v = await dialog(
      'Campo de formulário',
      h(
        'div',
        {},
        h('label', { class: 'fld' }, 'Tipo', kind),
        h('label', { class: 'fld' }, 'Nome (botões de opção com o mesmo nome formam um grupo)', name),
        h('label', { class: 'fld' }, 'Opções', opts),
        h('label', { class: 'fld' }, 'Máximo de letras', max),
        h('label', {}, req, ' Obrigatório'),
      ),
      [
        ['Cancelar', null],
        ['Criar', () => 1, true],
      ],
    );
    if (!v) return;
    const [x, y, x2, y2] = this.urect(pg, r),
      pos = { x, y, width: x2 - x, height: y2 - y, borderWidth: 1 },
      id = name.value.trim() || 'campo_' + n;
    const make = () => {
      const k = kind.value;
      let fd;
      if (k === 'text' || k === 'multi') {
        fd = form.createTextField(id);
        if (k === 'multi') fd.enableMultiline();
        if (+max.value) fd.setMaxLength(+max.value);
      } else if (k === 'check') fd = form.createCheckBox(id);
      else if (k === 'list') {
        fd = form.createDropdown(id);
        fd.setOptions(
          opts.value
            .split('\n')
            .map((o) => o.trim())
            .filter(Boolean),
        );
      } else {
        fd = form.getFieldMaybe?.(id) || form.createRadioGroup(id);
        fd.addOptionToPage('op' + (fd.getOptions().length + 1), pg.p, pos);
        if (req.checked) fd.enableRequired();
        return fd;
      }
      if (req.checked) fd.enableRequired();
      fd.addToPage(pg.p, pos);
      return fd;
    };
    await this.apply(pg, () => {
      let fd = make();
      return {
        undo: () => form.removeField(fd),
        redo: () => {
          fd = make();
        },
      };
    });
  }

  redBox(r) {
    const s = this.scale;
    return h('div', {
      style: {
        position: 'absolute',
        left: r.x * s + 'px',
        top: r.y * s + 'px',
        width: r.w * s + 'px',
        height: r.h * s + 'px',
        background: 'rgb(0 0 0/.72)',
        outline: '2px solid var(--ac)',
        zIndex: 3,
      },
      title: 'Clique para tirar',
      onpointerdown: (e) => {
        if (this.tool !== 'hide') return;
        e.stopPropagation();
        for (const pg of this.pages) pg.red = pg.red.filter((x) => x !== r);
        e.currentTarget.remove();
        this.bar();
      },
    });
  }
  async redact() {
    const N = (s) => PDFName.of(s);
    for (const pg of this.pages) {
      if (!pg.red.length) continue;
      const pdf = await openPdf(await this.eng.mini(pg.p)),
        page = await pdf.getPage(1),
        k = 200 / 72,
        vp = page.getViewport({ scale: k }),
        c = h('canvas', { width: Math.round(vp.width), height: Math.round(vp.height) }),
        g = c.getContext('2d');
      await page.render({ canvas: c, canvasContext: g, viewport: vp, background: '#fff', annotationMode: 1 })
        .promise;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#000';
      for (const r of pg.red)
        g.fillRect(
          Math.floor(r.x * k) - 1,
          Math.floor(r.y * k) - 1,
          Math.ceil(r.w * k) + 2,
          Math.ceil(r.h * k) + 2,
        );
      const img = await this.embed(await toBlob(c, 'image/jpeg', 0.93)),
        node = pg.p.node,
        ctx = this.doc.context,
        cat = this.doc.catalog,
        V = page.getViewport({ scale: 1 }),
        q = (x, y) => apply(inv(V.transform), x, y),
        o = q(0, V.height),
        a = q(V.width, V.height),
        b = q(0, 0);
      pdf.destroy();
      const before = new Map(node.entries()),
        box = pg.p.getMediaBox(),
        crop = pg.p.getCropBox(),
        gone = new Set(),
        an = node.Annots();
      if (an) for (const r of an.asArray()) gone.add(String(r));
      const af = cat.lookup(N('AcroForm')),
        fieldsWas = af?.get?.(N('Fields')),
        tree = cat.get(N('StructTreeRoot')),
        mark = cat.get(N('MarkInfo'));
      const redo = () => {
        for (const key of [...node.keys()])
          if (!['/Type', '/Parent', '/Rotate'].includes(key.asString())) node.delete(key);
        node.set(N('MediaBox'), ctx.obj([box.x, box.y, box.x + box.width, box.y + box.height]));
        node.set(N('CropBox'), ctx.obj([crop.x, crop.y, crop.x + crop.width, crop.y + crop.height]));
        node.set(N('Resources'), ctx.obj({ XObject: { PDMr: img.ref } }));
        node.set(
          N('Contents'),
          ctx.register(
            ctx.flateStream(
              `q ${[a[0] - o[0], a[1] - o[1], b[0] - o[0], b[1] - o[1], o[0], o[1]].map(f).join(' ')} cm /PDMr Do Q\n`,
            ),
          ),
        );
        cat.delete(N('StructTreeRoot'));
        cat.delete(N('MarkInfo'));
        if (af && gone.size) {
          const hit = (r) => {
            if (gone.has(String(r))) return true;
            const kids = ctx.lookup(r)?.lookup?.(N('Kids'));
            return kids instanceof PDFArray && kids.asArray().some(hit);
          };
          const fs = af.lookup(N('Fields'));
          if (fs instanceof PDFArray) af.set(N('Fields'), ctx.obj(fs.asArray().filter((r) => !hit(r))));
        }
      };
      const undo = () => {
        for (const key of [...node.keys()]) node.delete(key);
        for (const [key, v] of before) node.set(key, v);
        if (tree) cat.set(N('StructTreeRoot'), tree);
        if (mark) cat.set(N('MarkInfo'), mark);
        if (fieldsWas) af.set(N('Fields'), fieldsWas);
      };
      redo();
      pg.red = [];
      this.push(pg, { undo, redo });
      await this.render(pg, true);
    }
    this.setTool('text');
    toast('Conteúdo removido. As páginas com tarja viraram imagem.');
  }

  async ocr() {
    const n = this.current,
      many = this.pages.length > 1,
      which = await dialog(
        'Tornar editável',
        h('p', {}, 'A letra fica parecida, não idêntica. Confira nomes e números depois.'),
        many
          ? [
              ['Cancelar', null],
              ['Todas as escaneadas', 'all'],
              ['Só esta página', 'one', true],
            ]
          : [
              ['Cancelar', null],
              ['Reconhecer', 'one', true],
            ],
      );
    if (!which) return;
    const src = (await this.bytes()) || this.src,
      password = src === this.src ? this.password : undefined;
    try {
      const { recognizeBytes } = await import('./ocr.js'),
        r = await recognizeBytes(src, password, {
          mode: 'editar',
          ...(which === 'one' ? { pages: [n - 1], all: true } : {}),
          tick: (t, v) => {
            toast(t);
            this.hooks.busy(v);
          },
        });
      this.hooks.busy();
      if (!r.bytes) return toast('Nenhuma página escaneada encontrada.');
      await this.open(r.bytes, undefined, n, this.scale);
      this.dirty = true;
      toast('Pronto. Clique no texto para editar.');
    } catch (e) {
      this.hooks.busy();
      console.error(e);
      toast('Não consegui ler: ' + e.message, 1);
    }
  }
  async peek() {
    await this.busy;
    if (!this.dirty && !this.stack.length) return null;
    this.eng.flush();
    return this.doc.save({ updateFieldAppearances: false });
  }
  async bytes() {
    await this.commit();
    if (this.pages.some((p) => p.red.length)) await this.redact();
    if (!this.dirty && !this.stack.length) return null;
    this.eng.flush();
    const raw = await this.doc.save({ updateFieldAppearances: false }),
      d = await L.PDFDocument.load(raw, { updateMetadata: false });
    gc(d);
    return d.save({ updateFieldAppearances: false });
  }
  async finish() {
    const b = await this.bytes();
    this.close();
    this.sub.hidden = true;
    this.dirty = false;
    return b;
  }
}
