import { Sfnt } from './sfnt.js';
const FILES = {
  Arial: 'arial,arialbd,ariali,arialbi',
  'Times New Roman': 'times,timesbd,timesi,timesbi',
  'Courier New': 'cour,courbd,couri,courbi',
  Calibri: 'calibri,calibrib,calibrii,calibriz',
  Georgia: 'georgia,georgiab,georgiai,georgiaz',
  Verdana: 'verdana,verdanab,verdanai,verdanaz',
  'Segoe UI': 'segoeui,segoeuib,segoeuii,segoeuiz',
  'Trebuchet MS': 'trebuc,trebucbd,trebucit,trebucbi',
  Consolas: 'consola,consolab,consolai,consolaz',
  Cambria: 'cambria.ttc,cambriab,cambriai,cambriaz',
  Tahoma: 'tahoma,tahomabd,tahoma,tahomabd',
  Garamond: 'GARA,GARABD,GARAIT,GARABD',
  'Comic Sans MS': 'comic,comicbd,comici,comicz',
  Candara: 'candara,candarab,candarai,candaraz',
  Constantia: 'constan,constanb,constani,constanz',
  Corbel: 'corbel,corbelb,corbeli,corbelz',
  'Palatino Linotype': 'pala,palab,palai,palabi',
};
const ALIAS = {
  liberationsans: 'Arial',
  arimo: 'Arial',
  helveticaneue: 'Arial',
  helvetica: 'Arial',
  nimbussans: 'Arial',
  liberationserif: 'Times New Roman',
  tinos: 'Times New Roman',
  nimbusroman: 'Times New Roman',
  cmr: 'Times New Roman',
  carlito: 'Calibri',
  caladea: 'Cambria',
  liberationmono: 'Courier New',
  cousine: 'Courier New',
  palatino: 'Palatino Linotype',
};
const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
let list = null;
const cache = new Map();
async function local() {
  if (list) return list;
  if (!window.queryLocalFonts) return (list = []);
  try {
    list = await queryLocalFonts();
    return list;
  } catch {
    return [];
  }
}
export async function families() {
  const l = await local();
  return [...new Set([...(l.length ? l.map((f) => f.family) : Object.keys(FILES))])].sort((a, b) =>
    a.localeCompare(b),
  );
}
const isB = (s) => /bold|black|heavy|negrito/i.test(s),
  isI = (s) => /ital|obli|itálico/i.test(s);
async function load(key, get, ps, meta) {
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const buf = await get();
    const sf = new Sfnt(buf, ps);
    if (!sf.cmap.size) throw 0;
    const css = 'sys' + cache.size,
      face = new FontFace(css, sf.u8.buffer);
    try {
      await face.load();
      document.fonts.add(face);
      meta.css = `"${css}"`;
    } catch {
      meta.css = `"${meta.family}"`;
    }
    return { sf, meta };
  })().catch(() => null);
  cache.set(key, p);
  return p;
}
export async function find({ name, family, bold, italic, serif, mono }, exact) {
  const l = await local(),
    want = norm(name),
    tries = [family, ALIAS[norm(family)]];
  if (!exact) tries.push(mono ? 'Courier New' : serif ? 'Times New Roman' : 'Arial');
  const byPs = l.find((f) => norm(f.postscriptName) === want);
  if (byPs) {
    const r = await load(
      byPs.postscriptName,
      () => byPs.blob().then((b) => b.arrayBuffer()),
      byPs.postscriptName,
      { name: byPs.postscriptName, family: byPs.family, bold: isB(byPs.style), italic: isI(byPs.style) },
    );
    if (r) return { ...r, same: true };
  }
  for (const [i, fam] of tries.entries()) {
    if (!fam) continue;
    const c = l.filter((f) => norm(f.family) === norm(fam));
    const hit =
      c.find(
        (f) =>
          isB(f.style) === !!bold &&
          isI(f.style) === !!italic &&
          !/light|thin|narrow|cond|semi/i.test(f.style),
      ) ||
      c.find((f) => isB(f.style) === !!bold && isI(f.style) === !!italic) ||
      (i && c[0]);
    if (hit) {
      const r = await load(
        hit.postscriptName,
        () => hit.blob().then((b) => b.arrayBuffer()),
        hit.postscriptName,
        { name: hit.postscriptName, family: hit.family, bold: !!bold, italic: !!italic },
      );
      if (r) return { ...r, same: i < 2 };
    }
    const k = Object.keys(FILES).find((x) => norm(x) === norm(fam));
    if (k) {
      const fn = FILES[k].split(',')[(bold ? 1 : 0) + (italic ? 2 : 0)],
        url = 'file:///C:/Windows/Fonts/' + (fn.includes('.') ? fn : fn + '.ttf');
      const r = await load(url, () => fetch(url).then((x) => x.arrayBuffer()), null, {
        name: norm(k) + (bold ? '-Bold' : '') + (italic ? '-Italic' : ''),
        family: k,
        bold: !!bold,
        italic: !!italic,
      });
      if (r) return { ...r, same: i < 2 };
    }
  }
  return null;
}
