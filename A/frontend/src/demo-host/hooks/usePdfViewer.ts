import { useEffect, useRef, useState, useCallback } from 'react';
import { createPdfViewer } from '../../viewer-sdk';
import type { PdfViewer, LoadOptions, ScrollMode } from '../../viewer-sdk';

export interface ViewerState {
  ready: boolean;
  page: number;
  total: number;
  percent: number;
  scale: number;
  loadPct: number | null; // determinate progress, null = indeterminate
  error: { message: string; kind: 'auth' | 'corrupt' | 'network' } | null;
  fitMode: 'width' | 'page' | null;
  scrollMode: ScrollMode;
  thumbs: string[]; // rail thumbnails, streamed from the viewer's range-loaded doc
}

// React adapter around the vanilla createPdfViewer. Owns the host element ref,
// the SDK instance lifecycle, and mirrors SDK events into React state.
export function usePdfViewer(load: LoadOptions | null) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<PdfViewer | null>(null);
  const [state, setState] = useState<ViewerState>({
    ready: false,
    page: 1,
    total: 0,
    percent: 100,
    scale: 1,
    loadPct: null,
    error: null,
    fitMode: 'width',
    scrollMode: 'continuous',
    thumbs: [],
  });

  useEffect(() => {
    if (!hostRef.current || !load) return;
    const v = createPdfViewer(hostRef.current);
    viewerRef.current = v;
    let cancelled = false;

    const offs = [
      v.on('ready', (e) => {
        if (e.type !== 'ready') return;
        setState((s) => ({ ...s, ready: true, total: e.total, error: null, thumbs: [] }));
        // Stream rail thumbnails from the SAME range-loaded doc (no extra full download).
        void (async () => {
          const out: string[] = [];
          for (let i = 1; i <= e.total; i++) {
            if (cancelled) return;
            try {
              out.push(await v.thumbnail(i, 100));
              if (!cancelled) setState((s) => ({ ...s, thumbs: [...out] }));
            } catch {
              return;
            }
          }
        })();
      }),
      v.on('pagechange', (e) => {
        if (e.type === 'pagechange') setState((s) => ({ ...s, page: e.page, total: e.total }));
      }),
      v.on('zoom', (e) => {
        if (e.type === 'zoom') setState((s) => ({ ...s, percent: e.percent, scale: e.scale }));
      }),
      v.on('loadprogress', (e) => {
        if (e.type === 'loadprogress') {
          const pct = e.total > 0 ? Math.min(100, Math.round((e.loaded / e.total) * 100)) : null;
          setState((s) => ({ ...s, loadPct: pct }));
        }
      }),
      v.on('error', (e) => {
        if (e.type === 'error') setState((s) => ({ ...s, error: { message: e.error.message, kind: e.kind } }));
      }),
    ];

    v.load(load).catch(() => {
      /* error surfaced via event */
    });

    return () => {
      cancelled = true;
      offs.forEach((off) => off());
      v.destroy();
      viewerRef.current = null;
      setState((s) => ({ ...s, ready: false, error: null, total: 0, page: 1, thumbs: [] }));
    };
  }, [load]);

  const api = {
    next: useCallback(() => viewerRef.current?.next(), []),
    prev: useCallback(() => viewerRef.current?.prev(), []),
    goTo: useCallback((n: number) => viewerRef.current?.goTo(n), []),
    zoomBy: useCallback((step: number) => viewerRef.current?.zoomBy(step), []),
    rotate: useCallback((dir: 'cw' | 'ccw') => viewerRef.current?.rotate(dir), []),
    fitWidth: useCallback(() => {
      viewerRef.current?.fitWidth();
      setState((s) => ({ ...s, fitMode: 'width' }));
    }, []),
    fitPage: useCallback(() => {
      viewerRef.current?.fitPage();
      setState((s) => ({ ...s, fitMode: 'page' }));
    }, []),
    setScrollMode: useCallback((m: ScrollMode) => {
      viewerRef.current?.setScrollMode(m);
      setState((s) => ({ ...s, scrollMode: m }));
    }, []),
    print: useCallback(() => viewerRef.current?.print(), []),
    exportBytes: useCallback(() => viewerRef.current?.export() ?? Promise.reject(new Error('no viewer')), []),
    exportScan: useCallback(() => viewerRef.current?.exportScan() ?? Promise.reject(new Error('no viewer')), []),
    retry: useCallback(() => {
      if (load && viewerRef.current) {
        setState((s) => ({ ...s, error: null }));
        viewerRef.current.load(load).catch(() => {});
      }
    }, [load]),
  };

  return { hostRef, state, api };
}
