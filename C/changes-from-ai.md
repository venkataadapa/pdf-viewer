# Changes from AI output — what I changed and why

This project was built with AI assistance (plan → hardened via 5-persona review → implemented by two builder subagents → integrated + verified). This file records where the **final code diverged from the AI's first-pass output**, and why. It's a living list — updated through the boot smoke and browser ship-gate.

## Integration changes (made while wiring the pieces together)

1. **Seed: fixed allowlist → ingest every file in `public/samples/`.**
   The builder's `seed.py` only seeded a hardcoded list (`simple.pdf`, `sample.png`, `report.docx`, `big.pdf`, `annotated.pdf`). The real samples dropped into the folder were named differently (`flyer.pdf`, `index.pdf`, `somatosensory.pdf`, two screenshots), so they'd have been silently skipped. **Changed** `_seed_documents` to enumerate all regular files (sorted, deterministic), keeping curated metadata for known names and rotating `uploaded_by`/dates for the rest. *Why:* robust to whatever files are present, no brittle name-matching, and the demo list reflects the actual folder.

## Backend deviations from the plan (builder-reported, accepted)

2. **Added `pytest` + `httpx` to `requirements.txt`.** Needed for the documented backend test command and FastAPI's `TestClient`. No new *runtime* libraries. *Candidate note:* could split into `requirements-dev.txt` for a leaner production image.
3. **Added `pytest.ini`** (`pythonpath=.`) so `app` imports cleanly under pytest. Config only, no behavior.
4. **Used FastAPI `@app.on_event("startup")`** rather than the newer `lifespan` handler — works, minimal diff; the only deprecation warning from our own code.

## Frontend deviations from the plan (builder-reported, accepted)

5. **Pinned the scaffold stack.** `npm create vite` produced React 19 / Vite 8 / oxlint / TS 6; overrode to the **locked** React 18 + Vite 5 + ESLint + TS 5. *Why:* the brief locks the stack.
6. **One `styles/app.css`** instead of `styles/*.css`. *Why:* ponytail — no per-component CSS sprawl for a demo.
7. **`useThumbnails` fetches full document bytes** to render the viewer's thumbnail rail, even for URL-loaded PDFs (thumbnails need the whole doc). The viewer itself still **range-streams by URL**, so the `big.pdf` 206 criterion is unaffected. Marked `// ponytail:` with an upgrade path (server-side thumbnails).
8. **Viewer eager-renders all pages** (fine at sample sizes; marked with a virtualization upgrade path).

## Notes

- The two reference **screenshots** in `public/samples/` are seeded as image documents (harmless, exercises the PNG-as-document path). Remove them from the folder to drop them from the list.
- No `big.pdf`/`annotated.pdf` by those exact names were present; the **206 streaming** criterion is demonstrated instead via the multi-chunk PDFs actually present (`flyer.pdf` 302 KB, `somatosensory.pdf` 132 KB) — 206 range responses are visible. The **existing-highlights** criterion needs a PDF that actually contains highlight annotations; add one to `public/samples/` to demo it live.

## Ship-gate fixes (found by driving the live app in a browser)

9. **206 range streaming wasn't actually exercised → fixed.** The viewer loaded PDFs with pdf.js `disableStream: false`, so small sample files streamed fully in one GET and **no 206s fired**. Browser network capture caught it (`0×206`). **Changed** `viewer.ts` to `disableStream: true` + `disableAutoFetch: true` → pdf.js now fetches page 1's bytes via HTTP 206 and defers the rest. Re-verified: 3× 206 with `Content-Range`. *Why:* the 206 criterion is only meaningful if the viewer genuinely range-requests.
10. **Thumbnail rail did a redundant full download → fixed.** `useThumbnails` fetched the entire file bytes to render the rail, contradicting "page 1 before full download." **Changed** the SDK viewer to expose `thumbnail(pageNum,width)` (renders from the already-range-loaded doc) and rewired `usePdfViewer`/`ViewerScreen` to stream rail thumbnails from it; **deleted** the now-dead `useThumbnails.ts`. *Why:* everything now streams via 206 — no separate full download. (Touched `viewer.ts`, `types.ts`, `usePdfViewer.ts`, `ViewerScreen.tsx`.)

