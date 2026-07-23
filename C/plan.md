# PDF Viewer/Editor SDK — Implementation Plan (v4, hardened)

> **For agentic workers:** REQUIRED SUB-SKILL: use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Ship a reusable, framework-agnostic PDF viewer/editor SDK, a React demo-host that embeds it, and a thin FastAPI backend — so any uploaded file opens in one viewer (PDF/image render; anything else falls back to download), can be edited page-wise, exported, and uploaded back.

**Architecture:** One-way dependency: `demo-host (React)` → `viewer-sdk (vanilla TS)` → `pdfjs-dist` (render) + `pdf-lib` (edit/export). The SDK never imports host or backend (lint-enforced). The host owns all app state (`useReducer`+Context) and all backend calls. The backend (FastAPI + stdlib `sqlite3` + disk) is a thin JWT-guarded **shared** document API with HTTP-Range→206 streaming. Images and every other file type are handled at the host boundary — images are normalized to a 1-page PDF client-side (pdf-lib) so they flow through the single render/edit pipeline; unrenderable types open to a download fallback. Everything runs together via `docker compose up`.

**Tech Stack:** React 18 + TypeScript + Vite, plain CSS, `useReducer`+Context · `pdfjs-dist` (pinned `4.7.76`) + `pdf-lib` · Python 3.12 + FastAPI + uvicorn + `python-multipart` + `PyJWT` + stdlib `sqlite3`/`hashlib`/`secrets` · Vitest · pytest · Docker Compose.

---

## Architecture diagram

**Modules, dependency direction, and Docker runtime:**

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                          docker compose up  (one command)                       │
│                                                                                 │
│   ┌───────────────────────────────────┐        ┌──────────────────────────┐    │
│   │  frontend  (Vite, :4173)           │        │  backend (FastAPI, :8000)│    │
│   │                                    │        │                          │    │
│   │  ┌──────────────────────────────┐  │  HTTP  │   auth.py  ── JWT HS256  │    │
│   │  │  demo-host  (React)          │  │ +JWT   │   documents.py           │    │
│   │  │  ─ owns ALL app state        │◄─┼────────┤   ranges.py (206)        │    │
│   │  │    (useReducer + Context)    │  │        │   storage.py / db.py     │    │
│   │  │  ─ owns ALL backend calls    │  │        │   seed.py                │    │
│   │  │  ─ login / list / viewer /   │  │        │        │        │        │    │
│   │  │    editor screens            │  │        │        ▼        ▼        │    │
│   │  └───────────────┬──────────────┘  │        │   ┌────────┐ ┌───────┐   │    │
│   │        imports   │  (one-way ↓)     │        │   │SQLite  │ │ disk  │   │    │
│   │                  ▼                  │        │   │(WAL)   │ │uploads│   │    │
│   │  ┌──────────────────────────────┐  │        │   └────────┘ └───────┘   │    │
│   │  │  viewer-sdk  (vanilla TS)    │  │        │        ▲                 │    │
│   │  │  createPdfViewer()           │  │        │        │ mount :ro       │    │
│   │  │  createPdfEditor()           │  │        │   public/samples/        │    │
│   │  │  imageToPdfBytes()           │  │        │   (big.pdf, annotated,   │    │
│   │  │        │            │        │  │        │    simple, png, docx)    │    │
│   │  │        ▼            ▼        │  │        └──────────────────────────┘    │
│   │  │  ┌──────────┐  ┌──────────┐  │  │                                        │
│   │  │  │ pdfjs-   │  │ pdf-lib  │  │  │   ▲  SDK imports NOTHING back          │
│   │  │  │ dist     │  │ (edit /  │  │  │   │  (no host, no backend, no React)   │
│   │  │  │ (render, │  │  rotate/ │  │  │   │  — lint-enforced                   │
│   │  │  │  206)    │  │ reorder/ │  │  │                                        │
│   │  │  └──────────┘  │ merge/   │  │  │                                        │
│   │  │                │ export)  │  │  │                                        │
│   │  │                └──────────┘  │  │                                        │
│   │  └──────────────────────────────┘  │                                        │
│   └───────────────────────────────────┘                                        │
└──────────────────────────────────────────────────────────────────────────────┘
    Dependency direction (compile-time):  demo-host ──► viewer-sdk ──► engines
    Nothing points back up. Backend is standalone.
```

**Any file opens in ONE viewer — routing happens at the host boundary:**

```
   click a row in the attachment list
              │
              ▼
      what's the format?
      ┌───────┴───────────────────────────┐
      │            │                       │
    PDF          image (png/jpg)        anything else
      │            │                       │
      ▼            ▼                       ▼
 load by URL   fetch bytes →         FallbackPanel
 (+JWT header) imageToPdfBytes()     "No preview —
      │        → 1-page PDF          Download <name>"
      │            │
      └────►  same createPdfViewer()  ◄────┘
             (zoom / rotate / nav /
              thumbnails / print / export)
