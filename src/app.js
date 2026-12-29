import {
  $,
  $$,
  h,
  icon,
  store,
  idb,
  ext,
  toast,
  dialog,
  ask,
  pick,
  download,
  stem,
  clean,
  theme,
} from './util.js';
import { pdfjs, openPdf, renderPage, toBlob } from './pdfjs.js';
import * as draft from './draft.js';
import { Peek, textUnder } from './peek.js';
const { EventBus, PDFViewer, PDFLinkService, PDFFindController, GenericL10n, LinkTarget } =
  await import('../vendor/pdfjs/pdf_viewer.js');
const T = pdfjs.AnnotationEditorType,
  AP = pdfjs.AnnotationEditorParamsType;
let cfg = await theme();
if (window.top !== window) throw document.body.replaceChildren('Abra em uma aba própria.');

export const S = {
  bytes: null,
  name: '',
  url: null,
  handle: null,
  saveHandle: null,
  id: null,
  meta: {},
  pdf: null,
  mode: 'read',
  dirty: false,
  password: undefined,
};
const bus = new EventBus(),
  link = new PDFLinkService({
    eventBus: bus,
    externalLinkTarget: LinkTarget.BLANK,
    externalLinkRel: 'noopener noreferrer',
  });
const finder = new PDFFindController({ linkService: link, eventBus: bus });
const viewer = new PDFViewer({
  container: $('#vc'),
  viewer: $('#viewer'),
  eventBus: bus,
  linkService: link,
  findController: finder,
  l10n: new GenericL10n('pt-BR'),
  annotationEditorMode: T.NONE,
  imageResourcesPath: 'vendor/pdfjs/images/',
  enableHighlightFloatingButton: true,
  annotationEditorHighlightColors: 'yellow=#FFE45C,green=#8BE8A4,blue=#86CBFF,pink=#FF9FCB,red=#FF8A80',
});
link.setViewer(viewer);
let editor, book, flow;
$$('[data-a]').forEach((b) => {
  b.innerHTML = icon({ fprev: 'prev', fnext: 'next', fclose: 'close' }[b.dataset.a] || b.dataset.a);
  b.setAttribute('aria-label', b.title);
  b.onclick = (e) => act(b.dataset.a, e);
});
$('#logo').onclick = () => home();
$$('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));

const busy = (v) => {
  $('#load').hidden = v == null;
  if (v != null) $('#load i').style.width = Math.max(8, v * 100) + '%';
};
function fetchBytes(url) {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('GET', url);
    x.responseType = 'arraybuffer';
    x.withCredentials = /^https?:/.test(url);
    x.onprogress = (e) => busy(e.lengthComputable ? e.loaded / e.total : 0.3);
    x.onerror = () => no(new Error('rede'));
    x.onload = () =>
      (x.status === 0 || x.status < 400) && x.response?.byteLength
        ? ok(new Uint8Array(x.response))
        : no(new Error('HTTP ' + x.status));
    x.send();
  });
}
export async function openUrl(url) {
  if (!/^(https?|file|blob|chrome-extension):/i.test(url)) return toast('Endereço não aceito.', 1);
  const name = decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || 'documento.pdf');
  document.title = name;
  busy(0.1);
  try {
    await openBytes(await fetchBytes(url), {
      url,
      name: /\.pdf$/i.test(name) ? name : name + '.pdf',
      hash: url.split('#')[1],
    });
  } catch (e) {
    busy();
    home();
    if (/^file:/.test(url))
      dialog(
        'Não abriu o arquivo',
        h(
          'p',
          {},
          'Falta liberar arquivos do computador. Nas extensões do Opera GX, abra “PDF OTP” e ligue “Permitir acesso a URLs de arquivos”.',
        ),
        ext
          ? [
              ['Fechar', null],
              [
                'Abrir extensões',
                () => chrome.tabs.create({ url: 'chrome://extensions/?id=' + chrome.runtime.id }),
                true,
              ],
            ]
          : undefined,
      );
    else
      dialog('Não abriu o PDF', h('p', {}, `O site não entregou o arquivo (${e.message}).`), [
        ['Fechar', null],
        ['Abrir no leitor do Opera', () => bypass(url), true],
      ]);
  }
}
async function bypass(url) {
  if (ext) {
    const t = await chrome.tabs.getCurrent();
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [9],
      addRules: [
        {
          id: 9,
          priority: 5,
          action: { type: 'allow' },
          condition: { tabIds: [t.id], resourceTypes: ['main_frame'] },
        },
      ],
    });
  }
  location.href = url;
}
export async function openFile(file, handle) {
  await openBytes(new Uint8Array(await file.arrayBuffer()), { name: file.name, handle });
}
async function pickOpen() {
  if (window.showOpenFilePicker) {
    try {
      const [hd] = await showOpenFilePicker({
        types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }],
      });
      return openFile(await hd.getFile(), hd);
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const f = await pick('.pdf,application/pdf');
  if (f) openFile(f);
}
async function openBytes(bytes, { name, url = null, handle = null, hash, from } = {}) {
  if (S.dirtyNow?.() && !(await sure())) return busy();
  busy(0.5);
  stopRead();
  S.password = undefined;
  let pdf;
  try {
    pdf = await load(bytes);
  } catch (e) {
    busy();
    home();
    return toast(
      e.name === 'InvalidPDFException'
        ? 'PDF danificado. Tente “Reparar PDF” nas ferramentas.'
        : 'PDF não abriu.',
      1,
    );
  }
  Object.assign(S, {
    bytes,
    name,
    url,
    handle,
    saveHandle: null,
    dirty: !!from,
    id: from?.id || pdf.fingerprints[0],
  });
  saved = null;
  const info = (await pdf.getMetadata().catch(() => null))?.info || {};
  const old = await store.get('doc:' + S.id, {});
  S.meta = {
    page: 1,
    marks: [],
    ...old,
    name,
    url: url && !url.startsWith('blob:') ? url : old.url && !handle ? old.url : null,
    pages: pdf.numPages,
    title: old.title || info.Title?.trim() || stem(name),
    last: Date.now(),
  };
  if (handle) idb.set('h:' + S.id, handle).catch(() => {});
  $('#home').hidden = true;
  document.body.classList.add('has');
  show(pdf, S.meta.loc, hash);
  pdf
    .getPage(Math.min(pdf.numPages, S.meta.loc?.p || 1))
    .then((p) => Promise.all([p.getTextContent(), p.getOperatorList()]))
    .then(([t, o]) => {
      const image = o.fnArray.some(
        (f) => f === pdfjs.OPS.paintImageXObject || f === pdfjs.OPS.paintInlineImageXObject,
      );
      if (pdf === S.pdf && image && !t.items.some((i) => i.str.trim()))
        toast('PDF escaneado. Em Editar, dá para transformar em texto.');
    })
    .catch(() => {});
  $('#back').hidden = true;
  await setMode('read', true);
  fillSide();
  saveMeta();
  if (from) {
    await keep();
    await draft.drop(from.key);
    toast('Mudanças recuperadas. Salve para guardar no arquivo.');
  } else await offer();
  if (!S.meta.cover)
    renderPage(pdf, 1, 200 / (await pdf.getPage(1)).getViewport({ scale: 1 }).width)
      .then((c) => {
        S.meta.cover = c.toDataURL('image/jpeg', 0.7);
        saveMeta();
      })
      .catch(() => {});
  if (cfg.start && cfg.start !== 'read') setMode(cfg.start);
}
async function offer() {
  const d = (await draft.list().catch(() => [])).find((x) => x.id === S.id);
  if (!d) return;
  const id = S.id,
    yes = await dialog(
      'Recuperar mudanças?',
      h('p', {}, `Este PDF tem mudanças de ${draft.when(d)} que não foram salvas no arquivo.`),
      [
        ['Apagar mudanças', false],
        ['Recuperar', true, true],
      ],
    );
  if (S.id !== id || yes == null) return;
  if (yes) {
    await reload(await draft.bytes(d.key), true, d.page);
    await keep();
  }
  await draft.drop(d.key);
}
const load = (bytes) =>
  openPdf(bytes, {
    onPassword: async (wrong) => {
      const p = await ask(
        'PDF com senha',
        wrong ? 'Senha errada. Tente de novo' : 'Senha do PDF',
        '',
        'password',
      );
      if (p != null) S.password = p;
      return p;
    },
    ...(S.password ? { password: S.password } : {}),
  });
