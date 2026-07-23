import type { DocRow } from '../state/store';

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? 'http://localhost:8000';

// Typed error so callers can branch on kind (toasts, session-expired, etc.)
export type ApiErrorKind = 'auth' | 'tooLarge' | 'badRequest' | 'network' | 'server';
export class ApiError extends Error {
  kind: ApiErrorKind;
  status: number;
  constructor(kind: ApiErrorKind, status: number, message: string) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.name = 'ApiError';
  }
}

// A module-level hook the app registers so a 401 anywhere logs the user out.
let onSessionExpired: (() => void) | null = null;
export function setSessionExpiredHandler(fn: () => void) {
  onSessionExpired = fn;
}

let currentToken: string | null = null;
export function setToken(token: string | null) {
  currentToken = token;
}

function authHeaders(): Record<string, string> {
  return currentToken ? { Authorization: `Bearer ${currentToken}` } : {};
}

function mapStatus(status: number): ApiErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 413) return 'tooLarge';
  if (status === 400) return 'badRequest';
  if (status >= 500) return 'server';
  return 'network';
}

async function handle<T>(res: Response): Promise<T> {
  if (res.ok) return (await res.json()) as T;
  const kind = mapStatus(res.status);
  if (kind === 'auth') onSessionExpired?.();
  let msg = res.statusText;
  try {
    const body = await res.json();
    if (body?.detail) msg = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
  } catch {
    /* non-json error body */
  }
  throw new ApiError(kind, res.status, msg);
}

export async function login(username: string, password: string): Promise<{ token: string }> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
  } catch (e) {
    throw new ApiError('network', 0, e instanceof Error ? e.message : 'network error');
  }
  const data = await handle<{ access_token: string; token_type: string }>(res);
  return { token: data.access_token };
}

export async function listDocs(): Promise<DocRow[]> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/documents`, { headers: authHeaders() });
  } catch (e) {
    throw new ApiError('network', 0, e instanceof Error ? e.message : 'network error');
  }
  return handle<DocRow[]>(res);
}

// Upload with progress via XHR (fetch has no upload-progress event).
export function uploadDoc(
  file: Blob,
  displayName: string,
  onProgress?: (pct: number) => void,
): Promise<DocRow> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', file, displayName);
    form.append('display_name', displayName);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}/documents`);
    if (currentToken) xhr.setRequestHeader('Authorization', `Bearer ${currentToken}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as DocRow);
        } catch {
          reject(new ApiError('server', xhr.status, 'bad response'));
        }
      } else {
        const kind = mapStatus(xhr.status);
        if (kind === 'auth') onSessionExpired?.();
        let msg = xhr.statusText;
        try {
          const body = JSON.parse(xhr.responseText);
          if (body?.detail) msg = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
        } catch {
          /* ignore */
        }
        reject(new ApiError(kind, xhr.status, msg));
      }
    };
    xhr.onerror = () => reject(new ApiError('network', 0, 'network error'));
    xhr.send(form);
  });
}

// Update a document IN PLACE (same id + name). Snapshots a new version server-side.
export async function updateDoc(id: string, file: Blob): Promise<DocRow> {
  const form = new FormData();
  form.append('file', file, 'edited.pdf');
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/documents/${id}`, { method: 'PUT', headers: authHeaders(), body: form });
  } catch (e) {
    throw new ApiError('network', 0, e instanceof Error ? e.message : 'network error');
  }
  return handle<DocRow>(res);
}

export interface DocVersion {
  version_no: number;
  size: number;
  format: string;
  action: string; // 'uploaded' | 'edited' | 'restored'
  created_by: string;
  created_on: string;
  current: boolean;
}

export async function listVersions(id: string): Promise<DocVersion[]> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/documents/${id}/versions`, { headers: authHeaders() });
  } catch (e) {
    throw new ApiError('network', 0, e instanceof Error ? e.message : 'network error');
  }
  return handle<DocVersion[]>(res);
}

export async function downloadVersion(id: string, versionNo: number): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/documents/${id}/versions/${versionNo}`, { headers: authHeaders() });
  } catch (e) {
    throw new ApiError('network', 0, e instanceof Error ? e.message : 'network error');
  }
  if (!res.ok) {
    const kind = mapStatus(res.status);
    if (kind === 'auth') onSessionExpired?.();
    throw new ApiError(kind, res.status, res.statusText);
  }
  return res.blob();
}

export async function restoreVersion(id: string, versionNo: number): Promise<DocRow> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/documents/${id}/restore/${versionNo}`, { method: 'POST', headers: authHeaders() });
  } catch (e) {
    throw new ApiError('network', 0, e instanceof Error ? e.message : 'network error');
  }
  return handle<DocRow>(res);
}

// URL for the raw document bytes — pdf.js loads this with a Range/JWT header.
export function docUrl(id: string): string {
  return `${API_BASE}/documents/${id}`;
}

// Bulk download: POST ids, get back a zip Blob (caller saves via downloadBytes).
export async function downloadZip(ids: string[]): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/documents/download-zip`, {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
  } catch (e) {
    throw new ApiError('network', 0, e instanceof Error ? e.message : 'network error');
  }
  if (!res.ok) {
    const kind = mapStatus(res.status);
    if (kind === 'auth') onSessionExpired?.();
    throw new ApiError(kind, res.status, res.statusText);
  }
  return res.blob();
}

export { API_BASE };
