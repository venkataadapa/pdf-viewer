import { PDFDocument } from 'pdf-lib';
import type { DocFormat } from './types';

// Embed an image as a single PDF page sized exactly to the image so it flows
// through the one render/edit pipeline. EXIF orientation is ignored (documented).
export async function imageToPdfBytes(bytes: Uint8Array, mime: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const isPng = mime === 'image/png' || mime === 'png';
  const img = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const page = doc.addPage([img.width, img.height]);
  page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  return doc.save();
}

// Only pdf/png/jpg render in-viewer; everything else falls back to download.
export function isRenderable(format: DocFormat): boolean {
  return format === 'pdf' || format === 'png' || format === 'jpg';
}
