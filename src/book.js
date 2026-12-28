import * as L from '../vendor/pdf-lib.js';
import { h, icon, store, toast, $ } from './util.js';
import { f, rgb } from './engine.js';
import { pdfjs, openPdf } from './pdfjs.js';
import { readLines, caret, boxes, wordAt } from './lines.js';

const LIGHTS = {
  dia: { n: 'Dia', pos: [-1.5, 2, 1.9], col: [1, 0.97, 0.92], am: [0.5, 0.5, 0.52], i: 3.4, k: 1 },
  abajur: {
    n: 'Abajur',
    pos: [1.05, 1.15, 0.95],
    col: [1, 0.86, 0.7],
    am: [0.36, 0.31, 0.32],
    i: 1.75,
    k: 0,
  },
  vela: { n: 'Vela', pos: [-1.05, 1.1, 0.5], col: [1, 0.62, 0.28], am: [0.2, 0.15, 0.16], i: 2, k: 2 },
  fogueira: {
    n: 'Fogueira',
    pos: [0.3, -0.9, 0.75],
    col: [1, 0.48, 0.2],
    am: [0.23, 0.16, 0.17],
    i: 2.3,
    k: 3,
  },
  luar: { n: 'Luar', pos: [1.6, 2.1, 1.9], col: [0.62, 0.74, 1], am: [0.23, 0.27, 0.38], i: 2.6, k: 1 },
  chuva: { n: 'Chuva', pos: [-1.3, 2, 1.7], col: [0.72, 0.82, 0.9], am: [0.42, 0.46, 0.5], i: 2.3, k: 4 },
};
const DESKS = {
  ameixa: ['Ameixa', 0, [0.3, 0.2, 0.27]],
  madeira: ['Madeira', 1, [0.52, 0.31, 0.2]],
  linho: ['Linho', 2, [0.8, 0.7, 0.57]],
  rosa: ['Rosa', 0, [0.78, 0.47, 0.6]],
};
const PAPERS = {
  branca: ['Branca', [1, 1, 1], 0],
  creme: ['Creme', [1, 0.955, 0.87], 0],
  escura: ['Escura', [0.98, 0.93, 0.95], 1],
};
const TOOLS = {
  pen: ['pen', 'Caneta', '#1d3fb8', 1.6, 1],
  pencil: ['pencil', 'Lápis', '#4a454a', 1.1, 0.8],
  mark: ['mark', 'Marcador amarelo', '#ffd84d', 12, 0.55],
  mark2: ['mark', 'Marcador rosa', '#ff8fb8', 12, 0.55],
};
const MARKER = /^mark/;
const ART = {
  pen: '<path fill="#6d5a68" d="M7 34V19h10v15z"/><path fill="#d9b36c" d="M7 19h10v3H7z"/><path fill="#efe6ea" d="M8 19 12 5l4 14z"/><path fill="var(--ink)" d="M10.400 10.600 12 5l1.600 5.600z"/><path stroke="#6d5a68" d="M12 10v6"/>',
  pencil:
    '<path fill="#e59ab9" d="M7 34V16h10v18z"/><path fill="#c97799" d="M10.300 34V16h3.400v18z"/><path fill="#ecd2b0" d="M7 16 12 4l5 12z"/><path fill="var(--ink)" d="M10.200 8.300 12 4l1.800 4.300z"/>',
  mark: '<path fill="var(--ink)" d="M8.500 14V7.500L15.500 4v10z"/><path fill="#51434d" d="M7.500 14h9l2 5H5.500z"/><path fill="#6d5a68" d="M5.500 19h13v15h-13z"/><path fill="var(--ink)" d="M5.500 24h13v4h-13z"/>',
  eraser: '<path fill="#f3e9ee" d="M5 9 17 6l2 2v12H5z"/><path fill="#e7a5bf" d="M5 20h14v14H5z"/>',
};
const art = (k) => `<svg class="art" viewBox="0 0 24 34" aria-hidden="true">${ART[k]}</svg>`;
const INKS = ['#1d3fb8', '#111111', '#c0265f', '#148a4a', '#4a454a', '#ffd84d', '#ff9ecb', '#8be8a4'];