```

**206 streaming (why linearized `big.pdf` shows page 1 before full download):**

```
 pdf.js ──GET /documents/{id}  Range: bytes=0-65535 ──►  ranges.py
        ◄── 206 Partial Content                            │
            Content-Range: bytes 0-65535/8000000          parse_range()
            Accept-Ranges: bytes                          → (start,end) | 416 | None
            X-Content-Type-Options: nosniff
        │  (linearized PDF → page 1 renders now)
        └──► keeps fetching later ranges on demand as you scroll
```

**Editor model (pure, testable) → export round-trip:**

```
 EditorState = ordered PageRef[]  { srcId, srcPage, rotation }
        │  reduce(state, action)         history: past[] / future[]
        │  DELETE ROTATE MOVE IMPORT      (undo/redo, canUndo/canRedo)
        │  COPY PASTE
        ▼
 exportPdf(pages, sources) ──► pdf-lib copyPages + setRotation ──► valid PDF bytes
        │
        └─► upload back → new list row → "Open" → re-render proves ops applied
            (delete gone, rotation persisted)  ◄── the in-app round-trip proof
```

---

## 0. Goal (one line, for scope confirmation)

Build A0–A5 of the PDF viewer/editor SDK **plus** first-class image viewing and an any-file-type viewer (graceful fallback), running under Docker Compose with seeded demo data — without adding libraries beyond the locked stack.

---

## 1. Scope — tagged (`[REQUIRED]` traces to the brief or an explicit request; `[OPTIONAL]` is my suggestion)

| # | Item | Tag | Traces to |
|---|------|-----|-----------|
| A0 | Host shell: attachment list (Name/Format/Uploaded On/Uploaded By/Action) + open + ⋯ menu + upload | `[REQUIRED]` | brief A0 |
| A1 | View/nav: render + existing highlights; zoom/fit-width/fit-viewport/%; continuous & spread scroll; prev/next/jump/N-of-total/thumbnails; big.pdf 206 streaming | `[REQUIRED]` | brief A1 |
| A2 | Editor: thumbnail grid + Import(merge)/Delete/Rotate L-R/Extract/Undo-Redo/multi-select/Copy-Paste + drag-reorder; export valid PDF | `[REQUIRED]` | brief A2 |
| A3 | Print (browser print) | `[REQUIRED]` | brief A3 |
| A4 | Export/save with ops applied, to local disk | `[REQUIRED]` | brief A4 |
| A5 | Upload edited PDF back → appears in list + success confirmation + open-to-prove | `[REQUIRED]` | brief A5 |
| IMG | Images (PNG/JPG) open as first-class 1-page docs (view/rotate/merge/export) | `[REQUIRED]` | explicit request + reference screenshot |
| ANY | Any file type opens in the viewer chrome; unrenderable → "No preview — Download" fallback (Tier 1) | `[REQUIRED]` | explicit request |
| AUTH | Login page + seeded users, JWT | `[REQUIRED]` | brief (thin auth) + explicit |
| DKR | `docker compose up` runs frontend + backend together | `[REQUIRED]` | explicit request |
| SEED | Idempotent seed of users + documents matching the MVP list | `[REQUIRED]` | explicit request |
| A6 | Redaction, text annotations, signature fields, bookmarks | `[OPTIONAL]` (deferred) | brief A6 — `B/ARCHITECTURE.md` stretch, **not built** |
| T2/T3 | text/CSV→PDF; Office→PDF (server converter) | `[OPTIONAL]` (deferred) | stretch only |

**Product decision — document model is a SHARED library:** all authenticated users see and may open every document (like a team drive). `uploaded_by` is display metadata only. Stated explicitly to close the IDOR question — `GET /documents/{id}` is auth-guarded but not owner-scoped, by design. (Owner-scoping is a documented stretch.)

---

## 2. File map (created/modified — one responsibility each)

### `A/frontend/src/viewer-sdk/` (vanilla TS — no React, no backend imports; lint-enforced)
- `index.ts` — public exports: `createPdfViewer`, `createPdfEditor`, `imageToPdfBytes`, `isRenderable`, types.
- `types.ts` — `PdfViewer`, `PdfEditor`, `LoadOptions`, `ViewerEvent`, `PageRef`, `EditorState`, `EditorAction`.
- `worker.ts` — sets `GlobalWorkerOptions.workerSrc` from bundled worker via `import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'` (filename matches pinned `pdfjs-dist@4.7.76`). Imported once by `viewer.ts`.
- `viewer.ts` — `createPdfViewer(host)`: pdf.js render, zoom/fit/rotate/goto, scroll modes, range-streamed load, event emitter (incl. `loadprogress`, `error`), `export()`, `print()`, `destroy()`.
- `render.ts` — page canvas rendering + thumbnail rendering + annotation layer (existing highlights).
- `editor/model.ts` — **pure** reducer over `PageRef[]` (no I/O, no history). Actions: DELETE, ROTATE, MOVE, IMPORT, COPY, PASTE.
- `editor/export.ts` — `exportPdf(pages, sources)`: pdf-lib assembles pages from cached source docs, applies rotation, returns `Uint8Array`.
- `editor/index.ts` — `createPdfEditor()`: model + export + source-bytes cache + `srcId` allocation + undo/redo + `canUndo/canRedo` + delete-to-zero guard + `getThumbnails()` + `extractSelection()`.
- `normalize.ts` — `imageToPdfBytes(bytes, mime)`; `isRenderable(format)`.
- `emitter.ts` — tiny typed event emitter.

