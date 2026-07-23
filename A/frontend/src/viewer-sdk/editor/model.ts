import type { EditorAction, EditorState, PageRef, RotateDir } from '../types';

// PURE reducer over PageRef[]. No I/O, no history. The facade owns guards + history.

function asc(indices: number[]): number[] {
  return [...new Set(indices)].sort((a, b) => a - b);
}

function clonePage(p: PageRef): PageRef {
  return { srcId: p.srcId, srcPage: p.srcPage, rotation: p.rotation };
}

function rotateOne(rotation: PageRef['rotation'], dir: RotateDir): PageRef['rotation'] {
  const delta = dir === 'cw' ? 90 : 270;
  return (((rotation + delta) % 360) as PageRef['rotation']);
}

export function reduce(s: EditorState, a: EditorAction): EditorState {
  switch (a.kind) {
    case 'DELETE': {
      // Unconditional removal — the facade refuses a delete that would empty pages.
      const drop = new Set(a.indices);
      return { ...s, pages: s.pages.filter((_, i) => !drop.has(i)) };
    }

    case 'ROTATE': {
      const sel = new Set(a.indices);
      return {
        ...s,
        pages: s.pages.map((p, i) =>
          sel.has(i) ? { ...p, rotation: rotateOne(p.rotation, a.dir) } : p,
        ),
      };
    }

    case 'MOVE': {
      // toIndex = position in the ORIGINAL array before which the block is inserted (0..length).
      const sel = asc(a.indices);
      if (sel.length === 0) return s;
      const block = sel.map((i) => s.pages[i]);
      const selSet = new Set(sel);
      const remaining = s.pages.filter((_, i) => !selSet.has(i));
      // insertBase = toIndex − count(selected indices strictly less than toIndex)
      const shift = sel.filter((i) => i < a.toIndex).length;
      const insertBase = a.toIndex - shift;
      const next = [...remaining];
      next.splice(insertBase, 0, ...block);
      return { ...s, pages: next };
    }

    case 'SWAP': {
      // exchange two pages; count unchanged. Out-of-range or same index → no-op.
      const { i, j } = a;
      if (i === j || i < 0 || j < 0 || i >= s.pages.length || j >= s.pages.length) return s;
      const next = [...s.pages];
      [next[i], next[j]] = [next[j], next[i]];
      return { ...s, pages: next };
    }

    case 'IMPORT': {
      // merge: insert new page refs at atIndex; count grows.
      const next = [...s.pages];
      next.splice(a.atIndex, 0, ...a.pages.map(clonePage));
      return { ...s, pages: next };
    }

    case 'COPY': {
      const sel = asc(a.indices);
      return { ...s, clipboard: sel.map((i) => clonePage(s.pages[i])) };
    }

    case 'PASTE': {
      // insert deep copies of clipboard at atIndex; count grows; originals untouched.
      const next = [...s.pages];
      next.splice(a.atIndex, 0, ...s.clipboard.map(clonePage));
      return { ...s, pages: next };
    }

    default: {
      // exhaustive — TS narrows to never
      const _never: never = a;
      return _never;
    }
  }
}
