import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import type { LoadOptions } from '../../viewer-sdk';
import { imageToPdfBytes, isRenderable } from '../../viewer-sdk';
import { useStore } from '../state/store';
import { docUrl, uploadDoc, ApiError } from '../api/client';
import { usePdfViewer } from '../hooks/usePdfViewer';
import { toDocFormat, imageMime, downloadBytes, baseName } from '../util';
import { useToast } from './Toasts';
import { Toolbar } from './Toolbar';
import { ThumbnailRail } from './ThumbnailRail';
import { FallbackPanel } from './FallbackPanel';
import { IconChevronLeft, IconDownload } from './icons';

const ZOOM_STEP = 0.2;

export function ViewerScreen() {
  const { state, dispatch } = useStore();
  const toast = useToast();
  const [scanBusy, setScanBusy] = useState(false);
  const doc = state.selected!;
  const token = state.auth?.token ?? '';
  const format = toDocFormat(doc.format);
  const renderable = isRenderable(format);

  // Only IMAGES need a byte fetch (to normalize into a 1-page PDF for the data load).
  // PDFs load by URL (range-streamed 206 + JWT header) and thumbnails stream from the
  // same range-loaded doc — so no full download happens up front.
  const [docBytes, setDocBytes] = useState<Uint8Array | null>(null);
  const [normError, setNormError] = useState<string | null>(null);

  useEffect(() => {
    if (format !== 'png' && format !== 'jpg') return;
    let cancelled = false;
    setDocBytes(null);
    setNormError(null);
    (async () => {
      try {
        const res = await fetch(docUrl(doc.id), { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) {
          if (res.status === 401) dispatch({ type: 'sessionExpired' });
          throw new Error(`fetch ${res.status}`);
        }
        const raw = new Uint8Array(await res.arrayBuffer());
        if (cancelled) return;
        const pdf = await imageToPdfBytes(raw, imageMime(format));
        if (!cancelled) setDocBytes(pdf);
      } catch (e) {
        if (!cancelled) setNormError(e instanceof Error ? e.message : 'load failed');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc.id, format, token, dispatch]);

  // Build LoadOptions: PDFs by URL (206 + JWT); images by normalized data.
  const loadOptions: LoadOptions | null = useMemo(() => {
    if (!renderable) return null;
    if (format === 'pdf') {
      return { url: docUrl(doc.id), httpHeaders: { Authorization: `Bearer ${token}` } };
    }
    // image → normalized 1-page PDF bytes
    return docBytes ? { data: docBytes } : null;
  }, [renderable, format, doc.id, token, docBytes]);

  const { hostRef, state: vstate, api } = usePdfViewer(loadOptions);

  const onDownload = useCallback(() => {
    // download the original bytes
    fetch(docUrl(doc.id), { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.blob())
      .then((b) => downloadBytes(b, doc.display_name, b.type || 'application/octet-stream'))
      .catch(() => {});
  }, [doc.id, doc.display_name, token]);

  const onScanDownload = useCallback(async () => {
    setScanBusy(true);
    try {
      const bytes = await api.exportScan();
      downloadBytes(bytes, `${baseName(doc.display_name)}-scan.pdf`);
      toast.push({ kind: 'success', message: 'Downloaded flattened scan.' });
    } catch {
      toast.push({ kind: 'error', message: 'Could not produce scan.' });
    } finally {
      setScanBusy(false);
    }
  }, [api, doc.display_name, toast]);

  // Toolbar "Upload" adds a NEW document to the library (previously mis-wired to go-to-list,
  // which made it look like a back button).
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const onUploadNew = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const row = await uploadDoc(file, file.name);
        toast.push({
          kind: 'success',
          message: `Uploaded "${file.name}" to the library.`,
          action: { label: 'Open', onClick: () => dispatch({ type: 'openViewer', doc: row }) },
        });
      } catch (err) {
        const e2 = err as ApiError;
        toast.push({ kind: 'error', message: e2.kind === 'tooLarge' ? 'File too large.' : 'Upload failed.' });
      }
    },
    [toast, dispatch],
  );

  // Keyboard nav: arrows page, Esc goes back.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') api.next();
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') api.prev();
      else if (e.key === 'Escape') dispatch({ type: 'goList' });
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [api, dispatch]);

  const loading = renderable && !vstate.ready && !vstate.error && !normError;

  return (
    <div className="screen viewer-screen">
      <header className="app-header">
        <button className="go-back" onClick={() => dispatch({ type: 'goList' })} aria-label="Go back to list">
          <IconChevronLeft width={18} height={18} /> Go Back
        </button>
        <span className="app-header-title">{doc.display_name}</span>
        <div className="viewer-header-actions">
          {renderable && (
            <button
              className="btn-secondary"
              onClick={onScanDownload}
              disabled={!vstate.ready || scanBusy}
              title="Download a flattened, image-only (scanned) copy"
            >
              <IconDownload /> {scanBusy ? 'Preparing…' : 'Download scan'}
            </button>
          )}
          <button className="btn-primary" onClick={onDownload}>
            <IconDownload /> Quick Download
          </button>
        </div>
      </header>
      <input ref={uploadRef} type="file" hidden onChange={onUploadNew} aria-hidden="true" />

      {renderable && (
        <Toolbar
          page={vstate.page}
          total={vstate.total}
          percent={vstate.percent}
          fitMode={vstate.fitMode}
          scrollMode={vstate.scrollMode}
          canZoomOut={vstate.scale > 0.25}
          canZoomIn={vstate.scale < 5}
          onScrollMode={api.setScrollMode}
          onPrint={api.print}
          onDownload={onDownload}
          onEdit={() => dispatch({ type: 'openEditor', doc })}
          onRotateCurrent={() => api.rotate('cw')}
          onUpload={() => uploadRef.current?.click()}
          onPrev={api.prev}
          onNext={api.next}
          onJump={api.goTo}
          onFit={(m) => (m === 'width' ? api.fitWidth() : api.fitPage())}
          onZoomOut={() => api.zoomBy(-ZOOM_STEP)}
          onZoomIn={() => api.zoomBy(ZOOM_STEP)}
          onRotateLeft={() => api.rotate('ccw')}
          onRotateRight={() => api.rotate('cw')}
        />
      )}

      <div className="viewer-body">
        {renderable && <ThumbnailRail thumbs={vstate.thumbs} current={vstate.page} onJump={api.goTo} />}

        <div className="canvas-area">
          {!renderable && <FallbackPanel name={doc.display_name} onDownload={onDownload} />}

          {renderable && (
            <>
              <div className="pdf-host" ref={hostRef} />

              {loading && (
                <div className="viewer-loading" role="status" aria-live="polite">
                  <div className="spinner" />
                  <p>Loading…</p>
                  {vstate.loadPct != null && (
                    <div className="progress-bar" aria-label={`Loading ${vstate.loadPct}%`}>
                      <div className="progress-fill" style={{ width: `${vstate.loadPct}%` }} />
                    </div>
                  )}
                </div>
              )}

              {(vstate.error || normError) && (
                <div className="viewer-error" role="alert">
                  <h2>Could not display this document</h2>
                  <p>{vstate.error?.kind === 'auth' ? 'Session expired.' : vstate.error?.message ?? normError}</p>
                  <div className="viewer-error-actions">
                    <button className="btn-secondary" onClick={api.retry}>
                      Retry
                    </button>
                    <button className="btn-primary" onClick={onDownload}>
                      <IconDownload /> Download
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