### `A/frontend/src/demo-host/` (React)
- `main.tsx`, `App.tsx` — root + route (list ↔ viewer/editor), focus management on route change.
- `state/store.tsx` — `useReducer`+Context: `{ auth, docs, listStatus, selected, view, editSession }`.
- `api/client.ts` — fetch wrapper: attach JWT, map 401→`sessionExpired`, typed errors (413/400/network), `login/listDocs/uploadDoc(file, displayName)/docUrl`.
- `components/Login.tsx` — form + seeded-creds hint + error message.
- `components/AttachmentList.tsx` — table + open + ⋯ menu (Download/Edit) + Upload; **empty state**, upload progress + success toast + **error toast (413/400/network)**.
- `components/ViewerScreen.tsx` — header + toolbar + thumbnail rail + canvas; routes by format; **loading state** (page 1 on first 206 + progress), **error panel** (Retry/Download) on SDK `error`, **fallback panel** for unrenderable.
- `components/Toolbar.tsx` — exact reference toolbar (§3.7) incl. bound disabled/active states.
- `components/ThumbnailRail.tsx` — page thumbnails; active-page highlight + scroll-into-view (`pagechange`); click-to-jump.
- `components/EditorScreen.tsx` — thumbnail grid (**skeleton/progressive loading**) + edit toolbar; multi-select; **drag-reorder w/ drop indicator**; disabled-state logic; delete-to-zero guard; Undo/Redo enable/disable + Ctrl+Z/Ctrl+Y; export; extract; upload-back → open-to-prove.
- `components/FallbackPanel.tsx` — "No preview available — Download <name>".
- `hooks/usePdfViewer.ts` — React adapter around `createPdfViewer`.
- `styles/*.css` — plain CSS matching reference chrome; a11y (contrast, focus rings).

### `A/backend/app/` (FastAPI)
- `main.py` — app factory, **CORS with pinned allow/expose headers (§3.6)**, router mount, startup seed, `os.makedirs(DATA_DIR/uploads)`, `GET /health`.
- `config.py` — env settings: `JWT_SECRET` (env or ephemeral `secrets.token_urlsafe(32)` + warn), `JWT_EXPIRE_MIN=60`, `MAX_UPLOAD_BYTES=52428800`, `CORS_ORIGIN=http://localhost:4173`, `DATA_DIR` (default `/data` in Docker, `./data` off-Docker), `SAMPLES_DIR` (Docker `/samples` via read-only bind-mount; off-Docker default an **absolute path anchored on the module file** — `Path(__file__).resolve().parents[2] / "frontend/public/samples"` — so it resolves regardless of launch CWD; `seed.py` logs a clear warning if the dir is missing).
- `auth.py` — `/auth/login`; JWT encode/`decode(..., algorithms=["HS256"])`; `require_user`; pbkdf2 (§3.6 params).
- `documents.py` — `GET /documents`, `POST /documents` (streamed, validated, `display_name` field), `GET /documents/{id}` (Range→206, safe headers).
- `ranges.py` — `parse_range` (full/open/suffix) + `range_response` (200 w/ explicit Content-Length, 206, 416) + security headers.
- `db.py` — per-request `sqlite3.connect` (`check_same_thread=False`), `PRAGMA journal_mode=WAL`, `busy_timeout`, `makedirs` on init; **parameterized** CRUD.
- `storage.py` — store under server-generated uuid; **realpath containment**; streamed size-cap write (abort+delete on overflow); empty reject; format sniff; `safe_content_disposition(name)`.
- `seed.py` — idempotent: users + committed `simple.pdf`(≥4 pages)/`sample.png`/`report.docx`; user `big.pdf`/`annotated.pdf` if present.

### Tests
- `A/backend/tests/` — `test_auth.py` (login, wrong pw, no token, expired, **alg=none**), `test_documents.py` (list, upload, 413/empty, Range 206, **path-traversal filename**, **nosniff header**, **Content-Disposition filename injection neutralized**, ranged-GET-401), `test_ranges.py` (200+Content-Length, `0-99`→206, open `500-`, suffix `-500`, `start>end`/`start>=size`→416, invalid→200).
- `A/frontend/tests/` — `editor-reorder.test.ts` (explicit arrays), `editor-rotation.test.ts` (cumulative + intrinsic), `editor-export.test.ts` (round-trip: delete/rotate/move/paste + intrinsic `/Rotate 90`), `editor-history.test.ts` (undo/redo + future-clear + delete-to-zero guard), `normalize.test.ts`.