function show(pdf, loc, hash) {
  const old = S.pdf;
  S.pdf = pdf;
  busy();
  document.title = S.meta.title || S.name;
  $('#of').textContent = 'de ' + pdf.numPages;
  bus._on(
    'pagesinit',
    () => {
      viewer.spreadMode = S.meta.spread || 0;
      viewer.scrollMode = S.meta.scroll || 0;
      if (S.meta.rot) viewer.pagesRotation = S.meta.rot;
      viewer.currentScaleValue = S.meta.scale || cfg.zoom || 'auto';
      if (hash) link.setHash(hash);
      else if (loc)
        viewer.scrollPageIntoView({
          pageNumber: Math.min(loc.p, pdf.numPages),
          destArray: loc.x == null ? null : [null, { name: 'XYZ' }, loc.x, loc.y, null],
          allowNegativeOffset: true,
        });
      ui();
    },
    { once: true },
  );
  viewer.setDocument(pdf);
  link.setDocument(pdf);
  finder.setDocument(pdf);
  if (old && old !== pdf) old.destroy();
  pdf.annotationStorage.onSetModified = () => {
    S.dirty = true;
    ui();
  };
}

async function reload(bytes, dirty = true, at) {
  S.bytes = bytes;
  S.dirty = dirty;
  const v = viewer._location,
    loc = at && at !== v?.pageNumber ? { p: at } : v ? { p: v.pageNumber, x: v.left, y: v.top } : null;
  show(await load(bytes), loc);
  fillSide();
  ui();
}
let mt, full;
const saveMeta = () => {
  clearTimeout(mt);
  mt = setTimeout(
    () =>
      S.id &&
      store.set('doc:' + S.id, S.meta).catch(() => {
        if (!full) toast('Sem espaço para guardar sua página e marcadores. Tire PDFs antigos da estante.', 1);
        full = true;
      }),
    400,
  );
};
bus.on('updateviewarea', ({ location: l }) => {
  if (S.mode !== 'read' || !S.id || !l) return;
  S.meta.page = l.pageNumber;
  S.meta.loc = { p: l.pageNumber, x: l.left, y: l.top };
  S.meta.scale = viewer.currentScaleValue;
  S.meta.last = Date.now();
  saveMeta();
});
bus.on('pagechanging', ui);
bus.on('scalechanging', ui);
bus.on('spreadmodechanged', ui);

async function home() {
  if (S.dirtyNow?.() && !(await sure())) return;
  stopRead();
  const docs = await store.docs(),
    lost = await draft.list().catch(() => []),
    hm = $('#home');
  document.body.classList.remove('has');
  for (const k of ['reader', 'editor', 'book', 'flow', 'back']) $('#' + k).hidden = true;
  $('#sub').hidden = true;
  $('#side').hidden = true;
  hm.hidden = false;
  document.title = 'PDF OTP';
  hm.replaceChildren(
    h('h1', {}, 'Sua estante', h('span', { class: 'cur' }, '_')),
    h(
      'p',
      {},
      docs.length
        ? 'Volta na página onde você parou.'
        : 'Abra um PDF ou arraste para cá. Ele fica guardado aqui com a página onde você parou.',
    ),
    h(
      'div',
      { class: 'acts' },
      h('button', { class: 'pri', html: icon('open') + 'Abrir PDF', onclick: pickOpen }),
      h('button', { html: icon('tools') + 'Ferramentas PDF', onclick: () => openTools() }),
      h('button', { html: icon('gear') + 'Personalizar', onclick: settings }),
    ),
    lost.length &&
      h(
        'div',
        { class: 'lost' },
        h('h2', {}, 'Mudanças não salvas'),
        lost.map((d) =>
          h(
            'div',
            {},
            h('b', {}, d.title || d.name),
            h('span', {}, draft.when(d)),
            h('button', { class: 'pri', onclick: () => rescue(d) }, 'Recuperar'),
            h(
              'button',
              {
                onclick: async () => {
                  await draft.drop(d.key);
                  home();
                },
              },
              'Apagar',
            ),
          ),
        ),
      ),
    h(
      'div',
      { class: 'shelf' },
      docs.map((d) =>
        h(
          'div',
          { class: 'wrapbk' },
          h('button', {
            class: 'rm',
            title: 'Tirar da estante',
            html: icon('close'),
            onclick: async () => {
              await store.del('doc:' + d.id);
              idb.del('h:' + d.id);
              home();
            },
          }),
          h(
            'button',
            { class: 'bk', onclick: () => openDoc(d) },
            h('span', { class: 'cv', style: d.cover ? { backgroundImage: `url(${d.cover})` } : {} }),
            h('b', {}, d.title || d.name),
            h('small', {}, `Página ${d.page || 1} de ${d.pages}`),
            h('progress', { max: d.pages, value: d.page || 1 }),
          ),
        ),
      ),
    ),
  );
}
async function rescue(d) {
  await openBytes(await draft.bytes(d.key), { name: d.name, url: d.url, from: d });
  if (S.id === d.id) goto(d.page);
}
async function openDoc(d) {
  if (d.url) return openUrl(d.url);
  const hd = await idb.get('h:' + d.id).catch(() => null);
  if (hd)
    try {
      if ((await hd.requestPermission({ mode: 'read' })) === 'granted')
        return openFile(await hd.getFile(), hd);
    } catch {}
  toast('Escolha o arquivo de novo: ' + d.name);
  pickOpen();
}

