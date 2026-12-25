const enc = new TextEncoder(),
  dec = new TextDecoder();
const TAB = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc = (b) => {
  let c = ~0;
  for (const x of b) c = TAB[(c ^ x) & 255] ^ (c >>> 8);
  return ~c >>> 0;
};
const pump = async (b, s) =>
  new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());

export async function zip(files) {
  const parts = [],
    dir = [];
  let at = 0;
  for (const [name, body] of files) {
    const raw =
        typeof body === 'string'
          ? enc.encode(body)
          : body instanceof Blob
            ? new Uint8Array(await body.arrayBuffer())
            : body,
      nm = enc.encode(name),
      pack = /\.(jpe?g|png|pdf|webp)$/i.test(name)
        ? raw
        : await pump(raw, new CompressionStream('deflate-raw')),
      m = pack === raw ? 0 : 8;
    const mk = (sig, cen) => {
      const b = new Uint8Array((cen ? 46 : 30) + nm.length),
        v = new DataView(b.buffer),
        o = cen ? 2 : 0;
      v.setUint32(0, sig, true);
      if (cen) v.setUint16(4, 20, true);
      v.setUint16(4 + o, 20, true);
      v.setUint16(6 + o, 0x800, true);
      v.setUint16(8 + o, m, true);
      v.setUint32(10 + o, 0x5a210000, true);
      v.setUint32(14 + o, crc(raw), true);
      v.setUint32(18 + o, pack.length, true);
      v.setUint32(22 + o, raw.length, true);
      v.setUint16(26 + o, nm.length, true);
      if (cen) v.setUint32(42, at, true);
      b.set(nm, cen ? 46 : 30);
      return b;
    };
    const head = mk(0x04034b50),
      cen = mk(0x02014b50, 1);
    parts.push(head, pack);
    dir.push(cen);
    at += head.length + pack.length;
  }
  const size = dir.reduce((s, d) => s + d.length, 0),
    end = new Uint8Array(22),
    v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, dir.length, true);
  v.setUint16(10, dir.length, true);
  v.setUint32(12, size, true);
  v.setUint32(16, at, true);
  return new Blob([...parts, ...dir, end], { type: 'application/zip' });
}
export async function unzip(blob) {
  const b = new Uint8Array(await blob.arrayBuffer()),
    v = new DataView(b.buffer);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0)
    throw new Error('Arquivo antigo ou danificado. Salve como .docx, .xlsx ou .pptx e tente de novo.');
  const out = {};
  let p = v.getUint32(e + 16, true);
  for (let i = 0, n = v.getUint16(e + 10, true); i < n; i++) {
    const m = v.getUint16(p + 10, true),
      cs = v.getUint32(p + 20, true),
      nl = v.getUint16(p + 28, true),
      lo = v.getUint32(p + 42, true),
      name = dec.decode(b.subarray(p + 46, p + 46 + nl)),
      s = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true),
      raw = b.subarray(s, s + cs);
    out[name] = () => (m ? pump(raw, new DecompressionStream('deflate-raw')) : Promise.resolve(raw));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return {
    names: Object.keys(out),
    has: (n) => n in out,
    bytes: (n) => out[n](),
    text: async (n) => (n in out ? dec.decode(await out[n]()) : ''),
    xml: async (n) =>
      n in out ? new DOMParser().parseFromString(dec.decode(await out[n]()), 'application/xml') : null,
  };
}
export const esc = (s) =>
  String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  PK = 'http://schemas.openxmlformats.org/package/2006';
const rels = (list) =>
  `${X}<Relationships xmlns="${PK}/relationships">${list.map(([id, t, to]) => `<Relationship Id="${id}" Type="${REL}/${t}" Target="${to}"/>`).join('')}</Relationships>`;
