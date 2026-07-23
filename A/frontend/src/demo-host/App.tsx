import { useEffect, useRef } from 'react';
import { StoreProvider, useStore } from './state/store';
import { ToastProvider } from './components/Toasts';
import { setSessionExpiredHandler, setToken } from './api/client';
import { Login } from './components/Login';
import { AttachmentList } from './components/AttachmentList';
import { ViewerScreen } from './components/ViewerScreen';
import { EditorScreen } from './components/EditorScreen';

function Router() {
  const { state, dispatch } = useStore();
  const rootRef = useRef<HTMLDivElement | null>(null);

  // register the 401→session-expired handler + keep the api token in sync
  useEffect(() => {
    setSessionExpiredHandler(() => dispatch({ type: 'sessionExpired' }));
  }, [dispatch]);
  useEffect(() => {
    setToken(state.auth?.token ?? null);
  }, [state.auth]);

  // focus management: move focus to the screen root on route change
  useEffect(() => {
    rootRef.current?.focus();
  }, [state.view, state.selected?.id]);

  if (!state.auth) return <Login />;

  return (
    <div className="app-root" ref={rootRef} tabIndex={-1}>
      {state.view === 'list' && <AttachmentList />}
      {state.view === 'viewer' && state.selected && <ViewerScreen />}
      {state.view === 'editor' && state.selected && <EditorScreen />}
    </div>
  );
}

export function App() {
  return (
    <StoreProvider>
      <ToastProvider>
        <Router />
      </ToastProvider>
    </StoreProvider>
  );
}
