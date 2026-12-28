import * as O from './ops.js';
import * as F from './office.js';
import { h, stem, dialog } from './util.js';

const { L, N, MM, SIZES } = O;
const PDF = '.pdf,application/pdf',
  IMG = 'image/*,.bmp';
const pdf = async (file, doc, tag, o) => ({
  name: `${stem(file.name)}${tag}.pdf`,
  data: await O.save(doc, o),
  src: file,
});
const each = (fn) => async (files, o, c) => {
  const out = [];
  for (const [i, f] of files.entries()) {
    c.tick(files.length > 1 ? `${f.name} (${i + 1} de ${files.length})` : 'Trabalhando');
    const r = await fn(f, o, c, i);
    out.push(...[r].flat().filter(Boolean));
  }
  return out;
};
const edit = (tag, fn, o2) =>
  each(async (f, o, c, i) => {
    const d = await O.load(f);
    const r = await fn(d, o, c, f, i);
    return pdf(f, r instanceof L.PDFDocument ? r : d, tag, o2);
  });
const pages = { k: 'pages', label: 'Páginas', type: 'text', ph: 'Todas. Ex.: 1-3, 5, 8-' };
const POS = [
  ['bc', 'Embaixo, centro'],
  ['br', 'Embaixo, direita'],
  ['bl', 'Embaixo, esquerda'],
  ['tc', 'Em cima, centro'],
  ['tr', 'Em cima, direita'],
  ['tl', 'Em cima, esquerda'],
];
const FONTS = [
  ['Helvetica', 'Sem serifa'],
  ['TimesRoman', 'Com serifa'],
  ['Courier', 'Monoespaçada'],
  ['HelveticaBold', 'Sem serifa, negrito'],
];
const size = [
  ['a4', 'A4'],
  ['a5', 'A5'],
  ['a3', 'A3'],
  ['carta', 'Carta'],
  ['oficio', 'Ofício'],
];
const spot = (pos, w, H, tw, sz, m) => [
  pos[1] === 'l' ? m : pos[1] === 'r' ? w - m - tw : (w - tw) / 2,
  pos[0] === 'b' ? m : H - m - sz * 0.72,
];
const hoje = () => new Date().toLocaleDateString('pt-BR');
const fill = (t, i, n, f) =>
  t
    .replace(/\{n\}/g, i)
    .replace(/\{total\}/g, n)
    .replace(/\{data\}/g, hoje())
    .replace(/\{arquivo\}/g, stem(f.name));
const read = (mode, pics) => async (f, o, c) => {
  const d = await O.js(f),
    out = [];
  for (const i of O.range(o.pages, d.numPages)) {
    c.tick(`Página ${i + 1} de ${d.numPages}`);
    const a = await O.analyse(d, i + 1, pics);
    a.blocks = mode ? O.paragraphs(a) : [];
    out.push(a);
  }
  if (!out.some((p) => p.lines.length))
    c.warn(`${f.name}: sem texto. Parece digitalizado. Use antes “Reconhecer texto (OCR)”.`);
  return out;
};
const canvases = async (f, o, c, dpi) => {
  const d = await O.js(f),
    out = [];
  for (const i of O.range(o.pages, d.numPages)) {
    c.tick(`Página ${i + 1} de ${d.numPages}`);
    const k = await O.renderPage(d, i + 1, dpi / 72, { annotationMode: 1 });
    k.dpi = dpi;
    k.n = i + 1;
    out.push(k);
  }
  return out;
};
const pad = (n, t) => String(n).padStart(String(t).length, '0');
const view = (title, ...kids) => ({ node: h('div', { class: 'panel' }, h('h3', {}, title), ...kids) });
const list = (items) =>
  h(
    'ul',
    {},
    items.map(([k, t]) => h('li', { class: k }, t)),
  );
