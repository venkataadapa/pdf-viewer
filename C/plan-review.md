# Plan Hardening Log — 5-Persona Review Loop

Method: the draft plan was reviewed by **5 independent reviewers** (Product, Architect, UX, DevEx, Security), each scoring **0–10** and listing gaps by severity (High / Med / Low). A score ≥9 requires **zero High or Medium** gaps. After each round the plan was patched and re-reviewed. **Exit condition:** all five ≥9 with zero High/Med gaps (max 4 iterations). Reviewers ran as independent subagents so critique was not self-graded.

## Score progression

| Persona | Iter 1 (v1) | Iter 2 (v2) | Iter 3 (v3) | Iter 4 (v4) |
|-----------|:-----------:|:-----------:|:-----------:|:-----------:|
| Product   | 7 | 9 | 10 | 10 |
| Architect | 6 | 8 | 9 | **10** |
| UX        | 6 | 9 | 10 | 10 |
| DevEx     | 6 | 8 | 8 | **9** |
| Security  | 6 | 9 | 10 | 10 |
| **Min**   | **6** | **8** | **8** | **9 ✅** |

**Exit:** iteration 4 — all ≥9, zero High/Medium gaps. Final plan → `C/plan.md`.

---

## Iteration 1 (v1) — draft

### Product 7/10
- **[High]** `Extract` had no reducer action and no defined user outcome. → Added `extractSelection()` (export selected pages → `<name>-extract.pdf`) + acceptance row.
- **[High]** "Prove round-trip by re-opening exported" was only unit-tested, never a wired user flow. → A5 upload-back now surfaces an **"Open"** action that reopens the edited doc showing applied ops (in-app proof).
- **[Med]** Missing empty / error / loading states (list, upload, viewer). → Added empty-list state, upload error toasts, viewer error panel wired to SDK `error`.
- **[Med]** `fit-viewport` (brief) vs `fit-page` (plan) naming unreconciled. → Stated `fitPage() === brief "fit-to-viewport"`, labelled toolbar.
- **[Med]** Copy-Paste semantics ambiguous. → COPY = non-destructive to clipboard; PASTE = insert **copies** (count grows); drag = MOVE (reorder). Tested.
- **[Low]** Seed centerpiece fragile on user-supplied files; pdf.js worker unverified; upload-back filename/format unspecified. → Committed baseline samples always seed; worker verified at build; `<name>-edited.pdf` + current-user + `pdf` format pinned.

### Architect 6/10
- **[High]** Export rotation wrong: pdf-lib `setRotation` **replaces**, not adds, and `PageRef` had no intrinsic field. → Read intrinsic off the copied page (`getRotation().angle`), snap to 90° axis, add user delta, then `setRotation`. Round-trip fixture includes intrinsic `/Rotate 90`.
- **[High]** MOVE `toIndex` semantics undefined; tests asserted nothing falsifiable. → Pinned `toIndex` = original-array insert-before index; `insertBase = toIndex − count(sel < toIndex)`; four explicit expected arrays.
- **[High]** Range/206 missing the pieces that make pdf.js stream: explicit `Content-Length` on the 200, open-ended `bytes=N-`, suffix `bytes=-N`, mid-stream 401. → All specified in §3.5; SDK emits `error{kind:'auth'}` on ranged 401.
- **[Med]** `srcId` allocation for merged/normalized sources undefined (export could miss a source). → Facade owns `srcId` allocation + registers bytes before dispatch.
- **[Med]** SQLite concurrency under uvicorn unaddressed. → per-request connection, WAL, `busy_timeout`, `--workers 1`.
- **[Med]** `simple.pdf` generate-vs-commit contradiction. → Committed, generated once by a committed pdf-lib script.
- **[Low]** EXIF orientation, undo/redo future-clear invariant, worker wiring, SDK-boundary lint. → All added.

### UX 6/10
- **[High]** Toolbar mapping incomplete/ambiguous vs reference (mid Rotate + trailing L/R pair). → §3.7 enumerates every slot left→right with disambiguation.
- **[High]** big.pdf progressive-load UX undefined. → Loading state: render page 1 on first 206 + determinate progress from `loadprogress`.
- **[High]** No error/failed-render state. → Error panel (Retry/Download) wired to SDK `error`, distinct from unrenderable fallback.
- **[High]** Editor destructive/empty states (empty-selection, delete-last-page). → Ops disabled when selection empty; delete-to-zero blocked.
- **[High]** Undo/Redo affordance/disabled + keyboard. → Bound to `canUndo/canRedo` + Ctrl+Z/Ctrl+Y.
- **[Med]** Upload error, 401/expired UX, active-page rail highlight, drag-reorder feedback, rotate/fit active-state. → All specified.
- **[Low]** A11y basics; dual success signals. → aria-labels, Esc, arrow-key nav, focus; "Exporting…" + success on export and upload-back.

### DevEx 6/10
- **[High]** `VITE_API_BASE` set as runtime env but Vite inlines at **build** time. → Passed as a Docker build ARG before `npm run build`.
- **[High]** `simple.pdf` generate-vs-commit contradiction (placeholder). → Committed + reproducible generator script.
- **[Med]** CORS origin unpinned; pdf.js worker unimplemented; `/health` missing; data-dir volume permissions; non-Docker README missing venv/pip/requirements. → All pinned/added.
- **[Low]** Samples-absent boot gating; `vite preview` allowedHosts. → Gating documented; `preview.allowedHosts:true`.

