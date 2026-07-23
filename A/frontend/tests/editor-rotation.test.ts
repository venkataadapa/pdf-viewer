import { describe, it, expect } from 'vitest';
import { reduce } from '../src/viewer-sdk/editor/model';
import type { EditorState } from '../src/viewer-sdk/types';

function one(): EditorState {
  return { pages: [{ srcId: 'a', srcPage: 0, rotation: 0 }], clipboard: [] };
}
function rot(s: EditorState): number {
  return s.pages[0].rotation;
}

describe('ROTATE cumulative (§3.2)', () => {
  it('cw ×1 = 90', () => {
    let s = one();
    s = reduce(s, { kind: 'ROTATE', indices: [0], dir: 'cw' });
    expect(rot(s)).toBe(90);
  });

  it('cw ×4 = 0', () => {
    let s = one();
    for (let i = 0; i < 4; i++) s = reduce(s, { kind: 'ROTATE', indices: [0], dir: 'cw' });
    expect(rot(s)).toBe(0);
  });

  it('cw ×5 = 90', () => {
    let s = one();
    for (let i = 0; i < 5; i++) s = reduce(s, { kind: 'ROTATE', indices: [0], dir: 'cw' });
    expect(rot(s)).toBe(90);
  });

  it('cw + ccw = 0', () => {
    let s = one();
    s = reduce(s, { kind: 'ROTATE', indices: [0], dir: 'cw' });
    s = reduce(s, { kind: 'ROTATE', indices: [0], dir: 'ccw' });
    expect(rot(s)).toBe(0);
  });
});
