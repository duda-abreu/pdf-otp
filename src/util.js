export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') typeof v === 'string' ? (e.style.cssText = v) : Object.assign(e.style, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false));
  return e;
}
const P = {
  side: 'M4 5h16v14H4zM9 5v14',
  open: 'M3 7h6l2 2h10v10H3z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  minus: 'M5 12h14',
  plus: 'M12 5v14M5 12h14',
  spread:
    'M12 6c-2-1.500-5-2-8-1.500V18c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V4.500C17 4 14 4.500 12 6zM12 6v13.500',
  one: 'M6 3h12v18H6z',
  cursor: 'M5 3l14 8-6 2-3 6z',
  hand: 'M8 12V6a1.500 1.500 0 0 1 3 0v5V4.500a1.500 1.500 0 0 1 3 0V11V6a1.500 1.500 0 0 1 3 0v8c0 4-2 7-6 7s-5-2-7-6l-1-2.500a1.500 1.500 0 0 1 2.700-1z',
  mark: 'M4 21h16M7 14l7-10 5 4-7 9H8z',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  pen: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2',
  redo: 'M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2',
  flag: 'M6 3h12v18l-6-5-6 5z',
  print: 'M7 9V3h10v6M7 18H4V9h16v9h-3M7 14h10v7H7z',
  save: 'M12 3v12M7 11l5 5 5-5M4 20h16',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  close: 'M5 5l14 14M19 5L5 19',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  rotate: 'M20 12a8 8 0 1 1-3-6.200M20 3v5h-5',
  lamp: 'M8 3h8l3 8H5zM12 11v9M8 20h8',
  book: 'M5 4h13v16H6.500A1.500 1.500 0 0 1 5 18.500zM5 18.500A1.500 1.500 0 0 1 6.500 17H18',
  edit: 'M4 20h16M6 16l1-4L17 3l3 3L10 15z',
  tools: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  sound: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.500 6a8 8 0 0 1 0 12',
  stop: 'M6 6h12v12H6z',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.500h.01',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.800 2.800M16.200 16.200L19 19M19 5l-2.800 2.800M7.800 16.200L5 19',
  rect: 'M4 6h16v12H4z',
  oval: 'M12 5c5 0 9 3 9 7s-4 7-9 7-9-3-9-7 4-7 9-7z',
  line: 'M5 19L19 5',
  arrow: 'M5 19L19 5M10 5h9v9',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  field: 'M3 7h18v10H3zM7 10v4',
  check: 'M4 4h16v16H4zM8 12l3 3 5-6',
  hide: 'M3 8h18v8H3zM3 8l18 8',
  sign: 'M3 17c4-10 7-13 8-10s-5 9-2 9 4-5 6-5-1 5 2 5 2-1 4-2M3 21h18',
  eraser: 'M8 20h12M4 15l9-9 6 6-8 8H8z',
  pencil: 'M4 20l2-6L17 3l4 4L10 18zM6 14l4 4',
  glass: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM14.500 14.500L21 21M7.500 10h5M10 7.500v5',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  al: 'M4 6h16M4 10h10M4 14h16M4 18h8',
  ac: 'M4 6h16M7 10h10M4 14h16M8 18h8',
  ar: 'M4 6h16M10 10h10M4 14h16M12 18h8',
  aj: 'M4 6h16M4 10h16M4 14h16M4 18h16',
  cover: 'M4 7h16v10H4zM8 12h8',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  list2: 'M4 5h3v3H4zM4 14h3v3H4zM10 6.500h10M10 15.500h10',
  note: 'M4 4h16v11l-5 5H4zM15 20v-5h5',
};
export const icon = (n) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"${n === 'more' || n === 'grip' ? ' data-dot' : ''}><path d="${P[n] || ''}"/></svg>`;
export const ext = typeof chrome !== 'undefined' && chrome.storage?.local ? chrome : null;
export const store = {
  async get(k, d) {
    if (ext) return (await ext.storage.local.get(k))[k] ?? d;
    const v = localStorage.getItem('pdm:' + k);
    return v ? JSON.parse(v) : d;
  },
  async set(k, v) {
    if (ext) return ext.storage.local.set({ [k]: v });
    localStorage.setItem('pdm:' + k, JSON.stringify(v));
  },
  async del(k) {
    if (ext) return ext.storage.local.remove(k);
    localStorage.removeItem('pdm:' + k);
  },
  async docs() {
    const all = ext
      ? await ext.storage.local.get(null)
      : Object.fromEntries(
          Object.keys(localStorage)
            .filter((k) => k.startsWith('pdm:doc:'))
            .map((k) => [k.slice(4), JSON.parse(localStorage[k])]),
        );
    return Object.entries(all)
      .filter(([k]) => k.startsWith('doc:'))
      .map(([k, v]) => ({ id: k.slice(4), ...v }))
      .sort((a, b) => b.last - a.last);
  },
};