const say = (name, text, type = 'text/plain') => ({
  name,
  data: new Blob([text], { type: type + ';charset=utf-8' }),
});
const viaPrint = async (files, o, c) => {
  for (const f of files) {
    c.tick(f.name);
    await c.print((await F.toHtml(f)).whole, stem(f.name));
  }
  return [
    { node: h('div', { class: 'panel' }, 'Na janela de impressão, escolha “Salvar como PDF” e confirme.') },
  ];
};
const formFields = async (f) => {
  const d = await O.load(f),
    form = d.getForm(),
    out = {};
  form.getFields().forEach((x) => {
    const k = x.getName();
    if (x instanceof L.PDFTextField) out[k] = x.getText() || '';
    else if (x instanceof L.PDFCheckBox) out[k] = x.isChecked();
    else if (x instanceof L.PDFDropdown || x instanceof L.PDFOptionList) out[k] = x.getSelected().join('; ');
    else if (x instanceof L.PDFRadioGroup) out[k] = x.getSelected() || '';
  });
  return { d, form, out };
};
const csv = (rows) =>
  '\ufeff' +
  rows
    .map((r) =>
      r.map((c) => (/[;"\n]/.test((c = String(c ?? ''))) ? `"${c.replace(/"/g, '""')}"` : c)).join(';'),
    )
    .join('\r\n');

export const CATS = [
  ['org', 'Organizar páginas'],
  ['para', 'Converter para PDF'],
  ['de', 'Converter de PDF'],
  ['pag', 'Marcar e padronizar'],
  ['opt', 'Comprimir e consertar'],
  ['seg', 'Proteger e limpar'],
  ['ext', 'Extrair e pesquisar'],
  ['form', 'Formulários'],
  ['rev', 'Conferir e revisar'],
  ['auto', 'Automatizar'],
];
const ocr = each(async (f, o, c) => {
  const { recognize } = await import('./ocr.js');
  let doc, src;
  if (f.type.startsWith('image/')) {
    doc = await L.PDFDocument.create();
    const im = await O.embed(doc, f),
      k = Math.min(0.75, 842 / Math.max(im.width, im.height));
    doc
      .addPage([im.width * k, im.height * k])
      .drawImage(im, { x: 0, y: 0, width: im.width * k, height: im.height * k });
    src = new File([await O.save(doc)], stem(f.name) + '.pdf', { type: 'application/pdf' });
  } else src = f;
  doc = await O.load(src);
  const j = await O.js(src),
    r = await recognize(doc, j, {
      pages: O.range(o.pages, j.numPages),
      mode: o.how,
      lang: o.lang,
      straight: o.straight,
      all: o.all,
      tick: c.tick,
    });
  if (!r.count) {
    c.warn(`${f.name}: as páginas já têm texto. Marque “Refazer” se quiser ler de novo.`);
    return { name: src.name, data: src, src };
  }
  if (o.how === 'txt') return say(stem(f.name) + '.txt', r.text.map((p) => p.text).join('\n\n\f'));
  return pdf(src, doc, o.how === 'editar' ? '_editavel' : '_pesquisavel');
});

export const TOOLS = [
  {
    id: 'juntar',
    cat: 'org',
    name: 'Juntar PDFs',
    desc: 'Vários arquivos em um só, na ordem que você quiser',
    accept: PDF,
    multi: 1,
    min: 2,
    opts: [
      { k: 'marks', label: 'Criar marcador para cada arquivo', type: 'check', def: true },
      { k: 'par', label: 'Começar cada arquivo em página ímpar', type: 'check' },
    ],
    run: async (fs, o, c) => {
      const out = await L.PDFDocument.create(),
        marks = [];
      for (const f of fs) {
        c.tick(f.name);
        const d = await O.load(f);
        if (o.par && out.getPageCount() % 2)
          out.addPage(
            out.getPage(out.getPageCount() - 1).getSize
              ? Object.values(out.getPage(out.getPageCount() - 1).getSize())
              : SIZES.a4,
          );
        marks.push({ title: stem(f.name), page: out.getPageCount() });
        await O.append(out, d, d.getPageIndices());
      }
      if (o.marks) O.outline(out, marks);
      return [{ name: `${stem(fs[0].name)}_junto.pdf`, data: await O.save(out) }];
    },
  },
  {
    id: 'dividir',
    cat: 'org',
    name: 'Dividir PDF',
    desc: 'Por página, por quantidade, por intervalo, por tamanho ou por marcador',
    accept: PDF,
    multi: 1,
    opts: [
      {
        k: 'how',
        label: 'Dividir',
        type: 'select',
        def: 'n',
        of: [
          ['n', 'A cada tantas páginas'],
          ['r', 'Por intervalos'],
          ['m', 'Pelos marcadores'],
          ['s', 'Por tamanho máximo'],
        ],
      },
      { k: 'n', label: 'Páginas em cada parte', type: 'number', def: 1, min: 1, if: (o) => o.how === 'n' },
      {
        k: 'r',
        label: 'Intervalos, um arquivo para cada (separe com ;)',
        type: 'text',
        ph: '1-3; 4-10; 11-',
        if: (o) => o.how === 'r',
      },
      { k: 'mb', label: 'Tamanho máximo (MB)', type: 'number', def: 5, min: 1, if: (o) => o.how === 's' },
    ],
    run: each(async (f, o, c) => {
      const d = await O.load(f),
        n = d.getPageCount(),
        cut = async (idx) => {
          const out = await L.PDFDocument.create();
          await O.append(out, d, idx);
          return O.save(out);
        },
        all = [...Array(n).keys()];
      let sets = [];
      if (o.how === 'n')
        for (let i = 0; i < n; i += Math.max(1, o.n)) sets.push([all.slice(i, i + Math.max(1, o.n))]);
      else if (o.how === 'r') {
        if (!o.r) throw new Error('Escreva os intervalos');
        sets = o.r
          .split(';')
          .filter((s) => s.trim())
          .map((s) => [O.range(s, n)]);
      } else if (o.how === 'm') {
        const j = await O.js(f),
          ol = (await j.getOutline()) || [],
          at = [];
        for (const x of ol) {
          let q = x.dest;
          if (typeof q === 'string') q = await j.getDestination(q);
          if (q) at.push([typeof q[0] === 'object' ? await j.getPageIndex(q[0]) : q[0], x.title]);
        }
        if (!at.length) throw new Error(`${f.name} não tem marcadores`);
        at.sort((a, b) => a[0] - b[0]);
        if (at[0][0] > 0) at.unshift([0, 'Início']);
        sets = at.map(([p, t], i) => [all.slice(p, at[i + 1]?.[0] ?? n), t]).filter((s) => s[0].length);
      } else {
        let cur = [];
        for (const i of all) {
          c.tick(`Página ${i + 1} de ${n}`);
          if (cur.length && (await cut([...cur, i])).length > o.mb * 1e6) {
            sets.push([cur]);
            cur = [];
          }
          cur.push(i);
        }
        sets.push([cur]);
      }
      const out = [];
      for (const [i, [idx, t]] of sets.entries()) {
        c.tick(`Parte ${i + 1} de ${sets.length}`);
        out.push({
          name: `${stem(f.name)}_${t ? pad(i + 1, sets.length) + ' ' + t : idx.length === 1 ? 'p' + pad(idx[0] + 1, n) : `p${idx[0] + 1}-${idx.at(-1) + 1}`}.pdf`,
          data: await cut(idx),
        });
      }
      return out;
    }),
  },
  {
    id: 'organizar',
    cat: 'org',
    name: 'Organizar visualmente',
    desc: 'Arraste, gire, duplique, exclua, insira ou troque páginas',
    accept: PDF + ',' + IMG,
    multi: 1,
    ui: 'organize',
  },
  {
    id: 'extrair',
    cat: 'org',
    name: 'Extrair páginas',
    desc: 'Guarda só as páginas que você indicar',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [{ ...pages, ph: '1-3, 5' }],
    run: each(async (f, o) => {
      const d = await O.load(f),
        out = await L.PDFDocument.create();
      await O.append(out, d, O.range(o.pages, d.getPageCount()));
      return pdf(f, out, '_paginas');
    }),
  },
  {
    id: 'excluir',
    cat: 'org',
    name: 'Excluir páginas',
    desc: 'Tira do arquivo as páginas indicadas',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [{ ...pages, ph: '2, 7-9' }],
    run: edit('_sem_paginas', (d, o) => {
      const idx = [...new Set(O.range(o.pages, d.getPageCount(), false))].sort((a, b) => b - a);
      if (!idx.length) throw new Error('Diga quais páginas excluir');
      if (idx.length >= d.getPageCount()) throw new Error('Sobraria um PDF vazio');
      idx.forEach((i) => d.removePage(i));
      O.gc(d);
    }),
  },
  {
    id: 'girar',
    cat: 'org',
    name: 'Girar páginas',
    desc: '90, 180 ou 270 graus',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      {
        k: 'a',
        label: 'Girar',
        type: 'select',
        def: '90',
        of: [
          ['90', 'Para a direita'],
          ['270', 'Para a esquerda'],
          ['180', 'De cabeça para baixo'],
        ],
      },
      pages,
    ],
    run: edit('_girado', (d, o) => {
      O.range(o.pages, d.getPageCount()).forEach((i) => {
        const p = d.getPage(i);
        p.setRotation(O.degrees((p.getRotation().angle + +o.a) % 360));
      });
    }),
  },
  {
    id: 'inserir',
    cat: 'org',
    name: 'Inserir ou trocar páginas',
    desc: 'Põe páginas de um segundo PDF dentro do primeiro',
    accept: PDF,
    multi: 1,
    min: 2,
    max: 2,
    hint: 'O primeiro arquivo recebe as páginas do segundo.',
    opts: [
      {
        k: 'how',
        label: 'O que fazer',
        type: 'select',
        def: 'i',
        of: [
          ['i', 'Inserir depois da página'],
          ['t', 'Trocar a partir da página'],
        ],
      },
      { k: 'at', label: 'Página do primeiro arquivo (0 = começo)', type: 'number', def: 1, min: 0 },
      { ...pages, label: 'Páginas do segundo arquivo' },
    ],
    run: async ([a, b], o) => {
      const d = await O.load(a),
        s = await O.load(b),
        n = d.getPageCount(),
        idx = O.range(o.pages, s.getPageCount()),
        added = await O.append(d, s, idx, () => {});
      let at = Math.min(n, o.how === 't' ? Math.max(0, o.at - 1) : o.at);
      added.forEach((p, i) => d.insertPage(at + i, p));
      if (o.how === 't')
        for (let i = 0; i < idx.length && at + idx.length < d.getPageCount(); i++)
          d.removePage(at + idx.length);
      O.gc(d);
      return [await pdf(a, d, '_alterado')];
    },
  },
  {
    id: 'vazias',
    cat: 'org',
    name: 'Tirar páginas vazias',
    desc: 'Acha e remove folhas em branco, até de digitalização',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      {
        k: 'how',
        label: 'Contar como vazia',
        type: 'select',
        def: 'n',
        of: [
          ['e', 'Só totalmente em branco'],
          ['n', 'Em branco, com poeira leve'],
          ['s', 'Digitalização suja ou com sombra'],
        ],
      },
      { k: 'num', label: 'Tirar também páginas só com o número', type: 'check' },
    ],
    run: each(async (f, o, c) => {
      const j = await O.js(f),
        gone = [];
      for (let n = 1; n <= j.numPages; n++) {
        c.tick(`Página ${n} de ${j.numPages}`);
        const { text, ink } = await O.emptiness(j, n),
          number = o.num && /^\W*\d{1,4}\W*$/.test(text);
        if (number ? ink < 0.004 : !text && ink <= { e: 0, n: 0.0008, s: 0.006 }[o.how]) gone.push(n - 1);
      }
      if (!gone.length) {
        c.warn(`${f.name}: nenhuma página vazia`);
        return { name: f.name, data: f, src: f };
      }
      if (gone.length === j.numPages) throw new Error(`${f.name}: todas as páginas parecem vazias`);
      const d = await O.load(f);
      gone.toReversed().forEach((i) => d.removePage(i));
      O.gc(d);
      c.warn(
        `${f.name}: ${gone.length > 1 ? 'tirei as páginas' : 'tirei a página'} ${gone.map((i) => i + 1).join(', ')}`,
      );
      return pdf(f, d, '_sem_vazias');
    }),
  },
  {
    id: 'intercalar',
    cat: 'org',
    name: 'Intercalar frente e verso',
    desc: 'Junta frentes e versos digitalizados separados, na ordem certa',
    accept: PDF,
    multi: 1,
    hint: 'Coloque o arquivo das frentes primeiro e o dos versos depois. Com um arquivo só, a primeira metade vira frente e a segunda vira verso.',
    opts: [{ k: 'rev', label: 'Versos estão do último para o primeiro', type: 'check', def: true }],
    run: async (fs, o, c) => {
      if (fs.length > 2) throw new Error('Escolha no máximo 2 arquivos: frentes e versos');
      const out = await L.PDFDocument.create(),
        a = await O.load(fs[0]),
        n = a.getPageCount(),
        half = Math.ceil(n / 2),
        all = [...Array(n).keys()];
      if (fs.length < 2 && n < 2) throw new Error('O arquivo precisa de pelo menos 2 páginas');
      const b = fs[1] ? await O.load(fs[1]) : a,
        front = fs[1] ? all : all.slice(0, half),
        back = fs[1] ? b.getPageIndices() : all.slice(half);
      if (o.rev) back.reverse();
      if (front.length !== back.length)
        c.warn(`${front.length} frentes e ${back.length} versos. Confira o fim do documento.`);
      const A = await O.append(out, a, front, () => {}),
        B = await O.append(out, b, back, () => {});
      for (let i = 0; i < Math.max(A.length, B.length); i++)
        for (const p of [A[i], B[i]]) if (p) out.addPage(p);
      return [{ name: `${stem(fs[0].name)}_intercalado.pdf`, data: await O.save(out) }];
    },
  },
  {
    id: 'poster',
    cat: 'pag',
    name: 'Pôster',
    desc: 'Divide a página em várias folhas para imprimir grande e colar',
    accept: PDF,
    multi: 1,
    hint: 'Imprima em 100%, sem ajustar à página. Corte na linha fina e cole a sobra por baixo.',
    opts: [
      { k: 'cols', label: 'Folhas na largura', type: 'number', def: 2 },
      { k: 'rows', label: 'Folhas na altura', type: 'number', def: 2 },
      { k: 'size', label: 'Folha', type: 'select', def: 'a4', of: size },
      { k: 'm', label: 'Margem da impressora (mm)', type: 'number', def: 8 },
      { k: 'lap', label: 'Sobra para colar (mm)', type: 'number', def: 10 },
      pages,
    ],
    run: each(async (f, o) => {
      const cols = Math.round(o.cols),
        rows = Math.round(o.rows);
      if (!(cols > 0 && rows > 0 && cols * rows > 1 && cols * rows <= 100))
        throw new Error('Use de 2 a 100 folhas no total');
      const d = await O.load(f),
        out = await L.PDFDocument.create(),
        set = await O.sheets(out, d),
        font = await out.embedFont(L.StandardFonts.Helvetica),
        m = Math.max(0, o.m) * MM,
        lap = Math.max(0, o.lap) * MM;
      for (const n of O.range(o.pages, d.getPageCount())) {
        const page = d.getPage(n),
          v = O.visual(page),
          area = ([W, H]) => {
            const w = W - 2 * m,
              h2 = H - 2 * m,
              TW = cols * w - (cols - 1) * lap,
              TH = rows * h2 - (rows - 1) * lap;
            return { W, H, w, h: h2, TW, TH, s: Math.min(TW / v.w, TH / v.h) };
          },
          [sw, sh] = SIZES[o.size],
          tall = area([sw, sh]),
          wide = area([sh, sw]),
          q = tall.s >= wide.s ? tall : wide;
        if (q.w <= lap || q.h <= lap) throw new Error('Margem e sobra não cabem na folha');
        for (let r = 0; r < rows; r++)
          for (let k = 0; k < cols; k++) {
            const t = out.addPage([q.W, q.H]);
            t.pushOperators(L.pushGraphicsState(), L.rectangle(m, m, q.w, q.h), L.clip(), L.endPath());
            O.place(set, page, t, m - k * (q.w - lap), m - (rows - 1 - r) * (q.h - lap), q.TW, q.TH);
            t.pushOperators(L.popGraphicsState());
            const line = (x1, y1, x2, y2) =>
              t.drawLine({
                start: { x: x1, y: y1 },
                end: { x: x2, y: y2 },
                thickness: 0.4,
                color: L.rgb(0.6, 0.6, 0.6),
                dashArray: [4, 4],
              });
            if (lap && k < cols - 1) line(m + q.w - lap, m, m + q.w - lap, m + q.h);
            if (lap && r < rows - 1) line(m, m + lap, m + q.w, m + lap);
            if (m > 14)
              t.drawText(`Linha ${r + 1}, coluna ${k + 1}`, {
                x: m,
                y: m - 10,
                size: 7,
                font,
                color: L.rgb(0.45, 0.45, 0.45),
              });
          }
      }
      return pdf(f, out, '_poster');
    }),
  },
  {
    id: 'branco',
    cat: 'org',
    name: 'Páginas em branco',
    desc: 'Insere folhas vazias no meio do documento',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      {
        k: 'how',
        label: 'Onde',
        type: 'select',
        def: 'e',
        of: [
          ['e', 'Depois de cada página'],
          ['p', 'Depois das páginas'],
          ['f', 'No fim, até fechar múltiplo de 4'],
        ],
      },
      { ...pages, ph: '1, 4', if: (o) => o.how === 'p' },
    ],
    run: edit('_com_brancas', (d, o) => {
      const n = d.getPageCount();
      if (o.how === 'f') {
        while (d.getPageCount() % 4) d.addPage([d.getPage(0).getWidth(), d.getPage(0).getHeight()]);
        return;
      }
      const idx = o.how === 'e' ? [...Array(n).keys()] : O.range(o.pages, n, false);
      [...new Set(idx)]
        .sort((a, b) => b - a)
        .forEach((i) => {
          const p = d.getPage(i);
          d.insertPage(i + 1, [p.getWidth(), p.getHeight()]).setRotation(p.getRotation());
        });
    }),
  },
  {
    id: 'recortar',
    cat: 'org',
    name: 'Recortar margens',
    desc: 'Na medida, ou tirando o branco sozinho',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      { k: 'auto', label: 'Achar a área usada sozinho', type: 'check', def: true },
      { k: 'folga', label: 'Folga em volta (mm)', type: 'number', def: 5, if: (o) => o.auto },
      ...[
        ['t', 'Em cima'],
        ['b', 'Embaixo'],
        ['l', 'Esquerda'],
        ['r', 'Direita'],
      ].map(([k, n]) => ({ k, label: `${n} (mm)`, type: 'number', def: 10, if: (o) => !o.auto })),
      pages,
    ],
    run: edit('_recortado', async (d, o, c, f) => {
      const j = o.auto && (await O.js(f));
      for (const i of O.range(o.pages, d.getPageCount())) {
        const p = d.getPage(i),
          v = O.visual(p);
        let e = [o.l * MM, o.b * MM, v.w - o.r * MM, v.h - o.t * MM];
        if (o.auto) {
          c.tick(`Página ${i + 1}`);
          const k = await O.renderPage(j, i + 1, 1),
            g = k.getContext('2d').getImageData(0, 0, k.width, k.height).data;
          let a = 1e9,
            b = 1e9,
            q = -1,
            w = -1;
          for (let y = 0; y < k.height; y++)
            for (let x = 0; x < k.width; x++) {
              const z = (y * k.width + x) * 4;
              if (g[z] + g[z + 1] + g[z + 2] < 730) {
                if (x < a) a = x;
                if (x > q) q = x;
                if (y < b) b = y;
                if (y > w) w = y;
              }
            }
          if (q < 0) continue;
          const m = o.folga * MM;
          e = [
            Math.max(0, a - m),
            Math.max(0, v.h - w - 1 - m),
            Math.min(v.w, q + 1 + m),
            Math.min(v.h, v.h - b + m),
          ];
        }
        if (e[2] - e[0] < 10 || e[3] - e[1] < 10) throw new Error('Recorte grande demais');
        const m = v.m,
          pt = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]],
          A = pt(e[0], e[1]),
          B = pt(e[2], e[3]);
        p.setCropBox(
          Math.min(A[0], B[0]),
          Math.min(A[1], B[1]),
          Math.abs(A[0] - B[0]),
          Math.abs(A[1] - B[1]),
        );
      }
    }),
  },
  {
    id: 'tamanho',
    cat: 'org',
    name: 'Redimensionar e margens',
    desc: 'Passa tudo para A4, A5, Carta… com margem',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      { k: 's', label: 'Tamanho', type: 'select', def: 'a4', of: [...size, ['x', 'Manter o atual']] },
      { k: 'm', label: 'Margem extra (mm)', type: 'number', def: 0, min: 0 },
      pages,
    ],
    run: edit('_tamanho', async (d, o) => {
      for (const i of O.range(o.pages, d.getPageCount())) {
        const p = d.getPage(i),
          v = O.visual(p);
        await O.resize(p, o.s === 'x' ? [v.w, v.h] : SIZES[o.s], o.m * MM);
      }
    }),
  },

  {
    id: 'img2pdf',
    cat: 'para',
    name: 'Imagens para PDF',
    desc: 'JPG, PNG, WebP, BMP, GIF, foto da câmera ou captura de tela',
    accept: IMG,
    multi: 1,
    camera: 1,
    opts: [
      { k: 's', label: 'Página', type: 'select', def: 'a4', of: [...size, ['i', 'Do tamanho da imagem']] },
      { k: 'm', label: 'Margem (mm)', type: 'number', def: 10, min: 0, if: (o) => o.s !== 'i' },
      {
        k: 'e',
        label: 'Melhorar',
        type: 'select',
        def: 'original',
        of: [
          ['original', 'Não mexer'],
          ['cor', 'Documento em cores'],
          ['cinza', 'Documento em cinza'],
          ['pb', 'Preto e branco'],
        ],
      },
      { k: 'd', label: 'Endireitar foto torta', type: 'check' },
      { k: 'one', label: 'Tudo em um PDF', type: 'check', def: true },
    ],
    run: async (fs, o, c) => {
      const out = [];
      let d = null;
      for (const [i, f] of fs.entries()) {
        c.tick(`Imagem ${i + 1} de ${fs.length}`);
        if (!d || !o.one) d = await L.PDFDocument.create();
        let blob = f;
        if (o.e !== 'original' || o.d)
          blob = await O.toBlob(
            O.enhance(await O.canvasOf(f, 3200), o.e, o.d),
            o.e === 'pb' ? 'image/png' : 'image/jpeg',
            0.88,
          );
        const im = await O.embed(d, blob);
        if (o.s === 'i') {
          const k = Math.min(0.75, 1400 / Math.max(im.width, im.height));
          d.addPage([im.width * k, im.height * k]).drawImage(im, {
            x: 0,
            y: 0,
            width: im.width * k,
            height: im.height * k,
          });
        } else {
          let [W, H] = SIZES[o.s];
          if (im.width > im.height) [W, H] = [H, W];
          const m = o.m * MM,
            k = Math.min((W - 2 * m) / im.width, (H - 2 * m) / im.height);
          d.addPage([W, H]).drawImage(im, {
            x: (W - im.width * k) / 2,
            y: (H - im.height * k) / 2,
            width: im.width * k,
            height: im.height * k,
          });
        }
        if (!o.one) out.push({ name: stem(f.name) + '.pdf', data: await O.save(d) });
      }
      return o.one ? [{ name: stem(fs[0].name) + '.pdf', data: await O.save(d) }] : out;
    },
  },
  {
    id: 'word2pdf',
    cat: 'para',
    name: 'Word para PDF',
    desc: 'DOCX e RTF',
    accept: '.docx,.rtf,.doc',
    multi: 1,
    run: viaPrint,
  },
  {
    id: 'excel2pdf',
    cat: 'para',
    name: 'Excel para PDF',
    desc: 'XLSX e CSV',
    accept: '.xlsx,.xlsm,.csv,.xls',
    multi: 1,
    run: viaPrint,
  },
  {
    id: 'ppt2pdf',
    cat: 'para',
    name: 'PowerPoint para PDF',
    desc: 'PPTX, um slide por página',
    accept: '.pptx,.ppt',
    multi: 1,
    run: viaPrint,
  },
  {
    id: 'html2pdf',
    cat: 'para',
    name: 'HTML, TXT e Markdown para PDF',
    desc: 'Página salva, texto puro ou anotações',
    accept: '.html,.htm,.txt,.md,.log',
    multi: 1,
    run: viaPrint,
  },

  {
    id: 'pdf2word',
    cat: 'de',
    name: 'PDF para Word',
    desc: 'Texto, títulos, tabelas e imagens editáveis',
    accept: PDF,
    multi: 1,
    opts: [
      {
        k: 'how',
        label: 'Resultado',
        type: 'select',
        def: 't',
        of: [
          ['t', 'Texto editável'],
          ['i', 'Aparência idêntica (imagem)'],
        ],
      },
      pages,
    ],
    run: each(async (f, o, c) => {
      let p;
      if (o.how === 'i') {
        p = [];
        for (const k of await canvases(f, o, c, 170))
          p.push({
            w: (k.width * 72) / 170,
            h: (k.height * 72) / 170,
            full: new Uint8Array(await (await O.toBlob(k, 'image/jpeg', 0.88)).arrayBuffer()),
          });
      } else p = await read(1, 1)(f, o, c);
      return { name: stem(f.name) + '.docx', data: await F.docx(p) };
    }),
  },
  {
    id: 'pdf2excel',
    cat: 'de',
    name: 'PDF para Excel',
    desc: 'Só as tabelas ou a página toda em colunas',
    accept: PDF,
    multi: 1,
    opts: [
      {
        k: 'how',
        label: 'Levar',
        type: 'select',
        def: 't',
        of: [
          ['t', 'Só as tabelas'],
          ['a', 'Todo o texto em colunas'],
        ],
      },
      { k: 'one', label: 'Tudo em uma planilha', type: 'check' },
      pages,
    ],
    run: each(async (f, o, c) => {
      const p = await read(0)(f, o, c),
        s = [];
      p.forEach((a, i) => {
        if (o.how === 'a') s.push([`Página ${i + 1}`, a.lines.map((l) => l.cells.map((x) => x.text.trim()))]);
        else O.tables(a).forEach((t, k) => s.push([`P${i + 1} tabela ${k + 1}`, t.rows]));
      });
      if (!s.length) {
        c.warn(`${f.name}: nenhuma tabela encontrada`);
        return null;
      }
      return {
        name: stem(f.name) + '.xlsx',
        data: await F.xlsx(o.one ? [['PDF', s.flatMap((x) => [...x[1], []])]] : s),
      };
    }),
  },
  {
    id: 'pdf2ppt',
    cat: 'de',
    name: 'PDF para PowerPoint',
    desc: 'Cada página vira slide, com texto editável',
    accept: PDF,
    multi: 1,
    opts: [pages],
    run: each(async (f, o, c) => {
      const d = await O.js(f),
        p = [];
      for (const i of O.range(o.pages, d.numPages)) {
        c.tick(`Página ${i + 1}`);
        const a = await O.analyse(d, i + 1);
        a.bg = new Uint8Array(
          await (await O.toBlob(await O.bare(d, i + 1, 2), 'image/jpeg', 0.9)).arrayBuffer(),
        );
        p.push(a);
      }
      return { name: stem(f.name) + '.pptx', data: await F.pptx(p) };
    }),
  },
  {
    id: 'pdf2img',
    cat: 'de',
    name: 'PDF para imagem',
    desc: 'JPG, PNG, WebP ou TIFF',
    accept: PDF,
    multi: 1,
    opts: [
      {
        k: 't',
        label: 'Formato',
        type: 'select',
        def: 'jpeg',
        of: [
          ['jpeg', 'JPG'],
          ['png', 'PNG'],
          ['webp', 'WebP'],
          ['tiff', 'TIFF (um arquivo só)'],
        ],
      },
      {
        k: 'dpi',
        label: 'Qualidade',
        type: 'select',
        def: '150',
        of: [
          ['96', 'Tela (96 dpi)'],
          ['150', 'Boa (150 dpi)'],
          ['300', 'Impressão (300 dpi)'],
        ],
      },
      pages,
    ],
    run: each(async (f, o, c) => {
      const k = await canvases(f, o, c, +o.dpi);
      if (o.t === 'tiff')
        return { name: stem(f.name) + '.tiff', data: new Blob([O.tiff(k)], { type: 'image/tiff' }) };
      const out = [];
      for (const x of k)
        out.push({
          name: `${stem(f.name)}_${pad(x.n, k.at(-1).n)}.${o.t === 'jpeg' ? 'jpg' : o.t}`,
          data: await O.toBlob(x, 'image/' + o.t, 0.92),
        });
      return out;
    }),
  },
  {
    id: 'pdf2txt',
    cat: 'de',
    name: 'PDF para texto',
    desc: 'TXT, Markdown, HTML, RTF ou XML',
    accept: PDF,
    multi: 1,
    opts: [
      {
        k: 't',
        label: 'Formato',
        type: 'select',
        def: 'txt',
        of: [
          ['txt', 'TXT'],
          ['md', 'Markdown'],
          ['html', 'HTML'],
          ['rtf', 'RTF'],
          ['xml', 'XML com posições'],
        ],
      },
      pages,
    ],
    run: each(async (f, o, c) => {
      const p = await read(o.t !== 'xml', o.t === 'html')(f, o, c),
        n = stem(f.name);
      if (o.t === 'md') return say(n + '.md', F.markdown(p), 'text/markdown');
      if (o.t === 'html') return say(n + '.html', F.html(p, n), 'text/html');
      if (o.t === 'rtf') return say(n + '.rtf', F.rtf(p), 'application/rtf');
      if (o.t === 'xml') return say(n + '.xml', F.xml(p), 'application/xml');
      return say(
        n + '.txt',
        p
          .map((a) =>
            a.blocks
              .map((b) => (b.table ? b.table.map((r) => r.join('\t')).join('\n') : b.text))
              .join('\n\n'),
          )
          .join('\n\n\f'),
      );
    }),
  },

  {
    id: 'numerar',
    cat: 'pag',
    name: 'Numerar páginas',
    desc: 'Escolha lugar, formato e onde começa',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      {
        k: 't',
        label: 'Formato',
        type: 'select',
        def: '{n}',
        of: [
          ['{n}', '1'],
          ['{n} / {total}', '1 / 10'],
          ['Página {n}', 'Página 1'],
          ['Página {n} de {total}', 'Página 1 de 10'],
          ['– {n} –', '– 1 –'],
        ],
      },
      { k: 'pos', label: 'Lugar', type: 'select', def: 'bc', of: POS },
      { k: 'start', label: 'Primeiro número', type: 'number', def: 1 },
      { k: 'sz', label: 'Tamanho', type: 'number', def: 10, min: 4 },
      { k: 'font', label: 'Letra', type: 'select', def: 'Helvetica', of: FONTS },
      { k: 'c', label: 'Cor', type: 'color', def: '#444444' },
      { ...pages, ph: 'Todas. Ex.: 2- para pular a capa' },
    ],
    run: edit('_numerado', async (d, o) => {
      const ft = await d.embedFont(L.StandardFonts[o.font]),
        idx = O.range(o.pages, d.getPageCount());
      idx.forEach((i, k) =>
        O.stamp(d.getPage(i), (w, H) => {
          const p = d.getPage(i),
            t = O.latin(ft, o.t.replace('{n}', k + o.start).replace('{total}', idx.length + o.start - 1)),
            [x, y] = spot(o.pos, w, H, ft.widthOfTextAtSize(t, o.sz), o.sz, 28);
          p.drawText(t, { x, y, size: o.sz, font: ft, color: O.color(o.c) });
        }),
      );
    }),
  },
  {
    id: 'bates',
    cat: 'pag',
    name: 'Numeração Bates',
    desc: 'Numeração jurídica contínua entre vários arquivos',
    accept: PDF,
    multi: 1,
    opts: [
      { k: 'pre', label: 'Prefixo', type: 'text', def: 'DOC-' },
      { k: 'suf', label: 'Sufixo', type: 'text' },
      { k: 'dig', label: 'Dígitos', type: 'number', def: 6, min: 1 },
      { k: 'start', label: 'Começar em', type: 'number', def: 1 },
      { k: 'pos', label: 'Lugar', type: 'select', def: 'br', of: POS },
      { k: 'sz', label: 'Tamanho', type: 'number', def: 9, min: 4 },
    ],
    run: async (fs, o, c) => {
      let n = o.start;
      return edit('_bates', async (d) => {
        const ft = await d.embedFont(L.StandardFonts.Courier);
        for (const p of d.getPages())
          O.stamp(p, (w, H) => {
            const t = O.latin(ft, o.pre + String(n++).padStart(o.dig, '0') + o.suf),
              [x, y] = spot(o.pos, w, H, ft.widthOfTextAtSize(t, o.sz), o.sz, 22);
            p.drawText(t, { x, y, size: o.sz, font: ft });
          });
      })(fs, o, c);
    },
  },
  {
    id: 'cabecalho',
    cat: 'pag',
    name: 'Cabeçalho e rodapé',
    desc: 'Texto fixo com número, data ou nome do arquivo',
    accept: PDF,
    multi: 1,
    flow: 1,
    hint: 'Pode usar {n}, {total}, {data} e {arquivo}.',
    opts: [
      ...[
        ['tl', 'Em cima, esquerda'],
        ['tc', 'Em cima, centro'],
        ['tr', 'Em cima, direita'],
        ['bl', 'Embaixo, esquerda'],
        ['bc', 'Embaixo, centro'],
        ['br', 'Embaixo, direita'],
      ].map(([k, label]) => ({ k, label, type: 'text' })),
      { k: 'sz', label: 'Tamanho', type: 'number', def: 9, min: 4 },
      { k: 'm', label: 'Distância da borda (mm)', type: 'number', def: 10 },
      { k: 'c', label: 'Cor', type: 'color', def: '#444444' },
      pages,
    ],
    run: edit('_cabecalho', async (d, o, c, f) => {
      const ft = await d.embedFont(L.StandardFonts.Helvetica),
        n = d.getPageCount();
      for (const i of O.range(o.pages, n))
        O.stamp(d.getPage(i), (w, H) => {
          for (const k of ['tl', 'tc', 'tr', 'bl', 'bc', 'br'])
            if (o[k]) {
              const t = O.latin(ft, fill(o[k], i + 1, n, f)),
                [x, y] = spot(k, w, H, ft.widthOfTextAtSize(t, o.sz), o.sz, o.m * MM);
              d.getPage(i).drawText(t, { x, y, size: o.sz, font: ft, color: O.color(o.c) });
            }
        });
    }),
  },
  {
    id: 'marca',
    cat: 'pag',
    name: "Marca d'água",
    desc: 'Texto ou imagem, por cima ou por trás',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      {
        k: 'how',
        label: 'Tipo',
        type: 'select',
        def: 't',
        of: [
          ['t', 'Texto'],
          ['i', 'Imagem'],
        ],
      },
      { k: 't', label: 'Texto', type: 'text', def: 'RASCUNHO', if: (o) => o.how === 't' },
      { k: 'c', label: 'Cor', type: 'color', def: '#b9487d', if: (o) => o.how === 't' },
      { k: 'img', label: 'Imagem', type: 'file', accept: IMG, if: (o) => o.how === 'i' },
      { k: 'op', label: 'Força', type: 'range', def: 0.2, min: 0.03, max: 1, step: 0.01 },
      { k: 's', label: 'Tamanho', type: 'range', def: 0.7, min: 0.1, max: 1, step: 0.05 },
      { k: 'a', label: 'Ângulo', type: 'number', def: 45 },
      { k: 'rep', label: 'Repetir na página toda', type: 'check' },
      { k: 'under', label: 'Atrás do conteúdo', type: 'check' },
      pages,
    ],
    run: edit('_marca', async (d, o) => {
      const im =
          o.how === 'i' &&
          (o.img
            ? await O.embed(d, o.img)
            : (() => {
                throw new Error('Escolha a imagem');
              })()),
        ft = await d.embedFont(L.StandardFonts.HelveticaBold),
        t = O.latin(ft, o.t || ' '),
        A = (o.a * Math.PI) / 180;
      for (const i of O.range(o.pages, d.getPageCount())) {
        const p = d.getPage(i);
        O.stamp(
          p,
          (w, H) => {
            const W = Math.min(w, H) * o.s * (o.rep ? 0.5 : 1.1),
              sz = W / ft.widthOfTextAtSize(t, 1),
              bw = im ? W : W,
              bh = im ? (W * im.height) / im.width : sz * 0.7,
              put = (cx, cy) => {
                const x = cx - (Math.cos(A) * bw) / 2 + (Math.sin(A) * bh) / 2,
                  y = cy - (Math.sin(A) * bw) / 2 - (Math.cos(A) * bh) / 2,
                  k = { x, y, opacity: o.op, rotate: O.degrees(o.a) };
                im
                  ? p.drawImage(im, { ...k, width: bw, height: bh })
                  : p.drawText(t, { ...k, size: sz, font: ft, color: O.color(o.c) });
              };
            if (!o.rep) return put(w / 2, H / 2);
            const gx = W * 1.15,
              gy = Math.max(W * 0.75, bh * 1.3);
            for (let y = gy / 2, r = 0; y < H + gy; y += gy, r++)
              for (let x = r % 2 ? 0 : gx / 2; x < w + gx; x += gx) put(x, y);
          },
          o.under,
        );
      }
    }),
  },
  {
    id: 'fundo',
    cat: 'pag',
    name: 'Cor ou imagem de fundo',
    desc: 'Papel timbrado, cor suave ou textura',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      { k: 'c', label: 'Cor', type: 'color', def: '#fdf1f6' },
      { k: 'img', label: 'Imagem (opcional)', type: 'file', accept: IMG },
      pages,
    ],
    run: edit('_fundo', async (d, o) => {
      const im = o.img && (await O.embed(d, o.img));
      for (const i of O.range(o.pages, d.getPageCount()))
        O.stamp(
          d.getPage(i),
          (w, H) => {
            const p = d.getPage(i);
            im
              ? p.drawImage(im, { x: 0, y: 0, width: w, height: H })
              : p.drawRectangle({ x: 0, y: 0, width: w, height: H, color: O.color(o.c) });
          },
          1,
        );
    }),
  },
  {
    id: 'nup',
    cat: 'pag',
    name: 'Várias páginas por folha',
    desc: '2, 4, 6, 9 ou 16 em cada folha',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      {
        k: 'n',
        label: 'Por folha',
        type: 'select',
        def: '2',
        of: ['2', '4', '6', '9', '16'].map((v) => [v, v]),
      },
      { k: 's', label: 'Folha', type: 'select', def: 'a4', of: size },
      { k: 'g', label: 'Espaço entre elas (mm)', type: 'number', def: 4, min: 0 },
      { k: 'b', label: 'Contorno em cada página', type: 'check' },
    ],
    run: edit('_por_folha', async (d, o) => {
      const out = await L.PDFDocument.create(),
        n = +o.n,
        first = O.visual(d.getPage(0)),
        tall = first.h >= first.w;
      let [W, H] = SIZES[o.s],
        [cx, cy] = { 2: [1, 2], 4: [2, 2], 6: [2, 3], 9: [3, 3], 16: [4, 4] }[n];
      if (n === 2 || n === 6 ? tall : !tall) {
        [W, H] = [H, W];
        [cx, cy] = [cy, cx];
      }
      const g = o.g * MM,
        cw = (W - g * (cx + 1)) / cx,
        ch = (H - g * (cy + 1)) / cy;
      const set = await O.sheets(out, d);
      let t;
      for (const [i, p] of d.getPages().entries()) {
        const k = i % n;
        if (!k) t = out.addPage([W, H]);
        const x = g + (k % cx) * (cw + g),
          y = H - (Math.floor(k / cx) + 1) * (ch + g);
        O.place(set, p, t, x, y, cw, ch);
        if (o.b) {
          const v = O.visual(p),
            s = Math.min(cw / v.w, ch / v.h);
          t.drawRectangle({
            x: x + (cw - v.w * s) / 2,
            y: y + (ch - v.h * s) / 2,
            width: v.w * s,
            height: v.h * s,
            borderWidth: 0.5,
            borderColor: L.rgb(0.6, 0.6, 0.6),
          });
        }
      }
      return out;
    }),
  },
  {
    id: 'livreto',
    cat: 'pag',
    name: 'Livreto',
    desc: 'Imprima frente e verso, dobre e grampeie',
    accept: PDF,
    multi: 1,
    hint: 'Imprima frente e verso virando pela borda curta.',
    opts: [
      { k: 's', label: 'Folha', type: 'select', def: 'a4', of: size },
      { k: 'g', label: 'Espaço na dobra (mm)', type: 'number', def: 0, min: 0 },
    ],
    run: edit('_livreto', async (d, o) => {
      const out = await L.PDFDocument.create(),
        n = Math.ceil(d.getPageCount() / 4) * 4,
        [H, W] = SIZES[o.s],
        g = (o.g * MM) / 2,
        set = await O.sheets(out, d);
      for (let s = 0; s < n / 2; s++) {
        const t = out.addPage([W, H]),
          [a, b] = s % 2 ? [s, n - 1 - s] : [n - 1 - s, s];
        if (a < d.getPageCount()) O.place(set, d.getPage(a), t, 0, 0, W / 2 - g, H, [1, 0.5]);
        if (b < d.getPageCount()) O.place(set, d.getPage(b), t, W / 2 + g, 0, W / 2 - g, H, [0, 0.5]);
      }
      return out;
    }),
  },
  {
    id: 'sumario',
    cat: 'pag',
    name: 'Criar marcadores',
    desc: 'Acha os títulos pelo tamanho da letra e monta o sumário',
    accept: PDF,
    multi: 1,
    opts: [
      {
        k: 'lv',
        label: 'Níveis',
        type: 'select',
        def: '2',
        of: [
          ['1', 'Só títulos grandes'],
          ['2', 'Títulos e subtítulos'],
          ['3', 'Tudo que parece título'],
        ],
      },
    ],
    run: edit('_sumario', async (d, o, c, f) => {
      const a = await read(1)(f, {}, c),
        it = a.flatMap((p, i) =>
          p.blocks
            .filter((b) => b.level && b.level <= +o.lv)
            .map((b) => ({
              title: b.text.slice(0, 120),
              page: i,
              level: b.level,
              y: p.h - b.y + b.size * 1.5,
            })),
        );
      if (!it.length) throw new Error(`${f.name}: não achei títulos`);
      const m = Math.min(...it.map((x) => x.level));
      it.forEach((x) => {
        x.level -= m - 1;
      });
      O.outline(d, it);
    }),
  },
  {
    id: 'dados',
    cat: 'pag',
    name: 'Título, autor e idioma',
    desc: 'Dados do documento e ajustes básicos de acessibilidade',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      { k: 'title', label: 'Título', type: 'text' },
      { k: 'author', label: 'Autor', type: 'text' },
      { k: 'subject', label: 'Assunto', type: 'text' },
      { k: 'keys', label: 'Palavras-chave (vírgula)', type: 'text' },
      {
        k: 'lang',
        label: 'Idioma',
        type: 'select',
        def: 'pt-BR',
        of: [
          ['pt-BR', 'Português'],
          ['en-US', 'Inglês'],
          ['es-ES', 'Espanhol'],
          ['fr-FR', 'Francês'],
        ],
      },
    ],
    run: edit('_dados', (d, o, c, f) => {
      d.setTitle(o.title || d.getTitle() || stem(f.name), { showInWindowTitleBar: true });
      if (o.author) d.setAuthor(o.author);
      if (o.subject) d.setSubject(o.subject);
      if (o.keys) d.setKeywords(o.keys.split(',').map((s) => s.trim()));
      d.setLanguage(o.lang);
      d.getPages().forEach((p) => p.node.set(N('Tabs'), N('S')));
    }),
  },
  {
    id: 'anexar',
    cat: 'pag',
    name: 'Anexar arquivos',
    desc: 'Guarda qualquer arquivo dentro do PDF',
    accept: PDF,
    opts: [{ k: 'fs', label: 'Arquivos para anexar', type: 'file', many: 1 }],
    run: edit('_anexos', async (d, o) => {
      if (!o.fs?.length) throw new Error('Escolha os anexos');
      for (const f of o.fs)
        await d.attach(await f.arrayBuffer(), f.name, {
          mimeType: f.type || 'application/octet-stream',
          creationDate: new Date(),
          modificationDate: new Date(f.lastModified),
        });
    }),
  },

  {
    id: 'comprimir',
    cat: 'opt',
    name: 'Comprimir PDF',
    desc: 'Diminui o arquivo sem estragar o texto',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      {
        k: 'l',
        label: 'Nível',
        type: 'select',
        def: 'm',
        of: [
          ['l', 'Leve, para impressão'],
          ['m', 'Equilibrado'],
          ['f', 'Forte, para e-mail'],
          ['x', 'Máximo (página vira imagem)'],
        ],
      },
    ],
    run: each(async (f, o, c) => {
      let data;
      if (o.l === 'x') {
        const j = await O.js(f);
        data = await O.save(await O.raster(j, O.range('', j.numPages), { dpi: 105, q: 0.55, tick: c.tick }));
      } else {
        const [dpi, q] = { l: [220, 0.85], m: [140, 0.7], f: [96, 0.5] }[o.l];
        data = await O.save(await O.compress(await O.load(f), { dpi, q, tick: c.tick }));
      }
      const less = f.size - data.length;
      if (less <= 0) {
        c.warn(`${f.name}: já está no menor tamanho`);
        return { name: f.name, data: f, src: f };
      }
      return {
        name: stem(f.name) + '_menor.pdf',
        data,
        src: f,
        note: `${Math.round((less / f.size) * 100)}% menor`,
      };
    }),
  },
  {
    id: 'reparar',
    cat: 'opt',
    name: 'Reparar PDF',
    desc: 'Reconstrói arquivo que não abre direito',
    accept: PDF,
    multi: 1,
    run: each(async (f, o, c) => {
      try {
        const d = await O.load(f);
        if (!d.getPageCount()) throw 0;
        d.getPages().forEach((p) => p.node.normalize());
        O.gc(d);
        const r = await pdf(f, d, '_reparado');
        await O.js(new File([r.data], f.name));
        return r;
      } catch {
        c.warn(`${f.name}: estrutura perdida, páginas salvas como imagem`);
        const j = await O.js(f);
        return {
          name: stem(f.name) + '_reparado.pdf',
          data: await O.save(await O.raster(j, O.range('', j.numPages), { dpi: 200, tick: c.tick })),
        };
      }
    }),
  },
  {
    id: 'cinza',
    cat: 'opt',
    name: 'Tons de cinza',
    desc: 'Para gastar menos tinta colorida',
    accept: PDF,
    multi: 1,
    flow: 1,
    hint: 'As páginas viram imagem.',
    opts: [
      {
        k: 'dpi',
        label: 'Qualidade',
        type: 'select',
        def: '200',
        of: [
          ['150', 'Boa'],
          ['200', 'Alta'],
          ['300', 'Impressão'],
        ],
      },
    ],
    run: each(async (f, o, c) => {
      const j = await O.js(f);
      return pdf(
        f,
        await O.raster(j, O.range('', j.numPages), { dpi: +o.dpi, gray: 1, q: 0.85, tick: c.tick }),
        '_cinza',
      );
    }),
  },
  {
    id: 'achatar',
    cat: 'opt',
    name: 'Achatar',
    desc: 'Formulário, notas e desenhos viram parte da página',
    accept: PDF,
    multi: 1,
    flow: 1,
    run: edit('_achatado', (d) => O.flatten(d)),
  },
  {
    id: 'semimagem',
    cat: 'opt',
    name: 'Remover imagens',
    desc: 'Deixa só texto e linhas',
    accept: PDF,
    multi: 1,
    flow: 1,
    run: edit('_sem_imagens', (d) => {
      const x = d.context.register(
          d.context.stream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1] }),
        ),
        s = d.context.lookup(x);
      O.images(d).forEach(([r]) => d.context.assign(r, s));
      O.gc(d);
    }),
  },

  {
    id: 'proteger',
    cat: 'seg',
    name: 'Proteger com senha',
    desc: 'Criptografa e limita impressão, cópia ou edição',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      { k: 'u', label: 'Senha para abrir', type: 'password' },
      { k: 'w', label: 'Senha de dono (para mudar permissões)', type: 'password' },
      { k: 'pr', label: 'Permitir imprimir', type: 'check', def: true },
      { k: 'cp', label: 'Permitir copiar texto', type: 'check', def: true },
      { k: 'ed', label: 'Permitir editar', type: 'check' },
      { k: 'an', label: 'Permitir comentar e preencher', type: 'check', def: true },
    ],
    run: edit(
      '_protegido',
      (d, o) => {
        if (!o.u && !o.w) throw new Error('Crie pelo menos uma senha');
        const r = crypto.getRandomValues(new Uint8Array(16));
        d.encrypt({
          userPassword: o.u || '',
          ownerPassword: o.w || [...r].map((b) => b.toString(16).padStart(2, '0')).join(''),
          permissions: {
            printing: o.pr ? 'highResolution' : false,
            copying: !!o.cp,
            modifying: !!o.ed,
            documentAssembly: !!o.ed,
            annotating: !!o.an,
            fillingForms: !!o.an,
            contentAccessibility: true,
          },
        });
      },
      { useObjectStreams: false },
    ),
  },
  {
    id: 'desbloquear',
    cat: 'seg',
    name: 'Remover senha',
    desc: 'Você precisa saber a senha do arquivo',
    accept: PDF,
    multi: 1,
    run: edit('_livre', () => {}),
  },
  {
    id: 'sensivel',
    cat: 'seg',
    name: 'Achar e ocultar dados',
    desc: 'CPF, CNPJ, e-mail, telefone, cartão ou palavras suas',
    accept: PDF,
    hint: 'Páginas com tarja viram imagem. O texto coberto some de verdade.',
    opts: [
      ...Object.keys(O.RISK).map((k) => ({ k, label: k, type: 'check', def: true })),
      { k: 'w', label: 'Outras palavras (separe com vírgula)', type: 'text', wide: 1 },
    ],
    run: async ([f], o, c) => {
      const j = await O.js(f),
        regs = Object.entries(O.RISK).filter(([k]) => o[k]);
      (o.w || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((w) => regs.push([w, new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')]));
      const hits = [];
      for (let n = 1; n <= j.numPages; n++) {
        c.tick(`Página ${n} de ${j.numPages}`);
        hits.push(...(await O.locate(j, n, regs)));
      }
      if (!hits.length)
        return [
          view(
            'Nada encontrado',
            h('p', {}, 'Nenhum desses dados aparece no texto. Imagem digitalizada não é lida.'),
          ),
        ];
      const boxes = hits.map((x) => h('input', { type: 'checkbox', checked: true })),
        ok = await dialog(
          `${hits.length} ${hits.length > 1 ? 'itens' : 'item'} para ocultar`,
          h(
            'div',
            { style: 'max-height:50vh;overflow:auto;display:grid;gap:6px' },
            hits.map((x, i) =>
              h(
                'label',
                { style: 'display:flex;gap:8px' },
                boxes[i],
                `${x.text}  (${x.kind}, página ${x.page})`,
              ),
            ),
          ),
          [
            ['Cancelar', null],
            ['Ocultar para sempre', true, true],
          ],
        );
      if (!ok) return [];
      const use = hits.filter((_, i) => boxes[i].checked),
        by = new Set(use.map((x) => x.page - 1)),
        d = await O.load(f),
        r = await O.raster(
          j,
          [...by].sort((a, b) => a - b),
          {
            dpi: 200,
            q: 0.88,
            tick: c.tick,
            paint: (cv, i, s) => {
              const g = cv.getContext('2d');
              g.fillStyle = '#000';
              use
                .filter((x) => x.page === i + 1)
                .forEach((x) =>
                  x.rects.forEach((b) =>
                    g.fillRect(b[0] * s, b[1] * s, (b[2] - b[0]) * s, (b[3] - b[1]) * s),
                  ),
                );
            },
          },
        );
      const cp = await d.copyPages(r, r.getPageIndices());
      [...by]
        .sort((a, b) => a - b)
        .forEach((i, k) => {
          d.removePage(i);
          d.insertPage(i, cp[k]);
        });
      O.sanitize(d);
      d.catalog.delete(N('StructTreeRoot'));
      d.catalog.delete(N('MarkInfo'));
      O.gc(d);
      return [{ ...(await pdf(f, d, '_ocultado')), note: `${use.length} ocultados` }];
    },
  },
  {
    id: 'limpar',
    cat: 'seg',
    name: 'Limpar dados escondidos',
    desc: 'Tira autor, metadados, scripts, anexos e sobras',
    accept: PDF,
    multi: 1,
    flow: 1,
    opts: [
      { k: 'meta', label: 'Autor, datas e metadados', type: 'check', def: true },
      { k: 'js', label: 'Scripts e ações automáticas', type: 'check', def: true },
      { k: 'files', label: 'Arquivos anexados', type: 'check', def: true },
      { k: 'notes', label: 'Comentários e desenhos', type: 'check' },
    ],
    run: edit('_limpo', (d, o) => O.sanitize(d, o)),
  },
  {
    id: 'semmarca',
    cat: 'seg',
    name: "Remover marca d'água própria",
    desc: 'Tira marcas guardadas em separado no PDF',
    accept: PDF,
    multi: 1,
    hint: 'Use só em documentos seus. Marca misturada ao desenho da página não sai.',
    run: edit('_sem_marca', (d, o, c, f) => {
      let n = 0;
      const drop = new Set();
      for (const [r, x] of d.context.enumerateIndirectObjects()) {
        const q = x.dict;
        if (q?.get(N('Subtype')) !== N('Form')) continue;
        const pi = q.lookup(N('PieceInfo')),
          oc = q.lookup(N('OC')),
          nm = oc instanceof L.PDFDict ? oc.lookup(N('Name'))?.decodeText?.() || '' : '';
        if (/Watermark/.test(String(pi)) || /watermark|marca/i.test(nm)) drop.add(r);
      }
      const e = d.context.stream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1] });
      drop.forEach((r) => {
        d.context.assign(r, e);
        n++;
      });
      for (const p of d.getPages()) {
        const a = p.node.Annots();
        for (let i = (a?.size() || 0) - 1; i >= 0; i--)
          if (a.lookup(i)?.get(N('Subtype')) === N('Watermark')) {
            a.remove(i);
            n++;
          }
      }
      if (!n) throw new Error(`${f.name}: não achei marca separada. No editor, clique nela e apague.`);
      O.gc(d);
    }),
  },

  {
    id: 'ocr',
    cat: 'ext',
    name: 'Reconhecer texto (OCR)',
    desc: 'Transforma PDF escaneado ou foto em texto pesquisável ou editável',
    accept: PDF + ',' + IMG,
    multi: 1,
    flow: 1,
    hint: 'Leva alguns segundos por página. Confira o resultado: foto ruim gera erro.',
    opts: [
      {
        k: 'how',
        label: 'Resultado',
        type: 'select',
        def: 'busca',
        of: [
          ['busca', 'PDF igual, com texto pesquisável'],
          ['editar', 'PDF com texto editável'],
          ['txt', 'Só o texto (TXT)'],
        ],
      },
      {
        k: 'lang',
        label: 'Idioma do documento',
        type: 'select',
        def: 'ambos',
        of: [
          ['ambos', 'Português e inglês'],
          ['por', 'Português'],
          ['eng', 'Inglês'],
        ],
      },
      {
        k: 'straight',
        label: 'Endireitar página torta',
        type: 'check',
        def: true,
        if: (o) => o.how === 'editar',
      },
      { k: 'all', label: 'Refazer páginas que já têm texto', type: 'check' },
      pages,
    ],
    run: ocr,
  },
  {
    id: 'imagens',
    cat: 'ext',
    name: 'Extrair imagens',
    desc: 'Salva as figuras no tamanho original',
    accept: PDF,
    multi: 1,
    opts: [{ k: 'min', label: 'Ignorar menores que (px)', type: 'number', def: 40 }],
    run: each(async (f, o, c) => {
      const d = await O.load(f),
        masks = new Set(),
        l = O.images(d),
        out = [];
      let bad = 0;
      l.forEach(([, s]) => ['SMask', 'Mask'].forEach((k) => masks.add(String(s.dict.get(N(k))))));
      for (const [r, s] of l) {
        if (masks.has(String(r))) continue;
        const p = await O.picture(s).catch(() => null);
        if (!p) {
          bad++;
          continue;
        }
        if (Math.min(p.w, p.h) < o.min) continue;
        out.push({
          name: `${stem(f.name)}_img${pad(out.length + 1, l.length)}.${p.type}`,
          data: p.type === 'jpg' ? new Blob([p.raw], { type: 'image/jpeg' }) : await O.toBlob(p.canvas),
        });
      }
      if (bad) c.warn(`${bad} em formato raro ficaram de fora`);
      if (!out.length) c.warn(`${f.name}: nenhuma imagem`);
      return out;
    }),
  },
  {
    id: 'comentarios',
    cat: 'ext',
    name: 'Exportar comentários',
    desc: 'Notas, destaques e respostas em planilha',
    accept: PDF,
    multi: 1,
    run: each(async (f, o, c) => {
      const j = await O.js(f),
        rows = [['Página', 'Tipo', 'Autor', 'Texto', 'Data']],
        T = {
          Highlight: 'Destaque',
          Underline: 'Sublinhado',
          StrikeOut: 'Riscado',
          Text: 'Nota',
          FreeText: 'Texto',
          Ink: 'Desenho',
          Stamp: 'Carimbo',
          Square: 'Retângulo',
          Circle: 'Elipse',
          Line: 'Linha',
        };
      for (let n = 1; n <= j.numPages; n++)
        for (const a of await (await j.getPage(n)).getAnnotations())
          if (T[a.subtype]) {
            const dt = O.pdfjs.PDFDateString.toDateObject(a.modificationDate || '');
            rows.push([
              n,
              T[a.subtype],
              a.titleObj?.str || '',
              a.contentsObj?.str || a.textContent?.join(' ') || a.overlaidText || '',
              dt ? dt.toLocaleString('pt-BR') : '',
            ]);
          }
      if (rows.length < 2) {
        c.warn(`${f.name}: sem comentários`);
        return null;
      }
      return { name: stem(f.name) + '_comentarios.xlsx', data: await F.xlsx([['Comentários', rows]]) };
    }),
  },
  {
    id: 'buscar',
    cat: 'ext',
    name: 'Buscar em vários PDFs',
    desc: 'Procura uma palavra em todos de uma vez',
    accept: PDF,
    multi: 1,
    opts: [{ k: 'q', label: 'Procurar', type: 'text', wide: 1 }],
    run: async (fs, o, c) => {
      if (!o.q) throw new Error('Escreva o que procurar');
      const flat = (s) =>
          s
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase(),
        q = flat(o.q),
        out = [];
      let total = 0;
      for (const f of fs) {
        const j = await O.js(f),
          li = [];
        for (let n = 1; n <= j.numPages; n++) {
          c.tick(`${f.name}, página ${n}`);
          const t = (await O.textOf(j, n)).replace(/\s+/g, ' '),
            z =
              [...t].map((ch) => flat(ch) || '').join('').length === t.length
                ? [...t].map((ch) => flat(ch)).join('')
                : flat(t);
          for (let i = z.indexOf(q); i >= 0; i = z.indexOf(q, i + q.length)) {
            total++;
            if (li.length < 200)
              li.push(
                h(
                  'li',
                  {},
                  `Página ${n}: …${t.slice(Math.max(0, i - 50), i)}`,
                  h('mark', {}, t.slice(i, i + q.length)),
                  t.slice(i + q.length, i + q.length + 60) + '…',
                ),
              );
          }
        }
        if (li.length)
          out.push(
            view(
              f.name,
              h('ul', {}, li),
              h('p', {}, h('button', { onclick: () => c.open(f) }, 'Abrir no leitor')),
            ),
          );
      }
      return out.length
        ? [{ node: h('p', { class: 'lead' }, `${total} resultados`) }, ...out]
        : [view('Nada encontrado')];
    },
  },
  {
    id: 'resumo',
    cat: 'ext',
    name: 'Resumo rápido',
    desc: 'Frases principais e termos mais citados, sem internet',
    accept: PDF,
    multi: 1,
    opts: [{ k: 'n', label: 'Quantas frases', type: 'number', def: 7, min: 2 }],
    run: async (fs, o, c) => {
      let t = '';
      for (const f of fs)
        (await read(1)(f, {}, c)).forEach((p) =>
          p.blocks.forEach((b) => {
            if (b.runs && !b.level && b.text.length > 40) t += b.text + '\n';
          }),
        );
      const stop = new Set(
          'a o as os um uma uns umas de do da dos das em no na nos nas por para com sem sob sobre entre e ou mas que se como mais menos muito já não sim ser foi são é era está estão ter tem têm há seu sua seus suas este esta isso isto esse essa ele ela eles elas nós você também quando onde qual quais ao aos à às pela pelo pelas pelos até após the of and to in is that for on with as are was be this by from or an it at'.split(
            ' ',
          ),
        ),
        S = (t.match(/[^.!?\n]+[.!?]+(?=\s|$)/g) || [])
          .map((s) => s.trim())
          .filter((s) => s.length > 35 && s.length < 480),
        W = (s) =>
          s
            .toLowerCase()
            .match(/[a-zà-ú]{3,}/g)
            ?.filter((w) => !stop.has(w)) || [],
        fq = {};
      S.forEach((s) =>
        W(s).forEach((w) => {
          fq[w] = (fq[w] || 0) + 1;
        }),
      );
      if (!S.length) return [view('Pouco texto para resumir')];
      const seen = new Set(),
        top = S.map((s, i) => ({
          s,
          i,
          v: (W(s).reduce((a, w) => a + fq[w], 0) / (W(s).length + 6)) * (i < S.length * 0.08 ? 1.25 : 1),
        }))
          .sort((a, b) => b.v - a.v)
          .filter((x) => !seen.has(x.s) && seen.add(x.s))
          .slice(0, o.n)
          .sort((a, b) => a.i - b.i),
        text = top.map((x) => '• ' + x.s).join('\n'),
        terms = Object.entries(fq)
          .filter((x) => x[1] > 1)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 14)
          .map(([w, n]) => `${w} (${n})`)
          .join(', ');
      return [
        view(
          'Frases principais',
          h(
            'ul',
            {},
            top.map((x) => h('li', {}, x.s)),
          ),
        ),
        view('Termos mais citados', h('p', {}, terms || 'Nenhum termo repetido')),
        say(stem(fs[0].name) + '_resumo.txt', `${text}\n\nTermos: ${terms}`),
      ];
    },
  },
  {
    id: 'perguntar',
    cat: 'ext',
    name: 'Preparar pergunta sobre o PDF',
    desc: 'Junta pedido e texto para colar no assistente que você usa',
    accept: PDF,
    multi: 1,
    hint: 'Nada é enviado daqui. Você copia e decide onde colar.',
    opts: [
      {
        k: 'p',
        label: 'Pedido',
        type: 'select',
        def: 'Resuma os pontos principais, citando as páginas.',
        wide: 1,
        of: [
          'Resuma os pontos principais, citando as páginas.',
          'Responda usando só este documento e cite a página: ',
          'Compare os documentos e mostre diferenças importantes.',
          'Liste prazos, valores, nomes e obrigações.',
          'Monte um roteiro de slides com título e tópicos.',
          'Traduza para o português mantendo a estrutura.',
        ].map((v) => [v, v]),
      },
      { k: 'x', label: 'Complemento ou sua pergunta', type: 'text', wide: 1 },
      pages,
    ],
    run: async (fs, o, c) => {
      let t = `${o.p}${o.x ? ' ' + o.x : ''}\n`;
      for (const f of fs) {
        const p = await read(1)(f, o, c);
        t += `\n### ${f.name}\n` + p.map((a, i) => `[Página ${i + 1}]\n${F.markdown([a])}`).join('\n');
      }
      const a = h('textarea', { readOnly: true, value: t });
      return [
        {
          node: h(
            'div',
            { class: 'panel' },
            h('h3', {}, `${t.length.toLocaleString('pt-BR')} letras`),
            a,
            h(
              'p',
              {},
              h(
                'button',
                {
                  class: 'pri',
                  onclick: (e) =>
                    navigator.clipboard.writeText(t).then(() => {
                      e.target.textContent = 'Copiado';
                    }),
                },
                'Copiar tudo',
              ),
            ),
          ),
        },
        say(stem(fs[0].name) + '_pergunta.txt', t),
      ];
    },
  },

  {
    id: 'detectar',
    cat: 'form',
    name: 'Criar campos sozinho',
    desc: 'Troca linhas ____ e quadradinhos por campos preenchíveis',
    accept: PDF,
    multi: 1,
    hint: 'Para pôr campos à mão, use o editor.',
    run: edit('_formulario', async (d, o, c, f) => {
      const j = await O.js(f),
        form = d.getForm();
      let n = 0;
      const name = (s) => {
        let b =
            s
              .replace(/[_:.\s]+/g, ' ')
              .trim()
              .slice(0, 40) || 'Campo',
          k = b,
          i = 2;
        const had = new Set(form.getFields().map((x) => x.getName()));
        while (had.has(k)) k = `${b} ${i++}`;
        return k;
      };
      for (let p = 1; p <= j.numPages; p++) {
        const pg = d.getPage(p - 1);
        let last = '';
        const it = (await (await j.getPage(p)).getTextContent()).items,
          cv = document.createElement('canvas').getContext('2d');
        cv.font = '100px Arial';
        for (const [q0, i] of it.entries()) {
          if (!i.str) continue;
          const nx = it[q0 + 2];
          if (/[[(]\s*$/.test(i.str) && it[q0 + 1]?.str.trim() === '' && /^\s*[\])]/.test(nx?.str || '')) {
            const x0 = i.transform[4] + i.width,
              z = i.height * 0.95,
              q = form.createCheckBox(name(nx.str.replace(/^\s*[\])]/, '') || last || 'Opção'));
            q.addToPage(pg, {
              x: (x0 + nx.transform[4] - z) / 2,
              y: i.transform[5] - i.height * 0.12,
              width: z,
              height: z,
              borderWidth: 0.5,
            });
            n++;
          }
          const W = cv.measureText(i.str).width || 1,
            at = (k) => (cv.measureText(i.str.slice(0, k)).width / W) * i.width,
            sz = i.height || 11;
          for (const m of i.str.matchAll(/_{4,}|\.{12,}|[☐□❑]|\(\s{1,4}\)|\[\s{1,4}\]/g)) {
            const a = at(m.index),
              b = at(m.index + m[0].length),
              x = i.transform[4] + a,
              y = i.transform[5];
            if (/_|\./.test(m[0])) {
              const q = form.createTextField(name(i.str.slice(0, m.index) || last));
              q.addToPage(pg, {
                x,
                y: y - 1,
                width: b - a,
                height: sz * 1.35,
                borderWidth: 0,
                backgroundColor: undefined,
              });
              q.setFontSize(Math.min(12, sz));
            } else {
              const z = sz * 0.95,
                q = form.createCheckBox(name(i.str.slice(m.index + m[0].length) || last || 'Opção'));
              q.addToPage(pg, {
                x: x + (b - a - z) / 2,
                y: y - sz * 0.12,
                width: z,
                height: z,
                borderWidth: 0.5,
              });
            }
            n++;
          }
          if (i.str.trim()) last = i.str;
        }
      }
      if (!n) throw new Error(`${f.name}: não achei linhas nem quadradinhos`);
      form.updateFieldAppearances(await d.embedFont(L.StandardFonts.Helvetica));
    }),
  },
  {
    id: 'expform',
    cat: 'form',
    name: 'Exportar respostas',
    desc: 'Junta respostas de vários formulários em planilha',
    accept: PDF,
    multi: 1,
    opts: [
      {
        k: 't',
        label: 'Formato',
        type: 'select',
        def: 'xlsx',
        of: [
          ['xlsx', 'Excel'],
          ['csv', 'CSV'],
          ['json', 'JSON'],
        ],
      },
    ],
    run: async (fs, o, c) => {
      const all = [];
      for (const f of fs) {
        c.tick(f.name);
        all.push([f.name, (await formFields(f)).out]);
      }
      const keys = [...new Set(all.flatMap((a) => Object.keys(a[1])))];
      if (!keys.length) throw new Error('Nenhum campo de formulário');
      if (o.t === 'json')
        return [
          say(
            'respostas.json',
            JSON.stringify(
              all.map(([arquivo, campos]) => ({ arquivo, campos })),
              null,
              2,
            ),
            'application/json',
          ),
        ];
      const rows = [
        ['Arquivo', ...keys],
        ...all.map(([n, v]) => [
          n,
          ...keys.map((k) => (v[k] === true ? 'Sim' : v[k] === false ? 'Não' : (v[k] ?? ''))),
        ]),
      ];
      return [
        o.t === 'csv'
          ? say('respostas.csv', csv(rows), 'text/csv')
          : { name: 'respostas.xlsx', data: await F.xlsx([['Respostas', rows]]) },
      ];
    },
  },
  {
    id: 'impform',
    cat: 'form',
    name: 'Preencher com planilha',
    desc: 'Cada linha do CSV gera um PDF preenchido',
    accept: PDF,
    hint: 'A primeira linha do CSV tem os nomes dos campos. Pegue o modelo em Exportar respostas.',
    opts: [
      { k: 'd', label: 'CSV com as respostas', type: 'file', accept: '.csv,.json' },
      { k: 'flat', label: 'Travar respostas no arquivo final', type: 'check' },
    ],
    run: async ([f], o, c) => {
      if (!o.d) throw new Error('Escolha o CSV');
      const t = (await o.d.text()).replace(/^\ufeff/, '');
      let rows;
      if (/^\s*[[{]/.test(t)) rows = [JSON.parse(t)].flat().map((x) => x.campos || x);
      else {
        const s = t.split('\n')[0].includes(';') ? ';' : ',',
          p = [];
        let r = [''],
          q = false;
        for (let i = 0; i < t.length; i++) {
          const ch = t[i];
          if (q) {
            if (ch === '"') {
              if (t[i + 1] === '"') {
                r[r.length - 1] += '"';
                i++;
              } else q = false;
            } else r[r.length - 1] += ch;
          } else if (ch === '"') q = true;
          else if (ch === s) r.push('');
          else if (ch === '\n') {
            p.push(r);
            r = [''];
          } else if (ch !== '\r') r[r.length - 1] += ch;
        }
        if (r.some(Boolean)) p.push(r);
        rows = p
          .slice(1)
          .filter((r) => r.some(Boolean))
          .map((r) => Object.fromEntries(p[0].map((k, i) => [k, r[i] ?? ''])));
      }
      const out = [];
      for (const [i, r] of rows.entries()) {
        c.tick(`Linha ${i + 1} de ${rows.length}`);
        const { d, form } = await formFields(f);
        for (const x of form.getFields()) {
          const v = r[x.getName()];
          if (v === undefined) continue;
          if (x instanceof L.PDFTextField) x.setText(String(v));
          else if (x instanceof L.PDFCheckBox) /^(sim|true|1|x|yes)$/i.test(v) ? x.check() : x.uncheck();
          else if (
            v &&
            (x instanceof L.PDFDropdown || x instanceof L.PDFRadioGroup || x instanceof L.PDFOptionList)
          )
            x.select(String(v));
        }
        form.updateFieldAppearances(await d.embedFont(L.StandardFonts.Helvetica));
        if (o.flat) await O.flatten(d);
        out.push(await pdf(f, d, '_' + pad(i + 1, rows.length)));
      }
      return out;
    },
  },

  {
    id: 'comparar',
    cat: 'rev',
    name: 'Comparar dois PDFs',
    desc: 'Mostra o que mudou no texto e no visual',
    accept: PDF,
    multi: 1,
    min: 2,
    max: 2,
    hint: 'Primeiro o antigo, depois o novo.',
    run: async (fs, o, c) => {
      const [a, b] = await Promise.all(fs.map(O.js)),
        words = async (j) => {
          let w = [];
          for (let n = 1; n <= j.numPages; n++) {
            c.tick(`Lendo página ${n}`);
            w = w.concat(
              (await O.textOf(j, n))
                .split(/\n/)
                .map((s) => s.trim())
                .filter(Boolean),
            );
          }
          return w.slice(0, 5000);
        },
        A = await words(a),
        B = await words(b),
        n = A.length,
        m = B.length,
        T = new Uint16Array((n + 1) * (m + 1));
      for (let i = n - 1; i >= 0; i--)
        for (let k = m - 1; k >= 0; k--)
          T[i * (m + 1) + k] =
            A[i] === B[k]
              ? T[(i + 1) * (m + 1) + k + 1] + 1
              : Math.max(T[(i + 1) * (m + 1) + k], T[i * (m + 1) + k + 1]);
      const d = h('div', { class: 'diff' });
      let i = 0,
        k = 0,
        x = 0,
        same = 0;
      const flush = () => {
        if (same) d.append(h('div', {}, `   ${same} linhas iguais`));
        same = 0;
      };
      while (i < n || k < m) {
        if (i < n && k < m && A[i] === B[k]) {
          same++;
          i++;
          k++;
        } else {
          flush();
          x++;
          if (k < m && (i >= n || T[i * (m + 1) + k + 1] >= T[(i + 1) * (m + 1) + k]))
            d.append(h('div', { class: 'ins' }, '+ ' + B[k++]));
          else d.append(h('div', { class: 'del' }, '− ' + A[i++]));
        }
      }
      flush();
      const out = [view(x ? `${x} linhas diferentes` : 'Texto igual', d)];
      for (let p = 1; p <= Math.min(60, Math.max(a.numPages, b.numPages)); p++) {
        c.tick(`Comparando página ${p}`);
        const u = p <= a.numPages && (await O.renderPage(a, p, 1)),
          v = p <= b.numPages && (await O.renderPage(b, p, 1));
        if (!u || !v) {
          out.push(view(`Página ${p}`, h('p', {}, u ? 'Só existe no antigo' : 'Só existe no novo')));
          continue;
        }
        const z = h('canvas', { width: Math.max(u.width, v.width), height: Math.max(u.height, v.height) }),
          g = z.getContext('2d'),
          px = (q) => {
            const e = h('canvas', { width: z.width, height: z.height }),
              w = e.getContext('2d', { willReadFrequently: true });
            w.fillStyle = '#fff';
            w.fillRect(0, 0, z.width, z.height);
            w.drawImage(q, 0, 0);
            return w.getImageData(0, 0, z.width, z.height);
          },
          P = px(u),
          Q = px(v);
        let cnt = 0;
        for (let e = 0; e < P.data.length; e += 4) {
          const df =
            Math.abs(P.data[e] - Q.data[e]) +
            Math.abs(P.data[e + 1] - Q.data[e + 1]) +
            Math.abs(P.data[e + 2] - Q.data[e + 2]);
          if (df > 90) {
            cnt++;
            const old = P.data[e] + P.data[e + 1] + P.data[e + 2] < Q.data[e] + Q.data[e + 1] + Q.data[e + 2];
            Q.data.set(old ? [215, 50, 70, 255] : [20, 140, 90, 255], e);
          } else {
            const l = 200 + (Q.data[e] + Q.data[e + 1] + Q.data[e + 2]) / 14;
            Q.data.set([l, l, l, 255], e);
          }
        }
        if (cnt < 12) continue;
        g.putImageData(Q, 0, 0);
        out.push(view(`Página ${p}`, h('div', { class: 'cmp' }, u, v, z)));
      }
      if (out.length === 1) out.push(view('Visual igual'));
      return out;
    },
  },
  {
    id: 'conferir',
    cat: 'rev',
    name: 'Conferir documento',
    desc: 'Acessibilidade, fontes, segurança e impressão',
    accept: PDF,
    multi: 1,
    hint: 'É uma checagem prática, não um certificado PDF/A ou PDF/X.',
    run: async (fs, o, c) => {
      const out = [];
      for (const f of fs) {
        c.tick(f.name);
        const d = await O.load(f),
          j = await O.js(f),
          ctx = d.context,
          cat = d.catalog,
          r = [],
          add = (ok, y, n) => r.push([ok === true ? 'ok' : ok === false ? 'bad' : 'eh', ok === true ? y : n]),
          objs = ctx.enumerateIndirectObjects().map((x) => x[1]),
          xmp = cat.lookup(N('Metadata')),
          meta = xmp
            ? new TextDecoder().decode(
                xmp.getUnencodedContents
                  ? xmp.getUnencodedContents()
                  : (() => {
                      try {
                        return L.decodePDFRawStream(xmp).decode();
                      } catch {
                        return xmp.getContents();
                      }
                    })(),
              )
            : '';
        const lang = cat.lookup(N('Lang'));
        add(!!d.getTitle(), `Título: ${d.getTitle()}`, 'Sem título');
        add(!!lang, `Idioma: ${lang?.decodeText?.() || ''}`, 'Sem idioma definido');
        const tag = cat.lookup(N('MarkInfo'))?.lookup?.(N('Marked'));
        add(String(tag) === 'true', 'Tem tags de leitura', 'Sem tags de leitura para leitor de tela');
        if (String(tag) === 'true') {
          const fig = objs.filter((x) => x instanceof L.PDFDict && x.get(N('S')) === N('Figure')),
            no = fig.filter((x) => !x.get(N('Alt'))).length;
          if (fig.length) add(!no, 'Figuras com descrição', `${no} de ${fig.length} figuras sem descrição`);
        }
        const none = [];
        for (let n = 1; n <= j.numPages; n++)
          if (!(await (await j.getPage(n)).getTextContent()).items.some((i) => i.str.trim())) none.push(n);
        add(
          !none.length,
          'Todas as páginas têm texto',
          `Sem texto nas páginas ${none.slice(0, 20).join(', ')}`,
        );
        if (j.numPages > 9)
          add(!!(await j.getOutline())?.length, 'Tem marcadores', 'Documento longo sem marcadores');
        const loose = new Set();
        objs
          .filter(
            (x) =>
              x instanceof L.PDFDict &&
              x.get(N('Type')) === N('Font') &&
              x.get(N('Subtype')) !== N('Type0') &&
              x.get(N('Subtype')) !== N('Type3'),
          )
          .forEach((x) => {
            const q = x.lookup(N('FontDescriptor'));
            if (!q || !['FontFile', 'FontFile2', 'FontFile3'].some((k) => q.get(N(k))))
              loose.add(String(x.get(N('BaseFont'))).slice(1));
          });
        add(
          !loose.size,
          'Fontes incorporadas',
          `Fontes fora do arquivo: ${[...loose].slice(0, 6).join(', ')}`,
        );
        const js = objs.some((x) => x instanceof L.PDFDict && x.get(N('S')) === N('JavaScript'));
        add(!js, 'Sem scripts', 'Tem JavaScript');
        const im = O.images(d),
          low = im.filter(([, s]) => Math.max(+String(s.dict.get(N('Width'))), 0) < 400).length;
        if (im.length) r.push(['eh', `${im.length} imagens${low ? `, ${low} pequenas para impressão` : ''}`]);
        const cmyk = objs.some((x) => /DeviceCMYK/.test(String(x.dict?.get(N('ColorSpace')) || ''))),
          out2 = cat.lookup(N('OutputIntents'));
        r.push([
          'eh',
          `Cores: ${cmyk ? 'usa CMYK' : 'RGB ou cinza'}${out2 ? ', com perfil de saída' : ', sem perfil de saída'}`,
        ]);
        const pa = /pdfaid:part[>="\s]+(\d)/.exec(meta);
        r.push(['eh', pa ? `Declara PDF/A-${pa[1]}` : 'Não declara PDF/A']);
        const sg = objs.filter((x) => x instanceof L.PDFDict && x.get(N('ByteRange'))).length;
        if (sg)
          r.push([
            'eh',
            `${sg} assinatura(s) digital(is). A validade precisa ser conferida em validar.iti.gov.br`,
          ]);
        r.push(['eh', `${j.numPages} páginas, ${(f.size / 1e6).toFixed(2)} MB`]);
        out.push(view(f.name, list(r)));
      }
      return out;
    },
  },
  {
    id: 'fluxo',
    cat: 'auto',
    name: 'Fluxo de ações',
    desc: 'Encadeie ferramentas, salve e use em lote',
    accept: PDF,
    multi: 1,
    ui: 'flow',
  },
];