const types = (list) =>
  `${X}<Types xmlns="${PK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/>${list.map(([p, t]) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`).join('')}</Types>`;
const face = (fnt) =>
  fnt?.mono
    ? 'Courier New'
    : (
        /^(Arial|Calibri|Cambria|Georgia|Verdana|Times ?New ?Roman|Tahoma|Garamond|Helvetica)/i.exec(
          fnt?.name || '',
        )?.[0] || ''
      ).replace(/TimesNewRoman/i, 'Times New Roman') || (fnt?.serif ? 'Times New Roman' : 'Calibri');
const E = 12700;

export async function docx(pages) {
  const media = [],
    rel = [['rId1', 'styles', 'styles.xml']],
    pic = (d, w, h) => {
      const n = media.length + 1;
      media.push([`word/media/i${n}.jpg`, d]);
      rel.push([`im${n}`, 'image', `media/i${n}.jpg`]);
      return `<w:r><w:drawing><wp:inline><wp:extent cx="${Math.round(w * E)}" cy="${Math.round(h * E)}"/><wp:docPr id="${n}" name="Imagem ${n}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="i${n}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="im${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(w * E)}" cy="${Math.round(h * E)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    };
  const run = (r) =>
    r.t
      .split('\t')
      .map(
        (t, i) =>
          `<w:r><w:rPr><w:rFonts w:ascii="${face(r.font)}" w:hAnsi="${face(r.font)}" w:cs="${face(r.font)}"/>${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}<w:sz w:val="${Math.round(r.size * 2)}"/></w:rPr>${i ? '<w:tab/>' : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`,
      )
      .join('');
  const sect = (p) =>
    `<w:sectPr><w:pgSz w:w="${Math.round(p.w * 20)}" w:h="${Math.round(p.h * 20)}"${p.w > p.h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${p.full ? 0 : 1000}" w:right="${p.full ? 0 : p.mr}" w:bottom="${p.full ? 0 : 800}" w:left="${p.full ? 0 : p.ml}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;
  let body = '';
  pages.forEach((p, i) => {
    const xs = p.blocks?.filter((b) => b.runs) || [];
    p.ml = Math.round(Math.min(1700, Math.max(500, Math.min(...xs.map((b) => b.x0), 72) * 20)));
    p.mr = Math.round(Math.min(1700, Math.max(500, (p.w - Math.max(...xs.map((b) => b.x1), p.w - 72)) * 20)));
    if (p.full)
      body += `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>${pic(p.full, p.w * 0.995, p.h * 0.985)}</w:p>`;
    else
      for (const b of p.blocks) {
        if (b.pic) {
          const mw = p.w - (p.ml + p.mr) / 20,
            s = Math.min(1, mw / b.pic.w);
          body += `<w:p>${pic(b.pic.data, b.pic.w * s, b.pic.h * s)}</w:p>`;
        } else if (b.table) {
          const n = b.table[0].length,
            w = Math.floor((p.w * 20 - p.ml - p.mr) / n);
          body += `<w:tbl><w:tblPr><w:tblW w:w="${w * n}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k) => `<w:${k} w:val="single" w:sz="4" w:color="999999"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(n)}</w:tblGrid>${b.table.map((r) => `<w:tr>${r.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr><w:p><w:r><w:t xml:space="preserve">${esc(c)}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl><w:p/>`;
        } else
          body += `<w:p><w:pPr>${b.level ? `<w:pStyle w:val="Heading${b.level}"/>` : ''}<w:spacing w:before="0" w:after="${Math.round(b.size * 10)}"/>${b.align !== 'left' ? `<w:jc w:val="${b.align}"/>` : ''}</w:pPr>${b.runs.map(run).join('')}</w:p>`;
      }
    body +=
      i < pages.length - 1
        ? `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${sect(p)}</w:pPr></w:p>`
        : sect(p);
  });
  const ns = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`;
  return zip([
    [
      '[Content_Types].xml',
      types([
        ['/word/document.xml', 'wordprocessingml.document.main'],
        ['/word/styles.xml', 'wordprocessingml.styles'],
      ]),
    ],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'word/document.xml']])],
    ['word/document.xml', `${X}<w:document ${ns}><w:body>${body}</w:body></w:document>`],
    [
      'word/styles.xml',
      `${X}<w:styles ${ns}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${[1, 2, 3].map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`).join('')}</w:styles>`,
    ],
    ['word/_rels/document.xml.rels', rels(rel)],
    ...media,
  ]);
}

const col = (n) => {
  let s = '';
  for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
export const number = (s) => {
  const t = String(s)
    .trim()
    .replace(/^R\$\s*/, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) || /^-?\d+,\d+$/.test(t))
    return +t.replace(/\./g, '').replace(',', '.');
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(t)) return +t;
  return null;
};
export async function xlsx(sheets) {
  const used = new Set(),
    names = sheets.map(([n]) => {
      const b = n.replace(/[\\/?*[\]:]/g, ' ').slice(0, 28) || 'Planilha';
      let k = b,
        i = 2;
      while (used.has(k.toLowerCase())) k = `${b} ${i++}`;
      used.add(k.toLowerCase());
      return k;
    });
  const sheet = (rows) => {
    const w = [];
    rows.forEach((r) =>
      r.forEach((c, i) => {
        w[i] = Math.min(60, Math.max(w[i] || 8, String(c).length + 2));
      }),
    );
    return `${X}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${w.length ? `<cols>${[...w].map((v, i) => `<col min="${i + 1}" max="${i + 1}" width="${v || 8}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${rows
      .map(
        (r, y) =>
          `<row r="${y + 1}">${r
            .map((c, x) => {
              if (c === '' || c == null) return '';
              const n = number(c);
              return n != null
                ? `<c r="${col(x)}${y + 1}"><v>${n}</v></c>`
                : `<c r="${col(x)}${y + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(c)}</t></is></c>`;
            })
            .join('')}</row>`,
      )
      .join('')}</sheetData></worksheet>`;
  };
  return zip([
    [
      '[Content_Types].xml',
      types([
        ['/xl/workbook.xml', 'spreadsheetml.sheet.main'],
        ...sheets.map((_, i) => [`/xl/worksheets/sheet${i + 1}.xml`, 'spreadsheetml.worksheet']),
      ]),
    ],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml']])],
    [
      'xl/workbook.xml',
      `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      rels(sheets.map((_, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`])),
    ],
    ...sheets.map(([, r], i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(r)]),
  ]);
}

