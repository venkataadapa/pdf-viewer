// Framework-agnostic SDK types. No React, no host, no backend imports.

export type ScrollMode = 'continuous' | 'spread';
export type RotateDir = 'cw' | 'ccw';
export type DocFormat = 'pdf' | 'png' | 'jpg' | 'other';

export type ViewerEvent =
  | { type: 'ready'; total: number }
  | { type: 'pagechange'; page: number; total: number }
  | { type: 'zoom'; scale: number; percent: number }
  | { type: 'loadprogress'; loaded: number; total: number }
  | { type: 'error'; error: Error; kind: 'auth' | 'corrupt' | 'network' };

export interface LoadOptions {
  url?: string;
  data?: Uint8Array;
  httpHeaders?: Record<string, string>; // { Authorization: `Bearer ${t}` }
  rangeChunkSize?: number; // default 65536
}

export interface PdfViewer {
  load(o: LoadOptions): Promise<void>;
  zoom(s: number): void;
  zoomBy(step: number): void;
  fitWidth(): void;
  fitPage(): void; // fitPage() === brief "fit-to-viewport"
  rotate(dir: RotateDir): void;
  goTo(n: number): void;
  next(): void;
  prev(): void;
  setScrollMode(m: ScrollMode): void;
  thumbnail(pageNum: number, width: number): Promise<string>; // rail thumb from the loaded (range) doc
  export(): Promise<Uint8Array>;
  exportScan(): Promise<Uint8Array>; // flattened image-only ("scanned") PDF
  print(): void;
  on(t: ViewerEvent['type'], cb: (e: ViewerEvent) => void): () => void;
  destroy(): void;
}

// PageRef.rotation is the user-applied delta only (intrinsic /Rotate lives in the source doc).
export interface PageRef {
  srcId: string;
  srcPage: number;
  rotation: 0 | 90 | 180 | 270;
}

export interface EditorState {
  pages: PageRef[];
  clipboard: PageRef[];
}

export type EditorAction =
  | { kind: 'DELETE'; indices: number[] } // guarded at facade: no-op if it would empty pages
  | { kind: 'ROTATE'; indices: number[]; dir: RotateDir }
  | { kind: 'MOVE'; indices: number[]; toIndex: number } // drag-reorder (count unchanged)
  | { kind: 'SWAP'; i: number; j: number } // exchange two pages (count unchanged)
  | { kind: 'IMPORT'; atIndex: number; pages: PageRef[] } // merge (count grows)
  | { kind: 'COPY'; indices: number[] } // → clipboard, non-destructive
  | { kind: 'PASTE'; atIndex: number }; // insert COPIES of clipboard (count grows)

// Facade type — the React host talks to this.
export interface PdfEditor {
  getState(): EditorState;
  dispatch(a: EditorAction): void;
  registerSource(bytes: Uint8Array): string; // → new srcId
  loadInitial(bytes: Uint8Array, pageCount: number): void;
  importPdf(bytes: Uint8Array, pageCount: number, atIndex: number): void;
  canUndo(): boolean;
  canRedo(): boolean;
  undo(): void;
  redo(): void;
  export(): Promise<Uint8Array>;
  extractSelection(indices: number[]): Promise<Uint8Array>;
  getThumbnails(scale?: number): Promise<string[]>; // data-URL per current page
  destroy(): void;
}