let moving = 0;
async function setMode(m, fresh) {
  if (moving && !fresh) return;
  moving++;
  try {
    await change(m, fresh);
  } finally {
    moving--;
  }
}
async function leave(from, page) {
  try {
    const out = await from.finish();
    if (out) await reload(out, true, page);
    return true;
  } catch (e) {
    console.error(e);
    toast('Não consegui aplicar suas mudanças: ' + e.message, 1);
  }
}
async function change(m, fresh) {
  if (!S.pdf || (m === S.mode && !fresh)) return;
  stopRead();
  peek.hide();
  $('#back').hidden = true;
  const page = curPage();
  if (S.mode !== 'read' && !fresh) S.meta.loc = { p: page };
  if (!fresh) {
    if (S.mode === 'read') {
      tool(T.NONE);
      await new Promise((r) => setTimeout(r, 0));
      await syncReader();
    }
    if (S.mode === 'edit' && editor && !(await leave(editor, page))) return;
    if (S.mode === 'book' && book && !(await leave(book, page))) return;
  } else {
    editor?.close();
    book?.close();
  }
  flow?.close();
  S.mode = m;
  for (const [k, v] of [
    ['reader', 'read'],
    ['editor', 'edit'],
    ['book', 'book'],
    ['flow', 'flow'],
  ])
    $('#' + k).hidden = v !== m;
  document.body.dataset.mode = m;
  $('#ann').hidden = m !== 'read';
  $('#zoomg').hidden = false;
  $('#sub').hidden = true;
  $('#sub').replaceChildren();
  try {
    if (m === 'read' && !fresh) {
      viewer.update();
      if (viewer.pagesCount) viewer.currentPageNumber = page;
    }
    if (m === 'edit') {
      editor ||= new (await import('./editor.js')).Editor($('#editor'), $('#sub'), { ui, busy });
      await editor.open(S.bytes, S.password, page, viewer.currentScale * CSS);
    }
    if (m === 'book') {
      book ||= new (await import('./book.js')).Book($('#book'), {
        ui,
        cfg: () => cfg,
        page: (p) => {
          S.meta.page = p;
          S.meta.loc = { p };
          saveMeta();
        },
        mark: (p) => toggleMark(p),
        marked: (p) => !!S.meta.marks?.some((m) => m.p === p),
        peek: (e, find) => cfg.peek !== 'nao' && peek.watch(e, find),
      });
      await book.open(S.pdf, S.bytes, S.password, page, shortTitle());
    }
    if (m === 'flow') {
      flow ||= new (await import('./flow.js')).Flow($('#flow'), $('#sub'), {
        ui,
        scan: async () => {
          await setMode('read');
          await scan();
          setMode('flow');
        },
        look: (n, e) => peek.open(S.pdf, n, 'Original', { x: e.clientX, y: e.clientY }),
        page: (p) => {
          S.meta.page = p;
          S.meta.loc = { p };
          saveMeta();
        },
      });
      await flow.open(S.pdf, page);
    }
  } catch (e) {
    console.error(e);
    toast(
      m === 'edit' && /encrypt|password|senha/i.test(e.message)
        ? 'PDF protegido. Remova a senha nas ferramentas.'
        : 'Esse modo não abriu: ' + e.message,
      1,
    );
    S.mode = 'read';
    await change('read', true);
    viewer.update();
    viewer.currentPageNumber = page;
  }
  ui();
}
async function syncReader() {
  const st = S.pdf.annotationStorage;
  if (!st.size || (!st.modifiedIds?.ids?.size && !S.dirty)) return;
  const b = new Uint8Array(await S.pdf.saveDocument());
  await reload(b);
}
const curPage = () =>
  (S.mode === 'edit'
    ? editor?.current
    : S.mode === 'book'
      ? book?.current
      : S.mode === 'flow'
        ? flow?.current
        : viewer.currentPageNumber) || 1;
export async function currentBytes() {
  if (S.mode === 'edit') return (await editor.bytes()) || S.bytes;
  if (S.mode === 'book') return (await book.bytes()) || S.bytes;
  if (S.pdf.annotationStorage.size && S.dirty) {
    viewer._layerProperties?.annotationEditorUIManager?.commitOrRemove?.();
    return new Uint8Array(await S.pdf.saveDocument());
  }
  return S.bytes;
}
S.dirtyNow = () => S.dirty || (S.mode === 'edit' && editor?.dirty) || (S.mode === 'book' && book?.dirty);
const sure = async () => {
  const ok = await dialog('Sair sem salvar?', h('p', {}, 'Suas mudanças neste PDF serão perdidas.'), [
    ['Ficar', false],
    ['Sair sem salvar', true, true],
  ]);
  if (ok) await forget();
  return ok;
};
async function snapshot() {
  if (S.mode === 'edit') return (await editor.peek()) || S.bytes;
  if (S.mode === 'book') return (await book.bytes()) || S.bytes;
  if (S.pdf.annotationStorage.size && S.dirty) return new Uint8Array(await S.pdf.saveDocument());
  return S.bytes;
}
let saved = null,
  keeping = null,
  rest = 0;
const state = () => {
  const own =
    S.mode === 'edit'
      ? [editor.stack.length, editor.stack.at(-1), editor.redos.length]
      : S.mode === 'book'
        ? [book.undos.length, book.undos.at(-1), book.redos.length]
        : S.mode === 'read' && S.pdf.annotationStorage.size
          ? [S.pdf.annotationStorage.serializable.hash]
          : [];
  return [S.id, S.bytes, ...own];
};
const equal = (a, b) => a?.length === b.length && b.every((v, i) => v === a[i]);
function keep() {
  return (keeping ||= (async () => {
    const t = performance.now();
    try {
      const now = state(),
        id = S.id,
        bytes = await snapshot();
      if (S.id !== id || !S.dirtyNow()) return;
      await draft.put({ id, name: S.name, title: S.meta.title, url: S.meta.url, page: curPage() }, bytes);
      saved = now;
      if (S.id !== id || !S.dirtyNow()) await draft.drop();
    } catch (e) {
      console.warn(e);
    } finally {
      keeping = null;
      rest = performance.now() + Math.max(3000, (performance.now() - t) * 15);
    }
  })());
}
async function forget() {
  await keeping;
  saved = null;
  await draft.drop().catch(() => {});
}
const tick = () => {
  if (!S.pdf || moving || keeping || !$('#home').hidden || !S.dirtyNow()) return;
  if (!equal(saved, state())) keep();
};
setInterval(() => performance.now() > rest && tick(), 2000);
document.addEventListener('visibilitychange', () => document.hidden && tick());
addEventListener('beforeunload', (e) => {
  if (S.dirtyNow()) e.preventDefault();
});