const db = () =>
  new Promise((ok, no) => {
    const r = indexedDB.open('pdm', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((ok, no) => {
    const q = fn(d.transaction('kv', mode).objectStore('kv'));
    q.onsuccess = () => ok(q.result);
    q.onerror = () => no(q.error);
  });
};
export const idb = {
  get: (k) => tx('readonly', (s) => s.get(k)),
  set: (k, v) => tx('readwrite', (s) => s.put(v, k)),
  del: (k) => tx('readwrite', (s) => s.delete(k)),
  keys: () => tx('readonly', (s) => s.getAllKeys()),
};
export function download(data, name, type = 'application/pdf') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
let toastT;
export function toast(msg, err) {
  let t = $('#toast');
  if (!t) document.body.append((t = h('div', { id: 'toast', role: 'status' })));
  t.textContent = msg;
  t.className = 'on' + (err ? ' err' : '');
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.className = ''), err ? 7000 : 3200);
}
export function dialog(title, body, buttons = [['Fechar', null]]) {
  return new Promise((ok) => {
    const d = h(
      'dialog',
      { class: 'dlg' },
      h('h2', {}, title),
      h('div', { class: 'dlg-b' }, body),
      h(
        'div',
        { class: 'dlg-f' },
        buttons.map(([t, v, pri]) =>
          h(
            'button',
            {
              class: pri ? 'pri' : '',
              onclick: () => {
                d.close();
                ok(typeof v === 'function' ? v() : v);
              },
            },
            t,
          ),
        ),
      ),
    );
    d.addEventListener('cancel', () => ok(null));
    d.addEventListener('close', () => {
      d.remove();
      ok(null);
    });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
        e.preventDefault();
        d.querySelector('.pri')?.click();
      }
      e.stopPropagation();
    });
    document.body.append(d);
    d.showModal();
    (d.querySelector('.dlg-b input,.dlg-b textarea,.dlg-b select') || d.querySelector('.pri'))?.focus();
  });
}
export async function ask(title, label, value = '', type = 'text') {
  const i = h('input', { type, value });
  return dialog(title, h('label', { class: 'fld' }, label, i), [
    ['Cancelar', null],
    ['OK', () => i.value, true],
  ]);
}
export const pick = (accept, multiple) =>
  new Promise((ok) => {
    const i = h('input', { type: 'file', accept, multiple });
    i.onchange = () => ok(multiple ? [...i.files] : i.files[0]);
    i.addEventListener('cancel', () => ok(multiple ? [] : null));
    i.click();
  });
export const unpack = async (url) =>
  Uint8Array.from(atob(await (await fetch(url + '.json')).json()), (c) => c.charCodeAt(0));
export const stem = (n) => (n || 'documento').replace(/\.[^.]+$/, '');
export const clean = (n) => (n || 'documento').replace(/[\\/:*?"<>|]+/g, '_');
export async function theme() {
  const c = { accent: '', ui: 'escuro', page: 'normal', ...(await store.get('cfg', {})) };
  const r = document.documentElement;
  if (['', '#efa3c6', '#b9487d'].includes(c.accent)) c.accent = c.ui === 'claro' ? '#b9487d' : '#efa3c6';
  r.style.setProperty('--ac', c.accent);
  r.dataset.ui = c.ui;
  r.dataset.page = c.page;
  const m = /^#(..)(..)(..)/.exec(c.accent),
    lum = m ? parseInt(m[1], 16) * 0.299 + parseInt(m[2], 16) * 0.587 + parseInt(m[3], 16) * 0.114 : 0;
  r.style.setProperty('--on', lum > 140 ? '#1b181b' : '#fff');
  return c;
}
