import * as pdfjs from 'pdfjs-dist';
import type { EditorAction, EditorState, PageRef, PdfEditor } from '../types';
import { ensureWorker } from '../worker';
import { renderThumbnail } from '../render';
import { reduce } from './model';
import { exportPdf } from './export';

// createPdfEditor: owns sources Map + srcId allocation, registers bytes BEFORE dispatch,
// history (past/future), canUndo/canRedo, DELETE-to-zero guard at facade, getThumbnails,
// extractSelection.
export function createPdfEditor(): PdfEditor {
  ensureWorker();

  const sources = new Map<string, Uint8Array>();
  let srcCounter = 0;
  let state: EditorState = { pages: [], clipboard: [] };
  const past: EditorState[] = [];
  const future: EditorState[] = [];
  // srcId → loaded pdf.js doc, for thumbnail rendering (lazy, cached).
  const docCache = new Map<string, Promise<pdfjs.PDFDocumentProxy>>();

  function registerSource(bytes: Uint8Array): string {
    const id = `s${srcCounter++}`;
    sources.set(id, bytes);
    return id;
  }

  function getDoc(srcId: string): Promise<pdfjs.PDFDocumentProxy> {
    let p = docCache.get(srcId);
    if (!p) {
      const bytes = sources.get(srcId);
      if (!bytes) throw new Error(`editor: no source for ${srcId}`);
      // copy — pdf.js transfers/detaches the buffer it's given.
      p = pdfjs.getDocument({ data: bytes.slice() }).promise;
      docCache.set(srcId, p);
    }
    return p;
  }

  function commit(next: EditorState): void {
    past.push(state);
    future.length = 0;
    state = next;
  }

  function loadInitial(bytes: Uint8Array, pageCount: number): void {
    const id = registerSource(bytes);
    const pages: PageRef[] = [];
    for (let i = 0; i < pageCount; i++) pages.push({ srcId: id, srcPage: i, rotation: 0 });
    state = { pages, clipboard: [] };
    past.length = 0;
    future.length = 0;
  }

  function importPdf(bytes: Uint8Array, pageCount: number, atIndex: number): void {
    const id = registerSource(bytes); // register BEFORE dispatch — export can never miss a source
    const pages: PageRef[] = [];
    for (let i = 0; i < pageCount; i++) pages.push({ srcId: id, srcPage: i, rotation: 0 });
    commit(reduce(state, { kind: 'IMPORT', atIndex, pages }));
  }

  function dispatch(a: EditorAction): void {
    if (a.kind === 'DELETE') {
      // facade guard: refuse a delete that would empty pages (can't export a 0-page PDF).
      const remaining = state.pages.length - new Set(a.indices).size;
      if (remaining < 1) return; // no-op; UI also disables the button
      commit(reduce(state, a));
      return;
    }
    if (a.kind === 'COPY') {
      // clipboard change is not an undoable page mutation — mutate without history churn.
      state = reduce(state, a);
      return;
    }
    commit(reduce(state, a));
  }

  function undo(): void {
    const prev = past.pop();
    if (!prev) return;
    future.push(state);
    state = prev;
  }

  function redo(): void {
    const next = future.pop();
    if (!next) return;
    past.push(state);
    state = next;
  }

  async function doExport(pages: PageRef[]): Promise<Uint8Array> {
    return exportPdf(pages, sources);
  }

  return {
    getState: () => state,
    dispatch,
    registerSource,
    loadInitial,
    importPdf,
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undo,
    redo,
    export: () => doExport(state.pages),
    extractSelection: (indices) => {
      const sel = [...new Set(indices)].sort((a, b) => a - b);
      return doExport(sel.map((i) => state.pages[i]));
    },
    getThumbnails: async (scale = 120) => {
      const urls: string[] = [];
      for (const ref of state.pages) {
        const doc = await getDoc(ref.srcId);
        const page = await doc.getPage(ref.srcPage + 1); // pdf.js pages are 1-based
        urls.push(await renderThumbnail(page, scale, ref.rotation));
      }
      return urls;
    },
    destroy: () => {
      docCache.forEach((p) => p.then((d) => d.destroy()).catch(() => {}));
      docCache.clear();
      sources.clear();
    },
  };
}
