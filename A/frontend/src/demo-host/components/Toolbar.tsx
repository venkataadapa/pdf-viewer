import { useState, useRef, useEffect } from 'react';
import type { ScrollMode } from '../../viewer-sdk';
import {
  IconThumbnails,
  IconPrint,
  IconDownload,
  IconEdit,
  IconUpload,
  IconChevronLeft,
  IconChevronRight,
  IconChevronDown,
  IconZoomOut,
  IconZoomIn,
  IconRotateCcw,
  IconRotateCw,
  IconFitPage,
  IconFitWidth,
  IconCheck,
} from './icons';

export interface ToolbarProps {
  page: number;
  total: number;
  percent: number;
  fitMode: 'width' | 'page' | null;
  scrollMode: ScrollMode;
  canZoomOut: boolean;
  canZoomIn: boolean;
  onScrollMode: (m: ScrollMode) => void;
  onPrint: () => void;
  onDownload: () => void;
  onEdit: () => void;
  onRotateCurrent: () => void;
  onUpload: () => void;
  onPrev: () => void;
  onNext: () => void;
  onJump: (n: number) => void;
  onFit: (mode: 'width' | 'page') => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onRotateLeft: () => void;
  onRotateRight: () => void;
}

// Exact §3.7 slots left→right:
// [thumbnails/scroll-mode ▾] [Print] [Download] [Edit] [Rotate] [Upload]
//   │ Page ‹ [n] › n / N │ [Fit ▾ (width|page)] [Zoom −] [Zoom +] NNN% [Rotate ↺] [Rotate ↻]
export function Toolbar(props: ToolbarProps) {
  const {
    page, total, percent, fitMode, scrollMode,
    canZoomOut, canZoomIn,
    onScrollMode, onPrint, onDownload, onEdit, onRotateCurrent, onUpload,
    onPrev, onNext, onJump, onFit, onZoomOut, onZoomIn, onRotateLeft, onRotateRight,
  } = props;

  const atFirst = page <= 1;
  const atLast = page >= total;

  return (
    <div className="toolbar" role="toolbar" aria-label="Viewer controls">
      <div className="toolbar-group">
        <ScrollModeMenu mode={scrollMode} onSelect={onScrollMode} />
        <button className="icon-btn" aria-label="Print" title="Print" onClick={onPrint}>
          <IconPrint />
        </button>
        <button className="icon-btn" aria-label="Download" title="Download" onClick={onDownload}>
          <IconDownload />
        </button>
        <button className="icon-btn" aria-label="Edit" title="Edit" onClick={onEdit}>
          <IconEdit />
        </button>
        <button className="icon-btn" aria-label="Rotate current page" title="Rotate page" onClick={onRotateCurrent}>
          <IconRotateCw />
        </button>
        <button className="icon-btn" aria-label="Upload" title="Upload" onClick={onUpload}>
          <IconUpload />
        </button>
      </div>

      <span className="toolbar-sep" aria-hidden="true" />

      <div className="toolbar-group">
        <span className="toolbar-label">Page</span>
        <button
          className="icon-btn"
          aria-label="Previous page"
          title="Previous page"
          onClick={onPrev}
          disabled={atFirst}
        >
          <IconChevronLeft />
        </button>
        <PageInput page={page} total={total} onJump={onJump} />
        <button
          className="icon-btn"
          aria-label="Next page"
          title="Next page"
          onClick={onNext}
          disabled={atLast}
        >
          <IconChevronRight />
        </button>
        <span className="toolbar-count" aria-label={`Page ${page} of ${total}`}>
          {page} / {total || 1}
        </span>
      </div>

      <span className="toolbar-sep" aria-hidden="true" />

      <div className="toolbar-group">
        <FitMenu fitMode={fitMode} onFit={onFit} />
        <button className="icon-btn" aria-label="Zoom out" title="Zoom out" onClick={onZoomOut} disabled={!canZoomOut}>
          <IconZoomOut />
        </button>
        <button className="icon-btn" aria-label="Zoom in" title="Zoom in" onClick={onZoomIn} disabled={!canZoomIn}>
          <IconZoomIn />
        </button>
        {/* NNN% is a read-only readout — steppers only, matching reference */}
        <span className="toolbar-percent" aria-live="polite" aria-label={`Zoom ${percent} percent`}>
          {percent}%
        </span>
        <button className="icon-btn" aria-label="Rotate left" title="Rotate left" onClick={onRotateLeft}>
          <IconRotateCcw />
        </button>
        <button className="icon-btn" aria-label="Rotate right" title="Rotate right" onClick={onRotateRight}>
          <IconRotateCw />
        </button>
      </div>
    </div>
  );
}

