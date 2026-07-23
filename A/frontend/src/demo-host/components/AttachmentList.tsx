import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useStore, type DocRow, type SortKey } from '../state/store';
import {
  listDocs, uploadDoc, docUrl, downloadZip,
  listVersions, downloadVersion, restoreVersion, type DocVersion,
  ApiError, setToken,
} from '../api/client';
import { useToast } from './Toasts';
import { downloadBytes, toDocFormat, humanSize } from '../util';
import { IconUpload, IconDownload, IconEdit, IconFile, IconOpen, IconHistory } from './icons';

const ROWS_OPTIONS: Array<{ label: string; value: 5 | 10 | 'all' }> = [
  { label: '5', value: 5 },
  { label: '10', value: 10 },
  { label: 'All', value: 'all' },
];

export function AttachmentList() {
  const { state, dispatch } = useStore();
  const toast = useToast();
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [versionsDoc, setVersionsDoc] = useState<DocRow | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    dispatch({ type: 'listLoading' });
    try {
      const docs = await listDocs();
      dispatch({ type: 'listLoaded', docs });
    } catch (e) {
      dispatch({ type: 'listError', error: e instanceof ApiError ? e.message : 'Failed to load documents' });
    }
  }, [dispatch]);

  useEffect(() => {
    setToken(state.auth?.token ?? null);
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sort + paginate the loaded rows client-side.
  const sorted = useMemo(() => sortDocs(state.docs, state.sortKey, state.sortDir), [state.docs, state.sortKey, state.sortDir]);
  const perPage = state.rowsPerPage === 'all' ? sorted.length || 1 : state.rowsPerPage;
  const totalPages = Math.max(1, Math.ceil(sorted.length / perPage));
  const page = Math.min(state.page, totalPages);
  const pageRows = state.rowsPerPage === 'all' ? sorted : sorted.slice((page - 1) * perPage, page * perPage);

  const pageIds = pageRows.map((d) => d.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => state.selectedIds.includes(id));
  const someSelected = state.selectedIds.length > 0;

  async function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // allow re-picking same file(s)
    if (files.length === 0) return;
    setUploadPct(0);
    let ok = 0;
    let lastRow: DocRow | null = null;
    const errors: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        // Aggregate progress: each file spans an equal slice of 0..100.
        lastRow = await uploadDoc(file, file.name, (pct) =>
          setUploadPct(Math.round(((i + pct / 100) / files.length) * 100)),
        );
        ok++;
      } catch (err) {
        errors.push(`${file.name}: ${uploadErrorMsg(err as ApiError)}`);
      }
    }
    setUploadPct(null);

    if (ok > 0) {
      const single = ok === 1 && lastRow;
      toast.push({
        kind: 'success',
        message: single ? `Uploaded "${lastRow!.display_name}"` : `Uploaded ${ok} files`,
        action: single ? { label: 'Open', onClick: () => dispatch({ type: 'openViewer', doc: lastRow! }) } : undefined,
      });
      await refresh();
    }
    if (errors.length > 0) {
      toast.push({ kind: 'error', message: errors.length === 1 ? errors[0] : `${errors.length} uploads failed.` });
    }
  }

  function onDownload(doc: DocRow) {
    fetch(docUrl(doc.id), { headers: { Authorization: `Bearer ${state.auth?.token}` } })
      .then((r) => r.blob())
      .then((b) => downloadBytes(b, doc.display_name, b.type || 'application/octet-stream'))
      .catch(() => toast.push({ kind: 'error', message: 'Download failed.' }));
  }

  async function onBulkDownload() {
    try {
      const blob = await downloadZip(state.selectedIds);
      downloadBytes(blob, 'documents.zip', 'application/zip');
    } catch {
      toast.push({ kind: 'error', message: 'Bulk download failed.' });
    }
  }

  function toggleSelectAllPage() {
    if (allPageSelected) {
      dispatch({ type: 'setSelected', ids: state.selectedIds.filter((id) => !pageIds.includes(id)) });
    } else {
      const merged = Array.from(new Set([...state.selectedIds, ...pageIds]));
      dispatch({ type: 'setSelected', ids: merged });
    }
  }

  return (
    <div className="screen list-screen">
      <header className="app-header list-header">
        <span className="app-header-title">Document Library</span>
        <div className="list-header-actions">
          <span className="user-chip">{state.auth?.username}</span>
          <label className="btn-primary upload-btn">
            <IconUpload /> Upload
            <input ref={fileRef} type="file" multiple onChange={onPickFiles} hidden />
          </label>
          <button className="btn-secondary" onClick={() => dispatch({ type: 'logout' })}>
            Sign out
          </button>
        </div>
      </header>

      {uploadPct != null && (
        <div className="upload-progress" role="status" aria-live="polite">
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${uploadPct}%` }} />
          </div>
          <span>Uploading… {uploadPct}%</span>
        </div>
      )}

      {someSelected && (
        <div className="bulk-bar" role="region" aria-label="Bulk actions">
          <span>{state.selectedIds.length} selected</span>
          <button className="btn-primary" onClick={onBulkDownload}>
            <IconDownload /> Download {state.selectedIds.length} as ZIP
          </button>
          <button className="btn-secondary" onClick={() => dispatch({ type: 'clearSelected' })}>
            Clear
          </button>
        </div>
      )}

      <div className="list-body">
        {state.listStatus === 'loading' && <p className="list-message">Loading documents…</p>}
        {state.listStatus === 'error' && (
          <div className="list-message list-error">
            {state.listError}
            <button className="btn-secondary" onClick={refresh}>
              Retry
            </button>
          </div>
        )}
        {state.listStatus === 'idle' && state.docs.length === 0 && (
          <div className="empty-state">
            <IconFile width={48} height={48} />
            <h2>No documents yet</h2>
            <p>Upload a PDF, image, or any file to get started.</p>
          </div>
        )}
        {state.listStatus === 'idle' && state.docs.length > 0 && (
          <>
            <table className="doc-table">
              <thead>
                <tr>
                  <th className="select-cell">
                    <input
                      type="checkbox"
                      aria-label="Select all documents on this page"
                      checked={allPageSelected}
                      onChange={toggleSelectAllPage}
                    />
                  </th>
                  <SortHeader label="Name" col="display_name" />
                  <SortHeader label="Format" col="format" />
                  <SortHeader label="Uploaded On" col="uploaded_on" />
                  <SortHeader label="Uploaded By" col="uploaded_by" />
                  <th className="action-header">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((doc) => (
                  <DocRowView
                    key={doc.id}
                    doc={doc}
                    selected={state.selectedIds.includes(doc.id)}
                    onToggle={() => dispatch({ type: 'toggleSelect', id: doc.id })}
                    onOpen={() => dispatch({ type: 'openViewer', doc })}
                    onEdit={() => dispatch({ type: 'openEditor', doc })}
                    onDownload={() => onDownload(doc)}
                    onHistory={() => setVersionsDoc(doc)}
                  />
                ))}
              </tbody>
            </table>

            <div className="pager">
              <label className="pager-rows">
                Rows per page:{' '}
                <select
                  value={String(state.rowsPerPage)}
                  onChange={(e) =>
                    dispatch({
                      type: 'setRowsPerPage',
                      rowsPerPage: e.target.value === 'all' ? 'all' : (Number(e.target.value) as 5 | 10),
                    })
                  }
                >
                  {ROWS_OPTIONS.map((o) => (
                    <option key={o.label} value={String(o.value)}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="pager-nav">
                <button className="btn-secondary" disabled={page <= 1} onClick={() => dispatch({ type: 'setPage', page: page - 1 })}>
                  Prev
                </button>
                <span className="pager-status">
                  Page {page} of {totalPages}
                </span>
                <button
                  className="btn-secondary"
                  disabled={page >= totalPages}
                  onClick={() => dispatch({ type: 'setPage', page: page + 1 })}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
      {versionsDoc && (
        <VersionsModal doc={versionsDoc} onClose={() => setVersionsDoc(null)} onRestored={refresh} />
      )}
    </div>
  );
}

function SortHeader({ label, col }: { label: string; col: SortKey }) {
  const { state, dispatch } = useStore();
  const active = state.sortKey === col;
  // Always show a caret so every column reads as sortable: dim ↕ when inactive,
  // highlighted ▲/▼ when it's the active sort column.
  const caret = active ? (state.sortDir === 'asc' ? '▲' : '▼') : '↕';
  return (
    <th>
      <button
        className={`sort-header${active ? ' active' : ''}`}
        aria-label={`Sort by ${label}`}
        aria-sort={active ? (state.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
        onClick={() => dispatch({ type: 'setSort', key: col })}
      >
        {label}
        <span className={`sort-caret${active ? ' active' : ''}`} aria-hidden="true">{caret}</span>
      </button>
    </th>
  );
}

function DocRowView({
  doc,
  selected,
  onToggle,
  onOpen,
  onEdit,
  onDownload,
  onHistory,
}: {
  doc: DocRow;
  selected: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onDownload: () => void;
  onHistory: () => void;
}) {
  // Editing works on the page model, so any renderable doc (pdf/png/jpg) can be edited.
  const fmt = toDocFormat(doc.format);
  const editable = fmt === 'pdf' || fmt === 'png' || fmt === 'jpg';

  return (
    <tr>
      <td className="select-cell">
        <input type="checkbox" aria-label={`Select ${doc.display_name}`} checked={selected} onChange={onToggle} />
      </td>
      <td>
        <button className="doc-name-link" onClick={onOpen}>
          {doc.display_name}
        </button>
      </td>
      <td>
        <span className="format-badge">{doc.format.toUpperCase()}</span>
      </td>
      <td>{formatDate(doc.uploaded_on)}</td>
      <td>{doc.uploaded_by}</td>
      <td className="action-cell">
        <button className="icon-btn" aria-label={`Open ${doc.display_name}`} title="Open" onClick={onOpen}>
          <IconOpen width={18} height={18} />
        </button>
        <button className="icon-btn" aria-label={`Download ${doc.display_name}`} title="Download" onClick={onDownload}>
          <IconDownload width={18} height={18} />
        </button>
        <button
          className="icon-btn"
          aria-label={`Edit ${doc.display_name}`}
          title={editable ? 'Edit' : 'Only PDFs and images can be edited'}
          disabled={!editable}
          onClick={onEdit}
        >
          <IconEdit width={18} height={18} />
        </button>
        <button className="icon-btn" aria-label={`Version history for ${doc.display_name}`} title="History" onClick={onHistory}>
          <IconHistory width={18} height={18} />
        </button>
      </td>
    </tr>
  );
}

// Real version history (backed by the document_versions audit table). Every edit/upload
// snapshots a version; users can download any past version or restore it as current.
function VersionsModal({ doc, onClose, onRestored }: { doc: DocRow; onClose: () => void; onRestored: () => void }) {
  const toast = useToast();
  const [versions, setVersions] = useState<DocVersion[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setVersions(await listVersions(doc.id));
    } catch {
      toast.push({ kind: 'error', message: 'Could not load version history.' });
      onClose();
    }
  }, [doc.id, toast, onClose]);

  useEffect(() => {
    void load();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [load, onClose]);

  async function onDownloadVersion(n: number) {
    try {
      const blob = await downloadVersion(doc.id, n);
      const base = doc.display_name.replace(/\.[^.]+$/, '');
      downloadBytes(blob, `${base} (v${n}).pdf`, blob.type || 'application/octet-stream');
    } catch {
      toast.push({ kind: 'error', message: 'Download failed.' });
    }
  }

  async function onRestore(n: number) {
    setBusy(n);
    try {
      await restoreVersion(doc.id, n);
      toast.push({ kind: 'success', message: `Restored v${n} as the current document.` });
      await load();
      onRestored();
    } catch {
      toast.push({ kind: 'error', message: 'Restore failed.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={`Version history: ${doc.display_name}`} onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Version history — {doc.display_name}</h3>
          <button className="toast-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {versions === null ? (
          <p className="list-message">Loading…</p>
        ) : versions.length === 0 ? (
          <p className="list-message">No versions recorded.</p>
        ) : (
          <ul className="version-list">
            {versions.map((v) => (
              <li key={v.version_no} className="version-item">
                <div className="version-meta">
                  <span className="version-no">v{v.version_no}</span>
                  <span className="version-action">{v.action}</span>
                  {v.current && <span className="version-current">current</span>}
                  <span className="version-sub">
                    {humanSize(v.size)} · {v.created_by} · {formatDateTime(v.created_on)}
                  </span>
                </div>
                <div className="version-buttons">
                  <button className="btn-secondary" onClick={() => onDownloadVersion(v.version_no)}>Download</button>
                  {!v.current && (
                    <button className="btn-secondary" disabled={busy === v.version_no} onClick={() => onRestore(v.version_no)}>
                      {busy === v.version_no ? 'Restoring…' : 'Restore'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function formatDateTime(s: string): string {
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function sortDocs(docs: DocRow[], key: SortKey, dir: 'asc' | 'desc'): DocRow[] {
  const mul = dir === 'asc' ? 1 : -1;
  return [...docs].sort((a, b) => {
    let cmp: number;
    if (key === 'uploaded_on') {
      cmp = new Date(a.uploaded_on).getTime() - new Date(b.uploaded_on).getTime();
    } else {
      cmp = a[key].localeCompare(b[key], undefined, { sensitivity: 'base' });
    }
    return cmp * mul;
  });
}

function uploadErrorMsg(e: ApiError): string {
  return e.kind === 'tooLarge'
    ? 'too large (max 50 MB)'
    : e.kind === 'badRequest'
      ? 'empty or invalid file'
      : e.kind === 'network'
        ? 'network error'
        : e.message || 'upload failed';
}

function formatDate(s: string): string {
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
