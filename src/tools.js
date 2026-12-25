import {
  $,
  h,
  icon,
  store,
  idb,
  ext,
  download,
  toast,
  dialog,
  ask,
  pick,
  stem,
  clean,
  theme,
} from './util.js';
import { CATS, TOOLS } from './catalog.js';
import { zip } from './office.js';
import * as O from './ops.js';

await theme();
const chan = new MessageChannel(),
  due = [];
chan.port1.onmessage = () => due.shift()?.(performance.now());
window.requestAnimationFrame = (fn) => {
  due.push(fn);
  chan.port2.postMessage(0);
  return 0;
};
const hub = $('#hub'),
  box = $('#tool'),
  saved = {};
let files = [],
  cur = null,
  busy = false;
const flat = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const kb = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');
const toFile = (r) =>
  r.data instanceof File
    ? r.data
    : new File([r.data], r.name, { type: r.data.type || (/\.pdf$/i.test(r.name) ? 'application/pdf' : '') });
const fits = (t, f) =>
  t.accept
    .split(',')
    .some((a) =>
      a.startsWith('.')
        ? f.name.toLowerCase().endsWith(a)
        : a.endsWith('/*')
          ? f.type.startsWith(a.slice(0, -1))
          : f.type === a,
    );

async function openReader(f) {
  await idb.set('view', [{ name: f.name, blob: f }]);
  const u = 'app.html?inbox=1';
  ext ? chrome.tabs.create({ url: chrome.runtime.getURL(u) }) : open(u, '_blank');
}
function print(html, title) {
  return new Promise((ok) => {
    $('#printer')?.remove();
    const f = h('iframe', { id: 'printer', sandbox: 'allow-same-origin allow-modals' });
    f.onload = async () => {
      if (f.dataset.on) return;
      f.dataset.on = 1;
      const d = f.contentDocument,
        was = document.title;
      await Promise.all([...d.images].map((i) => i.decode?.().catch(() => {})));
      await d.fonts?.ready;
      d.title = document.title = title;
      f.contentWindow.focus();
      f.contentWindow.print();
      document.title = was;
      ok();
    };
    f.srcdoc = html;
    document.body.append(f);
  });
}
const ctx = {
  tick: (t) => {
    const s = $('#st');
    if (s) s.textContent = t;
  },
  warn: (t) => $('#out')?.append(h('div', { class: 'panel' }, t)),
  print,
  open: openReader,
};

function hubView(q = '') {
  cur = null;
  hub.hidden = false;
  box.hidden = true;
  document.title = 'Ferramentas · PDF OTP';
  const w = flat(q).split(/\s+/).filter(Boolean),
    hit = (t) => w.every((x) => flat(`${t.name} ${t.desc}`).includes(x));
  hub.replaceChildren(
    h('h1', { class: 'big' }, 'Ferramentas', h('span', { class: 'cur' }, '_')),
    h(
      'p',
      {},
      files.length
        ? `${files.length > 1 ? files.length + ' arquivos prontos' : files[0].name}. Escolha o que fazer.`
        : 'Tudo roda no seu computador. Nenhum arquivo é enviado.',
    ),
    ...CATS.map(([id, n]) => {
      const l = TOOLS.filter((t) => t.cat === id && hit(t));
      return l.length
        ? h(
            'section',
            {},
            h('h2', {}, n),
            h(
              'div',
              { class: 'cards' },
              l.map((t) =>
                h(
                  'button',
                  {
                    class: 'card',
                    onclick: () => {
                      location.hash = t.id;
                    },
                  },
                  h('b', {}, t.name),
                  h('span', {}, t.desc),
                ),
              ),
            ),
          )
        : null;
    }).filter(Boolean),
  );
  if (!hub.querySelector('.card')) hub.append(h('p', {}, 'Nenhuma ferramenta com esse nome.'));
}

