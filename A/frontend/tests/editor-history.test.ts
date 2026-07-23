import { describe, it, expect, beforeAll } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { createPdfEditor } from '../src/viewer-sdk/editor/index';

let bytes: Uint8Array;
beforeAll(async () => {
  const doc = await PDFDocument.create();
  doc.addPage([100, 100]);
  doc.addPage([100, 100]);
  doc.addPage([100, 100]);
  bytes = await doc.save();
});

describe('editor facade history + guards (§3.3)', () => {
  it('undo restores prior pages; canUndo/canRedo track correctly', () => {
    const ed = createPdfEditor();
    ed.loadInitial(bytes, 3);
    expect(ed.getState().pages.length).toBe(3);
    expect(ed.canUndo()).toBe(false);

    ed.dispatch({ kind: 'DELETE', indices: [0] });
    expect(ed.getState().pages.length).toBe(2);
    expect(ed.canUndo()).toBe(true);
    expect(ed.canRedo()).toBe(false);

    ed.undo();
    expect(ed.getState().pages.length).toBe(3);
    expect(ed.canUndo()).toBe(false);
    expect(ed.canRedo()).toBe(true);

    ed.redo();
    expect(ed.getState().pages.length).toBe(2);
  });

  it('a new op after undo clears future so redo is a no-op', () => {
    const ed = createPdfEditor();
    ed.loadInitial(bytes, 3);
    ed.dispatch({ kind: 'DELETE', indices: [0] }); // 3 → 2
    ed.undo(); // back to 3, future has the delete
    expect(ed.canRedo()).toBe(true);

    ed.dispatch({ kind: 'ROTATE', indices: [0], dir: 'cw' }); // new op clears future
    expect(ed.canRedo()).toBe(false);
    const before = ed.getState().pages.length;
    ed.redo(); // no-op
    expect(ed.getState().pages.length).toBe(before);
  });

  it('DELETE that would empty pages is refused at the facade', () => {
    const ed = createPdfEditor();
    ed.loadInitial(bytes, 3);
    ed.dispatch({ kind: 'DELETE', indices: [0, 1, 2] }); // would empty → refused
    expect(ed.getState().pages.length).toBe(3);
    expect(ed.canUndo()).toBe(false); // no history churn

    // deleting all-but-one is allowed
    ed.dispatch({ kind: 'DELETE', indices: [0, 1] });
    expect(ed.getState().pages.length).toBe(1);
  });
});
