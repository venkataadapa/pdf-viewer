// Public SDK surface. Framework-agnostic — no React, no host, no backend.
export { createPdfViewer } from './viewer';
export { createPdfEditor } from './editor/index';
export { reduce } from './editor/model';
export { exportPdf } from './editor/export';
export { imageToPdfBytes, isRenderable } from './normalize';
export type {
  PdfViewer,
  PdfEditor,
  LoadOptions,
  ViewerEvent,
  PageRef,
  EditorState,
  EditorAction,
  ScrollMode,
  RotateDir,
  DocFormat,
} from './types';