### Root/infra
- `docker-compose.yml`, `A/backend/Dockerfile`, `A/backend/requirements.txt`, `A/frontend/Dockerfile`, `A/frontend/package.json` (+ committed `package-lock.json`), `A/frontend/vite.config.ts`, `A/README.md`, `.gitignore` (`.env`, `A/backend/data/`, `node_modules`), `.env.example`.
- `A/frontend/scripts/gen-simple-pdf.mjs` — committed generator (pdf-lib) → committed `public/samples/simple.pdf` (≥4 pages; run once; reproducible).
- `A/frontend/public/samples/` — committed `simple.pdf`, `sample.png`, `report.docx`; user drops `big.pdf` + `annotated.pdf`. **The backend seeds from this dir via `SAMPLES_DIR`** (bind-mounted read-only into the backend container — see T0.4), copying each into `DATA_DIR/uploads` under a uuid at seed time. The frontend never serves these directly — all docs go through the backend `/documents` endpoint.
- `B/ARCHITECTURE.md`, `C/{plan.md, plan-review.md, changes-from-ai.md, validation.md, transcript.md}`.

---

## 3. Locked interfaces (decision-bearing code; wiring/CSS left to implementation)

### 3.1 SDK types (`viewer-sdk/types.ts`)
```ts
export type ScrollMode = 'continuous' | 'spread';
export type RotateDir = 'cw' | 'ccw';
export type DocFormat = 'pdf' | 'png' | 'jpg' | 'other';
export type ViewerEvent =
  | { type: 'ready'; total: number }
  | { type: 'pagechange'; page: number; total: number }
  | { type: 'zoom'; scale: number; percent: number }
  | { type: 'loadprogress'; loaded: number; total: number }
  | { type: 'error'; error: Error; kind: 'auth' | 'corrupt' | 'network' };
export interface LoadOptions {
  url?: string; data?: Uint8Array;
  httpHeaders?: Record<string, string>;   // { Authorization: `Bearer ${t}` }
  rangeChunkSize?: number;                 // default 65536
}
export interface PdfViewer {
  load(o: LoadOptions): Promise<void>;
  zoom(s: number): void; zoomBy(step: number): void;
  fitWidth(): void; fitPage(): void;       // fitPage() === brief "fit-to-viewport"
  rotate(dir: RotateDir): void; goTo(n: number): void; next(): void; prev(): void;
  setScrollMode(m: ScrollMode): void;
  export(): Promise<Uint8Array>; print(): void;
  on(t: ViewerEvent['type'], cb: (e: ViewerEvent) => void): () => void;
  destroy(): void;
}
export interface PageRef { srcId: string; srcPage: number; rotation: 0|90|180|270; } // user delta only
export interface EditorState { pages: PageRef[]; clipboard: PageRef[]; }
```

### 3.2 Editor reducer (`viewer-sdk/editor/model.ts`)
```ts
export type EditorAction =
  | { kind: 'DELETE'; indices: number[] }   // guarded at facade: no-op if it would empty pages
  | { kind: 'ROTATE'; indices: number[]; dir: RotateDir }
  | { kind: 'MOVE'; indices: number[]; toIndex: number }   // drag-reorder (count unchanged)
  | { kind: 'IMPORT'; atIndex: number; pages: PageRef[] }  // merge (count grows)
  | { kind: 'COPY'; indices: number[] }                    // → clipboard, non-destructive
  | { kind: 'PASTE'; atIndex: number };                    // insert COPIES of clipboard (count grows)
export function reduce(s: EditorState, a: EditorAction): EditorState;
```
**MOVE index math (tested core).** `toIndex` = position in the **original** array before which the selected block is inserted (`0..length`; `length` = append). `sel = asc(unique(indices))`; `block = sel.map(i => pages[i])`; `remaining = pages without sel`; `insertBase = toIndex − count(sel[k] < toIndex)`; insert `block` into `remaining` at `insertBase`. Explicit tests (pages p0..p4):
- `MOVE [0,1] toIndex 4` → `[p2,p3,p0,p1,p4]`
- `MOVE [3,4] toIndex 1` → `[p0,p3,p4,p1,p2]`
- `MOVE [1,3] toIndex 4` → `[p0,p2,p1,p3,p4]`
- `MOVE [2] toIndex 2` → `[p0,p1,p2,p3,p4]` (no-op)

**ROTATE (cumulative).** per selected page: `rotation = (rotation + (dir==='cw'?90:270)) % 360`. Tests: cw×1=90, cw×4=0, cw×5=90, cw+ccw=0.

**PASTE (duplicate).** insert deep copies of `clipboard` at `atIndex`; count grows; originals untouched. Test: COPY [2] then PASTE at 0 → count+1, `pages[0]` equals old `pages[2]`.

