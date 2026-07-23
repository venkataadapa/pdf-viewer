import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { createPdfEditor, imageToPdfBytes } from '../../viewer-sdk';
import type { PdfEditor } from '../../viewer-sdk';
import * as pdfjs from 'pdfjs-dist';
import { ensureWorker } from '../../viewer-sdk/worker';
import { useStore } from '../state/store';
import { docUrl, updateDoc, ApiError } from '../api/client';
import { useToast } from './Toasts';
import { toDocFormat, imageMime, downloadBytes, baseName } from '../util';
import {
  IconChevronLeft, IconUpload, IconTrash, IconRotateCcw, IconRotateCw,
  IconExtract, IconUndo, IconRedo, IconCopy, IconPaste, IconDownload,
} from './icons';

// local one-off swap glyph — ponytail: inline, not worth a shared icon
function IconSwap() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 4 3 8l4 4" /><path d="M3 8h13" /><path d="m17 20 4-4-4-4" /><path d="M21 16H8" />
    </svg>
  );
}

async function pageCountOf(bytes: Uint8Array): Promise<number> {
  ensureWorker();
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const n = doc.numPages;
  doc.destroy();
  return n;
}

export function EditorScreen() {
  const { state, dispatch } = useStore();
  const toast = useToast();
  const doc = state.selected!;
  const token = state.auth?.token ?? '';
  const format = toDocFormat(doc.format);

  const editorRef = useRef<PdfEditor | null>(null);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<number[]>([]);
  const [lastAnchor, setLastAnchor] = useState<number | null>(null);
  const [historyTick, setHistoryTick] = useState(0); // bump to re-read canUndo/canRedo
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null); // original-array insertion point
  const importRef = useRef<HTMLInputElement | null>(null);

  const refreshThumbs = useCallback(async () => {
    const ed = editorRef.current;
    if (!ed) return;
    const urls = await ed.getThumbnails(140);
    setThumbs(urls);
  }, []);

  const bump = useCallback(() => {
    setHistoryTick((t) => t + 1);
    void refreshThumbs();
  }, [refreshThumbs]);

  // Load the document into a fresh editor. Images normalize to a 1-page PDF first.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setThumbs([]);
    setSelected([]);
    const ed = createPdfEditor();
    editorRef.current = ed;
    (async () => {
      try {
        const res = await fetch(docUrl(doc.id), { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) {
          if (res.status === 401) dispatch({ type: 'sessionExpired' });
          throw new Error(`fetch ${res.status}`);
        }
        let bytes: Uint8Array = new Uint8Array(await res.arrayBuffer());
        if (format === 'png' || format === 'jpg') bytes = await imageToPdfBytes(bytes, imageMime(format));
        const n = await pageCountOf(bytes);
        if (cancelled) return;
        ed.loadInitial(bytes, n);
        await refreshThumbs();
        if (!cancelled) setLoading(false);
      } catch {
        if (!cancelled) {
          setLoading(false);
          toast.push({ kind: 'error', message: 'Could not open document for editing.' });
        }
      }
    })();
    return () => {
      cancelled = true;
      ed.destroy();
      editorRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  const ed = editorRef.current;
  const pageCount = thumbs.length;
  const canUndo = ed?.canUndo() ?? false;
  const canRedo = ed?.canRedo() ?? false;
  void historyTick; // dependency for the reads above

  const hasSel = selected.length > 0;
  const clipboardHas = (ed?.getState().clipboard.length ?? 0) > 0;
  const deleteWouldEmpty = hasSel && pageCount - selected.length < 1;

  // ---- selection ----
  function onThumbClick(i: number, e: React.MouseEvent) {
    if (e.shiftKey && lastAnchor != null) {
      const [a, b] = [Math.min(lastAnchor, i), Math.max(lastAnchor, i)];
      const range = Array.from({ length: b - a + 1 }, (_, k) => a + k);
      setSelected(range);
    } else if (e.ctrlKey || e.metaKey) {
      setSelected((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]));
      setLastAnchor(i);
    } else {
      setSelected([i]);
      setLastAnchor(i);
    }
  }

  // ---- ops ----
  const dispatchOp = useCallback(
    (fn: () => void) => {
      fn();
      bump();
    },
    [bump],
  );

  function onDelete() {
    if (!ed || !hasSel || deleteWouldEmpty) return;
    const n = selected.length;
    dispatchOp(() => ed.dispatch({ kind: 'DELETE', indices: selected }));
    setSelected([]);
    toast.push({ kind: 'success', message: `Deleted ${n} page${n === 1 ? '' : 's'}.` });
  }
  function onRotate(dir: 'cw' | 'ccw') {
    if (!ed || !hasSel) return;
    dispatchOp(() => ed.dispatch({ kind: 'ROTATE', indices: selected, dir }));
  }
  function onSwap() {
    if (!ed || selected.length !== 2) return;
    const [i, j] = [...selected].sort((a, b) => a - b);
    dispatchOp(() => ed.dispatch({ kind: 'SWAP', i, j }));
    setSelected([]);
    toast.push({ kind: 'info', message: `Swapped pages ${i + 1} and ${j + 1}.` });
  }
  function onCopy() {
    if (!ed || !hasSel) return;
    ed.dispatch({ kind: 'COPY', indices: selected });
    setHistoryTick((t) => t + 1); // clipboard state changed (enables Paste)
    toast.push({ kind: 'info', message: `Copied ${selected.length} page${selected.length === 1 ? '' : 's'}. Select where to paste, then Paste.` });
  }
  function onPaste() {
    if (!ed || !clipboardHas) return;
    const n = ed.getState().clipboard.length;
    const at = hasSel ? Math.max(...selected) + 1 : pageCount;
    dispatchOp(() => ed.dispatch({ kind: 'PASTE', atIndex: at }));
    toast.push({ kind: 'success', message: `Pasted ${n} page${n === 1 ? '' : 's'}.` });
  }
  function onUndo() {
    if (!ed) return;
    ed.undo();
    bump();
    setSelected([]);
  }
  function onRedo() {
    if (!ed) return;
    ed.redo();
    bump();
    setSelected([]);
  }

  async function onImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !ed) return;
    const raw = new Uint8Array(await file.arrayBuffer());
    const fmt = toDocFormat(file.type || file.name.split('.').pop() || '');
    let bytes: Uint8Array = raw;
    if (fmt === 'png' || fmt === 'jpg') bytes = await imageToPdfBytes(raw, imageMime(fmt));
    else if (fmt !== 'pdf') {
      toast.push({ kind: 'error', message: 'Only PDFs and images can be imported.' });
      return;
    }
    const n = await pageCountOf(bytes);
    const at = hasSel ? Math.max(...selected) + 1 : pageCount;
    ed.importPdf(bytes, n, at);
    bump();
    toast.push({ kind: 'success', message: `Imported ${n} page${n === 1 ? '' : 's'} from "${file.name}".` });
  }

  async function onExport() {
    if (!ed) return;
    setBusyMsg('Exporting…');
    try {
      const bytes = await ed.export();
      downloadBytes(bytes, `${baseName(doc.display_name)}-edited.pdf`);
      toast.push({ kind: 'success', message: 'Exported edited PDF.' });
    } catch {
      toast.push({ kind: 'error', message: 'Export failed.' });
    } finally {
      setBusyMsg(null);
    }
  }

  async function onExtract() {
    if (!ed || !hasSel) return;
    setBusyMsg('Extracting…');
    try {
      const bytes = await ed.extractSelection(selected);
      downloadBytes(bytes, `${baseName(doc.display_name)}-extract.pdf`);
      toast.push({ kind: 'success', message: `Extracted ${selected.length} page(s).` });
    } catch {
      toast.push({ kind: 'error', message: 'Extract failed.' });
    } finally {
      setBusyMsg(null);
    }
  }

  async function onUploadBack() {
    if (!ed) return;
    setBusyMsg('Saving…');
    try {
      const bytes = await ed.export();
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      const row = await updateDoc(doc.id, blob); // update the SAME document; server snapshots a version
      toast.push({
        kind: 'success',
        message: `Saved changes to "${doc.display_name}" (new version kept in history).`,
        action: { label: 'Open', onClick: () => dispatch({ type: 'openViewer', doc: row }) },
      });
    } catch (err) {
      const e = err as ApiError;
      toast.push({ kind: 'error', message: e.kind === 'tooLarge' ? 'Edited file too large.' : 'Save failed.' });
    } finally {
      setBusyMsg(null);
    }
  }

  // ---- keyboard: Ctrl+Z / Ctrl+Y ----
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'z') {
          e.preventDefault();
          onUndo();
        } else if (e.key === 'y') {
          e.preventDefault();
          onRedo();
        }
      } else if (e.key === 'Escape') {
        dispatch({ type: 'goList' });
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ed]);

  // ---- drag-reorder ----
  const dragIndex = useRef<number | null>(null);
  function onDragStart(i: number, e: React.DragEvent) {
    // if the dragged tile isn't in the selection, drag just it
    dragIndex.current = i;
    if (!selected.includes(i)) setSelected([i]);
    // HTML5 DnD needs a dataTransfer payload or `drop` won't fire reliably (Firefox
    // won't even start the drag). This is why real-mouse reorder appeared broken.
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', String(i));
    } catch {
      /* some browsers restrict setData outside user gesture — ignore */
    }
  }
  function onDragOverTile(i: number, e: React.DragEvent) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    // drop before i, or after i if the pointer is on the right half → original-array coord
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = e.clientX - rect.left > rect.width / 2;
    setDropIndex(after ? i + 1 : i);
  }
  function onDropTile() {
    const target = dropIndex;
    dragIndex.current = null;
    setDropIndex(null);
    if (!ed || target == null) return;
    const indices = selected.length ? selected : [];
    if (indices.length === 0) return;
    // MOVE.toIndex is in ORIGINAL-array coordinates (index to land before, 0..length).
    dispatchOp(() => ed.dispatch({ kind: 'MOVE', indices, toIndex: target }));
    setSelected([]);
  }

  const gridTiles = useMemo(() => {
    if (loading) {
      return Array.from({ length: 6 }).map((_, i) => <div key={`sk${i}`} className="edit-tile edit-skeleton" />);
    }
    return thumbs.map((src, i) => {
      const isSel = selected.includes(i);
      return (
        <div key={i} className="edit-tile-wrap">
          {dropIndex === i && <div className="drop-indicator" aria-hidden="true" />}
          <div
            className={`edit-tile ${isSel ? 'edit-tile-selected' : ''}`}
            role="button"
            tabIndex={0}
            aria-pressed={isSel}
            aria-label={`Page ${i + 1}${isSel ? ', selected' : ''}`}
            draggable
            onClick={(e) => onThumbClick(i, e)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onThumbClick(i, e as unknown as React.MouseEvent);
              }
            }}
            onDragStart={(e) => onDragStart(i, e)}
            onDragOver={(e) => onDragOverTile(i, e)}
            onDrop={onDropTile}
          >
            {isSel && <span className="edit-tile-check" aria-hidden="true">✓</span>}
            <img src={src} alt={`Page ${i + 1}`} draggable={false} />
            <span className="edit-tile-num">{i + 1}</span>
          </div>
          {dropIndex === i + 1 && i === thumbs.length - 1 && <div className="drop-indicator" aria-hidden="true" />}
        </div>
      );
    });
  }, [loading, thumbs, selected, dropIndex]);

  return (
    <div className="screen editor-screen">
      <header className="app-header">
        <button className="go-back" onClick={() => dispatch({ type: 'goList' })} aria-label="Go back to list">
          <IconChevronLeft width={18} height={18} /> Go Back
        </button>
        <span className="app-header-title">Editing: {doc.display_name}</span>
        <div className="editor-header-actions">
          <button className="btn-secondary" onClick={onUploadBack} disabled={loading || !!busyMsg}>
            <IconUpload /> {busyMsg === 'Saving…' ? 'Saving…' : 'Save'}
          </button>
          <button className="btn-primary" onClick={onExport} disabled={loading || !!busyMsg}>
            <IconDownload /> {busyMsg === 'Exporting…' ? 'Exporting…' : 'Export PDF'}
          </button>
        </div>
      </header>

      <div className="edit-toolbar" role="toolbar" aria-label="Editor controls">
        <button className="icon-btn labeled" aria-label="Import file (merge)" title="Import a PDF or image and merge its pages" onClick={() => importRef.current?.click()}>
          <IconUpload /><span className="btn-label">Import</span>
          <input ref={importRef} type="file" accept="application/pdf,image/png,image/jpeg" hidden onChange={onImport} />
        </button>
        <span className="toolbar-sep" aria-hidden="true" />
        <button className="icon-btn labeled" aria-label="Delete selected pages" title={deleteWouldEmpty ? 'Cannot delete all pages' : 'Delete selected pages'} onClick={onDelete} disabled={!hasSel || deleteWouldEmpty}>
          <IconTrash /><span className="btn-label">Delete</span>
        </button>
        <button className="icon-btn labeled" aria-label="Rotate selected left" title="Rotate selected pages left" onClick={() => onRotate('ccw')} disabled={!hasSel}>
          <IconRotateCcw /><span className="btn-label">Rotate L</span>
        </button>
        <button className="icon-btn labeled" aria-label="Rotate selected right" title="Rotate selected pages right" onClick={() => onRotate('cw')} disabled={!hasSel}>
          <IconRotateCw /><span className="btn-label">Rotate R</span>
        </button>
        <button className="icon-btn labeled" aria-label="Swap the two selected pages" title="Select exactly two pages, then swap their positions" onClick={onSwap} disabled={selected.length !== 2}>
          <IconSwap /><span className="btn-label">Swap</span>
        </button>
        <button className="icon-btn labeled" aria-label="Extract selected pages to a new PDF" title="Download the selected pages as a new PDF" onClick={onExtract} disabled={!hasSel || !!busyMsg}>
          <IconExtract /><span className="btn-label">Extract</span>
        </button>
        <span className="toolbar-sep" aria-hidden="true" />
        <button className="icon-btn labeled" aria-label="Copy selected pages" title="Copy selected pages to the clipboard" onClick={onCopy} disabled={!hasSel}>
          <IconCopy /><span className="btn-label">Copy</span>
        </button>
        <button className="icon-btn labeled" aria-label="Paste pages" title={clipboardHas ? 'Paste copied pages after the selection' : 'Copy pages first'} onClick={onPaste} disabled={!clipboardHas}>
          <IconPaste /><span className="btn-label">Paste{clipboardHas ? ` (${ed?.getState().clipboard.length})` : ''}</span>
        </button>
        <span className="toolbar-sep" aria-hidden="true" />
        <button className="icon-btn labeled" aria-label="Undo" title="Undo (Ctrl+Z)" onClick={onUndo} disabled={!canUndo}>
          <IconUndo /><span className="btn-label">Undo</span>
        </button>
        <button className="icon-btn labeled" aria-label="Redo" title="Redo (Ctrl+Y)" onClick={onRedo} disabled={!canRedo}>
          <IconRedo /><span className="btn-label">Redo</span>
        </button>
        <span className="edit-selcount">
          {hasSel
            ? `${selected.length} of ${pageCount} selected`
            : `${pageCount} page${pageCount === 1 ? '' : 's'} · click to select, drag to reorder`}
        </span>
      </div>

      <div className="edit-grid" onDragOver={(e) => e.preventDefault()}>
        {gridTiles}
      </div>
    </div>
  );
}