const CSS = 96 / 72;
const FITS = {
  book: ['page-fit', '1.25', '1.5', '2', '3', '4'],
  flow: ['0.75', '1', '1.25', '1.5', '2'],
};
function zoomNow() {
  if (S.mode === 'book') return book?.zoomv > 1 ? [book.zoomv] : ['page-fit', 1];
  if (S.mode === 'flow') return [(flow?.cfg?.size || 19) / 19];
  if (S.mode === 'edit') return [editor?.fit || (editor?.scale || CSS) / CSS, (editor?.scale || CSS) / CSS];
  return [viewer.currentScaleValue, viewer.currentScale];
}
function showZoom() {
  const z = $('#zoom'),
    [v, k = v] = zoomNow(),
    pct = Math.round(k * 100),
    ok = FITS[S.mode],
    custom = z.querySelector('[value=custom]');
  for (const o of z.options) if (o !== custom) o.hidden = o.disabled = !!ok && !ok.includes(o.value);
  const hit = [...z.options].find(
    (o) => o !== custom && !o.hidden && (o.value === String(v) || Math.round(o.value * 100) === pct),
  );
  custom.textContent = pct + '%';
  z.value = hit ? hit.value : 'custom';
}
function setZoom(v) {
  if (S.mode === 'book') book.setZoom(+v || 1);
  else if (S.mode === 'flow') flow.set('size', Math.max(13, Math.min(40, 19 * v)));
  else if (S.mode === 'edit') editor.zoom(+v ? v * CSS : v);
  else viewer.currentScaleValue = v;
  ui();
}
function ui() {
  const p = curPage(),
    has = !!S.pdf && $('#home').hidden;
  if (document.activeElement !== $('#pg')) $('#pg').value = has ? p : '';
  $$('#bar button,#bar input,#bar select').forEach((b) => {
    if (!['open', 'tools', 'more', 'side'].includes(b.dataset.a)) b.disabled = !has;
  });
  $$('[data-mode]').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === S.mode && has));
  if (!has) return;
  showZoom();
  $('[data-a=spread]').classList.toggle('on', S.mode === 'read' && viewer.spreadMode > 0);
  $('[data-a=spread]').hidden = S.mode !== 'read';
  $('[data-a=flag]').classList.toggle(
    'on',
    S.meta.marks?.some((m) => m.p === p),
  );
  $('[data-a=save]').title = S.dirtyNow() ? 'Salvar mudanças (Ctrl+S)' : 'Salvar (Ctrl+S)';
  $$('.th').forEach((t, i) => t.classList.toggle('on', i + 1 === p));
  if (!$('#thumbs').hidden && !$('#side').hidden) $('.th.on')?.scrollIntoView({ block: 'nearest' });
}
export function goto(n) {
  n = Math.max(1, Math.min(S.pdf.numPages, n | 0));
  if (S.mode === 'edit') editor.goto(n);
  else if (S.mode === 'flow') flow.goto(n);
  else if (S.mode === 'book') book.goto(n);
  else viewer.currentPageNumber = n;
  ui();
}
$('#pg').onchange = (e) => {
  const v = e.target.value.trim(),
    n = parseInt(v);
  if (n) goto(n);
  e.target.blur();
  ui();
};
$('#zoom').onchange = (e) => {
  setZoom(e.target.value);
  e.target.blur();
};
const step = (d) => {
  if (S.mode === 'flow') flow.size(d);
  else if (S.mode === 'book') book.setZoom(book.zoomv * (d > 0 ? 1.25 : 1 / 1.25));
  else if (S.mode === 'edit') editor.zoom(editor.scale * (d > 0 ? 1.15 : 1 / 1.15));
  else if (d > 0) viewer.increaseScale();
  else viewer.decreaseScale();
  ui();
};
async function act(a, e) {
  switch (a) {
    case 'side':
      if (S.pdf) $('#side').hidden = !$('#side').hidden;
      ui();
      break;
    case 'open':
      pickOpen();
      break;
    case 'search':
      if (S.mode !== 'read') await setMode('read');
      $('#find').hidden = false;
      $('#fq').select();
      $('#fq').focus();
      break;
    case 'fclose':
      $('#find').hidden = true;
      bus.dispatch('findbarclose', { source: window });
      break;
    case 'fprev':
      find('again', true);
      break;
    case 'fnext':
      find('again');
      break;
    case 'prev':
      S.mode === 'book' ? book.turn(-1) : S.mode === 'read' ? viewer.previousPage() : goto(curPage() - 1);
      break;
    case 'next':
      S.mode === 'book' ? book.turn(1) : S.mode === 'read' ? viewer.nextPage() : goto(curPage() + 1);
      break;
    case 'minus':
      step(-1);
      break;
    case 'plus':
      step(1);
      break;
    case 'spread':
      S.meta.spread = viewer.spreadMode = viewer.spreadMode ? 0 : 1;
      if (viewer.spreadMode) viewer.currentScaleValue = 'page-fit';
      saveMeta();
      ui();
      break;
    case 'cursor':
      tool(T.NONE);
      break;
    case 'mark':
      tool(T.HIGHLIGHT);
      break;
    case 'text':
      tool(T.FREETEXT);
      break;
    case 'pen':
      tool(T.INK);
      break;
    case 'image':
      tool(T.STAMP);
      setTimeout(() => param(AP.CREATE), 60);
      break;
    case 'undo':
    case 'redo':
      S.mode === 'edit'
        ? editor[a]()
        : S.mode === 'book'
          ? book[a]()
          : bus.dispatch('editingaction', { source: window, name: a });
      break;
    case 'flag':
      toggleMark();
      break;
    case 'sound':
      reading ? stopRead() : readAloud();
      break;
    case 'tools':
      openTools();
      break;
    case 'print':
      askPrint();
      break;
    case 'save':
      save();
      break;
    case 'more':
      menu(e.currentTarget);
      break;
  }
}

const param = (type, value) => bus.dispatch('switchannotationeditorparams', { source: window, type, value });
const pal = ['#111111', '#d92d20', '#1d5fd6', '#148a4a', '#8a3ffc', '#f28c00'];
const ann = {
  [T.INK]: { c: '#1d5fd6', s: 2, o: 100 },
  [T.FREETEXT]: { c: '#111111', s: 14 },
  [T.HIGHLIGHT]: { c: '#FFE45C', s: 12 },
  ...(await store.get('ann', {})),
};
function tool(mode) {
  if (S.mode !== 'read') return;
  if (viewer.annotationEditorMode === mode && mode !== T.STAMP) mode = T.NONE;
  viewer.annotationEditorMode = { mode };
}
bus.on('annotationeditormodechanged', ({ mode }) => {
  for (const [a, m] of [
    ['cursor', T.NONE],
    ['mark', T.HIGHLIGHT],
    ['text', T.FREETEXT],
    ['pen', T.INK],
    ['image', T.STAMP],
  ])
    $(`[data-a=${a}]`).classList.toggle('on', m === mode);
  if (S.mode !== 'read') return;
  const sub = $('#sub'),
    a = ann[mode];
  sub.hidden = !a;
  if (!a) return sub.replaceChildren();
  const set = () => {
    store.set('ann', ann);
    if (mode === T.INK) {
      param(AP.INK_COLOR, a.c);
      param(AP.INK_THICKNESS, a.s);
      param(AP.INK_OPACITY, a.o);
    } else if (mode === T.FREETEXT) {
      param(AP.FREETEXT_COLOR, a.c);
      param(AP.FREETEXT_SIZE, a.s);
    } else {
      param(AP.HIGHLIGHT_COLOR, a.c);
      param(AP.HIGHLIGHT_THICKNESS, a.s);
    }
    sub.querySelectorAll('.dot').forEach((d) => d.classList.toggle('on', d.dataset.c === a.c));
  };
  const cols = mode === T.HIGHLIGHT ? ['#FFE45C', '#8BE8A4', '#86CBFF', '#FF9FCB', '#FF8A80'] : pal,
    rng = (t, k, mn, mx) =>
      h(
        'label',
        {},
        t,
        h('input', {
          type: 'range',
          min: mn,
          max: mx,
          value: a[k],
          oninput: (e) => {
            a[k] = +e.target.value;
            set();
          },
        }),
      );
  sub.replaceChildren(
    ...cols.map((c) =>
      h('button', {
        class: 'dot',
        title: 'Cor ' + c,
        style: { background: c },
        'data-c': c,
        onclick: () => {
          a.c = c;
          set();
        },
      }),
    ),
    mode === T.HIGHLIGHT
      ? ''
      : h('input', {
          type: 'color',
          value: a.c,
          title: 'Outra cor',
          oninput: (e) => {
            a.c = e.target.value;
            set();
          },
        }),
    h('i', { class: 'v' }),
    rng(
      mode === T.FREETEXT ? 'Tamanho' : 'Espessura',
      's',
      mode === T.FREETEXT ? 6 : 1,
      mode === T.FREETEXT ? 72 : mode === T.INK ? 20 : 24,
    ),
    mode === T.INK ? rng('Opacidade', 'o', 5, 100) : '',
    h(
      'span',
      { class: 'hint' },
      {
        [T.INK]: 'Desenhe na página.',
        [T.FREETEXT]: 'Clique onde quer escrever. Para mudar o texto do PDF, use Editar.',
        [T.HIGHLIGHT]: 'Selecione o texto ou arraste.',
      }[mode],
    ),
  );
  set();
});

