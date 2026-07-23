import { IconFile, IconDownload } from './icons';

export interface FallbackPanelProps {
  name: string;
  onDownload: () => void;
}

// Shown for unrenderable file types (e.g. .docx) — "No preview available — Download <name>".
export function FallbackPanel({ name, onDownload }: FallbackPanelProps) {
  return (
    <div className="fallback-panel" role="region" aria-label="No preview available">
      <IconFile width={56} height={56} />
      <h2>No preview available</h2>
      <p className="fallback-name">{name}</p>
      <button className="btn-primary" onClick={onDownload}>
        <IconDownload /> Download {name}
      </button>
    </div>
  );
}