export async function pptx(pages) {
  const W = pages[0].w,
    H = pages[0].h,
    A = 'http://schemas.openxmlformats.org/drawingml/2006/main',
    ns = `xmlns:a="${A}" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`,
    e = (v) => Math.round(v * E),
    tree = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  const slide = (p) => {
    const s = Math.min(W / p.w, H / p.h),
      ox = (W - p.w * s) / 2,
      oy = (H - p.h * s) / 2;
    let id = 2;
    return `${X}<p:sld ${ns}><p:cSld><p:spTree>${tree}<p:pic><p:nvPicPr><p:cNvPr id="${id++}" name="Fundo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${e(ox)}" y="${e(oy)}"/><a:ext cx="${e(p.w * s)}" cy="${e(p.h * s)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>${p.lines.flatMap((l) => l.cells.map((c) => `<p:sp><p:nvSpPr><p:cNvPr id="${id++}" name="Texto"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${e(ox + c.x0 * s)}" y="${e(oy + (l.y - l.size * 0.95) * s)}"/><a:ext cx="${e((c.x1 - c.x0) * s * 1.06 + 4)}" cy="${e(l.size * s * 1.25)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0"/><a:p>${c.runs.map((r) => `<a:r><a:rPr lang="pt-BR" sz="${Math.max(100, Math.round(r.size * s * 100))}"${r.b ? ' b="1"' : ''}${r.i ? ' i="1"' : ''}><a:latin typeface="${face(r.font)}"/></a:rPr><a:t>${esc(r.t)}</a:t></a:r>`).join('')}</a:p></p:txBody></p:sp>`)).join('')}</p:spTree></p:cSld></p:sld>`;
  };
  const clr = [
      ['dk1', '000000'],
      ['lt1', 'FFFFFF'],
      ['dk2', '333333'],
      ['lt2', 'EEEEEE'],
      ['accent1', 'B9487D'],
      ['accent2', 'EFA3C6'],
      ['accent3', '4A7AB9'],
      ['accent4', '5AA37A'],
      ['accent5', 'D9A441'],
      ['accent6', '7A5AA3'],
      ['hlink', 'B9487D'],
      ['folHlink', '7A5AA3'],
    ],
    fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const theme = `${X}<a:theme xmlns:a="${A}" name="PDF"><a:themeElements><a:clrScheme name="PDF">${clr.map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join('')}</a:clrScheme><a:fontScheme name="PDF">${['major', 'minor'].map((k) => `<a:${k}Font><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:${k}Font>`).join('')}</a:fontScheme><a:fmtScheme name="PDF"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="6350">${fill}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  return zip([
    [
      '[Content_Types].xml',
      types([
        ['/ppt/presentation.xml', 'presentationml.presentation.main'],
        ['/ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'],
        ['/ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout'],
        ['/ppt/theme/theme1.xml', 'theme'],
        ...pages.map((_, i) => [`/ppt/slides/slide${i + 1}.xml`, 'presentationml.slide']),
      ]),
    ],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']])],
    [
      'ppt/presentation.xml',
      `${X}<p:presentation ${ns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${pages.map((_, i) => `<p:sldId id="${256 + i}" r:id="s${i + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${e(W)}" cy="${e(H)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    ],
    [
      'ppt/_rels/presentation.xml.rels',
      rels([
        ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
        ['rId2', 'theme', 'theme/theme1.xml'],
        ...pages.map((_, i) => [`s${i + 1}`, 'slide', `slides/slide${i + 1}.xml`]),
      ]),
    ],
    [
      'ppt/slideMasters/slideMaster1.xml',
      `${X}<p:sldMaster ${ns}><p:cSld><p:spTree>${tree}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" ${[1, 2, 3, 4, 5, 6].map((n) => `accent${n}="accent${n}"`).join(' ')} hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    ],
    [
      'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      rels([
        ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
        ['rId2', 'theme', '../theme/theme1.xml'],
      ]),
    ],
    [
      'ppt/slideLayouts/slideLayout1.xml',
      `${X}<p:sldLayout ${ns} type="blank"><p:cSld name="Em branco"><p:spTree>${tree}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    ],
    [
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
    ],
    ['ppt/theme/theme1.xml', theme],
    ...pages.flatMap((p, i) => [
      [`ppt/slides/slide${i + 1}.xml`, slide(p)],
      [
        `ppt/slides/_rels/slide${i + 1}.xml.rels`,
        rels([
          ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
          ['rId2', 'image', `../media/f${i + 1}.jpg`],
        ]),
      ],
      [`ppt/media/f${i + 1}.jpg`, p.bg],
    ]),
  ]);
}

const B64 = (b) => {
  let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
};
export function html(pages, title) {
  const runs = (r) =>
    r
      .map((x) => {
        let t = esc(x.t);
        if (x.i) t = `<em>${t}</em>`;
        if (x.b) t = `<strong>${t}</strong>`;
        return t;
      })
      .join('');
  return `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<title>${esc(title)}</title>\n<style>body{max-width:46rem;margin:2rem auto;padding:0 1rem;font:16px/1.6 system-ui,sans-serif}img{max-width:100%}table{border-collapse:collapse}td{border:1px solid #bbb;padding:.3rem .6rem}</style>\n</head>\n<body>\n${pages.map((p, i) => `<section id="p${i + 1}">\n${p.blocks.map((b) => (b.pic ? `<p><img alt="" width="${Math.round(b.pic.w)}" src="data:image/jpeg;base64,${B64(b.pic.data)}"></p>` : b.table ? `<table>${b.table.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>` : `<${b.level ? 'h' + b.level : 'p'}${b.align !== 'left' ? ` style="text-align:${b.align}"` : ''}>${runs(b.runs)}</${b.level ? 'h' + b.level : 'p'}>`)).join('\n')}\n</section>`).join('\n')}\n</body>\n</html>\n`;
}
export const markdown = (pages) =>
  pages
    .map((p) =>
      p.blocks
        .filter((b) => !b.pic)
        .map((b) =>
          b.table
            ? b.table
                .map(
                  (r, i) =>
                    `| ${r.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |${i ? '' : `\n|${' --- |'.repeat(r.length)}`}`,
                )
                .join('\n')
            : b.level
              ? '#'.repeat(b.level) + ' ' + b.text
              : b.runs
                  .map((r) => {
                    const m = /^(\s*)(.*?)(\s*)$/s.exec(r.t),
                      k = (r.b ? '**' : '') + (r.i ? '*' : '');
                    return m[2] ? m[1] + k + m[2] + [...k].reverse().join('') + m[3] : r.t;
                  })
                  .join('')
                  .trim()
                  .replace(/^[•●▪◦‣]\s*/, '- '),
        )
        .join('\n\n'),
    )
    .join('\n\n') + '\n';
export const rtf = (pages) => {
  const u = (s) =>
    [...s]
      .map((c) => {
        const n = c.codePointAt(0);
        return c === '\t'
          ? '\\tab '
          : '\\{}'.includes(c)
            ? '\\' + c
            : n < 128
              ? c
              : n > 65535
                ? '?'
                : `\\u${n > 32767 ? n - 65536 : n}?`;
      })
      .join('');
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Calibri;}}\n${pages
    .map((p) =>
      p.blocks
        .filter((b) => !b.pic)
        .map((b) =>
          b.table
            ? b.table.map((r) => r.map(u).join('\\tab ') + '\\par').join('\n')
            : `\\pard${{ center: '\\qc', right: '\\qr' }[b.align] || ''}\\sa120 ${b.runs.map((r) => `{${r.b ? '\\b' : ''}${r.i ? '\\i' : ''}\\fs${Math.round(r.size * 2)} ${u(r.t)}}`).join('')}\\par`,
        )
        .join('\n'),
    )
    .join('\n\\page\n')}\n}`;
};
export const xml = (pages) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<documento>\n${pages.map((p, i) => `  <pagina numero="${i + 1}" largura="${p.w.toFixed(2)}" altura="${p.h.toFixed(2)}">\n${p.lines.flatMap((l) => l.cells.map((c) => `    <texto x="${c.x0.toFixed(2)}" y="${l.y.toFixed(2)}" tamanho="${l.size.toFixed(1)}">${esc(c.text)}</texto>`)).join('\n')}\n  </pagina>`).join('\n')}\n</documento>\n`;

const kids = (n, t) => [...(n?.children || [])].filter((c) => !t || c.localName === t),
  one = (n, t) => kids(n, t)[0],
  at = (n, a) => (n ? [...n.attributes].find((x) => x.localName === a)?.value : undefined),
  all = (n, t) => [...(n?.getElementsByTagNameNS('*', t) || [])];
const relmap = async (z, p) =>
  Object.fromEntries(
    all(await z.xml(p), 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]),
  );
const img = async (z, p) => {
  if (!z.has(p)) return '';
  const e = p.split('.').pop().toLowerCase(),
    t = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', gif: 'gif', bmp: 'bmp', svg: 'svg+xml', webp: 'webp' }[e];
  return t ? `data:image/${t};base64,${B64(await z.bytes(p))}` : '';
};
async function fromDocx(z) {
  const d = await z.xml('word/document.xml'),
    rel = await relmap(z, 'word/_rels/document.xml.rels'),
    sty = {},
    numx = await z.xml('word/numbering.xml'),
    abs = {},
    nums = {};
  if (!d) throw new Error('Este arquivo não é um Word válido');
  all(await z.xml('word/styles.xml'), 'style').forEach((s) => {
    sty[at(s, 'styleId')] = {
      name: at(one(s, 'name'), 'val') || '',
      r: one(s, 'rPr'),
      p: one(s, 'pPr'),
      base: at(one(s, 'basedOn'), 'val'),
    };
  });
  all(numx, 'abstractNum').forEach((a) => {
    abs[at(a, 'abstractNumId')] = kids(a, 'lvl').map((l) => at(one(l, 'numFmt'), 'val'));
  });
  all(numx, 'num').forEach((n) => {
    nums[at(n, 'numId')] = abs[at(one(n, 'abstractNumId'), 'val')];
  });
  const on = (p, t) => {
    const e = one(p, t);
    return e && !['0', 'false', 'none'].includes(at(e, 'val'));
  };
  const css = (r) => {
    if (!r) return '';
    const s = [];
    if (on(r, 'b')) s.push('font-weight:700');
    if (on(r, 'i')) s.push('font-style:italic');
    const dl = [on(r, 'u') && 'underline', on(r, 'strike') && 'line-through'].filter(Boolean);
    if (dl.length) s.push('text-decoration:' + dl.join(' '));
    const c = at(one(r, 'color'), 'val'),
      z2 = at(one(r, 'sz'), 'val'),
      ff = at(one(r, 'rFonts'), 'ascii'),
      hl = at(one(r, 'highlight'), 'val'),
      va = at(one(r, 'vertAlign'), 'val');
    if (/^[\da-f]{6}$/i.test(c || '')) s.push('color:#' + c);
    if (+z2) s.push(`font-size:${z2 / 2}pt`);
    if (ff) s.push(`font-family:'${ff.replace(/['"<>;]/g, '')}'`);
    if (hl && hl !== 'none') s.push('background:' + hl.replace(/[^a-z]/gi, ''));
    if (va === 'superscript') s.push('vertical-align:super;font-size:.7em');
    if (va === 'subscript') s.push('vertical-align:sub;font-size:.7em');
    return s.join(';');
  };
  const chain = (id) => {
    const l = [];
    for (let s = sty[id], g = 0; s && g < 9; s = sty[s.base], g++) l.unshift(s);
    return l;
  };
  const pcss = (p) => {
    const s = [],
      a = at(one(p, 'jc'), 'val'),
      sp = one(p, 'spacing'),
      ind = one(p, 'ind');
    if (a)
      s.push(
        'text-align:' + ({ both: 'justify', center: 'center', right: 'right', end: 'right' }[a] || 'left'),
      );
    if (at(sp, 'before')) s.push(`margin-top:${at(sp, 'before') / 20}pt`);
    if (at(sp, 'after')) s.push(`margin-bottom:${at(sp, 'after') / 20}pt`);
    if (at(sp, 'line') && at(sp, 'lineRule') !== 'exact')
      s.push(`line-height:${((at(sp, 'line') / 240) * 1.2).toFixed(2)}`);
    const li = at(ind, 'left') || at(ind, 'start');
    if (li) s.push(`margin-left:${li / 20}pt`);
    if (at(ind, 'firstLine')) s.push(`text-indent:${at(ind, 'firstLine') / 20}pt`);
    return s.join(';');
  };
  const cnt = {};
  const inline = async (n) => {
    let o = '';
    for (const c of kids(n)) {
      const t = c.localName;
      if (t === 'r') {
        let x = '';
        for (const k of kids(c)) {
          if (k.localName === 't') x += esc(k.textContent);
          else if (k.localName === 'tab') x += '&emsp;';
          else if (k.localName === 'br') x += at(k, 'type') === 'page' ? '<span class="pb"></span>' : '<br>';
          else if (k.localName === 'drawing' || k.localName === 'pict') {
            const id = at(all(k, 'blip')[0], 'embed') || at(all(k, 'imagedata')[0], 'id'),
              ex = all(k, 'extent')[0],
              src = rel[id] && (await img(z, 'word/' + rel[id].replace(/^\/?word\//, '')));
            if (src) x += `<img src="${src}"${ex ? ` style="width:${at(ex, 'cx') / E}pt"` : ''}>`;
          }
        }
        const s = css(one(c, 'rPr'));
        o += s ? `<span style="${esc(s)}">${x}</span>` : x;
      } else if (['hyperlink', 'ins', 'smartTag', 'sdt', 'sdtContent', 'fldSimple'].includes(t))
        o +=
          t === 'hyperlink' && /^https?:/.test(rel[at(c, 'id')] || '')
            ? `<a href="${esc(rel[at(c, 'id')])}">${await inline(c)}</a>`
            : await inline(c);
    }
    return o;
  };
  const block = async (n) => {
    let o = '';
    for (const c of kids(n)) {
      if (c.localName === 'p') {
        const pr = one(c, 'pPr'),
          id = at(one(pr, 'pStyle'), 'val') || 'Normal',
          ch = chain(id),
          h = /heading (\d)|título (\d)/i.exec(sty[id]?.name || ''),
          np =
            one(pr, 'numPr') ||
            ch
              .map((s) => one(s.p, 'numPr'))
              .filter(Boolean)
              .at(-1),
          st = [...ch.map((s) => css(s.r)), ...ch.map((s) => pcss(s.p)), pcss(pr)].filter(Boolean).join(';');
        let mark = '';
        if (np) {
          const nid = at(one(np, 'numId'), 'val'),
            lv = +(at(one(np, 'ilvl'), 'val') || 0),
            fm = nums[nid]?.[lv];
          if (nid !== '0') {
            const k = (cnt[nid] ||= []);
            k[lv] = (k[lv] || 0) + 1;
            k.length = lv + 1;
            mark = `<span class="mk" style="margin-left:${lv * 18}pt">${!fm || fm === 'bullet' ? '•' : fm === 'lowerLetter' ? String.fromCharCode(96 + k[lv]) + ')' : k[lv] + '.'}</span>`;
          }
        }
        const t = h ? 'h' + Math.min(6, h[1] || h[2]) : 'p';
        o += `<${t} style="${esc(st)}">${mark}${(await inline(c)) || '&nbsp;'}</${t}>`;
      } else if (c.localName === 'tbl') {
        o += '<table>';
        for (const r of kids(c, 'tr')) {
          o += '<tr>';
          for (const q of kids(r, 'tc')) {
            const tp = one(q, 'tcPr'),
              sp = at(one(tp, 'gridSpan'), 'val'),
              sh = at(one(tp, 'shd'), 'fill');
            o += `<td${sp ? ` colspan="${+sp}"` : ''}${/^[\da-f]{6}$/i.test(sh || '') ? ` style="background:#${sh}"` : ''}>${await block(q)}</td>`;
          }
          o += '</tr>';
        }
        o += '</table>';
      } else if (c.localName === 'sdt') o += await block(one(c, 'sdtContent'));
    }
    return o;
  };
  const sz = all(d, 'pgSz')[0],
    mg = all(d, 'pgMar')[0];
  return {
    body: await block(all(d, 'body')[0]),
    page: sz ? `${at(sz, 'w') / 20}pt ${at(sz, 'h') / 20}pt` : 'A4',
    margin: mg
      ? ['top', 'right', 'bottom', 'left'].map((k) => Math.max(0, at(mg, k)) / 20 + 'pt').join(' ')
      : '2cm',
  };
}
async function fromXlsx(z) {
  const wb = await z.xml('xl/workbook.xml'),
    rel = await relmap(z, 'xl/_rels/workbook.xml.rels'),
    ss = all(await z.xml('xl/sharedStrings.xml'), 'si').map((s) =>
      all(s, 't')
        .map((t) => t.textContent)
        .join(''),
    ),
    st = await z.xml('xl/styles.xml');
  if (!wb) throw new Error('Este arquivo não é um Excel válido');
  const fm = Object.fromEntries(all(st, 'numFmt').map((n) => [at(n, 'numFmtId'), at(n, 'formatCode')])),
    fonts = kids(all(st, 'fonts')[0]),
    fills = kids(all(st, 'fills')[0]),
    xf = kids(all(st, 'cellXfs')[0]).map((x) => {
      const id = at(x, 'numFmtId'),
        code = fm[id] || '',
        fl = at(all(fills[at(x, 'fillId')], 'fgColor')[0], 'rgb');
      return {
        date: (id >= 14 && id <= 22) || /[dy]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]/g, '')),
        pct: id === '9' || id === '10' || /%/.test(code),
        dec: id === '2' || id === '4' || /0\.0/.test(code) ? /0\.(0+)/.exec(code)?.[1].length || 2 : null,
        money: /R\$|"\$"/.test(code),
        b: !!one(fonts[at(x, 'fontId')], 'b'),
        bg: /^FF[\dA-F]{6}$/i.test(fl || '') ? fl.slice(2) : '',
      };
    });
  let o = '';
  for (const s of all(wb, 'sheet')) {
    const x = await z.xml('xl/' + (rel[at(s, 'id')] || '').replace(/^\/?xl\//, ''));
    if (!x) continue;
    const span = {},
      skip = new Set(),
      cr = (r) => {
        const m = /([A-Z]+)(\d+)/.exec(r);
        return [[...m[1]].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1, +m[2]];
      };
    all(x, 'mergeCell').forEach((m) => {
      const [a, b] = at(m, 'ref').split(':').map(cr);
      span[a] = [b[0] - a[0] + 1, b[1] - a[1] + 1];
      for (let i = a[0]; i <= b[0]; i++)
        for (let j = a[1]; j <= b[1]; j++) if (i !== a[0] || j !== a[1]) skip.add(`${i},${j}`);
    });
    o += `<h2>${esc(at(s, 'name'))}</h2><table class="xl">`;
    let last = 0;
    for (const r of all(x, 'row')) {
      const y = +(at(r, 'r') || last + 1);
      if (y - last < 30) while (++last < y) o += '<tr><td>&nbsp;</td></tr>';
      last = y;
      o += '<tr>';
      let cx = 0;
      for (const c of kids(r, 'c')) {
        const [q] = cr(at(c, 'r') || 'A1');
        while (cx < q) {
          if (!skip.has(`${cx},${y}`)) o += '<td></td>';
          cx++;
        }
        cx++;
        if (skip.has(`${q},${y}`)) continue;
        const v = one(c, 'v')?.textContent ?? '',
          t = at(c, 't'),
          f = xf[at(c, 's')] || {};
        let w = v,
          n = false;
        if (t === 's') w = ss[v] ?? '';
        else if (t === 'inlineStr')
          w = all(c, 't')
            .map((k) => k.textContent)
            .join('');
        else if (t === 'b') w = v === '1' ? 'VERDADEIRO' : 'FALSO';
        else if (v !== '' && !isNaN(v)) {
          n = true;
          w = f.date
            ? new Date(Math.round((v - 25569) * 864e5)).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
            : f.pct
              ? (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%'
              : (f.money ? 'R$ ' : '') +
                (+v).toLocaleString(
                  'pt-BR',
                  f.dec != null
                    ? { minimumFractionDigits: f.dec, maximumFractionDigits: f.dec }
                    : { maximumFractionDigits: 6 },
                );
        }
        const m = span[[q, y]];
        o += `<td${m ? ` colspan="${m[0]}" rowspan="${m[1]}"` : ''} style="${n ? 'text-align:right;' : ''}${f.b ? 'font-weight:700;' : ''}${f.bg ? `background:#${f.bg}` : ''}">${esc(w)}</td>`;
      }
      o += '</tr>';
    }
    o += '</table>';
  }
  return { body: o, page: 'A4 landscape', margin: '1.2cm' };
}
async function fromPptx(z) {
  const p = await z.xml('ppt/presentation.xml'),
    rel = await relmap(z, 'ppt/_rels/presentation.xml.rels'),
    sz = all(p, 'sldSz')[0];
  if (!p) throw new Error('Este arquivo não é um PowerPoint válido');
  const W = at(sz, 'cx') / E,
    H = at(sz, 'cy') / E;
  let o = '';
  for (const s of all(p, 'sldId')) {
    const path =
        'ppt/' +
        rel[
          at(
            [...s.attributes].find((a) => a.prefix === 'r')
              ? { attributes: [...s.attributes].filter((a) => a.prefix === 'r') }
              : s,
            'id',
          )
        ],
      x = await z.xml(path);
    if (!x) continue;
    const base = path.replace('slides/', 'slides/_rels/') + '.rels',
      r2 = await relmap(z, base),
      lay = Object.values(r2).find((t) => /slideLayout/.test(t)),
      lx = lay && (await z.xml('ppt/' + lay.replace('../', '')));
    const box = (n) => {
        const f = all(n, 'xfrm')[0],
          a = one(f, 'off'),
          b = one(f, 'ext');
        return a && b ? [at(a, 'x') / E, at(a, 'y') / E, at(b, 'cx') / E, at(b, 'cy') / E] : null;
      },
      bg = at(all(all(x, 'bg')[0], 'srgbClr')[0], 'val');
    o += `<section class="sl" style="width:${W}pt;height:${H}pt${/^[\da-f]{6}$/i.test(bg || '') ? `;background:#${bg}` : ''}">`;
    for (const n of [...all(x, 'sp'), ...all(x, 'pic'), ...all(x, 'graphicFrame')]) {
      const ph = all(n, 'ph')[0],
        b = box(n) ||
          (ph &&
            box(
              all(lx, 'sp').find((q) => {
                const h = all(q, 'ph')[0];
                return (
                  h && ((at(h, 'idx') && at(h, 'idx') === at(ph, 'idx')) || at(h, 'type') === at(ph, 'type'))
                );
              }),
            )) || [W * 0.08, H * 0.1, W * 0.84, H * 0.3],
        pos = `left:${b[0]}pt;top:${b[1]}pt;width:${b[2]}pt;min-height:${b[3]}pt`;
      if (n.localName === 'pic') {
        const t = r2[at(all(n, 'blip')[0], 'embed')],
          src = t && (await img(z, 'ppt/' + t.replace('../', '')));
        if (src) o += `<img src="${src}" style="${pos};height:${b[3]}pt">`;
        continue;
      }
      if (n.localName === 'graphicFrame') {
        o += `<table style="${pos}">${all(n, 'tr')
          .map(
            (r) =>
              `<tr>${kids(r, 'tc')
                .map(
                  (c) =>
                    `<td>${esc(
                      all(c, 't')
                        .map((t) => t.textContent)
                        .join(' '),
                    )}</td>`,
                )
                .join('')}</tr>`,
          )
          .join('')}</table>`;
        continue;
      }
      const title = /title/i.test(at(ph, 'type') || ''),
        fill = at(all(one(one(n, 'spPr'), 'solidFill'), 'srgbClr')[0], 'val');
      o += `<div style="${pos}${/^[\da-f]{6}$/i.test(fill || '') ? `;background:#${fill}` : ''}">${all(n, 'p')
        .map((q) => {
          const pp = one(q, 'pPr');
          return `<p style="text-align:${{ ctr: 'center', r: 'right', just: 'justify' }[at(pp, 'algn')] || 'left'};margin-left:${(at(pp, 'lvl') || 0) * 18}pt">${
            kids(q)
              .map((r) => {
                if (r.localName === 'br') return '<br>';
                if (!['r', 'fld'].includes(r.localName)) return '';
                const k = one(r, 'rPr'),
                  c = at(one(one(k, 'solidFill'), 'srgbClr'), 'val');
                return `<span style="font-size:${(at(k, 'sz') || (title ? 3600 : 1800)) / 100}pt;${at(k, 'b') === '1' ? 'font-weight:700;' : ''}${at(k, 'i') === '1' ? 'font-style:italic;' : ''}${/^[\da-f]{6}$/i.test(c || '') ? `color:#${c}` : ''}">${esc(one(r, 't')?.textContent || '')}</span>`;
              })
              .join('') || '&nbsp;'
          }</p>`;
        })
        .join('')}</div>`;
    }
    o += '</section>';
  }
  return { body: o, page: `${W}pt ${H}pt`, margin: '0' };
}
function fromRtf(s) {
  const cp = new TextDecoder('windows-1252'),
    st = [{ b: 0, i: 0, u: 0, skip: 0, uc: 1 }];
  let o = '<p>',
    i = 0,
    eat = 0;
  const put = (t) => {
    const c = st.at(-1);
    if (c.skip) return;
    if (eat) {
      eat--;
      return;
    }
    const w = `${c.b ? '<b>' : ''}${c.i ? '<i>' : ''}${c.u ? '<u>' : ''}`;
    o += w + esc(t) + `${c.u ? '</u>' : ''}${c.i ? '</i>' : ''}${c.b ? '</b>' : ''}`;
  };
  while (i < s.length) {
    const c = s[i],
      top = st.at(-1);
    if (c === '{') {
      st.push({ ...top });
      i++;
      if (s.startsWith('\\*', i)) st.at(-1).skip = 1;
    } else if (c === '}') {
      if (st.length > 1) st.pop();
      i++;
    } else if (c === '\\') {
      const h = /^\\'([\da-f]{2})/i.exec(s.substr(i, 4));
      if (h) {
        put(cp.decode(new Uint8Array([parseInt(h[1], 16)])));
        i += 4;
        continue;
      }
      const m = /^\\([a-z]+)(-?\d+)? ?/i.exec(s.substr(i, 40));
      if (!m) {
        if ('\\{}'.includes(s[i + 1])) put(s[i + 1]);
        else if (s[i + 1] === '~') put('\u00a0');
        i += 2;
        continue;
      }
      i += m[0].length;
      const v = m[2] === undefined ? 1 : +m[2];
      switch (m[1]) {
        case 'fonttbl':
        case 'colortbl':
        case 'stylesheet':
        case 'info':
        case 'pict':
        case 'header':
        case 'footer':
        case 'generator':
          top.skip = 1;
          break;
        case 'par':
          if (!top.skip) o += '</p><p>';
          break;
        case 'line':
          if (!top.skip) o += '<br>';
          break;
        case 'page':
          if (!top.skip) o += '</p><p class="pb">';
          break;
        case 'tab':
        case 'cell':
          put('\t');
          break;
        case 'row':
          if (!top.skip) o += '</p><p>';
          break;
        case 'b':
          top.b = v;
          break;
        case 'i':
          top.i = v;
          break;
        case 'ul':
          top.u = v;
          break;
        case 'ulnone':
          top.u = 0;
          break;
        case 'plain':
          top.b = top.i = top.u = 0;
          break;
        case 'uc':
          top.uc = v;
          break;
        case 'u':
          put(String.fromCharCode(v < 0 ? v + 65536 : v));
          if (!top.skip) eat = top.uc;
          break;
        case 'emdash':
          put('—');
          break;
        case 'endash':
          put('–');
          break;
        case 'bullet':
          put('•');
          break;
      }
    } else if (c === '\r' || c === '\n') i++;
    else {
      let j = i;
      while (j < s.length && !'\\{}\r\n'.includes(s[j])) j++;
      let t = s.slice(i, j);
      if (eat) {
        t = t.slice(eat);
        eat = 0;
      }
      if (t) put(t);
      i = j;
    }
  }
  return o + '</p>';
}
export function mdToHtml(s) {
  const il = (t) =>
      esc(t)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g, '<img alt="$1" src="$2">')
        .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>')
        .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
        .replace(/(^|\W)[*_](.+?)[*_](?=\W|$)/g, '$1<i>$2</i>')
        .replace(/~~(.+?)~~/g, '<s>$1</s>'),
    L = s.replace(/\r/g, '').split('\n');
  let o = '',
    i = 0;
  while (i < L.length) {
    const l = L[i];
    let m;
    if (/^```/.test(l)) {
      const b = [];
      while (++i < L.length && !/^```/.test(L[i])) b.push(L[i]);
      i++;
      o += `<pre>${esc(b.join('\n'))}</pre>`;
    } else if ((m = /^(#{1,6})\s+(.*)/.exec(l))) {
      o += `<h${m[1].length}>${il(m[2])}</h${m[1].length}>`;
      i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) {
      o += '<hr>';
      i++;
    } else if (/^\s*\|.*\|/.test(l) && /^\s*\|?[\s:|-]+\|?\s*$/.test(L[i + 1] || '')) {
      const r = [];
      while (/^\s*\|/.test(L[i] || '')) r.push(L[i++]);
      o += `<table>${r
        .filter((_, k) => k !== 1)
        .map(
          (x, k) =>
            `<tr>${x
              .trim()
              .replace(/^\||\|$/g, '')
              .split('|')
              .map((c) => (k ? `<td>${il(c.trim())}</td>` : `<th>${il(c.trim())}</th>`))
              .join('')}</tr>`,
        )
        .join('')}</table>`;
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const t = /^\s*\d/.test(l) ? 'ol' : 'ul';
      o += `<${t}>`;
      while (/^\s*([-*+]|\d+[.)])\s+/.test(L[i] || ''))
        o += `<li>${il(L[i++].replace(/^\s*([-*+]|\d+[.)])\s+/, ''))}</li>`;
      o += `</${t}>`;
    } else if (/^>/.test(l)) {
      const b = [];
      while (/^>/.test(L[i] || '')) b.push(L[i++].replace(/^>\s?/, ''));
      o += `<blockquote>${mdToHtml(b.join('\n'))}</blockquote>`;
    } else if (!l.trim()) i++;
    else {
      const b = [];
      while (i < L.length && L[i].trim() && !/^(#{1,6}\s|```|>|\s*[-*+]\s)/.test(L[i])) b.push(L[i++]);
      if (!b.length) b.push(L[i++]);
      o += `<p>${il(b.join(' '))}</p>`;
    }
  }
  return o;
}
export async function toHtml(file) {
  const e = file.name.split('.').pop().toLowerCase(),
    base = { page: 'A4', margin: '2cm' };
  let r;
  if (['doc', 'xls', 'ppt'].includes(e))
    throw new Error(`Formato antigo. Salve como .${e}x e tente de novo.`);
  if (e === 'docx') r = await fromDocx(await unzip(file));
  else if (e === 'xlsx' || e === 'xlsm') r = await fromXlsx(await unzip(file));
  else if (e === 'pptx') r = await fromPptx(await unzip(file));
  else {
    const b = new Uint8Array(await file.arrayBuffer());
    let t = new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(b);
    if (t.includes('\ufffd')) t = new TextDecoder('windows-1252').decode(b);
    if (e === 'html' || e === 'htm') return { whole: t };
    if (e === 'csv') {
      const s = (t.split('\n')[0].match(/;/g) || []).length ? ';' : ',',
        rows = t
          .trim()
          .split(/\r?\n/)
          .map((l) =>
            [...l.matchAll(new RegExp(`(?:^|${s})(?:"((?:[^"]|"")*)"|([^${s}]*))`, 'g'))].map((m) =>
              (m[1] ?? m[2] ?? '').replace(/""/g, '"'),
            ),
          );
      r = {
        body: `<table>${rows.map((x) => `<tr>${x.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`,
      };
    } else r = { body: e === 'rtf' ? fromRtf(t) : e === 'md' ? mdToHtml(t) : `<pre>${esc(t)}</pre>` };
  }
  r = { ...base, ...r };
  return {
    whole: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>@page{size:${r.page};margin:${r.margin}}*{box-sizing:border-box}body{margin:0;font:11pt/1.35 Calibri,"Segoe UI",sans-serif;-webkit-print-color-adjust:exact}p{margin:0 0 6pt}h1,h2,h3,h4{margin:12pt 0 6pt;line-height:1.2;break-after:avoid}h1{font-size:18pt}h2{font-size:14pt}h3{font-size:12pt}img{max-width:100%}table{border-collapse:collapse;margin:6pt 0;max-width:100%}td,th{border:.5pt solid #999;padding:2pt 5pt;vertical-align:top}td p{margin:0}tr,img{break-inside:avoid}.xl{font-size:9pt}pre{white-space:pre-wrap;font:10pt/1.45 Consolas,monospace}.mk{display:inline-block;min-width:16pt}.pb{display:block;break-after:page}blockquote{margin:6pt 0;padding-left:10pt;border-left:2pt solid #bbb}.sl{position:relative;overflow:hidden;break-after:page}.sl>*{position:absolute;margin:0}.sl p{margin:0}</style></head><body>${r.body}</body></html>`,
  };
}
