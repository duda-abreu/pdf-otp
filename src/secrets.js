const digits = (s) => s.replace(/\D/g, ''),
  tight = (s) => s.replace(/\s/g, '');
const cpf = (s) => {
  const d = digits(s);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  return [9, 10].every((n) => {
    let t = 0;
    for (let i = 0; i < n; i++) t += d[i] * (n + 1 - i);
    return ((t * 10) % 11) % 10 === +d[n];
  });
};
const cnpj = (s) => {
  const d = s.replace(/[^\da-z]/gi, '').toUpperCase();
  if (!/^[\dA-Z]{12}\d\d$/.test(d) || /^(.)\1+$/.test(d)) return false;
  return [12, 13].every((n) => {
    let t = 0;
    for (let i = 0; i < n; i++) t += (d.charCodeAt(i) - 48) * (((n - 1 - i) % 8) + 2);
    return (t % 11 < 2 ? 0 : 11 - (t % 11)) === +d[n];
  });
};
const luhn = (s) => {
  const d = digits(s);
  let t = 0;
  for (let i = 0; i < d.length; i++) {
    const v = d[d.length - 1 - i] * (i % 2 ? 2 : 1);
    t += v > 9 ? v - 9 : v;
  }
  return !/^(\d)\1+$/.test(d) && t % 10 === 0;
};
const DDD = new Set(
  '11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(
    ' ',
  ),
);
const phone = (s) => {
  let d = digits(s);
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  d = d.replace(/^0/, '');
  if (!DDD.has(d.slice(0, 2))) return false;
  if (d.length === 11) return d[2] === '9' && (/\D/.test(s.trim()) || !cpf(d));
  return d.length === 10 && /[2-9]/.test(d[2]) && /\D/.test(s.trim());
};

export const KINDS = {
  CPF: [
    [
      /(?<!\d)\d{3}[. ]{0,3}\d{3}[. ]{0,3}\d{3}(?:\s?[-./]\s*| )?\d{2}(?!\d)/g,
      (s) => /^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(tight(s)) || cpf(s),
    ],
  ],
  CNPJ: [
    [
      /(?<![\da-z])[\da-z]{2}[. ]{0,3}[\da-z]{3}[. ]{0,3}[\da-z]{3}\s?[/ ]?\s*[\da-z]{4}(?:\s?-\s*| )?\d{2}(?![\da-z])/g,
      (s) => /^[\da-z]{2}\.[\da-z]{3}\.[\da-z]{3}\/[\da-z]{4}-\d{2}$/.test(tight(s)) || cnpj(s),
    ],
  ],
  RG: [
    [/(?<![\d.])\d{1,2} ?\. ?\d{3} ?\. ?\d{3}\s?-\s*[\dx](?![\da-z])/g],
    [/(?<=\brg\b[ :nº°.o]{0,6})\d[\d.]{4,11}(?:-?[\dx])(?![\da-z])/g],
  ],
  'E-mail': [[/[^\s@<>()[\],;:"']+@[a-z\d-]+(?:\.[a-z\d-]+)+/g]],
  Telefone: [
    [
      /(?<![\d.,/-])(?:\+?55[ .-]*)?(?:\( ?0?\d{2} ?\)|0?\d{2})[ .-]*(?:9[ .]?)?\d{4}[ .]?(?:-\s*)?\d{4}(?!\d|[.,/-]\d)/g,
      phone,
    ],
    [/(?<![\d.,/-])9 ?\d{4}[ .-]\s?\d{4}(?!\d|[.,/-]\d)/g],
    [/(?<![\d.,/-])[2-5]\d{3}-\d{4}(?!\d|[.,/-]\d)/g, (s) => !/^20\d\d-20\d\d$/.test(s)],
    [/(?<![\d.,/-])0[38]00[ -]?\d{3}[ -]?\d{4}(?!\d)/g],
    [/(?<![\w+])\+\d{1,3}[ .-]?\(?\d[\d ().-]{6,14}\d(?!\d)/g],
  ],
  Cartão: [
    [
      /(?<![\d.,-])(?:\d{4}[ .-]{0,3}){3}\d{1,7}(?!\d|[.,-]\d)/g,
      (s) => /^[3-6]\d{3}([ .-])\d{4}\1\d{4}\1\d{4}$/.test(s) || luhn(s),
    ],
    [/(?<![\d.,-])3[47]\d{2}[ -]?\d{6}[ -]?\d{5}(?!\d)/g, luhn],
  ],
  CEP: [[/(?<![\d.,/-])\d{2}\.?\d{3}-\d{3}(?!\d|[-.]\d)/g]],
};

const ACC = '[\\u0300-\\u036f\\u00b4`\\u02dc\\u02c6\\u00a8\\u00b8~^]*';
const esc = (c) => c.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
export function plain(s) {
  let o = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (/[\u00a0\u2000-\u200a\u202f\t]/.test(c)) o += ' ';
    else if (/[\u2010-\u2015\u2212\u00ad]/.test(c)) o += '-';
    else o += /[\ud800-\udfff]/.test(c) ? c : (c.normalize('NFD')[0].toLowerCase()[0] ?? c);
  }
  return o;
}
export function wordRule(w) {
  const t = plain(w.trim());
  if (/^[\d\s.\-/()]+$/.test(t) && digits(t).length >= 5)
    return new RegExp(`(?<!\\d)${[...digits(t)].join('[\\s.\\-/()]*')}(?!\\d)`, 'gu');
  const body = t
    .split(/\s+/)
    .map((p) => [...p].map(esc).join(ACC))
    .join(ACC + '\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${ACC}${body}${ACC}(?![\\p{L}\\p{N}])`, 'gu');
}
const SMALL = new Set(['da', 'de', 'do', 'das', 'dos', 'e', 'di', 'du', 'del', 'la']);
export function rules(o) {
  const words = [
    ...new Set(
      String(o.w || '')
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  if (o.parts)
    for (const w of [...words])
      if (/\s/.test(w) && /\p{L}/u.test(w))
        for (const p of w.split(/\s+/))
          if (p.length > 2 && !SMALL.has(plain(p)) && !words.includes(p)) words.push(p);
  return [
    ...words.map((w) => ['Palavra', wordRule(w)]),
    ...Object.entries(KINDS).flatMap(([k, l]) => (o[k] ? l.map(([re, ok]) => [k, re, ok]) : [])),
  ];
}
export function find(text, list) {
  const s = plain(text),
    out = [];
  for (const [kind, re, ok] of list)
    for (const m of s.matchAll(re)) {
      if (!m[0].trim() || (ok && !ok(m[0]))) continue;
      const a = m.index,
        b = a + m[0].length;
      if (out.some((x) => x.a <= a && x.b >= b)) continue;
      for (let i = out.length - 1; i >= 0; i--) if (a <= out[i].a && b >= out[i].b) out.splice(i, 1);
      out.push({ kind, a, b, text: text.slice(a, b).replace(/\s+/g, ' ') });
    }
  return out.sort((x, y) => x.a - y.a);
}
export const same = (s) => plain(s).replace(/[^\p{L}\p{N}@]/gu, '');
