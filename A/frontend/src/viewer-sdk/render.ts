import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

// Render a page into a canvas at a given scale + rotation. Returns the canvas.
export async function renderPageToCanvas(
  page: PDFPageProxy,
  scale: number,
  rotation: number,
  canvas: HTMLCanvasElement,
): Promise<void> {
  const viewport = page.getViewport({ scale, rotation });
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('renderPageToCanvas: no 2d context');
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  canvas.width = Math.ceil(viewport.width * dpr);
  canvas.height = Math.ceil(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;
  const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
  await page.render({ canvasContext: ctx, viewport, transform }).promise;
}

// Render a small thumbnail data-URL for a page at a target width.
export async function renderThumbnail(
  page: PDFPageProxy,
  targetWidth: number,
  rotation = 0,
): Promise<string> {
  const base = page.getViewport({ scale: 1, rotation });
  const scale = targetWidth / base.width;
  const viewport = page.getViewport({ scale, rotation });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('renderThumbnail: no 2d context');
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toDataURL('image/png');
}

// Draw existing highlight annotations onto an overlay div, positioned over the canvas.
// Read-only: authoring highlights is out of scope (A6). We surface pdf.js's parsed
// annotation rects for the 'Highlight' subtype so reviewers see existing markup.
export async function renderHighlightLayer(
  page: PDFPageProxy,
  scale: number,
  rotation: number,
  layer: HTMLDivElement,
): Promise<void> {
  layer.innerHTML = '';
  const viewport = page.getViewport({ scale, rotation });
  layer.style.width = `${Math.floor(viewport.width)}px`;
  layer.style.height = `${Math.floor(viewport.height)}px`;
  const annotations = await page.getAnnotations();
  for (const a of annotations) {
    if (a.subtype !== 'Highlight') continue;
    const rect = a.rect as [number, number, number, number];
    // convertToViewportRectangle maps PDF coords → viewport (device) coords.
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(rect);
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const box = document.createElement('div');
    box.className = 'pdf-highlight';
    box.style.position = 'absolute';
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${Math.abs(x2 - x1)}px`;
    box.style.height = `${Math.abs(y2 - y1)}px`;
    layer.appendChild(box);
  }
}

export type { PDFDocumentProxy, PDFPageProxy };
