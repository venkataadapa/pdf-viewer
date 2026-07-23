import { GlobalWorkerOptions } from 'pdfjs-dist';
// pdfjs-dist@4.7.76 ships build/pdf.worker.min.mjs — Vite resolves ?url to a bundled asset URL.
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let configured = false;

// Idempotent — safe to call from every viewer/editor construction.
export function ensureWorker(): void {
  if (configured) return;
  GlobalWorkerOptions.workerSrc = workerUrl;
  configured = true;
}
