# Frontend — PDF Viewer/Editor

React 18 + TypeScript + Vite. Ships a framework-agnostic **viewer SDK** (`src/viewer-sdk/`,
vanilla TS, no React) and a React **demo-host** (`src/demo-host/`) that embeds it.

## Layout

```
src/viewer-sdk/   vanilla TS — createPdfViewer, createPdfEditor, imageToPdfBytes, isRenderable
src/demo-host/    React app — login, attachment list, viewer, editor
tests/            vitest (node env) — pure editor/model + export + normalize logic
scripts/          committed sample generators (pdf-lib)
public/samples/   committed baseline samples: simple.pdf, sample.png, report.docx
```

The `viewer-sdk` module boundary is **lint-enforced**: it may not import React, the demo-host,
or the api client (ESLint `no-restricted-imports`).

## Commands

```bash
npm ci                                   # reproducible install from package-lock.json
npm test                                 # vitest run (5 files, pure logic — no DOM)
npm run build                            # tsc -b && vite build
npm run lint                             # eslint (enforces the SDK module boundary)
npm run gen-sample                       # regenerate public/samples/simple.pdf
node scripts/gen-samples.mjs             # regenerate sample.png + report.docx

# dev against a local backend
VITE_API_BASE=http://localhost:8000 npm run dev
```

## Config

- `VITE_API_BASE` — **build-time** base URL for backend calls (default `http://localhost:8000`).
  The browser calls this host directly, so under Docker Compose it is the host origin
  (`http://localhost:8000`), not the compose service name. The backend `CORS_ORIGIN` must
  equal the browser origin (`http://localhost:4173`).

## Docker

`Dockerfile` builds the app (`ARG VITE_API_BASE` before `npm run build`) and serves it with
`vite preview` on port **4173**. `vite.config.ts` sets `preview.allowedHosts: true`.
