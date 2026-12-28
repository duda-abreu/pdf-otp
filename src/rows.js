export async function pageRows(pdf, n) {
  const p = await pdf.getPage(n),
    vp = p.getViewport({ scale: 1 }),
    text = await p.getTextContent(),
    out = [];
  let r = null;
  for (const i of text.items) {
    if (!i.str) continue;
    const [a, b, c, d, e, f] = i.transform,
      [x, y] = vp.convertToViewportPoint(e, f),
      h = Math.hypot(c, d) || Math.hypot(a, b),
      w = i.width;
    if (!i.str.trim()) {
      if (r) r.text += ' ';
      continue;
    }
    const big = Math.max(h, r?.h || 0);
    if (!r || Math.abs(y - r.y) > big * 0.5 || x < r.x1 - big || x - r.x1 > big * 4) {
      r = { n, x, y, h, x1: x, text: '' };
      out.push(r);
    } else if (x - r.x1 > h * 0.18 && !/\s$/.test(r.text)) r.text += ' ';
    r.text += i.str;
    r.x1 = Math.max(r.x1, x + w);
    r.h = Math.max(r.h, h);
  }
  return { n, w: vp.width, h: vp.height, rows: out };
}
export async function outlinePages(pdf) {
  const out = [],
    walk = async (items, d) => {
      for (const o of items || []) {
        try {
          const to = typeof o.dest === 'string' ? await pdf.getDestination(o.dest) : o.dest;
          if (to) {
            const n = (typeof to[0] === 'object' ? await pdf.getPageIndex(to[0]) : to[0]) + 1;
            out.push({ n, y: typeof to[3] === 'number' ? to[3] : Infinity, title: o.title.trim(), d });
          }
        } catch {}
        await walk(o.items, d + 1);
      }
    };
  await walk(await pdf.getOutline().catch(() => null), 0);
  return out.sort((a, b) => a.n - b.n || b.y - a.y);
}
