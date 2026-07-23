import * as pdfjs from 'pdfjs-dist';
import { PDFDocument } from 'pdf-lib';
import type { LoadOptions, PdfViewer, RotateDir, ScrollMode, ViewerEvent } from './types';
import { ensureWorker } from './worker';
import { createEmitter } from './emitter';
import { renderPageToCanvas, renderHighlightLayer, renderThumbnail } from './render';

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 5;
const DEFAULT_CHUNK = 65536;

// createPdfViewer(host): pdf.js render into `host`, range-streamed URL load or in-memory data,
// zoom / fit / rotate / nav, continuous|spread scroll, events, export, print, destroy.
export function createPdfViewer(host: HTMLElement): PdfViewer {
  ensureWorker();

  const emitter = createEmitter();
  const scroller = document.createElement('div');
  scroller.className = 'pdf-scroller';
  scroller.setAttribute('role', 'document');
  host.appendChild(scroller);

  let doc: pdfjs.PDFDocumentProxy | null = null;
  let loadingTask: pdfjs.PDFDocumentLoadingTask | null = null;
  let total = 0;
  let current = 1;
  let scale = 1;
  let rotation = 0; // whole-document rotation delta, multiples of 90
  let scrollMode: ScrollMode = 'continuous';
  let rawBytes: Uint8Array | null = null; // for export() when loaded by data
  let sourceUrl: LoadOptions | null = null;
  // per-page rendered wrapper elements, index 0-based
  const pageEls: HTMLDivElement[] = [];
  let destroyed = false;

  function emit(e: ViewerEvent) {
    emitter.emit(e);
  }

  function classifyError(err: unknown): 'auth' | 'corrupt' | 'network' {
    const name = (err as { name?: string })?.name ?? '';
    const status = (err as { status?: number })?.status;
    const msg = String((err as { message?: string })?.message ?? err);
    if (status === 401 || status === 403 || /unauthor/i.test(msg)) return 'auth';
    if (name === 'InvalidPDFException' || /invalid pdf|corrupt/i.test(msg)) return 'corrupt';
    return 'network';
  }

  async function load(o: LoadOptions): Promise<void> {
    sourceUrl = o;
    rawBytes = o.data ? o.data.slice() : null;
    try {
      const params: Record<string, unknown> = {
        rangeChunkSize: o.rangeChunkSize ?? DEFAULT_CHUNK,
      };
      if (o.data) {
        params.data = o.data.slice();
      } else if (o.url) {
        params.url = o.url;
        params.httpHeaders = o.httpHeaders;
        params.withCredentials = false;
        // Force pure HTTP-Range mode: fetch page 1's bytes via 206 and defer the rest,
        // instead of streaming the whole file up front. This is what makes a linearized
        // big.pdf show page 1 before full download. Requires server Accept-Ranges (backend does).
        params.disableAutoFetch = true;
        params.disableStream = true;
      } else {
        throw new Error('load: need url or data');
      }
      loadingTask = pdfjs.getDocument(params as Parameters<typeof pdfjs.getDocument>[0]);
      loadingTask.onProgress = (p: { loaded: number; total: number }) => {
        emit({ type: 'loadprogress', loaded: p.loaded, total: p.total });
      };
      doc = await loadingTask.promise;
      total = doc.numPages;
      current = 1;
      buildPageShells();
      emit({ type: 'ready', total });
      await renderVisible();
      emit({ type: 'pagechange', page: current, total });
    } catch (err) {
      emit({ type: 'error', error: err instanceof Error ? err : new Error(String(err)), kind: classifyError(err) });
      throw err;
    }
  }

  function buildPageShells() {
    scroller.innerHTML = '';
    pageEls.length = 0;
    scroller.dataset.mode = scrollMode;
    for (let i = 0; i < total; i++) {
      const wrap = document.createElement('div');
      wrap.className = 'pdf-page';
      wrap.dataset.page = String(i + 1);
      const canvas = document.createElement('canvas');
      const hl = document.createElement('div');
      hl.className = 'pdf-highlight-layer';
      hl.style.position = 'absolute';
      hl.style.left = '0';
      hl.style.top = '0';
      wrap.appendChild(canvas);
      wrap.appendChild(hl);
      scroller.appendChild(wrap);
      pageEls[i] = wrap;
    }
  }

  async function renderPage(index0: number) {
    if (!doc) return;
    const wrap = pageEls[index0];
    if (!wrap || wrap.dataset.rendered === `${scale}:${rotation}`) return;
    const page = await doc.getPage(index0 + 1);
    const canvas = wrap.querySelector('canvas') as HTMLCanvasElement;
    const hl = wrap.querySelector('.pdf-highlight-layer') as HTMLDivElement;
    await renderPageToCanvas(page, scale, rotation, canvas);
    await renderHighlightLayer(page, scale, rotation, hl);
    wrap.dataset.rendered = `${scale}:${rotation}`;
  }

  async function renderVisible() {
    // Simple strategy: render current page + neighbors. Continuous shows all lazily on scroll,
    // but rendering the whole doc up front is fine for our sample sizes.
    // ponytail: eager-render all pages; virtualize only if a huge doc measurably janks.
    for (let i = 0; i < total; i++) await renderPage(i);
  }

  function invalidateRenders() {
    for (const el of pageEls) delete el.dataset.rendered;
  }

  function setActivePage(n: number) {
    const clamped = Math.min(Math.max(1, n), total || 1);
    if (clamped === current) return;
    current = clamped;
    emit({ type: 'pagechange', page: current, total });
  }

  function scrollToPage(n: number) {
    const el = pageEls[n - 1];
    if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  // Track the page nearest the top of the scroller as the "current" page.
  scroller.addEventListener('scroll', () => {
    if (!total) return;
    let best = 1;
    let bestDist = Infinity;
    const top = scroller.scrollTop;
    for (let i = 0; i < pageEls.length; i++) {
      const dist = Math.abs(pageEls[i].offsetTop - top);
      if (dist < bestDist) {
        bestDist = dist;
        best = i + 1;
      }
    }
    setActivePage(best);
  });

  function applyScaleZoomEvent() {
    emit({ type: 'zoom', scale, percent: Math.round(scale * 100) });
  }

  function zoom(s: number) {
    scale = Math.min(Math.max(s, ZOOM_MIN), ZOOM_MAX);
    invalidateRenders();
    void renderVisible();
    applyScaleZoomEvent();
  }

  function zoomBy(step: number) {
    zoom(scale + step);
  }

  function fitWidth() {
    if (!doc) return;
    void doc.getPage(current).then((page) => {
      const vp = page.getViewport({ scale: 1, rotation });
      const avail = scroller.clientWidth - 32;
      zoom(avail / vp.width);
    });
  }

  function fitPage() {
    if (!doc) return;
    void doc.getPage(current).then((page) => {
      const vp = page.getViewport({ scale: 1, rotation });
      const availW = scroller.clientWidth - 32;
      const availH = scroller.clientHeight - 32;
      zoom(Math.min(availW / vp.width, availH / vp.height));
    });
  }

  function rotate(dir: RotateDir) {
    rotation = (((rotation + (dir === 'cw' ? 90 : 270)) % 360) + 360) % 360;
    invalidateRenders();
    void renderVisible();
  }

  function goTo(n: number) {
    setActivePage(n);
    scrollToPage(current);
  }

  function next() {
    goTo(current + 1);
  }

  function prev() {
    goTo(current - 1);
  }

  function setScrollMode(m: ScrollMode) {
    scrollMode = m;
    scroller.dataset.mode = m;
  }

  async function exportBytes(): Promise<Uint8Array> {
    if (rawBytes) return rawBytes.slice();
    if (doc) {
      const data = await doc.getData(); // current bytes as loaded
      return data;
    }
    if (sourceUrl?.url) {
      const res = await fetch(sourceUrl.url, { headers: sourceUrl.httpHeaders });
      return new Uint8Array(await res.arrayBuffer());
    }
    throw new Error('export: nothing loaded');
  }

  async function thumbnail(pageNum: number, width: number): Promise<string> {
    if (!doc) throw new Error('thumbnail: no doc loaded');
    const page = await doc.getPage(pageNum); // range-fetches this page's bytes on demand (206)
    return renderThumbnail(page, width);
  }

  // Flattened "scan" export: rasterize each page to an image and rebuild a new,
  // image-only PDF. Produces an "imaged" document (no selectable text / hidden layers) —
  // matches enterprise "scan download" and is safe to share after redaction.
  async function exportScan(): Promise<Uint8Array> {
    if (!doc) throw new Error('scan: no doc loaded');
    const out = await PDFDocument.create();
    const SCALE = 2; // rasterization quality (device pixels per point)
    for (let i = 1; i <= total; i++) {
      const page = await doc.getPage(i);
      const canvas = document.createElement('canvas');
      await renderPageToCanvas(page, SCALE, rotation, canvas);
      const b64 = canvas.toDataURL('image/png').split(',')[1];
      const png = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const img = await out.embedPng(png);
      const vp1 = page.getViewport({ scale: 1, rotation });
      const p = out.addPage([vp1.width, vp1.height]);
      p.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    }
    return out.save();
  }

  function print() {
    // Browser print of the rendered document. The host applies print CSS that shows
    // only the pdf canvas; window.print() drives the OS dialog.
    if (typeof window !== 'undefined') window.print();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    emitter.clear();
    loadingTask?.destroy();
    doc?.destroy();
    doc = null;
    if (scroller.parentElement === host) host.removeChild(scroller);
  }

  return {
    load,
    zoom,
    zoomBy,
    fitWidth,
    fitPage,
    rotate,
    goTo,
    next,
    prev,
    setScrollMode,
    thumbnail,
    export: exportBytes,
    exportScan,
    print,
    on: emitter.on,
    destroy,
  };
}
