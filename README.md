# PDF Viewer/Editor SDK — Take-Home

A reusable, framework-agnostic **PDF viewer/editor SDK**, a React **demo-host** that embeds it, and a thin **FastAPI** backend. Any uploaded file opens in one viewer — PDFs and images render; anything else falls back to a download. Documents can be viewed, navigated, page-edited (rotate / reorder / swap / delete / merge / extract), exported, printed, and uploaded back.

```bash
docker compose up      # from the repo root
```
Frontend → <http://localhost:4173> · Backend → <http://localhost:8000> · Login **`demo` / `demo123`** (or `alice` / `alice123`).

---

## Screenshots

| Document library (grid) | PDF viewer |
|---|---|
| ![list](C/snippets/02-document-list.png) | ![viewer](C/snippets/03-viewer-pdf.png) |

| Page editor | Mobile |
|---|---|
| ![editor](C/snippets/07-editor-selection.png) | ![mobile](C/snippets/08-mobile-list.png) |

More in [`C/snippets/`](C/snippets/) (login, image-as-doc, download fallback, mobile viewer).

---

## Repository layout

```
.
├── A/                      ← the application
│   ├── frontend/           React + TS + Vite
│   │   ├── src/viewer-sdk/   framework-agnostic SDK (pdfjs-dist + pdf-lib)
│   │   ├── src/demo-host/    React shell (list, viewer, editor)
│   │   ├── public/samples/   seed documents (drop big.pdf / annotated.pdf here)
│   │   └── tests/            Vitest (reorder, rotation, export round-trip, history, swap, normalize)
│   ├── backend/            FastAPI + stdlib sqlite3 + disk
│   │   ├── app/              auth · documents · ranges (206) · storage · seed
│   │   └── tests/            pytest (JWT, upload validation, 206 range, path-traversal, zip)
│   └── README.md           app-level run/test/acceptance details
├── B/ARCHITECTURE.md       diagram · state · tradeoffs · "if I had one more day"
├── C/                      AI log: plan.md · plan-review.md · changes-from-ai.md · validation.md · snippets/
├── docker-compose.yml      one command runs both services
├── .env.example            optional config overrides
└── README.md               (this file)
```

- **`A/`** — the deliverable app. See [`A/README.md`](A/README.md) for non-Docker dev + how to run the tests.
- **`B/ARCHITECTURE.md`** — [architecture, state, tradeoffs, diagram](B/ARCHITECTURE.md).
- **`C/`** — the AI collaboration log: the hardened [plan](C/plan.md), the [5-persona review loop](C/plan-review.md), [what I changed from the AI output](C/changes-from-ai.md), the [validation report](C/validation.md), and app [snippets](C/snippets/). (Export the chat transcript to `C/transcript.md`.)

## Highlights

- **Viewer** — render + existing highlights, zoom / fit-width / fit-viewport / %, continuous & spread scroll, prev/next/jump/N-of-total, thumbnail rail, **HTTP Range → 206 streaming** (page 1 before full download), print, download, and a flattened **"Download scan"**.
- **Editor** — page-thumbnail grid, multi-select, drag-reorder, **Swap**, Delete, Rotate L/R, Import (merge), Extract, Copy/Paste, Undo/Redo, export, and upload-back (re-open proves the ops round-trip).
- **Library grid** — sortable columns, pagination, per-row Open/Download/Edit actions, bulk select → **ZIP download**, single & multi-file upload.
- **Any file type** — images normalize to a 1-page PDF; unrenderable types get a graceful download fallback.
- **Backend** — JWT auth (HS256, `alg=none` rejected), `GET/POST /documents`, Range→206, safe serving (uuid storage, `nosniff`, sanitized `Content-Disposition`), SQLite + disk, CORS scoped to the frontend.
- **Responsive** — works down to phone widths.

## Running the tests

```bash
cd A/frontend && npm ci && npm test        # Vitest
cd A/backend  && pip install -r requirements.txt && pytest -v   # pytest
```

## Configuration

All optional (defaults work with `docker compose up`) — see [`.env.example`](.env.example): `JWT_SECRET` (ephemeral if unset), `CORS_ORIGIN`, `MAX_UPLOAD_BYTES`. Runtime state (SQLite + uploads) lives in the gitignored `A/backend/data/`; delete it to reset.
