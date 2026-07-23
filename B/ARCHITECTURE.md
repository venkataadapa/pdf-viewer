# Architecture

## Diagram

```mermaid
flowchart LR
  subgraph Browser
    H["demo-host (React)<br/>owns app state + all API calls<br/>login · list · viewer · editor"]
    S["viewer-sdk (vanilla TS)<br/>createPdfViewer / createPdfEditor / imageToPdfBytes"]
    PJ["pdfjs-dist<br/>render · zoom · nav · annotations · range"]
    PL["pdf-lib<br/>rotate · reorder · delete · merge · extract · export"]
    H -->|imports| S
    S --> PJ
    S --> PL
  end
  subgraph Server
    B["backend (FastAPI)<br/>auth · documents · ranges · storage · seed"]
    DB[("SQLite (WAL)")]
    FS[("disk: uploads")]
    SM[("public/samples (ro mount)")]
    B --> DB
    B --> FS
    SM -.seed.-> B
  end
  H -->|"fetch + JWT (Range→206)"| B
```

**One-way dependency:** `demo-host → viewer-sdk → engines`. The SDK imports nothing from the host or backend (lint-enforced), so it is reusable in any framework. The backend is standalone; the frontend talks to it only over HTTP with a bearer JWT. Images and every non-PDF file are handled at the **host boundary** — images are normalized to a 1-page PDF client-side (pdf-lib) so they flow through the single render/edit pipeline; unrenderable types open to a download fallback. (ASCII version with the file-routing, 206, and editor flows lives in `C/plan.md`.)

## State — what lives where

| State | Where | Notes |
|-------|-------|-------|
| Documents (metadata + bytes) | **backend** — SQLite + disk | Source of truth. Shared library: all authed users see all docs; `uploaded_by` is display metadata. |
| Auth token | demo-host (`store.tsx`, memory + localStorage) | Attached to every request incl. pdf.js range GETs. |
| Document list, selected doc, view settings (zoom/mode/page) | demo-host (`useReducer`+Context) | UI state; rebuilt from the backend on load. |
| Edit session: ordered `PageRef[]` + clipboard + undo/redo stacks | demo-host `editSession` ↔ `createPdfEditor` | Pure reducer + history; export materializes via pdf-lib. |
| Current pdf.js doc, page canvases, scale | viewer-sdk (transient) | No app state in the SDK. |

## Tradeoffs

- **Perf / linearization.** `GET /documents/{id}` honors HTTP `Range` → `206`. The viewer loads pdf.js in pure range mode (`disableStream + disableAutoFetch`), so it fetches page 1's bytes via 206 and defers the rest — page 1 shows before the full download (verified: 3× 206 with `Content-Range`, no full GET). The 200 response sends an explicit `Content-Length` (never chunked) and CORS exposes the range headers, or pdf.js falls back to a full download. Rail thumbnails render from the **same** range-loaded document (no separate full fetch). In-memory (normalized-image) docs don't range-stream — acceptable, they're small.
- **Library + stack choices.** *pdfjs-dist* is the mature choice for rendering + zoom/scroll/nav + the annotation layer (existing highlights) + range requests; *pdf-lib* does all edits in pure JS, so rotate/reorder/delete/merge/extract/export need **no server round-trip**. Backend uses FastAPI + **stdlib `sqlite3`** (no ORM) and disk — thin and dependency-light; **SQLite is embedded**, so Docker needs no DB container. JWT is HS256 with a pinned algorithm.
- **Images & any-file as one pipeline.** Normalizing images → 1-page PDF (rather than a second image renderer) means one code path for view/rotate/merge/export; cost: EXIF orientation is ignored (dimensions preserved). "Any file type" is honest **Tier 1** — render PDF/image, gracefully fall back to download for the rest, rather than shipping N half-working renderers.
- **Security posture (take-home-appropriate).** Uploads stored under server-generated UUIDs (no path traversal); untrusted files served with `nosniff` + `attachment`/`inline` by server-set type + sanitized `Content-Disposition`; parameterized SQL; ephemeral JWT secret (no committed forgery key). Deliberate simplification: token in localStorage (documented) — acceptable *because* those XSS vectors are closed; shared-library model avoids IDOR surface.
- **Accessibility.** Basics only: `aria-label`s on icon buttons, keyboard page-nav + Esc, focus management on route change, visible focus rings. Not a full screen-reader audit.

## If I had one more day

- **A6 bonuses:** redaction, text annotations, signature form fields, bookmarks (read/write).
- **Tier 2/3 file support:** text/CSV → PDF client-side; Office (docx/xlsx/pptx) → PDF via a server converter (Gotenberg/LibreOffice) — the "Imaged" server-normalization pattern.
- **Auth hardening:** httpOnly-cookie session + CSRF instead of localStorage; persistent JWT secret + refresh tokens; per-user document ownership + roles.
- **Large-doc perf:** virtualized thumbnail rail + page-canvas recycling; server-side thumbnail cache.
- **Images:** EXIF auto-orientation.
- **Testing:** Playwright E2E in CI + visual-regression on the toolbar chrome (diff against the reference screenshots).
- **Observability:** structured request logging + upload/scan metrics.
