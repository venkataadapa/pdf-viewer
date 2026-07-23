import { createContext, useContext, useReducer, useCallback, type ReactNode, type Dispatch } from 'react';

export interface DocRow {
  id: string;
  display_name: string;
  format: string; // 'pdf' | 'png' | 'jpg' | ... server-provided
  uploaded_on: string;
  uploaded_by: string;
  size: number; // bytes; used by the History details view
}

// List-view controls (sorting/pagination/selection). Client-side only.
export type SortKey = 'display_name' | 'format' | 'uploaded_on' | 'uploaded_by';
export type SortDir = 'asc' | 'desc';
export type RowsPerPage = 5 | 10 | 'all';

export type ListStatus = 'idle' | 'loading' | 'error';
export type View = 'list' | 'viewer' | 'editor';

export interface Auth {
  token: string;
  username: string;
}

export interface AppState {
  auth: Auth | null;
  docs: DocRow[];
  listStatus: ListStatus;
  listError: string | null;
  selected: DocRow | null;
  view: View;
  // editSession marks that the current viewer selection is opened in the editor.
  editSession: boolean;
  sessionExpired: boolean;
  // --- list features (sort / paginate / select) ---
  sortKey: SortKey;
  sortDir: SortDir;
  page: number; // 1-based
  rowsPerPage: RowsPerPage;
  selectedIds: string[]; // ids checked for bulk actions
}

const TOKEN_KEY = 'neubus.auth';

function loadAuth(): Auth | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as Auth) : null;
  } catch {
    return null;
  }
}

const initialState: AppState = {
  auth: loadAuth(),
  docs: [],
  listStatus: 'idle',
  listError: null,
  selected: null,
  view: 'list',
  editSession: false,
  sessionExpired: false,
  sortKey: 'uploaded_on',
  sortDir: 'desc',
  page: 1,
  rowsPerPage: 5,
  selectedIds: [],
};

export type Action =
  | { type: 'login'; auth: Auth }
  | { type: 'logout' }
  | { type: 'sessionExpired' }
  | { type: 'clearSessionExpired' }
  | { type: 'listLoading' }
  | { type: 'listLoaded'; docs: DocRow[] }
  | { type: 'listError'; error: string }
  | { type: 'openViewer'; doc: DocRow }
  | { type: 'openEditor'; doc: DocRow }
  | { type: 'goList' }
  | { type: 'setSort'; key: SortKey }
  | { type: 'setPage'; page: number }
  | { type: 'setRowsPerPage'; rowsPerPage: RowsPerPage }
  | { type: 'toggleSelect'; id: string }
  | { type: 'setSelected'; ids: string[] }
  | { type: 'clearSelected' };

function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case 'login':
      localStorage.setItem(TOKEN_KEY, JSON.stringify(a.auth));
      return { ...s, auth: a.auth, sessionExpired: false };
    case 'logout':
      localStorage.removeItem(TOKEN_KEY);
      return { ...initialState, auth: null };
    case 'sessionExpired':
      localStorage.removeItem(TOKEN_KEY);
      return { ...s, auth: null, view: 'list', selected: null, editSession: false, sessionExpired: true };
    case 'clearSessionExpired':
      return { ...s, sessionExpired: false };
    case 'listLoading':
      return { ...s, listStatus: 'loading', listError: null };
    case 'listLoaded':
      // reset to page 1 and drop selection on any refresh (upload/retry).
      return { ...s, listStatus: 'idle', docs: a.docs, page: 1, selectedIds: [] };
    case 'listError':
      return { ...s, listStatus: 'error', listError: a.error };
    case 'openViewer':
      return { ...s, selected: a.doc, view: 'viewer', editSession: false };
    case 'openEditor':
      return { ...s, selected: a.doc, view: 'editor', editSession: true };
    case 'goList':
      return { ...s, view: 'list', selected: null, editSession: false };
    case 'setSort': {
      // toggle dir if same key, else default asc (dates default desc = newest first).
      const dir: SortDir =
        s.sortKey === a.key ? (s.sortDir === 'asc' ? 'desc' : 'asc') : a.key === 'uploaded_on' ? 'desc' : 'asc';
      return { ...s, sortKey: a.key, sortDir: dir, page: 1 };
    }
    case 'setPage':
      return { ...s, page: a.page };
    case 'setRowsPerPage':
      return { ...s, rowsPerPage: a.rowsPerPage, page: 1 };
    case 'toggleSelect': {
      const has = s.selectedIds.includes(a.id);
      return { ...s, selectedIds: has ? s.selectedIds.filter((x) => x !== a.id) : [...s.selectedIds, a.id] };
    }
    case 'setSelected':
      return { ...s, selectedIds: a.ids };
    case 'clearSelected':
      return { ...s, selectedIds: [] };
    default:
      return s;
  }
}

interface Ctx {
  state: AppState;
  dispatch: Dispatch<Action>;
}

const StoreContext = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  return <StoreContext.Provider value={{ state, dispatch }}>{children}</StoreContext.Provider>;
}

export function useStore(): Ctx {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}

// convenience: a stable dispatch of sessionExpired for the api layer to call
export function useSessionExpiredHandler() {
  const { dispatch } = useStore();
  return useCallback(() => dispatch({ type: 'sessionExpired' }), [dispatch]);
}