const VS = `#version 300 es
in vec3 a;in vec3 b;in vec2 c;uniform mat4 M;out vec3 P;out vec3 N;out vec2 U;void main(){P=a;N=b;U=c;gl_Position=M*vec4(a,1.);}`;
const FS = `#version 300 es
precision highp float;in vec3 P;in vec3 N;in vec2 U;out vec4 O;
uniform int mat;uniform sampler2D T1;uniform sampler2D T2;uniform vec3 Lp,Lc,Am,base,paper;uniform float Li,t,dark,asp;uniform int kind,desk;uniform vec3 sh;uniform vec4 box;
float hs(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),q=fract(p);q=q*q*(3.-2.*q);return mix(mix(hs(i),hs(i+vec2(1,0)),q.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),q.x),q.y);}
float fb(vec2 p){return ns(p)*.55+ns(p*2.1)*.3+ns(p*4.3)*.15;}
float pat(vec2 p){
 if(kind==1){vec2 q=mat2(.92,.38,-.3,.95)*p*1.15+vec2(.3,.1);vec2 g=abs(fract(q*vec2(1.,.8))-.5);float w=smoothstep(.5,.4,g.x)*smoothstep(.5,.42,g.y);return mix(.62,1.12,w)*(.9+.16*fb(p*1.6+vec2(t*.06,0)));}
 if(kind==2)return .93+.07*sin(t*9.)*ns(vec2(t*3.,1.))+.1*(ns(vec2(t*4.,3.))-.5);
 if(kind==3)return .8+.42*ns(vec2(t*3.4,7.))+.12*(ns(p*2.+vec2(0,-t*2.))-.5);
 if(kind==4){float r=0.;for(int i=0;i<3;i++){float s=float(i)+1.;vec2 q=p*vec2(9.*s,2.2)+vec2(s*3.,t*(.5+.25*s));r+=smoothstep(.72,.95,ns(q))*.09;}return .92+r+.08*fb(p*2.-vec2(0,t*.12));}
 return 1.;}
vec3 linen(vec2 p){
 vec2 q=p*92.;q+=vec2(ns(vec2(p.x*30.,p.y*7.)),ns(vec2(p.x*7.,p.y*30.)+9.))*.7;
 vec2 i=floor(q),e=fract(q)-.5;float over=mod(i.x+i.y,2.);
 vec2 thin=vec2(.4+.1*hs(vec2(i.x,3.)),.4+.1*hs(vec2(i.y,8.)));
 vec2 rim=sqrt(max(1.-(e/thin)*(e/thin),0.));
 float a=rim.x*mix(.3,.62+.38*cos(e.y*3.),over),b=rim.y*mix(.3,.62+.38*cos(e.x*3.),1.-over);
 float slub=a>b?hs(vec2(i.x,1.))*.6+ns(vec2(i.x*7.,q.y*.09))*.4:hs(vec2(i.y,5.))*.6+ns(vec2(q.x*.09,i.y*7.))*.4;
 float far=smoothstep(.35,1.1,max(fwidth(q.x),fwidth(q.y)));
 float s=mix(.42+.66*max(a,b),.86,far)*(.82+.3*slub);
 float x=abs(p.x);float band=step(abs(x-1.),.028)+step(abs(x-1.065),.009);
 vec3 c=mix(base,vec3(.7,.27,.42),band*(a>b?.85:.45));
 return c*s*(.9+.2*fb(p*vec2(2.2,1.6)));}
void main(){
 vec3 n=normalize(N);vec3 al=base;float gl=0.;
 if(!gl_FrontFacing&&mat==1)n=-n;
 if(mat==0){
  if(desk==1){float r=fb(vec2(P.x*1.1,P.y*9.));float g=fb(vec2(P.x*3.,P.y*60.));al=base*(.62+.62*r)*(.86+.26*g);float pl=abs(fract(P.y*1.35+.2)-.5);al*=mix(.5,1.,smoothstep(.0,.012,.5-pl));}
  else if(desk==2)al=linen(P.xy);
  else al=base*(.92+.14*fb(P.xy*70.));
  vec2 c=P.xy-box.xy+normalize(P.xy-Lp.xy+.001)*-.035;vec2 d=abs(c)-box.zw;float s=length(max(d,0.))+min(max(d.x,d.y),0.);al*=mix(.22,1.,smoothstep(-.02,.2,s));
 }else if(mat==1){
  vec2 u=U;vec3 x=gl_FrontFacing?texture(T1,u,-.5).rgb:texture(T2,vec2(1.-u.x,u.y),-.5).rgb;
  float sat=max(x.r,max(x.g,x.b))-min(x.r,min(x.g,x.b));x=pow(x,vec3(1.+.6*(1.-smoothstep(.06,.22,sat))));
  if(dark>.5){float l=dot(x,vec3(.3,.59,.11));vec3 ch=x-l;x=vec3(.105,.09,.105)+(1.-l)*vec3(.8,.77,.79)+ch*.75;}else x*=paper;
  float fib=fb(u*vec2(240.*asp,240.));al=x*(.98+.03*fib);
  al*=mix(.62,1.,smoothstep(0.,.1,max(abs(P.x),(P.z-.09)*2.)));gl=.0;
 }else if(mat==2){al=base*(.88+.2*fb(P.xy*vec2(120.,130.)));gl=.12;}
 else{float s=ns(vec2(U.x*3.,U.y*260.));vec3 pp=dark>.5?vec3(.2,.18,.2):paper*.93;al=pp*(.72+.3*s);}
 vec3 d=Lp-P;float r=length(d);d/=r;float dn=dot(n,d);float nl=dn>0.?dn:(mat==1?-dn*.55:0.);nl=mix(nl,1.,.22);float at=1./(1.+r*r*.9);
 float w=pat(P.xy);if(mat==1&&kind==4)w=mix(1.,w,.45);vec3 c=al*(Am+Lc*Li*nl*at*w);
 c+=gl*Lc*pow(max(dot(reflect(-d,n),vec3(0,0,1)),0.),18.)*at*Li;
 if(mat!=2)c*=1.-sh.z*smoothstep(sh.x-.12,sh.x+.05,P.x)*(1.-smoothstep(sh.y-.05,sh.y+.12,P.x));
 c=c/(1.+max(c-.82,0.)*.75);O=vec4(c,1.);}`;

const persp = (fv, as, n, fr) => {
  const k = 1 / Math.tan(fv / 2);
  return [k / as, 0, 0, 0, 0, k, 0, 0, 0, 0, (fr + n) / (n - fr), -1, 0, 0, (2 * fr * n) / (n - fr), 0];
};
const m4 = (a, b) => {
  const o = new Array(16).fill(0);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return o;
};
const ease = (x) => x * x * (3 - 2 * x),
  clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const frame = ({ p, w }) => {
  const xs = p.map((q) => q[0]),
    ys = p.map((q) => q[1]);
  return [Math.min(...xs) - w, Math.min(...ys) - w, Math.max(...xs) + w, Math.max(...ys) + w];
};
const curves = (p) =>
  p.slice(1, -1).map((q, i) => {
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      a = i ? mid(p[i], q) : p[0],
      b = mid(q, p[i + 2]);
    return [
      a[0] + ((q[0] - a[0]) * 2) / 3,
      a[1] + ((q[1] - a[1]) * 2) / 3,
      b[0] + ((q[0] - b[0]) * 2) / 3,
      b[1] + ((q[1] - b[1]) * 2) / 3,
      ...b,
    ];
  });