function PageInput({ page, total, onJump }: { page: number; total: number; onJump: (n: number) => void }) {
  const [val, setVal] = useState(String(page));
  useEffect(() => setVal(String(page)), [page]);
  return (
    <input
      className="page-input"
      aria-label="Go to page"
      value={val}
      onChange={(e) => setVal(e.target.value.replace(/[^0-9]/g, ''))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          const n = Number(val);
          if (n >= 1 && n <= total) onJump(n);
          else setVal(String(page));
        }
      }}
      onBlur={() => {
        const n = Number(val);
        if (n >= 1 && n <= total) onJump(n);
        else setVal(String(page));
      }}
    />
  );
}

function FitMenu({ fitMode, onFit }: { fitMode: 'width' | 'page' | null; onFit: (m: 'width' | 'page') => void }) {
  const [open, setOpen] = useState(false);
  const ref = useMenuClose(() => setOpen(false));
  return (
    <div className="menu-wrap" ref={ref}>
      <button
        className="icon-btn menu-trigger"
        aria-label={`Fit mode: ${fitMode ?? 'none'}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Fit"
        onClick={() => setOpen((o) => !o)}
      >
        {fitMode === 'width' ? <IconFitWidth /> : <IconFitPage />}
        <IconChevronDown width={14} height={14} />
      </button>
      {open && (
        <div className="menu" role="menu">
          <button role="menuitemradio" aria-checked={fitMode === 'width'} onClick={() => { onFit('width'); setOpen(false); }}>
            <IconFitWidth /> Fit width {fitMode === 'width' && <IconCheck width={14} height={14} />}
          </button>
          <button role="menuitemradio" aria-checked={fitMode === 'page'} onClick={() => { onFit('page'); setOpen(false); }}>
            <IconFitPage /> Fit page {fitMode === 'page' && <IconCheck width={14} height={14} />}
          </button>
        </div>
      )}
    </div>
  );
}

function ScrollModeMenu({ mode, onSelect }: { mode: ScrollMode; onSelect: (m: ScrollMode) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useMenuClose(() => setOpen(false));
  return (
    <div className="menu-wrap" ref={ref}>
      <button
        className="icon-btn menu-trigger"
        aria-label={`Scroll mode: ${mode}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Page layout"
        onClick={() => setOpen((o) => !o)}
      >
        <IconThumbnails />
        <IconChevronDown width={14} height={14} />
      </button>
      {open && (
        <div className="menu" role="menu">
          <button role="menuitemradio" aria-checked={mode === 'continuous'} onClick={() => { onSelect('continuous'); setOpen(false); }}>
            Continuous {mode === 'continuous' && <IconCheck width={14} height={14} />}
          </button>
          <button role="menuitemradio" aria-checked={mode === 'spread'} onClick={() => { onSelect('spread'); setOpen(false); }}>
            Spread {mode === 'spread' && <IconCheck width={14} height={14} />}
          </button>
        </div>
      )}
    </div>
  );
}

// Close a menu on outside click or Escape.
function useMenuClose(close: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close();
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [close]);
  return ref;
}
