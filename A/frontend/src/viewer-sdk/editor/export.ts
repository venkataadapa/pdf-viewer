import { PDFDocument, degrees } from 'pdf-lib';
import type { PageRef } from '../types';

// Assemble a valid PDF from ordered page refs + a srcId→bytes map.
// Per-export doc cache: load each source PDF ONCE. setRotation REPLACES (does not add),
// so we snap the intrinsic /Rotate to a 90° axis then apply the user delta.
export async function exportPdf(
  pages: PageRef[],
  sources: Map<string, Uint8Array>,
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const docCache = new Map<string, PDFDocument>();

  for (const ref of pages) {
    let src = docCache.get(ref.srcId);
    if (!src) {
      const bytes = sources.get(ref.srcId);
      if (!bytes) throw new Error(`exportPdf: missing source bytes for srcId ${ref.srcId}`);
      src = await PDFDocument.load(bytes);
      docCache.set(ref.srcId, src);
    }
    const [copied] = await out.copyPages(src, [ref.srcPage]); // preserves intrinsic /Rotate
    const intrinsic = Math.round(copied.getRotation().angle / 90) * 90; // snap to 90° axis
    copied.setRotation(degrees(((intrinsic + ref.rotation) % 360 + 360) % 360)); // replace, not add
    out.addPage(copied);
  }

  return out.save();
}