### Security 6/10
- **[High]** Path traversal via upload filename. → Store under server-generated uuid; client filename is display-only; realpath containment assert + test.
- **[High]** JWT decode didn't pin algorithm (`alg=none`/confusion). → `algorithms=["HS256"]` + `alg=none` rejection test.
- **[High]** JWT secret defaultable/committable = forgery key. → env `JWT_SECRET` else ephemeral `secrets.token_urlsafe(32)`; no committed secret.
- **[Med]** Missing `nosniff` + `Content-Disposition` on inline path; size cap not enforced before buffering; IDOR undeclared. → nosniff always; server-set Content-Type; inline vs attachment; streamed size cap; **documents declared a shared library** (IDOR closed by design).
- **[Low]** Range-parser abuse cases; localStorage token tradeoff. → Enumerated + tested; tradeoff documented.

---

## Iteration 2 (v2)

- **Product 9/10** — all 8 gaps closed; 3 Low (simple.pdf ≥4 pages for spread demo; jump/N-total in matrix; print proof honesty).
- **Architect 8/10** — math re-verified correct by hand (all four MOVE arrays; 90+90=180). One **[Med]**: FastAPI `CORSMiddleware` defaults would block the cross-origin authed 206 (Authorization/Range not allowed, range headers not exposed). Plus 4 Low (delete-to-zero wording; snap non-90 intrinsic; per-export doc cache; POST display-name field).
- **UX 9/10** — all 12 gaps closed; 3 Low (editor-grid loading; toolbar edge/active states; `%` editable vs read-only).
- **DevEx 8/10** — all 9 gaps closed; 3 **[Med]** newly surfaced (data-dir `makedirs` at startup vs shadowed bind-mount; **pdfjs worker filename version-fragile/unpinned**; `npm ci`/lockfile + test-run commands undocumented) + 2 Low.
- **Security 9/10** — all 8 gaps closed; ephemeral-secret approach confirmed sound; 2 Low (Content-Disposition filename injection; pbkdf2 params unstated).

**Patched in v3:** CORS allow/expose headers pinned; delete-to-zero guard; intrinsic snap; per-export `Map<srcId,PDFDocument>`; `display_name` field; `%` read-only + toolbar edge/active states; editor-grid skeleton; `makedirs` at startup + root container; `pdfjs-dist@4.7.76` pinned with matching worker path verified at build; `npm ci` + committed lockfile + README test commands; `depends_on`+healthcheck; `safe_content_disposition()` + test; pbkdf2 params (`sha256`, per-user salt, 200k); simple.pdf ≥4 pages; jump/N-total + print honesty in matrix.

---

## Iteration 3 (v3)

- **Product 10/10** — GAPS: none.
- **Architect 9/10** — MOVE arrays + rotation re-verified exactly against pdf-lib replace-semantics. 1 Low: drag→`toIndex` host conversion was untested UI glue.
- **UX 10/10** — GAPS: none.
- **Security 10/10** — GAPS: none; all non-negotiables confirmed with matching tests; `pdfjs-dist@4.7.76` confirmed to ship `build/pdf.worker.min.mjs`.
- **DevEx 8/10** — one **newly surfaced [Med]**: `SAMPLES_DIR` was a dangling reference — committed samples live under `A/frontend/public/samples/` but the backend builds from `A/backend` and couldn't reach them, so a fresh-clone seed would find nothing → empty list. Plus 2 Low (healthcheck timing; lockfile drift note).

**Patched in v4:** backend bind-mounts `./A/frontend/public/samples:/samples:ro` + `SAMPLES_DIR=/samples`; off-Docker default anchored on module file; seed copies into `DATA_DIR/uploads`; healthcheck `interval/retries/start_period`; lockfile discipline note; §3.7 drag→`toIndex` **original-array coordinate contract** + `editor-reorder.test.ts` assertion.

---

## Iteration 4 (v4) — final

- **Product 10/10** — none (carried).
- **Architect 10/10** — drag-coordinate contract closed and tested; samples mount + healthcheck confirmed to introduce **no boundary regressions** (SDK still imports nothing from host/backend; mount is runtime data only). GAPS: none.
- **UX 10/10** — none (carried; v4 diff doesn't touch UX surface).
- **DevEx 9/10** — SAMPLES_DIR reachability + healthcheck + lockfile confirmed closed and coherent (off-Docker path resolves from documented CWD; `:ro` + copy-to-uploads sound). 2 Low noted → **folded in**: SAMPLES_DIR resolved as an absolute module-anchored path (CWD-independent) + missing-dir warning; name-keyed idempotency documented.
- **Security 10/10** — none (carried; v4 diff doesn't touch security posture).

**Result:** all five personas ≥9, **zero High/Medium/Low gaps outstanding**. Plan is final.

---

## Notable independently-verified correctness checks
- **Reorder index math:** a reviewer hand-ran `insertBase = toIndex − count(sel < toIndex)` on all four MOVE cases — every expected array reproduced exactly; `insertBase` proven non-negative.
- **Cumulative + intrinsic rotation:** intrinsic `/Rotate 90` + user cw → snap(90)+90 = **180**, matching the round-trip fixture; `setRotation` replace-semantics confirmed against pdf-lib.
- **206 streaming:** identified that the 200 response must send explicit `Content-Length` (not chunked) **and** CORS must expose `Content-Range`/`Accept-Ranges`/`Content-Length` for cross-origin pdf.js to enter ranged mode — both now pinned.
- **pdfjs worker:** `pdfjs-dist@4.7.76` confirmed (from the npm tarball) to ship `build/pdf.worker.min.mjs`; import verified to resolve at build time.
