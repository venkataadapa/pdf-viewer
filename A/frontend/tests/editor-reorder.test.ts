import { describe, it, expect } from 'vitest';
import { reduce } from '../src/viewer-sdk/editor/model';
import type { EditorState, PageRef } from '../src/viewer-sdk/types';

function pages(n: number): PageRef[] {
  return Array.from({ length: n }, (_, i) => ({ srcId: 'a', srcPage: i, rotation: 0 as const }));
}
function state(n: number): EditorState {
  return { pages: pages(n), clipboard: [] };
}
// identify a page by its srcPage value
function order(s: EditorState): number[] {
  return s.pages.map((p) => p.srcPage);
}

describe('MOVE index math (§3.2 exact cases)', () => {
  it('MOVE [0,1] toIndex 4 → [p2,p3,p0,p1,p4]', () => {
    const out = reduce(state(5), { kind: 'MOVE', indices: [0, 1], toIndex: 4 });
    expect(order(out)).toEqual([2, 3, 0, 1, 4]);
  });

  it('MOVE [3,4] toIndex 1 → [p0,p3,p4,p1,p2]', () => {
    const out = reduce(state(5), { kind: 'MOVE', indices: [3, 4], toIndex: 1 });
    expect(order(out)).toEqual([0, 3, 4, 1, 2]);
  });

  it('MOVE [1,3] toIndex 4 → [p0,p2,p1,p3,p4]', () => {
    const out = reduce(state(5), { kind: 'MOVE', indices: [1, 3], toIndex: 4 });
    expect(order(out)).toEqual([0, 2, 1, 3, 4]);
  });

  it('MOVE [2] toIndex 2 → no-op', () => {
    const out = reduce(state(5), { kind: 'MOVE', indices: [2], toIndex: 2 });
    expect(order(out)).toEqual([0, 1, 2, 3, 4]);
  });

  it('drop-after-visible-index-k maps to toIndex = k+1 (original-array coordinate)', () => {
    // Host contract: dropping a single item "after visible index k" means it lands
    // BEFORE original index k+1. Moving p0 to sit after p2 (k=2) → toIndex 3.
    const out = reduce(state(5), { kind: 'MOVE', indices: [0], toIndex: 3 });
    expect(order(out)).toEqual([1, 2, 0, 3, 4]);
  });
});

describe('SWAP two pages', () => {
  it('SWAP i=0 j=3 → [p3,p1,p2,p0,p4]', () => {
    const out = reduce(state(5), { kind: 'SWAP', i: 0, j: 3 });
    expect(order(out)).toEqual([3, 1, 2, 0, 4]);
  });
  it('SWAP i=2 j=2 → no-op', () => {
    const out = reduce(state(5), { kind: 'SWAP', i: 2, j: 2 });
    expect(order(out)).toEqual([0, 1, 2, 3, 4]);
  });
  it('SWAP out of range → no-op', () => {
    const out = reduce(state(3), { kind: 'SWAP', i: 0, j: 9 });
    expect(order(out)).toEqual([0, 1, 2]);
  });
});