## Final state (MVP)
- Full stack verified live under Docker: **35 pytest + 14 Vitest green**, **26/26 browser acceptance criteria PASS**, **0 console errors**, overall ≈99/100. See `C/validation.md`.

## Round 2 — fixes & features from user review (all verified live)

**Bugs fixed:**
- **Viewer "Upload" button acted as a back button** — it was wired to `goList`. Now opens a file picker → uploads to the library → success toast with "Open" → stays on the current document. (`ViewerScreen.tsx`)
- **Editor drag-reorder silently failed with a real mouse** — HTML5 DnD had no `dataTransfer` payload (only Playwright's synthetic drag worked). Added `setData`/`effectAllowed`/`dropEffect`; plus an explicit **SWAP** action + button (unit-tested). (`EditorScreen.tsx`, `editor/model.ts`, `types.ts`)
- **Selection highlight too subtle** → stronger ring + blue tint + check badge.
- **Import/Delete/Copy/Paste worked but gave no feedback** → added toasts, **labeled every ribbon button**, clipboard count on Paste, and a "click to select, drag to reorder" hint. (These ops were functional; the reports were UX-clarity.)

**Features added:**
- **Grid:** pagination (**5/page** default so the seed spans 2 pages) with a **highlighted pager chip**; a **sort caret on every column** (dim ↕ / active ▲▼); **Download + Edit moved from the ⋯ menu to per-row icons** (+ Open); an **"Actions" column header**; **bulk select → ZIP download** (new backend `POST /documents/download-zip`, stdlib `zipfile`); **multi-file upload**.
- **Removed the History button** — it only duplicated grid metadata (uploaded on/by/format/size).
- **Viewer "Download scan"** — flattened, image-only ("imaged") PDF export (redaction-safe).
- **Responsive/mobile CSS** — table scrolls horizontally, editor ribbon goes icons-only, thumbnail rail hidden on phones, headers wrap, no horizontal page overflow at 390 px.

**Verified:** **45/45 browser QA criteria PASS, 0 console errors**; **17 Vitest + 37 pytest** green. See `C/validation.md` §Round 2.

## Round 3 — versioning, in-place edit, polish (all verified live)

- **Editing now updates the SAME document** instead of creating a `-edited.pdf` copy. New backend `PUT /documents/{id}` replaces the bytes in place (same id + display_name); the editor's Save calls it. (`documents.py`, `db.update_document`, `client.updateDoc`, `EditorScreen.tsx`)
- **Version history / audit table.** New `document_versions` table snapshots every create/edit/restore (the prior bytes are **never deleted**). Endpoints: `GET /documents/{id}/versions`, `GET …/versions/{n}` (download a past version), `POST …/restore/{n}` (restore as current → new version). Seed records v1 for each seeded doc. (`db.py` schema + queries, `documents.py`, `seed.py`, +3 pytest)
- **History revived as real version history.** The History row-action (removed in Round 2 because it only echoed grid data) is back — now it opens a **versions modal** listing every version with action/uploader/date/size, a **current** badge, plus **Download** and **Restore** per version. (`AttachmentList.tsx` `VersionsModal`, `client` version fns)
- **Bug fixed by the versions QA:** `PUT` was blocked by CORS (middleware allowed only `GET`/`POST`) → edits silently failed. Added `PUT` to `allow_methods`. (`main.py`)
- **Centered the Actions-column icons** (were right-aligned and looked odd). (`app.css`)

**Verified:** **48/48 browser QA criteria PASS, 0 console errors**; **17 Vitest + 40 pytest** green (7 browser suites incl. a dedicated versions suite). See `C/validation.md` §Round 3.

