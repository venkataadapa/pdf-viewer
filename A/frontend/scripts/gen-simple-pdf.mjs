// Generates a valid ≥4-page PDF at public/samples/simple.pdf (reproducible).
// Run once: `node scripts/gen-simple-pdf.mjs`. Committed output is the baseline sample.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'public', 'samples');
const outFile = join(outDir, 'simple.pdf');

const PAGES = 5; // ≥4 so continuous vs spread scroll is visibly distinct

const doc = await PDFDocument.create();
doc.setTitle('Simple Sample Document');
const font = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);

const colors = [
  rgb(0.16, 0.42, 0.72),
  rgb(0.72, 0.24, 0.24),
  rgb(0.2, 0.55, 0.32),
  rgb(0.55, 0.4, 0.72),
  rgb(0.85, 0.55, 0.15),
];

for (let i = 0; i < PAGES; i++) {
  const page = doc.addPage([595, 842]); // A4 portrait
  const { width, height } = page.getSize();
  page.drawRectangle({ x: 0, y: height - 120, width, height: 120, color: colors[i % colors.length] });
  page.drawText(`Simple PDF`, { x: 48, y: height - 78, size: 34, font: bold, color: rgb(1, 1, 1) });
  page.drawText(`Page ${i + 1} of ${PAGES}`, { x: 48, y: height - 108, size: 16, font, color: rgb(1, 1, 1) });
  page.drawText(
    'This is a generated baseline sample for the PDF viewer/editor demo.',
    { x: 48, y: height - 180, size: 13, font, color: rgb(0.15, 0.15, 0.15) },
  );
  page.drawText(
    `Use next/prev, jump, zoom, fit-width/page, rotate, and both scroll modes.`,
    { x: 48, y: height - 205, size: 13, font, color: rgb(0.15, 0.15, 0.15) },
  );
  // big page number watermark to make reorder/rotation visible in the editor
  page.drawText(`${i + 1}`, { x: width / 2 - 60, y: height / 2 - 80, size: 200, font: bold, color: rgb(0.9, 0.9, 0.9) });
}

const bytes = await doc.save();
mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, bytes);
console.log(`Wrote ${outFile} (${PAGES} pages, ${bytes.length} bytes)`);