const find = (type = '', back = false) =>
  bus.dispatch('find', {
    source: window,
    type,
    query: $('#fq').value,
    caseSensitive: $('#fcase').checked,
    entireWord: $('#fword').checked,
    highlightAll: true,
    findPrevious: back,
    matchDiacritics: false,
  });
$('#fq').oninput = () => find();
$('#fcase').onchange = () => find();
$('#fword').onchange = () => find();
$('#fq').onkeydown = (e) => {
  if (e.key === 'Enter') find('again', e.shiftKey);
  if (e.key === 'Escape') act('fclose');
  e.stopPropagation();
};
bus.on('updatefindmatchescount', ({ matchesCount: m }) => {
  $('#fres').textContent = m.total ? `${m.current} de ${m.total}` : '';
});
bus.on('updatefindcontrolstate', ({ state, matchesCount: m }) => {
  $('#fres').textContent = state === 1 ? 'Nada encontrado' : m.total ? `${m.current} de ${m.total}` : '';
});

$$('.tabs button').forEach(
  (b) =>
    (b.onclick = () => {
      $$('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
      $$('.pane').forEach((p) => (p.hidden = p.id !== b.dataset.t));
    }),
);
$('.tabs button').classList.add('on');
$('[data-t=notes]').addEventListener('click', () => notes());
let io;
async function fillSide() {
  const pdf = S.pdf;
  io?.disconnect();
  io = new IntersectionObserver(
    (es) =>
      es.forEach(async (e) => {
        if (!e.isIntersecting || e.target.done) return;
        e.target.done = 1;
        const n = +e.target.dataset.n;
        try {
          const p = await pdf.getPage(n),
            c = await renderPage(pdf, n, 264 / p.getViewport({ scale: 1 }).width);
          e.target.querySelector('canvas').replaceWith(c);
        } catch {}
      }),
    { root: $('#thumbs'), rootMargin: '300px' },
  );
  $('#thumbs').replaceChildren(
    ...Array.from({ length: pdf.numPages }, (_, i) => {
      const t = h(
        'button',
        { class: 'th', 'data-n': i + 1, title: 'Página ' + (i + 1), onclick: () => goto(i + 1) },
        h('canvas', { width: 132, height: 180 }),
        String(i + 1),
      );
      io.observe(t);
      return t;
    }),
  );
  const tree = (items, d = 0) =>
    items.flatMap((o) => [
      h(
        'div',
        { class: 'it', style: { paddingLeft: d * 12 + 'px' } },
        h(
          'button',
          {
            onclick: async () => {
              if (o.url) return open(o.url, '_blank', 'noopener');
              const dest = typeof o.dest === 'string' ? await pdf.getDestination(o.dest) : o.dest;
              if (!dest) return;
              if (S.mode === 'read') link.goToDestination(o.dest);
              else goto((typeof dest[0] === 'object' ? await pdf.getPageIndex(dest[0]) : dest[0]) + 1);
            },
          },
          o.title,
        ),
      ),
      ...tree(o.items, d + 1),
    ]);
  const o = await pdf.getOutline().catch(() => null);
  if (pdf !== S.pdf) return;
  $('#outline').replaceChildren(...(o?.length ? tree(o) : [h('p', {}, 'Este PDF não tem sumário.')]));
  const at = await pdf.getAttachments().catch(() => null);
  $('#files').replaceChildren(
    ...(at
      ? Object.values(at).map((f) =>
          h(
            'div',
            { class: 'it' },
            h(
              'button',
              { onclick: () => download(f.content, clean(f.filename), 'application/octet-stream') },
              f.filename,
            ),
          ),
        )
      : [h('p', {}, 'Sem anexos.')]),
  );
  marks();
  if (!$('#notes').hidden) notes();
}
let noteJob, tone;
async function notes() {
  const job = (noteJob = {}),
    box = $('#notes'),
    { collect, summary, markdown, plain, word } = await import('./notes.js');
  if (!box.childElementCount) box.replaceChildren(h('p', {}, 'Procurando…'));
  let pdf = S.pdf,
    own;
  try {
    const bytes = S.dirtyNow() ? await snapshot() : S.bytes;
    if (bytes !== S.bytes || S.pdf.annotationStorage.size) pdf = own = await load(bytes);
    const all = await collect(pdf);
    if (job !== noteJob) return;
    const mine = (S.meta.notes ||= {}),
      tones = [...new Map(all.map((a) => [a.tone, a.hex]))],
      on = tones.some(([t]) => t === tone) ? tone : null,
      list = on ? all.filter((a) => a.tone === on) : all,
      build = async () => {
        const d = await load(bytes);
        try {
          return await summary(d, list, shortTitle(), mine);
        } finally {
          d.destroy();
        }
      },
      name = clean(stem(S.name)) + ' - resumo';
    if (!all.length)
      return box.replaceChildren(
        h('p', {}, 'Nada marcado ainda. Use o marca-texto em Ler ou no Livro e os trechos aparecem aqui.'),
      );
    box.replaceChildren(
      h(
        'div',
        { class: 'nacts' },
        h(
          'button',
          {
            class: 'pri',
            onclick: async () => {
              await navigator.clipboard.writeText(plain(await build()));
              toast('Resumo copiado');
            },
          },
          'Copiar resumo',
        ),
        h('button', { onclick: async () => download(await word(await build()), name + '.docx') }, 'Word'),
        h(
          'button',
          {
            title: 'Para Obsidian, Notion e afins',
            onclick: async () =>
              download(markdown(await build()), name + '.md', 'text/markdown;charset=utf-8'),
          },
          'Markdown',
        ),
      ),
      tones.length > 1
        ? h(
            'div',
            { class: 'tones' },
            h('button', { class: on ? '' : 'on', onclick: () => ((tone = null), notes()) }, 'Todas'),
            tones.map(([t, hex]) =>
              h('button', {
                class: 'dot' + (t === on ? ' on' : ''),
                title: 'Só ' + t.toLowerCase(),
                'aria-label': 'Só ' + t.toLowerCase(),
                style: { background: hex },
                onclick: () => ((tone = t), notes()),
              }),
            ),
          )
        : '',
      ...list.map((a) =>
        h(
          'div',
          { class: 'nt', style: { borderLeftColor: a.hex } },
          h(
            'button',
            { class: 'tx', title: 'Ir para a página ' + a.n, onclick: () => spot(a.n, a.y / a.page.h) },
            h('small', {}, `${a.kind}, p. ${a.n}`),
            a.text || a.note || 'Trecho sem texto',
          ),
          a.text && a.note ? h('p', {}, a.note) : '',
          mine[a.key] ? h('p', { class: 'mine' }, mine[a.key]) : '',
          h(
            'button',
            {
              class: 'add',
              onclick: async () => {
                const v = h('textarea', { rows: 4, value: mine[a.key] || '' });
                const t = await dialog(
                  'Sua anotação',
                  h('label', { class: 'fld' }, a.text.slice(0, 140), v),
                  [
                    ['Cancelar', null],
                    ['Guardar', () => v.value.trim(), true],
                  ],
                );
                if (t == null) return;
                if (t) mine[a.key] = t;
                else delete mine[a.key];
                saveMeta();
                notes();
              },
            },
            mine[a.key] ? 'Mudar anotação' : 'Anotar',
          ),
        ),
      ),
    );
  } catch (e) {
    console.error(e);
    if (job === noteJob) box.replaceChildren(h('p', {}, 'Não consegui ler as marcações.'));
  } finally {
    own?.destroy();
  }
}
let noted;
setInterval(() => {
  if (!S.pdf || moving || $('#side').hidden || $('#notes').hidden || $('dialog[open]')) return;
  const now = state();
  if (equal(noted, now)) return;
  noted = now;
  notes();
}, 1500);
async function spot(n, part = 0) {
  if (S.mode !== 'read') return goto(n);
  const v = (await S.pdf.getPage(n)).getViewport({ scale: 1 }),
    [x, y] = v.convertToPdfPoint(0, Math.max(0, part * v.height - 60));
  viewer.scrollPageIntoView({
    pageNumber: n,
    destArray: [null, { name: 'XYZ' }, x, y, null],
    allowNegativeOffset: true,
  });
  ui();
}
const peek = new Peek({
  pdf: () => S.pdf,
  go: (n, part) => {
    const from = curPage(),
      l = S.mode === 'read' ? viewer._location : null,
      b = $('#back');
    spot(n, part);
    b.textContent = 'Voltar à página ' + from;
    b.hidden = false;
    b.onclick = () => {
      b.hidden = true;
      if (l && S.mode === 'read')
        viewer.scrollPageIntoView({
          pageNumber: l.pageNumber,
          destArray: [null, { name: 'XYZ' }, l.left, l.top, null],
          allowNegativeOffset: true,
        });
      else goto(from);
    };
  },
});
$('#vc').addEventListener('pointermove', (e) => {
  if (cfg.peek === 'nao' || viewer.annotationEditorMode !== T.NONE || e.pointerType !== 'mouse') return;
  peek.watch(e, () => {
    if (!getSelection().isCollapsed) return null;
    const a = e.target.closest?.('.linkAnnotation a'),
      hash = a?.getAttribute('href')?.split('#')[1];
    if (a && !/^[a-z]+:/i.test(a.getAttribute('href')) && hash) return { hash };
    return textUnder(e);
  });
});
$('#vc').addEventListener('scroll', () => peek.hide());
function marks() {
  if (S.mode === 'book') book?.refresh();
  $('#marks').replaceChildren(
    h('button', { onclick: toggleMark, style: { marginBottom: '8px' } }, 'Marcar página atual'),
    ...(S.meta.marks || [])
      .sort((a, b) => a.p - b.p)
      .map((m) =>
        h(
          'div',
          { class: 'it' },
          h('button', { onclick: () => goto(m.p) }, `${m.n} (p. ${m.p})`),
          h('button', {
            title: 'Renomear',
            html: icon('pencil'),
            onclick: async () => {
              const n = await ask('Renomear marcador', 'Nome', m.n);
              if (n) {
                m.n = n;
                marks();
                saveMeta();
              }
            },
          }),
          h('button', {
            title: 'Apagar',
            html: icon('trash'),
            onclick: () => {
              S.meta.marks = S.meta.marks.filter((x) => x !== m);
              marks();
              saveMeta();
              ui();
            },
          }),
        ),
      ),
  );
}
const shortTitle = () =>
  (S.meta.title || S.name)
    .replace(/^Microsoft \w+ - /, '')
    .replace(/\.(pdf|docx?|pptx?|xlsx?|html?|tex|dvi|odt)$/i, '');
async function toggleMark(page) {
  const quick = page > 0,
    p = quick ? page : curPage(),
    l = (S.meta.marks ||= []),
    i = l.findIndex((m) => m.p === p);
  if (i >= 0) {
    l.splice(i, 1);
    if (!quick) toast('Marcador removido');
  } else {
    const n = quick ? 'Página ' + p : await ask('Marcar página ' + p, 'Nome do marcador', 'Página ' + p);
    if (!n) return;
    l.push({ p, n });
    if (!quick) toast('Página marcada');
  }
  marks();
  saveMeta();
  ui();
}

async function write(handle, bytes) {
  const w = await handle.createWritable();
  await w.write(bytes);
  await w.close();
}
async function save(as) {
  if (!S.pdf) return;
  busy(0.6);
  try {
    if (S.mode === 'edit') await editor.commit();
    const bytes = await currentBytes();
    let hd = as ? null : S.saveHandle;
    if (!hd && window.showSaveFilePicker)
      try {
        hd = await showSaveFilePicker({
          suggestedName: clean(S.name),
          ...(S.handle ? { startIn: S.handle } : {}),
          types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }],
        });
      } catch (e) {
        if (e.name === 'AbortError') return busy();
      }
    if (hd) {
      await write(hd, bytes);
      S.saveHandle = hd;
      toast('Salvo em ' + hd.name);
    } else {
      download(bytes, clean(S.name));
      toast('Salvo em Downloads');
    }
    S.bytes = bytes;
    S.dirty = false;
    editor && (editor.dirty = false);
    book && (book.dirty = false);
    await forget();
    saveMeta();
  } catch (e) {
    console.error(e);
    toast('Não salvou: ' + e.message, 1);
  }
  busy();
  ui();
}
async function savePage(kind) {
  const n = curPage(),
    name = `${stem(S.name)} - página ${n}`,
    bytes = await currentBytes();
  if (kind === 'png') {
    const pdf = await load(bytes);
    download(await toBlob(await renderPage(pdf, n, 3)), clean(name) + '.png', 'image/png');
    return pdf.destroy();
  }
  const L = await import('../vendor/pdf-lib.js'),
    src = await L.PDFDocument.load(bytes, { password: S.password || '', updateMetadata: false }),
    out = await L.PDFDocument.create();
  (await out.copyPages(src, [n - 1])).forEach((p) => out.addPage(p));
  download(await out.save(), clean(name) + '.pdf');
  toast('Página salva');
}
async function askPrint() {
  if (!S.pdf || $('dialog[open]')) return;
  const { range } = await import('./ops.js'),
    n = S.pdf.numPages,
    which = h(
      'select',
      {},
      [
        ['t', `Todas (${n})`],
        ['a', `Só a atual (${curPage()})`],
        ['r', 'Intervalo'],
        ['i', 'Só ímpares'],
        ['p', 'Só pares'],
      ].map(([v, t]) => h('option', { value: v }, t)),
    ),
    text = h('input', {
      type: 'text',
      placeholder: 'Ex.: 1-3, 5, 8-',
      'aria-label': 'Páginas para imprimir',
    }),
    back = h('input', { type: 'checkbox' }),
    info = h('p', { class: 'note', role: 'status' }),
    pages = () => {
      if (which.value === 'r' && !text.value.trim()) throw new Error('Escreva as páginas.');
      const l = range(
        { t: '', a: String(curPage()), r: text.value, i: 'ímpares', p: 'pares' }[which.value],
        n,
      );
      if (!l.length) throw new Error('Nenhuma página nessa escolha.');
      return l.map((i) => i + 1);
    },
    show = () => {
      text.hidden = which.value !== 'r';
      try {
        const l = pages();
        info.textContent = l.length === 1 ? '1 página' : `${l.length} páginas`;
      } catch (e) {
        info.textContent = e.message;
      }
    };
  which.onchange = () => {
    show();
    if (!text.hidden) text.focus();
  };
  text.oninput = show;
  show();
  const list = await dialog(
    'Imprimir',
    h(
      'div',
      {},
      h('label', { class: 'fld' }, 'Páginas', which, text),
      h('label', { class: 'ck' }, back, ' Começar pela última'),
      info,
    ),
    [
      ['Cancelar', null],
      [
        'Imprimir',
        () => {
          try {
            const l = pages();
            return back.checked ? l.reverse() : l;
          } catch (e) {
            toast(e.message, 1);
            return null;
          }
        },
        true,
      ],
    ],
  );
  if (list) print(list);
}
async function print(list) {
  if (!S.pdf) return;
  const bytes = await currentBytes(),
    pdf = bytes === S.bytes ? S.pdf : await load(bytes),
    box = $('#printc'),
    urls = [];
  box.replaceChildren();
  const v0 = (await pdf.getPage(list[0])).getViewport({ scale: 1 });
  try {
    for (const [i, n] of list.entries()) {
      busy(i / list.length);
      const c = await renderPage(pdf, n, (150 / 72) * (list.length > 60 ? 0.8 : 1.25), {
        intent: 'print',
        annotationMode: 1,
      });
      const u = URL.createObjectURL(await toBlob(c, 'image/jpeg', 0.93));
      urls.push(u);
      c.width = 0;
      box.append(h('img', { src: u, alt: '' }));
    }
    await Promise.all($$('img', box).map((i) => i.decode()));
  } catch (e) {
    busy();
    return toast('Impressão falhou: ' + e.message, 1);
  }
  busy();
  const st = h('style', {}, `@page{size:${v0.width}pt ${v0.height}pt;margin:0}`);
  document.head.append(st);
  addEventListener(
    'afterprint',
    () => {
      st.remove();
      box.replaceChildren();
      urls.forEach((u) => URL.revokeObjectURL(u));
      if (pdf !== S.pdf) pdf.destroy();
    },
    { once: true },
  );
  window.print();
}

