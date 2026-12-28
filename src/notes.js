import { pageRows, outlinePages } from './rows.js';

const KIND = {
  Highlight: 'Destaque',
  Underline: 'Sublinhado',
  Squiggly: 'Sublinhado',
  StrikeOut: 'Riscado',
  Text: 'Nota',
  FreeText: 'Texto',
};
const TONES = [
  ['Vermelho', 0],
  ['Laranja', 28],
  ['Amarelo', 52],
  ['Verde', 125],
  ['Azul', 210],
  ['Roxo', 275],
  ['Rosa', 330],
  ['Vermelho', 360],
];
function tone([r, g, b]) {
  const max = Math.max(r, g, b),
    d = max - Math.min(r, g, b);
  if (d < 25) return 'Cinza';
  const x = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return TONES.toSorted((p, q) => Math.abs(p[1] - x * 60) - Math.abs(q[1] - x * 60))[0][0];
}
const tidy = (s) =>
  (s || '')
    .replace(/-\s*\n\s*(?=[a-zà-ú])/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export async function collect(pdf) {
  const out = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const p = await pdf.getPage(n),
      vp = p.getViewport({ scale: 1 });
    for (const a of await p.getAnnotations()) {
      const kind = KIND[a.subtype];
      if (!kind) continue;
      const own = a.subtype === 'FreeText' ? a.textContent?.join('\n') || a.contentsObj?.str : a.overlaidText,
        note = a.subtype === 'FreeText' ? '' : tidy(a.contentsObj?.str),
        text = tidy(own),
        [x0, y0, x1, y1] = vp.convertToViewportRectangle(a.rect),
        col = a.color ? [...a.color] : [255, 228, 92];
      if (!text && !note && kind !== 'Destaque') continue;
      out.push({
        n,
        kind,
        text,
        note,
        x: Math.min(x0, x1),
        y: Math.min(y0, y1),
        h: Math.abs(y1 - y0),
        top: Math.max(a.rect[1], a.rect[3]),
        hex: '#' + col.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''),
        tone: tone(col),
        page: { w: vp.width, h: vp.height },
        key: [n, ...a.rect.map(Math.round)].join('_'),
      });
    }
  }
  out.sort((a, b) => a.n - b.n || a.y - b.y || a.x - b.x);
  return join(out);
}
function join(list) {
  const out = [];
  for (const a of list) {
    const p = out.at(-1);
    if (
      p &&
      a.kind === 'Destaque' &&
      p.kind === a.kind &&
      p.n === a.n &&
      p.hex === a.hex &&
      !p.note &&
      !a.note &&
      p.text &&
      a.text &&
      a.y - p.end < a.h * 0.55 &&
      a.y > p.end - a.h &&
      a.y - p.last > a.h * 0.4 &&
      !/[.!?:]["”’)]?$/.test(p.text)
    ) {
      p.text = /[a-zà-ú]-$/.test(p.text) ? p.text.slice(0, -1) + a.text : p.text + ' ' + a.text;
      p.end = a.y + a.h;
      p.last = a.y;
    } else out.push({ ...a, end: a.y + a.h, last: a.y });
  }
  return out;
}

async function heads(pdf) {
  const o = await outlinePages(pdf);
  if (o.length) return o;
  const out = [];
  for (let n = 1; n <= Math.min(pdf.numPages, 400); n++)
    for (const r of (await pageRows(pdf, n)).rows)
      if (/^\s*\d{1,2}(\.\d{1,2}){0,2}\.?\s+[A-ZÀ-Ú]/.test(r.text) && r.text.trim().length < 80 && r.h > 12.5)
        out.push({ n, y: Infinity, title: r.text.trim(), d: 0 });
  return out;
}

export async function summary(pdf, items, title, notes = {}) {
  const hs = await heads(pdf),
    parts = [];
  let cur = null;
  for (const a of items) {
    const at = hs.findLast((t) => t.n < a.n || (t.n === a.n && t.y >= a.top - 2)),
      name = at?.title || '';
    if (!cur || cur.name !== name) parts.push((cur = { name, items: [] }));
    cur.items.push({ ...a, mine: notes[a.key] || '' });
  }
  return { title, parts };
}
const says = (a) => a.text || (a.kind === 'Destaque' ? '(trecho sem texto)' : '');
export const markdown = ({ title, parts }) =>
  [
    `# ${title}`,
    ...parts.flatMap((p) => [
      ...(p.name ? [`## ${p.name}`] : []),
      p.items
        .map((a) =>
          [
            `- ${says(a) || a.note} (p. ${a.n})`,
            ...(says(a) && a.note ? [`  - Nota: ${a.note}`] : []),
            ...(a.mine ? [`  - ${a.mine.replace(/\n/g, '\n    ')}`] : []),
          ].join('\n'),
        )
        .join('\n'),
    ]),
  ].join('\n\n') + '\n';
export const plain = ({ title, parts }) =>
  [
    title,
    ...parts.flatMap((p) => [
      ...(p.name ? [p.name.toUpperCase()] : []),
      ...p.items.map((a) =>
        [
          `• ${says(a) || a.note} (p. ${a.n})`,
          ...(says(a) && a.note ? [`   Nota: ${a.note}`] : []),
          ...(a.mine ? [`   ${a.mine}`] : []),
        ].join('\n'),
      ),
    ]),
  ].join('\n\n') + '\n';
export async function word({ title, parts }) {
  const { docx } = await import('./office.js'),
    line = (t, o = {}) => ({
      runs: [{ t, b: !!o.b, i: !!o.i, size: o.size || 11, font: {} }],
      text: t,
      size: o.size || 11,
      level: o.level || 0,
      align: 'left',
      x0: 72 + (o.in || 0),
      x1: 523,
    });
  return docx([
    {
      w: 595,
      h: 842,
      blocks: [
        line(title, { level: 1, b: 1, size: 20 }),
        ...parts.flatMap((p) => [
          ...(p.name ? [line(p.name, { level: 2, b: 1, size: 14 })] : []),
          ...p.items.flatMap((a) => [
            line(`• ${says(a) || a.note} (p. ${a.n})`),
            ...(says(a) && a.note ? [line('Nota: ' + a.note, { i: 1 })] : []),
            ...(a.mine ? [line(a.mine, { i: 1 })] : []),
          ]),
        ]),
      ],
    },
  ]);
}