function form(t, vals) {
  const wrap = h('div', { class: 'opts' }),
    rows = [];
  for (const o of t.opts || []) {
    vals[o.k] ??= o.def ?? (o.type === 'check' ? false : o.type === 'file' ? null : '');
    const set = (v) => {
      vals[o.k] = v;
      show();
    };
    let i, r;
    if (o.type === 'select')
      i = h(
        'select',
        { onchange: (e) => set(e.target.value) },
        o.of.map(([v, n]) => h('option', { value: v, selected: vals[o.k] === v }, n)),
      );
    else if (o.type === 'check')
      i = h('input', { type: 'checkbox', checked: vals[o.k], onchange: (e) => set(e.target.checked) });
    else if (o.type === 'file')
      i = h('input', {
        type: 'file',
        accept: o.accept,
        multiple: !!o.many,
        onchange: (e) => set(o.many ? [...e.target.files] : e.target.files[0]),
      });
    else
      i = h('input', {
        type: o.type,
        placeholder: o.ph,
        min: o.min,
        max: o.max,
        step: o.step || (o.type === 'number' ? 'any' : undefined),
        autocomplete: 'new-password',
        value: vals[o.k],
        oninput: (e) => set(['number', 'range'].includes(o.type) ? +e.target.value || 0 : e.target.value),
      });
    r =
      o.type === 'check'
        ? h('label', { class: 'chk' }, i, o.label)
        : h('label', { class: 'fld' }, h('span', {}, o.label), i);
    if (o.wide) r.classList.add('wide');
    rows.push([o, r]);
    wrap.append(r);
  }
  const show = () =>
    rows.forEach(([o, r]) => {
      r.hidden = !!o.if && !o.if(vals);
    });
  show();
  return wrap;
}

function fileList(t, on) {
  const ul = h('ul', { class: 'files' });
  const draw = () => {
    ul.replaceChildren(
      ...files.map((f, i) => {
        const li = h(
          'li',
          { draggable: files.length > 1 },
          files.length > 1 &&
            h('button', {
              title: 'Subir',
              html: icon('grip'),
              onclick: () => {
                if (i) {
                  files.splice(i - 1, 0, files.splice(i, 1)[0]);
                  draw();
                }
              },
            }),
          h('b', { title: f.name }, f.name),
          h('small', {}, kb(f.size)),
          h('button', {
            title: 'Tirar da lista',
            html: icon('close'),
            onclick: () => {
              files.splice(i, 1);
              draw();
            },
          }),
        );
        li.ondragstart = (e) => {
          e.dataTransfer.setData('text/x', i);
          li.classList.add('drag');
        };
        li.ondragend = () => li.classList.remove('drag');
        li.ondragover = (e) => {
          if (e.dataTransfer.types.includes('text/x')) e.preventDefault();
        };
        li.ondrop = (e) => {
          const a = e.dataTransfer.getData('text/x');
          if (a === '') return;
          e.preventDefault();
          e.stopPropagation();
          files.splice(i, 0, files.splice(+a, 1)[0]);
          draw();
        };
        return li;
      }),
    );
    on?.();
  };
  ul.draw = draw;
  draw();
  return ul;
}
function add(t, list, ul) {
  const ok = [...list].filter((f) => fits(t, f));
  if (ok.length < list.length) toast('Alguns arquivos não servem aqui', 1);
  if (!ok.length) return;
  files = t.multi ? [...files, ...ok] : ok.slice(0, 1);
  if (t.max) files = files.slice(0, t.max);
  ul.draw();
}

async function camera(t, ul) {
  let s;
  try {
    s = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 3840 }, height: { ideal: 2160 }, facingMode: 'environment' },
    });
  } catch {
    return toast('Câmera bloqueada ou não encontrada', 1);
  }
  const v = h('video', { id: 'cam', autoplay: true, muted: true, srcObject: s }),
    n = h('span', {}, 'Nenhuma foto');
  let k = 0;
  const shot = async () => {
    const c = h('canvas', { width: v.videoWidth, height: v.videoHeight });
    c.getContext('2d').drawImage(v, 0, 0);
    add(
      t,
      [new File([await O.toBlob(c, 'image/jpeg', 0.93)], `foto_${++k}.jpg`, { type: 'image/jpeg' })],
      ul,
    );
    n.textContent = `${k} foto${k > 1 ? 's' : ''}`;
  };
  await dialog(
    'Digitalizar pela câmera',
    h('div', {}, v, h('p', {}, h('button', { class: 'pri', onclick: shot }, 'Fotografar página'), ' ', n)),
    [['Pronto', true]],
  );
  s.getTracks().forEach((x) => x.stop());
}

