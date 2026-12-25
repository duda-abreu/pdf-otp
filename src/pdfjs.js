import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
const V = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = V + 'pdf.worker.min.mjs';
export { pdfjs, V };
export const OPTS = {
  cMapUrl: V + 'cmaps/',
  cMapPacked: true,
  standardFontDataUrl: V + 'standard_fonts/',
  wasmUrl: V + 'wasm/',
  iccUrl: V + 'iccs/',
  isEvalSupported: false,
  verbosity: 0,
};
let worker;
const wk = () => (worker ||= new pdfjs.PDFWorker());
export async function openPdf(bytes, o = {}) {
  const { onPassword, onProgress, ...rest } = o;
  const t = pdfjs.getDocument({ data: bytes.slice(), worker: wk(), ...OPTS, ...rest });
  if (onPassword)
    t.onPassword = (cb, reason) => onPassword(reason === 2).then((p) => (p == null ? t.destroy() : cb(p)));
  return t.promise;
}
export async function renderPage(pdf, n, scale, o = {}) {
  const p = await pdf.getPage(n),
    vp = p.getViewport({ scale }),
    c = document.createElement('canvas');
  c.width = Math.ceil(vp.width);
  c.height = Math.ceil(vp.height);
  await p.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp, background: '#fff', ...o })
    .promise;
  return c;
}
export const toBlob = (c, type = 'image/png', q = 0.92) => new Promise((r) => c.toBlob(r, type, q));