let reading = null;
function stopRead() {
  if (!reading) return;
  reading = null;
  speechSynthesis.cancel();
  $('[data-a=sound]').innerHTML = icon('sound');
}
async function readAloud() {
  if (!S.pdf) return;
  const me = (reading = {});
  $('[data-a=sound]').innerHTML = icon('stop');
  for (let n = curPage(); n <= S.pdf.numPages && reading === me; n++) {
    const t = (await (await S.pdf.getPage(n)).getTextContent()).items
      .map((i) => i.str + (i.hasEOL ? '\n' : ''))
      .join('')
      .replace(/-\n(?=[a-zà-ú])/g, '')
      .replace(/\s+/g, ' ');
    if (reading !== me) return;
    if (n !== curPage()) goto(n);
    for (const s of t.match(/[^.!?;]+[.!?;]*/g) || []) {
      if (reading !== me) return;
      if (!s.trim()) continue;
      await new Promise((r) => {
        const u = new SpeechSynthesisUtterance(s.trim());
        u.lang = cfg.voice || 'pt-BR';
        u.rate = cfg.rate || 1;
        u.onend = u.onerror = r;
        speechSynthesis.speak(u);
      });
    }
  }
  if (reading === me) {
    stopRead();
    toast('Fim da leitura');
  }
}