function results(out, list) {
  const got = list.filter((r) => r.data);
  if (got.length > 1)
    out.append(
      h(
        'div',
        { class: 'go' },
        h(
          'button',
          {
            class: 'pri',
            onclick: async () =>
              download(
                await zip(uniq(got).map((r) => [clean(r.name), r.data])),
                clean(stem(got[0].name)) + '.zip',
              ),
          },
          `Baixar tudo (${got.length})`,
        ),
      ),
    );
  const rs = h('div', { class: 'res' });
  for (const r of list) {
    if (r.node) {
      rs.append(r.node);
      continue;
    }
    const size = r.data.size ?? r.data.length,
      is = /\.pdf$/i.test(r.name);
    rs.append(
      h(
        'div',
        { class: 'r' },
        h('b', {}, r.name),
        h('small', {}, kb(size) + (r.note ? ` · ${r.note}` : '')),
        is && h('button', { onclick: () => openReader(toFile(r)) }, 'Abrir no leitor'),
        is &&
          h(
            'button',
            {
              onclick: () => {
                files = got.filter((x) => /\.pdf$/i.test(x.name)).map(toFile);
                location.hash = '';
              },
            },
            'Usar em outra',
          ),
        h('button', { class: 'pri', onclick: () => download(r.data, clean(r.name)) }, 'Baixar'),
      ),
    );
  }
  out.append(rs);
}
const uniq = (l) => {
  const s = new Set();
  return l.map((r) => {
    let n = r.name,
      i = 2;
    while (s.has(n)) n = r.name.replace(/(\.[^.]+)$/, ` (${i++})$1`);
    s.add(n);
    return { ...r, name: n };
  });
};

async function exec(fn) {
  if (busy) return;
  const out = $('#out'),
    st = $('#st'),
    b = $('#run');
  out.replaceChildren();
  busy = true;
  b.disabled = true;
  st.textContent = 'Trabalhando';
  try {
    const r = (await fn()) || [];
    st.textContent = r.length ? 'Pronto' : '';
    results(out, r);
    if (r.length === 1 && r[0].data) download(r[0].data, clean(r[0].name));
    out.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  } catch (e) {
    console.error(e);
    st.textContent = '';
    if (!/destroyed|No password/i.test(e.message))
      out.append(h('div', { class: 'panel' }, h('h3', {}, 'Não deu certo'), e.message));
  }
  busy = false;
  b.disabled = false;
}

function toolView(t) {
  cur = t;
  hub.hidden = true;
  box.hidden = false;
  document.title = `${t.name} · PDF OTP`;
  files = files.filter((f) => fits(t, f));
  if (!t.multi) files = files.slice(0, 1);
  if (t.max) files = files.slice(0, t.max);
  const extra = h('div'),
    vals = (saved[t.id] ||= {}),
    st = h('span', { id: 'st', role: 'status' }),
    out = h('div', { id: 'out' }),
    run = h('button', { id: 'run', class: 'pri' }, t.go || 'Fazer agora'),
    ul = fileList(t, () => {
      const n = files.length;
      run.disabled = busy || n < (t.min || 1);
      if (t.ui === 'organize') organize(extra);
    }),
    choose = async () => add(t, [await pick(t.accept, !!t.multi)].flat().filter(Boolean), ul);
  const zone = h(
    'div',
    { class: 'zone' },
    h(
      'p',
      {},
      t.min === 2
        ? 'Solte dois ou mais arquivos aqui'
        : t.multi
          ? 'Solte um ou vários arquivos aqui'
          : 'Solte o arquivo aqui',
    ),
    h(
      'div',
      { class: 'acts' },
      h('button', { class: 'pri', onclick: choose }, 'Escolher arquivos'),
      t.camera && h('button', { onclick: () => camera(t, ul) }, 'Usar câmera'),
    ),
  );
  if (t.max === 2) zone.firstChild.textContent = 'Solte os dois arquivos aqui';
  zone.ondragover = (e) => {
    e.preventDefault();
    zone.classList.add('over');
  };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.remove('over');
    add(t, e.dataTransfer.files, ul);
  };
  box.replaceChildren(
    h(
      'button',
      {
        class: 'back',
        onclick: () => {
          location.hash = '';
        },
      },
      '← Todas as ferramentas',
    ),
    h('h1', { class: 'big' }, t.name),
    h('p', { class: 'lead' }, t.desc + '.' + (t.hint ? ' ' + t.hint : '')),
    zone,
    ul,
    extra,
  );
  if (t.ui === 'flow') flow(extra, run);
  else if (t.opts) extra.append(form(t, vals));
  if (t.ui !== 'organize') run.onclick ||= () => exec(() => t.run([...files], { ...vals }, ctx));
  else run.onclick = () => exec(saveOrder);
  box.append(h('div', { class: 'go' }, run, st), out);
  ul.draw();
  scrollTo(0, 0);
}