export class Book {
  constructor(host, hooks) {
    this.host = host;
    this.hooks = hooks;
    this.cv = h('canvas');
    host.append(this.cv);
    const gl = (this.gl = this.cv.getContext('webgl2', { antialias: true }));
    if (!gl) throw new Error('este computador está sem WebGL');
    const sh = (t, s) => {
      const o = gl.createShader(t);
      gl.shaderSource(o, s);
      gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
      return o;
    };
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(p, 0, 'a');
    gl.bindAttribLocation(p, 1, 'b');
    gl.bindAttribLocation(p, 2, 'c');
    gl.linkProgram(p);
    gl.useProgram(p);
    this.u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const n = gl.getActiveUniform(p, i).name;
      this.u[n] = gl.getUniformLocation(p, n);
    }
    this.vb = gl.createBuffer();
    this.ib = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vb);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib);
    [
      [0, 3, 0],
      [1, 3, 12],
      [2, 2, 24],
    ].forEach(([i, n, o]) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, o);
    });
    gl.enable(gl.DEPTH_TEST);
    new ResizeObserver(() => {
      this.dirtyView = true;
    }).observe(host);
    host.addEventListener('pointerdown', (e) => this.down(e));
    host.addEventListener('pointermove', (e) => this.move(e));
    host.addEventListener('pointerup', (e) => this.up(e));
    host.addEventListener('pointercancel', (e) => this.up(e));
    host.addEventListener('pointerleave', () => {
      if (this.peek) this.peek.to = 0;
      this.redraw = true;
    });
    host.addEventListener(
      'wheel',
      (e) => {
        if (e.target.closest('#lights')) return;
        e.preventDefault();
        this.setZoom(this.zoomv * Math.exp(-e.deltaY / 600), e);
      },
      { passive: false },
    );
  }

  async open(pdf, bytes, password, page, title) {
    this.close();
    Object.assign(this, {
      pdf,
      src: bytes,
      password,
      title,
      n: pdf.numPages,
      on: true,
      tex: new Map(),
      strokes: [],
      undos: [],
      redos: [],
      dirty: false,
      tool: null,
      zoomv: 1,
      pan: [0, 0],
      turnv: null,
      peek: null,
      queue: 0,
    });
    this.cfg = {
      light: 'abajur',
      desk: 'ameixa',
      paper: 'creme',
      power: 1,
      cover: '#b9487d',
      ink: {},
      ...(await store.get('book', {})),
    };
    this.locked = !!password || !!(await pdf.getPermissions());
    const v = (await pdf.getPage(1)).getViewport({ scale: 1 });
    this.a = v.width / v.height;
    this.k = Math.floor(clamp(page, 1, this.n) / 2);
    this.K = Math.floor(this.n / 2);
    this.light = [...LIGHTS[this.cfg.light].pos];
    this.chrome();
    this.dirtyView = true;
    await this.need();
    this.t0 = performance.now();
    this.loop();
  }
  close() {
    this.on = false;
    cancelAnimationFrame(this.raf);
    this.tex?.forEach((t) => this.drop(t));
    this.tex = null;
    this.sheet = null;
    this.host.querySelectorAll('.pill,#lights,#glass').forEach((e) => e.remove());
  }
  get sharp() {
    const own = Math.min(devicePixelRatio, 2),
      room = Math.sqrt(9e6 / (this.host.clientWidth * this.host.clientHeight || 1));
    return this.weak ? own : Math.max(own, Math.min(2, room));
  }
  pace(dt) {
    if (this.weak || document.hidden) return;
    this.slow = dt > 0.045 ? (this.slow || 0) + 1 : 0;
    if (this.slow > 24) this.weak = this.redraw = true;
  }
  get current() {
    const k = this.k + (this.turnv?.goal ? this.turnv.d : 0);
    return Math.max(1, Math.min(this.n, k * 2));
  }
  save() {
    store.set('book', this.cfg);
  }

  async page(n) {
    if (n < 1 || n > this.n) return null;
    if (this.tex.has(n)) return this.tex.get(n).job;
    const t = { n };
    this.tex.set(n, t);
    const pdf = this.pdf;
    return (t.job = (async () => {
      const p = await pdf.getPage(n),
        v1 = p.getViewport({ scale: 1 }),
        H = Math.min(2400, Math.max(1100, Math.round(this.host.clientHeight * this.sharp * 1.15))),
        W = Math.round(H * this.a),
        s = Math.min(W / v1.width, H / v1.height),
        vp = p.getViewport({ scale: s, offsetX: (W - v1.width * s) / 2, offsetY: (H - v1.height * s) / 2 });
      const c = h('canvas', { width: W, height: H }),
        g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
      await p.render({ canvas: c, canvasContext: g, viewport: vp, background: 'rgba(0,0,0,0)' }).promise;
      if (this.tex?.get(n) !== t) return null;
      Object.assign(t, { base: c, vp, s, W, H });
      p.getTextContent().then(
        (x) => (t.text = x),
        () => {},
      );
      this.paint(t);
      return t;
    })().catch(() => null));
  }
  paint(t, live) {
    if (!t?.base) return;
    this.upload(t, this.draw(t, live));
  }
  draw(t, live) {
    const over = this.strokes.concat(live || []).filter((s) => s.n === t.n),
      flag = this.hooks.marked(t.n);
    if (!over.length && !flag) return t.base;
    const c = (this.sheet ||= h('canvas'));
    if (c.width !== t.W || c.height !== t.H) Object.assign(c, { width: t.W, height: t.H });
    const g = c.getContext('2d');
    g.drawImage(t.base, 0, 0);
    for (const s of over) this.ink(g, t, s);
    if (flag) this.ribbon(g, t);
    return c;
  }
  ribbon(g, { n, W, H }) {
    const w = W * 0.04,
      x = n % 2 ? W * 0.9 : W * 0.06,
      y = H * 0.085;
    g.fillStyle = '#d6336c';
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + w, 0);
    g.lineTo(x + w, y);
    g.lineTo(x + w / 2, y - w * 0.55);
    g.lineTo(x, y);
    g.fill();
  }
  lines(t) {
    if (!t.lines && t.text) t.lines = readLines(t.text, t.vp, t.base);
    return t.lines || [];
  }
  bars(t, list) {
    const o = this.opt(this.tool),
      group = {};
    return list.map(({ a, b, top, bottom, from = (x, y) => [x, y] }) => {
      const pad = (bottom - top) * 0.05,
        at = (x, y) => t.vp.convertToPdfPoint(...from(x, y)),
        l = a - pad,
        r = b + pad,
        y = (top + bottom) / 2;
      return {
        n: t.n,
        k: 'mark',
        c: o.c,
        o: TOOLS[this.tool][4],
        w: (bottom - top) / t.s,
        p: [at(l, y), at(r, y)],
        quad: [at(l, top), at(r, top), at(l, bottom), at(r, bottom)].flat(),
        group,
      };
    });
  }
  sweep(A, q, word) {
    const t = A.t,
      x = q.u * t.W,
      y = (1 - q.Y) * t.H;
    if (A.from) {
      const list = word ? wordAt(A.lines, A.from) : boxes(A.lines, A.from, caret(A.lines, x, y));
      A.bars = this.bars(t, list);
    } else {
      const h = (this.opt(this.tool).w * t.s) / 2;
      A.bars =
        Math.abs(x - A.x) < 3
          ? []
          : this.bars(t, [{ a: Math.min(x, A.x), b: Math.max(x, A.x), top: A.y - h, bottom: A.y + h }]);
    }
  }
  refresh() {
    this.tex?.forEach((t) => this.paint(t));
    this.trayState();
  }
  ink(g, t, s) {
    g.save();
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = s.c;
    g.globalAlpha = s.o;
    if (s.k === 'mark') {
      g.globalCompositeOperation = 'multiply';
      g.lineCap = 'butt';
    }
    const P = s.p.map((q) => t.vp.convertToViewportPoint(...q));
    g.lineWidth = s.w * t.s;
    g.beginPath();
    g.moveTo(...P[0]);
    for (let i = 1; i < P.length - 1; i++)
      g.quadraticCurveTo(...P[i], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
    g.lineTo(...P.at(-1));
    g.stroke();
    g.restore();
  }
  upload(t, view) {
    const gl = this.gl;
    if (!t.gl) t.gl = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t.gl);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, view);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const an = (this.an ||= gl.getExtension('EXT_texture_filter_anisotropic'));
    if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    this.redraw = true;
  }
  blank() {
    if (this.bl) return this.bl;
    const gl = this.gl,
      t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([252, 246, 249, 255]),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    return (this.bl = t);
  }
  drop(t) {
    if (t.gl) this.gl.deleteTexture(t.gl);
    if (t.base) t.base.width = 0;
    t.gl = t.base = null;
  }
  async need() {
    const c = this.k * 2,
      near = [c, c + 1, c + 2, c + 3, c - 1, c - 2],
      first = Promise.all([this.page(c), this.page(c + 1)]);
    for (const [n, t] of this.tex)
      if (!near.includes(n) && !this.turnv) {
        this.drop(t);
        this.tex.delete(n);
      }
    await first;
    near.forEach((n) => this.page(n));
    this.redraw = true;
  }

  canTurn(d) {
    const to = this.k + d;
    return to >= 0 && to <= this.K && to * 2 <= this.n;
  }
  turn(d, top) {
    const now = this.turnv;
    if (now?.auto) {
      this.queue = clamp(this.queue + d, -4, 4);
      now.speed = 2;
      return;
    }
    if (!this.canTurn(d)) return;
    const lifted = this.peek?.d === d ? this.peek : null;
    this.peek = null;
    this.turnv = { d, top: top ?? lifted?.top ?? 0, u: lifted?.u || 0 };
    this.play(1);
  }
  play(goal, speed = 1) {
    const t = this.turnv;
    Object.assign(t, { goal, from: t.u, s: 0, auto: 1, speed, time: 0.25 + 0.85 * Math.abs(goal - t.u) });
    this.redraw = true;
  }
  goto(n) {
    const k = Math.floor(n / 2);
    if (k === this.k || this.turnv) return;
    if (Math.abs(k - this.k) === 1) return this.turn(k - this.k);
    const d = Math.sign(k - this.k);
    this.k = k - d;
    this.need().then(() => this.turn(d));
    this.label();
  }
  settle() {
    const t = this.turnv;
    this.turnv = null;
    if (t.goal) {
      this.k += t.d;
      const ready = this.need();
      this.hooks.page(this.current);
      this.label();
      this.hooks.ui();
      if (this.queue) this.follow(ready);
    }
    this.queue = 0;
    this.redraw = true;
  }
  async follow(ready) {
    const left = this.queue,
      d = Math.sign(left),
      c = this.k * 2;
    await Promise.all([ready, ...(d > 0 ? [c + 2, c + 3] : [c - 2, c - 1]).map((n) => this.page(n))]);
    if (!this.on || this.turnv) return;
    this.turn(d);
    this.queue = this.turnv ? left - d : 0;
    if (this.turnv) this.turnv.speed = 1.6;
  }

  mesh(v, i, mat, set = {}) {
    const gl = this.gl,
      u = this.u;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(i), gl.DYNAMIC_DRAW);
    gl.uniform1i(u.mat, mat);
    if (set.base) gl.uniform3fv(u.base, set.base);
    if (mat === 1) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, set.t2 || this.blank());
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, set.t1 || this.blank());
    }
    gl.drawElements(gl.TRIANGLES, i.length, gl.UNSIGNED_INT, 0);
  }
  grid(cols, rows, fn) {
    const v = [],
      i = [];
    for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) v.push(...fn(x / cols, y / rows));
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const a = y * (cols + 1) + x,
          b = a + 1,
          c = a + cols + 1;
        i.push(a, b, c, b, c + 1, c);
      }
    return [v, i];
  }
  thick(side) {
    const T = clamp(this.n * 0.00055, 0.012, 0.075),
      q = this.K ? this.k / this.K : 0;
    return 0.008 + T * (side < 0 ? q : 1 - q);
  }
  prof(s, t) {
    return 0.012 + t * (1 - Math.exp(-s * 16)) + 0.012 * Math.exp(-s * 5) * (1 - Math.exp(-s * 22));
  }
  bend(p) {
    const a = this.a,
      wave = Math.sin(Math.PI * p),
      full = Math.PI * ease(p),
      radius = a * 0.27 * wave ** 0.8 + 0.002,
      len = Math.max(0.01, full * radius * 1.5),
      N = 90,
      step = (a * 1.02) / N,
      path = [[0, 0]];
    let x = 0,
      z = 0,
      sag = 0;
    for (let i = 0; i < N; i++) {
      const angle = Math.min(Math.PI + 0.2 * wave, full * ease(clamp(((i + 0.5) * step) / len, 0, 1)) + sag);
      x += Math.cos(angle) * step;
      z += Math.sin(angle) * step;
      sag -= (0.75 * wave * Math.cos(angle) * step) / a;
      path.push([x, z]);
    }
    return {
      fold: a * (1 - ease(clamp(p / 0.86, 0, 1))),
      tilt: 0.55 * (1 - p) ** 1.6,
      at(d) {
        const q = Math.min(N - 0.001, d / step),
          i = Math.floor(q),
          f = q - i;
        return [0, 1].map((k) => path[i][k] * (1 - f) + path[i + 1][k] * f);
      },
    };
  }
  tip(p) {
    const b = this.bend(p),
      cos = Math.cos(b.tilt),
      d = (this.a - b.fold) * cos;
    return d > 0 ? this.a + cos * (b.at(d)[0] - d) : this.a;
  }
  reach(x) {
    let lo = 0.001,
      hi = 0.999;
    for (let i = 0; i < 14; i++) {
      const m = (lo + hi) / 2;
      if (this.tip(m) > x) lo = m;
      else hi = m;
    }
    return lo;
  }
  leaf({ u, d, top }) {
    const p = this.reach(this.a * Math.cos(Math.PI * u)),
      C = 64,
      R = 28,
      a = this.a,
      near = this.thick(d),
      far = this.thick(-d),
      b = this.bend(p),
      cos = Math.cos(b.tilt),
      sin = Math.sin(b.tilt),
      pts = [],
      v = [],
      idx = [];
    let lo = 0,
      hi = 0;
    for (let y = 0; y <= R; y++)
      for (let i = 0; i <= C; i++) {
        const s = (i / C) * a,
          row = top ? 1 - y / R : y / R,
          past = (s - b.fold) * cos - row * sin;
        let x = s,
          w = row,
          z = this.prof(s, near);
        if (past > 0) {
          const [run, up] = b.at(past);
          x += cos * (run - past);
          w -= sin * (run - past);
          z = this.prof(Math.max(0, s - past * cos), near) + up;
        }
        const ground = this.prof(Math.min(a, Math.abs(x)), x > 0 ? near : far);
        if (z > ground + 0.02) {
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
        pts.push([x * d, top ? 1 - w : w, Math.max(z, ground) + 0.003]);
      }
    const at = (i, y) => pts[clamp(y, 0, R) * (C + 1) + clamp(i, 0, C)];
    for (let y = 0; y <= R; y++)
      for (let i = 0; i <= C; i++) {
        const [e, f, g, k] = [at(i + 1, y), at(i - 1, y), at(i, y + 1), at(i, y - 1)],
          m = [e[0] - f[0], e[1] - f[1], e[2] - f[2]],
          n = [g[0] - k[0], g[1] - k[1], g[2] - k[2]];
        v.push(
          ...at(i, y),
          m[1] * n[2] - m[2] * n[1],
          m[2] * n[0] - m[0] * n[2],
          m[0] * n[1] - m[1] * n[0],
          i / C,
          y / R,
        );
        if (y < R && i < C) {
          const o = y * (C + 1) + i;
          idx.push(o, o + 1, o + C + 1, o + 1, o + C + 2, o + C + 1);
        }
      }
    const dim = 0.4 * Math.sin(Math.PI * Math.min(0.5, u)) * (1 - u ** 4);
    return { v, idx, shade: [...(d > 0 ? [lo, hi] : [-hi, -lo]), dim] };
  }
  slope(s, t) {
    return (this.prof(s + 0.002, t) - this.prof(Math.max(0, s - 0.002), t)) / 0.004;
  }

  frame(now) {
    const gl = this.gl,
      u = this.u,
      W = this.host.clientWidth,
      H = this.host.clientHeight,
      dpr = this.sharp,
      a = this.a;
    if (!W || !H) return;
    if (this.cv.width !== Math.round(W * dpr) || this.cv.height !== Math.round(H * dpr)) {
      this.cv.width = Math.round(W * dpr);
      this.cv.height = Math.round(H * dpr);
    }
    gl.viewport(0, 0, this.cv.width, this.cv.height);
    gl.clearColor(0.04, 0.03, 0.04, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const fv = 0.5,
      as = W / H,
      tilt = 0.2,
      dist = Math.max(1.19 / (2 * Math.tan(fv / 2)), (a * 2.16) / (2 * Math.tan(fv / 2) * as)) / this.zoomv,
      c = Math.cos(tilt),
      s = -Math.sin(tilt),
      cy = 0.5 - 0.03 / this.zoomv + this.pan[1],
      cx = this.pan[0];
    const V = [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, -cx, -cy * c, -cy * s - dist, 1];
    this.M = m4(persp(fv, as, 0.05, 30), V);
    this.eye = [cx, cy + s * dist, c * dist];
    this.cam = { fv, as, c, s, cx, cy, dist };
    const Lt = LIGHTS[this.cfg.light],
      pp = PAPERS[this.cfg.paper],
      dk = DESKS[this.cfg.desk];
    gl.uniformMatrix4fv(u.M, false, this.M);
    gl.uniform3fv(u.Lp, this.light);
    gl.uniform3fv(u.Lc, Lt.col);
    gl.uniform3fv(
      u.Am,
      Lt.am.map((x) => x * (0.6 + 0.4 * this.cfg.power)),
    );
    gl.uniform1f(u.Li, Lt.i * this.cfg.power);
    gl.uniform1i(u.kind, Lt.k);
    gl.uniform1f(u.t, (now - this.t0) / 1000);
    gl.uniform1i(u.desk, dk[1]);
    gl.uniform1f(u.dark, pp[2]);
    gl.uniform3fv(u.paper, pp[1]);
    gl.uniform1f(u.asp, a);
    gl.uniform1i(u.T1, 0);
    gl.uniform1i(u.T2, 1);
    gl.uniform4f(u.box, 0, 0.5, a + 0.02, 0.52);
    gl.uniform3f(u.sh, 0, 0, 0);
    this.mesh(
      [-9, -7, 0, 0, 0, 1, 0, 0, 9, -7, 0, 0, 0, 1, 1, 0, -9, 8, 0, 0, 0, 1, 0, 1, 9, 8, 0, 0, 0, 1, 1, 1],
      [0, 1, 2, 1, 3, 2],
      0,
      { base: dk[2] },
    );
    const cov = [1, 3, 5].map((k) => (parseInt(this.cfg.cover.slice(k, k + 2), 16) / 255) * 0.95),
      slab = (x0, x1, y0, y1, z) => {
        const v = [],
          i = [],
          q = (p, n) => {
            const o = v.length / 8;
            p.forEach((r) => v.push(...r, ...n, 0, 0));
            i.push(o, o + 1, o + 2, o, o + 2, o + 3);
          };
        q(
          [
            [x0, y0, z],
            [x1, y0, z],
            [x1, y1, z],
            [x0, y1, z],
          ],
          [0, 0, 1],
        );
        q(
          [
            [x0, y0, 0],
            [x1, y0, 0],
            [x1, y0, z],
            [x0, y0, z],
          ],
          [0, -1, 0.3],
        );
        q(
          [
            [x1, y0, 0],
            [x1, y1, 0],
            [x1, y1, z],
            [x1, y0, z],
          ],
          [1, 0, 0.3],
        );
        q(
          [
            [x0, y1, 0],
            [x0, y0, 0],
            [x0, y0, z],
            [x0, y1, z],
          ],
          [-1, 0, 0.3],
        );
        this.mesh(v, i, 2, { base: cov });
      };
    slab(-a - 0.03, a + 0.03, -0.028, 1.028, 0.011);
    const tv = this.turnv || this.peek,
      turning = tv && tv.u > 0,
      k = this.k,
      d = tv?.d || 0,
      id = (n) => this.tex.get(n)?.gl;
    let left = 2 * k,
      right = 2 * k + 1,
      sheet = null;
    if (turning) {
      if (d > 0) {
        sheet = { f: right, b: left + 2 };
        right += 2;
      } else {
        sheet = { f: left - 1, b: left };
        left -= 2;
      }
    }
    if (sheet) {
      Object.assign(sheet, this.leaf(tv));
      gl.uniform3f(u.sh, ...sheet.shade);
    }
    for (const sd of [-1, 1]) {
      const n = sd < 0 ? left : right,
        t = this.thick(sd),
        has = n >= 1 && n <= this.n;
      if (!has) {
        const [v, i] = this.grid(1, 1, (x, y) => [
          sd * x * (a + 0.012),
          y * 1.012 - 0.006,
          0.0125,
          0,
          0,
          1,
          0,
          0,
        ]);
        if (sd < 0) i.reverse();
        this.mesh(v, i, 2, { base: cov.map((x) => 0.25 + x * 0.75) });
        continue;
      }
      const [v, i] = this.grid(40, 1, (x, y) => {
        const q = x * a,
          sl = this.slope(q, t);
        return [sd * q, y, this.prof(q, t), -sd * sl, 0, 1, sd > 0 ? x : 1 - x, y];
      });
      if (sd < 0) i.reverse();
      this.mesh(v, i, 1, { t1: id(n) });
      const edge = this.grid(40, 1, (x, y) => [sd * x * a, 0, y * this.prof(x * a, t), 0, -1, 0.25, x, y]);
      this.mesh(...edge, 3);
      const z = this.prof(a, t);
      this.mesh(
        [
          sd * a,
          0,
          0,
          sd,
          0,
          0.25,
          0,
          0,
          sd * a,
          1,
          0,
          sd,
          0,
          0.25,
          1,
          0,
          sd * a,
          0,
          z,
          sd,
          0,
          0.25,
          0,
          1,
          sd * a,
          1,
          z,
          sd,
          0,
          0.25,
          1,
          1,
        ],
        [0, 1, 2, 1, 3, 2],
        3,
      );
    }
    if (sheet) {
      gl.uniform3f(u.sh, 0, 0, 0);
      this.mesh(sheet.v, sheet.idx, 1, { t1: id(sheet.f), t2: id(sheet.b) });
    }
  }
  loop() {
    if (!this.on) return;
    const tick = (now) => {
      if (!this.on) return;
      this.raf = requestAnimationFrame(tick);
      const t = this.turnv,
        dt = Math.min(0.12, (now - (this.last || now)) / 1000);
      this.last = now;
      this.pace(dt);
      if (t?.auto) {
        const slow = matchMedia('(prefers-reduced-motion: reduce)').matches ? 9 : 1;
        t.s = Math.min(1, t.s + (dt * slow * t.speed) / t.time);
        t.u = t.from + (t.goal - t.from) * (t.from > 0.2 ? 1 - (1 - t.s) ** 2 : (t.s + ease(t.s)) / 2);
        if (t.s >= 1) this.settle();
        this.redraw = true;
      }
      const lift = !t && this.peek;
      if (lift) {
        lift.u += (lift.to - lift.u) * Math.min(1, dt * 9);
        if (!lift.to && lift.u < 0.01) this.peek = null;
        if (Math.abs(lift.to - lift.u) > 0.0005) this.redraw = true;
      }
      const anim = LIGHTS[this.cfg.light].k !== 0;
      if (this.redraw || this.dirtyView || (anim && now - (this.lf || 0) > 33)) {
        this.lf = now;
        this.redraw = this.dirtyView = false;
        this.frame(now);
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  hit(e) {
    const r = this.cv.getBoundingClientRect(),
      { fv, as, c, s } = this.cam,
      x = (((e.clientX - r.left) / r.width) * 2 - 1) * Math.tan(fv / 2) * as,
      y = (1 - ((e.clientY - r.top) / r.height) * 2) * Math.tan(fv / 2),
      D = [x, y * c - s, -y * s - c],
      E = this.eye;
    let z = 0.03,
      X,
      Y;
    for (let i = 0; i < 4; i++) {
      const q = (z - E[2]) / D[2];
      X = E[0] + D[0] * q;
      Y = E[1] + D[1] * q;
      z = Math.abs(X) < this.a ? this.prof(Math.abs(X), this.thick(Math.sign(X) || 1)) : 0;
    }
    const inside = Math.abs(X) <= this.a && Y >= 0 && Y <= 1,
      n = X < 0 ? this.k * 2 : this.k * 2 + 1,
      t = this.tex.get(n);
    return { X, Y, inside, n, t, u: X < 0 ? 1 + X / this.a : X / this.a };
  }
  pt(q) {
    return q.t.vp.convertToPdfPoint(q.u * q.t.W, (1 - q.Y) * q.t.H);
  }
  down(e) {
    if (e.button || e.target !== this.cv) return;
    this.wake();
    $('#lights')?.remove();
    const q = this.hit(e);
    this.cv.setPointerCapture(e.pointerId);
    if (this.tool && q.inside && q.t?.base) {
      if (this.tool === 'erase') {
        this.act = { k: 'erase', gone: [] };
        return this.erase(q);
      }
      if (MARKER.test(this.tool)) {
        const x = q.u * q.t.W,
          y = (1 - q.Y) * q.t.H,
          lines = this.lines(q.t);
        this.act = { k: 'sweep', t: q.t, x, y, cx: e.clientX, cy: e.clientY, lines, bars: [] };
        this.act.from = caret(lines, x, y, q.t.H * 0.018);
        return;
      }
      const o = this.opt(this.tool);
      this.act = {
        k: 'ink',
        s: { n: q.n, k: this.tool, c: o.c, w: o.w, o: TOOLS[this.tool][4], p: [this.pt(q)] },
        t: q.t,
        sx: q.X < 0,
      };
      return;
    }
    if (this.zoomv > 1.05 || !q.inside) {
      this.act = {
        k: 'pan',
        x: e.clientX,
        y: e.clientY,
        p: [...this.pan],
        d: q.inside && !this.tool ? (q.X > 0 ? 1 : -1) : 0,
        top: q.Y > 0.5 ? 1 : 0,
      };
      return;
    }
    this.act = {
      k: 'turn',
      d: q.X > 0 ? 1 : -1,
      X: Math.abs(q.X),
      x: e.clientX,
      top: q.Y > 0.5 ? 1 : 0,
      moved: false,
      busy: !!this.turnv,
    };
  }
  move(e) {
    this.wake();
    const g = this.glass;
    if (g) this.lens(e);
    const A = this.act;
    if (!A) return this.hover(e);
    const q = this.hit(e);
    if (A.k === 'ink') {
      if (!q.t || q.n !== A.s.n || q.Y < 0 || q.Y > 1) return;
      const p = this.pt(q),
        l = A.s.p.at(-1);
      if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 0.6) return;
      A.s.p.push(p);
      if (!A.raf)
        A.raf = requestAnimationFrame(() => {
          A.raf = 0;
          if (this.act === A) this.paint(A.t, A.s);
        });
    } else if (A.k === 'sweep') {
      if (q.n !== A.t.n || (!A.moved && Math.hypot(e.clientX - A.cx, e.clientY - A.cy) < 4)) return;
      A.moved = true;
      this.sweep(A, q);
      A.raf ||= requestAnimationFrame(() => {
        A.raf = 0;
        if (this.act === A) this.paint(A.t, A.bars);
      });
    } else if (A.k === 'erase') this.erase(q);
    else if (A.k === 'pan') {
      if (Math.hypot(e.clientX - A.x, e.clientY - A.y) > 5) A.d = 0;
      if (A.d) return;
      const s = (2 * Math.tan(this.cam.fv / 2) * this.cam.dist) / this.host.clientHeight;
      this.pan = [
        clamp(A.p[0] - (e.clientX - A.x) * s, -this.a, this.a),
        clamp(A.p[1] + (e.clientY - A.y) * s, -0.6, 0.6),
      ];
      this.redraw = true;
    } else if (A.k === 'turn') {
      if (A.busy || !this.canTurn(A.d) || (!A.moved && Math.abs(e.clientX - A.x) < 6)) return;
      A.moved = true;
      this.peek = null;
      const x = this.a - ((A.X - q.X * A.d) * 2 * this.a) / (A.X + this.a);
      this.turnv = { d: A.d, top: A.top, goal: 1, u: Math.acos(clamp(x / this.a, -1, 1)) / Math.PI };
      this.redraw = true;
    }
  }
  under(e) {
    const q = this.hit(e);
    if (!this.on || !q.inside || !q.t?.base || this.turnv || this.act) return null;
    const lines = this.lines(q.t),
      at = caret(lines, q.u * q.t.W, (1 - q.Y) * q.t.H, q.t.H * 0.008);
    if (!at) return null;
    let text = '',
      pos = 0;
    for (let i = Math.max(0, at.line - 1); i <= Math.min(lines.length - 1, at.line + 1); i++) {
      let word = 0;
      lines[i].chars.forEach((c, k) => {
        if (c.word !== word) text += ' ';
        word = c.word;
        if (i === at.line && k === at.at) pos = text.length;
        text += c.ch;
      });
      if (i === at.line && at.at >= lines[i].chars.length) pos = text.length;
      text += ' ';
    }
    return { text, at: pos, n: q.n };
  }
  hover(e) {
    const q = this.hit(e),
      d = q.X > 0 ? 1 : -1,
      free = e.target === this.cv && !this.tool && q.inside && this.canTurn(d);
    if (!this.tool) this.cv.style.cursor = free ? 'pointer' : '';
    if (!this.tool && !this.turnv) this.hooks.peek?.(e, () => this.under(e));
    if (this.turnv || e.pointerType !== 'mouse') return;
    const edge = free && this.zoomv === 1 && Math.abs(q.X) > this.a * 0.8,
      top = q.Y > 0.5 ? 1 : 0;
    if (edge && !this.peek) this.peek = { d, top, u: 0, to: 0.18 };
    else if (this.peek) this.peek.to = edge && this.peek.d === d && this.peek.top === top ? 0.18 : 0;
    this.redraw = true;
  }
  up(e) {
    const A = this.act;
    this.act = null;
    if (!A) return;
    if (A.k === 'ink') {
      if (A.s.p.length < 2) A.s.p.push([A.s.p[0][0] + 0.3, A.s.p[0][1]]);
      this.commit(A.t, [A.s]);
    } else if (A.k === 'sweep') {
      if (!A.moved && A.from) this.sweep(A, this.hit(e), true);
      if (A.bars.length) this.commit(A.t, A.bars);
    } else if (A.k === 'erase') {
      if (A.gone.length) {
        this.undos.push({ del: A.gone });
        this.redos = [];
        this.dirty = true;
        this.trayState();
      }
    } else if (A.k === 'turn') {
      if (!A.moved) return this.turn(A.d, A.top);
      if (this.turnv) this.play(this.turnv.u > 0.3 ? 1 : 0);
    } else if (A.k === 'pan' && A.d) this.turn(A.d, A.top);
  }
  commit(t, add) {
    this.strokes.push(...add);
    this.undos.push({ add });
    this.redos = [];
    this.dirty = true;
    this.paint(t);
    this.trayState();
    this.hooks.ui();
  }
  erase(q) {
    if (!q.inside || !q.t?.vp) return;
    const p = this.pt(q),
      hit = this.strokes.filter(
        (s) =>
          s.n === q.n &&
          s.p.some((a, i) => {
            const b = s.p[i + 1] || a,
              dx = b[0] - a[0],
              dy = b[1] - a[1],
              t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
            return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) < s.w / 2 + 4;
          }),
      );
    if (!hit.length) return;
    const gone = this.strokes.filter(
      (s) => hit.includes(s) || hit.some((o) => o.group && o.group === s.group),
    );
    this.strokes = this.strokes.filter((s) => !gone.includes(s));
    this.act.gone.push(...gone);
    this.paint(q.t);
  }
  step(from, to) {
    const u = this[from].pop();
    if (!u) return;
    const flip = u.add ? { del: u.add } : { add: u.del };
    if (u.add) this.strokes = this.strokes.filter((s) => !u.add.includes(s));
    else this.strokes.push(...u.del);
    this[to].push(flip);
    new Set((u.add || u.del).map((s) => s.n)).forEach((n) => this.paint(this.tex.get(n)));
    this.dirty = true;
    this.trayState();
  }
  undo() {
    this.step('undos', 'redos');
  }
  redo() {
    this.step('redos', 'undos');
  }
  setZoom(z, e) {
    this.zoomv = clamp(z, 1, 4);
    if (this.zoomv < 1.05) {
      this.zoomv = 1;
      this.pan = [0, 0];
    }
    this.redraw = true;
    this.hooks.ui();
  }

  opt(k) {
    return (this.cfg.ink[k] ||= { c: TOOLS[k][2], w: TOOLS[k][3] });
  }
  wake() {
    this.host.classList.remove('quiet');
    clearTimeout(this.wt);
    if (!$('#lights') && !this.tool)
      this.wt = setTimeout(() => this.on && !$('#lights') && this.host.classList.add('quiet'), 4500);
  }
  chrome() {
    const B = (i, t, fn, id) =>
      h('button', { title: t, 'aria-label': t, html: icon(i), onclick: fn, ...(id ? { 'data-k': id } : {}) });
    const rubber = B('eraser', 'Borracha', () => this.pick(this.tool === 'erase' ? null : 'erase'), 'erase');
    rubber.classList.add('tool');
    rubber.innerHTML = art('eraser');
    this.lbl = h('button', { class: 'n', title: 'Ir para página', onclick: () => this.slider() });
    this.host.append(
      h('div', { class: 'pill', id: 'btitle', title: this.title }, this.title),
      h(
        'div',
        { class: 'pill', id: 'btop' },
        B('glass', 'Lupa', () => this.lensToggle(), 'lens'),
        B('lamp', 'Luz e ambiente', () => this.lights()),
        B('full', 'Tela cheia', () =>
          document.fullscreenElement ? document.exitFullscreen() : this.host.requestFullscreen(),
        ),
      ),
      h(
        'div',
        { class: 'pill', id: 'btray' },
        B('prev', 'Página anterior', () => this.turn(-1)),
        this.lbl,
        B('next', 'Próxima página', () => this.turn(1)),
        B(
          'flag',
          'Marcar esta página',
          () => this.hooks.mark(this.spread().find((n) => this.hooks.marked(n)) || this.current),
          'flag',
        ),
        B('hand', 'Folhear', () => this.pick(null), 'none'),
        ...Object.entries(TOOLS).map(([k, t]) => {
          const b = B(
            t[0],
            t[1] +
              (MARKER.test(k) ? ': arraste sobre o texto ou clique numa palavra. ' : '. ') +
              'Clique de novo para trocar a cor',
            () => (this.tool === k ? this.inkBox(k) : this.pick(k)),
            k,
          );
          b.classList.add('tool');
          b.innerHTML = art(t[0]);
          return b;
        }),
        rubber,
        B('undo', 'Desfazer', () => this.undo(), 'undo'),
        B('redo', 'Refazer', () => this.redo(), 'redo'),
      ),
    );
    this.label();
    this.trayState();
    this.wake();
  }
  pick(k) {
    this.tool = k;
    $('#lights')?.remove();
    this.cv.style.cursor = MARKER.test(k || '') ? 'text' : k ? 'crosshair' : '';
    this.trayState();
    this.wake();
  }
  trayState() {
    const t = $('#btray');
    if (!t) return;
    t.querySelectorAll('[data-k]').forEach((b) =>
      b.classList.toggle('on', b.dataset.k === (this.tool || 'none')),
    );
    t.querySelector('[data-k=undo]').disabled = !this.undos.length;
    t.querySelector('[data-k=redo]').disabled = !this.redos.length;
    Object.keys(TOOLS).forEach((k) =>
      t.querySelector(`[data-k=${k}]`).style.setProperty('--ink', this.opt(k).c),
    );
    const flag = t.querySelector('[data-k=flag]'),
      marked = this.spread().some((n) => this.hooks.marked(n));
    flag.classList.toggle('on', marked);
    flag.title = marked ? 'Tirar marca-página' : 'Marcar esta página';
  }
  spread() {
    return [this.k * 2, this.k * 2 + 1].filter((n) => n > 0 && n <= this.n);
  }
  label() {
    if ($('#btray')) this.trayState();
    const l = this.k * 2,
      r = l + 1;
    this.lbl.textContent =
      l < 1 ? `1 / ${this.n}` : r > this.n ? `${l} / ${this.n}` : `${l}–${r} / ${this.n}`;
  }
  panel(...kids) {
    $('#lights')?.remove();
    this.host.classList.remove('quiet');
    const p = h('div', { id: 'lights' }, ...kids);
    this.host.append(p);
    return p;
  }
  slider() {
    const i = h('input', {
        type: 'range',
        min: 0,
        max: this.K,
        value: this.k,
        oninput: () => {
          o.textContent = 'Página ' + Math.max(1, i.value * 2);
        },
        onchange: () => this.goto(Math.max(1, i.value * 2)),
      }),
      o = h('h4', {}, 'Página ' + this.current);
    const p = this.panel(o, i);
    Object.assign(p.style, { top: 'auto', bottom: '76px', right: 'auto', left: 'calc(50% - 135px)' });
    i.focus();
  }
  inkBox(k) {
    const o = this.opt(k),
      p = this.panel(
        h('h4', {}, 'Cor'),
        h(
          'div',
          { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
          INKS.map((c) =>
            h('button', {
              class: 'dot' + (o.c === c ? ' on' : ''),
              title: c,
              style: { background: c },
              onclick: () => {
                o.c = c;
                this.save();
                this.trayState();
                this.inkBox(k);
              },
            }),
          ),
        ),
        h('h4', {}, MARKER.test(k) ? 'Espessura fora do texto' : 'Espessura'),
        h('input', {
          type: 'range',
          min: 0.5,
          max: MARKER.test(k) ? 24 : 8,
          step: 0.5,
          value: o.w,
          oninput: (e) => {
            o.w = +e.target.value;
            this.save();
          },
        }),
      );
    Object.assign(p.style, { top: 'auto', bottom: '76px', right: 'auto', left: 'calc(50% - 135px)' });
  }
  lights() {
    if ($('#lights')) return $('#lights').remove();
    const set = (k, v) => {
        this.cfg[k] = v;
        if (k === 'light') this.light = [...LIGHTS[v].pos];
        this.save();
        this.redraw = true;
        $('#lights').remove();
        this.lights();
      },
      G = (k, o, nm) =>
        h(
          'div',
          { class: 'o' },
          Object.entries(o).map(([v, x]) =>
            h('button', { class: this.cfg[k] === v ? 'on' : '', onclick: () => set(k, v) }, nm(x)),
          ),
        );
    const S = (v, a, b, fn) =>
      h('input', {
        type: 'range',
        min: a,
        max: b,
        step: 0.01,
        value: v,
        oninput: (e) => {
          fn(+e.target.value);
          this.redraw = true;
        },
      });
    this.panel(
      h('h4', {}, 'Luz'),
      G('light', LIGHTS, (x) => x.n),
      h('h4', {}, 'Força'),
      S(this.cfg.power, 0.3, 1.8, (v) => {
        this.cfg.power = v;
        this.save();
      }),
      h('h4', {}, 'Posição da luz'),
      S(this.light[0], -2, 2, (v) => {
        this.light[0] = v;
      }),
      h('h4', {}, 'Páginas'),
      G('paper', PAPERS, (x) => x[0]),
      h('h4', {}, 'Mesa'),
      G('desk', DESKS, (x) => x[0]),
      h('h4', {}, 'Capa'),
      h('input', {
        type: 'color',
        value: this.cfg.cover,
        title: 'Cor da capa',
        style: { width: '100%', height: '32px', padding: 0, border: 0 },
        oninput: (e) => {
          this.cfg.cover = e.target.value;
          this.save();
          this.redraw = true;
        },
      }),
    );
  }
  lensToggle() {
    if (this.glass) {
      this.glass.remove();
      this.glass = null;
    } else {
      this.glass = h('canvas', { id: 'glass', width: 460, height: 460 });
      this.host.append(this.glass);
      const r = this.host.getBoundingClientRect();
      this.lens({ clientX: r.left + r.width * 0.65, clientY: r.top + r.height * 0.4 });
    }
    $('#btop [data-k=lens]').classList.toggle('on', !!this.glass);
  }
  lens(e) {
    const g = this.glass.getContext('2d'),
      r = this.host.getBoundingClientRect(),
      q = this.hit(e),
      pp = PAPERS[this.cfg.paper];
    this.glass.style.left = e.clientX - r.left - 115 + 'px';
    this.glass.style.top = e.clientY - r.top - 115 + 'px';
    this.glass.hidden = !q.inside;
    if (!q.inside || !q.t?.base) return;
    const z =
      (((2 * 230 * 2 * Math.tan(this.cam.fv / 2) * this.cam.dist) / this.host.clientHeight) * q.t.H) /
      2 /
      2.1;
    g.filter = pp[2] ? 'invert(.92) hue-rotate(180deg)' : 'none';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 460, 460);
    const x = q.u * q.t.W,
      y = (1 - q.Y) * q.t.H;
    g.drawImage(this.draw(q.t), x - z / 2, y - z / 2, z, z, 0, 0, 460, 460);
    g.filter = 'none';
    if (!pp[2]) {
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = `rgb(${pp[1].map((v) => v * 255).join(',')})`;
      g.fillRect(0, 0, 460, 460);
      g.globalCompositeOperation = 'source-over';
    }
  }

  async bytes() {
    if (!this.strokes.length) return null;
    if (this.locked) return this.sealed();
    const doc = await L.PDFDocument.load(this.src, {
        password: this.password || undefined,
        updateMetadata: false,
      }),
      ctx = doc.context,
      N = (s) => L.PDFName.of(s);
    for (const s of this.strokes) {
      const pg = doc.getPage(s.n - 1),
        R = frame(s),
        C = rgb(s.c).split(' ').slice(0, 3).map(Number),
        mk = s.k === 'mark';
      let d = `/G gs ${rgb(s.c).replace('rg', 'RG')} ${f(s.w)} w ${mk ? 0 : 1} J 1 j ${f(s.p[0][0])} ${f(s.p[0][1])} m `;
      for (const c of curves(s.p)) d += c.map(f).join(' ') + ' c ';
      d += `${s.p.at(-1).map(f).join(' ')} l S`;
      const ap = ctx.register(
        ctx.flateStream(d, {
          Type: 'XObject',
          Subtype: 'Form',
          BBox: R,
          Resources: { ExtGState: { G: { CA: s.o, ca: s.o, BM: mk ? 'Multiply' : 'Normal' } } },
          ...(mk ? { Group: { S: 'Transparency' } } : {}),
        }),
      );
      pg.node.addAnnot(
        ctx.register(
          ctx.obj({
            Type: 'Annot',
            Rect: R,
            ...(s.quad
              ? { Subtype: 'Highlight', QuadPoints: s.quad }
              : { Subtype: 'Ink', InkList: [s.p.flat()] }),
            C,
            CA: s.o,
            BS: { W: s.w },
            F: 4,
            AP: { N: ap },
          }),
        ),
      );
    }
    return doc.save({ updateFieldAppearances: false });
  }
  async sealed() {
    const pdf = await openPdf(this.src, this.password ? { password: this.password } : {}),
      T = pdfjs.AnnotationEditorType,
      none = [NaN, NaN, NaN, NaN];
    try {
      this.strokes.forEach((s, i) => {
        const q = s.quad,
          own = q
            ? {
                annotationType: T.HIGHLIGHT,
                quadPoints: q,
                outlines: [[q[0], q[1], q[2], q[3], q[6], q[7], q[4], q[5]]],
              }
            : {
                annotationType: T.INK,
                thickness: s.w,
                paths: {
                  lines: [[...none, ...s.p[0], ...curves(s.p).flat(), ...none, ...s.p.at(-1)]],
                  points: [s.p.flat()],
                },
              };
        pdf.annotationStorage.setValue(`${pdfjs.AnnotationEditorPrefix || 'pdfjs_internal_editor_'}otp${i}`, {
          ...own,
          color: [1, 3, 5].map((k) => parseInt(s.c.slice(k, k + 2), 16)),
          opacity: s.o,
          rect: frame(s),
          pageIndex: s.n - 1,
          rotation: 0,
        });
      });
      return new Uint8Array(await pdf.saveDocument());
    } finally {
      pdf.destroy();
    }
  }
  async finish() {
    const b = await this.bytes();
    this.close();
    this.dirty = false;
    this.strokes = [];
    this.glass = null;
    return b;
  }
}