**DELETE guard.** The pure reducer removes indices unconditionally; the **facade** (`editor/index.ts`) refuses a DELETE when `pages.length − selected.length < 1` (can't export a 0-page PDF) and the UI disables Delete in that case. Tested at facade level.

### 3.3 Editor facade + history (`viewer-sdk/editor/index.ts`)
- Owns `sources: Map<srcId, Uint8Array>` and **allocates `srcId`** (monotonic counter). Every load/IMPORT/normalized-image/PASTE-from-external **registers bytes into `sources` before dispatch** — export can never miss a source.
- History: `past[]`, `future[]` of `EditorState`; each mutating op pushes prior + clears `future`. `undo()`/`redo()`; `canUndo`/`canRedo`. `extractSelection(indices)` → `exportPdf(selectedPages, sources)`. `getThumbnails()` renders page previews progressively.

### 3.4 Export (`viewer-sdk/editor/export.ts`) — round-trip target
```ts
// out = PDFDocument.create()
// const docCache = new Map<string, PDFDocument>();          // load each srcId ONCE per export
// for (const ref of pages) {
//   const src = docCache.get(ref.srcId) ?? await PDFDocument.load(sources.get(ref.srcId)!);
//   docCache.set(ref.srcId, src);
//   const [copied] = await out.copyPages(src, [ref.srcPage]); // preserves intrinsic /Rotate
//   const intrinsic = Math.round(copied.getRotation().angle / 90) * 90;  // snap to 90° axis
//   copied.setRotation(degrees(((intrinsic + ref.rotation) % 360 + 360) % 360)); // replace, not add
//   out.addPage(copied);
// }
// return out.save();
export async function exportPdf(pages: PageRef[], sources: Map<string, Uint8Array>): Promise<Uint8Array>;
```
`setRotation` **replaces**; `getRotation().angle` reads the intrinsic (copyPages preserves it); we snap to a 90° axis then add the user delta. Round-trip fixture includes a page with intrinsic `/Rotate 90`: apply user cw → exported angle 180.

### 3.5 Range→206 (`backend/app/ranges.py`)
```python
# parse_range(header, size) -> None (absent/invalid → 200) | (start,end) inclusive (206) | RANGE_NOT_SATISFIABLE (416)
# supports "bytes=start-end", "bytes=start-" (end=size-1), "bytes=-N" (suffix, clamp N<=size).
# multi-range → None (200). start>end or start>=size → 416.
```
`range_response`: **200 sets explicit `Content-Length`** (real `Response`, never chunked → pdf.js switches to ranged mode); every response sets `Accept-Ranges: bytes` + `X-Content-Type-Options: nosniff`; 206 sets `Content-Range: bytes s-e/size` + `Content-Length`; 416 sets `Content-Range: bytes */size`. JWT via pdf.js `httpHeaders.Authorization`; a ranged GET that 401s → SDK `error{kind:'auth'}` → host logs out "Session expired".

### 3.6 Auth, storage, CORS, serving (security-critical — explicit)
- **Auth (`auth.py`):** `POST /auth/login {username,password}` → `{access_token, token_type:"bearer"}`. JWT HS256, claims `{sub, exp}`. `require_user`: `jwt.decode(token, SECRET, algorithms=["HS256"])` (rejects `alg=none`/confusion); 401 on missing/invalid/expired. Passwords: `hashlib.pbkdf2_hmac('sha256', pw.encode(), salt, 200_000)` with a random per-user `salt` (stored beside the hash). Secret: env `JWT_SECRET` else ephemeral per-boot `secrets.token_urlsafe(32)` + logged warning (no committed forgery key; `--workers 1` keeps it consistent within a run).
- **Storage (`storage.py`):** stored path = `DATA_DIR/uploads/<uuid4hex>` — client `filename` is **never** a path, only a `display_name` DB column. Assert `realpath(dest).startswith(realpath(uploads))`. Size cap enforced **while streaming to disk** in chunks: abort + delete partial once cumulative > cap → 413; early-reject on `Content-Length` header > cap. 0 bytes → 400.
- **CORS (`main.py`):** `CORSMiddleware(allow_origins=[CORS_ORIGIN], allow_methods=["GET","POST"], allow_headers=["Authorization","Range","Content-Type"], expose_headers=["Content-Range","Accept-Ranges","Content-Length"])`. Not wildcard; the expose list is required so cross-origin pdf.js can read range headers and enter ranged mode.
- **Serving (`documents.py`):** always `X-Content-Type-Options: nosniff`; `Content-Type` from stored format (never echo client's); renderable (pdf/png/jpg) → `Content-Disposition: inline` else `attachment` + `application/octet-stream` (incl. svg/html). Filename in the header goes through `safe_content_disposition()`: strip CR/LF/`"` and emit RFC 5987 `filename*=UTF-8''<pct-encoded>` — tested against a `"`/CRLF filename.
- **DB (`db.py`):** parameterized (`?`) only; WAL + `busy_timeout`; `uvicorn --workers 1`.
- **POST /documents contract:** multipart `file` + form field `display_name` (defaults to the client filename); server stores under uuid, keeps `display_name` for the list.

### 3.7 Reference toolbar (`Toolbar.tsx`) — exact left→right slots + states
`[thumbnails/scroll-mode ▾]` `[Print]` `[Download]` `[Edit]` `[Rotate]` `[Upload]` │ `Page ‹ [n] ›` `n / N` │ `[Fit ▾ (width | page)]` `[Zoom −]` `[Zoom +]` `NNN%` `[Rotate ↺]` `[Rotate ↻]`.
- Mid `[Rotate]` = rotate current page cw (convenience dup of `↻`); trailing pair = explicit L/R.
- **Active-state:** Fit ▾ shows active mode (width|page); scroll-mode ▾ shows a check on the active mode (continuous|spread).
- **Disabled-state (edges):** `Prev`/`‹` disabled at page 1; `Next`/`›` disabled at page N; `Zoom −` disabled at min scale, `Zoom +` at max; `NNN%` is a **read-only** readout (steppers only — matches reference, no editable input).
- Every icon button gets an `aria-label`; Esc closes the ⋯ menu / returns from viewer; arrow keys page-nav; focus moves to the viewer on open.
- **Drag-reorder coordinate contract:** the editor host converts a drop position to a `MOVE.toIndex` expressed in **original-array coordinates** (the index of the item the block should land *before*, `0..length`) — never post-removal/drop-array coordinates. `editor-reorder.test.ts` includes an assertion that "drop after visible index k" maps to the expected `toIndex`.

---

## 4. Tasks (TDD; each ends in a commit)

> Per task: **failing test → run (fail) → implement → run (pass) → commit.** UI tasks with no unit test are checked by boot smoke + the browser ship-gate.

### Phase 0 — Scaffold & one-command boot `[REQUIRED]`
- [ ] **T0.1** Vite React-TS app in `A/frontend` (pin `pdfjs-dist@4.7.76`, `pdf-lib`; commit `package-lock.json` — generated by `npm install` from the final `package.json`, never hand-edited, re-committed whenever deps change so `npm ci` stays reproducible); FastAPI skeleton + `requirements.txt` (`fastapi uvicorn[standard] python-multipart PyJWT`); `A/README.md`; `.gitignore`; `.env.example`.
- [ ] **T0.2** `A/backend/Dockerfile` (python:3.12-slim, runs as **root** so the bind-mounted `/data` is writable → `pip install -r requirements.txt` → `CMD uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1`). App `makedirs(DATA_DIR/uploads, exist_ok=True)` at startup (not reliant on Compose).
- [ ] **T0.3** `A/frontend/Dockerfile`: `COPY package*.json` → `npm ci` → `COPY .` → `ARG VITE_API_BASE` **before** `npm run build` → `npm run preview -- --host 0.0.0.0 --port 4173`. `vite.config.ts`: `preview.allowedHosts: true`.
- [ ] **T0.4** `docker-compose.yml`: `backend` (env `JWT_SECRET`?, `CORS_ORIGIN=http://localhost:4173`, `MAX_UPLOAD_BYTES`, `SAMPLES_DIR=/samples`; volumes `./A/backend/data:/data` **and `./A/frontend/public/samples:/samples:ro`** so the seed can reach the committed + user-dropped samples across the module split; `healthcheck` GET `/health` with `interval: 5s`, `retries: 5`, `start_period: 5s`), `frontend` (`build.args.VITE_API_BASE=http://localhost:8000`, `4173:4173`, `depends_on: backend: condition: service_healthy`). Note: VITE_API_BASE is build-time; the browser calls `localhost:8000` on the host; CORS_ORIGIN = browser origin, not a service name.
- [ ] **T0.5** `GET /health`→`{"status":"ok"}`; README smoke: `docker compose up` → `/health` 200, frontend loads, zero console errors.

### Phase 1 — Backend `[REQUIRED]`
- [ ] **T1.1 Ranges (TDD):** `test_ranges.py` cases (§3.5). Implement `ranges.py`.
- [ ] **T1.2 DB/storage (TDD):** `db.py` (WAL, parameterized, per-request conn, makedirs), `storage.py` (uuid path, realpath containment, streamed cap, empty reject, `safe_content_disposition`). Tests: `filename="../../x"` lands inside uploads under a generated name; oversize aborts+deletes.
- [ ] **T1.3 Auth (TDD):** `test_auth.py` — login ok; wrong pw 401; no token 401; expired 401; **`alg=none` 401**. Implement `auth.py` + `config.py` secret.
- [ ] **T1.4 Documents API (TDD):** `test_documents.py` — `GET /documents` lists all rows (auth); `POST` (with `display_name`) stores+returns row; oversize→413; empty→400; `GET /documents/{id}` Range→206; `nosniff` present; svg/html→attachment; **`"`/CRLF filename neutralized in Content-Disposition**; ranged GET expired token→401.
- [ ] **T1.5 Seed (idempotent):** users `demo/demo123`, `alice/alice123`. Docs always: committed `simple.pdf` (**≥4 pages** so continuous vs spread is visibly distinct), `sample.png`, `report.docx`; if present: user `big.pdf`, `annotated.pdf`. Varied `uploaded_by`/dates. Re-run = no dupes (by name). Idempotency is name-keyed by design — it will not re-copy changed sample bytes for an existing name (`rm -rf A/backend/data/` to re-seed fresh).

### Phase 2 — viewer-sdk `[REQUIRED]`
- [ ] **T2.1** `emitter.ts`, `types.ts`, `worker.ts` — verify the `pdf.worker.min.mjs?url` import **resolves at build** (`npm run build` succeeds; wrong filename fails the build, so assert here, not just at runtime).
- [ ] **T2.2 Normalize (TDD):** `normalize.test.ts` — `imageToPdfBytes(png,'image/png')` → 1 page sized to image. (EXIF orientation ignored — Assumptions.)
- [ ] **T2.3 Reorder (TDD):** `editor-reorder.test.ts` — the four MOVE cases (§3.2). Implement MOVE.
- [ ] **T2.4 Rotation (TDD):** `editor-rotation.test.ts` — cw×1/×4/×5, cw+ccw. Implement ROTATE.
- [ ] **T2.5 Export (TDD):** `editor-export.test.ts` — 3-page fixture (one intrinsic `/Rotate 90`): delete p2, rotate p0 cw, MOVE last→0, COPY+PASTE → re-parse asserts count/order/rotations (incl. intrinsic+delta). Implement `export.ts` + PASTE/DELETE/COPY/IMPORT + per-export doc cache.
- [ ] **T2.6 Facade + history (TDD):** `editor-history.test.ts` — undo restores prior `pages`; new op after undo clears `future`; `canUndo/canRedo`; DELETE-to-zero refused. Implement `editor/index.ts` incl. `srcId` allocation + source registration + `extractSelection`.
- [ ] **T2.7 Viewer:** `viewer.ts`+`render.ts` — load (url range / data), zoom/fit(width|page)/rotate/goto/next/prev, scroll modes, events, annotation layer (highlights), `export`, `print`. Check: no "fake worker" warning under build+preview.

### Phase 3 — demo-host view/nav `[REQUIRED]`
- [ ] **T3.1 State + API client:** `store.tsx`, `api/client.ts` — JWT attach; 401→`sessionExpired` message; typed 413/400/network.
- [ ] **T3.2 Login:** `Login.tsx` + flow; token in memory + localStorage; wrong-creds + session-expired messages.
- [ ] **T3.3 Attachment list:** `AttachmentList.tsx` — columns, open, ⋯ menu, Upload (progress + success + **error toast** 413/400/network), **empty state**.
- [ ] **T3.4 Viewer screen:** `ViewerScreen.tsx`, `Toolbar.tsx` (§3.7 exact slots + disabled/active states), `ThumbnailRail.tsx` (active-page highlight + scroll-into-view), `usePdfViewer.ts`, `FallbackPanel.tsx`. Routes: pdf→url+JWT (206); image→normalize→data; other→fallback. **Loading state** (page 1 on first 206 + determinate progress); **error panel** (Retry/Download) on SDK `error`; `%` readout; fit-width vs fit-viewport (active shown); continuous vs spread; jump; N/total; highlights. A11y per §3.7.

### Phase 4 — editor + save/print/upload-back `[REQUIRED]`
- [ ] **T4.1 Editor UI:** `EditorScreen.tsx` — thumbnail grid with **skeleton/progressive load**; multi-select (click/shift/ctrl); **drag-reorder w/ drop-indicator → MOVE**; toolbar Import/Delete/Rotate L-R/Extract/Undo/Redo/Copy/Paste. Disabled: selection-dependent ops off when empty; **Delete refused when it would empty pages** (button disabled + tooltip); Undo/Redo bound to `canUndo/canRedo` + Ctrl+Z/Ctrl+Y; thumbnails re-render on rotate.
- [ ] **T4.2 Export/save (A4):** export → download `<display>-edited.pdf` (Blob + `a[download]`); "Exporting…" state + success confirmation.
- [ ] **T4.3 Extract (A2):** `extractSelection` → download `<display>-extract.pdf` (selected pages only).
- [ ] **T4.4 Print (A3):** viewer `print()` → browser print of rendered doc.
- [ ] **T4.5 Upload-back + prove (A5):** POST exported bytes with `display_name=<display>-edited.pdf` (Format `pdf`, `uploaded_by`=current user, `uploaded_on`=now) → list refresh + success toast with **"Open"** → opens the new doc showing applied ops = in-app round-trip proof.

### Phase 5 — verification `[REQUIRED]`
- [ ] **T5.1** All Vitest + pytest green; lint: no `demo-host`/`api` imports under `viewer-sdk/`. Test commands documented in README (§8).
- [ ] **T5.2** Boot smoke: `docker compose up` clean; zero console errors; no "fake worker" warning.
- [ ] **T5.3** Browser ship-gate (Claude in Chrome): drive every acceptance criterion; assert big.pdf request is **cross-origin 206** (Network tab); assert jump/N-of-total + both scroll modes on `simple.pdf`; verify print by asserting `window.print` fires + print CSS renders the canvas (final visual = manual step); diff chrome vs reference screenshots; score 0–100; loop fix→re-test until all PASS & overall ≥95. Log `C/validation.md`.

### Phase 6 — docs `[REQUIRED]`
- [ ] **T6.1** `B/ARCHITECTURE.md` (diagram, state table, tradeoffs incl. localStorage-token, linearization, a11y; "1 more day" incl. A6 + Tier2/3 + owner-scoping + EXIF).
- [ ] **T6.2** `C/changes-from-ai.md`; remind user to export transcript → `C/transcript.md`.

---

## 5. Acceptance criteria → task + test matrix

| Criterion | Task(s) | Proof |
|-----------|---------|-------|
| Each service one command, zero console errors | T0.2–0.5, T5.2 | `docker compose up`; console clean; no fake-worker |
| List + upload work | T1.4, T3.3, T4.5 | seeded rows; upload appears + toast; empty/error states |
| A1 controls all work (incl. **jump + N/total**) + annotations render | T2.7, T3.4, T5.3 | ship-gate ticks each control; highlights on `annotated.pdf` |
| big.pdf shows 206 range responses | T1.1, T1.4, T3.4, T5.3 | Network: **cross-origin** 206 + `Content-Range`; page 1 before full load |
| Each editor op round-trips (re-open exported) | T2.3–2.6, T4.2, T4.5 | export test + **upload-back→Open** shows ops applied |
| Extract selected pages | T2.6, T4.3 | extracted file re-opens with exactly selected pages |
| Print + save produce valid PDFs | T4.2, T4.4, T5.3 | saved file re-opens; `window.print` fires + print CSS (visual = manual) |
| Edited PDF uploads back | T4.5 | new row (`<name>-edited.pdf`, current user) opens correctly |
| Protected routes reject missing/expired/forged JWT | T1.3 | pytest 401 incl. `alg=none` |
| Upload rejects oversize/empty; serves safely | T1.2, T1.4 | 413/400; nosniff; svg/html attachment; traversal + header-injection contained |
| Image opens as 1-page doc (view/edit) | T2.2, T3.4 | png opens `1/1`; rotate/export work |
| Any file opens (fallback) | T3.4 | `report.docx` → download fallback |

---

## 6. `[NOT doing]` (deliberately left alone)

- **A6 bonuses** (redaction, text annotations, signature fields, bookmarks) — deferred; `B/ARCHITECTURE.md` stretch only.
- **Tier 2/3 conversions** (text/CSV→PDF; Office→PDF converter) — deferred; no LibreOffice/Gotenberg.
- **Postgres / DB container** — SQLite embedded; not swapping.
- **Owner-scoped documents / RBAC / refresh tokens / registration** — shared library + single access token by design.
- **httpOnly-cookie auth / CSRF** — localStorage token is a deliberate simplification, acceptable *because* untrusted-file XSS vectors are closed (nosniff + attachment + generated paths + header sanitization). Stated in ARCHITECTURE.md.
- **Plugin/renderer framework** — no abstraction until a 2nd renderer exists (YAGNI); format routing is a host `switch`.
- **EXIF auto-orientation for images** — dimensions preserved; orientation tag ignored (documented).
- **Reformat/refactor of anything outside these files.**

---

## 7. Assumptions & risks

1. **Samples:** user provides `A/frontend/public/samples/big.pdf` (linearized, `qpdf --linearize`) + `annotated.pdf` (highlights). Seed tolerant if absent. **The 206-streaming and existing-highlights criteria are gated on these files being present**; every other criterion demos fully from committed `simple.pdf`/`sample.png`/`report.docx`, so `docker compose up` is never broken by missing files. If a large PDF is available I'll `qpdf --linearize` it.
2. `simple.pdf` committed (≥4 pages), generated once by committed `scripts/gen-simple-pdf.mjs` (pdf-lib) — reproducible, byte-valid.
3. Config env-overridable: `MAX_UPLOAD_BYTES=50MB`, JWT expiry 60 min, `CORS_ORIGIN=http://localhost:4173`, ephemeral JWT secret if unset, `DATA_DIR` defaults `/data` (Docker) / `./data` (off-Docker).
4. Frontend served via `vite preview` (build) in Docker; `preview.allowedHosts:true`.
5. **Risk:** normalized-image (in-memory) docs don't range-stream — fine (small; only big.pdf needs 206).
6. **Risk:** annotation layer renders *existing* highlights (read); authoring is A6.
7. **Risk:** ephemeral JWT secret → backend restart logs everyone out; acceptable for demo; pin `JWT_SECRET` to persist.
8. **Assumption:** source PDFs have `/Rotate` a multiple of 90 (snapped defensively in export).

---

## 8. Run

```bash
docker compose up          # backend :8000, frontend :4173  → open http://localhost:4173
# login: demo / demo123    (or alice / alice123)
```
**Non-Docker** (README): backend — `cd A/backend && python -m venv .venv && source .venv/bin/activate` (Windows Git-Bash: `source .venv/Scripts/activate`) `&& pip install -r requirements.txt && uvicorn app.main:app --reload` (DATA_DIR defaults to `./data`). Frontend — `cd A/frontend && npm ci && VITE_API_BASE=http://localhost:8000 npm run dev`.
**Running tests** (README): frontend `cd A/frontend && npm ci && npm test`; backend `cd A/backend && pip install -r requirements.txt && pytest` (pytest generates its own fixtures; sample files not required).