let pagesv = [],
  srcs = new Map(),
  sel = new Set(),
  mark = -1;
async function organize(host) {
  const gone = [...srcs.keys()].filter((f) => !files.includes(f));
  gone.forEach((f) => srcs.delete(f));
  pagesv = pagesv.filter((p) => !p.f || files.includes(p.f));
  for (const f of files)
    if (!srcs.has(f)) {
      srcs.set(f, null);
      try {
        let s;
        if (f.type.startsWith('image/')) {
          const d = await O.L.PDFDocument.create(),
            im = await O.embed(d, f),
            k = Math.min(1, 842 / Math.max(im.width, im.height));
          d.addPage([im.width * k, im.height * k]).drawImage(im, {
            x: 0,
            y: 0,
            width: im.width * k,
            height: im.height * k,
          });
          s = new File([await O.save(d)], f.name + '.pdf', { type: 'application/pdf' });
        } else s = f;
        const j = await O.js(s);
        srcs.set(f, { s, j });
        const at = mark >= 0 ? mark + 1 : pagesv.length;
        pagesv.splice(at, 0, ...[...Array(j.numPages).keys()].map((i) => ({ f, i, r: 0 })));
      } catch (e) {
        toast(e.message, 1);
      }
    }
  drawPages(host);
}
function drawPages(host) {
  if (!pagesv.length) {
    host.replaceChildren();
    return;
  }
  const again = () => drawPages(host),
    S = () => [...sel].filter((p) => pagesv.includes(p)),
    B = (i, t, fn, need = true) =>
      h(
        'button',
        {
          onclick: () => {
            if (need && !S().length) return toast('Clique nas páginas primeiro');
            fn(S());
            again();
          },
          html: icon(i),
        },
        t,
      );
  const bar = h(
    'div',
    { class: 'bar' },
    B('rotate', 'Girar', (l) =>
      l.forEach((p) => {
        p.r = (p.r + 90) % 360;
      }),
    ),
    B('copy', 'Duplicar', (l) =>
      l.forEach((p) => pagesv.splice(pagesv.indexOf(p) + 1, 0, { ...p, cv: null })),
    ),
    B('trash', 'Excluir', (l) => {
      pagesv = pagesv.filter((p) => !l.includes(p));
      sel.clear();
    }),
    B(
      'plus',
      'Página em branco',
      (l) => {
        const at = l.length ? pagesv.indexOf(l.at(-1)) + 1 : pagesv.length;
        pagesv.splice(at, 0, { blank: 1, r: 0 });
      },
      false,
    ),
    B(
      'check',
      'Selecionar todas',
      () => {
        sel.size === pagesv.length ? sel.clear() : pagesv.forEach((p) => sel.add(p));
      },
      false,
    ),
    B('undo', 'Inverter ordem', () => pagesv.reverse(), false),
    B('save', 'Salvar só selecionadas', (l) => exec(() => saveOrder(l))),
    h('span', {}, `${pagesv.length} páginas${S().length ? `, ${S().length} selecionadas` : ''}`),
  );
  const grid = h('div', { class: 'pgs' }),
    io = new IntersectionObserver(
      (es) =>
        es.forEach(async (e) => {
          if (!e.isIntersecting) return;
          io.unobserve(e.target);
          const p = e.target.p;
          if (!p.cv) {
            const j = srcs.get(p.f)?.j;
            if (!j) return;
            const v = (await j.getPage(p.i + 1)).getViewport({ scale: 1 });
            p.cv = await O.renderPage(j, p.i + 1, 224 / Math.max(v.width, v.height));
          }
          p.cv.style.transform = `rotate(${p.r}deg) scale(${p.r % 180 ? 0.75 : 1})`;
          e.target.querySelector('i').replaceChildren(p.cv);
        }),
      { rootMargin: '300px' },
    );
  pagesv.forEach((p, n) => {
    const d = h(
      'div',
      {
        class: 'pg' + (sel.has(p) ? ' sel' : ''),
        draggable: true,
        tabindex: 0,
        role: 'checkbox',
        'aria-checked': String(sel.has(p)),
        'aria-label': `Página ${n + 1}`,
      },
      h('i', {}, p.blank ? h('canvas', { width: 105, height: 148 }) : null),
      h('small', {}, p.blank ? 'em branco' : n + 1),
    );
    d.p = p;
    d.onclick = (e) => {
      if (e.shiftKey && mark >= 0) {
        const [a, b] = [mark, n].sort((x, y) => x - y);
        pagesv.slice(a, b + 1).forEach((x) => sel.add(x));
      } else sel.has(p) ? sel.delete(p) : sel.add(p);
      mark = n;
      const y = scrollY;
      again();
      scrollTo(0, y);
    };
    d.onkeydown = (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        d.click();
      }
    };
    d.ondragstart = (e) => {
      if (!sel.has(p)) {
        sel.clear();
        sel.add(p);
      }
      e.dataTransfer.setData('text/p', '1');
      d.classList.add('drag');
    };
    d.ondragover = (e) => {
      if (e.dataTransfer.types.includes('text/p')) {
        e.preventDefault();
        d.classList.add('at');
      }
    };
    d.ondragleave = () => d.classList.remove('at');
    d.ondrop = (e) => {
      if (!e.dataTransfer.types.includes('text/p')) return;
      e.preventDefault();
      e.stopPropagation();
      const m = pagesv.filter((x) => sel.has(x));
      if (m.includes(p)) return again();
      pagesv = pagesv.filter((x) => !sel.has(x));
      pagesv.splice(pagesv.indexOf(p), 0, ...m);
      again();
    };
    d.ondragend = () => d.classList.remove('drag');
    grid.append(d);
    if (!p.blank) io.observe(d);
  });
  host.replaceChildren(bar, grid);
}
async function saveOrder(only) {
  const l = Array.isArray(only) ? pagesv.filter((p) => only.includes(p)) : pagesv;
  if (!l.length) throw new Error('Nenhuma página');
  const out = await O.L.PDFDocument.create(),
    docs = new Map();
  let last = [595.28, 841.89];
  for (const f of new Set(l.map((p) => p.f).filter(Boolean))) docs.set(f, await O.load(srcs.get(f).s));
  const made = new Map();
  for (const [f, d] of docs) {
    const idx = l.filter((p) => p.f === f),
      c = await O.append(
        out,
        d,
        idx.map((p) => p.i),
        () => {},
      );
    c.forEach((p, k) => made.set(idx[k], p));
  }
  for (const p of l) {
    if (p.blank) {
      out.addPage(last);
      continue;
    }
    const g = made.get(p);
    out.addPage(g);
    last = [g.getWidth(), g.getHeight()];
    if (p.r) g.setRotation(O.degrees((g.getRotation().angle + p.r) % 360));
  }
  return [{ name: stem(files[0]?.name) + '_organizado.pdf', data: await O.save(out) }];
}

