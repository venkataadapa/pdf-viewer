import type { DocFormat } from '../viewer-sdk';

// Trigger a browser download of bytes/blob under a filename.
export function downloadBytes(bytes: Uint8Array | Blob, filename: string, mime = 'application/pdf') {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // revoke after the click has a chance to start the download
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// Map a server format string to the SDK's DocFormat routing bucket.
export function toDocFormat(format: string): DocFormat {
  const f = format.toLowerCase();
  if (f === 'pdf' || f === 'application/pdf') return 'pdf';
  if (f === 'png' || f === 'image/png') return 'png';
  if (f === 'jpg' || f === 'jpeg' || f === 'image/jpeg') return 'jpg';
  return 'other';
}

export function imageMime(format: DocFormat): string {
  return format === 'png' ? 'image/png' : 'image/jpeg';
}

// Strip an extension for building "<name>-edited.pdf" etc.
export function baseName(name: string): string {
  return name.replace(/\.[^./\\]+$/, '');
}

// Human-readable byte size, e.g. 1536 -> "1.5 KB". Used by the History details view.
export function humanSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let n = bytes / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(1)} ${units[i]}`;
}
