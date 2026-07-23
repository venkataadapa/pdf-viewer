import { describe, it, expect } from 'vitest';
import { PDFDocument, degrees } from 'pdf-lib';
import { reduce } from '../src/viewer-sdk/editor/model';
import { exportPdf } from '../src/viewer-sdk/editor/export';
import type { EditorState, PageRef } from '../src/viewer-sdk/types';

// Build a 3-page source PDF. Each page gets a UNIQUE width so we can detect order
// after export (width is preserved by copyPages and readable via getSize()).
// Page 1 (index 1) gets intrinsic /Rotate 90.
async function makeFixture(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const p0 = doc.addPage([100, 400]); // width 100 → marker for source page 0
  const p1 = doc.addPage([200, 400]); // width 200 → marker for source page 1
  const p2 = doc.addPage([300, 400]); // width 300 → marker for source page 2
  void p0;
  void p2;
  p1.setRotation(degrees(90)); // intrinsic /Rotate 90 on source page 1
  return doc.save();
}

describe('exportPdf round-trip (§3.4)', () => {
  it('applies delete / rotate / move / copy+paste and preserves intrinsic+delta rotation', async () => {
    const bytes = await makeFixture();
    const srcId = 'a';
    const sources = new Map<string, Uint8Array>([[srcId, bytes]]);

    // initial: [p0(w100,r0), p1(w200,r0,intrinsic90), p2(w300,r0)]
    let state: EditorState = {
      pages: [
        { srcId, srcPage: 0, rotation: 0 },
        { srcId, srcPage: 1, rotation: 0 },
        { srcId, srcPage: 2, rotation: 0 },
      ] as PageRef[],
      clipboard: [],
    };

    // delete p2 (index 2) → [p0, p1]
    state = reduce(state, { kind: 'DELETE', indices: [2] });
    // rotate p0 (index 0) cw → p0.rotation = 90
    state = reduce(state, { kind: 'ROTATE', indices: [0], dir: 'cw' });
    // MOVE last (index 1 = p1) to front (toIndex 0) → [p1, p0]
    state = reduce(state, { kind: 'MOVE', indices: [1], toIndex: 0 });
    // COPY [0] (=p1) then PASTE at 0 → [p1_copy, p1, p0]
    state = reduce(state, { kind: 'COPY', indices: [0] });
    state = reduce(state, { kind: 'PASTE', atIndex: 0 });

    const outBytes = await exportPdf(state.pages, sources);
    const out = await PDFDocument.load(outBytes);
    const outPages = out.getPages();

    // count: paste added 1 → 3 pages
    expect(outPages.length).toBe(3);

    // order via width marker: [p1(200), p1(200), p0(100)]
    const widths = outPages.map((p) => Math.round(p.getSize().width));
    expect(widths).toEqual([200, 200, 100]);

    // rotations:
    //  - p1 pages: intrinsic 90 + user delta 0 = 90
    //  - p0 page:  intrinsic 0  + user delta 90 (rotated cw once) = 90
    // Assert the specific intrinsic+delta=180 case: rotate the p1 copy cw once via a fresh export.
    const rotations = outPages.map((p) => p.getRotation().angle);
    expect(rotations).toEqual([90, 90, 90]);

    // intrinsic(90) + delta(90) = 180 check
    const withDelta = reduce(
      { pages: [{ srcId, srcPage: 1, rotation: 90 }], clipboard: [] },
      { kind: 'MOVE', indices: [], toIndex: 0 }, // no-op keeps state
    );
    const out2Bytes = await exportPdf(withDelta.pages, sources);
    const out2 = await PDFDocument.load(out2Bytes);
    expect(out2.getPages()[0].getRotation().angle).toBe(180);
  });
});