async function flow(host, run) {
  const can = TOOLS.filter((t) => t.flow);
  let all = await store.get('flows', {}),
    steps = [];
  const draw = () => {
    const names = Object.keys(all);
    host.replaceChildren(
      h(
        'div',
        { class: 'opts' },
        h(
          'label',
          { class: 'fld' },
          h('span', {}, 'Adicionar ação'),
          h(
            'select',
            {
              onchange: (e) => {
                if (e.target.value) steps.push({ id: e.target.value, o: {} });
                draw();
              },
            },
            h('option', { value: '' }, 'Escolha'),
            can.map((t) => h('option', { value: t.id }, t.name)),
          ),
        ),
        names.length
          ? h(
              'label',
              { class: 'fld' },
              h('span', {}, 'Fluxos salvos'),
              h(
                'select',
                {
                  onchange: (e) => {
                    if (e.target.value) steps = structuredClone(all[e.target.value]);
                    draw();
                  },
                },
                h('option', { value: '' }, 'Escolha'),
                names.map((n) => h('option', { value: n }, n)),
              ),
            )
          : null,
      ),
      h(
        'div',
        { class: 'steps' },
        steps.map((s, i) => {
          const t = can.find((x) => x.id === s.id);
          return h(
            'div',
            { class: 'panel' },
            h(
              'div',
              { class: 'hd' },
              h('b', {}, t.name),
              i > 0 &&
                h(
                  'button',
                  {
                    onclick: () => {
                      steps.splice(i - 1, 0, steps.splice(i, 1)[0]);
                      draw();
                    },
                  },
                  'Subir',
                ),
              h(
                'button',
                {
                  onclick: () => {
                    steps.splice(i, 1);
                    draw();
                  },
                },
                'Tirar',
              ),
            ),
            t.opts ? form(t, s.o) : null,
          );
        }),
      ),
      steps.length
        ? h(
            'p',
            {},
            h(
              'button',
              {
                onclick: async () => {
                  const n = await ask('Salvar fluxo', 'Nome', '');
                  if (!n) return;
                  all[n] = steps.map((s) => ({
                    id: s.id,
                    o: Object.fromEntries(
                      Object.entries(s.o).filter(
                        ([k, v]) =>
                          !(v instanceof Blob) &&
                          can.find((t) => t.id === s.id).opts?.find((o) => o.k === k)?.type !== 'password',
                      ),
                    ),
                  }));
                  await store.set('flows', all);
                  toast('Fluxo salvo');
                  draw();
                },
              },
              'Salvar este fluxo',
            ),
            ' ',
            names.length
              ? h(
                  'button',
                  {
                    onclick: async () => {
                      const s = h(
                          'select',
                          {},
                          names.map((n) => h('option', { value: n }, n)),
                        ),
                        n = await dialog('Apagar fluxo', s, [
                          ['Cancelar', null],
                          ['Apagar', () => s.value, true],
                        ]);
                      if (n) {
                        delete all[n];
                        await store.set('flows', all);
                        draw();
                      }
                    },
                  },
                  'Apagar um fluxo',
                )
              : null,
          )
        : h('p', { class: 'lead' }, 'Exemplo: comprimir, numerar e proteger uma pasta inteira de uma vez.'),
    );
  };
  draw();
  run.onclick = () =>
    exec(async () => {
      if (!steps.length) throw new Error('Adicione uma ação');
      let l = [...files];
      for (const s of steps)
        l = (await can.find((t) => t.id === s.id).run(l, { ...s.o }, ctx)).filter((r) => r.data).map(toFile);
      return l.map((f) => ({
        name: f.name.replace(/(_[a-z_]+)+\.pdf$/i, '').replace(/\.pdf$/i, '') + '_final.pdf',
        data: f,
      }));
    });
}

const route = () => {
  const t = TOOLS.find((x) => x.id === decodeURIComponent(location.hash.slice(1)));
  $('#q').value = '';
  t ? toolView(t) : hubView();
};
addEventListener('hashchange', route);
$('#logo').onclick = () => {
  location.hash = '';
  hubView();
};
$('#toreader').onclick = () =>
  ext ? chrome.tabs.create({ url: chrome.runtime.getURL('app.html') }) : open('app.html', '_blank');
$('#q').oninput = (e) => {
  const v = e.target.value;
  if (location.hash) history.replaceState(null, '', location.pathname);
  hubView(v);
};
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  if (!cur && e.dataTransfer.files.length) {
    files = [...e.dataTransfer.files];
    hubView();
  }
});
const got = await idb.get('inbox');
if (got?.length) {
  files = got.map(
    (f) =>
      new File([f.blob], f.name, { type: f.blob.type || (/pdf$/i.test(f.name) ? 'application/pdf' : '') }),
  );
  await idb.del('inbox');
}
route();
