import { h, icon, dialog } from './util.js';
import { renderPage } from './pdfjs.js';
import { inside } from './redact.js';

export async function review(state) {
  const { pdf, hits } = state,
    base = h('canvas'),
    top = h('canvas', { title: 'Clique numa tarja para tirar ou pôr. Arraste para cobrir outra área.' }),
    stage = h('div', { class: 'rd-page' }, base, top),
    label = h('span', {}),
    total = h('b', { role: 'status' }),
    side = h('div', { class: 'rd-list' });
  let n = hits[0]?.page || 1,
    vp = null,
    job = 0,
    drag = null;

  const paint = () => {
    const g = top.getContext('2d');
    g.clearRect(0, 0, top.width, top.height);
    const ac = getComputedStyle(document.documentElement).getPropertyValue('--ac') || '#f0f';
    for (const x of hits.filter((x) => x.page === n))
      for (const q of x.quads) {
        g.beginPath();
        q.forEach(([a, b]) => g.lineTo(...vp.convertToViewportPoint(a, b)));
        g.closePath();
        g.fillStyle = 'rgb(0 0 0/0.62)';
        if (x.on) g.fill();
        g.strokeStyle = ac;
        g.lineWidth = 2;
        g.setLineDash(x.on ? [] : [5, 4]);
        g.stroke();
      }
    g.setLineDash([]);
    if (drag?.b) {
      g.strokeStyle = ac;
      g.strokeRect(drag.a[0], drag.a[1], drag.b[0] - drag.a[0], drag.b[1] - drag.a[1]);
    }
  };
  const show = async (p) => {
    n = Math.max(1, Math.min(pdf.numPages, p));
    label.textContent = `Página ${n} de ${pdf.numPages}`;
    const id = ++job,
      page = await pdf.getPage(n),
      v = page.getViewport({ scale: 1 }),
      k = Math.min(2, 1200 / v.width),
      c = await renderPage(pdf, n, k);
    if (id !== job) return;
    vp = page.getViewport({ scale: k });
    for (const x of [base, top]) {
      x.width = c.width;
      x.height = c.height;
    }
    base.getContext('2d').drawImage(c, 0, 0);
    paint();
  };
  const list = () => {
    const on = hits.filter((x) => x.on).length;
    total.textContent = `${on} de ${hits.length} ${hits.length === 1 ? 'marcado' : 'marcados'}`;
    const kinds = [...new Set(hits.map((x) => x.kind))];
    side.replaceChildren(
      ...(hits.length
        ? []
        : [h('p', {}, 'Nada encontrado no texto. Arraste sobre a página para cobrir uma área.')]),
      ...kinds.map((k) => {
        const l = hits.filter((x) => x.kind === k),
          all = h('input', {
            type: 'checkbox',
            checked: l.every((x) => x.on),
            onchange: (e) => {
              l.forEach((x) => (x.on = e.target.checked));
              list();
              if (vp) paint();
            },
          });
        all.indeterminate = l.some((x) => x.on) && !all.checked;
        return h(
          'section',
          {},
          h('label', { class: 'hd' }, all, `${k} (${l.length})`),
          l.map((x) =>
            h(
              'div',
              { class: 'it' },
              h('input', {
                type: 'checkbox',
                checked: x.on,
                'aria-label': `Cobrir ${x.text || 'área'}`,
                onchange: (e) => {
                  x.on = e.target.checked;
                  list();
                  if (vp) paint();
                },
              }),
              h(
                'button',
                { onclick: () => show(x.page) },
                x.text || 'Área marcada',
                h('small', {}, `p. ${x.page}`),
              ),
            ),
          ),
        );
      }),
    );
  };
  const at = (e) => {
    const r = top.getBoundingClientRect();
    return [((e.clientX - r.left) * top.width) / r.width, ((e.clientY - r.top) * top.height) / r.height];
  };
  top.onpointerdown = (e) => {
    if (e.button || !vp) return;
    top.setPointerCapture(e.pointerId);
    drag = { a: at(e) };
  };
  top.onpointermove = (e) => {
    if (!drag) return;
    const b = at(e);
    if (drag.b || Math.hypot(b[0] - drag.a[0], b[1] - drag.a[1]) > 8) drag.b = b;
    if (drag.b) paint();
  };
  top.onpointerup = () => {
    if (!drag) return;
    const { a, b } = drag;
    drag = null;
    if (b) {
      if (Math.abs(b[0] - a[0]) > 6 && Math.abs(b[1] - a[1]) > 6)
        hits.push({
          page: n,
          kind: 'Área marcada à mão',
          text: '',
          quads: [[a, [b[0], a[1]], b, [a[0], b[1]]].map(([x, y]) => vp.convertToPdfPoint(x, y))],
          burn: true,
          on: true,
        });
    } else {
      const p = vp.convertToPdfPoint(...a),
        x = hits.findLast((x) => x.page === n && x.quads.some((q) => inside(q, ...p)));
      if (x?.text) x.on = !x.on;
      else if (x) hits.splice(hits.indexOf(x), 1);
    }
    list();
    paint();
  };
  const tell = [
    state.read.length && `Li por OCR: página ${state.read.join(', ')}. Confira, porque OCR pode errar.`,
    state.blind.length && `Sem texto para ler: página ${state.blind.join(', ')}.`,
    state.pics.length &&
      `Tem imagem na página ${state.pics.slice(0, 12).join(', ')}${state.pics.length > 12 ? '…' : ''}. Texto dentro de foto não é achado: arraste para cobrir.`,
    state.flatten && 'Campos e comentários viram parte da página.',
  ].filter(Boolean);
  list();
  show(n).catch(console.error);
  return dialog(
    'Conferir antes de apagar',
    h(
      'div',
      { class: 'rd' },
      h(
        'div',
        { class: 'rd-side' },
        total,
        side,
        tell.length
          ? h(
              'div',
              { class: 'note' },
              tell.map((t) => h('p', {}, t)),
            )
          : '',
      ),
      h(
        'div',
        { class: 'rd-main' },
        h(
          'div',
          { class: 'rd-nav' },
          h('button', {
            title: 'Página anterior',
            'aria-label': 'Página anterior',
            html: icon('prev'),
            onclick: () => show(n - 1),
          }),
          label,
          h('button', {
            title: 'Próxima página',
            'aria-label': 'Próxima página',
            html: icon('next'),
            onclick: () => show(n + 1),
          }),
          h('small', {}, 'Clique para tirar ou pôr. Arraste para cobrir.'),
        ),
        h('div', { class: 'rd-view' }, stage),
      ),
    ),
    [
      ['Cancelar', null],
      ['Apagar e cobrir', true, true],
    ],
  );
}