async function openTools(id = '') {
  if (S.pdf && $('#home').hidden)
    await idb.set('inbox', [
      { name: S.name, blob: new Blob([await currentBytes()], { type: 'application/pdf' }) },
    ]);
  const u = 'tools.html' + (id ? '#' + id : '');
  ext ? chrome.tabs.create({ url: chrome.runtime.getURL(u) }) : open(u, '_blank');
}
async function scan() {
  const page = curPage();
  toast('Lendo o documento. Isso leva alguns segundos por página.');
  try {
    const { recognizeBytes } = await import('./ocr.js'),
      r = await recognizeBytes(await currentBytes(), S.password, {
        tick: (t, v) => {
          toast(t);
          busy(v);
        },
      });
    busy();
    if (!r.bytes) return toast('Este PDF já tem texto.');
    await reload(r.bytes, true, page);
    toast('Texto reconhecido. Já dá para buscar e copiar.');
  } catch (e) {
    busy();
    console.error(e);
    toast('Não consegui ler: ' + e.message, 1);
  }
}

function menu(btn) {
  $('.menu')?.remove();
  const has = S.pdf && $('#home').hidden,
    rd = has && S.mode === 'read';
  const it = (t, i, f, k) =>
    h(
      'button',
      {
        role: 'menuitem',
        onclick: () => {
          m.remove();
          f();
        },
      },
      h('span', { html: icon(i) }),
      t,
      k ? h('small', {}, k) : '',
    );
  const m = h(
    'div',
    { class: 'menu', role: 'menu' },
    it('Estante', 'book', home),
    has && [
      it('Salvar como…', 'save', () => save(true), 'Ctrl+Shift+S'),
      it('Salvar página atual (PDF)', 'one', () => savePage()),
      it('Salvar página atual (imagem)', 'image', () => savePage('png')),
      it('Imprimir página atual', 'print', () => print([curPage()])),
      it('Cobrir dados com tarja…', 'hide', () => openTools('sensivel')),
      h('hr'),
    ],
    rd && [
      it('Girar', 'rotate', () => {
        S.meta.rot = viewer.pagesRotation = (viewer.pagesRotation + 90) % 360;
        saveMeta();
      }),
      it(
        viewer.spreadMode === 2 ? 'Duas páginas: sem capa sozinha' : 'Duas páginas: capa sozinha',
        'cover',
        () => {
          S.meta.spread = viewer.spreadMode = viewer.spreadMode === 2 ? 1 : 2;
          saveMeta();
        },
      ),
      it(
        ['Rolagem: horizontal', 'Rolagem: página por página', 'Rolagem: vertical'][
          { 0: 0, 1: 1, 3: 2 }[viewer.scrollMode] ?? 2
        ],
        'list',
        () => {
          S.meta.scroll = viewer.scrollMode = { 0: 1, 1: 3, 3: 0 }[viewer.scrollMode] ?? 0;
          saveMeta();
        },
      ),
      it(
        document.body.classList.contains('hand') ? 'Voltar a selecionar texto' : 'Mão: arrastar página',
        'hand',
        () => document.body.classList.toggle('hand'),
      ),
    ],
    rd && it('Reconhecer texto escaneado (OCR)', 'text', scan),
    has && [it('Apresentação', 'full', present, 'F5'), it('Propriedades', 'info', props), h('hr')],
    it('Personalizar', 'gear', settings),
  );
  document.body.append(m);
  const r = btn.getBoundingClientRect();
  m.style.top = r.bottom + 6 + 'px';
  m.style.left = Math.max(8, r.right - m.offsetWidth) + 'px';
  m.querySelector('button').focus();
  const off = (e) => {
    if (e.type === 'keydown' ? e.key === 'Escape' : !m.contains(e.target)) {
      m.remove();
      removeEventListener('pointerdown', off, true);
      removeEventListener('keydown', off, true);
    }
  };
  setTimeout(() => {
    addEventListener('pointerdown', off, true);
    addEventListener('keydown', off, true);
  });
}
async function present() {
  const z = viewer.currentScaleValue,
    s = viewer.scrollMode;
  await $('#main').requestFullscreen();
  if (S.mode !== 'read') return;
  viewer.scrollMode = 3;
  viewer.currentScaleValue = 'page-fit';
  document.addEventListener(
    'fullscreenchange',
    () => {
      viewer.scrollMode = s;
      viewer.currentScaleValue = z;
    },
    { once: true },
  );
}
async function props() {
  const { info } = await S.pdf.getMetadata(),
    v = (await S.pdf.getPage(curPage())).getViewport({ scale: 1 }),
    dt = pdfjs.PDFDateString.toDateObject(info.ModDate);
  const rows = {
    Arquivo: S.name,
    Tamanho: (S.bytes.length / 1024 / 1024).toFixed(2) + ' MB',
    Páginas: S.pdf.numPages,
    'Página atual': `${Math.round(v.width * 0.3528)} × ${Math.round(v.height * 0.3528)} mm`,
    Título: info.Title,
    Autor: info.Author,
    Assunto: info.Subject,
    Programa: info.Creator || info.Producer,
    Modificado: dt?.toLocaleString('pt-BR'),
    Versão: info.PDFFormatVersion,
  };
  dialog(
    'Propriedades',
    h(
      'dl',
      {},
      Object.entries(rows)
        .filter(([, x]) => x)
        .flatMap(([k, x]) => [h('dt', {}, k), h('dd', {}, String(x))]),
    ),
  );
}
async function settings() {
  const f = (l, k, opts) =>
    h(
      'label',
      { class: 'fld' },
      l,
      h(
        'select',
        {
          onchange: (e) => {
            cfg[k] = e.target.value;
            apply();
          },
        },
        opts.map(([v, t]) => h('option', { value: v, selected: (cfg[k] || opts[0][0]) === v }, t)),
      ),
    );
  const apply = async () => {
    await store.set('cfg', cfg);
    cfg = await theme();
  };
  await dialog(
    'Personalizar',
    h(
      'div',
      {},
      h(
        'label',
        { class: 'fld' },
        'Cor de destaque',
        h(
          'span',
          { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
          ...['#efa3c6', '#b9487d', '#c9a3ef', '#9e9eff', '#a3d9c6', '#ffb38a'].map((c) =>
            h('button', {
              class: 'dot',
              type: 'button',
              title: c,
              style: { background: c },
              onclick: () => {
                cfg.accent = c;
                apply();
              },
            }),
          ),
          h('input', {
            type: 'color',
            value: cfg.accent,
            title: 'Outra cor',
            oninput: (e) => {
              cfg.accent = e.target.value;
              apply();
            },
          }),
        ),
      ),
      f('Interface', 'ui', [
        ['escuro', 'Escura'],
        ['claro', 'Clara'],
      ]),
      f('Cor das páginas', 'page', [
        ['normal', 'Original'],
        ['escuro', 'Escura, para noite'],
        ['sepia', 'Sépia'],
      ]),
      f('PDF abre em', 'start', [
        ['read', 'Ler'],
        ['flow', 'Texto'],
        ['edit', 'Editar'],
        ['book', 'Livro'],
      ]),
      f('Prévia de figura e referência ao parar o mouse', 'peek', [
        ['sim', 'Ligada'],
        ['nao', 'Desligada'],
      ]),
      f('Zoom inicial', 'zoom', [
        ['auto', 'Automático'],
        ['page-width', 'Largura'],
        ['page-fit', 'Página inteira'],
        ['1', '100%'],
      ]),
      f('Voz lê em', 'voice', [
        ['pt-BR', 'Português'],
        ['en-US', 'Inglês'],
        ['es-ES', 'Espanhol'],
      ]),
    ),
  );
}

addEventListener('keydown', (e) => {
  const c = e.ctrlKey || e.metaKey,
    k = e.key.toLowerCase(),
    typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (c && ['o', 'f', 's', 'p', 'd', '=', '+', '-', '0'].includes(k)) {
    if (!S.pdf && k !== 'o') return;
    e.preventDefault();
    if (k === 'o') pickOpen();
    if (k === 'f') act('search');
    if (k === 's') save(e.shiftKey);
    if (k === 'p') askPrint();
    if (k === 'd') toggleMark();
    if (k === '=' || k === '+') step(1);
    if (k === '-') step(-1);
    if (k === '0') setZoom(S.mode === 'read' ? 'auto' : 1);
    return;
  }
  if (typing || !S.pdf || !$('#home').hidden || $('dialog[open]')) return;
  if (S.mode !== 'read' && c && (k === 'z' || k === 'y')) {
    e.preventDefault();
    return act(k === 'y' || e.shiftKey ? 'redo' : 'undo');
  }
  if (e.key === 'F4') {
    e.preventDefault();
    act('side');
  } else if (e.key === 'F5' && document.fullscreenEnabled) {
    e.preventDefault();
    present();
  } else if (
    !c &&
    (S.mode === 'book' || viewer.scrollMode === 3 || viewer.currentScaleValue === 'page-fit') &&
    S.mode !== 'edit' &&
    S.mode !== 'flow' &&
    ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', ' '].includes(e.key) &&
    !e.target.closest?.('.annotationEditorLayer [class$=Editor]')
  ) {
    e.preventDefault();
    act(['ArrowRight', 'PageDown', ' '].includes(e.key) && !e.shiftKey ? 'next' : 'prev');
  }
});
$('#vc').addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    viewer.updateScale({ scaleFactor: Math.exp(-e.deltaY / 400), origin: [e.clientX, e.clientY] });
    ui();
  },
  { passive: false },
);
let grab;
$('#vc').addEventListener('pointerdown', (e) => {
  if (
    document.body.classList.contains('hand') &&
    e.button === 0 &&
    !e.target.closest('a,input,textarea,select')
  )
    grab = [e.clientX, e.clientY, e.currentTarget.scrollLeft, e.currentTarget.scrollTop];
});
addEventListener('pointermove', (e) => {
  if (grab) {
    $('#vc').scrollLeft = grab[2] - e.clientX + grab[0];
    $('#vc').scrollTop = grab[3] - e.clientY + grab[1];
  }
});
addEventListener('pointerup', () => (grab = null));
addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) {
    e.preventDefault();
    document.body.classList.add('drop');
  }
});
addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('drop');
});
addEventListener('drop', async (e) => {
  document.body.classList.remove('drop');
  const it = e.dataTransfer.items[0],
    f = e.dataTransfer.files[0];
  if (!f) return;
  e.preventDefault();
  if (!/pdf$/i.test(f.type || f.name)) {
    await idb.set(
      'inbox',
      [...e.dataTransfer.files].map((x) => ({ name: x.name, blob: x })),
    );
    return openTools2();
  }
  openFile(f, await it.getAsFileSystemHandle?.());
});
const openTools2 = () =>
  ext ? chrome.tabs.create({ url: chrome.runtime.getURL('tools.html') }) : open('tools.html', '_blank');

const q = location.search,
  qs = new URLSearchParams(q);
ui();
if (q.startsWith('?src=')) openUrl(q.slice(5) + location.hash);
else if (qs.get('file')) openUrl(qs.get('file'));
else if (qs.get('inbox')) {
  const [f] = (await idb.get('view')) || [];
  f ? openFile(new File([f.blob], f.name)) : home();
} else if (qs.get('doc')) {
  const d = (await store.docs()).find((x) => x.id === qs.get('doc'));
  await home();
  if (d) openDoc(d);
} else home();
