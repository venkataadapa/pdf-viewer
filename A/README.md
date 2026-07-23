# PDF Viewer/Editor SDK

A reusable, framework-agnostic PDF **viewer/editor SDK**, a React **demo-host** that embeds it, and a thin **FastAPI backend**. Any uploaded file opens in one viewer — PDFs and images render; anything else falls back to a download. Documents can be edited page-wise (rotate, reorder, delete, merge, extract), exported, and uploaded back.

- **`src/viewer-sdk/`** — framework-agnostic (vanilla TS): `createPdfViewer()`, `createPdfEditor()`, `imageToPdfBytes()`. Renders with **pdfjs-dist**, edits/exports with **pdf-lib**. Imports nothing from the host or backend.
- **`src/demo-host/`** — React shell (login, attachment list, viewer, editor). Owns all app state (`useReducer`+Context) and all backend calls.
- **`backend/`** — FastAPI + SQLite + disk. JWT auth, `GET/POST /documents`, `GET /documents/{id}` with HTTP-Range→**206** streaming, CORS scoped to the frontend.

> Architecture, state, tradeoffs, and diagram: see **[`../B/ARCHITECTURE.md`](../B/ARCHITECTURE.md)**. Plan + AI log: **[`../C/`](../C/)**.

## Run everything (one command)

```bash
docker compose up          # from the repo root
```
- Frontend → <http://localhost:4173>  ·  Backend → <http://localhost:8000>
- Log in with **`demo` / `demo123`** (or `alice` / `alice123`).

The backend seeds a document list on first boot and persists state under `A/backend/data/` (gitignored). To reset all state: `rm -rf A/backend/data/`.

### Sample files (for the two file-dependent criteria)

The app boots and demos everything from the committed samples (`simple.pdf`, `sample.png`, `report.docx`). Two criteria depend on files you provide — drop them into **`A/frontend/public/samples/`**:

| File | Enables |
|------|---------|
| `big.pdf` (linearized — `qpdf --linearize in.pdf big.pdf`) | Page-1-before-full-download **206** streaming demo |
| `annotated.pdf` (with highlights) | Existing-annotation rendering |

The seed is tolerant — missing files are skipped with a log line; `docker compose up` never breaks without them.

## Run without Docker (dev)

**Backend:**
```bash
cd A/backend
python -m venv .venv
source .venv/bin/activate            # Windows Git-Bash: source .venv/Scripts/activate
pip install -r requirements.txt
uvicorn app.main:app --reload        # :8000  (DATA_DIR defaults to ./data)
```
**Frontend** (in another terminal):
```bash
cd A/frontend
npm ci
VITE_API_BASE=http://localhost:8000 npm run dev   # :5173
```

## Run the tests

```bash
# Frontend unit tests (Vitest): reorder index math, cumulative rotation, export round-trip, history, normalize
cd A/frontend && npm ci && npm test

# Backend unit tests (pytest): JWT reject, upload validation, 206 range, path-traversal, safe serving
cd A/backend && python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt && pytest -v
```

## Acceptance criteria → where it lives

| Criterion | Where |
|-----------|-------|
| One command per service, zero console errors | `docker compose up` |
| Attachment list + upload | `demo-host/AttachmentList.tsx`, `backend/documents.py` |
| View/nav controls + existing highlights | `viewer-sdk/viewer.ts`, `render.ts` |
| `big.pdf` 206 range responses | `backend/ranges.py` (see Network tab) |
| Editor ops round-trip (re-open exported) | `viewer-sdk/editor/*`; upload-back → "Open" |
| Extract / print / save valid PDFs | `demo-host/EditorScreen.tsx` |
| Edited PDF uploads back | `demo-host/EditorScreen.tsx` → list |
| Protected routes reject missing/expired/forged JWT | `backend/auth.py` (+ pytest) |
| Upload rejects oversize/empty, serves safely | `backend/storage.py` (+ pytest) |
| Image opens as 1-page doc; any file opens (fallback) | `viewer-sdk/normalize.ts`, `demo-host/FallbackPanel.tsx` |
