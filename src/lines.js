const mul = (a, b) => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

function columns(data, W, H, top, bottom) {
  const ink = new Uint8Array(W);
  for (let y = Math.max(0, Math.round(top)); y < Math.min(H, bottom); y++)
    for (let x = 0, i = y * W * 4; x < W; x++, i += 4)
      if (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 < 190) ink[x] = 1;
  return ink;
}

function gap(ink, from, to, mid) {
  let best = null,
    start = -1;
  for (let x = Math.max(0, Math.floor(from)); x <= Math.min(ink.length, Math.ceil(to)); x++) {
    const blank = x < to && !ink[x];
    if (blank && start < 0) start = x;
    if (!blank && start >= 0) {
      const score = x - start - Math.abs((x + start) / 2 - mid) * 0.35;
      if (!best || score > best.score) best = { a: start, b: x, score };
      start = -1;
    }
  }
  return best;
}

function fit(line, ink) {
  const words = [];
  for (const c of line.chars) (words[c.word] ||= []).push(c);
  const edge = words.map((w) => [w[0].a, w.at(-1).b]);
  for (let i = 1; i < words.length; i++) {
    const mid = (edge[i - 1][1] + edge[i][0]) / 2,
      g = gap(ink, mid - line.h * 0.6, mid + line.h * 0.6, mid);
    if (g && g.b - g.a > line.h * 0.08) {
      edge[i - 1][1] = g.a;
      edge[i][0] = g.b;
    }
  }
  words.forEach((w, i) => {
    const a = w[0].a,
      k = (edge[i][1] - edge[i][0]) / (w.at(-1).b - a || 1);
    if (k < 0.3) return;
    for (const c of w) {
      c.a = edge[i][0] + (c.a - a) * k;
      c.b = edge[i][0] + (c.b - a) * k;
    }
  });
}

const FRAMES = {
  0: (W, H) => [[1, 0, 0, 1, 0, 0], W, H],
  90: (W, H) => [[0, -1, 1, 0, 0, W], H, W],
  180: (W, H) => [[-1, 0, 0, -1, W, H], W, H],
  270: (W, H) => [[0, 1, -1, 0, H, 0], H, W],
};
const put = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const inverse = ([a, b, c, d, e, f]) => {
  const k = a * d - b * c;
  return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k];
};
const side = (m) => {
  const deg = (Math.atan2(m[1], m[0]) * 180) / Math.PI,
    near = Math.round(deg / 90) * 90;
  return Math.abs(deg - near) < 3 ? (near + 360) % 360 : null;
};

export function readLines(text, vp, canvas) {
  const groups = {};
  for (const it of text.items) {
    const r = side(mul(vp.transform, it.transform));
    if (r !== null) (groups[r] ||= []).push(it);
  }
  return Object.entries(groups).flatMap(([r, items]) => {
    if (!items.some((i) => i.str.trim())) return [];
    const [m, W, H] = FRAMES[r](canvas.width, canvas.height),
      back = inverse(m),
      lines = straight(items, text.styles, mul(m, vp.transform), vp.scale, canvas, m, W, H);
    for (const l of lines) {
      l.to = (x, y) => put(m, x, y);
      l.from = (x, y) => put(back, x, y);
    }
    return lines;
  });
}

function straight(items, styles, base, scale, canvas, turn, W, H) {
  let g = canvas.getContext('2d');
  if (turn[0] !== 1) {
    g = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d');
    g.setTransform(...turn);
    g.drawImage(canvas, 0, 0);
  }
  const { data } = g.getImageData(0, 0, W, H),
    ruler = document.createElement('canvas').getContext('2d'),
    lines = [];
  let line = null,
    word = 0,
    open = false;
  for (const it of items) {
    if (!it.str) continue;
    const m = mul(base, it.transform),
      h = Math.hypot(m[2], m[3]),
      w = it.width * scale;
    if (!it.str.trim()) {
      open = false;
      continue;
    }
    if (!h || m[0] <= 0 || Math.abs(m[1]) > Math.abs(m[0]) * 0.05) continue;
    const [x, y] = [m[4], m[5]],
      big = Math.max(h, line?.h || 0);
    if (!line || Math.abs(y - line.y) > big * 0.45 || x < line.end - big * 0.6 || x - line.end > big * 2.5) {
      line = { y, h, end: x, chars: [] };
      lines.push(line);
      word = 0;
      open = false;
    } else if (x - line.end > h * 0.15) open = false;
    if (h > line.h) Object.assign(line, { h, y });
    ruler.font = `${h}px ${styles[it.fontName]?.fontFamily || 'serif'}`;
    const all = [...it.str],
      full = ruler.measureText(it.str).width || 1;
    let sofar = '';
    for (const ch of all) {
      const a = x + (ruler.measureText(sofar).width / full) * w;
      sofar += ch;
      if (!ch.trim()) {
        open = false;
        continue;
      }
      if (!open && line.chars.length) word++;
      open = true;
      line.chars.push({ ch, a, b: x + (ruler.measureText(sofar).width / full) * w, word });
    }
    line.end = x + w;
  }
  for (const l of lines) {
    l.top = l.y - l.h * 0.8;
    l.bottom = l.y + l.h * 0.25;
    fit(l, columns(data, W, H, l.y - l.h * 0.7, l.y + l.h * 0.2));
  }
  return lines;
}

export function caret(lines, x, y, reach = Infinity) {
  let best = null,
    far = reach;
  lines.forEach((l, i) => {
    if (!l.chars.length) return;
    const [u, v] = l.to(x, y),
      dy = Math.max(l.top - v, v - l.bottom, 0),
      dx = Math.max(l.chars[0].a - u, u - l.chars.at(-1).b, 0),
      d = dy + dx * 0.15;
    if (d < far) {
      far = d;
      best = i;
    }
  });
  if (best === null) return null;
  const { chars } = lines[best],
    [u] = lines[best].to(x, y);
  let at = chars.findIndex((c) => u < (c.a + c.b) / 2);
  if (at < 0) at = chars.length;
  const on = chars.findIndex((c) => u <= c.b);
  return { line: best, at, word: chars[on < 0 ? chars.length - 1 : on].word };
}

export function boxes(lines, p, q) {
  if (q.line < p.line || (q.line === p.line && q.at < p.at)) [p, q] = [q, p];
  const out = [];
  for (let i = p.line; i <= q.line; i++) {
    const l = lines[i],
      from = i === p.line ? p.at : 0,
      to = i === q.line ? q.at : l.chars.length;
    if (to > from)
      out.push({ a: l.chars[from].a, b: l.chars[to - 1].b, top: l.top, bottom: l.bottom, from: l.from });
  }
  return out;
}

export function wordAt(lines, p) {
  const { chars } = lines[p.line],
    from = chars.findIndex((c) => c.word === p.word);
  let to = from;
  while (chars[to]?.word === p.word) to++;
  return boxes(lines, { line: p.line, at: from }, { line: p.line, at: to });
}
