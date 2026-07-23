import type { ViewerEvent } from './types';

type Handler = (e: ViewerEvent) => void;

// Tiny typed event emitter. on() returns an unsubscribe fn.
export function createEmitter() {
  const handlers = new Map<ViewerEvent['type'], Set<Handler>>();

  function on(type: ViewerEvent['type'], cb: Handler): () => void {
    let set = handlers.get(type);
    if (!set) {
      set = new Set();
      handlers.set(type, set);
    }
    set.add(cb);
    return () => set!.delete(cb);
  }

  function emit(e: ViewerEvent): void {
    handlers.get(e.type)?.forEach((cb) => cb(e));
  }

  function off(type: ViewerEvent['type'], cb: Handler): void {
    handlers.get(type)?.delete(cb);
  }

  function clear(): void {
    handlers.clear();
  }

  return { on, off, emit, clear };
}

export type Emitter = ReturnType<typeof createEmitter>;
